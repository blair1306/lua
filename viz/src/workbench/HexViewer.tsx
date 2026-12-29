import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";

export const HEX_PAGE_SIZE = 4096;
const ROW_BYTES = 16;
const ROW_HEIGHT = 16;
const OVERSCAN_ROWS = 8;

type ByteDiff = { old: number; new: number; sinceHook: number };

export type HexViewerProps = {
  memoryTarget?: { address: number; label: string; size: number };
  memorySize: number;
  focusAddress: number;
  selectedAddress?: number;
  onSelectAddress: (address: number) => void;
  rangeAnchor?: number;
  onRangeAnchor?: (anchor?: number) => void;
  onContainingAllocation?: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  scrollPositionRef: MutableRefObject<number>;
  pagesVersion: number;
  getPage: (pageStart: number) => Uint8Array | undefined;
  requestPage: (pageStart: number) => void;
  diffBytesByAddress: Map<number, ByteDiff>;
  fieldRange?: { start: number; end: number; label: string };
  stepKey: string;
  pointerWidth?: number;
};

type Cell = {
  address: number;
  state: "loaded" | "pending" | "out";
  byte?: number;
};

type Row = { index: number; address: number; cells: Cell[] };

export function parseMemoryAddress(input: string, memorySize: number, currentAddress = 0): number | null {
  const value = input.trim();
  const relative = /^[+-](?:0x[0-9a-f]+|\d+)$/i.test(value);
  const offset = relative
    ? (value[0] === "-" ? -1 : 1) * (/^[+-]0x/i.test(value) ? Number.parseInt(value.slice(3), 16) : Number(value.slice(1)))
    : 0;
  const address = relative
    ? currentAddress + offset
    : /^0x[0-9a-f]+$/i.test(value)
    ? Number.parseInt(value.slice(2), 16)
    : /^\d+$/.test(value) ? Number(value) : Number.NaN;
  return Number.isSafeInteger(address) && address >= 0 && address < memorySize ? address : null;
}

/**
 * Virtualized full-window hex viewer. Only rows intersecting the viewport
 * (plus overscan) are mounted. Bytes are fetched in 4 KiB pages through the
 * worker; scrolling can reach any address in the current WASM linear memory,
 * not just the focused read window.
 */
export function HexViewer({
  memoryTarget,
  memorySize,
  focusAddress,
  selectedAddress,
  onSelectAddress,
  rangeAnchor, onRangeAnchor, onContainingAllocation, onPrevious, onNext,
  scrollPositionRef,
  pagesVersion,
  getPage,
  requestPage,
  diffBytesByAddress,
  fieldRange,
  stepKey,
  pointerWidth,
}: HexViewerProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [viewportHeight, setViewportHeight] = useState(280);
  const [scrollTop, setScrollTop] = useState(0);
  const [addressInput, setAddressInput] = useState("");
  const [addressError, setAddressError] = useState(false);
  const [localAnchor, setLocalAnchor] = useState<number>();
  const anchor = onRangeAnchor ? rangeAnchor : localAnchor;
  const setAnchor = onRangeAnchor ?? setLocalAnchor;
  const [notice, setNotice] = useState("");
  const current = selectedAddress ?? focusAddress;
  const low = Math.min(anchor ?? current, current);
  const high = Math.max(anchor ?? current, current);
  const select = (address: number, extend = false) => {
    setNotice("");
    setAnchor(extend ? anchor ?? current : undefined);
    onSelectAddress(address);
  };
  const copy = async (addressOnly: boolean) => {
    const bytes: string[] = [];
    if (!addressOnly) {
      if (high - low >= 65536) return setNotice("Copy up to 65,536 bytes at once.");
      for (let address = low; address <= high; address++) {
        const page = address - address % HEX_PAGE_SIZE;
        const byte = getPage(page)?.[address - page];
        if (byte === undefined) {
          requestPage(page);
          return setNotice("Loading missing bytes; retry copy when loaded.");
        }
        bytes.push(byte.toString(16).padStart(2, "0"));
      }
    }
    try {
      await navigator.clipboard.writeText(addressOnly ? `0x${current.toString(16)}` : bytes.join(" "));
      setNotice(addressOnly ? "Address copied" : `${bytes.length} bytes copied`);
    } catch { setNotice("Clipboard access unavailable"); }
  };
  const rafRef = useRef(0);
  const missingPagesRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const element = scrollerRef.current;
    if (!element) return;
    const measure = () => setViewportHeight(Math.max(ROW_HEIGHT, element.clientHeight || 280));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = scrollerRef.current;
    if (!element || memorySize <= 0) return;
    const boundedFocus = Math.max(0, Math.min(focusAddress, memorySize - 1));
    let target = scrollPositionRef.current;
    if (!Number.isFinite(target) || target < 0) {
      const row = Math.floor(boundedFocus / ROW_BYTES);
      target = Math.max(0, row * ROW_HEIGHT - Math.floor((element.clientHeight || 280) / 2) + ROW_HEIGHT);
    }
    element.scrollTop = target;
    setScrollTop(element.scrollTop);
    scrollPositionRef.current = element.scrollTop;
  }, [focusAddress, memorySize, scrollPositionRef]);
  const revealAddress = (address: number) => {
    const element = scrollerRef.current;
    if (!element) return;
    const rowTop = Math.floor(address / ROW_BYTES) * ROW_HEIGHT;
    if (rowTop < element.scrollTop || rowTop + ROW_HEIGHT > element.scrollTop + element.clientHeight) {
      element.scrollTop = Math.max(0, rowTop - Math.floor(element.clientHeight / 2));
      scrollPositionRef.current = element.scrollTop;
      setScrollTop(element.scrollTop);
    }
  };
  useEffect(() => {
    if (selectedAddress === undefined || selectedAddress < 0 || selectedAddress >= memorySize) return;
    revealAddress(selectedAddress);
  }, [selectedAddress, memorySize]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  const totalRows = memorySize > 0 ? Math.ceil(memorySize / ROW_BYTES) : 0;
  const firstRow = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
  const lastRow = Math.min(totalRows - 1, Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN_ROWS);

  const { rows, missingPages } = useMemo(() => {
    const visible: Row[] = [];
    const missing = new Set<number>();
    if (totalRows <= 0 || lastRow < firstRow) return { rows: visible, missingPages: missing };
    for (let rowIndex = firstRow; rowIndex <= lastRow; rowIndex++) {
      const rowAddress = rowIndex * ROW_BYTES;
      const cells: Cell[] = [];
      for (let column = 0; column < ROW_BYTES; column++) {
        const address = rowAddress + column;
        if (address >= memorySize) {
          cells.push({ address, state: "out" });
          continue;
        }
        const pageStart = Math.floor(address / HEX_PAGE_SIZE) * HEX_PAGE_SIZE;
        const page = getPage(pageStart);
        if (!page) {
          missing.add(pageStart);
          cells.push({ address, state: "pending" });
        } else {
          const byte = page[address - pageStart];
          cells.push(byte === undefined
            ? { address, state: "out" }
            : { address, state: "loaded", byte });
        }
      }
      visible.push({ index: rowIndex, address: rowAddress, cells });
    }
    return { rows: visible, missingPages: missing };
  }, [firstRow, lastRow, totalRows, memorySize, pagesVersion, getPage]);

  missingPagesRef.current = missingPages;
  const missingKey = [...missingPages].sort((a, b) => a - b).join(",");
  useEffect(() => {
    for (const pageStart of missingPagesRef.current) requestPage(pageStart);
  }, [missingKey, pagesVersion, stepKey, requestPage]);

  const onScroll = () => {
    const element = scrollerRef.current;
    if (!element) return;
    scrollPositionRef.current = element.scrollTop;
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      setScrollTop(element.scrollTop);
    });
  };
  const moveSelection = (delta: number, extend: boolean) => {
    if (memorySize <= 0) return;
    const current = selectedAddress ?? focusAddress;
    const next = Math.max(0, Math.min(memorySize - 1, current + delta));
    select(next, extend);
  };
  const goToAddress = () => {
    const parsed = parseMemoryAddress(addressInput, memorySize, selectedAddress ?? focusAddress);
    if (parsed === null) {
      setAddressError(true);
      return;
    }
    setAddressError(false);
    select(parsed);
    revealAddress(parsed);
    scrollerRef.current?.focus();
  };

  return <div className="hex-view full">
    <form className="hex-address-navigation" onSubmit={(event) => { event.preventDefault(); goToAddress(); }}>
      <label htmlFor="hex-address-input">Go to address</label>
      <input
        id="hex-address-input"
        aria-label="Go to memory address"
        aria-invalid={addressError || undefined}
        value={addressInput}
        placeholder="0x…, decimal or ±offset"
        onChange={(event) => { setAddressInput(event.currentTarget.value); setAddressError(false); }}
      />
      <button type="submit">Go</button>
      <button type="button" disabled={!onPrevious} onClick={onPrevious}>Previous target</button>
      <button type="button" disabled={!onNext} onClick={onNext}>Next target</button>
      {onContainingAllocation && <button type="button" onClick={onContainingAllocation}>Containing allocation</button>}
      <button type="button" disabled={!memorySize} onClick={() => void copy(true)}>Copy address</button>
      <button type="button" disabled={!memorySize} onClick={() => void copy(false)}>Copy {high - low + 1} bytes</button>
      {memoryTarget && <button type="button" onClick={() => select(memoryTarget.address)}>Target start</button>}
      {notice && <span role="status">{notice}</span>}
      {addressError && <span role="alert">Address must be within WASM memory bounds.</span>}
    </form>
    <div className="hex-meta">
      {memoryTarget?.label ?? "WASM linear memory"}
      {memoryTarget ? ` · focus @0x${memoryTarget.address.toString(16).padStart(8, "0")}` : ""}
      {" "}· {memorySize > 0 ? `${memorySize.toLocaleString()} bytes (0x${Math.max(0, memorySize - 1).toString(16).padStart(8, "0")} max)` : "memory size unavailable"}
      {totalRows > 0 ? ` · rows ${firstRow + 1}–${lastRow + 1} of ${totalRows}` : ""}
      {selectedAddress !== undefined ? ` · selected @0x${selectedAddress.toString(16).padStart(8, "0")}` : ""}
      {" "}· ABI pointer width {pointerWidth ?? "?"}
    </div>
    <div className="hex-heading">
      <span>ADDRESS</span>
      <span className="hex-offsets">{Array.from({ length: ROW_BYTES }, (_, index) => index.toString(16).padStart(2, "0")).join(" ")}</span>
      <span>ASCII</span>
    </div>
    {memorySize <= 0
      ? <div className="inspector-truncated">WASM linear memory is unavailable until the runtime initializes.</div>
      : <div className="hex-virtual-scroll" ref={scrollerRef} tabIndex={0} aria-label="Virtualized WASM memory hex viewer" onScroll={onScroll}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
            event.preventDefault();
            void copy(false);
            return;
          }
          const delta = event.key === "ArrowLeft" ? -1
            : event.key === "ArrowRight" ? 1
            : event.key === "ArrowUp" ? -ROW_BYTES
            : event.key === "ArrowDown" ? ROW_BYTES
            : event.key === "PageUp" ? -ROW_BYTES * Math.max(1, Math.floor(viewportHeight / ROW_HEIGHT))
            : event.key === "PageDown" ? ROW_BYTES * Math.max(1, Math.floor(viewportHeight / ROW_HEIGHT))
            : 0;
          if (delta) {
            event.preventDefault();
            moveSelection(delta, event.shiftKey);
          } else if (event.key === "Home") {
            event.preventDefault();
            moveSelection(-(current % ROW_BYTES), event.shiftKey);
          } else if (event.key === "End") {
            event.preventDefault();
            moveSelection(ROW_BYTES - 1 - (current % ROW_BYTES), event.shiftKey);
          }
        }}>
        <div className="hex-virtual-spacer" style={{ height: totalRows * ROW_HEIGHT }}>
          {rows.map((row) => {
            const fieldByte = (address: number) => Boolean(fieldRange &&
              address >= fieldRange.start && address < fieldRange.end);
            const loadedAscii = row.cells.map((cell) => cell.state === "loaded"
              ? (cell.byte! >= 32 && cell.byte! < 127 ? String.fromCharCode(cell.byte!) : ".")
              : " ").join("");
            return <div className="hex-row" data-row-address={row.address.toString(16).padStart(8, "0")} key={row.index}
              style={{ transform: `translateY(${row.index * ROW_HEIGHT}px)` }}>
              <span className="hex-address">{row.address.toString(16).padStart(8, "0")}</span>
              <code className="hex-bytes">
                {row.cells.map((cell, column) => {
                  const address = cell.address;
                  const diff = diffBytesByAddress.get(address);
                  const inField = fieldByte(address);
                  if (cell.state === "out")
                    return <b key={column} className="hex-out-of-bounds" title="Outside WASM memory bounds">--</b>;
                  if (cell.state === "pending")
                    return <b key={column} className="hex-pending" title="Reading WASM memory page…">··</b>;
                  return <b key={column}
                    className={`${diff ? "hex-diff-byte" : ""} ${inField ? "hex-field-byte" : ""} ${address >= low && address <= high ? "hex-selected-byte" : ""}`}
                    role="button"
                    tabIndex={-1}
                    onClick={(event) => { select(address, event.shiftKey); scrollerRef.current?.focus(); }}
                    title={inField ? `${fieldRange!.label} · 0x${cell.byte!.toString(16).padStart(2, "0")}` : diff ? `changed since hook ${diff.sinceHook}: 0x${diff.old.toString(16).padStart(2, "0")} → 0x${cell.byte!.toString(16).padStart(2, "0")}` : `@0x${address.toString(16).padStart(8, "0")} · 0x${cell.byte!.toString(16).padStart(2, "0")}`}>
                    {cell.byte!.toString(16).padStart(2, "0")}
                  </b>;
                })}
              </code>
              <span className={`hex-ascii ${row.cells.some((cell) => cell.state === "pending") ? "hex-ascii-pending" : ""}`}>
                {row.cells.map(({ address, state }, i) => <span key={address}
                  className={address >= low && address <= high ? "hex-selected-byte" : ""}
                  onClick={(event) => { if (state === "loaded") select(address, event.shiftKey); }}>{loadedAscii[i]}</span>)}
              </span>
            </div>;
          })}
        </div>
      </div>}
  </div>;
}
