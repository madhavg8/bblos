# AI Chat Extension — Bring Your Own Model (BYOM)

> **Project Owner:** Madhav Gupta  
> **Repository:** [GitHub (Samsung Internal)](https://github.sec.samsung.net/madhav-gupta/BYOM_Extension.git)  
> **Status:** Functionally Complete (Phase 1 — Chat + DOM Context)  
> **Last Updated:** June 2026  

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Project Goals & Requirements](#2-project-goals--requirements)
3. [Tech Stack & Rationale](#3-tech-stack--rationale)
4. [Architecture Overview](#4-architecture-overview)
5. [Project Flow — End to End](#5-project-flow--end-to-end)
6. [Checkpoints & Milestones](#6-checkpoints--milestones)
7. [Architectural Decisions & Tradeoffs](#7-architectural-decisions--tradeoffs)
8. [Communication Protocol](#8-communication-protocol)
9. [Data Flow Diagrams](#9-data-flow-diagrams)
10. [File Structure & Module Map](#10-file-structure--module-map)
11. [Key Design Patterns](#11-key-design-patterns)
12. [Known Issues & Bottlenecks](#12-known-issues--bottlenecks)
13. [Build & Deployment](#13-build--deployment)
14. [Testing Status](#14-testing-status)
15. [Future Roadmap](#15-future-roadmap)
16. [Appendix: Framework Evaluations](#16-appendix-framework-evaluations)

---

## 1. Executive Summary



The extension also provides **DOM Context** — the ability to capture the current page's DOM and include it as context in the conversation, enabling the AI to "see" and reason about the page the user is browsing.

### What It Does
- 💬 Chat with AI models (OpenAI, Ollama, Samsung Agent, custom endpoints)
- 📡 Real-time streaming responses (token-by-token)
- 🌐 Include current page DOM as context ("Include Page" toggle)
- 🔄 Switch between multiple configured models
- 💾 Conversation history persists across sessions
- 🎨 Dark theme UI with Markdown rendering

### What It Does NOT Do
- ❌ No browser automation (clicking, filling forms, navigating)
- ❌ No agent loop / multi-step reasoning
- ❌ No content script interaction beyond read-only DOM capture
- ❌ No tool calling / function calling to browser APIs

---

## 2. Project Goals & Requirements

### Original Requirements

| # | Requirement | Status |
|---|------------|--------|
| 1 | Chromium-based browser extension (Chrome, Edge, Brave) | ✅ Done |
| 2 | "Bring Your Own Model" — user-configurable API endpoints | ✅ Done |
| 3 | Built using CRXJS framework (React-based extension development) | ✅ Done |
| 4 | Support for multiple AI providers: OpenAI, Ollama, custom endpoints | ✅ Done |
| 5 | Real-time streaming responses (token-by-token) | ✅ Done |
| 6 | Conversation history persistence | ✅ Done |
| 7 | Model configuration UI (add/edit/delete/switch models) | ✅ Done |
| 8 | Dark theme UI | ✅ Done |
| 9 | Include current page DOM as AI context | ✅ Done |
| 10 | Samsung Agent API integration (Langflow-style) | ✅ Done |

### Non-Goals (Explicitly Out of Scope)

- Browser automation / web automation features
- Agent loop with tool execution
- Multi-step reasoning / planning
- Content script DOM interaction (click, fill, navigate)
- MCP (Model Context Protocol) integration
- Playwright / CDP integration

---

## 3. Tech Stack & Rationale

### Core Technologies

| Technology | Version | Purpose | Why This Choice | Tradeoff |
|---|---|---|---|---|
| **React** | ^18.2.0 | UI framework for popup | Industry standard, massive ecosystem, component reusability | Bundle size (~40KB gzipped), but acceptable for extension popup |
| **TypeScript** | ^5.4.5 | Type-safe development | Catches bugs at compile time, better DX with IDE support | Build step required, strict mode caught unused imports during build |
| **Vite** | ^5.2.0 | Build tool & dev server | Fastest build tool, native ESM, HMR support | Requires Node 18+ |
| **@crxjs/vite-plugin** | ^2.0.0-beta.25 | Vite plugin for Chrome Extension builds | Reads manifest.json and auto-configures extension build (popup entry, service worker bundling, HMR, CSP). No manual rollup config needed. | **Beta software.** Known Vite 5 compatibility issues. Hacked via `overrides` in package.json. Future Vite versions may break it. |
| **Tailwind CSS** | ^3.4.3 | Utility-first CSS framework | Rapid UI development, consistent design system, tree-shakes unused styles | Learning curve, class-heavy markup |
| **@tailwindcss/typography** | ^0.5.13 | Prose classes for Markdown rendering | Essential for rendering AI Markdown responses with proper typography | Adds ~8KB to CSS |
| **react-markdown** | ^9.0.1 | Markdown rendering in AI responses | Lightweight, supports plugins, renders AI Markdown output | No syntax highlighting by default |
| **remark-gfm** | ^4.0.0 | GitHub Flavored Markdown support | Tables, strikethrough, task lists in AI responses | Small bundle addition |
| **Chrome Extension Manifest V3** | — | Extension platform | Required by Chrome Web Store, modern security model | Service workers instead of background pages (no DOM access, 5-min idle timeout) |

### Runtime Requirements

| Requirement | Minimum Version | Why |
|---|---|---|
| Node.js | ≥ 18.0.0 | Vite 5 and Rollup 4 require Node 18+ |
| npm | ≥ 8.0.0 | Package management |
| Chromium Browser | Any recent version | Extension platform |

### Why NOT Other Options?

| Alternative | Why Not |
|---|---|
| **Webpack** | Slower builds, more config. Vite is 10-100x faster for dev. |
| **Svelte/Vue** | Team chose React for ecosystem and familiarity. |
| **Plasmo** | Another extension framework, but CRXJS was more mature at decision time. |
| **Plain CSS** | Too slow for rapid iteration. Tailwind provides design system out of the box. |
| **IndexedDB** | Overkill for simple key-value storage. chrome.storage.local is sufficient. |

---

## 4. Architecture Overview

### High-Level Architecture Diagram

```
┌──────────────────────────────────────────────────────────────────────┐
│                         Chrome Browser                                │
│                                                                       │
│  ┌──────────────┐                    ┌──────────────────────────┐    │
│  │              │  chrome.runtime.   │                          │    │
│  │  Side Panel  │  sendMessage       │    Service Worker        │    │
│  │  (React +    │ ────────────────▶  │    (Background)          │    │
│  │   Tailwind)  │                    │                          │    │
│  │              │ ◀────────────────  │  ┌──────────────────┐   │    │
│  │              │  streaming chunks  │  │ Message Router    │   │    │
│  │              │  + status updates  │  │ + API Adapter     │   │    │
│  │              │                    │  │ Dispatch           │   │    │
│  └──────┬───────┘                    │  └──────────────────┘   │    │
│         │                            │                          │    │
│         │                            │  ┌──────────────────┐   │    │
│         │                            │  │ DOM Context      │   │    │
│         │                            │  │ Handler           │   │    │
│         │                            │  └──────────────────┘   │    │
│         │                            └──────────┬───────────────┘    │
│         │                                       │                    │
│  ┌──────┴───────┐                    ┌──────────▼───────────────┐    │
│  │  chrome.     │                    │                          │    │
│  │  storage.    │                    │   AI API Endpoints       │    │
│  │  local       │                    │  ┌─────────┐ ┌────────┐  │    │
│  └──────────────┘                    │  │ OpenAI  │ │ Ollama │  │    │
│                                      │  └─────────┘ └────────┘  │    │
│  ┌──────────────────────────────┐    │  ┌─────────┐ ┌────────┐  │    │
│  │   Content Scripts             │    │  │ Samsung │ │ Custom │  │    │
│  │  ┌──────────┐ ┌────────────┐│    │  │ Agent   │ │ OpenAI │  │    │
│  │  │dom-capture│ │dom-snapshot││    │  └─────────┘ └────────┘  │    │
│  │  │(markdown) │ │(indexed)  ││    │                          │    │
│  │  └──────────┘ └────────────┘│    └──────────────────────────┘    │
│  └──────────────────────────────┘                                     │
└──────────────────────────────────────────────────────────────────────┘
```

### Architecture Layers

| Layer | Component | Responsibility |
|---|---|---|
| **Presentation** | Side Panel (React) | UI rendering, user interaction, streaming display |
| **Communication** | chrome.runtime.sendMessage | Type-safe message passing between popup and service worker |
| **Business Logic** | Service Worker | Message routing, API dispatch, streaming, DOM context injection |
| **API Adapters** | OpenAI / Ollama / Agent | Provider-specific streaming API handling |
| **Page Context** | Content Scripts | DOM capture (markdown + indexed snapshot) |
| **Persistence** | chrome.storage.local | Conversation history, model configs, active model |

---

## 5. Project Flow — End to End

### 5.1 Chat Message Flow (Happy Path)

```
User types message in ChatInput
  │
  ▼
ChatInput.onSend(input)
  │
  ▼
useChat.sendMessage(content)
  │
  ├── If "Include Page" is ON:
  │     ├── chrome.tabs.sendMessage → content script (dom-capture.ts)
  │     ├── Content script returns page markdown
  │     └── Prepend DOM context to user message
  │
  ▼
chrome.runtime.sendMessage({ type: 'SEND_CHAT', message })
  │
  ▼
Service Worker receives message
  │
  ├── Save user message to chrome.storage.local
  ├── Get active model config from storage
  ├── Get full conversation history from storage
  ├── Create AbortController for cancellation support
  │
  ▼
Route to correct API adapter based on provider field
  │
  ├── "openai" → openai.ts adapter (SSE streaming)
  ├── "ollama" → ollama.ts adapter (NDJSON streaming)
  ├── "agent"  → agent.ts adapter (Samsung Agent API)
  └── "custom" → openai.ts adapter (OpenAI-compatible)
  │
  ▼
API adapter makes streaming fetch request
  │
  ▼
Each chunk forwarded to popup via chrome.runtime.sendMessage
  │  { type: 'CHUNK', content: "token" }
  │
  ▼
Popup's useChat hook appends chunks to streamingText state
  │
  ▼
UI renders streaming text with ReactMarkdown + blinking cursor
  │
  ▼
On stream completion:
  ├── Full response saved to chrome.storage.local
  ├── { type: 'COMPLETE', fullContent } sent to popup
  └── Popup moves streamingText into messages array
```

### 5.2 DOM Context Flow ("Include Page" Feature)

```
User toggles "Include Page" ON in ChatInput
  │
  ▼
When user sends a message:
  │
  ├── useChat.sendMessage() checks includePage flag
  │
  ▼
chrome.tabs.sendMessage(tabId, { type: 'GET_PAGE_CONTENT' })
  │
  ▼
Content script (dom-capture.ts) executes in the active tab
  │
  ├── Traverses DOM tree
  ├── Converts to clean markdown format
  ├── Removes scripts, styles, hidden elements
  └── Returns { content: markdown_string, url, title }
  │
  ▼
Service worker receives DOM context
  │
  ├── Prepends to user message as context:
  │   "---\n**Page Context:**\nURL: {url}\nTitle: {title}\n\n{markdown}\n---\n\nUser: {message}"
  │
  ▼
Full message (with DOM context) sent to AI API
  │
  ▼
AI can now reason about the page content
```

### 5.3 Model Configuration Flow

```
User opens Settings Panel
  │
  ▼
Clicks "Add Model"
  │
  ▼
Fills in form:
  ├── Provider type (OpenAI / Ollama / Custom)
  │     └── Auto-fills default URL and model name
  ├── Display name
  ├── Base URL
  ├── Model name
  └── API key (optional for Ollama)
  │
  ▼
On save:
  ├── Generate unique ID: model_{timestamp}_{random}
  ├── Save to chrome.storage.local (MODEL_CONFIGS key)
  └── If first model, auto-set as active
  │
  ▼
Model appears in ModelSelector dropdown
  │
  ▼
User can switch models anytime via dropdown
  └── Calls setActiveModelId() in storage
```

### 5.4 Stop Generation Flow

```
User clicks Stop button during streaming
  │
  ▼
useChat.stopGeneration()
  │
  ├── chrome.runtime.sendMessage({ type: 'STOP_GENERATION' })
  ├── Saves partial streaming text as "(stopped)" message locally
  │
  ▼
Service Worker receives STOP_GENERATION
  │
  ├── Calls currentAbortController.abort()
  ├── Stream is cancelled
  └── Partial response is NOT saved to history (design decision)
```

---

## 6. Checkpoints & Milestones

### Checkpoint 1: Project Setup ✅

| Item | Status | Notes |
|---|---|---|
| Vite + React + TypeScript project initialized | ✅ | Vite 5, React 18, TS 5.4 |
| CRXJS plugin configured | ✅ | Reads manifest.json, auto-configures build |
| Tailwind CSS configured | ✅ | Custom dark theme colors defined |
| Manifest V3 manifest.json created | ✅ | Popup, service worker, permissions defined |
| Build pipeline working | ✅ | `npm run build` → `dist/` folder |
| Extension loads in Chrome | ✅ | Load unpacked from `dist/` |

**Key Decision:** Used CRXJS over manual Vite extension build. CRXJS reads manifest.json and auto-configures everything — popup entry, service worker bundling, HMR, content security policy. Manual setup would require complex rollup configuration.

**Tradeoff:** CRXJS is beta (^2.0.0-beta.25). Vite 5 compatibility is hacked via `overrides` field in package.json.

### Checkpoint 2: Service Worker + API Adapters ✅

| Item | Status | Notes |
|---|---|---|
| Service worker message router | ✅ | Routes SEND_CHAT, STOP_GENERATION, GET_HISTORY, CLEAR_HISTORY |
| OpenAI adapter with SSE streaming | ✅ | Parses `data: {json}\n\n` format, handles `[DONE]` terminator |
| Ollama adapter with NDJSON streaming | ✅ | Parses newline-delimited JSON, handles `done` boolean |
| Samsung Agent adapter | ✅ | Langflow-style API integration |
| AbortController for cancellation | ✅ | STOP_GENERATION aborts current fetch |
| Streaming chunks forwarded to popup | ✅ | Via chrome.runtime.sendMessage |

**Key Decision:** All API calls go through service worker, not direct from popup.

**Why:**
1. **CORS avoidance** — Ollama on localhost blocks `chrome-extension://` origins. Service worker has different CORS rules.
2. **API key security** — Keys stored in chrome.storage, fetch calls from service worker don't expose keys in popup's DevTools.
3. **State persistence** — Service worker can persist state across popup open/close cycles.
4. **MV3 requirement** — Manifest V3 requires service workers instead of background pages.

**Tradeoff:** Added complexity of message passing, streaming via `chrome.runtime.sendMessage`, popup must be open to receive chunks.

### Checkpoint 3: Popup UI ✅

| Item | Status | Notes |
|---|---|---|
| Chat message list with auto-scroll | ✅ | useRef + scrollIntoView |
| ChatInput with Enter-to-send | ✅ | Shift+Enter for newlines |
| Streaming response bubble with Markdown | ✅ | react-markdown + remark-gfm + blinking cursor |
| Model selector dropdown | ✅ | Color-coded provider badges |
| Settings panel (model CRUD) | ✅ | Add/edit/delete/switch models |
| Stop generation button | ✅ | Red hover, shown during streaming |
| Dark theme | ✅ | Custom Tailwind color palette |
| "Thinking..." pulse animation | ✅ | While waiting for first token |

### Checkpoint 4: Storage & Persistence ✅

| Item | Status | Notes |
|---|---|---|
| chrome.storage.local helpers | ✅ | Generic get/set, conversation history, model configs |
| Conversation history persistence | ✅ | Survives popup close/reopen |
| Model config persistence | ✅ | Multiple models stored, active model tracked |
| StorageKeys enum | ✅ | CONVERSATION_HISTORY, MODEL_CONFIGS, ACTIVE_MODEL_ID |

**Key Decision:** chrome.storage.local over IndexedDB.

**Why:** Simple key-value API, works in both popup and service worker, async by default, no size limits for our use case.

**Tradeoff:** Not designed for large datasets. No querying capability — must load entire history to filter. Conversation history grows unbounded (known issue).

### Checkpoint 5: DOM Context (Include Page) ✅

| Item | Status | Notes |
|---|---|---|
| dom-capture.ts content script | ✅ | DOM → markdown conversion |
| dom-snapshot.ts content script | ✅ | Indexed element tree for structured context |
| "Include Page" toggle in ChatInput | ✅ | User controls when to include page context |
| DOM context prepended to user message | ✅ | URL, title, and page content included |

**Key Decision:** Two DOM capture modes — markdown (for AI readability) and indexed (for structured element reference).

**Why:** Markdown is more natural for LLM comprehension. Indexed format provides structured element references that could be useful for future features.

**Tradeoff:** Two content scripts increase bundle size slightly. DOM capture adds latency to message sending.

### Checkpoint 6: Build & Deployment ✅

| Item | Status | Notes |
|---|---|---|
| Build works on Linux VM | ✅ | Ubuntu 22.04, Node 20.20.2 via nvm |
| `npm run build` produces `dist/` | ✅ | TypeScript check + Vite production build |
| Extension loads as unpacked | ✅ | `chrome://extensions` → Load unpacked → `dist/` |
| Dev mode with HMR | ✅ | `npm run dev` + CRXJS live reload |

---

## 7. Architectural Decisions & Tradeoffs

### ADR-1: CRXJS vs Manual Vite Extension Build

| | Decision |
|---|---|
| **Status** | Accepted |
| **Context** | Need to build a Chrome Extension with React, Vite, and TypeScript. Options: (1) CRXJS plugin, (2) Manual rollup configuration, (3) Plasmo framework. |
| **Decision** | Use CRXJS (`@crxjs/vite-plugin` ^2.0.0-beta.25) |
| **Rationale** | CRXJS reads manifest.json and auto-configures Vite for extension building — popup entry, service worker bundling, HMR, content security policy. Manual setup would require complex rollup configuration. Plasmo was less mature at decision time. |
| **Tradeoff** | CRXJS is in beta. Known Vite 5 compatibility issues. The `overrides` field in package.json forces it to use Vite 5, which works but isn't officially supported. Future Vite versions may break it. |
| **Mitigation** | Monitor CRXJS releases. Alternative: migrate to `chrome-extension-tools` (the successor project) when stable Vite 5 support is available. |

### ADR-2: Service Worker as API Proxy

| | Decision |
|---|---|
| **Status** | Accepted |
| **Context** | Where should API calls be made — directly from the popup or through the service worker? |
| **Decision** | All API calls go through the service worker. The popup never makes direct API calls. |
| **Rationale** | (1) CORS avoidance — Ollama on localhost blocks `chrome-extension://` origins; service worker has different CORS rules. (2) API key security — fetch calls from service worker don't expose keys in popup's DevTools. (3) State persistence — service worker persists state across popup open/close. (4) MV3 requirement — service workers replace background pages. |
| **Tradeoff** | Message passing overhead. Complexity of streaming via `chrome.runtime.sendMessage`. Popup must be open to receive chunks (streaming state lost if popup closes). |
| **Mitigation** | Future: Service worker could buffer streaming response and send it when popup reconnects. |

### ADR-3: chrome.storage.local vs IndexedDB

| | Decision |
|---|---|
| **Status** | Accepted |
| **Context** | Need to persist conversation history, model configurations, and active model selection. |
| **Decision** | Use `chrome.storage.local` |
| **Rationale** | Simple key-value API. Works in both popup and service worker. Async by default. No size limits for our use case. No setup required. |
| **Tradeoff** | Not designed for large datasets. No querying capability — must load entire history to filter. Conversation history grows unbounded (known issue). |
| **Mitigation** | Future: Add configurable max history length or sliding window context. |

### ADR-4: Optimistic UI Updates

| | Decision |
|---|---|
| **Status** | Accepted |
| **Context** | Should user messages appear immediately or wait for service worker confirmation? |
| **Decision** | User messages are added to local state immediately before service worker confirmation. |
| **Rationale** | Faster perceived response time. User sees their message instantly. |
| **Tradeoff** | If service worker fails to save, local state and storage are out of sync. No reconciliation mechanism currently. |
| **Mitigation** | Future: Add error recovery — roll back user message on failure, or add retry mechanism. |

### ADR-5: No System Prompt

| | Decision |
|---|---|
| **Status** | Accepted |
| **Context** | Should we send a system prompt with API requests? |
| **Decision** | No system prompt is sent with API requests (except when DOM context is included, which is prepended to the user message). |
| **Rationale** | Keeps it simple. Lets the raw model respond naturally. Users control context via "Include Page" toggle. |
| **Tradeoff** | No way to customize model behavior (e.g., "You are a helpful assistant"). |
| **Mitigation** | Future: Add system prompt configuration per model. |

### ADR-6: Single Conversation (No Multi-Chat)

| | Decision |
|---|---|
| **Status** | Accepted |
| **Context** | Should the extension support multiple chat threads? |
| **Decision** | One global conversation history, no chat threads. |
| **Rationale** | Simplicity — extension popup is small (400×600px). Threading UI would be complex. Single conversation matches the "quick chat" use case. |
| **Tradeoff** | Can't maintain separate conversations for different topics. Clearing history is destructive. |
| **Mitigation** | Future: Add conversation threading with titles. |

### ADR-7: Config Files — .cjs Extension

| | Decision |
|---|---|
| **Status** | Accepted |
| **Context** | `package.json` has `"type": "module"`, making `.js` files ESM. Tailwind config uses `require()`. |
| **Decision** | `tailwind.config.cjs` and `postcss.config.cjs` use CommonJS (`.cjs` extension). |
| **Rationale** | `require()` doesn't work in ESM. Tailwind's `plugins: [require('@tailwindcss/typography')]` needs CommonJS. Using `.cjs` extension explicitly declares the module type. |
| **Tradeoff** | Mix of ESM (.ts files) and CJS (.cjs configs) in the same project. |

### ADR-8: OpenAI Adapter Also Handles Custom Endpoints

| | Decision |
|---|---|
| **Status** | Accepted |
| **Context** | Many self-hosted and third-party LLM services expose OpenAI-compatible APIs. |
| **Decision** | The "custom" provider type reuses the OpenAI adapter. |
| **Rationale** | Most LLM providers (LiteLLM, vLLM, LocalAI, etc.) expose OpenAI-compatible endpoints. No need for a separate adapter. |
| **Tradeoff** | URL construction needs care — stripping trailing `/v1` to prevent double `/v1/v1/` bug. |

### ADR-9: DOM Context as Read-Only (No Web Automation)

| | Decision |
|---|---|
| **Status** | Accepted |
| **Context** | Should the extension be able to interact with the page (click, fill, navigate) or only read it? |
| **Decision** | DOM context is read-only. The extension captures page content and provides it as context to the AI, but does NOT automate browser actions. |
| **Rationale** | (1) Security — web automation introduces significant security risks (unintended actions, data exfiltration). (2) Scope control — keeping the extension as a "chat with page context" tool is simpler and more predictable. (3) User trust — users can trust the extension won't modify their page. (4) Simpler architecture — no agent loop, no tool execution, no human-in-the-loop approval needed. |
| **Tradeoff** | Cannot perform tasks like "fill this form" or "click this button." Limited to understanding and reasoning about page content. |
| **Mitigation** | Future: If automation is needed, implement as a separate opt-in feature with explicit user approval for every action. |

### ADR-10: Streaming Protocol Differences Per Provider

| | Decision |
|---|---|
| **Status** | Accepted |
| **Context** | OpenAI uses SSE (Server-Sent Events), Ollama uses NDJSON (Newline-Delimited JSON). Samsung Agent has its own format. |
| **Decision** | Separate adapter per provider, each handling its own streaming format. |
| **Rationale** | Each provider has fundamentally different streaming protocols. A unified adapter would be complex and fragile. |
| **Tradeoff** | Code duplication (ReadableStream + TextDecoder + buffer pattern appears in both OpenAI and Ollama adapters). |
| **Mitigation** | Shared utility for stream reading could be extracted. |

---

## 8. Communication Protocol

### Popup → Service Worker (`PopupToWorkerMessage`)

| Type | Payload | Description |
|---|---|---|
| `SEND_CHAT` | `message: string` | User sent a chat message |
| `STOP_GENERATION` | — | Cancel current streaming response |
| `GET_HISTORY` | — | Request conversation history |
| `CLEAR_HISTORY` | — | Clear all conversation history |

### Service Worker → Popup (`WorkerToPopupMessage`)

| Type | Payload | Description |
|---|---|---|
| `CHUNK` | `content: string` | A streaming token from the AI |
| `COMPLETE` | `fullContent: string` | Generation finished, full response |
| `ERROR` | `error: string` | An error occurred |
| `HISTORY` | `messages: ChatMessage[]` | Conversation history response |

### Popup → Content Script

| Type | Payload | Description |
|---|---|---|
| `GET_PAGE_CONTENT` | — | Request page DOM as markdown |

### Content Script → Popup/Service Worker

| Type | Payload | Description |
|---|---|---|
| `PAGE_CONTENT` | `{ content, url, title }` | Page DOM in markdown format |

### Type Safety

All messages use **TypeScript discriminated unions** for compile-time safety:

```typescript
type PopupToWorkerMessage =
  | { type: 'SEND_CHAT'; message: string }
  | { type: 'STOP_GENERATION' }
  | { type: 'GET_HISTORY' }
  | { type: 'CLEAR_HISTORY' };

type WorkerToPopupMessage =
  | { type: 'CHUNK'; content: string }
  | { type: 'COMPLETE'; fullContent: string }
  | { type: 'ERROR'; error: string }
  | { type: 'HISTORY'; messages: ChatMessage[] };
```

---

## 9. Data Flow Diagrams

### 9.1 Chat with DOM Context

```
┌──────────┐    SEND_CHAT     ┌──────────────┐    fetch(stream)    ┌──────────┐
│          │ ───────────────▶ │              │ ─────────────────▶  │          │
│  Popup   │                  │   Service    │                     │  AI API  │
│  (React) │ ◀─────────────── │   Worker     │ ◀─────────────────  │          │
│          │  CHUNK / COMPLETE │              │  streaming response │          │
└──────────┘                   └──────┬───────┘                    └──────────┘
       ▲                              │
       │ GET_PAGE_CONTENT             │
       ▼                              │
┌──────────────┐                      │
│   Content    │  PAGE_CONTENT        │
│   Script     │ ──────────────────▶  │
│ (dom-capture)│  (markdown + url)     │
└──────────────┘                      │
                                      ▼
                              ┌──────────────┐
                              │    chrome.   │
                              │  storage.local│
                              │ (history +   │
                              │  model config)│
                              └──────────────┘
```

### 9.2 Streaming Response Flow

```
AI API ─── SSE/NDJSON ──▶ Service Worker ─── CHUNK ──▶ Popup
                              │                           │
                              │ (buffer + parse)          │ (append to
                              │                           │  streamingText)
                              │                           │
                              ▼                           ▼
                        On completion:              UI renders:
                        Save to storage              ReactMarkdown +
                        Send COMPLETE                blinking cursor
```

---

## 10. File Structure & Module Map

```
extension-temp/
├── manifest.json                    # Chrome Extension manifest (MV3)
├── package.json                     # Dependencies, scripts, overrides
├── vite.config.ts                   # Vite + CRXJS build config
├── tailwind.config.cjs              # Tailwind CSS with custom chat theme colors
├── postcss.config.cjs               # PostCSS for Tailwind + autoprefixer
├── tsconfig.json                    # TypeScript config (strict mode)
├── tsconfig.node.json               # TypeScript config for Vite files
├── PROJECT_CONTEXT.md               # Full project context document
├── AGENT_ARCHITECTURE.md            # Agentic architecture analysis & plan
├── README.md                        # Team-facing documentation
│
└── src/
    ├── vite-env.d.ts                # Vite type reference
    │
    ├── background/
    │   └── service-worker.ts        # Message router + API call dispatcher + DOM context handler
    │
    ├── content/
    │   ├── dom-capture.ts           # Read-only DOM → markdown converter
    │   └── dom-snapshot.ts          # Indexed element tree for structured context
    │
    ├── services/
    │   ├── types.ts                  # All shared types (ChatMessage, ModelConfig, message protocols, StorageKeys)
    │   ├── openai.ts                 # OpenAI/custom API adapter with SSE streaming
    │   ├── ollama.ts                 # Ollama API adapter with NDJSON streaming
    │   └── agent.ts                  # Samsung Agent API (Langflow-style) adapter
    │
    ├── storage/
    │   └── index.ts                  # chrome.storage.local CRUD helpers
    │
    └── popup/
        ├── index.html                # Popup HTML (400×600px, #root div)
        ├── main.tsx                  # React DOM mount point
        ├── App.tsx                   # Root component — chat/settings view toggle
        ├── styles.css                # Tailwind imports + custom scrollbar
        ├── components/
        │   ├── ChatMessage.tsx        # Message bubble with Markdown rendering
        │   ├── ChatInput.tsx          # Textarea + send/stop buttons + Include Page toggle
        │   ├── ModelSelector.tsx      # Dropdown model switcher with provider badges
        │   └── SettingsPanel.tsx      # Model CRUD configuration UI
        └── hooks/
            └── useChat.ts            # Chat state, streaming, service worker communication
```

### Module Dependency Map

```
App.tsx
  ├── useChat.ts ──────────▶ chrome.runtime.sendMessage
  │   │                    ▶ chrome.runtime.onMessage
  │   │                    ▶ chrome.tabs.sendMessage (for DOM context)
  │   │
  │   ├── ChatMessage.tsx ──▶ react-markdown, remark-gfm
  │   ├── ChatInput.tsx ────▶ Include Page toggle
  │   ├── ModelSelector.tsx ─▶ storage/index.ts
  │   └── SettingsPanel.tsx ─▶ storage/index.ts
  │
  └── storage/index.ts ────▶ chrome.storage.local

service-worker.ts
  ├── services/openai.ts ──▶ fetch (SSE streaming)
  ├── services/ollama.ts ──▶ fetch (NDJSON streaming)
  ├── services/agent.ts ───▶ fetch (Samsung Agent API)
  └── storage/index.ts ────▶ chrome.storage.local

Content Scripts:
  dom-capture.ts ──────────▶ DOM traversal → markdown
  dom-snapshot.ts ─────────▶ DOM traversal → indexed element tree
```

---

## 11. Key Design Patterns

### 11.1 Discriminated Union Messages

All inter-component communication uses TypeScript discriminated unions:

```typescript
// Type-safe message routing
chrome.runtime.onMessage.addListener((message: PopupToWorkerMessage) => {
  switch (message.type) {
    case 'SEND_CHAT': // TypeScript knows message has .message field
    case 'STOP_GENERATION': // TypeScript knows message has no payload
    // ...
  }
});
```

**Why:** Compile-time safety ensures no message type is mishandled. IDE autocomplete works perfectly.

### 11.2 Adapter Pattern for API Providers

Each AI provider has a dedicated adapter with a consistent interface:

```
openai.ts  → SSE streaming, Bearer auth, /v1/chat/completions
ollama.ts  → NDJSON streaming, no auth by default, /api/chat
agent.ts   → Samsung Agent API, Langflow-style
```

**Why:** Each provider has fundamentally different streaming protocols. A unified adapter would be complex and fragile. The adapter pattern allows adding new providers without modifying existing code.

### 11.3 Optimistic UI Updates

User messages appear in the chat immediately, before the service worker confirms receipt.

**Why:** Faster perceived response time. The user sees their message instantly.

**Tradeoff:** If the service worker fails, local state and storage are out of sync.

### 11.4 Content Script for Page Context

DOM capture runs in a content script (separate JS context from the page), reads the DOM, and converts it to a clean format (markdown or indexed tree) for the AI.

**Why:** Content scripts run in an isolated world — they can access the page's DOM but not its JavaScript variables. This is perfect for read-only capture without interfering with the page.

**Tradeoff:** Content scripts can't access page JavaScript state (e.g., React component state, Vue store). Only the rendered DOM is captured.

### 11.5 AbortController for Cancellation

Each streaming request is wrapped in an `AbortController`. When the user clicks "Stop," the controller's `abort()` method is called, which cancels the `fetch` stream.

**Why:** Clean cancellation without leaving hanging connections. The AbortController is the web standard for cancellable fetch requests.

**Design Decision:** On abort, the partial response is NOT saved to history — it's lost. The popup saves it locally as "(stopped)" but the service worker doesn't persist it.

### 11.6 Streaming Buffer Pattern

Both OpenAI (SSE) and Ollama (NDJSON) adapters use the same pattern:

```
ReadableStream reader → TextDecoder → line buffer → parse complete lines → yield chunks
```

**Why:** Network chunks may split SSE/JSON lines across packets. A buffer accumulates partial lines until a complete line is received, then parses it.

**Tradeoff:** Slightly more complex than naive parsing, but necessary for reliability.

### 11.7 Provider-Aware URL Construction

The OpenAI adapter strips trailing `/v1` from the user-provided base URL, then appends `/v1/chat/completions`. This prevents the double `/v1/v1/` bug.

**Why:** Users often include `/v1` in their base URL when configuring custom endpoints. The adapter normalizes this.

---

## 12. Known Issues & Bottlenecks

### 12.1 Streaming State Lost on Popup Close 🔴

**Issue:** If the user closes the popup while the AI is streaming, the service worker continues streaming but the popup won't receive chunks. When reopened, the popup requests history but only gets completed messages (not the in-progress stream). The partial response is lost.

**Impact:** High — users lose in-progress responses if they accidentally close the popup.

**Potential Fix:** Service worker could buffer the current streaming response and send it when popup reconnects.

### 12.2 No Error Recovery for Failed Messages 🟡

**Issue:** If an API call fails, the user message is already saved in history but there's no assistant response. The conversation becomes "user asked, no response" permanently.

**Impact:** Medium — conversation history has gaps.

**Potential Fix:** Roll back the user message on error, or add a retry mechanism.

### 12.3 Conversation History Grows Unbounded 🟡

**Issue:** No limit on conversation history size. All history is sent as context to the API on every message. Long conversations will:
- Consume more chrome.storage space
- Increase API token usage (and cost for paid APIs)
- Potentially exceed model context windows

**Impact:** Medium — degrades over time with long conversations.

**Potential Fix:** Add a configurable max history length, or implement sliding window context.

### 12.4 No Model Parameter Configuration 🟡

**Issue:** Can't configure temperature, top_p, max_tokens, or other model parameters. Uses API defaults.

**Impact:** Low-Medium — power users may want fine-grained control.

**Potential Fix:** Add optional parameter fields to ModelConfig.

### 12.5 CRXJS Beta Status 🟡

**Issue:** CRXJS ^2.0.0-beta.25 is not stable. The Vite 5 compatibility is hacked via the `overrides` field. Future Vite or CRXJS updates may break the build.

**Impact:** Medium — build pipeline could break on dependency updates.

**Potential Fix:** Monitor CRXJS releases. Alternative: switch to `chrome-extension-tools` (the successor project).

### 12.6 Ollama CORS/Origin Issue 🟡

**Issue:** Ollama blocks `chrome-extension://` origins by default, causing 403 errors. Users must set `OLLAMA_ORIGINS="*"` environment variable.

**Impact:** Medium — poor first-time experience for Ollama users.

**Potential Fix:** Document this clearly (done in README). Could also add a check in the extension that detects 403 and shows a helpful error message.

### 12.7 No Authentication/Rate Limiting 🟢

**Issue:** No protection against API key misuse or rate limiting on the extension side.

**Impact:** Low — API keys are stored locally and only sent to configured endpoints.

### 12.8 DOM Capture Latency 🟢

**Issue:** DOM capture adds latency to message sending when "Include Page" is enabled. Large/complex pages may take longer to capture.

**Impact:** Low — typically <100ms for most pages.

**Potential Fix:** Show a loading indicator while capturing DOM. Cache DOM snapshot for repeated requests on the same page.

---

## 13. Build & Deployment

### 13.1 Build Environment

| Environment | Details |
|---|---|
| **Primary Development** | Local machine (Windows) — editing only |
| **Build Machine** | Remote Linux VM (Ubuntu 22.04.5 LTS) |
| **Node.js** | v20.20.2 (via nvm) |
| **File Sync** | `scp -r` between local and remote VM |

**Why Remote VM:** Corporate proxy/SSL on the local Windows machine blocks npm registry access (`UNABLE_TO_VERIFY_LEAF_SIGNATURE` error). The remote VM has unrestricted network access.

### 13.2 Build Commands

```bash
# Install dependencies
npm install

# Production build (TypeScript check + Vite build)
npm run build

# Development mode (Vite dev server with HMR)
npm run dev
```

### 13.3 Build Output

| Item | Details |
|---|---|
| Output directory | `dist/` |
| Contains | manifest.json, bundled JS, HTML, CSS, assets |
| Load in Chrome | `chrome://extensions` → Developer Mode → Load Unpacked → select `dist/` |

### 13.4 Build Pipeline

```
npm run build
  │
  ├── tsc (TypeScript type checking)
  │     └── Fails on type errors (strict mode)
  │
  └── vite build (production build)
        ├── CRXJS reads manifest.json
        ├── Bundles popup (React + Tailwind)
        ├── Bundles service worker (TypeScript)
        ├── Bundles content scripts
        ├── Outputs to dist/
        └── Generates manifest.json in dist/
```

---

## 14. Testing Status

### Tested & Working ✅

| Feature | Tested With | Notes |
|---|---|---|
| Model configuration (add/edit/delete) | Ollama | All CRUD operations work |
| Streaming responses | Ollama + qwen2.5:0.5b | Token-by-token streaming works |
| Conversation history | Ollama | Persists across popup close/reopen |
| Model switching | Ollama | Switch between configured models |
| Stop generation | Ollama | AbortController cancels stream |
| Clear history | Ollama | Clears all messages |
| Markdown rendering | Ollama | react-markdown + remark-gfm render correctly |
| "Include Page" DOM context | Various websites | DOM capture and context injection work |
| Dark theme UI | — | All components styled correctly |

### Not Yet Tested ⚠️

| Feature | Reason |
|---|---|
| OpenAI API | No API key available for testing |
| Custom OpenAI-compatible endpoints | Not tested with third-party services |
| Samsung Agent API | Tested separately, not in extension context |
| Long conversations | Concern about context window limits |
| Multiple concurrent sessions | Not tested |
| Large/complex pages for DOM capture | Performance not benchmarked |

### Known Working Ollama Setup

- Requires `OLLAMA_ORIGINS="*"` environment variable
- Ollama running on `localhost:11434`
- Tested with `qwen2.5:0.5b` model

---

## 15. Future Roadmap

### Short-Term (Next Sprint)

| # | Feature | Priority | Effort |
|---|---------|----------|--------|
| 1 | System prompt configuration per model | High | Small |
| 2 | Conversation threading (multiple chats) | Medium | Medium |
| 3 | Context window management (sliding window) | High | Medium |
| 4 | Model parameter tuning (temperature, top_p, max_tokens) | Medium | Small |
| 5 | Better error handling (retry, 403 detection for Ollama) | High | Small |
| 6 | Streaming reconnection (buffer in service worker) | High | Medium |

### Medium-Term

| # | Feature | Priority | Effort |
|---|---------|----------|--------|
| 7 | Export conversations (Markdown/JSON) | Low | Small |
| 8 | Keyboard shortcuts (global hotkey) | Low | Small |
| 9 | Sidebar mode (Chrome side panel) | Medium | Medium |
| 10 | Image support (multimodal models) | Medium | Medium |
| 11 | Replace CRXJS with chrome-extension-tools | Medium | Medium |
| 12 | Screenshot capture for page context | Medium | Small |

### Long-Term (If Needed)

| # | Feature | Priority | Effort |
|---|---------|----------|--------|
| 13 | Web automation (opt-in, with explicit user approval per action) | TBD | Large |
| 14 | Agent loop with tool execution | TBD | Large |
| 15 | MCP (Model Context Protocol) integration | TBD | Large |
| 16 | Multi-agent orchestration | TBD | Large |
| 17 | Playwright integration (via companion process) | TBD | Large |

> **Note:** Web automation features (13-17) are explicitly deferred. They would require significant architectural changes (agent loop, human-in-the-loop approval, loop detection, etc.) and are not part of the current scope.

---

## 16. Appendix: Framework Evaluations

### A. Browser Use Framework

**What:** Python framework that gives LLMs the ability to control a browser via Playwright/CDP. MIT licensed, has both open-source and paid cloud service.

**Key Patterns Studied:**

| Pattern | Description | Applicable to Our Project? |
|---|---|---|
| Structured Agent Output | LLM returns thinking + evaluation + memory + next_goal + actions | ✅ Studied for future agent features |
| Index-Based Element References | `[0] button "Submit"` instead of CSS selectors | ✅ Adopted for dom-snapshot.ts |
| Action Loop Detection | Rolling hash window + page stagnation tracking | ⏳ For future agent features |
| Message Compaction | Summarize old messages after N steps | ⏳ For future context management |
| Judge System | Validate output with separate LLM call | ⏳ For future agent features |
| Planning System | Explicit plan with replan-on-stall | ⏳ For future agent features |

**Why NOT Used as a Framework:**

| Reason | Detail |
|---|---|
| Different browser model | Browser Use controls a SEPARATE Playwright browser. Our extension operates in the user's EXISTING Chrome browser. |
| Python runtime | Our extension is TypeScript. Running Python alongside adds complexity. |
| CDP-based interaction | Content scripts are more natural for Chrome extensions than CDP. |
| Cloud features are paid | Cloud browser, MCP server, SDK route through their paid API. |
| User context lost | Browser Use starts with a fresh browser — no logged-in sessions, cookies, or bookmarks. Our extension's superpower is living inside the user's browser. |

### B. Eko Framework

**What:** TypeScript framework for building agentic workflows by FellouAI. MIT licensed, fully open-source, designed for Chrome Extensions with a dedicated `@eko-ai/eko-extension` package.

**Key Patterns Studied:**

| Pattern | Description | Applicable to Our Project? |
|---|---|---|
| Two-Agent Architecture | ChatAgent (simple) + Agent (complex workflows) | ⏳ For future agent features |
| 4-Type Human-in-the-Loop | Confirm, Input, Select, Help | ⏳ For future automation features |
| XML Workflows | LLM generates XML workflows (more reliable than JSON) | ⏳ For future planning features |
| EkoMemory | Capacity management, compression, token estimation | ✅ Studied for context management |
| Dependency-Aware Parallel Execution | Steps with no dependencies run in parallel | ⏳ For future multi-agent features |
| Chat with Running Agent | Inject user messages into running agent's conversation | ⏳ For future agent features |
| Task Snapshot | Save/restore agent state across service worker restarts | ⏳ For future agent features |

**Why NOT Used Directly:**

| Reason | Detail |
|---|---|
| `@ai-sdk/provider` dependency | Eko's LLM layer is built on Vercel's AI SDK. Our existing adapters would need replacement or wrapping. |
| Samsung Agent API not supported | The `@ai-sdk/provider` doesn't support our Samsung Agent API. |
| Overkill for current scope | We only need chat + DOM context, not full agentic workflows. |

**Recommended Hybrid Approach (If Agent Features Are Added Later):**

| Strategy | Component | How |
|---|---|---|
| Import directly | BrowserAgent, EkoMemory, parseWorkflow, MCP clients | `npm install @eko-ai/eko-core @eko-ai/eko-extension` |
| Borrow patterns | Two-agent architecture, 4-type human interaction, XML workflows | Implement ourselves in TypeScript |
| Build ourselves | LLM layer (keep our adapters), DOM snapshot, loop detection | Custom implementation |

### C. LangGraph

**What:** LangChain's framework for building stateful, multi-actor applications with LLMs. TypeScript SDK available (`@langchain/langgraph`).

**Evaluation:**

| | Assessment |
|---|---|
| **Pros** | Built-in state machine, persistence, human-in-the-loop, message compaction, TypeScript SDK |
| **Cons** | Heavy dependency (~2MB), designed for Node.js (not Chrome extensions), overkill for current scope, vendor lock-in to LangChain |
| **Recommendation** | **Not recommended for current scope.** Our chat flow is simple enough without it. Consider for future multi-agent orchestration if needed. |

---

## Summary

This project delivers a **privacy-first, bring-your-own-model AI chat extension** with **page context awareness**. The architecture prioritizes:

1. **Security** — API keys never exposed in popup context, service worker as API proxy
2. **Simplicity** — No agent loop, no automation, just chat + context
3. **Flexibility** — Support for OpenAI, Ollama, Samsung Agent, and any OpenAI-compatible endpoint
4. **User Control** — "Include Page" toggle, model switching, stop generation, clear history
5. **Type Safety** — TypeScript throughout, discriminated union messages, Zod schemas for runtime validation

The key architectural decision is the **service worker as middleware** pattern, which solves CORS issues, protects API keys, and enables state persistence — at the cost of message passing complexity and the streaming state loss issue when the popup closes.

The most significant known issue is the **unbounded conversation history**, which will need to be addressed before production use.
