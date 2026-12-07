import type { TaskBudgetLimits } from "./task-budget-settings";

export type TaskBudgetLimitName =
  | "input_tokens"
  | "output_tokens"
  | "tool_calls"
  | "run_time";

export interface TaskBudgetUsage {
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
  runTimeSeconds: number;
  steps: number;
  /** Summed only from steps whose provider reported a catalog price. */
  costUsd?: number;
}

export interface TaskBudgetWarning {
  limit: TaskBudgetLimitName;
  used: number;
  max: number;
  percent: number;
  message: string;
}

export interface TaskBudgetStop {
  limit: TaskBudgetLimitName;
  used: number;
  max: number;
  reason: string;
}

interface LimitSpec {
  name: TaskBudgetLimitName;
  settingKey: keyof TaskBudgetLimits;
  max: number | null;
  used: number;
}

const LIMIT_LABELS: Record<TaskBudgetLimitName, string> = {
  input_tokens: "input token",
  output_tokens: "output token",
  tool_calls: "tool call",
  run_time: "run time",
};

function formatCount(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function formatBudgetAmount(
  limit: TaskBudgetLimitName,
  value: number,
): string {
  if (limit === "run_time") {
    const total = Math.round(value);
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
  }
  if (limit === "tool_calls") return formatCount(value);
  return `${formatCount(value)} tokens`;
}

export function formatEstimatedCost(costUsd: number | undefined): string {
  if (costUsd === undefined) return "";
  return `, estimated cost $${costUsd < 0.01 ? costUsd.toFixed(4) : costUsd.toFixed(2)}`;
}

/**
 * Tracks one task's resource use against its limits. Pure and clock
 * injected so warnings and stops are deterministic in tests.
 */
export class TaskBudgetTracker {
  private inputTokens = 0;
  private outputTokens = 0;
  private toolCalls = 0;
  private steps = 0;
  private costUsd: number | undefined;
  private readonly warned = new Set<TaskBudgetLimitName>();
  stopped: TaskBudgetStop | undefined;

  constructor(
    readonly limits: TaskBudgetLimits,
    readonly startedAtMs: number,
  ) {}

  recordStepUsage(step: {
    inputTokens?: number;
    outputTokens?: number;
    costUsd?: number;
  }): void {
    this.steps += 1;
    this.inputTokens += Math.max(0, step.inputTokens ?? 0);
    this.outputTokens += Math.max(0, step.outputTokens ?? 0);
    if (step.costUsd !== undefined && step.costUsd > 0) {
      this.costUsd = (this.costUsd ?? 0) + step.costUsd;
    }
  }

  recordToolCalls(count: number): void {
    this.toolCalls += Math.max(0, count);
  }

  usage(nowMs: number): TaskBudgetUsage {
    return {
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      toolCalls: this.toolCalls,
      runTimeSeconds: Math.max(0, (nowMs - this.startedAtMs) / 1000),
      steps: this.steps,
      ...(this.costUsd !== undefined ? { costUsd: this.costUsd } : {}),
    };
  }

  private specs(nowMs: number): LimitSpec[] {
    const usage = this.usage(nowMs);
    return [
      {
        name: "input_tokens",
        settingKey: "maxInputTokens",
        max: this.limits.maxInputTokens,
        used: usage.inputTokens,
      },
      {
        name: "output_tokens",
        settingKey: "maxOutputTokens",
        max: this.limits.maxOutputTokens,
        used: usage.outputTokens,
      },
      {
        name: "tool_calls",
        settingKey: "maxToolCalls",
        max: this.limits.maxToolCalls,
        used: usage.toolCalls,
      },
      {
        name: "run_time",
        settingKey: "maxRunTimeSeconds",
        max: this.limits.maxRunTimeSeconds,
        used: usage.runTimeSeconds,
      },
    ];
  }

  /** Limits that crossed the warning fraction since the last call. */
  collectWarnings(nowMs: number): TaskBudgetWarning[] {
    if (!this.limits.enabled) return [];
    const warnings: TaskBudgetWarning[] = [];
    const cost = formatEstimatedCost(this.usage(nowMs).costUsd);
    for (const spec of this.specs(nowMs)) {
      if (spec.max === null || this.warned.has(spec.name)) continue;
      const fraction = spec.used / spec.max;
      if (fraction < this.limits.warnAtFraction || fraction >= 1) continue;
      this.warned.add(spec.name);
      const percent = Math.floor(fraction * 100);
      warnings.push({
        limit: spec.name,
        used: spec.used,
        max: spec.max,
        percent,
        message: `Task budget: ${percent}% of the ${LIMIT_LABELS[spec.name]} limit used (${formatBudgetAmount(spec.name, spec.used)} of ${formatBudgetAmount(spec.name, spec.max)}${cost}). The task stops at 100%.`,
      });
    }
    return warnings;
  }

  /** First limit at or over 100%, recorded so later steps stay stopped. */
  checkHardStop(nowMs: number): TaskBudgetStop | undefined {
    if (this.stopped) return this.stopped;
    if (!this.limits.enabled) return undefined;
    const cost = formatEstimatedCost(this.usage(nowMs).costUsd);
    for (const spec of this.specs(nowMs)) {
      if (spec.max === null || spec.used < spec.max) continue;
      this.stopped = {
        limit: spec.name,
        used: spec.used,
        max: spec.max,
        reason: `Task stopped: ${LIMIT_LABELS[spec.name]} limit reached (${formatBudgetAmount(spec.name, spec.used)} used, limit ${formatBudgetAmount(spec.name, spec.max)}${cost}). No further model calls were made for this task. Send a new message to start a fresh task, or raise taskBudgets.${spec.settingKey} in ~/.letta/settings.json.`,
      };
      return this.stopped;
    }
    return undefined;
  }
}
