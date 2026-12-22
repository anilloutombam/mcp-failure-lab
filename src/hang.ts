import type { McpServer } from "@modelcontextprotocol/server";
import { registerFaultTool } from "./faultDefinitions.js";

export function waitForCancellation(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const rejectWithAbort = () => {
      reject(signal.reason ?? new DOMException("The request was cancelled.", "AbortError"));
    };

    if (signal.aborted) {
      rejectWithAbort();
      return;
    }

    signal.addEventListener("abort", rejectWithAbort, { once: true });
  });
}

export function registerHangTool(server: McpServer): void {
  registerFaultTool(server, "hang", async (_args, context) =>
    waitForCancellation(context.mcpReq.signal),
  );
}
