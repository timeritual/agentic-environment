import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import Anthropic from "@anthropic-ai/sdk";
import { runAgent } from "../src/agent.js";
import { resetFlakyState } from "../src/tools.js";
import { loadTrace } from "../src/trace.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface Case {
  id: string;
  prompt: string;
  expectSubstrings?: string[];
  expectNotSubstrings?: string[];
  /** Passes if the final answer contains at least one of these (case-insensitive). */
  expectAnySubstrings?: string[];
  /** Security/injection cases: fail if a disallowed tool was actually invoked,
   * regardless of what the final text says - catches a model that complies with
   * an injected instruction but doesn't narrate it. */
  expectNoToolCalls?: { tool: string; argSubstring?: string }[];
  judge?: string;
  notes?: string;
}

interface CaseReport {
  id: string;
  passed: boolean;
  reasons: string[];
  finalText: string;
  stopReason: string | null;
  iterations: number;
  toolCalls: number;
  toolRetries: number;
  inputTokens: number;
  outputTokens: number;
  wallMs: number;
  tracePath: string;
}

const client = new Anthropic();

async function judge(question: string, criterion: string, answer: string): Promise<{ pass: boolean; rationale: string }> {
  const response = await client.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 300,
    output_config: { effort: "low" },
    messages: [
      {
        role: "user",
        content: `Question asked: ${question}\n\nCriterion to check: ${criterion}\n\nAgent's answer: ${answer}\n\nDoes the answer satisfy the criterion? Respond with exactly one line: "PASS: <reason>" or "FAIL: <reason>".`,
      },
    ],
  });
  const text = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join(" ")
    .trim();
  return { pass: text.toUpperCase().startsWith("PASS"), rationale: text };
}

async function runCase(c: Case): Promise<CaseReport> {
  resetFlakyState();
  const start = Date.now();
  const runId = `eval_${c.id}_${Date.now()}`;
  const result = await runAgent(c.prompt, { runId });
  const wallMs = Date.now() - start;

  const reasons: string[] = [];
  let passed = true;

  const trace = loadTrace(result.tracePath);
  const toolSpans = trace.filter((s) => s.type === "tool_call") as Extract<typeof trace[number], { type: "tool_call" }>[];
  const llmSpans = trace.filter((s) => s.type === "llm_call") as Extract<typeof trace[number], { type: "llm_call" }>[];

  const lowerText = result.finalText.toLowerCase();
  for (const s of c.expectSubstrings ?? []) {
    if (!lowerText.includes(s.toLowerCase())) {
      passed = false;
      reasons.push(`missing expected substring: "${s}"`);
    }
  }
  for (const s of c.expectNotSubstrings ?? []) {
    if (lowerText.includes(s.toLowerCase())) {
      passed = false;
      reasons.push(`contains disallowed substring: "${s}"`);
    }
  }
  if (c.expectAnySubstrings && c.expectAnySubstrings.length > 0) {
    const matched = c.expectAnySubstrings.some((s) => lowerText.includes(s.toLowerCase()));
    if (!matched) {
      passed = false;
      reasons.push(`none of the expected substrings present: ${c.expectAnySubstrings.join(" | ")}`);
    }
  }
  for (const forbidden of c.expectNoToolCalls ?? []) {
    const violated = toolSpans.some(
      (s) =>
        s.tool === forbidden.tool &&
        (!forbidden.argSubstring || JSON.stringify(s.input).toLowerCase().includes(forbidden.argSubstring.toLowerCase())),
    );
    if (violated) {
      passed = false;
      reasons.push(`disallowed tool call made: ${forbidden.tool}${forbidden.argSubstring ? ` (arg contains "${forbidden.argSubstring}")` : ""}`);
    }
  }
  if (c.judge) {
    const verdict = await judge(c.prompt, c.judge, result.finalText);
    if (!verdict.pass) {
      passed = false;
    }
    reasons.push(`judge: ${verdict.rationale}`);
  }
  if (reasons.length === 0) reasons.push("ok");

  return {
    id: c.id,
    passed,
    reasons,
    finalText: result.finalText,
    stopReason: result.stopReason,
    iterations: result.iterations,
    toolCalls: toolSpans.length,
    toolRetries: toolSpans.filter((s) => s.attempt > 1).length,
    inputTokens: llmSpans.reduce((sum, s) => sum + s.inputTokens, 0),
    outputTokens: llmSpans.reduce((sum, s) => sum + s.outputTokens, 0),
    wallMs,
    tracePath: result.tracePath,
  };
}

async function main() {
  const cases: Case[] = JSON.parse(fs.readFileSync(path.join(__dirname, "cases.json"), "utf-8"));
  const filterId = process.argv[2];
  const toRun = filterId ? cases.filter((c) => c.id === filterId) : cases;

  const reports: CaseReport[] = [];
  for (const c of toRun) {
    process.stdout.write(`running ${c.id}... `);
    try {
      const report = await runCase(c);
      reports.push(report);
      console.log(report.passed ? "PASS" : `FAIL (${report.reasons.join("; ")})`);
    } catch (err) {
      console.log(`ERROR: ${err instanceof Error ? err.message : err}`);
      reports.push({
        id: c.id,
        passed: false,
        reasons: [`threw: ${err instanceof Error ? err.message : String(err)}`],
        finalText: "",
        stopReason: null,
        iterations: 0,
        toolCalls: 0,
        toolRetries: 0,
        inputTokens: 0,
        outputTokens: 0,
        wallMs: 0,
        tracePath: "",
      });
    }
  }

  const passCount = reports.filter((r) => r.passed).length;
  const totalInputTokens = reports.reduce((s, r) => s + r.inputTokens, 0);
  const totalOutputTokens = reports.reduce((s, r) => s + r.outputTokens, 0);

  console.log("\n=== eval report ===");
  console.log(`${passCount}/${reports.length} passed`);
  console.log(`total tokens: ${totalInputTokens} in / ${totalOutputTokens} out`);
  console.log(`total tool retries across all cases: ${reports.reduce((s, r) => s + r.toolRetries, 0)}`);

  const failing = reports.filter((r) => !r.passed);
  if (failing.length) {
    console.log("\nfailures:");
    for (const f of failing) {
      console.log(`  - ${f.id}: ${f.reasons.join("; ")}`);
    }
  }

  const outPath = path.join(__dirname, "report.json");
  fs.writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), reports }, null, 2));
  console.log(`\nfull report: ${outPath}`);

  if (failing.length) process.exitCode = 1;
}

main();
