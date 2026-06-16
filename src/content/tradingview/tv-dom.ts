import type { Timeframe } from '../../types';

const TF_TO_DATA_VALUE: Record<string, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '2h': '120',
  '4h': '240',
  '1D': '1D',
};

export function parsePriceText(text: string | null | undefined): number | null {
  if (!text) return null;
  const cleaned = text.replace(/[,\s$∅]/g, '').replace(/\+.*/, '');
  const n = parseFloat(cleaned);
  return !isNaN(n) && n > 0 ? n : null;
}

export function getSymbolText(): string {
  const toolbar = document.querySelector('.value-JQZ0HKD4')?.textContent?.trim();
  if (toolbar) return toolbar;

  const legendBtn = document.querySelector(
    '[data-qa-id="title-wrapper legend-source-title"] button',
  )?.textContent?.trim();
  return legendBtn || 'Unknown';
}

export function getTimeframeText(): string {
  const active = document.querySelector(
    'div[role="radiogroup"] button[role="radio"][aria-checked="true"] .value-nkSYIvDw',
  )?.textContent?.trim();
  if (active) return active;

  const legend = document.querySelector(
    '[data-qa-id="title-wrapper legend-source-interval"] button',
  )?.textContent?.trim();
  if (legend) return legend;

  const dataValue = document.querySelector(
    'div[role="radiogroup"] button[role="radio"][aria-checked="true"]',
  )?.getAttribute('data-value');
  return dataValue || 'Unknown';
}

export function getCurrentPrice(): string {
  const close = document.querySelector(
    '[data-test-id-value-title="C"] .valueValue-l31H9iuA, [data-test-id-value-title="C"] [class*="valueValue"]',
  )?.textContent?.trim();
  if (close && close !== '∅') return close;

  const anyValue = document.querySelector('[class*="valuesWrapper"] [class*="valueValue"]')?.textContent?.trim();
  return anyValue && anyValue !== '∅' ? anyValue : 'N/A';
}

export function getPriceRange(): { high: number; low: number; close: number } | null {
  const high = parsePriceText(
    document.querySelector('[data-test-id-value-title="H"] [class*="valueValue"]')?.textContent,
  );
  const low = parsePriceText(
    document.querySelector('[data-test-id-value-title="L"] [class*="valueValue"]')?.textContent,
  );
  const close = parsePriceText(
    document.querySelector('[data-test-id-value-title="C"] [class*="valueValue"]')?.textContent,
  );

  if (high && low && close) return { high, low, close };
  if (close) return { high: close * 1.02, low: close * 0.98, close };
  return null;
}

export function getChartContext(): {
  symbol: string;
  timeframe: string;
  price: string;
  url: string;
} {
  return {
    symbol: getSymbolText(),
    timeframe: getTimeframeText(),
    price: getCurrentPrice(),
    url: location.href,
  };
}

export function findTimeframeButton(timeframe: Timeframe): HTMLElement | null {
  const dataValue = TF_TO_DATA_VALUE[timeframe];
  if (!dataValue) return null;

  const modern = document.querySelector(
    `div[role="radiogroup"] button[role="radio"][data-value="${dataValue}"]`,
  ) as HTMLElement | null;
  if (modern) return modern;

  return document.querySelector(
    `#header-toolbar-intervals button[data-value="${dataValue}"]`,
  ) as HTMLElement | null;
}

export function getChartPane(): HTMLElement | null {
  return document.querySelector('[data-qa-id="pane-widget-chart-gui-wrapper"]')
    || document.querySelector('[data-qa-id="pane"]')
    || document.querySelector('.chart-markup-table.pane')
    || document.querySelector('.chart-container')
    || document.querySelector('[class*="chart-gui-wrapper"]');
}

export function findIndicatorsButton(): HTMLElement | null {
  return document.querySelector('button[data-name="open-indicators-dialog"]')
    || document.querySelector('#header-toolbar-indicators')
    || document.querySelector('button[aria-label*="Indicators"]') as HTMLElement | null;
}

export function findSymbolSearchButton(): HTMLElement | null {
  return document.querySelector('button[title="Symbol search"]')
    || document.querySelector('.searchButton-cq__ntSC button')
    || document.querySelector('#header-toolbar-symbol-search') as HTMLElement | null;
}

export function findHorizontalLineTool(): HTMLElement | null {
  return document.querySelector('[data-name="FavoriteToolbarLineToolHorzLine"]')
    || document.querySelector('[title="Horizontal line"]')
    || Array.from(document.querySelectorAll('button, span')).find(el =>
      (el.getAttribute('title') || el.getAttribute('aria-label') || '').toLowerCase().includes('horizontal line'),
    ) as HTMLElement | undefined || null;
}

export function findLegendStudyRemoveButtons(): HTMLElement[] {
  const buttons: HTMLElement[] = [];

  document.querySelectorAll('[data-qa-id="legend-source-item"]').forEach(item => {
    const btn = item.querySelector('[data-qa-id="legend-delete-action"]') as HTMLElement | null;
    if (btn) buttons.push(btn);
  });

  return buttons;
}

export function findIndicatorDialog(): HTMLElement | null {
  return document.querySelector('[data-name="indicators-dialog"]');
}

export function getWatchlistSymbols(): string[] {
  const symbols = new Set<string>();

  document.querySelectorAll('[data-test-id-widget-type="watchlist"] [data-symbol-full]').forEach(el => {
    const sym = el.getAttribute('data-symbol-full');
    if (sym) symbols.add(sym.toUpperCase());
  });

  document.querySelectorAll('[data-test-id-widget-type="watchlist"] [class*="symbol"]').forEach(el => {
    const text = el.textContent?.trim();
    if (text && text.length <= 20 && /^[A-Z0-9./:-]+$/i.test(text)) {
      symbols.add(text.toUpperCase());
    }
  });

  if (!symbols.size) {
    const current = getSymbolText();
    if (current !== 'Unknown') symbols.add(current);
  }

  return Array.from(symbols);
}