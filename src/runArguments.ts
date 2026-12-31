import type { ReportFormat } from "./scenarioCommand.js";

export type RunArguments =
  | { ok: true; path: string; format: ReportFormat; target?: string }
  | { ok: false; error: string; format: ReportFormat };

export function parseRunArguments(args: string[]): RunArguments {
  return parseScenarioArguments("run", args);
}

export function parseScenarioArguments(command: "run" | "validate", args: string[]): RunArguments {
  const acceptsReport = command === "run";
  const reportIndex = acceptsReport ? args.lastIndexOf("--report") : -1;
  const selectedReport = reportIndex === -1 ? undefined : args[reportIndex + 1];
  let format: ReportFormat =
    selectedReport === "json" || selectedReport === "junit" ? selectedReport : "console";
  let path: string | undefined;
  let target: string | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (acceptsReport && argument === "--report") {
      const value = args[index + 1];
      if (value !== "console" && value !== "json" && value !== "junit") {
        return { ok: false, error: "--report must be console, json, or junit", format };
      }

      format = value;
      index += 1;
      continue;
    }
    if (argument === "--target") {
      if (target !== undefined) {
        return { ok: false, error: "--target may only be specified once", format };
      }
      const value = args[index + 1];
      if (value === undefined || value.startsWith("-")) {
        return { ok: false, error: "--target requires a configuration file", format };
      }
      target = value;
      index += 1;
      continue;
    }

    if (argument?.startsWith("-")) {
      return { ok: false, error: `Unknown ${command} option: ${argument}`, format };
    }

    if (path !== undefined) {
      return { ok: false, error: `Unexpected ${command} argument: ${argument}`, format };
    }

    path = argument;
  }

  if (!path) {
    const reportOption = acceptsReport ? " [--report console|json|junit]" : "";
    return {
      ok: false,
      error: `Missing scenario file. Usage: mcp-failure-lab ${command} <file>${reportOption} [--target file]`,
      format,
    };
  }

  return { ok: true, path, format, ...(target === undefined ? {} : { target }) };
}
