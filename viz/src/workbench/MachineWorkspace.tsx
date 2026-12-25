import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import "../machine.css";

export type WorkspaceAreaKey = "editor" | "instructions" | "calls" | "operation" | "objects";

export const WORKSPACE_AREAS: Array<{ key: WorkspaceAreaKey; title: string; hint: string }> = [
  { key: "editor", title: "Lua", hint: "editor · draft" },
  { key: "instructions", title: "Instructions", hint: "bytecode · prototypes" },
  { key: "calls", title: "Call stack / Registers", hint: "frames · live registers" },
  { key: "operation", title: "Current operation", hint: "last transition · next step" },
  { key: "objects", title: "Object memory", hint: "objects · storage · references" },
];

export type MachineWorkspaceProps = {
  /** Lua editor slot (existing EditorPane or a compatible node). */
  editor: ReactNode;
  /** Instructions slot: a node or a render prop returning one (e.g. BytecodePane). */
  instructions: ReactNode | (() => ReactNode);
  /** Call stack / registers slot. */
  callsAndRegisters: ReactNode;
  /** Current operation pane slot, typically <OperationPane ... />. */
  operation: ReactNode;
  /** Object memory pane slot, typically <ObjectPane ... />. */
  objectMemory: ReactNode;
  /** Optional controls / position strip rendered above the workspace areas. */
  banner?: ReactNode;
  /** Optional timeline / bottom inspector spanning the workspace. */
  bottom?: ReactNode;
  /** Render built-in area title strips (default true). */
  showAreaHeaders?: boolean;
  areaHeaderActions?: Partial<Record<WorkspaceAreaKey, ReactNode>>;
  narrowTab?: WorkspaceAreaKey;
  defaultNarrowTab?: WorkspaceAreaKey;
  onNarrowTabChange?: (tab: WorkspaceAreaKey) => void;
  className?: string;
  ariaLabel?: string;
};

export function MachineWorkspace({
  editor,
  instructions,
  callsAndRegisters,
  operation,
  objectMemory,
  banner,
  bottom,
  showAreaHeaders = true,
  areaHeaderActions,
  narrowTab,
  defaultNarrowTab = "editor",
  onNarrowTabChange,
  className,
  ariaLabel = "Machine workspace",
}: MachineWorkspaceProps) {
  const [internalTab, setInternalTab] = useState<WorkspaceAreaKey>(defaultNarrowTab);
  const tab = narrowTab ?? internalTab;
  const setTab = (next: WorkspaceAreaKey) => {
    if (narrowTab === undefined) setInternalTab(next);
    onNarrowTabChange?.(next);
  };
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const contents: Record<WorkspaceAreaKey, ReactNode> = {
    editor,
    instructions: typeof instructions === "function" ? instructions() : instructions,
    calls: callsAndRegisters,
    operation,
    objects: objectMemory,
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLElement>, current: WorkspaceAreaKey) => {
    const index = WORKSPACE_AREAS.findIndex((area) => area.key === current);
    let nextIndex = index;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % WORKSPACE_AREAS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + WORKSPACE_AREAS.length) % WORKSPACE_AREAS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = WORKSPACE_AREAS.length - 1;
    else return;
    event.preventDefault();
    const next = WORKSPACE_AREAS[nextIndex];
    if (!next) return;
    setTab(next.key);
    tabRefs.current[next.key]?.focus();
  };

  return <div className={`machine-v2-machine ${className ?? ""}`} aria-label={ariaLabel}>
    {banner ? <div className="machine-v2-banner">{banner}</div> : null}
    <div className="machine-v2-narrow-tabs" role="tablist" aria-label="Workspace panes">
      {WORKSPACE_AREAS.map((area) => {
        const active = tab === area.key;
        return <button
          key={area.key}
          ref={(node) => { tabRefs.current[area.key] = node; }}
          type="button"
          role="tab"
          id={`machine-v2-narrow-tab-${baseId}-${area.key}`}
          aria-selected={active}
          aria-controls={`machine-v2-area-${baseId}-${area.key}`}
          tabIndex={active ? 0 : -1}
          className={`machine-v2-narrow-tab ${active ? "machine-v2-narrow-tab-active" : ""}`}
          onClick={() => setTab(area.key)}
          onKeyDown={(event) => onTabKeyDown(event, area.key)}
        >
          {area.title}
        </button>;
      })}
    </div>
    <div className="machine-v2-grid">
      {WORKSPACE_AREAS.map((area) => {
        const content = contents[area.key];
        const hasContent = content !== undefined && content !== null && content !== false;
        const active = tab === area.key;
        return <section
          key={area.key}
          id={`machine-v2-area-${baseId}-${area.key}`}
          className={`machine-v2-area machine-v2-area-${area.key} ${active ? "machine-v2-area-active" : ""}`}
          aria-label={area.title}
          data-machine-area={area.key}
          data-narrow-active={active ? "true" : "false"}
        >
          {showAreaHeaders && <header className="machine-v2-area-head">
            <h2>{area.title}</h2>
            <span className="machine-v2-area-hint">{area.hint}</span>
            {areaHeaderActions?.[area.key] ? <div className="machine-v2-area-actions">{areaHeaderActions[area.key]}</div> : null}
          </header>}
          <div className="machine-v2-area-body">
            {hasContent ? content : <div className="machine-v2-empty" role="status">
              <strong>{area.title} unavailable</strong>
              <p>No content was supplied for this area.</p>
            </div>}
          </div>
        </section>;
      })}
    </div>
    {bottom ? <div className="machine-v2-bottom">{bottom}</div> : null}
  </div>;
}
