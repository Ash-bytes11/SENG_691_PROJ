# Phase 3 integration session

End-to-end check of the five Phase 3 changes on branch `feature/per-task-resource-budgets` (PR #10),
run on 2026-12-08 against one local-backend agent and conversation:

* agent `agent-local-02180477-d160-438d-ac77-c3cf92b8023d`
* conversation `local-conv-1`
* storage `.letta/phase3-local-backend` (not committed)

This is a **headless** run (`node letta.js -p ...`), not an interactive `make run` session. The earlier
interactive session's data was not on this machine and no ChatGPT login was available, so the whole
sequence was reproduced headless on a local Ollama model.

## What the evidence shows

| Change | Evidence | What it shows |
|---|---|---|
| Per task budgets | [budget-warning-stop.jsonl](budget-warning-stop.jsonl), [s1](figures/s1-budget-warning-stop.png) | With `maxToolCalls: 6`, a `budget_warning` event (5 of 6, 83%) arrives one step before the limit. A `budget_stop` event (6 of 6) then ends the task cleanly with `end_turn` and no further model call. |
| Per task budgets: recovery | [recovery.txt](recovery.txt), [s5](figures/s5-recovery.png) | A new message in the same conversation starts a fresh budget. It made 1 Read, raised no budget events and ended normally. |
| Adaptive compaction | [compaction.txt](compaction.txt), [s3](figures/s3-compaction.png) | Lowering the context window made the recovery message trigger compaction automatically, with no `/compact`. Each compaction reports tokens and messages before and after, a word budget explained against the window (`~2k of 30k tokens in use (7%)`) and 5 preserved facts (3 files, 2 requirements). |
| Faster search | [search.txt](search.txt), [s4](figures/s4-search.png) | `letta messages search --query "budget-demo"`, scoped to the conversation, returned 10 hits in 0.66 s, including process start. Hits include tool calls, a tool result and compaction summaries, so summarized history stays searchable. |
| Permission explanations | [replay.json](replay.json) (`permission_decision` events) | All 7 tool calls have a recorded decision and explanation: Reads `Allowed: Within working directory`, Write and Edit calls `Allowed: matched Write(<repo>/scratch/**) (CLI)` and `Edit(...)`, each with rule scope and evaluation path. |
| Replay and audit export | [replay.json](replay.json), [replay.html](replay.html), [replay.png](replay.png) | One 44-event timeline covering prompts, replies, 7 tool calls and results, 7 permission decisions, 4 compactions and 1 `budget_stop`, with 0 skipped lines. 15 redactions: the fake demo key appears only as `OPENAI_API_KEY=[REDACTED]` (13) and the git email as `<[REDACTED]>` (2). No real key, token or email address is present. Exported after rebasing onto `202228f` (email redaction), from the same saved session data. |

## Settings used for the evidence run

* Model `ollama/qwen3.5:9b` (reasoning `none`), Ollama 0.40.16
* Ollama on Radeon 780M via Vulkan: `OLLAMA_VULKAN=1` and `OLLAMA_IGPU_ENABLE=1` (user environment), 34/34 layers on GPU (`ollama ps`: 100% GPU)
* `LETTA_CODE_LOCAL_PROVIDER_TIMEOUT_MS=false`: on CPU only, the first prefill exceeded the 5 minute default
* `LETTA_LOCAL_BACKEND_DIR=<repo>/.letta/phase3-local-backend`
* `taskBudgets`: as in [settings-taskBudgets.json](settings-taskBudgets.json) (`maxToolCalls: 6`, all other limits default); reset to defaults (`maxToolCalls: 100`) afterwards ([s7](figures/s7-settings.png))
* Budget task: `--permission-mode standard --allowedTools "Write(<repo>/scratch/**),Edit(<repo>/scratch/**)"`, with absolute paths
* `model_settings.parallel_tool_calls: true`, unchanged. The model made one tool call per step, so no rerun with it turned off was needed.
* `model_settings.context_window_limit`: 65536, set to 30000 for the recovery message only (trigger point 24000 tokens), then restored to 65536

## Issues found

* **Relative allow rules do not match on Windows.** `Write(scratch/**)` never matched the absolute path the model sent (`C:/.../scratch/budget-demo.md`). Every Write was denied in headless mode until the rule used the absolute path.
* **Compaction repeats when the fixed prompt is over the trigger.** The system prompt plus tool definitions (about 24k tokens) cannot be compacted. With a 30k window, every preflight and post-turn check compacted the roughly 2k of history again: 4 compactions in one message, and the message took 36.6 min.
* **Compaction summaries keep secrets verbatim.** The fake key was preserved as a "requirement" in every summary. Replay redacts it, but `letta messages search` prints raw transcript text (a known limitation).
* **[search.txt](search.txt) was masked by hand.** The fake key in its output was replaced with `[REDACTED]` after the run, because `messages search` does not redact.
* **Replay redacted secrets but not personal data** in the first export: the git email from the first-turn environment reminder was visible. Fixed by `202228f`; the re-exported files show it as `[REDACTED]`. The git user name is still shown, because names are not detected.
* **Model quality.** qwen3.5:9b skipped "Step 1", so the file has Step 2 to Step 5. In recovery it answered "5 Step lines" while listing the 4 it found.
* Headless `--conversation` cannot be combined with `--agent`. Pass only `--conversation`.

Figures were rendered from the text outputs with Pillow; `replay.png` is a headless Edge screenshot of `replay.html`.
`figures/s6-replay-excerpt.png` shows 5 of the 44 events (first prompt, one permission decision, the last tool call, the budget stop, one compaction), rendered with replay's own HTML renderer from `replay.json` and captured with headless Chrome; long fields are trimmed.
