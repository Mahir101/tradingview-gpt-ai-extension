import { analyzeWithAI, chatWithAI, fetchModels } from './ai-client';
import {
  clearCycleAlarm,
  CYCLE_STATE_KEY,
  registerCycleAlarmListener,
  requestCycleAbort,
  runTimeframeCycle,
} from './cycle-runner';
import { CHATGPT_TAB_HINT, useChatGptPaste } from './chatgpt-mode';
import { BatchRunner } from './batch-runner';
import { downloadReport, generateHtmlReport, generateMarkdownReport } from './report-generator';
import { buildAnalysisPrompt, type AnalysisType } from '../config/analysis-prompts';
import { fillPromptTemplate, PINE_SCRIPT_PROMPT, DRAWING_GUIDE_PROMPT } from '../config/prompt-templates';
import { parseLevelsFromAI } from '../content/tradingview/level-parser';
import type { DrawingGuide } from '../types/drawing-guide';
import { getProviderConfig } from '../config/ai-providers';
import { addChatMessage, getChatHistory, clearChatHistory } from '../storage/chat-history';
import { getFavoriteIndicators, saveFavoriteIndicators } from '../storage/favorite-indicators';
import { getBatchResults } from '../storage/results-store';
import { getSettings, saveSettings } from '../storage/settings';
import type { BackgroundMessage, BatchMode, DebugLogEntry, ExtensionSettings } from '../types';

const PASTE_STORAGE_PREFIX = 'tvAiPaste_';
const TAB_MESSAGE_TIMEOUT_MS = 20_000;
const DEBUG_LOG_KEY = 'tvAiDebugLogs';
const MAX_DEBUG_LOGS = 250;
let cycleActive = false;
let currentTvTabId: number | null = null;
let currentChatTabId: number | null = null;

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err || 'unknown error');
}

async function getDebugLogs(): Promise<DebugLogEntry[]> {
  const bag = await chrome.storage.session.get(DEBUG_LOG_KEY);
  return Array.isArray(bag[DEBUG_LOG_KEY]) ? bag[DEBUG_LOG_KEY] as DebugLogEntry[] : [];
}

async function storeDebugLog(entry: DebugLogEntry): Promise<void> {
  const logs = await getDebugLogs();
  logs.push(entry);
  await chrome.storage.session.set({ [DEBUG_LOG_KEY]: logs.slice(-MAX_DEBUG_LOGS) });
}

async function debugLog(event: string, detail?: string, source: DebugLogEntry['source'] = 'background'): Promise<void> {
  const entry: DebugLogEntry = {
    timestamp: Date.now(),
    source,
    event,
    detail,
  };

  try {
    await storeDebugLog(entry);
  } catch {
    // Debug logging must never break extension behavior.
  }

  notifyAll({ type: 'DEBUG_LOG', debugLog: entry }).catch(() => {});
}

function effectiveModel(settings: ExtensionSettings): string {
  return settings.customModel?.trim() || settings.model || getProviderConfig(settings.aiProvider).defaultModel;
}

function effectiveSettings(settings: ExtensionSettings): ExtensionSettings {
  return { ...settings, model: effectiveModel(settings) };
}

const batchRunner = new BatchRunner({
  sendToTradingView: (tabId, message) => sendMessageToTab(tabId, message, 'dist/content/tradingview.js'),
  captureTab: (tvTabId, windowId) => captureChart(tvTabId, windowId),
  pasteToChat: pasteIntoChatGpt,
  notify: notifyAll,
  switchToTab,
  downloadReport,
});

async function findTab(urlPattern: string): Promise<chrome.tabs.Tab | null> {
  const tabs = await chrome.tabs.query({ url: urlPattern });
  return tabs[0] || null;
}

const TV_CHART_URLS = ['*://*.tradingview.com/chart/*', 'https://tradingview.com/chart/*'];

async function findTradingViewTab(preferredTabId?: number): Promise<chrome.tabs.Tab | null> {
  if (preferredTabId) {
    try {
      const tab = await chrome.tabs.get(preferredTabId);
      if (isTradingViewUrl(tab.url) && tab.url?.includes('/chart')) return tab;
    } catch { /* fall through */ }
  }

  const [activeInWindow] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
    url: TV_CHART_URLS,
  });
  if (activeInWindow?.id) return activeInWindow;

  const tabs = await chrome.tabs.query({ url: TV_CHART_URLS });
  return tabs[0] || null;
}

async function findChatTab(): Promise<chrome.tabs.Tab | null> {
  const tabs = await chrome.tabs.query({
    url: [
      'https://chatgpt.com/*',
      'https://www.chatgpt.com/*',
      'https://chat.openai.com/*',
    ],
  });
  return tabs.find(t => /chatgpt\.com|chat\.openai\.com/i.test(t.url || '')) || null;
}

function isTradingViewUrl(url?: string | null): boolean {
  return Boolean(url && /tradingview\.com/i.test(url));
}

async function captureChartFromPage(tvTabId: number): Promise<string> {
  await debugLog('capture.fallback.start', `tab=${tvTabId}`);
  const res = await sendMessageToTab(
    tvTabId,
    { type: 'CAPTURE_CHART' },
    'dist/content/tradingview.js',
    15_000,
  );
  if (res?.ok && res.dataUrl) {
    await debugLog('capture.fallback.success', `bytes=${res.dataUrl.length}`);
    return res.dataUrl;
  }
  const error = res?.error || 'In-page chart capture failed';
  await debugLog('capture.fallback.failed', error);
  throw new Error(error);
}

async function captureVisibleChart(tvTabId: number): Promise<string> {
  await debugLog('capture.visible.start', `tab=${tvTabId}`);
  const tab = await chrome.tabs.get(tvTabId);
  if (tab.windowId === undefined) throw new Error('TradingView tab has no window');

  await switchToTab(tvTabId);

  const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (!active?.id || active.id !== tvTabId) {
    await debugLog('capture.visible.not_focused', `active=${active?.id || 'none'} expected=${tvTabId}`);
    throw new Error('TradingView tab is not focused — click the chart tab, then retry');
  }
  if (!isTradingViewUrl(active.url)) {
    await debugLog('capture.visible.bad_url', active.url || 'unknown');
    throw new Error(
      `Cannot screenshot this page (${active.url || 'unknown'}) — keep a TradingView chart tab open`,
    );
  }

  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 55 });
  await debugLog('capture.visible.success', `bytes=${dataUrl.length} window=${tab.windowId}`);
  return dataUrl;
}

async function setCaptureUiHidden(tvTabId: number, hidden: boolean): Promise<void> {
  await debugLog(hidden ? 'capture.ui.hide' : 'capture.ui.restore', `tab=${tvTabId}`);
  const res = await sendMessageToTab(
    tvTabId,
    { type: 'SET_CAPTURE_UI_HIDDEN', hidden },
    'dist/content/tradingview.js',
    8000,
  );
  if (res?.state) {
    await debugLog(hidden ? 'capture.ui.hidden_verified' : 'capture.ui.restored_verified', res.state);
  }
}

async function setAutomationUiHidden(tvTabId: number, hidden: boolean, reason: string): Promise<void> {
  await debugLog(hidden ? 'automation.ui.detach' : 'automation.ui.attach', reason);
  const res = await sendMessageToTab(
    tvTabId,
    { type: 'SET_AUTOMATION_UI_DETACHED', detached: hidden },
    'dist/content/tradingview.js',
    8000,
  );
  if (res?.state) {
    await debugLog(hidden ? 'automation.ui.detached_verified' : 'automation.ui.attached_verified', res.state);
  }
}

async function captureChart(tvTabId: number, _windowId?: number): Promise<string> {
  let uiHidden = false;
  await debugLog('capture.start', `tab=${tvTabId}`);
  try {
    await setCaptureUiHidden(tvTabId, true);
    uiHidden = true;
    await delay(150);

    try {
      const dataUrl = await captureVisibleChart(tvTabId);
      await debugLog('capture.done', 'method=visible');
      return dataUrl;
    } catch (visibleErr) {
      await debugLog('capture.visible.failed', describeError(visibleErr));
      try {
        const dataUrl = await captureChartFromPage(tvTabId);
        await debugLog('capture.done', 'method=fallback');
        return dataUrl;
      } catch (pageErr) {
        const visibleMsg = visibleErr instanceof Error ? visibleErr.message : String(visibleErr);
        const pageMsg = pageErr instanceof Error ? pageErr.message : String(pageErr);
        if (/extension context invalidated|receiving end does not exist|could not establish connection/i.test(pageMsg)) {
          throw new Error('Extension was reloaded — refresh this TradingView tab (F5), then try again');
        }
        await debugLog('capture.failed', `visible=${visibleMsg} fallback=${pageMsg}`);
        throw new Error(visibleMsg || pageMsg);
      }
    }
  } finally {
    if (uiHidden) {
      await setCaptureUiHidden(tvTabId, false).catch(() => {});
    }
    await debugLog('capture.finish', `tab=${tvTabId}`);
  }
}

async function switchToTab(tabId: number): Promise<void> {
  const tab = await chrome.tabs.get(tabId);
  if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true });
  await chrome.tabs.update(tabId, { active: true });
  await new Promise(r => setTimeout(r, 800));
}

async function requestStop(): Promise<void> {
  requestCycleAbort();
  cycleActive = false;
  batchRunner.stop();
  const bag = await chrome.storage.session.get(CYCLE_STATE_KEY);
  const state = bag[CYCLE_STATE_KEY] as { running?: boolean } | undefined;
  if (state) {
    state.running = false;
    await chrome.storage.session.set({ [CYCLE_STATE_KEY]: state });
  }
  await clearCycleAlarm();
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isMissingReceiverError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err || '');
  return message.includes('Receiving end does not exist')
    || message.includes('Could not establish connection')
    || message.includes('No tab with id')
    || message.includes('Target not found');
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out (${ms / 1000}s) — refresh the tab and try again`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function injectContentScript(tabId: number, scriptFile: string): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId }, files: [scriptFile] });
  await delay(600);
}

async function tabScriptAlive(tabId: number): Promise<boolean> {
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: 'PING' });
    return Boolean(pong?.ok);
  } catch {
    return false;
  }
}

async function sendMessageToTab(
  tabId: number,
  message: object,
  scriptFile?: string,
  timeoutMs = TAB_MESSAGE_TIMEOUT_MS,
): Promise<any> {
  const send = () => withTimeout(chrome.tabs.sendMessage(tabId, message), timeoutMs, 'Tab message');

  try {
    return await send();
  } catch (err) {
    if (!scriptFile || !isMissingReceiverError(err)) throw err;
    if (await tabScriptAlive(tabId)) throw err;
    await injectContentScript(tabId, scriptFile);
    return send();
  }
}

async function notifyAll(msg: BackgroundMessage, tvTabId?: number | null): Promise<void> {
  chrome.runtime.sendMessage(msg).catch(() => {});

  let tabId = tvTabId ?? currentTvTabId;
  if (!tabId) {
    const tab = await findTradingViewTab();
    tabId = tab?.id ?? null;
  }
  if (tabId) {
    sendMessageToTab(tabId, msg as any).catch(() => {});
  }
}

async function pasteIntoChatGpt(
  tabId: number,
  dataUrl: string,
  prompt: string,
  options?: { autoSend?: boolean; timeframe?: string },
): Promise<void> {
  const storageKey = `${PASTE_STORAGE_PREFIX}${Date.now()}`;
  let payload: { storageKey: string } | { dataUrl: string };

  if (dataUrl.length <= 3_500_000) {
    payload = { dataUrl };
  } else {
    try {
      await chrome.storage.session.set({ [storageKey]: dataUrl });
      payload = { storageKey };
    } catch {
      throw new Error('Screenshot too large — collapse the sidebar or zoom out on TradingView, then retry');
    }
  }

  try {
    await debugLog('chatgpt.paste.preflight', `tab=${tabId}`);
    const ping = await sendMessageToTab(tabId, { type: 'PING' }, 'dist/content/chatgpt.js', 12_000);
    await debugLog('chatgpt.paste.preflight_result', ping?.state || JSON.stringify(ping || {}));

    const response = await sendMessageToTab(tabId, {
      type: 'PASTE_IMAGE',
      ...payload,
      prompt,
      timeframe: options?.timeframe,
    }, 'dist/content/chatgpt.js', 35_000);
    await debugLog('chatgpt.paste.response', JSON.stringify(response || {}));
    if (!response?.ok) {
      throw new Error(response?.error || 'Failed to paste into ChatGPT — click the message box on chatgpt.com, then retry');
    }
    await delay(600);

    if (options?.autoSend) {
      const sent = await sendMessageToTab(tabId, { type: 'SEND_ENTER' }, 'dist/content/chatgpt.js', 25_000);
      await debugLog('chatgpt.send.response', JSON.stringify(sent || {}));
      if (!sent?.ok) throw new Error(sent?.error || 'Failed to send message in ChatGPT');
      await delay(1200);
    }
  } finally {
    if ('storageKey' in payload) {
      await chrome.storage.session.remove(storageKey).catch(() => {});
    }
  }
}

async function launchGuideOnTab(tvTabId: number, guide: DrawingGuide): Promise<void> {
  await sendMessageToTab(tvTabId, { type: 'LAUNCH_DRAWING_GUIDE', drawingGuide: guide }, 'dist/content/tradingview.js');
}

function tradingViewTabFromSender(sender: chrome.runtime.MessageSender): chrome.tabs.Tab | null {
  const tab = sender.tab;
  if (tab?.id && isTradingViewUrl(tab.url) && tab.url?.includes('/chart')) return tab;
  return null;
}

async function validateAnalysisReady(settings: ExtensionSettings, forceChatGpt = false): Promise<number | undefined> {
  if (forceChatGpt || useChatGptPaste(settings)) {
    const chatTab = await findChatTab();
    if (!chatTab?.id) throw new Error(CHATGPT_TAB_HINT);
    return chatTab.id;
  }
  if (!settings.apiKey?.trim() && settings.aiProvider !== 'local') {
    throw new Error('Add your API key in extension Settings, or open chatgpt.com (no API key needed).');
  }
  return undefined;
}

async function getTvTabOrThrow(preferred?: chrome.tabs.Tab | null): Promise<{ id: number; windowId: number }> {
  const tvTab = await findTradingViewTab(preferred?.id);
  if (!tvTab?.id || tvTab.windowId === undefined) throw new Error('TradingView chart tab not found');
  return { id: tvTab.id, windowId: tvTab.windowId };
}

async function analyzeChart(
  tvTabId: number,
  windowId: number,
  prompt: string,
  settings: ExtensionSettings,
  chatTabId?: number | null,
  forceChatGpt = false,
): Promise<{ text: string; score?: number; dataUrl: string }> {
  await notifyAll({ type: 'STATUS', step: 'capturing_chart', message: 'Capturing chart screenshot' }, tvTabId);
  const dataUrl = await captureChart(tvTabId, windowId);

  if (forceChatGpt || useChatGptPaste(settings)) {
    if (!chatTabId) throw new Error(CHATGPT_TAB_HINT);
    await notifyAll({ type: 'STATUS', step: 'pasting_chatgpt', message: 'Pasting chart into ChatGPT' }, tvTabId);
    await switchToTab(chatTabId);
    await pasteIntoChatGpt(chatTabId, dataUrl, prompt, { autoSend: true });
    await notifyAll({ type: 'STATUS', step: 'sent_chatgpt', message: 'Sent prompt to ChatGPT' }, tvTabId);
    return { text: 'Sent to ChatGPT — check the chatgpt.com tab for the reply.', dataUrl };
  }

  const ai = await analyzeWithAI(effectiveSettings(settings), prompt, dataUrl);
  return { ...ai, dataUrl };
}

async function endCycle(tvTabId: number, error?: string): Promise<void> {
  cycleActive = false;
  await clearCycleAlarm();
  if (error) await notifyAll({ type: 'ERROR', error }, tvTabId);
  await notifyAll({ type: 'CYCLE_STOPPED' }, tvTabId);
  await sendMessageToTab(tvTabId, { type: 'STOP_CYCLE' }, 'dist/content/tradingview.js').catch(() => {});
}

const cycleDeps = {
  isActive: () => cycleActive,
  setActive: (active: boolean) => { cycleActive = active; },
  getTvTabId: () => currentTvTabId,
  setTvTabId: (id: number | null) => { currentTvTabId = id; },
  getChatTabId: () => currentChatTabId,
  setChatTabId: (id: number | null) => { currentChatTabId = id; },
  notifyAll,
  switchToTab,
  sendMessageToTab,
  captureChart,
  pasteIntoChatGpt,
  endCycle,
  delay,
  shouldAbort: () => !cycleActive,
};

registerCycleAlarmListener(cycleDeps);

async function initBackgroundJobs(): Promise<void> {
  cycleActive = false;
  batchRunner.stop();
  await chrome.storage.session.setAccessLevel({
    accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS',
  }).catch(() => {});
  await clearCycleAlarm();
}

initBackgroundJobs().catch(() => {});

chrome.runtime.onMessage.addListener((msg: any, sender, sendResponse) => {
  if (msg.type === 'ERROR' && msg.error) {
    notifyAll({ type: 'ERROR', error: msg.error });
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'GET_STATE') {
    (async () => {
      const bag = await chrome.storage.session.get(CYCLE_STATE_KEY);
      const pending = Boolean((bag[CYCLE_STATE_KEY] as { running?: boolean } | undefined)?.running);
      sendResponse({ ok: true, running: cycleActive || batchRunner.isRunning() || pending });
    })();
    return true;
  }

  if (msg.type === 'GET_BATCH_RESULTS') {
    getBatchResults().then(results => sendResponse({ ok: true, results }));
    return true;
  }

  if (msg.type === 'GET_FAVORITE_INDICATORS') {
    getFavoriteIndicators().then(state => sendResponse({ ok: true, ...state }));
    return true;
  }

  if (msg.type === 'REFRESH_FAVORITE_INDICATORS') {
    (async () => {
      let tvTabId: number | null = null;
      let uiHidden = false;
      try {
        const tvTab = await getTvTabOrThrow(tradingViewTabFromSender(sender));
        tvTabId = tvTab.id;
        await setAutomationUiHidden(tvTab.id, true, 'refresh_favorite_indicators');
        uiHidden = true;
        await switchToTab(tvTab.id);

        const res = await sendMessageToTab(
          tvTab.id,
          { type: 'READ_FAVORITE_INDICATORS' },
          'dist/content/tradingview.js',
          25_000,
        );
        if (!res?.ok) throw new Error(res?.error || 'Could not read TradingView favorites');

        const state = await saveFavoriteIndicators(res.indicators || []);
        await notifyAll({
          type: 'STATUS',
          step: `favorites_refreshed_${state.indicators.length}`,
          message: `Saved ${state.indicators.length} favorite indicator(s)`,
        }, tvTab.id);
        sendResponse({ ok: true, ...state });
      } catch (err) {
        const error = err instanceof Error ? err.message : 'Favorite refresh failed';
        await notifyAll({ type: 'ERROR', error }, tvTabId);
        sendResponse({ ok: false, error });
      } finally {
        if (uiHidden && tvTabId) {
          await setAutomationUiHidden(tvTabId, false, 'refresh_favorite_indicators').catch(() => {});
        }
      }
    })();
    return true;
  }

  if (msg.type === 'DEBUG_LOG' && msg.debugLog) {
    if (!sender.tab?.id && msg.debugLog.source === 'background') {
      sendResponse({ ok: true });
      return true;
    }
    storeDebugLog(msg.debugLog)
      .then(async () => {
        await notifyAll({ type: 'DEBUG_LOG', debugLog: msg.debugLog }, sender.tab?.id).catch(() => {});
        sendResponse({ ok: true });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'GET_DEBUG_LOGS') {
    getDebugLogs().then(logs => sendResponse({ ok: true, debugLogs: logs }));
    return true;
  }

  if (msg.type === 'CLEAR_DEBUG_LOGS') {
    chrome.storage.session.remove(DEBUG_LOG_KEY).then(() => {
      const entry: DebugLogEntry = {
        timestamp: Date.now(),
        source: 'background',
        event: 'debug.cleared',
      };
      chrome.runtime.sendMessage({ type: 'DEBUG_LOG', debugLog: entry }).catch(() => {});
      sendResponse({ ok: true, debugLogs: [] });
    });
    return true;
  }

  if (msg.type === 'FETCH_CHATGPT_RESPONSE') {
    (async () => {
      try {
        const chatTab = await findChatTab();
        if (!chatTab?.id) {
          sendResponse({ ok: false, error: 'Open chatgpt.com in another tab first' });
          return;
        }
        await switchToTab(chatTab.id);
        await new Promise(r => setTimeout(r, 600));

        let res: { ok?: boolean; text?: string; error?: string } | undefined;
        for (let attempt = 0; attempt < 4; attempt++) {
          res = await sendMessageToTab(chatTab.id, { type: 'GET_LAST_RESPONSE' }, 'dist/content/chatgpt.js');
          if (res?.ok && res.text?.trim()) break;
          await new Promise(r => setTimeout(r, 800));
        }

        if (!res?.ok || !res.text?.trim()) {
          sendResponse({
            ok: false,
            error: res?.error || 'No ChatGPT response found — wait until the reply finishes (no “Stop generating”), then Import again',
          });
          return;
        }
        const assistant = {
          role: 'assistant' as const,
          content: res.text.trim(),
          timestamp: Date.now(),
        };
        await addChatMessage(assistant);
        notifyAll({ type: 'CHAT_RESPONSE', chatMessage: assistant });
        sendResponse({ ok: true, text: res.text });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Failed to read ChatGPT' });
      }
    })();
    return true;
  }

  if (msg.type === 'OPEN_SIDEBAR') {
    (async () => {
      const tvTab = await findTradingViewTab();
      if (!tvTab?.id) {
        sendResponse({ ok: false, error: 'Open a TradingView chart first' });
        return;
      }
      await chrome.tabs.update(tvTab.id, { active: true });
      await sendMessageToTab(tvTab.id, { type: 'TOGGLE_SIDEBAR', open: true }, 'dist/content/tradingview.js');
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'GET_SETTINGS') {
    getSettings().then(s => sendResponse({ ok: true, settings: s }));
    return true;
  }

  if (msg.type === 'SAVE_SETTINGS') {
    saveSettings(msg.settings || {}).then(async (s) => {
      if (msg.settings?.aiProvider) {
        const config = getProviderConfig(s.aiProvider);
        if (!s.apiEndpoint) await saveSettings({ apiEndpoint: config.defaultEndpoint });
      }
      sendResponse({ ok: true, settings: s });
    });
    return true;
  }

  if (msg.type === 'FETCH_MODELS') {
    (async () => {
      const settings = await getSettings();
      const provider = msg.provider || settings.aiProvider;
      const apiKey = msg.apiKey || settings.apiKey;
      const models = await fetchModels(provider, apiKey);
      sendResponse({ ok: true, models });
    })();
    return true;
  }

  if (msg.type === 'CHAT_HISTORY') {
    getChatHistory().then(history => {
      sendResponse({ ok: true, chatHistory: history });
      notifyAll({ type: 'CHAT_HISTORY', chatHistory: history });
    });
    return true;
  }

  if (msg.type === 'CHAT_SEND') {
    (async () => {
      try {
        const { id: tvTabId, windowId } = await getTvTabOrThrow(tradingViewTabFromSender(sender));
        const settings = effectiveSettings(await getSettings());
        const chatTabId = await validateAnalysisReady(settings);
        const userMsg = { role: 'user' as const, content: msg.message, timestamp: Date.now() };
        await addChatMessage(userMsg);
        notifyAll({ type: 'CHAT_RESPONSE', chatMessage: userMsg });

        const context = await sendMessageToTab(tvTabId, { type: 'GET_CHART_CONTEXT' }, 'dist/content/tradingview.js');
        const dataUrl = await captureChart(tvTabId, windowId);
        const enriched = `${msg.message}\n\nChart: ${context?.symbol} ${context?.timeframe} @ ${context?.price}`;
        const history = await getChatHistory();

        if (useChatGptPaste(settings)) {
          if (!chatTabId) throw new Error(CHATGPT_TAB_HINT);
          await switchToTab(chatTabId);
          await pasteIntoChatGpt(chatTabId, dataUrl, enriched);
          await sendMessageToTab(chatTabId, { type: 'SEND_ENTER' }, 'dist/content/chatgpt.js');
          const assistant = { role: 'assistant' as const, content: 'Sent to ChatGPT — check the tab for response.', timestamp: Date.now() };
          await addChatMessage(assistant);
          notifyAll({ type: 'CHAT_RESPONSE', chatMessage: assistant });
        } else {
          const ai = await chatWithAI(settings, enriched, history.filter(m => m.role !== 'system'), dataUrl);
          const assistant = { role: 'assistant' as const, content: ai.text, timestamp: Date.now() };
          await addChatMessage(assistant);
          notifyAll({ type: 'CHAT_RESPONSE', chatMessage: assistant });
        }
        sendResponse({ ok: true });
      } catch (err) {
        notifyAll({ type: 'ERROR', error: err instanceof Error ? err.message : 'Chat failed' });
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Chat failed' });
      }
    })();
    return true;
  }

  if (msg.type === 'EXPORT_REPORT') {
    (async () => {
      const results = await getBatchResults();
      if (!results.length) {
        sendResponse({ ok: false, error: 'No batch results to export. Run a batch first.' });
        return;
      }
      const format = msg.format || 'markdown';
      const symbol = results[0].symbol.replace(/[^a-zA-Z0-9]/g, '_');
      if (format === 'html') {
        await downloadReport(generateHtmlReport(results), `${symbol}_report.html`, 'text/html');
      } else {
        await downloadReport(generateMarkdownReport(results), `${symbol}_report.md`, 'text/markdown');
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'GENERATE_PINE') {
    (async () => {
      try {
        const settings = effectiveSettings(await getSettings());
        const results = await getBatchResults();
        const top = [...results].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
        const indicators = top?.combo.label || 'EMA + RSI';
        const prompt = fillPromptTemplate(PINE_SCRIPT_PROMPT, { indicators });

        let script: string;
        if (settings.aiProvider === 'chatgpt-tab') {
          sendResponse({ ok: false, error: 'Switch to an API provider in Settings to generate Pine Script' });
          return;
        }

        const ai = await analyzeWithAI(settings, prompt);
        script = ai.text;

        const { id: tvTabId } = await getTvTabOrThrow(tradingViewTabFromSender(sender));
        await sendMessageToTab(tvTabId, { type: 'PASTE_PINE_SCRIPT', pineScript: script }, 'dist/content/tradingview.js');
        notifyAll({ type: 'PINE_SCRIPT_READY', pineScript: script });
        sendResponse({ ok: true, pineScript: script });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Pine generation failed' });
      }
    })();
    return true;
  }

  if (msg.type === 'START_DRAWING_GUIDE') {
    (async () => {
      try {
        const { id: tvTabId, windowId } = await getTvTabOrThrow(tradingViewTabFromSender(sender));
        const settings = effectiveSettings(await getSettings());

        if (settings.aiProvider === 'chatgpt-tab') {
          sendResponse({ ok: false, error: 'Drawing Guide needs API mode. Set OpenRouter in Settings.' });
          return;
        }
        if (!settings.apiKey && settings.aiProvider !== 'local') {
          sendResponse({ ok: false, error: 'Add your API key in Settings first' });
          return;
        }

        notifyAll({ type: 'DRAWING_GUIDE_STATUS', step: 'Capturing chart and asking AI for levels...' });

        const context = await sendMessageToTab(tvTabId, { type: 'GET_CHART_CONTEXT' }, 'dist/content/tradingview.js');
        const dataUrl = await captureChart(tvTabId, windowId);

        const prompt = fillPromptTemplate(DRAWING_GUIDE_PROMPT, {
          symbol: context?.symbol,
          timeframe: context?.timeframe,
          price: context?.price,
        });

        const ai = await analyzeWithAI(settings, prompt, dataUrl);
        const guide = parseLevelsFromAI(ai.text, {
          symbol: context?.symbol,
          timeframe: context?.timeframe,
          source: 'ai-analysis',
        });

        if (!guide) {
          notifyAll({ type: 'ERROR', error: 'AI response did not contain parseable levels. Try again.' });
          sendResponse({ ok: false, error: 'Could not parse levels' });
          return;
        }

        await launchGuideOnTab(tvTabId, guide);
        notifyAll({ type: 'DRAWING_GUIDE_READY', drawingGuide: guide });
        sendResponse({ ok: true, drawingGuide: guide });
      } catch (err) {
        const error = err instanceof Error ? err.message : 'Drawing guide failed';
        notifyAll({ type: 'ERROR', error });
        sendResponse({ ok: false, error });
      }
    })();
    return true;
  }

  if (msg.type === 'GUIDE_FROM_ANALYSIS') {
    (async () => {
      try {
        const history = await getChatHistory();
        const text = msg.analysisText
          || [...history].reverse().find(m => m.role === 'assistant')?.content
          || '';

        if (!text) {
          sendResponse({ ok: false, error: 'No AI analysis found. Run Analyze or Chat first.' });
          return;
        }

        const { id: tvTabId } = await getTvTabOrThrow(tradingViewTabFromSender(sender));
        const context = await sendMessageToTab(tvTabId, { type: 'GET_CHART_CONTEXT' }, 'dist/content/tradingview.js');

        const guide = parseLevelsFromAI(text, {
          symbol: context?.symbol,
          timeframe: context?.timeframe,
          source: 'chat',
        });

        if (!guide) {
          notifyAll({ type: 'ERROR', error: 'Could not extract levels from last AI response' });
          sendResponse({ ok: false, error: 'No levels found in text' });
          return;
        }

        await launchGuideOnTab(tvTabId, guide);
        notifyAll({ type: 'DRAWING_GUIDE_READY', drawingGuide: guide });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Failed' });
      }
    })();
    return true;
  }

  if (msg.type === 'DRAW_LEVELS') {
    (async () => {
      try {
        const { id: tvTabId } = await getTvTabOrThrow(tradingViewTabFromSender(sender));
        const results = await getBatchResults();
        const text = msg.analysisText || results[results.length - 1]?.aiResponse || '';
        const res = await sendMessageToTab(tvTabId, { type: 'DRAW_LEVELS', analysisText: text }, 'dist/content/tradingview.js');
        sendResponse({ ok: true, ...res });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Draw failed' });
      }
    })();
    return true;
  }

  if (msg.type === 'START_INDICATOR_BATCH' || msg.type === 'START_FAVORITES_BATCH' || msg.type === 'START_WATCHLIST_SCAN') {
    if (cycleActive || batchRunner.isRunning()) {
      sendResponse({ ok: false, error: 'A batch is already running' });
      return true;
    }

    (async () => {
      let tvTabId: number | null = null;
      let uiHidden = false;
      try {
        const tvTab = await findTradingViewTab(sender.tab?.id);
        const chatTab = await findChatTab();
        const settings = await getSettings();

        if (!tvTab?.id || tvTab.windowId === undefined) {
          notifyAll({ type: 'ERROR', error: 'TradingView tab not found' });
          return;
        }
        tvTabId = tvTab.id;

        if (useChatGptPaste(settings)) {
          if (!chatTab?.id) {
            notifyAll({ type: 'ERROR', error: CHATGPT_TAB_HINT });
            return;
          }
          currentChatTabId = chatTab.id;
        } else if (!settings.apiKey && settings.aiProvider !== 'local') {
          notifyAll({ type: 'ERROR', error: 'Add your API key in extension Settings first' });
          return;
        } else {
          currentChatTabId = null;
        }

        cycleActive = true;
        currentTvTabId = tvTab.id;
        await setAutomationUiHidden(tvTab.id, true, msg.type.toLowerCase());
        uiHidden = true;
        notifyAll({ type: 'STATUS', step: 'batch_started' });

        const favorites = await getFavoriteIndicators();
        if (favorites.indicators.length < 2) {
          notifyAll({
            type: 'ERROR',
            error: 'Refresh TradingView Favorites first. At least 2 favorite indicators are required.',
          });
          return;
        }

        let symbols: string[] | undefined;
        if (msg.type === 'START_WATCHLIST_SCAN') {
          const wl = await sendMessageToTab(tvTab.id, { type: 'GET_WATCHLIST' }, 'dist/content/tradingview.js');
          symbols = wl?.symbols?.length ? wl.symbols : settings.watchlistSymbols;
          if (!symbols?.length) {
            notifyAll({ type: 'ERROR', error: 'No watchlist symbols found. Open your watchlist panel on TradingView.' });
            return;
          }
          await saveSettings({ watchlistSymbols: symbols });
        }

        await batchRunner.runFavorites(
          tvTab.id,
          currentChatTabId,
          tvTab.windowId,
          favorites.indicators,
          { symbols, maxPairs: msg.maxPairs || 100 },
        );
      } catch (err) {
        notifyAll({ type: 'ERROR', error: err instanceof Error ? err.message : 'Batch failed' });
      } finally {
        if (uiHidden && tvTabId) {
          await setAutomationUiHidden(tvTabId, false, msg.type.toLowerCase()).catch(() => {});
        }
        cycleActive = false;
        currentTvTabId = null;
        currentChatTabId = null;
      }
    })();

    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'START_CYCLE') {
    if (cycleActive || batchRunner.isRunning()) {
      sendResponse({ ok: false, error: 'Capture is already running' });
      return true;
    }

    (async () => {
      let tvTabId: number | null = null;
      let uiHidden = false;
      try {
        const tvTab = await getTvTabOrThrow(tradingViewTabFromSender(sender));
        tvTabId = tvTab.id;
        const chatTab = await findChatTab();

        if (!chatTab?.id) {
          throw new Error(CHATGPT_TAB_HINT);
        }

        cycleActive = true;
        currentTvTabId = tvTab.id;
        currentChatTabId = chatTab.id;
        await setAutomationUiHidden(tvTab.id, true, 'start_cycle');
        uiHidden = true;
        await notifyAll({
          type: 'STATUS',
          step: 'switching_1m',
          message: 'Starting 4-TF capture (1m → 5m → 15m → 1h)',
        }, tvTab.id);

        await runTimeframeCycle(cycleDeps, tvTab.id, tvTab.windowId, chatTab.id);
      } catch (err) {
        cycleActive = false;
        currentTvTabId = null;
        currentChatTabId = null;
        const message = err instanceof Error ? err.message : '4-TF capture failed';
        if (tvTabId && !message.includes('Capture stopped')) {
          await endCycle(tvTabId, message).catch(() => {});
        } else if (!tvTabId) {
          await notifyAll({ type: 'ERROR', error: message });
        }
      }
      finally {
        if (uiHidden && tvTabId) {
          await setAutomationUiHidden(tvTabId, false, 'start_cycle').catch(() => {});
        }
      }
    })();

    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'ANALYZE_NOW' || msg.type === 'ANALYZE_AND_GUIDE') {
    (async () => {
      let tvTabId: number | null = null;
      let uiHidden = false;
      try {
        const tvTab = await getTvTabOrThrow(tradingViewTabFromSender(sender));
        tvTabId = tvTab.id;
        const windowId = tvTab.windowId;

        await setAutomationUiHidden(tvTabId, true, msg.type.toLowerCase());
        uiHidden = true;
        await notifyAll({ type: 'STATUS', step: 'analyzing_chart' }, tvTabId);

        const settings = effectiveSettings(await getSettings());
        const forceChatGpt = Boolean(msg.forceChatGpt);
        const chatTabId = await validateAnalysisReady(settings, forceChatGpt);
        const context = await sendMessageToTab(tvTabId, { type: 'GET_CHART_CONTEXT' }, 'dist/content/tradingview.js');
        const analysisType = (msg.analysisType || 'standard') as AnalysisType;
        const prompt = buildAnalysisPrompt(analysisType, {
          symbol: context?.symbol ?? 'Unknown',
          timeframe: context?.timeframe ?? 'Unknown',
          price: context?.price ?? 'N/A',
        });

        const ai = await analyzeChart(tvTabId, windowId, prompt, settings, chatTabId, forceChatGpt);
        const assistant = { role: 'assistant' as const, content: ai.text, timestamp: Date.now() };
        await addChatMessage(assistant);
        await notifyAll({ type: 'CHAT_RESPONSE', chatMessage: assistant }, tvTabId);
        await notifyAll({ type: 'STATUS', step: 'analyze_complete' }, tvTabId);

        if (msg.type === 'ANALYZE_AND_GUIDE' && !forceChatGpt && settings.aiProvider !== 'chatgpt-tab') {
          const guide = parseLevelsFromAI(ai.text, {
            symbol: context?.symbol,
            timeframe: context?.timeframe,
            source: 'ai-analysis',
          });
          if (guide) {
            await launchGuideOnTab(tvTabId, guide);
            await notifyAll({ type: 'DRAWING_GUIDE_READY', drawingGuide: guide }, tvTabId);
          }
        }

        sendResponse({ ok: true, text: ai.text });
      } catch (err) {
        await notifyAll({
          type: 'ERROR',
          error: err instanceof Error ? err.message : 'Analyze failed',
        }, tvTabId);
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Analyze failed' });
      } finally {
        if (uiHidden && tvTabId) {
          await setAutomationUiHidden(tvTabId, false, msg.type.toLowerCase()).catch(() => {});
        }
      }
    })();
    return true;
  }

  if (msg.type === 'CAPTURE_SCREENSHOT') {
    (async () => {
      try {
        const { id: tvTabId, windowId } = await getTvTabOrThrow(tradingViewTabFromSender(sender));
        const dataUrl = await captureChart(tvTabId, windowId);
        const ctx = await sendMessageToTab(tvTabId, { type: 'GET_CHART_CONTEXT' }, 'dist/content/tradingview.js');
        const name = `${(ctx?.symbol || 'chart').replace(/[^a-zA-Z0-9]/g, '_')}_${ctx?.timeframe || 'tf'}.png`;
        await chrome.downloads.download({ url: dataUrl, filename: name, saveAs: true });
        notifyAll({ type: 'SCREENSHOT_READY', screenshotDataUrl: dataUrl, step: `screenshot_${name}` });
        sendResponse({ ok: true, dataUrl });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Screenshot failed' });
      }
    })();
    return true;
  }

  if (msg.type === 'CLEAR_CHAT_HISTORY') {
    clearChatHistory().then(async () => {
      notifyAll({ type: 'CHAT_HISTORY', chatHistory: [] });
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg.type === 'PAUSE_BATCH') { batchRunner.pause(); sendResponse({ ok: true }); return true; }
  if (msg.type === 'RESUME_BATCH') { batchRunner.resume(); sendResponse({ ok: true }); return true; }
  if (msg.type === 'SKIP_COMBO') { batchRunner.skip(); sendResponse({ ok: true }); return true; }

  if (msg.type === 'STOP_CYCLE') {
    (async () => {
      await requestStop();
      await clearCycleAlarm();
      if (currentTvTabId) {
        await endCycle(currentTvTabId);
      } else {
        await notifyAll({ type: 'CYCLE_STOPPED' });
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  return false;
});
