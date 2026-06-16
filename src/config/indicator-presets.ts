import type { IndicatorDef, IndicatorPreset } from '../types';

export const INDICATORS: Record<string, IndicatorDef> = {
  ema: { id: 'ema', name: 'EMA', searchTerm: 'Moving Average Exponential', category: 'trend' },
  sma: { id: 'sma', name: 'SMA', searchTerm: 'Moving Average Simple', category: 'trend' },
  ichimoku: { id: 'ichimoku', name: 'Ichimoku', searchTerm: 'Ichimoku Cloud', category: 'trend' },
  vwap: { id: 'vwap', name: 'VWAP', searchTerm: 'VWAP', category: 'trend' },
  rsi: { id: 'rsi', name: 'RSI', searchTerm: 'Relative Strength Index', category: 'momentum' },
  macd: { id: 'macd', name: 'MACD', searchTerm: 'MACD', category: 'momentum' },
  stoch: { id: 'stoch', name: 'Stochastic', searchTerm: 'Stochastic', category: 'momentum' },
  cci: { id: 'cci', name: 'CCI', searchTerm: 'Commodity Channel Index', category: 'momentum' },
  bb: { id: 'bb', name: 'Bollinger Bands', searchTerm: 'Bollinger Bands', category: 'volatility' },
  atr: { id: 'atr', name: 'ATR', searchTerm: 'Average True Range', category: 'volatility' },
  kc: { id: 'kc', name: 'Keltner Channels', searchTerm: 'Keltner Channels', category: 'volatility' },
  obv: { id: 'obv', name: 'OBV', searchTerm: 'On Balance Volume', category: 'volume' },
  vol: { id: 'vol', name: 'Volume', searchTerm: 'Volume', category: 'volume' },
  adx: { id: 'adx', name: 'ADX', searchTerm: 'Average Directional Index', category: 'momentum' },
  supertrend: { id: 'supertrend', name: 'Supertrend', searchTerm: 'Supertrend', category: 'trend' },
};

export const INDICATOR_PRESETS: IndicatorPreset[] = [
  {
    id: 'scalping',
    name: 'Scalping',
    description: 'Fast momentum + volatility for 1m–5m charts',
    indicators: [INDICATORS.ema, INDICATORS.rsi, INDICATORS.macd, INDICATORS.bb, INDICATORS.vwap],
  },
  {
    id: 'swing',
    name: 'Swing Trading',
    description: 'Trend + momentum for 1h–4h holds',
    indicators: [INDICATORS.ema, INDICATORS.sma, INDICATORS.rsi, INDICATORS.macd, INDICATORS.ichimoku],
  },
  {
    id: 'crypto',
    name: 'Crypto',
    description: 'Volatility-heavy combos for BTC/ETH alts',
    indicators: [INDICATORS.ema, INDICATORS.bb, INDICATORS.rsi, INDICATORS.atr, INDICATORS.obv],
  },
  {
    id: 'stocks',
    name: 'Stocks',
    description: 'Classic equity setups with volume confirmation',
    indicators: [INDICATORS.sma, INDICATORS.macd, INDICATORS.rsi, INDICATORS.vol, INDICATORS.vwap],
  },
  {
    id: 'trend-following',
    name: 'Trend Following',
    description: 'Ride strong trends with confirmation',
    indicators: [INDICATORS.ema, INDICATORS.supertrend, INDICATORS.adx, INDICATORS.ichimoku, INDICATORS.macd],
  },
  {
    id: 'mean-reversion',
    name: 'Mean Reversion',
    description: 'Range-bound setups with overbought/oversold signals',
    indicators: [INDICATORS.bb, INDICATORS.rsi, INDICATORS.stoch, INDICATORS.cci, INDICATORS.kc],
  },
];

export function getPresetById(id: string): IndicatorPreset | undefined {
  return INDICATOR_PRESETS.find(p => p.id === id);
}