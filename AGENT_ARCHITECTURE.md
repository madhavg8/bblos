# Agentic Browser Extension — Architecture & Implementation Plan

> Compiled from analysis of Browser Use framework, Eko framework, project codebase review, and iterative planning sessions.

---

## Table of Contents

1. [Current Architecture](#1-current-architecture)
2. [Browser Use Framework Analysis](#2-browser-use-framework-analysis)
3. [Eko Framework Analysis](#3-eko-framework-analysis)
4. [Architecture Flaws Identified](#4-architecture-flaws-identified)
5. [Revised Architecture](#5-revised-architecture)
6. [Core Type Definitions](#6-core-type-definitions)
7. [Implementation Phases](#7-implementation-phases)
8. [Tech Stack Decisions](#8-tech-stack-decisions)
9. [LangGraph Evaluation](#9-langgraph-evaluation)

---

## 1. Current Architecture

### File Structure

```
src/
├── background/
│   └── service-worker.ts      # Message router + API call dispatcher
├── content/
│   └── dom-capture.ts         # Read-only DOM → markdown converter
├── popup/
│   ├── App.tsx                # Root component (chat view / settings view)
│   ├── index.html             # Side panel entry point
│   ├── main.tsx               # React mount
│   ├── styles.css             # Tailwind imports
│   ├── components/
│   │   ├── ChatInput.tsx      # Text input + Include Page toggle
│   │   ├── ChatMessage.tsx    # Message bubble with ReactMarkdown
│   │   ├── ModelSelector.tsx  # Model dropdown
│   │   └── SettingsPanel.tsx   # Add/edit/delete model configs
│   └── hooks/
│       └── useChat.ts         # Chat state + service worker communication
├── services/
│   ├── types.ts               # Shared types (ChatMessage, ModelConfig, etc.)
│   ├── openai.ts              # OpenAI SSE streaming adapter
│   ├── ollama.ts              # Ollama NDJSON streaming adapter
│   └── agent.ts               # Samsung Agent API (Langflow-style) adapter
└── storage/
    └── index.ts               # chrome.storage.local helpers
```

### Current Chat Flow

```
User types message
  → ChatInput.onSend(input)
  → useChat.sendMessage(content)
    → If "Include Page" ON: capture DOM via content script, prepend context
    → chrome.runtime.sendMessage({ type: 'SEND_CHAT', message })
  → service-worker.handleSendChat(userMessage)
    → Save user message to chrome.storage
    → Get active model config
    → Get full conversation history
    → Route to correct API adapter (openai / ollama / agent)
    → Stream chunks back: sendToPopup({ type: 'CHUNK', content })
    → On complete: save assistant message, sendToPopup({ type: 'COMPLETE' })
  → useChat receives CHUNK/COMPLETE via chrome.runtime.onMessage
  → UI updates in real-time
```

### Key Limitations of Current Architecture

- **Stateless chatbot**: User sends text → LLM returns text. No tool usage.
- **No agent loop**: Single request-response, no multi-step reasoning.
- **No DOM interaction**: Can only READ the page (via Include Page), cannot click/fill/navigate.
- **No loop detection**: No way to detect if the agent is stuck.
- **No context management**: Messages grow indefinitely, will blow up context window.
- **No output validation**: Whatever the LLM returns is displayed as-is.

---

## 2. Browser Use Framework Analysis

### What Browser Use Is

Browser Use is a Python framework that gives LLMs the ability to control a browser via Playwright/CDP. It has both an open-source version (MIT) and a paid cloud service.

### Architecture (from repo study)

```
browser_use/
├── agent/
│   ├── service.py          # Core Agent class — the ReAct loop
│   ├── views.py            # AgentOutput, AgentState, ActionLoopDetector
│   ├── prompts.py          # System prompt construction
│   ├── judge.py            # Output validation
│   ├── message_manager/    # Conversation history + compaction
│   └── system_prompts/     # Prompt templates
├── browser/
│   ├── session.py          # BrowserSession (Playwright wrapper)
│   └── views.py            # BrowserStateSummary
├── controller/             # Tool registry + dispatch
├── dom/
│   ├── enhanced_snapshot.py # Indexed DOM tree for LLM
│   └── markdown_extractor.py
├── tools/
│   ├── service.py          # Tools class (action registry)
│   └── registry/           # Action registration
├── llm/                    # LLM abstraction layer
├── mcp/                    # MCP client integration
└── skills/                 # Reusable skill definitions
```

### Key Patterns Worth Borrowing

#### 2.1 Structured Agent Output

The LLM doesn't return free-form text. It returns a **Pydantic model**:

```python
class AgentOutput:
    current_state:
        thinking: str                    # Internal reasoning
        evaluation_previous_goal: str    # Self-critique: "Success" / "Failure"
        memory: str                      # Running memory across steps
        next_goal: str                   # What to do next
    action: list[ActionModel]            # Up to 5 tool calls per step
```

**Why this matters**: The LLM always reasons about its previous step, maintains memory, and plans its next step — even when executing tools. This is far more robust than "text OR tool_calls".

#### 2.2 Index-Based Element References

Browser Use doesn't use CSS selectors. It creates an indexed DOM snapshot:

```
[0] link "Home" → /
[1] link "Products" → /products
[2] input "Search" [type=search]
[3] button "Search"
[4] button "Sign In"
```

The LLM references elements by index: `click(index=3)`. This is more reliable than CSS selectors on dynamic pages.

#### 2.3 Action Loop Detection

```python
class ActionLoopDetector:
    recent_action_hashes: list[str]      # Rolling window of 20
    recent_page_fingerprints: list       # URL + element count + DOM hash
    max_repetition_count: int
    consecutive_stagnant_pages: int      # Same page after actions = stuck
```

When the agent repeats the same action or the page doesn't change, it generates a **nudge message**: "You seem to be in a loop. Try a different approach."

#### 2.4 Message Compaction

After N steps (default 25) or when conversation exceeds a token threshold (~10k tokens), older messages are summarized into a compact memory block. The last 6 items are kept in full detail.

#### 2.5 Judge System

After the agent completes, a separate LLM call validates the output against the original task. If the output is wrong, it can trigger a re-run.

#### 2.6 Planning System

- `enable_planning: bool` — LLM generates explicit plan with `PlanItem` objects
- `planning_replan_on_stall: int = 3` — After 3 consecutive failures, nudge to replan
- `planning_exploration_limit: int = 5` — If 5 steps pass without a plan, nudge

### Why NOT Use Browser Use as a Framework

| Reason | Detail |
|--------|--------|
| **Different browser model** | Browser Use controls a SEPARATE Playwright browser. Our extension operates in the user's EXISTING Chrome browser. |
| **Python runtime** | Our extension is TypeScript. Running Python alongside adds complexity. |
| **CDP-based interaction** | Content scripts are more natural for Chrome extensions than CDP. |
| **Cloud features are paid** | Cloud browser, MCP server, SDK all route through their paid API. |
| **User context lost** | Browser Use starts with a fresh browser — no logged-in sessions, cookies, or bookmarks. Our extension's superpower is living inside the user's browser. |

### What IS Useful (Free, Open-Source)

| Component | Can We Use It? | How |
|-----------|---------------|-----|
| Open-source Python agent | Study only | Read the code, borrow patterns, implement in TypeScript |
| ReAct loop design | ✅ Borrow pattern | Implement custom loop in service worker |
| DOM indexing | ✅ Borrow pattern | Build indexed DOM snapshot content script |
| Loop detection | ✅ Borrow pattern | Implement ActionLoopDetector in TypeScript |
| Message compaction | ✅ Borrow pattern | Implement compaction with LLM summarization |
| Judge system | ✅ Borrow pattern | Implement output validation |
| Planning system | ✅ Borrow pattern | Implement plan tracking + replan-on-stall |
| Cloud browser | ❌ Skip | We use the user's local browser |
| MCP server (cloud) | ❌ Skip | Paid service, routes through their API |
| SDK | ❌ Skip | Cloud-only wrapper |

---

## 3. Eko Framework Analysis

### What Eko Is

Eko (by FellouAI) is a **TypeScript** framework for building agentic workflows. It is MIT licensed, fully open-source, and critically — **designed for Chrome Extensions**. It has a dedicated `@eko-ai/eko-extension` package that uses Chrome APIs directly.

### Why Eko is More Relevant Than Browser Use

| | Browser Use | **Eko** |
|---|---|---|
| **Language** | Python | **TypeScript** ✅ |
| **Browser** | Playwright (separate browser) | **Chrome APIs (user's browser)** ✅ |
| **Extension support** | None | **Dedicated `@eko-ai/eko-extension` package** ✅ |
| **License** | MIT | **MIT** ✅ |
| **Cost** | Cloud features paid | **Fully free** ✅ |
| **LLM** | Uses their cloud LLMs | **Bring your own LLM** ✅ |

### Architecture (from repo study)

```
@eko-ai/eko-core/
├── agent/
│   ├── eko.ts              # Main orchestrator — generate plan, execute workflow, pause/resume/abort
│   ├── base.ts             # Agent class — ReAct loop, tool execution, MCP integration
│   ├── plan.ts             # Planner — generates XML workflows from natural language
│   ├── replan.ts           # Replanning — modifies workflow when agent gets stuck
│   ├── chain.ts            # Execution chain — tracks agent/tool call history
│   ├── agent-context.ts    # TaskContext + AgentContext — shared state
│   └── browser/            # Browser agent base classes
├── chat/
│   ├── chat-agent.ts       # ChatAgent — conversational ReAct loop (simpler than Agent)
│   ├── chat-context.ts     # ChatContext
│   ├── chat-llm.ts         # Chat-specific LLM calling
│   └── tools/
│       ├── deep-action.ts  # Deep browser action tool
│       ├── web-search.ts   # Web search tool
│       └── webpage-qa.ts   # Webpage Q&A tool
├── llm/
│   ├── react.ts            # ReAct LLM calling
│   └── rlm.ts              # RetryLanguageModel — multi-model fallback with retry
├── memory/
│   ├── memory.ts           # EkoMemory — capacity management, compression, token estimation
│   └── snapshot.ts         # Task snapshot — pause/resume state
├── mcp/
│   ├── http.ts             # SimpleHttpMcpClient
│   └── sse.ts              # SimpleSseMcpClient
├── tools/
│   ├── human-interact.ts   # Human-in-the-loop tool (confirm, input, select, help)
│   ├── foreach-task.ts     # Loop/iteration tool
│   ├── task-result-check.ts # Output validation
│   └── todo-list-manager.ts # Todo list tracking
├── prompt/
│   ├── agent.ts            # Agent system prompt
│   ├── chat.ts             # Chat system prompt
│   └── plan.ts             # Planner prompts
├── common/
│   ├── xml.ts              # XML workflow parsing
│   ├── tree.ts             # Agent tree builder (dependency graph)
│   └── workflow.ts         # Workflow utilities
└── service/
    ├── browser-service.ts  # Browser service abstraction
    └── chat-service.ts     # Chat service abstraction

@eko-ai/eko-extension/
└── browser.ts              # BrowserAgent — Chrome API implementation
    ├── screenshot()        → chrome.tabs.captureVisibleTab()
    ├── navigate_to()       → chrome.tabs.create() + waitForTabComplete()
    ├── get_all_tabs()      → chrome.tabs.query()
    ├── switch_tab()        → chrome.tabs.update()
    ├── go_back()           → chrome.scripting.executeScript() + history.back()
    └── execute_script()     → chrome.scripting.executeScript()
```

### Key Patterns Worth Adopting

#### 3.1 Two-Agent Architecture: ChatAgent + Agent

Eko has **two distinct agent types**:

**ChatAgent** (for conversational chat):
- Simple ReAct loop (max 15 iterations)
- Built-in tools: `DeepActionTool`, `WebpageQaTool`, `WebSearchTool`
- Manages conversation memory with `EkoMemory`
- Streams responses in real-time
- Use for: side panel chat, simple Q&A

**Agent** (for planned workflows):
- Used within a `Workflow` generated by the `Planner`
- Supports multi-agent orchestration (different agents for different steps)
- Supports **parallel execution** of independent agents
- Has replanning capability (if a step fails, replan the workflow)
- Use for: complex multi-step tasks like "Research AI trends and save to desktop"

**Our architecture update**: We need BOTH — a ChatAgent for simple chat and a WorkflowAgent for complex tasks.

#### 3.2 Workflow as XML (Parseable by LLM)

Eko's Planner generates workflows as **XML** that the LLM can produce reliably:

```xml
<workflow name="Research Task">
  <agents>
    <agent name="BrowserAgent" id="step1">
      <task>Search for latest AI news</task>
    </agent>
    <agent name="BrowserAgent" id="step2">
      <task>Read the top 3 results and summarize</task>
      <input from="step1" />
    </agent>
  </agents>
</workflow>
```

**Why XML over JSON?** LLMs generate XML more reliably (fewer syntax errors, no escaping issues). The `parseWorkflow` function parses this into a `Workflow` object with an agent tree.

#### 3.3 Dependency-Aware Parallel Execution

Eko builds an **agent tree** from the workflow:

```
Step1 (BrowserAgent: search) → Step2 (BrowserAgent: read results)
                              → Step3 (FileAgent: save summary)  [parallel with Step2]
```

Steps with no dependencies run in parallel via `Promise.all`. Steps that depend on previous results wait.

#### 3.4 4-Type Human-in-the-Loop

Eko's `HumanCallback` has **4 distinct interaction types**:

| Type | When | Returns |
|------|------|---------|
| `onHumanConfirm` | Agent needs yes/no confirmation | `boolean` |
| `onHumanInput` | Agent needs text input from user | `string` |
| `onHumanSelect` | Agent needs user to pick from options | `string[]` |
| `onHumanHelp` | Agent is stuck, needs human assistance | `boolean` |

Implementation uses a **callback ID map** pattern:
1. Agent sends message to popup with a `callbackId`
2. Popup shows dialog, waits for user response
3. User responds, popup sends response back with `callbackId`
4. Agent resolves the Promise and continues

#### 3.5 EkoMemory — Production-Grade Context Management

```typescript
class EkoMemory {
  manageCapacity(): void {
    // 1. Remove oldest messages if over maxMessageNum
    // 2. Compress long assistant/tool messages if over compressionThreshold
    // 3. Remove oldest messages until under maxInputTokens
    // 4. Fix discontinuous messages (missing tool results, duplicate user messages)
  }
}
```

Key features:
- **Token estimation** (Chinese chars = 1 token, others = 1 token per 4 chars)
- **Compression**: Truncates long assistant/tool messages to `compressionMaxLength`
- **Capacity management**: Removes oldest messages when over limits
- **Message continuity fixing**: Ensures tool results follow tool calls, no duplicate user messages

**Important**: Eko's approach is simpler and cheaper than Browser Use's LLM summarization — just truncate long messages and remove old ones. No extra LLM call needed.

#### 3.6 RetryLanguageModel — Multi-Model Fallback

```typescript
class RetryLanguageModel {
  // Primary LLM from config.llms.default
  // Fallback LLMs from config.llms (tries each in order)
  // Retry on rate limit errors
  // Retry on timeout
}
```

#### 3.7 Chat with Running Agent

```typescript
// User can steer the agent mid-execution:
eko.chatTask(taskId, "Try searching on Bing instead");
// This injects a user message into the agent's conversation
```

This is more powerful than just pause/resume — the user can **steer** the agent while it's running.

#### 3.8 Task Snapshot — Pause/Resume/Interrupt

```typescript
eko.pauseTask(taskId, true, abortCurrentStep);  // Pause + abort current step
eko.pauseTask(taskId, false);                      // Resume
eko.abortTask(taskId, reason);                     // Abort completely
eko.chatTask(taskId, "Try a different approach"); // Chat with running agent
```

### Can We Use Eko Directly?

#### What Works Out of the Box

| Component | Can Use Directly? | Notes |
|-----------|------------------|-------|
| `BrowserAgent` (eko-extension) | ✅ Yes | Uses Chrome APIs directly, no LLM dependency |
| `EkoMemory` | ✅ Yes | Standalone, no LLM dependency |
| `parseWorkflow` (XML) | ✅ Yes | Standalone XML parser |
| `buildAgentTree` | ✅ Yes | Standalone tree builder |
| `SimpleSseMcpClient` | ✅ Yes | Standalone SSE client |
| `SimpleHttpMcpClient` | ✅ Yes | Standalone HTTP client |
| `HumanInteractTool` | ✅ Yes | Just an interface + tool |
| `ForeachTaskTool` | ✅ Yes | Loop/iteration tool |
| `WatchTriggerTool` | ✅ Yes | Watch/trigger tool |
| `RetryLanguageModel` | ❌ No | Tied to `@ai-sdk/provider` |
| `callAgentLLM` / `callChatLLM` | ❌ No | Same dependency issue |
| `BaseBrowserLabelsAgent` | ⚠️ Partial | Uses accessibility labels, not indexed elements |

#### The Big Problem: `@ai-sdk/provider` Dependency

Eko's LLM layer is built on **Vercel's AI SDK** (`@ai-sdk/provider`). This means:
- All LLM calls go through `LanguageModelV2Prompt`, `LanguageModelV2StreamPart`, etc.
- Our existing OpenAI/Ollama/Agent adapters would need to be replaced or wrapped
- The Samsung Agent API (Langflow-style) is NOT supported by `@ai-sdk/provider`

**Options:**
1. **Replace our adapters with `@ai-sdk/provider`** — Loses Samsung Agent API support
2. **Wrap our adapters to implement `@ai-sdk/provider` interface** — Complex but possible
3. **Fork Eko and replace the LLM layer** — Most control, most work
4. **Use Eko patterns but build our own implementation** — Recommended approach

### Recommended Approach: Hybrid

| Strategy | Component | How |
|----------|-----------|-----|
| **Import directly** | `BrowserAgent`, `EkoMemory`, `parseWorkflow`, `buildAgentTree`, MCP clients | `npm install @eko-ai/eko-core @eko-ai/eko-extension` |
| **Borrow patterns** | Two-agent architecture, 4-type human interaction, callback ID map, XML workflows, parallel execution, task snapshot, memory compression | Implement ourselves in TypeScript |
| **Build ourselves** | LLM layer (keep our OpenAI/Ollama/Agent adapters), DOM snapshot (use Browser Use's indexed approach), loop detection (from Browser Use) | Custom implementation |

### Additional Architecture Flaws Identified (from Eko)

| # | Flaw | Previous Plan | Fix (from Eko) |
|---|------|---------------|-----------------|
| 11 | **Single agent type** | One agent for everything | Two agents: ChatAgent (simple) + WorkflowAgent (complex) |
| 12 | **JSON plans** | JSON workflow format | XML workflows (more reliable LLM output) |
| 13 | **No parallel execution** | Sequential only | Dependency-aware parallel agent execution |
| 14 | **Simple approve/reject** | Only confirm/cancel | 4-type human interaction: confirm, input, select, help |
| 15 | **LLM summarization for compaction** | Expensive extra LLM call | Truncate + remove old messages (no LLM needed) |
| 16 | **No LLM fallback** | Single model, no retry | RetryLanguageModel with multi-model fallback |
| 17 | **No chat with running agent** | Only pause/resume | Inject user messages into running agent's conversation |
| 18 | **No task snapshot** | No state persistence | Save/restore agent state across service worker restarts |

---

## 4. Architecture Flaws Identified

| # | Flaw | Previous Plan | Fix (from Browser Use) |
|---|------|---------------|----------------------|
| 1 | **LLM output format** | Text OR tool_calls | Always structured: thinking + evaluation + memory + next_goal + actions |
| 2 | **No loop detection** | None | ActionLoopDetector with rolling hash window + page stagnation tracking |
| 3 | **No context compaction** | Append messages forever | Compact older messages after N steps or token threshold |
| 4 | **No output validation** | Trust LLM output | Judge system validates final output |
| 5 | **CSS selectors for elements** | `click(selector=".btn")` | Index-based: `click(index=5)` with annotated DOM snapshot |
| 6 | **No planning** | Reactive only | Explicit plan with replan-on-stall |
| 7 | **No self-critique** | None | `evaluation_previous_goal` field for self-evaluation |
| 8 | **No persistent memory** | None | Running `memory` string across steps |
| 9 | **Single action per step** | One tool call at a time | Up to 5 actions per step (e.g., fill 3 fields + click submit) |
| 10 | **No sensitive action approval** | None | Human-in-the-loop confirmation for click/fill/navigate |

---

## 5. Revised Architecture

### High-Level Diagram

```
┌──────────────────────────────────────────────────────────────┐
│                        Chrome Browser                         │
│                                                               │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────────────┐ │
│  │  Side Panel  │  │    Service    │  │   Content Scripts    │ │
│  │  (React +    │◄─►│    Worker     │◄─►│                      │ │
│  │   Zustand)   │  │ (Agent Loop) │  │  dom-snapshot.ts     │ │
│  └──────┬──────┘  └──────┬───────┘  │  dom-highlight.ts    │ │
│         │                │          │  dom-interact.ts      │ │
│         │         ┌──────┴───────┐  └──────────────────────┘ │
│         │         │  Agent Loop  │                            │
│         │         │              │                            │
│         │         │ ┌──────────┐ │     ┌─────────────────┐   │
│         │         │ │ Loop     │ │     │  Node.js        │   │
│         │         │ │ Detector │ │     │  Companion      │   │
│         │         │ ├──────────┤ │     │  (Phase 4+:     │   │
│         │         │ │ Compactor│ │     │   MCP +         │   │
│         │         │ ├──────────┤ │     │   Playwright)   │   │
│         │         │ │ Judge    │ │     └─────────────────┘   │
│         │         │ ├──────────┤ │                            │
│         │         │ │ Planner  │ │                            │
│         │         │ └──────────┘ │                            │
│         │         │ ┌──────────┐ │                            │
│         │         │ │ Tool     │ │                            │
│         │         │ │ Executor │ │                            │
│         │         │ └──────────┘ │                            │
│         │         └──────────────┘                            │
│         │                │                                    │
│  ┌──────┴──────┐  ┌──────┴───────┐                            │
│  │  Zustand    │  │ chrome.      │                            │
│  │  + Storage  │  │ storage.local│                            │
│  └─────────────┘  └──────────────┘                            │
└──────────────────────────────────────────────────────────────┘
```

### Agent Loop Flow

```
1. Get DOM Snapshot (indexed elements from content script)
2. Build Prompt:
   ├── System prompt (with tool definitions + examples)
   ├── Conversation history (compacted if needed)
   ├── Current DOM state (indexed element tree)
   ├── Screenshot (if vision enabled)
   ├── Loop detection nudge (if stuck)
   └── Plan (if planning enabled)
3. Call LLM → Get AgentOutput:
   ├── thinking: string
   ├── evaluation_previous_goal: string
   ├── memory: string
   ├── next_goal: string
   ├── actions: AgentAction[] (up to 5)
   └── done: boolean
4. For each action:
   ├── If sensitive → pause for human approval
   ├── Execute via ToolExecutor
   ├── Record action hash (loop detection)
   └── Record page fingerprint (stagnation)
5. Collect action results
6. Check loop detection → generate nudge if stuck
7. Compact messages if threshold exceeded
8. If done → Judge validates output → Return to UI
9. Else → Loop back to step 1
```

### New File Structure

```
src/
├── agent/                          # NEW: Core agent infrastructure
│   ├── types.ts                     # AgentOutput, AgentAction, DOMSnapshot, etc.
│   ├── loop.ts                      # Main AgentLoop class
│   ├── loop-detector.ts             # ActionLoopDetector (hash + stagnation)
│   ├── compactor.ts                 # Message compaction (summarize old messages)
│   ├── judge.ts                     # Output validation
│   ├── planner.ts                   # Plan generation + replan-on-stall
│   ├── prompts.ts                   # System prompt construction
│   └── tools/                       # Tool definitions + execution
│       ├── definitions.ts           # OpenAI function calling schemas
│       ├── executor.ts              # Tool dispatch (name → implementation)
│       ├── browser/                 # Browser tools (Chrome APIs)
│       │   ├── read-page.ts         # Read indexed DOM snapshot
│       │   ├── click.ts             # Click element by index
│       │   ├── input.ts             # Fill input by index
│       │   ├── navigate.ts          # Navigate to URL
│       │   ├── scroll.ts            # Scroll page
│       │   ├── screenshot.ts        # Capture screenshot
│       │   └── shadow-workspace.ts  # Background tab management
│       └── remote/                  # Remote API tools
│           ├── search.ts            # Tavily web search
│           ├── fetch-url.ts         # URL fetch + Readability
│           └── run-code.ts          # Judge0 code execution
├── background/
│   └── service-worker.ts            # Updated: route through agent loop
├── content/
│   ├── dom-capture.ts               # Existing: read-only DOM → markdown
│   ├── dom-snapshot.ts              # NEW: indexed element tree for agent
│   ├── dom-highlight.ts             # NEW: visual highlighting of elements
│   └── dom-interact.ts              # NEW: click/fill/scroll by index
├── popup/
│   ├── App.tsx                      # Updated: agent dashboard view
│   ├── components/
│   │   ├── ChatInput.tsx            # Updated: agent controls
│   │   ├── ChatMessage.tsx          # Updated: show thinking/actions/results
│   │   ├── AgentStep.tsx            # NEW: agent step display
│   │   ├── AgentControls.tsx        # NEW: pause/resume/stop
│   │   ├── ActionConfirmation.tsx   # NEW: human-in-the-loop dialog
│   │   ├── AgentDashboard.tsx       # NEW: plan + progress + logs
│   │   └── PlanView.tsx             # NEW: plan steps visualization
│   └── hooks/
│       └── useChat.ts               # Updated: agent state management
├── services/
│   ├── types.ts                     # Updated: new message types
│   ├── openai.ts                    # Updated: support tool calling
│   ├── ollama.ts                    # Updated: support tool calling
│   └── agent.ts                     # Samsung Agent API (unchanged)
├── store/
│   └── agent-store.ts               # NEW: Zustand store for agent state
└── storage/
    └── index.ts                     # Updated: agent state persistence
```

---

## 6. Core Type Definitions

```typescript
// ============================================================
// src/agent/types.ts
// ============================================================

/** What the LLM returns each step of the agent loop */
export interface AgentOutput {
  current_state: {
    /** Internal reasoning (not shown to user by default) */
    thinking: string;
    /** Self-critique of previous step: "Success - found the button" or "Failure - element not found" */
    evaluation_previous_goal: string;
    /** Running memory that persists across steps */
    memory: string;
    /** What the agent plans to do next */
    next_goal: string;
  };
  /** Tool calls to execute (up to 5 per step) */
  action: AgentAction[];
  /** Whether the task is complete */
  done: boolean;
}

/** A single tool call from the agent */
export interface AgentAction {
  /** Tool name: "click", "input", "navigate", etc. */
  name: string;
  /** Tool parameters: { index: 5 } or { text: "hello" } */
  params: Record<string, any>;
}

/** Indexed DOM snapshot from content script */
export interface DOMSnapshot {
  /** Current page URL */
  url: string;
  /** Page title */
  title: string;
  /** Indexed element tree for LLM:
   *  [0] link "Home" → /
   *  [1] input "Search" [type=search]
   *  [2] button "Submit"
   */
  element_tree: string;
  /** Base64 screenshot (if vision enabled) */
  screenshot?: string;
  /** Total number of interactive elements */
  element_count: number;
  /** Hash of DOM text for stagnation detection */
  dom_hash: string;
}

/** Result of executing a tool action */
export interface ActionResult {
  /** Whether the action succeeded */
  success: boolean;
  /** What happened (shown to LLM) */
  output: string;
  /** Error message if failed */
  error?: string;
  /** Whether this was a sensitive action requiring approval */
  sensitive?: boolean;
}

/** Page fingerprint for stagnation detection */
export interface PageFingerprint {
  url: string;
  element_count: number;
  dom_hash: string;
}

/** Loop detector state */
export interface LoopDetectorState {
  /** Rolling window of recent action hashes */
  recent_action_hashes: string[];
  /** Recent page fingerprints */
  recent_page_fingerprints: PageFingerprint[];
  /** Max repetition count in current window */
  max_repetition_count: number;
  /** Consecutive steps with same page fingerprint */
  consecutive_stagnant_pages: number;
}

/** Plan item for planning system */
export interface PlanItem {
  description: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
}

/** Agent state persisted across service worker restarts */
export interface AgentState {
  status: 'idle' | 'running' | 'paused' | 'done' | 'error';
  task: string;
  current_step: number;
  max_steps: number;
  plan: PlanItem[];
  memory: string;
  loop_detector: LoopDetectorState;
  messages: AgentMessage[];
}

/** Message in the agent conversation */
export interface AgentMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  /** For tool role: the tool call ID */
  tool_call_id?: string;
  /** For assistant role: structured output */
  agent_output?: AgentOutput;
  /** For tool role: action result */
  action_result?: ActionResult;
  timestamp: number;
}

// ---- Service Worker Communication Types (updated) ----

export type WorkerToPopupMessage =
  | { type: 'CHUNK'; content: string }
  | { type: 'COMPLETE'; fullContent: string }
  | { type: 'ERROR'; error: string }
  | { type: 'HISTORY'; messages: ChatMessage[] }
  | { type: 'AGENT_STEP'; step: AgentStepInfo }           // NEW
  | { type: 'AGENT_ACTION'; action: AgentActionInfo }      // NEW
  | { type: 'AGENT_DONE'; result: string }                 // NEW
  | { type: 'CONFIRMATION_REQUIRED'; action: AgentAction } // NEW
  | { type: 'PLAN_UPDATE'; plan: PlanItem[] }              // NEW
  ;

export interface AgentStepInfo {
  step: number;
  thinking: string;
  evaluation: string;
  memory: string;
  next_goal: string;
}

export interface AgentActionInfo {
  name: string;
  params: Record<string, any>;
  result?: ActionResult;
}
```

---

## 7. Implementation Phases

### Phase 1: Core Agent Infrastructure (2 weeks)

**Priority: HIGHEST — everything else builds on this**

| Step | What | New Files | Depends On |
|------|------|-----------|------------|
| 1.1 | Define all agent types | `src/agent/types.ts` | — |
| 1.2 | Build `AgentLoop` class | `src/agent/loop.ts` | 1.1 |
| 1.3 | Build `ActionLoopDetector` | `src/agent/loop-detector.ts` | 1.1 |
| 1.4 | Build `MessageCompactor` | `src/agent/compactor.ts` | 1.1 |
| 1.5 | Build DOM snapshot content script | `src/content/dom-snapshot.ts` | 1.1 |
| 1.6 | Build DOM interact content script | `src/content/dom-interact.ts` | 1.1 |
| 1.7 | Build tool definitions (OpenAI format) | `src/agent/tools/definitions.ts` | 1.1 |
| 1.8 | Build tool executor | `src/agent/tools/executor.ts` | 1.7 |
| 1.9 | Implement 6 browser tools | `src/agent/tools/browser/*.ts` | 1.8, 1.5, 1.6 |
| 1.10 | Build system prompts | `src/agent/prompts.ts` | 1.7 |
| 1.11 | Integrate into service worker | Update `service-worker.ts` | 1.2-1.10 |
| 1.12 | Update message types | Update `services/types.ts` | 1.1 |
| 1.13 | Update OpenAI adapter for tool calling | Update `services/openai.ts` | 1.7 |
| 1.14 | Update Ollama adapter for tool calling | Update `services/ollama.ts` | 1.7 |
| 1.15 | Update ChatMessage UI for agent steps | Update `ChatMessage.tsx` | 1.12 |
| 1.16 | Update useChat hook for agent state | Update `useChat.ts` | 1.12 |

**Deliverable**: Agent can execute multi-step tasks using browser tools (read, click, fill, navigate, scroll, screenshot) with loop detection and message compaction.

### Phase 2: Human-in-the-Loop + Visual Feedback (1 week)

| Step | What | New Files | Depends On |
|------|------|-----------|------------|
| 2.1 | Element highlighting content script | `src/content/dom-highlight.ts` | Phase 1 |
| 2.2 | Action confirmation dialog | `src/popup/components/ActionConfirmation.tsx` | Phase 1 |
| 2.3 | Pause/Resume/Stop controls | `src/popup/components/AgentControls.tsx` | Phase 1 |
| 2.4 | Agent step display component | `src/popup/components/AgentStep.tsx` | Phase 1 |
| 2.5 | MutationObserver wait-for-element | Add to `dom-interact.ts` | Phase 1 |

**Deliverable**: User can see what the agent is doing, approve/reject sensitive actions, pause/resume/stop the agent.

### Phase 3: Judge + Planning + Agent Dashboard (1 week)

| Step | What | New Files | Depends On |
|------|------|-----------|------------|
| 3.1 | Judge system | `src/agent/judge.ts` | Phase 1 |
| 3.2 | Planning system | `src/agent/planner.ts` | Phase 1 |
| 3.3 | Shadow workspace (background tabs) | `src/agent/tools/browser/shadow-workspace.ts` | Phase 1 |
| 3.4 | Zustand agent store | `src/store/agent-store.ts` | Phase 1 |
| 3.5 | Agent dashboard | `src/popup/components/AgentDashboard.tsx` | 3.4 |
| 3.6 | Plan view | `src/popup/components/PlanView.tsx` | 3.2, 3.4 |
| 3.7 | Live log | `src/popup/components/LiveLog.tsx` | 3.4 |

**Deliverable**: Agent validates its own output, generates and tracks plans, can work in background tabs, and has a full dashboard UI.

### Phase 4: Remote Tools + MCP (2 weeks)

| Step | What | New Files | Depends On |
|------|------|-----------|------------|
| 4.1 | Web search (Tavily API) | `src/agent/tools/remote/search.ts` | Phase 1 |
| 4.2 | URL fetch + Readability | `src/agent/tools/remote/fetch-url.ts` | Phase 1 |
| 4.3 | Code execution (Judge0) | `src/agent/tools/remote/run-code.ts` | Phase 1 |
| 4.4 | Node.js companion server | `companion/server.ts` | Phase 3 |
| 4.5 | MCP client bridge | `src/agent/mcp/bridge.ts` | 4.4 |
| 4.6 | MCP settings UI | `src/popup/components/MCPSettings.tsx` | 4.5 |
| 4.7 | Chrome Native Messaging host | `companion/native-messaging.ts` | 4.4 |

**Deliverable**: Agent can search the web, fetch URLs, execute code, and connect to MCP servers for extensible tool access.

### Phase 5: Scheduling + Memory (1 week)

| Step | What | New Files | Depends On |
|------|------|-----------|------------|
| 5.1 | Job queue with chrome.alarms | `src/agent/scheduler.ts` | Phase 3 |
| 5.2 | Notification system | Add to `service-worker.ts` | 5.1 |
| 5.3 | Browser history context | `src/agent/tools/browser/history.ts` | Phase 1 |
| 5.4 | Session memory persistence | Update `storage/index.ts` | Phase 3 |
| 5.5 | Scheduled tasks UI | `src/popup/components/ScheduledTasks.tsx` | 5.1 |

**Deliverable**: Agent can schedule tasks for later, access browser history, and persist state across sessions.

### Phase 6: Advanced Features (2-3 weeks)

| Step | What | Depends On |
|------|------|------------|
| 6.1 | Multi-agent orchestration | Phase 3, 4 |
| 6.2 | Playwright integration (via companion) | Phase 4 |
| 6.3 | Vision + screenshot analysis | Phase 1 |
| 6.4 | Vector memory (Ollama embeddings) | Phase 5 |
| 6.5 | Deterministic caching (save successful runs) | Phase 3 |

---

## 8. Tech Stack Decisions

| Layer | Tool | Why It's Best | Cost |
|-------|------|---------------|------|
| Tool schema format | OpenAI Function Calling | Industry standard, supported by OpenAI + Ollama + most providers | Free |
| Agent loop | Custom TypeScript | Simple enough to build, full control, no dependencies | Free |
| State management | Zustand + persist middleware | Best React state manager, built-in Chrome storage persistence | Free |
| DOM interaction | Content Scripts + MutationObserver | Native Chrome API, no dependencies | Free |
| Element selection | Index-based (not CSS selectors) | More reliable on dynamic pages (from Browser Use) | Free |
| Visual feedback | Injected CSS overlays | Lightweight, immediate | Free |
| Web search | Tavily API/ **also look for FireCrawl for webscraping** | Purpose-built for AI agents, clean JSON, 1000 free calls/month | Freemium |
| Content extraction | @mozilla/readability | Firefox Reader Mode engine, battle-tested | Free |
| Code execution | Judge0 | Open-source, self-hosted, 60+ languages | Free (self-hosted) |
| Scheduling | chrome.alarms | Native, reliable, survives browser restarts | Free |
| Notifications | chrome.notifications | Native | Free |
| MCP | @modelcontextprotocol/sdk | Official Anthropic SDK | Free |
| Companion server | Express + WebSocket | Industry standard | Free |
| Process management | Chrome Native Messaging | Auto-starts companion with extension | Free |
| Browser automation | Playwright (Phase 6) | Microsoft-maintained, industry standard | Free |
| Vector memory | Ollama embeddings API | Free, local, no API key needed | Free |
| LLM | In-house (Samsung Agent) + Ollama | Already integrated | Free |

---

## 9. LangGraph Evaluation

### What LangGraph Provides

- **State graphs**: Define agent states and transitions as a directed graph
- **Persistence**: Checkpoint state to resume later (built-in)
- **Human-in-the-loop**: Built-in approval nodes
- **Multi-agent**: Multiple agents with shared state
- **TypeScript SDK**: `@langchain/langgraph` available

### Pros for Our Use Case

✅ Built-in state machine (matches our agent loop)
✅ Built-in persistence (saves agent state)
✅ Built-in human-in-the-loop (approval nodes)
✅ Built-in message compaction
✅ TypeScript SDK available

### Cons for Our Use Case

❌ Heavy dependency (~2MB, pulls in LangChain ecosystem)
❌ Designed for Node.js, not Chrome extensions (needs companion process)
❌ Overkill for Phase 1-3 — we'd be fighting the framework
❌ Our agent loop is simple enough to build custom (~200 lines of TypeScript)
❌ Adds complexity: companion process, WebSocket bridge, etc.
❌ Vendor lock-in to LangChain ecosystem

### Recommendation

**Build custom for Phase 1-3. Consider LangGraph for Phase 6+ (multi-agent).**

The agent loop we need is fundamentally:
```
while not done:
    get_state → call_llm → parse_output → execute_actions → observe_results
```

This is ~200 lines of TypeScript. LangGraph would add 5x the complexity for Phase 1.

When we reach multi-agent orchestration (Phase 6), LangGraph's state graph model becomes genuinely valuable — multiple agents with shared state, complex transitions, and persistent checkpoints. At that point, we'd already have the Node.js companion process from MCP integration, so adding LangGraph becomes natural.

---

## Appendix: Browser Use Repo Key Files Reference

For future reference when implementing specific features:

| Feature | Browser Use Source File | What to Study |
|---------|------------------------|---------------|
| Agent loop | `browser_use/agent/service.py` | ReAct loop, step execution, error handling |
| Agent output schema | `browser_use/agent/views.py` | AgentOutput, AgentState, ActionLoopDetector |
| System prompts | `browser_use/agent/prompts.py` | How they construct the LLM prompt |
| Message management | `browser_use/agent/message_manager/` | History management, compaction |
| Judge | `browser_use/agent/judge.py` | Output validation logic |
| DOM snapshot | `browser_use/dom/enhanced_snapshot.py` | Indexed element tree generation |
| Tool registry | `browser_use/tools/service.py` | Action registration and dispatch |
| MCP integration | `browser_use/mcp/` | MCP client connection |
| Loop detection | `browser_use/agent/views.py` (ActionLoopDetector) | Hash-based repetition + stagnation |
| Planning | `browser_use/agent/views.py` (PlanItem) | Plan tracking + replan-on-stall |

---

## Appendix: Eko Repo Key Files Reference

| Feature | Eko Source File | What to Study |
|---------|----------------|---------------|
| Main orchestrator | `@eko-ai/eko-core/src/agent/eko.ts` | Workflow generation, execution, pause/resume/abort, chat with running agent |
| Agent ReAct loop | `@eko-ai/eko-core/src/agent/base.ts` | Tool execution, parallel tool calls, MCP integration, consecutive error handling |
| ChatAgent | `@eko-ai/eko-core/src/chat/chat-agent.ts` | Conversational ReAct loop, memory management, streaming |
| Planner | `@eko-ai/eko-core/src/agent/plan.ts` | XML workflow generation from natural language, streaming plan rendering |
| Replanning | `@eko-ai/eko-core/src/agent/replan.ts` | How to modify workflow when agent gets stuck |
| EkoMemory | `@eko-ai/eko-core/src/memory/memory.ts` | Capacity management, compression, token estimation, message continuity fixing |
| Task snapshot | `@eko-ai/eko-core/src/memory/snapshot.ts` | Pause/resume state persistence |
| Human interaction | `@eko-ai/eko-core/src/tools/human-interact.ts` | 4-type human-in-the-loop (confirm, input, select, help) |
| Output validation | `@eko-ai/eko-core/src/tools/task-result-check.ts` | Post-completion output checking |
| Todo list manager | `@eko-ai/eko-core/src/tools/todo-list-manager.ts` | Progress tracking during agent execution |
| XML workflow parsing | `@eko-ai/eko-core/src/common/xml.ts` | Parsing LLM-generated XML into Workflow objects |
| Agent tree builder | `@eko-ai/eko-core/src/common/tree.ts` | Building dependency graph for parallel execution |
| RetryLanguageModel | `@eko-ai/eko-core/src/llm/rlm.ts` | Multi-model fallback with retry logic |
| MCP SSE client | `@eko-ai/eko-core/src/mcp/sse.ts` | SSE-based MCP client |
| MCP HTTP client | `@eko-ai/eko-core/src/mcp/http.ts` | HTTP-based MCP client |
| BrowserAgent (extension) | `@eko-ai/eko-extension/src/browser.ts` | Chrome API implementation: tabs, scripting, screenshots, navigation |
| Extension example | `example/extension/src/background/index.ts` | Full Chrome Extension integration: ChatAgent, callbacks, event routing |
| Extension sidebar | `example/extension/src/sidebar/` | React sidebar UI with markdown rendering |
