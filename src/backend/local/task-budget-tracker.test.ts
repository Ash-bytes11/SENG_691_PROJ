import { describe, expect, test } from "bun:test";
import {
  DEFAULT_TASK_BUDGETS,
  resolveTaskBudgetLimits,
  type TaskBudgetLimits,
} from "./task-budget-settings";
import { formatBudgetAmount, TaskBudgetTracker } from "./task-budget-tracker";

const limits: TaskBudgetLimits = {
  enabled: true,
  maxInputTokens: 1_000,
  maxOutputTokens: 200,
  maxToolCalls: 4,
  maxRunTimeSeconds: 60,
  warnAtFraction: 0.75,
};

describe("task budget settings", () => {
  test("missing or malformed settings fall back to the defaults", () => {
    expect(resolveTaskBudgetLimits(undefined)).toEqual(DEFAULT_TASK_BUDGETS);
    expect(resolveTaskBudgetLimits("nope")).toEqual(DEFAULT_TASK_BUDGETS);
    expect(resolveTaskBudgetLimits([1, 2])).toEqual(DEFAULT_TASK_BUDGETS);
  });

  test("user values override defaults and 0 or null disable a limit", () => {
    const resolved = resolveTaskBudgetLimits({
      maxToolCalls: 10,
      maxRunTimeSeconds: 0,
      maxOutputTokens: null,
      warnAtFraction: 0.5,
    });
    expect(resolved.maxToolCalls).toBe(10);
    expect(resolved.maxRunTimeSeconds).toBeNull();
    expect(resolved.maxOutputTokens).toBeNull();
    expect(resolved.maxInputTokens).toBe(DEFAULT_TASK_BUDGETS.maxInputTokens);
    expect(resolved.warnAtFraction).toBe(0.5);
  });

  test("invalid values never silently remove protection", () => {
    const resolved = resolveTaskBudgetLimits({
      maxToolCalls: -3,
      maxInputTokens: "lots",
      warnAtFraction: 4,
    });
    expect(resolved.maxToolCalls).toBe(DEFAULT_TASK_BUDGETS.maxToolCalls);
    expect(resolved.maxInputTokens).toBe(DEFAULT_TASK_BUDGETS.maxInputTokens);
    expect(resolved.warnAtFraction).toBe(0.75);
  });
});

describe("task budget tracker", () => {
  test("warns once at 75% of a limit and not again", () => {
    const tracker = new TaskBudgetTracker(limits, 0);
    tracker.recordToolCalls(2);
    expect(tracker.collectWarnings(0)).toEqual([]);
    tracker.recordToolCalls(1);
    const warnings = tracker.collectWarnings(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.limit).toBe("tool_calls");
    expect(warnings[0]?.percent).toBe(75);
    expect(warnings[0]?.message).toContain("75% of the tool call limit");
    expect(tracker.collectWarnings(0)).toEqual([]);
  });

  test("warns separately for each limit that crosses the threshold", () => {
    const tracker = new TaskBudgetTracker(limits, 0);
    tracker.recordStepUsage({ inputTokens: 800, outputTokens: 160 });
    const names = tracker.collectWarnings(50_000).map((w) => w.limit);
    expect(names).toEqual(["input_tokens", "output_tokens", "run_time"]);
  });

  test("stops at the first limit reached and keeps the exact reason", () => {
    const tracker = new TaskBudgetTracker(limits, 0);
    tracker.recordStepUsage({ inputTokens: 600, outputTokens: 50 });
    expect(tracker.checkHardStop(1_000)).toBeUndefined();
    tracker.recordStepUsage({ inputTokens: 500, outputTokens: 50 });
    const stop = tracker.checkHardStop(2_000);
    expect(stop?.limit).toBe("input_tokens");
    expect(stop?.used).toBe(1_100);
    expect(stop?.max).toBe(1_000);
    expect(stop?.reason).toContain("input token limit reached");
    expect(stop?.reason).toContain("taskBudgets.maxInputTokens");
    // Sticky: a later check reports the same stop.
    tracker.recordToolCalls(10);
    expect(tracker.checkHardStop(3_000)).toBe(stop);
  });

  test("run time limit is measured from the start of the task", () => {
    const tracker = new TaskBudgetTracker(limits, 10_000);
    expect(tracker.checkHardStop(69_000)).toBeUndefined();
    expect(tracker.checkHardStop(70_000)?.limit).toBe("run_time");
  });

  test("disabled budgets never warn or stop", () => {
    const tracker = new TaskBudgetTracker({ ...limits, enabled: false }, 0);
    tracker.recordToolCalls(50);
    expect(tracker.collectWarnings(0)).toEqual([]);
    expect(tracker.checkHardStop(0)).toBeUndefined();
  });

  test("estimated cost is shown only when pricing data was reported", () => {
    const unpriced = new TaskBudgetTracker(limits, 0);
    unpriced.recordStepUsage({ inputTokens: 1_000, costUsd: 0 });
    expect(unpriced.usage(0).costUsd).toBeUndefined();
    expect(unpriced.checkHardStop(0)?.reason).not.toContain("estimated cost");

    const priced = new TaskBudgetTracker(limits, 0);
    priced.recordStepUsage({ inputTokens: 600, costUsd: 0.25 });
    priced.recordStepUsage({ inputTokens: 600, costUsd: 0.5 });
    expect(priced.usage(0).costUsd).toBeCloseTo(0.75);
    expect(priced.checkHardStop(0)?.reason).toContain("estimated cost $0.75");
  });

  test("formats amounts by limit type", () => {
    expect(formatBudgetAmount("run_time", 125)).toBe("2m 5s");
    expect(formatBudgetAmount("run_time", 9)).toBe("9s");
    expect(formatBudgetAmount("tool_calls", 12)).toBe("12");
    expect(formatBudgetAmount("input_tokens", 1_234_567)).toBe(
      "1,234,567 tokens",
    );
  });
});
