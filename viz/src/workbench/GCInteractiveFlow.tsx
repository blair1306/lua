import { useEffect, useId, useMemo, useState } from "react";
import type {
  LuaGcList,
  LuaGcObject,
  LuaGcSnapshot,
  LuaObjectInspection,
  LuaObjectRef,
  LuaTrace,
} from "../worker/protocol";
import "./gc-interactive-flow.css";

export type GCInteractiveFlowProps = {
  snapshot?: LuaGcSnapshot | null;
  traces?: readonly LuaTrace[];
  inspection?: LuaObjectInspection | null;
  selectedObjectAddress?: number;
  onSelectObject?: (address: number) => void;
  className?: string;
};

/** Lua's collector states, in the order used by the runtime state machine. */
export const GC_STATES = [
  "propagate",
  "enter-atomic",
  "atomic",
  "sweep-allgc",
  "sweep-finalizable",
  "sweep-finalizers",
  "sweep-end",
  "call-finalizers",
  "pause",
] as const;

export type GcFlowColor = LuaGcObject["color"];

export type GcFlowObject = LuaGcObject & { lists: string[] };

export type GcFlowColorSummary = {
  color: GcFlowColor;
  objects: GcFlowObject[];
  marked: number;
  ages: Array<{ age: string; count: number }>;
};

const COLORS: readonly GcFlowColor[] = ["white", "gray", "black"];
const MAX_EVENTS = 12;
const EVENT_STEP_MS = 900;

const address = (value: number) => `0x${value.toString(16)}`;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

function eventKind(trace: LuaTrace): "weak-removal" | "reclamation" | "collector-step" {
  if (trace.category === "gc" && trace.name.startsWith("weak-clear")) return "weak-removal";
  if ((trace.category === "gc" && trace.name === "sweep-free")
    || (trace.category === "alloc" && trace.name === "free")) return "reclamation";
  return "collector-step";
}

function eventKindLabel(kind: ReturnType<typeof eventKind>): string {
  if (kind === "weak-removal") return "Weak removal";
  if (kind === "reclamation") return "Reclamation event";
  return "Collector step";
}

function collectObjects(lists: Record<string, LuaGcList> | undefined): GcFlowObject[] {
  if (!lists) return [];
  const byAddress = new Map<number, GcFlowObject>();
  for (const [name, list] of Object.entries(lists)) {
    for (const object of list?.objects ?? []) {
      const existing = byAddress.get(object.address);
      if (existing) {
        if (!existing.lists.includes(name)) existing.lists.push(name);
      } else {
        byAddress.set(object.address, { ...object, lists: [name] });
      }
    }
  }
  return [...byAddress.values()];
}

export function summarizeGcColors(objects: readonly GcFlowObject[]): Record<GcFlowColor, GcFlowColorSummary> {
  const summary = (color: GcFlowColor): GcFlowColorSummary => {
    const matching = objects.filter((object) => object.color === color);
    const ageCounts = new Map<string, number>();
    let marked = 0;
    for (const object of matching) {
      if (object.marked !== 0) marked += 1;
      if (object.age) ageCounts.set(object.age, (ageCounts.get(object.age) ?? 0) + 1);
    }
    return {
      color,
      objects: matching,
      marked,
      ages: [...ageCounts].map(([age, count]) => ({ age, count })),
    };
  };
  return { white: summary("white"), gray: summary("gray"), black: summary("black") };
}

function formatRef(ref: LuaObjectRef): string {
  const source = ref.source ? ` · ${ref.source}` : "";
  return `${ref.relationship}: ${ref.label} (${ref.kind}) · ${ref.objectId} · ${address(ref.address)}${source}`;
}

/** Interactive collector state machine, tri-color list evidence and captured event timeline. */
export function GCInteractiveFlow({
  snapshot,
  traces = [],
  inspection,
  selectedObjectAddress,
  onSelectObject,
  className,
}: GCInteractiveFlowProps) {
  const headingId = useId();
  const stateHeadingId = useId();
  const colorHeadingId = useId();
  const eventHeadingId = useId();
  const evidenceHeadingId = useId();
  const objectListId = useId();

  const [colorFilter, setColorFilter] = useState<GcFlowColor | null>(null);
  const [focusedState, setFocusedState] = useState<string | null>(null);
  const [activeEventIndex, setActiveEventIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);

  const activeState = snapshot && (GC_STATES as readonly string[]).includes(snapshot.stateName)
    ? snapshot.stateName
    : null;
  const unlistedState = snapshot && snapshot.stateName && !activeState ? snapshot.stateName : null;
  const objects = useMemo(() => collectObjects(snapshot?.lists), [snapshot?.lists]);
  const colors = useMemo(() => summarizeGcColors(objects), [objects]);
  const hasLists = Boolean(snapshot && Object.keys(snapshot.lists ?? {}).length);
  const truncatedLists = snapshot
    ? Object.entries(snapshot.lists ?? {}).filter(([, list]) => list.truncated).map(([name]) => name)
    : [];

  const events = useMemo(() =>
    (traces ?? []).filter((trace) =>
      trace.category === "gc" || (trace.category === "alloc" && trace.name === "free")),
  [traces]);
  const recentEvents = events.slice(-MAX_EVENTS);
  const safeEventIndex = Math.max(0, Math.min(recentEvents.length - 1, activeEventIndex));
  const activeEvent = recentEvents[safeEventIndex] ?? null;
  const eventSignature = `${events.length}:${recentEvents.map((event) => `${event.hook}:${event.step}:${event.name}`).join("|")}`;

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
    setFocusedState(null);
  }, [activeState]);

  useEffect(() => {
    setActiveEventIndex(0);
    setPlaying(false);
  }, [eventSignature]);

  useEffect(() => {
    if (!playing) return;
    if (reducedMotion || recentEvents.length === 0) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setActiveEventIndex((current) => {
        if (current >= recentEvents.length - 1) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, EVENT_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [playing, activeEventIndex, recentEvents.length, reducedMotion]);

  function selectEvent(index: number) {
    setActiveEventIndex(Math.max(0, Math.min(recentEvents.length - 1, index)));
    setPlaying(false);
  }

  function togglePlayback() {
    if (reducedMotion || recentEvents.length === 0) return;
    if (playing) {
      setPlaying(false);
    } else {
      if (safeEventIndex >= recentEvents.length - 1) setActiveEventIndex(0);
      setPlaying(true);
    }
  }

  const rootPath = inspection?.rootPath ?? [];
  const references = inspection?.references ?? [];
  const shownColor = colorFilter ? colors[colorFilter] : null;
  const shownObjects = shownColor ? shownColor.objects : objects;
  const animating = playing && !reducedMotion;

  return <section className={`gc-flow${className ? ` ${className}` : ""}`} aria-labelledby={headingId}>
    <header className="gc-flow__header">
      <div>
        <p className="gc-flow__eyebrow">Garbage collector · v1.3</p>
        <h2 id={headingId}>GC interactive flow</h2>
      </div>
      <p className="gc-flow__caveat">Reports supplied snapshot, list, trace and inspection evidence only. Missing evidence is not proof of unreachability or collection, and global collector events are not attributed to the selected object unless its inspection records that step.</p>
    </header>

    <section className="gc-flow__panel" aria-labelledby={stateHeadingId}>
      <h3 id={stateHeadingId}>Collector state machine</h3>
      <ol className={`gc-flow__states${animating ? " is-playing" : ""}`}
        aria-label="Garbage collector states" data-active-state={activeState ?? "none"}>
        {GC_STATES.map((state, index) => {
          const isActive = activeState === state;
          const isFocused = focusedState === state;
          return <li className="gc-flow__state-item" key={state}>
            <button
              type="button"
              className={`gc-flow__state${isActive ? " is-active" : ""}${isFocused && !isActive ? " is-focused" : ""}`}
              aria-current={isActive ? "step" : undefined}
              aria-pressed={isFocused}
              onClick={() => setFocusedState(state)}
            >{state}{isActive && <span className="gc-flow__state-tag">active</span>}</button>
            {index < GC_STATES.length - 1 && <span className="gc-flow__connector" aria-hidden="true">
              <span className="gc-flow__packet" />
            </span>}
          </li>;
        })}
      </ol>
      {activeState
        ? <p className="gc-flow__state-note" role="status">Observed collector state: <strong>{activeState}</strong>{snapshot && <span> · state code {snapshot.state} · {snapshot.kindName}</span>}.</p>
        : <p className="gc-flow__status" role="status">Collector state unavailable; no active state is highlighted.</p>}
      {unlistedState && <p className="gc-flow__notice" role="status">Unlisted state reported: {unlistedState}; it is not one of the nine collector states shown above.</p>}
      {focusedState && focusedState !== activeState && <p className="gc-flow__status" role="status">
        Inspecting {focusedState} (state {GC_STATES.indexOf(focusedState as typeof GC_STATES[number])}) — not the observed active state.{" "}
        <button type="button" className="gc-flow__inline-button" onClick={() => setFocusedState(null)}>Return to active state</button>
      </p>}
      {animating && <p className="gc-flow__status">Playing captured collector events; the highlighted state remains the snapshot's observed state.</p>}
    </section>

    <section className="gc-flow__panel" aria-labelledby={colorHeadingId}>
      <h3 id={colorHeadingId}>Tri-color object summary</h3>
      <p className="gc-flow__status">Counts, marked objects and ages are derived only from objects supplied in <code>snapshot.lists</code>. Marked counts objects with a nonzero marked field.</p>
      {hasLists ? <>
        <div className="gc-flow__color-grid" role="group" aria-label="Filter objects by tri-color">
          {COLORS.map((color) => {
            const summary = colors[color];
            const ageText = summary.ages.map(({ age, count }) => `${age} ${count}`).join(" · ");
            return <button
              type="button"
              key={color}
              className={`gc-flow__color gc-flow__color--${color}`}
              data-color={color}
              aria-pressed={colorFilter === color}
              aria-controls={objectListId}
              onClick={() => setColorFilter((current) => current === color ? null : color)}
            >
              <span className="gc-flow__color-title">{color}</span>
              <strong className="gc-flow__color-count">{summary.objects.length}</strong>
              <span className="gc-flow__color-meta">{summary.marked} marked{ageText ? ` · age ${ageText}` : ""}</span>
            </button>;
          })}
        </div>
        <div className="gc-flow__object-list" id={objectListId}>
          <div className="gc-flow__list-head">
            <h4>{shownColor ? `${shownColor.color} objects` : "All supplied objects"}</h4>
            {colorFilter && <button type="button" className="gc-flow__inline-button" onClick={() => setColorFilter(null)}>Show all colors</button>}
          </div>
          {shownObjects.length
            ? <ul className="gc-flow__objects">
              {shownObjects.map((object) => <li key={`${object.address}-${object.lists.join(",")}`}>
                <button
                  type="button"
                  className="gc-flow__object"
                  aria-pressed={selectedObjectAddress === object.address}
                  onClick={() => onSelectObject?.(object.address)}
                >
                  <span className="gc-flow__object-address">{address(object.address)}</span>
                  <span className="gc-flow__object-meta">type {object.type} · {object.color} · age {object.age} · marked {object.marked} · white cycle {object.whiteCycle}{object.lists.length ? ` · ${object.lists.join(", ")}` : ""}</span>
                </button>
              </li>)}
            </ul>
            : <p className="gc-flow__status">No supplied objects with {shownColor ? `${shownColor.color} color` : "color information"}.</p>}
          {truncatedLists.length > 0 && <p className="gc-flow__notice" role="status">List counts reflect only supplied objects; truncated list{truncatedLists.length === 1 ? "" : "s"}: {truncatedLists.join(", ")}.</p>}
        </div>
      </> : <p className="gc-flow__status" role="status">No object lists supplied; tri-color counts are unavailable.</p>}
    </section>

    <section className="gc-flow__panel" aria-labelledby={eventHeadingId}>
      <div className="gc-flow__panel-head">
        <h3 id={eventHeadingId}>Captured collector events</h3>
        <div className="gc-flow__controls" role="group" aria-label="Event playback controls">
          <button
            type="button"
            onClick={togglePlayback}
            disabled={reducedMotion || recentEvents.length === 0}
            aria-label={reducedMotion ? "Playback disabled by reduced-motion preference" : playing ? "Pause events" : "Play events"}
          >{reducedMotion ? "Play unavailable" : playing ? "Pause" : "Play"}</button>
          <button type="button" onClick={() => selectEvent(safeEventIndex - 1)} disabled={safeEventIndex === 0}>Previous event</button>
          <button type="button" onClick={() => selectEvent(safeEventIndex + 1)} disabled={safeEventIndex >= recentEvents.length - 1}>Next event</button>
        </div>
      </div>
      <p className="gc-flow__status">Only captured <code>gc</code> and <code>alloc/free</code> traces are listed; no events are inferred. Showing {recentEvents.length} of {events.length} matching captured event{events.length === 1 ? "" : "s"}.</p>
      {reducedMotion && <p className="gc-flow__status" role="status">Reduced motion is enabled. Use manual event stepping; automatic playback is disabled.</p>}
      {recentEvents.length
        ? <>
          <ol className="gc-flow__events" aria-label="Recent collector event timeline">
            {recentEvents.map((trace, index) => {
              const kind = eventKind(trace);
              const isCurrent = index === safeEventIndex;
              return <li key={`${trace.hook}-${trace.step}-${trace.name}-${index}`}>
                <button
                  type="button"
                  className={`gc-flow__event${isCurrent ? " is-current" : ""}`}
                  data-kind={kind}
                  aria-current={isCurrent ? "step" : undefined}
                  onClick={() => selectEvent(index)}
                >
                  <span className="gc-flow__event-step">Step {trace.step}</span>
                  <span className="gc-flow__event-name">{trace.name}</span>
                  {trace.text && <span className="gc-flow__event-text">{trace.text}</span>}
                  <span className="gc-flow__event-kind">{eventKindLabel(kind)}</span>
                  {kind === "weak-removal" && <small className="gc-flow__event-note">Weak-reference removal is not proof that an object was freed.</small>}
                </button>
              </li>;
            })}
          </ol>
          {activeEvent && <div className="gc-flow__detail" aria-live="polite" aria-label="Inspected collector event">
            <h4>Inspected event · Step {activeEvent.step}: {activeEvent.name}</h4>
            <p>{activeEvent.text ? activeEvent.text : "No event text supplied."}</p>
            <p className="gc-flow__status">{eventKindLabel(eventKind(activeEvent))} · {activeEvent.category} · {activeEvent.file}:{activeEvent.line} · event {safeEventIndex + 1} of {recentEvents.length}</p>
            {eventKind(activeEvent) === "weak-removal" && <p className="gc-flow__notice">Weak-reference removal is not proof that an object was freed.</p>}
          </div>}
        </>
        : <p className="gc-flow__status" role="status">No captured GC or free events supplied.</p>}
    </section>

    <section className="gc-flow__panel" aria-labelledby={evidenceHeadingId}>
      <h3 id={evidenceHeadingId}>Root path &amp; references</h3>
      {inspection ? <>
        <p className="gc-flow__status">Selected object: <strong>{inspection.label}</strong> · {inspection.kind} · {inspection.objectId} · {address(inspection.address)}.</p>
        {rootPath.length
          ? <>
            <p className="gc-flow__positive" role="status">Verified reachable: the supplied root path connects a root to this object.</p>
            <ol className="gc-flow__path" aria-label="Supplied root path">
              {rootPath.map((ref, index) => <li key={`path-${ref.objectId}-${ref.address}-${index}`}>{formatRef(ref)}</li>)}
            </ol>
          </>
          : <p className="gc-flow__status" role="status">No verified root path supplied. Reachability is unknown; this does not prove unreachable.</p>}
        {references.length
          ? <>
            <h4>Observed references</h4>
            <ul className="gc-flow__refs">
              {references.map((ref, index) => <li key={`ref-${ref.objectId}-${ref.address}-${index}`}>
                <button
                  type="button"
                  className="gc-flow__ref"
                  aria-pressed={selectedObjectAddress === ref.address}
                  onClick={() => onSelectObject?.(ref.address)}
                >{formatRef(ref)}</button>
              </li>)}
            </ul>
          </>
          : <p className="gc-flow__status" role="status">No references supplied for this object.</p>}
        {inspection.gc?.freedStep !== undefined
          ? <p className="gc-flow__reclaimed" role="status">Reclamation recorded for this object at step {inspection.gc.freedStep}.</p>
          : <p className="gc-flow__status" role="status">No reclamation step is recorded for this object. Weak-reference removal or a missing path alone does not establish reclamation.</p>}
        {inspection.truncated && <p className="gc-flow__notice" role="status">Inspection data was truncated; additional evidence may be unavailable.</p>}
      </> : <p className="gc-flow__status" role="status">Object inspection unavailable; root path and references are unknown.</p>}
    </section>
  </section>;
}
