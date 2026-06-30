/**
 * ============================================
 * OpenAI API Adapter (with streaming support)
 * ============================================
 * 
 * This adapter handles communication with the OpenAI Chat Completions API.
 * It also works with any OpenAI-compatible endpoint 
 * 
 * Streaming format: Server-Sent Events (SSE)
 * Each chunk is prefixed with "data: " and contains a JSON object with
 * a delta containing the next token of the response.
 */

import { ChatMessage, ModelConfig } from './types';

/**
 * The shape of a single message sent to the OpenAI API.
 * We strip the timestamp since the API doesn't expect it.
 */
interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * The shape of the request body for the OpenAI Chat Completions API.
 */
interface OpenAIChatRequest {
  model: string;
  messages: OpenAIMessage[];
  stream: boolean;
}

/**
 * The shape of a streaming chunk from the OpenAI API.
 * Each chunk contains a choices array with a delta object.
 */
interface OpenAIStreamChunk {
  choices: Array<{
    delta: {
      content?: string;
    };
    finish_reason: string | null;
  }>;
}

/**
 * Convert our ChatMessage format to the OpenAI message format.
 * Strips the timestamp field since the API doesn't use it.
 */
function toOpenAIMessages(messages: ChatMessage[]): OpenAIMessage[] {
  return messages.map(({ role, content }) => ({ role, content }));
}

/**
 * Send a chat request to the OpenAI API with streaming enabled.
 * 
 * @param config - The model configuration (base URL, model name, API key)
 * @param messages - The full conversation history to send as context
 * @param onChunk - Callback fired for each streaming token received
 * @param signal - AbortController signal to cancel the request
 * @returns A promise that resolves with the full response text when done
 */
export async function streamOpenAIChat(
  config: ModelConfig,
  messages: ChatMessage[],
  onChunk: (text: string) => void,
  signal: AbortSignal
): Promise<string> {
  // Build the full API URL - handle both with and without /v1 in the base URL
  let baseUrl = config.baseUrl.replace(/\/$/, ''); // Remove trailing slash
  // Strip /v1 if user already included it, so we don't double up
  if (baseUrl.endsWith('/v1')) {
    baseUrl = baseUrl.slice(0, -3);
  }
  const url = `${baseUrl}/v1/chat/completions`;

  // Build the request body
  const body: OpenAIChatRequest = {
    model: config.model,
    messages: toOpenAIMessages(messages),
    stream: true, // Enable streaming for real-time token delivery
  };

  // Build request headers
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  // Add Authorization header if an API key is provided
  // (Required for OpenAI, optional for local/custom endpoints)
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
    throw new Error(`OpenAI API error (${response.status}): ${errorText}`);
  }

  // Process the SSE (Server-Sent Events) stream
  // The response body is a ReadableStream that we read chunk by chunk
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('No response body received from OpenAI API');
  }

  const decoder = new TextDecoder(); // Converts Uint8Array chunks to strings
  let fullContent = ''; // Accumulates the complete response
  let buffer = ''; // Buffer for incomplete SSE lines

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break; // Stream has ended

      // Decode the raw bytes to text and add to buffer
      buffer += decoder.decode(value, { stream: true });

      // SSE lines are separated by newlines
      // Each data line looks like: "data: {json}\n\n"
      const lines = buffer.split('\n');
      // Keep the last (potentially incomplete) line in the buffer
      buffer = lines.pop() || '';

      for (const line of lines) {
        // Skip empty lines and comment lines
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':')) continue;

        // SSE data lines start with "data: "
        if (trimmed.startsWith('data: ')) {
          const data = trimmed.slice(6); // Remove "data: " prefix

          // "data: [DONE]" signals the end of the stream
          if (data === '[DONE]') {
            return fullContent;
          }

          try {
            // Parse the JSON chunk
            const chunk: OpenAIStreamChunk = JSON.parse(data);
            const content = chunk.choices[0]?.delta?.content;

            if (content) {
              fullContent += content; // Accumulate the full response
              onChunk(content); // Notify the caller of the new token
            }
          } catch {
            // Skip malformed JSON chunks (can happen with partial reads)
            console.warn('Failed to parse SSE chunk:', data);
          }
        }
      }
    }
  } finally {
    // Always release the reader lock
    reader.releaseLock();
  }

  return fullContent;
}
