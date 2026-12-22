import type { McpServer, ToolCallback } from "@modelcontextprotocol/server";
import { z } from "zod";

export const MAX_DELAY_MS = 30_000;
export const MAX_PROTOCOL_PING_DELAY_MS = 30_000;
export const MAX_LIVENESS_TIMEOUT_MS = 30_000;

/** The generated text is ASCII, so its character and UTF-8 byte counts match. */
export const MAX_RESPONSE_PAYLOAD_BYTES = 256 * 1024;

export const MALFORMED_MESSAGE_VARIANTS = [
  "missing-jsonrpc",
  "invalid-jsonrpc-version",
  "result-with-error",
] as const;
export const INVALID_PROGRESS_VARIANTS = [
  "unknown-token",
  "regressing-progress",
  "after-completion",
] as const;

export const MAX_PENDING_MALFORMED_MESSAGE_FAULTS = 128;
export const MAX_PENDING_DUPLICATE_RESPONSES = 128;
export const MAX_PENDING_PROGRESS_FAULTS = 128;
export const MAX_PENDING_TRUNCATED_RESPONSES = 128;
export const MAX_TRUNCATED_PREFIX_BYTES = 256;
export const TRUNCATION_POINT = "after-result-key";
export const MAX_PENDING_LATE_RESPONSES = 128;
export const LATE_RESPONSE_DEADLINE_MS = 5_000;

type FaultTransport = "stdio" | "http";

export interface FaultDefinition {
  description: string;
  transports: readonly FaultTransport[];
  inputSchema: z.ZodObject;
  limits?: Readonly<Record<string, number>>;
  notes?: string;
}

const publicTransports = ["stdio", "http"] as const;

export const faultDefinitions = {
  delay: {
    description: "Delay a successful MCP response to test client timeout behavior.",
    transports: publicTransports,
    inputSchema: z.object({
      delayMs: z
        .number()
        .int()
        .min(0)
        .max(MAX_DELAY_MS)
        .describe("Response delay in milliseconds."),
    }),
  },
  disconnect: {
    description: "Close the MCP transport before this request can receive a response.",
    transports: publicTransports,
    inputSchema: z.object({}),
  },
  duplicate_response: {
    description: "Return the same JSON-RPC response twice for this request.",
    transports: publicTransports,
    inputSchema: z.object({}),
    limits: { maxPendingResponses: MAX_PENDING_DUPLICATE_RESPONSES },
  },
  hang: {
    description: "Never respond unless the MCP request is cancelled.",
    transports: publicTransports,
    inputSchema: z.object({}),
  },
  invalid_progress: {
    description:
      "Send one bounded progress-notification fault for this request; requires a client progress token.",
    transports: publicTransports,
    inputSchema: z.object({ variant: z.enum(INVALID_PROGRESS_VARIANTS) }),
    limits: { maxPendingAfterCompletion: MAX_PENDING_PROGRESS_FAULTS },
  },
  malformed_message: {
    description: "Return one deterministic response that violates a selected JSON-RPC rule.",
    transports: publicTransports,
    inputSchema: z.object({ variant: z.enum(MALFORMED_MESSAGE_VARIANTS) }),
    limits: { maxPendingResponses: MAX_PENDING_MALFORMED_MESSAGE_FAULTS },
  },
  oversized_response: {
    description: `Return a deterministic text payload of exactly sizeBytes UTF-8 bytes (maximum ${MAX_RESPONSE_PAYLOAD_BYTES / 1024} KiB).`,
    transports: publicTransports,
    inputSchema: z.object({
      sizeBytes: z.number().int().finite().min(0).max(MAX_RESPONSE_PAYLOAD_BYTES),
    }),
  },
  ping: {
    description: "Check whether the MCP server is responsive.",
    transports: publicTransports,
    inputSchema: z.object({}),
  },
  protocol_ping_liveness: {
    description:
      "Send an MCP protocol ping during this in-flight call and apply a bounded liveness policy.",
    transports: publicTransports,
    inputSchema: z.object({
      pingAfterMs: z.number().int().min(0).max(MAX_PROTOCOL_PING_DELAY_MS),
      livenessTimeoutMs: z.number().int().min(1).max(MAX_LIVENESS_TIMEOUT_MS),
      completionDelayMs: z.number().int().min(0).max(MAX_PROTOCOL_PING_DELAY_MS).default(0),
      closeOnFailure: z.boolean().default(false),
    }),
    notes: "Sending the server-to-client ping requires legacy MCP protocol 2025-11-25.",
  },
  response_after_cancellation: {
    description: "Send a response after this call is cancelled (stdio only).",
    transports: ["stdio"],
    inputSchema: z.object({}),
    limits: {
      maxPendingResponses: MAX_PENDING_LATE_RESPONSES,
      deadlineMs: LATE_RESPONSE_DEADLINE_MS,
    },
  },
  session_loss: {
    description: "Invalidate this HTTP session during or after the current request.",
    transports: ["http"],
    inputSchema: z.object({ activation: z.enum(["during_request", "after_response"]) }),
    notes: "Requires a legacy HTTP session.",
  },
  truncated_response: {
    description: `End this response at the ${TRUNCATION_POINT} point.`,
    transports: publicTransports,
    inputSchema: z.object({}),
    limits: {
      maxPendingResponses: MAX_PENDING_TRUNCATED_RESPONSES,
      maxPrefixBytes: MAX_TRUNCATED_PREFIX_BYTES,
    },
  },
} satisfies Record<string, FaultDefinition>;

export function registerFaultTool<Name extends keyof typeof faultDefinitions>(
  server: McpServer,
  name: Name,
  handler: ToolCallback<(typeof faultDefinitions)[Name]["inputSchema"]>,
): void {
  const { description, inputSchema } = faultDefinitions[name];
  server.registerTool(name, { description, inputSchema }, handler);
}
