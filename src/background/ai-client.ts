import { getProviderConfig } from '../config/ai-providers';
import { CHAT_SYSTEM_PROMPT } from '../config/prompt-templates';
import type { AIProvider, ChatMessage, ExtensionSettings } from '../types';

export type { ChatMessage };

export interface AIModel {
  id: string;
  name: string;
}

function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

function extractScore(text: string): number | undefined {
  const patterns = [
    /(?:score|rating|confidence)[:\s]*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?/i,
    /(\d+(?:\.\d+)?)\s*\/\s*10/,
    /\*\*Signal\*\*[^]*?(?:confidence|confidence)[:\s]*(\d+)/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) {
      const n = parseFloat(m[1]);
      if (n >= 0 && n <= 10) return Math.round(n);
    }
  }
  return undefined;
}

async function callOpenAICompatible(
  endpoint: string,
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  imageDataUrl?: string,
  extraHeaders?: Record<string, string>,
): Promise<string> {
  const apiMessages = messages.map(m => {
    if (m.imageDataUrl || (m.role === 'user' && imageDataUrl && m === messages[messages.length - 1])) {
      const img = m.imageDataUrl || imageDataUrl!;
      return {
        role: m.role,
        content: [
          { type: 'text', text: m.content },
          { type: 'image_url', image_url: { url: img.startsWith('data:') ? img : `data:image/png;base64,${img}` } },
        ],
      };
    }
    return { role: m.role, content: m.content };
  });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://trading-ai-lab.extension',
      'X-Title': 'Trading AI Lab',
      ...extraHeaders,
    },
    body: JSON.stringify({ model, messages: apiMessages, max_tokens: 2048 }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`API error ${res.status}: ${err.slice(0, 300)}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? data.choices?.[0]?.text ?? '';
}

async function callGemini(
  settings: ExtensionSettings,
  messages: ChatMessage[],
  imageDataUrl?: string,
): Promise<string> {
  const model = settings.model || 'gemini-2.0-flash';
  const url = `${settings.apiEndpoint || 'https://generativelanguage.googleapis.com/v1beta/models'}/${model}:generateContent?key=${settings.apiKey}`;

  const parts: object[] = [];
  const lastUser = [...messages].reverse().find(m => m.role === 'user');
  if (lastUser) parts.push({ text: lastUser.content });

  const img = imageDataUrl || lastUser?.imageDataUrl;
  if (img) {
    parts.push({
      inline_data: { mime_type: 'image/png', data: dataUrlToBase64(img) },
    });
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { maxOutputTokens: 2048 },
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gemini error ${res.status}: ${err.slice(0, 300)}`);
  }

  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text).join('') ?? '';
}

async function callAnthropic(
  settings: ExtensionSettings,
  messages: ChatMessage[],
  imageDataUrl?: string,
): Promise<string> {
  const userMessages = messages.filter(m => m.role !== 'system');
  const system = messages.find(m => m.role === 'system')?.content || CHAT_SYSTEM_PROMPT;
  const last = userMessages[userMessages.length - 1];

  const content: object[] = [{ type: 'text', text: last?.content || '' }];
  const img = imageDataUrl || last?.imageDataUrl;
  if (img) {
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: dataUrlToBase64(img) },
    });
  }

  const res = await fetch(settings.apiEndpoint || 'https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': settings.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: settings.model,
      max_tokens: 2048,
      system,
      messages: [{ role: 'user', content }],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Anthropic error ${res.status}: ${err.slice(0, 300)}`);
  }

  const data = await res.json();
  return data.content?.map((b: { text?: string }) => b.text).join('') ?? '';
}

async function callLocal(
  settings: ExtensionSettings,
  messages: ChatMessage[],
  imageDataUrl?: string,
): Promise<string> {
  const last = messages[messages.length - 1];
  const img = imageDataUrl || last?.imageDataUrl;

  const res = await fetch(settings.apiEndpoint || 'http://localhost:11434/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: settings.model || 'llava',
      messages: messages.map(m => ({
        role: m.role,
        content: m.content,
        images: m.imageDataUrl ? [dataUrlToBase64(m.imageDataUrl)] : undefined,
      })),
      stream: false,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Local LLM error ${res.status}: ${err.slice(0, 300)}`);
  }

  const data = await res.json();
  return data.message?.content ?? '';
}

export async function analyzeWithAI(
  settings: ExtensionSettings,
  prompt: string,
  imageDataUrl?: string,
  history: ChatMessage[] = [],
): Promise<{ text: string; score?: number }> {
  if (settings.aiProvider === 'chatgpt-tab') {
    throw new Error('ChatGPT tab mode — use paste flow instead');
  }

  if (!settings.apiKey && settings.aiProvider !== 'local') {
    throw new Error('API key not configured. Open extension Settings and save your key.');
  }

  const messages: ChatMessage[] = [
    { role: 'system', content: CHAT_SYSTEM_PROMPT },
    ...history.filter(m => m.role !== 'system'),
    { role: 'user', content: prompt, imageDataUrl },
  ];

  let text: string;

  switch (settings.aiProvider) {
    case 'gemini':
      text = await callGemini(settings, messages, imageDataUrl);
      break;
    case 'anthropic':
      text = await callAnthropic(settings, messages, imageDataUrl);
      break;
    case 'local':
      text = await callLocal(settings, messages, imageDataUrl);
      break;
    case 'grok':
      text = await callOpenAICompatible(
        settings.apiEndpoint || 'https://api.x.ai/v1/chat/completions',
        settings.apiKey,
        settings.model || 'grok-2-vision-1212',
        messages,
        imageDataUrl,
      );
      break;
    case 'openrouter':
    case 'openai':
    default:
      text = await callOpenAICompatible(
        settings.apiEndpoint || getProviderConfig(settings.aiProvider).defaultEndpoint,
        settings.apiKey,
        settings.model || getProviderConfig(settings.aiProvider).defaultModel,
        messages,
        imageDataUrl,
      );
  }

  if (!text) throw new Error('Empty response from AI');
  return { text, score: extractScore(text) };
}

export async function chatWithAI(
  settings: ExtensionSettings,
  userMessage: string,
  history: ChatMessage[],
  imageDataUrl?: string,
): Promise<{ text: string; score?: number }> {
  const prior = history.filter(m => m.role !== 'system' && m.content !== userMessage);
  return analyzeWithAI(settings, userMessage, imageDataUrl, prior);
}

export async function fetchModels(provider: AIProvider, apiKey: string): Promise<AIModel[]> {
  const config = getProviderConfig(provider);

  if (provider === 'openrouter' && apiKey) {
    try {
      const res = await fetch(config.modelsEndpoint!, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();
      const visionModels = (data.data || [])
        .filter((m: { id: string; architecture?: { modality?: string } }) =>
          m.architecture?.modality?.includes('image')
          || m.id.includes('vision')
          || m.id.includes('gemini')
          || m.id.includes('gpt-4')
          || m.id.includes('claude')
          || m.id.includes('llama')
          || m.id.includes('qwen'),
        )
        .slice(0, 80)
        .map((m: { id: string; name?: string }) => ({
          id: m.id,
          name: m.name || m.id,
        }));
      return visionModels.length ? visionModels : config.presetModels;
    } catch {
      return config.presetModels;
    }
  }

  return config.presetModels;
}