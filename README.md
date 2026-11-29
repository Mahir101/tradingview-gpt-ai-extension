# Trading AI Lab

A Chrome extension that automates **indicator combination testing** on TradingView (free plan: max 2 indicators), captures chart screenshots, and sends them to **free or paid AI models** for professional-style trade analysis.

Built for traders who want a smart assistant on the chart — not a hosted SaaS product. Everything runs locally in your browser.

---

## What it does

| Feature | Description |
|---------|-------------|
| **Indicator Batch** | Cycles through pairs of built-in indicators (EMA+RSI, MACD+BB, …), screenshots each combo, analyzes with AI |
| **Analyze Now** | One-shot screenshot + AI analysis of the current chart |
| **Chat Copilot** | Ask questions about the chart with screenshot context |
| **Drawing Guide** | AI extracts S/R, entry, stop levels → step-by-step overlay on the chart |
| **Watchlist Scan** | Run the same batch across symbols in your watchlist |
| **Reports** | Export batch results as Markdown or HTML |
| **Pine Script** | Generate Pine from your best-scoring combo (API mode) |

---

## Quick start

```bash
npm install
npm run build
```

1. Open `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select this folder.
2. Open a TradingView chart (e.g. `BTCUSD` on `1h`).
3. Click the blue **AI Lab** tab on the right edge of the chart.
4. Open the extension popup → **Settings** → add your [OpenRouter](https://openrouter.ai) API key and pick a free vision model.
5. In the sidebar → **Batch** → choose a preset → **Start Batch Test**.

> **Built-ins only:** The automator opens **Technicals** in the indicators dialog and only selects rows with `data-id` starting with `STD;` — never your favorites or community scripts.

---

## Architecture overview

The extension has three runtime surfaces that communicate through Chrome's message passing API.

```mermaid
flowchart TB
  subgraph Browser["Chrome Browser"]
    subgraph TV["TradingView Tab"]
      CS_TV["Content Script<br/>tradingview.ts"]
      SB["Sidebar UI"]
      DOM["TradingView DOM<br/>chart · legend · indicators dialog"]
      CS_TV --> SB
      CS_TV --> DOM
    end

    subgraph GPT["ChatGPT Tab (optional)"]
      CS_GPT["Content Script<br/>chatgpt.ts"]
    end

    subgraph Popup["Extension Popup"]
      POP["popup.ts<br/>Settings · API key · model"]
    end

    subgraph BG["Service Worker"]
      SW["background.ts"]
      BR["BatchRunner"]
      AI["ai-client.ts"]
      STORE["chrome.storage.sync"]
      SW --> BR
      SW --> AI
      SW --> STORE
    end
  end

  SB <-->|chrome.runtime.sendMessage| SW
  CS_TV <-->|tabs.sendMessage| SW
  CS_GPT <-->|tabs.sendMessage| SW
  POP <-->|chrome.runtime.sendMessage| SW
  BR -->|captureVisibleTab| TV
  AI -->|fetch| API["OpenRouter / Grok / Gemini / …"]
  BR -.->|chatgpt-tab mode| CS_GPT
```

---

## Batch test flow

Each combo follows the same deterministic loop. The batch runner orchestrates tab focus, DOM automation, screenshots, and AI calls.

```mermaid
sequenceDiagram
    actor User
    participant Sidebar
    participant BG as Background
    participant BR as BatchRunner
    participant TV as TradingView CS
    participant AI as AI Provider
    participant GPT as ChatGPT Tab

    User->>Sidebar: Start Batch Test
    Sidebar->>BG: START_INDICATOR_BATCH
    BG->>BR: run(preset, mode)

    loop For each combo A and B
        BR->>TV: switchToTab and APPLY_COMBO
        Note over TV: Remove all legend studies
        Note over TV: Open indicators dialog
        Note over TV: Select Technicals sidebar
        Note over TV: Search and add A, then B
        Note over TV: Only STD built-in indicators
        TV-->>BR: ok
        BR->>TV: WAIT_CHART_READY
        TV-->>BR: ok
        BR->>TV: GET_CHART_CONTEXT
        TV-->>BR: symbol, timeframe, price
        BR->>BR: captureVisibleTab PNG

        alt API mode
            BR->>AI: analyzeWithAI prompt and image
            AI-->>BR: analysis and score
            BR->>Sidebar: ANALYSIS_RESULT
        else ChatGPT tab mode
            BR->>GPT: PASTE_IMAGE and SEND_ENTER
            GPT-->>BR: Analysis response
            BR->>Sidebar: ANALYSIS_RESULT
        end
    end

    BR->>Sidebar: batch_complete or CYCLE_STOPPED
```

---

## Indicator automation

DOM helpers live in `tv-dom.ts` and `indicators.ts`. Selectors were tuned against real TradingView HTML (toolbar, legend, indicators dialog).

```mermaid
flowchart LR
    subgraph Remove["Step 1 - Remove"]
        R1["Find legend studies: legend-delete-action"]
        R2["Click remove until count = 0"]
        R1 --> R2
    end

    subgraph Add["Step 2-3 - Add built-ins"]
        A1["Open indicators dialog"]
        A2["Click Technicals sidebar: indicator-sidebar-item-built-ins"]
        A3["Search indicator.searchTerm"]
        A4["Score list items: data-id starts with STD"]
        A5["Click .main-WeNdU0sq row"]
        A6["waitForIndicatorCount"]
        A1 --> A2 --> A3 --> A4 --> A5 --> A6
    end

    subgraph Ready["Step 4-5 - Settle"]
        C1["Close dialog"]
        C2["waitForChartReady"]
        C1 --> C2
    end

    Remove --> Add --> Ready
```

### Built-in detection rules

| Signal | Meaning |
|--------|---------|
| `data-id="STD;…"` | TradingView built-in → **select** |
| `data-id="USER;…"` | Your Pine script → **ignore** |
| `data-id="PUB;…"` | Community script → **ignore** |

Search scoring prefers exact title matches (`Relative Strength Index`, `MACD`, `Moving Average Exponential`, …) from `indicator-presets.ts`.

---

## Message bus

All cross-context communication uses typed messages in `src/types/index.ts`.

```mermaid
flowchart LR
  subgraph UI["UI Layer"]
    Sidebar
    Popup
  end

  subgraph Orchestration["Orchestration"]
    BG["background.ts"]
    BR["BatchRunner"]
  end

  subgraph Content["Content Scripts"]
    TV["tradingview.ts"]
    GPT["chatgpt.ts"]
  end

  Sidebar -->|START_INDICATOR_BATCH<br/>ANALYZE_NOW<br/>CHAT_SEND<br/>PAUSE_BATCH| BG
  Popup -->|GET_SETTINGS<br/>SAVE_SETTINGS| BG
  BG -->|APPLY_COMBO<br/>GET_CHART_CONTEXT<br/>WAIT_CHART_READY| TV
  BG -->|PASTE_IMAGE<br/>SEND_ENTER| GPT
  BG -->|STATUS<br/>BATCH_PROGRESS<br/>ANALYSIS_RESULT| Sidebar
```

---

## AI provider layer

`ai-client.ts` normalizes vision requests across providers. Settings are stored in `chrome.storage.sync`.

```mermaid
flowchart TB
  REQ["analyzeWithAI / chatWithAI"]
  REQ --> ROUTE{aiProvider}

  ROUTE -->|openrouter| OR["OpenAI-compatible API<br/>image_url in messages"]
  ROUTE -->|grok| GK["x.ai API"]
  ROUTE -->|gemini| GM["Google Generative Language API"]
  ROUTE -->|anthropic| AN["Anthropic Messages API"]
  ROUTE -->|openai| OAI["OpenAI API"]
  ROUTE -->|local| LOC["localhost OpenAI-compatible"]
  ROUTE -->|chatgpt-tab| TAB["Paste image + auto-send<br/>in chatgpt.com tab"]

  OR & GK & GM & AN & OAI & LOC --> PARSE["extractScore from response"]
  PARSE --> OUT["text + optional 0–10 score"]
```

**Recommended:** OpenRouter with a free vision model (`google/gemini-2.0-flash-exp:free`).

---

## Data & storage

```mermaid
erDiagram
  SETTINGS ||--o{ BATCH_SESSION : configures
  BATCH_SESSION ||--|{ ANALYSIS_RESULT : contains
  CHAT_HISTORY ||--o{ CHAT_MESSAGE : stores

  SETTINGS {
    string aiProvider
    string apiKey
    string model
    int switchDelayMs
    string analysisPromptTemplate
  }

  ANALYSIS_RESULT {
    string comboLabel
    string symbol
    string timeframe
    string aiResponse
    int score
    string screenshotDataUrl
  }

  CHAT_MESSAGE {
    string role
    string content
    int timestamp
  }
```

| Store | Module | Contents |
|-------|--------|----------|
| `chrome.storage.sync` | `settings.ts` | API key, provider, model, delays, prompt template |
| `chrome.storage.local` | `results-store.ts` | Batch session results (screenshots + AI text) |
| `chrome.storage.local` | `chat-history.ts` | Sidebar chat thread |

---

## Project structure

```
trading-ai-extension/
├── manifest.json              # MV3 manifest
├── esbuild.config.mjs         # Bundles TS → dist/
├── src/
│   ├── background/
│   │   ├── background.ts      # Message router, tab orchestration
│   │   ├── batch-runner.ts    # Combo loop + screenshot + AI
│   │   ├── ai-client.ts       # Multi-provider vision API
│   │   └── report-generator.ts
│   ├── content/
│   │   ├── tradingview.ts     # TV content script entry
│   │   ├── chatgpt.ts         # ChatGPT paste + auto-send
│   │   └── tradingview/
│   │       ├── sidebar.ts     # In-chart UI panel
│   │       ├── indicators.ts  # Remove / add built-in indicators
│   │       ├── tv-dom.ts      # DOM selectors & chart context
│   │       ├── timing.ts      # waitUntil, status labels
│   │       ├── watchlist.ts   # Symbol switching
│   │       ├── drawing-guide.ts
│   │       └── level-parser.ts
│   ├── config/
│   │   ├── indicator-presets.ts
│   │   ├── combo-generator.ts
│   │   └── prompt-templates.ts
│   ├── storage/
│   ├── popup/
│   └── types/
└── dist/                      # Built output (load this in Chrome)
```

---

## Combo modes

Defined in `combo-generator.ts`:

| Mode | Behavior |
|------|----------|
| `full-batch` | All unique pairs from preset (up to 30 combos) |
| `sequential` | Same as full-batch |
| `fixed-first` | Keep first indicator, swap the second |
| `fixed-second` | Keep second indicator, swap the first |

---

## Sidebar controls

During a batch run:

- **Pause / Resume** — halts between combos without losing progress
- **Skip** — jumps to the next combo
- **Stop** — cancels the entire run

Status text uses human-readable labels (`Testing: EMA + RSI`, `Analyzing with AI…`, etc.) and a live chart badge (`BTCUSD · 1h · 67234`).

---

## Development

```bash
npm run watch   # Rebuild on file changes
```

After rebuilding, click **Reload** on `chrome://extensions`.

### Adding an indicator preset

Edit `src/config/indicator-presets.ts` — use the exact TradingView built-in search term:

```ts
myind: { id: 'myind', name: 'MyInd', searchTerm: 'Exact Built-in Title', category: 'momentum' },
```

### Tuning timing

`switchDelayMs` in Settings (default 2000ms) controls pauses between indicator swaps and chart settle time. The automator also uses `waitUntil` polling instead of blind long sleeps where possible.

---

## Limitations

- **Free TradingView plan:** max 2 indicators on chart at once.
- **DOM fragility:** TradingView UI class names change; selectors in `tv-dom.ts` may need updates.
- **ChatGPT tab mode:** relies on ChatGPT's DOM; API mode is more reliable for batches.
- **Native drawing clicks:** horizontal line tool automation is best-effort; the overlay Drawing Guide is more reliable.

---

## License

Open source — use, fork, and improve freely.
