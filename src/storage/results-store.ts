import type { AnalysisResult } from '../types';

const BATCH_KEY = 'latest_batch_results';
const SESSION_KEY = 'batch_session_id';

export async function saveBatchResult(result: AnalysisResult): Promise<void> {
  const stored = await chrome.storage.local.get([BATCH_KEY, SESSION_KEY]);
  const sessionId = stored[SESSION_KEY] || `session_${Date.now()}`;
  const results: AnalysisResult[] = stored[BATCH_KEY] || [];

  if (!stored[SESSION_KEY]) {
    await chrome.storage.local.set({ [SESSION_KEY]: sessionId });
  }

  results.push(result);
  await chrome.storage.local.set({
    [BATCH_KEY]: results,
    [`result_${result.id}`]: result,
  });
}

export async function getBatchResults(): Promise<AnalysisResult[]> {
  const stored = await chrome.storage.local.get(BATCH_KEY);
  return (stored[BATCH_KEY] as AnalysisResult[]) || [];
}

export async function clearBatchResults(): Promise<void> {
  const results = await getBatchResults();
  const keys = results.map(r => `result_${r.id}`);
  await chrome.storage.local.remove([BATCH_KEY, SESSION_KEY, ...keys]);
}

export async function startNewBatchSession(): Promise<void> {
  await clearBatchResults();
  await chrome.storage.local.set({ [SESSION_KEY]: `session_${Date.now()}` });
}