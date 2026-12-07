import { randomUUID } from "node:crypto";
import type { Stream } from "@letta-ai/letta-client/core/streaming";
import type { LettaStreamingResponse } from "@letta-ai/letta-client/resources/agents/messages";
import type {
  HeadlessTurnBody,
  HeadlessTurnExecutor,
  HeadlessTurnExecutorInput,
} from "@/backend/dev/headless-turn-executor";
import {
  type AuditEvent,
  appendAuditEvent,
  localConversationDir,
} from "@/utils/local-audit-events";
import {
  loadTaskBudgetLimits,
  type TaskBudgetLimits,
} from "./task-budget-settings";
import {
  type TaskBudgetStop,
  TaskBudgetTracker,
  type TaskBudgetWarning,
} from "./task-budget-tracker";

export interface BudgetedTurnExecutorOptions {
  loadLimits?: () => TaskBudgetLimits;
  now?: () => number;
  writeAuditEvent?: (
    input: Pick<HeadlessTurnExecutorInput, "conversationId" | "agentId">,
    event: AuditEvent,
  ) => void;
}

function defaultWriteAuditEvent(
  input: Pick<HeadlessTurnExecutorInput, "conversationId" | "agentId">,
  event: AuditEvent,
): void {
  appendAuditEvent(
    localConversationDir(input.conversationId, input.agentId),
    event,
  );
}

/**
 * A turn that carries approval or tool results continues the current task.
 * A turn with a fresh user message and no approvals starts a new task.
 */
export function startsNewTask(body: HeadlessTurnBody): boolean {
  const messages =
    (body as { messages?: Array<Record<string, unknown>> }).messages ?? [];
  if (messages.some((message) => message.type === "approval")) return false;
  return messages.some((message) => message.role === "user");
}

function numberField(chunk: unknown, key: string): number | undefined {
  const value = (chunk as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

/**
 * Input tokens for one step, read from the same usage_statistics chunk the
 * compaction path uses. context_tokens is computed by
 * contextTokensFromLocalUsage (or compaction's estimator when the provider
 * reports nothing), so budgets and compaction always agree on usage.
 */
export function stepInputTokens(chunk: unknown): number {
  const context = numberField(chunk, "context_tokens");
  const completion = numberField(chunk, "completion_tokens") ?? 0;
  if (context !== undefined) return Math.max(0, context - completion);
  return (
    (numberField(chunk, "prompt_tokens") ?? 0) +
    (numberField(chunk, "cached_input_tokens") ?? 0) +
    (numberField(chunk, "cache_write_tokens") ?? 0)
  );
}

function toolCallCount(chunk: unknown): number {
  const toolCalls = (chunk as { tool_calls?: unknown }).tool_calls;
  if (Array.isArray(toolCalls)) return toolCalls.length;
  return (chunk as { tool_call?: unknown }).tool_call ? 1 : 0;
}

function warningChunk(warning: TaskBudgetWarning): LettaStreamingResponse {
  return {
    message_type: "event_message",
    otid: `budget-warning-${warning.limit}-${randomUUID()}`,
    event_type: "budget_warning",
    event_data: {
      limit: warning.limit,
      used: warning.used,
      max: warning.max,
      percent: warning.percent,
      message: warning.message,
    },
  } as unknown as LettaStreamingResponse;
}

function stopChunks(stop: TaskBudgetStop): LettaStreamingResponse[] {
  return [
    {
      message_type: "event_message",
      otid: `budget-stop-${randomUUID()}`,
      event_type: "budget_stop",
      event_data: {
        limit: stop.limit,
        used: stop.used,
        max: stop.max,
        message: stop.reason,
      },
    } as unknown as LettaStreamingResponse,
    {
      message_type: "assistant_message",
      otid: `budget-stop-reply-${randomUUID()}`,
      content: [{ type: "text", text: stop.reason }],
    } as unknown as LettaStreamingResponse,
    {
      message_type: "stop_reason",
      stop_reason: "end_turn",
    } as LettaStreamingResponse,
  ];
}

function chunkStream(
  chunks: LettaStreamingResponse[],
): Stream<LettaStreamingResponse> {
  return {
    controller: new AbortController(),
    async *[Symbol.asyncIterator]() {
      yield* chunks;
    },
  } as unknown as Stream<LettaStreamingResponse>;
}

interface TaskState {
  tracker: TaskBudgetTracker;
  stopLogged: boolean;
}

/**
 * Wraps the provider executor and enforces per task budgets at step
 * boundaries. A hard stop never cuts a model step or tool call in half: the
 * step that crosses a limit finishes, and the next model call is replaced by
 * a clean end_turn that explains why the task stopped.
 */
export class BudgetedTurnExecutor implements HeadlessTurnExecutor {
  private readonly tasks = new Map<string, TaskState>();
  private readonly loadLimits: () => TaskBudgetLimits;
  private readonly now: () => number;
  private readonly writeAuditEvent: NonNullable<
    BudgetedTurnExecutorOptions["writeAuditEvent"]
  >;

  constructor(
    private readonly inner: HeadlessTurnExecutor,
    options: BudgetedTurnExecutorOptions = {},
  ) {
    this.loadLimits = options.loadLimits ?? loadTaskBudgetLimits;
    this.now = options.now ?? Date.now;
    this.writeAuditEvent = options.writeAuditEvent ?? defaultWriteAuditEvent;
  }

  /** Current task usage for a conversation, for tests and status displays. */
  taskTracker(
    conversationId: string,
    agentId: string,
  ): TaskBudgetTracker | undefined {
    return this.tasks.get(this.key(conversationId, agentId))?.tracker;
  }

  private key(conversationId: string, agentId: string): string {
    return conversationId === "default"
      ? `default:${agentId}`
      : `conversation:${conversationId}`;
  }

  private taskFor(input: HeadlessTurnExecutorInput): TaskState {
    const key = this.key(input.conversationId, input.agentId);
    const existing = this.tasks.get(key);
    if (existing && !startsNewTask(input.body)) return existing;
    const state: TaskState = {
      tracker: new TaskBudgetTracker(this.loadLimits(), this.now()),
      stopLogged: false,
    };
    this.tasks.set(key, state);
    return state;
  }

  async execute(
    input: HeadlessTurnExecutorInput,
  ): Promise<Stream<LettaStreamingResponse>> {
    const state = this.taskFor(input);
    const stop = state.tracker.checkHardStop(this.now());
    if (stop) {
      if (!state.stopLogged) {
        state.stopLogged = true;
        this.writeAuditEvent(input, {
          type: "budget_stop",
          timestamp: new Date(this.now()).toISOString(),
          limit: stop.limit,
          used: stop.used,
          max: stop.max,
          reason: stop.reason,
        });
      }
      return chunkStream(stopChunks(stop));
    }
    const stream = await this.inner.execute(input);
    return this.meter(stream, state.tracker);
  }

  private meter(
    stream: Stream<LettaStreamingResponse>,
    tracker: TaskBudgetTracker,
  ): Stream<LettaStreamingResponse> {
    const now = this.now;
    return {
      controller: stream.controller,
      async *[Symbol.asyncIterator]() {
        let sawUsage = false;
        const recordStep = () => {
          if (!sawUsage) tracker.recordStepUsage({});
          sawUsage = true;
        };
        for await (const chunk of stream) {
          const type = chunk.message_type as string;
          if (type === "approval_request_message") {
            tracker.recordToolCalls(toolCallCount(chunk));
          } else if (type === "usage_statistics" && !sawUsage) {
            sawUsage = true;
            tracker.recordStepUsage({
              inputTokens: stepInputTokens(chunk),
              outputTokens: numberField(chunk, "completion_tokens"),
              costUsd: numberField(chunk, "cost_usd"),
            });
          } else if (type === "stop_reason") {
            recordStep();
            for (const warning of tracker.collectWarnings(now())) {
              yield warningChunk(warning);
            }
          }
          yield chunk;
        }
        recordStep();
      },
    } as unknown as Stream<LettaStreamingResponse>;
  }
}
