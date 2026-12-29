/// <reference lib="webworker" />

import type { WorkerRequest, WorkerResponse, ResponseMeta, LuaProto, LuaSnapshot, LuaBlock, LuaTrace, LuaTimelineEvent, AbiLayout, LuaGcSnapshot, LuaTableInspection, LuaStringInspection, LuaSymbolicTrace, LuaGcListPage, LuaValueEntry, LuaThreadInfo, LuaConsoleLine, LuaChange, LuaHistoryEntry, LuaHistoryPage, LuaObjectInspection, LuaObjectRef, LuaObservedValue, LuaTransition, LuaWatch } from "./protocol";
import { matchesBreakpoint } from "./breakpoints";

type EmscriptenModule = {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _viz_init(): number;
  _viz_load(source: number, length: number): number;
  _viz_step(): number;
  _viz_micro_replay(target: number, instructionBudget: number, restart: number): number;
  _viz_gc_step(): number;
  _viz_reset(): void;
  _viz_get_snapshot(): number;
  _viz_get_thread_snapshot_json(address: number): number;
  _viz_get_proto(): number;
  _viz_get_blocks(): number;
  _viz_get_blocks_all(): number;
  _viz_get_trace(): number;
  _viz_get_trace_since(fromHook: number): number;
  _viz_get_trace_total(): number;
  _viz_get_runtime_hook_total(): number;
  _viz_get_console_since(fromSeq: number): number;
  _viz_get_abi_json(): number;
  _viz_get_gc_json(): number;
  _viz_inspect_gc_list_json(listID: number, offset: number, pageSize: number): number;
  _viz_inspect_table_json(address: number, arrayOffset: number, nodeOffset: number, pageSize: number): number;
  _viz_inspect_string_json(address: number, chainOffset: number, pageSize: number): number;
  _viz_symbolic_json(protoAddress: number, lastPc: number, reg: number): number;
  _viz_error_symbolic_json(): number;
  _viz_index_json(index: number): number;
  _viz_get_threads_json(): number;
  stringToUTF8(value: string, pointer: number, maxBytes: number): void;
  UTF8ToString(pointer: number): string;
};

let moduleInstance: EmscriptenModule | undefined;
let currentCode = "";
let stepNumber = 0;
let proto: LuaProto[] = [];
let protoPending = false;
let microBaseHeap: Uint8Array | undefined;
let activeMicroTarget: number | undefined;
let activeMicroHit = false;
let activeMicroIncomplete = false;
let inMicroReplay = false;
let microReplayGeneration = 0;
let stopGeneration = 0;
let tableInspectAddress: number | undefined;
let stringInspectAddress: number | undefined;
let tableArrayOffset = 0;
let tableNodeOffset = 0;
let stringChainOffset = 0;
let inspectPageSize = 24;
let gcListName: string | undefined;
let gcListOffset = 0;
let traceBaseline = 0;
let forceTraceReset = true;
let consoleBaseline = 0;
let forceConsoleReset = true;
type Checkpoint = { step: number; hooks: number; memory: Uint8Array; gcApplied: number };
type GcAction = { atStep: number; result: number };
let baseCheckpoint: Checkpoint | undefined;
let checkpoints: Checkpoint[] = [];
let suppressCheckpoints = false;
let preMicroHeap: Uint8Array | undefined;
let preMicroStep = 0;
let preMicroGcApplied = 0;
let gcLog: GcAction[] = [];
let gcApplied = 0;
let executionGeneration = 0;
let executionBusy = 0;
const WORKSPACE_ID = "local";
let loadGeneration = 0;
let stateMeta: ResponseMeta | undefined;
const READ_ONLY_QUERY_TYPES = new Set<string>([
  "READ_MEMORY", "INSPECT", "INSPECT_OBJECT", "QUERY_HISTORY",
  "GET_THREADS", "INSPECT_THREAD", "INSPECT_GC_LIST",
  "RESOLVE_INDEX", "SYMBOLIC_EXEC",
]);
const MAX_QUEUED_QUERIES = 64;
type QueuedQuery = { request: WorkerRequest; meta: ResponseMeta; generation: number };
const queryQueue: QueuedQuery[] = [];
let drainingQueries = false;

function responseMeta(source?: number | ResponseMeta, requestId?: number): ResponseMeta {
  const meta = typeof source === "object" ? source : stateMeta;
  const resolvedRequestId = requestId ?? (typeof source === "number" ? source : meta?.requestId);
  return {
    workspaceId: meta?.workspaceId ?? WORKSPACE_ID,
    loadGeneration: meta?.loadGeneration ?? loadGeneration,
    ...(resolvedRequestId === undefined ? {} : { requestId: resolvedRequestId }),
  };
}

function requestMetaFor(request: WorkerRequest, generation = loadGeneration): ResponseMeta {
  return {
    workspaceId: request.workspaceId ?? WORKSPACE_ID,
    loadGeneration: request.loadGeneration ?? generation,
    ...(request.requestId === undefined ? {} : { requestId: request.requestId }),
  };
}

function postEngineError(error: unknown, meta?: ResponseMeta) {
  self.postMessage({
    type: "ENGINE_ERROR",
    message: error instanceof Error ? error.message : String(error),
    ...responseMeta(meta),
  } satisfies WorkerResponse);
}

function postQueryError(message: string, meta: ResponseMeta, code: string, retryable = false) {
  self.postMessage({
    type: "ERROR",
    message,
    code,
    ...(retryable ? { retryable: true } : {}),
    ...responseMeta(meta),
  } satisfies WorkerResponse);
}

function isStaleGeneration(meta: ResponseMeta): boolean {
  return meta.loadGeneration !== undefined && meta.loadGeneration < loadGeneration;
}

function discardQueuedQueries(): QueuedQuery[] {
  return queryQueue.splice(0, queryQueue.length);
}

function replyStaleQueries(entries: QueuedQuery[], reason: string) {
  for (const entry of entries) {
    postQueryError(reason, entry.meta, "STALE_LOAD_GENERATION");
  }
}

function drainQueuedQueries() {
  if (drainingQueries || executionBusy > 0) return;
  drainingQueries = true;
  try {
    while (executionBusy === 0 && queryQueue.length > 0) {
      const entry = queryQueue.shift()!;
      if (entry.generation !== loadGeneration || isStaleGeneration(entry.meta)) {
        postQueryError(
          "Queued query belongs to an earlier load generation and was discarded.",
          entry.meta,
          "STALE_LOAD_GENERATION",
        );
        continue;
      }
      try {
        handleQueryRequest(entry.request, entry.meta);
      } catch (error) {
        postEngineError(error, entry.meta);
      }
    }
  } finally {
    drainingQueries = false;
  }
}

function beginExecution() {
  executionBusy++;
}

function endExecution() {
  if (executionBusy > 0) executionBusy--;
  if (executionBusy === 0) drainQueuedQueries();
}
const gcListNames = [
  "allgc", "sweepgc", "finobj", "tobefnz", "fixedgc", "gray",
  "grayagain", "weak", "ephemeron", "allweak",
];

// Every loop below yields before exceeding this VM-instruction budget per
// worker event-loop turn; lower per-action limits and hook counts yield sooner.
const MAX_SYNC_INSTRUCTION_SLICE = 500;
const RUN_CHUNK_INSTRUCTIONS = 100;
const LINE_SLICE_INSTRUCTIONS = 250;
const WATCH_SLICE_INSTRUCTIONS = 64;
const MICRO_SLICE_INSTRUCTIONS = MAX_SYNC_INSTRUCTION_SLICE;
const MICRO_MAX_REPLAY_INSTRUCTIONS = 10_000_000;
const SEEK_SLICE_STEPS = MAX_SYNC_INSTRUCTION_SLICE;
const MAX_SLICE_HOOKS = 500;
const MICRO_CONTINUE = -100;
const MICRO_HIT = -101;
const CHECKPOINT_INTERVAL = 64;
const MAX_CHECKPOINTS = 8;

function decode<T>(pointer: number): T {
  if (!moduleInstance) throw new Error("Lua runtime has not initialized");
  return JSON.parse(moduleInstance.UTF8ToString(pointer)) as T;
}

function decodeInspector<T>(pointer: number): T | undefined {
  const result = decode<T & { error?: string }>(pointer);
  return result.error ? undefined : result;
}

function inspectGcListPage(): LuaGcListPage | undefined {
  if (!moduleInstance || !gcListName) return undefined;
  const listID = gcListNames.indexOf(gcListName);
  if (listID < 0) return undefined;
  return decode<LuaGcListPage>(moduleInstance._viz_inspect_gc_list_json(
    listID, gcListOffset, 32,
  ));
}

function restoreHeap(memory: Uint8Array) {
  if (!moduleInstance) return;
  const heap = moduleInstance.HEAPU8;
  if (memory.length > heap.length)
    throw new Error("Checkpoint memory is larger than the current WASM heap");
  heap.set(memory);
  if (heap.length > memory.length)
    heap.fill(0, memory.length);
}

function captureCheckpoint(step: number) {
  if (!moduleInstance) return;
  const hooks = moduleInstance._viz_get_runtime_hook_total();
  const memory = moduleInstance.HEAPU8.slice();
  checkpoints.push({ step, hooks, memory, gcApplied });
  const limit = memory.length > 32 * 1024 * 1024 ? 4 : MAX_CHECKPOINTS;
  while (checkpoints.length > limit)
    checkpoints.shift();
}

function findCheckpoint(targetStep: number, targetGc = Number.MAX_SAFE_INTEGER): Checkpoint | undefined {
  let best = baseCheckpoint && baseCheckpoint.step <= targetStep && baseCheckpoint.gcApplied <= targetGc
    ? baseCheckpoint : undefined;
  for (const checkpoint of checkpoints) {
    if (checkpoint.step > targetStep || checkpoint.gcApplied > targetGc) continue;
    if (!best || checkpoint.step > best.step ||
        (checkpoint.step === best.step && checkpoint.gcApplied > best.gcApplied))
      best = checkpoint;
  }
  return best;
}

function findCheckpointBeforeHook(target: number): Checkpoint | undefined {
  let best = baseCheckpoint && baseCheckpoint.hooks < target
    ? baseCheckpoint : undefined;
  for (const checkpoint of checkpoints) {
    if (checkpoint.hooks >= target) continue;
    if (!best || checkpoint.hooks > best.hooks ||
        (checkpoint.hooks === best.hooks && checkpoint.step > best.step))
      best = checkpoint;
  }
  return best;
}

function restoreCheckpoint(checkpoint: Checkpoint) {
  if (!moduleInstance) return;
  restoreHeap(checkpoint.memory);
  const snapshot = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot());
  stepNumber = snapshot.step;
  gcApplied = checkpoint.gcApplied;
}



type StructLayout = {
  size: number;
  fields: Record<string, number>;
  fieldSizes: Record<string, number>;
};

type DecodedHeapValue = {
  observed: LuaObservedValue;
  tt: number;
  objectAddress: number;
  collectable: boolean;
  stringKey?: string;
};

type BlockLedger = {
  blocks: LuaBlock[];
  liveByAddress: Map<number, LuaBlock>;
  liveByObjectAddress: Map<number, LuaBlock>;
  objectAddressByBlockId: Map<string, number>;
  byId: Map<string, LuaBlock>;
  latestByAddress: Map<number, LuaBlock>;
};

type TableLogicalEntry = {
  key: LuaObservedValue;
  value: LuaObservedValue;
  storage: "array" | "hash";
  index: number;
  nodeIndex?: number;
  rawKeyAddress: number;
  rawKeyTT: number;
  rawKeyValueAddress: number;
  rawValueAddress: number;
  rawValueTT: number;
  rawKeyCollectable?: number;
  rawValueCollectable?: number;
};

type GraphEdge = {
  from: number;
  to: number;
  relationship: LuaObjectRef["relationship"];
  label: string;
  value?: LuaObservedValue;
};

let abiLayout: AbiLayout | undefined;
let currentLedger: BlockLedger = {
  blocks: [], liveByAddress: new Map(), liveByObjectAddress: new Map(),
  objectAddressByBlockId: new Map(), byId: new Map(), latestByAddress: new Map(),
};
let mainThreadAddress: number | undefined;

const MAX_OBJECT_GRAPH_NODES = 512;
const MAX_OBJECT_REFERENCES = 64;
const MAX_OBJECT_ENTRIES = 128;
const MAX_HISTORY_CHANGES = 4096;
const MAX_HISTORY_EVENTS = 8192;

function requireModule(): EmscriptenModule {
  if (!moduleInstance)
    throw new Error("Lua runtime has not initialized");
  return moduleInstance;
}

function heapView(): DataView {
  const module = requireModule();
  return new DataView(module.HEAPU8.buffer);
}

function heapInBounds(address: number, length = 1) {
  const module = requireModule();
  return Number.isInteger(address) && address >= 0 && length >= 0 &&
    address + length <= module.HEAPU8.byteLength;
}

function readU8(address: number): number {
  return heapInBounds(address) ? requireModule().HEAPU8[address] : 0;
}

function readI8(address: number): number {
  if (!heapInBounds(address)) return 0;
  const value = requireModule().HEAPU8[address];
  return value >= 0x80 ? value - 0x100 : value;
}

function readU32(address: number): number {
  if (!heapInBounds(address, 4)) return 0;
  return heapView().getUint32(address, true);
}

function readI64(address: number): bigint {
  if (!heapInBounds(address, 8)) return 0n;
  return heapView().getBigInt64(address, true);
}

function readF64(address: number): number {
  if (!heapInBounds(address, 8)) return 0;
  return heapView().getFloat64(address, true);
}

function readRawValue(address: number): LuaObservedValue {
  return {
    tag: "unknown",
    value: `@0x${address.toString(16).padStart(8, "0")}`,
    objectAddress: address,
  };
}

function structLayout(name: string): StructLayout | undefined {
  const layout = abiLayout?.structs[name];
  if (!layout) return undefined;
  return { size: layout.size, fields: layout.fields, fieldSizes: layout.fieldSizes };
}

function requireStruct(name: string): StructLayout {
  const layout = structLayout(name);
  if (!layout) throw new Error(`ABI layout missing for ${name}`);
  return layout;
}

function readCString(address: number, maxLength = 512): { text: string; truncated: boolean } {
  if (!address) return { text: "", truncated: false };
  const module = requireModule();
  const bytes: number[] = [];
  for (let index = 0; index < maxLength; index++) {
    const pointer = address + index;
    if (!heapInBounds(pointer)) break;
    const byte = module.HEAPU8[pointer];
    if (byte === 0) return { text: new TextDecoder().decode(Uint8Array.from(bytes)), truncated: false };
    bytes.push(byte);
  }
  return { text: new TextDecoder().decode(Uint8Array.from(bytes)), truncated: true };
}

function readBytes(address: number, length: number): Uint8Array {
  const module = requireModule();
  if (!heapInBounds(address, length) || length <= 0) return new Uint8Array();
  return module.HEAPU8.slice(address, address + Math.min(length, 512));
}

function blockIdFor(block: LuaBlock): string {
  return block.id ?? `blk-${block.address}-${block.born}`;
}

function buildLedger(blocks: LuaBlock[]): BlockLedger {
  const ledger: BlockLedger = {
    blocks,
    liveByAddress: new Map(),
    liveByObjectAddress: new Map(),
    objectAddressByBlockId: new Map(),
    byId: new Map(),
    latestByAddress: new Map(),
  };
  for (const block of blocks) {
    const id = blockIdFor(block);
    ledger.byId.set(id, block);
    if (block.freed === 0) {
      ledger.liveByAddress.set(block.address, block);
      ledger.liveByObjectAddress.set(block.address, block);
      ledger.objectAddressByBlockId.set(id, block.address);
      ledger.byId.set(id, block);
    }
    ledger.latestByAddress.set(block.address, block);
  }
  if (moduleInstance && abiLayout) {
    try {
      const threads = decode<{ threads: Array<{ address: number }> }>(
        moduleInstance._viz_get_threads_json()).threads;
      for (const thread of threads) {
        const block = blocks.find((entry) => entry.freed === 0 &&
          (entry.tag & 0x0f) === 8 &&
          thread.address >= entry.address && thread.address < entry.address + entry.size);
        if (!block) continue;
        const id = blockIdFor(block);
        ledger.liveByObjectAddress.set(thread.address, block);
        ledger.objectAddressByBlockId.set(id, thread.address);
      }
    } catch {
      // Thread metadata is optional for ledgers captured before READY.
    }
  }
  return ledger;
}

function refreshLedger(): BlockLedger {
  if (!moduleInstance) return currentLedger;
  try {
    const blocks = decode<LuaBlock[]>(moduleInstance._viz_get_blocks_all());
    currentLedger = buildLedger(blocks);
    mainThreadAddress = undefined;
    return currentLedger;
  } catch {
    return currentLedger;
  }
}

function objectIdForAddress(address: number, ledger = currentLedger): string | undefined {
  const live = ledger.liveByObjectAddress.get(address) ?? ledger.liveByAddress.get(address);
  if (live) return blockIdFor(live);
  return undefined;
}

function objectKindFromBlock(block: LuaBlock | undefined, tt: number): string {
  const blockTag = block ? block.tag & 0x0f : 0;
  if (blockTag === 4) return "string";
  if (blockTag === 5) return "table";
  if (blockTag === 6) {
    if ((tt & 0x3f) === 0x26) return "cclosure";
    if ((tt & 0x3f) === 0x16) return "light-function";
    return "closure";
  }
  if (blockTag === 7) return "userdata";
  if (blockTag === 8) return "thread";
  if (blockTag === 9) return "upvalue";
  if (blockTag === 10) return "proto";
  return "object";
}

function tagNameFromTT(tt: number): string {
  const base = tt & 0x0f;
  const variant = (tt >> 4) & 0x03;
  switch (base) {
    case 0: return "nil";
    case 1: return "boolean";
    case 2: return "lightuserdata";
    case 3: return "integer";
    case 4: return "string";
    case 5: return "table";
    case 6: return variant === 1 ? "C function" : "function";
    case 7: return "userdata";
    case 8: return "thread";
    default: return "unknown";
  }
}

function decodeTValueParts(valueAddress: number, tt: number, ledger = currentLedger): DecodedHeapValue {
  const tvalue = requireStruct("TValue");
  const valueOff = tvalue.fields.value_ ?? 0;
  const base = tt & 0x0f;
  const variant = (tt >> 4) & 0x03;
  const collectable = (tt & 0x40) !== 0;
  let objectAddress = 0;
  let observedValue: string | number | boolean = "nil";
  let truncated = false;
  let stringKey: string | undefined;
  if (base === 0) {
    observedValue = "nil";
  }
  else if (base === 1) {
    observedValue = variant === 0 ? "false" : "true";
  }
  else if (base === 2) {
    objectAddress = readU32(valueAddress + valueOff);
    observedValue = `@0x${objectAddress.toString(16).padStart(8, "0")}`;
  }
  else if (base === 3) {
    if (variant === 1) {
      const number = readF64(valueAddress + valueOff);
      observedValue = Number.isFinite(number) ? number : Number.isNaN(number) ? "nan" : number < 0 ? "-inf" : "inf";
    }
    else {
      const integer = readI64(valueAddress + valueOff);
      const numeric = Number(integer);
      observedValue = Number.isSafeInteger(numeric) ? numeric : integer.toString();
    }
  }
  else if (base === 4) {
    objectAddress = readU32(valueAddress + valueOff);
    const stringLayout = requireStruct("TString");
    const shrlen = readI8(objectAddress + (stringLayout.fields.shrlen ?? 7));
    const length = shrlen >= 0 ? shrlen : readU32(objectAddress + (stringLayout.fields["u.lnglen"] ?? 12));
    const contents = shrlen >= 0
      ? objectAddress + (stringLayout.fields.contents ?? 16)
      : readU32(objectAddress + (stringLayout.fields.contents ?? 16));
    const previewLength = Math.min(length, 120);
    const bytes = readBytes(contents, previewLength);
    const text = new TextDecoder().decode(bytes);
    observedValue = text;
    stringKey = text;
    truncated = previewLength < length;
  }
  else if (base === 5 || base === 7 || base === 8 || (base === 6 && variant !== 1)) {
    objectAddress = readU32(valueAddress + valueOff);
    observedValue = `@0x${objectAddress.toString(16).padStart(8, "0")}`;
  }
  else if (base === 6 && variant === 1) {
    objectAddress = readU32(valueAddress + valueOff);
    observedValue = `@0x${objectAddress.toString(16).padStart(8, "0")}`;
  }
  const observed: LuaObservedValue = {
    tag: tagNameFromTT(tt),
    value: observedValue,
  };
  if (collectable && objectAddress !== 0) {
    observed.objectAddress = objectAddress;
    const id = objectIdForAddress(objectAddress, ledger);
    if (id) observed.objectId = id;
  }
  if (base === 2 || (base === 6 && variant === 1)) {
    observed.objectAddress = objectAddress;
  }
  if (truncated) observed.truncated = true;
  if (stringKey !== undefined && (observed.tag === "string")) observed.value = stringKey;
  return {
    observed,
    tt,
    objectAddress: collectable ? objectAddress : (base === 2 || (base === 6 && variant === 1) ? objectAddress : 0),
    collectable,
    stringKey,
  };
}

function decodeTValueAt(address: number, ledger = currentLedger): DecodedHeapValue {
  const tvalue = requireStruct("TValue");
  const ttOff = tvalue.fields.tt_ ?? 8;
  const tt = readU8(address + ttOff);
  return decodeTValueComponents(address + (tvalue.fields.value_ ?? 0), tt, ledger);
}

function decodeTValueComponents(valueAddress: number, tt: number, ledger = currentLedger): DecodedHeapValue {
  return decodeTValueParts(valueAddress, tt, ledger);
}

function observedObjectValue(address: number, ledger = currentLedger): LuaObservedValue {
  const block = ledger.liveByObjectAddress.get(address) ??
    ledger.liveByAddress.get(address) ?? ledger.latestByAddress.get(address);
  const tt = readU8(address + (structLayout("GCObject")?.fields.tt ?? 4));
  const kind = objectKindFromBlock(block, tt);
  const tag = kind === "closure" || kind === "cclosure" || kind === "light-function"
    ? "function"
    : kind === "upvalue" || kind === "proto" ? kind : kind;
  const observed: LuaObservedValue = {
    tag,
    value: `@0x${address.toString(16).padStart(8, "0")}`,
    objectAddress: address,
  };
  const id = objectIdForAddress(address, ledger);
  if (id) observed.objectId = id;
  return observed;
}

function tableWeakMode(tableAddress: number, ledger: BlockLedger): "keys" | "values" | "all" | "ephemeron" | undefined {
  const tableLayout = requireStruct("Table");
  const metatable = readU32(tableAddress + (tableLayout.fields.metatable ?? 20));
  if (!metatable) return undefined;
  const entries = decodeTableEntries(metatable, ledger, 64).entries;
  const modeEntry = entries.find((entry) =>
    entry.key.tag === "string" && entry.key.value === "__mode");
  if (!modeEntry || modeEntry.value.tag !== "string" || typeof modeEntry.value.value !== "string")
    return undefined;
  const mode = String(modeEntry.value.value);
  const weakKeys = mode.includes("k");
  const weakValues = mode.includes("v");
  if (weakKeys && weakValues) return "all";
  if (weakKeys) return "ephemeron";
  if (weakValues) return "values";
  return undefined;
}

function readTableMainPositions(address: number): Map<number, number> {
  const positions = new Map<number, number>();
  if (!moduleInstance) return positions;
  let offset = 0;
  for (let page = 0; page < 4; page++) {
    try {
      const raw = decode<{
        error?: string;
        nodes?: { entries?: Array<{ index: number; mainPosition: number }>; truncated: boolean; shown: number };
      }>(moduleInstance._viz_inspect_table_json(address, 0, offset, 64));
      if (raw.error || !raw.nodes) break;
      for (const entry of raw.nodes.entries ?? []) {
        if (entry.mainPosition >= 0) positions.set(entry.index, entry.mainPosition);
      }
      if (!raw.nodes.truncated || raw.nodes.shown <= 0) break;
      offset += raw.nodes.shown;
    } catch {
      break;
    }
  }
  return positions;
}

function decodeTableEntries(tableAddress: number, ledger: BlockLedger, limit = MAX_OBJECT_ENTRIES): {
  entries: TableLogicalEntry[];
  truncated: boolean;
  asize: number;
  nodeCount: number;
} {
  const tableLayout = requireStruct("Table");
  const valueLayout = requireStruct("Value");
  const nodeLayout = requireStruct("Node");
  const valueSize = valueLayout.size;
  const nodeSize = nodeLayout.size;
  const flags = readU8(tableAddress + (tableLayout.fields.flags ?? 6));
  const lsizenode = readU8(tableAddress + (tableLayout.fields.lsizenode ?? 7));
  const asize = readU32(tableAddress + (tableLayout.fields.asize ?? 8));
  const arrayAddress = readU32(tableAddress + (tableLayout.fields.array ?? 12));
  const nodeAddress = readU32(tableAddress + (tableLayout.fields.node ?? 16));
  const dummyNode = (flags & 0x40) !== 0;
  const nodeCount = dummyNode ? 0 : (1 << lsizenode);
  const entries: TableLogicalEntry[] = [];
  let truncated = false;
  const maxArrayScan = Math.min(asize, 4096);
  const maxNodeScan = Math.min(nodeCount, 4096);
  if (asize > maxArrayScan) truncated = true;
  if (nodeCount > maxNodeScan) truncated = true;
  if (arrayAddress) {
    for (let index = 0; index < maxArrayScan; index++) {
      if (entries.length >= limit) { truncated = true; break; }
      const tagAddress = arrayAddress + 4 + index;
      const valueAddress = arrayAddress - (index + 1) * valueSize;
      const tt = readU8(tagAddress);
      if ((tt & 0x0f) === 0) continue;
      const keyTValue = encodeObservedInteger(index + 1);
      const decoded = decodeTValueParts(valueAddress, tt, ledger);
      const entry: TableLogicalEntry = {
        key: keyTValue,
        value: decoded.observed,
        storage: "array",
        index,
        rawKeyAddress: 0,
        rawKeyTT: 3,
        rawKeyValueAddress: 0,
        rawValueAddress: valueAddress,
        rawValueTT: tt,
        rawValueCollectable: decoded.collectable ? decoded.objectAddress : undefined,
      };
      entries.push(entry);
    }
  }
  if (nodeAddress && maxNodeScan > 0) {
    const keyTTField = nodeLayout.fields["u.key_tt"] ?? 9;
    const keyValField = nodeLayout.fields["u.key_val"] ?? 16;
    const valueField = nodeLayout.fields["i_val.value_"] ?? 0;
    const valueTTField = nodeLayout.fields["i_val.tt_"] ?? 8;
    for (let index = 0; index < maxNodeScan; index++) {
      if (entries.length >= limit) { truncated = true; break; }
      const node = nodeAddress + index * nodeSize;
      const valueTT = readU8(node + valueTTField);
      if ((valueTT & 0x0f) === 0) continue;
      const keyTT = readU8(node + keyTTField);
      if (keyTT === 12) continue;
      if ((keyTT & 0x0f) === 0) continue;
      const key = decodeTValueParts(node + keyValField, keyTT, ledger);
      const value = decodeTValueParts(node + valueField, valueTT, ledger);
      entries.push({
        key: key.observed,
        value: value.observed,
        storage: "hash",
        index,
        nodeIndex: index,
        rawKeyAddress: node + keyValField,
        rawKeyTT: keyTT,
        rawKeyValueAddress: node + keyValField,
        rawValueAddress: node + valueField,
        rawValueTT: valueTT,
        rawKeyCollectable: key.collectable ? key.objectAddress : undefined,
        rawValueCollectable: value.collectable ? value.objectAddress : undefined,
      });
    }
  }
  return { entries, truncated, asize, nodeCount };
}

function encodeObservedInteger(value: number): LuaObservedValue {
  return { tag: "integer", value };
}

function observedKeyLabel(key: LuaObservedValue): string {
  if (key.tag === "string") return String(key.value);
  return String(key.value);
}

function readTableFieldValue(tableAddress: number, key: string | number, ledger: BlockLedger): {
  found: boolean;
  entry?: TableLogicalEntry;
} {
  const entries = decodeTableEntries(tableAddress, ledger, MAX_OBJECT_ENTRIES).entries;
  const expected = String(key);
  for (const entry of entries) {
    if (entry.key.value !== undefined && String(entry.key.value) === expected)
      return { found: true, entry };
  }
  return { found: false };
}

function decodeClosureEdges(address: number, tt: number, ledger: BlockLedger): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const variant = (tt & 0x3f);
  if (variant === 0x26) {
    const layout = requireStruct("CClosure");
    const n = readU8(address + (layout.fields.nupvalues ?? 6));
    const base = layout.fields.upvalue ?? 16;
    for (let index = 0; index < Math.min(n, 32); index++) {
      const decoded = decodeTValueAt(address + base + index * requireStruct("TValue").size, ledger);
      if (decoded.collectable && decoded.objectAddress)
        edges.push({ from: address, to: decoded.objectAddress, relationship: "capture",
          label: `C upvalue[${index}]`, value: decoded.observed });
    }
    return edges;
  }
  if (variant === 0x16) return edges;
  const layout = requireStruct("LClosure");
  const n = readU8(address + (layout.fields.nupvalues ?? 6));
  const proto = readU32(address + (layout.fields.p ?? 12));
  if (proto) edges.push({ from: address, to: proto, relationship: "prototype",
    label: "prototype", value: observedObjectValue(proto, ledger) });
  const upvals = layout.fields.upvals ?? 16;
  for (let index = 0; index < Math.min(n, 32); index++) {
    const upvalue = readU32(address + upvals + index * 4);
    if (upvalue) edges.push({ from: address, to: upvalue, relationship: "capture",
      label: `upvalue[${index}]`, value: observedObjectValue(upvalue, ledger) });
  }
  return edges;
}

function readUpvalueValue(address: number, ledger: BlockLedger): {
  observed: LuaObservedValue;
  open: boolean;
  stackPointer: number;
  target?: number;
} {
  const layout = requireStruct("UpVal");
  const vp = readU32(address + (layout.fields["v.p"] ?? 8));
  const open = vp !== address + (layout.fields["u.value.value_"] ?? 16);
  if (open) {
    const decoded = decodeTValueAt(vp, ledger);
    return { observed: decoded.observed, open: true, stackPointer: vp,
      target: decoded.collectable ? decoded.objectAddress : undefined };
  }
  const valueTT = readU8(address + (layout.fields["u.value.tt_"] ?? 24));
  const decoded = decodeTValueParts(address + (layout.fields["u.value.value_"] ?? 16), valueTT, ledger);
  return { observed: decoded.observed, open: false, stackPointer: vp,
    target: decoded.collectable ? decoded.objectAddress : undefined };
}

function decodeProtoEdges(address: number, ledger: BlockLedger): GraphEdge[] {
  const layout = requireStruct("Proto");
  const edges: GraphEdge[] = [];
  const source = readU32(address + (layout.fields.source ?? 76));
  if (source) edges.push({ from: address, to: source, relationship: "strong",
    label: "source", value: observedObjectValue(source, ledger) });
  const sizeK = readU32(address + (layout.fields.sizek ?? 16));
  const kPtr = readU32(address + (layout.fields.k ?? 48));
  if (kPtr) {
    const tvalueSize = requireStruct("TValue").size;
    for (let index = 0; index < Math.min(sizeK, 48); index++) {
      const decoded = decodeTValueAt(kPtr + index * tvalueSize, ledger);
      if (decoded.collectable && decoded.objectAddress)
        edges.push({ from: address, to: decoded.objectAddress, relationship: "strong",
          label: `K[${index}]`, value: decoded.observed });
    }
  }
  const sizeP = readU32(address + (layout.fields.sizep ?? 28));
  const pPtr = readU32(address + (layout.fields.p ?? 56));
  if (pPtr) {
    for (let index = 0; index < Math.min(sizeP, 32); index++) {
      const child = readU32(pPtr + index * 4);
      if (child) edges.push({ from: address, to: child, relationship: "prototype",
        label: `p[${index}]`, value: observedObjectValue(child, ledger) });
    }
  }
  return edges;
}

function decodeThreadEdges(address: number, ledger: BlockLedger): GraphEdge[] {
  const layout = requireStruct("lua_State");
  const edges: GraphEdge[] = [];
  const stack = readU32(address + (layout.fields["stack.p"] ?? 24));
  const top = readU32(address + (layout.fields["top.p"] ?? 8));
  if (stack && top > stack) {
    const slots = Math.min(Math.floor((top - stack) / requireStruct("StackValue").size), 256);
    for (let index = 0; index < slots; index++) {
      const decoded = decodeTValueAt(stack + index * requireStruct("StackValue").size, ledger);
      if (decoded.collectable && decoded.objectAddress)
        edges.push({ from: address, to: decoded.objectAddress, relationship: "strong",
          label: `stack[${index}]`, value: decoded.observed });
    }
  }
  const open = readU32(address + (layout.fields.openupval ?? 28));
  if (open) edges.push({ from: address, to: open, relationship: "strong",
    label: "openupval", value: observedObjectValue(open, ledger) });
  return edges;
}

function decodeObjectEdges(address: number, ledger: BlockLedger): {
  kind: string;
  references: LuaObjectRef[];
  edges: GraphEdge[];
  entries?: LuaObjectInspection["entries"];
  truncated: boolean;
  weakMode?: "keys" | "values" | "all" | "ephemeron";
  value?: LuaObservedValue;
} {
  const block = ledger.liveByObjectAddress.get(address) ?? ledger.liveByAddress.get(address);
  if (!block) throw new Error("object is not live");
  const layout = structLayout("GCObject");
  const tt = readU8(address + (layout?.fields.tt ?? 4));
  const kind = objectKindFromBlock(block, tt);
  const edges: GraphEdge[] = [];
  let entries: LuaObjectInspection["entries"] | undefined;
  let truncated = false;
  let weakMode: "keys" | "values" | "all" | "ephemeron" | undefined;
  let value: LuaObservedValue | undefined;
  if (kind === "table") {
    weakMode = tableWeakMode(address, ledger);
    const tableLayout = requireStruct("Table");
    const metatable = readU32(address + (tableLayout.fields.metatable ?? 20));
    if (metatable) edges.push({ from: address, to: metatable, relationship: "metatable",
      label: "metatable", value: observedObjectValue(metatable, ledger) });
    const decoded = decodeTableEntries(address, ledger, MAX_OBJECT_ENTRIES);
    const mainPositions = readTableMainPositions(address);
    entries = [];
    truncated = decoded.truncated;
    for (const entry of decoded.entries) {
      const mainPosition = entry.storage === "hash" ? mainPositions.get(entry.index) : undefined;
      entries.push({
        key: entry.key,
        value: entry.value,
        storage: entry.storage,
        ...(entry.nodeIndex !== undefined ? { nodeIndex: entry.nodeIndex } : {}),
        ...(mainPosition !== undefined ? { mainPosition } : {}),
      });
      if (entry.key.objectAddress) {
        const keyRelationship: LuaObjectRef["relationship"] =
          weakMode === "keys" || weakMode === "ephemeron" || weakMode === "all" ? "weak" : "strong";
        edges.push({ from: address, to: entry.key.objectAddress, relationship: keyRelationship,
          label: `key ${observedKeyLabel(entry.key)}`, value: entry.key });
      }
      if (entry.value.objectAddress) {
        const valueRelationship: LuaObjectRef["relationship"] =
          weakMode === "values" || weakMode === "all" ? "weak"
            : weakMode === "keys" || weakMode === "ephemeron" ? "ephemeron" : "strong";
        edges.push({ from: address, to: entry.value.objectAddress, relationship: valueRelationship,
          label: `value ${observedKeyLabel(entry.key)}`, value: entry.value });
      }
    }
  }
  else if (kind === "closure" || kind === "cclosure") {
    edges.push(...decodeClosureEdges(address, tt, ledger));
    const layoutL = kind === "closure" ? structLayout("LClosure") : structLayout("CClosure");
    if (layoutL) {
      entries = [];
      const n = readU8(address + (layoutL.fields.nupvalues ?? 6));
      if (kind === "closure") {
        const upvals = layoutL.fields.upvals ?? 16;
        for (let index = 0; index < Math.min(n, 32); index++) {
          const upvalue = readU32(address + upvals + index * 4);
          if (upvalue) entries.push({
            key: { tag: "string", value: `upvalue[${index}]` },
            value: observedObjectValue(upvalue, ledger),
            storage: "upvalue",
          });
        }
      }
      else {
        const base = layoutL.fields.upvalue ?? 16;
        const tvalueSize = requireStruct("TValue").size;
        for (let index = 0; index < Math.min(n, 32); index++) {
          const decoded = decodeTValueAt(address + base + index * tvalueSize, ledger);
          entries.push({
            key: { tag: "string", value: `upvalue[${index}]` },
            value: decoded.observed,
            storage: "upvalue",
          });
        }
      }
    }
    value = observedObjectValue(address, ledger);
  }
  else if (kind === "upvalue") {
    const upvalue = readUpvalueValue(address, ledger);
    value = upvalue.observed;
    if (upvalue.target)
      edges.push({ from: address, to: upvalue.target, relationship: "strong",
        label: upvalue.open ? "open stack value" : "closed value", value: upvalue.observed });
  }
  else if (kind === "proto") {
    edges.push(...decodeProtoEdges(address, ledger));
  }
  else if (kind === "thread") {
    edges.push(...decodeThreadEdges(address, ledger));
    value = observedObjectValue(address, ledger);
    const layout = requireStruct("lua_State");
    const stack = readU32(address + (layout.fields["stack.p"] ?? 24));
    const top = readU32(address + (layout.fields["top.p"] ?? 8));
    if (stack && top > stack) {
      const slotSize = requireStruct("StackValue").size;
      const slots = Math.min(Math.floor((top - stack) / slotSize), 128);
      entries = [];
      for (let index = 0; index < slots; index++) {
        const decoded = decodeTValueAt(stack + index * slotSize, ledger);
        if (decoded.observed.tag === "nil") continue;
        entries.push({
          key: { tag: "integer", value: index },
          value: decoded.observed,
          storage: "array",
        });
      }
    }
  }
  else if (kind === "string") {
    const valueDecoded = decodeTValuePartsFromObjectString(address, ledger);
    value = valueDecoded;
  }
  else if (kind === "userdata") {
    const layout = requireStruct("Udata");
    const metatable = readU32(address + (layout.fields.metatable ?? 20));
    if (metatable) edges.push({ from: address, to: metatable, relationship: "metatable",
      label: "metatable", value: observedObjectValue(metatable, ledger) });
    value = observedObjectValue(address, ledger);
  }
  else {
    value = observedObjectValue(address, ledger);
  }
  const references: LuaObjectRef[] = [];
  const seen = new Set<string>();
  for (const edge of edges) {
    if (references.length >= MAX_OBJECT_REFERENCES) { truncated = true; break; }
    const key = `${edge.to}:${edge.relationship}:${edge.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const targetBlock = ledger.liveByObjectAddress.get(edge.to) ?? ledger.liveByAddress.get(edge.to);
    const targetTT = readU8(edge.to + (structLayout("GCObject")?.fields.tt ?? 4));
    const targetKind = objectKindFromBlock(targetBlock, targetTT);
    references.push({
      objectId: objectIdForAddress(edge.to, ledger) ?? `mem-${edge.to.toString(16)}`,
      address: edge.to,
      kind: targetKind,
      label: edge.label,
      relationship: edge.relationship,
      source: edge.label,
      ...(edge.value ? { value: edge.value } : {}),
    });
  }
  return { kind, references, edges, entries, truncated, weakMode, value };
}

function decodeTValuePartsFromObjectString(address: number, ledger: BlockLedger): LuaObservedValue {
  const layout = requireStruct("TString");
  const shrlen = readI8(address + (layout.fields.shrlen ?? 7));
  const length = shrlen >= 0 ? shrlen : readU32(address + (layout.fields["u.lnglen"] ?? 12));
  const contents = shrlen >= 0
    ? address + (layout.fields.contents ?? 16)
    : readU32(address + (layout.fields.contents ?? 16));
  const preview = Math.min(length, 120);
  const text = new TextDecoder().decode(readBytes(contents, preview));
  const observed: LuaObservedValue = {
    tag: "string",
    value: text,
    objectAddress: address,
    ...(preview < length ? { truncated: true } : {}),
  };
  const id = objectIdForAddress(address, ledger);
  if (id) observed.objectId = id;
  return observed;
}

function readMainThread(): number | undefined {
  if (mainThreadAddress) return mainThreadAddress;
  if (!moduleInstance) return undefined;
  try {
    const threads = decode<{ threads: Array<{ address: number; isMain: boolean }> }>(
      moduleInstance._viz_get_threads_json()).threads;
    const main = threads.find((thread) => thread.isMain);
    if (main) mainThreadAddress = main.address;
    return mainThreadAddress;
  } catch {
    return undefined;
  }
}

function rootReferences(ledger: BlockLedger, snapshot: LuaSnapshot): Array<{
  address: number;
  label: string;
  value?: LuaObservedValue;
}> {
  const roots: Array<{ address: number; label: string; value?: LuaObservedValue }> = [];
  const seen = new Set<string>();
  const push = (address: number, label: string, value?: LuaObservedValue) => {
    if (!address || seen.has(label + ':' + address)) return;
    if (!ledger.liveByObjectAddress.has(address) && !ledger.liveByAddress.has(address)) return;
    seen.add(label + ':' + address);
    roots.push({ address, label, value });
  };
  const liveTop = snapshot.stackTopSlot ?? snapshot.stackDisplayEnd ?? snapshot.stack.length;
  for (const slot of snapshot.stack) {
    if (!slot.address || slot.slot >= liveTop) continue;
    const decoded = decodeTValueAt(slot.address, ledger);
    if (decoded.collectable && decoded.objectAddress)
      push(decoded.objectAddress, `stack[${slot.slot}]`, decoded.observed);
  }
  const main = readMainThread();
  if (main) {
    const stateLayout = structLayout("lua_State");
    const globalLayout = structLayout("global_State");
    const g = readU32(main + (stateLayout?.fields.l_G ?? 12));
    if (g && globalLayout) {
      const registryAddress = g + (globalLayout.fields.l_registry ?? 40);
      const registry = decodeTValueAt(registryAddress, ledger);
      if (registry.collectable && registry.objectAddress)
        push(registry.objectAddress, "G->l_registry", registry.observed);
    }
  }
  return roots;
}

function retainingRootPath(
  targetAddress: number,
  roots: Array<{ address: number; label: string; value?: LuaObservedValue }>,
  ledger: BlockLedger,
): LuaObjectRef[] | undefined {
  const parent = new Map<number, {
    previous: number | undefined;
    edge?: GraphEdge;
    root?: { label: string; value?: LuaObservedValue };
  }>();
  const queue: number[] = [];
  for (const root of roots) {
    if (root.address === targetAddress) {
      const block = ledger.liveByObjectAddress.get(root.address) ?? ledger.liveByAddress.get(root.address);
      const tt = readU8(root.address + (structLayout("GCObject")?.fields.tt ?? 4));
      return [{
        objectId: objectIdForAddress(root.address, ledger) ?? `mem-${root.address.toString(16)}`,
        address: root.address,
        kind: objectKindFromBlock(block, tt),
        label: root.label,
        relationship: "root",
        source: root.label,
        ...(root.value ? { value: root.value } : {}),
      }];
    }
    if (parent.has(root.address)) continue;
    parent.set(root.address, { previous: undefined, root: { label: root.label, value: root.value } });
    queue.push(root.address);
  }
  let visited = 0;
  while (queue.length && visited < MAX_OBJECT_GRAPH_NODES) {
    const address = queue.shift()!;
    visited++;
    if (!(ledger.liveByObjectAddress.has(address) || ledger.liveByAddress.has(address))) continue;
    let decoded: ReturnType<typeof decodeObjectEdges>;
    try {
      decoded = decodeObjectEdges(address, ledger);
    } catch {
      continue;
    }
    for (const edge of decoded.edges) {
      if (edge.relationship === "weak" || edge.relationship === "ephemeron") continue;
      if (!(ledger.liveByObjectAddress.has(edge.to) || ledger.liveByAddress.has(edge.to))) continue;
      if (!parent.has(edge.to)) {
        parent.set(edge.to, { previous: address, edge });
        queue.push(edge.to);
      }
    }
  }
  if (!parent.has(targetAddress)) return undefined;
  const reversed: LuaObjectRef[] = [];
  let cursor: number | undefined = targetAddress;
  let guard = 0;
  while (cursor !== undefined && guard++ < MAX_OBJECT_GRAPH_NODES + 2) {
    const info = parent.get(cursor);
    if (!info) break;
    if (info.root) {
      const block = ledger.liveByObjectAddress.get(cursor) ?? ledger.liveByAddress.get(cursor);
      const tt = readU8(cursor + (structLayout("GCObject")?.fields.tt ?? 4));
      reversed.push({
        objectId: objectIdForAddress(cursor, ledger) ?? `mem-${cursor.toString(16)}`,
        address: cursor,
        kind: objectKindFromBlock(block, tt),
        label: info.root.label,
        relationship: "root",
        source: info.root.label,
        ...(info.root.value ? { value: info.root.value } : {}),
      });
      break;
    }
    const edge = info.edge!;
    const block = ledger.liveByObjectAddress.get(cursor) ?? ledger.liveByAddress.get(cursor);
    const tt = readU8(cursor + (structLayout("GCObject")?.fields.tt ?? 4));
    reversed.push({
      objectId: objectIdForAddress(cursor, ledger) ?? `mem-${cursor.toString(16)}`,
      address: cursor,
      kind: objectKindFromBlock(block, tt),
      label: edge.label,
      relationship: edge.relationship,
      source: edge.label,
      ...(edge.value ? { value: edge.value } : {}),
    });
    cursor = info.previous;
  }
  reversed.reverse();
  if (reversed.length && reversed[reversed.length - 1].address === targetAddress)
    return reversed;
  return undefined;
}

function inspectObjectGraph(targetAddress: number, targetDecoded: ReturnType<typeof decodeObjectEdges>,
                              snapshot: LuaSnapshot, ledger: BlockLedger) {
  const roots = rootReferences(ledger, snapshot);
  const parent = new Map<number, { previous: number | undefined; edge?: GraphEdge; root?: { label: string; value?: LuaObservedValue } }>();
  const incoming: LuaObjectRef[] = [];
  const queue: number[] = [];
  let truncated = false;
  let rootPath: LuaObjectRef[] | undefined;
  for (const root of roots) {
    if (root.address === targetAddress) {
      const targetBlock = ledger.liveByObjectAddress.get(root.address) ?? ledger.liveByAddress.get(root.address);
      const rootTT = readU8(root.address + (structLayout("GCObject")?.fields.tt ?? 4));
      const rootRef: LuaObjectRef = {
        objectId: objectIdForAddress(root.address, ledger) ?? `mem-${root.address.toString(16)}`,
        address: root.address,
        kind: objectKindFromBlock(targetBlock, rootTT),
        label: root.label,
        relationship: "root",
        source: root.label,
        ...(root.value ? { value: root.value } : {}),
      };
      if (incoming.length < MAX_OBJECT_REFERENCES &&
          !incoming.some((entry) => entry.relationship === "root" && entry.source === root.label))
        incoming.push(rootRef);
    }
    if (parent.has(root.address)) continue;
    parent.set(root.address, { previous: undefined, root: { label: root.label, value: root.value } });
    queue.push(root.address);
  }
  const visited = new Set<number>();
  const hierarchyEdges: GraphEdge[] = [];
  let nodes = 0;
  while (queue.length) {
    if (visited.size >= MAX_OBJECT_GRAPH_NODES) { truncated = true; break; }
    const address = queue.shift()!;
    if (visited.has(address)) continue;
    visited.add(address);
    nodes++;
    if (nodes > MAX_OBJECT_GRAPH_NODES) { truncated = true; break; }
    if (address === targetAddress) continue;
    if (!ledger.liveByObjectAddress.has(address) && !ledger.liveByAddress.has(address)) continue;
    let decoded: ReturnType<typeof decodeObjectEdges>;
    try {
      decoded = decodeObjectEdges(address, ledger);
    } catch {
      continue;
    }
    for (const edge of decoded.edges) {
      if (edge.to === targetAddress) {
        const source = observedObjectValue(address, ledger);
        hierarchyEdges.push(edge);
        const sourceRef: LuaObjectRef = {
          objectId: objectIdForAddress(address, ledger) ?? `mem-${address.toString(16)}`,
          address,
          kind: decoded.kind,
          label: edge.label,
          relationship: edge.relationship,
          source: edge.label,
          ...(source ? { value: source } : {}),
        };
        if (incoming.length < MAX_OBJECT_REFERENCES) {
          if (!incoming.some((entry) => entry.address === address && entry.source === sourceRef.source))
            incoming.push(sourceRef);
        }
        else
          truncated = true;
      }
      if (!parent.has(edge.to) && (ledger.liveByObjectAddress.has(edge.to) || ledger.liveByAddress.has(edge.to))) {
        parent.set(edge.to, { previous: address, edge });
        queue.push(edge.to);
      }
    }
  }
  rootPath = retainingRootPath(targetAddress, roots, ledger);
  return { rootPath, incoming, truncated, roots };
}

function inspectObjectAt(address: number, ledger: BlockLedger, snapshot: LuaSnapshot): LuaObjectInspection {
  const decoded = decodeObjectEdges(address, ledger);
  const graph = inspectObjectGraph(address, decoded, snapshot, ledger);
  const gcLayout = structLayout("GCObject");
  const marked = readU8(address + (gcLayout?.fields.marked ?? 5));
  const white = (marked & 0x18) !== 0;
  const black = !white && (marked & 0x20) !== 0;
  const color: "white" | "gray" | "black" = white ? "white" : black ? "black" : "gray";
  const ageNames = ["new", "survival", "old0", "old1", "old", "touched1", "touched2", "invalid"];
  const age = ageNames[marked & 7] ?? "invalid";
  const block = ledger.liveByObjectAddress.get(address) ?? ledger.liveByAddress.get(address)!;
  const outgoing = decoded.references;
  return {
    objectId: blockIdFor(block),
    address,
    kind: decoded.kind,
    label: `${decoded.kind} @0x${address.toString(16).padStart(8, "0")}`,
    value: decoded.value ?? observedObjectValue(address, ledger),
    ...(decoded.entries ? { entries: decoded.entries } : {}),
    references: outgoing,
    incoming: graph.incoming,
    ...(graph.rootPath ? { rootPath: graph.rootPath } : {}),
    gc: {
      color,
      age,
      marked,
      ...(decoded.weakMode ? { weakMode: decoded.weakMode } : {}),
      finalizable: (marked & 0x40) !== 0,
      ...(block.freed ? { freedStep: block.freed } : {}),
    },
    ...(decoded.truncated || graph.truncated ? { truncated: true } : {}),
  };
}

function resolveObjectRequest(request: { address?: number; objectId?: string }): {
  address?: number;
  error?: string;
  ledger: BlockLedger;
} {
  const ledger = refreshLedger();
  if (request.objectId !== undefined) {
    const block = ledger.byId.get(request.objectId);
    if (!block) return { ledger, error: `unknown object identity ${request.objectId}` };
    if (block.freed !== 0)
      return { ledger, error: `object ${request.objectId} was freed at step ${block.freed}; it is no longer inspectable` };
    return { ledger, address: ledger.objectAddressByBlockId.get(blockIdFor(block)) ?? block.address };
  }
  if (request.address !== undefined) {
    const address = request.address >>> 0;
    const liveObject = ledger.liveByObjectAddress.get(address);
    if (liveObject) return { ledger, address };
    const liveBlock = ledger.liveByAddress.get(address);
    if (liveBlock) {
      return {
        ledger,
        address: ledger.objectAddressByBlockId.get(blockIdFor(liveBlock)) ?? liveBlock.address,
      };
    }
    const stale = ledger.latestByAddress.get(request.address >>> 0);
    if (stale)
      return { ledger, error: `address 0x${(request.address >>> 0).toString(16)} belongs to freed object ${blockIdFor(stale)} (freed step ${stale.freed}); address reuse is a different identity` };
    return { ledger, error: `address 0x${(request.address >>> 0).toString(16)} is not a live allocation` };
  }
  return { ledger, error: "INSPECT_OBJECT requires an address or objectId" };
}


type HistoryRecord = {
  atStep: number;
  step: number;
  seq: number;
  transitionId?: string;
  change?: LuaChange;
  trace?: LuaTrace;
  subjectIds?: string[];
  traceCategory?: string;
  traceName?: string;
  traceHook?: number;
};

let historyChanges: HistoryRecord[] = [];
let historyEvents: HistoryRecord[] = [];
let historySequence = 0;
let historyLastTransitionStep: number | undefined;
let historyLastTransitionId: string | undefined;
let historyGaps: Array<{ from: number; to: number }> = [];
let historyEvicted = false;
let activationByFrame = new Map<number, string>();

function resetHistory() {
  historyChanges = [];
  historyEvents = [];
  historySequence = 0;
  historyLastTransitionStep = undefined;
  historyLastTransitionId = undefined;
  historyGaps = [];
  historyEvicted = false;
  activationByFrame = new Map();
}

function recordActivationMap(transition: LuaTransition | undefined) {
  if (!transition) return;
  if (transition.frameAddress !== null && transition.activation) {
    activationByFrame.set(transition.frameAddress, transition.activation);
  }
  for (const change of transition.changes) {
    if (change.frameAddress !== undefined && change.activation)
      activationByFrame.set(change.frameAddress, change.activation);
  }
}

function truncateHistoryFromStep(step: number) {
  historyChanges = historyChanges.filter((entry) => entry.atStep < step);
  historyEvents = historyEvents.filter((entry) => entry.atStep < step);
  historyGaps = historyGaps.filter((gap) => gap.to < step);
  const retainedSteps = historyChanges.map((entry) => entry.atStep)
    .concat(historyEvents.map((entry) => entry.atStep));
  historyLastTransitionStep = retainedSteps.length ? Math.max(...retainedSteps) : undefined;
  historyLastTransitionId = undefined;
}

function appendChangeHistory(transition: LuaTransition | undefined, atStep: number) {
  if (!transition) return;
  if (transition.id === historyLastTransitionId && atStep === historyLastTransitionStep)
    return;
  historyLastTransitionId = transition.id;
  const grouped = transition.kind === "line" || transition.kind === "run";
  const coverageStart = grouped ? transition.fromStep : atStep;
  if (historyLastTransitionStep !== undefined) {
    if (atStep < historyLastTransitionStep) {
      truncateHistoryFromStep(atStep);
    }
    else if (coverageStart > historyLastTransitionStep + 1) {
      historyGaps.push({ from: historyLastTransitionStep + 1, to: coverageStart - 1 });
      if (historyGaps.length > 64) historyGaps.shift();
    }
  }
  if (historyLastTransitionStep === undefined || atStep > historyLastTransitionStep)
    historyLastTransitionStep = atStep;
  for (const change of transition.changes) {
    historyChanges.push({
      atStep,
      step: atStep,
      seq: ++historySequence,
      transitionId: transition.id,
      change,
    });
  }
  while (historyChanges.length > MAX_HISTORY_CHANGES) {
    historyChanges.shift();
    historyEvicted = true;
  }
  recordActivationMap(transition);
}

function traceSubjectIds(trace: LuaTrace, ledger: BlockLedger): string[] {
  const ids = new Set<string>();
  const isFreeTrace = (trace.category === "alloc" && trace.name === "free") ||
    (trace.category === "gc" && trace.name === "sweep-free");
  for (const address of [trace.subject, trace.aux]) {
    if (!address) continue;
    if (isFreeTrace) {
      let best: LuaBlock | undefined;
      let bestId = -1;
      for (const block of ledger.blocks) {
        if (block.address !== address || block.freed === 0) continue;
        const numericId = Number(block.id?.replace(/^b/, "") ?? 0);
        if (numericId > bestId) { best = block; bestId = numericId; }
      }
      if (best) { ids.add(blockIdFor(best)); continue; }
    }
    const block = ledger.liveByAddress.get(address) ?? ledger.latestByAddress.get(address);
    if (block) ids.add(blockIdFor(block));
  }
  return [...ids];
}

function appendEventHistory(traces: LuaTrace[], atStep: number, ledger: BlockLedger) {
  for (const trace of traces) {
    const eventAtStep = trace.step <= atStep ? trace.step : atStep;
    historyEvents.push({
      atStep: eventAtStep,
      step: trace.step,
      seq: ++historySequence,
      trace,
      subjectIds: traceSubjectIds(trace, ledger),
      traceCategory: trace.category,
      traceName: trace.name,
      traceHook: trace.hook,
    });
  }
  while (historyEvents.length > MAX_HISTORY_EVENTS) {
    historyEvents.shift();
    historyEvicted = true;
  }
}

function historySummary(snapshotStep: number) {
  let earliestStep = historyChanges[0]?.atStep ?? historyEvents[0]?.atStep ?? snapshotStep;
  let latestStep = earliestStep;
  for (const records of [historyChanges, historyEvents]) {
    for (const { atStep } of records) {
      if (atStep < earliestStep) earliestStep = atStep;
      if (atStep > latestStep) latestStep = atStep;
    }
  }
  return {
    earliestStep,
    latestStep,
    changes: historyChanges.length,
    events: historyEvents.length,
  };
}

function historySubjectMatches(record: HistoryRecord, subject: string | number | undefined, isChange: boolean): boolean {
  if (subject === undefined || subject === "") return true;
  const text = String(subject);
  if (isChange) {
    const change = record.change!;
    if (typeof subject === "number") {
      return change.subject === subject || change.register === subject ||
        change.frameAddress === subject || change.thread === subject;
    }
    return String(change.subject) === text || change.objectId === text ||
      change.local === text || change.field === text;
  }
  const trace = record.trace!;
  if (typeof subject === "number")
    return trace.subject === subject || trace.aux === subject || trace.hook === subject ||
      trace.arg0 === subject || trace.arg1 === subject;
  return (record.subjectIds ?? []).includes(text) || trace.name === text || trace.category === text;
}

function historyKindMatches(record: HistoryRecord, kind: string | undefined, isChange: boolean): boolean {
  if (!kind) return true;
  const normalized = kind.toLowerCase();
  if (isChange) {
    const change = record.change!;
    return change.kind === normalized || change.field === normalized ||
      change.label.toLowerCase().includes(normalized);
  }
  const trace = record.trace!;
  if (trace.category.toLowerCase() === normalized || trace.name.toLowerCase() === normalized)
    return true;
  if (normalized === "allocation" || normalized === "alloc")
    return trace.category === "alloc" && (trace.name === "alloc" || trace.name === "realloc");
  if (normalized === "free")
    return (trace.category === "alloc" && trace.name === "free") ||
      (trace.category === "gc" && trace.name === "sweep-free");
  if (normalized === "gc") return trace.category === "gc";
  if (normalized === "upvalue") return trace.category === "upvalue";
  if (normalized === "table") return trace.category === "table" || trace.rehash !== undefined;
  if (normalized === "resize" || normalized === "rehash") return trace.rehash !== undefined;
  if (normalized === "collision" || normalized === "brent")
    return trace.category === "table" &&
      ["brent-displace", "move-collision", "chain-link", "free-position", "main-position"].includes(trace.name);
  if (normalized === "metamethod") return trace.category === "metamethod";
  if (normalized === "weak-clear" || normalized === "weak")
    return trace.name.startsWith("weak-clear") || trace.category === "gc" && trace.name.includes("weak");
  if (normalized === "call")
    return trace.category === "call" && (trace.name === "push-frame" || trace.name === "tail-call");
  if (normalized === "return")
    return trace.category === "call" && trace.name === "pop-frame";
  if (normalized === "tail-call" || normalized === "tailcall")
    return trace.category === "call" && trace.name === "tail-call";
  if (normalized === "yield" || normalized === "resume")
    return trace.category === "coroutine" && trace.name === normalized;
  if (normalized === "error") return trace.category === "error";
  return trace.name.toLowerCase().includes(normalized) || trace.category.toLowerCase().includes(normalized);
}

function queryHistory(request: { scope: "changes" | "events"; subject?: string | number; kind?: string; offset: number; limit: number }, snapshotStep: number): LuaHistoryPage {
  const isChange = request.scope === "changes";
  const source = isChange ? historyChanges : historyEvents;
  const filtered = source.filter((record) =>
    historySubjectMatches(record, request.subject, isChange) &&
    historyKindMatches(record, request.kind, isChange));
  const offset = Number.isFinite(request.offset) ? Math.max(0, Math.trunc(request.offset)) : 0;
  const limit = Number.isFinite(request.limit) ? Math.max(1, Math.min(128, Math.trunc(request.limit))) : 128;
  const entries: LuaHistoryEntry[] = filtered.slice(offset, offset + limit).map((record) => isChange
    ? { step: record.step, transitionId: record.transitionId, change: record.change }
    : { step: record.step, trace: record.trace });
  let unavailable: string | undefined;
  if (historyEvicted) unavailable = "older history was evicted by bounded retention";
  else if (historyGaps.length)
    unavailable = `history has gaps at steps ${historyGaps.slice(-4).map((gap) => (gap.from === gap.to ? String(gap.from) : `${gap.from}-${gap.to}`)).join(", ")}`;
  if (offset > filtered.length && filtered.length > 0)
    unavailable = "requested history offset is beyond retained observations";
  const records = historyChanges.concat(historyEvents);
  const earliestStep = records.length ? Math.min(...records.map((entry) => entry.atStep)) : snapshotStep;
  const latestStep = records.length ? Math.max(...records.map((entry) => entry.atStep)) : snapshotStep;
  return {
    scope: request.scope,
    offset,
    total: filtered.length,
    entries,
    earliestStep,
    latestStep,
    ...(unavailable ? { unavailable } : {}),
  };
}

function flattenProtos(items: LuaProto[]): LuaProto[] {
  const result: LuaProto[] = [];
  const visit = (list: LuaProto[]) => {
    for (const item of list) {
      result.push(item);
      if (item.children) visit(item.children);
    }
  };
  visit(items);
  return result;
}

function findProto(address: number | undefined): LuaProto | undefined {
  if (address === undefined) return undefined;
  return flattenProtos(proto).find((item) => item.address === address);
}

function currentLuaFrame(snapshot: LuaSnapshot): LuaSnapshot["callInfos"][number] | undefined {
  return snapshot.callInfos.find((frame) => frame.current && frame.isLua) ??
    [...snapshot.callInfos].reverse().find((frame) => frame.isLua);
}

function activeLocalsAt(proto: LuaProto | undefined, pc: number) {
  if (!proto) return [];
  return proto.locals.filter((local) => local.startPc <= pc && pc < local.endPc);
}

function localRegisterIndex(proto: LuaProto | undefined, pc: number, name: string): number | undefined {
  const index = activeLocalsAt(proto, pc).findIndex((local) => local.name === name);
  return index >= 0 ? index : undefined;
}

type ResolvedWatch =
  | {
      kind: "register" | "local";
      frameAddress: number;
      activation?: string;
      protoAddress: number;
      register: number;
      local?: string;
      initial: LuaObservedValue;
    }
  | {
      kind: "upvalue";
      objectId: string;
      address: number;
      initial: LuaObservedValue;
    }
  | {
      kind: "field";
      objectId: string;
      address: number;
      key: string | number;
      fieldKey: string;
      initial: LuaObservedValue;
    };

function resolveNamedUpvalue(
  snapshot: LuaSnapshot,
  ledger: BlockLedger,
  name: string,
  preferredFrame: LuaSnapshot["callInfos"][number] | undefined,
  protoAddress: number | undefined,
): { objectId: string; address: number; observed: LuaObservedValue } | undefined {
  const candidates: number[] = [];
  const seenClosures = new Set<number>();
  const closureLayout = requireStruct("LClosure");
  const tvalueSize = requireStruct("TValue").size;
  const considerClosure = (closureAddress: number) => {
    if (!closureAddress || seenClosures.has(closureAddress)) return;
    seenClosures.add(closureAddress);
    const block = ledger.liveByObjectAddress.get(closureAddress) ??
      ledger.liveByAddress.get(closureAddress);
    const tt = readU8(closureAddress + (structLayout("GCObject")?.fields.tt ?? 4));
    if (objectKindFromBlock(block, tt) !== "closure") return;
    const closureProto = readU32(closureAddress + (closureLayout.fields.p ?? 12));
    if (protoAddress !== undefined && closureProto !== protoAddress) return;
    const protoItem = findProto(closureProto);
    if (!protoItem) return;
    for (let index = 0; index < protoItem.upvalues.length; index++) {
      if (protoItem.upvalues[index].name !== name) continue;
      const upvalueAddress = readU32(closureAddress +
        (closureLayout.fields.upvals ?? 16) + index * 4);
      if (!upvalueAddress) continue;
      const upvalueBlock = ledger.liveByObjectAddress.get(upvalueAddress) ??
        ledger.liveByAddress.get(upvalueAddress);
      if (upvalueBlock && upvalueBlock.freed === 0 && (upvalueBlock.tag & 0x0f) === 9)
        candidates.push(upvalueAddress);
    }
  };
  const frames = snapshot.callInfos.filter((frame) => frame.isLua);
  if (preferredFrame)
    frames.sort((left, right) => (left.address === preferredFrame.address ? -1 : 0) -
      (right.address === preferredFrame.address ? -1 : 0));
  for (const frame of frames) {
    const functionSlot = snapshot.stack.find((entry) => entry.slot === frame.funcSlot);
    if (!functionSlot) continue;
    const decoded = decodeTValueAt(functionSlot.address, ledger);
    if (decoded.collectable && decoded.objectAddress) considerClosure(decoded.objectAddress);
  }
  const liveTop = snapshot.stackTopSlot ?? snapshot.stackDisplayEnd ?? snapshot.stack.length;
  for (const slot of snapshot.stack) {
    if (slot.slot >= liveTop || !slot.address) continue;
    const decoded = decodeTValueAt(slot.address, ledger);
    if (decoded.collectable && decoded.objectAddress) considerClosure(decoded.objectAddress);
  }
  void tvalueSize;
  for (const address of candidates) {
    const block = ledger.liveByObjectAddress.get(address) ?? ledger.liveByAddress.get(address);
    if (!block || block.freed !== 0 || (block.tag & 0x0f) !== 9) continue;
    return {
      objectId: blockIdFor(block),
      address,
      observed: readUpvalueValue(address, ledger).observed,
    };
  }
  return undefined;
}

function resolveWatchAtStart(watch: LuaWatch, snapshot: LuaSnapshot, ledger: BlockLedger): {
  resolved?: ResolvedWatch;
  error?: string;
} {
  if (watch.kind === "register" || watch.kind === "local") {
    let frame = watch.frameAddress !== undefined
      ? snapshot.callInfos.find((entry) => entry.address === watch.frameAddress && entry.isLua)
      : watch.activation !== undefined
        ? snapshot.callInfos.find((entry) => entry.isLua &&
          activationByFrame.get(entry.address) === watch.activation)
        : currentLuaFrame(snapshot);
    if (frame && watch.activation !== undefined &&
        watch.frameAddress !== undefined &&
        activationByFrame.has(frame.address) &&
        activationByFrame.get(frame.address) !== watch.activation)
      frame = undefined;
    if (!frame) return { error: "watch frame activation is not active at this execution position" };
    const protoItem = findProto(watch.proto ?? frame.proto);
    if (!protoItem) return { error: "watch prototype is unavailable" };
    let register = watch.register;
    const localName = watch.local;
    if (register === undefined) {
      if (!localName) return { error: "register/local watch requires a register or local name" };
      register = localRegisterIndex(protoItem, frame.pc, localName);
      if (register === undefined)
        return { error: `local ${localName} is not active at frame PC ${frame.pc}` };
    }
    if (localName) {
      const active = activeLocalsAt(protoItem, frame.pc);
      if (active[register]?.name !== localName)
        return { error: `local ${localName} is not bound to R${register} at this position` };
    }
    const slotAddress = frame.baseSlot + register;
    const slot = snapshot.stack.find((entry) => entry.slot === slotAddress);
    if (!slot) return { error: `register R${register} is outside the captured stack window` };
    const decoded = decodeTValueAt(slot.address, ledger);
    const activation = watch.activation ?? activationByFrame.get(frame.address);
    return {
      resolved: {
        kind: watch.kind,
        frameAddress: frame.address,
        activation,
        protoAddress: protoItem.address,
        register,
        local: localName,
        initial: decoded.observed,
      },
    };
  }
  if (watch.kind === "upvalue") {
    let block: LuaBlock | undefined;
    if (watch.objectId === undefined && watch.objectAddress === undefined && watch.local) {
      const frame = watch.frameAddress !== undefined
        ? snapshot.callInfos.find((entry) => entry.address === watch.frameAddress && entry.isLua)
        : watch.activation !== undefined
          ? snapshot.callInfos.find((entry) => entry.isLua &&
            activationByFrame.get(entry.address) === watch.activation)
          : currentLuaFrame(snapshot);
      if (!frame) return { error: "upvalue watch frame is not active at this execution position" };
      const protoItem = findProto(watch.proto ?? frame.proto);
      if (!protoItem) return { error: "upvalue watch prototype is unavailable" };
      const upvalueIndex = protoItem.upvalues.findIndex((item) => item.name === watch.local);
      if (upvalueIndex < 0) {
        const fallback = resolveNamedUpvalue(snapshot, ledger, watch.local, frame, watch.proto);
        if (!fallback)
          return { error: `upvalue ${watch.local} is not declared by the active prototype or reachable closures` };
        return {
          resolved: {
            kind: "upvalue",
            objectId: fallback.objectId,
            address: fallback.address,
            initial: fallback.observed,
          },
        };
      }
      const functionSlot = snapshot.stack.find((entry) => entry.slot === frame.funcSlot);
      if (!functionSlot) return { error: "active closure slot is outside the captured stack window" };
      const closureValue = decodeTValueAt(functionSlot.address, ledger);
      if (!closureValue.collectable || !closureValue.objectAddress)
        return { error: "active frame does not reference a collectable closure" };
      const closureBlock = ledger.liveByObjectAddress.get(closureValue.objectAddress) ??
        ledger.liveByAddress.get(closureValue.objectAddress);
      const closureTT = readU8(closureValue.objectAddress + (structLayout("GCObject")?.fields.tt ?? 4));
      const closureKind = objectKindFromBlock(closureBlock, closureTT);
      if (closureKind !== "closure")
        return { error: "upvalue watch requires a Lua closure frame" };
      const closureLayout = requireStruct("LClosure");
      const upvalsBase = closureLayout.fields.upvals ?? 16;
      const upvalueAddress = readU32(closureValue.objectAddress + upvalsBase + upvalueIndex * 4);
      if (!upvalueAddress)
        return { error: `upvalue ${watch.local} is not present in the active closure` };
      block = ledger.liveByObjectAddress.get(upvalueAddress) ?? ledger.liveByAddress.get(upvalueAddress);
      if (!block || block.freed !== 0 || (block.tag & 0x0f) !== 9)
        return { error: `upvalue ${watch.local} does not resolve to a live upvalue allocation` };
      const current = readUpvalueValue(upvalueAddress, ledger);
      return {
        resolved: {
          kind: "upvalue",
          objectId: blockIdFor(block),
          address: upvalueAddress,
          initial: current.observed,
        },
      };
    }
    if (watch.objectId !== undefined) block = ledger.byId.get(watch.objectId);
    else if (watch.objectAddress !== undefined) {
      const objId = objectIdForAddress(watch.objectAddress, ledger);
      if (objId) block = ledger.byId.get(objId);
    }
    if (!block || block.freed !== 0)
      return { error: "upvalue watch subject is not a live object identity" };
    if ((block.tag & 0x0f) !== 9)
      return { error: "upvalue watch subject is not an upvalue allocation" };
    const current = readUpvalueValue(block.address, ledger);
    return {
      resolved: {
        kind: "upvalue",
        objectId: blockIdFor(block),
        address: block.address,
        initial: current.observed,
      },
    };
  }
  if (watch.kind === "field") {
    let block: LuaBlock | undefined;
    if (watch.objectId !== undefined) block = ledger.byId.get(watch.objectId);
    else if (watch.objectAddress !== undefined) {
      const objectId = objectIdForAddress(watch.objectAddress, ledger);
      if (objectId) block = ledger.byId.get(objectId);
    }
    if (!block || block.freed !== 0)
      return { error: "field watch subject is not a live object identity" };
    if ((block.tag & 0x0f) !== 5)
      return { error: "field watch subject is not a table" };
    if (watch.key === undefined || watch.key === null)
      return { error: "field watch requires a key" };
    const found = readTableFieldValue(block.address, watch.key, ledger);
    const current = found.entry ? found.entry.value : { tag: "nil", value: "nil" };
    return {
      resolved: {
        kind: "field",
        objectId: blockIdFor(block),
        address: block.address,
        key: watch.key,
        fieldKey: String(watch.key),
        initial: current,
      },
    };
  }
  return { error: `unsupported watch kind ${String(watch.kind)}` };
}

function observedValueDifferent(before: LuaObservedValue | undefined, after: LuaObservedValue | undefined): boolean {
  if (!before || !after) return before !== after;
  return before.tag !== after.tag || before.value !== after.value ||
    before.objectId !== after.objectId || before.objectAddress !== after.objectAddress;
}

function watchChangeMatches(resolved: ResolvedWatch, change: LuaChange): boolean {
  if (resolved.kind === "register" || resolved.kind === "local") {
    if (change.kind !== "register" || change.register !== resolved.register)
      return false;
    if (resolved.activation && change.activation && change.activation !== resolved.activation)
      return false;
    if (!resolved.activation && change.frameAddress !== undefined &&
        change.frameAddress !== resolved.frameAddress)
      return false;
    if (resolved.local && change.local && change.local !== resolved.local)
      return false;
    return observedValueDifferent(change.before, change.after);
  }
  if (resolved.kind === "upvalue") {
    if (change.kind !== "upvalue" || change.objectId !== resolved.objectId)
      return false;
    if (!change.before || !change.after) return false;
    if (!observedValueDifferent(change.before, change.after)) return false;
    return true;
  }
  if (!("fieldKey" in resolved)) return false;
  return change.kind === "object" && change.objectId === resolved.objectId &&
    change.field === resolved.fieldKey && observedValueDifferent(change.before, change.after);
}

function watchExpired(resolved: ResolvedWatch, snapshot: LuaSnapshot, ledger: BlockLedger): string | undefined {
  if (resolved.kind === "register" || resolved.kind === "local") {
    const frame = snapshot.callInfos.find((entry) => entry.address === resolved.frameAddress && entry.isLua);
    if (!frame) return "frame exited and the register binding is no longer active";
    if (resolved.activation) {
      const currentActivation = activationByFrame.get(frame.address);
      if (currentActivation && currentActivation !== resolved.activation)
        return "frame address was reused by a new activation";
    }
    if (resolved.local) {
      const protoItem = findProto(frame.proto ?? resolved.protoAddress);
      if (!protoItem) return "frame prototype is no longer available";
      const active = activeLocalsAt(protoItem, frame.pc);
      if (active[resolved.register]?.name !== resolved.local)
        return `local ${resolved.local} left scope`;
    }
    return undefined;
  }
  if (!("objectId" in resolved)) return undefined;
  const block = ledger.byId.get(resolved.objectId);
  if (!block) return "watched object identity is missing";
  if (block.freed !== 0) return `watched object was freed at step ${block.freed}`;
  if (resolved.kind === "upvalue" && ((block.tag & 0x0f) !== 9))
    return "watched upvalue allocation was replaced by a different object";
  if (resolved.kind === "field" && ((block.tag & 0x0f) !== 5))
    return "watched table allocation was replaced by a different object";
  return undefined;
}

function readSnapshotWithTransition(): { snapshot: LuaSnapshot; transition?: LuaTransition } {
  const module = requireModule();
  const raw = decode<LuaSnapshot & { transition?: LuaTransition }>(
    module._viz_get_snapshot());
  const transition = raw.transition;
  delete (raw as { transition?: LuaTransition }).transition;
  return { snapshot: raw, transition };
}


function collectTraceDelta(from: number) {
  const first = decode<{
    total: number;
    earliest: number;
    next: number;
    more: boolean;
    traces: LuaTrace[];
  }>(moduleInstance!._viz_get_trace_since(from));
  const traces = [...first.traces];
  let page = first;
  while (page.more) {
    page = decode<typeof first>(moduleInstance!._viz_get_trace_since(page.next));
    traces.push(...page.traces);
  }
  return { total: page.total, earliest: first.earliest, traces };
}

function postState(
  statusOverride?: number,
  bytes?: number[],
  breakpoint = false,
  gcResult?: number,
  microTarget?: number,
  microHit?: boolean,
  microIncomplete?: boolean,
  symbolic?: LuaSymbolicTrace,
  gcReverse?: "reversed" | "none" | "unreachable",
  transitionOverride?: LuaTransition | LuaTransition["kind"] |
    ((transition: LuaTransition | undefined, traces: LuaTrace[], snapshot: LuaSnapshot) => LuaTransition | undefined),
  compileMs?: number,
  timelineEvents?: LuaTimelineEvent[],
) {
  if (!moduleInstance) return;
  const rawState = readSnapshotWithTransition();
  const snapshot = rawState.snapshot;
  let transition: LuaTransition | undefined = rawState.transition;
  const status = statusOverride ?? snapshot.status;
  const runtimeSymbolic = status === 2
    ? decode<LuaSymbolicTrace>(moduleInstance._viz_error_symbolic_json())
    : undefined;
  if (forceTraceReset)
    traceBaseline = 0;
  let traceDelta = collectTraceDelta(traceBaseline);
  let traceReset = forceTraceReset;
  if (traceDelta.total < traceBaseline) {
    traceBaseline = 0;
    traceDelta = collectTraceDelta(0);
    traceReset = true;
  }
  if (!traceReset && traceDelta.earliest > traceBaseline)
    traceReset = true;
  traceBaseline = traceDelta.total;
  forceTraceReset = false;
  if (forceConsoleReset)
    consoleBaseline = 0;
  let consoleDelta = decode<{ total: number; entries: LuaConsoleLine[] }>(
    moduleInstance._viz_get_console_since(consoleBaseline),
  );
  let consoleReset = forceConsoleReset;
  if (consoleDelta.total < consoleBaseline) {
    consoleBaseline = 0;
    consoleDelta = decode<{ total: number; entries: LuaConsoleLine[] }>(
      moduleInstance._viz_get_console_since(0),
    );
    consoleReset = true;
  }
  consoleBaseline = consoleDelta.total;
  forceConsoleReset = false;
  const blocksAll = decode<LuaBlock[]>(moduleInstance._viz_get_blocks_all());
  currentLedger = buildLedger(blocksAll);
  if (typeof transitionOverride === "function")
    transition = transitionOverride(transition, traceDelta.traces, snapshot);
  else if (typeof transitionOverride === "string" && transition)
    transition = { ...transition, kind: transitionOverride };
  else if (transitionOverride && typeof transitionOverride !== "string")
    transition = transitionOverride;
  if ((microTarget ?? activeMicroTarget) !== undefined && transition)
    transition = { ...transition, kind: "micro" };
  if (traceReset)
    historyEvents = [];
  appendChangeHistory(transition, snapshot.step);
  for (const frame of snapshot.callInfos) {
    if (frame.activation) activationByFrame.set(frame.address, frame.activation);
  }
  appendEventHistory(traceDelta.traces, snapshot.step, currentLedger);
  const response: WorkerResponse = {
    ...responseMeta(),
    type: "STATE",
    ...(compileMs !== undefined ? { compileMs } : {}),
    status,
    snapshot,
    ...(protoPending ? { proto } : {}),
    blocks: blocksAll,
    traces: traceDelta.traces,
    ...(timelineEvents?.length ? { timelineEvents } : {}),
    ...(transition ? { transition } : {}),
    history: historySummary(snapshot.step),
    traceReset,
    traceTotal: traceDelta.total,
    traceEarliest: traceDelta.earliest,
    gc: decode<LuaGcSnapshot>(moduleInstance._viz_get_gc_json()),
    gcList: inspectGcListPage() ?? null,
    consoleLines: consoleDelta.entries,
    consoleReset,
    consoleTotal: consoleDelta.total,
    memorySize: moduleInstance.HEAPU8.length,
    microPosition: moduleInstance._viz_get_runtime_hook_total(),
    ...(bytes ? { bytes } : {}),
    ...(breakpoint ? { breakpoint: true } : {}),
    ...(gcResult !== undefined ? { gcResult } : {}),
    ...(gcReverse !== undefined ? { gcReverse } : {}),
    ...(tableInspectAddress !== undefined
      ? (() => {
        const tableInspector = decodeInspector<LuaTableInspection>(moduleInstance._viz_inspect_table_json(
        tableInspectAddress, tableArrayOffset, tableNodeOffset, inspectPageSize,
        ));
        return tableInspector ? { tableInspector } : {};
      })()
      : {}),
    ...(stringInspectAddress !== undefined
      ? (() => {
        const stringInspector = decodeInspector<LuaStringInspection>(moduleInstance._viz_inspect_string_json(
        stringInspectAddress, stringChainOffset, inspectPageSize,
        ));
        return stringInspector ? { stringInspector } : {};
      })()
      : {}),
    ...(symbolic ? { symbolic } : {}),
    ...(runtimeSymbolic && !runtimeSymbolic.error ? { symbolic: runtimeSymbolic } : {}),
    ...((microTarget ?? activeMicroTarget) !== undefined ? {
      microTarget: microTarget ?? activeMicroTarget,
      microHit: microHit ?? activeMicroHit,
      microIncomplete: microIncomplete ?? activeMicroIncomplete,
    } : {}),
  };
  protoPending = false;
  self.postMessage(response);
}

async function initialize(meta: ResponseMeta) {
  const assetUrl = (path: string) => new URL(`${import.meta.env.BASE_URL}wasm/${path}`, self.location.href).href;
  const loaded = await import(/* @vite-ignore */ assetUrl("luaviz.js")) as {
    default: (options: object) => Promise<EmscriptenModule>;
  };
  moduleInstance = await loaded.default({ locateFile: (path: string) => assetUrl(path) });
  const status = moduleInstance._viz_init();
  if (status !== 0) throw new Error(`lua_newstate failed with status ${status}`);
  const abi = decode<AbiLayout>(moduleInstance._viz_get_abi_json());
  abiLayout = abi;
  self.postMessage({ type: "READY", abi, ...responseMeta(meta) } satisfies WorkerResponse);
}

function load(code: string) {
  if (!moduleInstance) throw new Error("Lua runtime has not initialized");
  const compileStart = performance.now();
  loadGeneration++;
  stateMeta = {
    workspaceId: stateMeta?.workspaceId ?? WORKSPACE_ID,
    loadGeneration,
    ...(stateMeta?.requestId === undefined ? {} : { requestId: stateMeta.requestId }),
  };
  resetHistory();
  currentLedger = buildLedger([]);
  mainThreadAddress = undefined;
  if (inMicroReplay && microBaseHeap) {
    restoreHeap(microBaseHeap);
    inMicroReplay = false;
  }
  activeMicroTarget = undefined;
  activeMicroHit = false;
  activeMicroIncomplete = false;
  tableInspectAddress = undefined;
  stringInspectAddress = undefined;
  tableArrayOffset = 0;
  tableNodeOffset = 0;
  stringChainOffset = 0;
  gcListName = undefined;
  gcListOffset = 0;
  currentCode = code;
  stepNumber = 0;
  proto = [];
  protoPending = true;
  microBaseHeap = undefined;
  preMicroHeap = undefined;
  preMicroStep = 0;
  baseCheckpoint = undefined;
  checkpoints = [];
  gcLog = [];
  gcApplied = 0;
  preMicroGcApplied = 0;
  traceBaseline = 0;
  forceTraceReset = true;
  consoleBaseline = 0;
  forceConsoleReset = true;
  const bytes = new TextEncoder().encode(code);
  const pointer = moduleInstance._malloc(bytes.length + 1);
  if (!pointer) throw new Error("Unable to allocate Lua source buffer");
  let compileMs: number | undefined;
  try {
    moduleInstance.HEAPU8.set(bytes, pointer);
    moduleInstance.HEAPU8[pointer + bytes.length] = 0;
    const status = moduleInstance._viz_load(pointer, bytes.length);
    if (status !== 0) {
      const snapshot = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot());
      const error = snapshot.stack.at(-1)?.value;
      self.postMessage({ type: "COMPILE_ERROR", message: String(error ?? `Lua compile failed with status ${status}`), ...responseMeta() } satisfies WorkerResponse);
      return;
    }
    proto = decode<LuaProto[]>(moduleInstance._viz_get_proto());
    protoPending = true;
    compileMs = performance.now() - compileStart;
  } finally {
    moduleInstance._free(pointer);
  }
  microBaseHeap = moduleInstance.HEAPU8.slice();
  baseCheckpoint = { step: 0, hooks: 0, memory: microBaseHeap, gcApplied: 0 };
  checkpoints = [];
  postState(1, undefined, false, undefined, undefined, undefined, undefined, undefined, undefined, undefined, compileMs);
}

function advanceOnce(): number {
  if (!moduleInstance) throw new Error("Lua runtime has not initialized");
  const status = moduleInstance._viz_step();
  if (status === 1) {
    stepNumber++;
    if (!suppressCheckpoints && !inMicroReplay &&
        stepNumber % CHECKPOINT_INTERVAL === 0)
      captureCheckpoint(stepNumber);
  }
  return status;
}

function leaveMicroReplay() {
  if (!moduleInstance || !inMicroReplay || !preMicroHeap) return;
  restoreHeap(preMicroHeap);
  stepNumber = preMicroStep;
  gcApplied = preMicroGcApplied;
  preMicroHeap = undefined;
  activeMicroTarget = undefined;
  activeMicroHit = false;
  activeMicroIncomplete = false;
  inMicroReplay = false;
  forceTraceReset = true;
  forceConsoleReset = true;
  traceBaseline = 0;
  consoleBaseline = 0;
}

async function seekMicro(target: number, generation: number) {
  if (!moduleInstance || !microBaseHeap) return;
  leaveMicroReplay();
  preMicroHeap = moduleInstance.HEAPU8.slice();
  preMicroStep = stepNumber;
  preMicroGcApplied = gcApplied;
  const requested = Math.max(0, Math.trunc(target));
  if (requested === 0) {
    restoreHeap(microBaseHeap);
    stepNumber = 0;
    gcApplied = 0;
    inMicroReplay = true;
    activeMicroTarget = 0;
    activeMicroHit = false;
    activeMicroIncomplete = false;
    forceTraceReset = true;
    forceConsoleReset = true;
    traceBaseline = 0;
    consoleBaseline = 0;
    const status = moduleInstance._viz_micro_replay(0, MICRO_SLICE_INSTRUCTIONS, 1);
    postState(status, undefined, false, undefined, 0, false, false);
    return;
  }
  const startCheckpoint = findCheckpointBeforeHook(requested);
  const remaining = startCheckpoint ? requested - startCheckpoint.hooks : requested;
  restoreHeap(startCheckpoint?.memory ?? microBaseHeap);
  stepNumber = startCheckpoint?.step ?? 0;
  gcApplied = startCheckpoint?.gcApplied ?? 0;
  inMicroReplay = true;
  activeMicroTarget = requested;
  activeMicroHit = false;
  activeMicroIncomplete = false;
  forceTraceReset = true;
  forceConsoleReset = true;
  traceBaseline = 0;
  consoleBaseline = 0;
  let status = moduleInstance._viz_micro_replay(remaining, MICRO_SLICE_INSTRUCTIONS, 1);
  let replayedInstructions = MICRO_SLICE_INSTRUCTIONS;
  try {
    while (status === MICRO_CONTINUE && replayedInstructions < MICRO_MAX_REPLAY_INSTRUCTIONS) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (generation !== microReplayGeneration) {
        // A newer execution request superseded this replay. Restore the exact
        // pre-replay state instead of leaving a partial restoration visible.
        restoreHeap(preMicroHeap);
        stepNumber = preMicroStep;
        gcApplied = preMicroGcApplied;
        activeMicroTarget = undefined;
        activeMicroHit = false;
        activeMicroIncomplete = false;
        inMicroReplay = false;
        preMicroHeap = undefined;
        return;
      }
      status = moduleInstance._viz_micro_replay(remaining, MICRO_SLICE_INSTRUCTIONS, 0);
      replayedInstructions += MICRO_SLICE_INSTRUCTIONS;
    }
    if (generation !== microReplayGeneration) return;
    activeMicroHit = status === MICRO_HIT;
    activeMicroIncomplete = status === MICRO_CONTINUE;
    const snapshot = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot());
    stepNumber = snapshot.step;
    postState(activeMicroIncomplete || activeMicroHit ? 1 : status, undefined, false, undefined,
      requested, activeMicroHit, activeMicroIncomplete);
  } catch (error) {
    if (preMicroHeap) {
      restoreHeap(preMicroHeap);
      stepNumber = preMicroStep;
      gcApplied = preMicroGcApplied;
    }
    inMicroReplay = false;
    preMicroHeap = undefined;
    throw error;
  }
}

function targetGcForStep(step: number): number {
  let count = 0;
  while (count < gcLog.length && gcLog[count].atStep <= step) count++;
  return count;
}

function branchFutureGc(forceDropFutureCheckpoints = false) {
  const hadFuture = gcApplied < gcLog.length;
  if (hadFuture) gcLog.length = gcApplied;
  if (forceDropFutureCheckpoints || hadFuture) {
    checkpoints = checkpoints.filter((checkpoint) =>
      checkpoint.step <= stepNumber && checkpoint.gcApplied <= gcApplied);
  }
}

function applyGcAtCurrentStep(targetGc: number) {
  if (!moduleInstance) return;
  while (gcApplied < targetGc && gcApplied < gcLog.length &&
         gcLog[gcApplied].atStep <= stepNumber) {
    moduleInstance._viz_gc_step();
    gcApplied++;
  }
}

async function seekToCoordinate(
  targetStep: number,
  targetGc: number,
  isCurrent: () => boolean,
  post = true,
  report = false,
): Promise<number | undefined> {
  if (!moduleInstance) return undefined;
  leaveMicroReplay();
  const goalStep = Math.max(0, Math.trunc(targetStep));
  const goalGc = Math.min(gcLog.length, Math.max(0, Math.trunc(targetGc)));
  let restoreCheckpointStep = stepNumber;
  const needRestore = goalStep < stepNumber || goalGc < gcApplied;
  if (needRestore) {
    const checkpoint = findCheckpoint(goalStep, goalGc);
    if (checkpoint) {
      restoreCheckpoint(checkpoint);
      restoreCheckpointStep = checkpoint.step;
    } else if (baseCheckpoint) {
      restoreCheckpoint(baseCheckpoint);
      restoreCheckpointStep = baseCheckpoint.step;
    }
    forceTraceReset = true;
    forceConsoleReset = true;
    traceBaseline = 0;
    consoleBaseline = 0;
  }
  let status = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot()).status;
  let lastProgress = -Infinity;
  const progress = () => {
    const now = performance.now();
    if (now - lastProgress < 100) return;
    lastProgress = now;
    self.postMessage({
      ...responseMeta(), type: "REPLAY_PROGRESS", requestedStep: goalStep,
      currentStep: stepNumber, checkpointStep: restoreCheckpointStep,
    } satisfies WorkerResponse);
  };
  if (report && goalStep - stepNumber >= SEEK_SLICE_STEPS) progress();
  let sinceYield = 0;
  let hooksAtSliceStart = moduleInstance._viz_get_runtime_hook_total();
  let markerCursor = moduleInstance._viz_get_trace_total();
  const timelineEvents: LuaTimelineEvent[] = [];
  suppressCheckpoints = true;
  try {
    while (true) {
      if (!isCurrent()) return undefined;
      applyGcAtCurrentStep(goalGc);
      if (stepNumber >= goalStep || status !== 1) break;
      status = advanceOnce();
      sinceYield++;
      const hookDelta = moduleInstance._viz_get_runtime_hook_total() - hooksAtSliceStart;
      if (sinceYield >= SEEK_SLICE_STEPS || hookDelta >= MAX_SLICE_HOOKS) {
        if (report) {
          const captured = collectTraceDelta(markerCursor);
          markerCursor = captured.total;
          for (const { runtimeHook, step, name, file, line } of captured.traces) {
            if (runtimeHook) timelineEvents.push({ runtimeHook, step, name, file, line });
          }
        }
        sinceYield = 0;
        hooksAtSliceStart = moduleInstance._viz_get_runtime_hook_total();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (!isCurrent()) return undefined;
        if (report) progress();
      }
    }
    applyGcAtCurrentStep(goalGc);
  } finally {
    suppressCheckpoints = false;
  }
  if (!isCurrent()) return undefined;
  if (post) postState(status, undefined, false, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, timelineEvents);
  return status;
}

async function seekTo(
  target: number,
  isCurrent: () => boolean,
  post = true,
) {
  const goal = Math.max(0, Math.trunc(target));
  const targetGc = targetGcForStep(goal);
  await seekToCoordinate(goal, targetGc, isCurrent, post);
}

async function stepLine(direction: 1 | -1, token: number) {
  if (!moduleInstance) return;
  leaveMicroReplay();
  const current = () => token === executionGeneration;
  const signature = (snapshot: LuaSnapshot) => {
    const frame = snapshot.callInfos.find((entry) => entry.current && entry.isLua)
      ?? [...snapshot.callInfos].reverse().find((entry) => entry.isLua);
    return {
      valid: snapshot.event.valid,
      line: snapshot.event.line,
      proto: snapshot.event.proto,
      frame: frame ? frame.address : 0,
    };
  };
  if (direction > 0) {
    branchFutureGc();
    const startState = readSnapshotWithTransition();
    const before = signature(startState.snapshot);
    let status = startState.snapshot.status;
    let count = 0;
    let hooksAtYield = moduleInstance._viz_get_runtime_hook_total();
    const collected: LuaTransition[] = [];
    while (status === 1 && count++ < 200_000) {
      if (!current()) return;
      status = advanceOnce();
      const latestState = readSnapshotWithTransition();
      const latest = latestState.snapshot;
      if (latestState.transition) {
        collected.push(latestState.transition);
        if (collected.length > 128) collected.shift();
      }
      if (status === 1 && latest.event.valid &&
          (!before.valid || latest.event.line !== before.line ||
           latest.event.proto !== before.proto || signature(latest).frame !== before.frame)) break;
      const hooksSinceYield = moduleInstance._viz_get_runtime_hook_total() - hooksAtYield;
       if (count % LINE_SLICE_INSTRUCTIONS === 0 || hooksSinceYield >= MAX_SLICE_HOOKS) {
        hooksAtYield = moduleInstance._viz_get_runtime_hook_total();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }
    const grouped = mergeConstituentTransitions(collected, "line");
    const lineOverride = grouped ?? ((transition: LuaTransition | undefined) =>
      transition ? { ...transition, kind: "line" as const } : transition);
    if (current()) postState(status, undefined, false, undefined, undefined, undefined, undefined, undefined, undefined, lineOverride);
    return;
  }
  const original = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot());
  if (stepNumber <= 0) {
    postState(original.status, undefined, false, undefined, undefined, undefined, undefined, undefined, undefined,
      (transition) => transition ? { ...transition, kind: "line" } : transition);
    return;
  }
  const wanted = signature(original);
  let target = stepNumber - 1;
  let attempts = 0;
  while (target >= 0) {
    if (!current()) return;
    await seekToCoordinate(target, targetGcForStep(target), current, false);
    if (!current()) return;
    const candidate = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot());
    if (target === 0 || (candidate.event.valid &&
        (!wanted.valid || candidate.event.line !== wanted.line ||
         candidate.event.proto !== wanted.proto || signature(candidate).frame !== wanted.frame))) break;
    target--;
    if (++attempts % 20 === 0)
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  if (!current()) return;
  const finalStatus = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot()).status;
  postState(finalStatus, undefined, false, undefined, undefined, undefined, undefined, undefined, undefined,
    (transition) => transition ? { ...transition, kind: "line" } : transition);
}

async function runToStop(
  requestId: number,
  stopId: string,
  stop: { kind: "reach-opcode"; opcode: number; protoAddress?: number; occurrence?: number; fromStep?: number }
    | { kind: "step-once"; fromStep?: number }
    | { kind: "complete" },
  maxSteps: number,
  token: number,
  meta: ResponseMeta,
) {
  if (!moduleInstance) return;
  const reply = (
    outcome: "reached" | "unreached" | "complete" | "error" | "exhausted" | "cancelled" | "diverged",
    snapshot: LuaSnapshot,
    steps: number,
  ) => {
    if (token !== stopGeneration) return;
    const cleanSnapshot = snapshot as LuaSnapshot & { transition?: LuaTransition };
    delete cleanSnapshot.transition;
    self.postMessage({ type: "STOP_RESULT", ...responseMeta(meta, requestId), requestId, stopId, outcome, snapshot: cleanSnapshot, steps, proto } satisfies WorkerResponse);
  };
  const current = () => token === stopGeneration;

  if (stop.kind === "reach-opcode") {
    // Search from a declared origin. A lesson defaults to the post-compile
    // baseline so prior manual stepping cannot accidentally provide evidence.
    const origin = Math.max(0, Math.trunc(stop.fromStep ?? 0));
    await seekTo(origin, current, false);
    if (!current()) {
      reply("cancelled", decode<LuaSnapshot>(moduleInstance._viz_get_snapshot()), 0);
      return;
    }
  } else if (stop.kind === "step-once") {
    if (stop.fromStep === undefined) {
      reply("unreached", decode<LuaSnapshot>(moduleInstance._viz_get_snapshot()), 0);
      return;
    }
    await seekTo(stop.fromStep, current, false);
    if (!current()) {
      reply("cancelled", decode<LuaSnapshot>(moduleInstance._viz_get_snapshot()), 0);
      return;
    }
    if (stepNumber !== stop.fromStep) {
      reply("diverged", decode<LuaSnapshot>(moduleInstance._viz_get_snapshot()), 0);
      return;
    }
  }

  branchFutureGc();
  const budget = Math.max(1, Math.min(200_000, Math.trunc(maxSteps)));
  let steps = 0;
  let status = 1;
  let occurrence = 0;
  let hooksAtYield = moduleInstance._viz_get_runtime_hook_total();
  const wantedOccurrence = Math.max(1, Math.trunc(stop.kind === "reach-opcode" ? stop.occurrence ?? 1 : 1));
  while (steps <= budget) {
    if (!current()) {
      reply("cancelled", decode<LuaSnapshot>(moduleInstance._viz_get_snapshot()), steps);
      return;
    }
    const snapshot = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot());
    if (stop.kind === "complete" && snapshot.status === 0) {
      postState(0);
      reply("reached", snapshot, steps);
      return;
    }
    if (stop.kind === "reach-opcode" && snapshot.status === 1 && snapshot.event.valid &&
        (snapshot.event.word & 0x7f) === stop.opcode &&
        (stop.protoAddress === undefined || snapshot.event.proto === stop.protoAddress)) {
      occurrence++;
      if (occurrence >= wantedOccurrence) {
        postState(1);
        reply("reached", snapshot, steps);
        return;
      }
    }
    if (snapshot.status === 0) {
      postState(0);
      reply(stop.kind === "complete" ? "reached" : "complete", snapshot, steps);
      return;
    }
    if (snapshot.status !== 1) {
      postState(snapshot.status);
      reply(snapshot.status === 2 ? "error" : "unreached", snapshot, steps);
      return;
    }
    status = advanceOnce();
    steps++;
    if (stop.kind === "step-once" && steps === 1) {
      const after = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot());
      postState(status);
      reply(status === 2 ? "error" : "reached", after, steps);
      return;
    }
    const hooksSinceYield = moduleInstance._viz_get_runtime_hook_total() - hooksAtYield;
    if (steps % LINE_SLICE_INSTRUCTIONS === 0 || hooksSinceYield >= MAX_SLICE_HOOKS) {
      hooksAtYield = moduleInstance._viz_get_runtime_hook_total();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (!current()) {
        reply("cancelled", decode<LuaSnapshot>(moduleInstance._viz_get_snapshot()), steps);
        return;
      }
    }
  }
  const snapshot = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot());
  postState(status);
  reply("exhausted", snapshot, steps);
}

function mergeConstituentTransitions(
  transitions: LuaTransition[],
  kind: "line" | "run",
): LuaTransition | undefined {
  const useful = transitions.filter((item) => item !== undefined);
  if (!useful.length) return undefined;
  const last = useful[useful.length - 1];
  const fromStep = useful[0].fromStep;
  const toStep = last.toStep;
  const changes: LuaChange[] = [];
  const eventHooks: number[] = [];
  for (const transition of useful) {
    for (const change of transition.changes) changes.push(change);
    for (const hook of transition.eventHooks) eventHooks.push(hook);
  }
  let changesTruncated = useful.some((transition) => transition.changesTruncated);
  let eventHooksTruncated = useful.some((transition) => transition.eventHooksTruncated);
  if (changes.length > 48) {
    changes.splice(0, changes.length - 48);
    changesTruncated = true;
  }
  if (eventHooks.length > 48) {
    eventHooks.splice(0, eventHooks.length - 48);
    eventHooksTruncated = true;
  }
  return {
    ...last,
    id: `${kind}-${fromStep}-${toStep}-${last.id}`,
    fromStep,
    toStep,
    kind,
    changes,
    eventHooks,
    ...(changesTruncated ? { changesTruncated: true } : {}),
    ...(eventHooksTruncated ? { eventHooksTruncated: true } : {}),
    description: `${kind === "line" ? "Line step" : "Run"} ${fromStep} → ${toStep} grouped ${useful.length} instruction(s); last: ${last.description}`,
  };
}

function traceBlockId(address: number): string | undefined {
  if (!address) return undefined;
  const block = currentLedger.liveByObjectAddress.get(address) ??
    currentLedger.liveByAddress.get(address) ??
    currentLedger.latestByAddress.get(address);
  return block ? blockIdFor(block) : undefined;
}

function freedBlockId(address: number): string | undefined {
  if (!address) return undefined;
  let best: LuaBlock | undefined;
  let bestId = -1;
  for (const block of currentLedger.blocks) {
    const numericId = Number(block.id?.replace(/^b/, "") ?? 0);
    if (block.address === address && block.freed !== 0 &&
        numericId > bestId) {
      best = block;
      bestId = numericId;
    }
  }
  return best ? blockIdFor(best) : undefined;
}

function buildGcTransition(
  gcBefore: LuaGcSnapshot | undefined,
  gcAfter: LuaGcSnapshot | undefined,
  traces: LuaTrace[],
  result: number,
  step: number,
  status: number,
  actionLabel = "GC step",
): LuaTransition {
  const changes: LuaChange[] = [];
  let changeIndex = 0;
  const addChange = (change: Omit<LuaChange, "id">) => {
    if (changes.length >= 48) return;
    changes.push({ id: `gc-${step}-${changeIndex++}`, ...change });
  };
  if (gcBefore && gcAfter && (gcBefore.stateName !== gcAfter.stateName || gcBefore.kindName !== gcAfter.kindName)) {
    addChange({
      kind: "gc",
      label: `GC phase ${gcBefore.stateName}/${gcBefore.kindName} -> ${gcAfter.stateName}/${gcAfter.kindName}`,
      subject: "gc",
      before: { tag: "gc-state", value: `${gcBefore.stateName}/${gcBefore.kindName}` },
      after: { tag: "gc-state", value: `${gcAfter.stateName}/${gcAfter.kindName}` },
    });
  }
  if (gcBefore && gcAfter && gcBefore.totalBytes !== gcAfter.totalBytes) {
    addChange({
      kind: "gc",
      label: "GC total bytes changed",
      subject: "gc",
      before: { tag: "bytes", value: gcBefore.totalBytes },
      after: { tag: "bytes", value: gcAfter.totalBytes },
    });
  }
  if (gcBefore && gcAfter && gcBefore.marked !== gcAfter.marked) {
    addChange({
      kind: "gc",
      label: "GC marked bytes changed",
      subject: "gc",
      before: { tag: "bytes", value: gcBefore.marked },
      after: { tag: "bytes", value: gcAfter.marked },
    });
  }
  const seenFree = new Set<string>();
  for (const trace of traces) {
    if (trace.category === "alloc" && trace.name === "free") {
      const objectId = freedBlockId(trace.subject) ?? traceBlockId(trace.subject);
      const key = objectId ?? String(trace.subject);
      if (seenFree.has(key)) continue;
      seenFree.add(key);
      addChange({
        kind: "free",
        label: `allocation freed (${trace.arg0} bytes)`,
        subject: objectId ?? trace.subject,
        ...(objectId ? { objectId } : {}),
        ...(trace.subject ? { before: observedObjectValue(trace.subject) } : {}),
      });
    }
    else if (trace.category === "gc" && trace.name === "weak-clear-value") {
      const tableId = traceBlockId(trace.subject);
      const clearedAddress = trace.aux;
      const before = clearedAddress ? observedObjectValue(clearedAddress) : { tag: "nil", value: "nil" };
      addChange({
        kind: "object",
        label: `weak value cleared @0x${clearedAddress.toString(16)}`,
        subject: tableId ?? trace.subject,
        ...(tableId ? { objectId: tableId } : {}),
        field: "weak-clear",
        before,
        after: { tag: "nil", value: "nil" },
      });
    }
    else if (trace.category === "gc" && trace.name === "weak-clear-key") {
      const tableId = traceBlockId(trace.subject);
      const clearedAddress = trace.arg1 >>> 0;
      const before = clearedAddress ? observedObjectValue(clearedAddress) : { tag: "nil", value: "nil" };
      addChange({
        kind: "object",
        label: `weak key cleared @0x${clearedAddress.toString(16)}`,
        subject: tableId ?? trace.subject,
        ...(tableId ? { objectId: tableId } : {}),
        field: "weak-clear",
        before,
        after: { tag: "nil", value: "nil" },
      });
    }
    else if (trace.category === "gc" && trace.name === "sweep-free") {
      const objectId = freedBlockId(trace.subject) ?? traceBlockId(trace.subject);
      if (!objectId || !seenFree.has(objectId)) {
        if (objectId) seenFree.add(objectId);
        addChange({
          kind: "free",
          label: `GC sweep reclaim @0x${trace.subject.toString(16)}`,
          subject: objectId ?? trace.subject,
          ...(objectId ? { objectId } : {}),
        });
      }
    }
    else if (trace.category === "alloc" && (trace.name === "alloc" || trace.name === "realloc")) {
      const address = trace.name === "realloc" ? trace.aux : trace.subject;
      const objectId = traceBlockId(address);
      addChange({
        kind: "allocation",
        label: trace.name === "alloc"
          ? `allocation (${trace.arg0} bytes)`
          : `reallocation (${trace.arg0} -> ${trace.arg1} bytes)`,
        subject: objectId ?? address,
        ...(objectId ? { objectId } : {}),
      });
    }
  }
  const eventHooks: number[] = [];
  for (const trace of traces) {
    if (eventHooks.length >= 48) break;
    eventHooks.push(trace.hook);
  }
  const beforeName = gcBefore ? `${gcBefore.stateName}/${gcBefore.kindName}` : "unknown";
  const afterName = gcAfter ? `${gcAfter.stateName}/${gcAfter.kindName}` : "unknown";
  return {
    id: `gc-${step}-${result}-${traces[0]?.hook ?? 0}`,
    step,
    fromStep: step,
    toStep: step,
    kind: "gc",
    status,
    thread: null,
    frameAddress: null,
    activation: null,
    proto: null,
    pc: null,
    word: null,
    opcode: null,
    line: null,
    operation: "completed",
    operands: [],
    branches: [{
      label: actionLabel,
      outcome: "taken",
      detail: `${beforeName} -> ${afterName}${result === 1 ? " (cycle complete)" : result < 0 ? " (collector stopped)" : ""}`,
      source: "lgc.c",
    }],
    changes,
    eventHooks,
    ...(traces.length > eventHooks.length ? { eventHooksTruncated: true } : {}),
    ...(changes.length >= 48 ? { changesTruncated: true } : {}),
    description: `${actionLabel} at step ${step}: GC ${beforeName} -> ${afterName}; ${changes.length} change(s), ${traces.length} trace event(s)`,
  };
}

function buildGcReverseTransition(action: GcAction, actionIndex: number, traces: LuaTrace[], snapshot: LuaSnapshot): LuaTransition {
  const changes: LuaChange[] = [{
    id: `gc-rev-${action.atStep}-${actionIndex}-0`,
    kind: "gc",
    label: `Reversed explicit GC action at step ${action.atStep}`,
    subject: "gc",
  }];
  const eventHooks = traces.slice(-48).map((trace) => trace.hook);
  return {
    id: `gc-rev-${action.atStep}-${actionIndex}`,
    step: snapshot.step,
    fromStep: action.atStep,
    toStep: snapshot.step,
    kind: "gc",
    status: snapshot.status,
    thread: null,
    frameAddress: null,
    activation: null,
    proto: null,
    pc: null,
    word: null,
    opcode: null,
    line: null,
    operation: "completed",
    operands: [],
    branches: [{
      label: "GC reversal",
      outcome: "taken",
      detail: `restored the position before explicit action ${actionIndex} at step ${action.atStep}`,
      source: "lgc.c",
    }],
    changes,
    eventHooks,
    ...(traces.length > eventHooks.length ? { eventHooksTruncated: true } : {}),
    description: `Reversed explicit GC action ${actionIndex} (result ${action.result}) to step ${action.atStep}`,
  };
}

async function runUntilChanged(
  requestId: number,
  watch: LuaWatch,
  maxSteps: number,
  breakpoints: string[] | undefined,
  token: number,
  meta: ResponseMeta,
) {
  if (!moduleInstance) return;
  leaveMicroReplay();
  branchFutureGc();
  const current = () => token === stopGeneration;
  const budget = Math.max(1, Math.min(200_000, Math.trunc(maxSteps || 20_000)));
  let state = readSnapshotWithTransition();
  let snapshot = state.snapshot;
  let transition = state.transition;
  let steps = 0;
  const reply = (
    outcome: "changed" | "complete" | "error" | "cancelled" | "exhausted",
    replySnapshot: LuaSnapshot,
    replyTransition: LuaTransition | undefined,
    change: LuaChange | undefined,
    reason: string,
    stepCount: number,
  ) => {
    self.postMessage({
      type: "WATCH_RESULT",
      ...responseMeta(meta, requestId),
      requestId,
      outcome,
      snapshot: replySnapshot,
      ...(replyTransition ? { transition: replyTransition } : {}),
      ...(change ? { change } : {}),
      reason,
      steps: stepCount,
    } satisfies WorkerResponse);
  };
  const finish = (
    outcome: "changed" | "complete" | "error" | "cancelled" | "exhausted",
    replySnapshot: LuaSnapshot,
    replyTransition: LuaTransition | undefined,
    change: LuaChange | undefined,
    reason: string,
    stepCount: number,
    post = true,
  ) => {
    if (post)
      postState(replySnapshot.status);
    reply(outcome, replySnapshot, replyTransition, change, reason, stepCount);
  };
  if (snapshot.status !== 1) {
    reply(snapshot.status === 0 ? "complete" : "error", snapshot, transition,
      undefined, snapshot.status === 0 ? "program-already-complete" : "program-already-errored", 0);
    return;
  }
  const ledger = refreshLedger();
  const resolvedResult = resolveWatchAtStart(watch, snapshot, ledger);
  if (!resolvedResult.resolved) {
    reply("error", snapshot, transition, undefined,
      resolvedResult.error ?? "watch subject could not be resolved", 0);
    return;
  }
  const resolved = resolvedResult.resolved;
  let hooksAtYield = moduleInstance._viz_get_runtime_hook_total();
  while (steps < budget) {
    if (!current()) {
      reply("cancelled", snapshot, transition, undefined, "cancelled", steps);
      return;
    }
    const nextStatus = advanceOnce();
    steps++;
    state = readSnapshotWithTransition();
    snapshot = state.snapshot;
    transition = state.transition;
    recordActivationMap(transition);
    appendChangeHistory(transition, snapshot.step);
    if (transition) {
      for (const change of transition.changes) {
        if (watchChangeMatches(resolved, change)) {
          finish("changed", snapshot, transition, change, "watch-value-changed", steps);
          return;
        }
      }
      if ("objectId" in resolved) {
        const freed = transition.changes.find((change) =>
          change.kind === "free" && change.objectId === resolved.objectId);
        if (freed) {
          finish("complete", snapshot, transition, undefined, "watch-object-freed", steps);
          return;
        }
        if (transition.changes.some((change) => change.kind === "free" || change.kind === "gc"))
          refreshLedger();
      }
    }
    const expired = watchExpired(resolved, snapshot, currentLedger);
    if (expired) {
      finish("complete", snapshot, transition, undefined, expired, steps);
      return;
    }
    if (nextStatus !== 1) {
      finish(nextStatus === 0 ? "complete" : "error", snapshot, transition,
        undefined, nextStatus === 0 ? "program-complete" : "runtime-error", steps);
      return;
    }
    if (breakpoints?.length && snapshot.event.valid &&
        matchesBreakpoint(breakpoints, snapshot.event.proto, snapshot.event.pc)) {
      finish("complete", snapshot, transition, undefined, "breakpoint", steps);
      return;
    }
    const hooksSinceYield = moduleInstance._viz_get_runtime_hook_total() - hooksAtYield;
    if (steps % WATCH_SLICE_INSTRUCTIONS === 0 || hooksSinceYield >= MAX_SLICE_HOOKS) {
      hooksAtYield = moduleInstance._viz_get_runtime_hook_total();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  if (!current()) {
    reply("cancelled", snapshot, transition, undefined, "cancelled", steps);
    return;
  }
  finish("exhausted", snapshot, transition, undefined, "step-budget-exhausted", steps);
}


function handleQueryRequest(request: WorkerRequest, meta: ResponseMeta) {
  switch (request.type) {
    case "INSPECT":
      tableInspectAddress = request.kind === "table" ? request.address : undefined;
      stringInspectAddress = request.kind === "string" ? request.address : undefined;
      if (request.kind === "table") {
        tableArrayOffset = Math.max(0, Math.trunc(request.arrayOffset ?? 0));
        tableNodeOffset = Math.max(0, Math.trunc(request.nodeOffset ?? 0));
      } else if (request.kind === "string") {
        stringChainOffset = Math.max(0, Math.trunc(request.chainOffset ?? 0));
      }
      inspectPageSize = Math.max(1, Math.min(64, Math.trunc(request.pageSize ?? 24)));
      {
        const tableInspector = tableInspectAddress !== undefined
          ? decodeInspector<LuaTableInspection>(moduleInstance!._viz_inspect_table_json(
            tableInspectAddress, tableArrayOffset, tableNodeOffset, inspectPageSize,
          ))
          : undefined;
        const stringInspector = stringInspectAddress !== undefined
          ? decodeInspector<LuaStringInspection>(moduleInstance!._viz_inspect_string_json(
            stringInspectAddress, stringChainOffset, inspectPageSize,
          ))
          : undefined;
        self.postMessage({
          ...responseMeta(meta),
          type: "INSPECT",
          ...(tableInspector ? { tableInspector } : {}),
          ...(stringInspector ? { stringInspector } : {}),
        } satisfies WorkerResponse);
      }
      break;
    case "INSPECT_OBJECT": {
      const resolved = resolveObjectRequest(request);
      const snapshot = readSnapshotWithTransition().snapshot;
      if (resolved.error || resolved.address === undefined) {
        self.postMessage({
          ...responseMeta(meta, request.requestId),
          type: "OBJECT",
          object: null,
          error: resolved.error ?? "object is unavailable",
          snapshotStep: snapshot.step,
        } satisfies WorkerResponse);
        break;
      }
      try {
        const object = inspectObjectAt(resolved.address, resolved.ledger, snapshot);
        currentLedger = resolved.ledger;
        self.postMessage({
          ...responseMeta(meta, request.requestId),
          type: "OBJECT",
          object,
          snapshotStep: snapshot.step,
        } satisfies WorkerResponse);
      } catch (error) {
        self.postMessage({
          ...responseMeta(meta, request.requestId),
          type: "OBJECT",
          object: null,
          error: error instanceof Error ? error.message : String(error),
          snapshotStep: snapshot.step,
        } satisfies WorkerResponse);
      }
      break;
    }
    case "QUERY_HISTORY": {
      const snapshot = readSnapshotWithTransition().snapshot;
      self.postMessage({
        ...responseMeta(meta, request.requestId),
        type: "HISTORY",
        requestId: request.requestId,
        snapshotStep: snapshot.step,
        page: queryHistory(request, snapshot.step),
      } satisfies WorkerResponse);
      break;
    }
    case "SYMBOLIC_EXEC": {
      const symbolic = decode<LuaSymbolicTrace>(moduleInstance!._viz_symbolic_json(
        request.protoAddress, request.lastPc, request.reg,
      ));
      self.postMessage({ ...responseMeta(meta), type: "SYMBOLIC", symbolic } satisfies WorkerResponse);
      break;
    }
    case "RESOLVE_INDEX": {
      const result = decode<{ index: number; valid?: boolean; address?: number; syntheticNil?: boolean; value?: LuaValueEntry; error?: string }>(
        moduleInstance!._viz_index_json(Math.trunc(request.index)),
      );
      self.postMessage({ ...responseMeta(meta), type: "INDEX", result } satisfies WorkerResponse);
      break;
    }
    case "GET_THREADS": {
      const threads = decode<{ threads: LuaThreadInfo[] }>(moduleInstance!._viz_get_threads_json()).threads;
      self.postMessage({ ...responseMeta(meta), type: "THREADS", threads } satisfies WorkerResponse);
      break;
    }
    case "INSPECT_THREAD": {
      const result = decode<LuaSnapshot & { error?: string; transition?: LuaTransition }>(
        moduleInstance!._viz_get_thread_snapshot_json(request.address >>> 0),
      );
      delete result.transition;
      self.postMessage(
        result.error
          ? { ...responseMeta(meta), type: "THREAD_SNAPSHOT", address: request.address, snapshot: null, error: result.error } satisfies WorkerResponse
          : { ...responseMeta(meta), type: "THREAD_SNAPSHOT", address: request.address, snapshot: result } satisfies WorkerResponse,
      );
      break;
    }
    case "INSPECT_GC_LIST":
      gcListName = request.name;
      gcListOffset = Math.max(0, Math.trunc(request.offset));
      self.postMessage({ ...responseMeta(meta), type: "GC_LIST", gcList: inspectGcListPage() ?? null } satisfies WorkerResponse);
      break;
    case "READ_MEMORY": {
      if (!moduleInstance) throw new Error("Lua runtime has not initialized");
      const start = request.address >>> 0;
      const length = Math.max(0, Math.min(1_048_576, Math.trunc(request.length)));
      const heap = moduleInstance.HEAPU8;
      const end = Math.min(start + length, heap.length);
      const bytes = start >= heap.length ? [] : Array.from(heap.subarray(start, end));
      self.postMessage({
        ...responseMeta(meta, request.requestId),
        type: "MEMORY",
        address: start,
        length,
        snapshotStep: stepNumber,
        memorySize: heap.length,
        bytes,
      } satisfies WorkerResponse);
      break;
    }
    default:
      throw new Error(`Unsupported query request: ${String(request.type)}`);
  }
}

const executionRequests = new Set<string>([
  "LOAD", "SEEK", "STEP", "RUN_CHUNK", "NEXT_LINE", "GC_STEP", "RESET",
]);

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  const meta = requestMetaFor(request);
  if (isStaleGeneration(meta)) {
    postQueryError(
      `Request load generation ${meta.loadGeneration} is older than current generation ${loadGeneration}.`,
      meta,
      "STALE_LOAD_GENERATION",
    );
    return;
  }
  if (request.type === "INIT") {
    stateMeta = meta;
    void initialize(meta).catch((error: unknown) => postEngineError(error, meta));
    return;
  }
  if (request.type === "CANCEL_STOP") {
    stopGeneration++;
    return;
  }
  if (request.type === "CANCEL_SEEK") {
    executionGeneration++;
    microReplayGeneration++;
    if (moduleInstance) postState(decode<LuaSnapshot>(moduleInstance._viz_get_snapshot()).status);
    self.postMessage({ ...responseMeta(meta), type: "REPLAY_CANCELLED", currentStep: stepNumber });
    return;
  }
  if (request.type === "MICRO_SEEK") {
    stopGeneration++;
    executionGeneration++;
    const generation = ++microReplayGeneration;
    stateMeta = meta;
    beginExecution();
    void seekMicro(request.target, generation)
      .catch((error: unknown) => postEngineError(error, meta))
      .finally(endExecution);
    return;
  }
  if (request.type === "RUN_UNTIL_CHANGED") {
    microReplayGeneration++;
    executionGeneration++;
    const token = ++stopGeneration;
    stateMeta = meta;
    beginExecution();
    void runUntilChanged(request.requestId, request.watch, request.maxSteps ?? 20_000,
      request.breakpoints, token, meta)
      .catch((error: unknown) => postEngineError(error, meta))
      .finally(endExecution);
    return;
  }
  if (request.type === "RUN_TO_STOP") {
    microReplayGeneration++;
    executionGeneration++;
    const token = ++stopGeneration;
    stateMeta = meta;
    beginExecution();
    void runToStop(request.requestId, request.stopId, request.stop, request.maxSteps ?? 10_000, token, meta)
      .catch((error: unknown) => postEngineError(error, meta))
      .finally(endExecution);
    return;
  }
  if (executionRequests.has(request.type)) {
    stopGeneration++;
    microReplayGeneration++;
    executionGeneration++;
    stateMeta = meta;
    try {
      switch (request.type) {
        case "LOAD": {
          const staleQueries = discardQueuedQueries();
          try {
            load(request.code);
          } finally {
            replyStaleQueries(
              staleQueries,
              `Queued query was discarded because LOAD advanced to generation ${loadGeneration}.`,
            );
          }
          break;
        }
        case "STEP": {
          const token = executionGeneration;
          if (request.direction < 0) {
            truncateHistoryFromStep(Math.max(0, stepNumber - 1));
            beginExecution();
            void seekTo(stepNumber - 1, () => token === executionGeneration)
              .catch((error: unknown) => postEngineError(error, meta))
              .finally(endExecution);
          } else {
            leaveMicroReplay();
            branchFutureGc();
            const status = advanceOnce();
            postState(status);
          }
          break;
        }
        case "SEEK": {
          const token = executionGeneration;
          const targetStep = Math.max(0, Math.trunc(request.step));
          if (targetStep < stepNumber) truncateHistoryFromStep(targetStep);
          beginExecution();
          void seekToCoordinate(targetStep, targetGcForStep(targetStep), () => token === executionGeneration, true, request.progress)
            .catch((error: unknown) => postEngineError(error, meta))
            .finally(endExecution);
          break;
        }
        case "RUN_CHUNK": {
          leaveMicroReplay();
          branchFutureGc();
          let status = 1;
          let count = 0;
          let hitBreakpoint = false;
          const collected: LuaTransition[] = [];
          const hooksAtStart = moduleInstance?._viz_get_runtime_hook_total() ?? 0;
          while (count++ < Math.min(RUN_CHUNK_INSTRUCTIONS, request.count) && status === 1) {
            status = advanceOnce();
            const currentState = readSnapshotWithTransition();
            if (currentState.transition) {
              collected.push(currentState.transition);
              if (collected.length > 128) collected.shift();
            }
            if ((moduleInstance?._viz_get_runtime_hook_total() ?? 0) - hooksAtStart >= MAX_SLICE_HOOKS) break;
            if (status === 1 && request.breakpoints?.length &&
                currentState.snapshot.event.valid &&
                matchesBreakpoint(request.breakpoints, currentState.snapshot.event.proto, currentState.snapshot.event.pc)) {
              hitBreakpoint = true;
              break;
            }
          }
          const grouped = mergeConstituentTransitions(collected, "run");
          postState(status, undefined, hitBreakpoint, undefined, undefined, undefined, undefined, undefined, undefined,
            grouped ?? ((transition) => transition ? { ...transition, kind: "run" } : transition));
          break;
        }
        case "NEXT_LINE": {
          const token = executionGeneration;
          beginExecution();
          void stepLine(request.direction ?? 1, token)
            .catch((error: unknown) => postEngineError(error, meta))
            .finally(endExecution);
          break;
        }
        case "GC_STEP": {
          if ((request.direction ?? 1) < 0) {
            leaveMicroReplay();
            if (gcApplied <= 0 || gcLog.length === 0) {
              postState(undefined, undefined, false, undefined, undefined, undefined, undefined, undefined, "none",
                () => undefined);
              break;
            }
            const actionIndex = gcApplied - 1;
            const action = gcLog[actionIndex];
            truncateHistoryFromStep(action.atStep);
            const token = executionGeneration;
            beginExecution();
            void seekToCoordinate(action.atStep, actionIndex, () => token === executionGeneration, false)
              .then((status) => {
                if (token !== executionGeneration || status === undefined) return;
                postState(status, undefined, false, undefined, undefined, undefined, undefined, undefined, "reversed",
                  (transition, traces, snapshot) => buildGcReverseTransition(action, actionIndex, traces, snapshot));
              })
              .catch((error: unknown) => postEngineError(error, meta))
              .finally(endExecution);
            break;
          }
          leaveMicroReplay();
          branchFutureGc(true);
          const gcBefore = moduleInstance ? decode<LuaGcSnapshot>(moduleInstance._viz_get_gc_json()) : undefined;
          const result = moduleInstance?._viz_gc_step() ?? -1;
          gcLog.push({ atStep: stepNumber, result });
          gcApplied = gcLog.length;
          checkpoints = checkpoints.filter((checkpoint) => checkpoint.step <= stepNumber);
          postState(undefined, undefined, false, result, undefined, undefined, undefined, undefined, undefined,
            (transition, traces, snapshot) => buildGcTransition(
              gcBefore,
              moduleInstance ? decode<LuaGcSnapshot>(moduleInstance._viz_get_gc_json()) : undefined,
              traces, result, snapshot.step, snapshot.status,
            ));
          break;
        }
        case "RESET": {
          const staleQueries = discardQueuedQueries();
          loadGeneration++;
          stateMeta = { ...meta, loadGeneration };
          leaveMicroReplay();
          moduleInstance?._viz_reset();
          if (moduleInstance) moduleInstance._viz_init();
          resetHistory();
          currentLedger = buildLedger([]);
          mainThreadAddress = undefined;
          currentCode = "";
          stepNumber = 0;
          proto = [];
          protoPending = true;
          microBaseHeap = undefined;
          baseCheckpoint = undefined;
          checkpoints = [];
          gcLog = [];
          gcApplied = 0;
          traceBaseline = 0;
          forceTraceReset = true;
          consoleBaseline = 0;
          forceConsoleReset = true;
          activeMicroTarget = undefined;
          activeMicroHit = false;
          activeMicroIncomplete = false;
          tableInspectAddress = undefined;
          stringInspectAddress = undefined;
          tableArrayOffset = 0;
          tableNodeOffset = 0;
          stringChainOffset = 0;
          gcListName = undefined;
          gcListOffset = 0;
          postState();
          replyStaleQueries(
            staleQueries,
            `Queued query was discarded because RESET advanced to generation ${loadGeneration}.`,
          );
          break;
        }
      }
    } catch (error) {
      postEngineError(error, stateMeta ?? meta);
    }
    return;
  }
  if (READ_ONLY_QUERY_TYPES.has(request.type)) {
    if (executionBusy > 0) {
      if (queryQueue.length >= MAX_QUEUED_QUERIES) {
        postQueryError(
          "Query queue is full; retry after the current execution state settles.",
          meta,
          "QUERY_QUEUE_FULL",
          true,
        );
        return;
      }
      queryQueue.push({ request, meta, generation: loadGeneration });
      return;
    }
    try {
      handleQueryRequest(request, meta);
    } catch (error) {
      postEngineError(error, meta);
    }
    return;
  }
  postEngineError(new Error(`Unsupported worker request: ${String((request as { type?: unknown }).type)}`), meta);
};
