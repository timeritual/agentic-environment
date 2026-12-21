import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

// Any tool that runs model-chosen code or shell commands needs real isolation,
// not just input validation - the model's choice of command is attacker-reachable
// the moment any tool output it reads could contain injected instructions (see
// SECURITY.md). Two supported options:
//
//   1. Anthropic's hosted code_execution_20260120 server tool - runs entirely on
//      Anthropic's infrastructure, no local container needed. Prefer this when the
//      task is "run some code", not "run on this machine" - see tool-use.md's Code
//      Execution section in the claude-api skill for wiring it in directly as a
//      server tool (no `run()` / executeTool handling needed).
//   2. This local Docker sandbox - for when the tool genuinely needs to touch local
//      files or a local toolchain. Every invocation is a fresh, disposable container:
//      no network, read-only root filesystem, dropped capabilities, a CPU/memory
//      cap, and a hard wall-clock timeout. Never run model-chosen commands directly
//      on the host, even "just for a template."

const SANDBOX_IMAGE = "node:22-slim";
const TIMEOUT_MS = 10_000;

// A command allowlist, not a denylist - denylists miss the next bypass (`rm` blocked
// but `python -c "import os; os.remove(...)"` isn't). Extend deliberately per project;
// never pass the model's full command string straight to a shell.
const ALLOWED_COMMANDS = new Set(["echo", "cat", "ls", "wc", "node"]);

export class SandboxError extends Error {
  constructor(message: string, public transient: boolean) {
    super(message);
  }
}

async function dockerAvailable(): Promise<boolean> {
  try {
    await execFileAsync("docker", ["info"], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export async function runSandboxedCommand(command: string, args: string[]): Promise<string> {
  if (!ALLOWED_COMMANDS.has(command)) {
    throw new SandboxError(
      `command "${command}" is not on the sandbox allowlist (${[...ALLOWED_COMMANDS].join(", ")})`,
      false,
    );
  }
  if (!(await dockerAvailable())) {
    throw new SandboxError(
      "Docker is not available on this machine - either install/start Docker, or use Anthropic's hosted code_execution tool instead of this local sandbox (see src/sandbox.ts top comment).",
      false,
    );
  }

  try {
    const { stdout, stderr } = await execFileAsync(
      "docker",
      [
        "run",
        "--rm", // always clean up - no leftover containers
        "--network", "none", // no network access at all
        "--read-only", // root filesystem is immutable
        "--cap-drop", "ALL", // drop every Linux capability
        "--pids-limit", "64",
        "--memory", "256m",
        "--cpus", "0.5",
        "--tmpfs", "/tmp:size=16m", // writable scratch space only, capped and ephemeral
        SANDBOX_IMAGE,
        command,
        ...args,
      ],
      { timeout: TIMEOUT_MS },
    );
    return stderr ? `${stdout}\n[stderr]: ${stderr}` : stdout;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    // A timed-out or killed container is worth retrying once; anything else
    // (bad image, docker daemon hiccup mid-call) usually isn't.
    const transient = /timed out|ETIMEDOUT|signal/i.test(message);
    throw new SandboxError(`sandboxed command failed: ${message}`, transient);
  }
}
