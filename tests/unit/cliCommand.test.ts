import { describe, expect, it, vi } from "vitest";

import { runCliCommand, type CliDependencies } from "../../src/cliCommand.js";
import { VERSION } from "../../src/version.js";

function createOutput() {
  return {
    write: vi.fn(),
    writeError: vi.fn(),
  };
}

function createDependencies(): CliDependencies {
  return {
    serve: vi.fn().mockResolvedValue(undefined),
    runDemo: vi.fn().mockResolvedValue(0),
  };
}

describe("CLI command", () => {
  it("prints help when no command is provided", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(runCliCommand([], output, dependencies)).resolves.toBe(0);

    expect(output.write).toHaveBeenCalledWith(expect.stringContaining("Usage:"));
    expect(output.writeError).not.toHaveBeenCalled();
  });

  it("prints help for --help", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(runCliCommand(["--help"], output, dependencies)).resolves.toBe(0);

    expect(output.write).toHaveBeenCalledWith(
      expect.stringContaining("mcp-failure-lab <command> [options]"),
    );
    expect(output.write).toHaveBeenCalledWith(expect.stringContaining("--target <file>"));
    expect(output.write).toHaveBeenCalledWith(expect.stringContaining("console, json, or junit"));
    expect(output.writeError).not.toHaveBeenCalled();
  });

  it("prints the current version", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(runCliCommand(["--version"], output, dependencies)).resolves.toBe(0);

    expect(output.write).toHaveBeenCalledWith(VERSION);
    expect(output.writeError).not.toHaveBeenCalled();
  });

  it("dispatches the serve command", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(runCliCommand(["serve"], output, dependencies)).resolves.toBe(0);

    expect(dependencies.serve).toHaveBeenCalledOnce();
    expect(dependencies.serve).toHaveBeenCalledWith({
      transport: "stdio",
      host: "127.0.0.1",
      port: 3000,
      path: "/mcp",
    });
    expect(dependencies.runDemo).not.toHaveBeenCalled();
  });

  it("dispatches the serve command with HTTP options", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(
      runCliCommand(
        ["serve", "--transport", "http", "--host", "localhost", "--port", "4000"],
        output,
        dependencies,
      ),
    ).resolves.toBe(0);

    expect(dependencies.serve).toHaveBeenCalledWith({
      transport: "http",
      host: "localhost",
      port: 4000,
      path: "/mcp",
    });
  });

  it("rejects invalid serve options without starting a server", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(
      runCliCommand(["serve", "--transport", "websocket"], output, dependencies),
    ).resolves.toBe(1);

    expect(output.writeError).toHaveBeenCalledWith("--transport must be either stdio or http");
    expect(dependencies.serve).not.toHaveBeenCalled();
  });

  it("dispatches the demo command and returns its exit code", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    vi.mocked(dependencies.runDemo).mockResolvedValue(2);

    await expect(runCliCommand(["demo"], output, dependencies)).resolves.toBe(2);

    expect(dependencies.runDemo).toHaveBeenCalledOnce();
    expect(dependencies.runDemo).toHaveBeenCalledWith(output);
    expect(dependencies.serve).not.toHaveBeenCalled();
  });

  it("lists faults in text without dispatching to a server", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(runCliCommand(["faults"], output, dependencies)).resolves.toBe(0);

    expect(output.write).toHaveBeenCalledOnce();
    expect(output.write).toHaveBeenCalledWith(expect.stringContaining("delay [stdio, http]"));
    expect(output.write).toHaveBeenCalledWith(
      expect.stringContaining("delayMs: integer (required, min 0, max 30000)"),
    );
    expect(output.write).toHaveBeenCalledWith(
      expect.stringContaining("closeOnFailure: boolean (optional, default false)"),
    );
    expect(output.write).toHaveBeenCalledWith(
      expect.stringContaining("Requires a legacy HTTP session."),
    );
    expect(output.write).toHaveBeenCalledWith(
      expect.stringContaining(
        "activation: string (required, one of during_request, after_response)",
      ),
    );
    expect(output.write).toHaveBeenCalledWith(
      expect.stringContaining("Limits: maxPendingResponses=128, deadlineMs=5000"),
    );
    expect(output.writeError).not.toHaveBeenCalled();
    expect(dependencies.serve).not.toHaveBeenCalled();
    expect(dependencies.runDemo).not.toHaveBeenCalled();
  });

  it("lists transport restrictions, parameter defaults, and enforced limits in JSON", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(runCliCommand(["faults", "--json"], output, dependencies)).resolves.toBe(0);

    expect(output.write).toHaveBeenCalledOnce();
    const catalog: unknown = JSON.parse(output.write.mock.calls[0]![0]);
    expect(catalog).toEqual({
      schemaVersion: 1,
      faults: expect.arrayContaining([
        expect.objectContaining({
          name: "oversized_response",
          transports: ["stdio", "http"],
          parameters: {
            $schema: "http://json-schema.org/draft-07/schema#",
            type: "object",
            properties: { sizeBytes: { type: "integer", minimum: 0, maximum: 262144 } },
            required: ["sizeBytes"],
          },
          limits: {},
        }),
        expect.objectContaining({
          name: "protocol_ping_liveness",
          parameters: {
            $schema: "http://json-schema.org/draft-07/schema#",
            type: "object",
            properties: {
              pingAfterMs: { type: "integer", minimum: 0, maximum: 30000 },
              livenessTimeoutMs: { type: "integer", minimum: 1, maximum: 30000 },
              completionDelayMs: { type: "integer", minimum: 0, maximum: 30000, default: 0 },
              closeOnFailure: { type: "boolean", default: false },
            },
            required: ["pingAfterMs", "livenessTimeoutMs"],
          },
        }),
        expect.objectContaining({
          name: "response_after_cancellation",
          transports: ["stdio"],
          limits: { maxPendingResponses: 128, deadlineMs: 5000 },
        }),
        expect.objectContaining({
          name: "session_loss",
          transports: ["http"],
          notes: "Requires a legacy HTTP session.",
          parameters: expect.objectContaining({
            properties: {
              activation: { type: "string", enum: ["during_request", "after_response"] },
            },
            required: ["activation"],
          }),
        }),
      ]),
    });
    expect(output.writeError).not.toHaveBeenCalled();
    expect(dependencies.serve).not.toHaveBeenCalled();
    expect(dependencies.runDemo).not.toHaveBeenCalled();
  });

  it("rejects unsupported faults options", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(
      runCliCommand(["faults", "--transport", "http"], output, dependencies),
    ).resolves.toBe(1);

    expect(output.write).not.toHaveBeenCalled();
    expect(output.writeError).toHaveBeenCalledWith("Usage: mcp-failure-lab faults [--json]");
    expect(dependencies.serve).not.toHaveBeenCalled();
  });

  it("validates config without running a scenario", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(
      runCliCommand(
        [
          "validate",
          "examples/scenarios/delay-success.json",
          "--target",
          "examples/targets/http.json",
        ],
        output,
        dependencies,
      ),
    ).resolves.toBe(0);

    expect(output.write).not.toHaveBeenCalled();
    expect(output.writeError).not.toHaveBeenCalled();
    expect(dependencies.serve).not.toHaveBeenCalled();
    expect(dependencies.runDemo).not.toHaveBeenCalled();
  });

  it.each([
    {
      args: [],
      error: "Usage: mcp-failure-lab validate <file> [--target file]",
    },
    {
      args: ["--report", "json"],
      error: "Unknown validate option: --report",
    },
    {
      args: ["missing-scenario.json"],
      error: "cannot read scenario file missing-scenario.json",
    },
    {
      args: [
        "examples/scenarios/protocol-ping-liveness.json",
        "--target",
        "examples/targets/http.json",
      ],
      error:
        "scenario file examples/scenarios/protocol-ping-liveness.json is invalid: scenario protocolVersion",
    },
  ])("reports validate errors on stderr for $args", async ({ args, error }) => {
    const output = createOutput();

    await expect(runCliCommand(["validate", ...args], output, createDependencies())).resolves.toBe(
      1,
    );

    expect(output.write).not.toHaveBeenCalled();
    expect(output.writeError).toHaveBeenCalledWith(expect.stringContaining(error));
  });

  it("rejects unknown commands", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(runCliCommand(["unknown-command"], output, dependencies)).resolves.toBe(1);

    expect(output.write).not.toHaveBeenCalled();

    expect(output.writeError).toHaveBeenCalledWith("Unknown command: unknown-command");

    expect(output.writeError).toHaveBeenCalledWith("Run with --help to see available commands.");

    expect(dependencies.serve).not.toHaveBeenCalled();
    expect(dependencies.runDemo).not.toHaveBeenCalled();
  });

  it("returns 1 when run arguments are invalid", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(runCliCommand(["run"], output, dependencies)).resolves.toBe(1);

    expect(output.write).not.toHaveBeenCalled();
    expect(output.writeError).toHaveBeenCalledWith(
      expect.stringContaining("Missing scenario file"),
    );
  });

  it("dispatches valid run arguments", async () => {
    const output = createOutput();
    const dependencies = createDependencies();

    await expect(
      runCliCommand(["run", "missing.json", "--target", "target.json"], output, dependencies),
    ).resolves.toBe(1);

    expect(output.writeError).toHaveBeenCalledWith(
      expect.stringContaining("cannot read scenario file missing.json"),
    );
  });
});
