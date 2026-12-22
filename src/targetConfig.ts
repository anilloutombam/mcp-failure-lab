import { z } from "zod";

export const MCP_TARGET_ADAPTER = "mcp";

export const targetFileSchema = z
  .object({ adapter: z.string().min(1), config: z.unknown() })
  .strict();

const httpConfigSchema = z
  .object({
    transport: z.literal("http"),
    url: z
      .url()
      .describe("Use HTTPS, or cleartext HTTP on a loopback address without headers.")
      .meta({ format: "iri" }),
    headers: z.record(z.string(), z.string()).optional(),
    headerEnv: z
      .record(z.string(), z.string())
      .describe(
        "Maps request header names to environment variable names. Requires HTTPS when nonempty.",
      )
      .optional(),
  })
  .strict()
  .superRefine((config, context) => {
    const url = new URL(config.url);
    const hasHeaders =
      Object.keys(config.headers ?? {}).length > 0 ||
      Object.keys(config.headerEnv ?? {}).length > 0;

    if (url.protocol === "https:") return;
    if (url.protocol === "http:" && isLoopbackHost(url.hostname) && !hasHeaders) return;

    context.addIssue({
      code: "custom",
      path: ["url"],
      message: hasHeaders
        ? "HTTP targets with headers must use HTTPS"
        : "cleartext HTTP is allowed only for loopback targets",
    });
  });

const stdioConfigSchema = z
  .object({
    transport: z.literal("stdio"),
    command: z.string().min(1),
    args: z.array(z.string()).optional(),
    cwd: z.string().min(1).optional(),
    env: z.record(z.string(), z.string()).optional(),
    envFrom: z
      .record(z.string().min(1), z.string().min(1))
      .describe("Maps child environment variable names to parent environment variable names.")
      .optional(),
  })
  .strict();

export const mcpTargetConfigSchema = z.discriminatedUnion("transport", [
  httpConfigSchema,
  stdioConfigSchema,
]);
export type McpTargetConfig = z.infer<typeof mcpTargetConfigSchema>;

function isLoopbackHost(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "::1" || hostname === "[::1]") return true;
  const octets = hostname.split(".");
  return octets.length === 4 && octets[0] === "127" && octets.every(isIpv4Octet);
}

function isIpv4Octet(value: string): boolean {
  if (!/^\d{1,3}$/.test(value)) return false;
  const number = Number(value);
  return number >= 0 && number <= 255;
}
