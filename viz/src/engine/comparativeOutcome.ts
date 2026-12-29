import type { LuaTransition } from "../worker/protocol";

export type CapturedLuaTransition = {
  actionId: string;
  transition: LuaTransition;
};

export type ComparativeOutcome =
  | {
        status: "captured";
        bucket: "zero" | "one" | "multiple";
        outcomeId: string;
        allocationCount: number;
        allocations: Array<{ step: number; label: string }>;
        detailLabels: string[];
     }
  | { status: "unavailable"; reason: "incomplete" | "truncated" | "no-evidence" };

/**
 * Derive an allocation outcome only from transitions correlated to this action.
 * `executionComplete` describes the capture boundary, not an asserted outcome.
 */
export function deriveComparativeOutcome(
  actionId: string,
  transitions: readonly CapturedLuaTransition[],
  executionComplete: boolean,
): ComparativeOutcome {
  if (!executionComplete) return { status: "unavailable", reason: "incomplete" };

  const relevant = transitions
    .filter((record) => record.actionId === actionId)
    .map((record) => record.transition);
  if (relevant.length === 0) return { status: "unavailable", reason: "no-evidence" };
  if (relevant.some((transition) => transition.changesTruncated)) {
    return { status: "unavailable", reason: "truncated" };
  }

  const allocations = relevant.flatMap((transition) =>
    transition.changes
      .filter((change) => change.kind === "allocation")
      .map((change) => ({ step: transition.toStep, label: change.label })));
  const allocationCount = allocations.length;
  return {
    status: "captured",
    bucket: allocationCount === 0 ? "zero" : allocationCount === 1 ? "one" : "multiple",
    outcomeId: allocationCount >= 5 ? "allocation-count:5+" : `allocation-count:${allocationCount}`,
    allocationCount,
    allocations,
    detailLabels: allocations.map((change) => change.label),
  };
}
