export type DrawingLevelType =
  | 'support'
  | 'resistance'
  | 'entry'
  | 'stop_loss'
  | 'take_profit'
  | 'trendline'
  | 'invalidation'
  | 'other';

export interface DrawingLevel {
  id: string;
  type: DrawingLevelType;
  price: number;
  label: string;
  description: string;
  color: string;
  drawn?: boolean;
}

export interface DrawingGuide {
  id: string;
  source: 'ai-analysis' | 'chat' | 'manual';
  symbol: string;
  timeframe: string;
  summary: string;
  levels: DrawingLevel[];
  createdAt: number;
}

export const LEVEL_COLORS: Record<DrawingLevelType, string> = {
  support: '#089981',
  resistance: '#f23645',
  entry: '#2962ff',
  stop_loss: '#ff9800',
  take_profit: '#9c27b0',
  trendline: '#00bcd4',
  invalidation: '#ff5722',
  other: '#787b86',
};

export const LEVEL_LABELS: Record<DrawingLevelType, string> = {
  support: 'Support',
  resistance: 'Resistance',
  entry: 'Entry',
  stop_loss: 'Stop Loss',
  take_profit: 'Take Profit',
  trendline: 'Trendline',
  invalidation: 'Invalidation',
  other: 'Key Level',
};