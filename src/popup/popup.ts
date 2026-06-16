import type { BackgroundMessage } from '../types';

const statusEl = document.getElementById('status')!;
const chartHintEl = document.getElementById('chart-hint')!;
const startBtn = document.getElementById('start-btn') as HTMLButtonElement;
const stopBtn = document.getElementById('stop-btn') as HTMLButtonElement;
const openSidebarBtn = document.getElementById('open-sidebar-btn') as HTMLButtonElement;
const saveSettingsBtn = document.getElementById('save-settings-btn') as HTMLButtonElement;
const fetchModelsBtn = document.getElementById('fetch-models-btn') as HTMLButtonElement;
const savedBadge = document.getElementById('saved-badge')!;
const keyStatus = document.getElementById('key-status')!;
const keyMissing = document.getElementById('key-missing')!;
const modelSelect = document.getElementById('model-select') as HTMLSelectElement;
const aiProviderSelect = document.getElementById('ai-provider') as HTMLSelectElement;

const PRESET_MODELS: Record<string, { id: string; name: string }[]> = {
  openrouter: [
    { id: 'google/gemini-2.0-flash-exp:free', name: 'Gemini 2.0 Flash (free)' },
    { id: 'meta-llama/llama-3.2-11b-vision-instruct:free', name: 'Llama 3.2 Vision (free)' },
    { id: 'qwen/qwen-2.5-vl-72b-instruct:free', name: 'Qwen 2.5 VL (free)' },
    { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet' },
    { id: 'openai/gpt-4o-mini', name: 'GPT-4o Mini' },
  ],
  grok: [
    { id: 'grok-2-vision-1212', name: 'Grok 2 Vision' },
    { id: 'grok-2-1212', name: 'Grok 2' },
  ],
  gemini: [
    { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
    { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash' },
  ],
  anthropic: [{ id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet' }],
  openai: [
    { id: 'gpt-4o-mini', name: 'GPT-4o Mini' },
    { id: 'gpt-4o', name: 'GPT-4o' },
  ],
  local: [
    { id: 'llava', name: 'LLaVA' },
    { id: 'llama3.2-vision', name: 'Llama 3.2 Vision' },
  ],
  'chatgpt-tab': [],
};

function switchTab(tabId: string): void {
  document.querySelectorAll('.tab').forEach(t => {
    t.classList.toggle('active', (t as HTMLElement).dataset.tab === tabId);
  });
  document.querySelectorAll('.panel').forEach(p => {
    p.classList.toggle('active', p.id === `panel-${tabId}`);
  });
}

document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => switchTab((tab as HTMLElement).dataset.tab || 'settings'));
});

function populateModels(provider: string, models: { id: string; name: string }[], selected?: string): void {
  modelSelect.innerHTML = '';
  if (!models.length) {
    modelSelect.innerHTML = '<option value="">Uses ChatGPT tab</option>';
    modelSelect.disabled = true;
    return;
  }
  modelSelect.disabled = false;
  models.forEach(m => {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.name;
    if (m.id === selected) opt.selected = true;
    modelSelect.appendChild(opt);
  });
}

function updateKeyStatus(hasKey: boolean, provider: string): void {
  const needsKey = provider !== 'chatgpt-tab' && provider !== 'local';
  keyStatus.textContent = hasKey ? '✓ API key saved' : '';
  keyMissing.classList.toggle('visible', needsKey && !hasKey);
}

function setLegacyRunning(running: boolean): void {
  startBtn.disabled = running;
  stopBtn.disabled = !running;
}

function addStatus(el: HTMLElement, msg: string, className = ''): void {
  const div = document.createElement('div');
  div.className = `status-item ${className}`;
  div.textContent = msg;
  el.appendChild(div);
  el.scrollTop = el.scrollHeight;
}

function showSaved(): void {
  savedBadge.classList.add('visible');
  setTimeout(() => savedBadge.classList.remove('visible'), 2500);
}

function loadModelsForProvider(provider: string, apiKey?: string, selectedModel?: string): void {
  if (provider === 'openrouter' && apiKey) {
    fetchModelsBtn.disabled = true;
    fetchModelsBtn.textContent = '…';
    chrome.runtime.sendMessage({ type: 'FETCH_MODELS', provider, apiKey }, (res) => {
      fetchModelsBtn.disabled = false;
      fetchModelsBtn.textContent = '↻';
      populateModels(provider, res?.models || PRESET_MODELS.openrouter, selectedModel);
    });
  } else {
    populateModels(provider, PRESET_MODELS[provider] || [], selectedModel);
  }
}

aiProviderSelect.addEventListener('change', () => {
  const provider = aiProviderSelect.value;
  const apiKey = (document.getElementById('api-key') as HTMLInputElement).value;
  loadModelsForProvider(provider, apiKey);
  updateKeyStatus(!!apiKey.trim(), provider);
});

fetchModelsBtn.addEventListener('click', () => {
  const provider = aiProviderSelect.value;
  const apiKey = (document.getElementById('api-key') as HTMLInputElement).value;
  if (!apiKey && provider !== 'local') {
    addStatus(statusEl, 'Enter API key first to fetch models', 'error');
    return;
  }
  loadModelsForProvider(provider, apiKey, modelSelect.value);
});

saveSettingsBtn.addEventListener('click', () => {
  const settings = {
    aiProvider: aiProviderSelect.value,
    apiKey: (document.getElementById('api-key') as HTMLInputElement).value.trim(),
    model: modelSelect.value,
    customModel: (document.getElementById('custom-model') as HTMLInputElement).value.trim(),
    apiEndpoint: (document.getElementById('api-endpoint') as HTMLInputElement).value.trim(),
    switchDelayMs: Number((document.getElementById('switch-delay') as HTMLInputElement).value) || 2000,
  };

  chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings }, (response) => {
    if (chrome.runtime.lastError || !response?.ok) {
      addStatus(statusEl, 'Failed to save settings', 'error');
      return;
    }
    updateKeyStatus(!!settings.apiKey, settings.aiProvider);
    showSaved();
    chartHintEl.textContent = 'Settings saved — open the chart sidebar to start a batch.';
  });
});

openSidebarBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'OPEN_SIDEBAR' }, (response) => {
    const error = chrome.runtime.lastError?.message || response?.error;
    if (error) {
      chartHintEl.textContent = error;
      chartHintEl.style.color = '#f23645';
      return;
    }
    chartHintEl.textContent = 'Sidebar opened on your TradingView chart.';
    chartHintEl.style.color = '#089981';
    window.close();
  });
});

startBtn.addEventListener('click', () => {
  setLegacyRunning(true);
  chrome.runtime.sendMessage({ type: 'START_CYCLE' }, (response) => {
    const error = chrome.runtime.lastError?.message || response?.error;
    if (error) { setLegacyRunning(false); addStatus(statusEl, error, 'error'); }
  });
});

stopBtn.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'STOP_CYCLE' }));

chrome.runtime.onMessage.addListener((msg: BackgroundMessage) => {
  if (msg.type === 'CYCLE_STOPPED') setLegacyRunning(false);
  if (msg.type === 'ERROR') {
    setLegacyRunning(false);
    addStatus(statusEl, msg.error || 'Error', 'error');
  }
});

chrome.runtime.sendMessage({ type: 'GET_STATE' }, (response) => {
  if (!chrome.runtime.lastError) setLegacyRunning(Boolean(response?.running));
});

chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }, (response) => {
  if (chrome.runtime.lastError || !response?.settings) return;
  const s = response.settings;

  aiProviderSelect.value = s.aiProvider || 'openrouter';
  (document.getElementById('api-key') as HTMLInputElement).value = s.apiKey || '';
  (document.getElementById('custom-model') as HTMLInputElement).value = s.customModel || '';
  (document.getElementById('api-endpoint') as HTMLInputElement).value = s.apiEndpoint || '';
  (document.getElementById('switch-delay') as HTMLInputElement).value = String(s.switchDelayMs || 2000);

  updateKeyStatus(!!s.apiKey, s.aiProvider || 'openrouter');
  loadModelsForProvider(s.aiProvider || 'openrouter', s.apiKey, s.model);
});