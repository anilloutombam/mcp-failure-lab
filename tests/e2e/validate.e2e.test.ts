import { randomUUID } from "node:crypto";
import { lstat, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { MAX_CONFIG_FILE_BYTES } from "../../src/boundedFile.js";
import { runCli } from "../helpers/runCli.js";

const temporaryDirectories: string[] = [];
const exampleScenario = "examples/scenarios/delay-success.json";
const exampleTarget = "examples/targets/http.json";

const scenario = {
  name: "offline validation",
  call: { tool: "ping", args: {} },
  expect: { outcome: "error" },
};

async function createDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "mcp-failure-lab-validate-"));
  temporaryDirectories.push(directory);
  return directory;
}

async function writeScenario(config: unknown): Promise<string> {
  const path = join(await createDirectory(), "scenario.json");
  await writeFile(path, JSON.stringify(config), "utf8");
  return path;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })),
  );
});

describe("validate CLI", () => {
  it("accepts a scenario without evaluating its tool call or assertions", async () => {
    const path = await writeScenario({
      ...scenario,
      protocolVersion: "2025-11-25",
      expect: { ...scenario.expect, progressValues: [] },
    });

    await expect(runCli("validate", path)).resolves.toEqual({
      exitCode: 0,
      stdout: "",
      stderr: "",
    });
  });

  it("accepts an HTTP target without contacting the endpoint", async () => {
    await expect(runCli("validate", exampleScenario, "--target", exampleTarget)).resolves.toEqual({
      exitCode: 0,
      stdout: "",
      stderr: "",
    });
  });

  it("validates a stdio target without resolving envFrom or launching the command", async () => {
    const directory = await createDirectory();
    const path = join(directory, "target.json");
    const marker = join(directory, "child-started");
    const parentVariable = `MCP_VALIDATE_MISSING_${randomUUID().replaceAll("-", "_")}`;
    await writeFile(
      path,
      JSON.stringify({
        adapter: "mcp",
        config: {
          transport: "stdio",
          command: process.execPath,
          args: ["-e", 'require("node:fs").writeFileSync(process.argv[1], "started")', marker],
          envFrom: { TARGET_TOKEN: parentVariable },
        },
      }),
      "utf8",
    );

    await expect(runCli("validate", exampleScenario, "--target", path)).resolves.toEqual({
      exitCode: 0,
      stdout: "",
      stderr: "",
    });
    await expect(lstat(marker)).rejects.toMatchObject({ code: "ENOENT" });
  });

  const oversized = " ".repeat(MAX_CONFIG_FILE_BYTES + 1);
  it.each([
    {
      label: "malformed scenario JSON",
      kind: "scenario",
      contents: "{",
      reason: "is not valid JSON",
    },
    {
      label: "missing scenario",
      kind: "scenario",
      contents: undefined,
      reason: "cannot read scenario file",
    },
    {
      label: "missing target",
      kind: "target",
      contents: undefined,
      reason: "cannot read target file",
    },
    {
      label: "invalid target configuration",
      kind: "target",
      contents: JSON.stringify({ adapter: "mcp", config: { transport: "stdio" } }),
      reason: "command",
    },
    {
      label: "oversized scenario",
      kind: "scenario",
      contents: oversized,
      reason: "exceeds the 1048576-byte limit",
    },
    {
      label: "oversized target",
      kind: "target",
      contents: oversized,
      reason: "exceeds the 1048576-byte limit",
    },
  ])("reports the file and reason for $label", async ({ kind, contents, reason }) => {
    const path = join(await createDirectory(), `${kind}.json`);
    if (contents !== undefined) await writeFile(path, contents, "utf8");

    const args = kind === "scenario" ? [path] : [exampleScenario, "--target", path];
    const result = await runCli("validate", ...args);

    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(result.stderr).toContain(path);
    expect(result.stderr).toContain(reason);
  });

  it.each([
    ["protocolVersion", { protocolVersion: "2025-11-25" }],
    ["progressValues", { expect: { ...scenario.expect, progressValues: [] } }],
    [
      "observer progressValues",
      { observe: { call: scenario.call, expect: { ...scenario.expect, progressValues: [] } } },
    ],
  ])("rejects built-in-only %s assertions with --target", async (setting, options) => {
    const path = await writeScenario({ ...scenario, ...options });
    const result = await runCli("validate", path, "--target", exampleTarget);

    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(result.stderr).toContain(path);
    expect(result.stderr).toContain(setting === "protocolVersion" ? setting : "progressValues");
    expect(result.stderr).toContain("only by the built-in runner");
  });

  it("reports a missing scenario on stderr", async () => {
    const result = await runCli("validate");

    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(result.stderr).toContain("Usage: mcp-failure-lab validate <file> [--target file]");
  });

  it("rejects run-only report options on stderr", async () => {
    const result = await runCli("validate", exampleScenario, "--report", "json");

    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(result.stderr).toContain("Unknown validate option: --report");
  });
});
