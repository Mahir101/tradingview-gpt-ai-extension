export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '2h' | '4h' | '1D';

export type BatchMode = 'sequential' | 'fixed-first' | 'fixed-second' | 'full-batch';

export type AIProvider = 'openrouter' | 'grok' | 'gemini' | 'anthropic' | 'openai' | 'local' | 'chatgpt-tab';

export interface IndicatorDef {
  id: string;
  name: string;
  searchTerm: string;
  category: 'trend' | 'momentum' | 'volatility' | 'volume' | 'other';
  dataId?: string;
  source?: 'builtin' | 'community' | 'private' | 'favorite' | 'unknown';
  lastSeenAt?: number;
}

export interface IndicatorCombo {
  id: string;
  indicators: [IndicatorDef] | [IndicatorDef, IndicatorDef];
  label: string;
}

export interface IndicatorPreset {
  id: string;
  name: string;
  description: string;
  indicators: IndicatorDef[];
}

export interface BatchRunConfig {
  mode: BatchMode;
  combos: IndicatorCombo[];
  delayMs: number;
  screenshotAfterEach: boolean;
  analyzeAfterEach: boolean;
  fixedIndicatorId?: string;
  maxCombos?: number;
}

export interface ChartContext {
  symbol: string;
  timeframe: string;
  price?: string;
  url: string;
}

export interface AnalysisResult {
  id: string;
  combo: IndicatorCombo;
  symbol: string;
  timeframe: string;
  screenshotDataUrl?: string;
  aiResponse?: string;
  score?: number;
  timestamp: number;
}

export interface DebugLogEntry {
  timestamp: number;
  source: 'background' | 'tradingview' | 'chatgpt' | 'popup';
  event: string;
  detail?: string;
}

export interface ExtensionSettings {
  aiProvider: AIProvider;
  apiKey: string;
  apiEndpoint: string;
  model: string;
  customModel: string;
  switchDelayMs: number;
  screenshotQuality: number;
  analysisPromptTemplate: string;
  activePresetId: string;
  customIndicators: IndicatorDef[];
  sidebarOpen: boolean;
  sidebarWidth: number;
  watchlistSymbols: string[];
  onboardingComplete: boolean;
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  imageDataUrl?: string;
  timestamp?: number;
}

export interface CycleState {
  running: boolean;
  paused: boolean;
  currentIndex: number;
  total: number;
  mode: 'timeframes' | 'indicators' | 'watchlist';
}

export type BackgroundMessageType =
  | 'START_CYCLE'
  | 'START_INDICATOR_BATCH'
  | 'START_FAVORITES_BATCH'
  | 'START_WATCHLIST_SCAN'
  | 'PAUSE_BATCH'
  | 'RESUME_BATCH'
  | 'SKIP_COMBO'
  | 'STOP_CYCLE'
  | 'CYCLE_STOPPED'
  | 'STATUS'
  | 'ERROR'
  | 'GET_STATE'
  | 'ANALYZE_NOW'
  | 'GET_SETTINGS'
  | 'SAVE_SETTINGS'
  | 'FETCH_MODELS'
  | 'BATCH_PROGRESS'
  | 'ANALYSIS_RESULT'
  | 'CHAT_SEND'
  | 'CHAT_RESPONSE'
  | 'CHAT_HISTORY'
  | 'EXPORT_REPORT'
  | 'GENERATE_PINE'
  | 'DRAW_LEVELS'
  | 'PINE_SCRIPT_READY'
  | 'START_DRAWING_GUIDE'
  | 'GUIDE_FROM_ANALYSIS'
  | 'DRAWING_GUIDE_READY'
  | 'DRAWING_GUIDE_STATUS'
  | 'GET_BATCH_RESULTS'
  | 'GET_FAVORITE_INDICATORS'
  | 'REFRESH_FAVORITE_INDICATORS'
  | 'OPEN_SIDEBAR'
  | 'FETCH_CHATGPT_RESPONSE'
  | 'ANALYZE_AND_GUIDE'
  | 'CLEAR_CHAT_HISTORY'
  | 'CAPTURE_SCREENSHOT'
  | 'SCREENSHOT_READY'
  | 'DEBUG_LOG'
  | 'GET_DEBUG_LOGS'
  | 'CLEAR_DEBUG_LOGS'
  | 'RUN_ACTION';

export interface BackgroundMessage {
  type: BackgroundMessageType;
  timeframe?: string;
  step?: string;
  error?: string;
  running?: boolean;
  paused?: boolean;
  currentIndex?: number;
  total?: number;
  combo?: IndicatorCombo;
  result?: AnalysisResult;
  settings?: Partial<ExtensionSettings>;
  message?: string;
  chatMessage?: ChatMessage;
  chatHistory?: ChatMessage[];
  models?: { id: string; name: string }[];
  format?: 'markdown' | 'html';
  pineScript?: string;
  symbol?: string;
  drawingGuide?: import('./drawing-guide').DrawingGuide;
  analysisText?: string;
  analysisType?: string;
  actionId?: string;
  screenshotDataUrl?: string;
  forceChatGpt?: boolean;
  debugLog?: DebugLogEntry;
  debugLogs?: DebugLogEntry[];
  indicators?: IndicatorDef[];
  maxPairs?: number;
}

export interface TradingViewMessage {
  type:
    | 'DO_STEP'
    | 'PING'
    | 'STOP_CYCLE'
    | 'APPLY_COMBO'
    | 'APPLY_FAVORITE_COMBO'
    | 'REMOVE_ALL_INDICATORS'
    | 'READ_FAVORITE_INDICATORS'
    | 'GET_CHART_CONTEXT'
    | 'CAPTURE_CHART'
    | 'SET_CAPTURE_UI_HIDDEN'
    | 'SET_AUTOMATION_UI_DETACHED'
    | 'TOGGLE_SIDEBAR'
    | 'GET_WATCHLIST'
    | 'SWITCH_SYMBOL'
    | 'DRAW_LEVELS'
    | 'PASTE_PINE_SCRIPT'
    | 'LAUNCH_DRAWING_GUIDE'
    | 'PARSE_GUIDE_LOCALLY'
    | 'CLOSE_DRAWING_GUIDE'
    | 'WAIT_CHART_READY';
  timeframe?: Timeframe;
  expectedIndicators?: number;
  open?: boolean;
  drawingGuide?: import('./drawing-guide').DrawingGuide;
  combo?: IndicatorCombo;
  delayMs?: number;
  symbol?: string;
  levels?: number[];
  pineScript?: string;
  analysisText?: string;
  hidden?: boolean;
  detached?: boolean;
}
