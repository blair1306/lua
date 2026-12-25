import type { LuaTableInspection, LuaTransition } from "../worker/protocol";
import "./TablesLab.css";

export type TablesLabSelection =
  | { storage: "array"; entry: LuaTableInspection["array"]["entries"][number] }
  | { storage: "hash"; entry: LuaTableInspection["nodes"]["entries"][number] };

export function selectTableEntry(onSelect: ((selection: TablesLabSelection) => void) | undefined, selection: TablesLabSelection) {
  onSelect?.(selection);
}

export function TablesLab({
  inspection,
  transition,
  onSelect,
}: {
  inspection?: LuaTableInspection | null;
  transition?: LuaTransition | null;
  onSelect?: (selection: TablesLabSelection) => void;
}) {
  if (!inspection) return <section className="tables-lab"><h2>Tables lab</h2><p>Table inspection unavailable.</p></section>;
  // LuaTransition currently carries no typed rehash payload; do not infer one from changes.
  void transition;
  return <section className="tables-lab">
    <h2>Tables lab</h2>
    <p>Table @0x{inspection.address.toString(16)} · {inspection.asize} array slots · {inspection.nodeCount} hash nodes</p>
    <div className="tables-lab-partitions">
      <section><h3>Array part</h3>
        {inspection.array.entries.length ? inspection.array.entries.map((entry) =>
          <button key={entry.index} onClick={() => selectTableEntry(onSelect, { storage: "array", entry })}>
            [{entry.index + 1}] {entry.value.tag}: {String(entry.value.value)}
          </button>) : <p>Array entries unavailable.</p>}
      </section>
      <section><h3>Hash part</h3>
        {inspection.nodes.entries.length ? inspection.nodes.entries.map((entry) =>
          <button key={entry.index} onClick={() => selectTableEntry(onSelect, { storage: "hash", entry })} disabled={!entry.key}>
            Node #{entry.index}: {entry.key ? `${entry.key.tag}: ${String(entry.key.value)}` : entry.empty ? "empty" : "key unavailable"}
          </button>) : <p>Hash nodes unavailable.</p>}
      </section>
    </div>
    <section><h3>Table-node evidence</h3>
      {inspection.nodes.entries.length ? <p>{inspection.nodes.entries.length} supplied node record(s); node base 0x{inspection.nodeAddress.toString(16)}.</p> : <p>Table-node evidence unavailable.</p>}
    </section>
    <section><h3>Rehash evidence</h3>
      <p>Rehash evidence unavailable.</p>
    </section>
  </section>;
}
