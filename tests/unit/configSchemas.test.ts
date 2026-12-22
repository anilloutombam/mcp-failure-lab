import { readFileSync } from "node:fs";

import { Ajv } from "ajv";
import ajvFormats from "ajv-formats";
import { describe, expect, it, vi } from "vitest";

import { generateConfigSchemas } from "../../scripts/generate-config-schemas.js";
import { createDefaultTargetClientRegistry } from "../../src/scenarioCommand.js";
import { scenarioSchema } from "../../src/scenarioConfig.js";
import { mcpTargetConfigSchema } from "../../src/targetConfig.js";

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as unknown;
}

const generated = generateConfigSchemas();
type SchemaFilename = keyof typeof generated;

function readSchema(filename: SchemaFilename) {
  return readJson(`../../schemas/v1/${filename}`) as (typeof generated)[SchemaFilename];
}

const ajv = new Ajv();
ajvFormats.default(ajv);
const validateScenario = ajv.compile(readSchema("scenario.schema.json"));
const validateFaultScenario = ajv.compile(readSchema("fault-scenario.schema.json"));
const validateTarget = ajv.compile(readSchema("target.schema.json"));

const validScenario = {
  name: "bounded delay",
  call: { tool: "delay", args: { delayMs: 250 } },
  expect: { outcome: "success" },
};

const validStdio = {
  transport: "stdio",
  command: "server",
  args: ["--stdio"],
  cwd: "./workspace",
  env: { LOG_LEVEL: "debug" },
  envFrom: { CHILD_TOKEN: "MCP_SCHEMA_TEST_PARENT_TOKEN" },
};

const validHttp = {
  transport: "http",
  url: "https://example.com/mcp",
  headers: { "X-MCP-Tools": "get_me" },
  headerEnv: { Authorization: "MCP_SCHEMA_TEST_AUTHORIZATION" },
};

describe("published configuration schemas", () => {
  it.each(Object.entries(generated))(
    "keeps %s in sync with runtime definitions",
    (name, schema) => {
      expect(readJson(`../../schemas/v1/${name}`)).toEqual(schema);
    },
  );

  it.each([
    "delay-observe-ping",
    "invalid-progress-regressing",
    "oversized-response",
    "protocol-ping-liveness",
  ])("accepts the bundled-tool scenario fixture %s", (name) => {
    const fixture = readJson(`../../examples/scenarios/${name}.json`);
    expect(scenarioSchema.safeParse(fixture).success).toBe(true);
    expect(validateScenario(fixture), ajv.errorsText(validateScenario.errors)).toBe(true);
    expect(validateFaultScenario(fixture), ajv.errorsText(validateFaultScenario.errors)).toBe(true);
  });

  it("accepts external tool calls through the general scenario schema", () => {
    const fixture = readJson("../../examples/scenarios/github-get-me.json");
    expect(scenarioSchema.safeParse(fixture).success).toBe(true);
    expect(validateScenario(fixture), ajv.errorsText(validateScenario.errors)).toBe(true);
    expect(validateFaultScenario(fixture)).toBe(false);
  });

  it.each([
    ["missing expectation", { name: validScenario.name, call: validScenario.call }],
    ["invalid protocol version", { ...validScenario, protocolVersion: "unsupported" }],
    ["zero timeout", { ...validScenario, timeoutMs: 0 }],
    [
      "fractional observer timeout",
      {
        ...validScenario,
        observe: { call: validScenario.call, expect: validScenario.expect, timeoutMs: 1.5 },
      },
    ],
    ["invalid outcome", { ...validScenario, expect: { outcome: "cancelled" } }],
    [
      "negative text byte count",
      { ...validScenario, expect: { outcome: "success", result: { textBytes: -1 } } },
    ],
    [
      "oversized progress sequence",
      {
        ...validScenario,
        expect: { outcome: "success", progressValues: Array.from({ length: 17 }, () => 1) },
      },
    ],
  ])("rejects a scenario with %s", (_name, fixture) => {
    expect(scenarioSchema.safeParse(fixture).success).toBe(false);
    expect(validateScenario(fixture)).toBe(false);
    expect(validateFaultScenario(fixture)).toBe(false);
  });

  it.each([
    ["delay above its limit", { tool: "delay", args: { delayMs: 30_001 } }],
    ["missing payload size", { tool: "oversized_response", args: {} }],
    ["unknown progress variant", { tool: "invalid_progress", args: { variant: "unsupported" } }],
  ])("checks bundled tool arguments in primary and observer calls with %s", (_name, call) => {
    const primary = { ...validScenario, call };
    const withObserver = { ...validScenario, observe: { call, expect: validScenario.expect } };
    for (const fixture of [primary, withObserver]) {
      expect(validateScenario(fixture)).toBe(true);
      expect(validateFaultScenario(fixture)).toBe(false);
    }
  });

  it.each(["http", "stdio", "github-http", "github-stdio"])("accepts target fixture %s", (name) => {
    const fixture = readJson(`../../examples/targets/${name}.json`);
    expect(validateTarget(fixture), ajv.errorsText(validateTarget.errors)).toBe(true);
    expect(() => createDefaultTargetClientRegistry().resolve(fixture)).not.toThrow();
  });

  it.each([
    ["missing configuration", { adapter: "mcp" }],
    ["unknown adapter", { adapter: "other", config: validStdio }],
    ["unknown transport", { adapter: "mcp", config: { transport: "sse", url: validHttp.url } }],
    ["stdio field in HTTP config", { adapter: "mcp", config: { ...validHttp, command: "server" } }],
    [
      "HTTP fields in stdio config",
      {
        adapter: "mcp",
        config: { ...validStdio, url: validHttp.url, headerEnv: validHttp.headerEnv },
      },
    ],
    [
      "envFrom in HTTP config",
      { adapter: "mcp", config: { ...validHttp, envFrom: validStdio.envFrom } },
    ],
    ["empty envFrom key", { adapter: "mcp", config: { ...validStdio, envFrom: { "": "TOKEN" } } }],
    ["empty envFrom value", { adapter: "mcp", config: { ...validStdio, envFrom: { TOKEN: "" } } }],
    [
      "non-string mapped header",
      { adapter: "mcp", config: { ...validHttp, headerEnv: { Authorization: 42 } } },
    ],
    ["invalid URL", { adapter: "mcp", config: { ...validHttp, url: "invalid" } }],
  ])("rejects a target with %s", (_name, fixture) => {
    expect(validateTarget(fixture)).toBe(false);
    expect(() => createDefaultTargetClientRegistry().resolve(fixture)).toThrow();
  });

  it("validates target mappings without resolving or adding environment values", () => {
    vi.stubEnv(validStdio.envFrom.CHILD_TOKEN, undefined);
    vi.stubEnv(validHttp.headerEnv.Authorization, "fixture-value-that-must-not-appear");
    try {
      for (const config of [validStdio, validHttp]) {
        const input = { adapter: "mcp", config };
        const original = structuredClone(input);
        expect(validateTarget(input), ajv.errorsText(validateTarget.errors)).toBe(true);
        expect(input).toEqual(original);
        expect(mcpTargetConfigSchema.parse(config)).toEqual(original.config);
        expect(() => createDefaultTargetClientRegistry().resolve(input)).not.toThrow();
      }
      expect(JSON.stringify(generateConfigSchemas())).not.toContain(
        "fixture-value-that-must-not-appear",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
