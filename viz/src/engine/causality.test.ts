import { describe, expect, it } from "vitest";
import type {
  LuaChange,
  LuaObjectInspection,
  LuaProto,
  LuaSnapshot,
  LuaTransition,
} from "../worker/protocol";
import {
  deriveBindingCausality,
  deriveCausality,
  deriveFieldProvenance,
  deriveRecentWriteHistory,
} from "./causality";

function proto(overrides: Partial<LuaProto> = {}): LuaProto {
  return {
    name: "main",
    address: 500,
    depth: 0,
    maxStack: 4,
    numParams: 0,
    isVararg: false,
    instructions: [],
    constants: [],
    upvalues: [],
    locals: [
      { name: "x", startPc: 0, endPc: 10 },
      { name: "t", startPc: 0, endPc: 10 },
    ],
    ...overrides,
  };
}

function snapshot(overrides: Partial<LuaSnapshot> = {}): LuaSnapshot {
  return {
    step: 4,
    status: 1,
    result: { count: 0, startSlot: 0 },
    event: { valid: true, proto: 500, pc: 3, word: 0, line: 1 },
    frames: 1,
    callInfos: [{
      address: 900, funcSlot: 0, baseSlot: 1, topSlot: 3, callstatus: 0,
      isLua: true, current: true, proto: 500, pc: 3,
    }],
    stack: [
      { slot: 1, address: 101, tag: "integer", value: 12 },
      { slot: 2, address: 102, tag: "table", value: "@0x1000" },
    ],
    openUpvalues: [],
    tbc: [],
    ...overrides,
  };
}

function change(overrides: Partial<LuaChange> & Pick<LuaChange, "id" | "kind">): LuaChange {
  return { subject: "R0", label: "x", ...overrides };
}

function transition(changes: LuaChange[], overrides: Partial<LuaTransition> = {}): LuaTransition {
  return {
    id: "step-4", step: 4, fromStep: 3, toStep: 4, kind: "instruction",
    status: 1, thread: 7, frameAddress: 900, activation: null, proto: 500,
    pc: 3, word: 0, opcode: "MOVE", line: 1, operation: "completed",
    operands: [], branches: [], changes, eventHooks: [], description: "step",
    ...overrides,
  };
}

const base = () => ({ snapshot: snapshot(), proto: proto(), thread: 7 });
const value = (n: number) => ({ tag: "integer", value: n });

describe("causality", () => {
  it("resolves register and local slots within a stable frame scope", () => {
    const input = base();
    const register = deriveBindingCausality(input, { kind: "register", register: 0 });
    const local = deriveBindingCausality(input, { kind: "local", local: "x" });
    expect(register).toMatchObject({ available: true, register: 0, slot: 1, slotStatus: "captured", localName: "x" });
    expect(local).toMatchObject({ available: true, register: 0, slot: 1, currentValue: value(12) });
    expect(register?.scope?.stable).toBe(true);
    expect(register?.scope?.frameAddress).toBe(900);
  });

  it("does not attribute an activation-name selection to an arbitrary recursive frame", () => {
    const recursive = snapshot({
      callInfos: [
        {
          address: 900, funcSlot: 0, baseSlot: 1, topSlot: 3, callstatus: 0,
          isLua: true, current: false, proto: 500, pc: 3,
        },
        {
          address: 901, funcSlot: 1, baseSlot: 3, topSlot: 5, callstatus: 0,
          isLua: true, current: true, proto: 500, pc: 3,
        },
      ],
      stack: [
        { slot: 1, address: 101, tag: "integer", value: 12 },
        { slot: 2, address: 102, tag: "table", value: "@0x1000" },
        { slot: 3, address: 103, tag: "integer", value: 21 },
        { slot: 4, address: 104, tag: "integer", value: 22 },
      ],
    });
    const input = { snapshot: recursive, proto: proto(), thread: 7 };

    expect(deriveBindingCausality(input, {
      kind: "local", local: "x", activation: "main",
    })).toMatchObject({
      available: false,
      message: 'Activation "main" matches multiple active frames; select a frame address to disambiguate.',
    });
    expect(deriveBindingCausality(input, {
      kind: "local", local: "x", activation: "main", frameAddress: 901,
    })).toMatchObject({ available: true, frameAddress: 901, slot: 3, currentValue: value(21) });
    expect(deriveBindingCausality(input, {
      kind: "local", local: "x", activation: "other", frameAddress: 901,
    })).toMatchObject({ available: false, frameAddress: null });
  });

  it("correlates next-instruction register causality with the runtime activation on its frame", () => {
    const getfield = transition([
      change({ id: "getfield-r0", kind: "register", register: 0, before: value(99), after: value(100) }),
    ], {
      id: "getfield-step",
      opcode: "GETFIELD",
      activation: "act1",
      frameAddress: 900,
      proto: 500,
    });
    const result = deriveBindingCausality({
      ...base(),
      transition: getfield,
    }, {
      kind: "register",
      register: 0,
      frameAddress: 900,
      activation: "act1",
    });

    expect(result).toMatchObject({
      available: true,
      transitionStatus: "matched",
      writeStatus: "observed",
      lastWrite: { change: { id: "getfield-r0" } },
    });
  });

  it("keeps all current writes in order and identifies the last write", () => {
    const input = {
      ...base(),
      transition: transition([
        change({ id: "a", kind: "register", register: 0, before: value(1), after: value(2) }),
        change({ id: "b", kind: "binding", register: 0, local: "x", before: value(2), after: value(12) }),
      ]),
    };
    const result = deriveBindingCausality(input, { kind: "local", local: "x" });
    expect(result?.writes.map((write) => write.change.id)).toEqual(["a", "b"]);
    expect(result?.lastWrite?.change.id).toBe("b");
    expect(result?.afterMatchesCurrent).toBe(true);
  });

  it("links a prior binding write only with stable temporal scope evidence", () => {
    const prior = transition([
      change({ id: "prior-write", kind: "binding", register: 0, local: "x", before: value(4), after: value(12) }),
    ], {
      id: "step-3", step: 3, fromStep: 2, toStep: 3, activation: "main",
      frameAddress: 900, proto: 500,
    });
    const result = deriveCausality({
      ...base(),
      selection: { kind: "local", local: "x" },
      recentTransitions: [prior],
    });
    expect(result.history.entries[0]).toMatchObject({
      change: { id: "prior-write" }, step: 3, current: false,
      before: value(4), after: value(12),
    });

    const unsafe = deriveRecentWriteHistory({
      ...base(),
      selection: { kind: "local", local: "x" },
      recentTransitions: [transition([
        change({ id: "unscoped", kind: "binding", register: 0, local: "x", after: value(12) }),
      ], { activation: null, frameAddress: undefined, proto: undefined })],
    });
    expect(unsafe.entries).toEqual([]);
    expect(unsafe.identityLimited).toBe(true);
  });

  it("does not infer a write from matching current values when transition evidence is absent", () => {
    const result = deriveBindingCausality(base(), { kind: "local", local: "x" });
    expect(result?.currentValue).toEqual(value(12));
    expect(result?.lastWrite).toBeNull();
    expect(result?.writeStatus).toBe("transition-unavailable");
  });

  it("distinguishes object field mutations from bindings that point at that object", () => {
    const inspection: LuaObjectInspection = {
      objectId: "table-1", address: 0x1000, kind: "table", label: "table",
      entries: [{ key: { tag: "string", value: "k" }, value: value(9) }],
      references: [],
    };
    const input = {
      ...base(),
      inspection,
      selectedFieldKey: "k",
      transition: transition([
        change({ id: "binding", kind: "binding", register: 1, local: "t", after: { tag: "table", value: "@0x1000", objectId: "table-1" } }),
        change({ id: "field", kind: "object", subject: "0x1000", objectId: "table-1", field: "k", before: value(8), after: value(9) }),
      ]),
    };
    const field = deriveFieldProvenance(input);
    expect(field?.mutations.map((item) => item.change.id)).toEqual(["field"]);
    expect(field?.bindings.map((item) => item.change.id)).toEqual(["binding"]);
    expect(field?.status).toBe("mutated");
    expect(field?.lastMutation?.change.id).toBe("field");
    expect(field?.before).toEqual(value(8));
    expect(field?.after).toEqual(value(9));
  });

  it("reports unavailable and partial observations without throwing", () => {
    expect(deriveBindingCausality({}, { kind: "register", register: 0 }))
      .toMatchObject({ available: false, slotStatus: "unavailable", writeStatus: "unavailable" });
    const partial = deriveBindingCausality({
      ...base(),
      transition: transition([], { operation: "in-progress" }),
    }, { kind: "register", register: 0 });
    expect(partial).toMatchObject({ partial: true, writeStatus: "in-progress" });
    expect(deriveCausality({ selectedRegister: 0 }).binding?.available).toBe(false);
  });

  it("bounds history newest-first and reports truncation", () => {
    const transitions = [1, 2, 3].map((step) => transition([
      change({ id: `w${step}`, kind: "object", subject: "0x1000", objectId: "table-1", after: value(step) }),
    ], { id: `t${step}`, step, fromStep: step - 1, toStep: step, activation: "main" }));
    const history = deriveRecentWriteHistory({
      ...base(), selection: { kind: "object", objectId: "table-1" }, recentTransitions: transitions, historyLimit: 2,
    });
    expect(history.entries.map((entry) => entry.step)).toEqual([3, 2]);
    expect(history).toMatchObject({ scope: "object", totalMatched: 3, truncated: true, limit: 2 });
  });

  it("does not mutate caller-owned inputs", () => {
    const input = {
      ...base(),
      transition: transition([change({ id: "w", kind: "register", register: 0, after: value(12) })]),
    };
    const before = structuredClone(input);
    deriveCausality(input);
    expect(input).toEqual(before);
  });
});
