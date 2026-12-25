import { useState } from "react";
import "./visual-experiment.css";

export type VisualExperimentExample = {
  id: string;
  title: string;
  prompt: string;
  predictions: readonly { id: string; label: string }[];
};

export type VisualExperimentEvidence =
  | { status: "captured"; outcomeId: string; observed: string; detail?: string }
  | { status: "unavailable"; reason: string };

export type VisualExperimentAction = {
  example: VisualExperimentExample;
  predictionId: string;
};

export function compareExperiment(prediction: string | undefined, evidence: VisualExperimentEvidence | undefined) {
  if (!evidence || evidence.status === "unavailable") return "unavailable" as const;
  return prediction === evidence.outcomeId ? "match" as const : "mismatch" as const;
}

export function experimentActionsDisabled(hasPrediction: boolean, canExecute: boolean) {
  return !hasPrediction || !canExecute;
}

export function requestExperimentExecution(action: VisualExperimentAction, mode: "step" | "run", callbacks: {
  onStep: (action: VisualExperimentAction) => void;
  onRun: (action: VisualExperimentAction) => void;
}) {
  if (mode === "step") callbacks.onStep(action);
  else callbacks.onRun(action);
}

export function VisualExperiment({
  examples,
  evidence,
  onSelect,
  onStep,
  onRun,
  canExecute = true,
}: {
  examples: readonly VisualExperimentExample[];
  evidence?: VisualExperimentEvidence;
  onSelect: (example: VisualExperimentExample) => void;
  onStep: (action: VisualExperimentAction) => void;
  onRun: (action: VisualExperimentAction) => void;
  canExecute?: boolean;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [predictionId, setPredictionId] = useState("");
  const selected = examples.find((example) => example.id === selectedId);
  const validPrediction = selected?.predictions.some((item) => item.id === predictionId) ? predictionId : "";
  const result = compareExperiment(validPrediction, evidence);
  const select = (id: string) => {
    setSelectedId(id);
    setPredictionId("");
    const example = examples.find((item) => item.id === id);
    if (example) onSelect(example);
  };
  const action = () => selected && validPrediction ? { example: selected, predictionId: validPrediction } : null;
  return <section className="visual-experiment" aria-labelledby="visual-experiment-title">
    <h2 id="visual-experiment-title">Visual experiment</h2>
    <label className="ve-field">Choose an example
      <select value={selectedId} onChange={(event) => select(event.target.value)}>
        <option value="">Select an example…</option>
        {examples.map((example) => <option key={example.id} value={example.id}>{example.title}</option>)}
      </select>
    </label>
    {selected && <div className="ve-work">
      <p>{selected.prompt}</p>
      <fieldset><legend>Predict before executing</legend>
        {selected.predictions.map((prediction) => <label key={prediction.id}>
          <input type="radio" name={`ve-prediction-${selected.id}`} value={prediction.id} checked={validPrediction === prediction.id}
            onChange={() => setPredictionId(prediction.id)} /> {prediction.label}
        </label>)}
      </fieldset>
      <div className="ve-actions">
          <button type="button" disabled={experimentActionsDisabled(Boolean(validPrediction), canExecute)} onClick={() => { const value = action(); if (value) requestExperimentExecution(value, "step", { onStep, onRun }); }}>Step once</button>
          <button type="button" disabled={experimentActionsDisabled(Boolean(validPrediction), canExecute)} onClick={() => { const value = action(); if (value) requestExperimentExecution(value, "run", { onStep, onRun }); }}>Run</button>
      </div>
      <div className="ve-comparison" aria-live="polite">
        <h3>Prediction vs. runtime evidence</h3>
        <p><strong>Predicted:</strong> {selected.predictions.find((item) => item.id === validPrediction)?.label ?? "Make a prediction first."}</p>
        {evidence?.status === "captured"
          ? <><p><strong>Observed:</strong> {evidence.observed}</p>{evidence.detail && <p>{evidence.detail}</p>}
            <p className={`ve-result ve-${result}`}><strong>{result === "match" ? "Prediction matches observation" : "Prediction differs from observation"}</strong></p></>
          : <p className="ve-result ve-unavailable"><strong>Observed:</strong> unavailable{evidence?.status === "unavailable" ? ` — ${evidence.reason}` : " — run or step to request captured runtime evidence."}</p>}
      </div>
    </div>}
  </section>;
}
