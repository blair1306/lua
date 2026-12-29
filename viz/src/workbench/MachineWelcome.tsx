import "./machine-welcome.css";

export type MachineExample = {
  id: string;
  title: string;
  description: string;
  source: string;
};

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
      </div>
    </section>
  );
}
