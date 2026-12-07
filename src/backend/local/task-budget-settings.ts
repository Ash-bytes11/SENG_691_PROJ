import { settingsManager } from "@/settings-manager";
import { debugWarn } from "@/utils/debug";

/**
 * Per task resource budgets for the local backend.
 *
 * A "task" is one user prompt plus every model step and tool call the agent
 * makes to answer it. Limits live in the `taskBudgets` block of
 * ~/.letta/settings.json. A limit set to 0 or null is disabled.
 */
export interface TaskBudgetLimits {
  enabled: boolean;
  /** Prompt tokens summed over every model step in the task. */
  maxInputTokens: number | null;
  /** Completion tokens summed over every model step in the task. */
  maxOutputTokens: number | null;
  /** Tool calls requested by the model during the task. */
  maxToolCalls: number | null;
  /** Wall clock time from the task's first model step, in seconds. */
  maxRunTimeSeconds: number | null;
  /** Fraction of a limit at which the user is warned once. */
  warnAtFraction: number;
}

export const DEFAULT_TASK_BUDGETS: TaskBudgetLimits = {
  enabled: true,
  maxInputTokens: 2_000_000,
  maxOutputTokens: 100_000,
  maxToolCalls: 100,
  maxRunTimeSeconds: 1_800,
  warnAtFraction: 0.75,
};

export const TASK_BUDGET_SETTINGS_KEY = "taskBudgets";

function limitValue(
  raw: Record<string, unknown>,
  key: keyof TaskBudgetLimits,
  fallback: number | null,
): number | null {
  if (!Object.hasOwn(raw, key)) return fallback;
  const value = raw[key];
  if (value === null || value === 0) return null;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  debugWarn("task-budgets", `Ignoring invalid ${key} value`, value);
  return fallback;
}

/**
 * Merge a user supplied settings block over the defaults. Invalid values fall
 * back to the default for that field so a typo never disables protection.
 */
export function resolveTaskBudgetLimits(raw: unknown): TaskBudgetLimits {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_TASK_BUDGETS };
  }
  const record = raw as Record<string, unknown>;
  const warn = record.warnAtFraction;
  return {
    enabled:
      typeof record.enabled === "boolean"
        ? record.enabled
        : DEFAULT_TASK_BUDGETS.enabled,
    maxInputTokens: limitValue(
      record,
      "maxInputTokens",
      DEFAULT_TASK_BUDGETS.maxInputTokens,
    ),
    maxOutputTokens: limitValue(
      record,
      "maxOutputTokens",
      DEFAULT_TASK_BUDGETS.maxOutputTokens,
    ),
    maxToolCalls: limitValue(
      record,
      "maxToolCalls",
      DEFAULT_TASK_BUDGETS.maxToolCalls,
    ),
    maxRunTimeSeconds: limitValue(
      record,
      "maxRunTimeSeconds",
      DEFAULT_TASK_BUDGETS.maxRunTimeSeconds,
    ),
    warnAtFraction:
      typeof warn === "number" && warn > 0 && warn < 1
        ? warn
        : DEFAULT_TASK_BUDGETS.warnAtFraction,
  };
}

/**
 * Read limits from the global settings file. The first time budgets are
 * resolved the defaults are written into the settings file so users can see
 * and edit them. Falls back to defaults when settings are not initialized.
 */
export function loadTaskBudgetLimits(): TaskBudgetLimits {
  try {
    const settings = settingsManager.getSettings() as unknown as Record<
      string,
      unknown
    >;
    const raw = settings[TASK_BUDGET_SETTINGS_KEY];
    if (raw === undefined) {
      settingsManager.updateSettings({
        [TASK_BUDGET_SETTINGS_KEY]: { ...DEFAULT_TASK_BUDGETS },
      } as never);
    }
    return resolveTaskBudgetLimits(raw);
  } catch {
    return { ...DEFAULT_TASK_BUDGETS };
  }
}
