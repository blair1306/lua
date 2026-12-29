import type {
  LuaBlock,
  LuaCallInfo,
  LuaObjectInspection,
  LuaObservedValue,
  LuaProto,
  LuaSnapshot,
  LuaWatch,
} from "../worker/protocol";
import type { MachineWatch, MachineWatchKey } from "../workbench/workspaceData";

/**
 * Pure helpers that turn observed runtime state into typed LuaWatch targets,
 * convert those targets into stable persisted MachineWatch intent, and resolve
 * saved intent back to a runtime watch at replay.
 *
 * Stable intent never stores runtime addresses or object identity. Object and
 * table-field watches can only be persisted when their runtime object resolves
 * to a stable root (a named local, or an explicitly supplied path/upvalue).
 * Otherwise persistence fails with a limitation explaining that the watch is
 * runtime-only and must be re-pinned from a stable binding.
 */

export const OBJECT_FIELD_WATCH_LIMITATIONS = Object.freeze([
  "Runtime object ids and addresses are not persisted or exported.",
  "A field/object watch over an object that cannot be reached from a named local, upvalue, or stable path is runtime-only and cannot be replayed from saved intent.",
  "Replay resolves the saved root against the current snapshot, prototype, and active frame; if that root is absent, inactive, or freed the watch is rejected.",
  "Nested paths beyond a single stable root are only resolved when the supplied object inspection can walk each segment.",
]);

export type WatchTargetFailureReason =
  | "snapshot-unavailable"
  | "frame-inactive"
  | "thread-mismatch"
  | "proto-unavailable"
  | "register-unavailable"
  | "local-inactive"
  | "upvalue-unavailable"
  | "object-unavailable"
  | "object-freed"
  | "inspection-mismatch"
  | "field-key-unavailable"
  | "unsupported-key"
  | "path-unresolved"
  | "proto-inactive"
  | "invalid-intent";

export type WatchTargetResult =
  | { ok: true; watch: LuaWatch }
  | { ok: false; reason: WatchTargetFailureReason; message: string };

export type WatchTargetContext = {
  snapshot?: LuaSnapshot | null;
  /** Proto for the active frame, or a proto list in `protos`. */
  proto?: LuaProto | null;
  protos?: LuaProto[] | null;
  inspection?: LuaObjectInspection | null;
  selectedObject?: { objectId?: string; address?: number } | null;
  blocks?: LuaBlock[] | null;
  /** Thread id for the current snapshot, when the adapter exposes one. */
  thread?: number | null;
  label?: string;
  /** Optional stable root hint used when persisting object/field watches. */
  root?: StableWatchRoot | null;
};

export type WatchTargetRequest =
  | { kind: "register"; register: number; frameAddress?: number; activation?: string; thread?: number }
  | { kind: "local"; local: string; frameAddress?: number; activation?: string; thread?: number }
  | { kind: "upvalue"; local: string; frameAddress?: number; activation?: string; thread?: number }
  | { kind: "object" }
  | { kind: "field"; key: string | number };

export type StableWatchRoot = {
  local?: string;
  upvalue?: string;
  path?: MachineWatchKey[];
};

export type MachineWatchPersistenceFailure =
  | "register-unnamed"
  | "local-unresolved"
  | "upvalue-unresolved"
  | "object-unresolved"
  | "invalid-field-key"
  | "invalid-id";

export type MachineWatchPersistenceResult =
  | { ok: true; watch: MachineWatch; limitations: string[] }
  | { ok: false; reason: MachineWatchPersistenceFailure; message: string; limitations: string[] };

export type MachineWatchPersistContext = WatchTargetContext & {
  id?: string;
};

const COLLECTABLE_TAGS = new Set([
  "table", "function", "thread", "userdata", "lightuserdata", "closure", "lclosure", "cclosure",
  "proto", "upvalue", "upval",
]);

function normalizedTag(tag: string): string {
  return (tag || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isCollectable(tag: string): boolean {
  return COLLECTABLE_TAGS.has(normalizedTag(tag));
}

function addressFromRaw(tag: string, raw: string | number | boolean): number | undefined {
  if (!isCollectable(tag) || typeof raw !== "string") return undefined;
  const match = raw.match(/@?0x([0-9a-f]+)/i);
  if (!match) return undefined;
  const parsed = Number.parseInt(match[1], 16);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function failure(reason: WatchTargetFailureReason, message: string): WatchTargetResult {
  return { ok: false, reason, message };
}

function success(watch: LuaWatch): WatchTargetResult {
  return { ok: true, watch };
}

function collectProtos(list: LuaProto[] | null | undefined, out: LuaProto[] = []): LuaProto[] {
  for (const item of list ?? []) {
    if (!item) continue;
    out.push(item);
    if (Array.isArray(item.children)) collectProtos(item.children, out);
  }
  return out;
}

function allProtos(context: WatchTargetContext): LuaProto[] {
  const out: LuaProto[] = [];
  collectProtos(context.protos, out);
  if (context.proto) {
    const seen = new Set(out.map((item) => item.address));
    if (!seen.has(context.proto.address)) out.unshift(context.proto);
  }
  return out;
}

function findProto(context: WatchTargetContext, address: number): LuaProto | undefined {
  if (context.proto && context.proto.address === address) return context.proto;
  return allProtos(context).find((item) => item.address === address);
}

function protoPath(
  list: LuaProto[] | null | undefined,
  address: number,
  trail: string[] = [],
): string[] | undefined {
  for (const item of list ?? []) {
    if (!item) continue;
    const label = item.name?.trim() || `proto-${item.depth}`;
    const next = [...trail, label];
    if (item.address === address) return next;
    if (Array.isArray(item.children)) {
      const found = protoPath(item.children, address, next);
      if (found) return found;
    }
  }
  return undefined;
}

function stableProtoLabel(proto: LuaProto, context: WatchTargetContext): string {
  const path = protoPath(context.protos, proto.address)
    ?? protoPath(context.proto ? [context.proto] : [], proto.address);
  if (path && path.length) return path.join(" / ");
  return proto.name?.trim() || `proto-${proto.depth}`;
}

function protoLabelForAddress(context: WatchTargetContext, address: number): string | undefined {
  const proto = findProto(context, address);
  return proto ? stableProtoLabel(proto, context) : undefined;
}

function threadFor(requestThread: number | undefined, context: WatchTargetContext):
  { ok: true; thread?: number } | { ok: false; message: string } {
  if (requestThread !== undefined && context.thread !== undefined && context.thread !== null && requestThread !== context.thread) {
    return { ok: false, message: `Thread ${requestThread} is not the observed thread (${context.thread}).` };
  }
  const thread = requestThread ?? context.thread ?? undefined;
  if (thread === undefined || thread === null) return { ok: true };
  if (!Number.isInteger(thread) || thread < 0) return { ok: false, message: "Thread qualifier must be a non-negative integer." };
  return { ok: true, thread };
}

function currentLuaFrame(snapshot: LuaSnapshot): LuaCallInfo | undefined {
  const frames = snapshot.callInfos ?? [];
  return frames.find((frame) => frame.current && frame.isLua)
    ?? [...frames].reverse().find((frame) => frame.isLua);
}

function selectLuaFrame(
  context: WatchTargetContext,
  request: { frameAddress?: number; activation?: string },
): { ok: true; snapshot: LuaSnapshot; frame: LuaCallInfo } | { ok: false; reason: WatchTargetFailureReason; message: string } {
  const snapshot = context.snapshot;
  if (!snapshot) return { ok: false, reason: "snapshot-unavailable", message: "A live snapshot is unavailable at this position." };
  const frames = snapshot.callInfos ?? [];
  let frame: LuaCallInfo | undefined;
  if (request.frameAddress !== undefined) {
    frame = frames.find((item) => item.isLua && item.address === request.frameAddress);
    if (!frame) {
      return {
        ok: false,
        reason: "frame-inactive",
        message: `Frame 0x${Math.trunc(request.frameAddress).toString(16)} is not active at this position.`,
      };
    }
  }
  if (!frame && request.activation !== undefined) {
    frame = frames.find((item) => {
      if (!item.isLua) return false;
      const proto = findProto(context, item.proto);
      return (item.activation ?? proto?.name) === request.activation;
    });
    if (!frame) {
      return {
        ok: false,
        reason: "frame-inactive",
        message: `Activation "${request.activation}" is not active at this position.`,
      };
    }
  }
  if (!frame) frame = currentLuaFrame(snapshot);
  if (!frame) return { ok: false, reason: "frame-inactive", message: "No Lua frame is active at this position." };
  return { ok: true, snapshot, frame };
}

function activeLocals(proto: LuaProto, pc: number): LuaProto["locals"] {
  return (Array.isArray(proto.locals) ? proto.locals : [])
    .filter((local) => local.startPc <= pc && pc < local.endPc);
}

function withScope(
  context: WatchTargetContext,
  frame: LuaCallInfo,
  proto: LuaProto,
  thread: number | undefined,
): Pick<LuaWatch, "thread" | "frameAddress" | "activation" | "proto" | "label"> {
  const activation = frame.activation ?? proto.name?.trim();
  return {
    ...(thread !== undefined ? { thread } : {}),
    frameAddress: frame.address,
    ...(activation ? { activation } : {}),
    proto: proto.address,
    ...(context.label ? { label: context.label } : {}),
  };
}

function deriveLocalAtFrame(
  context: WatchTargetContext,
  snapshot: LuaSnapshot,
  frame: LuaCallInfo,
  proto: LuaProto,
  name: string,
  thread?: number,
): WatchTargetResult {
  const locals = activeLocals(proto, frame.pc);
  const index = locals.findIndex((local) => local.name === name);
  if (index < 0) {
    return failure("local-inactive", `Local ${name} is not active at PC ${frame.pc}.`);
  }
  const slotNumber = frame.baseSlot + index;
  const slot = (snapshot.stack ?? []).find((entry) => entry.slot === slotNumber);
  if (!slot) {
    return failure(
      "local-inactive",
      `Local ${name} is declared at R${index} but was not captured in the current stack window.`,
    );
  }
  return success({
    kind: "local",
    ...withScope(context, frame, proto, thread),
    local: name,
  });
}

function deriveRegisterWatch(context: WatchTargetContext, request: {
  register: number;
  frameAddress?: number;
  activation?: string;
  thread?: number;
}): WatchTargetResult {
  const thread = threadFor(request.thread, context);
  if (!thread.ok) return failure("thread-mismatch", thread.message);
  const selected = selectLuaFrame(context, request);
  if (!selected.ok) return failure(selected.reason, selected.message);
  const { snapshot, frame } = selected;
  const proto = findProto(context, frame.proto);
  if (!proto) {
    return failure("proto-unavailable", `Prototype ${frame.proto} for the active frame is unavailable.`);
  }
  if (!Number.isInteger(request.register) || request.register < 0) {
    return failure("register-unavailable", "Register must be a non-negative integer.");
  }
  if (request.register < 0 || request.register >= frame.topSlot - frame.baseSlot) {
    return failure(
      "register-unavailable",
      `Register R${request.register} is outside the active frame's stack window.`,
    );
  }
  const slotNumber = frame.baseSlot + request.register;
  const slot = (snapshot.stack ?? []).find((entry) => entry.slot === slotNumber);
  if (!slot) {
    return failure("register-unavailable", `Register R${request.register} was not captured in the current stack window.`);
  }
  const local = activeLocals(proto, frame.pc)[request.register]?.name;
  return success({
    kind: "register",
    ...withScope(context, frame, proto, thread.thread),
    register: request.register,
    ...(local ? { local } : {}),
  });
}

function deriveLocalWatch(context: WatchTargetContext, request: {
  local: string;
  frameAddress?: number;
  activation?: string;
  thread?: number;
}): WatchTargetResult {
  const thread = threadFor(request.thread, context);
  if (!thread.ok) return failure("thread-mismatch", thread.message);
  const selected = selectLuaFrame(context, request);
  if (!selected.ok) return failure(selected.reason, selected.message);
  const proto = findProto(context, selected.frame.proto);
  if (!proto) return failure("proto-unavailable", `Prototype ${selected.frame.proto} for the active frame is unavailable.`);
  const name = request.local.trim();
  if (!name) return failure("local-inactive", "A local name is required.");
  return deriveLocalAtFrame(context, selected.snapshot, selected.frame, proto, name, thread.thread);
}

function deriveUpvalueWatch(context: WatchTargetContext, request: {
  local: string;
  frameAddress?: number;
  activation?: string;
  thread?: number;
}): WatchTargetResult {
  const thread = threadFor(request.thread, context);
  if (!thread.ok) return failure("thread-mismatch", thread.message);
  const selected = selectLuaFrame(context, request);
  if (!selected.ok) return failure(selected.reason, selected.message);
  const proto = findProto(context, selected.frame.proto);
  if (!proto) return failure("proto-unavailable", `Prototype ${selected.frame.proto} for the active frame is unavailable.`);
  const name = request.local.trim();
  if (!name) return failure("upvalue-unavailable", "An upvalue name is required.");
  if (!(proto.upvalues ?? []).some((upvalue) => upvalue.name === name)) {
    return failure("upvalue-unavailable", `Upvalue ${name} is not declared by the active prototype.`);
  }
  return success({
    kind: "upvalue",
    ...withScope(context, selected.frame, proto, thread.thread),
    local: name,
  });
}

function objectFreedDetail(context: WatchTargetContext, address: number | undefined): string | undefined {
  const inspection = context.inspection;
  if (!inspection) {
    const attachment = context.blocks && address !== undefined
      ? findBlock(context.blocks, address)
      : null;
    if (attachment && !attachment.live) {
      return `Object ${formatRuntimeAddress(address)} was freed${attachment.freedStep ? ` at step ${attachment.freedStep}` : ""}.`;
    }
    return undefined;
  }
  const freedStep = inspection.gc?.freedStep;
  if (freedStep !== undefined && freedStep > 0) {
    return `Object ${inspection.label || inspection.objectId} was freed at step ${freedStep}.`;
  }
  if (address !== undefined && context.blocks?.length) {
    const attachment = findBlock(context.blocks, address);
    if (attachment && !attachment.live) {
      return `Object ${formatRuntimeAddress(address)} was freed${attachment.freedStep ? ` at step ${attachment.freedStep}` : ""}.`;
    }
  }
  return undefined;
}

function findBlock(blocks: LuaBlock[], address: number): { live: boolean; freedStep?: number } | null {
  const matches = blocks.filter((block) => block.address === address);
  if (!matches.length) return null;
  const live = matches.find((block) => block.freed === 0);
  if (live) return { live: true };
  const chosen = [...matches].sort((left, right) => right.born - left.born)[0];
  return { live: false, freedStep: chosen.freed || undefined };
}

function formatRuntimeAddress(address: number | undefined): string {
  return address === undefined ? "?" : `@0x${Math.trunc(address).toString(16).padStart(8, "0")}`;
}

function sameObjectIdentity(
  left: { objectId?: string; address?: number },
  right: { objectId?: string; address?: number },
): boolean {
  const hasSharedId = left.objectId !== undefined && right.objectId !== undefined;
  const hasSharedAddress = left.address !== undefined && right.address !== undefined;
  if (hasSharedId && left.objectId !== right.objectId) return false;
  if (hasSharedAddress && left.address !== right.address) return false;
  return (hasSharedId && left.objectId === right.objectId)
    || (hasSharedAddress && left.address === right.address);
}

function resolveObjectIdentity(context: WatchTargetContext):
  | { ok: true; objectId?: string; address?: number; label?: string }
  | { ok: false; reason: WatchTargetFailureReason; message: string } {
  const inspection = context.inspection;
  const selected = context.selectedObject;
  const hasSelected = Boolean(selected && (selected.objectId || selected.address !== undefined));
  if (!hasSelected && !inspection) {
    return { ok: false, reason: "object-unavailable", message: "No selected object or object inspection was supplied." };
  }
  if (selected) {
    if (inspection) {
      const matches = sameObjectIdentity(selected, {
        objectId: inspection.objectId,
        address: inspection.address,
      });
      if (!matches) {
        return {
          ok: false,
          reason: "inspection-mismatch",
          message: "The supplied object inspection belongs to a different object than the selected target.",
        };
      }
    }
  }
  const objectId = selected?.objectId ?? inspection?.objectId;
  const address = selected?.address ?? inspection?.address;
  if (!objectId && address === undefined) {
    return { ok: false, reason: "object-unavailable", message: "The selected object has no observed identity." };
  }
  const freed = objectFreedDetail({ ...context, inspection }, address);
  if (freed) return { ok: false, reason: "object-freed", message: freed };
  return { ok: true, objectId, address, label: inspection?.label };
}

function deriveObjectWatch(context: WatchTargetContext): WatchTargetResult {
  const identity = resolveObjectIdentity(context);
  if (!identity.ok) return failure(identity.reason, identity.message);
  return success({
    kind: "field",
    ...(identity.objectId ? { objectId: identity.objectId } : {}),
    ...(identity.address !== undefined ? { objectAddress: identity.address } : {}),
    ...(context.label ? { label: context.label } : {}),
  });
}

function entryKeyValue(key: LuaObservedValue): { ok: true; key: string | number } | { ok: false } {
  const tag = normalizedTag(key.tag);
  if (tag === "string" || tag === "luastring" || tag === "str") {
    return { ok: true, key: String(key.value) };
  }
  if (["integer", "int", "luatinteger", "luavnumint", "numint", "i", "float", "flt", "number", "luatnumber", "luavnumflt", "numflt", "double", "f"].includes(tag)) {
    const numeric = typeof key.value === "number" ? key.value : Number(String(key.value).trim());
    if (Number.isFinite(numeric)) return { ok: true, key: numeric };
  }
  return { ok: false };
}

function sameFieldKey(left: string | number, right: string | number): boolean {
  return typeof left === typeof right && left === right;
}

function matchInspectionKey(inspection: LuaObjectInspection, key: string | number):
  { ok: true; key: string | number } | { ok: false; reason: "field-key-unavailable" | "unsupported-key"; message: string } {
  if (typeof key === "number" && !Number.isFinite(key)) {
    return { ok: false, reason: "unsupported-key", message: "Field key must be a finite string or number." };
  }
  if (!Array.isArray(inspection.entries)) {
    return {
      ok: false,
      reason: "field-key-unavailable",
      message: "The object inspection does not expose table entries for this object.",
    };
  }
  for (const entry of inspection.entries) {
    if (!entry?.key) continue;
    const parsed = entryKeyValue(entry.key);
    if (parsed.ok && sameFieldKey(parsed.key, key)) return { ok: true, key: parsed.key };
  }
  return {
    ok: false,
    reason: "field-key-unavailable",
    message: `Field key ${JSON.stringify(key)} was not observed in the inspected object.`,
  };
}

function deriveFieldWatch(context: WatchTargetContext, rawKey: string | number): WatchTargetResult {
  const identity = resolveObjectIdentity(context);
  if (!identity.ok) return failure(identity.reason, identity.message);
  if (typeof rawKey !== "string" && !(typeof rawKey === "number" && Number.isFinite(rawKey))) {
    return failure("unsupported-key", "Field key must be a string or finite number.");
  }
  let key = rawKey;
  if (context.inspection) {
    const matched = matchInspectionKey(context.inspection, rawKey);
    if (!matched.ok) return failure(matched.reason, matched.message);
    key = matched.key;
  } else if (context.selectedObject && !identity.objectId && identity.address === undefined) {
    return failure("object-unavailable", "The selected object has no observed identity.");
  }
  return success({
    kind: "field",
    ...(identity.objectId ? { objectId: identity.objectId } : {}),
    ...(identity.address !== undefined ? { objectAddress: identity.address } : {}),
    key,
    ...(context.label ? { label: context.label } : {}),
  });
}

export function deriveRegisterWatchTarget(
  context: WatchTargetContext,
  request: { register: number; frameAddress?: number; activation?: string; thread?: number },
): WatchTargetResult {
  return deriveRegisterWatch(context, request);
}

export function deriveLocalWatchTarget(
  context: WatchTargetContext,
  request: { local: string; frameAddress?: number; activation?: string; thread?: number },
): WatchTargetResult {
  return deriveLocalWatch(context, request);
}

export function deriveUpvalueWatchTarget(
  context: WatchTargetContext,
  request: { local: string; frameAddress?: number; activation?: string; thread?: number },
): WatchTargetResult {
  return deriveUpvalueWatch(context, request);
}

export function deriveObjectWatchTarget(context: WatchTargetContext): WatchTargetResult {
  return deriveObjectWatch(context);
}

export function deriveFieldWatchTarget(context: WatchTargetContext, key: string | number): WatchTargetResult {
  return deriveFieldWatch(context, key);
}

export function deriveFieldWatchFromEntry(
  context: WatchTargetContext,
  entryIndex: number,
): WatchTargetResult {
  const entry = context.inspection?.entries?.[entryIndex];
  if (!entry) {
    return failure("field-key-unavailable", `Object inspection entry #${entryIndex} is unavailable.`);
  }
  const parsed = entryKeyValue(entry.key);
  if (!parsed.ok) return failure("unsupported-key", "Observed field key has an unsupported key type.");
  return deriveFieldWatch(context, parsed.key);
}

export function deriveWatchTarget(context: WatchTargetContext, request: WatchTargetRequest): WatchTargetResult {
  switch (request.kind) {
    case "register": return deriveRegisterWatch(context, request);
    case "local": return deriveLocalWatch(context, request);
    case "upvalue": return deriveUpvalueWatch(context, request);
    case "object": return deriveObjectWatch(context);
    case "field": return deriveFieldWatch(context, request.key);
    default: return failure("invalid-intent", "Unsupported watch target kind.");
  }
}

/* ------------------------------------------------------------------ */
/* Stable persisted intent                                             */
/* ------------------------------------------------------------------ */

function stableHash(text: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first ^= code;
    first = Math.imul(first, 0x01000193) >>> 0;
    second = (Math.imul(second ^ code, 0x85ebca6b) + index) >>> 0;
  }
  return `${first.toString(16).padStart(8, "0")}${second.toString(16).padStart(8, "0")}`;
}

export function machineWatchId(intent: Omit<MachineWatch, "id">): string {
  const signature = JSON.stringify([
    intent.kind,
    intent.proto ?? null,
    intent.local ?? null,
    intent.upvalue ?? null,
    intent.key ?? null,
    intent.path ?? null,
  ]);
  return `watch-${intent.kind}-${stableHash(signature)}`;
}

function activeFrameForScope(context: WatchTargetContext, watch: LuaWatch): LuaCallInfo | undefined {
  const snapshot = context.snapshot;
  if (!snapshot) return undefined;
  const frames = snapshot.callInfos ?? [];
  if (watch.frameAddress !== undefined) {
    return frames.find((frame) => frame.isLua && frame.address === watch.frameAddress &&
      (!watch.activation || !frame.activation || frame.activation === watch.activation));
  }
  if (watch.activation !== undefined) {
    return frames.find((frame) => {
      if (!frame.isLua) return false;
      const proto = findProto(context, frame.proto);
      return (frame.activation ?? proto?.name) === watch.activation;
    });
  }
  return currentLuaFrame(snapshot);
}

function watchMatchesObservedObject(
  watch: LuaWatch,
  context: WatchTargetContext,
  address: number | undefined,
  objectId: string | undefined,
): boolean {
  const watchIdentity = { objectId: watch.objectId, address: watch.objectAddress };
  if (sameObjectIdentity(watchIdentity, { objectId, address })) return true;
  const inspection = context.inspection;
  return Boolean(inspection && sameObjectIdentity(watchIdentity, {
    objectId: inspection.objectId,
    address: inspection.address,
  }) && sameObjectIdentity({ objectId: inspection.objectId, address: inspection.address }, { objectId, address }));
}

function autoStableRoot(watch: LuaWatch, context: WatchTargetContext): StableWatchRoot | undefined {
  if (context.root && (context.root.local || context.root.upvalue || (context.root.path && context.root.path.length))) {
    return context.root;
  }
  const snapshot = context.snapshot;
  if (!snapshot) return undefined;
  const frame = activeFrameForScope(context, watch);
  if (!frame) return undefined;
  const proto = findProto(context, frame.proto);
  if (!proto) return undefined;
  const locals = activeLocals(proto, frame.pc);
  for (let index = 0; index < locals.length; index += 1) {
    const local = locals[index];
    if (!local.name) continue;
    const slot = (snapshot.stack ?? []).find((entry) => entry.slot === frame.baseSlot + index);
    if (!slot) continue;
    const address = addressFromRaw(slot.tag, slot.value);
    if (address === undefined) continue;
    const inspection = context.inspection;
    const objectId = inspection && inspection.address === address ? inspection.objectId : undefined;
    if (watchMatchesObservedObject(watch, context, address, objectId)) {
      return { local: local.name };
    }
  }
  return undefined;
}

function stableProtoForWatch(watch: LuaWatch, context: WatchTargetContext): string | undefined {
  if (watch.proto === undefined) return undefined;
  const label = protoLabelForAddress(context, watch.proto);
  if (!label) return undefined;
  return label.slice(0, 200);
}

function baseIntent(watch: LuaWatch, context: WatchTargetContext): Omit<MachineWatch, "id" | "kind"> {
  const label = (watch.label ?? context.label)?.slice(0, 500);
  const proto = stableProtoForWatch(watch, context);
  return {
    ...(label ? { label } : {}),
    ...(proto ? { proto } : {}),
  };
}

export function persistWatchIntent(
  watch: LuaWatch,
  context: MachineWatchPersistContext = {},
): MachineWatchPersistenceResult {
  if (!watch || !watch.kind) {
    return {
      ok: false,
      reason: "local-unresolved",
      message: "Watch target is unavailable.",
      limitations: [...OBJECT_FIELD_WATCH_LIMITATIONS],
    };
  }
  if (context.id !== undefined && (typeof context.id !== "string" || context.id.length === 0 || context.id.length > 200)) {
    return {
      ok: false,
      reason: "invalid-id",
      message: "Persisted watch id must be a non-empty string of at most 200 characters.",
      limitations: [...OBJECT_FIELD_WATCH_LIMITATIONS],
    };
  }
  const base = baseIntent(watch, context);
  let intent: Omit<MachineWatch, "id"> | undefined;
  let limitations: string[] = [];

  if (watch.kind === "register") {
    if (!watch.local) {
      return {
        ok: false,
        reason: "register-unnamed",
        message: "A register watch without a named local is a runtime slot and cannot be persisted without an address-like register number.",
        limitations: ["Registers are persisted only when backed by a named local in the active prototype."],
      };
    }
    intent = { ...base, kind: "local", local: watch.local };
  } else if (watch.kind === "local") {
    const local = watch.local?.trim();
    if (!local) {
      return {
        ok: false,
        reason: "local-unresolved",
        message: "A local watch requires a local name to persist.",
        limitations: ["Runtime frame addresses and activation pointers are not persisted."],
      };
    }
    intent = { ...base, kind: "local", local };
  } else if (watch.kind === "upvalue") {
    const upvalue = (watch.local ?? watch.label)?.trim();
    if (!upvalue) {
      return {
        ok: false,
        reason: "upvalue-unresolved",
        message: "An upvalue watch requires an upvalue name to persist.",
        limitations: ["Runtime upvalue addresses and object ids are not persisted."],
      };
    }
    intent = { ...base, kind: "upvalue", upvalue };
  } else if (watch.kind === "field") {
    if (typeof watch.key === "string" && watch.key.length > 1000) {
      return {
        ok: false,
        reason: "invalid-field-key",
        message: "Field key exceeds the persisted key length limit.",
        limitations: [...OBJECT_FIELD_WATCH_LIMITATIONS],
      };
    }
    if (typeof watch.key === "number" && !Number.isFinite(watch.key)) {
      return {
        ok: false,
        reason: "invalid-field-key",
        message: "Field key must be a finite string or integer.",
        limitations: [...OBJECT_FIELD_WATCH_LIMITATIONS],
      };
    }
    const root = autoStableRoot(watch, context);
    if (!root) {
      return {
        ok: false,
        reason: "object-unresolved",
        message: "Object/field watch refers to a runtime object id or address that cannot be resolved to a stable local, upvalue, or path root; it is runtime-only and cannot be replayed from saved intent.",
        limitations: [...OBJECT_FIELD_WATCH_LIMITATIONS],
      };
    }
    if (!base.proto) {
      const frame = activeFrameForScope(context, watch);
      const frameProto = frame ? findProto(context, frame.proto) : undefined;
      if (frameProto) {
        const label = stableProtoLabel(frameProto, context).slice(0, 200);
        if (label) base.proto = label;
      }
    }
    const path = root.path ? root.path.slice(0, 32) : undefined;
    const stable: Omit<MachineWatch, "id" | "kind"> = {
      ...base,
      ...(root.local ? { local: root.local } : {}),
      ...(root.upvalue ? { upvalue: root.upvalue } : {}),
      ...(path && path.length ? { path } : {}),
    };
    if (watch.key === undefined) {
      intent = { ...stable, kind: "object" };
    } else {
      intent = { ...stable, kind: "field", key: watch.key };
    }
    limitations = [
      "Runtime object id/address was not persisted; replay resolves the stable root against the current frame and object inspection.",
    ];
  } else {
    return {
      ok: false,
      reason: "local-unresolved",
      message: "Unsupported watch target kind.",
      limitations: [...OBJECT_FIELD_WATCH_LIMITATIONS],
    };
  }

  const id = context.id ?? machineWatchId(intent);
  return { ok: true, watch: { id, ...intent }, limitations };
}

export function toMachineWatch(
  watch: LuaWatch,
  context: MachineWatchPersistContext = {},
): MachineWatch | null {
  const result = persistWatchIntent(watch, context);
  return result.ok ? result.watch : null;
}

/* ------------------------------------------------------------------ */
/* Replay resolution                                                   */
/* ------------------------------------------------------------------ */

function findFrameForIntent(
  intent: MachineWatch,
  context: WatchTargetContext,
): { ok: true; snapshot: LuaSnapshot; frame: LuaCallInfo; proto: LuaProto } | { ok: false; reason: WatchTargetFailureReason; message: string } {
  const snapshot = context.snapshot;
  if (!snapshot) return { ok: false, reason: "snapshot-unavailable", message: "A live snapshot is unavailable at this replay position." };
  const frames = (snapshot.callInfos ?? []).filter((frame) => frame.isLua);
  if (!frames.length) return { ok: false, reason: "frame-inactive", message: "No Lua frame is active at this replay position." };
  const current = currentLuaFrame(snapshot);
  const candidates = current ? [current, ...frames.filter((frame) => frame !== current)] : frames;
  if (!intent.proto) {
    const frame = candidates[0];
    const proto = findProto(context, frame.proto);
    if (!proto) return { ok: false, reason: "proto-unavailable", message: `Prototype ${frame.proto} for the active frame is unavailable.` };
    return { ok: true, snapshot, frame, proto };
  }
  for (const frame of candidates) {
    const proto = findProto(context, frame.proto);
    if (!proto) continue;
    const label = stableProtoLabel(proto, context);
    if (label === intent.proto || proto.name === intent.proto) {
      return { ok: true, snapshot, frame, proto };
    }
  }
  return {
    ok: false,
    reason: "proto-inactive",
    message: `Saved prototype "${intent.proto}" is not active at this replay position.`,
  };
}

function resolveObjectRoot(
  intent: MachineWatch,
  context: WatchTargetContext,
  frame: LuaCallInfo,
  proto: LuaProto,
  snapshot: LuaSnapshot,
): { ok: true; objectId?: string; address?: number } | { ok: false; reason: WatchTargetFailureReason; message: string } {
  let rootLocal = intent.local;
  let rootUpvalue = intent.upvalue;
  let pathSegments: MachineWatchKey[] = Array.isArray(intent.path) ? [...intent.path] : [];

  if (!rootLocal && !rootUpvalue) {
    if (!pathSegments.length) {
      return {
        ok: false,
        reason: "path-unresolved",
        message: "Saved object/field watch has no stable local, upvalue, or path root to resolve.",
      };
    }
    const [first, ...rest] = pathSegments;
    rootLocal = String(first);
    pathSegments = rest;
  } else if (pathSegments.length && (String(pathSegments[0]) === rootLocal || String(pathSegments[0]) === rootUpvalue)) {
    pathSegments = pathSegments.slice(1);
  }

  let address: number | undefined;
  let objectId: string | undefined;

  if (rootLocal) {
    const locals = activeLocals(proto, frame.pc);
    const index = locals.findIndex((local) => local.name === rootLocal);
    if (index < 0) {
      return { ok: false, reason: "local-inactive", message: `Saved root local ${rootLocal} is not active at frame PC ${frame.pc}.` };
    }
    const slot = (snapshot.stack ?? []).find((entry) => entry.slot === frame.baseSlot + index);
    if (!slot) {
      return { ok: false, reason: "local-inactive", message: `Saved root local ${rootLocal} was not captured in the current stack window.` };
    }
    address = addressFromRaw(slot.tag, slot.value);
    if (address === undefined) {
      return { ok: false, reason: "object-unavailable", message: `Saved root local ${rootLocal} is not an observable object at this replay position.` };
    }
    const inspection = context.inspection;
    if (inspection && inspection.address === address) objectId = inspection.objectId;
  } else if (rootUpvalue) {
    return {
      ok: false,
      reason: "path-unresolved",
      message: `Saved root upvalue ${rootUpvalue} has no observed runtime object value in the snapshot; object/field playback for upvalue roots is unavailable.`,
    };
  }

  const freed = objectFreedDetail({ ...context, inspection: context.inspection }, address);
  if (freed) return { ok: false, reason: "object-freed", message: freed };

  if (pathSegments.length) {
    const inspection = context.inspection;
    if (!inspection) {
      return {
        ok: false,
        reason: "path-unresolved",
        message: "Saved nested watch path requires an object inspection to resolve each segment.",
      };
    }
    let currentAddress = address;
    let currentId = objectId;
    const matchesRoot = (currentId !== undefined && inspection.objectId === currentId)
      || (currentAddress !== undefined && inspection.address === currentAddress);
    if (!matchesRoot) {
      return {
        ok: false,
        reason: "path-unresolved",
        message: "The supplied object inspection does not match the saved watch root; nested path playback is unavailable.",
      };
    }
    for (const segment of pathSegments) {
      const entry = (inspection.entries ?? []).find((item) => {
        if (!item?.key) return false;
        const parsed = entryKeyValue(item.key);
        if (!parsed.ok) return false;
        if (typeof segment === "number") return parsed.key === segment;
        return parsed.key === String(segment);
      });
      const value = entry?.value;
      if (!value || (!value.objectId && value.objectAddress === undefined)) {
        return {
          ok: false,
          reason: "path-unresolved",
          message: `Saved watch path segment ${JSON.stringify(segment)} was not observed in the supplied inspection.`,
        };
      }
      objectId = value.objectId;
      address = value.objectAddress;
      const nextFreed = objectFreedDetail({ ...context, inspection: null }, address);
      if (nextFreed) return { ok: false, reason: "object-freed", message: nextFreed };
    }
  }

  if (!objectId && address === undefined) {
    return { ok: false, reason: "object-unavailable", message: "Saved object/field watch root has no observable runtime object." };
  }
  return { ok: true, objectId, address };
}

export function resolveMachineWatch(
  intent: MachineWatch,
  context: WatchTargetContext,
): WatchTargetResult {
  if (!intent || !intent.kind) return failure("invalid-intent", "Saved watch intent is unavailable.");
  if (intent.kind === "local") {
    if (!intent.local) return failure("local-inactive", "Saved local watch has no local name.");
    const selected = findFrameForIntent(intent, context);
    if (!selected.ok) return failure(selected.reason, selected.message);
    return deriveLocalAtFrame(
      { ...context, label: intent.label ?? context.label },
      selected.snapshot,
      selected.frame,
      selected.proto,
      intent.local,
      context.thread ?? undefined,
    );
  }
  if (intent.kind === "upvalue") {
    if (!intent.upvalue) return failure("upvalue-unavailable", "Saved upvalue watch has no upvalue name.");
    const selected = findFrameForIntent(intent, context);
    if (!selected.ok) return failure(selected.reason, selected.message);
    const name = intent.upvalue;
    if (!(selected.proto.upvalues ?? []).some((upvalue) => upvalue.name === name)) {
      return failure("upvalue-unavailable", `Saved upvalue ${name} is not declared by the active prototype.`);
    }
    return success({
      kind: "upvalue",
      ...withScope({ ...context, label: intent.label ?? context.label }, selected.frame, selected.proto, context.thread ?? undefined),
      local: name,
    });
  }
  if (intent.kind === "object" || intent.kind === "field") {
    const selected = findFrameForIntent(intent, context);
    if (!selected.ok) return failure(selected.reason, selected.message);
    let key = intent.key;
    let path = Array.isArray(intent.path) ? [...intent.path] : [];
    if (intent.kind === "field" && key === undefined) {
      if (path.length >= 2) {
        key = path[path.length - 1];
        path = path.slice(0, -1);
      } else {
        return failure("field-key-unavailable", "Saved field watch has no field key.");
      }
    }
    const rootIntent: MachineWatch = {
      ...intent,
      ...(path.length ? { path } : {}),
    };
    if (!path.length) delete (rootIntent as { path?: MachineWatchKey[] }).path;
    const root = resolveObjectRoot(rootIntent, context, selected.frame, selected.proto, selected.snapshot);
    if (!root.ok) return failure(root.reason, root.message);
    if (intent.kind === "field") {
      if (typeof key === "string" && key.length > 1000) {
        return failure("field-key-unavailable", "Saved field key exceeds the supported length.");
      }
      if (typeof key === "number" && !Number.isFinite(key)) {
        return failure("unsupported-key", "Saved field key must be a finite string or number.");
      }
    }
    return success({
      kind: "field",
      ...(root.objectId ? { objectId: root.objectId } : {}),
      ...(root.address !== undefined ? { objectAddress: root.address } : {}),
      ...(intent.kind === "field" && key !== undefined ? { key } : {}),
      ...(intent.label ? { label: intent.label } : {}),
    });
  }
  return failure("invalid-intent", "Unsupported saved watch kind.");
}

/** Convenience helper mirroring target rejection for callers that only need a watch. */
export function watchTargetOrNull(result: WatchTargetResult): LuaWatch | null {
  return result.ok ? result.watch : null;
}
