/**
 * ============================================
 * Service Worker (Background Script)
 * ============================================
 * 
 * The service worker is the "brain" of the extension. It runs in the
 * background and handles:
 * 
 * 1. Receiving chat requests from the popup
 * 2. Routing requests to the correct API adapter (OpenAI or Ollama)
 * 3. Streaming response chunks back to the popup in real-time
 * 4. Managing conversation history in chrome.storage
 * 5. Handling request cancellation (stop generation)
 */

import { ChatMessage, PopupToWorkerMessage, WorkerToPopupMessage } from '../services/types';
import { streamOpenAIChat } from '../services/openai';
import { streamOllamaChat } from '../services/ollama';
import {
  getConversationHistory,
  addMessageToHistory,
  clearConversationHistory,
  getActiveModel,
} from '../storage';

let currentAbortController: AbortController | null = null;

/**
 * Send a message from the service worker to the popup.
 * Uses chrome.runtime.sendMessage which broadcasts to all listeners.
 * The popup's chrome.runtime.onMessage listener will receive these.
 */
function sendToPopup(message: WorkerToPopupMessage): void {
  chrome.runtime.sendMessage(message).catch(() => {
    console.log('Could not send message to popup (it may be closed)');
  });
}

/**
 * Handle a chat request from the popup.
 * 
 * Flow:
 * 1. Get the user's message and add it to conversation history
 * 2. Get the active model configuration
 * 3. Build the messages array (full history) for the API
 * 4. Start streaming the response from the appropriate API
 * 5. Send each chunk to the popup as it arrives
 * 6. Save the complete response to history when done
 */
async function handleSendChat(userMessage: string): Promise<void> {
  try {

    const userMsg: ChatMessage = {
      role: 'user',
      content: userMessage,
      timestamp: Date.now(),
    };

    // Save the user message to conversation history
    await addMessageToHistory(userMsg);

    // Get the active model configuration
    const modelConfig = await getActiveModel();
    if (!modelConfig) {
      sendToPopup({ type: 'ERROR', error: 'No model configured. Please add a model in Settings.' });
      return;
    }

    // Get the full conversation history to send as context
    // This is how the model "remembers" previous messages
    const history = await getConversationHistory();

    // Create a new AbortController for this request
    // This allows the user to cancel generation
    currentAbortController = new AbortController();

    // Callback for each streaming chunk - forwards to popup
    const onChunk = (text: string) => {
      sendToPopup({ type: 'CHUNK', content: text });
    };

    // Route to the correct API adapter based on provider type
    let fullContent: string;

    switch (modelConfig.provider) {
      case 'ollama':
        fullContent = await streamOllamaChat(
          modelConfig,
          history,
          onChunk,
          currentAbortController.signal
        );
        break;

      case 'openai':
      case 'custom':
        fullContent = await streamOpenAIChat(
          modelConfig,
          history,
          onChunk,
          currentAbortController.signal
        );
        break;

      default:
        sendToPopup({ type: 'ERROR', error: `Unknown provider type: ${modelConfig.provider}` });
        return;
    }

    // Save the assistant's complete response to conversation history
    const assistantMsg: ChatMessage = {
      role: 'assistant',
      content: fullContent,
      timestamp: Date.now(),
    };
    await addMessageToHistory(assistantMsg);

    // Notify the popup that generation is complete
    sendToPopup({ type: 'COMPLETE', fullContent });

  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      console.log('Generation was cancelled by the user');
      return;
    }

    // For all other errors, notify the popup
    const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
    console.error('Chat error:', errorMessage);
    sendToPopup({ type: 'ERROR', error: errorMessage });
  } finally {
    currentAbortController = null;
  }
}

/**
// Agent tasks have been moved to LangGraph orchestrator

/**
 * Aborts the ongoing fetch request, which stops the stream.
 * Also stops the agent if running.
 */
function handleStopGeneration(): void {
  if (currentAbortController) {
    currentAbortController.abort();
    currentAbortController = null;
  }
}

/**
 * Handle requests for conversation history from the popup.
 * Sends the full history back to the popup.
 */
async function handleGetHistory(): Promise<void> {
  const history = await getConversationHistory();
  sendToPopup({ type: 'HISTORY', messages: history });
}

/**
 * Handle clearing the conversation history.
 * Removes all messages from storage.
 */
async function handleClearHistory(): Promise<void> {
  await clearConversationHistory();
  sendToPopup({ type: 'HISTORY', messages: [] });
}

/**
 * Handle Ollama model discovery request from the popup.
 * Routes the fetch through the service worker to avoid CORS issues.
 * The service worker has host_permissions for <all_urls> so it bypasses CORS.
 */
async function handleDiscoverOllama(baseUrl: string): Promise<void> {
  try {
    const ollamaUrl = baseUrl.replace(/\/$/, '');
    const response = await fetch(`${ollamaUrl}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    const models: Array<{name: string; model: string; size: number}> = (data.models || []).map((m: any) => ({
      name: m.name || m.model,
      model: m.model || m.name,
      size: m.size || 0,
    }));

    sendToPopup({ type: 'OLLAMA_DISCOVERED', models });
  } catch (err: any) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    sendToPopup({ type: 'OLLAMA_DISCOVERY_ERROR', error: `Cannot connect to Ollama at ${baseUrl}. Make sure it's running. (${errorMsg})` });
  }
}

/**
 * Main message listener - receives messages from the popup
 * and routes them to the appropriate handler.
 * 
 * This is the entry point for all popup-to-service-worker communication.
 */
chrome.runtime.onMessage.addListener(
  (message: PopupToWorkerMessage, _sender, sendResponse) => {
    // Route the message to the correct handler based on its type
    switch (message.type) {
      case 'SEND_CHAT':
        handleSendChat(message.message);
        break;

      // SEND_AGENT_TASK handler removed

      case 'STOP_GENERATION':
        handleStopGeneration();
        break;

      case 'GET_HISTORY':
        handleGetHistory();
        break;

      case 'CLEAR_HISTORY':
        handleClearHistory();
        break;

      case 'DISCOVER_OLLAMA':
        handleDiscoverOllama(message.baseUrl);
        break;

      default:
        console.warn('Unknown message type:', (message as { type: string }).type);
    }

    // Call sendResponse to prevent "message channel closed" error.
    // We use chrome.runtime.sendMessage to send responses, not sendResponse,
    // but we must acknowledge receipt to avoid the channel error.
    sendResponse({ received: true });

    // Do NOT return true — we're not using sendResponse for async data
    return false;
  }
);


chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
console.log('AI Chat Extension service worker started');
