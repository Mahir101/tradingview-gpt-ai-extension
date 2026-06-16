import { findSymbolSearchButton, getSymbolText, getWatchlistSymbols } from './tv-dom';
import { sleep, waitUntil } from './timing';

export { getWatchlistSymbols };

const DEFAULT_DELAY = 300;

async function clickElement(el: HTMLElement): Promise<void> {
  el.click();
  await sleep(DEFAULT_DELAY);
}

function findSymbolSearchInput(): HTMLInputElement | null {
  return document.querySelector('input[data-role="search"]')
    || document.querySelector('[class*="search"] input')
    || document.querySelector('input[placeholder*="Search"]')
    || document.querySelector('input[placeholder*="symbol" i]');
}

export async function switchToSymbol(symbol: string): Promise<void> {
  const searchBtn = findSymbolSearchButton();
  if (searchBtn) {
    await clickElement(searchBtn);
    await sleep(600);
  }

  const input = findSymbolSearchInput();
  if (!input) throw new Error('Symbol search input not found — click the BTCUSD button in toolbar');

  input.focus();
  input.value = symbol;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(900);

  const results = Array.from(document.querySelectorAll(
    '[data-role="list-item"], [class*="item-"], [class*="symbol-"]',
  )) as HTMLElement[];

  const upper = symbol.toUpperCase();
  const match = results.find(el => (el.textContent || '').toUpperCase().includes(upper));

  if (match) {
    await clickElement(match);
  } else {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  }

  const switched = await waitUntil(
    () => {
      const current = getSymbolText().toUpperCase();
      return current.includes(upper) && current !== 'UNKNOWN';
    },
    { timeoutMs: 6000, intervalMs: 250 },
  );

  if (!switched) throw new Error(`Failed to switch to ${symbol}`);
  await sleep(600);
}