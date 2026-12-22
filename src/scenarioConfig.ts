import { z } from "zod";

const callSchema = z
  .object({
    tool: z.string().min(1),
    args: z.record(z.string(), z.unknown()),
  })
  .strict();

const resultExpectationSchema = z
  .object({
    isError: z.boolean().optional(),
    textContains: z.string().optional(),
    textBytes: z.number().int().nonnegative().optional(),
  })
  .strict();

const expectationSchema = z
  .object({
    outcome: z.enum(["success", "error", "timeout"]),
    maxDurationMs: z.number().nonnegative().optional(),
    result: resultExpectationSchema.optional(),
    progressValues: z
      .array(z.number().finite().nonnegative())
      .max(16)
      .describe("Expected progress sequence. Available with the built-in runner.")
      .optional(),
  })
  .strict();

export const scenarioSchema = z
  .object({
    name: z.string().min(1),
    protocolVersion: z
      .enum(["2025-11-25", "2026-07-28"])
      .describe(
        "Protocol version for the built-in runner. External targets negotiate their own version.",
      )
      .optional(),
    call: callSchema,
    timeoutMs: z.number().int().positive().optional(),
    expect: expectationSchema,
    observe: z
      .object({
        call: callSchema,
        timeoutMs: z.number().int().positive().optional(),
        expect: expectationSchema,
      })
      .strict()
      .optional(),
  })
  .strict();

export type ValidatedExpectation = z.infer<typeof expectationSchema>;
