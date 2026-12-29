import { useRef, useState } from "react";
import "./comparative-experiment.css";

export type ComparativeVariant = {
  id: string;
  label: string;
  program: string;
  outcomes: readonly { id: string; label: string }[];
};

export type ComparativeEvidence =
  | {
      actionId: string;
      status: "captured";
      outcomeId: string;
      observed: string;
      detail?: string;
      allocations?: readonly { step: number; label: string }[];
      truncated?: false;
    }
  | {
      actionId: string;
      status: "captured";
      outcomeId: string;
      observed: string;
      detail?: string;
      allocations?: readonly { step: number; label: string }[];
      truncated: true;
    }
  | { actionId: string; status: "unavailable"; reason: string };

export type ComparativeAction = { actionId: string; variant: ComparativeVariant; predictionId: string };
export type ComparativeResult = "match" | "mismatch" | "unavailable" | "unpredicted";

export function evidenceForAction(actionId: string | undefined, evidence: ComparativeEvidence | undefined) {
  return actionId && evidence?.actionId === actionId ? evidence : undefined;
}

export function compareCapturedOutcome(predictionId: string | undefined, evidence: ComparativeEvidence | undefined): ComparativeResult {
  if (!predictionId) return "unpredicted";
  if (!evidence || evidence.status !== "captured" || evidence.truncated) return "unavailable";
  return predictionId === evidence.outcomeId ? "match" : "mismatch";
}

export type AllocationDifference =
  | { status: "same"; count: number }
  | { status: "diverged"; index: number; left?: { step: number; label: string }; right?: { step: number; label: string } };

export function firstAllocationDivergence(
  left: Extract<ComparativeEvidence, { status: "captured" }>,
  right: Extract<ComparativeEvidence, { status: "captured" }>,
): AllocationDifference {
  const leftAllocations = left.allocations ?? [];
  const rightAllocations = right.allocations ?? [];
  const length = Math.max(leftAllocations.length, rightAllocations.length);
  for (let index = 0; index < length; index += 1) {
    const leftAllocation = leftAllocations[index];
    const rightAllocation = rightAllocations[index];
    if (!leftAllocation || !rightAllocation || leftAllocation.label !== rightAllocation.label) {
      return { status: "diverged", index: index + 1, left: leftAllocation, right: rightAllocation };
    }
  }
  return { status: "same", count: length };
}

export function ComparativeExperiment({
  variants, evidence = {}, onStep, onRun, canExecute = true,
}: {
  variants: readonly ComparativeVariant[];
  evidence?: Readonly<Record<string, ComparativeEvidence | undefined>>;
  onStep: (action: ComparativeAction) => void;
  onRun: (action: ComparativeAction) => void;
  canExecute?: boolean;
}) {
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [predictions, setPredictions] = useState<Record<string, string>>({});
  const [requested, setRequested] = useState<Record<string, string>>({});
  const [programDrafts, setProgramDrafts] = useState<Record<string, string>>({});
  const nextAction = useRef(0);
  const selectedVariants = ["left", "right"] as const;
  const choose = (slot: string, id: string) => {
    setSelected((old) => ({ ...old, [slot]: id }));
    setPredictions((old) => ({ ...old, [slot]: "" }));
    setRequested((old) => ({ ...old, [slot]: "" }));
  };
  return <section className="comparative-experiment" aria-labelledby="comparative-title">
    <h2 id="comparative-title">Compare two program variants</h2>
    <p>Select distinct variants, make a prediction, then explicitly execute each one. Only returned captured outcomes are compared.</p>
    <div className="comparative-columns">
      {selectedVariants.map((slot, index) => {
        const variant = variants.find((item) => item.id === selected[slot]);
        const prediction = variant?.outcomes.some((item) => item.id === predictions[slot]) ? predictions[slot] : "";
        const actionId = requested[slot];
        const candidate = variant ? evidence[variant.id] : undefined;
        const captured = evidenceForAction(actionId, candidate);
        const result = compareCapturedOutcome(prediction, captured);
        const program = variant ? programDrafts[variant.id] ?? variant.program : "";
        const other = selected[selectedVariants[1 - index]];
        return <section className="comparative-card" key={slot} aria-labelledby={`comparative-${slot}-title`}>
          <h3 id={`comparative-${slot}-title`}>Variant {index + 1}</h3>
          <label>Choose program variant
            <select aria-label={`Choose variant ${index + 1}`} value={selected[slot] ?? ""} onChange={(event) => choose(slot, event.target.value)}>
              <option value="">Select a variant…</option>
              {variants.filter((item) => item.id !== other).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          {variant && <>
            <label>Edit {variant.label} program
              <textarea
                aria-label={`Edit variant ${index + 1} program`}
                spellCheck={false}
                value={program}
                onChange={(event) => {
                  const nextProgram = event.currentTarget.value;
                  setProgramDrafts((old) => ({ ...old, [variant.id]: nextProgram }));
                  setRequested((old) => ({ ...old, [slot]: "" }));
                }}
              />
            </label>
            <fieldset><legend>Predict this variant’s outcome</legend>
              {variant.outcomes.map((outcome) => <label key={outcome.id}>
                <input type="radio" name={`comparative-${slot}-prediction`} checked={prediction === outcome.id}
                  onChange={() => { setPredictions((old) => ({ ...old, [slot]: outcome.id })); setRequested((old) => ({ ...old, [slot]: "" })); }} />
                {outcome.label}
              </label>)}
            </fieldset>
            <div className="comparative-actions">
              <button disabled={!prediction || !canExecute} onClick={() => {
                const actionId = `comparative-${++nextAction.current}`;
                setRequested((old) => ({ ...old, [slot]: actionId }));
                onStep({ actionId, variant: { ...variant, program }, predictionId: prediction });
              }}>Step once</button>
              <button disabled={!prediction || !canExecute} onClick={() => {
                const actionId = `comparative-${++nextAction.current}`;
                setRequested((old) => ({ ...old, [slot]: actionId }));
                onRun({ actionId, variant: { ...variant, program }, predictionId: prediction });
              }}>Run</button>
            </div>
            <div className="comparative-result" aria-live="polite">
              <strong>Prediction:</strong> {variant.outcomes.find((item) => item.id === prediction)?.label ?? "Make a prediction first."}
              {captured?.status === "captured" && !captured.truncated
                ? <><p><strong>Captured outcome:</strong> {captured.observed}</p>{captured.detail && <p>{captured.detail}</p>}
                  <p>{result === "match" ? "Prediction matches captured outcome." : "Prediction differs from captured outcome."}</p></>
                : <p><strong>Comparison unavailable:</strong> {!actionId ? "execute this variant after predicting." : captured?.status === "unavailable" ? captured.reason : captured?.truncated ? "captured evidence is truncated." : "waiting for a completed result correlated to this action."}</p>}
            </div>
          </>}
        </section>;
      })}
    </div>
    {(() => {
      const leftVariant = variants.find((item) => item.id === selected.left);
      const rightVariant = variants.find((item) => item.id === selected.right);
      const left = leftVariant ? evidenceForAction(requested.left, evidence[leftVariant.id]) : undefined;
      const right = rightVariant ? evidenceForAction(requested.right, evidence[rightVariant.id]) : undefined;
      if (left?.status !== "captured" || right?.status !== "captured" || left.truncated || right.truncated) return null;
      const divergence = firstAllocationDivergence(left, right);
      return <section className="comparative-cross-run" role="status" aria-live="polite">
        <h3>Captured cross-run comparison</h3>
        <p>Variant 1: {left.allocations?.length ?? 0} allocation records. Variant 2: {right.allocations?.length ?? 0} allocation records.</p>
        {divergence.status === "same"
          ? <p>No divergence was observed in the ordered allocation records. This does not establish equivalence beyond those records.</p>
          : <p>
            First observed allocation divergence at record #{divergence.index}:{" "}
            Variant 1 {divergence.left ? `${divergence.left.label} (transition step ${divergence.left.step})` : "has no corresponding allocation"};{" "}
            Variant 2 {divergence.right ? `${divergence.right.label} (transition step ${divergence.right.step})` : "has no corresponding allocation"}.
          </p>}
      </section>;
    })()}
  </section>;
}
