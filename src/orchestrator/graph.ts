import { StateGraph, START, END } from "@langchain/langgraph";
import { OrchestratorGraphState, orchestratorStateChannels } from "./state";
import { globalToolRegistry } from "./registry";
import { SubAgentAdapter } from "./adapter";
import { BaseMessage, AIMessage, ToolMessage, SystemMessage } from "@langchain/core/messages";

import Ajv from "ajv";

const ajv = new Ajv();

/**
 * Initializes and builds the LangGraph orchestrator.
 * 
 * Note: The actual LLM instance is expected to be passed in from the outer
 * scope (the BYOM model bound with the available tools from the registry).
 */
export function build_orchestrator_graph(llm_instance: any) {
  const orchestrator_workflow = new StateGraph<OrchestratorGraphState, any, any>({
    channels: orchestratorStateChannels,
  });

  // Node 1: Call the primary BYOM LLM
  async function call_llm(state: OrchestratorGraphState) {
    let messages_to_send = state.messages;
    
    // Memory Manager: Prevent infinite context bloat
    const MAX_HISTORY_CHARS = 100000;
    const current_length = messages_to_send.reduce((acc, msg) => acc + (msg.content?.toString().length || 0), 0);
    
    if (current_length > MAX_HISTORY_CHARS && messages_to_send.length > 4) {
      console.warn(`[Orchestrator] Context window exceeded heuristic (${current_length} > ${MAX_HISTORY_CHARS}). Truncating memory.`);
      messages_to_send = [
        messages_to_send[0], // Keep system prompt or initial human task
        new SystemMessage({ content: "...[EARLIER CONVERSATION TRUNCATED TO PREVENT CONTEXT OVERFLOW]..." }),
        ...messages_to_send.slice(-3) // Keep the last 3 messages (usually AIMessage, ToolMessage, AIMessage)
      ];
    }

    const response = await llm_instance.invoke(messages_to_send);
    return { messages: [response] };
  }

  // Node 2: Execute Tools (SubAgents)
  async function execute_tools(state: OrchestratorGraphState) {
    const last_message = state.messages[state.messages.length - 1] as AIMessage;
    const active_tool_calls = last_message.tool_calls || [];
    
    const tool_results: BaseMessage[] = [];
    
    for (const tool_call of active_tool_calls) {
      const tool_config = globalToolRegistry.get_tool(tool_call.name);
      
      if (tool_config) {
        // 1. Validate Arguments
        if (tool_config.llm_schema) {
          try {
            const validate = ajv.compile(tool_config.llm_schema);
            const valid = validate(tool_call.args);
            if (!valid) {
              const errors = ajv.errorsText(validate.errors);
              tool_results.push(new ToolMessage({
                tool_call_id: tool_call.id!,
                name: tool_call.name,
                content: `Validation failed for tool arguments: ${errors}. Please correct your arguments and try again.`
              }));
              continue; // Skip execution if invalid
            }
          } catch (e: any) {
            // Schema compilation error
            console.error("Schema validation setup failed:", e);
          }
        }

        // 2. Execute Tool
        try {
          const result_text = await SubAgentAdapter.execute_tool(tool_config, tool_call.args);
          tool_results.push(new ToolMessage({
            tool_call_id: tool_call.id!,
            name: tool_call.name,
            content: result_text
          }));
        } catch (error: any) {
          tool_results.push(new ToolMessage({
            tool_call_id: tool_call.id!,
            name: tool_call.name,
            content: `Error executing tool: ${error.message}`
          }));
        }
      } else if (tool_call.name === 'request_human_clarification') {
        // Handled via a special Node or interrupt in LangGraph
        // For simplicity in this scaffold, we just echo it back.
        // In a real implementation, this would trigger an interrupt.
        return { pending_human_clarification: tool_call.args.question };
      }
    }
    
    return { messages: tool_results };
  }

  // Edge routing logic
  function route_post_llm(state: OrchestratorGraphState) {
    const last_message = state.messages[state.messages.length - 1] as AIMessage;
    
    if (last_message.tool_calls && last_message.tool_calls.length > 0) {
      return "execute_tools";
    }
    
    return END;
  }

  // Define Graph
  orchestrator_workflow.addNode("call_llm", call_llm);
  orchestrator_workflow.addNode("execute_tools", execute_tools);
  
  // @ts-expect-error LangGraph TS typings for edges require exact node names which can be tricky with inferred StateGraph types
  orchestrator_workflow.addEdge(START, "call_llm");
  // @ts-expect-error
  orchestrator_workflow.addConditionalEdges("call_llm", route_post_llm);
  // @ts-expect-error
  orchestrator_workflow.addEdge("execute_tools", "call_llm"); // Loop back to LLM after tool execution

  return orchestrator_workflow.compile();
}
