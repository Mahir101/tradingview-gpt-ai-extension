import type { IndicatorCombo, IndicatorDef } from '../../types';
import { sleep, waitUntil } from './timing';
import {
  findIndicatorsButton,
  findLegendStudyRemoveButtons,
  getChartContext,
} from './tv-dom';

export { getChartContext };

const MAX_FREE_INDICATORS = 2;
const CLICK_DELAY = 300;

async function clickElement(el: HTMLElement): Promise<void> {
  el.scrollIntoView({ block: 'nearest' });
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  el.click();
  await sleep(CLICK_DELAY);
}

async function waitForIndicatorCount(expected: number, timeoutMs = 6000): Promise<void> {
  await waitUntil(
    () => countActiveIndicators() === expected,
    { timeoutMs, intervalMs: 200 },
  );
}

function findIndicatorDialog(): HTMLElement | null {
  return document.querySelector('[data-name="indicators-dialog"]');
}

function findSearchInput(): HTMLInputElement | null {
  const dialog = findIndicatorDialog();
  if (!dialog) return null;
  return dialog.querySelector('#indicators-dialog-search-input')
    || dialog.querySelector('[data-qa-id="ui-lib-Input-input indicators-dialog-search-input"]')
    || dialog.querySelector('input[role="searchbox"]')
    || dialog.querySelector('input[placeholder="Search"]');
}

function findCloseButton(): HTMLElement | null {
  const dialog = findIndicatorDialog();
  return dialog?.querySelector('button[data-qa-id="close"]') as HTMLElement | null;
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function setInputValue(input: HTMLInputElement, value: string): void {
  input.focus();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (setter) setter.call(input, value);
  else input.value = value;

  input.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function isBuiltInListItem(el: HTMLElement): boolean {
  const dataId = el.getAttribute('data-id') || '';
  return dataId.startsWith('STD;');
}

function findBuiltInsSidebarButton(): HTMLElement | null {
  const dialog = findIndicatorDialog();
  if (!dialog) return null;

  return dialog.querySelector('[data-qa-id="indicator-sidebar-item-built-ins"]') as HTMLElement | null
    || Array.from(dialog.querySelectorAll('[data-qa-id^="indicator-sidebar-item"]')).find(item =>
      normalizeText(item.textContent || '').includes('technicals'),
    ) as HTMLElement | undefined
    || null;
}

function findFavoritesSidebarButton(): HTMLElement | null {
  const dialog = findIndicatorDialog();
  if (!dialog) return null;

  const sidebarItems = Array.from(dialog.querySelectorAll(
    '[data-qa-id^="indicator-sidebar-item"], [role="tab"], button, [class*="sidebar"] [class*="item"]',
  )) as HTMLElement[];

  return sidebarItems.find(item => {
    const qa = item.getAttribute('data-qa-id') || '';
    const label = normalizeText(item.textContent || item.getAttribute('aria-label') || '');
    return qa.toLowerCase().includes('favorite')
      || label === 'favorites'
      || label.includes('favorites');
  }) || null;
}

async function selectBuiltInsCategory(): Promise<void> {
  const btn = findBuiltInsSidebarButton();
  if (!btn) return;

  const isActive = btn.className.includes('active-')
    || btn.querySelector('[class*="active-"]') !== null;
  if (!isActive) {
    await clickElement(btn);
    await sleep(500);
  }
}

async function selectFavoritesCategory(): Promise<void> {
  const btn = findFavoritesSidebarButton();
  if (!btn) throw new Error('Favorites category not found in Indicators dialog');

  const isActive = btn.className.includes('active-')
    || btn.getAttribute('aria-selected') === 'true'
    || btn.querySelector('[class*="active-"]') !== null;
  if (!isActive) {
    await clickElement(btn);
    await sleep(700);
  }
}

function getListItems(builtInsOnly = true): HTMLElement[] {
  const dialog = findIndicatorDialog();
  if (!dialog) return [];

  const items = Array.from(dialog.querySelectorAll('[data-role="list-item"]')) as HTMLElement[];
  return builtInsOnly ? items.filter(isBuiltInListItem) : items;
}

function indicatorSourceFromDataId(dataId: string): IndicatorDef['source'] {
  if (dataId.startsWith('STD;')) return 'builtin';
  if (dataId.startsWith('PUB;')) return 'community';
  if (dataId.startsWith('USER;')) return 'private';
  return 'unknown';
}

function sanitizeIndicatorId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)
    || `indicator-${Date.now()}`;
}

function getListItemTitle(el: HTMLElement): string {
  return (el.getAttribute('data-title')
    || el.querySelector('.title-cIIj4HrJ')?.textContent
    || el.querySelector('[class*="title"]')?.textContent
    || el.textContent
    || '').trim();
}

function scoreListItem(el: HTMLElement, indicator: IndicatorDef): number {
  if (!isBuiltInListItem(el)) return 0;

  const dataTitle = normalizeText(el.getAttribute('data-title') || '');
  const text = normalizeText(el.querySelector('.title-cIIj4HrJ')?.textContent || el.textContent || '');
  const term = normalizeText(indicator.searchTerm);
  const short = normalizeText(indicator.name);

  if (dataTitle === term || text === term) return 100;
  if (dataTitle.startsWith(term) || text.startsWith(term)) return 90;
  if (dataTitle.includes(term) || text.includes(term)) return 80;
  if (dataTitle === short || text === short) return 85;
  if (dataTitle.includes(short) || text.includes(short)) return 70;

  return 0;
}

function findBestListItem(indicator: IndicatorDef): HTMLElement | null {
  const items = getListItems(true);
  let best: HTMLElement | null = null;
  let bestScore = 0;

  for (const item of items) {
    const score = scoreListItem(item, indicator);
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  return bestScore >= 70 ? best : null;
}

async function waitForSearchResults(indicator: IndicatorDef, timeoutMs = 5000): Promise<HTMLElement | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const match = findBestListItem(indicator);
    if (match) return match;
    await sleep(200);
  }
  return findBestListItem(indicator);
}

async function openIndicatorsDialog(): Promise<void> {
  await openIndicatorsDialogRaw();
  await selectBuiltInsCategory();
}

async function openIndicatorsDialogRaw(): Promise<void> {
  if (findIndicatorDialog()) return;

  const btn = findIndicatorsButton();
  if (!btn) throw new Error('Indicators button not found');
  await clickElement(btn);
  await waitUntil(() => findIndicatorDialog() !== null, { timeoutMs: 4000, intervalMs: 100 });

  if (!findIndicatorDialog()) {
    throw new Error('Indicators dialog did not open');
  }
}

async function closeIndicatorsDialog(): Promise<void> {
  const closeBtn = findCloseButton();
  if (closeBtn) {
    await clickElement(closeBtn);
    await sleep(300);
    return;
  }
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(300);
}

async function clearSearch(): Promise<void> {
  const input = findSearchInput();
  if (!input) return;
  setInputValue(input, '');
  await sleep(300);
}

export async function readFavoriteIndicators(): Promise<IndicatorDef[]> {
  await openIndicatorsDialogRaw();
  try {
    await selectFavoritesCategory();
    await sleep(700);

    const favorites = new Map<string, IndicatorDef>();
    for (const item of getListItems(false)) {
      const dataId = item.getAttribute('data-id') || '';
      const name = getListItemTitle(item);
      if (!dataId || !name) continue;

      const id = sanitizeIndicatorId(dataId || name);
      favorites.set(dataId || name, {
        id,
        name,
        searchTerm: name,
        category: 'other',
        dataId,
        source: indicatorSourceFromDataId(dataId),
        lastSeenAt: Date.now(),
      });
    }

    return Array.from(favorites.values());
  } finally {
    await closeIndicatorsDialog();
  }
}

/**
 * Batch algorithm (free plan = max 2 indicators):
 *
 * FOR each combo [A, B]:
 *   1. REMOVE — delete all study indicators from chart legend (0 on chart)
 *   2. ADD #1 — open dialog → search A → click list item → wait
 *   3. ADD #2 — search B → click list item → wait (dialog stays open)
 *   4. CLOSE dialog
 *   5. WAIT chart render
 *   6. CAPTURE + AI analyze
 *   → next combo repeats from REMOVE
 */
export async function removeAllIndicators(): Promise<number> {
  let removed = 0;

  for (let i = 0; i < 12; i++) {
    const buttons = findLegendStudyRemoveButtons();
    if (!buttons.length) break;
    await clickElement(buttons[0]);
    removed++;
    await waitForIndicatorCount(Math.max(0, buttons.length - 1), 3000);
  }

  await waitForIndicatorCount(0, 4000);
  return removed;
}

export function countActiveIndicators(): number {
  return findLegendStudyRemoveButtons().length;
}

async function addIndicatorInOpenDialog(indicator: IndicatorDef): Promise<void> {
  if (countActiveIndicators() >= MAX_FREE_INDICATORS) {
    throw new Error(`Free plan limit: already have ${MAX_FREE_INDICATORS} indicators on chart`);
  }

  const input = findSearchInput();
  if (!input) throw new Error('Indicator search input not found');

  await selectBuiltInsCategory();
  await clearSearch();
  setInputValue(input, indicator.searchTerm);
  await sleep(600);

  const match = await waitForSearchResults(indicator);
  if (!match) {
    throw new Error(
      `Built-in indicator not found: ${indicator.name} (searched "${indicator.searchTerm}" in Technicals)`,
    );
  }

  // Click the row (not favorite star / action buttons)
  const row = match.querySelector('.main-WeNdU0sq') as HTMLElement || match;
  const beforeCount = countActiveIndicators();
  await clickElement(row);
  await waitForIndicatorCount(beforeCount + 1, 5000);
}

function scoreFavoriteListItem(el: HTMLElement, indicator: IndicatorDef): number {
  const dataId = el.getAttribute('data-id') || '';
  const title = normalizeText(getListItemTitle(el));
  const expectedDataId = indicator.dataId || '';
  const expectedTitle = normalizeText(indicator.name || indicator.searchTerm);

  if (expectedDataId && dataId === expectedDataId) return 100;
  if (title && expectedTitle && title === expectedTitle) return 90;
  if (title && expectedTitle && (title.includes(expectedTitle) || expectedTitle.includes(title))) return 70;
  return 0;
}

function findFavoriteListItem(indicator: IndicatorDef): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestScore = 0;
  for (const item of getListItems(false)) {
    const score = scoreFavoriteListItem(item, indicator);
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return bestScore >= 70 ? best : null;
}

async function waitForFavoriteResult(indicator: IndicatorDef, timeoutMs = 5000): Promise<HTMLElement | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const match = findFavoriteListItem(indicator);
    if (match) return match;
    await sleep(200);
  }
  return findFavoriteListItem(indicator);
}

async function addFavoriteIndicatorInOpenDialog(indicator: IndicatorDef): Promise<void> {
  if (countActiveIndicators() >= MAX_FREE_INDICATORS) {
    throw new Error(`Free plan limit: already have ${MAX_FREE_INDICATORS} indicators on chart`);
  }

  await selectFavoritesCategory();
  await clearSearch();

  let match = await waitForFavoriteResult(indicator, 1200);
  const input = findSearchInput();
  if (!match && input) {
    setInputValue(input, indicator.searchTerm || indicator.name);
    await sleep(700);
    match = await waitForFavoriteResult(indicator);
  }

  if (!match) {
    throw new Error(`Favorite indicator not found: ${indicator.name}`);
  }

  const row = match.querySelector('.main-WeNdU0sq') as HTMLElement || match;
  const beforeCount = countActiveIndicators();
  await clickElement(row);
  await waitForIndicatorCount(beforeCount + 1, 7000);
}

export async function applyIndicatorCombo(
  combo: IndicatorCombo,
  delayMs = 2000,
): Promise<void> {
  // STEP 1: REMOVE all current indicators
  await removeAllIndicators();
  await sleep(500);

  const toAdd = combo.indicators.slice(0, MAX_FREE_INDICATORS);
  if (!toAdd.length) throw new Error('Combo has no indicators');

  // STEP 2–3: ADD both indicators in one dialog session
  await openIndicatorsDialog();

  try {
    for (let i = 0; i < toAdd.length; i++) {
      await addIndicatorInOpenDialog(toAdd[i]);
      if (i < toAdd.length - 1) await sleep(delayMs);
    }
  } finally {
    // STEP 4: CLOSE dialog
    await closeIndicatorsDialog();
  }

  // STEP 5: WAIT for chart to render both indicators
  await waitForIndicatorCount(toAdd.length, delayMs + 2000);
  await sleep(Math.min(delayMs, 1200));
}

export async function applyFavoriteIndicatorCombo(
  combo: IndicatorCombo,
  delayMs = 2000,
): Promise<void> {
  await removeAllIndicators();
  await sleep(500);

  const toAdd = combo.indicators.slice(0, MAX_FREE_INDICATORS);
  if (!toAdd.length) throw new Error('Combo has no indicators');

  await openIndicatorsDialogRaw();

  try {
    for (let i = 0; i < toAdd.length; i++) {
      await addFavoriteIndicatorInOpenDialog(toAdd[i]);
      if (i < toAdd.length - 1) await sleep(delayMs);
    }
  } finally {
    await closeIndicatorsDialog();
  }

  await waitForIndicatorCount(toAdd.length, delayMs + 3000);
  await sleep(Math.min(delayMs, 1200));
}

export async function waitForChartReady(expectedIndicators: number, delayMs = 2000): Promise<void> {
  await waitForIndicatorCount(expectedIndicators, delayMs + 3000);
  await sleep(400);
}

export async function swapSecondIndicator(
  newSecond: IndicatorDef,
  delayMs = 2000,
): Promise<void> {
  // Smart replacement mode: keep first indicator, only swap the second
  const buttons = findLegendStudyRemoveButtons();
  if (buttons.length >= 2) {
    await clickElement(buttons[buttons.length - 1]);
    await sleep(600);
  } else if (buttons.length === 1) {
    // Only one on chart — replace it
    await clickElement(buttons[0]);
    await sleep(600);
  }

  await openIndicatorsDialog();
  try {
    await addIndicatorInOpenDialog(newSecond);
  } finally {
    await closeIndicatorsDialog();
  }

  await sleep(delayMs);
}
