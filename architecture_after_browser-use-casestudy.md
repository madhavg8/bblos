Deep Architecture Analysis: Browser Use Internals → Revised Plan for Your Extension
I've crawled through the Browser Use repo's core modules (agent/service.py, agent/views.py, dom/, controller/, tools/). Here's what I found and how it changes our approach.

🔬 Key Architectural Insights from Browser Use
1. AgentOutput is Structured, Not Just Text
Browser Use doesn't just get text back from the LLM. The LLM returns a structured Pydantic model with these fields:


class AgentOutput:
    current_state:
        thinking: str          # Internal reasoning
        evaluation_previous_goal: str  # "Success" / "Failure" — self-critique
        memory: str            # Running memory across steps
        next_goal: str         # What to do next
    action: list[ActionModel]  # The actual tool calls to execute
Our flaw: Our plan had the LLM return either text OR tool_calls. Browser Use's approach is better — the LLM always returns structured state (thinking + evaluation + memory + next_goal + actions). This gives:

Self-critique: The LLM evaluates its own previous step (success/failure)
Persistent memory: A running memory string that carries across steps
Planning: next_goal provides explicit step-by-step planning
Multiple actions per step: Up to 5 actions in a single LLM call
2. Loop Detection is Critical
Browser Use has a sophisticated ActionLoopDetector that:

Hashes each action (normalized) and tracks a rolling window of 20 recent actions
Detects when the same action repeats (e.g., clicking the same button 5 times)
Tracks page stagnation — if the page fingerprint (URL + element count + DOM hash) doesn't change after actions, the agent is stuck
Generates nudge messages to the LLM: "You seem to be in a loop. Try a different approach."
Our flaw: We had no loop detection. An agent could click the same button forever.

3. Message Compaction (Context Window Management)
Browser Use has a MessageCompactionSettings system:

After N steps (default 25), or when the conversation exceeds a token threshold (~10k tokens)
It uses a compaction LLM to summarize older history into a compact memory block
Keeps the last 6 items in full detail, compresses the rest
Our flaw: We were just appending to the messages array indefinitely. With long agent runs, this would blow up the context window.

4. Judge System (Output Validation)
Browser Use has a judge system:

After the agent completes, a separate LLM call validates the output
Checks if the result actually answers the original task
Can trigger a re-run if the output is wrong
Our flaw: No output validation. The agent could return garbage and we'd display it.

5. DOM Representation is Not Raw HTML
Browser Use doesn't send raw HTML to the LLM. It uses:

enhanced_snapshot: A structured representation of the DOM with indexed elements
Each interactive element gets an index number (like [0] button "Submit")
The LLM references elements by index: click(index=5) instead of CSS selectors
This is far more reliable than CSS selectors (which break on dynamic pages)
Our flaw: We were using CSS selectors. Index-based element references are much more robust.

6. Planning System
Browser Use has an explicit planning layer:

enable_planning: bool = True — the LLM generates a plan with PlanItem objects
planning_replan_on_stall: int = 3 — after 3 consecutive failures, nudge the LLM to replan
planning_exploration_limit: int = 5 — if 5 steps pass without a plan, nudge
Our flaw: We had no explicit planning. The agent would just react step-by-step without a high-level plan.

🔧 Flaws in Our Previous Architecture & Fixes
Flaw	Our Previous Plan	Fix (from Browser Use)
LLM output format	Text OR tool_calls	Always structured: thinking + evaluation + memory + next_goal + actions
No loop detection	None	ActionLoopDetector with rolling hash window + page stagnation tracking
No context compaction	Append messages forever	Compact older messages after N steps or token threshold
No output validation	Trust LLM output	Judge system validates final output
CSS selectors for elements	click(selector=".btn")	Index-based: click(index=5) with annotated DOM snapshot
No planning	Reactive only	Explicit plan with replan-on-stall
No self-critique	None	evaluation_previous_goal field for self-evaluation
No persistent memory	None	Running memory string across steps
Single action per step	One tool call at a time	Up to 5 actions per step (e.g., fill 3 fields + click submit)
🏗️ Revised Architecture
Core Agent Loop (TypeScript, in Service Worker)

┌─────────────────────────────────────────────────┐
│                  Agent Loop                      │
│                                                  │
│  1. Get DOM Snapshot (indexed elements)          │
│  2. Build Prompt:                                │
│     - System prompt (with tool definitions)      │
│     - Conversation history (compacted)           │
│     - Current DOM state (indexed)                │
│     - Screenshot (if vision enabled)             │
│     - Loop detection nudge (if stuck)            │
│  3. Call LLM → Get AgentOutput:                 │
│     - thinking: string                           │
│     - evaluation_previous_goal: string            │
│     - memory: string                             │
│     - next_goal: string                          │
│     - actions: AgentAction[] (up to 5)           │
│  4. Execute each action:                         │
│     - Route to tool executor                     │
│     - If sensitive action → pause for approval    │
│     - Record action hash (loop detection)        │
│     - Record page fingerprint (stagnation)        │
│  5. Collect action results                       │
│  6. Check loop detection → generate nudge if stuck│
│  7. Compact messages if needed                    │
│  8. Loop back to step 1                          │
│                                                  │
│  Exit conditions:                                │
│  - LLM returns done=true                        │
│  - Max iterations reached                        │
│  - Max failures reached                          │
│  - User stops agent                              │
│                                                  │
│  Post-completion:                                │
│  - Judge validates output                        │
│  - Return final result to UI                     │
└─────────────────────────────────────────────────┘
New Type Definitions

// What the LLM returns each step
interface AgentOutput {
  current_state: {
    thinking: string;                    // Internal reasoning
    evaluation_previous_goal: string;     // Self-critique: "Success - found the button"
    memory: string;                      // Running memory across steps
    next_goal: string;                   // "Click the submit button"
  };
  action: AgentAction[];                 // Up to 5 actions per step
  done: boolean;                         // Is the task complete?
}

// A single action (tool call)
interface AgentAction {
  name: string;                          // e.g., "click", "input", "navigate"
  params: Record<string, any>;           // e.g., { index: 5 } or { text: "hello" }
}

// DOM snapshot with indexed elements
interface DOMSnapshot {
  url: string;
  title: string;
  element_tree: string;                 // e.g., "[0] link 'Home'\n[1] input 'Search'\n[2] button 'Submit'"
  screenshot?: string;                   // Base64, if vision enabled
}

// Action result fed back to LLM
interface ActionResult {
  success: boolean;
  output: string;                        // What happened
  error?: string;                        // If failed
}

// Loop detection
interface ActionLoopDetector {
  recentActionHashes: string[];          // Rolling window of 20
  recentPageFingerprints: PageFingerprint[];
  maxRepetitionCount: number;
  consecutiveStagnantPages: number;
}
DOM Snapshot Format (Content Script)
Instead of our current markdown-like output, switch to indexed element tree:


[0] link "Home" → /
[1] link "Products" → /products
[2] input "Search" [type=search, placeholder="Search..."]
[3] button "Search"
[4] heading "Welcome to our store"
[5] text "Find the best products at great prices"
[6] input "Email" [type=email, placeholder="Enter email"]
[7] input "Password" [type=password]
[8] button "Sign In"
The LLM then says: input(index=6, text="user@example.com") — much more reliable than CSS selectors.

📋 Revised Implementation Plan
Phase 1: Core Agent Infrastructure (2 weeks)
Step	What	New Files
1.1	Define AgentOutput, AgentAction, DOMSnapshot types	src/agent/types.ts
1.2	Build AgentLoop class with structured LLM output parsing	src/agent/loop.ts
1.3	Build ActionLoopDetector (hash tracking + page stagnation)	src/agent/loop-detector.ts
1.4	Build MessageCompactor (summarize old messages)	src/agent/compactor.ts
1.5	Build DOMSnapshot content script (indexed element tree)	src/content/dom-snapshot.ts
1.6	Build ToolExecutor (dispatch actions to Chrome APIs)	src/agent/tools/executor.ts
1.7	Implement 6 core tools: read_page, click, input, navigate, scroll, screenshot	src/agent/tools/browser/
1.8	Build system prompts (with tool definitions + examples)	src/agent/prompts.ts
1.9	Integrate agent loop into service worker	Update service-worker.ts
1.10	Update UI: show thinking, evaluation, memory, actions in chat	Update ChatMessage.tsx
Phase 2: Human-in-the-Loop + Visual Feedback (1 week)
Step	What	New Files
2.1	Element highlighting content script	src/content/dom-highlight.ts
2.2	Confirmation dialog for sensitive actions	src/popup/components/ActionConfirmation.tsx
2.3	Pause/Resume/Stop controls	src/popup/components/AgentControls.tsx
2.4	Agent step display (thinking → action → result)	src/popup/components/AgentStep.tsx
Phase 3: Judge + Planning + Advanced Features (1 week)
Step	What	New Files
3.1	Judge system (validate output with separate LLM call)	src/agent/judge.ts
3.2	Planning system (generate + track plan, replan on stall)	src/agent/planner.ts
3.3	Shadow workspace (background tabs)	src/agent/tools/browser/shadow-workspace.ts
3.4	Agent dashboard with Zustand	src/store/agent-store.ts, src/popup/components/AgentDashboard.tsx
Phase 4: Remote Tools + MCP (2 weeks)
Step	What	New Files
4.1	Web search (Tavily)	src/agent/tools/remote/search.ts
4.2	URL fetch + Readability	src/agent/tools/remote/fetch-url.ts
4.3	Code execution (Judge0)	src/agent/tools/remote/run-code.ts
4.4	MCP client bridge	src/agent/mcp/bridge.ts
4.5	Node.js companion for MCP + Playwright	companion/ directory
🤔 Should We Use LangGraph?
LangGraph is LangChain's framework for building stateful, multi-actor applications with LLMs. It provides:

State graphs: Define agent states and transitions
Persistence: Checkpoint state to resume later
Human-in-the-loop: Built-in approval nodes
Multi-agent: Multiple agents with shared state
Pros of LangGraph for our use case:
✅ Built-in state machine (matches our agent loop) ✅ Built-in persistence (saves agent state) ✅ Built-in human-in-the-loop (approval nodes) ✅ Built-in message compaction ✅ TypeScript SDK available (@langchain/langgraph)

Cons:
❌ Heavy dependency (~2MB, pulls in LangChain) ❌ Designed for Node.js, not Chrome extensions (needs companion process) ❌ Overkill for our Phase 1 — we'd be fighting the framework instead of building ❌ Our agent loop is simple enough to build custom ❌ Adds complexity: companion process, WebSocket bridge, etc.

My Recommendation: Build custom for Phase 1-3, consider LangGraph for Phase 4+
The agent loop we need is fundamentally:


while not done:
    get_state → call_llm → parse_output → execute_actions → observe_results
This is ~200 lines of TypeScript. LangGraph would add 5x the complexity for Phase 1. But when we get to multi-agent orchestration (Phase 7), LangGraph's state graph model becomes valuable.

For now: Build a clean custom AgentLoop class that follows the Browser Use patterns (structured output, loop detection, compaction, judge). This gives us full control and zero dependencies.

Summary of Key Changes from Previous Plan
LLM output is always structured (thinking + evaluation + memory + next_goal + actions), not just text or tool_calls
Index-based element references instead of CSS selectors
Loop detection with action hashing + page stagnation tracking
Message compaction to manage context window
Judge system for output validation
Planning system with replan-on-stall
Multiple actions per step (up to 5)
Self-critique (evaluation_previous_goal)
Persistent memory across steps
No LangGraph for now — build custom, add later if needed