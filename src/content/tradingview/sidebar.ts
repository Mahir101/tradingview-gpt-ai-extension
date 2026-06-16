import { ANALYSIS_TYPE_LABELS, type AnalysisType } from '../../config/analysis-prompts';
import { ACTION_CATEGORIES, getActionsByCategory } from '../../config/workflow-actions';
import type { AnalysisResult, BackgroundMessage, BatchMode, ChatMessage, DebugLogEntry, ExtensionSettings, IndicatorDef } from '../../types';
import { getChartContext } from './indicators';
import { copyToClipboard, renderMarkdown } from './markdown';
import { formatStatusStep } from './timing';

const SIDEBAR_ID = 'tv-ai-lab-sidebar';
const TOGGLE_ID = 'tv-ai-lab-toggle';
const RESIZE_ID = 'tv-ai-lab-resize';
const MIN_WIDTH = 280;
const MAX_WIDTH = 420;

let sidebarRoot: HTMLElement | null = null;
let toggleBtn: HTMLButtonElement | null = null;
let activeTab = 'actions';
let chatHistory: ChatMessage[] = [];
let batchResults: AnalysisResult[] = [];
let favoriteIndicators: IndicatorDef[] = [];
let favoriteIndicatorsRefreshedAt: number | undefined;
let latestAnalysis = '';
let debugLogs: DebugLogEntry[] = [];
let automationUiDetached = false;
let resultsSortByScore = true;
let saveWidthTimer: ReturnType<typeof setTimeout> | null = null;

type Handlers = {
  onBatchStart: (mode: BatchMode, presetId: string, maxPairs?: number) => void;
  onWatchlistScan: (mode: BatchMode, presetId: string, maxPairs?: number) => void;
  onAnalyze: () => void;
  onStop: () => void;
  onPause: () => void;
  onResume: () => void;
  onSkip: () => void;
  onChatSend: (message: string) => void;
  onExportReport: (format: 'markdown' | 'html') => void;
  onGeneratePine: () => void;
  onDrawLevels: () => void;
  onStartDrawingGuide: () => void;
  onGuideFromLastAnalysis: () => void;
  onMultiTfStart: () => void;
  onImportChatGpt: () => void;
  onPasteAnalysis: (text: string) => void;
  onExtractAndGuide: () => void;
  onDrawAllLines: () => void;
  onAction: (actionId: string) => void;
};

let handlers: Handlers | null = null;

function injectStyles(): void {
  if (document.getElementById('tv-ai-lab-styles')) return;
  const style = document.createElement('style');
  style.id = 'tv-ai-lab-styles';
  style.textContent = `
    #${SIDEBAR_ID} {
      --tv-ai-sidebar-width: 320px;
      position: fixed; top: 0; right: 0; width: var(--tv-ai-sidebar-width); height: 100vh;
      background: #131722; color: #d1d4dc; z-index: 999999;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 13px; border-left: 1px solid #2a2e39;
      display: flex; flex-direction: column; box-shadow: -4px 0 24px rgba(0,0,0,.4);
      transition: transform .25s ease;
    }
    #${SIDEBAR_ID}.collapsed {
      transform: translateX(100%);
      pointer-events: none;
    }
    #${RESIZE_ID} {
      position: absolute; left: 0; top: 0; width: 5px; height: 100%; cursor: ew-resize; z-index: 2;
    }
    #${RESIZE_ID}:hover { background: #2962ff44; }
    #${TOGGLE_ID} {
      position: fixed; top: 50%; right: 0; transform: translateY(-50%);
      z-index: 999998; background: #2962ff; color: #fff; border: 0;
      border-radius: 8px 0 0 8px; padding: 10px 8px; cursor: pointer;
      font-size: 12px; font-weight: 700; display: flex; align-items: center; gap: 4px;
      box-shadow: -2px 0 12px rgba(41,98,255,.35); transition: opacity .2s, transform .2s;
    }
    #${TOGGLE_ID}:hover { background: #1e53e5; }
    #${TOGGLE_ID}.hidden { opacity: 0; pointer-events: none; transform: translateY(-50%) translateX(8px); }
    #${TOGGLE_ID} .toggle-icon { font-size: 14px; line-height: 1; }
    #${SIDEBAR_ID} .header {
      padding: 12px 14px; border-bottom: 1px solid #2a2e39; flex-shrink: 0;
      position: relative; z-index: 3;
    }
    #${SIDEBAR_ID} .header-top { display: flex; justify-content: space-between; align-items: flex-start; }
    #${SIDEBAR_ID} .header h2 { font-size: 14px; font-weight: 600; margin: 0; color: #fff; }
    #${SIDEBAR_ID} .header .sub { font-size: 11px; color: #787b86; display: block; margin-top: 2px; }
    #${SIDEBAR_ID} .badge-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
    #${SIDEBAR_ID} .nav-tabs { display: flex; gap: 2px; margin-top: 10px; }
    #${SIDEBAR_ID} .nav-tab {
      flex: 1; padding: 6px; border: 0; background: #1e222d; color: #787b86;
      font-size: 11px; cursor: pointer; border-radius: 4px; transition: background .15s;
    }
    #${SIDEBAR_ID} .nav-tab:hover { color: #d1d4dc; }
    #${SIDEBAR_ID} .nav-tab.active { background: #2962ff; color: #fff; font-weight: 600; }
    #${SIDEBAR_ID} .body { flex: 1; overflow-y: auto; padding: 12px 14px; }
    #${SIDEBAR_ID} .tab-panel { display: none; }
    #${SIDEBAR_ID} .tab-panel.active { display: block; }
    #${SIDEBAR_ID} .section { margin-bottom: 14px; }
    #${SIDEBAR_ID} .section-title {
      font-size: 10px; text-transform: uppercase; letter-spacing: .6px;
      color: #787b86; margin-bottom: 6px; font-weight: 600;
      display: flex; justify-content: space-between; align-items: center;
    }
    #${SIDEBAR_ID} select, #${SIDEBAR_ID} input, #${SIDEBAR_ID} textarea, #${SIDEBAR_ID} button.lab-btn {
      width: 100%; padding: 8px 10px; border-radius: 6px;
      border: 1px solid #2a2e39; background: #1e222d; color: #d1d4dc;
      font-size: 12px; margin-bottom: 6px; box-sizing: border-box;
    }
    #${SIDEBAR_ID} button.lab-btn { cursor: pointer; transition: opacity .15s, background .15s; }
    #${SIDEBAR_ID} button.lab-btn:hover:not(:disabled) { filter: brightness(1.08); }
    #${SIDEBAR_ID} button.lab-btn.primary { background: #2962ff; border-color: #2962ff; color: #fff; font-weight: 600; padding: 11px 10px; font-size: 13px; }
    #${SIDEBAR_ID} button.lab-btn.secondary { background: #2a2e39; border-color: #363a45; }
    #${SIDEBAR_ID} button.lab-btn.danger { background: #f23645; border-color: #f23645; color: #fff; }
    #${SIDEBAR_ID} button.lab-btn.ghost { background: transparent; border-color: #2a2e39; color: #787b86; font-size: 11px; padding: 6px 8px; }
    #${SIDEBAR_ID} button.lab-btn:disabled { opacity: .45; cursor: not-allowed; }
    #${SIDEBAR_ID} .btn-row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    #${SIDEBAR_ID} .btn-row button { margin-bottom: 0; }
    #${SIDEBAR_ID} .btn-row.triple { grid-template-columns: 1fr 1fr 1fr; }
    #${SIDEBAR_ID} .progress-bar { height: 4px; background: #2a2e39; border-radius: 2px; overflow: hidden; margin: 8px 0; }
    #${SIDEBAR_ID} .progress-fill { height: 100%; background: linear-gradient(90deg, #2962ff, #089981); transition: width .3s; }
    #${SIDEBAR_ID} .status { font-size: 12px; color: #787b86; line-height: 1.5; min-height: 18px; }
    #${SIDEBAR_ID} .status.running::before {
      content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 50%;
      background: #2962ff; margin-right: 6px; animation: tv-ai-pulse 1s infinite;
    }
    @keyframes tv-ai-pulse { 0%,100% { opacity: .35; } 50% { opacity: 1; } }
    #${SIDEBAR_ID} .status.paused { color: #ff9800; }
    #${SIDEBAR_ID} .onboarding {
      background: linear-gradient(135deg, #2962ff18, #131722);
      border: 1px solid #2962ff55; border-radius: 8px; padding: 12px; margin-bottom: 12px;
    }
    #${SIDEBAR_ID} .onboarding h3 { font-size: 12px; color: #fff; margin: 0 0 8px; }
    #${SIDEBAR_ID} .onboarding-step { display: flex; gap: 8px; font-size: 11px; color: #787b86; margin-bottom: 6px; align-items: flex-start; }
    #${SIDEBAR_ID} .onboarding-step.done { color: #089981; }
    #${SIDEBAR_ID} .onboarding-step .num {
      width: 18px; height: 18px; border-radius: 50%; background: #2a2e39; color: #d1d4dc;
      font-size: 10px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex-shrink: 0;
    }
    #${SIDEBAR_ID} .onboarding-step.done .num { background: #08998133; color: #089981; }
    #${SIDEBAR_ID} .onboarding-actions { display: flex; gap: 6px; margin-top: 8px; }
    #${SIDEBAR_ID} .onboarding-actions button { margin-bottom: 0; flex: 1; }
    #${SIDEBAR_ID} .provider-badge, #${SIDEBAR_ID} .chart-badge {
      display: inline-block; background: #1e222d; border: 1px solid #2a2e39;
      padding: 2px 8px; border-radius: 4px; font-size: 10px; color: #787b86;
    }
    #${SIDEBAR_ID} .chart-badge { color: #d1d4dc; }
    #${SIDEBAR_ID} .chat-messages {
      height: 360px; overflow-y: auto; background: #1e222d; border-radius: 8px;
      padding: 10px; margin-bottom: 8px; display: flex; flex-direction: column; gap: 8px;
    }
    #${SIDEBAR_ID} .chat-msg {
      padding: 10px; border-radius: 8px; font-size: 12px; line-height: 1.55; max-width: 96%;
      word-break: break-word;
    }
    #${SIDEBAR_ID} .chat-msg.user { background: #2962ff28; align-self: flex-end; border: 1px solid #2962ff44; }
    #${SIDEBAR_ID} .chat-msg.assistant { background: #2a2e39; align-self: flex-start; }
    #${SIDEBAR_ID} .chat-msg .role { font-size: 10px; color: #787b86; margin-bottom: 4px; font-weight: 600; }
    #${SIDEBAR_ID} .chat-msg .md-body p { margin: 0 0 6px; }
    #${SIDEBAR_ID} .chat-msg .md-body p:last-child { margin-bottom: 0; }
    #${SIDEBAR_ID} .chat-msg .md-h1, #${SIDEBAR_ID} .chat-msg .md-h2, #${SIDEBAR_ID} .chat-msg .md-h3 {
      font-weight: 600; color: #fff; margin: 4px 0 6px;
    }
    #${SIDEBAR_ID} .chat-msg .md-h1 { font-size: 13px; }
    #${SIDEBAR_ID} .chat-msg .md-h2 { font-size: 12px; }
    #${SIDEBAR_ID} .chat-msg .md-h3 { font-size: 12px; color: #d1d4dc; }
    #${SIDEBAR_ID} .chat-msg code {
      background: #131722; padding: 1px 4px; border-radius: 3px; font-size: 11px; color: #089981;
    }
    #${SIDEBAR_ID} .chat-msg .md-list { margin: 4px 0 6px 16px; padding: 0; }
    #${SIDEBAR_ID} .chat-msg .md-list li { margin-bottom: 3px; }
    #${SIDEBAR_ID} .chat-msg-actions { display: flex; gap: 6px; margin-top: 8px; }
    #${SIDEBAR_ID} .chat-msg-actions button {
      flex: 1; margin: 0; padding: 5px 8px; font-size: 10px; border-radius: 5px;
      background: #131722; border: 1px solid #2a2e39; color: #787b86; cursor: pointer;
    }
    #${SIDEBAR_ID} .chat-msg-actions button:hover { color: #d1d4dc; border-color: #2962ff; }
    #${SIDEBAR_ID} .chat-input-row { display: flex; gap: 6px; }
    #${SIDEBAR_ID} .chat-input-row textarea { flex: 1; resize: none; height: 56px; margin-bottom: 0; }
    #${SIDEBAR_ID} .chat-input-row button { width: auto; padding: 8px 14px; margin-bottom: 0; align-self: flex-end; }
    #${SIDEBAR_ID} .results-log { max-height: 280px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
    #${SIDEBAR_ID} .result-card {
      background: #1e222d; border: 1px solid #2a2e39; border-radius: 8px; padding: 10px; font-size: 12px;
    }
    #${SIDEBAR_ID} .result-card.expanded { border-color: #2962ff44; }
    #${SIDEBAR_ID} .result-card-header { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    #${SIDEBAR_ID} .result-card .combo { color: #2962ff; font-weight: 600; font-size: 12px; }
    #${SIDEBAR_ID} .score-pill {
      background: #08998122; color: #089981; border: 1px solid #08998144;
      padding: 2px 8px; border-radius: 10px; font-size: 10px; font-weight: 700; flex-shrink: 0;
    }
    #${SIDEBAR_ID} .score-pill.low { background: #f2364522; color: #f23645; border-color: #f2364544; }
    #${SIDEBAR_ID} .result-meta { color: #787b86; font-size: 10px; margin: 4px 0 6px; }
    #${SIDEBAR_ID} .result-body { color: #d1d4dc; line-height: 1.5; font-size: 11px; }
    #${SIDEBAR_ID} .result-body.collapsed {
      display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
    }
    #${SIDEBAR_ID} .result-thumb {
      width: 100%; max-height: 72px; object-fit: cover; border-radius: 6px; margin: 6px 0;
      border: 1px solid #2a2e39; cursor: pointer;
    }
    #${SIDEBAR_ID} .result-actions { display: flex; gap: 6px; margin-top: 8px; }
    #${SIDEBAR_ID} .result-actions button {
      flex: 1; margin: 0; padding: 5px; font-size: 10px; border-radius: 5px;
      background: #131722; border: 1px solid #2a2e39; color: #787b86; cursor: pointer;
    }
    #${SIDEBAR_ID} .result-actions button:hover { color: #2962ff; border-color: #2962ff; }
    #${SIDEBAR_ID} .results-empty { color: #787b86; font-size: 12px; text-align: center; padding: 16px 8px; }
    #${SIDEBAR_ID} button.close-btn {
      all: unset;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      min-width: 30px;
      cursor: pointer;
      color: #787b86;
      font-size: 22px;
      line-height: 1;
      border-radius: 6px;
      flex-shrink: 0;
      position: relative;
      z-index: 5;
      -webkit-appearance: none;
      appearance: none;
      -webkit-tap-highlight-color: transparent;
    }
    #${SIDEBAR_ID} button.close-btn:hover { color: #ffffff; background: #2a2e39; }
    #${SIDEBAR_ID} button.close-btn:focus,
    #${SIDEBAR_ID} button.close-btn:focus-visible,
    #${SIDEBAR_ID} button.close-btn:active {
      outline: none;
      box-shadow: none;
      color: #ffffff;
      background: #2a2e39;
    }
    #${SIDEBAR_ID} .guide-promo {
      background: linear-gradient(135deg, #2962ff18, #08998112);
      border: 1px solid #2962ff33; border-radius: 8px; padding: 12px; margin-bottom: 12px;
    }
    #${SIDEBAR_ID} .guide-promo h3 { font-size: 13px; color: #fff; margin: 0 0 6px; }
    #${SIDEBAR_ID} .guide-promo p { font-size: 11px; color: #787b86; line-height: 1.5; margin: 0; }
    #${SIDEBAR_ID} .guide-level-list { max-height: 200px; overflow-y: auto; }
    #${SIDEBAR_ID} .guide-level-item {
      display: flex; align-items: center; gap: 8px; padding: 6px 8px;
      background: #1e222d; border-radius: 6px; margin-bottom: 4px; font-size: 12px;
    }
    #${SIDEBAR_ID} .guide-level-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
    #${SIDEBAR_ID} .run-controls { margin-top: 4px; }
    #${SIDEBAR_ID} .workflow-card {
      background: #1e222d; border: 1px solid #2a2e39; border-radius: 8px;
      padding: 12px; margin-bottom: 12px;
    }
    #${SIDEBAR_ID} .workflow-card h3 { font-size: 12px; color: #fff; margin: 0 0 8px; }
    #${SIDEBAR_ID} .workflow-steps { margin: 0; padding-left: 18px; font-size: 11px; color: #787b86; line-height: 1.55; }
    #${SIDEBAR_ID} .workflow-steps li { margin-bottom: 4px; }
    #${SIDEBAR_ID} .workflow-steps li.active { color: #2962ff; font-weight: 600; }
    #${SIDEBAR_ID} .workflow-steps li.done { color: #089981; }
    #${SIDEBAR_ID} #tv-ai-paste-analysis { min-height: 80px; font-size: 11px; resize: vertical; }
    #${SIDEBAR_ID} .analysis-panel {
      background: #1e222d; border: 1px solid #2a2e39; border-radius: 8px;
      padding: 12px; min-height: 200px; max-height: 420px; overflow-y: auto;
      font-size: 12px; line-height: 1.55;
    }
    #${SIDEBAR_ID} .analysis-panel.empty { color: #787b86; display: flex; align-items: center; justify-content: center; text-align: center; padding: 24px; }
    #${SIDEBAR_ID} .analysis-panel .md-body p { margin: 0 0 8px; }
    #${SIDEBAR_ID} .analysis-panel .md-h2, #${SIDEBAR_ID} .analysis-panel .md-h3 { color: #fff; font-weight: 600; margin: 8px 0 4px; }
    #${SIDEBAR_ID} .analysis-panel code { background: #131722; padding: 1px 4px; border-radius: 3px; color: #089981; }
    #${SIDEBAR_ID} .analysis-meta { font-size: 10px; color: #787b86; margin-bottom: 8px; }
    #${SIDEBAR_ID} .debug-log {
      max-height: 180px; overflow: auto; white-space: pre-wrap; word-break: break-word;
      background: #080b12; border: 1px solid #2a2e39; border-radius: 6px;
      padding: 8px; color: #aab0bd; font: 10px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    #${SIDEBAR_ID} .analyze-hero { margin-bottom: 12px; }
    #${SIDEBAR_ID} #tv-panel-actions {
      color: #d1d4dc;
    }
    #${SIDEBAR_ID} #tv-panel-actions ::selection {
      background: #2962ff;
      color: #ffffff;
    }
    #${SIDEBAR_ID} .action-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    #${SIDEBAR_ID} button.action-card {
      all: unset;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      text-align: left;
      width: 100%;
      padding: 10px;
      margin: 0;
      cursor: pointer;
      font-family: inherit;
      background: #131722;
      border: 1px solid #2a2e39;
      border-radius: 8px;
      -webkit-appearance: none;
      appearance: none;
      -webkit-tap-highlight-color: transparent;
      user-select: none;
      transition: border-color .15s ease;
    }
    #${SIDEBAR_ID} button.action-card:hover {
      border-color: #2962ff;
      background: #131722;
    }
    #${SIDEBAR_ID} button.action-card:focus,
    #${SIDEBAR_ID} button.action-card:focus-visible,
    #${SIDEBAR_ID} button.action-card:active {
      outline: none;
      box-shadow: none;
      background: #131722;
      border-color: #2962ff;
    }
    #${SIDEBAR_ID} button.action-card::-moz-focus-inner {
      border: 0;
      padding: 0;
    }
    #${SIDEBAR_ID} .action-title {
      font-size: 11px; font-weight: 600; color: #ffffff; margin-bottom: 3px;
      display: block; pointer-events: none;
    }
    #${SIDEBAR_ID} .action-desc {
      font-size: 10px; color: #8b8f9a; line-height: 1.35;
      display: block; pointer-events: none;
    }
    #${SIDEBAR_ID} button.action-card:hover .action-title,
    #${SIDEBAR_ID} button.action-card:focus .action-title,
    #${SIDEBAR_ID} button.action-card:active .action-title {
      color: #ffffff;
    }
    #${SIDEBAR_ID} .action-category .section-title { color: #8b8f9a; }
    #${SIDEBAR_ID} .actions-intro { font-size: 11px; color: #8b8f9a; line-height: 1.5; margin-bottom: 12px; }
  `;
  document.head.appendChild(style);
}

function analysisTypeOptions(): string {
  return (Object.entries(ANALYSIS_TYPE_LABELS) as [AnalysisType, string][])
    .map(([id, label]) => `<option value="${id}">${label}</option>`)
    .join('');
}

function renderActionsPanel(): string {
  return ACTION_CATEGORIES.map(cat => {
    const cards = getActionsByCategory(cat.id).map(a => `
      <button type="button" class="action-card" data-action-id="${a.id}" title="${escapeHtml(a.description)}">
        <span class="action-title">${escapeHtml(a.title)}</span>
        <span class="action-desc">${escapeHtml(a.description)}</span>
      </button>
    `).join('');
    return `
      <div class="section action-category">
        <div class="section-title">${escapeHtml(cat.label)}</div>
        <div class="action-grid">${cards}</div>
      </div>`;
  }).join('');
}

function getSelectedAnalysisType(): AnalysisType {
  const el = document.getElementById('tv-ai-analysis-type') as HTMLSelectElement | null;
  return (el?.value as AnalysisType) || 'standard';
}

function runHandler(action: () => void): void {
  if (!handlers) {
    updateSidebarStatus('Sidebar not ready — refresh this TradingView page (F5)');
    return;
  }
  action();
}

function bindActionCards(): void {
  document.querySelectorAll(`#${SIDEBAR_ID} .action-card`).forEach(btn => {
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset.actionId;
      if (id) runHandler(() => handlers!.onAction(id));
    });
  });
}

export function switchSidebarTab(tab: string): void {
  activeTab = tab;
  document.querySelectorAll(`#${SIDEBAR_ID} .nav-tab`).forEach(el => {
    el.classList.toggle('active', (el as HTMLElement).dataset.tab === tab);
  });
  document.querySelectorAll(`#${SIDEBAR_ID} .tab-panel`).forEach(el => {
    el.classList.toggle('active', el.id === `tv-panel-${tab}`);
  });
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderChatMessages(): void {
  const container = document.getElementById('tv-ai-lab-chat-messages');
  if (!container) return;

  if (!chatHistory.length) {
    container.innerHTML = `
      <div class="chat-msg assistant">
        <div class="role">Copilot</div>
        <div class="md-body">Ask about this chart — setups, indicator combos, entries, or risk.</div>
      </div>`;
    return;
  }

  container.innerHTML = chatHistory.map((m, i) => {
    const isLastAssistant = m.role === 'assistant' && i === chatHistory.length - 1;
    const body = m.role === 'assistant' ? renderMarkdown(m.content) : escapeHtml(m.content).replace(/\n/g, '<br>');
    const actions = isLastAssistant ? `
      <div class="chat-msg-actions">
        <button type="button" data-copy-idx="${i}">Copy</button>
        <button type="button" data-guide-idx="${i}">Drawing Guide</button>
      </div>` : m.role === 'assistant' ? `
      <div class="chat-msg-actions"><button type="button" data-copy-idx="${i}">Copy</button></div>` : '';

    return `
      <div class="chat-msg ${m.role}" data-idx="${i}">
        <div class="role">${m.role === 'user' ? 'You' : 'Copilot'}</div>
        <div class="md-body">${body}</div>
        ${actions}
      </div>`;
  }).join('');

  container.querySelectorAll('[data-copy-idx]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number((btn as HTMLElement).dataset.copyIdx);
      const msg = chatHistory[idx];
      if (msg) copyToClipboard(msg.content);
    });
  });
  container.querySelectorAll('[data-guide-idx]').forEach(btn => {
    btn.addEventListener('click', () => handlers?.onGuideFromLastAnalysis());
  });
  container.scrollTop = container.scrollHeight;
}

function scorePillClass(score: number): string {
  return score < 5 ? 'score-pill low' : 'score-pill';
}

function buildResultCard(result: AnalysisResult, expanded = false): string {
  const text = result.aiResponse || 'No analysis text';
  const scoreHtml = result.score !== undefined
    ? `<span class="${scorePillClass(result.score)}">${result.score}/10</span>`
    : '';
  const thumb = result.screenshotDataUrl
    ? `<img class="result-thumb" src="${result.screenshotDataUrl}" alt="Chart screenshot" title="Click to expand" />`
    : '';

  return `
    <div class="result-card${expanded ? ' expanded' : ''}" data-id="${escapeHtml(result.id)}">
      <div class="result-card-header">
        <span class="combo">${escapeHtml(result.combo.label)}</span>
        ${scoreHtml}
      </div>
      <div class="result-meta">${escapeHtml(result.symbol)} · ${escapeHtml(result.timeframe)}</div>
      ${thumb}
      <div class="result-body${expanded ? '' : ' collapsed'}">${escapeHtml(text)}</div>
      <div class="result-actions">
        <button type="button" class="result-toggle">${expanded ? 'Collapse' : 'Expand'}</button>
        <button type="button" class="result-copy">Copy</button>
      </div>
    </div>`;
}

function bindResultCardEvents(container: HTMLElement): void {
  container.querySelectorAll('.result-card').forEach(card => {
    const el = card as HTMLElement;
    const id = el.dataset.id;
    const result = batchResults.find(r => r.id === id);
    if (!result) return;

    el.querySelector('.result-toggle')?.addEventListener('click', () => {
      const expanded = el.classList.toggle('expanded');
      const body = el.querySelector('.result-body');
      if (body) body.classList.toggle('collapsed', !expanded);
      const btn = el.querySelector('.result-toggle');
      if (btn) btn.textContent = expanded ? 'Collapse' : 'Expand';
    });

    el.querySelector('.result-copy')?.addEventListener('click', () => {
      copyToClipboard(result.aiResponse || '');
    });

    el.querySelector('.result-thumb')?.addEventListener('click', () => {
      if (!result.screenshotDataUrl) return;
      window.open(result.screenshotDataUrl, '_blank');
    });
  });
}

function renderAnalysisPanel(): void {
  const panel = document.getElementById('tv-ai-analysis-content');
  const meta = document.getElementById('tv-ai-analysis-meta');
  if (!panel) return;

  if (!latestAnalysis.trim()) {
    panel.className = 'analysis-panel empty';
    panel.innerHTML = 'No analysis yet.<br><br>Click <strong>Analyze This Chart</strong> for a trade setup on the current timeframe.';
    if (meta) meta.textContent = '';
    return;
  }

  panel.className = 'analysis-panel';
  panel.innerHTML = `<div class="md-body">${renderMarkdown(latestAnalysis)}</div>`;
  if (meta) {
    const ctx = getChartContext();
    meta.textContent = `${ctx.symbol} · ${ctx.timeframe} · ${ctx.price}`;
  }
}

export function setLatestAnalysis(text: string, options?: { switchTab?: boolean }): void {
  if (!text.trim() || text.includes('Import ChatGPT response')) return;
  latestAnalysis = text;
  renderAnalysisPanel();
  const paste = document.getElementById('tv-ai-paste-analysis') as HTMLTextAreaElement | null;
  if (paste && text.length > 80) paste.value = text;
  if (options?.switchTab !== false) switchSidebarTab('analyze');
}

export function setAnalyzing(analyzing: boolean): void {
  const btn = document.getElementById('tv-ai-analyze-main') as HTMLButtonElement | null;
  const status = document.getElementById('tv-ai-analyze-status');
  if (btn) {
    btn.disabled = analyzing;
    btn.textContent = analyzing ? 'Analyzing…' : 'Analyze This Chart';
  }
  if (status) {
    status.classList.toggle('running', analyzing);
    if (analyzing) status.textContent = 'Capturing chart and asking AI…';
  }
}

function formatDebugLog(entry: DebugLogEntry): string {
  const time = new Date(entry.timestamp).toISOString();
  return `[${time}] ${entry.source}:${entry.event}${entry.detail ? ` — ${entry.detail}` : ''}`;
}

function renderDebugLogs(): void {
  const el = document.getElementById('tv-ai-debug-log');
  if (!el) return;

  if (!debugLogs.length) {
    el.textContent = 'No debug logs yet. Run Analyze or Screenshot, then refresh logs.';
    return;
  }

  el.textContent = debugLogs.slice(-120).map(formatDebugLog).join('\n');
  el.scrollTop = el.scrollHeight;
}

function setDebugLogs(logs: DebugLogEntry[]): void {
  debugLogs = logs.slice(-250);
  renderDebugLogs();
}

function addDebugLog(entry: DebugLogEntry): void {
  debugLogs.push(entry);
  if (debugLogs.length > 250) debugLogs = debugLogs.slice(-250);
  renderDebugLogs();
}

function requestDebugLogs(): void {
  chrome.runtime.sendMessage({ type: 'GET_DEBUG_LOGS' }, (res: { debugLogs?: DebugLogEntry[] }) => {
    if (chrome.runtime.lastError) return;
    setDebugLogs(res?.debugLogs || []);
  });
}

function copyDebugLogs(): void {
  copyToClipboard(debugLogs.length ? debugLogs.map(formatDebugLog).join('\n') : 'No debug logs captured.');
  const status = document.getElementById('tv-ai-tools-status');
  if (status) status.textContent = 'Debug log copied';
}

function renderResultsLog(): void {
  const log = document.getElementById('tv-ai-lab-results');
  if (!log) return;

  if (!batchResults.length) {
    log.innerHTML = '<div class="results-empty">No results yet — run a batch to compare combos</div>';
    return;
  }

  const sorted = [...batchResults];
  if (resultsSortByScore) {
    sorted.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  }

  log.innerHTML = sorted.map(r => buildResultCard(r)).join('');
  bindResultCardEvents(log);
}

function formatRefreshTime(ts?: number): string {
  return ts ? new Date(ts).toLocaleString() : 'Never';
}

function getMaxPairs(): number {
  const input = document.getElementById('tv-ai-max-pairs') as HTMLInputElement | null;
  const n = Number(input?.value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 100;
}

function renderFavoriteIndicators(): void {
  const summary = document.getElementById('tv-ai-favorites-summary');
  const list = document.getElementById('tv-ai-favorites-list');
  if (summary) {
    summary.textContent = `${favoriteIndicators.length} saved favorite indicator(s) · refreshed ${formatRefreshTime(favoriteIndicatorsRefreshedAt)}`;
  }
  if (!list) return;

  if (!favoriteIndicators.length) {
    list.innerHTML = '<div class="results-empty">No favorites saved — click Refresh Favorites first</div>';
    return;
  }

  list.innerHTML = favoriteIndicators.slice(0, 20).map(ind => `
    <div class="guide-level-item">
      <div class="guide-level-dot" style="background:#2962ff"></div>
      <div><strong>${escapeHtml(ind.name)}</strong><br><span style="color:#787b86;font-size:10px">${escapeHtml(ind.source || 'favorite')}</span></div>
    </div>
  `).join('') + (favoriteIndicators.length > 20
    ? `<div style="color:#787b86;font-size:11px;padding:4px 8px">+${favoriteIndicators.length - 20} more</div>`
    : '');
}

function loadFavoriteIndicators(): void {
  chrome.runtime.sendMessage({ type: 'GET_FAVORITE_INDICATORS' }, (res: {
    indicators?: IndicatorDef[];
    refreshedAt?: number;
  }) => {
    if (chrome.runtime.lastError) return;
    favoriteIndicators = res?.indicators || [];
    favoriteIndicatorsRefreshedAt = res?.refreshedAt;
    renderFavoriteIndicators();
  });
}

function updateOnboarding(settings?: { apiKey?: string; aiProvider?: string; onboardingComplete?: boolean }): void {
  const el = document.getElementById('tv-ai-onboarding');
  if (!el) return;

  const provider = settings?.aiProvider || 'openrouter';
  const keyOk = provider === 'chatgpt-tab' || provider === 'local' || Boolean(settings?.apiKey?.trim());

  if (settings?.onboardingComplete || keyOk) {
    el.style.display = 'none';
    return;
  }

  el.style.display = 'block';
  const step1 = el.querySelector('[data-step="1"]');
  const step2 = el.querySelector('[data-step="2"]');
  step1?.classList.remove('done');
  step2?.classList.remove('done');
}

function setSidebarWidth(px: number, persist = true): void {
  const width = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, px));
  if (sidebarRoot) sidebarRoot.style.setProperty('--tv-ai-sidebar-width', `${width}px`);

  if (persist) {
    if (saveWidthTimer) clearTimeout(saveWidthTimer);
    saveWidthTimer = setTimeout(() => {
      chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: { sidebarWidth: width } });
    }, 400);
  }
}

function setupResizeHandle(): void {
  const handle = document.getElementById(RESIZE_ID);
  if (!handle || !sidebarRoot) return;

  let startX = 0;
  let startWidth = 320;

  const onMove = (e: MouseEvent) => {
    const delta = startX - e.clientX;
    setSidebarWidth(startWidth + delta);
  };

  const onUp = () => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
  };

  handle.addEventListener('mousedown', e => {
    e.preventDefault();
    startX = e.clientX;
    startWidth = sidebarRoot?.getBoundingClientRect().width ?? 320;
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

function bindCloseButton(): void {
  if (!sidebarRoot) return;

  const close = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    toggleSidebar(false);
  };

  const btn = sidebarRoot.querySelector('#tv-ai-lab-close');
  btn?.addEventListener('mousedown', close, true);
  btn?.addEventListener('click', close, true);

  sidebarRoot.querySelector('.header')?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.id === 'tv-ai-lab-close' || target.closest('#tv-ai-lab-close')) {
      close(e);
    }
  }, true);
}

function updateToggleVisibility(collapsed: boolean): void {
  if (!toggleBtn) return;
  toggleBtn.classList.toggle('hidden', !collapsed);
}

function persistSidebarOpen(open: boolean): void {
  chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: { sidebarOpen: open } });
}

export function createSidebar(h: Handlers): void {
  handlers = h;

  // Re-bind after extension reload / script re-injection (module state resets but DOM may linger).
  if (sidebarRoot && document.contains(sidebarRoot)) return;

  sidebarRoot = null;
  toggleBtn = null;
  document.getElementById(SIDEBAR_ID)?.remove();
  document.getElementById(TOGGLE_ID)?.remove();

  injectStyles();

  toggleBtn = document.createElement('button');
  toggleBtn.id = TOGGLE_ID;
  toggleBtn.innerHTML = '<span class="toggle-icon">◆</span><span>AI</span>';
  toggleBtn.title = 'Open Trading AI Lab';
  toggleBtn.addEventListener('click', () => toggleSidebar(true));
  document.body.appendChild(toggleBtn);

  sidebarRoot = document.createElement('div');
  sidebarRoot.id = SIDEBAR_ID;
  sidebarRoot.innerHTML = `
    <div id="${RESIZE_ID}" title="Drag to resize"></div>
    <div class="header">
      <div class="header-top">
        <div>
          <h2>Trading AI Lab</h2>
          <span class="sub">TradingView favorites · max 2 per chart</span>
          <div class="badge-row">
            <span class="provider-badge" id="tv-ai-provider-badge">API</span>
            <span class="chart-badge" id="tv-ai-chart-badge">—</span>
          </div>
        </div>
        <button type="button" class="close-btn" id="tv-ai-lab-close" title="Collapse sidebar" aria-label="Close sidebar">×</button>
      </div>
      <div class="nav-tabs">
        <button class="nav-tab active" data-tab="actions">Actions</button>
        <button class="nav-tab" data-tab="analyze">Analyze</button>
        <button class="nav-tab" data-tab="batch">Batch</button>
        <button class="nav-tab" data-tab="multitf">Multi-TF</button>
        <button class="nav-tab" data-tab="chat">Chat</button>
        <button class="nav-tab" data-tab="guide">Guide</button>
        <button class="nav-tab" data-tab="tools">Tools</button>
      </div>
    </div>
    <div class="body">
      <div class="tab-panel active" id="tv-panel-actions">
        <p class="actions-intro">One-click workflows — analysis modes, capture, batch, drawing, export, and more.</p>
        ${renderActionsPanel()}
      </div>
      <div class="tab-panel" id="tv-panel-analyze">
        <div class="analyze-hero">
          <select id="tv-ai-analysis-type">${analysisTypeOptions()}</select>
          <button class="lab-btn primary" id="tv-ai-analyze-main" type="button">Analyze This Chart</button>
          <div class="status" id="tv-ai-analyze-status" style="margin-top:8px">Screenshot + AI trade plan. No API key? Open chatgpt.com in another tab first.</div>
        </div>
        <div class="section">
          <div class="section-title">Latest analysis</div>
          <div class="analysis-meta" id="tv-ai-analysis-meta"></div>
          <div class="analysis-panel empty" id="tv-ai-analysis-content">
            No analysis yet. Click Analyze This Chart above.
          </div>
          <div class="btn-row" style="margin-top:8px">
            <button class="lab-btn secondary" id="tv-ai-analysis-copy" type="button">Copy</button>
            <button class="lab-btn secondary" id="tv-ai-analysis-guide" type="button">Draw levels</button>
          </div>
        </div>
        <div class="section">
          <div class="section-title">More analysis modes</div>
          <button class="lab-btn secondary" id="tv-ai-go-multitf" type="button">4-TF Multi-timeframe</button>
          <button class="lab-btn secondary" id="tv-ai-go-chat" type="button">Ask in Chat</button>
        </div>
      </div>
      <div class="tab-panel" id="tv-panel-batch">
        <div id="tv-ai-onboarding" class="onboarding" style="display:none">
          <h3>Quick setup</h3>
          <div class="onboarding-step" data-step="1"><span class="num">1</span><span>Add API key in extension popup → Settings</span></div>
          <div class="onboarding-step" data-step="2"><span class="num">2</span><span>Refresh TradingView Favorites, then Start Batch Test</span></div>
          <div class="onboarding-actions">
            <button class="lab-btn secondary" type="button" id="tv-ai-open-settings">Open Settings</button>
            <button class="lab-btn ghost" type="button" id="tv-ai-dismiss-onboard">Dismiss</button>
          </div>
        </div>
        <div class="section">
          <div class="section-title">Favorites batch</div>
          <button class="lab-btn secondary" id="tv-ai-refresh-favorites" type="button">Refresh Favorites</button>
          <div class="status" id="tv-ai-favorites-summary">No favorites loaded</div>
          <div class="guide-level-list" id="tv-ai-favorites-list" style="margin:8px 0;max-height:150px">
            <div class="results-empty">No favorites saved — click Refresh Favorites first</div>
          </div>
          <label style="font-size:11px;color:#787b86;display:block;margin-bottom:4px">Max pairs</label>
          <input id="tv-ai-max-pairs" type="number" min="1" step="1" value="100" />
          <button class="lab-btn primary" id="tv-ai-lab-start" type="button">Start Favorites Batch</button>
          <button class="lab-btn secondary" id="tv-ai-lab-watchlist" type="button">Scan Watchlist with Favorites</button>
          <div class="run-controls">
            <div class="btn-row" id="tv-ai-stop-row" style="display:none">
              <button class="lab-btn danger" id="tv-ai-lab-stop" type="button">Stop</button>
              <button class="lab-btn ghost" id="tv-ai-lab-pause" type="button">Pause</button>
            </div>
            <div class="btn-row triple" id="tv-ai-batch-controls" style="display:none">
              <button class="lab-btn ghost" id="tv-ai-lab-resume" type="button" disabled>Resume</button>
              <button class="lab-btn ghost" id="tv-ai-lab-skip" type="button">Skip combo</button>
            </div>
          </div>
          <div class="progress-bar"><div class="progress-fill" id="tv-ai-lab-progress" style="width:0%"></div></div>
          <div class="status" id="tv-ai-lab-status">Ready</div>
        </div>
        <div class="section">
          <div class="section-title">
            <span>Results</span>
            <button class="lab-btn ghost" id="tv-ai-sort-results" type="button" style="width:auto;margin:0;padding:2px 6px">By score</button>
          </div>
          <div class="results-log" id="tv-ai-lab-results"><div class="results-empty">No results yet</div></div>
        </div>
      </div>
      <div class="tab-panel" id="tv-panel-multitf">
        <div class="workflow-card">
          <h3>4-timeframe → ChatGPT → draw levels</h3>
          <p style="font-size:11px;color:#089981;margin:0 0 8px;line-height:1.5">
            Provider in Settings can stay on OpenRouter — just open <strong>chatgpt.com</strong>. No API key.
          </p>
          <ol class="workflow-steps" id="tv-ai-workflow-steps">
            <li data-step="1">Capture 1m, 5m, 15m, 1h screenshots</li>
            <li data-step="2">Paste all into ChatGPT and analyze</li>
            <li data-step="3">Import response (or paste below)</li>
            <li data-step="4">Extract key levels → draw horizontal lines</li>
          </ol>
        </div>
        <div class="section">
          <div class="section-title">Step 1 — Capture &amp; send</div>
          <p style="font-size:11px;color:#787b86;margin:0 0 8px;line-height:1.5">
            <strong>No API key needed.</strong> Open <strong>chatgpt.com</strong> in a tab — capture pastes 1m·5m·15m·1h screenshots there automatically.
          </p>
          <button class="lab-btn primary" id="tv-ai-multitf-start" type="button">Start 4-TF Capture</button>
          <div class="btn-row">
            <button class="lab-btn danger" id="tv-ai-multitf-stop" type="button" disabled>Stop</button>
            <button class="lab-btn secondary" id="tv-ai-import-chatgpt" type="button">Import ChatGPT</button>
          </div>
          <div class="status" id="tv-ai-multitf-status">Ready — 1m · 5m · 15m · 1h. After capture, wait for ChatGPT reply, then Import.</div>
        </div>
        <div class="section">
          <div class="section-title">Step 2 — Analysis text</div>
          <textarea id="tv-ai-paste-analysis" placeholder="Or paste ChatGPT trade plan here…"></textarea>
          <button class="lab-btn secondary" id="tv-ai-save-paste" type="button">Use pasted text</button>
        </div>
        <div class="section">
          <div class="section-title">Step 3 — Draw on chart</div>
          <button class="lab-btn primary" id="tv-ai-extract-guide" type="button">Extract levels &amp; guided draw</button>
          <button class="lab-btn secondary" id="tv-ai-draw-all-lines" type="button">Draw all lines now</button>
          <p style="font-size:10px;color:#787b86;margin-top:6px;line-height:1.4">
            Guided draw walks you level-by-level with the horizontal line tool. Draw all attempts every level at once.
          </p>
        </div>
      </div>
      <div class="tab-panel" id="tv-panel-chat">
        <div class="chat-messages" id="tv-ai-lab-chat-messages"></div>
        <div class="chat-input-row">
          <textarea id="tv-ai-lab-chat-input" placeholder="Ask about this chart…"></textarea>
          <button class="lab-btn primary" id="tv-ai-lab-chat-send" type="button">Send</button>
        </div>
      </div>
      <div class="tab-panel" id="tv-panel-guide">
        <div class="guide-promo">
          <h3>AI Drawing Guide</h3>
          <p>AI extracts support, resistance, entry, and stop levels — then walks you through drawing each one on the chart.</p>
        </div>
        <button class="lab-btn primary" id="tv-ai-start-guide" type="button">Start Drawing Guide</button>
        <button class="lab-btn secondary" id="tv-ai-guide-from-chat" type="button">From last AI response</button>
        <div class="status" id="tv-ai-guide-status" style="margin-top:8px">Levels appear in the bottom chart panel</div>
        <div class="section" style="margin-top:12px">
          <div class="section-title">Detected levels</div>
          <div class="guide-level-list" id="tv-ai-guide-levels">
            <div style="color:#787b86;font-size:12px">Run a guide to see levels</div>
          </div>
        </div>
      </div>
      <div class="tab-panel" id="tv-panel-tools">
        <div class="section">
          <div class="section-title">Reports</div>
          <div class="btn-row">
            <button class="lab-btn secondary" id="tv-ai-export-md" type="button">Markdown</button>
            <button class="lab-btn secondary" id="tv-ai-export-html" type="button">HTML</button>
          </div>
        </div>
        <div class="section">
          <div class="section-title">Automation</div>
          <button class="lab-btn primary" id="tv-ai-gen-pine" type="button">Generate Pine Script</button>
          <button class="lab-btn secondary" id="tv-ai-draw-levels" type="button">Draw levels from AI</button>
          <div class="status" id="tv-ai-tools-status" style="margin-top:6px">Uses your latest analysis</div>
        </div>
        <div class="section">
          <div class="section-title">Debug log</div>
          <div class="btn-row triple">
            <button class="lab-btn secondary" id="tv-ai-debug-refresh" type="button">Refresh</button>
            <button class="lab-btn secondary" id="tv-ai-debug-copy" type="button">Copy</button>
            <button class="lab-btn ghost" id="tv-ai-debug-clear" type="button">Clear</button>
          </div>
          <div class="debug-log" id="tv-ai-debug-log">No debug logs yet.</div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(sidebarRoot);

  setupResizeHandle();

  bindCloseButton();
  document.querySelectorAll(`#${SIDEBAR_ID} .nav-tab`).forEach(tab => {
    tab.addEventListener('click', () => switchSidebarTab((tab as HTMLElement).dataset.tab || 'analyze'));
  });

  const startBatch = () => {
    chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: { onboardingComplete: true } });
    setSidebarRunning(true);
    runHandler(() => handlers!.onBatchStart('full-batch', 'favorites', getMaxPairs()));
  };

  document.getElementById('tv-ai-refresh-favorites')?.addEventListener('click', () => {
    updateSidebarStatus('Refreshing TradingView favorites...');
    chrome.runtime.sendMessage({ type: 'REFRESH_FAVORITE_INDICATORS' }, (res: {
      ok?: boolean;
      error?: string;
      indicators?: IndicatorDef[];
      refreshedAt?: number;
    }) => {
      if (chrome.runtime.lastError || res?.ok === false) {
        updateSidebarStatus(res?.error || chrome.runtime.lastError?.message || 'Favorite refresh failed');
        return;
      }
      favoriteIndicators = res?.indicators || [];
      favoriteIndicatorsRefreshedAt = res?.refreshedAt;
      renderFavoriteIndicators();
      updateSidebarStatus(`Saved ${favoriteIndicators.length} favorite indicator(s)`);
    });
  });

  document.getElementById('tv-ai-lab-start')?.addEventListener('click', startBatch);
  document.getElementById('tv-ai-lab-watchlist')?.addEventListener('click', () => {
    setSidebarRunning(true);
    runHandler(() => handlers!.onWatchlistScan('full-batch', 'favorites', getMaxPairs()));
  });

  bindActionCards();

  document.getElementById('tv-ai-analyze-main')?.addEventListener('click', () => {
    runHandler(() => handlers!.onAction(`analyze-${getSelectedAnalysisType()}`));
  });
  document.getElementById('tv-ai-analysis-copy')?.addEventListener('click', () => {
    if (latestAnalysis) copyToClipboard(latestAnalysis);
  });
  document.getElementById('tv-ai-analysis-guide')?.addEventListener('click', () => handlers?.onExtractAndGuide());
  document.getElementById('tv-ai-go-multitf')?.addEventListener('click', () => switchSidebarTab('multitf'));
  document.getElementById('tv-ai-go-chat')?.addEventListener('click', () => switchSidebarTab('chat'));
  document.getElementById('tv-ai-lab-stop')?.addEventListener('click', () => runHandler(() => handlers!.onStop()));
  document.getElementById('tv-ai-lab-pause')?.addEventListener('click', () => {
    setBatchPaused(true);
    handlers?.onPause();
  });
  document.getElementById('tv-ai-lab-resume')?.addEventListener('click', () => {
    setBatchPaused(false);
    handlers?.onResume();
  });
  document.getElementById('tv-ai-lab-skip')?.addEventListener('click', () => handlers?.onSkip());

  document.getElementById('tv-ai-sort-results')?.addEventListener('click', () => {
    resultsSortByScore = !resultsSortByScore;
    const btn = document.getElementById('tv-ai-sort-results');
    if (btn) btn.textContent = resultsSortByScore ? 'By score' : 'By time';
    renderResultsLog();
  });

  document.getElementById('tv-ai-open-settings')?.addEventListener('click', () => {
    updateSidebarStatus('Click the Trading AI Lab icon in Chrome toolbar → Settings tab');
  });

  document.getElementById('tv-ai-dismiss-onboard')?.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: { onboardingComplete: true } });
    const el = document.getElementById('tv-ai-onboarding');
    if (el) el.style.display = 'none';
  });

  const sendChat = () => {
    const input = document.getElementById('tv-ai-lab-chat-input') as HTMLTextAreaElement;
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    handlers?.onChatSend(text);
  };
  document.getElementById('tv-ai-lab-chat-send')?.addEventListener('click', sendChat);
  document.getElementById('tv-ai-lab-chat-input')?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
  });

  document.getElementById('tv-ai-export-md')?.addEventListener('click', () => handlers?.onExportReport('markdown'));
  document.getElementById('tv-ai-export-html')?.addEventListener('click', () => handlers?.onExportReport('html'));
  document.getElementById('tv-ai-gen-pine')?.addEventListener('click', () => handlers?.onGeneratePine());
  document.getElementById('tv-ai-draw-levels')?.addEventListener('click', () => handlers?.onDrawLevels());
  document.getElementById('tv-ai-debug-refresh')?.addEventListener('click', requestDebugLogs);
  document.getElementById('tv-ai-debug-copy')?.addEventListener('click', copyDebugLogs);
  document.getElementById('tv-ai-debug-clear')?.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'CLEAR_DEBUG_LOGS' }, () => setDebugLogs([]));
  });
  document.getElementById('tv-ai-start-guide')?.addEventListener('click', () => handlers?.onStartDrawingGuide());
  document.getElementById('tv-ai-guide-from-chat')?.addEventListener('click', () => handlers?.onGuideFromLastAnalysis());

  document.getElementById('tv-ai-multitf-start')?.addEventListener('click', () => {
    setMultiTfRunning(true);
    runHandler(() => handlers!.onMultiTfStart());
  });
  document.getElementById('tv-ai-multitf-stop')?.addEventListener('click', () => {
    setMultiTfRunning(false);
    runHandler(() => handlers!.onStop());
  });
  document.getElementById('tv-ai-import-chatgpt')?.addEventListener('click', () => runHandler(() => handlers!.onImportChatGpt()));
  document.getElementById('tv-ai-save-paste')?.addEventListener('click', () => {
    const text = (document.getElementById('tv-ai-paste-analysis') as HTMLTextAreaElement).value.trim();
    if (text) handlers?.onPasteAnalysis(text);
  });
  document.getElementById('tv-ai-extract-guide')?.addEventListener('click', () => handlers?.onExtractAndGuide());
  document.getElementById('tv-ai-draw-all-lines')?.addEventListener('click', () => handlers?.onDrawAllLines());

  renderChatMessages();
  renderAnalysisPanel();
  refreshChartBadge();
  setInterval(refreshChartBadge, 15000);

  chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }, (res: { settings?: Partial<ExtensionSettings> }) => {
    if (chrome.runtime.lastError || !res?.settings) return;
    const s = res.settings;
    updateProviderBadge(s.aiProvider || 'openrouter', s.model || '');
    updateOnboarding(s);

    if (s.sidebarWidth) setSidebarWidth(s.sidebarWidth, false);
    toggleSidebar(s.sidebarOpen !== false);
  });

  chrome.runtime.sendMessage({ type: 'GET_STATE' }, (res: { running?: boolean }) => {
    if (chrome.runtime.lastError) return;
    if (!res?.running) {
      setSidebarRunning(false);
      setAnalyzing(false);
    }
  });

  chrome.runtime.sendMessage({ type: 'CHAT_HISTORY' });
  chrome.runtime.sendMessage({ type: 'GET_BATCH_RESULTS' }, (res: { results?: AnalysisResult[] }) => {
    if (res?.results?.length) {
      batchResults = res.results;
      renderResultsLog();
    }
  });
  loadFavoriteIndicators();
  requestDebugLogs();

  if (automationUiDetached) setAutomationUiDetached(true);
}

function refreshChartBadge(): void {
  const badge = document.getElementById('tv-ai-chart-badge');
  if (!badge) return;
  const ctx = getChartContext();
  badge.textContent = `${ctx.symbol} · ${ctx.timeframe} · ${ctx.price}`;
}

function setBatchPaused(paused: boolean): void {
  const status = document.getElementById('tv-ai-lab-status');
  const pauseBtn = document.getElementById('tv-ai-lab-pause') as HTMLButtonElement | null;
  const resumeBtn = document.getElementById('tv-ai-lab-resume') as HTMLButtonElement | null;

  if (pauseBtn) pauseBtn.disabled = paused;
  if (resumeBtn) resumeBtn.disabled = !paused;
  if (status) {
    status.classList.toggle('paused', paused);
    if (paused) status.textContent = 'Paused — resume or skip to continue';
  }
}

export function updateProviderBadge(provider: string, model: string): void {
  const el = document.getElementById('tv-ai-provider-badge');
  if (el) {
    const short = model ? model.split('/').pop() : '';
    el.textContent = short ? `${provider} · ${short}` : provider;
  }
}

export function toggleSidebar(open?: boolean): void {
  if (!sidebarRoot) return;
  const collapsed = open === undefined ? !sidebarRoot.classList.contains('collapsed') : !open;
  sidebarRoot.classList.toggle('collapsed', collapsed);
  sidebarRoot.style.pointerEvents = collapsed ? 'none' : 'auto';
  updateToggleVisibility(collapsed);
  persistSidebarOpen(!collapsed);
}

export function setAutomationUiDetached(detached: boolean): void {
  automationUiDetached = detached;

  if (detached) {
    sidebarRoot?.remove();
    toggleBtn?.remove();
    return;
  }

  if (toggleBtn && !document.contains(toggleBtn)) {
    document.body.appendChild(toggleBtn);
  }
  if (sidebarRoot && !document.contains(sidebarRoot)) {
    document.body.appendChild(sidebarRoot);
  }
  setSidebarRunning(false);
  setAnalyzing(false);
  renderDebugLogs();
}

export function updateSidebarStatus(text: string): void {
  const el = document.getElementById('tv-ai-lab-status');
  if (el && !el.classList.contains('paused')) el.textContent = text;
}

export function updateAnalyzeStatus(text: string): void {
  const el = document.getElementById('tv-ai-analyze-status');
  if (el) el.textContent = text;
}

export function updateSidebarProgress(current: number, total: number): void {
  const el = document.getElementById('tv-ai-lab-progress');
  if (el) el.style.width = `${total > 0 ? Math.round((current / total) * 100) : 0}%`;
}

function setWorkflowStep(activeStep: number): void {
  document.querySelectorAll('#tv-ai-workflow-steps li').forEach(li => {
    const step = Number((li as HTMLElement).dataset.step);
    li.classList.toggle('active', step === activeStep);
    li.classList.toggle('done', step < activeStep);
  });
}

export function updateMultiTfStatus(text: string): void {
  const el = document.getElementById('tv-ai-multitf-status');
  if (el) el.textContent = text;
}

function setMultiTfRunning(running: boolean): void {
  const start = document.getElementById('tv-ai-multitf-start') as HTMLButtonElement | null;
  const stop = document.getElementById('tv-ai-multitf-stop') as HTMLButtonElement | null;
  if (start) start.disabled = running;
  if (stop) stop.disabled = !running;
  if (running) setWorkflowStep(1);
}

export function setSidebarRunning(running: boolean): void {
  setMultiTfRunning(running);
  if (!running) setAnalyzing(false);
  ['tv-ai-lab-start', 'tv-ai-lab-watchlist', 'tv-ai-analyze-main'].forEach(id => {
    const btn = document.getElementById(id) as HTMLButtonElement | null;
    if (btn) btn.disabled = running;
  });

  const stopRow = document.getElementById('tv-ai-stop-row');
  const controls = document.getElementById('tv-ai-batch-controls');
  if (stopRow) stopRow.style.display = running ? 'grid' : 'none';
  if (controls) controls.style.display = running ? 'grid' : 'none';

  const status = document.getElementById('tv-ai-lab-status');
  if (status) status.classList.toggle('running', running);

  if (!running) {
    setBatchPaused(false);
    const pauseBtn = document.getElementById('tv-ai-lab-pause') as HTMLButtonElement | null;
    if (pauseBtn) pauseBtn.disabled = false;
  }
}

export function addSidebarResult(result: AnalysisResult): void {
  batchResults.push(result);
  renderResultsLog();
  if (result.aiResponse) setLatestAnalysis(result.aiResponse, { switchTab: false });
}

export function addChatMessage(msg: ChatMessage): void {
  if (msg.role === 'system') return;
  chatHistory.push(msg);
  if (chatHistory.length > 50) chatHistory = chatHistory.slice(-50);
  renderChatMessages();
}

export function setChatHistory(history: ChatMessage[]): void {
  chatHistory = history.filter(m => m.role !== 'system');
  renderChatMessages();
  const lastAssistant = [...chatHistory].reverse().find(m => m.role === 'assistant');
  if (lastAssistant?.content) setLatestAnalysis(lastAssistant.content, { switchTab: false });
}

export function showGuideLevels(levels: { type: string; price: number; label: string; color: string }[]): void {
  const el = document.getElementById('tv-ai-guide-levels');
  if (!el) return;
  if (!levels.length) {
    el.innerHTML = '<div style="color:#787b86;font-size:12px">No levels detected</div>';
    return;
  }
  el.innerHTML = levels.map(l => `
    <div class="guide-level-item">
      <div class="guide-level-dot" style="background:${l.color}"></div>
      <div><strong>${escapeHtml(l.label)}</strong> — ${l.price}<br><span style="color:#787b86;font-size:10px">${escapeHtml(l.type)}</span></div>
    </div>
  `).join('');
  switchSidebarTab('guide');
}

export function updateGuideStatus(text: string): void {
  const el = document.getElementById('tv-ai-guide-status');
  if (el) el.textContent = text;
}

export function handleSidebarMessage(msg: BackgroundMessage): void {
  if (msg.type === 'STATUS' && msg.step) {
    const detail = formatStatusStep(msg.step);
    const label = msg.message ? `${msg.message} — ${detail}` : detail;
    updateSidebarStatus(label);
    updateMultiTfStatus(label);
    refreshChartBadge();

    if (msg.step === 'analyze_complete') {
      setAnalyzing(false);
      updateAnalyzeStatus('Analysis complete — see results below');
    }
    if (msg.step.startsWith('analyzing_')) {
      setAnalyzing(true);
      updateAnalyzeStatus(label);
    }

    if (msg.step.startsWith('switching_') || msg.step.startsWith('copied_') || msg.step.startsWith('pasting_')) {
      setWorkflowStep(1);
    }
    if (msg.step === 'chatgpt_ready' || msg.step === 'complete') {
      setWorkflowStep(2);
      setMultiTfRunning(false);
    }
  }
  if (msg.type === 'BATCH_PROGRESS') {
    updateSidebarProgress(msg.currentIndex ?? 0, msg.total ?? 0);
    if (msg.combo) updateSidebarStatus(`Testing: ${msg.combo.label}`);
    refreshChartBadge();
  }
  if (msg.type === 'ANALYSIS_RESULT' && msg.result) {
    addSidebarResult(msg.result);
    if (msg.result.aiResponse) setLatestAnalysis(msg.result.aiResponse);
  }
  if (msg.type === 'CHAT_RESPONSE' && msg.chatMessage) {
    addChatMessage(msg.chatMessage);
    const content = msg.chatMessage.content;

    if (content.includes('Import ChatGPT')) {
      switchSidebarTab('multitf');
      setWorkflowStep(2);
    } else if (msg.chatMessage.role === 'assistant') {
      setLatestAnalysis(content);
      setAnalyzing(false);
      if (content.includes('Sent to ChatGPT')) {
        updateAnalyzeStatus('Sent to chatgpt.com — open that tab for the full analysis');
      } else if (content.length > 40) {
        updateAnalyzeStatus('Analysis complete — see results below');
      }
    } else {
      switchSidebarTab('chat');
    }

    if (content.length > 80 && !content.includes('Import ChatGPT')) {
      setWorkflowStep(3);
    }
  }
  if (msg.type === 'DRAWING_GUIDE_READY' && msg.drawingGuide) {
    showGuideLevels(msg.drawingGuide.levels);
    updateGuideStatus(`Guide ready — ${msg.drawingGuide.levels.length} levels on chart`);
  }
  if (msg.type === 'DRAWING_GUIDE_STATUS' && msg.step) updateGuideStatus(msg.step);
  if (msg.type === 'CHAT_HISTORY' && msg.chatHistory) setChatHistory(msg.chatHistory);
  if (msg.type === 'PINE_SCRIPT_READY') {
    const el = document.getElementById('tv-ai-tools-status');
    if (el) el.textContent = 'Pine Script ready — check clipboard';
  }
  if (msg.type === 'SCREENSHOT_READY') {
    updateSidebarStatus('Screenshot saved');
    updateMultiTfStatus('Screenshot saved');
  }
  if (msg.type === 'DEBUG_LOG' && msg.debugLog) addDebugLog(msg.debugLog);
  if (msg.type === 'CYCLE_STOPPED' || msg.type === 'ERROR') {
    setSidebarRunning(false);
    setMultiTfRunning(false);
    setAnalyzing(false);
    if (msg.type === 'ERROR') {
      const err = msg.error || 'Error';
      updateSidebarStatus(err);
      updateMultiTfStatus(err);
      updateAnalyzeStatus(err);
    }
  }
}
