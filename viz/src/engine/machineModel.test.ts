import { describe, expect, it } from "vitest";
import type {
  LuaBlock,
  LuaChange,
  LuaHistoryEntry,
  LuaObjectInspection,
  LuaObservedValue,
  LuaProto,
  LuaSnapshot,
  LuaTrace,
  LuaTransition,
  LuaWatch,
} from "../worker/protocol";
import {
  CANONICAL_EVENT_KINDS,
  buildObjectReferenceGraph,
  buildRegisterBindings,
  changeKindLabel,
  changesForObject,
  classifyWatchChange,
  deriveObjectEvidence,
  describeAvailability,
  describeBranches,
  describeRootPath,
  describeTransitionOutcome,
  describeTransitionSuccessor,
  eventKindLabel,
  eventKindMatches,
  eventKindOptionLabel,
  eventKindOptions,
  eventRowKey,
  filterChanges,
  filterEvents,
  findBlockForAddress,
  formatChangeArrow,
  formatObservedValue,
  groupChangesByTransition,
  groupChangesForTransition,
  groupEventsByKind,
  resolveWatchDisplay,
  resolveWatchEntryStatus,
  resolveWatchStatus,
  watchMatchesChange,
  watchOutcomeLabel,
  watchStatusLabel,
} from "./machineModel";

function proto(overrides: Partial<LuaProto> = {}): LuaProto {
  return {
    name: "main chunk",
    address: 500,
    depth: 0,
    maxStack: 8,
    numParams: 0,
    isVararg: false,
    instructions: [
      { pc: 0, word: 0, line: 1 },
      { pc: 1, word: 0, line: 2 },
      { pc: 2, word: 0, line: 3 },
    ],
    constants: [],
    upvalues: [],
    locals: [
      { name: "a", startPc: 0, endPc: 10 },
      { name: "b", startPc: 0, endPc: 10 },
      { name: "c", startPc: 0, endPc: 10 },
    ],
    ...overrides,
  };
}

function snapshot(overrides: Partial<LuaSnapshot> = {}): LuaSnapshot {
  return {
    step: 3,
    status: 1,
    result: { count: 0, startSlot: 0 },
    event: { valid: true, proto: 500, pc: 2, word: 0, line: 3 },
    frames: 1,
    callInfos: [{
      address: 900,
      funcSlot: 0,
      baseSlot: 1,
      topSlot: 4,
      callstatus: 0,
      isLua: true,
      current: true,
      proto: 500,
      pc: 2,
    }],
    stack: [
      { slot: 1, address: 100, tag: "table", value: "@0x00001000" },
      { slot: 2, address: 101, tag: "table", value: "@0x00001000" },
      { slot: 3, address: 102, tag: "integer", value: 42 },
    ],
    openUpvalues: [],
    tbc: [],
    ...overrides,
  };
}

function transition(overrides: Partial<LuaTransition> = {}): LuaTransition {
  return {
    id: "t1",
    step: 3,
    fromStep: 2,
    toStep: 3,
    kind: "instruction",
    status: 1,
    thread: 1,
    frameAddress: 900,
    activation: "main chunk",
    proto: 500,
    pc: 2,
    word: 0x00000001,
    opcode: "SETFIELD",
    line: 3,
    operation: "completed",
    operands: [],
    successor: { proto: 500, pc: 3, line: 4 },
    skipped: [],
    branches: [],
    changes: [],
    eventHooks: [],
    description: "store 100 in R1.x",
    ...overrides,
  };
}

function trace(overrides: Partial<LuaTrace> = {}): LuaTrace {
  return {
    hook: 1,
    step: 3,
    category: "table",
    name: "rehash",
    file: "ltable.c",
    line: 200,
    subject: 0x1000,
    aux: 0,
    arg0: 0,
    arg1: 0,
    ...overrides,
  };
}

describe("typed value formatting", () => {
  it("keeps integer, float, string, boolean, nil and truncated object values distinct", () => {
    expect(formatObservedValue({ tag: "integer", value: 42 })).toBe("integer 42");
    expect(formatObservedValue({ tag: "float", value: 42 })).toBe("float 42.0");
    expect(formatObservedValue({ tag: "number", value: "3.14" })).toBe("float 3.14");
    expect(formatObservedValue({ tag: "string", value: "42" })).toBe('string "42"');
    expect(formatObservedValue({ tag: "string", value: "a\nb" })).toBe('string "a\\nb"');
    expect(formatObservedValue({ tag: "boolean", value: false })).toBe("boolean false");
    expect(formatObservedValue({ tag: "nil", value: "nil" })).toBe("nil");
    expect(formatObservedValue({ tag: "table", value: "", objectAddress: 0x104a0 })).toBe("table @0x000104a0");
    expect(formatObservedValue({ tag: "table", value: 0, objectId: "table:1", objectAddress: 0x104a0 }))
      .toContain("@0x000104a0");
    expect(formatObservedValue({ tag: "integer", value: 999999999999, truncated: true }))
      .toBe("integer 999999999999…");
    expect(formatChangeArrow({
      id: "c1",
      kind: "object",
      label: "x",
      subject: "table:1",
      before: { tag: "integer", value: 42 },
      after: { tag: "integer", value: 100 },
    })).toBe("integer 42 → integer 100");
    expect(changeKindLabel("binding")).toBe("binding change");
    expect(changeKindLabel("object")).toBe("object mutation");
  });
});

describe("register bindings", () => {
  it("binds locals from the active Lua frame and attaches only observed reads/writes", () => {
    const t = transition({
      operands: [{ label: "b", register: 1, value: { tag: "table", value: "@0x00001000", objectAddress: 0x1000 } }],
      changes: [
        {
          id: "c1",
          kind: "register",
          label: "write R2 c",
          subject: "R2",
          register: 2,
          frameAddress: 900,
          activation: "main chunk",
          before: { tag: "integer", value: 42 },
          after: { tag: "integer", value: 100 },
        },
        {
          id: "c2",
          kind: "register",
          label: "other frame R0",
          subject: "R0",
          register: 0,
          frameAddress: 111,
          after: { tag: "nil", value: "nil" },
        },
      ],
    });
    const bindings = buildRegisterBindings(snapshot(), proto(), t);
    expect(bindings.map((binding) => [binding.register, binding.localName, binding.typedValue])).toEqual([
      [0, "a", "table @0x00001000"],
      [1, "b", "table @0x00001000"],
      [2, "c", "integer 42"],
    ]);
    expect(bindings[0].objectAddress).toBe(0x1000);
    expect(bindings[0].observedWrite).toBe(false);
    expect(bindings[1].observedRead).toBe(true);
    expect(bindings[1].observedWrite).toBe(false);
    expect(bindings[2].observedWrite).toBe(true);
    expect(bindings[2].observedRead).toBe(false);
    expect(bindings[2].observedWriteValue?.value).toBe(100);
    expect(bindings[2].lastChange?.id).toBe("c1");
  });

  it("does not attach annotations when the transition belongs to a different frame", () => {
    const t = transition({
      frameAddress: 777,
      operands: [{ label: "b", register: 1, value: { tag: "table", value: "@0x00001000" } }],
      changes: [{ id: "c1", kind: "register", label: "R2", subject: "R2", register: 2, after: { tag: "integer", value: 100 } }],
    });
    const bindings = buildRegisterBindings(snapshot(), proto(), t);
    expect(bindings.every((binding) => !binding.observedRead && !binding.observedWrite)).toBe(true);
    expect(bindings[2].typedValue).toBe("integer 42");
  });
});

describe("watch matching and display", () => {
  it("matches register/local/upvalue bindings only with matching scope", () => {
    const registerWatch: LuaWatch = { kind: "register", register: 1, frameAddress: 900, activation: "main chunk" };
    const good: LuaChange = {
      id: "c1", kind: "register", label: "R1", subject: 1, register: 1,
      frameAddress: 900, activation: "main chunk", after: { tag: "table", value: "@0x1" },
    };
    expect(classifyWatchChange(registerWatch, good)).toBe("binding");
    expect(watchMatchesChange(registerWatch, good)).toBe(true);
    expect(classifyWatchChange(registerWatch, { ...good, frameAddress: 901 })).toBeNull();
    expect(classifyWatchChange(registerWatch, { ...good, activation: "other" })).toBeNull();
    expect(classifyWatchChange({ kind: "local", local: "b", activation: "main chunk", frameAddress: 900 }, {
      id: "c2", kind: "binding", label: "local b", subject: "b", local: "b", activation: "main chunk", frameAddress: 900,
      before: { tag: "table", value: "@0x1" }, after: { tag: "table", value: "@0x2" },
    })).toBe("binding");
    expect(classifyWatchChange({ kind: "upvalue", local: "u", activation: "main chunk", frameAddress: 900 }, {
      id: "c3", kind: "upvalue", label: "u", subject: "u", local: "u", activation: "main chunk", frameAddress: 900,
    })).toBe("binding");
  });

  it("separates field mutations and object frees from binding changes", () => {
    const fieldWatch: LuaWatch = { kind: "field", objectId: "table:1", key: "x" };
    const mutation: LuaChange = {
      id: "c1", kind: "object", label: "x", subject: "table:1", objectId: "table:1", field: "x",
      before: { tag: "integer", value: 42 }, after: { tag: "integer", value: 100 },
    };
    expect(classifyWatchChange(fieldWatch, mutation)).toBe("object-mutation");
    expect(classifyWatchChange(fieldWatch, { ...mutation, field: "y" })).toBeNull();
    expect(classifyWatchChange(fieldWatch, { id: "c2", kind: "free", label: "free table", subject: "table:1" })).toBe("object-freed");
    expect(classifyWatchChange({ kind: "field", objectAddress: 0x1000, key: 1 }, {
      id: "c3", kind: "object", label: "[1]", subject: 0x1000, field: "1",
      after: { tag: "integer", value: 5 },
    })).toBe("object-mutation");
    const localWatch: LuaWatch = { kind: "local", local: "a", activation: "main chunk", frameAddress: 900, objectId: "table:1" };
    expect(classifyWatchChange(localWatch, mutation)).toBe("object-mutation");

    const changes: LuaChange[] = [mutation, { id: "c4", kind: "register", label: "other", subject: "R0", register: 0, frameAddress: 900, activation: "main chunk" }];
    expect(watchMatchesChange(fieldWatch, changes[1])).toBe(false);
    const display = resolveWatchDisplay({
      watch: localWatch,
      status: "scope-exited",
      statusDetail: "left scope at step 9",
      lastChange: mutation,
      lastMatchKind: "object-mutation",
    }, changes);
    expect(display.status).toBe("scope-exited");
    expect(watchStatusLabel(display.status)).toBe("scope exited");
    expect(display.statusDetail).toBe("left scope at step 9");
    expect(display.matches).toEqual([{ change: mutation, match: "object-mutation" }]);
    expect(display.last?.match).toBe("object-mutation");
    expect(display.lastChange).toBe(mutation);
    expect(resolveWatchDisplay({ watch: fieldWatch, status: "freed" }).statusLabel).toBe("object freed");
  });

  it("keeps address-only field watches usable without conflating stale object ids", () => {
    const byAddress: LuaWatch = { kind: "field", objectAddress: 0x1000, key: "x" };
    const oldMutation: LuaChange = {
      id: "old", kind: "object", label: "x", subject: 0x1000, field: "x",
      after: { tag: "integer", value: 1 },
    };
    const reusedIdMutation: LuaChange = {
      ...oldMutation, id: "new", objectId: "table:new",
    };
    expect(classifyWatchChange(byAddress, oldMutation)).toBe("object-mutation");
    expect(classifyWatchChange(
      { kind: "field", objectId: "table:old", objectAddress: 0x1000, key: "x" },
      reusedIdMutation,
    )).toBeNull();
    expect(classifyWatchChange(
      { kind: "field", objectId: "table:old", objectAddress: 0x1000, key: "x" },
      { id: "address-only", kind: "free", label: "free", subject: 0x1000 },
    )).toBeNull();

    const reusedBlocks: LuaBlock[] = [
      { id: "old", address: 0x1000, size: 32, tag: 5, born: 1, freed: 7 },
      { id: "new", address: 0x1000, size: 32, tag: 5, born: 8, freed: 0 },
    ];
    expect(resolveWatchStatus({ watch: byAddress, blocks: reusedBlocks }).status).toBe("active");
    const stale = resolveWatchStatus({
      watch: { kind: "field", objectId: "table:old", objectAddress: 0x1000, key: "x" },
      blocks: reusedBlocks,
    });
    expect(stale.status).toBe("unknown");
    expect(stale.statusDetail).toContain("reused");
    expect(resolveWatchStatus({
      watch: { kind: "field", objectId: "table:old", objectAddress: 0x1000, key: "x" },
      inspection: { objectId: "table:new", address: 0x1000, kind: "table", label: "new", references: [] },
    }).status).toBe("unknown");
  });

  it("combines worker outcome, frame scope and blocks into active, exited, freed and unavailable status", () => {
    const registerWatch: LuaWatch = {
      kind: "register", register: 1, frameAddress: 900, activation: "main chunk", proto: 500,
    };
    const registerChange: LuaChange = {
      id: "r1", kind: "register", label: "R1 b", subject: "R1", register: 1,
      frameAddress: 900, activation: "main chunk",
      before: { tag: "integer", value: 42 }, after: { tag: "integer", value: 100 },
    };
    const binding = resolveWatchStatus({
      watch: registerWatch,
      snapshot: snapshot(),
      proto: proto(),
      outcome: { outcome: "changed", reason: "watch-value-changed", change: registerChange, step: 3 },
    });
    expect(binding.status).toBe("active");
    expect(binding.statusDetail).toContain("binding change");
    expect(binding.lastMatchKind).toBe("binding");
    expect(binding.lastChange).toBe(registerChange);
    expect(binding.outcome).toBe("changed");
    expect(binding.outcomeReason).toBe("watch-value-changed");

    const fieldWatch: LuaWatch = { kind: "field", objectId: "table:1", key: "x" };
    const mutation: LuaChange = {
      id: "m1", kind: "object", label: "x", subject: "table:1", objectId: "table:1", field: "x",
      before: { tag: "integer", value: 42 }, after: { tag: "integer", value: 100 },
    };
    const mutated = resolveWatchStatus({
      watch: fieldWatch,
      outcome: { outcome: "changed", reason: "watch-value-changed", change: mutation, step: 4 },
    });
    expect(mutated.status).toBe("active");
    expect(mutated.statusDetail).toContain("object mutation");
    expect(mutated.lastMatchKind).toBe("object-mutation");
    expect(watchOutcomeLabel(mutated.outcome!)).toBe("changed");

    const outcomeFreed = resolveWatchStatus({
      watch: fieldWatch,
      outcome: { outcome: "complete", reason: "watch-object-freed", step: 6 },
    });
    expect(outcomeFreed).toMatchObject({
      status: "freed",
      statusDetail: "Watched object was freed.",
      outcome: "complete",
      outcomeReason: "watch-object-freed",
    });

    const blockFreed = resolveWatchStatus({
      watch: { kind: "field", objectId: "table:1", objectAddress: 0x1000, key: "x" },
      blocks: [{ address: 0x1000, size: 64, tag: 5, born: 1, freed: 8 }],
      outcome: { outcome: "complete", reason: "breakpoint" },
    });
    expect(blockFreed.status).toBe("freed");
    expect(blockFreed.statusDetail).toContain("freed at step 8");
    expect(blockFreed.outcome).toBe("complete");

    const freedChange = resolveWatchStatus({
      watch: fieldWatch,
      lastChange: { id: "f1", kind: "free", label: "free table", subject: "table:1" },
      outcome: { outcome: "complete", reason: "watch-object-freed" },
    });
    expect(freedChange.status).toBe("freed");
    expect(freedChange.lastMatchKind).toBe("object-freed");

    const scopeExited = resolveWatchStatus({
      watch: { kind: "local", local: "b", frameAddress: 900, activation: "main chunk", proto: 500 },
      snapshot: snapshot({ step: 9, callInfos: [] }),
    });
    expect(scopeExited.status).toBe("scope-exited");
    expect(scopeExited.statusDetail).toContain("no longer on the stack");

    const localLeftScope = resolveWatchStatus({
      watch: { kind: "local", local: "b", frameAddress: 900, activation: "main chunk", proto: 500 },
      snapshot: snapshot({
        callInfos: [{
          address: 900, funcSlot: 0, baseSlot: 1, topSlot: 4, callstatus: 0,
          isLua: true, current: true, proto: 500, pc: 12,
        }],
      }),
      proto: proto(),
    });
    expect(localLeftScope.status).toBe("scope-exited");
    expect(localLeftScope.statusDetail).toContain("Local b left scope at PC 12");

    const reusedFrame = resolveWatchStatus({
      watch: { kind: "local", local: "b", frameAddress: 900, activation: "older activation", proto: 500 },
      snapshot: snapshot(),
      proto: proto(),
    });
    expect(reusedFrame.status).toBe("scope-exited");
    expect(reusedFrame.statusDetail).toContain("reused by activation");

    const workerScopeExit = resolveWatchStatus({
      watch: { kind: "register", register: 1, frameAddress: 900 },
      outcome: {
        outcome: "error",
        reason: "watch frame activation is not active at this execution position",
      },
    });
    expect(workerScopeExit.status).toBe("scope-exited");
    expect(workerScopeExit.statusDetail).toContain("watch frame activation is not active");

    const workerUnavailable = resolveWatchStatus({
      watch: fieldWatch,
      outcome: { outcome: "error", reason: "watch subject could not be resolved" },
    });
    expect(workerUnavailable.status).toBe("unavailable");
    expect(workerUnavailable.statusDetail).toContain("watch subject could not be resolved");

    const cancelled = resolveWatchStatus({
      watch: registerWatch,
      snapshot: snapshot(),
      proto: proto(),
      outcome: { outcome: "cancelled", reason: "cancelled" },
    });
    expect(cancelled.status).toBe("active");
    expect(cancelled.statusDetail).toContain("cancelled");

    expect(resolveWatchStatus({ watch: registerWatch }).status).toBe("unknown");
    expect(resolveWatchStatus({ watch: { kind: "field" } }).status).toBe("unavailable");
  });

  it("applies resolved worker status and details to a WatchEntry without dropping history", () => {
    const fieldWatch: LuaWatch = { kind: "field", objectId: "table:1", key: "x" };
    const mutation: LuaChange = {
      id: "m1", kind: "object", label: "x", subject: "table:1", objectId: "table:1", field: "x",
      after: { tag: "integer", value: 7 },
    };
    const entry = resolveWatchEntryStatus({
      watch: fieldWatch,
      label: "watched x",
    }, {
      blocks: [{ address: 0x1000, size: 64, tag: 5, born: 1, freed: 4 }],
      inspection: {
        objectId: "table:1", address: 0x1000, kind: "table", label: "Table #1", references: [],
      },
      lastChange: mutation,
      outcome: { outcome: "complete", reason: "watch-object-freed", step: 4 },
    });
    expect(entry.label).toBe("watched x");
    expect(entry.status).toBe("freed");
    expect(entry.lastChange).toBe(mutation);
    expect(entry.lastMatchKind).toBe("object-mutation");
    expect(entry.outcome).toBe("complete");
    expect(entry.outcomeReason).toBe("watch-object-freed");
    expect(entry.statusDetail).toContain("freed");

    const preserved = resolveWatchEntryStatus({
      watch: fieldWatch,
      status: "active",
      statusDetail: "kept",
      outcome: "changed",
      outcomeReason: "watch-value-changed",
      lastChange: mutation,
    }, { outcome: { outcome: "changed", reason: "watch-value-changed", change: mutation } });
    expect(preserved.outcome).toBe("changed");
    expect(preserved.outcomeReason).toBe("watch-value-changed");
    expect(preserved.lastMatchKind).toBe("object-mutation");
    expect(resolveWatchDisplay(preserved).outcomeDetail).toContain("watch-value-changed");
  });
});

describe("object reference graph", () => {
  const blocks: LuaBlock[] = [
    { id: "blk-1", address: 0x1000, size: 64, tag: 5, born: 1, freed: 0 },
    { id: "blk-2", address: 0x2000, size: 48, tag: 5, born: 2, freed: 4 },
  ];
  const inspection: LuaObjectInspection = {
    objectId: "table:1",
    address: 0x1000,
    kind: "table",
    label: "Table #1",
    value: { tag: "table", value: "@0x00001000", objectAddress: 0x1000 },
    entries: [
      { key: { tag: "string", value: "x" }, value: { tag: "integer", value: 42 }, storage: "hash", mainPosition: 2, nodeIndex: 2 },
      {
        key: { tag: "string", value: "y" },
        value: { tag: "table", value: "@0x00002000", objectId: "table:2", objectAddress: 0x2000 },
        storage: "hash", mainPosition: 1, nodeIndex: 3,
      },
    ],
    references: [
      { objectId: "table:2", address: 0x2000, kind: "table", label: "Table #2", relationship: "strong", source: "field y" },
      { objectId: "table:3", address: 0x3000, kind: "table", label: "Table #3", relationship: "weak", source: "weak field" },
      { objectId: "table:5", address: 0x5000, kind: "table", label: "Table #5", relationship: "ephemeron", source: "ephemeron key" },
    ],
    incoming: [
      { objectId: "table:4", address: 0x4000, kind: "table", label: "Table #4", relationship: "strong", source: "field owner" },
    ],
    rootPath: [],
    truncated: false,
  };

  it("deduplicates by identity, keeps aliases and strong/weak/ephemeron edges distinct", () => {
    const graph = buildObjectReferenceGraph({
      inspection,
      snapshot: snapshot(),
      proto: proto(),
      blocks,
      selectedObjectId: "table:1",
    });
    expect(graph.nodes).toHaveLength(5);
    expect(new Set(graph.nodes.map((node) => node.id)).size).toBe(graph.nodes.length);
    const selected = graph.nodes.find((node) => node.id === graph.selectedNodeId)!;
    expect(selected.objectId).toBe("table:1");
    expect(selected.aliases.map((alias) => alias.label)).toEqual(["R0 (a)", "R1 (b)"]);
    expect(selected.aliases.every((alias) => alias.relationship === "register")).toBe(true);
    expect(selected.block?.id).toBe("blk-1");
    expect(selected.blockLive).toBe(true);
    const table2 = graph.nodes.find((node) => node.objectId === "table:2")!;
    expect(table2.block?.id).toBe("blk-2");
    expect(table2.blockLive).toBe(false);
    expect(table2.freedStep).toBe(4);

    const strong = graph.edges.find((edge) => edge.to === table2.id && edge.from === selected.id);
    expect(strong?.relationship).toBe("strong");
    expect(strong?.weak).toBe(false);
    const weak = graph.edges.find((edge) => edge.relationship === "weak");
    expect(weak?.weak).toBe(true);
    expect(weak?.ephemeron).toBe(false);
    const ephemeron = graph.edges.find((edge) => edge.relationship === "ephemeron");
    expect(ephemeron?.ephemeron).toBe(true);
    const incoming = graph.edges.find((edge) => edge.direction === "incoming");
    expect(incoming?.to).toBe(selected.id);
    expect(incoming?.relationship).toBe("strong");
    expect(graph.outgoingAvailable).toBe(true);
    expect(graph.incomingAvailable).toBe(true);
    expect(graph.rootPathVerified).toBe(false);
    expect(graph.rootPath).toEqual([]);
    expect(graph.truncated).toBe(false);
    expect(graph.warnings).toEqual([]);
  });

  it("does not fabricate a retaining path and surfaces unavailable incoming or truncated data", () => {
    const partial = buildObjectReferenceGraph({
      inspection: {
        ...inspection,
        references: [],
        incoming: undefined,
        rootPath: undefined,
        truncated: true,
      },
      blocks: undefined,
    });
    expect(partial.rootPathVerified).toBe(false);
    expect(partial.incomingAvailable).toBe(false);
    expect(partial.truncated).toBe(true);
    expect(partial.warnings.some((warning) => warning.includes("Partial inspection"))).toBe(true);
    expect(partial.warnings.some((warning) => warning.includes("Incoming references"))).toBe(true);
    // Entries mentioning table:2 supply an edge only when references omitted it.
    expect(partial.edges.some((edge) => edge.from === partial.selectedNodeId && edge.relationship === "field")).toBe(true);

    const verified = buildObjectReferenceGraph({
      inspection: {
        ...inspection,
        rootPath: [
          { objectId: "root", address: 0x10, kind: "thread", label: "main thread", relationship: "root" },
          { objectId: "table:1", address: 0x1000, kind: "table", label: "Table #1", relationship: "strong", source: "R0" },
        ],
      },
    });
    expect(verified.rootPathVerified).toBe(true);
    expect(describeRootPath(verified.rootPath.length ? inspection : undefined, verified.rootPath).verified).toBe(true);
    const rootPath = describeRootPath(inspection);
    expect(rootPath.verified).toBe(false);
    expect(rootPath.label).toContain("No verified retaining path");
    expect(rootPath.label).toContain("does not establish");
    expect(describeRootPath(null).available).toBe(false);
  });

  it("finds live blocks before historical ones and derives table evidence", () => {
    const duplicateAddress: LuaBlock[] = [
      { id: "old", address: 0x1000, size: 32, tag: 5, born: 1, freed: 7 },
      { id: "new", address: 0x1000, size: 64, tag: 5, born: 8, freed: 0 },
    ];
    expect(findBlockForAddress(duplicateAddress, 0x1000)?.block.id).toBe("new");
    expect(findBlockForAddress(duplicateAddress, 0x1000, 1)?.live).toBe(false);
    expect(findBlockForAddress(duplicateAddress, 0x9999)).toBeNull();

    const collisionInspection: LuaObjectInspection = {
      ...inspection,
      entries: [
        { key: { tag: "string", value: "ok" }, value: { tag: "integer", value: 1 }, storage: "hash", mainPosition: 1, nodeIndex: 1 },
        { key: { tag: "string", value: "hit" }, value: { tag: "integer", value: 2 }, storage: "hash", mainPosition: 1, nodeIndex: 4 },
      ],
    };
    const evidence = deriveObjectEvidence(collisionInspection, [
      trace({ hook: 2, category: "table", name: "brent-displace", file: "ltable.c", line: 320, arg0: 1, arg1: 5 }),
      trace({ hook: 3, category: "table", name: "rehash", file: "ltable.c", line: 290, rehash: { oldArray: 0, oldHash: 4, newArray: 2, newHash: 8, deleted: 1 } }),
      trace({ hook: 4, category: "table", name: "other", subject: 0x9999 }),
    ]);
    expect(evidence.map((item) => item.kind)).toEqual(["main-position", "collision", "displacement", "resize"]);
    expect(evidence.find((item) => item.kind === "collision")?.detail).toContain("node #4");
    expect(evidence.find((item) => item.kind === "resize")?.detail).toContain("array 0 → 2");
    expect(evidence.find((item) => item.kind === "displacement")?.detail).toContain("free slot #5");

    const changes: LuaChange[] = [
      { id: "c1", kind: "object", label: "x", subject: 0x1000, objectId: "table:1", field: "x", before: { tag: "integer", value: 42 }, after: { tag: "integer", value: 100 } },
      { id: "c2", kind: "object", label: "x", subject: "table:2", objectId: "table:2", field: "x" },
    ];
    expect(changesForObject(changes, inspection).map((change) => change.id)).toEqual(["c1"]);
    expect(changesForObject(undefined, inspection)).toEqual([]);
  });
});

describe("transition outcomes, successors and grouping", () => {
  it("labels completed, in-progress, terminal, call, return, tail-call, yield and error outcomes", () => {
    expect(describeTransitionOutcome(transition({ opcode: "SETFIELD", operation: "completed" })).outcome).toBe("completed");
    expect(describeTransitionOutcome(transition({ opcode: "CALL", operation: "called" }))).toMatchObject({ outcome: "called", label: "Called" });
    expect(describeTransitionOutcome(transition({ opcode: "TAILCALL", operation: "called" }))).toMatchObject({ outcome: "tail-call", label: "Tail call" });
    expect(describeTransitionOutcome(transition({ opcode: "RETURN", operation: "returned" }))).toMatchObject({ outcome: "returned", label: "Returned" });
    expect(describeTransitionOutcome(transition({ opcode: "CALL", operation: "yielded" }))).toMatchObject({ outcome: "yielded", label: "Yielded" });
    expect(describeTransitionOutcome(transition({ opcode: "ADD", operation: "errored" }))).toMatchObject({ outcome: "errored", phase: "completed" });
    expect(describeTransitionOutcome(transition({ opcode: null, operation: "in-progress" }))).toMatchObject({ outcome: "in-progress", phase: "in-progress" });
    expect(describeTransitionOutcome(transition({ opcode: null, operation: "terminal", kind: "terminal" }))).toMatchObject({ outcome: "terminal", phase: "terminal" });
    expect(describeTransitionOutcome(null).outcome).toBe("unavailable");
  });

  it("separates the observed successor from the current cursor and describes skipped instructions", () => {
    const t = transition({
      successor: { proto: 500, pc: 4, line: 9 },
      skipped: [{ proto: 500, pc: 3, opcode: "MMBIN", word: 0x00000003 }],
      branches: [{ label: "a < b", outcome: "skipped", detail: "false condition" }],
    });
    const live = { proto: 500, pc: 4, line: 9 };
    const same = describeTransitionSuccessor(t, { live, protoNames: { 500: "main chunk" } });
    expect(same.observedVerified).toBe(true);
    expect(same.observed?.pc).toBe(4);
    expect(same.observedLabel).toContain("PC 4");
    expect(same.observedLabel).toContain("main chunk");
    expect(same.currentLabel).toContain("PC 4");
    expect(same.differsFromCurrent).toBe(false);
    expect(same.skipped[0].label).toContain("MMBIN");
    expect(same.skipped[0].label).toContain("PC 3");
    expect(describeBranches(t)).toEqual([{ label: "a < b", outcome: "skipped", outcomeLabel: "skipped", detail: "false condition", source: undefined }]);

    const differs = describeTransitionSuccessor(t, { live: { proto: 500, pc: 9, line: 12 } });
    expect(differs.differsFromCurrent).toBe(true);
    expect(differs.note).toContain("differs");

    const inProgress = describeTransitionSuccessor(transition({ operation: "in-progress", successor: { proto: 500, pc: 4, line: 9 } }), { live });
    expect(inProgress.observed).toBeNull();
    expect(inProgress.observedVerified).toBe(false);
    expect(inProgress.observedLabel).toContain("Not yet observed");
    expect(inProgress.note).toContain("provisional");

    const terminal = describeTransitionSuccessor(transition({ operation: "terminal", kind: "terminal" }), { live });
    expect(terminal.observed).toBeNull();
    expect(terminal.observedLabel).toContain("No next instruction");
    expect(terminal.currentLabel).toContain("No next instruction");
    const errored = describeTransitionSuccessor(transition({ operation: "errored" }), { live });
    expect(errored.observed).toBeNull();
    expect(errored.observedLabel).toContain("Unavailable");
  });

  it("groups line/run constituent changes in execution order and filters changes", () => {
    const entries: LuaHistoryEntry[] = [
      { step: 3, transitionId: "t1", change: { id: "c1", kind: "register", label: "first", subject: "R0" } },
      { step: 3, transitionId: "t1", change: { id: "c2", kind: "object", label: "second", subject: "table:1", field: "x" } },
      { step: 4, transitionId: "t2", change: { id: "c3", kind: "binding", label: "third", subject: "b", local: "b" } },
      { step: 5, trace: trace({ category: "call", name: "CALL_PUSH" }) },
    ];
    const groups = groupChangesByTransition(entries);
    expect(groups).toHaveLength(2);
    expect(groups[0].changes.map((change) => change.id)).toEqual(["c1", "c2"]);
    expect(groups[1].changes.map((change) => change.id)).toEqual(["c3"]);
    expect(groups[0].title).toContain("Transition t1");
    const lineEntries: LuaHistoryEntry[] = [
      { step: 2, transitionId: "line-1", change: { id: "l1", kind: "register", label: "one", subject: "R0" } },
      { step: 3, transitionId: "line-1", change: { id: "l2", kind: "object", label: "two", subject: "table:1", field: "x" } },
      { step: 4, transitionId: "line-1", change: { id: "l3", kind: "binding", label: "three", subject: "b" } },
    ];
    const lineGroups = groupChangesByTransition(lineEntries);
    expect(lineGroups).toHaveLength(1);
    expect(lineGroups[0].changes.map((change) => change.id)).toEqual(["l1", "l2", "l3"]);
    expect(lineGroups[0].toStep).toBe(4);
    const line = groupChangesForTransition(transition({
      kind: "line", fromStep: 2, toStep: 4, id: "line-1",
      changes: [
        { id: "c1", kind: "register", label: "one", subject: "R0" },
        { id: "c2", kind: "object", label: "two", subject: "table:1", field: "x" },
      ],
    }));
    expect(line.title).toContain("Line step 2 → 4");
    expect(line.title).toContain("execution order");
    expect(line.changes.map((change) => change.id)).toEqual(["c1", "c2"]);

    const allChanges = entries.flatMap((entry) => entry.change ? [entry.change] : []);
    expect(filterChanges(allChanges, "kind:object x").map((change) => change.id)).toEqual(["c2"]);
    expect(filterChanges(allChanges, "LOCAL").map((change) => change.id)).toEqual(["c3"]);
    expect(filterChanges(allChanges, "kind:binding").map((change) => change.id)).toEqual(["c3"]);
    expect(filterChanges(allChanges, "")).toHaveLength(3);
  });
});

describe("events and availability", () => {
  const entries: LuaHistoryEntry[] = [
    { step: 2, transitionId: "t1", trace: trace({ hook: 1, category: "call", name: "CALL_PUSH", file: "ldo.c", line: 100, subject: 0x2000, aux: 3 }) },
    { step: 3, transitionId: "t2", trace: trace({ hook: 2, category: "gc", name: "GC_STATE", file: "lgc.c", line: 50, subject: 0x3000, aux: 0 }) },
    { step: 4, transitionId: "t3", trace: trace({ hook: 3, category: "call", name: "CALL_POP", file: "ldo.c", line: 120, subject: 0x2000, aux: 0 }) },
  ];

  it("derives event labels, options, filters, groups and stable row keys", () => {
    const options = eventKindOptions(entries);
    expect(options.slice(0, CANONICAL_EVENT_KINDS.length)).toEqual([...CANONICAL_EVENT_KINDS]);
    expect(options.slice(CANONICAL_EVENT_KINDS.length)).toEqual(["call.CALL_POP", "call.CALL_PUSH", "gc.GC_STATE"]);
    expect(options).toContain("vm.fetch");
    expect(options).toContain("alloc.alloc");
    expect(eventKindLabel(entries[0].trace!)).toBe("call.CALL_PUSH");
    expect(filterEvents(entries, { kind: "call.CALL_PUSH" }).map((entry) => entry.step)).toEqual([2]);
    expect(filterEvents(entries, { kind: "gc" }).map((entry) => entry.step)).toEqual([3]);
    expect(filterEvents(entries, { subject: "0x2000" }).map((entry) => entry.step)).toEqual([2, 4]);
    expect(filterEvents(entries, { query: "ldo.c:120" }).map((entry) => entry.step)).toEqual([4]);
    const groups = groupEventsByKind(entries, { kind: "call" });
    expect(groups.map((group) => [group.kind, group.entries.length])).toEqual([["call.CALL_PUSH", 1], ["call.CALL_POP", 1]]);
    expect(eventRowKey(entries[0])).not.toBe(eventRowKey(entries[1]));
  });

  it("keeps a stable canonical option taxonomy on empty and compile-only windows", () => {
    const empty = eventKindOptions([]);
    const absent = eventKindOptions(undefined);
    expect(empty).toEqual([...CANONICAL_EVENT_KINDS]);
    expect(absent).toEqual(empty);
    expect(empty).toContain("vm.fetch");
    expect(empty).toContain("call.push-frame");
    expect(empty).toContain("call.pop-frame");
    expect(empty).toContain("call.tail-call");
    expect(empty).toContain("coroutine.resume");
    expect(empty).toContain("coroutine.yield");
    expect(empty).toContain("error.throw");
    expect(empty).toContain("upvalue.open");
    expect(empty).toContain("upvalue.close");
    expect(empty).toContain("metamethod.index-call");
    expect(empty).toContain("metamethod.binary-fallback");
    expect(empty).toContain("alloc.alloc");
    expect(empty).toContain("alloc.free");
    expect(empty).toContain("alloc.realloc");
    expect(empty).toContain("table.brent-displace");
    expect(empty).toContain("table.rehash");
    expect(empty).toContain("compiler.token");
    expect(empty).toContain("gc.weak-clear-key");
    expect(empty).toContain("gc.weak-clear-value");
    expect(empty).toContain("gc.forward-barrier");
    expect(empty).toContain("gc.state-transition");
    expect(empty).toContain("gc.finalizer");
    expect(empty).toContain("gc.sweep-free");
    expect(empty).toContain("free");
    expect(empty).toContain("resize");
    expect(empty).toContain("collision");
    expect(empty).toContain("metamethod");
    expect(empty).toContain("weak-clear");
    expect(empty).toContain("call");
    expect([...empty].sort()).toEqual(empty);
    expect(eventKindOptionLabel("alloc.alloc")).toBe("alloc.alloc");
    expect(CANONICAL_EVENT_KINDS.indexOf("alloc.alloc")).toBeLessThan(CANONICAL_EVENT_KINDS.indexOf("call.push-frame"));
    expect(CANONICAL_EVENT_KINDS.indexOf("call.push-frame")).toBeLessThan(CANONICAL_EVENT_KINDS.indexOf("compiler.token"));
    expect(CANONICAL_EVENT_KINDS.indexOf("compiler.token")).toBeLessThan(CANONICAL_EVENT_KINDS.indexOf("table.rehash"));
    expect(CANONICAL_EVENT_KINDS.indexOf("table.rehash")).toBeLessThan(CANONICAL_EVENT_KINDS.indexOf("vm.fetch"));

    const compileOnly: LuaHistoryEntry[] = [
      { step: 0, trace: trace({ hook: 1, category: "compiler", name: "token", file: "llex.c", line: 10 }) },
    ];
    const compileOptions = eventKindOptions(compileOnly);
    expect(compileOptions).toEqual([...CANONICAL_EVENT_KINDS]);
    expect(compileOptions).toContain("compiler.token");

    const unknown: LuaHistoryEntry[] = [
      { step: 1, trace: trace({ hook: 1, category: "custom", name: "zeta" }) },
      { step: 2, trace: trace({ hook: 2, category: "custom", name: "alpha" }) },
    ];
    expect(eventKindOptions(unknown).slice(CANONICAL_EVENT_KINDS.length)).toEqual(["custom.alpha", "custom.zeta"]);
  });

  it("filters event kinds through worker aliases and exact canonical labels without false matches", () => {
    const aliasEntries: LuaHistoryEntry[] = [
      { step: 1, trace: trace({ hook: 1, category: "call", name: "push-frame" }) },
      { step: 2, trace: trace({ hook: 2, category: "call", name: "pop-frame" }) },
      { step: 3, trace: trace({ hook: 3, category: "call", name: "tail-call" }) },
      { step: 4, trace: trace({ hook: 4, category: "coroutine", name: "resume" }) },
      { step: 5, trace: trace({ hook: 5, category: "coroutine", name: "yield" }) },
      { step: 6, trace: trace({ hook: 6, category: "error", name: "throw" }) },
      { step: 7, trace: trace({ hook: 7, category: "upvalue", name: "open" }) },
      { step: 8, trace: trace({ hook: 8, category: "upvalue", name: "close" }) },
      { step: 9, trace: trace({ hook: 9, category: "metamethod", name: "binary-fallback" }) },
      { step: 10, trace: trace({ hook: 10, category: "metamethod", name: "index-call" }) },
      { step: 11, trace: trace({ hook: 11, category: "alloc", name: "alloc" }) },
      { step: 12, trace: trace({ hook: 12, category: "alloc", name: "free" }) },
      { step: 13, trace: trace({ hook: 13, category: "alloc", name: "realloc" }) },
      { step: 14, trace: trace({ hook: 14, category: "table", name: "brent-displace" }) },
      { step: 15, trace: trace({ hook: 15, category: "table", name: "rehash", rehash: { oldArray: 0, oldHash: 4, newArray: 2, newHash: 8, deleted: 0 } }) },
      { step: 16, trace: trace({ hook: 16, category: "gc", name: "weak-clear-value" }) },
      { step: 17, trace: trace({ hook: 17, category: "gc", name: "forward-barrier" }) },
      { step: 18, trace: trace({ hook: 18, category: "gc", name: "state-transition" }) },
      { step: 19, trace: trace({ hook: 19, category: "gc", name: "sweep-free" }) },
      { step: 20, trace: trace({ hook: 20, category: "gc", name: "mark-object" }) },
      { step: 21, trace: trace({ hook: 21, category: "vm", name: "fetch" }) },
      { step: 22, trace: trace({ hook: 22, category: "custom", name: "trace" }) },
    ];
    const steps = (kind: string) => filterEvents(aliasEntries, { kind }).map((entry) => entry.step);
    expect(steps("call")).toEqual([1, 2, 3]);
    expect(steps("return")).toEqual([2]);
    expect(steps("tail-call")).toEqual([3]);
    expect(steps("tailcall")).toEqual([3]);
    expect(steps("coroutine")).toEqual([4, 5]);
    expect(steps("resume")).toEqual([4]);
    expect(steps("yield")).toEqual([5]);
    expect(steps("error")).toEqual([6]);
    expect(steps("upvalue")).toEqual([7, 8]);
    expect(steps("metamethod")).toEqual([9, 10]);
    expect(steps("allocation")).toEqual([11, 13]);
    expect(steps("alloc")).toEqual([11, 12, 13]);
    expect(steps("free")).toEqual([12, 19]);
    expect(steps("table")).toEqual([14, 15]);
    expect(steps("resize")).toEqual([15]);
    expect(steps("rehash")).toEqual([15]);
    expect(steps("collision")).toEqual([14]);
    expect(steps("brent")).toEqual([14]);
    expect(steps("weak-clear")).toEqual([16]);
    expect(steps("weak")).toEqual([16]);
    expect(steps("gc")).toEqual([16, 17, 18, 19, 20]);
    expect(steps("call.pop-frame")).toEqual([2]);
    expect(steps("call.tail-call")).toEqual([3]);
    expect(steps("gc.weak-clear-value")).toEqual([16]);
    expect(steps("metamethod.binary-fallback")).toEqual([9]);
    expect(steps("vm.fetch")).toEqual([21]);
    expect(steps("custom.trace")).toEqual([22]);
    expect(steps("VM.FETCH")).toEqual([21]);
    expect(steps("codon")).toEqual([]);
    expect(eventKindMatches(trace({ category: "gc", name: "weak-clear-key" }), "weak-clear")).toBe(true);
    expect(eventKindMatches(trace({ category: "gc", name: "sweep-free" }), "weak-clear")).toBe(false);
  });

  it("reports unavailable, gap, partial and range notices explicitly", () => {
    const notices = describeAvailability({
      unavailable: "no history yet",
      gap: "steps 4–9 were evicted",
      partial: true,
      earliestStep: 10,
      latestStep: 20,
      total: 7,
    }, "changes");
    expect(notices.map((notice) => notice.tone)).toEqual(["unavailable", "gap", "partial", "info"]);
    expect(notices[0].text).toContain("no history yet");
    expect(notices[1].text).toContain("steps 4–9 were evicted");
    expect(notices[3].text).toContain("steps 10–20");
    expect(describeAvailability({ unavailable: true }, "events")[0].text).toContain("events is unavailable");
    expect(describeAvailability(null)).toEqual([]);
  });
});
