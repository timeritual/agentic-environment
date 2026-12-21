# Project conventions

This repo is a starting point for an agentic system, not a finished product. Treat
`src/tools.ts`'s example tools as placeholders to delete and replace.

## Harness conventions (don't change without a reason)

- **Tools throw `ToolError(message, transient)`** to distinguish retryable failures
  (network timeout, rate limit) from ones that aren't (bad input, not found). The
  agent loop in `src/agent.ts` retries transient errors with backoff and turns
  everything else into a `tool_result` the model reads - never let a tool throw a
  raw, untyped error if you want correct retry behavior.
- **Validate tool inputs before using them**, even though the SDK schema already
  constrains shape - a `path` or `target` argument is untrusted model output. See
  `SECURITY.md` before adding a tool that touches the filesystem, network, or shell.
- **Checkpoint after every turn, not just at the end.** `saveCheckpoint` writes the
  full message history; a crash mid-run should lose at most the turn in flight.
- **Every LLM call and tool call gets a trace span** (`src/trace.ts`). If you add a
  new kind of operation, add a span type for it rather than logging ad hoc.

## When extending this for a new project (Spiral HQ, Spiralmynd, etc.)

1. Replace the example tools in `src/tools.ts` with the project's real ones, keeping
   the `ToolError`/validation pattern.
2. Replace `evals/cases.json` with cases that matter for this project's actual tasks -
   don't just keep the generic calculator/KB examples.
3. Update the model if the task calls for it - default is `claude-opus-5-5`; see the
   `claude-api` skill before picking a different one (effort tuning, cost tradeoffs).
4. Run `scripts/setup.sh` once per clone to install the gitleaks pre-commit hook.
5. Keep `SECURITY.md`'s pre-ship checklist current for whatever tools get added.

## Model/SDK guidance

Any change touching the Claude API, SDK, or agent/tool-use patterns should go through
the `claude-api` skill rather than from memory - model IDs and API shapes drift.
