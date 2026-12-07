import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Stream } from "@letta-ai/letta-client/core/streaming";
import type { LettaStreamingResponse } from "@letta-ai/letta-client/resources/agents/messages";
import type {
  HeadlessTurnExecutor,
  HeadlessTurnExecutorInput,
} from "@/backend/dev/headless-turn-executor";
import {
  type AuditEvent,
  appendAuditEvent,
  localConversationDir,
} from "@/utils/local-audit-events";
import {
  BudgetedTurnExecutor,
  startsNewTask,
  stepInputTokens,
} from "./budgeted-turn-executor";
import { loadReplay } from "./run-replay";
import type { TaskBudgetLimits } from "./task-budget-settings";

const limits: TaskBudgetLimits = {
  enabled: true,
  maxInputTokens: 10_000,
  maxOutputTokens: 5_000,
  maxToolCalls: 4,
  maxRunTimeSeconds: 600,
  warnAtFraction: 0.75,
};

type Chunk = Record<string, unknown>;

function stream(chunks: Chunk[]): Stream<LettaStreamingResponse> {
  return {
    controller: new AbortController(),
    async *[Symbol.asyncIterator]() {
      yield* chunks as LettaStreamingResponse[];
    },
  } as unknown as Stream<LettaStreamingResponse>;
}

/** A model step that asks for N tools and reports usage, like the provider. */
function toolStep(tools: number, contextTokens = 500): Chunk[] {
  return [
    ...Array.from({ length: tools }, (_, i) => ({
      message_type: "approval_request_message",
      tool_call: { tool_call_id: `call-${i}`, name: "Bash", arguments: "{}" },
    })),
    {
      message_type: "usage_statistics",
      prompt_tokens: contextTokens - 100,
      completion_tokens: 100,
      context_tokens: contextTokens,
    },
    { message_type: "stop_reason", stop_reason: "requires_approval" },
  ];
}

function finalStep(): Chunk[] {
  return [
    {
      message_type: "assistant_message",
      content: [{ type: "text", text: "done" }],
    },
    {
      message_type: "usage_statistics",
      completion_tokens: 20,
      context_tokens: 300,
    },
    { message_type: "stop_reason", stop_reason: "end_turn" },
  ];
}

class ScriptedExecutor implements HeadlessTurnExecutor {
  calls = 0;
  constructor(private readonly steps: Chunk[][]) {}
  async execute() {
    const step = this.steps[this.calls] ?? finalStep();
    this.calls += 1;
    return stream(step);
  }
}

const userTurn = { messages: [{ role: "user", content: "fix the tests" }] };
const approvalTurn = {
  messages: [
    { type: "approval", approvals: [{ type: "tool", status: "success" }] },
  ],
};

function input(
  body: unknown,
  conversationId = "conv-1",
): HeadlessTurnExecutorInput {
  return {
    conversationId,
    agentId: "agent-1",
    agent: {} as never,
    body: body as never,
    history: [],
    uiMessages: [],
  };
}

async function collect(s: Stream<LettaStreamingResponse>): Promise<Chunk[]> {
  const out: Chunk[] = [];
  for await (const chunk of s) out.push(chunk as unknown as Chunk);
  return out;
}

function setup(steps: Chunk[][], clock = { now: 0 }) {
  const inner = new ScriptedExecutor(steps);
  const audit: AuditEvent[] = [];
  const executor = new BudgetedTurnExecutor(inner, {
    loadLimits: () => limits,
    now: () => clock.now,
    writeAuditEvent: (_input, event) => audit.push(event),
  });
  return { inner, audit, executor, clock };
}

describe("task boundaries and usage", () => {
  test("approval turns continue a task, fresh user turns start one", () => {
    expect(startsNewTask(userTurn as never)).toBe(true);
    expect(startsNewTask(approvalTurn as never)).toBe(false);
    expect(startsNewTask({ messages: [] } as never)).toBe(false);
  });

  test("input tokens reuse the compaction context count", () => {
    expect(
      stepInputTokens({ context_tokens: 1_200, completion_tokens: 200 }),
    ).toBe(1_000);
    expect(
      stepInputTokens({ prompt_tokens: 300, cached_input_tokens: 700 }),
    ).toBe(1_000);
  });
});

describe("budgeted turn executor", () => {
  test("passes chunks through untouched while under every limit", async () => {
    const { executor } = setup([toolStep(1)]);
    const chunks = await collect(await executor.execute(input(userTurn)));
    expect(chunks.map((c) => c.message_type)).toEqual([
      "approval_request_message",
      "usage_statistics",
      "stop_reason",
    ]);
  });

  test("warns at 75% before the step's stop reason", async () => {
    const { executor } = setup([toolStep(3)]);
    const chunks = await collect(await executor.execute(input(userTurn)));
    const warning = chunks.find((c) => c.event_type === "budget_warning");
    expect(warning?.message_type).toBe("event_message");
    expect((warning?.event_data as Chunk).limit).toBe("tool_calls");
    expect(chunks.at(-1)?.message_type).toBe("stop_reason");
    expect(chunks.indexOf(warning as Chunk)).toBe(chunks.length - 2);
  });

  test("hard stop replaces the next model call and logs the reason", async () => {
    const { executor, inner, audit } = setup([toolStep(4)]);
    await collect(await executor.execute(input(userTurn)));
    expect(inner.calls).toBe(1);

    const chunks = await collect(await executor.execute(input(approvalTurn)));
    expect(inner.calls).toBe(1); // no further model call was made
    expect(chunks.map((c) => c.message_type)).toEqual([
      "event_message",
      "assistant_message",
      "stop_reason",
    ]);
    expect(chunks[0]?.event_type).toBe("budget_stop");
    expect(chunks[2]?.stop_reason).toBe("end_turn");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      type: "budget_stop",
      limit: "tool_calls",
      used: 4,
      max: 4,
    });
    expect((audit[0] as { reason: string }).reason).toContain(
      "tool call limit reached",
    );
  });

  test("run time limit stops the task at the next step boundary", async () => {
    const { executor, inner, clock } = setup([toolStep(1)]);
    await collect(await executor.execute(input(userTurn)));
    clock.now = 601_000;
    const chunks = await collect(await executor.execute(input(approvalTurn)));
    expect(chunks[0]?.event_type).toBe("budget_stop");
    expect((chunks[0]?.event_data as Chunk).limit).toBe("run_time");
    expect(inner.calls).toBe(1);
  });

  test("recovers cleanly: a new user message starts a fresh budget", async () => {
    const { executor, inner, audit } = setup([toolStep(4)]);
    await collect(await executor.execute(input(userTurn)));
    await collect(await executor.execute(input(approvalTurn)));
    // A stale approval after the stop stays stopped and is not re-logged.
    await collect(await executor.execute(input(approvalTurn)));
    expect(audit).toHaveLength(1);

    const chunks = await collect(await executor.execute(input(userTurn)));
    expect(inner.calls).toBe(2);
    expect(chunks.at(-1)?.stop_reason).toBe("end_turn");
    expect(chunks.some((c) => c.event_type === "budget_stop")).toBe(false);
    expect(executor.taskTracker("conv-1", "agent-1")?.usage(0).toolCalls).toBe(
      0,
    );
  });

  test("conversations keep separate budgets", async () => {
    const { executor, inner } = setup([toolStep(4), toolStep(1)]);
    await collect(await executor.execute(input(userTurn, "conv-a")));
    const chunks = await collect(
      await executor.execute(input(userTurn, "conv-b")),
    );
    expect(inner.calls).toBe(2);
    expect(chunks.some((c) => c.event_type === "budget_stop")).toBe(false);
  });
});

describe("budget events in the agent run replay", () => {
  test("a budget stop appears in the agent run replay timeline", async () => {
    const storageDir = mkdtempSync(join(tmpdir(), "budget-replay-"));
    try {
      const dir = localConversationDir("conv-r", "agent-1", storageDir);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "messages.jsonl"), "");
      writeFileSync(
        join(dir, "conversation.json"),
        JSON.stringify({ id: "conv-r", agent_id: "agent-1" }),
      );
      const writer = new BudgetedTurnExecutor(
        new ScriptedExecutor([toolStep(4)]),
        {
          loadLimits: () => limits,
          now: () => Date.parse("2026-12-07T12:00:00Z"),
          writeAuditEvent: (_input, event) => appendAuditEvent(dir, event),
        },
      );
      await collect(await writer.execute(input(userTurn, "conv-r")));
      await collect(await writer.execute(input(approvalTurn, "conv-r")));

      const replay = await loadReplay(storageDir, "conv-r", "agent-1");
      const stop = replay.events.find((e) => e.kind === "budget_stop");
      expect(stop).toMatchObject({ kind: "budget_stop", limit: "tool_calls" });
    } finally {
      rmSync(storageDir, { recursive: true, force: true });
    }
  });
});
