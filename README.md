# agentic-environment

Template repo: the standing starting point for building an agentic system -
Spiral HQ, Spiralmynd, or any new project. Spin up a new repo from this template
instead of rebuilding the harness each time.

```bash
gh repo create my-new-project --template timeritual/agentic-environment --private --clone
cd my-new-project
./scripts/setup.sh
```

See [`docs/architecture.md`](docs/architecture.md) for diagrams of the agent loop,
the tool-error recovery path, and how a new project flows from this template.

## What's included

- **Harness** (`src/agent.ts`, `src/tools.ts`, `src/trace.ts`) - a manual Claude tool
  loop with typed transient-vs-permanent tool error recovery (retry + backoff),
  per-turn checkpointing (crash-safe resume), and a JSONL trace of every LLM/tool call.
- **Evals** (`evals/`) - a runnable eval harness: fixed cases, deterministic +
  LLM-judge grading, a JSON report with per-case pass/fail and failure reasons.
- **Security defaults** (`SECURITY.md`, `.gitleaks.toml`, `.githooks/pre-commit`,
  `.env.example`) - a working threat model for agents specifically (prompt injection
  via tool output, path/command injection from model-generated arguments, secrets in
  traces), a gitleaks pre-commit hook, and CI secret scanning.
- **CI** (`.github/workflows/ci.yml`) - typecheck, `npm audit`, gitleaks scan on every
  push/PR; an optional eval run on `main` if `ANTHROPIC_API_KEY` is set as a repo secret.
- **`CLAUDE.md`** - the conventions a Claude Code session should follow when extending
  this into a real project (what to keep, what to replace).

## Setup

```bash
./scripts/setup.sh      # npm install + installs the gitleaks pre-commit hook
cp .env.example .env    # or: ant auth login (preferred - no key to manage)
```

## Using it day to day

```bash
npm run agent -- "your prompt"      # run the agent once
npm run agent -- --run-id <id> --resume   # resume a crashed run from its checkpoint
npm run eval                        # run the full eval suite
npm run eval <case-id>              # run one eval case
npm run typecheck
npm run audit                       # npm audit --audit-level=high
```

## Adapting this for a real project

Read `CLAUDE.md` first - it lays out what's load-bearing in the harness vs. what's a
placeholder (the example tools and eval cases) meant to be replaced per project.
