import type { BatchMode, IndicatorCombo, IndicatorDef } from '../types';

function comboId(a: IndicatorDef, b?: IndicatorDef): string {
  return b ? `${a.id}+${b.id}` : a.id;
}

function comboLabel(a: IndicatorDef, b?: IndicatorDef): string {
  return b ? `${a.name} + ${b.name}` : a.name;
}

function makeCombo(a: IndicatorDef, b?: IndicatorDef): IndicatorCombo {
  if (b) {
    return {
      id: comboId(a, b),
      label: comboLabel(a, b),
      indicators: [a, b],
    };
  }
  return {
    id: comboId(a),
    label: comboLabel(a),
    indicators: [a],
  };
}

export function generateCombos(
  indicators: IndicatorDef[],
  mode: BatchMode,
  options?: { fixedIndicatorId?: string; maxCombos?: number },
): IndicatorCombo[] {
  const max = options?.maxCombos ?? 30;
  const combos: IndicatorCombo[] = [];

  if (mode === 'sequential' || mode === 'full-batch') {
    for (let i = 0; i < indicators.length; i++) {
      for (let j = i + 1; j < indicators.length; j++) {
        combos.push(makeCombo(indicators[i], indicators[j]));
        if (combos.length >= max) return combos;
      }
    }
    return combos;
  }

  const fixedId = options?.fixedIndicatorId;
  const fixed = indicators.find(i => i.id === fixedId) ?? indicators[0];

  if (mode === 'fixed-first') {
    for (const other of indicators) {
      if (other.id === fixed.id) continue;
      combos.push(makeCombo(fixed, other));
      if (combos.length >= max) break;
    }
    return combos;
  }

  if (mode === 'fixed-second') {
    for (const other of indicators) {
      if (other.id === fixed.id) continue;
      combos.push(makeCombo(other, fixed));
      if (combos.length >= max) break;
    }
    return combos;
  }

  return combos;
}