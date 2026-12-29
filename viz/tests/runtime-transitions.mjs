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
  return { send, waitFor, request, requestState, pending: () => queue.slice(), cleanup };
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

    await requestState({ type: "LOAD", code: "local a = 1\nreturn a" });
    state = await requestState({ type: "NEXT_LINE", direction: 1 });
    assert.ok(state.snapshot.step > 0);
    state = await requestState({ type: "NEXT_LINE", direction: -1 });
    assert.equal(state.snapshot.step, 0, "reverse line from the first source boundary returns to the compile baseline");
  } finally {
    await harness.cleanup();
  }
}

async function testCheckpointReplayEvidence() {
  const harness = await createWorkerHarness();
  try {
    await harness.request({ type: "INIT" }, (message) => message.type === "READY");
    const requestState = async (message) => {
      const state = await harness.requestState(message);
      assert.equal(state.type, "STATE", state.message);
      return state;
    };
    const source = "local total = 0\nfor i = 1, 800 do total = total + i end\nreturn total";
    let state = await requestState({ type: "LOAD", code: source });
    const generation = state.loadGeneration;
    const byStep = new Map([[0, state]]);
    for (let stepNumber = 1; stepNumber <= 800; stepNumber++) {
      state = await requestState({ type: "STEP", direction: 1 });
      if ([63, 64, 65, 192, 768, 800].includes(state.snapshot.step)) byStep.set(state.snapshot.step, state);
      if (state.snapshot.step === 800) break;
    }
    for (const target of [0, 63, 64, 65]) {
      const expected = byStep.get(target);
      assert.ok(expected, `direct execution reached boundary ${target}`);
      const replayed = await requestState({ type: "SEEK", step: target });
      assert.equal(replayed.loadGeneration, generation);
      assert.equal(replayed.snapshot.step, target);
      assert.deepEqual(replayed.snapshot, expected.snapshot, `baseline/boundary ${target} snapshot matches direct execution`);
      assert.deepEqual(replayed.blocks, expected.blocks, `baseline/boundary ${target} allocation identities match`);
    }

    // At this point 800 is well past the eight-checkpoint retention window:
    // seeking 64 must replay from the baseline, while 768 uses retained history.
    state = await requestState({ type: "SEEK", step: 800 });
    for (const target of [64, 768, 800]) {
      const replayed = await requestState({ type: "SEEK", step: target });
      assert.equal(replayed.snapshot.step, target);
      assert.deepEqual(replayed.snapshot, byStep.get(target)?.snapshot ?? state.snapshot,
        `seek to ${target} reproduces a direct snapshot`);
    }

    // Explicit GC operations at one VM step form separate replay coordinates.
    const preGc = await requestState({ type: "SEEK", step: 64 });
    const beforeGc = await requestState({ type: "GC_STEP", direction: 1 });
    const afterGc = await requestState({ type: "GC_STEP", direction: 1 });
    assert.equal(beforeGc.snapshot.step, 64);
    assert.equal(afterGc.snapshot.step, 64, "GC actions do not advance the VM step");
    const replayGc = await requestState({ type: "GC_STEP", direction: -1 });
    assert.deepEqual(replayGc.snapshot, beforeGc.snapshot, "first same-step GC action replays identically");
    assert.deepEqual(replayGc.blocks.filter((block) => block.freed === 0).map((block) => block.id),
      beforeGc.blocks.filter((block) => block.freed === 0).map((block) => block.id),
      "first same-step GC action preserves live allocation identities");
    const replaySecondGc = await requestState({ type: "GC_STEP", direction: -1 });
    assert.deepEqual(replaySecondGc.snapshot, preGc.snapshot, "reversing the second same-step GC restores pre-GC state");
    const branchedGc = await requestState({ type: "GC_STEP", direction: 1 });
    assert.deepEqual(branchedGc.snapshot, beforeGc.snapshot, "GC can be replayed after reversing at the same VM step");
    assert.deepEqual(branchedGc.blocks.filter((block) => block.freed === 0).map((block) => block.id),
      beforeGc.blocks.filter((block) => block.freed === 0).map((block) => block.id),
      "replayed GC retains the same live allocation identities");
  } finally {
    await harness.cleanup();
  }
}

async function testProtoTransferLifecycle() {
  const harness = await createWorkerHarness();
  try {
    await harness.request({ type: "INIT" }, (message) => message.type === "READY");
    const loaded = await harness.requestState({ type: "LOAD", code: "local value = 42\nreturn value" });
    assert.equal(loaded.type, "STATE", loaded.message);
    assert.ok(Array.isArray(loaded.proto) && loaded.proto.length > 0, "successful LOAD sends its prototype tree");
    const stepped = await harness.requestState({ type: "STEP", direction: 1 });
    assert.equal(stepped.type, "STATE", stepped.message);
    assert.equal(Object.hasOwn(stepped, "proto"), false, "later STATE messages omit the unchanged prototype tree");
    const failed = await harness.request({ type: "LOAD", code: "local =" },
      (message) => message.type === "COMPILE_ERROR");
    assert.equal(failed.type, "COMPILE_ERROR", "invalid source reports a compile error without replacing stale disassembly");
    const reloaded = await harness.requestState({ type: "LOAD", code: "return 7" });
    assert.equal(reloaded.type, "STATE", reloaded.message);
    assert.ok(Array.isArray(reloaded.proto) && reloaded.proto.length > 0,
      "the next successful LOAD sends its new prototype tree after a compile error");
  } finally {
    await harness.cleanup();
  }
}

async function testReplayInterruptionAndDivergence() {
  const harness = await createWorkerHarness();
  try {
    await harness.request({ type: "INIT" }, (message) => message.type === "READY");
    const code = "local total = 0\nfor i = 1, 100000 do total = total + i end\nreturn total";
    let state = await harness.requestState({ type: "LOAD", code });
    assert.equal(state.type, "STATE", state.message);
    const generation = state.loadGeneration;
    const target = await harness.requestState({ type: "SEEK", step: 1000 });
    assert.equal(target.type, "STATE", target.message);
    assert.equal(target.snapshot.step, 1000);
    const targetSnapshot = target.snapshot;
    const targetLiveIds = target.blocks.filter((block) => block.freed === 0).map((block) => block.id);

    // SEEK yields during long replays. A newer SEEK advances executionGeneration,
    // invalidating the old replay; only the replacement request may publish state.
    harness.send({ type: "SEEK", step: 100000, loadGeneration: generation });
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 20));
    state = await harness.requestState({ type: "SEEK", step: 1000 });
    assert.equal(state.type, "STATE", state.message);
    assert.equal(state.snapshot.status, targetSnapshot.status, "replacement seek reports the exact VM status");
    assert.deepEqual(state.snapshot, targetSnapshot, "replacement seek reaches the original exact target");
    assert.deepEqual(state.blocks.filter((block) => block.freed === 0).map((block) => block.id), targetLiveIds,
      "replacement seek restores the same live allocation identities");
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 20));
    assert.ok(!harness.pending().some((message) => message.type === "STATE" && message.snapshot?.step === 100000),
      "interrupted seek never publishes a stale target state");

    // Use a short real WASM program for deterministic terminal divergence: the
    // step-once origin is beyond completion, so the worker returns diverged.
    state = await harness.requestState({ type: "LOAD", code: "local x = 1\nreturn x" });
    assert.equal(state.type, "STATE", state.message);
    const shortGeneration = state.loadGeneration;
    const divergenceId = 8102;
    const diverged = await harness.request({
      type: "RUN_TO_STOP", requestId: divergenceId, stopId: "past-end", maxSteps: 1,
      stop: { kind: "step-once", fromStep: 10000 }, loadGeneration: shortGeneration,
    }, (message) => message.type === "STOP_RESULT" && message.requestId === divergenceId);
    assert.equal(diverged.outcome, "diverged");
    assert.equal(diverged.snapshot.status, 0, "divergence reports the actual completed VM status");
    assert.ok(diverged.snapshot.step < 10000, "divergence reports the terminal step before the requested origin");
    assert.equal(diverged.loadGeneration, shortGeneration);
    state = await harness.requestState({ type: "SEEK", step: 1 });
    assert.equal(state.snapshot.step, 1, "seek retry after divergence reaches the requested step");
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
    assert.match(localFrame.activation, /^act\d+$/);
    const localWatch = await harness.request({
      type: "RUN_UNTIL_CHANGED", requestId: 6, maxSteps: 12,
      watch: { kind: "local", frameAddress: localFrame.address, activation: localFrame.activation, local: "x" },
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

async function testWorkerQueuedQueries() {
  const harness = await createWorkerHarness();
  const longProgram = `
local t = { x = 42 }
local s = 0
for i = 1, 2000 do s = s + i end
return t`;
  try {
    await harness.request({ type: "INIT" }, (message) => message.type === "READY");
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

    let state = await load(longProgram);
    const generation = state.loadGeneration;
    let tableId;
    for (let index = 0; index < 40; index++) {
      state = await step();
      tableId = state.transition?.changes.find((change) =>
        change.kind === "object" && change.field === "x" && change.objectId)?.objectId;
      if (tableId) break;
      if (state.snapshot.status !== 1) break;
    }
    assert.ok(tableId, "table identity captured before queued async seek");

    const seekRequest = {
      type: "SEEK", step: 1500, workspaceId: "echo-ws", loadGeneration: generation,
    };
    harness.send(seekRequest);
    harness.send({
      type: "READ_MEMORY", address: 0, length: 32, requestId: 201,
      workspaceId: "echo-ws", loadGeneration: generation,
    });
    harness.send({
      type: "INSPECT_OBJECT", objectId: tableId, requestId: 202,
      workspaceId: "echo-ws", loadGeneration: generation,
    });
    harness.send({
      type: "QUERY_HISTORY", requestId: 203, scope: "changes", offset: 0, limit: 20,
      workspaceId: "echo-ws", loadGeneration: generation,
    });
    harness.send({
      type: "GET_THREADS", requestId: 204,
      workspaceId: "echo-ws", loadGeneration: generation,
    });

    const finalState = await harness.waitFor((message) =>
      message.type === "STATE" && message.snapshot?.step === 1500);
    assert.equal(finalState.workspaceId, "echo-ws");
    assert.equal(finalState.loadGeneration, generation);
    const memory = await harness.waitFor((message) => message.type === "MEMORY");
    const object = await harness.waitFor((message) => message.type === "OBJECT");
    const history = await harness.waitFor((message) => message.type === "HISTORY");
    const threads = await harness.waitFor((message) => message.type === "THREADS");
    assert.equal(memory.requestId, 201);
    assert.equal(memory.workspaceId, "echo-ws");
    assert.equal(memory.loadGeneration, generation);
    assert.equal(memory.snapshotStep, finalState.snapshot.step);
    assert.equal(memory.bytes.length, 32);
    assert.equal(object.requestId, 202);
    assert.equal(object.workspaceId, "echo-ws");
    assert.equal(object.loadGeneration, generation);
    assert.equal(object.snapshotStep, finalState.snapshot.step);
    assert.equal(object.object.objectId, tableId);
    assert.equal(object.object.entries.find((entry) => entry.key.value === "x")?.value.value, 42);
    assert.equal(history.requestId, 203);
    assert.equal(history.workspaceId, "echo-ws");
    assert.equal(history.loadGeneration, generation);
    assert.equal(history.snapshotStep, finalState.snapshot.step);
    assert.ok(history.page.entries.length > 0);
    assert.equal(threads.requestId, 204);
    assert.equal(threads.workspaceId, "echo-ws");
    assert.equal(threads.loadGeneration, generation);
    assert.ok(threads.threads.length > 0);

    // A newer LOAD discards queries still queued behind the superseded seek.
    state = await load(`
local s = 0
for i = 1, 4000 do s = s + i end
return s`);
    const loadGeneration = state.loadGeneration;
    harness.send({ type: "SEEK", step: 3000, loadGeneration });
    harness.send({ type: "READ_MEMORY", address: 0, length: 16, requestId: 301, workspaceId: "echo-ws", loadGeneration });
    harness.send({ type: "INSPECT_OBJECT", objectId: "missing-object", requestId: 302, workspaceId: "echo-ws", loadGeneration });
    harness.send({ type: "QUERY_HISTORY", requestId: 303, scope: "changes", offset: 0, limit: 10, workspaceId: "echo-ws", loadGeneration });
    harness.send({ type: "LOAD", code: "return 1", workspaceId: "echo-ws", loadGeneration });
    const loaded = await harness.waitFor((message) =>
      message.type === "STATE" && message.loadGeneration === loadGeneration + 1);
    assert.equal(loaded.snapshot.step, 0);
    for (const requestId of [301, 302, 303]) {
      const stale = await harness.waitFor((message) =>
        message.type === "ERROR" && message.requestId === requestId);
      assert.equal(stale.code, "STALE_LOAD_GENERATION");
      assert.equal(stale.workspaceId, "echo-ws");
      assert.equal(stale.loadGeneration, loadGeneration);
    }
    assert.ok(!harness.pending().some((message) =>
      message.requestId === 301 || message.requestId === 302 || message.requestId === 303),
      "stale queued queries never run against the new load generation");
    const current = await harness.request({
      type: "QUERY_HISTORY", requestId: 304, scope: "changes", offset: 0, limit: 10,
      workspaceId: "echo-ws", loadGeneration: loadGeneration + 1,
    }, (message) => message.type === "HISTORY");
    assert.equal(current.snapshotStep, 0);
    assert.equal(current.loadGeneration, loadGeneration + 1);

    // RESET also discards stale queued queries from the previous generation.
    state = await load(`
local s = 0
for i = 1, 4000 do s = s + i end
return s`);
    const resetGeneration = state.loadGeneration;
    harness.send({ type: "SEEK", step: 3000, loadGeneration: resetGeneration });
    harness.send({ type: "QUERY_HISTORY", requestId: 401, scope: "events", offset: 0, limit: 5, loadGeneration: resetGeneration });
    harness.send({ type: "RESET", loadGeneration: resetGeneration });
    const resetState = await harness.waitFor((message) =>
      message.type === "STATE" && message.loadGeneration === resetGeneration + 1);
    assert.equal(resetState.snapshot.step, 0);
    const resetStale = await harness.waitFor((message) =>
      message.type === "ERROR" && message.requestId === 401);
    assert.equal(resetStale.code, "STALE_LOAD_GENERATION");
    assert.equal(resetStale.loadGeneration, resetGeneration);
    assert.ok(!harness.pending().some((message) => message.requestId === 401));
  } finally {
    await harness.cleanup();
  }
}

async function testWorkerRequestIdentity() {
  const harness = await createWorkerHarness();
  try {
    await harness.request({ type: "INIT" }, (message) => message.type === "READY");
    const loaded = await harness.requestState({ type: "LOAD", code: "local a = 1\nreturn a" });
    assert.equal(loaded.type, "STATE", loaded.message);
    const generation = loaded.loadGeneration;

    const staleQuery = await harness.request({
      type: "QUERY_HISTORY", requestId: 501, scope: "changes", offset: 0, limit: 10,
      workspaceId: "stale-ws", loadGeneration: generation - 1,
    }, (message) => message.type === "ERROR" || message.type === "HISTORY");
    assert.equal(staleQuery.type, "ERROR");
    assert.equal(staleQuery.code, "STALE_LOAD_GENERATION");
    assert.equal(staleQuery.workspaceId, "stale-ws");
    assert.equal(staleQuery.loadGeneration, generation - 1);
    assert.equal(staleQuery.requestId, 501);

    harness.send({
      type: "STEP", direction: 1, requestId: 502,
      workspaceId: "stale-ws", loadGeneration: generation - 1,
    });
    const staleExecution = await harness.waitFor((message) =>
      message.requestId === 502 && (message.type === "ERROR" || message.type === "STATE" || message.type === "ENGINE_ERROR"));
    assert.equal(staleExecution.type, "ERROR");
    assert.equal(staleExecution.code, "STALE_LOAD_GENERATION");
    assert.ok(!harness.pending().some((message) => message.type === "STATE"),
      "stale execution request does not run");

    const echoedQuery = await harness.request({
      type: "QUERY_HISTORY", requestId: 503, scope: "changes", offset: 0, limit: 10,
      workspaceId: "custom-ws", loadGeneration: generation,
    }, (message) => message.type === "HISTORY" || message.type === "ERROR");
    assert.equal(echoedQuery.type, "HISTORY");
    assert.equal(echoedQuery.workspaceId, "custom-ws");
    assert.equal(echoedQuery.loadGeneration, generation);
    assert.equal(echoedQuery.requestId, 503);
    assert.equal(echoedQuery.snapshotStep, 0, "stale STEP did not advance execution");

    const stepped = await harness.requestState({
      type: "STEP", direction: 1, requestId: 504,
      workspaceId: "step-ws", loadGeneration: generation,
    });
    assert.equal(stepped.type, "STATE", stepped.message);
    assert.equal(stepped.workspaceId, "step-ws");
    assert.equal(stepped.loadGeneration, generation);
    assert.equal(stepped.requestId, 504);
    assert.ok(stepped.snapshot.step > 0);
  } finally {
    await harness.cleanup();
  }
}

async function testWorkerQueryQueueBound() {
  const harness = await createWorkerHarness();
  try {
    await harness.request({ type: "INIT" }, (message) => message.type === "READY");
    const loaded = await harness.requestState({
      type: "LOAD",
      code: "local s = 0\nfor i = 1, 4000 do s = s + i end\nreturn s",
    });
    assert.equal(loaded.type, "STATE", loaded.message);
    const generation = loaded.loadGeneration;
    harness.send({ type: "SEEK", step: 3000, loadGeneration: generation });
    const total = 70;
    for (let index = 0; index < total; index++) {
      harness.send({
        type: "GET_THREADS", requestId: 600 + index,
        workspaceId: "queue-ws", loadGeneration: generation,
      });
    }
    const overflow = [];
    for (let index = 0; index < total - 64; index++) {
      const error = await harness.waitFor((message) => message.type === "ERROR");
      assert.equal(error.code, "QUERY_QUEUE_FULL");
      assert.equal(error.retryable, true);
      assert.equal(error.workspaceId, "queue-ws");
      assert.equal(error.loadGeneration, generation);
      overflow.push(error.requestId);
    }
    assert.deepEqual(overflow, [664, 665, 666, 667, 668, 669]);
    const finalState = await harness.waitFor((message) =>
      message.type === "STATE" && message.snapshot?.step === 3000);
    assert.equal(finalState.loadGeneration, generation);
    const answered = [];
    for (let index = 0; index < 64; index++) {
      const threads = await harness.waitFor((message) => message.type === "THREADS");
      assert.equal(threads.workspaceId, "queue-ws");
      assert.equal(threads.loadGeneration, generation);
      answered.push(threads.requestId);
    }
    assert.deepEqual(answered, Array.from({ length: 64 }, (_, index) => 600 + index));
  } finally {
    await harness.cleanup();
  }
}

await testDirectTransitions();
await testAddressReuseIdentity();
await testWorkerMicroPosition();
await testCheckpointReplayEvidence();
await testProtoTransferLifecycle();
await testReplayInterruptionAndDivergence();
await testWorkerRuntime();
await testWorkerQueuedQueries();
await testWorkerRequestIdentity();
await testWorkerQueryQueueBound();
console.log("Runtime transition, inspection, history, watch and GC evidence tests passed");
