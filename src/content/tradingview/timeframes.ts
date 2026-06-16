import type { Timeframe } from '../../types';
import { findTimeframeButton, getTimeframeText } from './tv-dom';
import { sleep } from './timing';

const TF_LABELS: Record<Timeframe, string[]> = {
  '1m': ['1m', '1 minute', '1 min'],
  '5m': ['5m', '5 minutes', '5 min'],
  '15m': ['15m', '15 minutes', '15 min'],
  '30m': ['30m', '30 minutes', '30 min'],
  '1h': ['1h', '1 hour', '60m', '60'],
  '2h': ['2h', '2 hours', '120m', '120'],
  '4h': ['4h', '4 hours', '240m', '240'],
  '1D': ['1d', '1 day', 'd', 'daily'],
};

const TF_DATA: Record<Timeframe, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '2h': '120',
  '4h': '240',
  '1D': '1D',
};

async function click(el: HTMLElement): Promise<void> {
  el.click();
  await sleep(400);
}

function openIntervalMenu(): void {
  const menuBtn = document.querySelector(
    '#header-toolbar-intervals button, '
    + 'button[data-name="intervals"], '
    + 'button[aria-label*="interval" i], '
    + 'button[aria-label*="Interval" i], '
    + '[id*="toolbar-intervals"] button',
  ) as HTMLElement | null;
  menuBtn?.click();
}

function findIntervalInMenu(dataValue: string, timeframe: Timeframe): HTMLElement | null {
  const selectors = [
    `[data-role="menu"] [data-value="${dataValue}"]`,
    `[data-role="menuitem"][data-value="${dataValue}"]`,
    `div[data-value="${dataValue}"]`,
    `button[data-value="${dataValue}"]`,
    `[role="option"][data-value="${dataValue}"]`,
    `[role="menuitem"][data-value="${dataValue}"]`,
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (el) return el;
  }

  const labels = TF_LABELS[timeframe] || [timeframe];
  const items = document.querySelectorAll(
    '[data-role="menuitem"], [role="menuitem"], [role="option"], [data-value], [class*="item"]',
  );
  for (const item of items) {
    const text = item.textContent?.trim().toLowerCase() || '';
    if (labels.some(label => text === label || text.startsWith(`${label} `))) {
      return item as HTMLElement;
    }
  }

  return null;
}

function timeframeMatches(expected: Timeframe, actual: string): boolean {
  const normalized = actual.trim().toLowerCase();
  const labels = TF_LABELS[expected] || [expected];
  return labels.some(label => normalized === label || normalized.startsWith(label));
}

export async function switchToTimeframe(timeframe: Timeframe): Promise<void> {
  const dataValue = TF_DATA[timeframe];
  if (!dataValue) throw new Error(`Unsupported timeframe: ${timeframe}`);

  if (timeframeMatches(timeframe, getTimeframeText())) return;

  let btn = findTimeframeButton(timeframe);
  if (!btn || btn.getAttribute('aria-checked') !== 'true') {
    openIntervalMenu();
    await sleep(600);
    btn = findIntervalInMenu(dataValue, timeframe) || findTimeframeButton(timeframe);
  }

  if (!btn) {
    throw new Error(
      `Cannot switch to ${timeframe} — click the interval dropdown on TradingView and add ${timeframe} to favorites`,
    );
  }

  if (btn.getAttribute('aria-checked') !== 'true') {
    await click(btn);
    await sleep(1400);
  }

  if (!timeframeMatches(timeframe, getTimeframeText())) {
    throw new Error(`TradingView did not switch to ${timeframe} — try selecting ${timeframe} manually once, then retry`);
  }
}