/**
 * ============================================
 * Ollama API Adapter (with streaming support)
 * ============================================
 * 
 * This adapter handles communication with the Ollama Chat API.
 * Streaming format: NDJSON (Newline Delimited JSON)
 * Each line is a complete JSON object, unlike OpenAI's SSE format.
 * 
 * Note on CORS: Ollama by default allows all origins (CORS *),
 * but we route requests through the service worker anyway to avoid
 * any potential CORS issues and to keep API keys secure.
 */

import { ChatMessage, ModelConfig } from './types';

/** Minimum allowed context size in tokens */
export const MIN_CONTEXT_SIZE = 512;

/**
 * In-memory cache for model max context lengths.
 * Key: `${baseUrl}|${modelName}` — Value: max context length in tokens.
 * A model's max context length is static, so we only need to fetch it once per model.
 */
const contextLengthCache = new Map<string, number | null>();

/**
 * Fetch the max context length for an Ollama model from /api/show.
 * Results are cached in memory — only one HTTP call per model per session.
 * Returns null if the model info can't be retrieved.
 */
export async function fetchModelContextLength(
  baseUrl: string,
  modelName: string
): Promise<number | null> {
  const cacheKey = `${baseUrl.replace(/\/$/, '')}|${modelName}`;

  // Return cached result if available
  if (contextLengthCache.has(cacheKey)) {
    return contextLengthCache.get(cacheKey)!;
  }

  try {
    const url = `${baseUrl.replace(/\/$/, '')}/api/show`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: modelName }),
      signal: AbortSignal.timeout(3000), // 3-second timeout (local call, should be fast)
    });
    if (!response.ok) {
      contextLengthCache.set(cacheKey, null);
      return null;
    }
    const data = await response.json();
    // /api/show returns model_info with "general.context_length" or "llama.context_length"
    if (data.model_info) {
      const ctx = data.model_info['general.context_length'] ?? data.model_info['llama.context_length'];
      if (typeof ctx === 'number') {
        contextLengthCache.set(cacheKey, ctx);
        console.log(`[Ollama] Cached max context for ${modelName}: ${ctx}`);
        return ctx;
      }
    }
    contextLengthCache.set(cacheKey, null);
    return null;
  } catch {
    // Cache null on failure too — don't keep retrying on every message
    contextLengthCache.set(cacheKey, null);
    return null;
  }
}

/**
 * The shape of a single message sent to the Ollama Chat API.
 * Same format as OpenAI but Ollama also doesn't use timestamps.
 */
interface OllamaMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * The shape of the request body for the Ollama Chat API.
 */
interface OllamaChatRequest {
  model: string;
  options?: {
    num_ctx?: number;
  };
  messages: OllamaMessage[];
  stream: boolean;
  /** Only included when user explicitly sets a context size */
}

/**
 * The shape of a streaming response chunk from the Ollama Chat API.
 * Each line in the NDJSON stream is one of these objects.
 */
interface OllamaStreamChunk {
  model: string;
  message: {
    role: string;
    content: string;
  };
  done: boolean; // true on the final chunk
}

/**
 * Convert our ChatMessage format to the Ollama message format.
 * Strips the timestamp field since the API doesn't use it.
 */
function toOllamaMessages(messages: ChatMessage[]): OllamaMessage[] {
  return messages.map(({ role, content }) => ({ role, content }));
}

/**
 * Send a chat request to the Ollama API with streaming enabled.
 * 
 * @param config - The model configuration (base URL, model name)
 * @param messages - The full conversation history to send as context
 * @param onChunk - Callback fired for each streaming token received
 * @param signal - AbortController signal to cancel the request
 * @returns A promise that resolves with the full response text when done
 */
export async function streamOllamaChat(
  config: ModelConfig,
  messages: ChatMessage[],
  onChunk: (text: string) => void,
  signal: AbortSignal
): Promise<string> {
  // Build the full API URL - Ollama's chat endpoint is /api/chat
  const baseUrl = config.baseUrl.replace(/\/$/, ''); // Remove trailing slash
  const url = `${baseUrl}/api/chat`;

  // Build the request body
  const body: OllamaChatRequest = {
    model: config.model,
    messages: toOllamaMessages(messages),
    stream: true, // Enable streaming for real-time token delivery
  };

  // Only send num_ctx when user explicitly sets a context size.
  // When omitted, Ollama uses the model's maximum context length by default.
  if (config.contextSize !== undefined && config.contextSize !== null) {
    let numCtx = config.contextSize;
    
    // Enforce minimum
    if (numCtx < MIN_CONTEXT_SIZE) {
      console.warn(`[Ollama] Context size ${numCtx} is below minimum (${MIN_CONTEXT_SIZE}), clamping to ${MIN_CONTEXT_SIZE}`);
      numCtx = MIN_CONTEXT_SIZE;
    }

    // Try to fetch model's max context and cap if needed
    const maxCtx = await fetchModelContextLength(config.baseUrl, config.model);
    if (maxCtx !== null && numCtx > maxCtx) {
      console.warn(`[Ollama] Context size ${numCtx} exceeds model max (${maxCtx}), capping to ${maxCtx}`);
      numCtx = maxCtx;
    }

    body.options = { num_ctx: numCtx };
    console.log(`[Ollama] Using context size: ${numCtx} tokens${maxCtx ? ` (model max: ${maxCtx})` : ' (max unknown)'}`);
  }

  // Ollama doesn't require an API key for local instances,
  // but we include it if provided (for remote Ollama instances)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (config.apiKey) {
    headers['Authorization'] = `Bearer ${config.apiKey}`;
  }

  // Make the fetch request
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal, // Allows cancellation via AbortController
  });

  // Check for HTTP errors
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Ollama API error (${response.status}): ${errorText}`);
  }

  // Process the NDJSON (Newline Delimited JSON) stream
  // Unlike OpenAI's SSE format, Ollama sends one JSON object per line
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('No response body received from Ollama API');
  }

  const decoder = new TextDecoder(); // Converts Uint8Array chunks to strings
  let fullContent = ''; // Accumulates the complete response
  let buffer = ''; // Buffer for incomplete lines

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break; // Stream has ended

      // Decode the raw bytes to text and add to buffer
      buffer += decoder.decode(value, { stream: true });

      // NDJSON: each line is a separate JSON object
      const lines = buffer.split('\n');
      // Keep the last (potentially incomplete) line in the buffer
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue; // Skip empty lines

        try {
          // Parse the JSON chunk
          const chunk: OllamaStreamChunk = JSON.parse(trimmed);
          const content = chunk.message?.content;

          if (content) {
            fullContent += content; // Accumulate the full response
            onChunk(content); // Notify the caller of the new token
          }

          // Ollama sends a final chunk with done: true
          if (chunk.done) {
            return fullContent;
          }
        } catch {
          // Skip malformed JSON lines (can happen with partial reads)
          console.warn('Failed to parse Ollama NDJSON line:', trimmed);
        }
      }
    }
  } finally {
    // Always release the reader lock
    reader.releaseLock();
  }

  return fullContent;
}
