import { runAgent } from "./agent.js";

async function main() {
  const args = process.argv.slice(2);
  const resume = args.includes("--resume");
  const runIdFlagIndex = args.indexOf("--run-id");
  const runId = runIdFlagIndex >= 0 ? args[runIdFlagIndex + 1] : undefined;
  const prompt = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--run-id").join(" ");

  if (!resume && !prompt) {
    console.error("usage: npm run agent -- \"your question\" [--run-id id] [--resume]");
    process.exit(1);
  }

  const result = await runAgent(prompt, { runId, resume });
  console.log("\n--- final answer ---");
  console.log(result.finalText);
  console.log(`\n(run ${result.runId}, ${result.iterations} iterations, stop_reason=${result.stopReason})`);
  console.log(`trace: ${result.tracePath}`);
}

main().catch((err) => {
  console.error("agent run failed:", err.message ?? err);
  console.error("re-run with --resume to continue from the last checkpoint");
  process.exit(1);
});
