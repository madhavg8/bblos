/**
 * ============================================
 * ModelSelector Component
 * ============================================
 * 
 * A dropdown that shows all configured models and allows
 * the user to switch between them. Shows the currently
 * active model's name and provider type.
 * 
 * If no models are configured, shows a prompt to add one.
 */

import React, { useState, useEffect } from 'react';
import { ModelConfig } from '../../services/types';
import { getModelConfigs, getActiveModelId, setActiveModelId } from '../../storage';

interface ModelSelectorProps {
  /** Callback to open the settings panel (when no models are configured) */
  onOpenSettings: () => void;
}

export const ModelSelector: React.FC<ModelSelectorProps> = ({ onOpenSettings }) => {
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [activeModelId, setActiveModelIdState] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  /**
   * Load models and active model on mount.
   * Also refresh when the component re-renders (e.g., after settings change).
   */
  const loadModels = async () => {
    const configs = await getModelConfigs();
    setModels(configs);
    const activeId = await getActiveModelId();
    setActiveModelIdState(activeId);
  };

  useEffect(() => {
    loadModels();
  }, []);

  /**
   * Switch to a different model.
   * Updates the active model ID in storage and local state.
   */
  const selectModel = async (id: string) => {
    await setActiveModelId(id);
    setActiveModelIdState(id);
    setIsOpen(false); // Close the dropdown after selection
  };

  // Find the currently active model object for display
  const activeModel = models.find((m) => m.id === activeModelId);

  // Provider badge colors for visual distinction
  const providerColors: Record<string, string> = {
    openai: 'bg-green-700 text-green-100',
    ollama: 'bg-purple-700 text-purple-100',
    custom: 'bg-yellow-700 text-yellow-100',
    agent: 'bg-blue-700 text-blue-100',
  };

  return (
    <div className="relative">
      {/* Current model display / toggle button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 rounded-lg bg-chat-surface border border-gray-700 
                   px-3 py-1.5 text-sm text-gray-200 hover:border-gray-500 transition-colors"
      >
        {activeModel ? (
          <>
            {/* Provider type badge */}
            <span className={`text-xs px-1.5 py-0.5 rounded ${providerColors[activeModel.provider] || 'bg-gray-600'}`}>
              {activeModel.provider}
            </span>
            <span>{activeModel.name}</span>
          </>
        ) : (
          <span className="text-gray-400">No model selected</span>
        )}
        {/* Dropdown arrow */}
        <span className="text-gray-400 text-xs">{isOpen ? '▲' : '▼'}</span>
      </button>

      {/* Dropdown menu */}
      {isOpen && (
        <div className="absolute top-full left-0 mt-1 w-64 bg-chat-surface border border-gray-700 
                        rounded-lg shadow-lg z-50 overflow-hidden">
          {models.length === 0 ? (
            // No models configured - prompt to add one
            <div className="p-3 text-sm text-gray-400">
              <p className="mb-2">No models configured.</p>
              <button
                onClick={() => {
                  setIsOpen(false);
                  onOpenSettings();
                }}
                className="text-chat-accent hover:underline"
              >
                Add a model →
              </button>
            </div>
          ) : (
            // List of available models
            models.map((model) => (
              <button
                key={model.id}
                onClick={() => selectModel(model.id)}
                className={`w-full text-left px-3 py-2 text-sm hover:bg-chat-primary transition-colors
                           ${model.id === activeModelId ? 'bg-chat-primary' : ''}`}
              >
                <div className="flex items-center gap-2">
                  <span className={`text-xs px-1.5 py-0.5 rounded ${providerColors[model.provider] || 'bg-gray-600'}`}>
                    {model.provider}
                  </span>
                  <span className="text-gray-100">{model.name}</span>
                </div>
                <div className="text-xs text-gray-500 mt-0.5 ml-10">{model.model}</div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
