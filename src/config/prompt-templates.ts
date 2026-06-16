export const DEFAULT_ANALYSIS_PROMPT = `Act as a professional trader with 15+ years of experience.

Analyze this TradingView chart with {{indicator1}}{{indicator2}}.

Context:
- Symbol: {{symbol}}
- Timeframe: {{timeframe}}
- Current price: {{price}}

Provide:
1. **Signal**: Clear BUY / SELL / WAIT with confidence (1–10)
2. **Setup quality**: Strengths and weaknesses of this indicator combination
3. **Price action confluence**: How indicators align or conflict with structure, S/R, liquidity
4. **Key levels**: Support, resistance, invalidation
5. **Risk/Reward**: Suggested entry, stop-loss, take-profit with R:R ratio
6. **Verdict**: Rate this combo for this symbol/timeframe (1–10) and one-line summary

Be concise, actionable, and trader-focused. No disclaimers.`;

/** Stable marker — must appear in prompt so the content script knows it was inserted */
export const MULTITF_PROMPT_MARKER = 'TV_AI_LAB_4TF';

export const MULTITF_CHATGPT_PROMPT = `${MULTITF_PROMPT_MARKER}: I will paste 4 TradingView charts (1m, 5m, 15m, 1h — labeled before each image). Analyze all TFs together (SMC: structure, liquidity, OB, FVG).

Reply with headings:
## Signal — LONG/SHORT/WAIT, confidence X/10
## Key levels — one line each with exact prices:
Support: $PRICE — reason
Resistance: $PRICE — reason
Entry: $PRICE — reason
Stop-loss: $PRICE — reason
Take-profit: $PRICE — reason
Invalidation: $PRICE — reason

End with this JSON block (3–8 levels, real prices):
\`\`\`json
{"summary":"trade thesis","levels":[{"type":"support","price":0,"label":"S1","description":"why"},{"type":"entry","price":0,"label":"Entry","description":"why"},{"type":"stop_loss","price":0,"label":"Stop","description":"why"}]}
\`\`\`
Types: support, resistance, entry, stop_loss, take_profit, invalidation, other.`;

export const DRAWING_GUIDE_PROMPT = `You are a professional trader teaching a student how to mark up a chart.

Analyze this chart for {{symbol}} on {{timeframe}} timeframe. Current price: {{price}}.

Identify every important price level the trader should draw on the chart. For each level explain WHY it matters in one sentence.

You MUST end your response with a JSON block exactly like this (no markdown fences around the whole response, but include this JSON block):

\`\`\`json
{
  "summary": "One sentence trade thesis",
  "levels": [
    { "type": "support", "price": 42000, "label": "Demand zone", "description": "Previous swing low with high volume" },
    { "type": "resistance", "price": 45000, "label": "Supply zone", "description": "Rejected 3 times at this level" },
    { "type": "entry", "price": 43200, "label": "Long entry", "description": "Break and retest of resistance" },
    { "type": "stop_loss", "price": 42500, "label": "Stop", "description": "Below support invalidates setup" },
    { "type": "take_profit", "price": 44800, "label": "TP1", "description": "First target at resistance" }
  ]
}
\`\`\`

Valid types: support, resistance, entry, stop_loss, take_profit, trendline, invalidation, other.
Use exact numeric prices visible on the chart. Include 3–8 levels.`;

export const BATCH_SUMMARY_PROMPT = `You tested {{count}} indicator combinations on {{symbol}} ({{timeframe}}).

Here are the results:

{{results}}

Rank the top 3 combinations for this setup. Explain why each works or fails.
Suggest the single best combo and whether to combine them into one Pine Script.`;

export const CHAT_SYSTEM_PROMPT = `You are an expert trading analyst copilot embedded in TradingView.
You help traders test indicator combinations (max 2 on free plan), interpret charts, and compare setups.
Be direct, use trader language, and reference price action + indicators together.
When comparing combos, use a simple score out of 10.
When asked to mark up or draw levels, always include a JSON block with levels array using types: support, resistance, entry, stop_loss, take_profit, invalidation, other.`;

export const PINE_SCRIPT_PROMPT = `Generate a TradingView Pine Script v5 indicator that combines:
{{indicators}}

Requirements:
- Single overlay or single pane script (user has 2-indicator limit)
- Default parameters matching standard settings
- Clear buy/sell or trend signals
- Include //@version=5 header
- Comment each section`;

export function fillPromptTemplate(
  template: string,
  vars: Record<string, string | number | undefined>,
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const val = vars[key];
    return val !== undefined ? String(val) : '';
  });
}

export function comboPromptVars(
  indicator1: string,
  indicator2?: string,
  context?: { symbol?: string; timeframe?: string; price?: string },
): Record<string, string> {
  return {
    indicator1,
    indicator2: indicator2 ? ` + ${indicator2}` : '',
    symbol: context?.symbol ?? 'Unknown',
    timeframe: context?.timeframe ?? 'Unknown',
    price: context?.price ?? 'N/A',
  };
}