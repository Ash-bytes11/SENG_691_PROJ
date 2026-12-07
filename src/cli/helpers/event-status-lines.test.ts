import { describe, expect, test } from "bun:test";
import { formatEventStatusLines } from "./event-status-lines";

describe("event status lines", () => {
  test("budget warnings and stops render their message", () => {
    expect(
      formatEventStatusLines("budget_warning", { message: "75% used" }),
    ).toEqual(["⚠ 75% used"]);
    expect(formatEventStatusLines("budget_stop", {})?.[0]).toContain(
      "Task stopped",
    );
  });

  test("retry lines keep their previous wording", () => {
    expect(
      formatEventStatusLines("retry", {
        attempt: 2,
        max_attempts: 5,
        delay_ms: 2000,
        message: "overloaded",
      }),
    ).toEqual([
      "Provider stream error, retrying (attempt 2/5, in 2s): overloaded",
    ]);
  });

  test("compaction keeps its own component", () => {
    expect(formatEventStatusLines("compaction", {})).toBeUndefined();
  });
});
