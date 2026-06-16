import type { AnalysisType } from './analysis-prompts';

export type ActionCategory = 'analysis' | 'capture' | 'indicators' | 'drawing' | 'chat' | 'export' | 'chart';

export interface WorkflowAction {
  id: string;
  category: ActionCategory;
  title: string;
  description: string;
  analysisType?: AnalysisType;
}

export const ACTION_CATEGORIES: { id: ActionCategory; label: string }[] = [
  { id: 'analysis', label: 'AI Analysis' },
  { id: 'capture', label: 'Capture & ChatGPT' },
  { id: 'indicators', label: 'Indicators & Batch' },
  { id: 'drawing', label: 'Draw on Chart' },
  { id: 'chat', label: 'Chat & History' },
  { id: 'export', label: 'Export & Scripts' },
  { id: 'chart', label: 'Chart Utilities' },
];

export const WORKFLOW_ACTIONS: WorkflowAction[] = [
  // AI Analysis
  { id: 'analyze-standard', category: 'analysis', title: 'Analyze chart', description: 'Full trade plan on current chart', analysisType: 'standard' },
  { id: 'analyze-smc', category: 'analysis', title: 'SMC analysis', description: 'Structure, liquidity, OB, FVG', analysisType: 'smc' },
  { id: 'analyze-levels', category: 'analysis', title: 'Key levels only', description: 'S/R, entry, stop, targets', analysisType: 'levels' },
  { id: 'analyze-risk', category: 'analysis', title: 'Risk & R:R', description: 'Stops, sizing, invalidation', analysisType: 'risk' },
  { id: 'analyze-scalp', category: 'analysis', title: 'Scalp setup', description: 'Fast 1m–15m style plan', analysisType: 'scalp' },
  { id: 'analyze-swing', category: 'analysis', title: 'Swing setup', description: 'Higher-TF hold plan', analysisType: 'swing' },
  { id: 'analyze-sentiment', category: 'analysis', title: 'Sentiment read', description: 'Psychology & crowd positioning', analysisType: 'sentiment' },
  { id: 'analyze-compare', category: 'analysis', title: 'Bull vs Bear', description: 'Both sides then pick edge', analysisType: 'compare' },
  { id: 'analyze-and-guide', category: 'analysis', title: 'Analyze + draw guide', description: 'AI analysis then level walkthrough', analysisType: 'standard' },

  // Capture
  { id: 'multitf-start', category: 'capture', title: '4-TF capture', description: 'No API — pastes to chatgpt.com tab' },
  { id: 'import-chatgpt', category: 'capture', title: 'Import ChatGPT', description: 'Pull latest reply into lab' },
  { id: 'screenshot', category: 'capture', title: 'Screenshot chart', description: 'Save PNG of current view' },

  // Indicators
  { id: 'batch-start', category: 'indicators', title: 'Favorites batch', description: 'Test saved favorite pairs + AI' },
  { id: 'watchlist-scan', category: 'indicators', title: 'Scan watchlist', description: 'Favorites batch across symbols' },
  { id: 'remove-indicators', category: 'indicators', title: 'Remove indicators', description: 'Clear all studies from chart' },

  // Drawing
  { id: 'drawing-guide', category: 'drawing', title: 'AI drawing guide', description: 'AI finds levels, step-by-step draw' },
  { id: 'guide-from-analysis', category: 'drawing', title: 'Guide from analysis', description: 'Parse last AI text → guide' },
  { id: 'draw-all-lines', category: 'drawing', title: 'Draw all lines', description: 'Horizontal lines from analysis' },
  { id: 'draw-levels', category: 'drawing', title: 'Draw key levels', description: 'Same as draw all from last text' },
  { id: 'close-guide', category: 'drawing', title: 'Close guide', description: 'Remove overlay & panel' },

  // Chat
  { id: 'open-chat', category: 'chat', title: 'Open chat', description: 'Ask questions with screenshot' },
  { id: 'clear-chat', category: 'chat', title: 'Clear chat history', description: 'Reset sidebar conversation' },

  // Export
  { id: 'export-md', category: 'export', title: 'Export Markdown', description: 'Batch results report' },
  { id: 'export-html', category: 'export', title: 'Export HTML', description: 'Formatted batch report' },
  { id: 'gen-pine', category: 'export', title: 'Generate Pine', description: 'Script from best combo' },

  // Chart
  { id: 'open-settings', category: 'chart', title: 'Extension settings', description: 'API key & model in popup' },
  { id: 'stop-all', category: 'chart', title: 'Stop all jobs', description: 'Cancel batch / capture / cycle' },
];

export function getActionsByCategory(category: ActionCategory): WorkflowAction[] {
  return WORKFLOW_ACTIONS.filter(a => a.category === category);
}
