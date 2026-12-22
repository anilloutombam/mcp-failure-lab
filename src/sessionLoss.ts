import type { McpServer } from "@modelcontextprotocol/server";
import { registerFaultTool } from "./faultDefinitions.js";

export type SessionLossActivation = "during_request" | "after_response";

export interface SessionLossController {
  lose(activation: SessionLossActivation): Promise<void>;
}

export function registerSessionLossTool(
  server: McpServer,
  controller: SessionLossController,
): void {
  registerFaultTool(server, "session_loss", async ({ activation }) => {
    await controller.lose(activation);
    return {
      content: [{ type: "text", text: `session loss activated ${activation}` }],
    };
  });
}
