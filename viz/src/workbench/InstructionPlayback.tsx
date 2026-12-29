import { useEffect, useState } from "react";
import type { LuaTransition } from "../worker/protocol";
import "./instruction-playback.css";

export type InstructionPlaybackPhase = "read" | "execute" | "write";

export type InstructionPlaybackProps = {
  transition: LuaTransition;
  onReverse?: () => void;
  className?: string;
  initialSpeed?: number;
};

const phases: readonly InstructionPlaybackPhase[] = ["read", "execute", "write"];

export function clampPlaybackPhase(index: number): number {
  return Math.max(0, Math.min(phases.length - 1, Number.isFinite(index) ? Math.trunc(index) : 0));
}

export function movePlaybackPhase(index: number, direction: -1 | 1): number {
  return clampPlaybackPhase(index + direction);
}

export function playbackDelayMs(speed: number, reducedMotion: boolean): number | undefined {
  return reducedMotion ? undefined : 800 / Math.max(0.25, Math.min(4, speed));
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

function observedValue(value: { tag: string; value: string | number | boolean }): string {
  return `${value.tag}: ${String(value.value)}`;
}

/** Plays one captured transition as a fixed sequence; panels contain captured evidence only. */
export function InstructionPlayback({
  transition, onReverse, className, initialSpeed = 1,
}: InstructionPlaybackProps) {
  const [phaseIndex, setPhaseIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(() => Math.max(0.25, Math.min(4, initialSpeed)));
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const phase = phases[phaseIndex];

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

  useEffect(() => {
    setPhaseIndex(0);
    setPlaying(false);
  }, [transition.id]);

  useEffect(() => {
    if (!playing) return;
    if (reducedMotion) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setPhaseIndex((current) => {
        if (current >= phases.length - 1) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, playbackDelayMs(speed, false));
    return () => window.clearTimeout(timer);
  }, [playing, phaseIndex, speed, reducedMotion]);

  function selectPhase(index: number) {
    setPhaseIndex(clampPlaybackPhase(index));
    setPlaying(false);
  }

  function togglePlayback() {
    if (reducedMotion) return;
    if (playing) {
      setPlaying(false);
    } else {
      if (phaseIndex === phases.length - 1) setPhaseIndex(0);
      setPlaying(true);
    }
  }

  return <section className={`instruction-playback${className ? ` ${className}` : ""}`} aria-label="Instruction playback">
    <header className="instruction-playback__header">
      <div>
        <h3>{transition.opcode ?? "Instruction unavailable"}</h3>
        <p>Observed transition · {transition.operation} · step {transition.fromStep} → {transition.toStep}</p>
      </div>
      <div className="instruction-playback__controls" role="group" aria-label="Playback controls">
        <button type="button" onClick={togglePlayback} disabled={reducedMotion}
          aria-label={reducedMotion ? "Playback disabled by reduced-motion preference" : playing ? "Pause playback" : "Play"}>
          {reducedMotion ? "Play unavailable" : playing ? "Pause" : "Play"}
        </button>
        <button type="button" onClick={onReverse} disabled={!onReverse} aria-label="Reverse navigation">Previous transition</button>
        <label>Speed
          <select aria-label="Playback speed" value={speed} onChange={(event) => setSpeed(Number(event.currentTarget.value))}>
            <option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option>
          </select>
        </label>
      </div>
    </header>
    {reducedMotion && <p role="status">Reduced motion is enabled. Use manual phase navigation; automatic playback is disabled.</p>}
    <ol className="instruction-playback__steps" aria-label="Transition phases">
      {phases.map((item, index) => <li key={item} className={index === phaseIndex ? "is-current" : ""}>
        <button type="button" aria-current={index === phaseIndex ? "step" : undefined} aria-label={`Show ${item} phase`} onClick={() => selectPhase(index)}>{item}</button>
      </li>)}
    </ol>
    <div className={`instruction-playback__flow${playing && !reducedMotion ? " is-animating" : ""}`}
      data-phase={phase} aria-label="Animated execution flow">
      <button type="button" className="instruction-playback__node" data-stage="read"
        aria-current={phase === "read" ? "step" : undefined}
        onClick={() => selectPhase(0)}>
        <span className="instruction-playback__node-title">Read</span>
        <span className="instruction-playback__node-value">
          {transition.operands.length
            ? `${transition.operands[0].label}${transition.operands[0].register !== undefined ? ` · R${transition.operands[0].register}` : ""}: ${observedValue(transition.operands[0].value)}`
            : "No operands captured"}
        </span>
        <small>{transition.operands.length} operand{transition.operands.length === 1 ? "" : "s"}</small>
      </button>
      <span className="instruction-playback__connector" data-connector="read-execute" aria-hidden="true">
        <span className="instruction-playback__packet" />
      </span>
      <button type="button" className="instruction-playback__node" data-stage="execute"
        aria-current={phase === "execute" ? "step" : undefined}
        onClick={() => selectPhase(1)}>
        <span className="instruction-playback__node-title">Execute</span>
        <span className="instruction-playback__node-value">{transition.opcode ?? "Instruction"}</span>
        <small>{transition.operation}</small>
      </button>
      <span className="instruction-playback__connector" data-connector="execute-write" aria-hidden="true">
        <span className="instruction-playback__packet" />
      </span>
      <button type="button" className="instruction-playback__node" data-stage="write"
        aria-current={phase === "write" ? "step" : undefined}
        onClick={() => selectPhase(2)}>
        <span className="instruction-playback__node-title">Write</span>
        <span className="instruction-playback__node-value">
          {transition.changes.length
            ? `${transition.changes[0].label}${transition.changes[0].after ? `: ${observedValue(transition.changes[0].after)}` : ""}`
            : "No changes captured"}
        </span>
        <small>{transition.changes.length} change{transition.changes.length === 1 ? "" : "s"}</small>
      </button>
    </div>
    <div className="instruction-playback__phase-controls" role="group" aria-label="Phase navigation">
      <button type="button" onClick={() => selectPhase(movePlaybackPhase(phaseIndex, -1))} disabled={phaseIndex === 0}>Previous phase</button>
      <button type="button" onClick={() => selectPhase(movePlaybackPhase(phaseIndex, 1))} disabled={phaseIndex === phases.length - 1}>Next phase</button>
    </div>
    <div className="instruction-playback__panel" aria-live="polite" aria-label={`${phase} phase`}>
      <h4>{phase === "read" ? "Read · captured operands" : phase === "execute" ? "Execute · captured outcome" : "Write · captured changes"}</h4>
      {phase === "read" && (transition.operands.length
        ? <ul>{transition.operands.map((item, index) => <li key={`${item.label}-${index}`}><strong>{item.label}{item.register !== undefined ? ` · R${item.register}` : ""}</strong><span>{observedValue(item.value)}</span></li>)}</ul>
        : <p>No operands captured.</p>)}
      {phase === "execute" && <div>
        <p><strong>Observed operation:</strong> {transition.operation}</p>
        {transition.description && <p><strong>Recorded description:</strong> {transition.description}</p>}
        {transition.branches.length
          ? <ul>{transition.branches.map((item, index) => <li key={`${item.label}-${index}`}><strong>{item.label}</strong><span>{item.outcome}{item.detail ? ` · ${item.detail}` : ""}</span></li>)}</ul>
          : <p>No branch outcomes captured.</p>}
      </div>}
      {phase === "write" && (transition.changes.length
        ? <ul>{transition.changes.map((item, index) => <li key={`${item.id}-${index}`}><strong>{item.label}</strong><span>{item.before ? observedValue(item.before) : "before: not captured"} → {item.after ? observedValue(item.after) : "after: not captured"}</span></li>)}</ul>
        : <p>No changes captured.</p>)}
      <small>Observed evidence from transition {transition.id}; no uncaptured sub-events are inferred.</small>
    </div>
  </section>;
}
