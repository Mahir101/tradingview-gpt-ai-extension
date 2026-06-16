import { analyzeWithAI } from './ai-client';
import { useChatGptPaste } from './chatgpt-mode';
import { summaryPromptFromResults } from './report-generator';
import { generateCombos } from '../config/combo-generator';
import { getPresetById } from '../config/indicator-presets';
import { comboPromptVars, fillPromptTemplate } from '../config/prompt-templates';
import { getSettings } from '../storage/settings';
import { saveBatchResult, startNewBatchSession, getBatchResults } from '../storage/results-store';
import type { AnalysisResult, BackgroundMessage, BatchMode, ExtensionSettings, IndicatorCombo, IndicatorDef } from '../types';

export interface BatchRunnerDeps {
  sendToTradingView: (tabId: number, message: object) => Promise<any>;
  captureTab: (tvTabId: number, windowId: number) => Promise<string>;
  pasteToChat: (
    tabId: number,
    dataUrl: string,
    prompt: string,
    options?: { autoSend?: boolean },
  ) => Promise<void>;
  notify: (msg: BackgroundMessage) => void | Promise<void>;
  switchToTab: (tabId: number) => Promise<void>;
  downloadReport?: (content: string, filename: string, mime: string) => Promise<void>;
}

export class BatchRunner {
  private active = false;
  private paused = false;
  private skipRequested = false;
  private currentIndex = 0;

  constructor(private deps: BatchRunnerDeps) {}

  isRunning(): boolean {
    return this.active;
  }

  stop(): void {
    this.active = false;
    this.paused = false;
  }

  pause(): void { this.paused = true; }
  resume(): void { this.paused = false; }
  skip(): void { this.skipRequested = true; }

  async run(
    tvTabId: number,
    chatTabId: number | null,
    windowId: number,
    mode: BatchMode,
    presetId: string,
    options?: { symbols?: string[] },
  ): Promise<void> {
    if (this.active) throw new Error('Batch already running');

    const preset = getPresetById(presetId);
    if (!preset) throw new Error(`Preset not found: ${presetId}`);

    const settings = await getSettings();
    const combos = generateCombos(preset.indicators, mode, { maxCombos: 30 });
    if (!combos.length) throw new Error('No indicator combinations to test');

    const symbols = options?.symbols?.length ? options.symbols : [null];

    this.active = true;
    this.paused = false;
    await startNewBatchSession();

    try {
      for (const symbol of symbols) {
        if (!this.active) break;

        if (symbol) {
          this.deps.notify({ type: 'STATUS', step: `switching_symbol_${symbol}`, symbol });
          await this.deps.switchToTab(tvTabId);
          const sw = await this.deps.sendToTradingView(tvTabId, { type: 'SWITCH_SYMBOL', symbol });
          if (!sw?.ok) {
            this.deps.notify({ type: 'STATUS', step: `skipped_symbol_${symbol}` });
            continue;
          }
          await sleep(settings.switchDelayMs + 1000);
        }

        await this.runCombos(tvTabId, chatTabId, windowId, combos, settings);
      }

      const results = await getBatchResults();
      if (results.length && !useChatGptPaste(settings)) {
        await this.generateBatchSummary(results, settings, chatTabId);
      }

      this.deps.notify({ type: 'STATUS', step: 'batch_complete' });
    } finally {
      this.active = false;
      this.deps.notify({ type: 'CYCLE_STOPPED' });
    }
  }

  async runFavorites(
    tvTabId: number,
    chatTabId: number | null,
    windowId: number,
    indicators: IndicatorDef[],
    options?: { symbols?: string[]; maxPairs?: number },
  ): Promise<void> {
    if (this.active) throw new Error('Batch already running');
    if (indicators.length < 2) throw new Error('At least 2 favorite indicators are required');

    const settings = await getSettings();
    const combos = generateCombos(indicators, 'full-batch', { maxCombos: options?.maxPairs ?? 100 });
    if (!combos.length) throw new Error('No favorite indicator pairs to test');

    const symbols = options?.symbols?.length ? options.symbols : [null];

    this.active = true;
    this.paused = false;
    await startNewBatchSession();

    try {
      for (const symbol of symbols) {
        if (!this.active) break;

        if (symbol) {
          this.deps.notify({ type: 'STATUS', step: `switching_symbol_${symbol}`, symbol });
          await this.deps.switchToTab(tvTabId);
          const sw = await this.deps.sendToTradingView(tvTabId, { type: 'SWITCH_SYMBOL', symbol });
          if (!sw?.ok) {
            this.deps.notify({ type: 'STATUS', step: `skipped_symbol_${symbol}` });
            continue;
          }
          await sleep(settings.switchDelayMs + 1000);
        }

        await this.runCombos(tvTabId, chatTabId, windowId, combos, settings, 'APPLY_FAVORITE_COMBO');
      }

      const results = await getBatchResults();
      if (results.length && !useChatGptPaste(settings)) {
        await this.generateBatchSummary(results, settings, chatTabId);
      }

      this.deps.notify({ type: 'STATUS', step: 'batch_complete' });
    } finally {
      this.active = false;
      this.deps.notify({ type: 'CYCLE_STOPPED' });
    }
  }

  private async runCombos(
    tvTabId: number,
    chatTabId: number | null,
    windowId: number,
    combos: IndicatorCombo[],
    settings: ExtensionSettings,
    applyType: 'APPLY_COMBO' | 'APPLY_FAVORITE_COMBO' = 'APPLY_COMBO',
  ): Promise<void> {
    for (let i = 0; i < combos.length; i++) {
      if (!this.active) break;

      while (this.paused && this.active) await sleep(300);
      if (!this.active) break;
      if (this.skipRequested) { this.skipRequested = false; continue; }

      this.currentIndex = i;
      const combo = combos[i];

      this.deps.notify({
        type: 'BATCH_PROGRESS',
        currentIndex: i + 1,
        total: combos.length,
        combo,
        step: `testing_${combo.id}`,
      });

      await this.deps.switchToTab(tvTabId);

      try {
        const applyResponse = await this.deps.sendToTradingView(tvTabId, {
          type: applyType,
          combo,
          delayMs: settings.switchDelayMs,
        });

        if (!applyResponse?.ok) {
          throw new Error(applyResponse?.error || 'Could not apply indicator pair');
        }

        const ready = await this.deps.sendToTradingView(tvTabId, {
          type: 'WAIT_CHART_READY',
          expectedIndicators: combo.indicators.length,
          delayMs: settings.switchDelayMs,
        });
        if (!ready?.ok) throw new Error(ready?.error || 'Chart did not become ready');
        await sleep(400);

        const context = await this.deps.sendToTradingView(tvTabId, { type: 'GET_CHART_CONTEXT' });
        const dataUrl = await this.deps.captureTab(tvTabId, windowId);

        const ind1 = combo.indicators[0]?.name ?? '';
        const ind2 = combo.indicators[1]?.name;
        const prompt = fillPromptTemplate(
          settings.analysisPromptTemplate,
          comboPromptVars(ind1, ind2, context),
        );

        const result: AnalysisResult = {
          id: `${combo.id}-${Date.now()}`,
          combo,
          symbol: context?.symbol ?? 'Unknown',
          timeframe: context?.timeframe ?? 'Unknown',
          screenshotDataUrl: dataUrl,
          timestamp: Date.now(),
        };

        if (chatTabId && useChatGptPaste(settings)) {
          await this.deps.switchToTab(chatTabId);
          await this.deps.pasteToChat(chatTabId, dataUrl, prompt, { autoSend: true });
          result.aiResponse = `Sent to ChatGPT — ${combo.label}`;
        } else {
          this.deps.notify({ type: 'STATUS', step: `analyzing_${combo.id}` });
          try {
            const ai = await analyzeWithAI(settings, prompt, dataUrl);
            result.aiResponse = ai.text;
            result.score = ai.score;
          } catch (err) {
            result.aiResponse = `AI error: ${err instanceof Error ? err.message : 'unknown'}`;
          }
        }

        await saveBatchResult(result);
        this.deps.notify({ type: 'ANALYSIS_RESULT', result });
      } catch (err) {
        const result: AnalysisResult = {
          id: `${combo.id}-${Date.now()}`,
          combo,
          symbol: 'Unknown',
          timeframe: 'Unknown',
          aiResponse: `Batch error: ${err instanceof Error ? err.message : 'unknown'}`,
          timestamp: Date.now(),
        };
        await saveBatchResult(result);
        this.deps.notify({ type: 'STATUS', step: `skipped_${combo.id}`, error: result.aiResponse });
        this.deps.notify({ type: 'ANALYSIS_RESULT', result });
      }
    }
  }

  private async generateBatchSummary(
    results: AnalysisResult[],
    settings: ExtensionSettings,
    chatTabId: number | null,
  ): Promise<void> {
    const summaryPrompt = summaryPromptFromResults(results);
    try {
      const ai = await analyzeWithAI(settings, summaryPrompt);
      this.deps.notify({
        type: 'CHAT_RESPONSE',
        chatMessage: { role: 'assistant', content: `**Batch Summary**\n\n${ai.text}`, timestamp: Date.now() },
      });
    } catch {
      // non-fatal
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}
