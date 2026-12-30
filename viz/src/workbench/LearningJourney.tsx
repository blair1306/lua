import { useEffect, useState } from "react";
import "./learning-journey.css";

const PROGRESS_KEY = "lua-lab-journey-progress";
export const JOURNEY_STAGES = [
  { id: "source", title: "Read a Lua program", prompt: "Start with a short, editable Lua program.", tool: "Machine" },
  { id: "bytecode", title: "Inspect compiled bytecode", prompt: "Compare source with its compiled instructions and prototype.", tool: "Compiler" },
  { id: "execution", title: "Step through the VM", prompt: "Observe an executed instruction and its captured effects.", tool: "Machine" },
  { id: "memory", title: "Inspect allocated memory", prompt: "Follow a captured allocation and inspect its known references.", tool: "Memory" },
  { id: "gc", title: "Watch the collector", prompt: "Examine the captured collector state and object colors.", tool: "GC" },
  { id: "reference", title: "Read the C implementation", prompt: "Jump to the bundled original Lua source.", tool: "Reference" },
] as const;
export type JourneyStage = (typeof JOURNEY_STAGES)[number]["id"];

type Props = {
  evidence: Record<JourneyStage, boolean>;
  onLoadExample: () => void;
  onOpenStage: (stage: JourneyStage) => void;
};

/** A navigation path, not a simulator: completion requires supplied evidence at every stop. */
export function LearningJourney({ evidence, onLoadExample, onOpenStage }: Props) {
  const [completed, setCompleted] = useState<JourneyStage[]>(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(PROGRESS_KEY) ?? "[]") as unknown;
      return Array.isArray(saved) ? JOURNEY_STAGES.map(({ id }) => id).filter((id) => saved.includes(id)) : [];
    } catch { return []; }
  });
  useEffect(() => {
    try { window.sessionStorage.setItem(PROGRESS_KEY, JSON.stringify(completed)); } catch { /* Optional local progress. */ }
  }, [completed]);
  const toggleComplete = (id: JourneyStage) => {
    setCompleted((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]);
  };
  return <section className="learning-journey" aria-label="Lua internals journey">
    <header>
      <h2>From Lua source to garbage collection</h2>
      <p>Follow one program through six stops. Each stop unlocks only when its evidence is available; nothing runs automatically.</p>
      <button type="button" onClick={onLoadExample}>Load journey example</button>
      <span role="status">{completed.length} of {JOURNEY_STAGES.length} stops completed</span>
    </header>
    <ol>{JOURNEY_STAGES.map((stage, index) =>
      <li key={stage.id} data-evidence={evidence[stage.id] ? "available" : "unavailable"}>
        <h3>{index + 1}. {stage.title}</h3>
        <p>{stage.prompt}</p>
        <p>{evidence[stage.id] ? "Captured evidence available" : "Evidence not yet available"}</p>
        <div>
          <button type="button" onClick={() => onOpenStage(stage.id)}>Open {stage.tool}</button>
          <button type="button" disabled={!evidence[stage.id]} aria-pressed={completed.includes(stage.id)}
            onClick={() => toggleComplete(stage.id)}>
            {completed.includes(stage.id) ? "Marked complete" : "Mark complete"}
          </button>
        </div>
      </li>)}</ol>
    <p>Progress is saved in this browser tab. Completion means you inspected supplied evidence, not that a lesson was automatically graded.</p>
  </section>;
}
