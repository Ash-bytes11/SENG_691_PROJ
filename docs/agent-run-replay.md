# Agent run replay and audit export

`letta replay` rebuilds a local backend conversation as one ordered timeline
and exports it as JSON or a standalone HTML page. It is read only: the
transcript is never changed.

```bash
letta replay <conversation-id> [--format json|html] [--out <path>]
```

* Without `--out` the export is printed to the terminal.
* For the `default` conversation, set `LETTA_AGENT_ID` to the agent's id.
* Replay reads the same storage folder as the local backend. If the session
  ran with a custom folder (for example `make run`, which uses
  `.letta/phase3-local-backend`), set `LETTA_LOCAL_BACKEND_DIR` to that folder:

```bash
LETTA_LOCAL_BACKEND_DIR="$PWD/.letta/phase3-local-backend" \
  LETTA_AGENT_ID=<agent-id> \
  node letta.js replay <conversation-id> --format html --out replay.html
```

## What the timeline shows

| Event | Source |
|---|---|
| User prompts, assistant replies, reasoning | `messages.jsonl` |
| Tool calls and tool results | `messages.jsonl` |
| Compaction events (summary, tokens before) | `messages.jsonl` |
| Permission decisions with their explanation | `audit-events.jsonl` |
| Budget stops (limit, used, max, reason) | `audit-events.jsonl` |

Events are sorted by timestamp. Corrupt or unreadable lines are skipped and
counted in `skippedLines` instead of failing the export, and a missing or
corrupt `conversation.json` falls back to the agent id given.

## Redaction

Every text field is redacted before export, in both formats: provider keys
(`sk-...`), GitHub tokens, AWS key ids, Google API keys, Slack tokens, Bearer
tokens, passwords inside URLs, private key blocks, email addresses (such as
the git identity an agent sees in its first turn), and values assigned to
names such as `API_KEY`, `token`, `secret` or `password` become `[REDACTED]`.
Purely numeric values (for example `max_tokens: 4096`) are kept. The export
reports how many values were redacted. Redaction is pattern based: names and
other personal details are not detected, and `letta messages search` prints raw
transcript text without redaction, so review an export before sharing it
outside the team.

| File | Purpose |
|---|---|
| `src/backend/local/run-replay.ts` | Builds the timeline from the transcript and audit log, and renders HTML |
| `src/backend/local/replay-redaction.ts` | Replaces secrets with `[REDACTED]` in every exported field |
| `src/cli/subcommands/replay.ts` | The `letta replay` command and its flags |
| `src/utils/local-audit-events.ts` | Appends permission decisions and budget stops to `audit-events.jsonl` |
