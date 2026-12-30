import { useState } from "react";
import type { LuaBlock, LuaObjectInspection } from "../worker/protocol";
import "./memory-object-explorer.css";

type Props = {
  blocks: readonly LuaBlock[];
  inspection?: LuaObjectInspection | null;
  selectedAddress?: number;
  onSelectAddress: (address: number) => void;
};

const addressText = (address: number) => `0x${address.toString(16).padStart(8, "0")}`;

/** Allocation inventory and references are separate observations; no pointer is inferred from raw bytes. */
export function MemoryObjectExplorer({ blocks, inspection, selectedAddress, onSelectAddress }: Props) {
  const [filter, setFilter] = useState("");
  const search = filter.trim().toLowerCase();
  const filtered = blocks.filter((block) =>
    `${addressText(block.address)} ${block.tag} ${block.size}`.toLowerCase().includes(search));
  const visible = filtered.slice(0, 60);
  const matched = selectedAddress !== undefined && inspection?.address === selectedAddress;
  const outgoing = matched ? inspection?.references ?? [] : [];
  const incoming = matched ? inspection?.incoming ?? [] : [];
  const references = [...outgoing, ...incoming];
  return <section className="memory-object-explorer" aria-label="Memory and object explorer">
    <header>
      <h2>Memory and object explorer</h2>
      <p>Allocation addresses and object references come from captured evidence. Bytes are not treated as pointers.</p>
    </header>
    <label>Filter allocations
      <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Address, tag or size" />
    </label>
    <p role="status">{filtered.length} matching allocation{filtered.length === 1 ? "" : "s"}; first {visible.length} shown.</p>
    {visible.length ? <ul className="memory-object-explorer__blocks" aria-label="Captured allocations">
      {visible.map((block, index) => <li key={`${block.address}-${block.born}-${index}`}>
        <button type="button" aria-pressed={selectedAddress === block.address}
          onClick={() => onSelectAddress(block.address)}>
          <code>{addressText(block.address)}</code>
          <span>{block.size} bytes · tag {block.tag} · born step {block.born}
            {block.freed ? ` · freed step ${block.freed}` : ""}</span>
        </button>
      </li>)}
    </ul> : <p>No captured allocations match this filter.</p>}
    <section aria-label="Selected object references">
      <h3>Selected object references</h3>
      {!matched ? <p>Object inspection unavailable for this address. Select a captured object to request references.</p>
        : references.length ? <div className="memory-object-explorer__graph" aria-label="Captured object graph">
          <div className="memory-object-explorer__node" aria-label="Selected object">
            <small>Selected object</small>
            <strong>{inspection.kind}</strong>
            <code>{addressText(inspection.address)}</code>
          </div>
          <ul aria-label="Object references">
            {references.map((ref, index) => {
              const direction = index < outgoing.length ? "Outgoing reference" : "Incoming reference";
              return <li key={`${ref.objectId}-${ref.relationship}-${index}`}>
                <span aria-label={direction} title={direction}>{index < outgoing.length ? "→" : "←"}</span>
                <button type="button" onClick={() => onSelectAddress(ref.address)}>
                  <strong>{ref.relationship}</strong> · {ref.label} · <code>{addressText(ref.address)}</code>
                </button>{ref.source && <span className="memory-object-explorer__source"> · {ref.source}</span>}
              </li>;
            })}
          </ul>
        </div> : <p>No references were supplied for this object; this does not prove it is unreachable.</p>}
      {matched && inspection?.truncated && <p>Object inspection is truncated; other references may exist.</p>}
    </section>
  </section>;
}
