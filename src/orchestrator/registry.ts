/**
 * Dual-Schema Tool Registry
 * 
 * Maps external tools (Sub-Agents) to standard JSON Schemas for the BYOM LLM.
 * This bridges the gap between predictable LLM outputs and varying agent inputs.
 */

export interface ToolExecutionMetadata {
  /** The unique ID of the Samsung Sub-Agent to invoke. */
  agent_id: string;
  /** The API key to use for this specific agent (if scoped per tool). */
  api_key: string;
  /** 
   * A JSONPath string or dot-notation path to dynamically extract the final 
   * text from the API response payload. Because Samsung agents vary in their 
   * internal node configurations, their output structures can be wildly different.
   * Example: "outputs[0].outputs[0].results.message.text"
   */
  response_extraction_path?: string;
}

export interface ToolConfiguration {
  /** The name of the tool as presented to the orchestrator LLM. */
  tool_name: string;
  /** A description of what the tool does. */
  description: string;
  /** 
   * A JSON Schema defining the structured arguments the LLM should output.
   * e.g., { type: "object", properties: { ... } }
   */
  llm_schema: Record<string, any>;
  /** The metadata required to actually execute this tool against the API. */
  execution_metadata: ToolExecutionMetadata;
}

/**
 * In a real application, this registry would be populated dynamically from user
 * configurations (e.g., loaded from chrome.storage).
 */
export class ToolRegistry {
  private active_tool_registry: Map<string, ToolConfiguration> = new Map();

  /**
   * Registers a new sub-agent as a tool for the orchestrator.
   */
  public register_tool(config: ToolConfiguration): void {
    this.active_tool_registry.set(config.tool_name, config);
  }

  /**
   * Retrieves the tool configuration by name.
   */
  public get_tool(tool_name: string): ToolConfiguration | undefined {
    return this.active_tool_registry.get(tool_name);
  }

  /**
   * Returns all registered tools.
   */
  public get_all_tools(): ToolConfiguration[] {
    return Array.from(this.active_tool_registry.values());
  }
}

// Global registry instance
export const globalToolRegistry = new ToolRegistry();
