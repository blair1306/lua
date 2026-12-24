import type { ReactNode } from "react";
import type { AbiLayout, LuaBlock, LuaGcObject, LuaStringInspection, LuaTableInspection, LuaTrace } from "../worker/protocol";
import { allocationKind } from "./kinds";

export function PaneHeader({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  return <header className="pane-header"><div><strong>{title}</strong><span>{subtitle}</span></div>{actions && <div className="pane-header-actions">{actions}</div>}</header>;
}

export function TValueReadout({ bytes, abi }: { bytes: number[]; abi: AbiLayout }) {
  const layout = abi.structs.TValue;
  if (!layout) return null;
  const view = new DataView(Uint8Array.from(bytes).buffer);
  const tag = view.getUint8(layout.fields.tt_ ?? 8);
  const type = tag & 0x0f;
  const variant = (tag >> 4) & 0x03;
  let value = "non-number";
  if (type === 0) value = "nil";
  else if (type === 1) value = view.getUint8(layout.fields.value_ ?? 0) ? "true" : "false";
  else if (type === 3 && variant === 0) value = view.getBigInt64(layout.fields.value_ ?? 0, true).toString();
  else if (type === 3 && variant === 1) value = String(view.getFloat64(layout.fields.value_ ?? 0, true));
  return <div className="struct-readout">
    <span>TValue.tt_ = 0x{tag.toString(16).padStart(2, "0")}</span>
    <span>base type {type} · variant {variant} · collectable {Boolean(tag & 0x40) ? "yes" : "no"}</span>
    <strong>{value}</strong>
  </div>;
}

function InspectorPage({
  offset,
  total,
  pageSize,
  onChange,
}: {
  offset: number;
  total: number;
  pageSize: number;
  onChange: (offset: number) => void;
}) {
  const start = total === 0 ? 0 : offset + 1;
  const end = Math.min(offset + pageSize, total);
  return <div className="inspector-page">
    <button disabled={offset <= 0} onClick={() => onChange(Math.max(0, offset - pageSize))}>←</button>
    <span>{start}–{end} / {total}</span>
    <button disabled={offset + pageSize >= total} onClick={() => onChange(offset + pageSize)}>→</button>
  </div>;
}

export function InspectorValue({
  value,
  blocks,
  onSelect,
}: {
  value: import("../worker/protocol").LuaValueEntry | null;
  blocks: LuaBlock[];
  onSelect: (address: number, kind: "table" | "string") => void;
}) {
  if (!value) return <span className="inspector-nil">—</span>;
  const address = value.objectAddress;
  if (address !== null && (value.tag === "table" || value.tag === "string")) {
    const block = blocks.find((item) => item.address === address);
    if (block) return <button className="inspector-object-link" onClick={() => onSelect(address, value.tag as "table" | "string")}>
      {value.tag} @0x{address.toString(16).padStart(8, "0")} · {displayLuaValue(value.value)}
    </button>;
  }
  return <span className="inspector-value"><i>{value.tag}</i> {displayLuaValue(value.value)}{value.truncated ? " …" : ""}</span>;
}

export function TableInspector({
  data,
  blocks,
  onSelect,
  traces,
  nodeSize,
  arrayOffset,
  nodeOffset,
  onArrayOffset,
  onNodeOffset,
}: {
  data: LuaTableInspection;
  blocks: LuaBlock[];
  onSelect: (address: number, kind: "table" | "string") => void;
  traces: LuaTrace[];
  nodeSize: number;
  arrayOffset: number;
  nodeOffset: number;
  onArrayOffset: (offset: number) => void;
  onNodeOffset: (offset: number) => void;
}) {
  const pageSize = 24;
  const brentMoves = traces
    .filter((trace) => trace.category === "table" && trace.name === "brent-displace" &&
      trace.subject === data.address && nodeSize > 0)
    .map((trace) => ({
      displacedIndex: Math.floor((trace.aux - data.nodeAddress) / nodeSize),
      targetIndex: trace.arg0,
      freeIndex: trace.arg1,
    }))
    .filter((move) => move.displacedIndex >= 0 && move.displacedIndex < data.nodeCount);
  const rehashes = traces.filter((trace) =>
    trace.category === "table" && trace.subject === data.address && trace.rehash);
  return <div className="deep-inspector table-inspector">
    <div className="deep-inspector-title">
      <strong>Table @0x{data.address.toString(16).padStart(8, "0")}</strong>
      <span>{data.asize} array · {data.nodeCount} hash · flags 0x{data.flags.toString(16)} · lenhint {data.lenhint}</span>
    </div>
    <section className="deep-inspector-section">
      <div className="deep-inspector-heading"><strong>Array part</strong><span>@0x{data.arrayAddress.toString(16).padStart(8, "0")}</span></div>
      <InspectorPage offset={arrayOffset} total={data.array.total} pageSize={pageSize} onChange={onArrayOffset} />
      {data.array.entries.map((entry) => <div className="array-inspector-row" key={entry.index}>
        <code>[{entry.index + 1}]</code>
        <InspectorValue value={entry.value} blocks={blocks} onSelect={onSelect} />
        <small>value @0x{entry.valueAddress.toString(16)} · tag @0x{entry.tagAddress.toString(16)}</small>
      </div>)}
      {data.array.truncated && <div className="inspector-truncated">More array slots are available on the next page.</div>}
    </section>
    <section className="deep-inspector-section">
      <div className="deep-inspector-heading"><strong>Metamethod cache flags</strong><span>1 = known absent · BITDUMMY = 0x40</span></div>
      <div className="table-flag-cells">
        {["TM_INDEX", "TM_NEWINDEX", "TM_GC", "TM_MODE", "TM_LEN", "TM_EQ"].map((name, bit) =>
          <div className={`table-flag-cell ${(data.flags & (1 << bit)) ? "table-flag-absent" : ""}`} key={name}>
            <code>{name}</code><strong>{(data.flags & (1 << bit)) ? "absent" : "maybe"}</strong>
          </div>)}
        <div className={`table-flag-cell ${(data.flags & 0x40) ? "table-flag-dummy" : ""}`}>
          <code>BITDUMMY</code><strong>{(data.flags & 0x40) ? "dummy node" : "allocated nodes"}</strong>
        </div>
      </div>
    </section>
    <section className="deep-inspector-section limbox-inspector">
      <div className="deep-inspector-heading">
        <strong>Hash header · Limbox / getlastfree(t)</strong>
        <span>{data.hasLastfree ? `lsizenode ${data.lsizenode} ≥ 3` : `lsizenode ${data.lsizenode} < 3`}</span>
      </div>
      {data.hasLastfree ? <div className="limbox-readout">
        <span><strong>Limbox</strong> @0x{data.limboxAddress.toString(16).padStart(8, "0")} · {data.limboxSize} bytes immediately before Node[]</span>
        <span><strong>getlastfree(t)</strong> = @0x{data.lastfreeAddress.toString(16).padStart(8, "0")} · node + {data.lastfreeIndex} of {data.nodeCount}{data.lastfreeIndex === 0 ? " (cursor exhausted)" : ""}</span>
        <small>getfreepos decrements this cursor through Node slots below the index; slots at or above it have already been scanned.</small>
      </div> : <div className="compiler-empty">
        No Limbox header: free slots are searched directly by scanning Node[] from the end (or the table uses the shared dummy node).
      </div>}
    </section>
    <section className="deep-inspector-section">
      <div className="deep-inspector-heading"><strong>Rehash sizing history</strong><span>{rehashes.length} resize plans captured</span></div>
      {rehashes.length
        ? rehashes.slice(-8).map((trace, index) => <div className="table-rehash-row" key={`${trace.step}-${trace.line}-${index}`}>
          <code>{trace.file}:{trace.line}</code>
          <span>array {trace.rehash!.oldArray} → {trace.rehash!.newArray}</span>
          <span>hash {trace.rehash!.oldHash} → {trace.rehash!.newHash}</span>
          <span>deleted {trace.rehash!.deleted}</span>
        </div>)
        : <div className="compiler-empty">No rehash for this table has been recorded in the current run.</div>}
    </section>
    <section className="deep-inspector-section">
      <div className="deep-inspector-heading"><strong>Hash nodes</strong><span>@0x{data.nodeAddress.toString(16).padStart(8, "0")}{data.dummyNode ? " · dummy node" : ""}</span></div>
      <InspectorPage offset={nodeOffset} total={data.nodes.total} pageSize={pageSize} onChange={onNodeOffset} />
      {data.nodes.entries.map((entry) => {
        const move = brentMoves.find((item) => item.displacedIndex === entry.index);
        return <div className={`hash-inspector-row ${entry.empty ? "hash-node-empty" : ""} ${move ? "hash-brent-displaced" : ""}`} key={entry.index}>
        <code>#{entry.index}</code>
        {entry.key
          ? <InspectorValue value={entry.key} blocks={blocks} onSelect={onSelect} />
          : <span className="inspector-nil">empty</span>}
        {entry.value
          ? <InspectorValue value={entry.value} blocks={blocks} onSelect={onSelect} />
          : <span className="inspector-nil">—</span>}
        <span className="hash-link">
          main {entry.mainPosition < 0 ? "—" : `#${entry.mainPosition}`}
          {move && <strong> · Brent displacement → free #{move.freeIndex} (wanted #{move.targetIndex})</strong>}
          {entry.nextIndex === null ? " · no next" : <>
            {" · "}
            <button onClick={() => onNodeOffset(Math.floor(entry.nextIndex! / pageSize) * pageSize)}>
              next #{entry.nextIndex} (Δ {entry.nextDelta})
            </button>
          </>}
        </span>
      </div>;
      })}
      {data.nodes.truncated && <div className="inspector-truncated">More hash nodes are available on the next page.</div>}
    </section>
  </div>;
}

export function StringInspector({
  data,
  blocks,
  onSelect,
  chainOffset,
  onChainOffset,
}: {
  data: LuaStringInspection;
  blocks: LuaBlock[];
  onSelect: (address: number, kind: "table" | "string") => void;
  chainOffset: number;
  onChainOffset: (offset: number) => void;
}) {
  const pageSize = 24;
  const renderString = (entry: LuaStringInspection["selected"], selected = false) => {
    const block = blocks.find((item) => item.address === entry.address);
    return <button
      className={`intern-string ${selected ? "intern-string-selected" : ""}`}
      disabled={!block}
      key={entry.address}
      onClick={() => onSelect(entry.address, "string")}
      title={`@0x${entry.address.toString(16)} · hash ${entry.hash} · ${entry.length} bytes`}
    >
      <code>@{entry.address.toString(16).padStart(8, "0")}</code>
      <span>{JSON.stringify(entry.contents)}{entry.truncated ? " …" : ""}</span>
      <small>len {entry.length} · hash 0x{entry.hash.toString(16)}</small>
    </button>;
  };
  return <div className="deep-inspector string-inspector">
    <div className="deep-inspector-title">
      <strong>String interning · {data.longKind}</strong>
      <span>string table {data.nuse}/{data.size} · seed 0x{data.seed.toString(16)}</span>
    </div>
    <section className="deep-inspector-section">
      <div className="deep-inspector-heading"><strong>Selected TString</strong><span>@0x{data.address.toString(16).padStart(8, "0")}</span></div>
      {renderString(data.selected, true)}
    </section>
    <section className="deep-inspector-section">
      <div className="deep-inspector-heading">
        <strong>Intern bucket {data.bucket === null ? "—" : `#${data.bucket}`}</strong>
        <span>{data.bucketChainTotal} collision-chain strings</span>
      </div>
      <InspectorPage offset={chainOffset} total={data.bucketChainTotal} pageSize={pageSize} onChange={onChainOffset} />
      <div className="intern-chain">{data.bucketChain.map((entry) => renderString(entry, entry.address === data.address))}</div>
      {data.bucketChainTruncated && <div className="inspector-truncated">More bucket entries are available on the next page.</div>}
    </section>
    <section className="deep-inspector-section">
      <div className="deep-inspector-heading"><strong>API string cache</strong><span>{data.cache.length} slots</span></div>
      <div className="intern-cache">{data.cache.map((entry) => <button
        key={entry.slot}
        className={`intern-cache-row ${entry.selected ? "intern-cache-selected" : ""}`}
        disabled={!blocks.some((block) => block.address === entry.address)}
        onClick={() => onSelect(entry.address, "string")}
      >
        <code>slot {entry.slot}</code><span>@0x{entry.address.toString(16).padStart(8, "0")}</span>
        <small>{JSON.stringify(entry.string.contents)}</small>
      </button>)}</div>
    </section>
  </div>;
}

function displayLuaValue(value: string | number | boolean) {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

export function TableReadout({ bytes, abi }: { bytes: number[]; abi: AbiLayout }) {
  const layout = abi.structs.Table;
  if (!layout || bytes.length < layout.size) return null;
  const view = new DataView(Uint8Array.from(bytes).buffer);
  const read8 = (name: string) => view.getUint8(layout.fields[name] ?? 0);
  const read32 = (name: string) => view.getUint32(layout.fields[name] ?? 0, true);
  return <div className="struct-readout table-readout">
    <span>flags 0x{read8("flags").toString(16).padStart(2, "0")} · lsizenode {read8("lsizenode")}</span>
    <span>array slots {read32("asize")} · array @0x{read32("array").toString(16).padStart(8, "0")}</span>
    <span>node @0x{read32("node").toString(16).padStart(8, "0")}</span>
  </div>;
}

function describeLuaValue(view: DataView, valueOffset: number, tag: number) {
  const type = tag & 0x0f;
  const variant = (tag >> 4) & 0x03;
  const names = ["nil", "boolean", "lightuserdata", "number", "string", "table", "function", "userdata", "thread"];
  if (type === 0) return "nil";
  if (type === 1) return view.getUint8(valueOffset) ? "true" : "false";
  if (type === 3 && variant === 0) return view.getBigInt64(valueOffset, true).toString();
  if (type === 3 && variant === 1) return String(view.getFloat64(valueOffset, true));
  if ((tag & 0x40) !== 0 || type === 2)
    return `@0x${view.getUint32(valueOffset, true).toString(16).padStart(8, "0")}`;
  return names[type] ?? `tag 0x${tag.toString(16).padStart(2, "0")}`;
}

export function NodeReadout({ bytes, abi }: { bytes: number[]; abi: AbiLayout }) {
  const layout = abi.structs.Node;
  if (!layout || bytes.length < layout.size) return null;
  const view = new DataView(Uint8Array.from(bytes).buffer);
  const fields = layout.fields;
  const value = describeLuaValue(view, fields["i_val.value_"], view.getUint8(fields["i_val.tt_"]));
  const key = describeLuaValue(view, fields["u.key_val"], view.getUint8(fields["u.key_tt"]));
  const next = view.getUint32(fields["u.next"], true);
  return <div className="struct-readout">
    <span>Node key · {key}</span>
    <span>Node value · {value}</span>
    <span>collision next · {next ? `@0x${next.toString(16).padStart(8, "0")}` : "none"}</span>
  </div>;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

export function GcObjectLink({
  object,
  blocks,
  abi,
  onSelect,
}: {
  object: LuaGcObject;
  blocks: LuaBlock[];
  abi?: AbiLayout;
  onSelect: (block: LuaBlock | undefined, kind: string, size: number) => void;
}) {
  const block = blocks.find((item) => object.address >= item.address && object.address < item.address + item.size);
  const [kind] = allocationKind(object.type);
  const structNames: Record<string, string> = {
    string: "TString",
    table: "Table",
    function: "LClosure",
    userdata: "Udata",
    thread: "lua_State",
    upvalue: "UpVal",
    proto: "Proto",
  };
  const size = block?.size ?? abi?.structs[structNames[kind]]?.size ?? 32;
  return <button
    className={`gc-object gc-${object.color}${object.color === "white" ? ` gc-white-${object.whiteCycle}` : ""} gc-age-${object.age}`}
    title={`@0x${object.address.toString(16)} · type ${object.type} · ${object.color}${object.color === "white" ? `-${object.whiteCycle}` : ""} · ${object.age}`}
    onClick={() => onSelect(block, kind, size)}
  >{object.address.toString(16).slice(-5)} <i className={`gc-age-${object.age}`}>{object.age}</i></button>;
}

export function AllocationStructReadout({
  label,
  bytes,
  abi,
  blocks,
  onPointer,
  onHoverField,
}: {
  label: string;
  bytes: number[];
  abi: AbiLayout;
  blocks: LuaBlock[];
  onPointer: (address: number, field: string) => void;
  onHoverField?: (field: { offset: number; width: number; label: string } | undefined) => void;
}) {
  const names: Record<string, string> = {
    string: "TString",
    table: "Table",
    node: "Node",
    proto: "Proto",
    upvalue: "UpVal",
    userdata: "Udata",
    thread: "lua_State",
    "global_State": "global_State",
    function: "LClosure",
  };
  let name = names[label];
  if (label === "function" && abi.structs.GCObject && bytes.length > abi.structs.GCObject.fields.tt) {
    const tagOffset = abi.structs.GCObject.fields.tt;
    name = ((bytes[tagOffset] >> 4) & 0x03) === 1 ? "CClosure" : "LClosure";
  }
  const layout = name ? abi.structs[name] : undefined;
  if (!layout) return null;

  const view = new DataView(Uint8Array.from(bytes).buffer);
  const fields = Object.entries(layout.fields)
    .map(([field, offset]) => ({ field, offset, width: layout.fieldSizes[field] ?? 0 }))
    .sort((a, b) => a.offset - b.offset || a.field.localeCompare(b.field));
  const pointerFields = new Set([
    "p", "next", "previous", "hnext", "contents", "ud", "array", "node",
    "metatable", "gclist", "k", "code", "upvalues", "locvars", "source", "func",
    "top", "stack", "l_G", "ci", "stack_last", "openupval", "tbclist", "twups",
    "allgc", "sweepgc", "finobj", "gray", "grayagain", "weak", "ephemeron",
    "allweak", "tobefnz", "fixedgc", "survival", "old1", "reallyold", "tmname",
    "mt", "strcache",
  ]);
  return <div className="struct-readout generic-struct">
    <strong>{name} · sizeof {layout.size}</strong>
    <div className="struct-fields">
      {fields.map(({ field, offset, width }, index) => {
        const nextOffset = fields[index + 1]?.offset ?? layout.size;
        const fieldWidth = width || Math.max(1, nextOffset - offset);
        if (offset >= bytes.length) return null;
        const available = Math.min(fieldWidth, bytes.length - offset);
        const raw = bytes.slice(offset, offset + available).map((byte) => byte.toString(16).padStart(2, "0")).join(" ");
        const pointerLike = pointerFields.has(field.split(".").at(-1) ?? field);
        const pointer = pointerLike && fieldWidth >= abi.ptrSize && available >= abi.ptrSize
          ? view.getUint32(offset, true)
          : undefined;
        const target = pointer === undefined ? undefined : blocks.find((block) => pointer >= block.address && pointer < block.address + block.size);
        return <div className="struct-field" key={`${offset}-${field}`}
          title={`offset +${offset.toString(16)} · ${fieldWidth} byte${fieldWidth === 1 ? "" : "s"}`}
          onMouseEnter={() => onHoverField?.({ offset, width: available, label: `${name}.${field}` })}>
          <span className="struct-offset">+{offset.toString(16).padStart(2, "0")}</span>
          <code>{field}</code>
          {pointer !== undefined && pointer !== 0
              ? <button className="struct-pointer" disabled={!target} onClick={() => onPointer(pointer, field)}>@0x{pointer.toString(16).padStart(8, "0")}</button>
            : <span className="struct-raw">{raw || "—"}</span>}
        </div>;
      })}
    </div>
  </div>;
}

