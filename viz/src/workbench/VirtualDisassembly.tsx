import { memo, useEffect, useMemo, useRef, useState } from "react";

export type VirtualDisassemblyRow = {
  pc: number;
  line: number;
  word: number;
  decoded: {
    name: string;
    fields: Array<{ name: string; value: number; signed?: number }>;
  };
  branchTarget?: number;
  annotation: string;
};

const ROW_HEIGHT = 23;
const OVERSCAN = 5;

const InstructionCells = memo(function InstructionCells({ row }: { row: VirtualDisassemblyRow }) {
  return <>
    <span className="disasm-pc">{String(row.pc).padStart(3, "0")}</span>
    <span className="disasm-line">{row.line || "—"}</span>
    <span className="disasm-raw-hex">{row.word.toString(16).padStart(8, "0")}</span>
    <span className="disasm-opcode">{row.decoded.name}</span>
    <span className="disasm-operands">
      {row.decoded.fields.filter((field) => field.name !== "Op").map((field) => field.signed ?? field.value).join(" ")}
    </span>
    <span className="disasm-annotation semantic-annotation">
      {row.branchTarget !== undefined ? <em className="branch-target">→ PC {row.branchTarget}</em> : null}
      {row.annotation ? <em className="instruction-annotation">{row.annotation.replace(/^;\s*/, "")}</em> : null}
      {row.branchTarget === undefined && !row.annotation ? <em className="annotation-empty">—</em> : null}
    </span>
  </>;
});

/**
 * Windowing wrapper for the full workbench disassembly grid. Only rows near
 * the scroll viewport (plus overscan) are mounted; the spacer maintains the
 * complete code height and jump arcs are drawn for the visible source rows.
 */
export function VirtualDisassembly({
  rows,
  activePc,
  livePc,
  protoAddress,
  breakpoints,
  hoveredLine,
  onSelectRow,
  onToggleBreakpoint,
}: {
  rows: VirtualDisassemblyRow[];
  activePc: number;
  /** Execution cursor when it differs from the viewed/selected instruction. */
  livePc?: number;
  protoAddress?: number;
  breakpoints: string[];
  hoveredLine?: number | null;
  onSelectRow: (pc: number) => void;
  onToggleBreakpoint: (pc: number) => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(280);
  const viewportHeightRef = useRef(280);
  const rafRef = useRef(0);
  const scrollPosition = useRef(0);
  const indexByPc = useMemo(() => new Map(rows.map((row, index) => [row.pc, index])), [rows]);

  useEffect(() => {
    const element = scrollerRef.current;
    if (!element) return;
    const measure = () => {
      scrollPosition.current = element.scrollTop;
      setScrollTop(scrollPosition.current);
      viewportHeightRef.current = Math.max(ROW_HEIGHT, element.clientHeight || 280);
      setViewportHeight(viewportHeightRef.current);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = scrollerRef.current;
    if (!element) return;
    const index = indexByPc.get(activePc);
    if (index === undefined) return;
    // Reading scrollTop/clientHeight after each React commit forces layout.
    // Use the scroll event and ResizeObserver measurements for visible rows.
    const current = scrollPosition.current;
    const top = index * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT;
    const next = Math.max(bottom - viewportHeightRef.current, Math.min(current, top));
    if (next === current) return;
    element.scrollTop = next;
    scrollPosition.current = next;
    setScrollTop(next);
  }, [activePc, protoAddress, indexByPc]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  const firstIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const lastIndex = Math.min(rows.length - 1, Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN);
  const visible = useMemo(() => rows.slice(firstIndex, lastIndex + 1).map((row, offset) => ({
    row,
    index: firstIndex + offset,
  })), [rows, firstIndex, lastIndex]);
  const breakpointSet = useMemo(() => new Set(breakpoints), [breakpoints]);

  const onScroll = () => {
    const element = scrollerRef.current;
    if (!element) return;
    scrollPosition.current = element.scrollTop;
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      setScrollTop(scrollPosition.current);
    });
  };

  return <div className="disassembly-flow" ref={scrollerRef} onScroll={onScroll} aria-label="Virtualized disassembly grid"
    onKeyDown={(event) => {
      const pc = Number((event.target as HTMLElement).closest<HTMLElement>("[data-pc]")?.dataset.pc);
      const index = indexByPc.get(pc);
      if (index === undefined) return;
      if (event.key === "F9") { event.preventDefault(); onToggleBreakpoint(pc); return; }
      const target = event.key === "ArrowUp" ? index - 1 : event.key === "ArrowDown" ? index + 1 :
        event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : undefined;
      if (target === undefined || !rows[target]) return;
      event.preventDefault();
      onSelectRow(rows[target].pc);
      requestAnimationFrame(() => scrollerRef.current?.querySelector<HTMLElement>(`[data-row-index="${target}"] .disassembly-select`)?.focus());
    }}>
    <div className="disassembly-spacer" style={{ height: rows.length * ROW_HEIGHT }}>
      <svg className="jump-arcs" aria-label="Control-flow jump arcs"
        viewBox={`0 0 28 ${Math.max(1, rows.length * ROW_HEIGHT)}`} preserveAspectRatio="none">
        <defs><marker id="jump-arrow" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0,0 L5,2.5 L0,5" fill="none" stroke="currentColor" /></marker></defs>
        {visible.map(({ row, index }) => {
          if (row.branchTarget === undefined) return null;
          const targetIndex = indexByPc.get(row.branchTarget);
          if (targetIndex === undefined) return null;
          const y1 = index * ROW_HEIGHT + ROW_HEIGHT / 2;
          const y2 = targetIndex * ROW_HEIGHT + ROW_HEIGHT / 2;
          const bend = Math.max(8, Math.min(26, Math.abs(y2 - y1) / 3));
          const direction = y2 >= y1 ? 1 : -1;
          return <path key={`${row.pc}-${row.branchTarget}`}
            className={`jump-arc ${row.pc === activePc ? "jump-arc-active" : ""}`}
            d={`M 2 ${y1} C ${2 + bend} ${y1}, ${2 + bend} ${y2}, 2 ${y2}`}
            markerEnd="url(#jump-arrow)"
            aria-label={`Jump from PC ${row.pc} to PC ${row.branchTarget}`}
            data-direction={direction}
          />;
        })}
      </svg>
      {visible.map(({ row, index }) => {
        const bpKey = `${protoAddress}:${row.pc}`;
        const hasBreakpoint = breakpointSet.has(bpKey);
        return <div key={row.pc}
          className={`disassembly-row disassembly-virtual-row ${row.pc === activePc ? "active-instruction" : ""} ${livePc !== undefined && row.pc === livePc ? "live-instruction" : ""} ${hoveredLine !== null && hoveredLine !== undefined && row.line === hoveredLine ? "disassembly-source-hover" : ""}`}
          data-pc={row.pc}
          data-live={livePc !== undefined && row.pc === livePc ? "true" : undefined}
          data-row-index={index}
          style={{ transform: `translateY(${index * ROW_HEIGHT}px)` }}>
          <button className={`breakpoint-cell ${hasBreakpoint ? "breakpoint-on" : ""}`} title={`Toggle breakpoint at PC ${row.pc}`}
            aria-label={`Toggle breakpoint at PC ${row.pc}`} aria-pressed={hasBreakpoint} tabIndex={-1}
            onClick={(event) => { event.stopPropagation(); onToggleBreakpoint(row.pc); }}>{hasBreakpoint ? "●" : "·"}</button>
          <button className="disassembly-select" aria-current={row.pc === livePc ? "step" : undefined}
            tabIndex={index === Math.max(firstIndex, Math.min(lastIndex, indexByPc.get(activePc) ?? firstIndex)) ? 0 : -1}
            title={`PC ${row.pc} · ${row.decoded.name} · ${row.annotation} · F9 breakpoint`}
            onClick={(event) => onSelectRow((event.target as HTMLElement).closest(".branch-target") ? row.branchTarget ?? row.pc : row.pc)}>
            <InstructionCells row={row} />
          </button>
        </div>;
      })}
    </div>
  </div>;
}
