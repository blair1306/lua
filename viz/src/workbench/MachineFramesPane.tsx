import { useEffect, useMemo, useState } from "react";
import "../machine-v2-frames.css";
import type { LuaCallInfo, LuaProto, LuaSnapshot, LuaThreadInfo, LuaTransition } from "../worker/protocol";
import { formatAddress } from "../engine/machineModel";
import { addressButtonTitle, parseLuaAddress } from "../engine/referenceTargets";
import { liveLocalName } from "./locals";
import type { PinWatchRequest } from "./OperationPane";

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
  onPinWatch,
  onInspectAddress,
  selectedRegister,
  highlightedObjectAddress,
  threads,
  inspectedThread,
  onSelectThread,
  selectedFrame,
  onFrame,
  defaultShowPhysical = false,
  closureCaptures = [],
  transitions = [],
  registerEvidence,
}: {
  snapshot?: LuaSnapshot;
  protos: LuaProto[];
  onInspectValue?: (slot: number) => void;
  onInspectUpvalue?: (address: number) => void;
  onPinWatch?: (request: PinWatchRequest) => void;
  /** Inspect any rendered Lua address (stack slots, captures, pointer values) by numeric address. */
  onInspectAddress?: (address: number) => void;
  selectedRegister?: number;
  /** Object address selected in another pane; matching pointer-valued registers are highlighted. */
  highlightedObjectAddress?: number;
  threads?: LuaThreadInfo[];
  inspectedThread?: { address: number; snapshot: LuaSnapshot };
  onSelectThread?: (address?: number) => void;
  selectedFrame?: LuaCallInfo;
  onFrame?: (frame?: LuaCallInfo) => void;
  defaultShowPhysical?: boolean;
  /** Explicit closure→UpVal evidence; absent evidence is never inferred from stack slots. */
  closureCaptures?: Array<{ closureAddress: number; upvalueAddresses: number[] }>;
  transitions?: Array<{ step: number; fromStep: number; toStep: number; opcode: string | null; changes: Array<{ kind: string; subject: string | number; label: string }> }>;
  registerEvidence?: LuaTransition;
}) {
  const byAddress = useMemo(() => new Map(protos.map((proto) => [proto.address, proto])), [protos]);
  const inspecting = Boolean(inspectedThread);
  const shown = inspectedThread?.snapshot ?? snapshot;
  const frames = useMemo(() => [...(shown?.callInfos ?? [])].reverse(), [shown?.callInfos]);
  const current = frames.find((frame) => frame.current) ?? frames[0];
  const [localFrame, setLocalFrame] = useState<LuaCallInfo>();
  const frameTarget = onFrame ? selectedFrame : localFrame;
  const selectFrame = onFrame ?? setLocalFrame;
  const matchingFrame = frames.find((frame) => frame.address === frameTarget?.address &&
    frame.baseSlot === frameTarget.baseSlot && frame.proto === frameTarget.proto &&
    (!frameTarget.activation || frameTarget.activation === frame.activation));
  const [frameSelectionUnavailable, setFrameSelectionUnavailable] = useState(false);
  const [showPhysical, setShowPhysical] = useState(() => {
    try {
      const stored = window.localStorage.getItem("lua-lab-physical-registers");
      return stored === null ? defaultShowPhysical : stored === "true";
    } catch {
      return defaultShowPhysical;
    }
  });

  useEffect(() => {
    if (frameTarget && !matchingFrame && shown) {
      setFrameSelectionUnavailable(true);
      selectFrame(undefined);
    }
  }, [frameTarget, matchingFrame, shown]);
  useEffect(() => {
    try { window.localStorage.setItem("lua-lab-physical-registers", String(showPhysical)); } catch { /* Optional preference. */ }
  }, [showPhysical]);

  const selected = matchingFrame ?? current;
  const registers = shown && selected
    ? shown.stack.filter((slot) => slot.slot >= selected.baseSlot && slot.slot < selected.topSlot)
    : [];
  const evidence = !inspecting && selected && selected.address === current?.address
    && registerEvidence?.frameAddress === selected.address
    && registerEvidence.toStep === shown?.step ? registerEvidence : undefined;
  const capturedOperands = new Set(evidence?.operands.map((operand) => operand.register));
  const observedWrites = new Set(evidence?.changes
    .filter((change) => change.kind === "register" && change.frameAddress === selected?.address && change.after)
    .map((change) => change.register));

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
    {frameSelectionUnavailable
      ? <p className="machine-v2-history-status" role="status">The selected frame activation is no longer available.</p>
      : null}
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
            onClick={() => { setFrameSelectionUnavailable(false); selectFrame(frame); }}
            title={`CallInfo ${formatAddress(frame.address)} · base slot ${frame.baseSlot}`}
          >
            <span className="machine-v2-frame-marker" aria-hidden="true">{liveFrame ? "▸" : " "}</span>
            <span className="machine-v2-frame-name">{frameName(frame, byAddress)}</span>
            {frame.activation && <small title={`Activation ${frame.activation}`}>{frame.activation}</small>}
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
        {evidence && <div className="machine-register-evidence-key" aria-label="Register highlight legend">
          <span data-access="operand">Captured operand</span><span data-access="write">Recorded write</span>
        </div>}
        <div className="machine-v2-register-table" role="table" aria-label="Current frame registers"
          data-physical={showPhysical ? "true" : undefined} data-watches={onPinWatch ? "true" : undefined}>
          <div className="machine-v2-register-row machine-v2-register-heading" role="row">
            {showPhysical && <span role="columnheader">Slot</span>}
            <span role="columnheader">Register</span>
            <span role="columnheader">Name</span>
            {onPinWatch && <span role="columnheader">Pin</span>}
            <span role="columnheader">Type</span>
            <span role="columnheader">Value</span>
          </div>
          {!registers.length && <p className="machine-v2-empty">This frame has no live register window in the snapshot.</p>}
          {registers.map((slot, index) => {
            const local = frameLookupName(selected, byAddress, slot.slot - selected.baseSlot);
            const captures = shown?.openUpvalues.filter((upvalue) => upvalue.slot === slot.slot) ?? [];
            const pointerAddress = typeof slot.value === "string" ? parseLuaAddress(slot.value) : undefined;
            const valueAction = onInspectValue
              ? () => onInspectValue(slot.slot)
              : pointerAddress !== undefined && onInspectAddress
                ? () => onInspectAddress(pointerAddress)
                : undefined;
            const slotTitle = addressButtonTitle(slot.address, `stack slot ${slot.slot}`);
            const selectedLive = !inspecting && selectedRegister === index;
            const objectHighlighted = pointerAddress !== undefined && pointerAddress === highlightedObjectAddress;
            const operand = capturedOperands.has(index);
            const write = observedWrites.has(index);
            const access = operand && write ? "operand-write" : write ? "write" : operand ? "operand" : undefined;
            const annotations = [operand && "captured operand", write && "recorded write", objectHighlighted && "references selected object"].filter(Boolean);
            return <div className={`machine-v2-register-row ${captures.length ? "machine-v2-register-captured" : ""} ${selectedLive ? "machine-v2-register-selected" : ""} ${objectHighlighted ? "machine-v2-register-object-highlighted" : ""}`}
              role="row" key={slot.slot} data-observed-access={access}
              aria-label={annotations.length ? `Register R${index}, ${annotations.join(", ")}` : undefined}>
              {showPhysical && <code role="cell" className="machine-v2-slot-cell" title={`StackValue ${formatAddress(slot.address)}`}>
                <span className="machine-v2-slot-index">{slot.slot}</span>
                {onInspectAddress
                  ? <button
                    type="button"
                    className="machine-v2-link machine-v2-address-link machine-v2-slot-address"
                    onClick={() => onInspectAddress(slot.address)}
                    title={slotTitle}
                    aria-label={slotTitle}
                  >{formatAddress(slot.address)}</button>
                  : <span className="machine-v2-slot-address">{formatAddress(slot.address)}</span>}
              </code>}
              <code role="cell">R{index}</code>
              <span role="cell" className="machine-v2-register-name">{local || "—"}</span>
              {onPinWatch && <span role="cell">
                <button
                  type="button"
                  className="machine-v2-button machine-v2-pin-watch"
                  title={`Pin ${local ? `local ${local}` : `register R${index}`} from frame ${formatAddress(selected.address)}`}
                  aria-label={`Pin ${local ? `local ${local}` : `register R${index}`} from frame ${formatAddress(selected.address)}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    const scope = { frameAddress: selected.address, activation: selected.activation ?? frameName(selected, byAddress), proto: selected.proto };
                    const request: PinWatchRequest = local
                      ? { kind: "local", local, ...scope }
                      : { kind: "register", register: index, ...scope };
                    onPinWatch(request);
                  }}
                >Pin</button>
              </span>}
              <span role="cell" className={`machine-v2-type machine-v2-type-${slot.tag}`}>{slot.tag}</span>
              <button
                type="button"
                role="cell"
                className="machine-v2-register-value"
                aria-pressed={selectedLive}
                disabled={!valueAction}
                title={pointerAddress !== undefined
                  ? `${addressButtonTitle(pointerAddress, `object in ${local || `R${index}`}`)} · select register`
                  : `Inspect ${local || `R${index}`} in the stack`}
                onClick={valueAction}
              >{displayValue(slot.value)}</button>
              {captures.length > 0 && <div className="machine-v2-captures">
                <span>captured by</span>
                {captures.map((capture) => {
                  const captureTitle = addressButtonTitle(capture.address, `UpVal pointing to slot ${capture.slot}`);
                  const captureAction = onInspectUpvalue
                    ? () => onInspectUpvalue(capture.address)
                    : onInspectAddress
                      ? () => onInspectAddress(capture.address)
                      : undefined;
                  const label = `UpVal @0x${capture.address.toString(16).slice(-6)}`;
                  return captureAction
                    ? <button
                      type="button"
                      key={capture.address}
                      className="machine-v2-link machine-v2-address-link"
                      onClick={captureAction}
                      title={captureTitle}
                      aria-label={captureTitle}
                    >{label}</button>
                    : <span key={capture.address} className="machine-v2-capture-address" title={captureTitle}>{label}</span>;
                })}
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
        {shown && <section className="machine-v2-upvalue-summary" aria-label="Upvalue captures and lifecycle">
          <strong>Upvalues</strong>
          {(() => {
            const observed = new Map<number, (typeof shown.openUpvalues)[number] | undefined>(
              shown.openUpvalues.map((upvalue) => [upvalue.address, upvalue]),
            );
            for (const transition of transitions) for (const change of transition.changes) {
              if (change.kind === "upvalue") {
                const address = typeof change.subject === "number" ? change.subject : Number(change.subject);
                if (Number.isFinite(address) && !observed.has(address)) observed.set(address, undefined);
              }
            }
            return observed.size === 0
              ? <span>No upvalues observed in the current snapshot or supplied history.</span>
              : [...observed.entries()].map(([address, upvalue]) => {
              const owners = closureCaptures.filter((closure) => closure.upvalueAddresses.includes(address));
              const history = transitions.filter((transition) =>
                transition.changes.some((change) => change.kind === "upvalue" && String(change.subject) === String(address)));
              const closedObserved = !upvalue && history.some((item) => item.opcode === "CLOSE");
              const inspectTitle = addressButtonTitle(address, "shared upvalue cell");
              const inspectCell = onInspectUpvalue
                ? () => onInspectUpvalue(address)
                : onInspectAddress
                  ? () => onInspectAddress(address)
                  : undefined;
              return <div key={address} className="machine-v2-upvalue-cell">
                {inspectCell
                  ? <button type="button" className="machine-v2-link machine-v2-address-link"
                    title={inspectTitle}
                    aria-label={inspectTitle}
                    onClick={inspectCell}
                  >UpVal cell {formatAddress(address)}</button>
                  : <span className="machine-v2-capture-address" title={inspectTitle}>UpVal cell {formatAddress(address)}</span>}
                <span>{upvalue
                  ? `open · stack slot ${upvalue.slot} (${formatAddress(upvalue.stackAddress)})`
                  : closedObserved ? "close instruction observed; no longer listed among open cells"
                    : "historical upvalue change observed; lifecycle state unavailable"}</span>
                {owners.length > 0
                  ? <span>shared by {owners.map((owner) => formatAddress(owner.closureAddress)).join(", ")}</span>
                  : <span>closure owners unavailable; sharing not established</span>}
                {history.length
                  ? <span>history: {history.map((item) => `${item.opcode === "CLOSE" ? "CLOSE instruction observed" : item.opcode ?? "upvalue transition"} ${item.fromStep}→${item.toStep}` ).join("; ")}</span>
                  : <span>close transition unavailable in supplied history</span>}
              </div>;
            });
          })()}
        </section>}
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
