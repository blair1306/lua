import "./GCLab.css";
import type { LuaGcListPage, LuaGcSnapshot, LuaObjectInspection, LuaTrace } from "../worker/protocol";

export type GCLabProps = {
  snapshot?: LuaGcSnapshot | null;
  listPage?: LuaGcListPage | null;
  inspection?: LuaObjectInspection | null;
  traces?: readonly LuaTrace[];
  unavailable?: string;
};

const address = (value: number) => `0x${value.toString(16)}`;

function traceKind(trace: LuaTrace): "weak removal" | "reclamation event" | "collector step" {
  if (trace.category === "gc" && trace.name.startsWith("weak-clear")) return "weak removal";
  if ((trace.category === "gc" && trace.name === "sweep-free")
    || (trace.category === "alloc" && trace.name === "free")) return "reclamation event";
  return "collector step";
}

export function GCLab({ snapshot, listPage, inspection, traces = [], unavailable }: GCLabProps) {
  const gcTraces = traces.filter((trace) => trace.category === "gc"
    || (trace.category === "alloc" && trace.name === "free"));
  const rootPath = inspection?.rootPath ?? [];

  return <section className="gc-lab" aria-labelledby="gc-lab-title">
    <header className="gc-lab__header">
      <div><p className="gc-lab__eyebrow">Runtime evidence</p><h2 id="gc-lab-title">GC Lab</h2></div>
      <p className="gc-lab__caveat">This view reports supplied observations only. Missing evidence is not proof of unreachability or collection.</p>
    </header>

    {unavailable && <p role="status" className="gc-lab__notice">Unavailable — {unavailable}</p>}

    <section className="gc-lab__panel" aria-labelledby="gc-lab-snapshot">
      <h3 id="gc-lab-snapshot">Collector snapshot</h3>
      {snapshot ? <>
        <dl className="gc-lab__stats">
          <div><dt>State</dt><dd>{snapshot.stateName} ({snapshot.state})</dd></div>
          <div><dt>Mode</dt><dd>{snapshot.kindName} ({snapshot.kind})</dd></div>
          <div><dt>Total bytes</dt><dd>{snapshot.totalBytes}</dd></div>
          <div><dt>Debt</dt><dd>{snapshot.debt}</dd></div>
          <div><dt>Marked</dt><dd>{snapshot.marked}</dd></div>
          <div><dt>Current white</dt><dd>{snapshot.currentwhite}</dd></div>
          <div><dt>All-GC head</dt><dd>{address(snapshot.allgcHead)}</dd></div>
          <div><dt>Sweep cursor</dt><dd>{address(snapshot.sweepCursor)}</dd></div>
        </dl>
        <div className="gc-lab__lists"><h4>List counts</h4>
          {Object.keys(snapshot.lists).length
            ? <ul>{Object.entries(snapshot.lists).map(([name, list]) =>
              <li key={name}><span>{name}</span><strong>{list.count}</strong>{list.truncated && <span> (list truncated)</span>}</li>)}</ul>
            : <p className="gc-lab__muted">No list counts supplied.</p>}
        </div>
      </> : <p className="gc-lab__muted" role="status">Collector snapshot unavailable.</p>}
    </section>

    <section className="gc-lab__panel" aria-labelledby="gc-lab-list">
      <h3 id="gc-lab-list">Object list page</h3>
      {listPage ? <>
        <p className="gc-lab__muted">{listPage.name} · offset {listPage.offset} · showing {listPage.shown}</p>
        {listPage.objects.length
          ? <ul className="gc-lab__objects">{listPage.objects.map((object) =>
            <li key={`${object.address}-${object.type}`}>
              <strong>{address(object.address)}</strong>
              <span>type {object.type} · {object.color} · {object.age}</span>
              <span>white cycle: {object.whiteCycle} · mark {object.marked}</span>
            </li>)}</ul>
          : <p className="gc-lab__muted">No objects on this page.</p>}
        <p className="gc-lab__muted">Previous page: {listPage.hasPrevious ? "available" : "not available"} · Next page: {listPage.hasNext ? "available" : "not available"}</p>
      </> : <p className="gc-lab__muted" role="status">Object list page unavailable.</p>}
    </section>

    <section className="gc-lab__panel" aria-labelledby="gc-lab-object">
      <h3 id="gc-lab-object">Selected object lifecycle</h3>
      {inspection ? <>
        <p><strong>{inspection.label}</strong> · {inspection.kind} · {inspection.objectId} · {address(inspection.address)}</p>
        {rootPath.length
          ? <><p className="gc-lab__positive">Verified reachable: supplied root path is present.</p>
            <ol className="gc-lab__path">{rootPath.map((ref, index) =>
              <li key={`${ref.objectId}-${index}`}>{ref.relationship}: {ref.label} ({ref.kind}) · {ref.objectId} · {address(ref.address)}</li>)}</ol></>
          : <p className="gc-lab__muted">No verified root path supplied. Reachability is unknown; this does not prove unreachable.</p>}
        {inspection.gc?.weakMode && <p>Weak mode observed: {inspection.gc.weakMode}.</p>}
        {inspection.gc?.color && <p>Color observed: {inspection.gc.color}{inspection.gc.age ? ` · age ${inspection.gc.age}` : ""}.</p>}
        {inspection.gc?.freedStep !== undefined
          ? <p className="gc-lab__reclaimed" role="status">Reclamation recorded for this object at step {inspection.gc.freedStep}.</p>
          : <p className="gc-lab__muted">No reclamation step is recorded for this object. Weak-reference removal is not reclamation.</p>}
        {inspection.truncated && <p className="gc-lab__notice">Inspection data was truncated; additional evidence may be unavailable.</p>}
      </> : <p className="gc-lab__muted" role="status">Object inspection unavailable; reachability and object lifecycle are unknown.</p>}
    </section>

    <section className="gc-lab__panel" aria-labelledby="gc-lab-traces">
      <h3 id="gc-lab-traces">Recorded GC traces</h3>
      <p className="gc-lab__muted">Trace events are global observations and are not attributed to the selected object unless its inspection records a lifecycle step.</p>
      {gcTraces.length ? <ol className="gc-lab__traces">{gcTraces.map((trace) => {
        const kind = traceKind(trace);
        return <li key={`${trace.hook}-${trace.step}-${trace.name}`}>
          <span className={`gc-lab__tag gc-lab__tag--${kind.replace(" ", "-")}`}>{kind}</span>
          <span>Step {trace.step}: {trace.name}{trace.text ? ` — ${trace.text}` : ""}</span>
          {kind === "weak removal" && <small>Weak removal does not establish that an object was freed.</small>}
        </li>;
      })}</ol> : <p className="gc-lab__muted">No GC or free trace events supplied.</p>}
    </section>
  </section>;
}
