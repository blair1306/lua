import { useEffect, useMemo, useState } from "react";
import "../machine-v2-frames.css";
import type { LuaCallInfo, LuaProto, LuaSnapshot, LuaThreadInfo } from "../worker/protocol";
import { liveLocalName } from "./locals";

function displayValue(value: string | number | boolean) {
  return typeof value === "string" ? value : String(value);
}

function frameName(frame: LuaCallInfo, protos: Map<number, LuaProto>) {
  if (!frame.isLua) return "native function";
  return protos.get(frame.proto)?.name || "main chunk";
}

/**
 * Frame-oriented view of the real stack. A selected caller is inspected from
 * the same paused snapshot; the live frame and execution position never move.
 */
export function MachineFramesPane({
  snapshot,
  protos,
  onInspectValue,
  onInspectUpvalue,
  selectedRegister,
  threads,
  inspectedThread,
  onSelectThread,
}: {
  snapshot?: LuaSnapshot;
  protos: LuaProto[];
  onInspectValue?: (slot: number) => void;
  onInspectUpvalue?: (address: number) => void;
  selectedRegister?: number;
  threads?: LuaThreadInfo[];
  inspectedThread?: { address: number; snapshot: LuaSnapshot };
  onSelectThread?: (address?: number) => void;
}) {
  const byAddress = useMemo(() => new Map(protos.map((proto) => [proto.address, proto])), [protos]);
  const inspecting = Boolean(inspectedThread);
  const shown = inspectedThread?.snapshot ?? snapshot;
  const frames = useMemo(() => [...(shown?.callInfos ?? [])].reverse(), [shown?.callInfos]);
  const current = frames.find((frame) => frame.current) ?? frames[0];
  const [selectedAddress, setSelectedAddress] = useState<number>();
  const [showPhysical, setShowPhysical] = useState(false);

  useEffect(() => {
    setSelectedAddress(undefined);
  }, [shown?.step, shown?.status, inspectedThread?.address]);

  const selected = frames.find((frame) => frame.address === selectedAddress) ?? current;
  const registers = shown && selected
    ? shown.stack.filter((slot) => slot.slot >= selected.baseSlot && slot.slot < selected.topSlot)
    : [];

  return <section className="pane machine-v2-frames" aria-label="Call stack and registers">
    <header className="pane-header">
      <div><strong>Call stack</strong><span>{frames.length} {frames.length === 1 ? "frame" : "frames"}</span></div>
      {snapshot && <span className={`run-state ${snapshot.status === 2 ? "run-error" : snapshot.status === 1 ? "run-paused" : "run-done"}`}>
        {snapshot.status === 2 ? "error" : snapshot.status === 1 ? "paused" : "complete"}
      </span>}
    </header>
    {snapshot && threads && <div className={`machine-v2-frame-foot${inspecting ? " machine-v2-thread-bar" : ""}`}>
      <select aria-label="Inspect thread" value={inspectedThread ? String(inspectedThread.address) : ""} onChange={(event) => onSelectThread?.(event.target.value ? Number(event.target.value) : undefined)}>
        <option value="">Active thread (live)</option>
        {threads.map((thread) => <option key={thread.address} value={thread.address}>{`${thread.isMain ? "main" : "coroutine"} @0x${thread.address.toString(16)} · ${thread.statusName}${thread.isActive ? " · active" : ""}`}</option>)}
      </select>
      {inspecting && <span role="status">inspection only · live execution unchanged</span>}
      {inspecting && <button type="button" className="machine-v2-button" onClick={() => onSelectThread?.()}>Return to active thread</button>}
    </div>}
    <div className="machine-v2-frames-body">
      <div className="machine-v2-frame-list" role="list" aria-label="Call frames">
        {!frames.length && <p className="machine-v2-empty">No frames yet. Run or step the program to enter the machine.</p>}
        {frames.map((frame, index) => {
          const isSelected = frame.address === selected?.address;
          const proto = byAddress.get(frame.proto);
          const luaLine = proto?.instructions.find((instruction) => instruction.pc === frame.pc)?.line;
          const liveFrame = frame.current && !inspecting;
          return <button
            key={`${frame.address}-${index}`}
            role="listitem"
            aria-current={isSelected ? "true" : undefined}
            className={`machine-v2-frame ${liveFrame ? "machine-v2-frame-live" : ""} ${isSelected ? "machine-v2-frame-selected" : ""}`}
            onClick={() => setSelectedAddress(frame.address)}
            title={`CallInfo @0x${frame.address.toString(16)} · base slot ${frame.baseSlot}`}
          >
            <span className="machine-v2-frame-marker" aria-hidden="true">{liveFrame ? "▸" : " "}</span>
            <span className="machine-v2-frame-name">{frameName(frame, byAddress)}</span>
            <span className="machine-v2-frame-pc">{frame.isLua ? `PC ${frame.pc}` : "native"}{luaLine ? ` · line ${luaLine}` : ""}</span>
            {liveFrame && <span className="machine-v2-frame-tag">live</span>}
          </button>;
        })}
      </div>
      {selected && <>
        <div className="machine-v2-register-head">
          <div>
            <strong>{frameName(selected, byAddress)}</strong>
            <span>{selected.current && !inspecting ? "live frame" : "caller · inspection only"} · base slot {selected.baseSlot}</span>
          </div>
          <button
            aria-pressed={showPhysical}
            onClick={() => setShowPhysical((value) => !value)}
            title="Show physical stack slot, address and tag for each register"
          >{showPhysical ? "Hide physical details" : "Physical details"}</button>
        </div>
        <div className="machine-v2-register-table" role="table" aria-label="Current frame registers">
          <div className="machine-v2-register-row machine-v2-register-heading" role="row">
            {showPhysical && <span role="columnheader">Slot</span>}
            <span role="columnheader">Register</span>
            <span role="columnheader">Name</span>
            <span role="columnheader">Type</span>
            <span role="columnheader">Value</span>
          </div>
          {!registers.length && <p className="machine-v2-empty">This frame has no live register window in the snapshot.</p>}
          {registers.map((slot, index) => {
            const local = frameLookupName(selected, byAddress, slot.slot - selected.baseSlot);
            const captures = shown?.openUpvalues.filter((upvalue) => upvalue.slot === slot.slot) ?? [];
            const pointer = typeof slot.value === "string" && slot.value.startsWith("@0x");
            const selectedLive = !inspecting && current?.address === selected.address && selectedRegister === index;
            return <div className={`machine-v2-register-row ${captures.length ? "machine-v2-register-captured" : ""} ${selectedLive ? "machine-v2-register-selected" : ""}`} role="row" key={slot.slot}>
              {showPhysical && <code role="cell" title={`StackValue @0x${slot.address.toString(16)}`}>{slot.slot}</code>}
              <code role="cell">R{index}</code>
              <span role="cell" className="machine-v2-register-name">{local || "—"}</span>
              <span role="cell" className={`machine-v2-type machine-v2-type-${slot.tag}`}>{slot.tag}</span>
              <button
                role="cell"
                className="machine-v2-register-value"
                aria-pressed={selectedLive}
                disabled={!onInspectValue}
                title={pointer ? `Inspect object ${slot.value}` : `Inspect ${local || `R${index}`} in the stack`}
                onClick={() => onInspectValue?.(slot.slot)}
              >{displayValue(slot.value)}</button>
              {captures.length > 0 && <div className="machine-v2-captures">
                <span>captured by</span>
                {captures.map((capture) => <button
                  key={capture.address}
                  onClick={() => onInspectUpvalue?.(capture.address)}
                  title={`Open UpVal @0x${capture.address.toString(16)} points to slot ${capture.slot}`}
                >UpVal @0x{capture.address.toString(16).slice(-6)}</button>)}
              </div>}
            </div>;
          })}
        </div>
        {shown && <div className="machine-v2-frame-foot">
          <span>Lua top slot {shown.stackTopSlot ?? "—"}</span>
          <span>CI top slot {shown.stackCiTopSlot ?? "—"}</span>
          <span>capacity {shown.stackCapacity ?? "—"}</span>
          {selected.pc >= 0 && <span>PC {selected.pc}</span>}
        </div>}
      </>}
    </div>
  </section>;
}

function frameLookupName(frame: LuaCallInfo, protos: Map<number, LuaProto>, register: number) {
  if (!frame.isLua) return undefined;
  const proto = protos.get(frame.proto);
  return proto ? liveLocalName(proto, frame.pc, register) : undefined;
}

export type { LuaCallInfo };
