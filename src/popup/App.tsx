/**
 * ============================================
 * App Component - Main Chat Application
 * ============================================
 * 
 * This is the root component of the popup. It manages the top-level
 * view state (chat vs settings) and composes all the sub-components:
 * 
 * - Header: Model selector, settings button, clear chat button
 * - Chat area: Message list + streaming response
 * - Input area: Text input + send/stop buttons
 * - Settings panel: Model configuration (shown when toggled)
 */

import { useState, useEffect, useRef } from 'react';
import { useChat } from './hooks/useChat';
import { ChatMessage } from './components/ChatMessage';
import { ChatInput } from './components/ChatInput';
import { ModelSelector } from './components/ModelSelector';
import { SettingsPanel } from './components/SettingsPanel';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export default function App() {
  // ---- State ----
  const [showSettings, setShowSettings] = useState(false);

  // Chat hook - handles all chat logic and service worker communication
  const {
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
    isCapturingPage,
  } = useChat();

  // Ref for auto-scrolling the chat area to the bottom
  const chatEndRef = useRef<HTMLDivElement>(null);

  /**
   * Auto-scroll to the bottom whenever:
   * - New messages are added
   * - Streaming text is updated (new tokens arrive)
   */
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  // If settings panel is shown, render it instead of the chat
  if (showSettings) {
    return (
      <div className="h-full w-full">
        <SettingsPanel onClose={() => setShowSettings(false)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full bg-chat-bg overflow-hidden">
      {/* ---- Header Bar (fixed at top) ---- */}
      <div className="flex-shrink-0 flex items-center justify-between p-2 border-b border-gray-700 bg-chat-surface">
        {/* Model selector dropdown (left side) */}
        <ModelSelector onOpenSettings={() => setShowSettings(true)} />

        {/* Action buttons (right side) */}
        <div className="flex items-center gap-1">
          {/* Clear chat button */}
          <button
            onClick={clearChat}
            className="text-xs px-2 py-1 rounded text-gray-400 hover:text-gray-200 
                       hover:bg-gray-700 transition-colors"
            title="Clear chat history"
          >
            🗑️
          </button>
          {/* Settings button */}
          <button
            onClick={() => setShowSettings(true)}
            className="text-xs px-2 py-1 rounded text-gray-400 hover:text-gray-200 
                       hover:bg-gray-700 transition-colors"
            title="Open settings"
          >
            ⚙️
          </button>
        </div>
      </div>

      {/* ---- Chat Messages Area (scrollable) ---- */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 scrollbar-thin">
        {/* Empty state - shown when there are no messages yet */}
        {messages.length === 0 && !streamingText && (
          <div className="flex flex-col items-center justify-center h-full text-gray-500">
            <p className="text-2xl mb-2">🤖</p>
            <p className="text-sm">Start a conversation with your AI model</p>
            <p className="text-xs mt-1 text-gray-600">
              Configure a model in ⚙️ Settings if you haven't already
            </p>
          </div>
        )}

        {/* Render all messages from the conversation history */}
        {messages.map((msg, index) => (
          <ChatMessage key={`${msg.timestamp}-${index}`} message={msg} />
        ))}

        {/* 
          Streaming response bubble - shown while the AI is generating.
          This renders the partial response as it streams in,
          giving the user real-time feedback.
        */}
        {streamingText && (
          <div className="flex justify-start mb-3">
            <div className="max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed bg-chat-ai text-gray-100 rounded-bl-none">
              <div className="prose prose-invert prose-sm max-w-none">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {streamingText}
                </ReactMarkdown>
              </div>
              {/* Blinking cursor to indicate generation in progress */}
              <span className="inline-block w-2 h-4 bg-chat-accent animate-pulse ml-0.5" />
            </div>
          </div>
        )}

        {/* Error message display */}
        {error && (
          <div className="mb-3 p-2 rounded-lg bg-red-900/30 border border-red-800 text-red-300 text-sm">
            ⚠️ {error}
          </div>
        )}

        {isLoading && !streamingText && (
          <div className="flex justify-start mb-3">
            <div className="bg-chat-ai rounded-lg px-3 py-2 text-sm text-gray-400 rounded-bl-none">
              <span className="animate-pulse">Thinking...</span>
            </div>
          </div>
        )}

        {/* Invisible element to scroll to (keeps chat at the bottom) */}
        <div ref={chatEndRef} />
      </div>

      <ChatInput
        isLoading={isLoading}
        onSend={sendMessage}
        onStop={stopGeneration}
        selectedTabIds={selectedTabIds}
        setSelectedTabIds={setSelectedTabIds}
        showTabSelector={showTabSelector}
        setShowTabSelector={setShowTabSelector}
        isCapturingPage={isCapturingPage}
      />
    </div>
  );
}
