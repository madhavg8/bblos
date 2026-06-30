/**
 * ============================================
 * Storage Layer - chrome.storage.local Helpers
 * ============================================
 * 
 * This module provides a clean API for reading/writing data to
 * chrome.storage.local. All storage operations are asynchronous.
 **/

import { ChatMessage, ModelConfig, StorageKeys } from '../services/types';

/**
 * Generic helper to get a value from chrome.storage.local.
 * Returns the parsed value or the provided default if the key doesn't exist.
 */
async function getStorageItem<T>(key: string, defaultValue: T): Promise<T> {
  const result = await chrome.storage.local.get(key);
  return result[key] ?? defaultValue;
}

/**
 * Generic helper to set a value in chrome.storage.local.
 */
async function setStorageItem<T>(key: string, value: T): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

// ---- Conversation History ----

/**
 * Get the full conversation history (all messages in the global chat).
 * Returns an empty array if no history exists yet.
 */
export async function getConversationHistory(): Promise<ChatMessage[]> {
  return getStorageItem<ChatMessage[]>(StorageKeys.CONVERSATION_HISTORY, []);
}

/**
 * Save the entire conversation history.
 * This replaces whatever was stored before.
 */
export async function setConversationHistory(messages: ChatMessage[]): Promise<void> {
  await setStorageItem(StorageKeys.CONVERSATION_HISTORY, messages);
}

/**
 * Append a single message to the conversation history.
 * This is more efficient than reading + writing the entire history.
 */
export async function addMessageToHistory(message: ChatMessage): Promise<void> {
  const history = await getConversationHistory();
  history.push(message);
  await setConversationHistory(history);
}

export async function clearConversationHistory(): Promise<void> {
  await setStorageItem(StorageKeys.CONVERSATION_HISTORY, []);
}

// ---- Model Configurations ----

/*
 * Get all saved model configurations.
 */
export async function getModelConfigs(): Promise<ModelConfig[]> {
  return getStorageItem<ModelConfig[]>(StorageKeys.MODEL_CONFIGS, []);
}


export async function setModelConfigs(configs: ModelConfig[]): Promise<void> {
  await setStorageItem(StorageKeys.MODEL_CONFIGS, configs);
}

export async function addModelConfig(config: ModelConfig): Promise<void> {
  const configs = await getModelConfigs();
  configs.push(config);
  await setModelConfigs(configs);
}

/**
 * Remove a model configuration by its ID.
 */
export async function removeModelConfig(id: string): Promise<void> {
  const configs = await getModelConfigs();
  const filtered = configs.filter((c) => c.id !== id);
  await setModelConfigs(filtered);
}

/**
 * Update an existing model configuration.
 * Finds the model by ID and replaces its data.
 */
export async function updateModelConfig(updated: ModelConfig): Promise<void> {
  const configs = await getModelConfigs();
  const index = configs.findIndex((c) => c.id === updated.id);
  if (index !== -1) {
    configs[index] = updated;
    await setModelConfigs(configs);
  }
}

// ---- Active Model ----


export async function getActiveModelId(): Promise<string | null> {
  return getStorageItem<string | null>(StorageKeys.ACTIVE_MODEL_ID, null);
}

export async function setActiveModelId(id: string): Promise<void> {
  await setStorageItem(StorageKeys.ACTIVE_MODEL_ID, id);
}

/**
 * Get the full ModelConfig object for the currently active model.
 */
export async function getActiveModel(): Promise<ModelConfig | null> {
  const activeId = await getActiveModelId();
  if (!activeId) return null;

  const configs = await getModelConfigs();
  return configs.find((c) => c.id === activeId) ?? null;
}
