import { setTimeout } from "node:timers/promises";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerFaultTool } from "./faultDefinitions.js";

export { MAX_DELAY_MS } from "./faultDefinitions.js";

export interface Sleeper {
  wait(delayMs: number, signal: AbortSignal): Promise<void>;
}

const systemSleeper: Sleeper = {
  wait: async (delayMs, signal) => {
    await setTimeout(delayMs, undefined, { signal });
  },
};

export function registerDelayTool(server: McpServer, sleeper: Sleeper = systemSleeper): void {
  registerFaultTool(server, "delay", async ({ delayMs }, context) => {
    await sleeper.wait(delayMs, context.mcpReq.signal);

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ status: "delayed", delayMs }),
        },
      ],
    };
  });
}
