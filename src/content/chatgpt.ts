import { sendRuntimeMessage } from './extension-runtime';

type ChatGPTMessage =
  | { type: 'PASTE_AND_RETURN' }
  | { type: 'PASTE_IMAGE'; dataUrl?: string; storageKey?: string; timeframe?: string; prompt?: string }
  | { type: 'RESET_MULTITF' }
  | { type: 'SEND_ENTER' }
  | { type: 'PING' }
  | { type: 'STOP_LISTENING' }
  | { type: 'GET_LAST_RESPONSE' };

const TRADING_ANALYSIS_PROMPT = `Please analyze these TradingView screenshots like a professional trader. Use smart money concepts, market structure, liquidity, order blocks, fair value gaps, supply and demand zones, trend and momentum, volume behavior, trader psychology, and any relevant news or macro context that could affect this position. Consider the 1m, 5m, 15m, and 1h timeframes together, identify the current setup, key support and resistance, liquidity sweeps, break of structure or change of character, entry and exit zones, stop-loss, take-profit levels, invalidation, and risk management. Give me a clear trade plan for this position, including whether to long, short, or wait, and explain why.

Also list key levels as:
Support: PRICE — reason
Resistance: PRICE — reason
Entry: PRICE — reason
Stop-loss: PRICE — reason
Take-profit: PRICE — reason

End with a JSON block:
\`\`\`json
{"summary":"trade thesis","levels":[{"type":"support","price":0,"label":"S1","description":"why"}]}
\`\`\``;

let enterHandler: ((e: KeyboardEvent) => void) | null = null;
let stopOnEnter = false;
let tradingPromptInserted = false;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function sendDebugLog(event: string, detail?: string): void {
  sendRuntimeMessage({
    type: 'DEBUG_LOG',
    debugLog: {
      timestamp: Date.now(),
      source: 'chatgpt',
      event,
      detail,
    },
  });
}

function findInput(): HTMLElement | null {
  return document.getElementById('prompt-textarea')
    || document.querySelector('#prompt-textarea')
    || document.querySelector('[data-composer-surface="true"] .ProseMirror[contenteditable="true"]')
    || document.querySelector('[data-testid="composer"] [contenteditable="true"]')
    || document.querySelector('form [contenteditable="true"]')
    || document.querySelector('main [contenteditable="true"]')
    || document.querySelector('div[contenteditable="true"][data-placeholder]')
    || document.querySelector('.ProseMirror[contenteditable="true"]')
    || document.querySelector('[data-id="root"] textarea')
    || document.querySelector('textarea[placeholder*="Message"]')
    || document.querySelector('textarea[placeholder*="Ask"]');
}

function findSendButton(): HTMLElement | null {
  return document.querySelector('button[data-testid="send-button"]')
    || document.querySelector('button[aria-label="Send prompt"]')
    || document.querySelector('button[aria-label*="Send"]')
    || document.querySelector('button.composer-submit-button-color:not([aria-label*="Voice"])')
    || (() => {
      const btns = document.querySelectorAll('button');
      for (const btn of btns) {
        const label = btn.getAttribute('aria-label') || '';
        if (label.includes('Send')) return btn;
      }
      return null;
    })();
}

async function waitForInput(timeoutMs = 12000): Promise<HTMLElement | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const input = findInput();
    if (input) return input;
    await sleep(250);
  }
  return findInput();
}

function isDisabled(el: HTMLElement): boolean {
  return el.hasAttribute('disabled')
    || el.getAttribute('aria-disabled') === 'true'
    || el.getAttribute('data-disabled') === 'true';
}

async function waitForSendButton(timeoutMs = 15000): Promise<HTMLElement | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const sendBtn = findSendButton();
    if (sendBtn && !isDisabled(sendBtn)) return sendBtn;
    await new Promise(r => setTimeout(r, 500));
  }
  return findSendButton();
}

function insertTextIntoInput(input: HTMLElement, text: string): void {
  input.focus();
  input.click();

  if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
    const existingValue = input.value.trim();
    input.value = existingValue ? `${existingValue}\n\n${text}` : text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }

  const existingText = input.textContent?.trim() || '';
  if (existingText.includes(text)) return;

  const textToInsert = existingText ? `\n\n${text}` : text;

  try {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', textToInsert);
    dataTransfer.setData(
      'text/html',
      textToInsert
        .split(/\n{2,}/)
        .map(part => `<p>${part.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`)
        .join(''),
    );
    input.dispatchEvent(new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dataTransfer,
    }));
  } catch {
    // Fall back below.
  }

  if ((input.textContent || '').includes(text)) return;

  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(input);
  range.collapse(false);
  selection?.removeAllRanges();
  selection?.addRange(range);

  document.execCommand('insertText', false, textToInsert);
  input.dispatchEvent(new InputEvent('beforeinput', {
    bubbles: true,
    cancelable: true,
    inputType: 'insertText',
    data: text,
  }));
  input.dispatchEvent(new InputEvent('input', {
    bubbles: true,
    inputType: 'insertText',
    data: text,
  }));

  if ((input.textContent || '').includes(text)) return;

  input.textContent = textToInsert;
  input.dispatchEvent(new InputEvent('input', {
    bubbles: true,
    inputType: 'insertText',
    data: text,
  }));
}

function getInputText(input: HTMLElement): string {
  return input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement
    ? input.value
    : input.textContent || '';
}

async function ensureTradingPrompt(): Promise<boolean> {
  const input = findInput();
  if (!input) {
    sendRuntimeMessage({ type: 'ERROR', error: 'ChatGPT input not found' });
    return false;
  }

  if (!getInputText(input).includes('Please analyze these TradingView screenshots')) {
    insertTextIntoInput(input, TRADING_ANALYSIS_PROMPT);
    await new Promise(r => setTimeout(r, 700));
  }

  tradingPromptInserted = getInputText(input).includes('Please analyze these TradingView screenshots');
  return tradingPromptInserted;
}

function hasImageAttachment(): boolean {
  return Boolean(document.querySelector(
    'img[src^="blob:"], img[src^="data:"], [data-testid="file-thumbnail"], '
    + '[class*="attachment"], [class*="imageAttachment"], [class*="file-thumb"]',
  ));
}

async function waitForAttachment(timeoutMs = 3000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (hasImageAttachment()) return true;
    await sleep(250);
  }
  return hasImageAttachment();
}

async function pasteFileToInput(input: HTMLElement, file: File): Promise<void> {
  input.focus();
  input.click();
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(file);
  input.dispatchEvent(new ClipboardEvent('paste', {
    bubbles: true,
    cancelable: true,
    clipboardData: dataTransfer,
  }));
  await sleep(600);
}

function findFileInput(): HTMLInputElement | null {
  return document.querySelector('input[type="file"]') as HTMLInputElement | null;
}

async function clickUploadMenuItem(): Promise<void> {
  const items = Array.from(document.querySelectorAll('button, [role="menuitem"], [cmdk-item], a')) as HTMLElement[];
  const upload = items.find(item => {
    const text = `${item.textContent || ''} ${item.getAttribute('aria-label') || ''}`.toLowerCase();
    return text.includes('upload') || text.includes('photo') || text.includes('file') || text.includes('computer');
  });
  upload?.click();
  await sleep(500);
}

async function uploadViaFilePicker(file: File): Promise<boolean> {
  let fileInput = findFileInput();
  if (!fileInput) {
    const attachBtn = document.querySelector(
    'button[data-testid="composer-plus-btn"], button[aria-label*="Attach"], '
    + 'button[aria-label*="Add photos"], #upload-photo-btn, button[aria-label*="Upload"]',
    ) as HTMLButtonElement | null;
    sendDebugLog('paste.file_picker_plus', attachBtn ? describeElement(attachBtn) : 'not_found');
    attachBtn?.click();
    await sleep(500);
    fileInput = findFileInput();
  }

  if (!fileInput) {
    await clickUploadMenuItem();
    fileInput = findFileInput();
  }

  if (!fileInput) return false;
  sendDebugLog('paste.file_input_found', describeElement(fileInput));

  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(file);
  fileInput.files = dataTransfer.files;
  fileInput.dispatchEvent(new Event('input', { bubbles: true }));
  fileInput.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(800);
  return waitForAttachment(4000);
}

async function pasteImageDataUrl(dataUrl: string, timeframe?: string, customPrompt?: string): Promise<void> {
  sendDebugLog(
    'paste.start',
    `dataUrlBytes=${dataUrl.length} promptBytes=${customPrompt?.length || 0} timeframe=${timeframe || 'none'}`,
  );
  if (customPrompt) {
    const input = await waitForInput();
    sendDebugLog('paste.find_input', input ? describeElement(input) : 'not_found');
    if (!input) throw new Error('ChatGPT input not found — click the message box on chatgpt.com');
    insertTextIntoInput(input, customPrompt);
    await sleep(500);
    sendDebugLog('paste.prompt_inserted', `inputChars=${getInputText(input).length}`);
    tradingPromptInserted = true;
  } else {
    const promptReady = await ensureTradingPrompt();
    if (!promptReady) {
      throw new Error('ChatGPT input not found — click the message box on chatgpt.com, then retry');
    }
  }

  const input = await waitForInput();
  sendDebugLog('paste.find_input_after_prompt', input ? describeElement(input) : 'not_found');
  if (!input) throw new Error('ChatGPT input not found — click the message box on chatgpt.com');

  input.focus();
  input.click();

  if (timeframe) {
    insertTextIntoInput(input, `[${timeframe} timeframe chart]`);
    await sleep(300);
  }

  const blob = await fetch(dataUrl).then(res => res.blob());
  sendDebugLog('paste.blob_ready', `size=${blob.size} type=${blob.type || 'unknown'}`);
  const mime = blob.type?.includes('jpeg') || blob.type?.includes('jpg') ? 'image/jpeg' : 'image/png';
  const ext = mime === 'image/jpeg' ? 'jpg' : 'png';
  const fileName = timeframe ? `tradingview-${timeframe}.${ext}` : `tradingview-chart.${ext}`;
  const file = new File([blob], fileName, { type: mime });

  await pasteFileToInput(input, file);
  if (await waitForAttachment(2500)) {
    sendDebugLog('paste.attachment_success', 'method=clipboard');
    return;
  }

  sendDebugLog('paste.attachment_clipboard_failed', describeComposerState());

  if (await uploadViaFilePicker(file)) {
    sendDebugLog('paste.attachment_success', 'method=file_picker');
    return;
  }

  sendDebugLog('paste.attachment_failed', describeComposerState());

  throw new Error(
    `Chart image did not attach${timeframe ? ` (${timeframe})` : ''} — in ChatGPT click + → upload image, or refresh chatgpt.com`,
  );
}

function describeElement(el: HTMLElement): string {
  const rect = el.getBoundingClientRect();
  const text = getInputText(el);
  return [
    el.tagName.toLowerCase(),
    el.id ? `#${el.id}` : '',
    el.getAttribute('data-testid') ? `[data-testid="${el.getAttribute('data-testid')}"]` : '',
    el.getAttribute('contenteditable') ? `[contenteditable="${el.getAttribute('contenteditable')}"]` : '',
    `rect=${Math.round(rect.width)}x${Math.round(rect.height)}`,
    `textChars=${text.length}`,
  ].filter(Boolean).join('');
}

function describeComposerState(): string {
  const input = findInput();
  const send = findSendButton();
  const fileInputs = document.querySelectorAll('input[type="file"]').length;
  const attachments = document.querySelectorAll(
    'img[src^="blob:"], img[src^="data:"], [data-testid="file-thumbnail"], [class*="attachment"], [class*="imageAttachment"], [class*="file-thumb"]',
  ).length;
  return `input=${input ? describeElement(input) : 'none'} send=${send ? describeElement(send) : 'none'} fileInputs=${fileInputs} attachments=${attachments}`;
}

function getLastAssistantResponse(): string {
  const selectors = [
    '[data-message-author-role="assistant"] .markdown',
    '[data-message-author-role="assistant"]',
    'article[data-turn="assistant"] .markdown',
    '.agent-turn .markdown',
  ];

  for (const sel of selectors) {
    const nodes = document.querySelectorAll(sel);
    if (nodes.length) {
      const last = nodes[nodes.length - 1];
      const text = last.textContent?.trim();
      if (text && text.length > 20 && !text.includes('4 timeframe screenshots sent')) return text;
    }
  }

  return '';
}

async function sendEnter(): Promise<void> {
  sendDebugLog('send.start', describeComposerState());
  const input = findInput();
  const hasContent = input ? getInputText(input).trim().length > 0 : false;

  if (!hasContent) {
    const promptReady = await ensureTradingPrompt();
    if (!promptReady) {
      throw new Error('ChatGPT input is empty and the trading prompt could not be inserted');
    }
  }

  await new Promise(r => setTimeout(r, 500));

  const sendBtn = await waitForSendButton();
  if (sendBtn && !isDisabled(sendBtn)) {
    sendDebugLog('send.click_button', describeElement(sendBtn));
    sendBtn.click();
    return;
  }

  const fallbackInput = findInput();
  if (fallbackInput) {
    sendDebugLog('send.keyboard_fallback', describeElement(fallbackInput));
    fallbackInput.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
    }));
  }
}

chrome.runtime.onMessage.addListener((msg: ChatGPTMessage, _sender, sendResponse) => {
  if (msg.type === 'PING') {
    sendDebugLog('ping', describeComposerState());
    sendResponse({ ok: true, ready: true, state: describeComposerState() });
    return true;
  }
  if (msg.type === 'RESET_MULTITF') {
    tradingPromptInserted = false;
    sendResponse({ ok: true });
    return true;
  }
  if (msg.type === 'PASTE_IMAGE') {
    (async () => {
      let dataUrl = msg.dataUrl || '';
      if (msg.storageKey) {
        const stored = await chrome.storage.session.get(msg.storageKey);
        dataUrl = stored[msg.storageKey] || '';
      }
      if (!dataUrl) {
        sendResponse({ ok: false, error: 'Screenshot data missing — refresh chatgpt.com and try again' });
        return;
      }
      await pasteImageDataUrl(dataUrl, msg.timeframe, msg.prompt);
      sendResponse({ ok: true });
    })().catch((err) => {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Image paste failed' });
    });
    return true;
  }
  if (msg.type === 'SEND_ENTER') {
    sendEnter()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : 'Send failed',
      }));
    return true;
  }
  if (msg.type === 'GET_LAST_RESPONSE') {
    const text = getLastAssistantResponse();
    sendResponse({
      ok: Boolean(text),
      text,
      error: text ? undefined : 'No assistant message found',
    });
    return true;
  }
  return false;
});

(window as unknown as Record<string, boolean>).__tvAiChatGptReady = true;
