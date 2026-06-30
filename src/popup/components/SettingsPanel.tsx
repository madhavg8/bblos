/**
 * ============================================
 * SettingsPanel Component
 * ============================================
 * 
 * The settings panel where users can add, edit, and delete
 * model configurations. This is the "Bring Your Own Model" UI.
 * 
 * Features:
 * - Add new model configurations (OpenAI, Ollama, Custom, Agent)
 * - Edit existing model configurations
 * - Delete model configurations
 * - "Use" button sets model active AND returns to chat
 * - Ollama auto-discovery: fetches locally pulled models from /api/tags
 */

import React, { useState, useEffect, useCallback } from 'react';
import { ModelConfig, ProviderType } from '../../services/types';
import { getModelConfigs, addModelConfig, removeModelConfig, updateModelConfig, setActiveModelId } from '../../storage';
import { MIN_CONTEXT_SIZE } from '../../services/ollama';

interface SettingsPanelProps {
  /** Callback to close the settings panel and return to chat */
  onClose: () => void;
}

/**
 * Default base URLs for each provider type.
 * Pre-fills the URL field when the user selects a provider.
 */
const DEFAULT_URLS: Record<ProviderType, string> = {
  openai: 'https://api.openai.com',
  ollama: 'http://localhost:11434',
  custom: '',
  agent: 'https://agent.sec.samsung.net',
};

/**
 * Default model names for each provider type.
 * Helps users who may not know the exact model identifiers.
 */
const DEFAULT_MODELS: Record<ProviderType, string> = {
  openai: 'gpt-3.5-turbo',
  ollama: 'llama3',
  custom: '',
  agent: '',
};

/** Shape of a discovered Ollama model from /api/tags */
interface DiscoveredOllamaModel {
  name: string;
  model: string;
  size: number;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ onClose }) => {
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);

  // Form state for adding/editing a model
  const [provider, setProvider] = useState<ProviderType>('openai');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState(DEFAULT_URLS.openai);
  const [model, setModel] = useState(DEFAULT_MODELS.openai);
  const [apiKey, setApiKey] = useState('');
  const [contextSize, setContextSize] = useState<string>(''); // empty = not set (use model max)

  // Ollama auto-discovery state
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredOllamaModel[]>([]);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [showModelDropdown, setShowModelDropdown] = useState(false);

  /** Load existing model configurations on mount */
  useEffect(() => {
    loadModels();
  }, []);

  const loadModels = async () => {
    const configs = await getModelConfigs();
    setModels(configs);
  };

  /** Reset the form to default values */
  const resetForm = () => {
    setProvider('openai');
    setName('');
    setBaseUrl(DEFAULT_URLS.openai);
    setModel(DEFAULT_MODELS.openai);
    setApiKey('');
    setContextSize('');
    setIsAdding(false);
    setEditingModelId(null);
    setDiscoveredModels([]);
    setDiscoveryError(null);
    setShowModelDropdown(false);
  };

  /**
   * Handle provider type change.
   * Updates the default URL and model for the selected provider.
   */
  const handleProviderChange = (newProvider: ProviderType) => {
    setProvider(newProvider);
    if (baseUrl === DEFAULT_URLS[provider] || baseUrl === '') {
      setBaseUrl(DEFAULT_URLS[newProvider]);
    }
    if (model === DEFAULT_MODELS[provider] || model === '') {
      setModel(DEFAULT_MODELS[newProvider]);
    }
    // Reset discovery state when switching providers
    setDiscoveredModels([]);
    setDiscoveryError(null);
    setShowModelDropdown(false);
  };

  /**
   * Fetch locally available Ollama models via the service worker.
   * Routes through chrome.runtime.sendMessage to avoid CORS issues —
   * the service worker has host_permissions for <all_urls> so it bypasses CORS.
   */
  const discoverOllamaModels = useCallback(async (url?: string) => {
    const ollamaUrl = (url || baseUrl).replace(/\/$/, '');
    setIsDiscovering(true);
    setDiscoveryError(null);
    setDiscoveredModels([]);

    try {
      // Send discovery request to service worker (bypasses CORS)
      await chrome.runtime.sendMessage({
        type: 'DISCOVER_OLLAMA',
        baseUrl: ollamaUrl,
      });
      // Response comes asynchronously via chrome.runtime.onMessage
      // and is handled in the useEffect listener below
    } catch (err: any) {
      setDiscoveryError(`Cannot connect to Ollama at ${ollamaUrl}. Make sure it's running.`);
      setIsDiscovering(false);
    }
  }, [baseUrl]);

  /**
   * Listen for Ollama discovery responses from the service worker.
   * This handles both OLLAMA_DISCOVERED and OLLAMA_DISCOVERY_ERROR messages.
   */
  useEffect(() => {
    const listener = (message: any) => {
      if (message.type === 'OLLAMA_DISCOVERED') {
        const models: DiscoveredOllamaModel[] = message.models || [];
        if (models.length === 0) {
          setDiscoveryError('No models found. Pull a model with: ollama pull llama3');
        } else {
          setDiscoveredModels(models);
          setShowModelDropdown(true);
        }
        setIsDiscovering(false);
      } else if (message.type === 'OLLAMA_DISCOVERY_ERROR') {
        setDiscoveryError(message.error);
        setIsDiscovering(false);
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  /**
   * Auto-discover Ollama models when base URL changes (debounced).
   */
  useEffect(() => {
    if (provider !== 'ollama' || !baseUrl) return;

    const timer = setTimeout(() => {
      discoverOllamaModels();
    }, 800); // Debounce 800ms

    return () => clearTimeout(timer);
  }, [baseUrl, provider, discoverOllamaModels]);

  /**
   * Save a new model configuration or update an existing one.
   */
  const handleSave = async () => {
    if (!name.trim() || !baseUrl.trim() || !model.trim()) {
      alert('Please fill in all required fields (Name, Base URL, Model).');
      return;
    }

    // Parse contextSize: only set if user provided a valid number
    const parsedContextSize = contextSize.trim() ? parseInt(contextSize.trim(), 10) : undefined;
    const finalContextSize = (parsedContextSize !== undefined && !isNaN(parsedContextSize) && parsedContextSize >= MIN_CONTEXT_SIZE)
      ? parsedContextSize
      : undefined;

    if (editingModelId) {
      // Update existing model
      const updatedConfig: ModelConfig = {
        id: editingModelId,
        name: name.trim(),
        provider,
        baseUrl: baseUrl.trim().replace(/\/$/, ''),
        model: model.trim(),
        apiKey: apiKey.trim() || undefined,
        contextSize: finalContextSize,
      };
      await updateModelConfig(updatedConfig);
    } else {
      // Add new model
      const newConfig: ModelConfig = {
        id: `model_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        name: name.trim(),
        provider,
        baseUrl: baseUrl.trim().replace(/\/$/, ''),
        model: model.trim(),
        apiKey: apiKey.trim() || undefined,
        contextSize: finalContextSize,
      };
      await addModelConfig(newConfig);

      // If this is the first model, auto-select it as active
      if (models.length === 0) {
        await setActiveModelId(newConfig.id);
      }
    }

    await loadModels();
    resetForm();
  };

  /**
   * Delete a model configuration.
   */
  const handleDelete = async (id: string) => {
    await removeModelConfig(id);
    await loadModels();
  };

  /**
   * Set a model as the active one for chatting AND return to chat.
   */
  const handleUse = async (id: string) => {
    await setActiveModelId(id);
    onClose(); // Return to chat view with the selected model active
  };

  /**
   * Enter edit mode for a model — populate form with existing data.
   */
  const handleEdit = (m: ModelConfig) => {
    setEditingModelId(m.id);
    setProvider(m.provider);
    setName(m.name);
    setBaseUrl(m.baseUrl);
    setModel(m.model);
    setApiKey(m.apiKey || '');
    setContextSize(m.contextSize?.toString() || '');
    setIsAdding(true); // Show the form
    setDiscoveredModels([]);
    setDiscoveryError(null);
    setShowModelDropdown(false);
  };

  /** Format model size to human-readable */
  const formatSize = (bytes: number): string => {
    if (bytes === 0) return '';
    const gb = bytes / (1024 * 1024 * 1024);
    return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  };

  // Provider badge colors
  const providerColors: Record<string, string> = {
    openai: 'bg-green-700 text-green-100',
    ollama: 'bg-purple-700 text-purple-100',
    custom: 'bg-yellow-700 text-yellow-100',
    agent: 'bg-blue-700 text-blue-100',
  };

  return (
    <div className="flex flex-col h-full bg-chat-bg">
      {/* Header */}
      <div className="flex items-center justify-between p-3 border-b border-gray-700">
        <h2 className="text-lg font-semibold text-gray-100">Settings</h2>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-200 text-xl"
          title="Back to chat"
        >
          ✕
        </button>
      </div>

      {/* Model list */}
      <div className="flex-1 overflow-y-auto p-3 scrollbar-thin">
        <h3 className="text-sm font-medium text-gray-400 mb-2">Configured Models</h3>
        
        {models.length === 0 ? (
          <p className="text-sm text-gray-500 italic">
            No models configured yet. Add one below to get started!
          </p>
        ) : (
          <div className="space-y-2 mb-4">
            {models.map((m) => (
              <div
                key={m.id}
                className="bg-chat-surface border border-gray-700 rounded-lg p-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`text-xs px-1.5 py-0.5 rounded shrink-0 ${providerColors[m.provider] || 'bg-gray-600'}`}>
                      {m.provider}
                    </span>
                    <span className="text-sm font-medium text-gray-100 truncate">{m.name}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Edit button */}
                    <button
                      onClick={() => handleEdit(m)}
                      className="text-xs px-2 py-1 rounded bg-gray-700 text-gray-300 
                                 hover:bg-gray-600 hover:text-gray-100 transition-colors"
                      title="Edit this model"
                    >
                      ✏️
                    </button>
                    {/* Use button — sets active and returns to chat */}
                    <button
                      onClick={() => handleUse(m.id)}
                      className="text-xs px-2 py-1 rounded bg-chat-primary text-gray-200 
                                 hover:bg-blue-700 transition-colors"
                      title="Use this model and return to chat"
                    >
                      Use
                    </button>
                    {/* Delete button */}
                    <button
                      onClick={() => handleDelete(m.id)}
                      className="text-xs px-2 py-1 rounded bg-red-900/50 text-red-300 
                                 hover:bg-red-800 transition-colors"
                      title="Delete this model"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
                <div className="text-xs text-gray-500 mt-1 truncate">
                  {m.baseUrl} • {m.model}{m.contextSize ? ` • ctx: ${m.contextSize.toLocaleString()}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Add/Edit model form */}
        {isAdding ? (
          <div className="bg-chat-surface border border-gray-700 rounded-lg p-3 space-y-3">
            <h3 className="text-sm font-medium text-gray-300">
              {editingModelId ? 'Edit Model' : 'Add New Model'}
            </h3>

            {/* Provider type selector */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">Provider Type</label>
              <select
                value={provider}
                onChange={(e) => handleProviderChange(e.target.value as ProviderType)}
                className="w-full bg-chat-bg border border-gray-600 rounded px-2 py-1.5 
                           text-sm text-gray-100 focus:outline-none focus:border-chat-accent"
              >
                <option value="openai">OpenAI (or compatible)</option>
                <option value="ollama">Ollama (local)</option>
                <option value="custom">Custom Endpoint</option>
                <option value="agent">Samsung Agent (Langflow)</option>
              </select>
            </div>

            {/* Display name */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">Display Name *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My GPT-4"
                className="w-full bg-chat-bg border border-gray-600 rounded px-2 py-1.5 
                           text-sm text-gray-100 placeholder-gray-500
                           focus:outline-none focus:border-chat-accent"
              />
            </div>

            {/* Base URL */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">Base URL *</label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com"
                className="w-full bg-chat-bg border border-gray-600 rounded px-2 py-1.5 
                           text-sm text-gray-100 placeholder-gray-500
                           focus:outline-none focus:border-chat-accent"
              />
              <p className="text-xs text-gray-500 mt-0.5">
                {provider === 'openai' && 'e.g., https://api.openai.com'}
                {provider === 'ollama' && 'e.g., http://localhost:11434'}
                {provider === 'custom' && 'Any OpenAI-compatible API base URL (include full path if needed)'}
                {provider === 'agent' && 'Samsung Agent API base URL (e.g., https://agent.sec.samsung.net)'}
              </p>
            </div>

            {/* Model identifier — with Ollama auto-discovery dropdown */}
            <div className="relative">
              <label className="block text-xs text-gray-400 mb-1">
                {provider === 'agent' ? 'Agent ID *' : 'Model Name *'}
              </label>

              {/* Ollama discovery status */}
              {provider === 'ollama' && (
                <div className="flex items-center gap-2 mb-1.5">
                  <button
                    onClick={() => discoverOllamaModels()}
                    disabled={isDiscovering}
                    className="text-xs px-2 py-1 rounded bg-purple-900/50 text-purple-300 
                               hover:bg-purple-800 transition-colors disabled:opacity-50
                               flex items-center gap-1"
                    title="Discover locally available Ollama models"
                  >
                    {isDiscovering ? (
                      <>⏳ Scanning...</>
                    ) : (
                      <>🔍 Discover Models</>
                    )}
                  </button>
                  {discoveredModels.length > 0 && (
                    <span className="text-xs text-green-400">
                      Found {discoveredModels.length} model(s)
                    </span>
                  )}
                </div>
              )}

              {discoveryError && provider === 'ollama' && (
                <p className="text-xs text-red-400 mb-1.5">{discoveryError}</p>
              )}

              <input
                type="text"
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  setShowModelDropdown(false);
                }}
                onFocus={() => {
                  if (discoveredModels.length > 0) setShowModelDropdown(true);
                }}
                placeholder={provider === 'agent' ? '526dc64e-60ad-4147-9e07-e3ad3a786a04' : 'gpt-3.5-turbo'}
                className="w-full bg-chat-bg border border-gray-600 rounded px-2 py-1.5 
                           text-sm text-gray-100 placeholder-gray-500
                           focus:outline-none focus:border-chat-accent"
              />

              {/* Ollama model dropdown */}
              {showModelDropdown && discoveredModels.length > 0 && (
                <div className="absolute z-10 left-0 right-0 mt-1 bg-chat-bg border border-gray-600 
                                rounded shadow-lg max-h-40 overflow-y-auto">
                  {discoveredModels.map((dm) => (
                    <button
                      key={dm.model}
                      onClick={() => {
                        setModel(dm.name);
                        // Auto-fill display name if empty
                        if (!name) setName(dm.name);
                        setShowModelDropdown(false);
                      }}
                      className="w-full text-left px-2 py-1.5 text-sm text-gray-200 
                                 hover:bg-chat-primary transition-colors flex items-center justify-between"
                    >
                      <span className="truncate">{dm.name}</span>
                      {dm.size > 0 && (
                        <span className="text-xs text-gray-500 shrink-0 ml-2">
                          {formatSize(dm.size)}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              <p className="text-xs text-gray-500 mt-0.5">
                {provider === 'openai' && 'e.g., gpt-4, gpt-3.5-turbo'}
                {provider === 'ollama' && !discoveredModels.length && 'e.g., llama3, mistral, phi3 (must be pulled in Ollama)'}
                {provider === 'ollama' && discoveredModels.length > 0 && 'Select from discovered models above or type a custom name'}
                {provider === 'custom' && 'The model identifier your API expects'}
                {provider === 'agent' && 'Paste the Agent UUID from the API URL'}
              </p>
            </div>

            {/* API Key */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                API Key {provider === 'ollama' ? '(optional)' : '*'}
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={provider === 'ollama' ? 'Usually not needed' : 'sk-...'}
                className="w-full bg-chat-bg border border-gray-600 rounded px-2 py-1.5 
                           text-sm text-gray-100 placeholder-gray-500
                           focus:outline-none focus:border-chat-accent"
              />
              <p className="text-xs text-gray-500 mt-0.5">
                Stored locally in your browser. Never sent anywhere except the API endpoint.
              </p>
            </div>

            {/* Context Size — Ollama only */}
            {provider === 'ollama' && (
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Context Size (tokens)
                </label>
                <input
                  type="number"
                  value={contextSize}
                  onChange={(e) => setContextSize(e.target.value)}
                  placeholder="Leave empty to use model max"
                  min={MIN_CONTEXT_SIZE}
                  className="w-full bg-chat-bg border border-gray-600 rounded px-2 py-1.5 
                             text-sm text-gray-100 placeholder-gray-500
                             focus:outline-none focus:border-chat-accent"
                />
                <p className="text-xs text-gray-500 mt-0.5">
                  Controls how many tokens of conversation the model sees. Leave empty to use the model's maximum context length.
                  Minimum: {MIN_CONTEXT_SIZE}. Will be capped to model's max capability if exceeded.
                </p>
              </div>
            )}

            {/* Action buttons */}
            <div className="flex gap-2 pt-1">
              <button
                onClick={handleSave}
                className="flex-1 bg-chat-accent text-white text-sm py-1.5 rounded
                           hover:bg-red-600 transition-colors font-medium"
              >
                {editingModelId ? 'Update Model' : 'Save Model'}
              </button>
              <button
                onClick={resetForm}
                className="flex-1 bg-gray-700 text-gray-200 text-sm py-1.5 rounded
                           hover:bg-gray-600 transition-colors"
              >
                {editingModelId ? 'Cancel Edit' : 'Cancel'}
              </button>
            </div>
          </div>
        ) : (
          /* Add model button */
          <button
            onClick={() => setIsAdding(true)}
            className="w-full bg-chat-primary text-gray-100 text-sm py-2 rounded-lg
                       hover:bg-blue-700 transition-colors font-medium"
          >
            + Add Model
          </button>
        )}
      </div>
    </div>
  );
};
