// Status lines for event_message chunks that render as plain text rows
// (provider retries and per task budget warnings and stops).

function numericEventDataValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function stringEventDataValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function formatRetryDelay(delayMs: number): string {
  if (delayMs < 1000) return `${Math.max(0, Math.round(delayMs))}ms`;
  return `${Math.round(delayMs / 1000)}s`;
}

function formatRetryEventStatusLines(
  eventData: Record<string, unknown>,
): string[] {
  const attempt = numericEventDataValue(eventData.attempt);
  const maxAttempts = numericEventDataValue(eventData.max_attempts);
  const delayMs = numericEventDataValue(eventData.delay_ms);
  const message = stringEventDataValue(eventData.message);

  const metadata: string[] = [];
  if (attempt !== undefined) {
    metadata.push(
      maxAttempts !== undefined
        ? `attempt ${attempt}/${maxAttempts}`
        : `attempt ${attempt}`,
    );
  }
  if (delayMs !== undefined) {
    metadata.push(`in ${formatRetryDelay(delayMs)}`);
  }

  return [
    `Provider stream error, retrying${
      metadata.length > 0 ? ` (${metadata.join(", ")})` : ""
    }${message ? `: ${message}` : ""}`,
  ];
}

/**
 * Status lines for event types shown as text rows, or undefined when the
 * event type has its own component (for example compaction).
 */
export function formatEventStatusLines(
  eventType: string,
  eventData: Record<string, unknown>,
): string[] | undefined {
  if (eventType === "retry") return formatRetryEventStatusLines(eventData);
  if (eventType === "budget_warning" || eventType === "budget_stop") {
    const message = stringEventDataValue(eventData.message);
    const fallback =
      eventType === "budget_stop"
        ? "Task stopped: a per task budget limit was reached."
        : "Task budget warning: a per task limit is nearly used up.";
    return [
      `${eventType === "budget_stop" ? "⛔" : "⚠"} ${message ?? fallback}`,
    ];
  }
  return undefined;
}
