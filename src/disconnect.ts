import type { McpServer } from "@modelcontextprotocol/server";
import { registerFaultTool } from "./faultDefinitions.js";

export type Disconnect = () => Promise<void>;

export function registerDisconnectTool(server: McpServer, disconnect: Disconnect): void {
  registerFaultTool(server, "disconnect", async () => {
    await disconnect();

    return {
      content: [{ type: "text", text: "transport disconnected" }],
    };
  });
}
