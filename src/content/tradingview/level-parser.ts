import { LEVEL_COLORS, LEVEL_LABELS, type DrawingGuide, type DrawingLevel, type DrawingLevelType } from '../../types/drawing-guide';

const VALID_TYPES: DrawingLevelType[] = [
  'support', 'resistance', 'entry', 'stop_loss', 'take_profit', 'trendline', 'invalidation', 'other',
];

function normalizeType(raw: string): DrawingLevelType {
  const t = raw.toLowerCase().replace(/[\s-]+/g, '_');
  if (t.includes('stop')) return 'stop_loss';
  if (t.includes('take') || t.includes('tp') || t.includes('target')) return 'take_profit';
  if (t.includes('support')) return 'support';
  if (t.includes('resist')) return 'resistance';
  if (t.includes('entry')) return 'entry';
  if (t.includes('invalid')) return 'invalidation';
  if (t.includes('trend')) return 'trendline';
  if (VALID_TYPES.includes(t as DrawingLevelType)) return t as DrawingLevelType;
  return 'other';
}

function parsePrice(raw: unknown): number | null {
  if (typeof raw === 'number' && !isNaN(raw)) return raw;
  if (typeof raw === 'string') {
    const n = parseFloat(raw.replace(/[$,]/g, ''));
    if (!isNaN(n) && n > 0) return n;
  }
  return null;
}

export function extractJsonFromText(text: string): object | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) {
    try { return JSON.parse(fenced[1].trim()); } catch { /* continue */ }
  }

  const brace = text.match(/\{[\s\S]*"levels"\s*:\s*\[[\s\S]*\]\s*[\s\S]*\}/);
  if (brace) {
    try { return JSON.parse(brace[0]); } catch { /* continue */ }
  }

  return null;
}

function levelFromParsed(item: Record<string, unknown>, index: number): DrawingLevel | null {
  const price = parsePrice(item.price);
  if (price === null) return null;

  const type = normalizeType(String(item.type || item.level_type || 'other'));
  const label = String(item.label || item.name || LEVEL_LABELS[type]);
  const description = String(item.description || item.reason || item.note || '');

  return {
    id: `level_${index}_${price}`,
    type,
    price,
    label,
    description,
    color: LEVEL_COLORS[type],
  };
}

export function parseLevelsFromAI(
  text: string,
  context?: { symbol?: string; timeframe?: string; source?: DrawingGuide['source'] },
): DrawingGuide | null {
  const json = extractJsonFromText(text);
  if (json && typeof json === 'object' && 'levels' in json) {
    const data = json as { summary?: string; levels?: Record<string, unknown>[] };
    const levels = (data.levels || [])
      .map((item, i) => levelFromParsed(item, i))
      .filter((l): l is DrawingLevel => l !== null);

    if (levels.length) {
      return {
        id: `guide_${Date.now()}`,
        source: context?.source ?? 'ai-analysis',
        symbol: context?.symbol ?? 'Unknown',
        timeframe: context?.timeframe ?? 'Unknown',
        summary: data.summary || 'AI-suggested chart markup',
        levels,
        createdAt: Date.now(),
      };
    }
  }

  return parseLevelsFromProse(text, context);
}

function parseLevelsFromProse(
  text: string,
  context?: { symbol?: string; timeframe?: string; source?: DrawingGuide['source'] },
): DrawingGuide | null {
  const levels: DrawingLevel[] = [];
  const seen = new Set<number>();

  const labeledPatterns: { type: DrawingLevelType; pattern: RegExp }[] = [
    { type: 'support', pattern: /(?:^|\n)\s*(?:\*\*)?(?:support|s\d?)(?:\*\*)?\s*[:|\-–]\s*\$?([\d,]+(?:\.\d+)?)/gim },
    { type: 'resistance', pattern: /(?:^|\n)\s*(?:\*\*)?(?:resist(?:ance)?|r\d?)(?:\*\*)?\s*[:|\-–]\s*\$?([\d,]+(?:\.\d+)?)/gim },
    { type: 'entry', pattern: /(?:^|\n)\s*(?:\*\*)?entry(?:\*\*)?\s*[:|\-–]\s*\$?([\d,]+(?:\.\d+)?)/gim },
    { type: 'stop_loss', pattern: /(?:^|\n)\s*(?:\*\*)?(?:stop[- ]?loss|stop)(?:\*\*)?\s*[:|\-–]\s*\$?([\d,]+(?:\.\d+)?)/gim },
    { type: 'take_profit', pattern: /(?:^|\n)\s*(?:\*\*)?(?:take[- ]?profit|tp\d?|target)(?:\*\*)?\s*[:|\-–]\s*\$?([\d,]+(?:\.\d+)?)/gim },
    { type: 'invalidation', pattern: /(?:^|\n)\s*(?:\*\*)?invalidat(?:ion)?(?:\*\*)?\s*[:|\-–]\s*\$?([\d,]+(?:\.\d+)?)/gim },
  ];

  for (const { type, pattern } of labeledPatterns) {
    let m;
    while ((m = pattern.exec(text)) !== null) {
      const price = parseFloat(m[1].replace(/,/g, ''));
      if (isNaN(price) || seen.has(price)) continue;
      seen.add(price);
      levels.push({
        id: `level_${levels.length}_${price}`,
        type,
        price,
        label: LEVEL_LABELS[type],
        description: `AI identified ${LEVEL_LABELS[type].toLowerCase()} at ${price}`,
        color: LEVEL_COLORS[type],
      });
    }
  }

  if (!levels.length) return null;

  return {
    id: `guide_${Date.now()}`,
    source: context?.source ?? 'ai-analysis',
    symbol: context?.symbol ?? 'Unknown',
    timeframe: context?.timeframe ?? 'Unknown',
    summary: 'Levels extracted from AI analysis',
    levels: levels.slice(0, 8),
    createdAt: Date.now(),
  };
}