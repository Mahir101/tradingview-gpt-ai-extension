import type { ExtensionSettings } from '../types';

/** Use ChatGPT tab paste when provider is chatgpt-tab OR there is no API key (except local LLM). */
export function useChatGptPaste(settings: ExtensionSettings): boolean {
  return settings.aiProvider === 'chatgpt-tab'
    || (!settings.apiKey?.trim() && settings.aiProvider !== 'local');
}

export const CHATGPT_TAB_HINT =
  'Open chatgpt.com in a tab. No API key needed — you do not have to change the provider in Settings.';