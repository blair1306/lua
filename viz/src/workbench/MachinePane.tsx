import type { DecodedInstruction } from "../engine/opcodes";
import type { InstructionExplanation } from "../engine/opcodeGuide";
import { registerAccess } from "../engine/registerAccess";
import type { LuaProto, LuaSnapshot, LuaTrace } from "../worker/protocol";
import { liveLocalName } from "./locals";

function formatValue(value: string | number | boolean) {
  return typeof value === "string" ? value : String(value);
}

export function MachinePane({
  snapshot,
  activeProto,
  activePc,
  decoded,
  explanation,
  activeTrace,
  opcodeLine,
  allProtos,
  hoveredRegister,
  onHoverRegister,
  onInspectSlot,
  onOpenImplementation,
}: {
  snapshot?: LuaSnapshot;
  activeProto?: LuaProto;
  activePc: number;
  decoded?: DecodedInstruction;
  explanation?: InstructionExplanation;
  activeTrace?: LuaTrace;
  opcodeLine?: number;
  allProtos: LuaProto[];
  hoveredRegister?: number;
  onHoverRegister: (register: number | undefined) => void;
  onInspectSlot: (slot: { slot: number; address: number }) => void;
  onOpenImplementation: () => void;
}) {
  const access = decoded ? registerAccess(decoded) : { reads: [], writes: [] };
  const currentFrame = snapshot?.callInfos.find((frame) => frame.current);
  const luaFrame = currentFrame ?? [...(snapshot?.callInfos ?? [])].reverse().find((frame) => frame.isLua);
  const frameProto = luaFrame ? allProtos.find((item) => item.address === luaFrame.proto) : activeProto;
  const registers = luaFrame && snapshot
    ? snapshot.stack
      .filter((slot) => slot.slot >= luaFrame.baseSlot && slot.slot < luaFrame.topSlot)
      .map((slot) => ({
        ...slot,
        register: slot.slot - luaFrame.baseSlot,
        local: frameProto ? liveLocalName(frameProto, luaFrame.pc, slot.slot - luaFrame.baseSlot) : undefined,
      }))
    : [];
  const frames = [...(snapshot?.callInfos ?? [])].reverse();
  return (
    <section className="pane machine-pane">
      <div className="pane-header">
        <div><strong>Machine State</strong><span>PC · REGISTERS · CALL STACK</span></div>
        <span className={`run-state ${snapshot?.status === 2 ? "run-error" : snapshot?.status === 1 ? "run-paused" : snapshot ? "run-done" : ""}`}>
          {!snapshot ? "no run" : snapshot.status === 2 ? "error" : snapshot.status === 1 ? "paused" : "complete"}
        </span>
      </div>
      <div className="machine-scroll">
        <section className="machine-current">
          <div className="machine-section-head"><span>INSTRUCTION</span><strong>PC {String(Math.max(0, activePc)).padStart(3, "0")}</strong><span>{activeProto?.name || "main chunk"}</span></div>
          {decoded && explanation ? <>
            <div className="instruction-title">
              <code>{decoded.name}</code>
              <span>line {activeProto?.instructions.find((item) => item.pc === activePc)?.line ?? "—"}</span>
              <span>0x{decoded.word.toString(16).padStart(8, "0")}</span>
            </div>
            <div className="instruction-expression">{explanation.expression}</div>
            <p className="instruction-summary">{explanation.summary}</p>
            <div className="register-flow">
              <span className="flow-read">reads {access.reads.length ? access.reads.map((register) => `R${register}`).join(" ") : "none"}{access.variableReads?.length ? ` + ${access.variableReads.map((range) => range.label).join(", ")}` : ""}</span>
              <span className="flow-write">writes {access.writes.length ? access.writes.map((register) => `R${register}${access.conditionalWrites?.includes(register) ? "?" : ""}`).join(" ") : "none"}{access.variableWrites?.length ? ` + ${access.variableWrites.map((range) => range.label).join(", ")}` : ""}</span>
            </div>
            {access.notes?.length ? <div className="register-access-notes">
              {access.notes.map((note) => <span key={note}>{note}</span>)}
            </div> : null}
            <div className="implementation-link">
              <span>C implementation</span>
              <button onClick={onOpenImplementation} title="Open this opcode case in lvm.c">
                lvm.c:{opcodeLine ?? "?"} · {explanation.cSymbol}
              </button>
            </div>
          </> : <div className="machine-empty">Select an instruction or step the VM to inspect it.</div>}
        </section>

        <section className="machine-registers">
          <div className="machine-section-head"><span>REGISTERS</span><strong>{frameProto?.name || "main chunk"}</strong><span>{registers.length} live</span></div>
          {registers.length ? <div className="register-table">
            {registers.map((slot) => {
              const read = access.reads.includes(slot.register);
              const write = access.writes.includes(slot.register);
              const pointer = typeof slot.value === "string" && slot.value.startsWith("@0x");
              return <button
                className={`register-row ${read ? "register-read" : ""} ${write ? "register-write" : ""} ${hoveredRegister === slot.register ? "register-hover" : ""}`}
                key={slot.slot}
                onMouseEnter={() => onHoverRegister(slot.register)}
                onMouseLeave={() => onHoverRegister(undefined)}
                onClick={() => onInspectSlot(slot)}
                title={`Stack slot ${slot.slot} · 0x${slot.address.toString(16)}`}
              >
                <span className="register-name">R{slot.register}</span>
                <span className="register-local">{slot.local || ""}</span>
                <span className={`register-tag tag-${slot.tag}`}>{slot.tag}</span>
                <span className="register-value">{formatValue(slot.value)}</span>
                {pointer && <span className="register-pointer">↗</span>}
              </button>;
            })}
          </div> : <div className="machine-empty">No active Lua frame registers. Run the chunk to populate the stack.</div>}
          {snapshot && <div className="machine-footnote">
            {snapshot.openUpvalues.length} open UpValues · {snapshot.tbc.filter((entry) => !entry.dummy).length} to-be-closed · {snapshot.frames} frames
          </div>}
        </section>

        <section className="machine-frames">
          <div className="machine-section-head"><span>CALL STACK</span><strong>CallInfo chain</strong><span>{frames.length}</span></div>
          {frames.length ? <div className="frame-list">
            {frames.map((frame, index) => {
              const proto = allProtos.find((item) => item.address === frame.proto);
              return <div className={`frame-row ${frame.current ? "frame-current" : ""}`} key={`${frame.address}-${index}`}>
                <span className="frame-depth">{index === 0 ? "▶" : " "}</span>
                <strong>{frame.isLua ? proto?.name || "main chunk" : "C function"}</strong>
                <span>{frame.isLua ? `PC ${frame.pc}` : "native"}</span>
                <span>base {frame.baseSlot}</span>
                <code>0x{frame.address.toString(16).slice(-6)}</code>
              </div>;
            })}
          </div> : <div className="machine-empty">No CallInfo frames yet.</div>}
        </section>

        {activeTrace && <section className="machine-hook">
          <div className="machine-section-head"><span>LAST C HOOK</span><strong>{activeTrace.category}.{activeTrace.name}</strong><button onClick={onOpenImplementation}>source</button></div>
          <div className="machine-hook-body">
            <code>{activeTrace.file}:{activeTrace.line}</code>
            <span>hook {activeTrace.hook} · step {activeTrace.step}</span>
            <span>arg0 {activeTrace.arg0} · arg1 {activeTrace.arg1}</span>
          </div>
        </section>}
      </div>
    </section>
  );
}
