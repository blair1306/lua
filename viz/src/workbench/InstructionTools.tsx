import { useState, type RefObject } from "react";
import type { VirtualDisassemblyRow } from "./VirtualDisassembly";

export const columnNames = ["PC", "Line", "Word", "Opcode", "Operands", "Details"];
export const defaultColumns = [28, 28, 65, 94, 66, 120];
export const validColumns = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length === columnNames.length &&
  value.every((width) => Number.isInteger(width) && (width === 0 || (width >= 24 && width <= 480))) &&
  value.some(Boolean);

export type BreakpointRow = {
  key: string;
  label: string;
  enabled: boolean;
  reveal?: () => void;
  toggle: () => void;
  remove: () => void;
};

export function InstructionTools({ dialog, columns, update, row, points, removeAll, toggle, select }: {
  dialog: RefObject<HTMLDialogElement>;
  columns: number[];
  update: (widths: number[]) => void;
  row?: VirtualDisassemblyRow;
  points: BreakpointRow[];
  removeAll: () => void;
  toggle: () => void;
  select: (pc: number) => void;
}) {
  const [notice, setNotice] = useState("");
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setNotice("Copied");
    } catch { setNotice("Clipboard unavailable. Select the text to copy it manually."); }
  };
  const raw = row?.word.toString(16).padStart(8, "0") ?? "";
  const decoded = row ? `${row.decoded.name} ${row.decoded.fields.map((field) =>
    `${field.name}=${field.signed ?? field.value}`).join(" ")} ${row.annotation}` : "";
  return <dialog ref={dialog} className="instruction-tools" aria-label="Instruction tools" onClose={() => setNotice("")}>
    <button onClick={() => dialog.current?.close()}>Close</button>
    {row && <section>
      <h3>PC {row.pc} · line {row.line}</h3>
      <p><code>{raw} · {decoded}</code></p>
      <button onClick={() => void copy(String(row.pc))}>Copy PC</button>
      <button onClick={() => void copy(raw)}>Copy word</button>
      <button onClick={() => void copy(decoded)}>Copy decoded instruction</button>
      <button onClick={toggle}>Toggle instruction breakpoint</button>
      {row.branchTarget !== undefined && <button onClick={() => {
        dialog.current?.close(); select(row.branchTarget!);
      }}>Follow branch to PC {row.branchTarget}</button>}
      <div role="status">{notice}</div>
    </section>}
    <h3>Breakpoints ({points.length})</h3>
    {points.map((point) => <div key={point.key}>
      <label><input type="checkbox" checked={point.enabled} onChange={point.toggle} />{point.label}</label>
      {point.reveal ? <button onClick={() => { dialog.current?.close(); point.reveal?.(); }}>Reveal</button> : " · unresolved"}
      <button onClick={point.remove}>Remove</button>
    </div>)}
    <button disabled={!points.length} onClick={removeAll}>Remove all breakpoints</button>
    <h3>Bytecode columns</h3>
    {columns.map((width, i) => {
      const change = (value: number) => {
        const next = [...columns];
        next[i] = value;
        if (validColumns(next)) update(next);
      };
      return <div key={columnNames[i]}>
        <label><input type="checkbox" checked={!!width} onChange={() => change(width ? 0 : defaultColumns[i])} />{columnNames[i]}</label>
        <input aria-label={`${columnNames[i]} width`} type="range" min={24} max={480} disabled={!width}
          value={width || 24} onChange={(event) => change(event.target.valueAsNumber)} /> {width} px
      </div>;
    })}
    <button onClick={() => update(defaultColumns)}>Reset columns</button>
  </dialog>;
}
