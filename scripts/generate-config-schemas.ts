import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { format, resolveConfig } from "prettier";
import { z } from "zod";

import { faultDefinitions } from "../src/faultDefinitions.js";
import { scenarioSchema } from "../src/scenarioConfig.js";
import {
  MCP_TARGET_ADAPTER,
  mcpTargetConfigSchema,
  targetFileSchema,
} from "../src/targetConfig.js";

const schemaDirectory = new URL("../schemas/v1/", import.meta.url);
const schemaBaseUrl =
  "https://raw.githubusercontent.com/anilloutombam/mcp-failure-lab/main/schemas/v1/";

function describeSchema(filename: string, title: string, schema: z.ZodType) {
  return z.toJSONSchema(schema.meta({ title, $id: schemaBaseUrl + filename }), {
    target: "draft-7",
    io: "input",
    reused: "ref",
  });
}

export function generateConfigSchemas() {
  const callSchema = scenarioSchema.shape.call;
  const faultCallSchema = z.union(
    Object.entries(faultDefinitions).map(([name, fault]) =>
      callSchema.extend({
        tool: z.literal(name).describe(fault.description),
        args: fault.inputSchema.strict(),
      }),
    ),
  );
  const faultScenarioSchema = scenarioSchema.extend({
    call: faultCallSchema,
    observe: scenarioSchema.shape.observe.unwrap().extend({ call: faultCallSchema }).optional(),
  });
  const mcpTargetFileSchema = targetFileSchema.extend({
    adapter: z.literal(MCP_TARGET_ADAPTER),
    config: mcpTargetConfigSchema,
  });

  return {
    "scenario.schema.json": describeSchema(
      "scenario.schema.json",
      "MCP Failure Lab scenario",
      scenarioSchema,
    ),
    "fault-scenario.schema.json": describeSchema(
      "fault-scenario.schema.json",
      "MCP Failure Lab scenario for bundled tools",
      faultScenarioSchema,
    ),
    "target.schema.json": describeSchema(
      "target.schema.json",
      "MCP Failure Lab target",
      mcpTargetFileSchema,
    ),
  };
}

async function writeSchemas(): Promise<void> {
  await mkdir(schemaDirectory, { recursive: true });
  for (const [filename, schema] of Object.entries(generateConfigSchemas())) {
    const path = fileURLToPath(new URL(filename, schemaDirectory));
    const options = await resolveConfig(path);
    const json = await format(JSON.stringify(schema), { ...options, parser: "json" });
    await writeFile(path, json, "utf8");
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await writeSchemas();
}
