/**
 * ============================================
 * TabSelector Component
 * ============================================
 * 
 * Displays a list of open browser tabs, allowing users
 * to select specific tabs to include as context in their chat.
 * 
 * Replaces the single "Include Page" toggle with a multi-tab
 * picker UI, inspired by NativeMindExtension's AttachmentSelector.
 * 
 * Uses chrome.tabs API to query all open tabs.
 */

import React, { useState, useEffect } from 'react';

/** Info about a single browser tab */
export interface TabInfo {
  id: number;
  title: string;
  url: string;
  faviconUrl: string;
}

interface TabSelectorProps {
  /** Currently selected tab IDs */
  selectedTabIds: number[];
  /** Callback when selection changes */
  onSelectionChange: (tabIds: number[]) => void;
  /** Callback to close the tab selector */
  onClose: () => void;
}

/**
 * Fetch all valid (http/https) open tabs using chrome.tabs API.
 * Runs in the popup context which has access to chrome.tabs.
 */
async function fetchOpenTabs(): Promise<TabInfo[]> {
  try {
    const tabs = await chrome.tabs.query({});
    return tabs
      .filter(tab => {
        const url = tab.url || '';
        return (
          tab.id !== undefined &&
          (url.startsWith('http://') || url.startsWith('https://')) &&
          !url.startsWith('chrome://') &&
          !url.startsWith('chrome-extension://')
        );
      })
      .map(tab => ({
        id: tab.id!,
        title: tab.title || 'Untitled',
        url: tab.url || '',
        faviconUrl: tab.favIconUrl || '',
      }));
  } catch (err) {
    console.error('Failed to fetch tabs:', err);
    return [];
  }
}

export const TabSelector: React.FC<TabSelectorProps> = ({
  selectedTabIds,
  onSelectionChange,
  onClose,
}) => {
  const [tabs, setTabs] = useState<TabInfo[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchOpenTabs().then(tabs => {
      setTabs(tabs);
      setLoading(false);
    });
  }, []);

  const toggleTab = (tabId: number) => {
    if (selectedTabIds.includes(tabId)) {
      onSelectionChange(selectedTabIds.filter(id => id !== tabId));
    } else {
      onSelectionChange([...selectedTabIds, tabId]);
    }
  };

  const selectAll = () => {
    onSelectionChange(tabs.map(t => t.id));
  };

  const selectNone = () => {
    onSelectionChange([]);
  };

  /** Get a short domain from a URL for display */
  const getDomain = (url: string): string => {
    try {
      return new URL(url).hostname;
    } catch {
      return url;
    }
  };

  return (
    <div className="absolute bottom-full left-0 right-0 mb-2 bg-chat-surface border border-gray-600 
                    rounded-lg shadow-xl max-h-64 overflow-hidden flex flex-col z-20">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-700 shrink-0">
        <span className="text-xs font-medium text-gray-300">
          📄 Select Tabs for Context ({selectedTabIds.length} selected)
        </span>
        <div className="flex items-center gap-2">
          <button
            onClick={selectAll}
            className="text-xs text-blue-400 hover:text-blue-300"
          >
            All
          </button>
          <span className="text-xs text-gray-600">|</span>
          <button
            onClick={selectNone}
            className="text-xs text-blue-400 hover:text-blue-300"
          >
            None
          </button>
          <span className="text-xs text-gray-600">|</span>
          <button
            onClick={onClose}
            className="text-xs text-gray-400 hover:text-gray-200"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Tab list */}
      <div className="overflow-y-auto flex-1">
        {loading ? (
          <div className="px-3 py-4 text-center text-xs text-gray-500 animate-pulse">
            Loading tabs...
          </div>
        ) : tabs.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-gray-500">
            No open tabs found
          </div>
        ) : (
          tabs.map(tab => {
            const isSelected = selectedTabIds.includes(tab.id);
            return (
              <button
                key={tab.id}
                onClick={() => toggleTab(tab.id)}
                className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors
                  ${isSelected 
                    ? 'bg-blue-900/30 border-l-2 border-blue-400' 
                    : 'hover:bg-gray-700/50 border-l-2 border-transparent'}`}
              >
                {/* Checkbox indicator */}
                <span className={`shrink-0 w-4 h-4 rounded border flex items-center justify-center text-xs
                  ${isSelected 
                    ? 'bg-blue-600 border-blue-500 text-white' 
                    : 'border-gray-500'}`}>
                  {isSelected && '✓'}
                </span>

                {/* Favicon */}
                {tab.faviconUrl ? (
                  <img
                    src={tab.faviconUrl}
                    alt=""
                    className="w-4 h-4 shrink-0"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = 'none';
                    }}
                  />
                ) : (
                  <span className="w-4 h-4 shrink-0 text-center text-xs text-gray-500">🌐</span>
                )}

                {/* Title and URL */}
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-gray-200 truncate">{tab.title}</div>
                  <div className="text-xs text-gray-500 truncate">{getDomain(tab.url)}</div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Footer with confirm button */}
      {selectedTabIds.length > 0 && (
        <div className="px-3 py-2 border-t border-gray-700 shrink-0">
          <button
            onClick={onClose}
            className="w-full text-xs py-1.5 rounded bg-chat-primary text-gray-200 
                       hover:bg-blue-700 transition-colors font-medium"
          >
            ✓ Confirm {selectedTabIds.length} tab{selectedTabIds.length > 1 ? 's' : ''} selected
          </button>
        </div>
      )}
    </div>
  );
};
