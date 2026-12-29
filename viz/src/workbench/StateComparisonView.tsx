import { useState } from "react";
import type { LuaSnapshot } from "../worker/protocol";
import { compareSnapshots } from "../engine/stateComparison";
import { firstDivergence } from "../engine/firstDivergence";
import "./StateComparisonView.css";

type Pin = { snapshot: LuaSnapshot; step: number };

function slotValue(snapshot: LuaSnapshot | undefined, slot: number | null): string {
  if (!snapshot || slot === null) return "No captured value";
  const value = snapshot.stack?.find((item) => item.slot === slot);
  return value ? `${value.tag}: ${String(value.value)}` : "No captured value";
}

export function StateComparisonView({ snapshot, pins, onPin }: {
  snapshot?: LuaSnapshot;
  pins?: { a?: LuaSnapshot; b?: LuaSnapshot };
  onPin?: (slot: "a" | "b", snapshot: LuaSnapshot) => void;
}) {
  const [localA, setPinA] = useState<Pin>();
  const [localB, setPinB] = useState<Pin>();
  const pinA = pins ? (pins.a ? { snapshot: pins.a, step: pins.a.step } : undefined) : localA;
  const pinB = pins ? (pins.b ? { snapshot: pins.b, step: pins.b.step } : undefined) : localB;
  const pin = (slot: "a" | "b") => {
    if (!snapshot) return;
    onPin?.(slot, snapshot);
    if (slot === "a") setPinA({ snapshot, step: snapshot.step });
    else setPinB({ snapshot, step: snapshot.step });
  };
  const comparison = pinA && pinB ? compareSnapshots(pinA.snapshot, pinB.snapshot) : undefined;
  const divergence = pinA && pinB ? firstDivergence([pinA.snapshot, pinB.snapshot]) : undefined;

  return <section className="state-comparison" aria-labelledby="state-comparison-title">
    <h2 id="state-comparison-title">Register state comparison</h2>
    <p>Pin two captured snapshots to compare registers in matching Lua frames.</p>
    <div className="state-comparison-pins">
      <div><strong>Snapshot A:</strong> {pinA ? `Step ${pinA.step}` : "Not pinned"}
        <button type="button" disabled={!snapshot} onClick={() => pin("a")}>Pin current snapshot as A</button>
      </div>
      <div><strong>Snapshot B:</strong> {pinB ? `Step ${pinB.step}` : "Not pinned"}
        <button type="button" disabled={!snapshot} onClick={() => pin("b")}>Pin current snapshot as B</button>
      </div>
    </div>
    {!snapshot && <p role="status">No current snapshot is available to pin.</p>}
    {!comparison ? <p role="status">Pin both snapshots to see register comparisons.</p> : <>
      {comparison.scopeMismatch && <p className="state-comparison-notice" role="status">Scope mismatch: some frames do not have matching frame and prototype identities. Their registers are unavailable.</p>}
      {comparison.truncated && <p className="state-comparison-notice" role="status">Snapshot data is truncated. Missing register evidence is unavailable, not unchanged.</p>}
      {divergence?.status === "changed" && <p className="state-comparison-divergence" role="status">
        First observed divergence: R{divergence.entry.register} changed between step {divergence.beforeStep} and step {divergence.afterStep}.
      </p>}
      {divergence?.status === "none" && <p className="state-comparison-divergence" role="status">
        No register divergence was observed between these snapshots with complete comparison evidence.
      </p>}
      {divergence?.status === "unavailable" && <p className="state-comparison-notice" role="status">
        First divergence unavailable: {divergence.reason.replaceAll("-", " ")}.
      </p>}
      {comparison.entries.length === 0
        ? <p role="status">No matching Lua-frame registers are available to compare.</p>
        : <ul aria-label="Register comparison results">
          {comparison.entries.map((entry, index) => <li className={`state-comparison-entry is-${entry.status}`} key={`${entry.frameAddress}-${entry.proto}-${entry.register}-${index}`}>
            <strong>{entry.register === null ? "Frame" : `R${entry.register}`}</strong>
            <span className="state-comparison-status">{entry.status}</span>
            {entry.status !== "unavailable" && <span>{slotValue(pinA?.snapshot, entry.beforeSlot)} → {slotValue(pinB?.snapshot, entry.afterSlot)}</span>}
            {entry.status === "unavailable" && <span>Comparison unavailable{entry.reason ? ` (${entry.reason.replaceAll("-", " ")})` : ""}</span>}
          </li>)}
        </ul>}
    </>}
  </section>;
}
