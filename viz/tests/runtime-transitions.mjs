import { strict as assert } from "node:assert";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import createLuaViz from "../public/wasm/luaviz.js";

const root = resolve(import.meta.dirname, "..");
const publicDir = resolve(root, "public");

function encodeSource(source) {
  return new TextEncoder().encode(source);
}

async function createRuntime() {
  const module = await createLuaViz({ locateFile: (path) => resolve(publicDir, "wasm", path) });
  assert.equal(module._viz_init(), 0);
  return module;
}

function loadSource(module, source) {
  const bytes = encodeSource(source);
  const pointer = module._malloc(bytes.length + 1);
  module.stringToUTF8(source, pointer, bytes.length + 1);
  const status = module._viz_load(pointer, bytes.length);
  module._free(pointer);
  return status;
}

function snapshot(module) {
  const raw = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
  const transition = raw.transition;
  delete raw.transition;
  return { snapshot: raw, transition };
}

function traces(module) {
  return JSON.parse(module.UTF8ToString(module._viz_get_trace()));
}

function blocks(module) {
  return JSON.parse(module.UTF8ToString(module._viz_get_blocks_all()));
}

function runChunk(module, maxSteps = 4000) {
  const transitions = [];
  let status = 1;
  let lastSnapshot;
  for (let index = 0; index < maxSteps && status === 1; index++) {
    status = module._viz_step();
    const state = snapshot(module);
    lastSnapshot = state.snapshot;
    if (state.transition) transitions.push(state.transition);
  }
  return { status, lastSnapshot, transitions };
}

async function testDirectTransitions() {
  const module = await createRuntime();

  assert.equal(loadSource(module, "local a, b, c = 10, 20, 0\nc = a + b\nreturn c"), 0);
  const integerRun = runChunk(module);
  assert.equal(integerRun.status, 0);
  const add = integerRun.transitions.find((item) => item.opcode === "ADD");
  assert.ok(add, "ADD transition is emitted");
  assert.equal(add.operation, "completed");
  assert.equal(add.operands.find((item) => item.register === 0)?.value.value, 10);
  assert.equal(add.operands.find((item) => item.register === 1)?.value.value, 20);
  assert.ok(add.successor && add.successor.pc === add.pc + 2, "integer ADD advances past the fallback instruction");
  assert.equal(add.skipped[0]?.opcode, "MMBIN");
  assert.equal(add.skipped[0]?.pc, add.pc + 1);
  assert.ok(add.branches.some((branch) => branch.label === "integer fast path" && branch.outcome === "taken"));
  assert.ok(add.branches.some((branch) => branch.label === "float fast path" && branch.outcome === "skipped"));
  assert.ok(add.branches.some((branch) => branch.label === "MMBIN fallback" && branch.outcome === "skipped"));
  const destination = add.changes.find((change) => change.kind === "register" && change.register === 2);
  assert.ok(destination, "destination register change is reported");
  assert.equal(destination.local, "c");
  assert.equal(destination.before?.value, 0);
  assert.equal(destination.after?.tag, "integer");
  assert.equal(destination.after?.value, 30);
  assert.ok(add.eventHooks.length > 0, "transition links observed trace hooks");

  assert.equal(loadSource(module, `
local mt = { __add = function(x, y) return 7 end }
local a = setmetatable({}, mt)
local b = setmetatable({}, mt)
return a + b`), 0);
  const metaRun = runChunk(module);
  assert.equal(metaRun.status, 0);
  const fallbackAdd = metaRun.transitions.find((item) => item.opcode === "ADD");
  assert.ok(fallbackAdd);
  assert.ok(fallbackAdd.branches.some((branch) => branch.label === "integer fast path" && branch.outcome === "skipped"));
  assert.ok(fallbackAdd.branches.some((branch) => branch.label === "float fast path" && branch.outcome === "skipped"));
  assert.ok(fallbackAdd.branches.some((branch) => branch.label === "MMBIN fallback" && branch.outcome === "taken"));
  const metaInstruction = metaRun.transitions.find((item) => item.opcode.startsWith("MMBIN"));
  assert.ok(metaInstruction, "MMBIN transition is emitted");
  assert.equal(metaInstruction.operation, "called");
  assert.ok(metaInstruction.branches.some((branch) => branch.label === "metamethod fallback" && branch.outcome === "taken"));

  assert.equal(loadSource(module, "local a = { x = 42 }\nlocal b = a\nb.x = 100\nreturn a.x"), 0);
  const sharedRun = runChunk(module);
  const added = sharedRun.transitions.find((item) => item.changes.some((change) => change.field === "x" && change.after?.value === 42));
  const changed = sharedRun.transitions.find((item) => item.changes.some((change) => change.field === "x" && change.after?.value === 100));
  assert.ok(added && changed);
  const tableId = changed.changes.find((change) => change.field === "x").objectId;
  assert.ok(tableId);
  assert.equal(added.changes.find((change) => change.field === "x").objectId, tableId);
  const aliases = sharedRun.transitions.find((item) => item.operation === "completed" &&
    item.changes.some((change) => change.kind === "register" && change.after?.objectId === tableId));
  assert.ok(aliases, "register observed value links to the shared table identity");

  assert.equal(loadSource(module, `
local x = 0
local function inc() x = x + 1 return x end
local function get() return x end
inc(); inc()
return get(), inc`), 0);
  const captureRun = runChunk(module);
  const upvalueChanges = captureRun.transitions.flatMap((item) => item.changes.filter((change) => change.kind === "upvalue"));
  const writes = upvalueChanges.filter((change) => change.label === "upvalue write");
  const upvalueId = writes[0]?.objectId;
  assert.ok(upvalueId, "upvalue writes identify one upvalue object");
  assert.equal(writes.length, 2);
  assert.equal(writes[0].before?.value, 0);
  assert.equal(writes[0].after?.value, 1);
  assert.equal(writes[1].before?.value, 1);
  assert.equal(writes[1].after?.value, 2);
  assert.ok(writes.every((change) => change.objectId === upvalueId));
  assert.ok(upvalueChanges.some((change) => change.label === "upvalue closed" && change.objectId === upvalueId),
    "terminal frame close reports the upvalue transition");

  assert.equal(loadSource(module, "local t = {}\nfor i = 1, 60 do t[\"key\" .. i] = i end\nreturn t"), 0);
  const tableRun = runChunk(module);
  assert.equal(tableRun.status, 0);
  const layoutChanges = tableRun.transitions.flatMap((item) => item.changes)
    .filter((change) => change.kind === "object" && change.field === "layout");
  assert.ok(layoutChanges.length > 0, "table resizes are reported as object changes");
  assert.equal(new Set(layoutChanges.map((change) => change.objectId)).size, 1,
    "the table identity survives rehash and backing storage resize");
  const tableTraceNames = new Set(traces(module).filter((event) => event.category === "table" || event.rehash)
    .map((event) => event.name));
  for (const name of ["main-position", "free-position", "rehash", "brent-displace", "move-collision", "chain-link"]) {
    assert.ok(tableTraceNames.has(name), `table trace ${name} was observed`);
  }
  const ledger = blocks(module);
  const tableBlock = ledger.find((block) => block.id === layoutChanges[0].objectId);
  assert.ok(tableBlock && tableBlock.freed === 0 && (tableBlock.tag & 0x0f) === 5);

  assert.equal(loadSource(module, `
local held = {}
local weak = setmetatable({}, { __mode = "v" })
weak.keep = "string"
weak.gone = held
held = nil
return weak`), 0);
  const weakRun = runChunk(module);
  assert.equal(weakRun.status, 0);
  let weakTrace;
  let weakHook = -1;
  let clearedAddress = 0;
  let clearedBlockId;
  let freedHook = -1;
  for (let step = 0; step < 12; step++) {
    module._viz_gc_step();
    const currentTraces = traces(module);
    if (!weakTrace) {
      weakTrace = currentTraces.find((event) => event.category === "gc" && event.name === "weak-clear-value");
      if (weakTrace) {
        weakHook = weakTrace.hook;
        clearedAddress = weakTrace.aux;
        const currentBlocks = blocks(module);
        const cleared = currentBlocks.find((block) => block.address === clearedAddress);
        clearedBlockId = cleared?.id;
        assert.ok(cleared, "cleared object address belongs to the allocation ledger");
      }
    }
    if (weakTrace) {
      const free = currentTraces.find((event) => event.category === "alloc" &&
        event.name === "free" && event.subject === clearedAddress && event.hook > weakHook);
      if (free) { freedHook = free.hook; break; }
    }
  }
  assert.ok(weakTrace, "weak value clearing emits a distinct collector trace");
  assert.ok(clearedBlockId, "weak clear resolves the cleared object identity");
  assert.ok(weakTrace.subject > 0 && weakTrace.aux > 0);
  const finalBlocks = blocks(module);
  if (freedHook >= 0) {
    assert.ok(freedHook > weakHook, "weak clearing is observed before the object allocation is freed");
    assert.ok(finalBlocks.some((block) => block.id === clearedBlockId && block.freed > 0),
      "the cleared object is later reclaimed under the same ledger identity");
  }
}

async function testAddressReuseIdentity() {
  const module = await createRuntime();
  assert.equal(loadSource(module, `
local weak = setmetatable({}, { __mode = "v" })
for i = 1, 80 do
  local t = { x = i }
  weak[i] = t
  if i % 5 == 0 then collectgarbage("step") end
end
return weak`), 0);
  const run = runChunk(module, 2000);
  assert.equal(run.status, 0);
  for (let index = 0; index < 20; index++) module._viz_gc_step();
  const ledger = blocks(module);
  const tablesByAddress = new Map();
  for (const block of ledger) {
    if ((block.tag & 0x0f) !== 5 || !block.id) continue;
    const list = tablesByAddress.get(block.address) ?? [];
    list.push(block);
    tablesByAddress.set(block.address, list);
  }
  const reused = [...tablesByAddress.values()].filter((list) => list.length > 1);
  assert.ok(reused.length > 0, "allocator reused table addresses after collection");
  for (const list of reused) {
    assert.equal(new Set(list.map((block) => block.id)).size, list.length,
      "every lifetime at one address has a distinct run-local identity");
    assert.ok(list.some((block) => block.freed === 0) || list.some((block) => block.freed > 0));
  }
  assert.ok(reused.some((list) => list.length > 1 &&
    list.some((block) => block.freed > 0)),
  "reclamation and later reuse at one address retain distinct lifetimes");
}

async function createWorkerHarness() {
  const directory = await mkdtemp(join(tmpdir(), "luaviz-runtime-"));
  const outfile = join(directory, "worker.mjs");
  await build({
    entryPoints: [resolve(root, "src/worker/luaWorker.ts")],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
    logLevel: "silent",
    define: { "import.meta.env.BASE_URL": JSON.stringify(publicDir + "/") },
  });
  const queue = [];
  globalThis.self = {
    location: { href: "file:///" },
    postMessage: (message) => { queue.push(message); },
    onmessage: null,
  };
  await import(pathToFileURL(outfile).href);
  const send = (message) => self.onmessage({ data: message });
  const waitFor = (predicate, timeout = 8000) => new Promise((resolvePromise, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      const index = queue.findIndex(predicate);
      if (index >= 0) {
        clearInterval(timer);
        const matched = queue[index];
        queue.splice(0, index + 1);
        resolvePromise(matched);
        return;
      }
      if (Date.now() - started > timeout) {
        clearInterval(timer);
        reject(new Error(`worker timeout; queued ${JSON.stringify(queue.slice(-3)).slice(0, 800)}`));
      }
    }, 2);
  });
  const request = async (message, predicate) => {
    send(message);
    const response = await waitFor(predicate);
    return response;
  };
  const requestState = (message) => request(message, (item) => item.type === "STATE" || item.type === "ENGINE_ERROR");
  const cleanup = () => rm(directory, { recursive: true, force: true });
  return { send, waitFor, request, requestState, cleanup };
}

async function testWorkerMicroPosition() {
  const harness = await createWorkerHarness();
  try {
    const ready = await harness.request({ type: "INIT" }, (message) => message.type === "READY");
    assert.equal(ready.type, "READY");
    const requestState = async (message) => {
      const state = await harness.request(message,
        (item) => item.type === "STATE" || item.type === "ENGINE_ERROR");
      assert.equal(state.type, "STATE", state.message);
      assert.equal(typeof state.microPosition, "number", `${message.type} reports microPosition`);
      assert.ok(Number.isInteger(state.microPosition) && state.microPosition >= 0,
        "microPosition is a non-negative hook coordinate");
      return state;
    };
    const maxRuntimeHook = (state) => state.traces.reduce(
      (maximum, trace) => Math.max(maximum, trace.runtimeHook ?? 0), 0);

    let state = await requestState({
      type: "LOAD", code: "local a = 10\nlocal b = 20\nreturn a + b",
    });
    assert.equal(state.microPosition, 0, "compile hooks do not advance microPosition");
    assert.ok(state.traces.length > 0, "compile emits traces");
    assert.ok(state.traces.every((trace) => (trace.runtimeHook ?? 0) === 0),
      "compile traces report runtimeHook 0");
    assert.equal(maxRuntimeHook(state), 0, "compile events are excluded from the hook coordinate");

    const positions = [];
    const steps = [];
    for (let index = 0; index < 3; index++) {
      state = await requestState({ type: "STEP", direction: 1 });
      assert.equal(state.snapshot.status, 1);
      assert.ok(state.microPosition > (positions.at(-1) ?? 0),
        "microPosition advances with executed runtime hooks");
      assert.equal(state.microPosition, maxRuntimeHook(state),
        "microPosition matches the newest runtime hook after STEP");
      positions.push(state.microPosition);
      steps.push(state.snapshot.step);
    }
    assert.ok(steps.at(-1) > steps[0], "several instructions stepped");
    const pausedPosition = state.microPosition;
    const pausedStep = state.snapshot.step;

    state = await requestState({ type: "MICRO_SEEK", target: pausedPosition + 1 });
    assert.equal(state.microTarget, pausedPosition + 1);
    assert.equal(state.microHit, true);
    assert.equal(state.microPosition, pausedPosition + 1,
      "microPosition reports the stopped hook after micro replay");
    assert.equal(maxRuntimeHook(state), pausedPosition + 1,
      "seeking to microPosition+1 stops at the next runtime hook");
    assert.equal(state.transition?.kind, "micro");
    const forwardPosition = state.microPosition;

    state = await requestState({ type: "MICRO_SEEK", target: forwardPosition - 1 });
    assert.equal(state.microTarget, forwardPosition - 1);
    assert.equal(state.microHit, true);
    assert.equal(state.microPosition, forwardPosition - 1,
      "seeking to microPosition-1 goes back one runtime hook");
    assert.equal(maxRuntimeHook(state), forwardPosition - 1);
    assert.ok(state.snapshot.step <= pausedStep, "backward micro seek returns to the earlier paused state");

    state = await requestState({ type: "SEEK", step: steps[0] });
    assert.equal(state.snapshot.step, steps[0]);
    assert.equal(state.microPosition, positions[0],
      "backtracking restores the earlier state's microPosition");
    state = await requestState({ type: "STEP", direction: -1 });
    assert.equal(state.snapshot.step, 0);
    assert.equal(state.microPosition, 0, "backward STEP restores the baseline hook coordinate");
    state = await requestState({ type: "SEEK", step: pausedStep });
    assert.equal(state.snapshot.step, pausedStep);
    assert.equal(state.microPosition, pausedPosition,
      "replaying forward restore lands on the same hook coordinate");

    state = await requestState({
      type: "LOAD", code: "local total = 0\nfor i = 1, 20 do total = total + i end\nreturn total",
    });
    state = await requestState({ type: "STEP", direction: 1 });
    let previousPosition = state.microPosition;
    assert.ok(previousPosition > 0, "first STEP advances microPosition");
    state = await requestState({ type: "NEXT_LINE", direction: 1 });
    assert.equal(state.transition?.kind, "line");
    assert.ok(state.microPosition > previousPosition, "line step advances microPosition");
    previousPosition = state.microPosition;
    state = await requestState({ type: "RUN_CHUNK", count: 2 });
    assert.equal(state.transition?.kind, "run");
    assert.ok(state.microPosition > previousPosition, "run step advances microPosition");
    previousPosition = state.microPosition;
    state = await requestState({ type: "GC_STEP", direction: 1 });
    assert.equal(state.transition?.kind, "gc");
    assert.ok(state.microPosition >= previousPosition, "GC step reports restored hook coordinate");
    previousPosition = state.microPosition;
    state = await requestState({ type: "GC_STEP", direction: -1 });
    assert.equal(state.transition?.kind, "gc");
    assert.ok(state.microPosition >= 0 && state.microPosition <= previousPosition,
      "reverse GC reports the restored hook coordinate");
  } finally {
    await harness.cleanup();
  }
}

async function testWorkerRuntime() {
  const harness = await createWorkerHarness();
  try {
    const ready = await harness.request({ type: "INIT" }, (message) => message.type === "READY");
    assert.ok(ready.abi.structs.Value && ready.abi.structs.Value.size > 0);

    const load = async (code) => {
      const state = await harness.requestState({ type: "LOAD", code });
      assert.equal(state.type, "STATE", state.message);
      return state;
    };
    const step = async () => {
      const state = await harness.requestState({ type: "STEP", direction: 1 });
      assert.equal(state.type, "STATE", state.message);
      return state;
    };
    const seek = async (stepNumber) => {
      const state = await harness.requestState({ type: "SEEK", step: stepNumber });
      assert.equal(state.type, "STATE", state.message);
      return state;
    };

    await load("local a = { x = 42 }\nlocal b = a\nb.x = 100\nreturn a.x");
    let state;
    let tableId;
    for (let index = 0; index < 20; index++) {
      state = await step();
      const changed = state.transition?.changes.find((change) => change.kind === "object" && change.field === "x");
      if (changed) tableId = changed.objectId;
      if (tableId && changed?.after?.value === 100) break;
      if (state.snapshot.status !== 1) break;
    }
    assert.ok(tableId, "shared table identity captured from transition");
    let object = await harness.request({ type: "INSPECT_OBJECT", requestId: 1, objectId: tableId },
      (message) => message.type === "OBJECT");
    assert.equal(object.error, undefined);
    assert.equal(object.object.objectId, tableId);
    assert.equal(object.object.kind, "table");
    assert.equal(object.object.entries.find((entry) => entry.key.value === "x")?.value.value, 100);
    assert.ok(object.object.references.some((ref) => ref.relationship === "strong" && ref.label.includes("x")));
    assert.ok((object.object.incoming ?? []).length >= 1, "shared table reports incoming references");
    assert.ok(object.object.rootPath?.length >= 1, "reachable object reports a retaining path from a root");
    assert.equal(object.object.rootPath.at(-1).objectId, tableId);
    assert.ok(object.object.gc?.color && object.object.gc?.age);

    const seekState = await seek(4);
    assert.equal(seekState.snapshot.step, 4);
    assert.equal(seekState.transition?.opcode, "MOVE");
    object = await harness.request({ type: "INSPECT_OBJECT", requestId: 2, objectId: tableId },
      (message) => message.type === "OBJECT");
    assert.equal(object.object.entries.find((entry) => entry.key.value === "x")?.value.value, 42);
    const afterReverseHistory = await harness.request({
      type: "QUERY_HISTORY", requestId: 3, scope: "changes", offset: 0, limit: 100,
    }, (message) => message.type === "HISTORY");
    assert.ok(afterReverseHistory.page.latestStep <= 4);
    assert.ok(afterReverseHistory.page.entries.every((entry) => entry.step <= 4));
    assert.ok(!afterReverseHistory.page.entries.some((entry) => entry.change?.after?.value === 100));

    const watchRequest = {
      type: "RUN_UNTIL_CHANGED", requestId: 4, maxSteps: 10,
      watch: { kind: "field", objectId: tableId, key: "x" },
    };
    const watchOutcome = await harness.request(watchRequest,
      (message) => message.type === "WATCH_RESULT" || message.type === "ENGINE_ERROR");
    assert.equal(watchOutcome.type, "WATCH_RESULT");
    assert.equal(watchOutcome.outcome, "changed");
    assert.equal(watchOutcome.change?.kind, "object");
    assert.equal(watchOutcome.change?.before?.value, 42);
    assert.equal(watchOutcome.change?.after?.value, 100);
    assert.equal(watchOutcome.transition?.opcode, "SETFIELD");
    assert.equal(watchOutcome.steps, 1);
    state = await harness.requestState({ type: "SEEK", step: 4 });
    const watchAfterSeek = await harness.request({ ...watchRequest, requestId: 5 },
      (message) => message.type === "WATCH_RESULT" || message.type === "ENGINE_ERROR");
    assert.equal(watchAfterSeek.outcome, "changed");
    assert.equal(watchAfterSeek.change?.after?.value, 100);

    await load("local x = 1\nx = 2\nreturn x");
    for (let index = 0; index < 8; index++) {
      state = await step();
      const frame = state.snapshot.callInfos.find((entry) => entry.current && entry.isLua);
      const slot = state.snapshot.stack.find((entry) => frame && entry.slot === frame.baseSlot);
      if (slot?.value === 1) break;
    }
    const localFrame = state.snapshot.callInfos.find((entry) => entry.current && entry.isLua);
    const localWatch = await harness.request({
      type: "RUN_UNTIL_CHANGED", requestId: 6, maxSteps: 12,
      watch: { kind: "local", frameAddress: localFrame.address, local: "x" },
    }, (message) => message.type === "WATCH_RESULT" || message.type === "ENGINE_ERROR");
    assert.equal(localWatch.outcome, "changed");
    assert.equal(localWatch.change?.local, "x");
    assert.equal(localWatch.change?.before?.value, 1);
    assert.equal(localWatch.change?.after?.value, 2);

    await load("local x = 1\nreturn x");
    state = await step();
    state = await step();
    const exitFrame = state.snapshot.callInfos.find((entry) => entry.current && entry.isLua);
    const exitWatch = await harness.request({
      type: "RUN_UNTIL_CHANGED", requestId: 7, maxSteps: 20,
      watch: { kind: "local", frameAddress: exitFrame.address, local: "x" },
    }, (message) => message.type === "WATCH_RESULT" || message.type === "ENGINE_ERROR");
    assert.equal(exitWatch.outcome, "complete");
    assert.match(exitWatch.reason ?? "", /frame exited|program-complete|left scope/);

    await load("local x = 0\nlocal function inc() x = x + 1 return x end\ninc()\ninc()\nreturn x");
    let upvalueId;
    for (let index = 0; index < 20; index++) {
      state = await step();
      const opened = state.transition?.changes.find((change) => change.kind === "upvalue" && change.label === "upvalue opened");
      if (opened) { upvalueId = opened.objectId; break; }
      if (state.snapshot.status !== 1) break;
    }
    assert.ok(upvalueId);
    const upvalueObject = await harness.request({ type: "INSPECT_OBJECT", requestId: 8, objectId: upvalueId },
      (message) => message.type === "OBJECT");
    assert.equal(upvalueObject.object.kind, "upvalue");
    assert.equal(upvalueObject.object.value?.value, 0);
    const namedUpvalueWatch = await harness.request({
      type: "RUN_UNTIL_CHANGED", requestId: 9, maxSteps: 40,
      watch: { kind: "upvalue", local: "x" },
    }, (message) => message.type === "WATCH_RESULT" || message.type === "ENGINE_ERROR");
    assert.equal(namedUpvalueWatch.outcome, "changed");
    assert.equal(namedUpvalueWatch.change?.kind, "upvalue");
    assert.equal(namedUpvalueWatch.change?.local, "x");
    assert.equal(namedUpvalueWatch.change?.before?.value, 0);
    assert.equal(namedUpvalueWatch.change?.after?.value, 1);
    const upvalueWatch = await harness.request({
      type: "RUN_UNTIL_CHANGED", requestId: 19, maxSteps: 40,
      watch: { kind: "upvalue", objectId: upvalueId },
    }, (message) => message.type === "WATCH_RESULT" || message.type === "ENGINE_ERROR");
    assert.equal(upvalueWatch.outcome, "changed");
    assert.equal(upvalueWatch.change?.kind, "upvalue");
    assert.equal(upvalueWatch.change?.before?.value, 1);
    assert.equal(upvalueWatch.change?.after?.value, 2);

    await load("local t = { x = 1 }\nwhile true do end");
    for (let index = 0; index < 8; index++) {
      state = await step();
      if (state.transition?.changes.some((change) => change.field === "x")) break;
    }
    const loopTableId = [...state.blocks].reverse()
      .find((block) => block.freed === 0 && (block.tag & 0x0f) === 5)?.id;
    assert.ok(loopTableId);
    const budgetWatch = await harness.request({
      type: "RUN_UNTIL_CHANGED", requestId: 10, maxSteps: 3,
      watch: { kind: "field", objectId: loopTableId, key: "never" },
    }, (message) => message.type === "WATCH_RESULT" || message.type === "ENGINE_ERROR");
    assert.equal(budgetWatch.outcome, "exhausted");
    assert.equal(budgetWatch.steps, 3);

    harness.send({
      type: "RUN_UNTIL_CHANGED", requestId: 11, maxSteps: 100000,
      watch: { kind: "field", objectId: loopTableId, key: "never" },
    });
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 30));
    harness.send({ type: "CANCEL_STOP", requestId: 11 });
    const cancelled = await harness.waitFor((message) => message.type === "WATCH_RESULT" || message.type === "ENGINE_ERROR");
    assert.equal(cancelled.type, "WATCH_RESULT");
    assert.equal(cancelled.outcome, "cancelled");
    assert.ok(cancelled.steps > 0);

    await load("local total = 0\nfor i = 1, 30 do total = total + i end\nreturn total");
    await step();
    await step();
    const forwardSeek = await seek(18);
    assert.ok(forwardSeek.snapshot.step >= 10);
    assert.ok(forwardSeek.transition);
    const gapHistory = await harness.request({
      type: "QUERY_HISTORY", requestId: 12, scope: "changes", offset: 0, limit: 100,
    }, (message) => message.type === "HISTORY");
    assert.ok(gapHistory.page.entries.length > 0);
    assert.match(gapHistory.page.unavailable ?? "", /gap|offset/);
    const baselineSeek = await seek(0);
    assert.equal(baselineSeek.snapshot.step, 0);
    const clearedHistory = await harness.request({
      type: "QUERY_HISTORY", requestId: 13, scope: "changes", offset: 0, limit: 100,
    }, (message) => message.type === "HISTORY");
    assert.equal(clearedHistory.page.total, 0);
    assert.ok(clearedHistory.page.entries.length === 0);
    const boundedHistory = await harness.request({
      type: "QUERY_HISTORY", requestId: 14, scope: "events", offset: 0, limit: 10000,
    }, (message) => message.type === "HISTORY");
    assert.ok(boundedHistory.page.entries.length <= 128);
    const outOfRangeHistory = await harness.request({
      type: "QUERY_HISTORY", requestId: 15, scope: "events", offset: 999999, limit: 10,
    }, (message) => message.type === "HISTORY");
    assert.equal(outOfRangeHistory.page.entries.length, 0);
    assert.equal(outOfRangeHistory.page.total, boundedHistory.page.total);

    await load(`
local held = {}
local weak = setmetatable({}, { __mode = "v" })
weak.keep = "string"
weak.gone = held
held = nil
return weak`);
    for (let index = 0; index < 40; index++) {
      state = await step();
      if (state.snapshot.status !== 1) break;
    }
    let weakChange;
    let clearedId;
    for (let index = 0; index < 8 && !weakChange; index++) {
      state = await harness.requestState({ type: "GC_STEP", direction: 1 });
      assert.equal(state.transition?.kind, "gc");
      weakChange = state.transition.changes.find((change) => change.field === "weak-clear");
      if (weakChange) clearedId = weakChange.before?.objectId;
    }
    assert.ok(weakChange, "GC transition reports weak-entry clearing");
    assert.equal(weakChange.before?.tag, "table");
    assert.equal(weakChange.after?.tag, "nil");
    assert.ok(clearedId);
    const weakHistory = await harness.request({
      type: "QUERY_HISTORY", requestId: 16, scope: "events", kind: "weak-clear", offset: 0, limit: 20,
    }, (message) => message.type === "HISTORY");
    assert.ok(weakHistory.page.total >= 1);
    assert.ok(weakHistory.page.entries.some((entry) => entry.trace?.name.startsWith("weak-clear")));
    let freedChange;
    for (let index = 0; index < 8 && !freedChange; index++) {
      state = await harness.requestState({ type: "GC_STEP", direction: 1 });
      freedChange = state.transition?.changes.find((change) => change.kind === "free" && change.objectId === clearedId);
    }
    if (freedChange) {
      const freedObject = await harness.request({ type: "INSPECT_OBJECT", requestId: 17, objectId: clearedId },
        (message) => message.type === "OBJECT");
      assert.ok(freedObject.error);
      assert.equal(freedObject.object, null);
    }
    const weakTableState = state.blocks.find((block) => block.id === weakChange.objectId);
    if (weakTableState) {
      const weakObject = await harness.request({ type: "INSPECT_OBJECT", requestId: 18, objectId: weakChange.objectId },
        (message) => message.type === "OBJECT");
      assert.equal(weakObject.object?.gc?.weakMode, "values");
      assert.ok(!weakObject.object.entries.some((entry) => entry.key.value === "gone"));
    }

    await load("local a = 10\nlocal b = 20\nreturn a + b");
    let microState = await harness.requestState({ type: "MICRO_SEEK", target: 7 });
    assert.equal(microState.microTarget, 7);
    assert.equal(microState.microHit, true);
    assert.equal(microState.transition?.kind, "micro");
    assert.equal(microState.transition?.operation, "in-progress");
    assert.equal(microState.transition?.opcode, "LOADI");
    microState = await harness.requestState({ type: "MICRO_SEEK", target: 9 });
    assert.equal(microState.transition?.kind, "micro");
    assert.equal(microState.transition?.operation, "completed");
    assert.equal(microState.transition?.opcode, "LOADI");

    await load("local total = 0\nfor i = 1, 20 do total = total + i end\nreturn total");
    await step();
    let lineState = await harness.requestState({ type: "NEXT_LINE", direction: 1 });
    assert.equal(lineState.transition?.kind, "line");
    const runState = await harness.requestState({ type: "RUN_CHUNK", count: 2 });
    assert.equal(runState.transition?.kind, "run");
    const gcState = await harness.requestState({ type: "GC_STEP", direction: 1 });
    assert.equal(gcState.transition?.kind, "gc");
    const gcReverseState = await harness.requestState({ type: "GC_STEP", direction: -1 });
    assert.equal(gcReverseState.transition?.kind, "gc");
  } finally {
    await harness.cleanup();
  }
}

await testDirectTransitions();
await testAddressReuseIdentity();
await testWorkerMicroPosition();
await testWorkerRuntime();
console.log("Runtime transition, inspection, history, watch and GC evidence tests passed");
