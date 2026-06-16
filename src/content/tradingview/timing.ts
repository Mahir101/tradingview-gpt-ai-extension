export async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function waitUntil(
  predicate: () => boolean,
  options?: { timeoutMs?: number; intervalMs?: number },
): Promise<boolean> {
  const timeoutMs = options?.timeoutMs ?? 8000;
  const intervalMs = options?.intervalMs ?? 150;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(intervalMs);
  }

  return predicate();
}

const STATUS_LABELS: Record<string, string> = {
  batch_started: 'Batch started — preparing chart…',
  batch_complete: 'Batch complete — check results below',
  analyze_complete: 'Analysis complete',
  complete: 'Multi-timeframe capture complete',
  chatgpt_ready: 'Screenshots sent — wait for ChatGPT, then Import response',
  switching_symbol: 'Switching symbol…',
  skipped_symbol: 'Skipped symbol (not found)',
  analyzing: 'Sending screenshot to AI…',
  analyzing_chart: 'Capturing chart and asking AI…',
  testing: 'Applying indicator combo…',
};

export function formatStatusStep(step: string): string {
  if (STATUS_LABELS[step]) return STATUS_LABELS[step];

  if (step.startsWith('switching_symbol_')) {
    return `Switching to ${step.replace('switching_symbol_', '')}…`;
  }
  if (step.startsWith('skipped_symbol_')) {
    return `Skipped ${step.replace('skipped_symbol_', '')}`;
  }
  if (step.startsWith('testing_')) {
    return `Testing combo: ${step.replace('testing_', '').replace(/_/g, ' + ')}`;
  }
  if (step.startsWith('analyzing_')) {
    return 'Analyzing with AI…';
  }
  if (step.startsWith('switching_')) {
    return `Switching to ${step.replace('switching_', '')} timeframe…`;
  }
  if (step.startsWith('copied_')) {
    return `Captured ${step.replace('copied_', '')} screenshot`;
  }
  if (step.startsWith('pasting_')) {
    return `Pasting ${step.replace('pasting_', '')} into ChatGPT…`;
  }
  if (step.startsWith('skipped_')) {
    return `Skipped: ${step.replace('skipped_', '').replace(/_/g, ' ')}`;
  }

  return step.replace(/_/g, ' ');
}