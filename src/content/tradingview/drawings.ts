import { priceToY } from './drawing-guide';
import type { DrawingLevel } from '../../types/drawing-guide';
import { findHorizontalLineTool, getChartPane } from './tv-dom';

const DEFAULT_DELAY = 400;

async function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

async function clickAt(el: HTMLElement, x: number, y: number): Promise<void> {
  const opts: MouseEventInit = { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window };
  el.dispatchEvent(new MouseEvent('mousedown', opts));
  el.dispatchEvent(new MouseEvent('mouseup', opts));
  el.dispatchEvent(new MouseEvent('click', opts));
  await sleep(DEFAULT_DELAY);
}

export async function drawLevelOnChart(level: DrawingLevel): Promise<boolean> {
  const chart = getChartPane();
  if (!chart) return false;

  const rect = chart.getBoundingClientRect();
  const y = priceToY(level.price, rect);
  if (y === null) return false;

  const hLine = findHorizontalLineTool();
  if (hLine) {
    await clickAt(hLine, hLine.getBoundingClientRect().left + 5, hLine.getBoundingClientRect().top + 5);
    await sleep(400);
  }

  const x = rect.left + rect.width * 0.55;
  await clickAt(chart, x, y);
  await sleep(200);
  await clickAt(chart, x + 40, y);

  return true;
}

export function parsePriceLevels(text: string): number[] {
  const levels = new Set<number>();
  const patterns = [
    /(?:support|resistance|level|s\/r|entry|stop|tp|target|invalidation)[:\s]*\$?([\d,]+(?:\.\d+)?)/gi,
    /\$?([\d,]+\.\d{2,6})\b/g,
  ];

  for (const pattern of patterns) {
    let m;
    while ((m = pattern.exec(text)) !== null) {
      const n = parseFloat(m[1].replace(/,/g, ''));
      if (n > 0.0001 && n < 1_000_000) levels.add(n);
    }
  }

  return Array.from(levels).slice(0, 8);
}

export async function applyHorizontalLevels(levels: number[]): Promise<{ applied: number; levels: number[] }> {
  let applied = 0;
  for (const price of levels.slice(0, 8)) {
    const ok = await drawLevelOnChart({
      id: `bulk_${price}`,
      type: 'other',
      price,
      label: 'Level',
      description: '',
      color: '#787b86',
    });
    if (ok) applied++;
    await sleep(500);
  }
  return { applied, levels };
}

async function clickElement(el: HTMLElement): Promise<void> {
  el.click();
  await sleep(DEFAULT_DELAY);
}

export async function openPineEditor(): Promise<boolean> {
  const pineBtn = Array.from(document.querySelectorAll('button, a, span')).find(el =>
    (el.textContent || el.getAttribute('title') || '').toLowerCase().includes('pine editor'),
  ) as HTMLElement | undefined;

  if (pineBtn) {
    await clickElement(pineBtn);
    return true;
  }

  const indicatorsBtn = findIndicatorsButton();
  if (indicatorsBtn) {
    await clickElement(indicatorsBtn);
    await sleep(500);
    const pineTab = Array.from(document.querySelectorAll('button, [role="tab"]')).find(el =>
      (el.textContent || '').toLowerCase().includes('pine'),
    ) as HTMLElement | undefined;
    if (pineTab) {
      await clickElement(pineTab);
      return true;
    }
  }

  return false;
}

function findIndicatorsButton(): HTMLElement | null {
  return document.querySelector('button[data-name="open-indicators-dialog"]') as HTMLElement | null;
}

export async function pastePineScript(script: string): Promise<void> {
  const opened = await openPineEditor();
  if (!opened) {
    await navigator.clipboard.writeText(script);
    throw new Error('Pine Editor not found — script copied to clipboard instead');
  }

  await sleep(800);

  const editor = document.querySelector('.monaco-editor textarea')
    || document.querySelector('[class*="pine"] textarea')
    || document.querySelector('textarea');

  if (editor instanceof HTMLTextAreaElement) {
    editor.focus();
    editor.value = script;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }

  await navigator.clipboard.writeText(script);
}