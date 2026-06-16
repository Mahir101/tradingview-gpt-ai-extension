import type { AIProvider } from '../types';

export interface ProviderConfig {
  id: AIProvider;
  name: string;
  defaultEndpoint: string;
  modelsEndpoint?: string;
  defaultModel: string;
  presetModels: { id: string; name: string }[];
  needsApiKey: boolean;
}

export const AI_PROVIDERS: Record<AIProvider, ProviderConfig> = {
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    defaultEndpoint: 'https://openrouter.ai/api/v1/chat/completions',
    modelsEndpoint: 'https://openrouter.ai/api/v1/models',
    defaultModel: 'google/gemini-2.0-flash-exp:free',
    presetModels: [
      { id: 'google/gemini-2.0-flash-exp:free', name: 'Gemini 2.0 Flash (free)' },
      { id: 'meta-llama/llama-3.2-11b-vision-instruct:free', name: 'Llama 3.2 Vision (free)' },
      { id: 'qwen/qwen-2.5-vl-72b-instruct:free', name: 'Qwen 2.5 VL (free)' },
      { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet' },
      { id: 'openai/gpt-4o-mini', name: 'GPT-4o Mini' },
    ],
    needsApiKey: true,
  },
  grok: {
    id: 'grok',
    name: 'Grok (xAI)',
    defaultEndpoint: 'https://api.x.ai/v1/chat/completions',
    defaultModel: 'grok-2-vision-1212',
    presetModels: [
      { id: 'grok-2-vision-1212', name: 'Grok 2 Vision' },
      { id: 'grok-2-1212', name: 'Grok 2' },
    ],
    needsApiKey: true,
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta/models',
    defaultModel: 'gemini-2.0-flash',
    presetModels: [
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
      { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash' },
      { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro' },
    ],
    needsApiKey: true,
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    defaultEndpoint: 'https://api.anthropic.com/v1/messages',
    defaultModel: 'claude-3-5-sonnet-20241022',
    presetModels: [
      { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet' },
      { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku' },
    ],
    needsApiKey: true,
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o-mini',
    presetModels: [
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini' },
      { id: 'gpt-4o', name: 'GPT-4o' },
    ],
    needsApiKey: true,
  },
  local: {
    id: 'local',
    name: 'Local LLM (Ollama)',
    defaultEndpoint: 'http://localhost:11434/api/chat',
    defaultModel: 'llava',
    presetModels: [
      { id: 'llava', name: 'LLaVA (vision)' },
      { id: 'llama3.2-vision', name: 'Llama 3.2 Vision' },
      { id: 'bakllava', name: 'BakLLaVA' },
    ],
    needsApiKey: false,
  },
  'chatgpt-tab': {
    id: 'chatgpt-tab',
    name: 'ChatGPT Tab',
    defaultEndpoint: '',
    defaultModel: '',
    presetModels: [],
    needsApiKey: false,
  },
};

export function getProviderConfig(provider: AIProvider): ProviderConfig {
  return AI_PROVIDERS[provider] ?? AI_PROVIDERS.openrouter;
}