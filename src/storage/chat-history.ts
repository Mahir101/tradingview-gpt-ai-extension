import type { ChatMessage } from '../types';

const KEY = 'chat_history';
const MAX_MESSAGES = 100;

export async function getChatHistory(): Promise<ChatMessage[]> {
  const stored = await chrome.storage.local.get(KEY);
  return (stored[KEY] as ChatMessage[]) || [];
}

export async function addChatMessage(msg: ChatMessage): Promise<ChatMessage[]> {
  const history = await getChatHistory();
  const entry = { ...msg, timestamp: msg.timestamp ?? Date.now() };
  const next = [...history, entry].slice(-MAX_MESSAGES);
  await chrome.storage.local.set({ [KEY]: next });
  return next;
}

export async function clearChatHistory(): Promise<void> {
  await chrome.storage.local.remove(KEY);
}