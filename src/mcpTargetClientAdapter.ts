import { performance } from "node:perf_hooks";
import {
  Client,
  SdkError,
  SdkErrorCode,
  StreamableHTTPClientTransport,
  type CallToolResult,
} from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { MonotonicClock, ScenarioCall } from "./scenario.js";
import { runExternalScenario } from "./externalScenario.js";
import type { TargetClientAdapter } from "./targetClientAdapter.js";
import type {
  TargetClientObservation,
  TargetClientOperation,
  TargetClientSession,
  TargetClientSetupRequest,
} from "./targetClientAdapter.js";
import type { ResolvedTargetClient, TargetClientAdapterProvider } from "./targetClientRegistry.js";
import { MCP_TARGET_ADAPTER, mcpTargetConfigSchema, type McpTargetConfig } from "./targetConfig.js";

export { mcpTargetConfigSchema, type McpTargetConfig } from "./targetConfig.js";

type McpScenarioAdapter = TargetClientAdapter<
  McpTargetConfig,
  ScenarioCall,
  CallToolResult,
  ScenarioCall,
  CallToolResult
>;
export type McpTransport = StreamableHTTPClientTransport | StdioClientTransport;

const CLIENT_INFO = { name: "mcp-failure-lab-external-runner", version: "0.1.0" } as const;

export interface McpTransportFactory {
  create(config: McpTargetConfig): McpTransport;
}

export interface McpClient {
  connect(transport: McpTransport, options: { timeout: number }): Promise<void>;
  callTool(
    params: { name: string; arguments: Record<string, unknown> },
    options: { timeout: number; signal: AbortSignal },
  ): Promise<CallToolResult>;
  close(): Promise<void>;
}

export class DefaultMcpTransportFactory implements McpTransportFactory {
  create(config: McpTargetConfig): StreamableHTTPClientTransport | StdioClientTransport {
    if (config.transport === "http") {
      return new StreamableHTTPClientTransport(new URL(config.url), {
        requestInit: {
          headers: resolveHeaders(config.headers, config.headerEnv),
          redirect: "error",
        },
      });
    }
    const env = { ...config.env };
    for (const [destination, source] of Object.entries(config.envFrom ?? {})) {
      const value = process.env[source];
      if (value === undefined) {
        throw new Error(
          `environment variable ${source} is required for stdio variable ${destination}`,
        );
      }
      env[destination] = value;
    }
    return new StdioClientTransport({
      command: config.command,
      ...(config.args === undefined ? {} : { args: config.args }),
      ...(config.cwd === undefined ? {} : { cwd: config.cwd }),
      ...(config.env === undefined && config.envFrom === undefined ? {} : { env }),
    });
  }
}

export class McpTargetClientAdapter implements McpScenarioAdapter {
  constructor(
    private readonly transports: McpTransportFactory = new DefaultMcpTransportFactory(),
    private readonly clock: MonotonicClock = performance,
    private readonly createClient: () => McpClient = () => new Client(CLIENT_INFO),
  ) {}

  async setup(
    request: TargetClientSetupRequest<McpTargetConfig>,
  ): Promise<
    TargetClientObservation<
      TargetClientSession<ScenarioCall, CallToolResult, ScenarioCall, CallToolResult>
    >
  > {
    const startedAtMs = this.clock.now();
    const client = this.createClient();
    let transport: McpTransport | undefined;
    try {
      transport = this.transports.create(request.config);
      await client.connect(transport, { timeout: request.timeoutMs });
      return this.success(
        "setup",
        request.operationId,
        startedAtMs,
        this.createSession(client, transport),
      );
    } catch (error) {
      await this.closeClient(client, transport, request.timeoutMs).catch(() => undefined);
      return this.failure("setup", request.operationId, startedAtMs, error);
    }
  }

  private createSession(
    client: McpClient,
    transport: McpTransport,
  ): TargetClientSession<ScenarioCall, CallToolResult, ScenarioCall, CallToolResult> {
    let cleanup: Promise<TargetClientObservation<void>> | undefined;
    const activeRequests = new Set<AbortController>();
    return {
      execute: (request) =>
        this.call(
          client,
          activeRequests,
          "execute",
          request.operationId,
          request.scenario,
          request.timeoutMs,
        ),
      observe: (request) =>
        this.call(
          client,
          activeRequests,
          "observe",
          request.operationId,
          request.observation,
          request.timeoutMs,
        ),
      cancel: (request) => {
        const startedAtMs = this.clock.now();
        for (const controller of activeRequests) controller.abort();
        return Promise.resolve(this.success("cancel", request.operationId, startedAtMs, undefined));
      },
      cleanup: (request) =>
        (cleanup ??= this.close(client, transport, request.operationId, request.timeoutMs)),
    };
  }

  private async call(
    client: McpClient,
    activeRequests: Set<AbortController>,
    operation: "execute" | "observe",
    operationId: string,
    call: ScenarioCall,
    timeoutMs: number,
  ): Promise<TargetClientObservation<CallToolResult>> {
    const startedAtMs = this.clock.now();
    const controller = new AbortController();
    activeRequests.add(controller);
    try {
      const result = await client.callTool(
        { name: call.tool, arguments: call.args },
        { timeout: timeoutMs, signal: controller.signal },
      );
      return this.success(operation, operationId, startedAtMs, result);
    } catch (error) {
      return this.failure(operation, operationId, startedAtMs, error, controller.signal.aborted);
    } finally {
      activeRequests.delete(controller);
    }
  }

  private async close(
    client: McpClient,
    transport: McpTransport,
    operationId: string,
    timeoutMs: number,
  ): Promise<TargetClientObservation<void>> {
    const startedAtMs = this.clock.now();
    try {
      await this.closeClient(client, transport, timeoutMs);
      return this.success("cleanup", operationId, startedAtMs, undefined);
    } catch (error) {
      return this.failure("cleanup", operationId, startedAtMs, error);
    }
  }

  private async closeClient(
    client: McpClient,
    transport: McpTransport | undefined,
    timeoutMs: number,
  ): Promise<void> {
    const deadlineAt = Date.now() + timeoutMs;
    let firstError: unknown;

    if (transport instanceof StreamableHTTPClientTransport) {
      try {
        await this.beforeDeadline(transport.terminateSession(), deadlineAt);
      } catch (error) {
        firstError = error;
      }
    }

    try {
      await this.beforeDeadline(client.close(), deadlineAt);
    } catch (error) {
      firstError ??= error;
    }

    if (firstError !== undefined) throw firstError;
  }

  private async beforeDeadline(operation: Promise<void>, deadlineAt: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new SdkError(SdkErrorCode.RequestTimeout, "Client cleanup timed out")),
            Math.max(0, deadlineAt - Date.now()),
          );
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private success<T>(
    operation: TargetClientOperation,
    operationId: string,
    startedAtMs: number,
    value: T,
  ): TargetClientObservation<T> {
    const endedAtMs = this.clock.now();
    return {
      operation,
      operationId,
      startedAtMs,
      endedAtMs,
      durationMs: endedAtMs - startedAtMs,
      outcome: "success",
      value,
    };
  }

  private failure(
    operation: TargetClientOperation,
    operationId: string,
    startedAtMs: number,
    error: unknown,
    wasCancelled = false,
  ): TargetClientObservation<never> {
    const endedAtMs = this.clock.now();
    const outcome = wasCancelled
      ? "cancelled"
      : error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout
        ? "timeout"
        : "error";
    return {
      operation,
      operationId,
      startedAtMs,
      endedAtMs,
      durationMs: endedAtMs - startedAtMs,
      outcome,
      failure: { message: errorMessage(error), cause: error },
    };
  }
}

export class McpTargetClientAdapterProvider implements TargetClientAdapterProvider {
  readonly name = MCP_TARGET_ADAPTER;

  resolve(value: unknown): ResolvedTargetClient {
    const config = mcpTargetConfigSchema.parse(value);
    const adapter = new McpTargetClientAdapter();
    return {
      name: this.name,
      run: (scenario) => runExternalScenario(this.name, adapter, config, scenario),
    };
  }
}

function resolveHeaders(
  headers: Record<string, string> | undefined,
  headerEnv: Record<string, string> | undefined,
): Record<string, string> {
  const resolved = { ...headers };
  for (const [header, variable] of Object.entries(headerEnv ?? {})) {
    const value = process.env[variable];
    if (value === undefined)
      throw new Error(`environment variable ${variable} is required for header ${header}`);
    resolved[header] = value;
  }
  return resolved;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
