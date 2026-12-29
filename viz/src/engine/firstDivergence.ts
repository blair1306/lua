import type { LuaSnapshot } from "../worker/protocol";
import { compareSnapshots, type StateComparisonEntry } from "./stateComparison";

export type FirstDivergenceResult =
  | {
      status: "changed";
      beforeStep: number;
      afterStep: number;
      entry: StateComparisonEntry & { status: "changed" };
    }
  | { status: "none" }
  | {
      status: "unavailable";
      beforeStep?: number;
      afterStep?: number;
      reason: "insufficient-snapshots" | "invalid-order" | "incomplete-evidence" | "scope-mismatch";
    };

/**
 * Find the earliest changed register in chronological snapshots. A negative result
 * is returned only when every consecutive comparison has complete evidence.
 */
export function firstDivergence(snapshots: readonly LuaSnapshot[]): FirstDivergenceResult {
  if (snapshots.length < 2) return { status: "unavailable", reason: "insufficient-snapshots" };

  for (let index = 1; index < snapshots.length; index += 1) {
    const before = snapshots[index - 1];
    const after = snapshots[index];
    if (!Number.isFinite(before.step) || !Number.isFinite(after.step) || after.step <= before.step) {
      return { status: "unavailable", beforeStep: before.step, afterStep: after.step, reason: "invalid-order" };
    }

    const comparison = compareSnapshots(before, after);
    if (comparison.scopeMismatch) {
      return { status: "unavailable", beforeStep: before.step, afterStep: after.step, reason: "scope-mismatch" };
    }
    if (comparison.truncated || comparison.entries.length === 0
      || comparison.entries.some((entry) => entry.status === "unavailable")) {
      return { status: "unavailable", beforeStep: before.step, afterStep: after.step, reason: "incomplete-evidence" };
    }
    const changed = comparison.entries.find((entry) => entry.status === "changed");
    if (changed) {
      return {
        status: "changed",
        beforeStep: before.step,
        afterStep: after.step,
        entry: changed as StateComparisonEntry & { status: "changed" },
      };
    }
  }
  return { status: "none" };
}
