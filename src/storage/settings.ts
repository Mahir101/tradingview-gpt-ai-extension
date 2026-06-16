import { DEFAULT_ANALYSIS_PROMPT } from '../config/prompt-templates';
import type { ExtensionSettings } from '../types';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  aiProvider: 'openrouter',
  apiKey: '',
  apiEndpoint: 'https://openrouter.ai/api/v1/chat/completions',
  model: 'google/gemini-2.0-flash-exp:free',
  customModel: '',
  switchDelayMs: 2000,
  screenshotQuality: 90,
  analysisPromptTemplate: DEFAULT_ANALYSIS_PROMPT,
  activePresetId: 'swing',
  customIndicators: [],
  sidebarOpen: true,
  sidebarWidth: 320,
  watchlistSymbols: [],
  onboardingComplete: false,
};

export async function getSettings(): Promise<ExtensionSettings> {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored } as ExtensionSettings;
}

export async function saveSettings(partial: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.sync.set(next);
  return next;
}