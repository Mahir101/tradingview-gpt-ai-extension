import { getChartPane } from './tv-dom';

const SIDEBAR_ID = 'tv-ai-lab-sidebar';
const TOGGLE_ID = 'tv-ai-lab-toggle';
const RESIZE_ID = 'tv-ai-lab-resize';
const EXTENSION_CHROME_IDS = [SIDEBAR_ID, TOGGLE_ID, RESIZE_ID];

let hiddenDepth = 0;
const previousStyles = new Map<string, {
  display: string;
  visibility: string;
  opacity: string;
  pointerEvents: string;
}>();

function findCaptureRoot(): HTMLElement | null {
  const candidates = [
    document.querySelector('.layout__area--center'),
    document.querySelector('[class*="layout__area--center"]'),
    getChartPane(),
    document.querySelector('.chart-container'),
    document.querySelector('[class*="chart-container"]'),
    document.querySelector('[class*="chart-gui-wrapper"]'),
  ].filter((el): el is HTMLElement => el instanceof HTMLElement);

  let best: HTMLElement | null = null;
  let bestArea = 0;
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    const area = rect.width * rect.height;
    if (area > bestArea) {
      bestArea = area;
      best = el;
    }
  }

  return best;
}

function canvasSearchRoot(root: HTMLElement): HTMLElement {
  return (root.closest('.layout__area--center')
    || root.closest('[class*="layout__area--center"]')
    || root) as HTMLElement;
}

export function setExtensionChromeHidden(hidden: boolean): void {
  if (hidden) {
    hiddenDepth++;
    if (hiddenDepth > 1) return;

    for (const id of EXTENSION_CHROME_IDS) {
      const el = document.getElementById(id);
      if (!el) continue;
      previousStyles.set(id, {
        display: el.style.display,
        visibility: el.style.visibility,
        opacity: el.style.opacity,
        pointerEvents: el.style.pointerEvents,
      });
      el.style.display = 'none';
      el.style.visibility = 'hidden';
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
    }
    return;
  }

  if (hiddenDepth > 0) hiddenDepth--;
  if (hiddenDepth > 0) return;

  for (const id of EXTENSION_CHROME_IDS) {
    const el = document.getElementById(id);
    if (!el) continue;
    const prev = previousStyles.get(id);
    el.style.display = prev?.display || '';
    el.style.visibility = prev?.visibility || '';
    el.style.opacity = prev?.opacity || '';
    el.style.pointerEvents = prev?.pointerEvents || '';
  }
  previousStyles.clear();
}

export function getExtensionChromeState(): string {
  return EXTENSION_CHROME_IDS.map(id => {
    const el = document.getElementById(id);
    if (!el) return `${id}=missing`;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return `${id}=display:${style.display},visibility:${style.visibility},opacity:${style.opacity},rect:${Math.round(rect.width)}x${Math.round(rect.height)}`;
  }).join(' | ');
}

function hideExtensionChrome(): () => void {
  setExtensionChromeHidden(true);
  return () => setExtensionChromeHidden(false);
}

function waitForPaint(): Promise<void> {
  return new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

function compositeCanvases(root: HTMLElement): string {
  const searchRoot = canvasSearchRoot(root);
  const rect = searchRoot.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));

  const output = document.createElement('canvas');
  output.width = w;
  output.height = h;
  const ctx = output.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser');

  ctx.fillStyle = '#131722';
  ctx.fillRect(0, 0, w, h);

  const canvases = Array.from(searchRoot.querySelectorAll('canvas')).filter(canvas => {
    const bounds = canvas.getBoundingClientRect();
    return bounds.width >= 2 && bounds.height >= 2;
  });

  if (!canvases.length) {
    throw new Error('Chart canvas not ready — wait for the chart to load, then try again');
  }

  let drew = 0;
  for (const canvas of canvases) {
    const bounds = canvas.getBoundingClientRect();
    const x = bounds.left - rect.left;
    const y = bounds.top - rect.top;
    try {
      ctx.drawImage(canvas, x, y, bounds.width, bounds.height);
      drew++;
    } catch {
      // Skip tainted canvases (rare on TradingView).
    }
  }

  if (!drew) {
    throw new Error('Could not read chart canvas — refresh TradingView and try again');
  }

  return output.toDataURL('image/jpeg', 0.55);
}

export async function captureChartScreenshot(): Promise<string> {
  const root = findCaptureRoot();
  if (!root) {
    throw new Error('Chart area not found — wait for TradingView to finish loading');
  }

  const restore = hideExtensionChrome();
  try {
    await waitForPaint();
    return compositeCanvases(root);
  } finally {
    restore();
  }
}
