import type { BatchMode } from '../../types';
import { isTransientRuntimeError, sendRuntimeMessage, verifyExtensionContext } from '../extension-runtime';
import { WORKFLOW_ACTIONS } from '../../config/workflow-actions';
import type { AnalysisType } from '../../config/analysis-prompts';
import { closeDrawingGuide } from './drawing-guide';
import { removeAllIndicators } from './indicators';

export type DispatchContext = {
  onBatchStart: (mode: BatchMode, presetId: string, maxPairs?: number) => void;
  onWatchlistScan: (mode: BatchMode, presetId: string, maxPairs?: number) => void;
  onMultiTfStart: () => void;
  onImportChatGpt: () => void;
  onExtractAndGuide: () => void;
  onDrawAllLines: () => void;
  onDrawLevels: () => void;
  onStartDrawingGuide: () => void;
  onGuideFromLastAnalysis: () => void;
  onStop: () => void;
  onExportReport: (format: 'markdown' | 'html') => void;
  onGeneratePine: () => void;
  switchTab: (tab: string) => void;
  setAnalyzing: (analyzing: boolean) => void;
  setRunning: (running: boolean) => void;
  updateStatus: (text: string) => void;
  updateAnalyzeStatus: (text: string) => void;
  updateGuide: (text: string) => void;
};

function getBatchConfig(): { mode: BatchMode; presetId: string; maxPairs: number } {
  const n = Number((document.getElementById('tv-ai-max-pairs') as HTMLInputElement | null)?.value);
  return {
    mode: 'full-batch',
    presetId: 'favorites',
    maxPairs: Number.isFinite(n) && n > 0 ? Math.floor(n) : 100,
  };
}

function reportStatus(ctx: DispatchContext, text: string, analyze = false): void {
  if (analyze) ctx.updateAnalyzeStatus(text);
  ctx.updateStatus(text);
}

function sendBgMessage<T extends { ok?: boolean; error?: string }>(
  message: object,
  ctx: DispatchContext,
  onFail?: (error: string) => void,
  analyze = false,
): void {
  if (!verifyExtensionContext()) {
    const hint = 'Extension was reloaded — refresh this TradingView page (F5), then try again.';
    reportStatus(ctx, hint, analyze);
    onFail?.(hint);
    return;
  }

  sendRuntimeMessage<T>(message, (res, err) => {
    if (err && !isTransientRuntimeError(err)) {
      const msg = err || res?.error || 'Request failed';
      reportStatus(ctx, msg, analyze);
      onFail?.(msg);
      return;
    }
    if (isTransientRuntimeError(err)) return;
    if (res?.ok === false) {
      const msg = res.error || 'Request failed';
      reportStatus(ctx, msg, analyze);
      onFail?.(msg);
    }
  });
}

export function dispatchWorkflowAction(actionId: string, ctx: DispatchContext): void {
  const action = WORKFLOW_ACTIONS.find(a => a.id === actionId);
  if (!action) return;

  if (!verifyExtensionContext()) {
    ctx.updateStatus('Extension was reloaded — refresh this TradingView page (F5), then try again.');
    return;
  }

  if (action.id.startsWith('analyze-')) {
    ctx.switchTab('analyze');
    const type = (action.analysisType || 'standard') as AnalysisType;
    ctx.setAnalyzing(true);
    reportStatus(ctx, 'Capturing chart and running analysis…', true);
    const messageType = action.id === 'analyze-and-guide' ? 'ANALYZE_AND_GUIDE' : 'ANALYZE_NOW';
    sendBgMessage<{ ok?: boolean; error?: string }>(
      { type: messageType, analysisType: type, forceChatGpt: true },
      ctx,
      () => ctx.setAnalyzing(false),
      true,
    );
    return;
  }

  switch (action.id) {
    case 'multitf-start':
      ctx.switchTab('multitf');
      ctx.onMultiTfStart();
      break;
    case 'import-chatgpt':
      ctx.switchTab('multitf');
      ctx.onImportChatGpt();
      break;
    case 'screenshot':
      ctx.updateStatus('Capturing screenshot…');
      sendBgMessage({ type: 'CAPTURE_SCREENSHOT' }, ctx);
      break;
    case 'batch-start': {
      const { mode, presetId, maxPairs } = getBatchConfig();
      ctx.switchTab('batch');
      ctx.setRunning(true);
      ctx.onBatchStart(mode, presetId, maxPairs);
      break;
    }
    case 'watchlist-scan': {
      const { mode, presetId, maxPairs } = getBatchConfig();
      ctx.switchTab('batch');
      ctx.setRunning(true);
      ctx.onWatchlistScan(mode, presetId, maxPairs);
      break;
    }
    case 'remove-indicators':
      ctx.updateStatus('Removing indicators…');
      removeAllIndicators()
        .then(count => ctx.updateStatus(`Removed ${count} indicator(s)`))
        .catch(() => ctx.updateStatus('Remove failed'));
      break;
    case 'drawing-guide':
      ctx.switchTab('guide');
      ctx.onStartDrawingGuide();
      break;
    case 'guide-from-analysis':
      ctx.switchTab('guide');
      ctx.onGuideFromLastAnalysis();
      break;
    case 'draw-all-lines':
    case 'draw-levels':
      ctx.switchTab('guide');
      ctx.onDrawAllLines();
      break;
    case 'close-guide':
      closeDrawingGuide();
      ctx.updateGuide('Guide closed');
      break;
    case 'open-chat':
      ctx.switchTab('chat');
      break;
    case 'clear-chat':
      sendRuntimeMessage({ type: 'CLEAR_CHAT_HISTORY' }, () => {
        ctx.updateStatus('Chat history cleared');
      });
      break;
    case 'export-md':
      ctx.onExportReport('markdown');
      break;
    case 'export-html':
      ctx.onExportReport('html');
      break;
    case 'gen-pine':
      ctx.switchTab('tools');
      ctx.onGeneratePine();
      break;
    case 'open-settings':
      ctx.updateStatus('Popup → Settings. Multi-TF only needs chatgpt.com open, not an API key.');
      break;
    case 'stop-all':
      ctx.onStop();
      ctx.setAnalyzing(false);
      break;
    default:
      break;
  }
}
