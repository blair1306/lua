import type { LuaObjectInspection, LuaSnapshot, LuaTransition } from "../worker/protocol";
import "./ClosuresLab.css";

function valueText(value: { tag: string; value: string | number | boolean }) {
  return `${value.tag}: ${String(value.value)}`;
}

export function ClosuresLab({
  snapshot,
  inspection,
  history = [],
}: {
  snapshot?: LuaSnapshot | null;
  inspection?: LuaObjectInspection | null;
  history?: LuaTransition[];
}) {
  const edges = [
    ...(inspection?.references ?? []).filter((ref) => ref.relationship === "capture").map((ref) => ({ side: "Outgoing inspection reference", ref })),
    ...(inspection?.incoming ?? []).filter((ref) => ref.relationship === "capture").map((ref) => ({ side: "Incoming inspection reference", ref })),
  ];
  const events = history.flatMap((transition) => {
    const close = transition.opcode?.toUpperCase() === "CLOSE";
    const changes = transition.changes.filter((change) => change.kind === "upvalue");
    return close || changes.length
      ? [{ transition, close, changes }]
      : [];
  });

  return <section className="closures-lab" aria-labelledby="closures-lab-title">
    <h2 id="closures-lab-title">Closures lab</h2>
    <section aria-labelledby="closures-open-title">
      <h3 id="closures-open-title">Open upvalue cells</h3>
      {snapshot ? snapshot.openUpvalues.length ? <ul>
        {snapshot.openUpvalues.map((cell, index) => {
          const slot = snapshot.stack.find((entry) => entry.slot === cell.slot);
          return <li key={`${cell.address}:${cell.slot}:${index}`}>
            Cell at address {cell.address} · stack slot {cell.slot} · stack address {cell.stackAddress}
            {slot ? <span> · observed value {slot.tag}: {String(slot.value)}</span> : <span> · cell value unavailable in captured stack</span>}
          </li>;
        })}
      </ul> : <p>No open upvalue cells in this snapshot.</p> : <p>Open upvalue evidence unavailable: no snapshot supplied.</p>}
      {snapshot?.stackTruncated && <p>Partial evidence: the captured stack is truncated.</p>}
    </section>
    <section aria-labelledby="closures-edges-title">
      <h3 id="closures-edges-title">Closure capture edges</h3>
      {inspection ? edges.length ? <ul>{edges.map(({ side, ref }, index) =>
        <li key={`${side}:${ref.address}:${ref.label}:${index}`}>{side}: {ref.label} · {ref.kind} at address {ref.address}{ref.source ? ` · source ${ref.source}` : ""}</li>
      )}</ul> : <p>No capture edges supplied by this inspection.</p> : <p>Capture-edge evidence unavailable: no object inspection supplied.</p>}
      <p>Pointer strings are not used to infer closure ownership or lifetime.</p>
      {inspection?.truncated && <p>Partial evidence: object inspection is truncated.</p>}
    </section>
    <section aria-labelledby="closures-history-title">
      <h3 id="closures-history-title">Observed CLOSE / upvalue writes</h3>
      {events.length ? <ol>{events.map(({ transition, close, changes }) =>
        <li key={transition.id}>Step {transition.step}{close && <> · observed opcode CLOSE</>}
          {changes.length > 0 && <ul>{changes.map((change) =>
            <li key={change.id}>Observed upvalue change: {change.label}{change.before ? ` · ${valueText(change.before)}` : ""}{change.after ? ` → ${valueText(change.after)}` : ""}</li>
          )}</ul>}
        </li>
      )}</ol> : <p>{history.length ? "No CLOSE opcode or typed upvalue changes observed in supplied history." : "Transition history unavailable or empty; no CLOSE/write events can be established."}</p>}
      {history.some((transition) => transition.changesTruncated) && <p>Partial evidence: one or more transition change lists are truncated.</p>}
    </section>
  </section>;
}
