# AI Chat Extension — Full Project Context Document

> **Purpose:** This document captures every detail, decision, tradeoff, bottleneck, and architectural choice about this project. It is designed to be fed into a new chat session to fully transfer project context without loss of information.

---

## 1. PROJECT OVERVIEW

**Name:** AI Chat - Bring Your Own Model
**Type:** Chromium Browser Extension (Manifest V3)
**Goal:** A browser extension that lets users chat with AI models directly from the browser popup. Inspired by Brave browser's "Leo" AI assistant. The key differentiator is "Bring Your Own Model" — users configure their own API endpoints (OpenAI, Ollama, custom) rather than being locked into a single provider.

**Current Status:** Functionally complete, built and tested with Ollama locally. Extension loads in Chrome, can stream responses from Ollama models.

---

## 2. REQUIREMENTS (Original)

1. Chromium-based browser extension (Chrome, Edge, Brave, etc.)
2. "Bring Your Own Model" functionality like Brave browser's Leo
3. Built using CRXJS framework (allows React-based extension development, converts to desired files on `npm run build`)
4. Support for multiple AI providers: OpenAI, Ollama, and custom OpenAI-compatible endpoints
5. Real-time streaming responses (token-by-token)
6. Conversation history persistence
7. Model configuration UI (add/edit/delete/switch models)
8. Dark theme UI

---

## 3. TECH STACK & VERSION REQUIREMENTS

| Technology | Version | Purpose |
|---|---|---|
| React | ^18.2.0 | UI framework for popup |
| React DOM | ^18.2.0 | DOM rendering |
| react-markdown | ^9.0.1 | Markdown rendering in AI responses |
| remark-gfm | ^4.0.0 | GitHub Flavored Markdown support (tables, strikethrough, task lists) |
| @crxjs/vite-plugin | ^2.0.0-beta.25 | Vite plugin that reads manifest.json and auto-configures extension build |
| @tailwindcss/typography | ^0.5.13 | Prose classes for Markdown rendering in chat bubbles |
| @types/chrome | ^0.0.268 | TypeScript types for Chrome Extension APIs |
| @types/react | ^18.2.66 | TypeScript types for React |
| @types/react-dom | ^18.2.22 | TypeScript types for React DOM |
| @vitejs/plugin-react | ^4.2.1 | Vite plugin for React Fast Refresh |
| autoprefixer | ^10.4.19 | CSS vendor prefixing |
| postcss | ^8.4.38 | CSS processing pipeline |
| tailwindcss | ^3.4.3 | Utility-first CSS framework |
| typescript | ^5.4.5 | Type-safe development |
| vite | ^5.2.0 | Build tool and dev server |

**Runtime Requirements:**
- Node.js ≥ 18.0.0 (Vite 5 and Rollup 4 require Node 18+)
- npm ≥ 8.0.0
- Chromium browser (any recent version)

---

## 4. ARCHITECTURE

### 4.1 High-Level Architecture

```
┌──────────────┐     chrome.runtime.sendMessage     ┌──────────────────┐
│              │  ─────────────────────────────────▶  │                  │
│   Popup UI   │                                     │  Service Worker  │
│   (React)    │  ◀─────────────────────────────────  │  (Background)    │
│              │     streaming chunks + status         │                  │
└──────────────┘                                     └────────┬─────────┘
                                                              │
                                                              │ fetch (streaming)
                                                              │
                                                     ┌────────▼─────────┐
                                                     │   AI API Endpoint │
                                                     │  (OpenAI/Ollama/  │
                                                     │    Custom)        │
                                                     └──────────────────┘
```

### 4.2 Why This Architecture?

**Service Worker as middleware (not direct API calls from popup):**
- **CORS avoidance:** Ollama on localhost blocks cross-origin requests from `chrome-extension://` origins. Service worker has different CORS rules.
- **API key security:** Keys stored in chrome.storage are accessible to both popup and service worker, but fetch calls from the service worker don't expose keys in the popup's DevTools network tab.
- **State persistence:** Service worker can persist state across popup open/close cycles.
- **MV3 requirement:** Manifest V3 requires service workers instead of background pages.
- **Tradeoff:** Added complexity of message passing, but necessary for CORS and security.

### 4.3 Communication Protocol

Messages use TypeScript discriminated unions for type safety:

**Popup → Service Worker (`PopupToWorkerMessage`):**
| Type | Payload | Description |
|---|---|---|
| `SEND_CHAT` | `message: string` | User sent a chat message |
| `STOP_GENERATION` | — | Cancel current streaming response |
| `GET_HISTORY` | — | Request conversation history |
| `CLEAR_HISTORY` | — | Clear all conversation history |

**Service Worker → Popup (`WorkerToPopupMessage`):**
| Type | Payload | Description |
|---|---|---|
| `CHUNK` | `content: string` | A streaming token from the AI |
| `COMPLETE` | `fullContent: string` | Generation finished, full response |
| `ERROR` | `error: string` | An error occurred |
| `HISTORY` | `messages: ChatMessage[]` | Conversation history response |

### 4.4 Data Flow for a Chat Message

1. User types message in `ChatInput` component
2. `useChat` hook adds user message to local state optimistically
3. `useChat` sends `SEND_CHAT` via `chrome.runtime.sendMessage`
4. Service worker receives message, saves user message to `chrome.storage.local`
5. Service worker gets active model config from storage
6. Service worker gets full conversation history from storage
7. Service worker creates `AbortController` for cancellation support
8. Service worker routes to correct API adapter based on `provider` field
9. API adapter makes streaming `fetch` request
10. Each chunk is forwarded to popup via `chrome.runtime.sendMessage` with `CHUNK` type
11. Popup's `useChat` hook appends chunks to `streamingText` state
12. On completion, full response saved to history, `COMPLETE` message sent to popup
13. Popup moves `streamingText` into `messages` array as assistant message

---

## 5. FILE-BY-FILE BREAKDOWN

### 5.1 Configuration Files

**`manifest.json`** — Chrome Extension Manifest V3
- Defines popup at `src/popup/index.html`
- Service worker at `src/background/service-worker.ts` with `"type": "module"`
- Permission: `storage` (for chrome.storage.local)
- Host permissions: `http://localhost:*/*`, `http://127.0.0.1:*/*`, `https://*/*`
- CRXJS reads this file and auto-configures the build

**`package.json`** — Dependencies and scripts
- `"type": "module"` — ESM throughout
- `overrides` field forces `@crxjs/vite-plugin` to use Vite 5 (compatibility fix)
- Scripts: `dev`, `build` (tsc + vite build), `preview`

**`vite.config.ts`** — Vite + CRXJS configuration
- Plugins: `@vitejs/plugin-react` (Fast Refresh), `crx({ manifest })`
- CRXJS automatically handles: popup HTML entry, service worker bundling, content scripts, HMR for extension
- No manual `rollupOptions.input` needed — CRXJS derives everything from manifest.json

**`tailwind.config.cjs`** — Tailwind CSS configuration
- Uses `.cjs` extension because `"type": "module"` in package.json makes `.js` files ESM
- Custom colors: `chat-bg` (#1a1a2e), `chat-surface` (#16213e), `chat-primary` (#0f3460), `chat-accent` (#e94560), `chat-user` (#0f3460), `chat-ai` (#16213e)
- Includes `@tailwindcss/typography` plugin for `prose` classes used in Markdown rendering

**`postcss.config.cjs`** — PostCSS configuration
- Uses `.cjs` for same ESM compatibility reason
- Plugins: `tailwindcss`, `autoprefixer`

**`tsconfig.json`** — TypeScript configuration
- Target: ES2020, Module: ESNext, JSX: react-jsx
- `noUnusedLocals: true` and `noUnusedParameters: true` — strict mode caught unused imports during build
- `resolveJsonModule: true` — needed for `import manifest from './manifest.json'` in vite.config.ts

**`tsconfig.node.json`** — TypeScript config for Vite-specific files
- Only covers `vite.config.ts`
- `composite: true` for project references

### 5.2 Service Layer (`src/services/`)

**`types.ts`** — Shared TypeScript type definitions
- `MessageRole`: 'system' | 'user' | 'assistant'
- `ChatMessage`: { role, content, timestamp } — timestamp is for display only, not sent to APIs
- `ProviderType`: 'openai' | 'ollama' | 'custom'
- `ModelConfig`: { id, name, provider, baseUrl, model, apiKey?, isActive? }
- `PopupToWorkerMessage`: Discriminated union for popup→worker messages
- `WorkerToPopupMessage`: Discriminated union for worker→popup messages
- `StorageKeys`: Enum for chrome.storage.local keys (CONVERSATION_HISTORY, MODEL_CONFIGS, ACTIVE_MODEL_ID)

**`openai.ts`** — OpenAI API adapter with SSE streaming
- Handles OpenAI Chat Completions API format
- Also used for 'custom' provider type (any OpenAI-compatible endpoint)
- URL construction: Strips trailing `/v1` from baseUrl if user included it, then appends `/v1/chat/completions` (prevents double `/v1/v1/` bug)
- Streaming: Parses SSE format (`data: {json}\n\n`), looks for `data: [DONE]` terminator
- Uses `ReadableStream` reader with `TextDecoder` for chunk-by-chunk processing
- Has buffer for incomplete SSE lines (chunks may split across network packets)
- Authorization: Bearer token in header if apiKey is provided

**`ollama.ts`** — Ollama API adapter with NDJSON streaming
- Endpoint: `{baseUrl}/api/chat`
- Streaming format: NDJSON (one JSON object per line, unlike OpenAI's SSE)
- Each chunk has `message.content` and `done` boolean
- No API key required by default (optional for remote Ollama instances)
- Same `ReadableStream` + `TextDecoder` + buffer pattern as OpenAI adapter

### 5.3 Storage Layer (`src/storage/`)

**`index.ts`** — chrome.storage.local helpers
- Generic `getStorageItem<T>` and `setStorageItem<T>` helpers
- Conversation history: get, set, addMessage, clear
- Model configs: get, set, add, remove, update
- Active model: getId, setId, getActiveModel (resolves ID to full config)
- All operations are async (chrome.storage.local is async)
- Uses `StorageKeys` enum for key names

### 5.4 Background Script (`src/background/`)

**`service-worker.ts`** — The extension's "brain"
- Manages `currentAbortController` for request cancellation
- `sendToPopup()`: Sends `WorkerToPopupMessage` via `chrome.runtime.sendMessage`, catches errors (popup may be closed)
- `handleSendChat()`: Main chat flow — saves user message, gets model config, routes to API adapter, streams chunks, saves assistant response
- `handleStopGeneration()`: Aborts current `AbortController`
- `handleGetHistory()` / `handleClearHistory()`: History management
- `chrome.runtime.onMessage.addListener`: Routes incoming messages by type
- Returns `true` from listener to indicate async response capability
- **Known design decision:** On AbortError (user cancelled), partial response is NOT saved to history — it's lost. The popup's `useChat` hook saves it locally as "(stopped)" but the service worker doesn't persist it.

### 5.5 Popup UI (`src/popup/`)

**`index.html`** — Popup entry point
- Fixed size: 400×600px (set via inline `<style>`)
- `<div id="root">` for React mounting
- `<script type="module" src="./main.tsx">` — Vite entry

**`main.tsx`** — React mount point
- `ReactDOM.createRoot` with `React.StrictMode`

**`styles.css`** — Global styles
- Tailwind CSS base/components/utilities imports
- Base layer: applies `bg-chat-bg text-gray-100 font-sans` to body
- Custom scrollbar styling (`.scrollbar-thin` class) — thin 6px scrollbar for chat area

**`App.tsx`** — Root component
- Manages `showSettings` state (chat view vs settings view)
- Uses `useChat` hook for all chat logic
- Auto-scrolls to bottom on new messages/streaming chunks via `useRef` + `scrollIntoView`
- Empty state with 🤖 icon when no messages
- Streaming response bubble with Markdown rendering and blinking cursor
- Error display with red styling
- "Thinking..." pulse animation while waiting for first token

**`components/ChatMessage.tsx`** — Single message bubble
- User messages: right-aligned, blue (`bg-chat-user`), plain text
- AI messages: left-aligned, dark (`bg-chat-ai`), Markdown with `react-markdown` + `remark-gfm`
- `prose prose-invert prose-sm` classes from `@tailwindcss/typography`

**`components/ChatInput.tsx`** — Text input area
- `<textarea>` with Enter to send, Shift+Enter for newlines
- Auto-focus on mount
- Send button (disabled when empty input)
- Stop button (shown during generation) with red hover
- Disabled while AI is responding

**`components/ModelSelector.tsx`** — Model dropdown
- Shows active model with provider badge (color-coded: green=OpenAI, purple=Ollama, yellow=Custom)
- Dropdown with all configured models
- "No models configured" state with link to settings
- Calls `setActiveModelId` on selection

**`components/SettingsPanel.tsx`** — Model configuration UI
- Lists all configured models with provider badge, name, URL, model ID
- Each model has "Use" (set active) and "Delete" buttons
- "Add Model" form with:
  - Provider type selector (auto-fills default URL and model name)
  - Display name, Base URL, Model name, API key fields
  - Contextual help text per provider type
  - Validation: name, baseUrl, model are required
- Auto-selects first model as active when it's the only one
- Generates unique IDs: `model_{timestamp}_{random}`

**`hooks/useChat.ts`** — Core chat logic hook
- State: messages, streamingText, isLoading, error
- `isStreamingRef`: Ref to track streaming state (avoids stale closure issues)
- Sets up `chrome.runtime.onMessage` listener on mount
- Requests history on mount via `GET_HISTORY` message
- Cleans up listener on unmount
- `sendMessage`: Clears error, sets loading, adds user message optimistically, sends to service worker
- `stopGeneration`: Sends `STOP_GENERATION`, saves partial streaming text as "(stopped)" message locally
- `clearChat`: Clears local state + sends `CLEAR_HISTORY`
- **Known design issue:** When popup is closed and reopened, streaming state is lost. The service worker may still be streaming, but the popup won't receive chunks that were sent while it was closed.

---

## 6. KEY ARCHITECTURAL DECISIONS & TRADEOFFS

### 6.1 CRXJS vs Manual Vite Extension Build
**Decision:** Use CRXJS
**Reasoning:** CRXJS reads manifest.json and auto-configures Vite for extension building (popup entry, service worker bundling, HMR, content security policy). Manual setup would require complex rollup configuration.
**Tradeoff:** CRXJS is in beta (^2.0.0-beta.25) and has known compatibility issues with Vite 5. The `overrides` field in package.json forces it to use Vite 5, which works but isn't officially supported. Future Vite versions may break it.

### 6.2 Service Worker as API Proxy
**Decision:** All API calls go through service worker, not direct from popup
**Reasoning:** CORS issues (especially Ollama on localhost), API key security, state persistence
**Tradeoff:** Message passing overhead, complexity of streaming via `chrome.runtime.sendMessage`, popup must be open to receive chunks

### 6.3 Chrome Storage vs IndexedDB
**Decision:** `chrome.storage.local`
**Reasoning:** Simple key-value API, works in both popup and service worker, async by default, no size limits for our use case
**Tradeoff:** Not designed for large datasets. If conversation history grows very large, could hit performance issues. No querying capability (must load entire history to filter).

### 6.4 Optimistic UI Updates
**Decision:** User messages are added to local state immediately before service worker confirmation
**Reasoning:** Faster perceived response time
**Tradeoff:** If service worker fails to save, local state and storage are out of sync. No reconciliation mechanism currently.

### 6.5 No System Prompt
**Decision:** No system prompt is sent with API requests
**Reasoning:** Keeps it simple, lets the raw model respond naturally
**Tradeoff:** No way to customize model behavior (e.g., "You are a helpful assistant"). Could be added as a future feature.

### 6.6 Single Conversation (No Multi-Chat)
**Decision:** One global conversation history, no chat threads
**Reasoning:** Simplicity — extension popup is small (400×600px), threading UI would be complex
**Tradeoff:** Can't maintain separate conversations for different topics. Clearing history is destructive.

### 6.7 Config Files: .cjs Extension
**Decision:** tailwind.config.cjs and postcss.config.cjs use CommonJS
**Reasoning:** `"type": "module"` in package.json makes `.js` files ESM. `require()` doesn't work in ESM. Tailwind's `plugins: [require('@tailwindcss/typography')]` needs CommonJS.
**Tradeoff:** Mix of ESM (.ts files) and CJS (.cjs configs) in the same project.

---

## 7. CURRENT BOTTLENECKS & KNOWN ISSUES

### 7.1 Streaming State Lost on Popup Close
If the user closes the popup while the AI is streaming, the service worker continues streaming but the popup won't receive chunks. When reopened, the popup requests history but only gets the completed messages (not the in-progress stream). The partial response is lost.

**Potential fix:** Service worker could buffer the current streaming response and send it when popup reconnects.

### 7.2 No Error Recovery for Failed Messages
If an API call fails, the user message is already saved in history but there's no assistant response. The conversation becomes "user asked, no response" permanently.

**Potential fix:** Roll back the user message on error, or add a retry mechanism.

### 7.3 Conversation History Grows Unbounded
No limit on conversation history size. All history is sent as context to the API on every message. Long conversations will:
- Consume more chrome.storage space
- Increase API token usage (and cost for paid APIs)
- Potentially exceed model context windows

**Potential fix:** Add a configurable max history length, or implement sliding window context.

### 7.4 No Model Parameter Configuration
Can't configure temperature, top_p, max_tokens, or other model parameters. Uses API defaults.

**Potential fix:** Add optional parameter fields to ModelConfig.

### 7.5 CRXJS Beta Status
CRXJS ^2.0.0-beta.25 is not stable. The Vite 5 compatibility is hacked via the `overrides` field. Future Vite or CRXJS updates may break the build.

**Potential fix:** Monitor CRXJS releases. Alternative: switch to `chrome-extension-tools` from https://github.com/crxjs/chrome-extension-tools (the successor project).

### 7.6 No Content Script
The extension only works in the popup. There's no content script injected into web pages. Features like "summarize this page" or "explain selected text" are not possible.

**Potential fix:** Add a content script that can extract page content and send it to the service worker.

### 7.7 Ollama CORS/Origin Issue
Ollama blocks `chrome-extension://` origins by default, causing 403 errors. Users must set `OLLAMA_ORIGINS="*"` environment variable.

**Potential fix:** Document this clearly (done in README). Could also add a check in the extension that detects 403 and shows a helpful error message.

### 7.8 No Authentication/Rate Limiting
No protection against API key misuse or rate limiting on the extension side.

---

## 8. BUILD & DEPLOYMENT PROCESS

### 8.1 Build Environment
- Primary development attempted on Windows (blocked by corporate SSL/certificate issues with npm)
- Build actually performed on a remote Linux VM (Ubuntu 22.04) accessed via SSH
- Node.js upgraded from v12.22.9 to v20.20.2 using nvm on the remote VM
- Files are synced from local Windows to remote VM via `scp`

### 8.2 Build Commands
```bash
npm install          # Install dependencies
npm run build        # TypeScript check + Vite production build
```

### 8.3 Build Output
- Output directory: `dist/`
- Contains: manifest.json, bundled JS, HTML, CSS, assets
- Load in Chrome: `chrome://extensions` → Developer Mode → Load Unpacked → select `dist/`

### 8.4 Development Mode
```bash
npm run dev          # Vite dev server with HMR
```
Still need to load `dist/` as unpacked extension. CRXJS handles live reloading.

---

## 9. TESTING STATUS

- **Tested with:** Ollama + qwen2.5:0.5b model locally
- **Working:** Model configuration, streaming responses, conversation history, model switching, stop generation, clear history, Markdown rendering
- **Not tested:** OpenAI API, custom endpoints, long conversations, multiple concurrent sessions
- **Known working Ollama setup:** Requires `OLLAMA_ORIGINS="*"` env var, Ollama running on localhost:11434

---

## 10. ENVIRONMENT-SPECIFIC NOTES

### 10.1 Windows Development Machine (Local)
- Corporate proxy/SSL blocks npm registry access (`UNABLE_TO_VERIFY_LEAF_SIGNATURE` error)
- `npm install` does NOT work locally
- `npm config set strict-ssl false` was denied by user for security reasons
- Files are edited locally, then synced to remote VM for building

### 10.2 Remote Linux VM (Build Machine)
- Ubuntu 22.04.5 LTS
- IP: 107.99.236.173, User: abhishek
- Original Node.js: v12.22.9 (too old)
- Upgraded via nvm to v20.20.2
- npm install and npm run build work correctly
- `scp -r` used to transfer files between local and remote

### 10.3 Chrome Extension Loading
- Built `dist/` folder is copied from remote VM to local via `scp -r`
- Loaded in Chrome as unpacked extension from local `dist/` directory

---

## 11. FUTURE ENHANCEMENT IDEAS

1. **System prompt configuration** — Let users set a custom system prompt per model
2. **Conversation threading** — Multiple chat threads with titles
3. **Content script integration** — Summarize pages, explain selected text, rewrite text
4. **Context window management** — Sliding window or summarization for long conversations
5. **Model parameter tuning** — Temperature, top_p, max_tokens configuration
6. **Export conversations** — Save chat history as Markdown or JSON
7. **Keyboard shortcuts** — Global hotkey to open popup
8. **Sidebar mode** — Open in Chrome side panel instead of popup
9. **Image support** — Send images to multimodal models (GPT-4V, LLaVA)
11. **Better error handling** — Retry failed messages, detect 403 with helpful Ollama instructions
12. **Streaming reconnection** — Buffer partial responses in service worker for popup reconnect
13. **Replace CRXJS** — Migrate to `chrome-extension-tools` when stable Vite 5 support is available

---

## 12. COMPLETE FILE LIST

```
extension-temp/
├── README.md                        # Team-facing documentation
├── manifest.json                    # Chrome Extension manifest (MV3)
├── package.json                     # Dependencies, scripts, overrides
├── vite.config.ts                   # Vite + CRXJS build config
├── tailwind.config.cjs              # Tailwind CSS with custom chat theme colors
├── postcss.config.cjs               # PostCSS for Tailwind + autoprefixer
├── tsconfig.json                    # TypeScript config (strict mode)
├── tsconfig.node.json               # TypeScript config for Vite files
└── src/
    ├── vite-env.d.ts                # Vite type reference
    ├── background/
    │   └── service-worker.ts        # Background script — message routing, API streaming, history management
    ├── services/
    │   ├── types.ts                 # All shared types (ChatMessage, ModelConfig, message protocols, StorageKeys)
    │   ├── openai.ts                # OpenAI/custom API adapter with SSE streaming
    │   └── ollama.ts                # Ollama API adapter with NDJSON streaming
    ├── storage/
    │   └── index.ts                 # chrome.storage.local CRUD helpers
    └── popup/
        ├── index.html               # Popup HTML (400×600px, #root div)
        ├── main.tsx                 # React DOM mount point
        ├── App.tsx                  # Root component — chat/settings view toggle
        ├── styles.css               # Tailwind imports + custom scrollbar
        ├── components/
        │   ├── ChatMessage.tsx       # Message bubble with Markdown
        │   ├── ChatInput.tsx         # Textarea + send/stop buttons
        │   ├── ModelSelector.tsx     # Dropdown model switcher
        │   └── SettingsPanel.tsx     # Model CRUD configuration UI
        └── hooks/
            └── useChat.ts            # Chat state, streaming, service worker communication
```




