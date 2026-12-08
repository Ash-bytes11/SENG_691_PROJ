import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadReplay, replayToHtml } from "@/backend/local/run-replay";
import { runReplaySubcommand } from "@/cli/subcommands/replay";
import { recordPermissionDecision } from "@/permissions/explanation";
import {
  appendAuditEvent,
  localConversationDir,
} from "@/utils/local-audit-events";

const userPrompt = {
  id: "m1",
  role: "user",
  content: "list the files",
  timestamp: 1,
};
const assistantTurn = {
  id: "m2",
  role: "assistant",
  content: [
    { type: "thinking", thinking: "I should run ls" },
    { type: "text", text: "Listing files now." },
    {
      type: "toolCall",
      id: "call-1",
      name: "Bash",
      arguments: { command: "ls" },
    },
  ],
  timestamp: 2,
};
const toolResult = {
  id: "m3",
  role: "toolResult",
  toolCallId: "call-1",
  toolName: "Bash",
  content: [{ type: "text", text: "README.md" }],
  isError: false,
  timestamp: 3,
};
const sessionRows = [
  {
    type: "session",
    version: 3,
    id: "conv-1",
    timestamp: "2026-01-01T00:00:00.000Z",
  },
  {
    type: "message",
    timestamp: "2026-01-01T00:00:01.000Z",
    message: userPrompt,
  },
  {
    type: "message",
    timestamp: "2026-01-01T00:00:02.000Z",
    message: assistantTurn,
  },
  {
    type: "message",
    timestamp: "2026-01-01T00:00:04.000Z",
    message: toolResult,
  },
  {
    type: "compaction",
    timestamp: "2026-01-01T00:00:05.000Z",
    summary: "Listed files.",
    tokensBefore: 1200,
  },
];

let storageDir: string;
let conversationDir: string;

function writeTranscript(content: string): void {
  mkdirSync(conversationDir, { recursive: true });
  writeFileSync(
    join(conversationDir, "conversation.json"),
    JSON.stringify({ id: "conv-1", agent_id: "agent-1" }),
  );
  writeFileSync(join(conversationDir, "messages.jsonl"), content);
}

beforeEach(() => {
  storageDir = mkdtempSync(join(tmpdir(), "letta-replay-"));
  conversationDir = localConversationDir("conv-1", undefined, storageDir);
});

afterEach(() => {
  rmSync(storageDir, { recursive: true, force: true });
});

describe("loadReplay", () => {
  test("builds every event kind in order, including audit events", async () => {
    writeTranscript(sessionRows.map((row) => JSON.stringify(row)).join("\n"));
    appendAuditEvent(conversationDir, {
      type: "permission_decision",
      timestamp: "2026-01-01T00:00:03.000Z",
      toolName: "Bash",
      toolCallId: "call-1",
      decision: "allow",
      explanation: "Allowed: matched Bash(ls).",
    });
    appendAuditEvent(conversationDir, {
      type: "budget_stop",
      timestamp: "2026-01-01T00:00:06.000Z",
      limit: "tool_calls",
      used: 40,
      max: 40,
      reason: "Tool call limit reached",
    });

    const replay = await loadReplay(storageDir, "conv-1");
    expect(replay.agentId).toBe("agent-1");
    expect(replay.skippedLines).toBe(0);
    expect(replay.events.map((event) => event.kind)).toEqual([
      "user_prompt",
      "reasoning",
      "assistant_reply",
      "tool_call",
      "permission_decision",
      "tool_result",
      "compaction",
      "budget_stop",
    ]);
    expect(replay.events[4]).toMatchObject({
      toolCallId: "call-1",
      explanation: "Allowed: matched Bash(ls).",
    });
    expect(replay.events[7]).toMatchObject({ limit: "tool_calls", used: 40 });
  });

  test("reads legacy transcripts that store bare messages", async () => {
    writeTranscript(
      [userPrompt, assistantTurn, toolResult]
        .map((message) => JSON.stringify(message))
        .join("\n"),
    );

    const replay = await loadReplay(storageDir, "conv-1");
    expect(replay.events.map((event) => event.kind)).toEqual([
      "user_prompt",
      "reasoning",
      "assistant_reply",
      "tool_call",
      "tool_result",
    ]);
    expect(replay.events[0]?.timestamp).toBe("1970-01-01T00:00:00.001Z");
  });

  test("a missing transcript fails with a clear message and exit code 1", async () => {
    await expect(loadReplay(storageDir, "conv-1")).rejects.toThrow(
      'No local transcript found for conversation "conv-1".',
    );
    expect(await runReplaySubcommand(["does-not-exist"])).toBe(1);
  });

  test("an empty transcript gives an empty timeline", async () => {
    writeTranscript("");
    const replay = await loadReplay(storageDir, "conv-1");
    expect(replay.events).toEqual([]);
    expect(replay.skippedLines).toBe(0);
  });

  test("skips and counts corrupt transcript and audit lines", async () => {
    const rows = sessionRows.map((row) => JSON.stringify(row));
    writeTranscript(
      [rows[0], rows[1], "{not json", rows[2], rows[3]?.slice(0, 20)].join(
        "\n",
      ),
    );
    writeFileSync(join(conversationDir, "audit-events.jsonl"), "{broken\n");

    const replay = await loadReplay(storageDir, "conv-1");
    expect(replay.skippedLines).toBe(3);
    expect(replay.events.map((event) => event.kind)).toEqual([
      "user_prompt",
      "reasoning",
      "assistant_reply",
      "tool_call",
    ]);
  });

  test("handles a large transcript of 20,000 rows", async () => {
    const rows: string[] = [];
    for (let index = 0; index < 20_000; index += 1) {
      const timestamp = new Date(Date.UTC(2026, 0, 1) + index).toISOString();
      const message = {
        ...userPrompt,
        id: `m${index}`,
        content: `prompt ${index}`,
      };
      rows.push(JSON.stringify({ type: "message", timestamp, message }));
    }

    writeTranscript(rows.join("\n"));
    const replay = await loadReplay(storageDir, "conv-1");
    expect(replay.events).toHaveLength(20_000);
    expect(replay.events[19_999]).toMatchObject({ text: "prompt 19999" });
  });
});

describe("replay safety", () => {
  test("missing or corrupt conversation.json falls back without crashing", async () => {
    mkdirSync(conversationDir, { recursive: true });
    writeFileSync(
      join(conversationDir, "messages.jsonl"),
      sessionRows.map((row) => JSON.stringify(row)).join("\n"),
    );
    const missing = await loadReplay(storageDir, "conv-1");
    expect(missing.agentId).toBeNull();
    expect(missing.events.length).toBeGreaterThan(0);

    const withFallback = await loadReplay(storageDir, "conv-1", "agent-9");
    expect(withFallback.agentId).toBe("agent-9");

    writeFileSync(join(conversationDir, "conversation.json"), "{not json");
    const corrupt = await loadReplay(storageDir, "conv-1", "agent-9");
    expect(corrupt.agentId).toBe("agent-9");
  });

  test("secrets are redacted in JSON and HTML exports but not on disk", async () => {
    const leaky = {
      ...userPrompt,
      content: "use OPENAI_API_KEY=sk-AbCdEf1234567890XyZ for this",
    };
    const transcript = JSON.stringify({
      type: "message",
      timestamp: "2026-01-01T00:00:01.000Z",
      message: leaky,
    });
    writeTranscript(transcript);
    appendAuditEvent(conversationDir, {
      type: "permission_decision",
      timestamp: "2026-01-01T00:00:02.000Z",
      toolName: "Bash",
      decision: "allow",
      explanation:
        "Allowed: curl -H 'Authorization: Bearer abcdefghijklmnop1234'",
    });

    const replay = await loadReplay(storageDir, "conv-1");
    const json = JSON.stringify(replay);
    const html = replayToHtml(replay);
    for (const output of [json, html]) {
      expect(output).not.toContain("sk-AbCdEf1234567890XyZ");
      expect(output).not.toContain("abcdefghijklmnop1234");
      expect(output).toContain("[REDACTED]");
    }
    expect(replay.redactedSecrets).toBe(2);
    expect(html).toContain("2 secrets redacted");
    expect(readFileSync(join(conversationDir, "messages.jsonl"), "utf8")).toBe(
      transcript,
    );
  });
});

describe("replayToHtml", () => {
  test("escapes transcript text", async () => {
    const message = { ...userPrompt, content: `<script>alert("x")</script>` };
    writeTranscript(
      JSON.stringify({
        type: "message",
        timestamp: "2026-01-01T00:00:01.000Z",
        message,
      }),
    );

    const html = replayToHtml(await loadReplay(storageDir, "conv-1"));
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  });
});

describe("audit events", () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  test("recording a permission decision appends to audit-events.jsonl", () => {
    process.env.LETTA_LOCAL_BACKEND_DIR = storageDir;
    process.env.LETTA_CONVERSATION_ID = "conv-1";
    mkdirSync(conversationDir, { recursive: true });

    recordPermissionDecision(
      {
        decision: "deny",
        matchedRule: "Bash(rm:*)",
        reason: "Matched deny rule",
        trace: {
          engine: "v2",
          toolName: "Bash",
          canonicalToolName: "Bash",
          query: "rm -rf build",
          events: [],
        },
      },
      "call-9",
    );

    const lines = readFileSync(
      join(conversationDir, "audit-events.jsonl"),
      "utf8",
    )
      .trim()
      .split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      type: "permission_decision",
      toolName: "Bash",
      toolCallId: "call-9",
      decision: "deny",
    });
  });

  test("a failed write does not throw", () => {
    process.env.LETTA_LOCAL_BACKEND_DIR = storageDir;
    process.env.LETTA_CONVERSATION_ID = "conv-1";
    mkdirSync(join(conversationDir, "audit-events.jsonl"), { recursive: true });
    expect(() =>
      recordPermissionDecision({ decision: "allow", reason: "Allowed" }),
    ).not.toThrow();
  });
});
