import { Fragment, useEffect, useMemo, useState } from "react";
import type { LuaChange, LuaGcSnapshot, LuaObservedValue, LuaSnapshot, LuaTransition } from "../worker/protocol";
import "./learning-challenges.css";

export type LearningEvidenceKind = "register-write" | "register-value" | "branch" | "gc-state" | "object-field";

export type LearningEvidence = {
  transition: LuaTransition;
  snapshot?: LuaSnapshot | null;
  gc?: LuaGcSnapshot | null;
  /** GC snapshot captured before the step that produced `transition`. */
  baselineGc?: LuaGcSnapshot | null;
  /** Challenge whose example was most recently loaded, when known. */
  loadedChallengeId?: string;
};

export type LearningChoice = { id: string; label: string };

export type LearningChallenge = {
  id: string;
  title: string;
  prompt: string;
  source: string;
  question: string;
  choices: readonly LearningChoice[];
  evidenceKind: LearningEvidenceKind;
  /** Instruction that must be captured before this challenge can be checked. */
  opcode?: string;
  /** Source line of the expected instruction, when it helps distinguish examples. */
  evidenceLine?: number;
  /** Derives the supported choice id from captured evidence alone. */
  expectedValue?: (evidence: LearningEvidence) => string | undefined;
  /** Alternative predicate form: marks each choice supported by captured evidence. */
  expectedPredicate?: (choiceId: string, evidence: LearningEvidence) => boolean;
};

export type ChallengeEvaluation =
  | { status: "no-evidence"; message: string }
  | { status: "source-mismatch"; message: string }
  | { status: "wrong-instruction"; message: string }
  | { status: "awaiting-evidence"; message: string }
  | { status: "resolved"; expectedChoiceId: string; observed: string; explanation: string };

export type LearningComparison = {
  status: "match" | "mismatch";
  predictionId: string;
  expectedChoiceId: string;
  observed: string;
  explanation: string;
  transitionId: string;
};

export type LearningPhase = "predict" | "run" | "compare";
export type LearningChallengeProps = {
  challenges?: readonly LearningChallenge[];
  transition?: LuaTransition | null;
  snapshot?: LuaSnapshot | null;
  gc?: LuaGcSnapshot | null;
  source?: string;
  programLoadPending?: boolean;
  onLoadSource?: (source: string) => void;
  onStep?: () => void;
  className?: string;
};

const phases: readonly { id: LearningPhase; label: string }[] = [
  { id: "predict", label: "Predict" },
  { id: "run", label: "Run" },
  { id: "compare", label: "Compare" },
];

export function observedValueText(value?: LuaObservedValue | null): string {
  return value ? `${value.tag}: ${String(value.value)}` : "not captured";
}

function gcStateTransitions(transition: LuaTransition): string[] {
  const result: string[] = [];
  for (const change of transition.changes) {
    if (change.kind !== "gc") continue;
    if (change.before?.tag === "gc-state" && change.after?.tag === "gc-state" && change.before.value !== change.after.value) {
      result.push(`${String(change.before.value)} → ${String(change.after.value)}`);
      continue;
    }
    const label = change.label.match(/^GC state (\d+) -> (\d+)$/);
    if (label && label[1] !== label[2]) result.push(`GC state ${label[1]} → ${label[2]}`);
  }
  return result;
}

function snapshotGcTransition(evidence: LearningEvidence): string | undefined {
  const { baselineGc, gc, transition } = evidence;
  if (!baselineGc || !gc || !transition) return undefined;
  const before = `${baselineGc.stateName}/${baselineGc.kindName}`;
  const after = `${gc.stateName}/${gc.kindName}`;
  return before === after ? undefined : `GC snapshot ${before} → ${after}`;
}

function hasGcEvidence(evidence: LearningEvidence): boolean {
  return gcStateTransitions(evidence.transition).length > 0 || Boolean(snapshotGcTransition(evidence));
}

function registerChanges(transition: LuaTransition): LuaChange[] {
  return transition.changes.filter((change) => change.kind === "register" && change.register !== undefined);
}

/** Builds an evidence-only description of the captured transition; no predicted values are assumed. */
export function describeLearningEvidence(evidence: LearningEvidence): string {
  const { transition, gc } = evidence;
  const details: string[] = [];
  const gcChanges = gcStateTransitions(transition);
  if (gcChanges.length) details.push(`GC state changes: ${gcChanges.slice(0, 3).join(", ")}${gcChanges.length > 3 ? ` (+${gcChanges.length - 3} more)` : ""}`);
  const gcSnapshot = snapshotGcTransition(evidence);
  if (gcSnapshot) details.push(gcSnapshot);
  for (const change of registerChanges(transition).slice(0, 3)) {
    details.push(`${change.label}: ${observedValueText(change.before)} → ${observedValueText(change.after)}`);
  }
  for (const change of transition.changes.filter((item) => item.kind === "object" && item.field !== undefined).slice(0, 2)) {
    details.push(`${change.label}: ${observedValueText(change.before)} → ${observedValueText(change.after)}`);
  }
  for (const branch of transition.branches.filter((item) => item.outcome === "taken").slice(0, 2)) {
    details.push(`branch "${branch.label}" ${branch.outcome}${branch.detail ? ` (${branch.detail})` : ""}`);
  }
  if (gc && !details.some((item) => item.startsWith("GC"))) details.push(`GC snapshot ${gc.stateName}/${gc.kindName}`);
  if (!details.length) {
    details.push(transition.description || `step ${transition.toStep} recorded ${transition.changes.length} change(s)`);
  }
  return `Step ${transition.fromStep} → ${transition.toStep} (${transition.opcode ?? transition.kind}): ${details.join("; ")}.`;
}

function resolveExpectedChoice(challenge: LearningChallenge, evidence: LearningEvidence): string | undefined {
  if (challenge.expectedValue) {
    const id = challenge.expectedValue(evidence);
    return id && challenge.choices.some((choice) => choice.id === id) ? id : undefined;
  }
  if (challenge.expectedPredicate) {
    const matches = challenge.choices.filter((choice) => challenge.expectedPredicate?.(choice.id, evidence));
    return matches.length === 1 ? matches[0].id : undefined;
  }
  return undefined;
}

/** Checks captured evidence against the challenge's instruction and expected answer. */
export function evaluateLearningChallenge(
  challenge: LearningChallenge,
  evidence: LearningEvidence | null | undefined,
): ChallengeEvaluation {
  if (!evidence || !evidence.transition) {
    return { status: "no-evidence", message: "No captured transition yet. Load this challenge's example and step to gather evidence." };
  }
  const transition = evidence.transition;
  const instruction = transition.opcode ?? transition.kind;
  if (evidence.loadedChallengeId && evidence.loadedChallengeId !== challenge.id) {
    return {
      status: "source-mismatch",
      message: `The loaded source belongs to another challenge, not "${challenge.title}". Load the example and step through its ${challenge.opcode ?? "target"} instruction.`,
    };
  }
  if (challenge.opcode && transition.opcode !== challenge.opcode) {
    return {
      status: "wrong-instruction",
      message: `Captured step ${transition.step} is ${instruction}, not the ${challenge.opcode} instruction for "${challenge.title}". Load the example and step until ${challenge.opcode} is captured.`,
    };
  }
  if (challenge.evidenceLine !== undefined && transition.line !== challenge.evidenceLine) {
    return {
      status: "wrong-instruction",
      message: `Captured step ${transition.step} is on line ${transition.line ?? "?"}, not the expected line ${challenge.evidenceLine}. Load the example and step through its ${challenge.opcode ?? "target"} instruction.`,
    };
  }
  const expectedChoiceId = resolveExpectedChoice(challenge, evidence);
  if (!expectedChoiceId) {
    const hint = challenge.evidenceKind === "gc-state"
      ? "Keep stepping through the allocations until the collector records a GC state change, or step the collector explicitly."
      : `Step until ${challenge.opcode ?? "the target instruction"} records the ${challenge.evidenceKind.replace("-", " ")} evidence.`;
    return { status: "awaiting-evidence", message: `The captured ${instruction} does not yet include the evidence needed to check this challenge. ${hint}` };
  }
  const observed = describeLearningEvidence(evidence);
  return {
    status: "resolved",
    expectedChoiceId,
    observed,
    explanation: `${observed} The evidence supports "${challenge.choices.find((choice) => choice.id === expectedChoiceId)?.label ?? expectedChoiceId}".`,
  };
}

/** Compares a prediction with the outcome derived strictly from captured evidence. */
export function compareLearningPrediction(
  challenge: LearningChallenge,
  predictionId: string | undefined,
  evidence: LearningEvidence | null | undefined,
): Exclude<ChallengeEvaluation, { status: "resolved" }> | LearningComparison {
  const evaluation = evaluateLearningChallenge(challenge, evidence);
  if (evaluation.status !== "resolved") return evaluation;
  if (!predictionId) {
    return {
      status: "awaiting-evidence",
      message: `Choose a prediction before comparing. Captured evidence: ${evaluation.observed}`,
    };
  }
  const prediction = challenge.choices.find((choice) => choice.id === predictionId);
  const expected = challenge.choices.find((choice) => choice.id === evaluation.expectedChoiceId);
  const matched = predictionId === evaluation.expectedChoiceId;
  return {
    status: matched ? "match" : "mismatch",
    predictionId,
    expectedChoiceId: evaluation.expectedChoiceId,
    observed: evaluation.observed,
    explanation: matched
      ? `Prediction "${prediction?.label ?? predictionId}" matches the captured evidence. ${evaluation.observed}`
      : `Prediction "${prediction?.label ?? predictionId}" differs from the captured evidence; observed answer is "${expected?.label ?? evaluation.expectedChoiceId}". ${evaluation.observed}`,
    transitionId: evidence?.transition.id ?? "",
  };
}

/** Challenges about facts observable in captured transitions, snapshots and GC state. */
export const DEFAULT_CHALLENGES: readonly LearningChallenge[] = [
  {
    id: "move-destination",
    title: "Where does MOVE write?",
    prompt: "Load the example, predict the destination register, then step until the MOVE instruction is captured.",
    source: "local a = 7\nlocal b = a\nreturn b",
    question: "Which register does the captured MOVE instruction write?",
    choices: [
      { id: "R0", label: "R0 (holds a)" },
      { id: "R1", label: "R1 (holds b)" },
      { id: "R2", label: "R2" },
      { id: "R3", label: "R3" },
    ],
    evidenceKind: "register-write",
    opcode: "MOVE",
    evidenceLine: 2,
    expectedValue: (evidence) => {
      const change = registerChanges(evidence.transition).find((item) => item.after && item.before?.value !== item.after.value);
      return change?.register !== undefined ? `R${change.register}` : undefined;
    },
  },
  {
    id: "add-result",
    title: "What does ADD produce?",
    prompt: "Load the example, predict the integer produced by ADD, then step until ADD is captured.",
    source: "local a, b, c = 10, 20, 0\nc = a + b\nreturn c",
    question: "Which value does the captured ADD instruction write into the destination register?",
    choices: [
      { id: "0", label: "0" },
      { id: "10", label: "10" },
      { id: "20", label: "20" },
      { id: "30", label: "30" },
    ],
    evidenceKind: "register-value",
    opcode: "ADD",
    evidenceLine: 2,
    expectedValue: (evidence) => {
      const change = registerChanges(evidence.transition).find((item) => item.after?.tag === "integer");
      return change?.after ? String(change.after.value) : undefined;
    },
  },
  {
    id: "table-lookup",
    title: "What does a table lookup read?",
    prompt: "Load the example, predict the value loaded by GETFIELD, then step until GETFIELD is captured.",
    source: "local t = { x = 42 }\nlocal v = t.x\nreturn v",
    question: "Which value does the captured GETFIELD lookup load into R1?",
    choices: [
      { id: "nil", label: "nil" },
      { id: "42", label: "integer: 42" },
      { id: "x", label: 'string: "x"' },
      { id: "table", label: "the table reference" },
    ],
    evidenceKind: "register-value",
    opcode: "GETFIELD",
    evidenceLine: 2,
    expectedValue: (evidence) => {
      const change = registerChanges(evidence.transition).find((item) => item.register === 1 && item.after);
      return change?.after ? (change.after.tag === "nil" ? "nil" : String(change.after.value)) : undefined;
    },
  },
  {
    id: "gc-state",
    title: "Does the GC state change?",
    prompt: "Load the example, predict what the collector's state does, then step or run until allocation triggers GC activity.",
    source: 'local s = ""\nfor i = 1, 60 do s = s .. "abcdefghij" end\nreturn s',
    question: "When the collector runs during this program, what does the captured GC evidence show?",
    choices: [
      { id: "changed", label: "Yes — the GC state changes" },
      { id: "unchanged", label: "No — the GC state stays the same" },
    ],
    evidenceKind: "gc-state",
    expectedValue: (evidence) => {
      if (hasGcEvidence(evidence)) return "changed";
      if (evidence.snapshot?.status === 0 || evidence.transition.operation === "terminal") return "unchanged";
      return undefined;
    },
  },
];

type LoadedBaseline = { challengeId: string; step: number | null; gc: LuaGcSnapshot | null };
type ChallengeResultMap = Record<string, LearningComparison | undefined>;
type MessageMap = Record<string, string | undefined>;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

export function LearningChallenges({
  challenges = DEFAULT_CHALLENGES,
  transition,
  snapshot,
  gc,
  source,
  programLoadPending = false,
  onLoadSource,
  onStep,
  className,
}: LearningChallengeProps) {
  const [selectedId, setSelectedId] = useState(challenges[0]?.id ?? "");
  const [predictions, setPredictions] = useState<Record<string, string>>({});
  const [results, setResults] = useState<ChallengeResultMap>({});
  const [messages, setMessages] = useState<MessageMap>({});
  const [awaiting, setAwaiting] = useState<Record<string, boolean>>({});
  const [baselines, setBaselines] = useState<Record<string, LoadedBaseline | undefined>>({});
  const [stats, setStats] = useState({ score: 0, attempts: 0 });
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.("change", update);
    query.addListener?.(update);
    return () => {
      query.removeEventListener?.("change", update);
      query.removeListener?.(update);
    };
  }, []);

  const selected = challenges.find((challenge) => challenge.id === selectedId) ?? challenges[0];
  const baseline = selected ? baselines[selected.id] : undefined;
  const baselineGc = baseline?.gc ?? null;
  const evidence: LearningEvidence | undefined = useMemo(() => transition ? {
    transition, snapshot, gc, baselineGc,
  } : undefined, [transition, snapshot, gc, baselineGc]);

  useEffect(() => {
    if (!selected || !awaiting[selected.id]) return;
    if (programLoadPending || source !== undefined && source !== selected.source
      || !snapshot || snapshot.step === 0 || !evidence) return;
    if (baselines[selected.id]?.step !== null && baselines[selected.id]?.step !== undefined
      && evidence.transition.toStep <= baselines[selected.id]!.step!) return;
    const predictionId = predictions[selected.id];
    if (!predictionId) return;
    const evaluated = compareLearningPrediction(selected, predictionId, evidence);
    if ("message" in evaluated) {
      setMessages((old) => old[selected.id] === evaluated.message ? old : { ...old, [selected.id]: evaluated.message });
      if (evaluated.status === "no-evidence") {
        setAwaiting((old) => ({ ...old, [selected.id]: false }));
      }
    } else {
      setResults((old) => ({ ...old, [selected.id]: evaluated }));
      setMessages((old) => ({ ...old, [selected.id]: undefined }));
      setAwaiting((old) => ({ ...old, [selected.id]: false }));
      setStats((old) => ({ score: old.score + (evaluated.status === "match" ? 1 : 0), attempts: old.attempts + 1 }));
    }
  }, [awaiting, evidence, predictions, selected, source, programLoadPending, snapshot, baselines]);

  const phase: LearningPhase = selected
    ? results[selected.id] ? "compare" : awaiting[selected.id] ? "run" : "predict"
    : "predict";
  const phaseIndex = phases.findIndex((item) => item.id === phase);
  const result = selected ? results[selected.id] : undefined;
  const message = selected ? messages[selected.id] : undefined;
  const liveEvaluation = selected && !result
    ? evaluateLearningChallenge(selected, evidence)
    : undefined;
  const baselineMismatch = Boolean(
    selected && baseline && baseline.challengeId === selected.id && baseline.step !== null
    && transition && transition.toStep <= baseline.step,
  );
  const observedPreview = selected && !result && liveEvaluation?.status === "resolved"
    ? describeLearningEvidence(evidence!)
    : undefined;

  const loadExample = (challenge: LearningChallenge) => {
    setBaselines((old) => ({ ...old, [challenge.id]: { challengeId: challenge.id, step: snapshot?.step ?? null, gc: gc ?? null } }));
    setPredictions((old) => ({ ...old, [challenge.id]: "" }));
    setResults((old) => ({ ...old, [challenge.id]: undefined }));
    setMessages((old) => ({ ...old, [challenge.id]: undefined }));
    setAwaiting((old) => ({ ...old, [challenge.id]: false }));
    onLoadSource?.(challenge.source);
  };

  const retry = (challenge: LearningChallenge) => {
    setPredictions((old) => ({ ...old, [challenge.id]: "" }));
    setResults((old) => ({ ...old, [challenge.id]: undefined }));
    setMessages((old) => ({ ...old, [challenge.id]: undefined }));
    setAwaiting((old) => ({ ...old, [challenge.id]: false }));
  };

  const resetSession = () => {
    setPredictions({});
    setResults({});
    setMessages({});
    setAwaiting({});
    setBaselines({});
    setStats({ score: 0, attempts: 0 });
    setSelectedId(challenges[0]?.id ?? "");
  };

  const stepToCompare = (challenge: LearningChallenge) => {
    if (source !== undefined && source !== challenge.source) {
      setMessages((old) => ({ ...old, [challenge.id]: "Load this challenge's example before comparing evidence." }));
      return;
    }
    if (programLoadPending || !snapshot) {
      setMessages((old) => ({ ...old, [challenge.id]: "Wait for the example to compile before stepping." }));
      return;
    }
    setBaselines((old) => ({ ...old, [challenge.id]: {
      challengeId: challenge.id, step: snapshot.step, gc: gc ?? null,
    } }));
    setResults((old) => ({ ...old, [challenge.id]: undefined }));
    setMessages((old) => ({ ...old, [challenge.id]: undefined }));
    setAwaiting((old) => ({ ...old, [challenge.id]: true }));
    onStep?.();
  };

  return (
    <section className={`learning-challenges${className ? ` ${className}` : ""}`} aria-labelledby="learning-challenges-title">
      <header className="learning-challenges__header">
        <div>
          <span className="learning-challenges__eyebrow">INTERACTIVE CHALLENGES</span>
          <h2 id="learning-challenges-title">Predict, then check captured evidence</h2>
          <p>Answers come only from the transition, snapshot and GC state captured after you step.</p>
        </div>
        <div className="learning-challenges__score" role="status" aria-live="polite">
          <strong>Score {stats.score} / {stats.attempts}</strong>
          <button type="button" onClick={resetSession}>Reset session</button>
        </div>
      </header>

      {challenges.length === 0 ? <p className="learning-challenges__empty">No challenges are available.</p> : <>
        <div className="learning-challenges__tabs" role="group" aria-label="Learning challenges">
          {challenges.map((challenge, index) => <button
            type="button"
            key={challenge.id}
            className={`learning-challenges__tab${selected?.id === challenge.id ? " is-selected" : ""}`}
            aria-pressed={selected?.id === challenge.id}
            onClick={() => setSelectedId(challenge.id)}
          >
            <span>{String(index + 1).padStart(2, "0")}</span>
            <strong>{challenge.title}</strong>
            {results[challenge.id] && <span className="learning-challenges__mark">{results[challenge.id]?.status === "match" ? "✓" : "✗"}</span>}
          </button>)}
        </div>

        {selected && <div className="learning-challenges__card">
          <h3>{selected.title}</h3>
          <p className="learning-challenges__prompt">{selected.prompt}</p>
          <pre className="learning-challenges__source"><code>{selected.source}</code></pre>

          <ol className="learning-challenges__phases" aria-label="Challenge phases" data-phase={phase}>
            {phases.map((item, index) => <li
              key={item.id}
              className={index === phaseIndex ? "is-current" : ""}
              aria-current={index === phaseIndex ? "step" : undefined}
            >
              <span className="learning-challenges__phase-index">{index + 1}</span>
              <span>{item.label}</span>
            </li>)}
          </ol>

          <div className={`learning-challenges__flow${awaiting[selected.id] && !reducedMotion ? " is-animating" : ""}`}
            data-phase={phase} data-reduced-motion={reducedMotion ? "true" : "false"}
            aria-label="Predict, run and compare flow">
            {phases.map((item, index) => <Fragment key={item.id}>
              <div className="learning-challenges__stage" data-stage={item.id} aria-current={phase === item.id ? "step" : undefined}>
                <strong>{item.label}</strong>
                <small>{index === 0 ? "Choose an answer" : index === 1 ? "Step the VM" : "Check evidence"}</small>
              </div>
              {index < phases.length - 1 && <span
                className="learning-challenges__connector"
                data-connector={`${item.id}-${phases[index + 1].id}`}
                aria-hidden="true"
              ><span className="learning-challenges__packet" /></span>}
            </Fragment>)}
          </div>
          {reducedMotion && <p className="learning-challenges__motion" role="status">Reduced motion is enabled. Phase animation is disabled; step manually to compare.</p>}

          <fieldset className="learning-challenges__choices">
            <legend>{selected.question}</legend>
            {selected.choices.map((choice) => <label key={choice.id}>
              <input
                type="radio"
                name={`learning-challenge-${selected.id}`}
                value={choice.id}
                checked={predictions[selected.id] === choice.id}
                disabled={Boolean(awaiting[selected.id])}
                onChange={() => setPredictions((old) => ({ ...old, [selected.id]: choice.id }))}
              />
              <span>{choice.label}</span>
            </label>)}
          </fieldset>

          <div className="learning-challenges__actions">
            <button type="button" onClick={() => loadExample(selected)}>Load example</button>
            <button type="button" className="learning-challenges__primary"
              disabled={!predictions[selected.id] || Boolean(awaiting[selected.id])}
              onClick={() => stepToCompare(selected)}>Step to compare</button>
            {(result || awaiting[selected.id]) && <button type="button" onClick={() => retry(selected)}>Retry</button>}
          </div>

          <div className="learning-challenges__feedback" aria-live="polite">
            {result ? <>
              <p className={`learning-challenges__verdict ${result.status === "match" ? "is-match" : "is-mismatch"}`}>
                <strong>{result.status === "match" ? "Match — prediction agrees with captured evidence" : "Mismatch — prediction differs from captured evidence"}</strong>
              </p>
              <p className="learning-challenges__explanation">{result.explanation}</p>
              <p className="learning-challenges__evidence"><strong>Observed:</strong> {result.observed}</p>
            </> : <>
              {baselineMismatch && <p className="learning-challenges__notice"><strong>Source mismatch:</strong> the latest transition (step {transition?.step}) predates the loaded example. Load the example and step.</p>}
              {message && <p className="learning-challenges__notice">{message}</p>}
              {awaiting[selected.id] && !message && !baselineMismatch && <p className="learning-challenges__notice">Waiting for captured evidence. Step the VM{selected.opcode ? ` until ${selected.opcode} is recorded` : ""}.</p>}
              {liveEvaluation?.status === "wrong-instruction" && <p className="learning-challenges__notice">{liveEvaluation.message}</p>}
              {liveEvaluation?.status === "awaiting-evidence" && !message && <p className="learning-challenges__notice">{liveEvaluation.message}</p>}
              {liveEvaluation?.status === "no-evidence" && !message && <p className="learning-challenges__notice">{liveEvaluation.message}</p>}
              {observedPreview && <p className="learning-challenges__evidence"><strong>Captured evidence:</strong> {observedPreview} No verdict yet — choose a prediction and step to compare.</p>}
            </>}
          </div>
        </div>}
      </>}
    </section>
  );
}
