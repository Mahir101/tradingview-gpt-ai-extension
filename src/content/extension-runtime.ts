export const EXTENSION_REFRESH_HINT =
  'Extension was reloaded — refresh this page (F5 on TradingView and chatgpt.com), then try again.';

const BANNER_ID = 'tv-ai-context-banner';

export function isExtensionContextValid(): boolean {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

export function isContextInvalidatedError(message?: string): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return lower.includes('extension context invalidated')
    || lower.includes('context invalidated')
    || lower.includes('extension has been reloaded');
}

/** Long async jobs finish via STATUS/CHAT_RESPONSE — not the sendMessage callback. */
export function isTransientRuntimeError(message?: string): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return isContextInvalidatedError(message)
    || lower.includes('message port closed')
    || lower.includes('receiving end does not exist')
    || lower.includes('could not establish connection');
}

export function showContextInvalidatedBanner(): void {
  if (document.getElementById(BANNER_ID)) return;

  const banner = document.createElement('div');
  banner.id = BANNER_ID;
  banner.innerHTML = `
    <span>${EXTENSION_REFRESH_HINT}</span>
    <button type="button" id="tv-ai-context-refresh">Refresh page</button>
  `;
  Object.assign(banner.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    right: '0',
    zIndex: '10000000',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '12px',
    flexWrap: 'wrap',
    padding: '10px 16px',
    background: '#f23645',
    color: '#fff',
    fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif',
    fontSize: '13px',
    fontWeight: '600',
    boxShadow: '0 2px 12px rgba(0,0,0,.35)',
  });

  const btn = banner.querySelector('#tv-ai-context-refresh') as HTMLButtonElement | null;
  if (btn) {
    Object.assign(btn.style, {
      padding: '6px 14px',
      border: '0',
      borderRadius: '6px',
      background: '#fff',
      color: '#f23645',
      fontWeight: '700',
      cursor: 'pointer',
      fontSize: '12px',
    });
    btn.addEventListener('click', () => location.reload());
  }

  document.body.prepend(banner);
}

type RuntimeCallback<T> = (response: T | null, error?: string) => void;

export function sendRuntimeMessage<T = unknown>(
  message: object,
  callback?: RuntimeCallback<T>,
): void {
  if (!isExtensionContextValid()) {
    showContextInvalidatedBanner();
    callback?.(null, EXTENSION_REFRESH_HINT);
    return;
  }

  try {
    chrome.runtime.sendMessage(message, (response) => {
      const err = chrome.runtime.lastError?.message;
      if (isContextInvalidatedError(err)) {
        showContextInvalidatedBanner();
        callback?.(null, EXTENSION_REFRESH_HINT);
        return;
      }
      callback?.(response as T, err);
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (isContextInvalidatedError(message)) {
      showContextInvalidatedBanner();
      callback?.(null, EXTENSION_REFRESH_HINT);
      return;
    }
    callback?.(null, message);
  }
}

export function verifyExtensionContext(): boolean {
  if (isExtensionContextValid()) return true;
  showContextInvalidatedBanner();
  return false;
}