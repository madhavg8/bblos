/**
 * ============================================
 * ChatMessage Component
 * ============================================
 * 
 * Renders a single chat message bubble.
 * User messages appear on the right (blue), assistant messages on the left (dark).
 * Assistant messages support Markdown rendering via react-markdown.
 */

import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChatMessage as ChatMessageType } from '../../services/types';

interface ChatMessageProps {
  message: ChatMessageType;
}

export const ChatMessage: React.FC<ChatMessageProps> = ({ message }) => {
  const isUser = message.role === 'user';

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-3`}>
      <div
        className={`max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed ${
          isUser
            ? 'bg-chat-user text-white rounded-br-none' // User bubble: blue, right-aligned
            : 'bg-chat-ai text-gray-100 rounded-bl-none' // AI bubble: dark, left-aligned
        }`}
      >
        {/* 
          Render message content:
          - User messages: plain text (no markdown needed)
          - AI messages: Markdown with GitHub Flavored Markdown support
            (tables, strikethrough, task lists, etc.)
        */}
        {isUser ? (
          <p className="whitespace-pre-wrap">{message.content}</p>
        ) : (
          <div className="prose prose-invert prose-sm max-w-none">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>
              {message.content}
            </ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
};
