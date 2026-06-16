import { LEVEL_LABELS, type DrawingGuide, type DrawingLevel } from '../../types/drawing-guide';
import { getChartPane, getPriceRange } from './tv-dom';

const OVERLAY_ID = 'tv-ai-guide-overlay';
const PANEL_ID = 'tv-ai-guide-panel';

let currentGuide: DrawingGuide | null = null;
let activeStep = 0;
let onRequestNativeDraw: ((level: DrawingLevel) => void) | null = null;

function getChartArea(): DOMRect | null {
  return getChartPane()?.getBoundingClientRect() ?? null;
}

export function priceToY(price: number, chartRect: DOMRect): number | null {
  const range = getPriceRange();
  if (!range) return null;

  const padding = (range.high - range.low) * 0.08 || range.close * 0.01;
  const high = range.high + padding;
  const low = range.low - padding;

  if (high <= low) return chartRect.top + chartRect.height / 2;

  const ratio = (high - price) / (high - low);
  const clamped = Math.max(0, Math.min(1, ratio));
  return chartRect.top + clamped * chartRect.height;
}

function injectGuideStyles(): void {
  if (document.getElementById('tv-ai-guide-styles')) return;
  const style = document.createElement('style');
  style.id = 'tv-ai-guide-styles';
  style.textContent = `
    #${OVERLAY_ID} {
      position: fixed; pointer-events: none; z-index: 999990;
      top: 0; left: 0; width: 100vw; height: 100vh;
    }
    #${OVERLAY_ID} svg { width: 100%; height: 100%; }
    #${OVERLAY_ID} .guide-line { stroke-width: 2; stroke-dasharray: 8 4; opacity: 0.85; }
    #${OVERLAY_ID} .guide-line.active { stroke-width: 3; stroke-dasharray: none; opacity: 1; filter: drop-shadow(0 0 6px currentColor); }
    #${OVERLAY_ID} .guide-label {
      font-size: 11px; font-weight: 600; font-family: -apple-system, sans-serif;
      paint-order: stroke; stroke: #131722; stroke-width: 3px;
    }
    #${PANEL_ID} {
      position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
      width: 480px; max-width: 90vw; background: #1e222d; border: 1px solid #2962ff;
      border-radius: 12px; padding: 16px; z-index: 999995;
      box-shadow: 0 8px 32px rgba(0,0,0,.5); color: #d1d4dc;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 13px;
    }
    #${PANEL_ID} .guide-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    #${PANEL_ID} .guide-step-badge {
      background: #2962ff; color: #fff; padding: 3px 10px; border-radius: 12px;
      font-size: 11px; font-weight: 600;
    }
    #${PANEL_ID} .guide-close { background: none; border: 0; color: #787b86; font-size: 20px; cursor: pointer; }
    #${PANEL_ID} .guide-type {
      font-size: 11px; text-transform: uppercase; letter-spacing: .5px;
      font-weight: 600; margin-bottom: 4px;
    }
    #${PANEL_ID} .guide-price { font-size: 22px; font-weight: 700; color: #fff; margin-bottom: 6px; }
    #${PANEL_ID} .guide-desc { color: #787b86; line-height: 1.5; margin-bottom: 12px; font-size: 12px; }
    #${PANEL_ID} .guide-summary {
      background: #131722; border-radius: 6px; padding: 8px; font-size: 12px;
      color: #787b86; margin-bottom: 12px; border-left: 3px solid #2962ff;
    }
    #${PANEL_ID} .guide-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    #${PANEL_ID} .guide-btn {
      flex: 1; min-width: 100px; padding: 8px 12px; border-radius: 6px; border: 0;
      font-size: 12px; font-weight: 600; cursor: pointer;
    }
    #${PANEL_ID} .guide-btn.primary { background: #2962ff; color: #fff; }
    #${PANEL_ID} .guide-btn.secondary { background: #2a2e39; color: #d1d4dc; }
    #${PANEL_ID} .guide-btn.success { background: #089981; color: #fff; }
    #${PANEL_ID} .guide-dots { display: flex; gap: 4px; justify-content: center; margin-top: 10px; }
    #${PANEL_ID} .guide-dot {
      width: 8px; height: 8px; border-radius: 50%; background: #2a2e39; cursor: pointer;
    }
    #${PANEL_ID} .guide-dot.active { background: #2962ff; }
    #${PANEL_ID} .guide-dot.done { background: #089981; }
  `;
  document.head.appendChild(style);
}

function formatPrice(price: number): string {
  if (price >= 1000) return price.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (price >= 1) return price.toFixed(2);
  return price.toFixed(6);
}

function renderOverlay(): void {
  let overlay = document.getElementById(OVERLAY_ID);
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    document.body.appendChild(overlay);
  }

  if (!currentGuide) {
    overlay.innerHTML = '';
    return;
  }

  const chartRect = getChartArea();
  if (!chartRect) return;

  const lines = currentGuide.levels.map((level, i) => {
    const y = priceToY(level.price, chartRect);
    if (y === null) return '';
    const isActive = i === activeStep;
    const x1 = chartRect.left;
    const sidebarOffset = document.getElementById('tv-ai-lab-sidebar')?.getBoundingClientRect().width ?? 0;
    const x2 = chartRect.right - (sidebarOffset > 50 ? sidebarOffset + 8 : 0);
    return `
      <line class="guide-line${isActive ? ' active' : ''}" x1="${x1}" y1="${y}" x2="${x2}" y2="${y}"
        stroke="${level.color}" style="color:${level.color}" />
      <text class="guide-label" x="${x2 - 8}" y="${y - 6}" fill="${level.color}" text-anchor="end">
        ${level.label} ${formatPrice(level.price)}
      </text>
    `;
  }).join('');

  overlay.innerHTML = `<svg>${lines}</svg>`;
}

function renderPanel(): void {
  let panel = document.getElementById(PANEL_ID);
  if (!panel) {
    panel = document.createElement('div');
    panel.id = PANEL_ID;
    document.body.appendChild(panel);
  }

  if (!currentGuide) {
    panel.remove();
    return;
  }

  const level = currentGuide.levels[activeStep];
  const total = currentGuide.levels.length;

  panel.innerHTML = `
    <div class="guide-header">
      <span class="guide-step-badge">Step ${activeStep + 1} of ${total} — AI Drawing Guide</span>
      <button class="guide-close" id="tv-guide-close">×</button>
    </div>
    ${activeStep === 0 ? `<div class="guide-summary">💡 ${escapeHtml(currentGuide.summary)}</div>` : ''}
    <div class="guide-type" style="color:${level.color}">${LEVEL_LABELS[level.type]}</div>
    <div class="guide-price" style="color:${level.color}">${formatPrice(level.price)}</div>
    <div style="font-weight:600;margin-bottom:4px">${escapeHtml(level.label)}</div>
    <div class="guide-desc">${escapeHtml(level.description)}</div>
    <div class="guide-actions">
      <button class="guide-btn secondary" id="tv-guide-prev" ${activeStep === 0 ? 'disabled' : ''}>← Previous</button>
      <button class="guide-btn success" id="tv-guide-draw">Draw on Chart</button>
      <button class="guide-btn primary" id="tv-guide-next">${activeStep === total - 1 ? 'Finish' : 'Next →'}</button>
    </div>
    <div class="guide-actions" style="margin-top:8px">
      <button class="guide-btn secondary" id="tv-guide-all">Apply All Lines</button>
      <button class="guide-btn secondary" id="tv-guide-clear">Clear Guide</button>
    </div>
    <div class="guide-dots">
      ${currentGuide.levels.map((_, i) =>
        `<div class="guide-dot${i === activeStep ? ' active' : ''}${currentGuide!.levels[i].drawn ? ' done' : ''}" data-step="${i}"></div>`,
      ).join('')}
    </div>
  `;

  document.getElementById('tv-guide-close')?.addEventListener('click', () => closeDrawingGuide());
  document.getElementById('tv-guide-prev')?.addEventListener('click', () => goToStep(activeStep - 1));
  document.getElementById('tv-guide-next')?.addEventListener('click', () => {
    if (activeStep === total - 1) closeDrawingGuide();
    else goToStep(activeStep + 1);
  });
  document.getElementById('tv-guide-draw')?.addEventListener('click', () => drawCurrentLevel());
  document.getElementById('tv-guide-all')?.addEventListener('click', () => drawAllLevels());
  document.getElementById('tv-guide-clear')?.addEventListener('click', () => closeDrawingGuide());
  panel.querySelectorAll('.guide-dot').forEach(dot => {
    dot.addEventListener('click', () => goToStep(Number((dot as HTMLElement).dataset.step)));
  });
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function goToStep(step: number): void {
  if (!currentGuide) return;
  activeStep = Math.max(0, Math.min(step, currentGuide.levels.length - 1));
  renderOverlay();
  renderPanel();
}

async function drawCurrentLevel(): Promise<void> {
  if (!currentGuide) return;
  const level = currentGuide.levels[activeStep];
  level.drawn = true;
  onRequestNativeDraw?.(level);
  renderPanel();
}

async function drawAllLevels(): Promise<void> {
  if (!currentGuide) return;
  for (const level of currentGuide.levels) {
    level.drawn = true;
    onRequestNativeDraw?.(level);
    await new Promise(r => setTimeout(r, 600));
  }
  renderPanel();
}

export function startDrawingGuide(
  guide: DrawingGuide,
  options?: { onNativeDraw?: (level: DrawingLevel) => void },
): void {
  injectGuideStyles();
  currentGuide = guide;
  activeStep = 0;
  onRequestNativeDraw = options?.onNativeDraw ?? null;
  renderOverlay();
  renderPanel();

  const reposition = () => { renderOverlay(); };
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, true);

  const observer = new MutationObserver(() => renderOverlay());
  const chart = getChartPane() || document.body;
  observer.observe(chart, { childList: true, subtree: true, attributes: true });

  (currentGuide as DrawingGuide & { _cleanup?: () => void })._cleanup = () => {
    window.removeEventListener('resize', reposition);
    window.removeEventListener('scroll', reposition, true);
    observer.disconnect();
  };
}

export function closeDrawingGuide(): void {
  const cleanup = (currentGuide as DrawingGuide & { _cleanup?: () => void })?._cleanup;
  cleanup?.();
  currentGuide = null;
  activeStep = 0;
  document.getElementById(OVERLAY_ID)?.remove();
  document.getElementById(PANEL_ID)?.remove();
}

export function getCurrentGuide(): DrawingGuide | null {
  return currentGuide;
}

export function isGuideActive(): boolean {
  return currentGuide !== null;
}