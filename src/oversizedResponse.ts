import type { McpServer } from "@modelcontextprotocol/server";
import { registerFaultTool } from "./faultDefinitions.js";

export { MAX_RESPONSE_PAYLOAD_BYTES } from "./faultDefinitions.js";

export function registerOversizedResponseTool(server: McpServer): void {
  registerFaultTool(server, "oversized_response", async ({ sizeBytes }) => ({
    content: [{ type: "text", text: "x".repeat(sizeBytes) }],
  }));
}
