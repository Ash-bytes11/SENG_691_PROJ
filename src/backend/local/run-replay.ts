import { createReadStream, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import {
  type AuditEvent,
  localConversationDir,
} from "@/utils/local-audit-events";
import type { LocalMessage } from "./local-message";
import { localMessageDate } from "./local-transcript";
import { redactFields } from "./replay-redaction";

export type ReplayEvent =
  | { kind: "user_prompt"; timestamp: string; text: string }
  | { kind: "assistant_reply"; timestamp: string; text: string }
  | { kind: "reasoning"; timestamp: string; text: string }
  | {
      kind: "tool_call";
      timestamp: string;
      toolName: string;
      toolCallId: string;
      arguments: string;
    }
  | {
      kind: "tool_result";
      timestamp: string;
      toolCallId: string;
      text: string;
      isError: boolean;
    }
  | {
      kind: "permission_decision";
      timestamp: string;
      toolName: string;
      toolCallId?: string;
      decision: string;
      explanation: string;
    }
  | {
      kind: "compaction";
      timestamp: string;
      summary: string;
      tokensBefore: number;
    }
  | {
      kind: "budget_stop";
      timestamp: string;
      limit: string;
      used: number;
      max: number;
      reason: string;
    };

export interface Replay {
  conversationId: string;
  agentId: string | null;
  exportedAt: string;
  skippedLines: number;
  /** Secrets replaced with [REDACTED] across all events. */
  redactedSecrets: number;
  events: ReplayEvent[];
}

/**
 * Agent id from conversation.json, falling back to the id the caller passed
 * when the file is missing or unreadable so replay never fails on it.
 */
function readConversationAgentId(
  dir: string,
  fallback: string | undefined,
): string | null {
  try {
    const conversation = JSON.parse(
      readFileSync(join(dir, "conversation.json"), "utf8"),
    ) as { agent_id?: unknown };
    if (typeof conversation.agent_id === "string") {
      return conversation.agent_id;
    }
  } catch {
    // Missing or corrupt metadata is not fatal for a replay.
  }
  return fallback ?? null;
}

/**
 * Rebuilds the timeline of a local-backend conversation from messages.jsonl
 * and audit-events.jsonl
 */
export async function loadReplay(
  storageDir: string,
  conversationId: string,
  agentId?: string,
): Promise<Replay> {
  const dir = localConversationDir(conversationId, agentId, storageDir);
  const transcriptPath = join(dir, "messages.jsonl");
  if (!existsSync(transcriptPath)) {
    throw new Error(
      `No local transcript found for conversation "${conversationId}".`,
    );
  }

  let skippedLines = 0;
  const events: ReplayEvent[] = [];
  const transcript = createReadStream(transcriptPath);
  for await (const line of createInterface({ input: transcript })) {
    try {
      const row = JSON.parse(line);
      if (row.type === "compaction") {
        const { timestamp, summary, tokensBefore } = row;
        events.push({ kind: "compaction", timestamp, summary, tokensBefore });
      } else if (row.type !== "session") {
        const isEntry = row.type === "message";
        const message = isEntry ? row.message : row;
        const timestamp = isEntry ? row.timestamp : localMessageDate(row, "");
        events.push(...messageEvents(message, timestamp));
      }
    } catch {
      skippedLines += 1;
    }
  }

  const auditPath = join(dir, "audit-events.jsonl");
  if (existsSync(auditPath)) {
    const audit = createReadStream(auditPath);
    for await (const line of createInterface({ input: audit })) {
      try {
        const { type, ...fields } = JSON.parse(line) as AuditEvent;
        events.push({ kind: type, ...fields } as ReplayEvent);
      } catch {
        skippedLines += 1;
      }
    }
  }

  events.sort((a, b) =>
    a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0,
  );

  let redactedSecrets = 0;
  const redactedEvents = events.map((event) => {
    const { value, count } = redactFields(event);
    redactedSecrets += count;
    return value;
  });

  return {
    conversationId,
    agentId: readConversationAgentId(dir, agentId),
    exportedAt: new Date().toISOString(),
    skippedLines,
    redactedSecrets,
    events: redactedEvents,
  };
}

/** Turns one transcript message into its timeline events. */
function messageEvents(
  message: LocalMessage,
  timestamp: string,
): ReplayEvent[] {
  if (message.role === "assistant") {
    return message.content.map((part): ReplayEvent => {
      switch (part.type) {
        case "text":
          return { kind: "assistant_reply", timestamp, text: part.text };
        case "thinking":
          return { kind: "reasoning", timestamp, text: part.thinking };
        default:
          return {
            kind: "tool_call",
            timestamp,
            toolName: part.name,
            toolCallId: part.id,
            arguments: JSON.stringify(part.arguments),
          };
      }
    });
  }

  const text =
    typeof message.content === "string"
      ? message.content
      : message.content
          .map((part) => (part.type === "text" ? part.text : ""))
          .join("");
  if (message.role === "user") {
    return [{ kind: "user_prompt", timestamp, text }];
  }
  return [
    {
      kind: "tool_result",
      timestamp,
      toolCallId: message.toolCallId,
      text,
      isError: message.isError,
    },
  ];
}

export function replayToHtml(replay: Replay): string {
  const escapeHtml = (value: unknown) =>
    String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const items = replay.events.map((event) => {
    const { kind, timestamp, ...fields } = event;
    const body = Object.entries(fields)
      .map(([key, value]) => `${key}: ${value}`)
      .join("\n");
    return `<li class="${kind}"><div class="meta">${escapeHtml(kind)} · ${escapeHtml(timestamp)}</div><pre>${escapeHtml(body)}</pre></li>`;
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Replay ${escapeHtml(replay.conversationId)}</title>
<style>
  body {
    font-family: system-ui, sans-serif;
    max-width: 960px;
    margin: 2rem auto;
    padding: 0 1rem;
    color: #222;
  }

  ol {
    list-style: none;
    padding: 0;
  }

  li {
    border-left: 4px solid #999;
    background: #f7f7f7;
    margin: 0.5rem 0;
    padding: 0.5rem 0.75rem;
  }

  .meta {
    font-size: 0.8rem;
    color: #555;
  }

  pre {
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0.25rem 0 0;
  }

  .user_prompt {
    border-color: #2563eb;
  }

  .assistant_reply {
    border-color: #16a34a;
  }

  .reasoning {
    border-color: #a3a3a3;
  }

  .tool_call,
  .tool_result {
    border-color: #9333ea;
  }

  .permission_decision {
    border-color: #d97706;
  }

  .compaction {
    border-color: #0891b2;
  }

  .budget_stop {
    border-color: #dc2626;
  }
</style>
</head>
<body>
<h1>Agent run replay</h1>
<p>Conversation ${escapeHtml(replay.conversationId)} · Agent ${escapeHtml(replay.agentId ?? "unknown")} · Exported ${escapeHtml(replay.exportedAt)} · ${replay.events.length} events · ${replay.skippedLines} skipped lines · ${replay.redactedSecrets} secrets redacted</p>
<ol>
${items.join("\n")}
</ol>
</body>
</html>
`;
}
