/// <reference lib="webworker" />

import type { WorkerRequest, WorkerResponse, LuaProto, LuaSnapshot, LuaBlock, LuaTrace, AbiLayout, LuaGcSnapshot, LuaTableInspection, LuaStringInspection, LuaSymbolicTrace, LuaGcListPage, LuaValueEntry, LuaThreadInfo, LuaConsoleLine } from "./protocol";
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
type Checkpoint = { step: number; hooks: number; memory: Uint8Array };
let baseCheckpoint: Checkpoint | undefined;
let checkpoints: Checkpoint[] = [];
let suppressCheckpoints = false;
let preMicroHeap: Uint8Array | undefined;
let preMicroStep = 0;
let executionGeneration = 0;
let executionBusy = 0;
const WORKSPACE_ID = "local";
let loadGeneration = 0;
const responseMeta = (requestId?: number) => ({
  workspaceId: WORKSPACE_ID,
  loadGeneration,
  ...(requestId === undefined ? {} : { requestId }),
});
const gcListNames = [
  "allgc", "sweepgc", "finobj", "tobefnz", "fixedgc", "gray",
  "grayagain", "weak", "ephemeron", "allweak",
];

const MICRO_SLICE_INSTRUCTIONS = 500;
const MICRO_MAX_REPLAY_INSTRUCTIONS = 10_000_000;
const SEEK_SLICE_STEPS = 500;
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
  checkpoints.push({ step, hooks, memory });
  const limit = memory.length > 32 * 1024 * 1024 ? 4 : MAX_CHECKPOINTS;
  while (checkpoints.length > limit)
    checkpoints.shift();
}

function findCheckpoint(target: number): Checkpoint | undefined {
  let best = baseCheckpoint && baseCheckpoint.step <= target
    ? baseCheckpoint : undefined;
  for (const checkpoint of checkpoints) {
    if (checkpoint.step <= target && (!best || checkpoint.step > best.step))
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
) {
  if (!moduleInstance) return;
  const snapshot = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot());
  const status = statusOverride ?? snapshot.status;
  const runtimeSymbolic = status === 2
    ? decode<LuaSymbolicTrace>(moduleInstance._viz_error_symbolic_json())
    : undefined;
  if (forceTraceReset)
    traceBaseline = 0;
  const collectTraceDelta = (from: number) => {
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
  };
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
  const response: WorkerResponse = {
    ...responseMeta(),
    type: "STATE",
    status,
    snapshot,
    proto,
    blocks: decode<LuaBlock[]>(moduleInstance._viz_get_blocks_all()),
    traces: traceDelta.traces,
    traceReset,
    traceTotal: traceDelta.total,
    traceEarliest: traceDelta.earliest,
    gc: decode<LuaGcSnapshot>(moduleInstance._viz_get_gc_json()),
    gcList: inspectGcListPage() ?? null,
    consoleLines: consoleDelta.entries,
    consoleReset,
    consoleTotal: consoleDelta.total,
    ...(bytes ? { bytes } : {}),
    ...(breakpoint ? { breakpoint: true } : {}),
    ...(gcResult !== undefined ? { gcResult } : {}),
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
  self.postMessage(response);
}

async function initialize() {
  const assetUrl = (path: string) => new URL(`${import.meta.env.BASE_URL}wasm/${path}`, self.location.href).href;
  const loaded = await import(/* @vite-ignore */ assetUrl("luaviz.js")) as {
    default: (options: object) => Promise<EmscriptenModule>;
  };
  moduleInstance = await loaded.default({ locateFile: (path: string) => assetUrl(path) });
  const status = moduleInstance._viz_init();
  if (status !== 0) throw new Error(`lua_newstate failed with status ${status}`);
  const abi = decode<AbiLayout>(moduleInstance._viz_get_abi_json());
  self.postMessage({ type: "READY", abi } satisfies WorkerResponse);
}

function load(code: string) {
  if (!moduleInstance) throw new Error("Lua runtime has not initialized");
  loadGeneration++;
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
  microBaseHeap = undefined;
  preMicroHeap = undefined;
  preMicroStep = 0;
  baseCheckpoint = undefined;
  checkpoints = [];
  traceBaseline = 0;
  forceTraceReset = true;
  consoleBaseline = 0;
  forceConsoleReset = true;
  const bytes = new TextEncoder().encode(code);
  const pointer = moduleInstance._malloc(bytes.length + 1);
  if (!pointer) throw new Error("Unable to allocate Lua source buffer");
  try {
    moduleInstance.stringToUTF8(code, pointer, bytes.length + 1);
    const status = moduleInstance._viz_load(pointer, bytes.length);
    if (status !== 0) {
      const snapshot = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot());
      const error = snapshot.stack.at(-1)?.value;
      self.postMessage({ type: "COMPILE_ERROR", message: String(error ?? `Lua compile failed with status ${status}`), ...responseMeta() } satisfies WorkerResponse);
      return;
    }
    proto = decode<LuaProto[]>(moduleInstance._viz_get_proto());
  } finally {
    moduleInstance._free(pointer);
  }
  microBaseHeap = moduleInstance.HEAPU8.slice();
  baseCheckpoint = { step: 0, hooks: 0, memory: microBaseHeap };
  checkpoints = [];
  postState(1);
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
  const requested = Math.max(0, Math.trunc(target));
  if (requested === 0) {
    restoreHeap(microBaseHeap);
    stepNumber = 0;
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
    }
    inMicroReplay = false;
    preMicroHeap = undefined;
    throw error;
  }
}

async function seekTo(
  target: number,
  isCurrent: () => boolean,
  post = true,
) {
  if (!moduleInstance) return;
  leaveMicroReplay();
  const goal = Math.max(0, Math.trunc(target));
  if (goal < stepNumber) {
    const checkpoint = findCheckpoint(goal);
    if (checkpoint) {
      restoreCheckpoint(checkpoint);
    } else if (baseCheckpoint) {
      restoreCheckpoint(baseCheckpoint);
    }
    forceTraceReset = true;
    forceConsoleReset = true;
    traceBaseline = 0;
    consoleBaseline = 0;
  }
  let status = decode<LuaSnapshot>(moduleInstance._viz_get_snapshot()).status;
  let sinceYield = 0;
  let hooksAtSliceStart = moduleInstance._viz_get_runtime_hook_total();
  suppressCheckpoints = true;
  try {
    while (stepNumber < goal && status === 1) {
      if (!isCurrent()) return;
      status = advanceOnce();
      sinceYield++;
      const hookDelta = moduleInstance._viz_get_runtime_hook_total() - hooksAtSliceStart;
      if (sinceYield >= SEEK_SLICE_STEPS || hookDelta >= MAX_SLICE_HOOKS) {
        sinceYield = 0;
        hooksAtSliceStart = moduleInstance._viz_get_runtime_hook_total();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (!isCurrent()) return;
      }
    }
  } finally {
    suppressCheckpoints = false;
  }
  if (!isCurrent()) return;
  if (post) postState(status);
}

async function runToStop(
  requestId: number,
  stopId: string,
  stop: { kind: "reach-opcode"; opcode: number; protoAddress?: number; occurrence?: number; fromStep?: number }
    | { kind: "step-once"; fromStep?: number }
    | { kind: "complete" },
  maxSteps: number,
  token: number,
) {
  if (!moduleInstance) return;
  const reply = (
    outcome: "reached" | "unreached" | "complete" | "error" | "exhausted" | "cancelled" | "diverged",
    snapshot: LuaSnapshot,
    steps: number,
  ) => {
    if (token !== stopGeneration) return;
    self.postMessage({ type: "STOP_RESULT", ...responseMeta(requestId), requestId, stopId, outcome, snapshot, steps, proto } satisfies WorkerResponse);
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
    if (steps % 250 === 0 || hooksSinceYield >= MAX_SLICE_HOOKS) {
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

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  const executionRequests = new Set([
    "LOAD", "SEEK", "STEP", "RUN_CHUNK", "NEXT_LINE", "GC_STEP", "RESET",
  ]);
  if (request.type === "MICRO_SEEK") {
    stopGeneration++;
    executionGeneration++;
    const generation = ++microReplayGeneration;
    executionBusy++;
    void seekMicro(request.target, generation).catch((error: unknown) => self.postMessage({
      type: "ENGINE_ERROR",
      message: error instanceof Error ? error.message : String(error),
    } satisfies WorkerResponse)).finally(() => { executionBusy--; });
    return;
  }
  if (request.type === "CANCEL_STOP") {
    stopGeneration++;
    return;
  }
  if (request.type === "RUN_TO_STOP") {
    microReplayGeneration++;
    executionGeneration++;
    const token = ++stopGeneration;
    executionBusy++;
    void runToStop(request.requestId, request.stopId, request.stop, request.maxSteps ?? 10_000, token).catch((error: unknown) => self.postMessage({
      type: "ENGINE_ERROR",
      message: error instanceof Error ? error.message : String(error),
    } satisfies WorkerResponse)).finally(() => { executionBusy--; });
    return;
  }
  if (executionRequests.has(request.type)) {
    stopGeneration++;
    microReplayGeneration++;
    executionGeneration++;
  } else if (executionBusy > 0 && request.type !== "INIT") {
    // Never answer memory/thread/table/string queries from a heap that is
    // currently being replayed or reconstructed. The UI reissues them when
    // the next verified STATE arrives.
    return;
  }
  try {
    switch (request.type) {
      case "INIT":
        void initialize().catch((error: unknown) => self.postMessage({
          type: "ENGINE_ERROR",
          message: error instanceof Error ? error.message : String(error),
        } satisfies WorkerResponse));
        break;
      case "LOAD":
        load(request.code);
        break;
      case "STEP": {
        const token = executionGeneration;
        if (request.direction < 0) {
          executionBusy++;
          void seekTo(stepNumber - 1, () => token === executionGeneration)
            .catch((error: unknown) => self.postMessage({
              type: "ENGINE_ERROR", message: error instanceof Error ? error.message : String(error),
            } satisfies WorkerResponse)).finally(() => { executionBusy--; });
        } else {
          leaveMicroReplay();
          const status = advanceOnce();
          postState(status);
        }
        break;
      }
      case "SEEK": {
        const token = executionGeneration;
        executionBusy++;
        void seekTo(request.step, () => token === executionGeneration)
          .catch((error: unknown) => self.postMessage({
            type: "ENGINE_ERROR", message: error instanceof Error ? error.message : String(error),
          } satisfies WorkerResponse)).finally(() => { executionBusy--; });
        break;
      }
      case "RUN_CHUNK": {
        leaveMicroReplay();
        let status = 1;
        let count = 0;
        let hitBreakpoint = false;
        const hooksAtStart = moduleInstance?._viz_get_runtime_hook_total() ?? 0;
        while (count++ < request.count && status === 1) {
          status = advanceOnce();
          if ((moduleInstance?._viz_get_runtime_hook_total() ?? 0) - hooksAtStart >= MAX_SLICE_HOOKS) break;
          if (status === 1 && request.breakpoints?.length) {
            const current = decode<LuaSnapshot>(moduleInstance!._viz_get_snapshot());
            if (current.event.valid &&
                matchesBreakpoint(request.breakpoints, current.event.proto, current.event.pc)) {
              hitBreakpoint = true;
              break;
            }
          }
        }
        postState(status, undefined, hitBreakpoint);
        break;
      }
      case "NEXT_LINE": {
        leaveMicroReplay();
        const before = decode<LuaSnapshot>(moduleInstance!._viz_get_snapshot()).event.line;
        let status = 1;
        let count = 0;
        while (status === 1 && count++ < 10_000) {
          status = advanceOnce();
          if (status === 1) {
            const current = decode<LuaSnapshot>(moduleInstance!._viz_get_snapshot());
            if (current.event.valid && current.event.line !== before) break;
          }
        }
        postState(status);
        break;
      }
      case "GC_STEP": {
        leaveMicroReplay();
        const result = moduleInstance?._viz_gc_step() ?? -1;
        postState(undefined, undefined, false, result);
        break;
      }
      case "RESET":
        loadGeneration++;
        leaveMicroReplay();
        moduleInstance?._viz_reset();
        if (moduleInstance) moduleInstance._viz_init();
        currentCode = "";
        stepNumber = 0;
        proto = [];
        microBaseHeap = undefined;
        baseCheckpoint = undefined;
        checkpoints = [];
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
        break;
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
            ...responseMeta(),
            type: "INSPECT",
            ...(tableInspector ? { tableInspector } : {}),
            ...(stringInspector ? { stringInspector } : {}),
          } satisfies WorkerResponse);
        }
        break;
      case "SYMBOLIC_EXEC": {
        leaveMicroReplay();
        const symbolic = decode<LuaSymbolicTrace>(moduleInstance!._viz_symbolic_json(
          request.protoAddress, request.lastPc, request.reg,
        ));
        self.postMessage({ ...responseMeta(), type: "SYMBOLIC", symbolic } satisfies WorkerResponse);
        break;
      }
      case "RESOLVE_INDEX": {
        const result = decode<{ index: number; valid?: boolean; address?: number; syntheticNil?: boolean; value?: LuaValueEntry; error?: string }>(
          moduleInstance!._viz_index_json(Math.trunc(request.index)),
        );
        self.postMessage({ ...responseMeta(), type: "INDEX", result } satisfies WorkerResponse);
        break;
      }
      case "GET_THREADS": {
        const threads = decode<{ threads: LuaThreadInfo[] }>(moduleInstance!._viz_get_threads_json()).threads;
        self.postMessage({ ...responseMeta(), type: "THREADS", threads } satisfies WorkerResponse);
        break;
      }
      case "INSPECT_THREAD": {
        const result = decode<LuaSnapshot & { error?: string }>(
          moduleInstance!._viz_get_thread_snapshot_json(request.address >>> 0),
        );
        self.postMessage(
          result.error
            ? { ...responseMeta(), type: "THREAD_SNAPSHOT", address: request.address, snapshot: null, error: result.error } satisfies WorkerResponse
            : { ...responseMeta(), type: "THREAD_SNAPSHOT", address: request.address, snapshot: result } satisfies WorkerResponse,
        );
        break;
      }
      case "INSPECT_GC_LIST":
        leaveMicroReplay();
        gcListName = request.name;
        gcListOffset = Math.max(0, Math.trunc(request.offset));
        self.postMessage({ ...responseMeta(), type: "GC_LIST", gcList: inspectGcListPage() ?? null } satisfies WorkerResponse);
        break;
      case "READ_MEMORY": {
        if (!moduleInstance) throw new Error("Lua runtime has not initialized");
        const start = request.address >>> 0;
        const end = Math.min(start + Math.max(0, request.length), moduleInstance.HEAPU8.length);
        self.postMessage({
          ...responseMeta(),
          type: "MEMORY",
          bytes: Array.from(moduleInstance.HEAPU8.subarray(start, end)),
        } satisfies WorkerResponse);
        break;
      }
    }
  } catch (error) {
    self.postMessage({
      type: "ENGINE_ERROR",
      message: error instanceof Error ? error.message : String(error),
    } satisfies WorkerResponse);
  }
};
