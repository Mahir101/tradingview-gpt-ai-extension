import { fillPromptTemplate } from './prompt-templates';

export type AnalysisType =
  | 'standard'
  | 'smc'
  | 'levels'
  | 'risk'
  | 'scalp'
  | 'swing'
  | 'sentiment'
  | 'compare';

const PROMPTS: Record<AnalysisType, string> = {
  standard: `Act as a professional trader. Analyze {{symbol}} on {{timeframe}} (price {{price}}).
Give: Signal BUY/SELL/WAIT with confidence 1-10, key S/R levels, entry, stop, targets, and R:R.`,

  smc: `Smart Money Concepts analysis for {{symbol}} {{timeframe}} @ {{price}}.
Cover: market structure (BOS/CHoCH), liquidity sweeps, order blocks, FVGs, premium/discount, inducement.
End with clear long/short/wait and invalidation level.`,

  levels: `List only key price levels for {{symbol}} on {{timeframe}} ({{price}}).
Format: Support, Resistance, Entry, Stop-loss, TP1, TP2, Invalidation — each with exact price and one-line reason.`,

  risk: `Risk-focused trade plan for {{symbol}} {{timeframe}} @ {{price}}.
Position sizing notes, stop placement, R:R on 2 targets, max risk %, and what invalidates the trade.`,

  scalp: `Scalp setup for {{symbol}} — focus 1m-15m context on {{timeframe}} @ {{price}}.
Quick entry trigger, tight stop, 1-2 targets, session timing, and when to skip.`,

  swing: `Swing trade setup for {{symbol}} on {{timeframe}} @ {{price}}.
Higher-TF bias, hold duration, wider stops, 2-3 targets, and catalysts to watch.`,

  sentiment: `Trader psychology + sentiment read on {{symbol}} {{timeframe}} @ {{price}}.
Crowd positioning, FOMO/fear zones, likely stop hunts, and contrarian vs trend-follow view.`,

  compare: `Compare bullish vs bearish case for {{symbol}} on {{timeframe}} @ {{price}}.
Two columns: bull thesis + bear thesis, then which side has edge and why.`,
};

export function buildAnalysisPrompt(
  type: AnalysisType,
  ctx: { symbol: string; timeframe: string; price: string },
): string {
  const template = PROMPTS[type] || PROMPTS.standard;
  return fillPromptTemplate(template, ctx);
}

export const ANALYSIS_TYPE_LABELS: Record<AnalysisType, string> = {
  standard: 'Standard trade plan',
  smc: 'Smart Money (SMC)',
  levels: 'Key levels only',
  risk: 'Risk & R:R',
  scalp: 'Scalp setup',
  swing: 'Swing setup',
  sentiment: 'Sentiment & psychology',
  compare: 'Bull vs Bear',
};