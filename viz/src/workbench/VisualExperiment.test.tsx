import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { compareExperiment, experimentActionsDisabled, requestExperimentExecution, VisualExperiment } from "./VisualExperiment";
import type { VisualExperimentEvidence } from "./VisualExperiment";

const examples = [{ id: "branch", title: "A branch", prompt: "Which path runs?", predictions: [
  { id: "yes", label: "The true branch" }, { id: "no", label: "The false branch" },
] }];

describe("VisualExperiment", () => {
  it("selection is explicit and never executes", () => {
    const onSelect = vi.fn(), onStep = vi.fn(), onRun = vi.fn();
    const html = renderToStaticMarkup(<VisualExperiment examples={examples} onSelect={onSelect} onStep={onStep} onRun={onRun} />);
    expect(html).toContain("Select an example…");
    expect(html).not.toContain("Step once");
    expect(onSelect).not.toHaveBeenCalled();
    expect(onStep).not.toHaveBeenCalled();
    expect(onRun).not.toHaveBeenCalled();
  });
  it("classifies captured prediction match and mismatch", () => {
    const evidence: VisualExperimentEvidence = { status: "captured", outcomeId: "yes", observed: "true branch ran" };
    expect(compareExperiment("yes", evidence)).toBe("match");
    expect(compareExperiment("no", evidence)).toBe("mismatch");
    const onStep = vi.fn(), onRun = vi.fn();
    const action = { example: examples[0], predictionId: "yes" };
    requestExperimentExecution(action, "step", { onStep, onRun });
    expect(onStep).toHaveBeenCalledWith(action);
    expect(onRun).not.toHaveBeenCalled();
  });
  it("clearly reports unavailable evidence without inventing an observation", () => {
    const evidence: VisualExperimentEvidence = { status: "unavailable", reason: "capture was not returned" };
    expect(compareExperiment("yes", evidence)).toBe("unavailable");
    expect(evidence).toEqual({ status: "unavailable", reason: "capture was not returned" });
  });
  it("keeps explicit execution disabled while the caller reports the engine unavailable", () => {
    expect(experimentActionsDisabled(true, false)).toBe(true);
    expect(experimentActionsDisabled(false, true)).toBe(true);
    expect(experimentActionsDisabled(true, true)).toBe(false);
  });
});
