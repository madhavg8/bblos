/**
 * ============================================
 * Shared Type Definitions for the AI Chat Extension
 * ============================================
 * 
 * These types define the shape of data used throughout the extension:
 * - Messages in the conversation
 * - Model provider configurations
 * - Communication between popup and service worker
 */

// ---- Message Types ----

/** Role of a chat message sender - follows the OpenAI message format */
export type MessageRole = 'system' | 'user' | 'assistant';

/**
 * A single chat message in the conversation history.
 * This format is compatible with both OpenAI and Ollama chat APIs.
 */
export interface ChatMessage {
  role: MessageRole;
  content: string;
  /** Timestamp for display purposes (not sent to API) */
  timestamp: number;
}

// ---- Model Provider Types ----

/**
 * Supported provider types.
 * - 'openai': OpenAI API (api.openai.com) or any OpenAI-compatible endpoint
 * - 'ollama': Ollama local API (localhost:11434)
 * - 'custom': Any other OpenAI-compatible endpoint (LM Studio, vLLM, etc.)
 * - 'agent': Samsung Agent API (Langflow-style) — uses /api/v1/run/{agent_id} endpoint
 */
export type ProviderType = 'openai' | 'ollama' | 'custom' | 'agent';

/**
 * Configuration for a single model endpoint.
 * Users add these through the Settings panel to "bring their own model".
 */
export interface ModelConfig {
  /** Unique identifier for this model configuration */
  id: string;
  /** Display name shown in the model selector dropdown */
  name: string;
  /** Which provider type this is - determines the API format */
  provider: ProviderType;
  /** Base URL of the API endpoint (e.g., "http://localhost:11434" for Ollama) */
  baseUrl: string;
  /** The model identifier (e.g., "gpt-3.5-turbo", "llama3") */
  model: string;
  /** API key (required for OpenAI, optional for Ollama/local models) */
  apiKey?: string;
  /** Whether this model is currently selected for chatting */
  isActive?: boolean;
  /**
   * Context window size in tokens (Ollama only — sent as `num_ctx`).**/
  contextSize?: number;
}

// ---- Agent Types (removed) ----

// ---- Service Worker Communication Types ----

/**
 * Messages sent FROM the popup TO the service worker.
 * These use chrome.runtime.sendMessage() to communicate.
 */
export type PopupToWorkerMessage =
  | { type: 'SEND_CHAT'; message: string }           // User sent a chat message
  | { type: 'STOP_GENERATION' }                       // User wants to stop the current generation
  | { type: 'GET_HISTORY' }                           // Request conversation history
  | { type: 'CLEAR_HISTORY' }                        // Clear all conversation history
  | { type: 'DISCOVER_OLLAMA'; baseUrl: string };     // Discover Ollama models (routed through SW to avoid CORS)

/**
 * Messages sent FROM the service worker TO the popup.
 * These are sent via chrome.runtime.sendMessage() and received in the popup.
 */
export type WorkerToPopupMessage =
  | { type: 'CHUNK'; content: string }                // A streaming chunk of the AI response
  | { type: 'COMPLETE'; fullContent: string }         // Generation is complete, full response
  | { type: 'ERROR'; error: string }                  // An error occurred
  | { type: 'HISTORY'; messages: ChatMessage[] }      // Response with conversation history
  | { type: 'OLLAMA_DISCOVERED'; models: Array<{name: string; model: string; size: number}> } // Ollama models discovered
  | { type: 'OLLAMA_DISCOVERY_ERROR'; error: string }; // Ollama discovery failed

// ---- Page Context Types ----

/**
 * Result of a DOM capture from the content script.
 * Contains structured text extracted from the active tab's page.
 */
export interface PageContext {
  /** Page title */
  title: string;
  /** Page URL */
  url: string;
  /** Structured text content with '|' separators between elements */
  content: string;
  /** DOM summary statistics */
  domSummary: {
    totalHeadings: number;
    totalLinks: number;
    totalImages: number;
    totalForms: number;
    totalButtons: number;
    totalIframes: number;
    shadowHostCount: number;
    bodyLength: number;
    textLength: number;
  };
}

// ---- Content Script Message Types ----

/**
 * Messages sent TO the content script from the popup/service worker.
 */
export type PopupToContentMessage =
  | { type: 'CAPTURE_DOM' };

/**
 * Messages sent FROM the content script back to the popup/service worker.
 */
export type ContentToPopupMessage =
  | { type: 'DOM_CAPTURED'; data: PageContext };

// ---- Storage Keys ----

/**
 * Keys used in chrome.storage.local.
 * This enum ensures we don't have typos in storage key names.
 */
export enum StorageKeys {
  /** Stores the array of ChatMessage objects (conversation history) */
  CONVERSATION_HISTORY = 'conversation_history',
  /** Stores the array of ModelConfig objects (user's added models) */
  MODEL_CONFIGS = 'model_configs',
  /** Stores the ID of the currently active model */
  ACTIVE_MODEL_ID = 'active_model_id',
}
