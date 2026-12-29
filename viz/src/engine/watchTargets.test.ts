import { describe, expect, it } from "vitest";
import type { LuaBlock, LuaObjectInspection, LuaProto, LuaSnapshot, LuaWatch } from "../worker/protocol";
import {
  OBJECT_FIELD_WATCH_LIMITATIONS,
  deriveFieldWatchFromEntry,
  deriveFieldWatchTarget,
  deriveLocalWatchTarget,
  deriveObjectWatchTarget,
  deriveRegisterWatchTarget,
  deriveUpvalueWatchTarget,
  deriveWatchTarget,
  machineWatchId,
  persistWatchIntent,
  resolveMachineWatch,
  toMachineWatch,
  watchTargetOrNull,
} from "./watchTargets";
import { createEmptyWorkspace, validateWorkspace } from "../workbench/workspaceData";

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
    upvalues: [
      { name: "u", instack: 1, index: 0, kind: 0 },
      { name: "closed", instack: 0, index: 0, kind: 0 },
    ],
    locals: [
      { name: "a", startPc: 0, endPc: 10 },
      { name: "t", startPc: 0, endPc: 10 },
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
      { slot: 1, address: 100, tag: "integer", value: 42 },
      { slot: 2, address: 101, tag: "table", value: "@0x00001000" },
      { slot: 3, address: 102, tag: "integer", value: 7 },
    ],
    openUpvalues: [],
    tbc: [],
    ...overrides,
  };
}

function inspection(overrides: Partial<LuaObjectInspection> = {}): LuaObjectInspection {
  return {
    objectId: "table:1",
    address: 0x1000,
    kind: "table",
    label: "Table #1",
    entries: [
      { key: { tag: "string", value: "x" }, value: { tag: "integer", value: 42 } },
      { key: { tag: "integer", value: 7 }, value: { tag: "string", value: "seven" } },
      { key: { tag: "string", value: "sub" }, value: { tag: "table", value: "@0x00002000", objectId: "table:2", objectAddress: 0x2000 } },
    ],
    references: [],
    ...overrides,
  };
}

const blocks: LuaBlock[] = [
  { address: 0x1000, size: 64, tag: 5, born: 1, freed: 0 },
  { address: 0x2000, size: 64, tag: 5, born: 1, freed: 9 },
];

describe("watch target derivation", () => {
  it("derives a register target in the current frame with typed scope, activation, proto and local", () => {
    const result = deriveRegisterWatchTarget({ snapshot: snapshot(), proto: proto(), thread: 1 }, { register: 0 });
    expect(result).toEqual({
      ok: true,
      watch: {
        kind: "register",
        thread: 1,
        frameAddress: 900,
        activation: "main chunk",
        proto: 500,
        register: 0,
        local: "a",
      },
    });
    expect(deriveRegisterWatchTarget({ snapshot: snapshot(), proto: proto() }, { register: 2 })).toMatchObject({
      ok: true,
      watch: { kind: "register", register: 2 },
    });
    const noLocal = deriveRegisterWatchTarget(
      { snapshot: snapshot(), proto: proto({ locals: [{ name: "a", startPc: 0, endPc: 10 }] }) },
      { register: 2 },
    );
    expect(noLocal.ok).toBe(true);
    if (noLocal.ok) expect(noLocal.watch.local).toBeUndefined();
  });

  it("derives named local and upvalue targets only when active in the observed frame", () => {
    const ctx = { snapshot: snapshot(), proto: proto(), thread: 1 };
    expect(deriveLocalWatchTarget(ctx, { local: "t" })).toEqual({
      ok: true,
      watch: {
        kind: "local",
        thread: 1,
        frameAddress: 900,
        activation: "main chunk",
        proto: 500,
        local: "t",
      },
    });
    const inactive = deriveLocalWatchTarget(ctx, { local: "gone" });
    expect(inactive.ok).toBe(false);
    if (!inactive.ok) expect(inactive.reason).toBe("local-inactive");

    const localOutOfWindow = deriveLocalWatchTarget(
      { snapshot: snapshot({ stack: [{ slot: 1, address: 100, tag: "integer", value: 42 }] }), proto: proto() },
      { local: "t" },
    );
    expect(localOutOfWindow.ok).toBe(false);
    if (!localOutOfWindow.ok) expect(localOutOfWindow.reason).toBe("local-inactive");

    expect(deriveUpvalueWatchTarget(ctx, { local: "u" })).toEqual({
      ok: true,
      watch: {
        kind: "upvalue",
        thread: 1,
        frameAddress: 900,
        activation: "main chunk",
        proto: 500,
        local: "u",
      },
    });
    const missing = deriveUpvalueWatchTarget(ctx, { local: "nope" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.reason).toBe("upvalue-unavailable");
  });

  it("rejects unavailable snapshots, inactive frames, unobserved registers and wrong threads", () => {
    const ctx = { snapshot: snapshot(), proto: proto(), thread: 1 };
    expect(deriveRegisterWatchTarget({}, { register: 0 })).toMatchObject({ ok: false, reason: "snapshot-unavailable" });
    expect(deriveRegisterWatchTarget(ctx, { register: 0, frameAddress: 999 })).toMatchObject({ ok: false, reason: "frame-inactive" });
    expect(deriveRegisterWatchTarget(ctx, { register: 0, activation: "callee" })).toMatchObject({ ok: false, reason: "frame-inactive" });
    expect(deriveRegisterWatchTarget(ctx, { register: 0, thread: 2 })).toMatchObject({ ok: false, reason: "thread-mismatch" });
    expect(deriveRegisterWatchTarget(ctx, { register: 9 })).toMatchObject({ ok: false, reason: "register-unavailable" });
    expect(deriveRegisterWatchTarget({ snapshot: snapshot(), thread: 1 }, { register: 0 }))
      .toMatchObject({ ok: false, reason: "proto-unavailable" });
    expect(deriveLocalWatchTarget({
      snapshot: snapshot({ callInfos: [] }),
      proto: proto(),
    }, { local: "a" })).toMatchObject({ ok: false, reason: "frame-inactive" });
    expect(deriveWatchTarget(ctx, { kind: "register", register: 0 }).ok).toBe(true);
    expect(watchTargetOrNull(deriveWatchTarget(ctx, { kind: "local", local: "missing" }))).toBeNull();
  });

  it("derives selected object and observed field targets and rejects stale or freed objects", () => {
    const object = deriveObjectWatchTarget({ inspection: inspection() });
    expect(object).toEqual({
      ok: true,
      watch: { kind: "field", objectId: "table:1", objectAddress: 0x1000 },
    });
    expect(deriveObjectWatchTarget({ selectedObject: { objectId: "table:9", address: 0x9000 } })).toEqual({
      ok: true,
      watch: { kind: "field", objectId: "table:9", objectAddress: 0x9000 },
    });
    expect(deriveObjectWatchTarget({})).toMatchObject({ ok: false, reason: "object-unavailable" });
    expect(deriveObjectWatchTarget({
      inspection: inspection(),
      selectedObject: { objectId: "table:other" },
    })).toMatchObject({ ok: false, reason: "inspection-mismatch" });
    expect(deriveObjectWatchTarget({
      inspection: inspection(),
      selectedObject: { objectId: "table:1", address: 0x2000 },
    })).toMatchObject({ ok: false, reason: "inspection-mismatch" });
    expect(deriveObjectWatchTarget({
      inspection: inspection(),
      selectedObject: { objectId: "table:other", address: 0x1000 },
    })).toMatchObject({ ok: false, reason: "inspection-mismatch" });
    expect(deriveObjectWatchTarget({
      inspection: inspection({ objectId: undefined }),
      selectedObject: { objectId: "table:1", address: 0x1000 },
    })).toMatchObject({ ok: true });
    expect(deriveObjectWatchTarget({ inspection: inspection({ gc: { freedStep: 12 } }) }))
      .toMatchObject({ ok: false, reason: "object-freed" });
    expect(deriveObjectWatchTarget({ selectedObject: { address: 0x2000 }, blocks }))
      .toMatchObject({ ok: false, reason: "object-freed" });

    expect(deriveFieldWatchTarget({ inspection: inspection() }, "x")).toEqual({
      ok: true,
      watch: { kind: "field", objectId: "table:1", objectAddress: 0x1000, key: "x" },
    });
    expect(deriveFieldWatchTarget({ inspection: inspection() }, 7)).toMatchObject({
      ok: true,
      watch: { key: 7 },
    });
    expect(deriveFieldWatchTarget({ inspection: inspection() }, "1")).toMatchObject({
      ok: false,
      reason: "field-key-unavailable",
    });
    expect(deriveFieldWatchFromEntry({ inspection: inspection() }, 2)).toEqual({
      ok: true,
      watch: { kind: "field", objectId: "table:1", objectAddress: 0x1000, key: "sub" },
    });
    expect(deriveFieldWatchFromEntry({ inspection: inspection() }, 9)).toMatchObject({
      ok: false,
      reason: "field-key-unavailable",
    });
    expect(deriveFieldWatchTarget({ selectedObject: { address: 0x1000 } }, "x")).toMatchObject({
      ok: true,
      watch: { objectAddress: 0x1000, key: "x" },
    });
    expect(deriveFieldWatchTarget({ inspection: inspection({ entries: undefined }) }, "x"))
      .toMatchObject({ ok: false, reason: "field-key-unavailable" });
    expect(deriveFieldWatchTarget({
      inspection: inspection({ entries: [{ key: { tag: "boolean", value: true }, value: { tag: "nil", value: "nil" } }] }),
    }, true as unknown as string)).toMatchObject({ ok: false, reason: "unsupported-key" });
  });
});

describe("persisted MachineWatch intent", () => {
  it("maps local, upvalue and named register watches to stable intent without runtime addresses", () => {
    const ctx = { snapshot: snapshot(), proto: proto(), thread: 1 };
    const local = watchTargetOrNull(deriveLocalWatchTarget(ctx, { local: "t" }))!;
    const localIntent = persistWatchIntent(local, { proto: proto(), protos: [proto()], label: "table t" });
    expect(localIntent.ok).toBe(true);
    if (localIntent.ok) {
      expect(localIntent.watch).toEqual({
        id: localIntent.watch.id,
        kind: "local",
        label: "table t",
        proto: "main chunk",
        local: "t",
      });
      expect(JSON.stringify(localIntent.watch)).not.toMatch(/900|500|0x|frameAddress|objectAddress|objectId/);
      expect(localIntent.watch.id).toBe(machineWatchId({ kind: "local", proto: "main chunk", local: "t", label: "table t" }));
    }

    const upvalue = watchTargetOrNull(deriveUpvalueWatchTarget(ctx, { local: "u" }))!;
    const upIntent = persistWatchIntent(upvalue, { proto: proto() });
    expect(upIntent.ok).toBe(true);
    if (upIntent.ok) expect(upIntent.watch).toMatchObject({ kind: "upvalue", upvalue: "u", proto: "main chunk" });
    expect(JSON.stringify(upIntent)).not.toMatch(/900|500/);

    const register = watchTargetOrNull(deriveRegisterWatchTarget(ctx, { register: 0 }))!;
    const regIntent = persistWatchIntent(register, { proto: proto() });
    expect(regIntent.ok).toBe(true);
    if (regIntent.ok) expect(regIntent.watch).toMatchObject({ kind: "local", local: "a", proto: "main chunk" });

    const unnamed = watchTargetOrNull(deriveRegisterWatchTarget(
      { snapshot: snapshot(), proto: proto({ locals: [{ name: "a", startPc: 0, endPc: 10 }] }) },
      { register: 2 },
    ))!;
    expect(persistWatchIntent(unnamed, { proto: proto() })).toMatchObject({ ok: false, reason: "register-unnamed" });

    const derived = toMachineWatch(register, { proto: proto({ name: "main chunk" }) });
    expect(derived).not.toBeNull();
    expect(derived).not.toHaveProperty("frameAddress");
  });

  it("maps field/object watches only when the runtime object resolves to a stable root", () => {
    const ctx = {
      snapshot: snapshot(),
      proto: proto(),
      inspection: inspection(),
      thread: 1,
    };
    const field = watchTargetOrNull(deriveFieldWatchTarget(ctx, "x"))!;
    const intent = persistWatchIntent(field, ctx);
    expect(intent.ok).toBe(true);
    if (intent.ok) {
      expect(intent.watch).toMatchObject({
        kind: "field",
        proto: "main chunk",
        local: "t",
        key: "x",
      });
      expect(intent.watch).not.toHaveProperty("objectId");
      expect(intent.watch).not.toHaveProperty("objectAddress");
      expect(intent.limitations.length).toBeGreaterThan(0);
    }

    const object = watchTargetOrNull(deriveObjectWatchTarget(ctx))!;
    const objectIntent = persistWatchIntent(object, ctx);
    expect(objectIntent.ok).toBe(true);
    if (objectIntent.ok) expect(objectIntent.watch).toMatchObject({ kind: "object", local: "t" });

    const explicitPath = persistWatchIntent(field, {
      snapshot: snapshot(),
      proto: proto(),
      inspection: inspection(),
      root: { path: ["t"] },
    });
    expect(explicitPath.ok).toBe(true);
    if (explicitPath.ok) expect(explicitPath.watch).toMatchObject({ kind: "field", path: ["t"], key: "x" });

    const unresolved = persistWatchIntent({ kind: "field", objectAddress: 0x9999, key: "x" }, {
      snapshot: snapshot({ stack: [] }),
      proto: proto(),
      inspection: inspection({ address: 0x9999, objectId: "table:9" }),
    });
    expect(unresolved.ok).toBe(false);
    if (!unresolved.ok) {
      expect(unresolved.reason).toBe("object-unresolved");
      expect(unresolved.message).toMatch(/runtime-only|cannot be replayed/i);
      expect(unresolved.limitations).toEqual(expect.arrayContaining([OBJECT_FIELD_WATCH_LIMITATIONS[1]]));
    }
    expect(toMachineWatch(field, { ...ctx, id: "x".repeat(201) })).toBeNull();
  });

  it("does not resolve a watch to a different object through a matching address", () => {
    const context = {
      snapshot: snapshot(),
      proto: proto(),
      inspection: inspection({ objectId: "table:replacement" }),
    };
    const staleId = persistWatchIntent({
      kind: "field",
      objectId: "table:1",
      objectAddress: 0x1000,
      key: "x",
    }, context);
    expect(staleId).toMatchObject({ ok: false, reason: "object-unresolved" });

    const addressOnly = persistWatchIntent({
      kind: "field",
      objectAddress: 0x1000,
      key: "x",
    }, context);
    expect(addressOnly).toMatchObject({ ok: true });
  });

  it("produces MachineWatch intent accepted by workspace validation", () => {
    const ctx = { snapshot: snapshot(), proto: proto(), inspection: inspection(), thread: 1 };
    const watches = [
      watchTargetOrNull(deriveLocalWatchTarget(ctx, { local: "t" }))!,
      watchTargetOrNull(deriveUpvalueWatchTarget(ctx, { local: "u" }))!,
      watchTargetOrNull(deriveFieldWatchTarget(ctx, "x"))!,
      watchTargetOrNull(deriveObjectWatchTarget(ctx))!,
    ].map((watch) => toMachineWatch(watch, ctx)).filter((watch): watch is NonNullable<typeof watch> => Boolean(watch));
    expect(watches).toHaveLength(4);
    const workspace = createEmptyWorkspace();
    workspace.machineWatches = watches;
    expect(validateWorkspace(workspace)).toBe(true);
  });

  it("resolves persisted intent back to a runtime watch with the current snapshot, proto and frame", () => {
    const ctx = { snapshot: snapshot(), proto: proto(), inspection: inspection(), thread: 1 };
    const field = watchTargetOrNull(deriveFieldWatchTarget(ctx, "x"))!;
    const intent = toMachineWatch(field, ctx)!;

    const resolvedField = resolveMachineWatch(intent, { ...ctx, thread: 1 });
    expect(resolvedField).toEqual({
      ok: true,
      watch: {
        kind: "field",
        objectId: "table:1",
        objectAddress: 0x1000,
        key: "x",
        label: undefined,
      },
    });
    if (resolvedField.ok) expect(resolvedField.watch).not.toHaveProperty("label");

    const localIntent = toMachineWatch(watchTargetOrNull(deriveLocalWatchTarget(ctx, { local: "t" }))!, ctx)!;
    const resolvedLocal = resolveMachineWatch(localIntent, { ...ctx, thread: 1 });
    expect(resolvedLocal).toMatchObject({
      ok: true,
      watch: {
        kind: "local",
        thread: 1,
        frameAddress: 900,
        activation: "main chunk",
        proto: 500,
        local: "t",
      },
    });

    const upvalueIntent = toMachineWatch(watchTargetOrNull(deriveUpvalueWatchTarget(ctx, { local: "u" }))!, ctx)!;
    expect(resolveMachineWatch(upvalueIntent, ctx)).toMatchObject({
      ok: true,
      watch: { kind: "upvalue", local: "u", frameAddress: 900, proto: 500 },
    });

    const objectIntent = toMachineWatch(watchTargetOrNull(deriveObjectWatchTarget(ctx))!, ctx)!;
    const resolvedObject = resolveMachineWatch(objectIntent, ctx);
    expect(resolvedObject).toMatchObject({
      ok: true,
      watch: { kind: "field", objectId: "table:1", objectAddress: 0x1000 },
    });
    if (resolvedObject.ok) expect(resolvedObject.watch.key).toBeUndefined();

    const inactiveProto = resolveMachineWatch({ ...localIntent, proto: "callee" }, ctx);
    expect(inactiveProto).toMatchObject({ ok: false, reason: "proto-inactive" });

    const inactiveLocal = resolveMachineWatch(
      { id: "w", kind: "local", local: "gone" },
      ctx,
    );
    expect(inactiveLocal).toMatchObject({ ok: false, reason: "local-inactive" });

    const inactiveFrame = resolveMachineWatch(localIntent, {
      ...ctx,
      snapshot: snapshot({ callInfos: [] }),
    });
    expect(inactiveFrame).toMatchObject({ ok: false, reason: "frame-inactive" });

    const freedField = resolveMachineWatch(intent, {
      ...ctx,
      blocks: [{ address: 0x1000, size: 64, tag: 5, born: 1, freed: 9 }],
    });
    expect(freedField).toMatchObject({ ok: false, reason: "object-freed" });
  });

  it("resolves nested paths only with a matching inspection and reports clear limitations otherwise", () => {
    const ctx = { snapshot: snapshot(), proto: proto(), inspection: inspection() };
    const nested: LuaWatch = { kind: "field", objectAddress: 0x1000, key: "x" };
    const nestedIntent = persistWatchIntent(nested, { ...ctx, root: { local: "t", path: ["sub"] } });
    expect(nestedIntent.ok).toBe(true);
    if (!nestedIntent.ok) return;
    expect(nestedIntent.watch).toMatchObject({ kind: "field", local: "t", path: ["sub"], key: "x" });

    const resolved = resolveMachineWatch(nestedIntent.watch, {
      ...ctx,
      blocks: [{ address: 0x1000, size: 64, tag: 5, born: 1, freed: 0 }, { address: 0x2000, size: 64, tag: 5, born: 1, freed: 0 }],
    });
    expect(resolved).toMatchObject({
      ok: true,
      watch: { kind: "field", objectAddress: 0x2000, key: "x" },
    });

    const noInspection = resolveMachineWatch(nestedIntent.watch, {
      snapshot: snapshot(),
      proto: proto(),
    });
    expect(noInspection).toMatchObject({ ok: false, reason: "path-unresolved" });

    const missingSegment = resolveMachineWatch(
      { id: "w", kind: "field", local: "t", path: ["missing"], key: "x" },
      ctx,
    );
    expect(missingSegment).toMatchObject({ ok: false, reason: "path-unresolved" });

    const upvalueRoot = resolveMachineWatch(
      { id: "w", kind: "field", upvalue: "u", key: "x" },
      ctx,
    );
    expect(upvalueRoot).toMatchObject({ ok: false, reason: "path-unresolved" });
    if (!upvalueRoot.ok) expect(upvalueRoot.message).toMatch(/upvalue roots is unavailable/i);
  });
});
