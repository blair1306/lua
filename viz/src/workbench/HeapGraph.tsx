import { useMemo, useRef, useState } from "react";
import type { LuaObjectInspection, LuaSnapshot } from "../worker/protocol";
import "./heap-graph.css";

export type HeapGraphTarget = { objectId?: string; address?: number };
export type HeapGraphPosition = { x: number; y: number };
export type HeapGraphProps = {
  snapshot?: LuaSnapshot | null;
  inspection?: LuaObjectInspection | null;
  selectedTarget?: HeapGraphTarget | null;
  onSelectTarget?: (target: HeapGraphTarget) => void;
  onExpand?: (target: HeapGraphTarget) => void;
  onCollapse?: (target: HeapGraphTarget) => void;
  onPin?: (target: HeapGraphTarget, pinned: boolean) => void;
  onMoveNode?: (target: HeapGraphTarget, position: HeapGraphPosition) => void;
  className?: string;
};

const identityKey = (id: string, address: number) => `${id}@${address}`;
const addressText = (address: number) => `0x${Math.trunc(address).toString(16).padStart(8, "0")}`;
export const updateHeapNodePosition = (
  positions: Record<string, HeapGraphPosition>,
  key: string,
  position: HeapGraphPosition,
): Record<string, HeapGraphPosition> => ({ ...positions, [key]: position });

export function HeapGraph({
  snapshot, inspection, selectedTarget, onSelectTarget, onExpand, onCollapse, onPin, onMoveNode, className,
}: HeapGraphProps) {
  const [expanded, setExpanded] = useState(() => new Set<string>());
  const [pinned, setPinned] = useState(() => new Set<string>());
  const [positions, setPositions] = useState<Record<string, HeapGraphPosition>>({});
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const drag = useRef<{ key: string; id: string; address: number; px: number; py: number; x: number; y: number } | null>(null);

  const objects = useMemo(() => {
    const found = new Map<string, { objectId: string; address: number; kind: string; label: string }>();
    const add = (obj: { objectId: string; address: number; kind: string; label: string }) =>
      found.set(identityKey(obj.objectId, obj.address), obj);
    if (inspection) add(inspection);
    for (const ref of [...(inspection?.references ?? []), ...(inspection?.incoming ?? [])]) add(ref);
    for (const entry of inspection?.entries ?? []) {
      const value = entry.value;
      if (value.objectId && value.objectAddress !== undefined) {
        add({ objectId: value.objectId, address: value.objectAddress, kind: value.tag, label: `${value.tag} · ${value.objectId}` });
      }
    }
    return [...found.entries()];
  }, [inspection]);

  const roots = useMemo(() => {
    const refs = [...(inspection?.references ?? []), ...(inspection?.incoming ?? [])];
    return (snapshot?.stack ?? []).flatMap((slot) => {
      const ref = refs.find((item) => item.relationship === "root" && item.source === `stack[${slot.slot}]`);
      if (!ref) return [];
      const key = identityKey(ref.objectId, ref.address);
      return objects.some(([objectKey]) => objectKey === key) ? [{ slot, ref, key }] : [];
    });
  }, [snapshot, inspection, objects]);

  const target = (objectId: string, address: number): HeapGraphTarget => ({ objectId, address });
  const toggleExpand = (key: string, id: string, address: number) => {
    const next = new Set(expanded);
    if (next.has(key)) { next.delete(key); onCollapse?.(target(id, address)); }
    else { next.add(key); onExpand?.(target(id, address)); }
    setExpanded(next);
  };
  const togglePin = (key: string, id: string, address: number) => {
    const next = new Set(pinned);
    const value = !next.has(key);
    if (value) next.add(key); else next.delete(key);
    setPinned(next);
    onPin?.(target(id, address), value);
  };
  const moveView = (x: number, y: number) => setView((current) => ({ ...current, x: current.x + x, y: current.y + y }));
  const zoom = (factor: number) => setView((current) => ({ ...current, scale: Math.max(.5, Math.min(2.5, current.scale * factor)) }));
  const edgeRefs = [...(inspection?.references ?? []), ...(inspection?.incoming ?? [])];

  return <section className={`heap-graph${className ? ` ${className}` : ""}`} aria-label="Heap graph">
    <h2>Heap graph</h2>
    {!snapshot && <p role="status">Stack snapshot unavailable.</p>}
    {!inspection && <p role="status">Object inspection unavailable; no graph references can be shown.</p>}
    {snapshot?.stackTruncated && <p role="status">Captured stack is truncated; some roots may be unavailable.</p>}
    {inspection?.truncated && <p role="status">Object inspection is truncated; additional references may be omitted.</p>}
    {snapshot && roots.length === 0 && <p role="status">No stack roots are supported by supplied root evidence.</p>}
    <div className="heap-graph-navigation" role="group" aria-label="Heap graph navigation">
      <button type="button" aria-label="Pan left" onClick={() => moveView(48, 0)}>← Pan</button>
      <button type="button" aria-label="Pan up" onClick={() => moveView(0, 48)}>↑ Pan</button>
      <button type="button" aria-label="Pan down" onClick={() => moveView(0, -48)}>↓ Pan</button>
      <button type="button" aria-label="Pan right" onClick={() => moveView(-48, 0)}>Pan →</button>
      <button type="button" aria-label="Zoom in" onClick={() => zoom(1.2)}>Zoom in</button>
      <button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.2)}>Zoom out</button>
      <button type="button" aria-label="Reset view" onClick={() => setView({ x: 0, y: 0, scale: 1 })}>Reset view</button>
      <span aria-live="polite">Zoom {Math.round(view.scale * 100)}%</span>
    </div>
    <div className="heap-graph-viewport" aria-label="Heap graph canvas">
    <div className="heap-graph-canvas" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
      {roots.map(({ slot, ref, key }) => <div className="heap-graph-root" key={`root-${slot.slot}`}>
        Stack slot {slot.slot} · {slot.tag}: {String(slot.value)}
        <span aria-hidden="true">→</span>
        <button type="button" onClick={() => onSelectTarget?.(target(ref.objectId, ref.address))}>
          {ref.label} · {ref.objectId} · {addressText(ref.address)}
        </button>
        <span className="heap-graph-evidence">observed root</span>
      </div>)}
      {objects.map(([key, obj], index) => {
        const chosen = selectedTarget?.objectId === obj.objectId || selectedTarget?.address === obj.address;
        const isExpanded = expanded.has(key);
        const refs = edgeRefs.filter((ref) => identityKey(ref.objectId, ref.address) === key);
        const position = positions[key] ?? { x: 0, y: index * 8 };
        return <article className={`heap-graph-node${chosen ? " is-selected" : ""}${pinned.has(key) ? " is-pinned" : ""}`}
          key={key} data-node-key={key}
          tabIndex={0} role="group" aria-label={`Movable node ${obj.label}; use arrow keys to move`}
          style={{ "--heap-x": `${position.x}px`, "--heap-y": `${position.y}px`, transform: `translate(${position.x}px, ${position.y}px)` } as React.CSSProperties}
          onKeyDown={(event) => {
            const delta = event.shiftKey ? 32 : 8;
            const offsets: Record<string, HeapGraphPosition> = {
              ArrowLeft: { x: -delta, y: 0 }, ArrowRight: { x: delta, y: 0 },
              ArrowUp: { x: 0, y: -delta }, ArrowDown: { x: 0, y: delta },
            };
            const offset = offsets[event.key];
            if (!offset) return;
            event.preventDefault();
            const next = { x: position.x + offset.x, y: position.y + offset.y };
            setPositions((current) => updateHeapNodePosition(current, key, next));
            onMoveNode?.(target(obj.objectId, obj.address), next);
          }}
          onPointerDown={(event) => {
            if ((event.target as HTMLElement).closest("button")) return;
            drag.current = { key, id: obj.objectId, address: obj.address, px: event.clientX, py: event.clientY, x: position.x, y: position.y };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerUp={(event) => {
            const start = drag.current;
            if (!start || start.key !== key) return;
            const next = { x: start.x + (event.clientX - start.px) / view.scale, y: start.y + (event.clientY - start.py) / view.scale };
            setPositions((current) => updateHeapNodePosition(current, key, next));
            onMoveNode?.(target(obj.objectId, obj.address), next);
            drag.current = null;
          }}
          onPointerCancel={() => { drag.current = null; }}>
          <button type="button" className="heap-graph-select" aria-pressed={Boolean(chosen)}
            onClick={() => onSelectTarget?.(target(obj.objectId, obj.address))}>
            <strong>{obj.label}</strong><code>{obj.objectId} · {addressText(obj.address)}</code>
          </button>
          <div className="heap-graph-actions">
            <button type="button" aria-expanded={isExpanded}
              aria-label={`${isExpanded ? "Collapse" : "Expand"} ${obj.label}`}
              onClick={() => toggleExpand(key, obj.objectId, obj.address)}>{isExpanded ? "Collapse" : "Expand"}</button>
            <button type="button" aria-pressed={pinned.has(key)} onClick={() => togglePin(key, obj.objectId, obj.address)}>
              {pinned.has(key) ? "Unpin" : "Pin"}
            </button>
          </div>
          {isExpanded && <ul aria-label={`Supplied references for ${obj.label}`}>
            {refs.length ? refs.map((ref, i) => <li key={`${ref.relationship}-${ref.source ?? ""}-${i}`}>
              {ref.relationship}: {ref.source ?? ref.label} → {ref.objectId} · {addressText(ref.address)}
            </li>) : <li>No references supplied for this object.</li>}
          </ul>}
        </article>;
      })}
    </div>
    </div>
  </section>;
}

export default HeapGraph;
