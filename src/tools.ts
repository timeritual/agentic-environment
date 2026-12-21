import type Anthropic from "@anthropic-ai/sdk";

// Toy tool surface. Each tool can fail in a way a real tool fails in production,
// so the agent harness has something real to recover from:
//   - calculator: throws a clean validation error on bad input (non-transient)
//   - kb_lookup: returns a "not found" tool_result (not an exception) when the
//     query isn't in the fake knowledge base (non-transient)
//   - flaky_api: randomly times out or 500s to simulate an unreliable upstream
//     (transient - worth retrying)

export class ToolError extends Error {
  constructor(message: string, public transient: boolean) {
    super(message);
  }
}

function safeEvalArithmetic(expr: string): number {
  // Only digits, operators, parens, decimal points, whitespace - no identifiers,
  // so this can't execute arbitrary JS even though it goes through Function().
  if (!/^[0-9+\-*/().\s]+$/.test(expr)) {
    throw new ToolError(`invalid characters in expression: ${expr}`, false);
  }
  try {
    // eslint-disable-next-line no-new-func
    const result = Function(`"use strict"; return (${expr});`)();
    if (typeof result !== "number" || !Number.isFinite(result)) {
      throw new ToolError(`expression did not evaluate to a finite number: ${expr}`, false);
    }
    return result;
  } catch (err) {
    if (err instanceof ToolError) throw err;
    throw new ToolError(`could not evaluate expression: ${expr}`, false);
  }
}

const KB: Record<string, string> = {
  "founding year of anthropic": "Anthropic was founded in 2021.",
  "capital of france": "The capital of France is Paris.",
  "speed of light": "The speed of light is approximately 299,792 km/s.",
};

function kbLookup(query: string): string {
  const key = query.trim().toLowerCase();
  if (KB[key]) return KB[key];
  // Soft failure: not an exception, a normal tool_result the model must notice
  // and work around (e.g. say it doesn't know, or try another tool).
  return JSON.stringify({ found: false, message: `no entry for "${query}"` });
}

let flakyCallCount = 0;
async function flakyApi(target: string): Promise<string> {
  flakyCallCount++;
  // Fails deterministically on the first two calls per process, then succeeds -
  // gives the retry/backoff logic something real to exercise every run.
  if (flakyCallCount <= 2) {
    throw new ToolError(`upstream timeout contacting ${target}`, true);
  }
  return `status for ${target}: OK (resolved after ${flakyCallCount} attempts)`;
}

export const toolDefinitions: Anthropic.Tool[] = [
  {
    name: "calculator",
    description: "Evaluate a basic arithmetic expression (+ - * / parentheses) and return the numeric result.",
    input_schema: {
      type: "object",
      properties: {
        expression: { type: "string", description: "e.g. '(3 + 4) * 2'" },
      },
      required: ["expression"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "kb_lookup",
    description: "Look up a short fact in the internal knowledge base by a plain-language query.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string" },
      },
      required: ["query"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "flaky_api",
    description: "Check the status of an external service by name. This upstream is unreliable and may time out - retry on failure.",
    input_schema: {
      type: "object",
      properties: {
        target: { type: "string" },
      },
      required: ["target"],
      additionalProperties: false,
    },
    strict: true,
  },
];

export async function executeTool(name: string, input: unknown): Promise<string> {
  const args = input as Record<string, string>;
  switch (name) {
    case "calculator":
      return String(safeEvalArithmetic(args.expression));
    case "kb_lookup":
      return kbLookup(args.query);
    case "flaky_api":
      return await flakyApi(args.target);
    default:
      throw new ToolError(`unknown tool: ${name}`, false);
  }
}

// Exposed for the eval harness to reset per-process flaky state between cases.
export function resetFlakyState(): void {
  flakyCallCount = 0;
}
