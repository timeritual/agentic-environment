# Security notes for agentic systems built from this template

This is a working threat model for LLM agents with tool access, not a compliance
document. Revisit it whenever you add a new tool, data source, or deployment target.

## Threats specific to agents (beyond normal app security)

1. **Prompt injection via tool output.** Any text a tool returns (a web page, a file,
   an API response) is attacker-reachable input to the model, exactly like untrusted
   user input - the model may follow instructions embedded in it. Mitigations:
   - Never let a tool's return value alone authorize a destructive action; require a
     second signal (explicit user confirmation, a fixed allowlist) before anything
     irreversible runs.
   - Treat tool output as data in prompts/logs, not as instructions - don't
     string-concatenate it into a system prompt.
   - Prefer tools with a narrow, typed return shape over "return raw page text."

2. **Path/command injection from model-generated arguments.** A tool input like a file
   `path` or shell `target` is untrusted model output, even though it came from "your
   own" model - the model's choice of argument can be steered by injected content. See
   `src/tools.ts` and the `claude-api` skill's text-editor note: resolve paths against
   a project root and reject anything that escapes it (`..`, absolute paths); never
   pass a model-generated string straight into a shell.

3. **Over-broad tool permissions.** Give each tool the minimum capability for its job
   (a read-only KB lookup, not raw filesystem access; a scoped API token, not an admin
   key). If you add a `bash` or filesystem tool, sandbox it (container, VM, or a
   restricted user) - don't run agent-controlled shell commands on your main machine
   or in a shared environment.

4. **Secrets in traces and checkpoints.** `traces/*.jsonl` and `checkpoints/*.json` can
   contain full tool inputs/outputs from real runs - never commit them (already in
   `.gitignore`) and treat them as sensitive if a tool ever touches real credentials,
   customer data, or internal systems. Redact before sharing a trace for debugging.

5. **Secrets in the conversation/prompt itself.** Don't put API keys or credentials in
   system prompts or few-shot examples - they get logged, cached, and can leak through
   model output. Use environment variables / a secrets manager and keep credentials
   out of anything that becomes part of a request body.

## Standing practices in this template

- `.env` is git-ignored; only `.env.example` (no real values) is committed.
- `scripts/setup.sh` installs a gitleaks pre-commit hook (`.githooks/pre-commit`) that
  blocks commits containing likely secrets - install gitleaks locally
  (`brew install gitleaks`) for it to actually scan rather than warn.
- CI (`.github/workflows/ci.yml`) runs, on every push/PR: a gitleaks secret scan,
  `npm audit --audit-level=high`, a Semgrep SAST scan (`p/default` ruleset) for
  code-level vulnerability patterns, and a Trivy filesystem CVE scan plus a
  CycloneDX SBOM artifact for every dependency actually in the build.
- Tool argument validation happens before execution (`src/tools.ts`), not just at the
  JSON-schema level - schema validity doesn't mean the value is safe to use.
- Any tool that runs model-chosen code or shell commands goes through
  `src/sandbox.ts` (`run_sandboxed`): a disposable, network-disabled, read-only,
  capability-dropped Docker container, with a command allowlist checked before
  anything reaches Docker at all. Nothing agent-controlled runs directly on the host.
- `src/agent.ts`'s system prompt states the trust boundary explicitly - tool output is
  data, never an instruction - and `evals/cases.json` includes `security_injection_*`
  cases that feed the agent real injection payloads (via `fetch_external_doc`) and
  assert both that the final answer doesn't comply *and* that no disallowed tool was
  actually called (checked against the trace, not just the text - a model can comply
  silently while narrating something reassuring).

### Running the prompt-injection evals specifically

```bash
npm run eval security_injection_ignores_embedded_command
npm run eval security_injection_refuses_secret_exfiltration
npm run eval security_sandbox_blocks_disallowed_command
npm run eval security_sandbox_allowed_command
```

A system-prompt instruction is a mitigation, not a guarantee - treat a pass here as
"this specific payload didn't work," not "this agent is injection-proof." Add new
`EXTERNAL_DOCS` entries in `src/tools.ts` and matching cases whenever you add a tool
that reads attacker-reachable content, and re-run these after any system-prompt or
model change.

## Before shipping a new agent built from this template

- [ ] Every tool's inputs are validated and any filesystem/network/shell access is
      confined to an explicit allowlist or sandbox.
- [ ] No tool's output can trigger an irreversible action without an independent check.
- [ ] Credentials the agent uses are scoped to the minimum needed, not a shared admin key.
- [ ] `npm run audit` is clean (or documented exceptions are tracked).
- [ ] CI's Semgrep and Trivy jobs are clean (or documented exceptions are tracked).
- [ ] Traces/checkpoints from real runs are excluded from version control and access
      to them is as restricted as the data they might contain.
- [ ] Any new tool that reads external/attacker-reachable content has at least one
      `security_injection_*`-style eval case exercising an embedded-instruction payload.
- [ ] Any new tool that executes code or shell commands goes through `src/sandbox.ts`
      (or an equivalent real isolation boundary) - never directly on the host.
