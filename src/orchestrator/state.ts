import { BaseMessage } from "@langchain/core/messages";

/**
 * Defines the state schema for our LangGraph ReAct Orchestrator.
 * 
 * We use highly descriptive variables per the coding standards.
 */
export interface OrchestratorGraphState {
  /** The cumulative conversation history between user, agent, and tools. */
  messages: BaseMessage[];
  
  /** 
   * If the agent invokes the Human-in-the-Loop (HITL) tool, this field
   * holds the clarification question. The graph will pause if this is present.
   */
  pending_human_clarification: string | null;
  
  /** 
   * Holds the final processed output text to be presented back to the user.
   */
  final_orchestrator_response: string | null;
}

/**
 * The channel configuration dictates how each field in the state is updated
 * when a node returns a new value.
 * - 'messages' uses a reducer to append new messages to the existing array.
 * - Other fields are overwritten.
 */
export const orchestratorStateChannels = {
  messages: {
    value: (x: BaseMessage[], y: BaseMessage[]) => x.concat(y),
    default: () => [],
  },
  pending_human_clarification: {
    value: (_x: string | null, y: string | null) => y,
    default: () => null,
  },
  final_orchestrator_response: {
    value: (_x: string | null, y: string | null) => y,
    default: () => null,
  }
};
