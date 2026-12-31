import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { describe, expect, it } from "vitest";

import { VERSION } from "../../src/version.js";
import { runCli } from "../helpers/runCli.js";

const execFileAsync = promisify(execFile);
const cli = resolve("dist/cli.js");

describe("CLI", () => {
  it("--help exits successfully and prints usage to stdout", async () => {
    const result = await runCli("--help");

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("MCP Failure Lab");
    expect(result.stdout).toContain("Usage:");
    expect(result.stdout).toContain("mcp-failure-lab <command> [options]");
    expect(result.stdout).toMatch(/faults\s+List built-in faults/);
    expect(result.stdout).toContain("validate <file>  Validate a scenario");
  });

  it("--version exits successfully and prints the current version to stdout", async () => {
    const result = await runCli("--version");

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout.trim()).toBe(VERSION);
  });

  it("unknown commands exit with code 1 and print a diagnostic to stderr", async () => {
    const result = await runCli("unknown-command");

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("Unknown command: unknown-command");
    expect(result.stderr).toContain("Run with --help to see available commands.");
  });

  it("prints a fault list and exits with stdin still open", async () => {
    const { stdout, stderr } = await execFileAsync(process.execPath, [cli, "faults"], {
      timeout: 4000,
    });

    expect(stderr).toBe("");
    expect(stdout).toContain("delay [stdio, http]");
    expect(stdout).toContain("delayMs: integer (required, min 0, max 30000)");
    expect(stdout).toContain("response_after_cancellation [stdio]");
    expect(stdout).toContain("session_loss [http]");
  });

  it("prints deterministic JSON with the public stdio tools and their parameters", async () => {
    const args = [cli, "faults", "--json"];
    const [first, second] = await Promise.all([
      execFileAsync(process.execPath, args, { timeout: 4000 }),
      execFileAsync(process.execPath, args, {
        cwd: tmpdir(),
        env: { ...process.env, LC_ALL: "C", TZ: "Pacific/Honolulu" },
        timeout: 4000,
      }),
    ]);

    expect(first.stderr).toBe("");
    expect(second).toEqual(first);

    const catalog = JSON.parse(first.stdout) as {
      schemaVersion: number;
      faults: {
        name: string;
        description: string;
        transports: string[];
        parameters: { properties: Record<string, unknown>; required?: string[] };
      }[];
    };
    expect(catalog.schemaVersion).toBe(1);
    expect(catalog.faults.map(({ name }) => name)).toEqual([
      "delay",
      "disconnect",
      "duplicate_response",
      "hang",
      "invalid_progress",
      "malformed_message",
      "oversized_response",
      "ping",
      "protocol_ping_liveness",
      "response_after_cancellation",
      "session_loss",
      "truncated_response",
    ]);

    const client = new Client({ name: "fault-catalog-test", version: "0.1.0" });
    try {
      await client.connect(
        new StdioClientTransport({ command: process.execPath, args: [cli, "serve"] }),
      );
      const { tools } = await client.listTools();
      const stdioFaults = catalog.faults.filter((fault) => fault.transports.includes("stdio"));
      expect(tools.map(({ name }) => name).sort()).toEqual(stdioFaults.map(({ name }) => name));
      for (const fault of stdioFaults) {
        expect(tools.find(({ name }) => name === fault.name)).toMatchObject({
          description: fault.description,
          inputSchema: {
            type: "object",
            properties: fault.parameters.properties,
            ...(fault.parameters.required && { required: fault.parameters.required }),
          },
        });
      }
    } finally {
      await client.close();
    }
  });

  it("runs the built-in demo successfully", async () => {
    const result = await runCli("demo");

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("MCP Failure Lab — Demo");
    expect(result.stdout).toContain("Scenario: Deterministic delay demo");
    expect(result.stdout).toContain("Outcome: success");
    expect(result.stdout).toContain("Assertions: passed");
  });
});
