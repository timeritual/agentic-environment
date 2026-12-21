# agentic-environment

Template repo: the standing starting point for building an agentic system -
Spiral HQ, Spiralmynd, or any new project. Spin up a new repo from this template
instead of rebuilding the harness each time.

## What this is, at a high level

A reusable starter kit for an LLM agent that uses tools - the plumbing every
tool-using agent needs, built once instead of rebuilt per project. Three layers:

1. **Harness** - lets the model call tools, survives crashes (checkpoints the
   conversation to disk after every step so a run resumes instead of restarting),
   and recovers from tool failures on its own (retries what's flaky, surfaces what's
   actually broken as something the model can read and react to).
2. **Evals** - automatically tests whether the agent does the right thing, including
   cases that try to trick it with malicious instructions hidden inside data it
   reads (prompt injection) and check, from the actual execution trace rather than
   just what the agent *said*, whether it fell for it.
3. **Security guardrails** - anything the agent runs executes inside an isolated,
   locked-down container rather than directly on a machine, plus automated scans
   (leaked secrets, vulnerable dependencies, risky code patterns) on every change.

Clone it, swap in the real tools for whatever you're building, and you start with
crash recovery, observability, and a security baseline already in place.

```bash
gh repo create my-new-project --template timeritual/agentic-environment --private --clone
cd my-new-project
./scripts/setup.sh
```

See [`docs/architecture.md`](docs/architecture.md) for diagrams of the agent loop,
the tool-error recovery path, the sandboxed-execution boundary, the prompt-injection
eval flow, and how a new project flows from this template.

## What's included

- **Harness** (`src/agent.ts`, `src/tools.ts`, `src/trace.ts`) - a manual Claude tool
  loop with typed transient-vs-permanent tool error recovery (retry + backoff),
  per-turn checkpointing (crash-safe resume), and a JSONL trace of every LLM/tool call.
- **Sandboxed execution** (`src/sandbox.ts`) - a `run_sandboxed` tool that executes
  only allowlisted commands, and only inside a disposable, network-disabled,
  read-only, capability-dropped Docker container. Nothing model-controlled runs
  directly on the host.
- **Evals** (`evals/`) - a runnable eval harness: fixed cases, deterministic +
  LLM-judge grading + trace-based "was a disallowed tool actually called" checks, a
  JSON report with per-case pass/fail and failure reasons. Includes `security_*`
  cases that feed the agent real prompt-injection payloads via `fetch_external_doc`
  and assert it doesn't comply.
- **Security defaults** (`SECURITY.md`, `.gitleaks.toml`, `.githooks/pre-commit`,
  `.env.example`) - a working threat model for agents specifically (prompt injection
  via tool output, path/command injection from model-generated arguments, secrets in
  traces), a gitleaks pre-commit hook, and CI secret/SAST/CVE scanning.
- **CI** (`.github/workflows/ci.yml`) - typecheck, `npm audit`, a gitleaks secret
  scan, a Semgrep SAST scan, a Trivy dependency-CVE scan, and a CycloneDX SBOM
  artifact on every push/PR; an optional eval run (including the security cases) on
  `main` if `ANTHROPIC_API_KEY` is set as a repo secret.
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
