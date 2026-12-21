# Architecture

Three diagrams: the agent's tool loop, the error-recovery path inside a single tool
call, and how a new project is spun up from this template. All render natively on
GitHub (Mermaid).

## 1. Agent tool loop

One run is a loop between the model and the tool executor, checkpointed after every
turn. `src/agent.ts` is the implementation; `src/trace.ts` emits a span at every
numbered step below.

```mermaid
flowchart TD
    A["User prompt"] --> B["messages = [user prompt]"]
    B --> C["client.messages.create<br/>(model, tools, messages)"]
    C -->|llm_call span| D{"stop_reason?"}
    D -->|"end_turn"| E["Done - return final text"]
    D -->|"tool_use"| F["Append assistant turn to messages"]
    F --> G["saveCheckpoint(messages, iteration)"]
    G --> H["For each tool_use block:<br/>runToolWithRecovery()"]
    H --> I["Append tool_result(s) to messages"]
    I --> J["saveCheckpoint(messages, iteration)"]
    J --> K{"iteration < MAX_ITERATIONS?"}
    K -->|yes| C
    K -->|no| E

    C -.->|"API throws<br/>(rate limit, network)"| L["saveCheckpoint + rethrow"]
    L --> M["process exits non-zero"]
    M -.->|"npm run agent -- --resume"| B
```

**Why checkpoint after both steps F and I, not just at the end:** a crash between
"model asked for a tool" and "tool result sent back" is the most likely place to lose
work on a long-running tool call. Checkpointing after each half-turn means `--resume`
replays nothing that already succeeded - it just continues the conversation from
exactly where messages left off.

## 2. Tool-call error recovery

Every tool call goes through `runToolWithRecovery`, which classifies the failure and
decides whether to retry, rather than letting any failure crash the loop or silently
return nothing.

```mermaid
flowchart TD
    A["Call tool(name, input)"] --> B{"Result?"}
    B -->|"success"| C["tool_call span: ok=true<br/>return tool_result"]
    B -->|"throws ToolError"| D{"transient?"}
    D -->|"no (bad input, not found)"| E["tool_call span: ok=false<br/>return tool_result(is_error=true)<br/>model sees the failure, adapts"]
    D -->|"yes (timeout, rate limit)"| F{"attempt < MAX_TOOL_RETRIES?"}
    F -->|"yes"| G["sleep(backoff)<br/>attempt++"]
    G --> A
    F -->|"no - retries exhausted"| E
```

**Why this matters for the harness, not just the tool:** the model never sees a raw
exception or a hung process - it always gets a `tool_result`, either a real answer or
a structured error it can reason about ("the lookup found nothing" vs. "try a
different approach"). That's the difference between an agent that recovers in
conversation and one that needs a human to restart it.

## 3. Spinning up a new project from this template

```mermaid
flowchart LR
    A["timeritual/agentic-environment<br/>(this repo, template)"] -->|"gh repo create --template"| B["new project repo<br/>(e.g. spiral-hq-agent)"]
    B --> C["./scripts/setup.sh<br/>(npm install + gitleaks hook)"]
    C --> D["Replace src/tools.ts<br/>with real tools"]
    D --> E["Replace evals/cases.json<br/>with real test cases"]
    E --> F["CLAUDE.md guides any<br/>Claude Code session<br/>working in the new repo"]
    F --> G["Ship, with CI running<br/>typecheck + audit + gitleaks<br/>on every push"]
```

Each new project keeps the same harness contract (checkpointing, typed tool errors,
tracing) so debugging one project transfers directly to debugging another - see
`CLAUDE.md` for what's load-bearing vs. what's a placeholder to replace.
