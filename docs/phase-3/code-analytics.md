# Phase 3 code analytics: cloc and lizard, before and after

Both tools were run on the same files at the `phase-2` tag (before) and at the
Phase 3 code (after: Thomas's replay branch plus per task budgets). cloc 2.12
counts code lines (no blanks or comments). lizard 1.26.1 reports cyclomatic
complexity (CCN) per function; the repo treats CCN above 15 as a hotspot.
"n/a" means the file does not exist at `phase-2`.

Reproduce: `pip install lizard`, `npm i -g cloc`, then run
`cloc --json FILE` and `lizard --csv FILE` on each file at both commits.

## Per file results

| Group | File | LOC p2 | LOC p3 | Funcs p2 | Funcs p3 | Avg CCN p2 | Avg CCN p3 | Max CCN p2 | Max CCN p3 | CCN>15 p2 | CCN>15 p3 |
| P2 | backend/local/compaction.ts | 778 | 778 | 44 | 44 | 4.11 | 4.11 | 16 | 16 | 1 | 1 |
| P2 | backend/local/compaction.ts | 778 | 778 | 44 | 44 | 4.11 | 4.11 | 16 | 16 | 1 | 1 |
| P2 | backend/local/compaction-facts.ts | 302 | 302 | 21 | 21 | 4.81 | 4.81 | 20 | 20 | 1 | 1 |
| P2 | backend/local/local-backend.ts | 924 | 924 | 40 | 40 | 3.77 | 3.77 | 23 | 23 | 1 | 1 |
| P2 | backend/local/local-message.ts | 107 | 107 | 2 | 2 | 3.50 | 3.50 | 6 | 6 | 0 | 0 |
| P2 | backend/local/transcript-search-index.ts | 372 | 372 | 18 | 18 | 4.39 | 4.39 | 12 | 12 | 0 | 0 |
| P2 | backend/local/transcript-search.ts | 541 | 541 | 56 | 56 | 3.27 | 3.27 | 20 | 20 | 1 | 1 |
| P2 | backend/message-search.ts | 56 | 56 | 3 | 3 | 5.00 | 5.00 | 9 | 9 | 0 | 0 |
| P2 | cli/app/use-conversation-loop.ts | 2391 | 2391 | 64 | 64 | 6.55 | 6.55 | 288 | 288 | 1 | 1 |
| P2 | cli/commands/registry.ts | 653 | 653 | 67 | 67 | 1.27 | 1.27 | 9 | 9 | 0 | 0 |
| P2 | cli/components/EventMessage.tsx | 122 | 122 | 1 | 1 | 12.00 | 12.00 | 12 | 12 | 0 | 0 |
| P2 | cli/components/ToolCallMessageRich.tsx | 844 | 844 | 19 | 19 | 10.68 | 10.68 | 92 | 92 | 2 | 2 |
| P2 | cli/helpers/accumulator.ts | 1232 | 1196 | 41 | 37 | 8.44 | 8.97 | 123 | 123 | 3 | 3 |
| P2 | cli/helpers/backfill.ts | 373 | 373 | 11 | 11 | 9.00 | 9.00 | 71 | 71 | 1 | 1 |
| P2 | cli/helpers/compaction-stats-display.ts | 72 | 72 | 4 | 4 | 4.75 | 4.75 | 10 | 10 | 0 | 0 |
| P2 | cli/helpers/permission-explanation-display.ts | 22 | 22 | 1 | 1 | 4.00 | 4.00 | 4 | 4 | 0 | 0 |
| P2 | permissions/checker.ts | 770 | 770 | 16 | 16 | 9.38 | 9.38 | 48 | 48 | 2 | 2 |
| P2 | permissions/explanation.ts | 122 | 146 | 10 | 10 | 3.90 | 4.60 | 11 | 11 | 0 | 0 |
| P2 | tools/manager.ts | 2156 | 2156 | 125 | 125 | 3.71 | 3.71 | 52 | 52 | 4 | 4 |
| P3 | backend/local/local-store.ts | 2990 | 2990 | 164 | 164 | 3.92 | 3.92 | 24 | 24 | 3 | 3 |
| P3 | backend/dev/provider-turn-executor.ts | 489 | 478 | 27 | 28 | 3.81 | 3.39 | 18 | 18 | 2 | 1 |
| P3 | backend/local/local-executor-factory.ts | 70 | 73 | 2 | 2 | 2.50 | 2.50 | 4 | 4 | 0 | 0 |
| P3 | cli/subcommands/router.ts | 152 | 155 | 4 | 4 | 17.00 | 17.25 | 38 | 39 | 2 | 2 |
| NEW | backend/local/run-replay.ts | n/a | 256 | n/a | 11 | n/a | 3.00 | n/a | 11 | n/a | 0 |
| NEW | cli/subcommands/replay.ts | n/a | 56 | n/a | 2 | n/a | 6.00 | n/a | 11 | n/a | 0 |
| NEW | utils/local-audit-events.ts | n/a | 49 | n/a | 2 | n/a | 3.00 | n/a | 3 | n/a | 0 |
| NEW | backend/local/budgeted-turn-executor.ts | n/a | 214 | n/a | 19 | n/a | 2.42 | n/a | 7 | n/a | 0 |
| NEW | backend/local/task-budget-settings.ts | n/a | 87 | n/a | 3 | n/a | 6.00 | n/a | 8 | n/a | 0 |
| NEW | backend/local/task-budget-tracker.ts | n/a | 162 | n/a | 10 | n/a | 3.20 | n/a | 7 | n/a | 0 |
| NEW | cli/helpers/event-status-lines.ts | n/a | 55 | n/a | 5 | n/a | 4.20 | n/a | 7 | n/a | 0 |
| NEW | backend/local/replay-redaction.ts | n/a | 58 | n/a | 7 | n/a | 1.43 | n/a | 3 | n/a | 0 |

Groups: **P2** files changed in Phase 2, **P3** existing files changed in
Phase 3, **NEW** files added in Phase 3.

## New feature files at a glance

| Feature | Files | Code lines | Functions | Avg CCN | Max CCN | Functions over CCN 15 |
|---|---|---|---|---|---|---|
| Agent run replay and audit export | 4 | 419 | 22 | 2.77 | 11 | 0 |
| Per task resource budgets | 4 | 518 | 37 | 3.16 | 8 | 0 |

## Complexity hotspots and how each was addressed

Every function above CCN 15 in these files predates Phase 3. One was removed
from the hotspot list (`createUsageStatisticsChunk`), and the only one that
grew is `runSubcommand`, from 38 to 39 for the one new `replay` route.

| Function (file) | CCN before → after | How it was addressed |
|---|---|---|
| anonymous loop (use-conversation-loop.ts) | 288 → 288 | Upstream TUI loop. Budgets live in the backend executor, so this loop was not touched |
| `onChunk` (accumulator.ts) | 123 → 123 | Budget events reuse the status line path; retry formatting moved to `event-status-lines.ts`, cutting the file from 1,232 to 1,196 code lines |
| `getResultElement` (ToolCallMessageRich.tsx) | 92 → 92 | Not touched in Phase 3 |
| `backfillBuffers` (backfill.ts) | 71 → 71 | Not touched in Phase 3 |
| `checkPermissionForEngine` (checker.ts) | 48 → 48 | Replay records permission decisions in `explanation.ts`, outside the checker |
| `createUsageStatisticsChunk` (provider-turn-executor.ts) | 17 → 6 | Adding `cost_usd` first pushed it to 20, so the chain of optional fields was replaced by a `definedNumberFields` helper, taking it below the hotspot line |
| `runSubcommand` (router.ts) | 38 → 39 | One added case for `letta replay`; the command body lives in `replay.ts` |

Design choices that kept new code simple: the budget rules sit in a pure,
clock injected `TaskBudgetTracker` (max CCN 7) that is unit tested without a
model, and the executor wrapper only meters chunks and delegates decisions.
