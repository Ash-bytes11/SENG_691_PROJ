import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { encodePathSegment } from "@/backend/local/local-store";
import { debugWarn } from "@/utils/debug";
import { getLocalBackendStorageDir } from "@/utils/local-backend-paths";

export type AuditEvent =
  | {
      type: "permission_decision";
      timestamp: string;
      toolName: string;
      toolCallId?: string;
      decision: string;
      matchedRule?: string;
      reason?: string;
      explanation: string;
    }
  | {
      type: "budget_stop";
      timestamp: string;
      limit: string;
      used: number;
      max: number;
      reason: string;
    };

export function localConversationDir(
  conversationId: string,
  agentId: string | undefined,
  storageDir: string = getLocalBackendStorageDir(),
): string {
  const key =
    conversationId === "default"
      ? `default:${agentId}`
      : `conversation:${conversationId}`;
  return join(storageDir, "conversations", encodePathSegment(key));
}

export function appendAuditEvent(
  conversationDir: string,
  event: AuditEvent,
): void {
  try {
    if (!existsSync(conversationDir)) return;
    appendFileSync(
      join(conversationDir, "audit-events.jsonl"),
      `${JSON.stringify(event)}\n`,
    );
  } catch (error) {
    debugWarn("audit-events", "Could not write audit event", error);
  }
}
