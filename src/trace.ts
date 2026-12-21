import fs from "fs";
import path from "path";

// Minimal observability layer: one JSON line per span, appended to a file per
// run. No OpenTelemetry backend required - this is the "can you tell why it
// failed" artifact, readable with plain `cat`/`jq` or the eval report below.

export type Span =
  | {
      type: "llm_call";
      runId: string;
      iteration: number;
      model: string;
      stopReason: string | null;
      inputTokens: number;
      outputTokens: number;
      latencyMs: number;
      ts: string;
    }
  | {
      type: "tool_call";
      runId: string;
      iteration: number;
      tool: string;
      input: unknown;
      ok: boolean;
      error?: string;
      transient?: boolean;
      attempt: number;
      latencyMs: number;
      ts: string;
    }
  | {
      type: "run_event";
      runId: string;
      event: "start" | "resume" | "end" | "error";
      detail?: string;
      ts: string;
    };

export class Tracer {
  private filePath: string;

  constructor(runId: string, dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, `${runId}.jsonl`);
  }

  write(span: Span): void {
    fs.appendFileSync(this.filePath, JSON.stringify(span) + "\n");
  }

  get path(): string {
    return this.filePath;
  }
}

export function loadTrace(filePath: string): Span[] {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Span);
}
