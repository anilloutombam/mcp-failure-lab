import { z } from "zod";

import { faultDefinitions, type FaultDefinition } from "./faultDefinitions.js";
import type { ScenarioCommandOutput } from "./scenarioCommand.js";

function getFaultCatalog() {
  const names = Object.keys(faultDefinitions) as (keyof typeof faultDefinitions)[];
  return {
    schemaVersion: 1,
    faults: names.sort().map((name) => {
      const definition: FaultDefinition = faultDefinitions[name];
      const { description, inputSchema, transports, limits, notes } = definition;
      return {
        name,
        description,
        transports,
        parameters: z.toJSONSchema(inputSchema, { io: "input", target: "draft-7" }),
        limits: limits ?? {},
        notes,
      };
    }),
  };
}

function formatFaults(catalog: ReturnType<typeof getFaultCatalog>): string {
  return catalog.faults
    .map(({ name, description, transports, parameters, limits, notes }) => {
      const lines = [`${name} [${transports.join(", ")}] — ${description}`];
      if (notes !== undefined) lines.push(`  ${notes}`);

      for (const [parameter, schema] of Object.entries(parameters.properties ?? {})) {
        const {
          type = "value",
          minimum,
          maximum,
          enum: choices,
          default: defaultValue,
        } = typeof schema === "object"
          ? schema
          : { type: schema ? "any value" : "no allowed values" };

        const details = [parameters.required?.includes(parameter) ? "required" : "optional"];
        if (minimum !== undefined) details.push(`min ${minimum}`);
        if (maximum !== undefined) details.push(`max ${maximum}`);
        if (choices !== undefined) details.push(`one of ${choices.join(", ")}`);
        if (defaultValue !== undefined) details.push(`default ${JSON.stringify(defaultValue)}`);
        lines.push(`  ${parameter}: ${type} (${details.join(", ")})`);
      }

      const limitEntries = Object.entries(limits);
      if (limitEntries.length > 0) {
        lines.push(`  Limits: ${limitEntries.map(([key, value]) => `${key}=${value}`).join(", ")}`);
      }

      return lines.join("\n");
    })
    .join("\n\n");
}

export function runFaultsCommand(args: string[], output: ScenarioCommandOutput): number {
  const json = args.length === 1 && args[0] === "--json";
  if (args.length !== 0 && !json) {
    output.writeError("Usage: mcp-failure-lab faults [--json]");
    return 1;
  }

  const catalog = getFaultCatalog();
  output.write(json ? JSON.stringify(catalog, null, 2) : formatFaults(catalog));
  return 0;
}
