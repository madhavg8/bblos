/**
 * ============================================
 * ChatInput Component
 * ============================================
 * 
 * The text input area at the bottom of the chat.
 * Supports:
 * - Typing messages with Enter to send
 * - Shift+Enter for new lines
 * - Stop generation button while AI is responding
 * - Tab selector for multi-tab context inclusion
 * - Auto-focus on mount
 */

import React, { useState, useRef, useEffect } from 'react';
import { TabSelector } from './TabSelector';

interface ChatInputProps {
  /** Whether the AI is currently generating a response */
  isLoading: boolean;
  /** Callback to send a message */
  onSend: (message: string) => void;
  /** Callback to stop the current generation */
  onStop: () => void;
  /** Selected tab IDs for context inclusion */
  selectedTabIds: number[];
  /** Set selected tab IDs */
  setSelectedTabIds: (ids: number[]) => void;
  /** Whether the tab selector dropdown is open */
  showTabSelector: boolean;
  /** Toggle tab selector dropdown */
  setShowTabSelector: (val: boolean) => void;
  /** Whether we're currently capturing the page */
  isCapturingPage: boolean;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  isLoading,
  onSend,
  onStop,
  selectedTabIds,
  setSelectedTabIds,
  showTabSelector,
  setShowTabSelector,
  isCapturingPage,
}) => {
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Auto-focus the input when the popup opens
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  /**
   * Handle sending a message.
   * Trims whitespace and sends if non-empty.
   */
  const handleSend = () => {
    if (input.trim() && !isLoading) {
      onSend(input);
      setInput('');
    }
  };

  /**
   * Handle keyboard shortcuts:
   * - Enter: send message
   * - Shift+Enter: new line (default textarea behavior)
   */
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex-shrink-0 border-t border-gray-700 bg-chat-bg">
      {/* Selected tabs indicator bar */}
      {selectedTabIds.length > 0 && (
        <div className="flex items-center justify-between px-3 py-1.5 bg-blue-900/30 border-b border-blue-800/50">
          <span className="text-xs text-blue-300">
            📄 {selectedTabIds.length} tab{selectedTabIds.length > 1 ? 's' : ''} selected — context will be included with your next message
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowTabSelector(true)}
              className="text-xs text-blue-400 hover:text-blue-200"
            >
              Edit
            </button>
            <button
              onClick={() => setSelectedTabIds([])}
              className="text-xs text-blue-400 hover:text-blue-200"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Capturing page indicator */}
      {isCapturingPage && (
        <div className="px-3 py-1.5 bg-yellow-900/30 border-b border-yellow-800/50">
          <span className="text-xs text-yellow-300 animate-pulse">
            ⏳ Capturing tab content...
          </span>
        </div>
      )}

      <div className="relative flex items-end gap-2 p-3">
        {/* Tab Selector dropdown (positioned above the input) */}
        {showTabSelector && (
          <div className="absolute bottom-full left-0 right-0 mb-2 px-3">
            <TabSelector
              selectedTabIds={selectedTabIds}
              onSelectionChange={setSelectedTabIds}
              onClose={() => setShowTabSelector(false)}
            />
          </div>
        )}


        {/* Tab selector toggle button */}
        <button
          onClick={() => setShowTabSelector(!showTabSelector)}
          disabled={isLoading}
          className={`shrink-0 rounded-lg px-2 py-2 text-sm transition-colors ${
            selectedTabIds.length > 0
              ? 'bg-blue-600 text-white hover:bg-blue-700'
              : showTabSelector
              ? 'bg-blue-900/50 text-blue-300 border border-blue-600'
              : 'bg-chat-surface text-gray-400 hover:text-gray-200 hover:bg-chat-primary border border-gray-600'
          } disabled:opacity-40 disabled:cursor-not-allowed`}
          title="Select tabs to include as context"
        >
          {selectedTabIds.length > 0 ? `📄${selectedTabIds.length}` : '📄'}
        </button>

        {/* Text input area */}
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a message..."
          rows={1}
          className="flex-1 resize-none rounded-lg bg-chat-surface border border-gray-600 
                     px-3 py-2 text-sm text-gray-100 placeholder-gray-500
                     focus:outline-none focus:border-chat-accent focus:ring-1 focus:ring-chat-accent
                     max-h-24 overflow-y-auto"
          disabled={isLoading}
        />

        {/* 
          Action button:
          - While loading: shows "Stop" button to cancel generation
          - While idle: shows "Send" button
        */}
        {isLoading ? (
          <button
            onClick={onStop}
            className="rounded-lg bg-chat-accent px-3 py-2 text-sm font-medium text-white
                       hover:bg-red-600 transition-colors shrink-0"
            title="Stop generation"
          >
            ■ Stop
          </button>
        ) : (
          <button
            onClick={handleSend}
            disabled={!input.trim()}
            className="rounded-lg bg-chat-primary px-3 py-2 text-sm font-medium text-white
                       hover:bg-blue-700 transition-colors disabled:opacity-40 
                       disabled:cursor-not-allowed shrink-0"
            title="Send message (Enter)"
          >
            Send
          </button>
        )}
      </div>
    </div>
  );
};
