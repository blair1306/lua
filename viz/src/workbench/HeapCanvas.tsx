import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import type { AbiLayout, LuaBlock, LuaGcObject, LuaTrace } from "../worker/protocol";
import { allocationKind } from "./kinds";

type Props = {
  blocks: LuaBlock[];
  palette: "type" | "gc";
  abi?: AbiLayout;
  gcObjects: Map<number, LuaGcObject>;
  selected?: LuaBlock;
  activeTrace?: LuaTrace;
  currentStep: number;
  onSelect: (block: LuaBlock) => void;
};

const TYPE_FILL: Record<string, string> = {
  string: "#DCE8F5",
  table: "#F6E6CC",
  proto: "#E3DDF2",
  function: "#D7ECE2",
  upvalue: "#F5DCE8",
  thread: "#E2E8CE",
  global_State: "#E2E8CE",
  userdata: "#E5E5E0",
  auxiliary: "#EEECE5",
};

const TYPE_BORDER: Record<string, string> = {
  string: "#9DB7D0",
  table: "#C7B292",
  proto: "#AEA1CC",
  function: "#9FC1B2",
  upvalue: "#C7A1B6",
  thread: "#A7B397",
  global_State: "#A7B397",
  userdata: "#B6B6AF",
  auxiliary: "#C7C6BD",
};

function gcFill(object: LuaGcObject | undefined) {
  if (!object) return { fill: "#E8E8E4", stroke: "#C8C8C1", dashed: true, ink: "#575753" };
  if (object.color === "black") return { fill: "#27272A", stroke: "#27272A", dashed: false, ink: "#FFFFFF" };
  if (object.color === "gray") return { fill: "#C4C7CC", stroke: "#374151", dashed: false, ink: "#181816" };
  if (object.whiteCycle === "other") return { fill: "#F6F6F3", stroke: "#8E8E8A", dashed: true, ink: "#575753" };
  return { fill: "#FFFFFF", stroke: "#8E8E8A", dashed: false, ink: "#181816" };
}

function tileColor(block: LuaBlock, palette: "type" | "gc", abi: AbiLayout | undefined, gcObjects: Map<number, LuaGcObject>) {
  if (palette === "gc") return gcFill(gcObjects.get(block.address));
  const [kind] = allocationKind(block.tag, block.size, abi);
  return {
    fill: TYPE_FILL[kind] ?? TYPE_FILL.auxiliary,
    stroke: TYPE_BORDER[kind] ?? TYPE_BORDER.auxiliary,
    dashed: false,
    ink: "#181816",
  };
}

/**
 * Canvas heap tile map. Layout is deterministic in address order; geometry is
 * cached for pointer hit testing and exposed through a select for keyboard use.
 */
export function HeapCanvas({
  blocks,
  palette,
  abi,
  gcObjects,
  selected,
  activeTrace,
  currentStep,
  onSelect,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [hovered, setHovered] = useState<LuaBlock>();
  const tileBoxes = useRef<Array<{ block: LuaBlock; x: number; y: number; width: number; height: number }>>([]);
  const ordered = useMemo(
    () => blocks.slice().sort((left, right) => left.born - right.born || left.address - right.address),
    [blocks],
  );
  const diffAddresses = useMemo(() => {
    const result: number[] = [];
    for (const diff of activeTrace?.diffs ?? []) {
      for (let offset = 0; offset < diff.length; offset++) result.push(diff.address + offset);
    }
    return result;
  }, [activeTrace]);

  useLayoutEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const measure = () => setWidth(Math.max(120, Math.floor(element.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const gap = 3;
    const tileHeight = 16;
    const boxes: typeof tileBoxes.current = [];
    let x = 0;
    let y = 0;
    for (const block of ordered) {
      const ideal = Math.max(12, Math.min(58, 13 + Math.floor(Math.log2(Math.max(1, block.size))) * 2));
      const tileWidth = Math.min(width, ideal);
      if (x > 0 && x + tileWidth > width) {
        x = 0;
        y += tileHeight + gap;
      }
      boxes.push({ block, x, y, width: tileWidth - gap, height: tileHeight });
      x += tileWidth;
    }
    const height = Math.max(64, y + tileHeight + 6);
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    tileBoxes.current = boxes;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    context.font = "8px ui-monospace, monospace";
    context.textBaseline = "middle";
    for (const box of boxes) {
      const { block } = box;
      const freed = block.freed !== 0;
      const color = freed
        ? { fill: "#F1F3F4", stroke: "#A9A9A3", dashed: true, ink: "#7F1D1D" }
        : tileColor(block, palette, abi, gcObjects);
      const allocated = block.born === currentStep;
      const freedNow = block.freed === currentStep;
      const wrote = diffAddresses.some((address) => address >= block.address && address < block.address + block.size);
      const read = !wrote && activeTrace !== undefined &&
        (activeTrace.subject === block.address || activeTrace.aux === block.address);
      context.save();
      context.beginPath();
      context.rect(box.x + 0.5, box.y + 0.5, Math.max(1, box.width - 1), box.height - 1);
      context.fillStyle = wrote ? "#FCE8E6" : allocated ? "#E6F4EA" : freedNow ? "#F1F3F4" : read ? "#E8F0FE" : color.fill;
      context.fill();
      context.lineWidth = box.block.address === selected?.address ? 2 : 1;
      context.strokeStyle = box.block.address === selected?.address ? "#1D4ED8" : color.stroke;
      context.setLineDash(color.dashed ? [3, 2] : []);
      context.stroke();
      context.setLineDash([]);
      if (box.width >= 24) {
        context.fillStyle = color.ink;
        context.fillText(box.block.address.toString(16).slice(-4), box.x + 3, box.y + box.height / 2 + 0.5);
      }
      if (freed) {
        context.strokeStyle = "#7F1D1D";
        context.beginPath();
        context.moveTo(box.x + 1, box.y + box.height - 2);
        context.lineTo(box.x + box.width - 1, box.y + 2);
        context.stroke();
      }
      context.restore();
    }
  }, [ordered, width, palette, abi, gcObjects, selected?.address, activeTrace, currentStep, diffAddresses]);

  const blockAt = (event: ReactMouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    return tileBoxes.current.find((box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height);
  };
  const selectByKeyboard = (offset: number) => {
    if (!ordered.length) return;
    const current = selected ? ordered.findIndex((block) => block.address === selected.address && block.born === selected.born) : -1;
    const next = ordered[Math.min(ordered.length - 1, Math.max(0, (current < 0 ? 0 : current) + offset))];
    if (next) onSelect(next);
  };
  const labelFor = (block: LuaBlock) => {
    const [kind] = allocationKind(block.tag, block.size, abi);
    const gc = gcObjects.get(block.address);
    return `0x${block.address.toString(16).padStart(8, "0")} · ${block.size} B · ${kind}${gc ? ` · ${gc.color}/${gc.age}` : ""}${block.freed ? ` · freed at step ${block.freed}` : " · live"}`;
  };
  return <div className="heap-canvas-wrap" ref={wrapRef}>
    <canvas
      ref={canvasRef}
      className="heap-canvas"
      aria-label="Heap allocation map"
      role="img"
      tabIndex={0}
      aria-describedby="heap-canvas-selection"
      onMouseMove={(event) => setHovered(blockAt(event)?.block)}
      onMouseLeave={() => setHovered(undefined)}
      onClick={(event) => {
        const hit = blockAt(event)?.block;
        if (hit) onSelect(hit);
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" || event.key === "ArrowDown") { event.preventDefault(); selectByKeyboard(1); }
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); selectByKeyboard(-1); }
        else if (event.key === "Enter" && selected) { event.preventDefault(); onSelect(selected); }
      }}
    />
    <select
      className="heap-access-select"
      aria-label="Select heap allocation"
      value={selected ? `${selected.address}-${selected.born}` : ""}
      onChange={(event) => {
        const block = ordered.find((item) => `${item.address}-${item.born}` === event.target.value);
        if (block) onSelect(block);
      }}
    >
      <option value="">Choose an allocation…</option>
      {ordered.map((block) => <option key={`${block.address}-${block.born}`} value={`${block.address}-${block.born}`}>{labelFor(block)}</option>)}
    </select>
    <div id="heap-canvas-selection" className="heap-canvas-status" role="status">
      {hovered ? labelFor(hovered) : selected ? labelFor(selected) : `${ordered.length} allocations in address order · arrow keys change selection`}
    </div>
    <div className="heap-legend" aria-label="Heap state legend">
      <span><i className="heap-key heap-key-alloc" />allocated this step</span>
      <span><i className="heap-key heap-key-write" />written this step</span>
      <span><i className="heap-key heap-key-read" />read / subject</span>
      <span><i className="heap-key heap-key-free" />freed</span>
      <span><i className="heap-key heap-key-selected" />selected</span>
    </div>
  </div>;
}
