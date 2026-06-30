/**
 * ============================================
 * useChat Hook - Core Chat Logic for the Popup
 * ============================================
 * 
 * This custom React hook manages all chat state and communication
 * with the service worker. It handles:
 * 
 * - Loading conversation history on mount
 * - Sending messages to the service worker
 * - Receiving streaming response chunks
 * - Tracking loading/error states
 * - Stopping generation mid-stream
 * - Clearing conversation history
 * - Capturing page context from selected tabs (multi-tab support)
 * 
 * Communication flow:
 * Popup (this hook) → chrome.runtime.sendMessage → Service Worker → API
 * Service Worker → chrome.runtime.sendMessage → Popup (onMessage listener)
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { ChatMessage, WorkerToPopupMessage, PageContext } from '../../services/types';

/**
 * Return type of the useChat hook.
 * Provides everything the chat UI needs to function.
 */
interface UseChatReturn {
  /** All messages in the conversation (user + assistant) */
  messages: ChatMessage[];
  /** Current streaming response text (updates in real-time as chunks arrive) */
  streamingText: string;
  /** Whether the AI is currently generating a response */
  isLoading: boolean;
  /** Error message if something went wrong (null if no error) */
  error: string | null;
  /** Send a new user message */
  sendMessage: (content: string) => void;
  /** Stop the current generation */
  stopGeneration: () => void;
  /** Clear all conversation history */
  clearChat: () => void;
  /** Selected tab IDs for context inclusion */
  selectedTabIds: number[];
  /** Set selected tab IDs */
  setSelectedTabIds: (ids: number[]) => void;
  /** Whether the tab selector dropdown is open */
  showTabSelector: boolean;
  /** Toggle tab selector dropdown */
  setShowTabSelector: (val: boolean) => void;
  /** Captured page context (null if not captured yet) */
  pageContext: PageContext | null;
  /** Whether we're currently capturing the page */
  isCapturingPage: boolean;
}

export function useChat(): UseChatReturn {
  // ---- State ----
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streamingText, setStreamingText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedTabIds, setSelectedTabIds] = useState<number[]>([]);
  const [showTabSelector, setShowTabSelector] = useState(false);
  const [pageContext, setPageContext] = useState<PageContext | null>(null);
  const [isCapturingPage, setIsCapturingPage] = useState(false);



  // Ref to track if we're currently streaming, to avoid stale closure issues
  const isStreamingRef = useRef(false);

  /**
   * Listen for messages from the service worker.
   * These are the streaming chunks and status updates.
   * We set up this listener once on mount and clean up on unmount.
   */
  useEffect(() => {
    const listener = (message: WorkerToPopupMessage) => {
      switch (message.type) {
        case 'CHUNK':
          if (isStreamingRef.current) {
            setStreamingText((prev) => prev + message.content);
          }
          break;

        case 'COMPLETE':
          setIsLoading(false);
          isStreamingRef.current = false;
          setStreamingText('');
          setMessages((prev) => [
            ...prev,
            {
              role: 'assistant',
              content: message.fullContent,
              timestamp: Date.now(),
            },
          ]);
          break;

        case 'ERROR':
          setIsLoading(false);
          isStreamingRef.current = false;
          setStreamingText('');
          setError(message.error);
          break;

        case 'HISTORY':
          setMessages(message.messages);
          break;

      }
    };

    chrome.runtime.onMessage.addListener(listener);
    chrome.runtime.sendMessage({ type: 'GET_HISTORY' });

    return () => {
      chrome.runtime.onMessage.removeListener(listener);
    };
  }, []);

  /**
   * Capture DOM content from a single tab by injecting the content script.
   */
  const captureTabContent = async (tabId: number): Promise<PageContext | null> => {
    try {
      // Execute the content script in the tab
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['src/content/dom-capture.js'],
       });

      // Send message to content script to get DOM capture result
      const domResult = await chrome.tabs.sendMessage(tabId, { type: 'CAPTURE_DOM' });

      if (domResult && domResult.content) {
        return {
          title: domResult.title || '',
          url: domResult.url || '',
          content: domResult.content,
          domSummary: domResult.domSummary || {
            totalHeadings: 0, totalLinks: 0, totalImages: 0,
            totalForms: 0, totalButtons: 0, totalIframes: 0,
            shadowHostCount: 0, bodyLength: 0, textLength: 0,
          },
        };
      }
      return null;
    } catch (err) {
      console.warn(`Failed to capture tab ${tabId}:`, err);
      return null;
    }
  };

  /**
   * Capture DOM content from multiple selected tabs.
   * Combines all tab contexts into a single string.
   */
  const captureTabsContext = useCallback(async (tabIds: number[]): Promise<string | null> => {
    if (tabIds.length === 0) return null;

    setIsCapturingPage(true);
    try {
      const results = await Promise.all(tabIds.map(id => captureTabContent(id)));
      const validResults = results.filter((r): r is PageContext => r !== null);

      if (validResults.length === 0) {
        setError('Failed to capture content from selected tabs.');
        return null;
      }

      // Combine all tab contexts
      const combinedContext = validResults.map(ctx => 
        `[Page: ${ctx.title} (${ctx.url})]\n${ctx.content}`
      ).join('\n\n---\n\n');

      // Store the last captured context for reference
      setPageContext(validResults[validResults.length - 1]);

      return combinedContext;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to capture tabs';
      setError(`Page capture failed: ${msg}`);
      return null;
    } finally {
      setIsCapturingPage(false);
    }
  }, []);

  /**
   * Send a user message to the service worker.
   * If tabs are selected, captures their DOM content first
   * and prepends it as context to the message.
   */
  const sendMessage = useCallback(async (content: string) => {
    if (!content.trim()) return;

    setError(null);

    let finalMessage = content.trim();

    // If tabs are selected, capture their content and prepend as context
    if (selectedTabIds.length > 0) {
      const ctx = await captureTabsContext(selectedTabIds);
      if (ctx) {
        finalMessage = `[Page Context from ${selectedTabIds.length} tab(s)]\n${ctx}\n\n[User message]\n${content.trim()}`;
      }
      // Clear selection after use (one-time inclusion)
      setSelectedTabIds([]);
    }

    setIsLoading(true);
    isStreamingRef.current = true;
    setStreamingText('');

    const userMsg: ChatMessage = {
      role: 'user',
      content: content.trim(),
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);

    chrome.runtime.sendMessage({
      type: 'SEND_CHAT',
      message: finalMessage,
    });
  }, [selectedTabIds, captureTabsContext]);

  /**
   * Stop the current generation.
   */
  const stopGeneration = useCallback(() => {
    chrome.runtime.sendMessage({ type: 'STOP_GENERATION' });
    setIsLoading(false);
    isStreamingRef.current = false;

    if (streamingText) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: streamingText + ' (stopped)',
          timestamp: Date.now(),
        },
      ]);
      setStreamingText('');
    }
  }, [streamingText]);

  /**
   * Clear all conversation history.
   */
  const clearChat = useCallback(() => {
    setMessages([]);
    setStreamingText('');
    setError(null);
    setPageContext(null);
    setSelectedTabIds([]);
    chrome.runtime.sendMessage({ type: 'CLEAR_HISTORY' });
  }, []);

  return {
    messages,
    streamingText,
    isLoading,
    error,
    sendMessage,
    stopGeneration,
    clearChat,
    selectedTabIds,
    setSelectedTabIds,
    showTabSelector,
    setShowTabSelector,
    pageContext,
    isCapturingPage,
  };
}
