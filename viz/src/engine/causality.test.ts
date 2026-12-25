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
