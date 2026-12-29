import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import createLuaViz from "../public/wasm/luaviz.js";

const module = await createLuaViz({
  locateFile: (path) => resolve("public/wasm", path),
});
assert.equal(module._viz_init(), 0, "Lua state initializes");
const source = "_G.__inspect_table = {}\n_G.__inspect_table[1] = 11\n_G.__inspect_table[2] = 22\n_G.__inspect_table.label = \"intern-key\"\nfor i = 1, 40 do _G.__inspect_table[\"key\" .. i] = i end\n_G.__inspect_string = \"intern-key\"\n_G.__inspect_long = string.rep(\"x\", 64)\nlocal offset = 2\nlocal t = setmetatable({value = 40}, {__index = {extra = 0}})\nlocal function plus(n) return n + offset end\nreturn plus(t.value + t.extra)";
const bytes = new TextEncoder().encode(source);
const pointer = module._malloc(bytes.length + 1);
module.stringToUTF8(source, pointer, bytes.length + 1);
assert.equal(module._viz_load(pointer, bytes.length), 0, "Lua source compiles");
module._free(pointer);

const proto = JSON.parse(module.UTF8ToString(module._viz_get_proto()));
assert.equal(proto.length, 1);
assert.ok(proto[0].instructions.length > 0);
assert.ok(proto[0].children.length > 0, "nested function Proto is included");
assert.ok(proto[0].locals.some((local) => local.name === "offset"), "local variable lifetimes are exported");
assert.ok(proto[0].children[0].upvalues.some((upvalue) => upvalue.name === "offset"), "captured upvalues are exported");
const abi = JSON.parse(module.UTF8ToString(module._viz_get_abi_json()));
assert.equal(abi.ptrSize, 4);
for (const name of ["TValue", "TString", "Table", "Node", "Proto", "UpVal", "LClosure", "CClosure", "CallInfo", "lua_State", "global_State"]) {
  assert.ok(abi.structs[name]?.size > 0, `${name} ABI layout is exported`);
}
assert.ok(Number.isInteger(abi.structs.Table.fields.array));
assert.equal(abi.structs.Table.fieldSizes.array, abi.ptrSize);
assert.equal(abi.structs.Node.fieldSizes["u.next"], abi.ptrSize);
assert.ok(Number.isInteger(abi.structs.global_State.fields.gcstate));
const initialGc = JSON.parse(module.UTF8ToString(module._viz_get_gc_json()));
assert.equal(typeof initialGc.stateName, "string");
assert.ok(initialGc.lists.allgc.count > 0, "GC inspector includes live collector objects");
assert.ok(initialGc.lists.sweepgc, "GC snapshot exposes the active sweep-list suffix");
assert.ok(["current", "other", "none"].includes(initialGc.lists.allgc.objects[0].whiteCycle));
const gcPage1 = JSON.parse(module.UTF8ToString(module._viz_inspect_gc_list_json(0, 0, 4)));
const gcPage2 = JSON.parse(module.UTF8ToString(module._viz_inspect_gc_list_json(0, 4, 4)));
assert.equal(gcPage1.objects.length, 4, "GC list inspection returns a bounded page");
assert.equal(gcPage2.offset, 4, "GC list inspection supports arbitrary offsets");
assert.equal(gcPage2.objects[0].address, initialGc.lists.allgc.objects[4]?.address, "pages resume at the requested list offset");

const microBase = module.HEAPU8.slice();
const microStatus1 = module._viz_micro_replay(1, 500, 1);
const microTrace1 = JSON.parse(module.UTF8ToString(module._viz_get_trace()));
const microSnapshot1 = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
assert.equal(microStatus1, -101, "C micro replay stops at the requested trace hook");
assert.ok(microTrace1.length > 0, "C micro replay records its stopping hook");
module.HEAPU8.set(microBase);
const microStatus2 = module._viz_micro_replay(1, 500, 1);
const microTrace2 = JSON.parse(module.UTF8ToString(module._viz_get_trace()));
const microSnapshot2 = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
assert.equal(microStatus2, microStatus1);
assert.deepEqual(microTrace2, microTrace1, "replaying a micro target reproduces the same C trace");
assert.deepEqual(microSnapshot2, microSnapshot1, "replaying a micro target reproduces the same VM view");
module.HEAPU8.set(microBase);

let status = 1;
let steps = 0;
let sawLuaFrame = null;
let sawLuaEvent = null;
while (status === 1 && steps < 500) {
  status = module._viz_step();
  steps++;
  const currentSnapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
  if (!sawLuaFrame && currentSnapshot.callInfos?.some((frame) => frame.isLua))
    sawLuaFrame = currentSnapshot;
  if (!sawLuaEvent && currentSnapshot.event?.valid && currentSnapshot.event.proto > 0)
    sawLuaEvent = currentSnapshot;
}
assert.equal(status, 0, "chunk completes");
assert.ok(sawLuaFrame?.callInfos.some((frame) =>
  frame.isLua && frame.baseSlot === frame.funcSlot + 1 &&
  frame.topSlot >= frame.baseSlot && frame.proto > 0 && Number.isInteger(frame.pc)),
"snapshots expose real active CallInfo frames, Proto addresses, and saved PCs");
assert.ok(sawLuaEvent?.event.proto > 0,
  "VM events identify the active Proto address");
const snapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
assert.ok(Array.isArray(snapshot.callInfos) && snapshot.callInfos.length > 0,
  "snapshots always include CallInfo boundaries");
assert.ok(snapshot.stack.some((slot) => slot.value === 42), "returned value is visible in the Lua stack");
assert.ok(Number.isInteger(snapshot.stackDisplayEnd) && Number.isInteger(snapshot.stackCapacity) &&
  snapshot.stackDisplayEnd === Math.max(snapshot.stackTopSlot, snapshot.stackCiTopSlot) &&
  snapshot.stackDisplayEnd <= snapshot.stackCapacity,
  "snapshot reports L->top, active ci->top, max display window, and full capacity including EXTRA_STACK");
assert.ok(snapshot.stack.length === Math.min(snapshot.stackCapacity, 1024) &&
  snapshot.stack.length >= snapshot.stackDisplayEnd,
  "snapshot exposes the required stack window through max(L->top, ci->top) and reserved storage for expansion");
assert.equal(snapshot.stack.at(-1)?.slot, snapshot.stack.length - 1,
  "snapshot stack rows cover the complete included index range");
const registryValue = JSON.parse(module.UTF8ToString(module._viz_index_json(-1073742823)));
assert.equal(registryValue.valid, true, "C API index resolver accepts LUA_REGISTRYINDEX");
assert.equal(registryValue.value?.tag, "table", "C API index resolver decodes the live registry table");
const invalidIndex = JSON.parse(module.UTF8ToString(module._viz_index_json(0)));
assert.ok(typeof invalidIndex.error === "string" && invalidIndex.error.length > 0,
  "C API index resolver rejects index 0");
const threads = JSON.parse(module.UTF8ToString(module._viz_get_threads_json())).threads;
assert.ok(threads.some((thread) => thread.isMain), "thread inspector enumerates the main lua_State");
assert.ok(threads.some((thread) => thread.isActive), "thread inspector identifies the active chunk thread");
assert.ok(threads.every((thread) =>
  typeof thread.statusName === "string" &&
  Number.isInteger(thread.stackSlots) &&
  Number.isInteger(thread.frameCount)),
"thread inspector exposes status, stack usage, and frame counts");
const liveBlocks = JSON.parse(module.UTF8ToString(module._viz_get_blocks()));
assert.ok(liveBlocks.length > 0, "Lua allocator blocks are tracked");
let inspectedTable;
for (const block of liveBlocks.filter((item) => (item.tag & 0x0f) === 5)) {
  const inspection = JSON.parse(module.UTF8ToString(
    module._viz_inspect_table_json(block.address, 0, 0, 24),
  ));
  if (inspection.array?.total !== 2 || !inspection.nodes) continue;
  const nodeEntries = [...inspection.nodes.entries];
  for (let offset = 24; offset < inspection.nodes.total; offset += 24) {
    const page = JSON.parse(module.UTF8ToString(
      module._viz_inspect_table_json(block.address, 0, offset, 24),
    ));
    nodeEntries.push(...page.nodes.entries);
  }
  if (nodeEntries.some((entry) => entry.key?.value === "label")) {
    inspectedTable = { block, inspection, nodeEntries };
    break;
  }
}
assert.ok(inspectedTable, "the table inspector decodes the live array and hash parts");
assert.deepEqual(
  inspectedTable.inspection.array.entries.map((entry) => entry.value.value),
  [11, 22],
  "Lua's reversed array values and split tag bytes decode into ordered array entries",
);
assert.ok(inspectedTable.nodeEntries.some((entry) =>
  entry.key?.value === "label" && entry.value?.value === "intern-key" &&
  entry.mainPosition >= 0),
"hash node inspection includes the key/value and computed main position");
assert.ok(inspectedTable.nodeEntries.some((entry) =>
  entry.nextIndex !== null && entry.nextDelta !== 0),
"hash node inspection exposes relative collision-chain links when present");
assert.ok(inspectedTable.inspection.nodes.truncated, "large hash arrays paginate rather than overflowing the inspector");
const tableMeta = inspectedTable.inspection;
assert.equal(tableMeta.hasLastfree, tableMeta.lsizenode >= 3 && !tableMeta.dummyNode,
  "Limbox presence follows lsizenode >= LIMFORLAST for real hash arrays");
if (tableMeta.hasLastfree) {
  assert.ok(tableMeta.limboxAddress > 0 && tableMeta.limboxSize > 0,
    "Limbox header address and size are exported");
  assert.equal(tableMeta.limboxAddress + tableMeta.limboxSize, tableMeta.nodeAddress,
    "Limbox sits immediately before the Node[] block");
  assert.ok(tableMeta.lastfreeAddress >= tableMeta.nodeAddress &&
    tableMeta.lastfreeAddress <= tableMeta.nodeAddress + tableMeta.nodeCount * abi.structs.Node.size,
  "getlastfree(t) points within the Node[] allocation range");
  assert.ok(tableMeta.lastfreeIndex >= 0 && tableMeta.lastfreeIndex <= tableMeta.nodeCount,
    "lastfree cursor index is stored relative to the Node[] base");
}
let sawNoLimbox = false;
for (const block of liveBlocks.filter((item) => (item.tag & 0x0f) === 5)) {
  const inspection = JSON.parse(module.UTF8ToString(
    module._viz_inspect_table_json(block.address, 0, 0, 1),
  ));
  if (inspection.error || inspection.hasLastfree) continue;
  sawNoLimbox = true;
  assert.equal(inspection.limboxAddress, 0, "small/dummy hash tables have no Limbox header address");
  assert.equal(inspection.lastfreeIndex, -1, "small/dummy hash tables have no lastfree cursor");
  break;
}
assert.ok(sawNoLimbox, "at least one small or dummy hash table reports absent Limbox metadata");
const tablePage = JSON.parse(module.UTF8ToString(
  module._viz_inspect_table_json(inspectedTable.block.address, 1, 0, 1),
));
assert.equal(tablePage.array.offset, 1, "table array sub-inspection supports paging");
assert.deepEqual(tablePage.array.entries.map((entry) => entry.value.value), [22]);

let inspectedString;
let inspectedLongString;
for (const block of liveBlocks.filter((item) => (item.tag & 0x0f) === 4)) {
  const inspection = JSON.parse(module.UTF8ToString(
    module._viz_inspect_string_json(block.address, 0, 24),
  ));
  if (inspection.selected?.contents === "intern-key") {
    inspectedString = { block, inspection };
  }
  if (inspection.selected?.length === 64 && inspection.longKind === "long-regular")
    inspectedLongString = { block, inspection };
}
assert.ok(inspectedString, "the string inspector finds the interned short string");
assert.equal(inspectedString.inspection.longKind, "short-interned");
assert.ok(inspectedString.inspection.bucketChain.some((entry) =>
  entry.address === inspectedString.block.address),
"string inspector follows the selected intern bucket chain");
assert.equal(inspectedString.inspection.cache.length, 106, "the full 53×2 API string cache is visible");
const stringPageOffset = inspectedString.inspection.bucketChainTotal > 1 ? 1 : 0;
const stringPage = JSON.parse(module.UTF8ToString(
  module._viz_inspect_string_json(inspectedString.block.address, stringPageOffset, 1),
));
assert.equal(stringPage.bucketChainOffset, stringPageOffset, "string bucket sub-inspection supports paging");
assert.ok(stringPage.bucketChain.length <= 1);
assert.ok(inspectedLongString, "long regular strings are decoded from their separate contents buffer");
assert.equal(inspectedLongString.inspection.selected.length, 64);
assert.equal(inspectedLongString.inspection.bucket, null, "long strings are not reported as short intern-table members");
const symbolic = JSON.parse(module.UTF8ToString(module._viz_symbolic_json(
  proto[0].address,
  proto[0].instructions.length - 1,
  0,
)));
assert.ok(symbolic.timeline.length > 0, "ldebug symbolic execution walks a register's instruction history");
assert.ok(symbolic.timeline.some((entry) => entry.setPc >= 0), "the symbolic trace reports the instruction that set a register");

const executionTraces = JSON.parse(module.UTF8ToString(module._viz_get_trace()));
assert.ok(executionTraces.length > 0, "C overlay traces are recorded");
const traceWindow = JSON.parse(module.UTF8ToString(module._viz_get_trace_since(0)));
assert.equal(traceWindow.total, executionTraces.length,
  "incremental trace endpoint reports the full trace count");
let traceEntries = [...traceWindow.traces];
let tracePage = traceWindow;
while (tracePage.more) {
  tracePage = JSON.parse(module.UTF8ToString(module._viz_get_trace_since(tracePage.next)));
  traceEntries.push(...tracePage.traces);
}
assert.equal(traceEntries.length, executionTraces.length,
  "trace pagination returns every event");
assert.equal(traceEntries.at(-1).hook, executionTraces.at(-1).hook,
  "incremental trace entries preserve hook IDs");
const traceTail = JSON.parse(module.UTF8ToString(
  module._viz_get_trace_since(executionTraces.length),
));
assert.equal(traceTail.total, executionTraces.length);
assert.equal(traceTail.traces.length, 0,
  "incremental trace endpoint returns no old hooks when caught up");
const changedRanges = executionTraces.flatMap((event) => event.diffs ?? []);
assert.ok(changedRanges.length > 0, "C hooks capture memory changes in observed Lua heap regions");
assert.ok(changedRanges.every((diff) =>
  Number.isInteger(diff.address) &&
  Number.isInteger(diff.sinceHook) &&
  ["active-stack", "tracked-object"].includes(diff.region) &&
  diff.oldHex.length === diff.length * 2 &&
  diff.newHex.length === diff.length * 2 &&
  diff.oldHex !== diff.newHex),
"hook diffs contain bounded address ranges and distinct before/after bytes");
assert.ok(changedRanges.some((diff) => diff.region === "active-stack"),
  "hook diffs include byte changes from the complete active Lua stack");
const expdescEvents = executionTraces.filter((event) => event.expdesc !== undefined);
const compilerTokens = executionTraces.filter((event) => event.category === "compiler" && event.name === "token");
assert.ok(compilerTokens.some((event) => typeof event.text === "string" && event.text.length > 0),
  "lexer events include displayable token labels");
assert.ok(compilerTokens.some((event) => event.text === "offset"),
  "lexer events preserve identifier semantic values");
assert.ok(expdescEvents.length > 0, "compiler hooks capture expdesc state during the real Lua compile");
assert.ok(expdescEvents.some((event) => event.file === "lparser.c"),
  "parser hooks capture expression states before and after precedence reduction");
assert.ok(expdescEvents.some((event) =>
  Number.isInteger(event.expdesc.pc) &&
  Number.isInteger(event.expdesc.freereg) &&
  Number.isInteger(event.expdesc.nk) &&
  Array.isArray(event.expdesc.blocks) &&
  event.expdesc.blocks.every((block) =>
    Number.isInteger(block.firstLabel) &&
    Number.isInteger(block.firstGoto) &&
    typeof block.hasUpvalue === "boolean" &&
    typeof block.insideTbc === "boolean") &&
  Number.isInteger(event.expdesc.t) &&
  Number.isInteger(event.expdesc.f)),
"expdesc snapshots include FuncState, active block chain, and pending jump lists");
assert.ok(executionTraces.some((event) =>
  event.rehash &&
  Number.isInteger(event.rehash.oldHash) &&
  Number.isInteger(event.rehash.newHash)),
"table rehash hooks expose the chosen array/hash sizes and deleted-key count");
for (const category of ["call", "upvalue", "coroutine", "metamethod"]) {
  assert.ok(executionTraces.some((event) => event.category === category), `${category} lifecycle traces are recorded`);
}
assert.ok(executionTraces.some((event) =>
  event.category === "vm" && event.name === "fetch" &&
  event.arg0 >= 0 && event.arg1 >= 0),
"VM fetch hooks expose the fetched opcode and Proto PC");
assert.ok(executionTraces.some((event) =>
  event.category === "string" && ["cache-hit", "cache-miss"].includes(event.name)),
"API string-cache probes expose hit and miss branches");
const patchCode = "local a = 1; local b = a and 2 or 3; return b";
const patchBytes = new TextEncoder().encode(patchCode);
const patchPointer = module._malloc(patchBytes.length + 1);
module.stringToUTF8(patchCode, patchPointer, patchBytes.length + 1);
assert.equal(module._viz_load(patchPointer, patchBytes.length), 0,
  "jump-patching fixture compiles");
module._free(patchPointer);
assert.ok(JSON.parse(module.UTF8ToString(module._viz_get_trace())).some((event) =>
  event.category === "compiler" && event.name === "patch-list"),
"compiler traces expose jump patching");
const iteratorCode = "local t = {a = 1, b = 2}; for k, v in pairs(t) do end; return 0";
const iteratorBytes = new TextEncoder().encode(iteratorCode);
const iteratorPointer = module._malloc(iteratorBytes.length + 1);
module.stringToUTF8(iteratorCode, iteratorPointer, iteratorBytes.length + 1);
assert.equal(module._viz_load(iteratorPointer, iteratorBytes.length), 0,
  "C API iterator fixture compiles");
module._free(iteratorPointer);
let iteratorStatus = 1;
let iteratorSteps = 0;
while (iteratorStatus === 1 && iteratorSteps++ < 100)
  iteratorStatus = module._viz_step();
assert.equal(iteratorStatus, 0, "C API iterator fixture completes");
assert.ok(JSON.parse(module.UTF8ToString(module._viz_get_trace())).some((event) =>
  event.category === "api" && event.name === "table-next"),
"lua_next emits C API table-iteration hooks");
const runtimeErrorSource = "local t = {}\nreturn t.missing()";
const runtimeErrorBytes = new TextEncoder().encode(runtimeErrorSource);
const runtimeErrorPointer = module._malloc(runtimeErrorBytes.length + 1);
module.stringToUTF8(runtimeErrorSource, runtimeErrorPointer, runtimeErrorBytes.length + 1);
assert.equal(module._viz_load(runtimeErrorPointer, runtimeErrorBytes.length), 0,
  "runtime-error sample compiles");
module._free(runtimeErrorPointer);
let runtimeErrorStatus = 1;
let runtimeErrorSteps = 0;
while (runtimeErrorStatus === 1 && runtimeErrorSteps++ < 100)
  runtimeErrorStatus = module._viz_step();
assert.equal(runtimeErrorStatus, 2, "the intentional nil call returns LUA_ERRRUN");
const automaticSymbolic = JSON.parse(module.UTF8ToString(module._viz_error_symbolic_json()));
assert.ok(Number.isInteger(automaticSymbolic.proto) && automaticSymbolic.proto > 0,
  "runtime errors automatically identify the active Lua Proto");
assert.ok(automaticSymbolic.lastPc >= 0 && automaticSymbolic.reg >= 0,
  "runtime errors automatically select the failing instruction and register");
assert.ok(automaticSymbolic.timeline.some((entry) => entry.setPc >= 0),
  "the automatic error trace includes ldebug register-name analysis");
assert.ok(module._viz_gc_step() >= 0, "Lua GC performs one incremental step");
assert.ok(
  JSON.parse(module.UTF8ToString(module._viz_get_trace())).some((event) => event.category === "gc"),
  "GC overlay traces record the explicit single-step",
);

const generationalCode = "_G.__viz_old = {}; collectgarbage('generational'); collectgarbage('collect'); _G.__viz_old.child = {}; collectgarbage('step'); return 1";
const generationalBytes = new TextEncoder().encode(generationalCode);
const generationalPointer = module._malloc(generationalBytes.length + 1);
module.stringToUTF8(generationalCode, generationalPointer, generationalBytes.length + 1);
assert.equal(module._viz_load(generationalPointer, generationalBytes.length), 0);
module._free(generationalPointer);
let generationalStatus = 1;
for (let i = 0; i < 1000 && generationalStatus === 1; i++)
  generationalStatus = module._viz_step();
assert.equal(generationalStatus, 0, "generational collector fixture completes");
const generationalGc = JSON.parse(module.UTF8ToString(module._viz_get_gc_json()));
const generationalTrace = JSON.parse(module.UTF8ToString(module._viz_get_trace()));
assert.match(generationalGc.kindName, /^generational-/,
  "Lua's real runtime switches from incremental to generational collection");
assert.ok(generationalTrace.some((event) =>
  event.category === "gc" && ["forward-barrier", "backward-barrier"].includes(event.name)),
"generational execution captures write-barrier hooks");
for (const name of ["generational-transition", "atomic-start", "mark-object", "sweep-step"]) {
  assert.ok(generationalTrace.some((event) => event.category === "gc" && event.name === name),
    `GC trace exposes ${name} work`);
}

const openUpvalueCode = "local captured = 7\nlocal function read() return captured end\nreturn read()";
const openUpvalueBytes = new TextEncoder().encode(openUpvalueCode);
const openUpvaluePointer = module._malloc(openUpvalueBytes.length + 1);
module.stringToUTF8(openUpvalueCode, openUpvaluePointer, openUpvalueBytes.length + 1);
assert.equal(module._viz_load(openUpvaluePointer, openUpvalueBytes.length), 0);
module._free(openUpvaluePointer);
let openUpvalueSnapshot;
for (let i = 0; i < 100; i++) {
  const status = module._viz_step();
  openUpvalueSnapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
  if (openUpvalueSnapshot.openUpvalues.length > 0 || status !== 1) break;
}
assert.ok(openUpvalueSnapshot.openUpvalues.length > 0, "live stack snapshots expose open UpVals and their stack slots");

const tbcCode = "local mt = {__close = function() end}\nlocal guard <close> = setmetatable({}, mt)\nreturn 1";
const tbcBytes = new TextEncoder().encode(tbcCode);
const tbcPointer = module._malloc(tbcBytes.length + 1);
module.stringToUTF8(tbcCode, tbcPointer, tbcBytes.length + 1);
assert.equal(module._viz_load(tbcPointer, tbcBytes.length), 0);
module._free(tbcPointer);
let tbcSnapshot;
for (let i = 0; i < 100; i++) {
  const status = module._viz_step();
  tbcSnapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
  if (tbcSnapshot.tbc.some((entry) => !entry.dummy) || status !== 1) break;
}
assert.ok(tbcSnapshot.tbc.some((entry) => !entry.dummy), "stack snapshots expose the to-be-closed delta chain");
let tbcStatus = 1;
let tbcCompletionSteps = 0;
while (tbcStatus === 1 && tbcCompletionSteps++ < 100)
  tbcStatus = module._viz_step();
assert.equal(tbcStatus, 0, "the to-be-closed fixture finishes normally");
assert.ok(JSON.parse(module.UTF8ToString(module._viz_get_trace())).some((event) =>
  event.category === "upvalue" && event.name === "tbc-pop"),
"TBC close execution traces removal of its tbclist node");

const coroutineSnapshotCode = "local co = coroutine.create(function(x)\n  local next = x + 1\n  coroutine.yield(next)\n  return next * 2\nend)\nlocal ok, yielded = coroutine.resume(co, 40)\nreturn yielded";
const coroutineSnapshotBytes = new TextEncoder().encode(coroutineSnapshotCode);
const coroutineSnapshotPointer = module._malloc(coroutineSnapshotBytes.length + 1);
module.stringToUTF8(coroutineSnapshotCode, coroutineSnapshotPointer, coroutineSnapshotBytes.length + 1);
assert.equal(module._viz_load(coroutineSnapshotPointer, coroutineSnapshotBytes.length), 0);
module._free(coroutineSnapshotPointer);
let coroutineStatus = 1;
for (let i = 0; i < 200 && coroutineStatus === 1; i++)
  coroutineStatus = module._viz_step();
assert.equal(coroutineStatus, 0, "coroutine fixture completes its main chunk");
const suspended = JSON.parse(module.UTF8ToString(module._viz_get_threads_json())).threads
  .find((thread) => !thread.isMain && !thread.isActive && thread.statusName === "yield");
assert.ok(suspended, "suspended coroutine remains visible in thread enumeration");
const suspendedSnapshot = JSON.parse(module.UTF8ToString(
  module._viz_get_thread_snapshot_json(suspended.address),
));
assert.ok(suspendedSnapshot.stack.some((slot) => slot.value === 40),
  "coroutine stack snapshot exposes its input value");
assert.ok(suspendedSnapshot.stack.some((slot) => slot.value === 41),
  "coroutine reaches its explicit yield with the computed value");
assert.ok(suspendedSnapshot.callInfos.some((frame) => frame.isLua),
  "coroutine stack snapshot includes its Lua CallInfo frame");
const missingThread = JSON.parse(module.UTF8ToString(
  module._viz_get_thread_snapshot_json(0xffffffff)),
);
assert.equal(typeof missingThread.error, "string",
  "thread inspection rejects non-thread addresses");

const coroutineResumeCode = "local co = coroutine.create(function(x)\n  local next = x + 1\n  coroutine.yield(next)\n  return x + 2\nend)\nlocal first, yielded = coroutine.resume(co, 40)\nlocal second, result = coroutine.resume(co)\nreturn first, yielded, second, result";
const coroutineResumeBytes = new TextEncoder().encode(coroutineResumeCode);
const coroutineResumePointer = module._malloc(coroutineResumeBytes.length + 1);
module.stringToUTF8(coroutineResumeCode, coroutineResumePointer, coroutineResumeBytes.length + 1);
assert.equal(module._viz_load(coroutineResumePointer, coroutineResumeBytes.length), 0,
  "yield/resume semantics fixture compiles");
module._free(coroutineResumePointer);
let coroutineResumeStatus = 1;
for (let i = 0; i < 200 && coroutineResumeStatus === 1; i++)
  coroutineResumeStatus = module._viz_step();
assert.equal(coroutineResumeStatus, 0, "coroutine can yield and resume normally");
const coroutineReturnStack = JSON.parse(module.UTF8ToString(module._viz_get_snapshot())).stack;
assert.ok(coroutineReturnStack.some((slot) => slot.value === 41),
  "first coroutine.resume returns the explicit yield value 41");
assert.ok(coroutineReturnStack.some((slot) => slot.value === 42),
  "second coroutine.resume returns the final value 42");

const consoleCode = "print('hello', 42)\nwarn('careful')\nreturn 1";
const consoleBytes = new TextEncoder().encode(consoleCode);
const consolePointer = module._malloc(consoleBytes.length + 1);
module.stringToUTF8(consoleCode, consolePointer, consoleBytes.length + 1);
assert.equal(module._viz_load(consolePointer, consoleBytes.length), 0,
  "console fixture compiles");
module._free(consolePointer);
let consoleStatus = 1;
for (let i = 0; i < 1000 && consoleStatus === 1; i++)
  consoleStatus = module._viz_step();
assert.equal(consoleStatus, 0, "console fixture completes");
const consoleLog = JSON.parse(module.UTF8ToString(module._viz_get_console_since(0)));
assert.equal(consoleLog.total, 2, "print and warn are captured as console entries");
const printedLine = consoleLog.entries.find((entry) => entry.stream === "print");
const warnedLine = consoleLog.entries.find((entry) => entry.stream === "warn");
assert.equal(printedLine?.text, "hello\t42", "print uses Lua's tab-separated argument formatting");
assert.equal(warnedLine?.text, "careful", "warn messages are captured with their stream label");
assert.ok(consoleLog.entries.every((entry) =>
  Number.isInteger(entry.seq) && Number.isInteger(entry.step)),
"console entries carry sequence and VM-step metadata");
const consoleTail = JSON.parse(module.UTF8ToString(
  module._viz_get_console_since(consoleLog.total),
));
assert.equal(consoleTail.entries.length, 0,
  "incremental console endpoint returns no old lines when caught up");
assert.equal(JSON.parse(module.UTF8ToString(module._viz_get_console_since(0))).total,
  consoleLog.total, "console total remains stable until reset");

const ringCode = "local total = 0\nfor i = 1, 500 do total = total + i end\nreturn total";
const ringBytes = new TextEncoder().encode(ringCode);
const ringPointer = module._malloc(ringBytes.length + 1);
module.stringToUTF8(ringCode, ringPointer, ringBytes.length + 1);
assert.equal(module._viz_load(ringPointer, ringBytes.length), 0,
  "trace-ring fixture compiles");
module._free(ringPointer);
let ringStatus = 1;
for (let i = 0; i < 6000 && ringStatus === 1; i++)
  ringStatus = module._viz_step();
assert.equal(ringStatus, 0, "trace-ring fixture completes");
const ringTotal = module._viz_get_trace_total();
assert.ok(ringTotal > 4096, "trace counter continues past the ring capacity");
const ringWindow = JSON.parse(module.UTF8ToString(module._viz_get_trace_since(0)));
assert.equal(ringWindow.total, ringTotal);
assert.equal(ringWindow.traces.length, 128, "trace pages have a bounded size");
assert.equal(ringWindow.more, true, "trace page reports that more retained events follow");
assert.ok(ringWindow.earliest > 0, "trace window reports the earliest retained hook");
const ringEntries = [...ringWindow.traces];
let ringPage = ringWindow;
while (ringPage.more) {
  ringPage = JSON.parse(module.UTF8ToString(module._viz_get_trace_since(ringPage.next)));
  ringEntries.push(...ringPage.traces);
}
assert.equal(ringEntries.length, 4096, "pagination returns the retained ring window");
assert.equal(ringEntries[0].hook, ringWindow.earliest,
  "retained trace window starts at the earliest hook");
assert.equal(ringEntries.at(-1).hook, ringTotal - 1,
  "retained trace window ends at the newest hook");

const checkpointCode = "local x = 0\nfor i = 1, 100 do x = x + i end\nreturn x";
const checkpointBytes = new TextEncoder().encode(checkpointCode);
const checkpointPointer = module._malloc(checkpointBytes.length + 1);
module.stringToUTF8(checkpointCode, checkpointPointer, checkpointBytes.length + 1);
assert.equal(module._viz_load(checkpointPointer, checkpointBytes.length), 0,
  "checkpoint replay fixture compiles");
module._free(checkpointPointer);
const checkpointCompileTraceTotal = module._viz_get_trace_total();
const compileBoundaryHeap = module.HEAPU8.slice();
let checkpointStatus = 1;
for (let i = 0; i < 64 && checkpointStatus === 1; i++)
  checkpointStatus = module._viz_step();
assert.equal(checkpointStatus, 1, "checkpoint is captured at a live VM boundary");
const checkpointHooks = module._viz_get_runtime_hook_total();
assert.equal(module._viz_get_trace_total() - checkpointCompileTraceTotal, checkpointHooks,
  "runtime hook count tracks only post-compile C hooks");
const checkpointHeap = module.HEAPU8.slice();
const fullReplayTarget = checkpointHooks + 7;
module.HEAPU8.set(compileBoundaryHeap);
const fullReplayStatus = module._viz_micro_replay(fullReplayTarget, 100_000, 1);
assert.equal(fullReplayStatus, -101, "full replay reaches the requested C hook");
const fullReplaySnapshot = JSON.parse(module.UTF8ToString(module._viz_get_snapshot()));
const fullReplayTrace = JSON.parse(module.UTF8ToString(module._viz_get_trace()));
module.HEAPU8.set(checkpointHeap);
const checkpointReplayStatus = module._viz_micro_replay(
  fullReplayTarget - checkpointHooks, 100_000, 1,
);
assert.equal(checkpointReplayStatus, -101, "checkpoint replay reaches the same C hook");
assert.deepEqual(
  JSON.parse(module.UTF8ToString(module._viz_get_snapshot())),
  fullReplaySnapshot,
  "checkpoint replay matches full replay from the compile boundary",
);
const checkpointReplayTrace = JSON.parse(module.UTF8ToString(module._viz_get_trace()));
const logicalTrace = (trace) => ({
  hook: trace.hook,
  step: trace.step,
  category: trace.category,
  name: trace.name,
  file: trace.file,
  line: trace.line,
  arg0: trace.arg0,
  arg1: trace.arg1,
});
assert.deepEqual(
  logicalTrace(checkpointReplayTrace.at(-1)),
  logicalTrace(fullReplayTrace.at(-1)),
  "checkpoint replay stops at the same logical C hook",
);

const infinite = "while true do local x = 1 + 2 end";
const infiniteBytes = new TextEncoder().encode(infinite);
const infinitePointer = module._malloc(infiniteBytes.length + 1);
module.stringToUTF8(infinite, infinitePointer, infiniteBytes.length + 1);
assert.equal(module._viz_load(infinitePointer, infiniteBytes.length), 0);
module._free(infinitePointer);
const infiniteBase = module.HEAPU8.slice();
const boundedReplay = module._viz_micro_replay(10_000, 25, 1);
assert.equal(boundedReplay, -100, "an unavailable hook returns at the bounded VM slice, not by blocking forever");
assert.ok(JSON.parse(module.UTF8ToString(module._viz_get_snapshot())).step <= 25);
module.HEAPU8.set(infiniteBase);

const page = await readFile(new URL("../public/wasm/luaviz.wasm", import.meta.url));
assert.ok(page.byteLength > 0);
console.log(`WASM Lua bridge smoke test passed: ${steps} resume steps, replayable C micro-step, nested Proto, result 42.`);
