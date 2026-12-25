import { useEffect, useMemo, useRef, useState } from "react";
import type { LuaChange, LuaObjectInspection, LuaSnapshot, LuaTransition } from "../worker/protocol";
import "./machine-diagram.css";

export type MachineDiagramTarget = { objectId?: string; address?: number };
export type MachineDiagramProps = {
  snapshot?: LuaSnapshot | null;
  inspection?: LuaObjectInspection | null;
  transition?: LuaTransition | null;
  /** Cross-pane identity to emphasize; matches object ID or address. */
  selectedTarget?: MachineDiagramTarget | null;
  highlightedTarget?: MachineDiagramTarget | null;
  onSelectTarget?: (target: MachineDiagramTarget) => void;
  maxRegisters?: number;
  maxFields?: number;
  className?: string;
};

type Identity = { objectId: string; address: number; label: string };
const fmt = (value: number) => `0x${Math.trunc(value).toString(16).padStart(8, "0")}`;
const text = (value: { tag: string; value: string | number | boolean } | undefined) =>
  value ? `${value.tag}: ${String(value.value)}` : "unavailable";
const matches = (id: string, address: number, target?: MachineDiagramTarget | null) =>
  Boolean(target && (target.objectId && target.address !== undefined
    ? target.objectId === id && target.address === address
    : (target.objectId ? target.objectId === id : target.address === address)));

type Link = { from: string; to: string; key: string };

export function MachineDiagram({
  snapshot, inspection, transition, selectedTarget, highlightedTarget, onSelectTarget,
  maxRegisters = 12, maxFields = 12, className,
}: MachineDiagramProps) {
  const activeFrame = snapshot?.callInfos.find((frame) => frame.current) ?? snapshot?.callInfos[0];
  const baseSlot = activeFrame?.baseSlot;
  const frameEnd = activeFrame?.topSlot;
  const frameSlots = snapshot && baseSlot !== undefined && frameEnd !== undefined
    ? snapshot.stack.filter((slot) => slot.slot >= baseSlot && slot.slot < frameEnd)
    : [];
  const registers = frameSlots.slice(0, Math.max(0, maxRegisters));
  // The worker supplies outgoing object edges in `references` and root-to-target
  // or incoming-holder edges in `incoming`. Both are recorded graph evidence.
  const refs = [...(inspection?.references ?? []), ...(inspection?.incoming ?? [])];
  const identities: Identity[] = [];
  const addIdentity = (id?: string, address?: number, label?: string) => {
    if (!id || address === undefined || identities.some((item) => item.objectId === id && item.address === address)) return;
    identities.push({ objectId: id, address, label: label || `${inspection?.kind ?? "object"} ${id}` });
  };
  refs.forEach((ref) => addIdentity(ref.objectId, ref.address, `${ref.kind} · ${ref.objectId}`));
  inspection?.entries?.forEach(({ value }) => addIdentity(value.objectId, value.objectAddress, `${value.tag} · ${value.objectId}`));
  if (inspection) addIdentity(inspection.objectId, inspection.address, `${inspection.kind} · ${inspection.objectId}`);

  const rootFor = (slot: number) => refs.find((ref) =>
    ref.relationship === "root" && ref.source === `stack[${slot}]` &&
      identities.some((item) => item.objectId === ref.objectId && item.address === ref.address));
  const fields = (inspection?.entries ?? []).slice(0, Math.max(0, maxFields));
  const changes: LuaChange[] = transition?.changes ?? [];
  const isTarget = (item: Identity) => matches(item.objectId, item.address, selectedTarget) || matches(item.objectId, item.address, highlightedTarget);
  const scrollRef = useRef<HTMLDivElement>(null);
  const anchorRefs = useRef(new Map<string, HTMLElement>());
  const [paths, setPaths] = useState<Array<{ key: string; d: string }>>([]);
  const links: Link[] = useMemo(() => {
    const next: Link[] = [];
    registers.forEach((slot) => {
      const ref = rootFor(slot.slot);
      if (ref) next.push({ from: `slot:${slot.slot}`, to: `object:${ref.objectId}@${ref.address}`, key: `root-${slot.slot}` });
    });
    fields.forEach((entry, i) => {
      const id = entry.value.objectId, address = entry.value.objectAddress;
      if (id && address !== undefined && identities.some((item) => item.objectId === id && item.address === address))
        next.push({ from: `field:${i}`, to: `object:${id}@${address}`, key: `field-${i}` });
    });
    return next;
  }, [snapshot, inspection, maxRegisters, maxFields]);
  const linkKey = links.map(({ from, to, key }) => `${key}:${from}:${to}`).join("|");
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const update = () => {
      const bounds = container.getBoundingClientRect();
        const nextPaths = links.flatMap(({ from, to, key }) => {
          const a = anchorRefs.current.get(from)?.getBoundingClientRect();
          const b = anchorRefs.current.get(to)?.getBoundingClientRect();
          if (!a || !b) return [];
        const x1 = a.right - bounds.left + container.scrollLeft, y1 = a.top + a.height / 2 - bounds.top + container.scrollTop;
          const x2 = b.left - bounds.left + container.scrollLeft, y2 = b.top + b.height / 2 - bounds.top + container.scrollTop;
          return [{ key, d: `M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}` }];
        });
        setPaths((current) => current.length === nextPaths.length
          && current.every((path, index) => path.key === nextPaths[index]?.key && path.d === nextPaths[index]?.d)
          ? current
          : nextPaths);
      };
    update();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
    if (observer) {
      observer.observe(container);
      anchorRefs.current.forEach((node) => observer.observe(node));
    }
    window.addEventListener("resize", update);
    return () => { observer?.disconnect(); window.removeEventListener("resize", update); };
  }, [linkKey]);
  const height = scrollRef.current?.scrollHeight ?? 120;
  return <section className={`machine-diagram${className ? ` ${className}` : ""}`} aria-label="Machine object diagram">
    <h2>Machine diagram</h2>
    {!snapshot && <p className="machine-diagram-status">Stack snapshot unavailable.</p>}
    <div className="machine-diagram-scroll" ref={scrollRef}>
      <svg className="machine-diagram-lines" aria-hidden="true" width="100%" height={height} viewBox={`0 0 ${scrollRef.current?.clientWidth || 760} ${height}`} preserveAspectRatio="none">
        {paths.map(({ key, d }) => <path key={key} d={d} />)}
      </svg>
      <div className="machine-diagram-columns">
        <div><h3>Stack / registers</h3>{registers.map((slot) => {
          const ref = rootFor(slot.slot);
          const relativeRegister = baseSlot === undefined ? undefined : slot.slot - baseSlot;
          return <div className="machine-diagram-row" key={slot.slot} ref={(node) => { if (node) anchorRefs.current.set(`slot:${slot.slot}`, node); }}>
            <strong>{relativeRegister !== undefined && relativeRegister >= 0 ? `R${relativeRegister}` : "Register unavailable"}</strong>
            <span>physical slot {slot.slot}</span><span>{slot.tag}: {String(slot.value)}</span>
            {ref ? <span className="machine-diagram-evidence">observed root</span> : null}</div>;
        })}
          {frameSlots.length > registers.length && <p className="machine-diagram-status">Showing {registers.length} of {frameSlots.length} captured active-frame slots; additional slots omitted.</p>}
          {snapshot?.stackTruncated && <p className="machine-diagram-status">Captured stack window is truncated; this frame may have uncaptured slots.</p>}
          {snapshot && !activeFrame && <p className="machine-diagram-status">Active frame unavailable; register slots are not shown.</p>}
          {snapshot && activeFrame && registers.length === 0 && <p className="machine-diagram-status">No captured slots in the active frame window.</p>}
        </div>
        <div><h3>Stable object identities</h3>{identities.map((item) => <button type="button" key={`${item.objectId}@${item.address}`}
          className={`machine-diagram-object${isTarget(item) ? " is-target" : ""}`}
          aria-pressed={matches(item.objectId, item.address, selectedTarget)}
           ref={(node) => { if (node) anchorRefs.current.set(`object:${item.objectId}@${item.address}`, node); }}
           onClick={() => onSelectTarget?.({ objectId: item.objectId, address: item.address })}>
          <strong>{item.label}</strong><code>raw ID {item.objectId} · address {fmt(item.address)}</code>
        </button>)}
          {!inspection && <p className="machine-diagram-status">Object graph unavailable; no references inferred from displayed values.</p>}
          {inspection && identities.length === 0 && <p className="machine-diagram-status">No object identities supplied by inspection.</p>}
        </div>
        <div><h3>Bounded table fields</h3>{fields.map((entry, i) => <div className="machine-diagram-row" key={`${text(entry.key)}-${i}`} ref={(node) => { if (node) anchorRefs.current.set(`field:${i}`, node); }}>
          <strong>{text(entry.key)}</strong><span>{text(entry.value)}</span>
        </div>)}
          {!inspection?.entries && <p className="machine-diagram-status">Field data unavailable.</p>}
          {(inspection?.entries?.length ?? 0) > fields.length && <p className="machine-diagram-status">Showing {fields.length} of {inspection!.entries!.length} fields; additional fields omitted.</p>}
          {inspection?.truncated && <p className="machine-diagram-status">Inspection data is truncated.</p>}
          {inspection?.entries && fields.length === 0 && <p className="machine-diagram-status">No inspected fields.</p>}
        </div>
      </div>
    </div>
    <div className="machine-diagram-relationships" aria-label="Observed object relationships">
      {links.map(({ from, to, key }) => <p key={key}>{key.startsWith("root-") ? "Stack root" : "Table field object reference"}: <code>{from}</code> → <code>{to}</code></p>)}
      {links.length === 0 && <p className="machine-diagram-status">No identity links supported by supplied references.</p>}
    </div>
    <section className="machine-diagram-changes" aria-label="Observed mutations"><h3>Observed mutations · before → after</h3>
      {changes.length ? <ul>{changes.map((change) => {
        const rebinding = change.kind === "binding" || change.kind === "register";
        const supportsIdentity = Boolean(change.objectId);
        return <li key={change.id}><strong>{rebinding ? "Binding / register change" : change.kind === "object" ? "Object mutation" : change.kind}</strong> · {change.label}{supportsIdentity ? ` · object ${change.objectId}` : ""}: {text(change.before)} → {text(change.after)}</li>;
      })}</ul>
        : <p className="machine-diagram-status">No transition changes supplied.</p>}
      {transition?.changesTruncated && <p className="machine-diagram-status">Transition change list is truncated.</p>}
    </section>
  </section>;
}

export default MachineDiagram;
