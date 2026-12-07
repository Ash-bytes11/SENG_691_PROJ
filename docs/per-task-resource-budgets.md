# Per task resource budgets

Per task resource budgets stop a runaway agent before it burns through tokens,
tool calls or time. They apply to the local backend (`letta --backend local`).

A **task** is one user prompt plus every model step and tool call the agent
makes to answer it. Approving a tool and sending its result continues the same
task; typing a new message starts a fresh task with a fresh budget.

## Limits and defaults

Defaults are written to the `taskBudgets` block of `~/.letta/settings.json` the
first time a local task runs. Edit that block to change them. Set a limit to
`0` or `null` to turn it off, or set `enabled` to `false` to turn budgets off.

```json
"taskBudgets": {
  "enabled": true,
  "maxInputTokens": 2000000,
  "maxOutputTokens": 100000,
  "maxToolCalls": 100,
  "maxRunTimeSeconds": 1800,
  "warnAtFraction": 0.75
}
```

| Limit | What is counted |
|---|---|
| `maxInputTokens` | Prompt tokens summed over every model step in the task |
| `maxOutputTokens` | Completion tokens summed over every model step |
| `maxToolCalls` | Tool calls the model requested during the task |
| `maxRunTimeSeconds` | Wall clock time since the task's first model step |

Invalid values (negative numbers, text) fall back to the default for that
field, so a typo never silently removes protection.

## What the user sees

* **Warning at 75%.** The first time any limit passes `warnAtFraction`, the
  terminal shows a line such as
  `⚠ Task budget: 75% of the tool call limit used (75 of 100). The task stops at 100%.`
  Each limit warns once per task.
* **Hard stop at 100%.** The step that crossed the limit is allowed to finish,
  so no tool call or reply is cut in half. The next model call is replaced by
  a short reply that states the exact limit, usage and setting to change, and
  the turn ends normally (`end_turn`). Sending a new message starts a new task.
* **Estimated cost** is added to warnings and stops only when the model has
  catalog pricing. Local models (Ollama, LM Studio, llama.cpp) report no price,
  so no cost is shown for them.

## Audit and replay

Every hard stop appends a `budget_stop` event (limit, used, max, reason,
timestamp) to the conversation's `audit-events.jsonl`. `letta replay` reads that
file, so budget stops appear in the run timeline and in the JSON and HTML
exports next to permission decisions and compaction events.

## How it fits

`BudgetedTurnExecutor` wraps the provider turn executor in
`local-executor-factory.ts`, so the TUI, headless mode and the websocket
listener all get the same enforcement without changes to any of them.

* Input tokens come from the step's `usage_statistics.context_tokens`, the same
  number adaptive compaction uses (provider usage via
  `contextTokensFromLocalUsage`, or compaction's estimator when the provider
  reports none), minus that step's completion tokens. Budgets and compaction
  therefore always agree on usage.
* Budget state lives in memory per conversation and resets for each new task.

| File | Purpose |
|---|---|
| `src/backend/local/task-budget-settings.ts` | Defaults, validation and loading of the `taskBudgets` settings block |
| `src/backend/local/task-budget-tracker.ts` | Pure, clock injected counter that decides warnings and hard stops |
| `src/backend/local/budgeted-turn-executor.ts` | Executor wrapper that meters each step, emits warnings, enforces stops and writes the audit event |
| `src/cli/helpers/event-status-lines.ts` | Terminal status lines for budget and retry events (moved out of `accumulator.ts`) |
