import { useEffect, useRef } from "react";
import type { LuaProto } from "../worker/protocol";

export type BytecodeRow = {
  pc: number;
  word: number;
  line: number;
  decoded: { name: string; fields: Array<{ name: string; value: number; signed?: number }> };
  branchTarget?: number;
  annotation: string;
};

export function BytecodePane({
  rows,
  activePc,
  activeProto,
  allProtos,
  onSelectPc,
  onSelectProto,
  highlightedLine,
  stale,
}: {
  rows: BytecodeRow[];
  activePc: number;
  activeProto?: LuaProto;
  allProtos: LuaProto[];
  onSelectPc: (pc: number) => void;
  onSelectProto: (address: number) => void;
  highlightedLine?: number | null;
  stale?: boolean;
}) {
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [activePc, activeProto?.address]);
  return (
    <section className="bytecode-pane" aria-label="Current prototype bytecode">
      <div className="bytecode-head">
        <div>
          <span>BYTECODE</span>
          <strong>{activeProto?.name || "main chunk"}</strong>
        </div>
        {allProtos.length > 1 && <select aria-label="Select bytecode prototype" value={activeProto?.address ?? ""} onChange={(event) => onSelectProto(Number(event.target.value))}>
          {allProtos.map((item, index) => <option key={item.address} value={item.address}>{`${"· ".repeat(item.depth)}${item.name || `Proto ${index}`}`}</option>)}
        </select>}
        <span className={`bytecode-count ${stale ? "bytecode-stale" : ""}`}>{stale ? "stale · " : ""}{rows.length} inst</span>
      </div>
      <div className="bytecode-heading"><span>PC</span><span>LINE</span><span>WORD</span><span>INSTRUCTION</span></div>
      <div className="bytecode-list">
        {!rows.length && <div className="bytecode-empty">Compile a chunk to see its Proto instructions.</div>}
        {rows.map((row) => {
          const active = row.pc === activePc;
          return <button
            key={row.pc}
            ref={active ? activeRef : undefined}
            className={`bytecode-row ${active ? "bytecode-active" : ""} ${highlightedLine != null && row.line === highlightedLine ? "bytecode-source-hover" : ""}`}
            onClick={() => onSelectPc(row.pc)}
            title={row.annotation || `${row.decoded.name} at PC ${row.pc}`}
          >
            <span>{String(row.pc).padStart(3, "0")}</span>
            <span>{row.line || "—"}</span>
            <span>{row.word.toString(16).padStart(8, "0")}</span>
            <span>
              <strong>{row.decoded.name}</strong>{" "}
              {row.decoded.fields.filter((field) => field.name !== "Op").map((field) => field.signed ?? field.value).join(" ")}
              {row.branchTarget !== undefined && <em> → {row.branchTarget}</em>}
            </span>
          </button>;
        })}
      </div>
    </section>
  );
}
