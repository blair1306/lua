import { useState } from "react";
import "./machine-welcome.css";

export type MachineExample = {
  id: string;
  title: string;
  description: string;
  source: string;
};

const SAVED_KEY = "lua-lab-saved-examples";
type SavedExample = { id: string; title: string; source: string; savedAt: number };
function loadSaved(): SavedExample[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(SAVED_KEY) ?? "[]") as unknown;
    return Array.isArray(value) ? value.filter((item): item is SavedExample =>
      Boolean(item && typeof item === "object" && typeof (item as SavedExample).id === "string"
        && typeof (item as SavedExample).title === "string" && typeof (item as SavedExample).source === "string")) : [];
  } catch { return []; }
}
function storeSaved(items: SavedExample[]) {
  try { window.localStorage.setItem(SAVED_KEY, JSON.stringify(items.slice(0, 12))); } catch { /* local only */ }
}

/** Small, self-contained examples intended for explicit insertion into the editor. */
export const MACHINE_WELCOME_EXAMPLES: readonly MachineExample[] = [
  {
    id: "locals",
    title: "A local value",
    description: "See a value move through a register.",
    source: "local count = 2\ncount = count + 1\nreturn count",
  },
  {
    id: "branch",
    title: "A small branch",
    description: "Follow a conditional jump.",
    source: "local score = 7\nif score > 5 then\n  return \"high\"\nend\nreturn \"low\"",
  },
  {
    id: "function",
    title: "A function call",
    description: "Inspect a call and its return value.",
    source: "local function double(value)\n  return value * 2\nend\nreturn double(3)",
  },
] as const;

export function chooseMachineExample(id: string, onChooseExample: (example: MachineExample) => void) {
  const example = MACHINE_WELCOME_EXAMPLES.find((item) => item.id === id);
  if (example) onChooseExample(example);
}

export type MachineWelcomeProps = {
  programText: string;
  bytecodeCount: number;
  /** A compile diagnostic, if compilation was attempted and failed. */
  compileError?: string | null;
  /** Distinguishes absent/unavailable compilation from successful compilation. */
  compileState?: "ready" | "compiling" | "unavailable" | "error";
  onStep: () => void;
  onRun: () => void;
  /** Called only after a person explicitly chooses an example. */
  onChooseExample: (example: MachineExample) => void;
};

export function MachineWelcome({
  programText,
  bytecodeCount,
  compileError,
  compileState = "ready",
  onStep,
  onRun,
  onChooseExample,
}: MachineWelcomeProps) {
  const failed = compileState === "error" || Boolean(compileError);
  const [saved, setSaved] = useState<SavedExample[]>(loadSaved);
  const [saveName, setSaveName] = useState("");
  const status = failed
    ? `Compile error${compileError ? `: ${compileError}` : "."}`
    : compileState === "compiling"
      ? "Compiling this program…"
      : compileState === "unavailable"
        ? "Compilation is currently unavailable. Your source is still here; try again when the compiler is available."
        : bytecodeCount > 0
          ? `Ready to explore · ${bytecodeCount} bytecode ${bytecodeCount === 1 ? "instruction" : "instructions"}`
          : "Compilation succeeded. This program has no bytecode instructions to step through.";
  const canExecute = !failed && compileState === "ready" && bytecodeCount > 0;

  return (
    <section className="machine-welcome" aria-labelledby="machine-welcome-title">
      <div className="machine-welcome-copy">
        <p className="machine-welcome-kicker">STEP ZERO</p>
        <h2 id="machine-welcome-title">Meet your Lua program</h2>
        <p>Step through the VM one instruction at a time, or run the program and inspect what it leaves behind.</p>
        <div className={`machine-welcome-status${failed ? " is-error" : ""}`} role="status" aria-live="polite">
          <strong>{failed ? "Needs a fix" : "Program status"}</strong>
          <span>{status}</span>
          <span className="machine-welcome-count">{programText.length} characters · {bytecodeCount} bytecode</span>
        </div>
        <div className="machine-welcome-actions">
          <button type="button" className="machine-welcome-primary" onClick={onStep} disabled={!canExecute}>Step</button>
          <button type="button" onClick={onRun} disabled={!canExecute}>Run</button>
        </div>
        {!canExecute && !failed && compileState !== "unavailable" && compileState !== "compiling" && (
          <p className="machine-welcome-hint">Add a program with instructions to enable Step and Run.</p>
        )}
      </div>
      <div className="machine-welcome-examples">
        <h3>Or start with a tiny example</h3>
        <p>Choosing one replaces the editor source; nothing runs until you ask.</p>
        <div className="machine-welcome-example-list">
          {MACHINE_WELCOME_EXAMPLES.map((example) => (
            <button type="button" key={example.id} onClick={() => chooseMachineExample(example.id, onChooseExample)}>
              <strong>{example.title}</strong>
              <span>{example.description}</span>
            </button>
          ))}
        </div>
        <details className="machine-welcome-saved">
          <summary>Saved examples</summary>
          <p>Save the current editor source locally for later. Nothing is uploaded.</p>
          <div className="machine-welcome-saved-row">
            <input aria-label="Saved example name" value={saveName} onChange={(event) => setSaveName(event.target.value)} placeholder="Example name" />
            <button type="button" onClick={() => {
              const title = saveName.trim() || `Example ${saved.length + 1}`;
              const next = [{ id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, title, source: programText, savedAt: Date.now() }, ...saved].slice(0, 12);
              setSaved(next); storeSaved(next); setSaveName("");
            }}>Save current source</button>
          </div>
          {saved.length ? <ul className="machine-welcome-saved-list" aria-label="Saved examples">
            {saved.map((item) => <li key={item.id}>
              <button type="button" onClick={() => onChooseExample({ id: item.id, title: item.title, description: "Saved locally", source: item.source })}>
                <strong>{item.title}</strong><span>{item.source.slice(0, 48).replace(/\s+/g, " ")}{item.source.length > 48 ? "…" : ""}</span>
              </button>
              <button type="button" className="machine-welcome-saved-delete" aria-label={`Delete ${item.title}`} onClick={() => {
                const next = saved.filter((entry) => entry.id !== item.id); setSaved(next); storeSaved(next);
              }}>Delete</button>
            </li>)}
          </ul> : <p className="machine-welcome-hint">No saved examples yet.</p>}
        </details>
      </div>
    </section>
  );
}
