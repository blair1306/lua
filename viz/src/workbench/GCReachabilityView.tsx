import "./gc-reachability-view.css";
import type { LuaObjectInspection, LuaObjectRef, LuaTrace } from "../worker/protocol";

export type GCReachabilityViewProps = {
  inspection: LuaObjectInspection | null;
  traces?: readonly LuaTrace[];
  maxRows?: number;
  unavailable?: string;
  selectedObjectId?: string;
  onSelectObject?: (identity: { objectId: string; address: number }) => void;
  className?: string;
};

const DEFAULT_MAX_ROWS = 80;
const MAX_ALLOWED_ROWS = 200;

function rowLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_MAX_ROWS;
  return Math.max(0, Math.min(MAX_ALLOWED_ROWS, Math.floor(value)));
}

function referenceText(ref: LuaObjectRef): string {
  const location = ref.source ? ` · ${ref.source}` : "";
  return `${ref.relationship}: ${ref.label} (${ref.kind})${location}`;
}

function eventKind(trace: LuaTrace): "weak-removal" | "reclamation" | "collector-step" {
  if (trace.category === "gc" && trace.name.startsWith("weak-clear")) return "weak-removal";
  if ((trace.category === "gc" && trace.name === "sweep-free")
    || (trace.category === "alloc" && trace.name === "free")) return "reclamation";
  return "collector-step";
}

export function GCReachabilityView({
  inspection,
  traces = [],
  maxRows,
  unavailable,
  selectedObjectId,
  onSelectObject,
  className,
}: GCReachabilityViewProps) {
  const limit = rowLimit(maxRows);
  const rootPath = inspection?.rootPath;
  const references = inspection ? [...(inspection.references ?? []), ...(inspection.incoming ?? [])] : [];
  const evidence = traces.filter((trace) =>
    trace.category === "gc" || (trace.category === "alloc" && trace.name === "free"));
  const entries: Array<{ kind: "path" | "reference" | "trace"; label: string; ref?: LuaObjectRef; trace?: LuaTrace }> = [];

  if (rootPath?.length) rootPath.forEach((ref) => entries.push({ kind: "path", label: referenceText(ref), ref }));
  references.forEach((ref) => entries.push({ kind: "reference", label: referenceText(ref), ref }));
  evidence.forEach((trace) => entries.push({
    kind: "trace",
    label: `Step ${trace.step}: ${trace.name}${trace.text ? ` — ${trace.text}` : ""}`,
    trace,
  }));
  const shown = entries.slice(0, limit);
  const omitted = entries.length - shown.length;
  const freedStep = inspection?.gc?.freedStep;
  const selectedId = selectedObjectId ?? inspection?.objectId;

  const renderRef = (ref: LuaObjectRef, label: string, key: string) => {
    const isSelected = ref.objectId === selectedId;
    return <li key={key}>
      <button
        type="button"
        className="gc-reachability-identity"
        aria-pressed={isSelected}
        aria-label={`Select ${ref.label}, object ${ref.objectId}, address 0x${ref.address.toString(16)}`}
        onClick={() => onSelectObject?.({ objectId: ref.objectId, address: ref.address })}
      >{label}<span className="gc-reachability-address"> · {ref.objectId} · 0x{ref.address.toString(16)}</span></button>
    </li>;
  };

  return <section className={`gc-reachability ${className ?? ""}`} aria-label="GC reachability evidence">
    <header className="gc-reachability-heading">
      <h2>GC reachability</h2>
      {inspection && <p>Selected: {inspection.label} · {inspection.objectId} · 0x{inspection.address.toString(16)}</p>}
    </header>
    {unavailable && <p className="gc-reachability-status" role="status">Unavailable — {unavailable}</p>}
    {!inspection && <p className="gc-reachability-status" role="status">No object inspection supplied; reachability is unknown.</p>}
    {inspection && <section className="gc-reachability-stage" aria-label="Roots and reachability">
      <h3>Roots &amp; reachability</h3>
      {rootPath?.length
        ? <p className="gc-reachability-positive">Verified reachable: the supplied root path connects a root to this object.</p>
        : <p className="gc-reachability-status">No verified root path supplied. Reachability is unknown; no path found here does not prove unreachable.</p>}
      {shown.filter((entry) => entry.kind !== "trace").map((entry, index) =>
        renderRef(entry.ref!, `${entry.kind === "path" ? "Verified path · " : "Observed reference · "}${entry.label}`, `${entry.kind}-${index}`))}
    </section>}

    <section className="gc-reachability-stage" aria-label="Recorded collector steps">
      <h3>Recorded collector steps</h3>
      <p className="gc-reachability-status">Trace events are observations; they are not attributed to the selected object unless the inspection records that lifecycle step.</p>
      {shown.filter((entry) => entry.kind === "trace").length
        ? shown.filter((entry) => entry.kind === "trace").map((entry, index) => {
          const kind = eventKind(entry.trace!);
          return <div className={`gc-reachability-evidence is-${kind}`} key={`trace-${entry.trace!.hook}-${index}`}>
            <span>{kind === "weak-removal" ? "Observed weak-reference removal" : kind === "reclamation" ? "Observed reclamation event" : "Observed collector step"}</span>
            <p>{entry.label}</p>
            {kind === "weak-removal" && <p>Weak-reference removal is not proof that the object was freed.</p>}
          </div>;
        })
        : <p className="gc-reachability-status">No collector trace steps supplied.</p>}
    </section>
    {inspection?.gc?.freedStep !== undefined
      ? <p className="gc-reachability-reclaimed" role="status">Reclamation recorded for this object at step {freedStep}.</p>
      : <p className="gc-reachability-status">No reclamation step is recorded for this object. Weak-reference removal or a missing path alone does not establish reclamation.</p>}
    {omitted > 0 && <p className="gc-reachability-status" role="status">Truncated: {omitted} additional supplied evidence row{omitted === 1 ? "" : "s"} not shown (limit {limit}).</p>}
    {inspection?.truncated && <p className="gc-reachability-status" role="status">Inspection data was truncated; additional references may be unavailable.</p>}
  </section>;
}
