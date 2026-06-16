import type { DrawingGuide } from '../types/drawing-guide';
import type { TradingViewMessage } from '../types';
import { isTransientRuntimeError, sendRuntimeMessage, verifyExtensionContext } from './extension-runtime';
import { closeDrawingGuide, startDrawingGuide } from './tradingview/drawing-guide';
import { applyHorizontalLevels, drawLevelOnChart, parsePriceLevels } from './tradingview/drawings';
import { parseLevelsFromAI } from './tradingview/level-parser';
import { captureChartScreenshot, getExtensionChromeState, setExtensionChromeHidden } from './tradingview/chart-capture';
import {
  applyFavoriteIndicatorCombo,
  applyIndicatorCombo,
  getChartContext,
  readFavoriteIndicators,
  removeAllIndicators,
  waitForChartReady,
} from './tradingview/indicators';
import { dispatchWorkflowAction } from './tradingview/action-dispatch';
import {
  createSidebar,
  handleSidebarMessage,
  setAnalyzing,
  setAutomationUiDetached,
  setLatestAnalysis,
  setSidebarRunning,
  showGuideLevels,
  switchSidebarTab,
  toggleSidebar,
  updateAnalyzeStatus,
  updateGuideStatus,
  updateMultiTfStatus,
  updateSidebarStatus,
} from './tradingview/sidebar';
import { getWatchlistSymbols, switchToSymbol } from './tradingview/watchlist';
import { switchToTimeframe } from './tradingview/timeframes';

let lastAnalysisText = '';

function sendDebugLog(event: string, detail?: string): void {
  sendRuntimeMessage({
    type: 'DEBUG_LOG',
    debugLog: {
      timestamp: Date.now(),
      source: 'tradingview',
      event,
      detail,
    },
  });
}

function launchGuide(guide: DrawingGuide): void {
  showGuideLevels(guide.levels);
  startDrawingGuide(guide, {
    onNativeDraw: (level) => {
      drawLevelOnChart(level).catch(() => {});
    },
  });
}

function tryParseAndLaunchGuide(text: string, source: DrawingGuide['source']): boolean {
  const ctx = getChartContext();
  const guide = parseLevelsFromAI(text, {
    symbol: ctx.symbol,
    timeframe: ctx.timeframe,
    source,
  });
  if (!guide) return false;
  launchGuide(guide);
  return true;
}

function initSidebar(): void {
  createSidebar({
    onBatchStart: (_mode, _presetId, maxPairs) => {
      setSidebarRunning(true);
      updateSidebarStatus('Starting favorites batch test...');
      sendRuntimeMessage({ type: 'START_FAVORITES_BATCH', maxPairs });
    },
    onWatchlistScan: (_mode, _presetId, maxPairs) => {
      setSidebarRunning(true);
      updateSidebarStatus('Scanning watchlist with favorites...');
      sendRuntimeMessage({ type: 'START_WATCHLIST_SCAN', maxPairs });
    },
    onAnalyze: () => {
      if (!verifyExtensionContext()) {
        updateAnalyzeStatus('Extension was reloaded — refresh this page (F5), then try again.');
        return;
      }
      switchSidebarTab('analyze');
      setAnalyzing(true);
      updateAnalyzeStatus('Capturing chart and running analysis…');
      sendRuntimeMessage<{ ok?: boolean; error?: string }>({ type: 'ANALYZE_NOW', forceChatGpt: true }, (res, err) => {
        if (res?.ok === false || (err && !isTransientRuntimeError(err))) {
          setAnalyzing(false);
          updateAnalyzeStatus(res?.error || err || 'Analyze failed');
        }
      });
    },
    onStop: () => {
      setSidebarRunning(false);
      sendRuntimeMessage({ type: 'STOP_CYCLE' });
    },
    onPause: () => sendRuntimeMessage({ type: 'PAUSE_BATCH' }),
    onResume: () => sendRuntimeMessage({ type: 'RESUME_BATCH' }),
    onSkip: () => sendRuntimeMessage({ type: 'SKIP_COMBO' }),
    onChatSend: (message) => sendRuntimeMessage({ type: 'CHAT_SEND', message }),
    onExportReport: (format) => sendRuntimeMessage({ type: 'EXPORT_REPORT', format }),
    onGeneratePine: () => sendRuntimeMessage({ type: 'GENERATE_PINE' }),
    onDrawLevels: () => sendRuntimeMessage({ type: 'DRAW_LEVELS', analysisText: lastAnalysisText }),
    onStartDrawingGuide: () => {
      updateGuideStatus('Asking AI to identify chart levels...');
      sendRuntimeMessage({ type: 'START_DRAWING_GUIDE' });
    },
    onGuideFromLastAnalysis: () => {
      if (lastAnalysisText && tryParseAndLaunchGuide(lastAnalysisText, 'chat')) {
        updateGuideStatus('Guide created from last AI response');
        return;
      }
      sendRuntimeMessage({ type: 'GUIDE_FROM_ANALYSIS', analysisText: lastAnalysisText });
    },
    onMultiTfStart: () => {
      if (!verifyExtensionContext()) {
        setSidebarRunning(false);
        updateMultiTfStatus('Extension was reloaded — refresh this page (F5), then try again.');
        return;
      }
      setSidebarRunning(true);
      updateMultiTfStatus('Capturing 1m → 5m → 15m → 1h…');
      sendRuntimeMessage<{ ok?: boolean; error?: string }>({ type: 'START_CYCLE' }, (res, err) => {
        if (isTransientRuntimeError(err)) return;
        if (res?.error || res?.ok === false) {
          setSidebarRunning(false);
          updateMultiTfStatus(res?.error || 'Failed to start 4-TF capture');
        }
      });
    },
    onImportChatGpt: () => {
      updateSidebarStatus('Reading latest ChatGPT response…');
      sendRuntimeMessage<{ ok?: boolean; text?: string; error?: string }>({ type: 'FETCH_CHATGPT_RESPONSE' }, (res) => {
        if (res?.ok && res.text) {
          lastAnalysisText = res.text;
          setLatestAnalysis(res.text, { switchTab: false });
          const paste = document.getElementById('tv-ai-paste-analysis') as HTMLTextAreaElement | null;
          if (paste) paste.value = res.text;
          updateSidebarStatus(`Imported ${res.text.length} chars — extract levels next`);
          switchSidebarTab('multitf');
        } else {
          updateSidebarStatus(res?.error || 'Could not import ChatGPT response');
        }
      });
    },
    onPasteAnalysis: (text: string) => {
      lastAnalysisText = text;
      updateSidebarStatus('Analysis pasted — ready to extract levels');
    },
    onExtractAndGuide: () => {
      const text = lastAnalysisText;
      if (!text) {
        updateSidebarStatus('Import or paste ChatGPT analysis first');
        return;
      }
      if (tryParseAndLaunchGuide(text, 'chat')) {
        updateGuideStatus('Step through each level — click Draw on Chart for horizontal lines');
        switchSidebarTab('guide');
        return;
      }
      sendRuntimeMessage({ type: 'GUIDE_FROM_ANALYSIS', analysisText: text });
    },
    onDrawAllLines: () => {
      const text = lastAnalysisText;
      if (!text) {
        updateSidebarStatus('Import or paste ChatGPT analysis first');
        return;
      }
      sendRuntimeMessage({ type: 'DRAW_LEVELS', analysisText: text });
    },
    onAction: (actionId) => {
      dispatchWorkflowAction(actionId, {
        onBatchStart: (_mode, _presetId, maxPairs) => {
          setSidebarRunning(true);
          updateSidebarStatus('Starting favorites batch test...');
          sendRuntimeMessage({ type: 'START_FAVORITES_BATCH', maxPairs });
        },
        onWatchlistScan: (_mode, _presetId, maxPairs) => {
          setSidebarRunning(true);
          updateSidebarStatus('Scanning watchlist with favorites...');
          sendRuntimeMessage({ type: 'START_WATCHLIST_SCAN', maxPairs });
        },
        onMultiTfStart: () => {
          if (!verifyExtensionContext()) {
            setSidebarRunning(false);
            updateMultiTfStatus('Extension was reloaded — refresh this page (F5), then try again.');
            return;
          }
          setSidebarRunning(true);
          updateMultiTfStatus('Capturing 1m → 5m → 15m → 1h…');
          sendRuntimeMessage<{ ok?: boolean; error?: string }>({ type: 'START_CYCLE' }, (res, err) => {
            if (isTransientRuntimeError(err)) return;
            if (res?.error || res?.ok === false) {
              setSidebarRunning(false);
              updateMultiTfStatus(res?.error || 'Failed to start 4-TF capture');
            }
          });
        },
        onImportChatGpt: () => {
          updateSidebarStatus('Reading latest ChatGPT response…');
          sendRuntimeMessage<{ ok?: boolean; text?: string; error?: string }>({ type: 'FETCH_CHATGPT_RESPONSE' }, (res) => {
            if (res?.ok && res.text) {
              lastAnalysisText = res.text;
              setLatestAnalysis(res.text, { switchTab: false });
              const paste = document.getElementById('tv-ai-paste-analysis') as HTMLTextAreaElement | null;
              if (paste) paste.value = res.text;
              updateSidebarStatus(`Imported ${res.text.length} chars — extract levels next`);
              switchSidebarTab('multitf');
            } else {
              updateSidebarStatus(res?.error || 'Could not import ChatGPT response');
            }
          });
        },
        onExtractAndGuide: () => {
          const text = lastAnalysisText;
          if (!text) {
            updateSidebarStatus('Import or paste ChatGPT analysis first');
            return;
          }
          if (tryParseAndLaunchGuide(text, 'chat')) {
            updateGuideStatus('Step through each level — click Draw on Chart for horizontal lines');
            switchSidebarTab('guide');
            return;
          }
          sendRuntimeMessage({ type: 'GUIDE_FROM_ANALYSIS', analysisText: text });
        },
        onDrawAllLines: () => {
          const text = lastAnalysisText;
          if (!text) {
            updateSidebarStatus('Import or paste ChatGPT analysis first');
            return;
          }
          sendRuntimeMessage({ type: 'DRAW_LEVELS', analysisText: text });
        },
        onDrawLevels: () => sendRuntimeMessage({ type: 'DRAW_LEVELS', analysisText: lastAnalysisText }),
        onStartDrawingGuide: () => {
          updateGuideStatus('Asking AI to identify chart levels...');
          sendRuntimeMessage({ type: 'START_DRAWING_GUIDE' });
        },
        onGuideFromLastAnalysis: () => {
          if (lastAnalysisText && tryParseAndLaunchGuide(lastAnalysisText, 'chat')) {
            updateGuideStatus('Guide created from last AI response');
            return;
          }
          sendRuntimeMessage({ type: 'GUIDE_FROM_ANALYSIS', analysisText: lastAnalysisText });
        },
        onStop: () => {
          setSidebarRunning(false);
          sendRuntimeMessage({ type: 'STOP_CYCLE' });
        },
        onExportReport: (format) => sendRuntimeMessage({ type: 'EXPORT_REPORT', format }),
        onGeneratePine: () => sendRuntimeMessage({ type: 'GENERATE_PINE' }),
        switchTab: switchSidebarTab,
        setAnalyzing,
        setRunning: setSidebarRunning,
        updateStatus: updateSidebarStatus,
        updateAnalyzeStatus,
        updateGuide: updateGuideStatus,
      });
    },
  });
}

chrome.runtime.onMessage.addListener((msg: TradingViewMessage & { type: string; drawingGuide?: DrawingGuide }, _sender, sendResponse) => {
  if (msg.type === 'DO_STEP' && msg.timeframe) {
    switchToTimeframe(msg.timeframe)
      .then(() => sendResponse({ ok: true, timeframe: msg.timeframe }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'APPLY_COMBO' && msg.combo) {
    applyIndicatorCombo(msg.combo, msg.delayMs ?? 2000)
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'APPLY_FAVORITE_COMBO' && msg.combo) {
    applyFavoriteIndicatorCombo(msg.combo, msg.delayMs ?? 2000)
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'READ_FAVORITE_INDICATORS') {
    readFavoriteIndicators()
      .then(indicators => sendResponse({ ok: true, indicators }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'REMOVE_ALL_INDICATORS') {
    removeAllIndicators()
      .then(count => sendResponse({ ok: true, removed: count }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'PING') {
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'GET_CHART_CONTEXT') {
    sendResponse({ ok: true, ...getChartContext() });
    return true;
  }

  if (msg.type === 'CAPTURE_CHART') {
    sendDebugLog(
      'capture.page.request',
      `canvases=${document.querySelectorAll('canvas').length} url=${location.href}`,
    );
    captureChartScreenshot()
      .then(dataUrl => {
        sendDebugLog('capture.page.success', `bytes=${dataUrl.length}`);
        sendResponse({ ok: true, dataUrl });
      })
      .catch(err => {
        const error = err instanceof Error ? err.message : 'Chart capture failed';
        sendDebugLog('capture.page.failed', error);
        sendResponse({ ok: false, error });
      });
    return true;
  }

  if (msg.type === 'SET_CAPTURE_UI_HIDDEN') {
    setExtensionChromeHidden(Boolean(msg.hidden));
    sendDebugLog(
      msg.hidden ? 'capture.ui.hidden_state' : 'capture.ui.restored_state',
      getExtensionChromeState(),
    );
    sendResponse({ ok: true, state: getExtensionChromeState() });
    return true;
  }

  if (msg.type === 'SET_AUTOMATION_UI_DETACHED') {
    setAutomationUiDetached(Boolean(msg.detached));
    sendDebugLog(
      msg.detached ? 'automation.ui.detached_state' : 'automation.ui.attached_state',
      getExtensionChromeState(),
    );
    sendResponse({ ok: true, state: getExtensionChromeState() });
    return true;
  }

  if (msg.type === 'WAIT_CHART_READY') {
    const expected = (msg as { expectedIndicators?: number }).expectedIndicators ?? 2;
    const delayMs = (msg as { delayMs?: number }).delayMs ?? 2000;
    waitForChartReady(expected, delayMs)
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'GET_WATCHLIST') {
    sendResponse({ ok: true, symbols: getWatchlistSymbols() });
    return true;
  }

  if (msg.type === 'SWITCH_SYMBOL' && msg.symbol) {
    switchToSymbol(msg.symbol)
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'LAUNCH_DRAWING_GUIDE' && msg.drawingGuide) {
    launchGuide(msg.drawingGuide);
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'PARSE_GUIDE_LOCALLY') {
    const text = msg.analysisText || lastAnalysisText;
    const ok = tryParseAndLaunchGuide(text, 'chat');
    sendResponse({ ok, error: ok ? undefined : 'Could not extract levels from text' });
    return true;
  }

  if (msg.type === 'CLOSE_DRAWING_GUIDE') {
    closeDrawingGuide();
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'STOP_CYCLE') {
    setSidebarRunning(false);
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'TOGGLE_SIDEBAR') {
    toggleSidebar(msg.open);
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'DRAW_LEVELS') {
    (async () => {
      const text = msg.analysisText || lastAnalysisText;
      if (!text?.trim()) {
        sendResponse({ ok: false, error: 'No analysis text — import ChatGPT or paste analysis first' });
        return;
      }

      lastAnalysisText = text;
      const ctx = getChartContext();
      const guide = parseLevelsFromAI(text, {
        symbol: ctx.symbol,
        timeframe: ctx.timeframe,
        source: 'chat',
      });

      if (guide?.levels.length) {
        launchGuide(guide);
        sendResponse({ ok: true, mode: 'guide', count: guide.levels.length });
        return;
      }

      const prices = parsePriceLevels(text);
      if (!prices.length) {
        sendResponse({ ok: false, error: 'Could not find price levels in the analysis text' });
        return;
      }

      const res = await applyHorizontalLevels(prices);
      updateGuideStatus(`Drew ${res.applied} horizontal line(s) on chart`);
      sendResponse({ ok: true, mode: 'bulk', ...res });
    })();
    return true;
  }

  if (msg.type === 'PASTE_PINE_SCRIPT' && msg.pineScript) {
    import('./tradingview/drawings').then(({ pastePineScript }) =>
      pastePineScript(msg.pineScript!)
        .then(() => sendResponse({ ok: true }))
        .catch(err => sendResponse({ ok: false, error: err.message })),
    );
    return true;
  }

  return false;
});

chrome.runtime.onMessage.addListener((msg: { type: string; chatMessage?: { content: string }; result?: { aiResponse?: string }; drawingGuide?: DrawingGuide }) => {
  const types = ['STATUS', 'BATCH_PROGRESS', 'ANALYSIS_RESULT', 'CYCLE_STOPPED', 'ERROR',
    'CHAT_RESPONSE', 'CHAT_HISTORY', 'PINE_SCRIPT_READY', 'DRAWING_GUIDE_READY', 'DRAWING_GUIDE_STATUS',
    'SCREENSHOT_READY', 'DEBUG_LOG'];
  if (!types.includes(msg.type)) return;

  handleSidebarMessage(msg as any);
  if (msg.type === 'CYCLE_STOPPED') setSidebarRunning(false);
  if (msg.type === 'CHAT_RESPONSE' && msg.chatMessage?.content) {
    lastAnalysisText = msg.chatMessage.content;
    setLatestAnalysis(msg.chatMessage.content, { switchTab: false });
  }
  if (msg.type === 'ANALYSIS_RESULT' && msg.result?.aiResponse) {
    lastAnalysisText = msg.result.aiResponse;
    setLatestAnalysis(msg.result.aiResponse, { switchTab: false });
  }
  if (msg.type === 'DRAWING_GUIDE_READY' && msg.drawingGuide) {
    lastAnalysisText = msg.drawingGuide.summary;
    launchGuide(msg.drawingGuide);
  }
});

function bootstrap(): void {
  initSidebar();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
