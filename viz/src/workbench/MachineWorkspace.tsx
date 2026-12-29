import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import "../machine.css";

export type WorkspaceAreaKey = "editor" | "instructions" | "calls" | "operation" | "objects";

export type TabIndicator = { tone: "change" | "error"; label: string };

export const WORKSPACE_AREAS: Array<{ key: WorkspaceAreaKey; title: string; hint: string; short: string }> = [
  { key: "editor", title: "Lua", hint: "Source", short: "Source" },
  { key: "instructions", title: "Instructions", hint: "Bytecode", short: "Code" },
  { key: "calls", title: "Call stack / Registers", hint: "Machine state", short: "State" },
  { key: "operation", title: "Current operation", hint: "Instruction effects", short: "Effects" },
  { key: "objects", title: "Object memory", hint: "Heap", short: "Heap" },
];

const DEFAULT_SPLITS = [32, 69, 57] as const;
type Splits = [number, number, number];
type Split = 0 | 1 | 2;
const SPLIT_STORAGE = "lua-lab-machine-splits";
const SPLITTERS = [
  { index: 0, area: "editor", label: "Resize source and bytecode" },
  { index: 1, area: "instructions", label: "Resize bytecode and machine state" },
  { index: 2, area: "editor", label: "Resize upper panes and effects" },
] as const;

const boundsFor = (index: Split, [first, second]: Splits): [number, number] =>
  index === 0 ? [22, second - 22] : index === 1 ? [first + 22, 78] : [36, 72];

function loadSplits(): Splits {
  try {
    const values: unknown = JSON.parse(window.localStorage.getItem(SPLIT_STORAGE) ?? "null");
    if (Array.isArray(values) && values.length === 3
      && values.every((value) => typeof value === "number" && Number.isFinite(value))) {
      const splits = values as Splits;
      if (SPLITTERS.every(({ index }) => {
        const [min, max] = boundsFor(index, splits);
        return splits[index] >= min && splits[index] <= max;
      })) return splits;
    }
  } catch {
    // Resizing still works when storage is unavailable.
  }
  return [...DEFAULT_SPLITS];
}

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
  /** Non-layout-shifting markers for inactive narrow tabs. */
  tabIndicators?: Partial<Record<WorkspaceAreaKey, TabIndicator>>;
  narrowTab?: WorkspaceAreaKey;
  defaultNarrowTab?: WorkspaceAreaKey;
  onNarrowTabChange?: (tab: WorkspaceAreaKey) => void;
  maximized?: WorkspaceAreaKey;
  onMaximize?: (area?: WorkspaceAreaKey) => void;
  resetVersion?: number;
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
  tabIndicators,
  narrowTab,
  defaultNarrowTab = "editor",
  onNarrowTabChange,
  maximized,
  onMaximize,
  resetVersion = 0,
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
  const gridRef = useRef<HTMLDivElement>(null);
  const [splits, setSplits] = useState(loadSplits);
  const [internalMaximized, setInternalMaximized] = useState<WorkspaceAreaKey>();
  const maximizedArea = onMaximize ? maximized : internalMaximized;
  const setMaximizedArea = onMaximize ?? setInternalMaximized;
  const liveSplits = useRef(splits);
  const drag = useRef<{ pointerId: number; from: number; size: number; start: number }>();
  const lastReset = useRef(resetVersion);
  useEffect(() => {
    if (resetVersion === lastReset.current) return;
    lastReset.current = resetVersion;
    liveSplits.current = [...DEFAULT_SPLITS];
    setSplits([...DEFAULT_SPLITS]);
    setMaximizedArea(undefined);
    try { window.localStorage.setItem(SPLIT_STORAGE, JSON.stringify(DEFAULT_SPLITS)); } catch { /* Optional preference. */ }
  }, [resetVersion]);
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

  const saveSplits = () => {
    try { window.localStorage.setItem(SPLIT_STORAGE, JSON.stringify(liveSplits.current)); } catch { /* Optional preference. */ }
  };
  const setSplit = (index: Split, value: number) => {
    const next: Splits = [...liveSplits.current];
    const [min, max] = boundsFor(index, next);
    next[index] = Math.round(Math.max(min, Math.min(max, value)) * 10) / 10;
    liveSplits.current = next;
    setSplits(next);
  };
  const [first, second, row] = splits;
  const toggleMaximize = (key: WorkspaceAreaKey) =>
    setMaximizedArea(maximizedArea === key ? undefined : key);
  const gridStyle = {
    "--machine-source-width": `${first}%`,
    "--machine-state-boundary": `${second}%`,
    "--machine-bytecode-width": `${second - first}%`,
    "--machine-top-height": `${row}%`,
  } as CSSProperties;

  return <div className={`machine-v2-machine ${maximizedArea ? "machine-v2-maximized" : ""} ${className ?? ""}`} aria-label={ariaLabel}
    onKeyDown={(event) => {
      if (!event.defaultPrevented && event.key === "Escape" && maximizedArea) {
        event.preventDefault();
        setMaximizedArea(undefined);
      }
    }}>
    {banner ? <div className="machine-v2-banner">{banner}</div> : null}
    <div className="machine-v2-narrow-tabs" role="tablist" aria-label="Workspace panes">
      {WORKSPACE_AREAS.map((area) => {
        const active = tab === area.key;
        const indicator = active ? undefined : tabIndicators?.[area.key];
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
          aria-label={area.title}
          title={indicator ? `${area.title} · ${indicator.label}` : area.title}
          onClick={() => setTab(area.key)}
          onKeyDown={(event) => onTabKeyDown(event, area.key)}
        >
          {area.short}
          {indicator ? <span className={`machine-v2-narrow-indicator machine-v2-narrow-indicator-${indicator.tone}`} aria-hidden="true">{indicator.tone === "error" ? "!" : ""}</span> : null}
        </button>;
      })}
    </div>
    <div className="machine-v2-grid" ref={gridRef} style={gridStyle}>
      {WORKSPACE_AREAS.map((area) => {
        const content = contents[area.key];
        const hasContent = content !== undefined && content !== null && content !== false;
        const active = tab === area.key;
        return <section
          key={area.key}
          id={`machine-v2-area-${baseId}-${area.key}`}
          className={`machine-v2-area machine-v2-area-${area.key} ${active ? "machine-v2-area-active" : ""} ${maximizedArea === area.key ? "machine-v2-area-maximized" : ""} ${maximizedArea && maximizedArea !== area.key ? "machine-v2-area-suppressed" : ""}`}
          aria-label={area.title}
          tabIndex={-1}
          data-machine-area={area.key}
          data-narrow-active={active ? "true" : "false"}
        >
          {showAreaHeaders && <header className="machine-v2-area-head" onDoubleClick={() => toggleMaximize(area.key)}>
            <h2>{area.title}</h2>
            <span className="machine-v2-area-hint">{area.hint}</span>
            <button type="button" className="machine-v2-maximize-button"
              aria-label={`${maximizedArea === area.key ? "Restore" : "Maximize"} ${area.title}`}
              aria-pressed={maximizedArea === area.key}
              onClick={() => toggleMaximize(area.key)}>
              {maximizedArea === area.key ? "Restore" : "Maximize"}
            </button>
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
      {SPLITTERS.map(({ index, area, label }) => {
        const vertical = index !== 2;
        const [min, max] = boundsFor(index, splits);
        return <div
          key={index}
          role="separator"
          tabIndex={0}
          aria-label={label}
          aria-controls={`machine-v2-area-${baseId}-${area}`}
          aria-orientation={vertical ? "vertical" : "horizontal"}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={splits[index]}
          aria-valuetext={`${splits[index]} percent`}
          title={`${label} · arrow keys to resize, Enter to reset`}
          className={`machine-splitter machine-splitter-${index}`}
          onPointerDown={(event) => {
            const rect = gridRef.current?.getBoundingClientRect();
            if (!rect || event.button !== 0 || !event.isPrimary) return;
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
              pointerId: event.pointerId,
              from: vertical ? event.clientX : event.clientY,
              size: vertical ? rect.width : rect.height,
              start: liveSplits.current[index],
            };
          }}
          onPointerMove={(event) => {
            const active = drag.current;
            if (!active || active.pointerId !== event.pointerId || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const coordinate = vertical ? event.clientX : event.clientY;
            setSplit(index, active.start + 100 * (coordinate - active.from) / active.size);
          }}
          onLostPointerCapture={(event) => {
            if (drag.current?.pointerId !== event.pointerId) return;
            drag.current = undefined;
            saveSplits();
          }}
          onDoubleClick={() => { setSplit(index, DEFAULT_SPLITS[index]); saveSplits(); }}
          onKeyDown={(event) => {
            const current = liveSplits.current[index];
            const delta = event.shiftKey ? 1 : 4;
            const decrease = vertical ? "ArrowLeft" : "ArrowUp";
            const increase = vertical ? "ArrowRight" : "ArrowDown";
            if (event.key === decrease) setSplit(index, current - delta);
            else if (event.key === increase) setSplit(index, current + delta);
            else if (event.key === "Home") setSplit(index, min);
            else if (event.key === "End") setSplit(index, max);
            else if (event.key === "Enter") setSplit(index, DEFAULT_SPLITS[index]);
            else return;
            event.preventDefault();
            saveSplits();
          }}
        />;
      })}
    </div>
    {bottom ? <div className="machine-v2-bottom">{bottom}</div> : null}
  </div>;
}
