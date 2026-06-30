import { tool } from "@langchain/core/tools";
import { z } from "zod";

/**
 * The Human-in-the-Loop (HITL) tool.
 * 
 * The BYOM LLM can invoke this tool when it needs clarification or a missing
 * parameter from the user. When invoked, the orchestrator graph pauses,
 * and the user is prompted in the UI for a reply.
 */
export const request_human_clarification_tool = tool(
  async ({ question }) => {
    // In LangGraph, when this tool is executed, we don't return the answer directly here.
    // Instead, the execution of this tool sets the `pending_human_clarification` state,
    // and we pause the graph. The user's reply is injected back into the state later.
    // We return a placeholder that the graph execution node will intercept.
    return `Waiting for human response to: ${question}`;
  },
  {
    name: "request_human_clarification",
    description:
      "Use this tool when you absolutely need human input, clarification, or a missing required parameter to proceed.",
    schema: z.object({
      question: z.string().describe("The specific question or prompt to show to the human user."),
    }),
  }
);
