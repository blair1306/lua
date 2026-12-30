import { useEffect, useState } from "react";
import "./lab-workbench.css";

export const LUA_LAB_MODULES = [
  { id: "tables", title: "Tables", description: "Table representation and access." },
  { id: "closures", title: "Closures", description: "Functions and captured values." },
  { id: "metamethods", title: "Metamethods", description: "Custom behavior through metatables." },
  { id: "gc", title: "Garbage collection", description: "Reachability and collection behavior." },
  { id: "coroutines", title: "Coroutines", description: "Suspension and resumption." },
  { id: "compiler", title: "Compiler", description: "Compilation stages and bytecode." },
  { id: "memory", title: "Memory", description: "Runtime memory layout and values." },
  { id: "stdlib", title: "Standard library", description: "Functions and their original C implementations." },
] as const;

export type LuaLabModule = (typeof LUA_LAB_MODULES)[number];
export type LuaLabModuleId = LuaLabModule["id"];
export type LabEvidence =
  | { status: "captured"; summary: string; detail?: string }
  | { status: "unavailable"; reason: string };

export function findLuaLabModule(id: string): LuaLabModule | undefined {
  return LUA_LAB_MODULES.find((module) => module.id === id);
}

export function chooseLuaLabModule(id: string, onSelect: (module: LuaLabModule) => void): LuaLabModule | undefined {
  const module = findLuaLabModule(id);
  if (module) onSelect(module);
  return module;
}

export type LabWorkbenchProps = {
  /** Optional direct navigation into a module; the selector remains user-editable. */
  initialSelectedId?: LuaLabModuleId;
  evidence?: LabEvidence;
  limitations?: readonly string[];
  /** Child content is rendered only for the explicitly selected module. */
  renderLab: (module: LuaLabModule) => React.ReactNode;
  onSelect?: (module: LuaLabModule) => void;
};

export function LabWorkbench({ evidence, limitations = [], renderLab, onSelect, initialSelectedId }: LabWorkbenchProps) {
  const [selectedId, setSelectedId] = useState<LuaLabModuleId | "">("");
  useEffect(() => {
    if (initialSelectedId) setSelectedId(initialSelectedId);
  }, [initialSelectedId]);
  const selected = findLuaLabModule(selectedId);

  function select(id: string) {
    const module = chooseLuaLabModule(id, (chosen) => onSelect?.(chosen));
    setSelectedId(module?.id ?? "");
  }

  return (
    <section className="lab-workbench" aria-labelledby="lab-workbench-title">
      <header className="lab-workbench-header">
        <p className="lab-workbench-kicker">LUA INTERNALS LABORATORY</p>
        <h2 id="lab-workbench-title">Choose a topic to inspect</h2>
        <p>Choose a module to open its workspace. Nothing runs automatically.</p>
      </header>
      <label className="lab-workbench-select">
        <span>Laboratory module</span>
        <select aria-label="Laboratory module" value={selectedId} onChange={(event) => select(event.target.value)}>
          <option value="">Select a module…</option>
          {LUA_LAB_MODULES.map((module) => (
            <option key={module.id} value={module.id}>{module.title}</option>
          ))}
        </select>
      </label>
      {selected ? (
        <section className="lab-workbench-module" aria-label={`${selected.title} workspace`}>
          <h3>{selected.title}</h3>
          <p>{selected.description}</p>
          <div className="lab-workbench-child">{renderLab(selected)}</div>
        </section>
      ) : (
        <p className="lab-workbench-empty" role="status">Select a module to open its workspace.</p>
      )}
      <aside className="lab-workbench-evidence" aria-labelledby="lab-workbench-evidence-title" aria-live="polite">
        <h3 id="lab-workbench-evidence-title">Evidence and limitations</h3>
        {evidence?.status === "captured" ? (
          <div><p><strong>Provided evidence:</strong> {evidence.summary}</p>{evidence.detail && <p>{evidence.detail}</p>}</div>
        ) : (
          <p><strong>Runtime evidence:</strong> {evidence?.status === "unavailable" ? `unavailable — ${evidence.reason}` : "not provided."}</p>
        )}
        {limitations.length > 0 ? (
          <ul>{limitations.map((limitation, index) => <li key={`${index}-${limitation}`}>{limitation}</li>)}</ul>
        ) : (
          <p>No limitations have been supplied.</p>
        )}
      </aside>
    </section>
  );
}
