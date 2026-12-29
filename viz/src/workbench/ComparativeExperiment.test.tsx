import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  compareCapturedOutcome,
  evidenceForAction,
  firstAllocationDivergence,
  ComparativeExperiment,
} from "./ComparativeExperiment";
import type { ComparativeEvidence, ComparativeVariant } from "./ComparativeExperiment";

const variants: ComparativeVariant[] = [
  { id: "a", label: "Program A", program: "print('A')", outcomes: [{ id: "a1", label: "A result" }, { id: "a2", label: "Other result" }] },
  { id: "b", label: "Program B", program: "print('B')", outcomes: [{ id: "b1", label: "B result" }, { id: "b2", label: "Other result" }] },
];

describe("ComparativeExperiment", () => {
  it("compares only complete captured outcomes, never caller-provided match claims", () => {
    const captured: ComparativeEvidence = { actionId: "action-1", status: "captured", outcomeId: "a1", observed: "A result" };
    expect(compareCapturedOutcome("a1", captured)).toBe("match");
    expect(compareCapturedOutcome("a2", captured)).toBe("mismatch");
    expect(compareCapturedOutcome("a1", { ...captured, truncated: true })).toBe("unavailable");
    expect(compareCapturedOutcome("a1", { actionId: "action-1", status: "unavailable", reason: "not captured" })).toBe("unavailable");
    expect(compareCapturedOutcome(undefined, captured)).toBe("unpredicted");
  });
  it("ignores stale variant evidence and accepts only a completed result correlated to the requested action", () => {
    const stale: ComparativeEvidence = { actionId: "previous-action", status: "captured", outcomeId: "a1", observed: "Old result" };
    expect(evidenceForAction("current-action", stale)).toBeUndefined();
    expect(compareCapturedOutcome("a1", evidenceForAction("current-action", stale))).toBe("unavailable");

    const completed: ComparativeEvidence = { actionId: "current-action", status: "captured", outcomeId: "a1", observed: "New result" };
    expect(evidenceForAction("current-action", completed)).toEqual(completed);
    expect(compareCapturedOutcome("a1", evidenceForAction("current-action", completed))).toBe("match");
  });
  it("reports the first ordered allocation-record difference without claiming equivalence beyond the captured records", () => {
    const left: Extract<ComparativeEvidence, { status: "captured" }> = {
      actionId: "left",
      status: "captured",
      outcomeId: "allocation-count:1",
      observed: "one allocation",
      allocations: [{ step: 4, label: "table allocation" }],
    };
    const right: Extract<ComparativeEvidence, { status: "captured" }> = {
      actionId: "right",
      status: "captured",
      outcomeId: "allocation-count:2",
      observed: "two allocations",
      allocations: [{ step: 3, label: "table allocation" }, { step: 7, label: "string allocation" }],
    };
    expect(firstAllocationDivergence(left, right)).toEqual({
      status: "diverged",
      index: 2,
      right: { step: 7, label: "string allocation" },
    });
    expect(firstAllocationDivergence(left, { ...right, allocations: [{ step: 3, label: "table allocation" }] }))
      .toEqual({ status: "same", count: 1 });
  });
  it("renders two independent, explicitly selected prediction and execution panels without executing", () => {
    const onStep = vi.fn(), onRun = vi.fn();
    const html = renderToStaticMarkup(<ComparativeExperiment variants={variants} onStep={onStep} onRun={onRun} />);
    expect(html).toContain("Choose variant 1");
    expect(html).toContain("Choose variant 2");
    expect(html).toContain("Select a variant…");
    expect(html).not.toContain("Edit variant 1 program");
    expect(html).not.toContain("Predict this variant’s outcome");
    expect(html).not.toContain("Step once");
    expect(onStep).not.toHaveBeenCalled();
    expect(onRun).not.toHaveBeenCalled();
  });
});
