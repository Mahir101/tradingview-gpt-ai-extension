import { CHATGPT_TAB_HINT } from './chatgpt-mode';
import type { BackgroundMessage } from '../types';

export const CYCLE_ALARM = 'tv-ai-cycle-step';
export const CYCLE_STATE_KEY = 'tvAiCycleState';
export const TIMEFRAMES = ['1m', '5m', '15m', '1h'] as const;

export type CycleState = {
  tvTabId: number;
  chatTabId: number;
  windowId: number;
  tfIndex: number;
  running: boolean;
};

export type CycleDeps = {
  isActive: () => boolean;
  setActive: (active: boolean) => void;
  getTvTabId: () => number | null;
  setTvTabId: (id: number | null) => void;
  getChatTabId: () => number | null;
  setChatTabId: (id: number | null) => void;
  notifyAll: (msg: BackgroundMessage, tvTabId?: number | null) => Promise<void>;
  switchToTab: (tabId: number) => Promise<void>;
  sendMessageToTab: (tabId: number, message: object, scriptFile?: string, timeoutMs?: number) => Promise<any>;
  captureChart: (tvTabId: number, windowId: number) => Promise<string>;
  pasteIntoChatGpt: (
    tabId: number,
    dataUrl: string,
    prompt: string,
    options?: { timeframe?: string },
  ) => Promise<void>;
  endCycle: (tvTabId: number, error?: string) => Promise<void>;
  delay: (ms: number) => Promise<void>;
  shouldAbort: () => boolean;
};

let cycleAbortRequested = false;

export function requestCycleAbort(): void {
  cycleAbortRequested = true;
}

export async function clearCycleAlarm(): Promise<void> {
  await chrome.alarms.clear(CYCLE_ALARM);
  await chrome.storage.session.remove(CYCLE_STATE_KEY);
}

/** Runs the full 4-TF loop in one job: TV → switch TF → SS → ChatGPT paste → repeat. */
export async function runTimeframeCycle(
  deps: CycleDeps,
  tvTabId: number,
  windowId: number,
  chatTabId: number,
): Promise<void> {
  cycleAbortRequested = false;
  deps.setActive(true);
  deps.setTvTabId(tvTabId);
  deps.setChatTabId(chatTabId);

  const state: CycleState = { tvTabId, chatTabId, windowId, tfIndex: 0, running: true };
  await chrome.storage.session.set({ [CYCLE_STATE_KEY]: state });

  try {
    await deps.switchToTab(chatTabId);
    await deps.sendMessageToTab(chatTabId, { type: 'RESET_MULTITF' }, 'dist/content/chatgpt.js', 12_000).catch(() => {});

    for (let i = 0; i < TIMEFRAMES.length; i++) {
      if (deps.shouldAbort()) throw new Error('Capture stopped');

      const tf = TIMEFRAMES[i];
      const stepLabel = `Step ${i + 1}/${TIMEFRAMES.length}`;
      state.tfIndex = i;
      await chrome.storage.session.set({ [CYCLE_STATE_KEY]: state });

      await deps.notifyAll({
        type: 'STATUS',
        step: `switching_${tf}`,
        timeframe: tf,
        message: stepLabel,
      }, tvTabId);

      await deps.switchToTab(tvTabId);
      await deps.sendMessageToTab(
        tvTabId,
        { type: 'TOGGLE_SIDEBAR', open: false },
        'dist/content/tradingview.js',
        8000,
      ).catch(() => {});

      const step = await deps.sendMessageToTab(
        tvTabId,
        { type: 'DO_STEP', timeframe: tf },
        'dist/content/tradingview.js',
        25_000,
      );
      if (!step?.ok) {
        throw new Error(step?.error || `Failed to switch TradingView to ${tf}`);
      }

      await deps.delay(3200);
      const dataUrl = await deps.captureChart(tvTabId, windowId);

      await deps.sendMessageToTab(
        tvTabId,
        { type: 'TOGGLE_SIDEBAR', open: true },
        'dist/content/tradingview.js',
        8000,
      ).catch(() => {});

      await deps.notifyAll({
        type: 'STATUS',
        step: `copied_${tf}`,
        timeframe: tf,
        message: stepLabel,
      }, tvTabId);

      await deps.notifyAll({
        type: 'STATUS',
        step: `pasting_${tf}`,
        timeframe: tf,
        message: stepLabel,
      }, tvTabId);

      await deps.switchToTab(chatTabId);
      await deps.pasteIntoChatGpt(chatTabId, dataUrl, '', { timeframe: tf });

      if (i < TIMEFRAMES.length - 1) {
        await deps.delay(600);
      }
    }

    if (deps.shouldAbort()) throw new Error('Capture stopped');

    await deps.switchToTab(chatTabId);
    await deps.delay(1500);

    const sent = await deps.sendMessageToTab(
      chatTabId,
      { type: 'SEND_ENTER' },
      'dist/content/chatgpt.js',
      30_000,
    );
    if (!sent?.ok) throw new Error(sent?.error || 'Failed to send message in ChatGPT');

    await deps.notifyAll({ type: 'STATUS', step: 'chatgpt_ready' }, tvTabId);
    await deps.notifyAll({
      type: 'CHAT_RESPONSE',
      chatMessage: {
        role: 'assistant',
        content: '4 timeframe screenshots sent to ChatGPT. Wait for the reply, then click **Import ChatGPT response** in the Multi-TF tab to extract key levels and draw horizontal lines.',
        timestamp: Date.now(),
      },
    }, tvTabId);
    await deps.notifyAll({ type: 'STATUS', step: 'complete' }, tvTabId);

    state.running = false;
    await chrome.storage.session.set({ [CYCLE_STATE_KEY]: state });
    await deps.endCycle(tvTabId);
  } catch (err) {
    state.running = false;
    await chrome.storage.session.set({ [CYCLE_STATE_KEY]: state }).catch(() => {});
    const message = err instanceof Error ? err.message : '4-TF capture failed';
    await deps.endCycle(tvTabId, message);
    throw err;
  } finally {
    deps.setActive(false);
    deps.setTvTabId(null);
    deps.setChatTabId(null);
    cycleAbortRequested = false;
    await clearCycleAlarm();
  }
}

/** @deprecated Alarms are no longer used — kept so old listeners do not throw. */
export async function beginTimeframeCycle(
  deps: CycleDeps,
  tvTabId: number,
  windowId: number,
  chatTabId: number,
): Promise<void> {
  await runTimeframeCycle(deps, tvTabId, windowId, chatTabId);
}

export function registerCycleAlarmListener(_deps: CycleDeps): void {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === CYCLE_ALARM) {
      chrome.alarms.clear(CYCLE_ALARM);
    }
  });
}

export { CHATGPT_TAB_HINT };