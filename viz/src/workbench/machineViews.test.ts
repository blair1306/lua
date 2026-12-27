import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LuaChange, LuaHistoryEntry, LuaObjectInspection, LuaTransition, LuaWatch } from "../worker/protocol";
import { ChangesPane } from "./ChangesPane";
import { MachineWorkspace } from "./MachineWorkspace";
import { ObjectPane } from "./ObjectPane";
import { MachineFramesPane } from "./MachineFramesPane";
import { OperationPane } from "./OperationPane";
import { WatchPanel } from "./WatchPanel";

const baseTransition: LuaTransition = {
  id: "t1",
  step: 4,
  fromStep: 3,
  toStep: 4,
  kind: "instruction",
  status: 1,
  thread: 1,
  frameAddress: 900,
  activation: "main chunk",
  proto: 500,
  pc: 2,
  word: 0x00000005,
  opcode: "SETFIELD",
  line: 3,
  operation: "completed",
  operands: [{ label: "b", register: 1, value: { tag: "table", value: "@0x00001000", objectAddress: 0x1000 } }],
  successor: { proto: 500, pc: 4, line: 4 },
  skipped: [{ proto: 500, pc: 3, opcode: "MMBIN", word: 0x00000003 }],
  branches: [{ label: "a < b", outcome: "taken", detail: "condition true" }],
  changes: [{
    id: "c1", kind: "object", label: "x", subject: "table:1", objectId: "table:1", field: "x",
    before: { tag: "integer", value: 42 }, after: { tag: "integer", value: 100 },
  }],
  eventHooks: [4],
  description: "store 100 in R1.x",
};

const inspection: LuaObjectInspection = {
  objectId: "table:1",
  address: 0x1000,
  kind: "table",
  label: "Table #1",
  value: { tag: "table", value: "@0x00001000", objectAddress: 0x1000 },
  entries: [
    { key: { tag: "string", value: "x" }, value: { tag: "integer", value: 100 }, storage: "hash", mainPosition: 2, nodeIndex: 2 },
    {
      key: { tag: "string", value: "y" },
      value: { tag: "table", value: "@0x00002000", objectId: "table:2", objectAddress: 0x2000 },
      storage: "hash", mainPosition: 1, nodeIndex: 3,
    },
  ],
  references: [
    { objectId: "table:2", address: 0x2000, kind: "table", label: "Table #2", relationship: "strong", source: "field y" },
    { objectId: "table:3", address: 0x3000, kind: "table", label: "Table #3", relationship: "weak", source: "weak key" },
  ],
  incoming: undefined,
  rootPath: [],
  truncated: true,
};

const change: LuaChange = baseTransition.changes[0];

describe("MachineWorkspace rendering", () => {
  it("renders all five areas with slots and a render-prop instructions pane", () => {
    const html = renderToStaticMarkup(createElement(MachineWorkspace, {
      editor: createElement("div", null, "EDITOR-SLOT"),
      instructions: () => createElement("div", null, "INSTRUCTION-SLOT"),
      callsAndRegisters: createElement("div", null, "CALLS-SLOT"),
      operation: createElement("div", null, "OPERATION-SLOT"),
      objectMemory: createElement("div", null, "OBJECT-SLOT"),
      defaultNarrowTab: "operation",
      bottom: createElement("div", null, "BOTTOM-SLOT"),
    }));
    expect(html).toContain("machine-v2-machine");
    expect(html).toContain("EDITOR-SLOT");
    expect(html).toContain("INSTRUCTION-SLOT");
    expect(html).toContain("CALLS-SLOT");
    expect(html).toContain("OPERATION-SLOT");
    expect(html).toContain("OBJECT-SLOT");
    expect(html).toContain("BOTTOM-SLOT");
    for (const area of ["editor", "instructions", "calls", "operation", "objects"]) {
      expect(html).toContain(`data-machine-area="${area}"`);
    }
    expect(html).toContain("role=\"tablist\"");
    expect(html).toContain("aria-label=\"Current operation\"");
    // "Current operation" narrow tab is selected by default.
    expect(html).toMatch(/machine-v2-narrow-tab-active[^>]*>Current operation/);
    expect(html).toContain("machine-v2-area-operation machine-v2-area-active");
  });

  it("shows an explicit placeholder when a slot is missing", () => {
    const html = renderToStaticMarkup(createElement(MachineWorkspace, {
      editor: null,
      instructions: null,
      callsAndRegisters: undefined,
      operation: null,
      objectMemory: null,
    }));
    expect(html).toContain("Lua unavailable");
    expect(html).toContain("No content was supplied for this area.");
  });
});

describe("OperationPane rendering", () => {
  it("guards missing transitions and next instructions with unavailable copy", () => {
    const html = renderToStaticMarkup(createElement(OperationPane, {}));
    expect(html).toContain("Operation unavailable");
    expect(html).toContain("No transition has been observed yet");
    expect(html).toContain("Unavailable — no current next instruction was supplied.");
    expect(html).not.toContain("C implementation");
  });

  it("separates in-progress state from observed writes and possible static effects", () => {
    const inProgress: LuaTransition = {
      ...baseTransition,
      operation: "in-progress",
      changes: [],
      branches: [],
      successor: { proto: 500, pc: 4, line: 4 },
    };
    const html = renderToStaticMarkup(createElement(OperationPane, {
      transition: inProgress,
      nextInstruction: { proto: 500, pc: 2, line: 3, opcode: "SETFIELD" },
      staticEffects: { writes: [{ label: "R1 field x", register: 1 }], source: "decoded SETFIELD" },
      onOpenCImplementation: () => undefined,
      onSelectRegister: () => undefined,
    }));
    expect(html).toContain("in progress · effects not complete");
    expect(html).toContain("Not yet observed — operation is in progress.");
    expect(html).toContain("observed so far");
    expect(html).toContain("No effects have been observed yet");
    expect(html).toContain("possible write");
    expect(html).toContain("static decode");
    expect(html).toContain("Branch outcomes pending");
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>C implementation/);
  });

  it("renders observed operands, typed changes, successor, skipped instructions and branch outcomes", () => {
    const html = renderToStaticMarkup(createElement(OperationPane, {
      transition: baseTransition,
      nextInstruction: { proto: 500, pc: 4, line: 4 },
      protoNames: { 500: "main chunk" },
      onSelectRegister: () => undefined,
      onSelectObject: () => undefined,
      onSelectPc: () => undefined,
      isLive: false,
      onReturnToLive: () => undefined,
    }));
    expect(html).toContain("selected · inspection");
    expect(html).toContain("Return to execution");
    expect(html).toContain("store 100 in R1.x");
    expect(html).toContain("observed inputs");
    expect(html).toContain("table @0x00001000");
    expect(html).toContain("Observed writes and changes");
    expect(html).toContain("integer 42");
    expect(html).toContain("integer 100");
    expect(html).toContain("PC 4 · line 4");
    expect(html).toContain("Observed successor");
    expect(html).toContain("The current cursor matches the observed successor.");
    expect(html).toContain("MMBIN · PC 3");
    expect(html).toContain("taken");
    expect(html).toContain("a &lt; b");
    expect(html).toContain("no static decode was supplied");
    expect(html).not.toContain("machine-v2-chip-observed-write");
  });

  it("marks observed differences from live cursor and terminal no-next states", () => {
    const diff = renderToStaticMarkup(createElement(OperationPane, {
      transition: baseTransition,
      nextInstruction: { proto: 500, pc: 9, line: 12 },
    }));
    expect(diff).toContain("Observed successor differs from the current live cursor");
    expect(diff).toContain("machine-v2-differs");

    const terminal = renderToStaticMarkup(createElement(OperationPane, {
      transition: { ...baseTransition, kind: "terminal", operation: "terminal", opcode: null, successor: undefined, changes: [], branches: [], skipped: [] },
      nextInstruction: { proto: 500, pc: 9, line: 12 },
    }));
    expect(terminal).toContain("No next instruction — the run is in a terminal state.");
    expect(terminal).toContain("No next instruction — terminal state.");
    expect(terminal).toContain("No changes were recorded for the terminal transition.");
  });
});

describe("ObjectPane rendering", () => {
  it("highlights an externally selected object by stable ID or address", () => {
    const byId = renderToStaticMarkup(createElement(ObjectPane, {
      inspection,
      highlightedTarget: { objectId: "table:1" },
    }));
    expect(byId).toContain("machine-v2-object-identity-highlighted");
    expect(byId).toContain("selected in another pane");
    const byAddress = renderToStaticMarkup(createElement(ObjectPane, {
      inspection,
      highlightedTarget: { address: 0x1000 },
    }));
    expect(byAddress).toContain("machine-v2-object-identity-highlighted");
    const unset = renderToStaticMarkup(createElement(ObjectPane, { inspection }));
    expect(unset).not.toContain("machine-v2-object-identity-highlighted");
  });

  it("shows unavailable object state without inventing data", () => {
    const html = renderToStaticMarkup(createElement(ObjectPane, { unavailableReason: "not loaded" }));
    expect(html).toContain("Object inspection unavailable");
    expect(html).toContain("not loaded");
  });

  it("shows typed contents, aliases, collision evidence, weak edges and missing retaining path", () => {
    const html = renderToStaticMarkup(createElement(ObjectPane, {
      inspection,
      selectedObjectId: "table:1",
      changes: [change],
    }));
    expect(html).toContain("Table #1");
    expect(html).toContain("Typed contents");
    expect(html).toContain("Logical");
    expect(html).toContain("Physical storage");
    expect(html).toContain("string &quot;x&quot;");
    expect(html).toContain("integer 100");
    expect(html).toContain("changed on last step");
    expect(html).toContain("No verified retaining path supplied");
    expect(html).toContain("does not establish that the object is unreachable");
    expect(html).toContain("Partial inspection");
    expect(html).toContain("Incoming references unavailable");
    expect(html).toContain("weak edge");
    expect(html).toContain("collision");
    expect(html).toContain("one node per identity");
    expect(html).toContain("No register aliases");
  });

  it("labels historical object changes as selected-transition evidence, not live-step changes", () => {
    const html = renderToStaticMarkup(createElement(ObjectPane, {
      inspection,
      selectedObjectId: "table:1",
      changes: [change],
      changeContext: "selected-transition",
    }));
    expect(html).toContain("Selected-transition changes");
    expect(html).toContain("changed in selected transition");
    expect(html).not.toContain("Last-step changes");
    expect(html).not.toContain("changed on last step");
  });

  it("renders physical storage evidence, aliases and a verified retaining path when supplied", () => {
    const html = renderToStaticMarkup(createElement(ObjectPane, {
      inspection: {
        ...inspection,
        rootPath: [
          { objectId: "root", address: 0x10, kind: "thread", label: "main thread", relationship: "root" },
          { objectId: "table:1", address: 0x1000, kind: "table", label: "Table #1", relationship: "strong", source: "R0" },
        ],
        truncated: false,
      },
      snapshot: {
        step: 4,
        status: 1,
        result: { count: 0, startSlot: 0 },
        event: { valid: true, proto: 500, pc: 2, word: 0, line: 3 },
        frames: 1,
        callInfos: [{ address: 900, funcSlot: 0, baseSlot: 0, topSlot: 2, callstatus: 0, isLua: true, current: true, proto: 500, pc: 2 }],
        stack: [
          { slot: 0, address: 100, tag: "table", value: "@0x00001000" },
          { slot: 1, address: 101, tag: "table", value: "@0x00001000" },
        ],
        openUpvalues: [],
        tbc: [],
      },
      proto: {
        name: "main chunk", address: 500, depth: 0, maxStack: 8, numParams: 0, isVararg: false,
        instructions: [], constants: [], upvalues: [],
        locals: [{ name: "a", startPc: 0, endPc: 9 }, { name: "b", startPc: 0, endPc: 9 }],
      },
      defaultStorage: "physical",
      changes: undefined,
    }));
    expect(html).toContain("Storage");
    expect(html).toContain("Main position");
    expect(html).toContain("collision: stored #3 ≠ main #1");
    expect(html).toContain("R0 (a)");
    expect(html).toContain("R1 (b)");
    expect(html).toContain("main thread");
    expect(html).toContain("main chunk");
    expect(html).toContain("verified");
    expect(html).toContain("Last-step changes");
    expect(html).toContain("Unavailable — last-step changes were not supplied");
  });
});

describe("MachineFramesPane cross-pane highlighting", () => {
  it("highlights pointer registers matching an externally selected object address", () => {
    const html = renderToStaticMarkup(createElement(MachineFramesPane, {
      protos: [],
      snapshot: {
        step: 1, status: 1, result: { count: 0, startSlot: 0 },
        event: { valid: true, proto: 500, pc: 0, word: 0, line: 1 }, frames: 1,
        callInfos: [{ address: 900, funcSlot: 0, baseSlot: 0, topSlot: 1, callstatus: 0, isLua: true, current: true, proto: 500, pc: 0 }],
        stack: [{ slot: 0, address: 100, tag: "table", value: "@0x00001000" }],
        openUpvalues: [], tbc: [],
      },
      highlightedObjectAddress: 0x1000,
    }));
    expect(html).toContain("machine-v2-register-object-highlighted");
    expect(html).toContain("references selected object");
    const unset = renderToStaticMarkup(createElement(MachineFramesPane, {
      protos: [],
      snapshot: {
        step: 1, status: 1, result: { count: 0, startSlot: 0 },
        event: { valid: true, proto: 500, pc: 0, word: 0, line: 1 }, frames: 1,
        callInfos: [{ address: 900, funcSlot: 0, baseSlot: 0, topSlot: 1, callstatus: 0, isLua: true, current: true, proto: 500, pc: 0 }],
        stack: [{ slot: 0, address: 100, tag: "table", value: "@0x00001000" }],
        openUpvalues: [], tbc: [],
      },
    }));
    expect(unset).not.toContain("machine-v2-register-object-highlighted");
  });

  it("shows one evidenced shared cell for two closures, and only calls it closed when history says so", () => {
    const html = renderToStaticMarkup(createElement(MachineFramesPane, {
      protos: [],
      snapshot: {
        step: 8, status: 1, result: { count: 0, startSlot: 0 },
        event: { valid: true, proto: 500, pc: 0, word: 0, line: 1 }, frames: 1,
        callInfos: [{ address: 900, funcSlot: 0, baseSlot: 0, topSlot: 1, callstatus: 0, isLua: true, current: true, proto: 500, pc: 0 }],
        stack: [{ slot: 0, address: 100, tag: "integer", value: 7 }],
        openUpvalues: [{ address: 700, slot: 0, stackAddress: 100 }], tbc: [],
      },
      closureCaptures: [
        { closureAddress: 801, upvalueAddresses: [700] },
        { closureAddress: 802, upvalueAddresses: [700] },
      ],
      transitions: [{ step: 9, fromStep: 8, toStep: 9, opcode: "CLOSE", changes: [{ kind: "upvalue", subject: 700, label: "closed capture" }] }],
    }));
    expect(html).toContain("UpVal cell @0x000002bc");
    expect(html).toContain("shared by @0x00000321, @0x00000322");
    expect(html).toContain("CLOSE instruction observed 8→9");
    expect(html).toContain("open · stack slot 0");
  });

  it("marks owner and close lifecycle unavailable when evidence is missing", () => {
    const html = renderToStaticMarkup(createElement(MachineFramesPane, {
      protos: [],
      snapshot: {
        step: 1, status: 1, result: { count: 0, startSlot: 0 },
        event: { valid: true, proto: 500, pc: 0, word: 0, line: 1 }, frames: 1,
        callInfos: [{ address: 900, funcSlot: 0, baseSlot: 0, topSlot: 1, callstatus: 0, isLua: true, current: true, proto: 500, pc: 0 }],
        stack: [{ slot: 0, address: 100, tag: "integer", value: 7 }],
        openUpvalues: [{ address: 700, slot: 0, stackAddress: 100 }], tbc: [],
      },
    }));
    expect(html).toContain("closure owners unavailable; sharing not established");
    expect(html).toContain("close transition unavailable in supplied history");
  });

  it("retains a historically observed closed upvalue when it is absent from the open-cell snapshot", () => {
    const html = renderToStaticMarkup(createElement(MachineFramesPane, {
      protos: [],
      snapshot: {
        step: 9, status: 1, result: { count: 0, startSlot: 0 },
        event: { valid: true, proto: 500, pc: 0, word: 0, line: 1 }, frames: 1,
        callInfos: [{ address: 900, funcSlot: 0, baseSlot: 0, topSlot: 1, callstatus: 0, isLua: true, current: true, proto: 500, pc: 0 }],
        stack: [{ slot: 0, address: 100, tag: "integer", value: 7 }],
        openUpvalues: [], tbc: [],
      },
      transitions: [{ step: 9, fromStep: 8, toStep: 9, opcode: "CLOSE", changes: [{ kind: "upvalue", subject: 700, label: "closed capture" }] }],
    }));
    expect(html).toContain("UpVal cell @0x000002bc");
    expect(html).toContain("close instruction observed; no longer listed among open cells");
    expect(html).not.toContain("No upvalues observed in the current snapshot or supplied history.");
  });
});

describe("ChangesPane and WatchPanel rendering", () => {
  it("renders tabs, change filters, grouped rows and empty/unavailable states", () => {
    const html = renderToStaticMarkup(createElement(ChangesPane, {
      changes: [change],
      selectedChangeId: "c1",
      changeAvailability: { unavailable: "no changes at this step", gap: "steps 3–5 evicted" },
      onSelectChange: () => undefined,
      onPreviousChange: () => undefined,
      onNextChange: () => undefined,
      defaultTab: "changes",
    }));
    expect(html).toContain("Changes");
    expect(html).toContain("Watches");
    expect(html).toContain("Events");
    expect(html).toContain("Console");
    expect(html).toContain("Raw memory");
    expect(html).toContain("Unavailable — no changes at this step");
    expect(html).toContain("History gap — steps 3–5 evicted");
    expect(html).toContain("aria-label=\"Filter changes\"");
    expect(html).toContain("← Previous");
    expect(html).toContain("Next →");
    expect(html).toContain("object mutation");
    expect(html).toContain("integer 42");
    expect(html).toContain("integer 100");
    expect(html).toContain("machine-v2-change-row-selected");
    expect(html).toContain("aria-pressed=\"true\"");

    const empty = renderToStaticMarkup(createElement(ChangesPane, { changes: [] }));
    expect(empty).toContain("No observed changes are available");
    expect(empty).toContain("No observed changes");
  });

  it("renders events with filters, browse rows and a separate explicit Go to event action", () => {
    const entries: LuaHistoryEntry[] = [
      { step: 2, transitionId: "t1", trace: { hook: 1, step: 2, category: "call", name: "CALL_PUSH", file: "ldo.c", line: 100, subject: 0x2000, aux: 3, arg0: 0, arg1: 0 } },
      { step: 3, transitionId: "t2", trace: { hook: 2, step: 3, category: "gc", name: "GC_STATE", file: "lgc.c", line: 50, subject: 0x3000, aux: 0, arg0: 0, arg1: 0 } },
    ];
    const html = renderToStaticMarkup(createElement(ChangesPane, {
      activeTab: "events",
      eventEntries: entries,
      eventAvailability: { partial: true, earliestStep: 2, latestStep: 3, total: 2 },
      eventKind: "call",
      onSelectEvent: () => undefined,
      onGoToEvent: () => undefined,
    }));
    expect(html).toContain("Partial events");
    expect(html).toContain("Retained range: steps 2–3");
    expect(html).toContain("Filter events by kind");
    expect(html).toContain("Filter events by subject");
    expect(html).toContain("Browsing an event leaves execution in place");
    expect(html).toContain("call.CALL_PUSH");
    expect(html).toContain("Go to event");
    expect(html.match(/machine-v2-event-browse/g)).toHaveLength(1);
    expect(html).not.toContain("machine-v2-event-kind\">gc.GC_STATE");
    expect(html).toContain("1 of 2 events");
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*class="machine-v2-button machine-v2-go-event"/);

    const noGo = renderToStaticMarkup(createElement(ChangesPane, { activeTab: "events", eventEntries: entries }));
    expect(noGo).toMatch(/<button[^>]*disabled=""[^>]*>Go to event/);
  });

  it("renders the stable canonical kind list before events arrive", () => {
    const html = renderToStaticMarkup(createElement(ChangesPane, {
      activeTab: "events",
      eventEntries: undefined,
      onSelectEvent: () => undefined,
      onGoToEvent: () => undefined,
    }));
    expect(html).toContain("aria-label=\"Filter events by kind\"");
    for (const option of [
      "vm.fetch", "call.push-frame", "call.pop-frame", "call.tail-call", "coroutine.yield",
      "error.throw", "upvalue.close", "metamethod.binary-fallback", "alloc.alloc", "alloc.free",
      "alloc.realloc", "table.rehash", "table.brent-displace", "compiler.token",
      "gc.weak-clear-value", "gc.forward-barrier", "gc.state-transition", "gc.finalizer",
      "call", "metamethod", "gc", "weak-clear", "free", "resize", "collision",
    ]) {
      expect(html).toContain(`value="${option}"`);
    }
    expect(html).toContain("No events");
    expect(html).toContain("Event history was not supplied");
    expect(html).toContain("0 of 0 events");
  });

  it("filters event rows through canonical kind aliases without false matches", () => {
    const entries: LuaHistoryEntry[] = [
      { step: 1, transitionId: "t1", trace: { hook: 1, step: 1, category: "call", name: "push-frame", file: "ldo.c", line: 10, subject: 0x1000, aux: 0, arg0: 0, arg1: 0 } },
      { step: 2, transitionId: "t2", trace: { hook: 2, step: 2, category: "call", name: "pop-frame", file: "ldo.c", line: 11, subject: 0x1000, aux: 0, arg0: 0, arg1: 0 } },
      { step: 3, transitionId: "t3", trace: { hook: 3, step: 3, category: "metamethod", name: "binary-fallback", file: "ltm.c", line: 12, subject: 0x2000, aux: 0, arg0: 0, arg1: 0 } },
      { step: 4, transitionId: "t4", trace: { hook: 4, step: 4, category: "gc", name: "weak-clear-value", file: "lgc.c", line: 13, subject: 0x3000, aux: 0, arg0: 0, arg1: 0 } },
      { step: 5, transitionId: "t5", trace: { hook: 5, step: 5, category: "gc", name: "sweep-free", file: "lgc.c", line: 14, subject: 0x4000, aux: 0, arg0: 0, arg1: 0 } },
      { step: 6, transitionId: "t6", trace: { hook: 6, step: 6, category: "alloc", name: "free", file: "lmem.c", line: 15, subject: 0x4000, aux: 0, arg0: 0, arg1: 0 } },
    ];
    const html = renderToStaticMarkup(createElement(ChangesPane, {
      activeTab: "events",
      eventEntries: entries,
      eventKind: "weak-clear",
      onSelectEvent: () => undefined,
      onGoToEvent: () => undefined,
    }));
    expect(html.match(/machine-v2-event-browse/g)).toHaveLength(1);
    expect(html).toContain("machine-v2-event-kind\">gc.weak-clear-value");
    expect(html).not.toContain("machine-v2-event-kind\">gc.sweep-free");
    expect(html).not.toContain("machine-v2-event-kind\">alloc.free");
    expect(html).toContain("1 of 6 events");

    const meta = renderToStaticMarkup(createElement(ChangesPane, {
      activeTab: "events",
      eventEntries: entries,
      eventKind: "metamethod",
      onSelectEvent: () => undefined,
      onGoToEvent: () => undefined,
    }));
    expect(meta.match(/machine-v2-event-browse/g)).toHaveLength(1);
    expect(meta).toContain("machine-v2-event-kind\">metamethod.binary-fallback");
    expect(meta).toContain("1 of 6 events");

    const exact = renderToStaticMarkup(createElement(ChangesPane, {
      activeTab: "events",
      eventEntries: entries,
      eventKind: "call.pop-frame",
      onSelectEvent: () => undefined,
      onGoToEvent: () => undefined,
    }));
    expect(exact.match(/machine-v2-event-browse/g)).toHaveLength(1);
    expect(exact).toContain("machine-v2-event-kind\">call.pop-frame");
    expect(exact).toContain("1 of 6 events");

    const noMatch = renderToStaticMarkup(createElement(ChangesPane, {
      activeTab: "events",
      eventEntries: entries,
      eventKind: "gc.finalizer",
      onSelectEvent: () => undefined,
      onGoToEvent: () => undefined,
    }));
    expect(noMatch).toContain("No matching events");
    expect(noMatch).toContain("0 of 6 events");
  });

  it("renders console/raw slots or explicit unavailable copy", () => {
    const supplied = renderToStaticMarkup(createElement(ChangesPane, {
      activeTab: "console",
      console: createElement("pre", { className: "test-console" }, "hello"),
    }));
    expect(supplied).toContain("test-console");
    const fallback = renderToStaticMarkup(createElement(ChangesPane, { activeTab: "raw" }));
    expect(fallback).toContain("Raw memory unavailable");
    expect(fallback).toContain("No raw memory viewer was supplied");
  });

  it("renders typed watch labels, binding vs object mutation, and scope exited/freed status", () => {
    const watch: LuaWatch = { kind: "field", objectId: "table:1", key: "x" };
    const html = renderToStaticMarkup(createElement(WatchPanel, {
      entries: [
        {
          watch,
          status: "scope-exited",
          statusDetail: "left scope at step 8",
          lastChange: change,
          lastMatchKind: "object-mutation",
        },
        {
          watch: { kind: "register", register: 1, frameAddress: 900 },
          status: "freed",
          lastChange: { ...change, kind: "register", label: "write R1", subject: "R1", register: 1 },
        },
      ],
      onAddWatch: () => undefined,
      onRemoveWatch: () => undefined,
    }));
    expect(html).toContain("object mutated");
    expect(html).toContain("integer 42");
    expect(html).toContain("integer 100");
    expect(html).toContain("scope exited");
    expect(html).toContain("left scope at step 8");
    expect(html).toContain("object freed");
    expect(html).toContain("Object freed — the watched object was reclaimed.");
    expect(html).toContain("Pin a watch");
    expect(html).toContain("Register");
    expect(html).toContain("Object / table field");
    expect(html).toContain("Add watch");
    // No run callback supplied: action stays present but explicitly disabled.
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Run until changed/);
  });

  it("renders watches tab through ChangesPane and unavailable watch state", () => {
    const html = renderToStaticMarkup(createElement(ChangesPane, {
      activeTab: "watches",
      watchEntries: [{ watch: { kind: "local", local: "a" }, status: "freed" }],
      watchAvailability: { unavailable: "watch adapter offline" },
      onRunUntilChanged: () => undefined,
      onRemoveWatch: () => undefined,
      onAddWatch: () => undefined,
    }));
    expect(html).toContain("Unavailable — watch adapter offline");
    expect(html).toContain("freed");
    expect(html).toContain("No further observations — the watched object was freed.");
  });

  it("renders previous/next recorded match navigation and worker outcome detail", () => {
    const watch: LuaWatch = { kind: "field", objectId: "table:1", key: "x" };
    const matches = [1, 2, 3].map((value, index) => ({
      match: "object-mutation" as const,
      change: {
        id: `m${index}`,
        kind: "object" as const,
        label: "x",
        subject: "table:1",
        objectId: "table:1",
        field: "x",
        before: { tag: "integer", value: value - 1 },
        after: { tag: "integer", value },
      },
    }));
    const html = renderToStaticMarkup(createElement(WatchPanel, {
      entries: [
        { watch, status: "active", matches },
        {
          watch: { kind: "register", register: 1, frameAddress: 900 },
          status: "active",
          outcome: "cancelled",
          outcomeReason: "cancelled",
        },
        {
          watch: { kind: "local", local: "a", activation: "main chunk" },
          status: "freed",
          outcome: "complete",
          outcomeReason: "watch-object-freed",
        },
      ],
      onAddWatch: () => undefined,
      onRemoveWatch: () => undefined,
      onRunUntilChanged: () => undefined,
      onCancelRun: () => undefined,
      onSelectMatch: () => undefined,
    }));
    expect(html).toContain("aria-label=\"Previous recorded match for table:1.x\"");
    expect(html).toContain("aria-label=\"Next recorded match for table:1.x\"");
    expect(html).toContain("3 of 3");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Next recorded match/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Previous recorded match/);
    expect(html).toContain("Recorded matches for table:1.x");
    expect(html).toContain("Worker outcome: cancelled — cancelled.");
    expect(html).toContain("Worker outcome: complete — watch-object-freed.");
    expect(html).toContain("Run until changed");
    expect(html).toContain("Pin a watch");
    expect(html).toContain("Add watch");
  });
});
