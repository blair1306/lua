import type {
  LuaCallInfo,
  LuaChange,
  LuaObjectInspection,
  LuaObjectRef,
  LuaObservedValue,
  LuaProto,
  LuaSnapshot,
  LuaTransition,
} from "../worker/protocol";
import {
  changeKindLabel,
  formatAddress,
  formatObservedValue,
  isCollectableTag,
  parseRegisterNumber,
} from "./machineModel";

/* ------------------------------------------------------------------ */
/* Public constants and option types                                   */
/* ------------------------------------------------------------------ */

/** Default maximum number of matching history entries returned. */
export const CAUSALITY_HISTORY_DEFAULT_LIMIT = 8;
/** Hard upper bound for `historyLimit` so a UI cannot request unbounded work. */
export const CAUSALITY_HISTORY_MAX_LIMIT = 32;

export type CausalityTargetKind = "register" | "local" | "upvalue" | "object" | "field";

export type CausalityRegisterSelection = {
  kind: "register";
  register: number;
  frameAddress?: number;
  activation?: string;
  thread?: number;
};

export type CausalityLocalSelection = {
  kind: "local";
  local: string;
  frameAddress?: number;
  activation?: string;
  thread?: number;
};

export type CausalityUpvalueSelection = {
  kind: "upvalue";
  local: string;
  frameAddress?: number;
  activation?: string;
  thread?: number;
};

export type CausalityObjectSelection = {
  kind: "object";
  objectId?: string;
  address?: number;
};

export type CausalityFieldSelection = {
  kind: "field";
  objectId?: string;
  address?: number;
  key: string | number;
};

export type CausalityBindingSelection =
  | CausalityRegisterSelection
  | CausalityLocalSelection
  | CausalityUpvalueSelection;

export type CausalitySelection =
  | CausalityBindingSelection
  | CausalityObjectSelection
  | CausalityFieldSelection;

/**
 * Runtime context accepted by every causality selector.
 *
 * All inputs are treated as read-only. Missing, partial, or malformed values
 * are tolerated and surfaced through `notices`, status fields, and messages
 * rather than thrown. `selection` is the explicit target; when omitted, the
 * convenience fields are used in this order:
 *   1. `selectedFieldKey` / `selectedObject` (object or field target)
 *   2. `selectedRegister`
 *   3. `selectedLocal`
 *   4. `selectedUpvalue`
 *   5. the supplied `inspection` object when no binding is selected
 *
 * A register/local selection can also resolve an object held by that slot and,
 * with `selectedFieldKey`, the provenance of a field on that object.
 */
export type CausalityInput = {
  snapshot?: LuaSnapshot | null;
  proto?: LuaProto | null;
  protos?: readonly LuaProto[] | null;
  transition?: LuaTransition | null;
  /** Supplied in chronological (oldest → newest) order. */
  recentTransitions?: readonly (LuaTransition | null | undefined)[] | null;
  inspection?: LuaObjectInspection | null;
  selection?: CausalitySelection | null;
  selectedRegister?: number | null;
  selectedLocal?: string | null;
  selectedUpvalue?: string | null;
  selectedObject?: { objectId?: string; address?: number } | null;
  selectedFieldKey?: string | number | null;
  thread?: number | null;
  historyLimit?: number;
  /** Defaults to true. Set false to skip history gathering entirely. */
  includeHistory?: boolean;
};

export type CausalityNoticeTone = "info" | "warning" | "unavailable";

export type CausalityNotice = {
  tone: CausalityNoticeTone;
  text: string;
};

/* ------------------------------------------------------------------ */
/* Public result types                                                 */
/* ------------------------------------------------------------------ */

export type CausalityScope = {
  thread: number | null;
  frameAddress: number | null;
  activation: string | null;
  protoAddress: number | null;
  protoName: string | null;
  protoPath: string | null;
  /**
   * Stable owner key derived from activation/prototype/frame identity, never
   * from a bare register number or transient stack slot.
   */
  stableKey: string;
  label: string;
  /** True when at least a prototype or activation identity anchors the scope. */
  stable: boolean;
};

export type ActiveLocalInfo = {
  name: string;
  /** Register index within the active-local list at this PC. */
  register: number;
  startPc: number;
  endPc: number;
};

export type FrameOwnerScopeOptions = {
  frame?: LuaCallInfo | null;
  proto?: LuaProto | null;
  protos?: readonly LuaProto[] | null;
  thread?: number | null;
};

export type CausalityChangeCategory =
  | "binding"
  | "field-mutation"
  | "object-mutation"
  | "allocation"
  | "free"
  | "other";

export type HistoryIdentityBasis = "scope" | "object-id" | "address";

export type CausalityChangeMatch = {
  change: LuaChange;
  category: CausalityChangeCategory;
  /** Human label for the change; for mutations this distinguishes field vs object mutation. */
  categoryLabel: string;
  label: string;
  transitionId: string | null;
  step: number | null;
  fromStep: number | null;
  toStep: number | null;
  before?: LuaObservedValue;
  after?: LuaObservedValue;
  arrow: string;
  identityBasis: HistoryIdentityBasis;
};

export type TransitionMatchStatus =
  | "matched"
  | "unavailable"
  | "thread-mismatch"
  | "scope-mismatch";

export type BindingSlotStatus =
  | "captured"
  | "not-captured"
  | "outside-window"
  | "unavailable";

export type BindingWriteStatus =
  | "observed"
  | "not-observed"
  | "in-progress"
  | "transition-unavailable"
  | "transition-mismatch"
  | "unavailable";

export type BindingCausality = {
  kind: "register" | "local" | "upvalue";
  label: string;
  /** Whether the requested binding could be resolved to an active frame/target. */
  available: boolean;
  message: string;
  register: number | null;
  slot: number | null;
  slotStatus: BindingSlotStatus;
  localName: string | null;
  localRange: { startPc: number; endPc: number } | null;
  upvalueName: string | null;
  frameAddress: number | null;
  thread: number | null;
  protoAddress: number | null;
  scope: CausalityScope | null;
  currentValue: LuaObservedValue | null;
  currentValueText: string;
  transitionStatus: TransitionMatchStatus;
  /** True when the transition is an in-progress operation and observed data is partial. */
  partial: boolean;
  /** Binding writes in execution order from the current transition only. */
  writes: CausalityChangeMatch[];
  lastWrite: CausalityChangeMatch | null;
  writeStatus: BindingWriteStatus;
  writeMessage: string;
  /** True/false when both the write's after-value and the current slot value are known. */
  afterMatchesCurrent: boolean | null;
};

export type ObjectInspectionStatus = "matched" | "mismatched" | "not-supplied";

export type CausalityObjectIdentity = {
  objectId?: string;
  address?: number;
  /** `id:<objectId>` or `addr:<address>`; never used to link address-only identities across steps. */
  key: string | null;
  label: string;
  kind: string | null;
  source: "selection" | "binding" | "inspection";
  inspectionStatus: ObjectInspectionStatus;
  inspectionAvailable: boolean;
  inspectionTruncated: boolean;
  freedStep?: number;
  currentValue: LuaObservedValue | null;
  currentValueText: string;
};

export type CausalityAliasKind = "register" | "local" | "upvalue" | "object";
export type CausalityAliasRelationship =
  | LuaObjectRef["relationship"]
  | "register"
  | "local"
  | "upvalue";

export type CausalityAlias = {
  id: string;
  kind: CausalityAliasKind;
  label: string;
  relationship: CausalityAliasRelationship;
  source: string;
  frameAddress?: number;
  activation?: string;
  protoAddress?: number;
  register?: number;
  local?: string;
  slot?: number;
  /** Stack cell address for a live register/local/upvalue alias. */
  stackAddress?: number;
  /** Holder object identity for an object alias. */
  objectId?: string;
  objectAddress?: number;
  /** Open upvalue object address for an upvalue alias. */
  upvalueAddress?: number;
  /** Observed value held by this alias (references the selected object). */
  value?: LuaObservedValue;
  valueText: string;
  selected: boolean;
  live: boolean;
  weak: boolean;
  ephemeron: boolean;
};

export type ObjectCausality = {
  identity: CausalityObjectIdentity;
  transitionStatus: TransitionMatchStatus;
  partial: boolean;
  /** All current-transition changes classified for this object, execution order. */
  changes: CausalityChangeMatch[];
  lastMutation: CausalityChangeMatch | null;
  lastChange: CausalityChangeMatch | null;
  /** Live aliases referencing this object; includes the selected binding marked `selected`. */
  aliases: CausalityAlias[];
  aliasMessage: string;
  message: string;
};

export type FieldProvenanceStatus =
  | "mutated"
  | "not-observed"
  | "field-not-in-inspection"
  | "unverified"
  | "object-unavailable";

export type FieldProvenance = {
  key: string | number;
  keyLabel: string;
  object: CausalityObjectIdentity | null;
  status: FieldProvenanceStatus;
  message: string;
  transitionStatus: TransitionMatchStatus;
  partial: boolean;
  fieldFound: boolean;
  observedValue: LuaObservedValue | null;
  observedValueText: string | null;
  /** Direct field mutations in execution order from the current transition. */
  mutations: CausalityChangeMatch[];
  /** Mutations of other fields on the same object in the current transition. */
  otherMutations: CausalityChangeMatch[];
  /** Binding changes involving this object, kept distinct from object mutations. */
  bindings: CausalityChangeMatch[];
  /** Allocation/free changes for this object in the current transition. */
  otherChanges: CausalityChangeMatch[];
  lastMutation: CausalityChangeMatch | null;
  before: LuaObservedValue | null;
  after: LuaObservedValue | null;
  arrow: string | null;
  /** True/false when the last mutation's after-value and inspection value are both known. */
  afterMatchesCurrent: boolean | null;
};

export type CausalityHistoryEntry = {
  id: string;
  transitionId: string | null;
  step: number | null;
  fromStep: number | null;
  toStep: number | null;
  opcode: string | null;
  line: number | null;
  transitionKind: LuaTransition["kind"] | null;
  operation: LuaTransition["operation"] | null;
  change: LuaChange;
  match: CausalityChangeMatch;
  /** True when the entry comes from `input.transition`. */
  current: boolean;
  identityBasis: HistoryIdentityBasis;
  before: LuaObservedValue | null;
  after: LuaObservedValue | null;
  arrow: string;
  description: string;
};

export type RecentWriteHistory = {
  scope: "binding" | "field" | "object" | "none";
  available: boolean;
  limit: number;
  /** Newest first, bounded by `limit`. */
  entries: CausalityHistoryEntry[];
  /** Number of matching writes found before applying the bound. */
  totalMatched: number;
  truncated: boolean;
  partial: boolean;
  identityLimited: boolean;
  unavailableReason?: string;
  transitionsConsidered: number;
  transitionsSkipped: number;
  transitionsMalformed: number;
  message: string;
};

export type CausalityTarget = {
  requestedKind: CausalityTargetKind | null;
  kinds: CausalityTargetKind[];
  label: string;
  available: boolean;
  message: string;
};

export type CausalityExplanation = {
  target: CausalityTarget;
  snapshotStep: number | null;
  binding: BindingCausality | null;
  object: ObjectCausality | null;
  field: FieldProvenance | null;
  aliases: CausalityAlias[];
  history: RecentWriteHistory;
  notices: CausalityNotice[];
  /** Concise UI-ready sentence for the primary target. */
  summary: string;
};

/* ------------------------------------------------------------------ */
/* Small safe utilities                                                */
/* ------------------------------------------------------------------ */

function listOf<T>(value: readonly T[] | null | undefined): readonly T[] {
  return Array.isArray(value) ? value : [];
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function normalizedTag(tag: string): string {
  return (tag || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function addressFromRaw(tag: string, raw: string | number | boolean): number | undefined {
  if (!isCollectableTag(tag) || typeof raw !== "string") return undefined;
  const match = raw.match(/@?0x([0-9a-f]+)/i);
  if (!match) return undefined;
  const parsed = Number.parseInt(match[1], 16);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function copyObservedValue(value?: LuaObservedValue | null): LuaObservedValue | null {
  if (!value || typeof value !== "object" || typeof value.tag !== "string") return null;
  const raw = value.value;
  if (typeof raw !== "string" && typeof raw !== "number" && typeof raw !== "boolean") return null;
  const copy: LuaObservedValue = { tag: value.tag, value: raw };
  if (value.objectId !== undefined) copy.objectId = value.objectId;
  if (value.objectAddress !== undefined) copy.objectAddress = value.objectAddress;
  if (value.truncated !== undefined) copy.truncated = value.truncated;
  return copy;
}

function compareObservedValues(left?: LuaObservedValue | null, right?: LuaObservedValue | null): boolean | null {
  if (!left || !right) return null;
  if (left.tag !== right.tag) return false;
  if (String(left.value) !== String(right.value)) return false;
  if (left.objectId !== undefined && right.objectId !== undefined && left.objectId !== right.objectId) return false;
  if (left.objectAddress !== undefined && right.objectAddress !== undefined && left.objectAddress !== right.objectAddress) return false;
  return true;
}

function formatSafeArrow(before?: LuaObservedValue | null, after?: LuaObservedValue | null): string {
  if (before && after) return `${formatObservedValue(before)} → ${formatObservedValue(after)}`;
  if (after) return `set to ${formatObservedValue(after)}`;
  if (before) return `was ${formatObservedValue(before)} · new value unavailable`;
  return "no typed value recorded";
}

function observedFromSlot(slot: unknown): LuaObservedValue | null {
  if (!slot || typeof slot !== "object") return null;
  const candidate = slot as LuaSnapshot["stack"][number];
  if (typeof candidate.tag !== "string") return null;
  const raw = candidate.value;
  if (typeof raw !== "string" && typeof raw !== "number" && typeof raw !== "boolean") return null;
  const value: LuaObservedValue = { tag: candidate.tag, value: raw };
  const address = addressFromRaw(candidate.tag, raw);
  if (address !== undefined) value.objectAddress = address;
  return value;
}

const STRING_TAGS = new Set(["string", "luastring", "str"]);
const NUMBER_TAGS = new Set([
  "integer", "int", "luatinteger", "luavnumint", "numint", "i",
  "float", "flt", "number", "luatnumber", "luavnumflt", "numflt", "double", "f",
]);

function entryKeyValue(key: LuaObservedValue): { ok: true; key: string | number } | { ok: false } {
  if (!key || typeof key !== "object") return { ok: false };
  const tag = normalizedTag(key.tag);
  if (STRING_TAGS.has(tag)) return { ok: true, key: String(key.value) };
  if (NUMBER_TAGS.has(tag)) {
    const numeric = typeof key.value === "number" ? key.value : Number(String(key.value).trim());
    if (Number.isFinite(numeric)) return { ok: true, key: numeric };
  }
  return { ok: false };
}

function sameFieldKey(left: string | number, right: string | number): boolean {
  return typeof left === typeof right && left === right;
}

function formatKeyLabel(key: string | number): string {
  return typeof key === "string" ? JSON.stringify(key) : String(key);
}

function normalizeFieldKey(value: unknown): string | number | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function subjectMatchesAddress(subject: string | number, address: number): boolean {
  if (typeof subject === "number") return subject === address;
  if (typeof subject !== "string") return false;
  const trimmed = subject.trim();
  if (trimmed === String(address)) return true;
  const match = trimmed.match(/^@?0x([0-9a-f]+)$/i);
  if (!match) return false;
  const parsed = Number.parseInt(match[1], 16);
  return Number.isFinite(parsed) && parsed === address;
}

function changeMatchesField(change: LuaChange, key: string | number): boolean {
  if (change.field !== undefined && change.field !== null) {
    return String(change.field) === String(key);
  }
  const label = typeof change.label === "string" ? change.label.trim() : "";
  if (!label) return false;
  const keyText = String(key);
  return label === keyText
    || label.endsWith(`.${keyText}`)
    || label === `[${keyText}]`
    || label.endsWith(`[${keyText}]`);
}

/* ------------------------------------------------------------------ */
/* Prototype, scope, and local selectors                               */
/* ------------------------------------------------------------------ */

function collectProtoTree(list: readonly LuaProto[] | null | undefined, out: LuaProto[] = []): LuaProto[] {
  for (const item of listOf(list)) {
    if (!item || typeof item !== "object") continue;
    out.push(item);
    if (Array.isArray(item.children)) collectProtoTree(item.children, out);
  }
  return out;
}

function findProtoByAddress(
  proto: LuaProto | null | undefined,
  protos: readonly LuaProto[] | null | undefined,
  address: number,
): LuaProto | null {
  if (proto && typeof proto === "object" && proto.address === address) return proto;
  return collectProtoTree(protos).find((item) => item.address === address) ?? null;
}

function protoPath(
  list: readonly LuaProto[] | null | undefined,
  address: number,
  trail: string[] = [],
): string[] | undefined {
  for (const item of listOf(list)) {
    if (!item || typeof item !== "object") continue;
    const label = typeof item.name === "string" && item.name.trim() ? item.name.trim() : `proto-${item.depth}`;
    const next = [...trail, label];
    if (item.address === address) return next;
    if (Array.isArray(item.children)) {
      const found = protoPath(item.children, address, next);
      if (found) return found;
    }
  }
  return undefined;
}

function stableProtoLabel(
  proto: LuaProto | null | undefined,
  rootProto: LuaProto | null | undefined,
  protos: readonly LuaProto[] | null | undefined,
): string | null {
  if (!proto) return null;
  const path = (protos ? protoPath(protos, proto.address) : undefined)
    ?? (rootProto ? protoPath([rootProto], proto.address) : undefined);
  if (path && path.length) return path.join(" / ");
  const name = typeof proto.name === "string" ? proto.name.trim() : "";
  if (name) return name;
  return isFiniteNumber(proto.depth) ? `proto-${proto.depth}` : null;
}

/**
 * Map a PC and register index to the active local declaration at that slot.
 * Uses the same active-local ordering convention as the rest of the engine.
 */
export function activeLocalsAtPc(proto: LuaProto | null | undefined, pc: number): ActiveLocalInfo[] {
  if (!proto || typeof proto !== "object" || !isFiniteNumber(pc)) return [];
  const out: ActiveLocalInfo[] = [];
  for (const local of listOf(proto.locals)) {
    if (!local || typeof local !== "object" || typeof local.name !== "string") continue;
    if (!isFiniteNumber(local.startPc) || !isFiniteNumber(local.endPc)) continue;
    if (local.startPc <= pc && pc < local.endPc) {
      out.push({ name: local.name, register: out.length, startPc: local.startPc, endPc: local.endPc });
    }
  }
  return out;
}

export function findActiveLocalForRegister(
  proto: LuaProto | null | undefined,
  pc: number,
  register: number,
): ActiveLocalInfo | null {
  if (!isFiniteNumber(register) || !Number.isInteger(register) || register < 0) return null;
  return activeLocalsAtPc(proto, pc).find((local) => local.register === register) ?? null;
}

export function findActiveRegisterForLocal(
  proto: LuaProto | null | undefined,
  pc: number,
  localName: string,
): ActiveLocalInfo | null {
  if (typeof localName !== "string" || !localName) return null;
  return activeLocalsAtPc(proto, pc).find((local) => local.name === localName) ?? null;
}

/**
 * Derive the stable owner scope for a Lua frame. The key includes activation,
 * prototype, and frame identity, but never a transient register number.
 */
export function deriveFrameOwnerScope(options: FrameOwnerScopeOptions): CausalityScope | null {
  const frame = options?.frame;
  if (!frame || typeof frame !== "object") return null;
  const proto = options.proto && options.proto.address === frame.proto
    ? options.proto
    : findProtoByAddress(options.proto, options.protos, frame.proto);
  const protoAddress = isFiniteNumber(frame.proto)
    ? frame.proto
    : (proto && isFiniteNumber(proto.address) ? proto.address : null);
  const protoName = proto && typeof proto.name === "string" && proto.name.trim() ? proto.name.trim() : null;
  const protoPathLabel = stableProtoLabel(proto, options.proto ?? null, options.protos ?? null);
  const frameAddress = isFiniteNumber(frame.address) ? frame.address : null;
  const thread = isFiniteNumber(options.thread) ? options.thread : null;
  const activation = frame.activation ?? protoName;
  const stable = Boolean(protoPathLabel || protoName || (
    protoAddress !== null && frameAddress !== null
  ));
  const stableKey = [
    activation ?? protoPathLabel ?? "unknown-activation",
    protoAddress !== null ? String(protoAddress) : "unknown-proto",
    frameAddress !== null ? String(frameAddress) : "unknown-frame",
  ].join("|");

  const parts: string[] = [];
  if (activation) parts.push(activation);
  else if (protoPathLabel) parts.push(protoPathLabel);
  else parts.push("unknown activation");
  if (protoPathLabel && protoPathLabel !== activation) parts.push(protoPathLabel);
  if (protoAddress !== null) parts.push(`proto ${formatAddress(protoAddress)}`);
  if (frameAddress !== null) parts.push(`frame ${formatAddress(frameAddress)}`);
  if (thread !== null) parts.push(`thread ${thread}`);

  return {
    thread,
    frameAddress,
    activation,
    protoAddress,
    protoName,
    protoPath: protoPathLabel,
    stableKey,
    label: parts.join(" · "),
    stable,
  };
}

export function normalizeHistoryLimit(value?: number | null): number {
  if (!isFiniteNumber(value)) return CAUSALITY_HISTORY_DEFAULT_LIMIT;
  const floored = Math.floor(value);
  if (floored < 1) return 1;
  if (floored > CAUSALITY_HISTORY_MAX_LIMIT) return CAUSALITY_HISTORY_MAX_LIMIT;
  return floored;
}

/* ------------------------------------------------------------------ */
/* Selection resolution                                                */
/* ------------------------------------------------------------------ */

function resolveBindingSelection(
  input: CausalityInput,
  override?: CausalityBindingSelection | null,
): CausalityBindingSelection | null {
  if (override) return override;
  const explicit = input.selection;
  if (explicit && (explicit.kind === "register" || explicit.kind === "local" || explicit.kind === "upvalue")) {
    return explicit;
  }
  if (isFiniteNumber(input.selectedRegister)) {
    return { kind: "register", register: input.selectedRegister };
  }
  if (isNonEmptyString(input.selectedLocal)) {
    return { kind: "local", local: input.selectedLocal };
  }
  if (isNonEmptyString(input.selectedUpvalue)) {
    return { kind: "upvalue", local: input.selectedUpvalue };
  }
  return null;
}

function resolveFieldKey(
  input: CausalityInput,
  override?: CausalityObjectSelection | CausalityFieldSelection | null,
): string | number | null {
  if (override && override.kind === "field") return normalizeFieldKey(override.key);
  const explicit = input.selection;
  if (explicit && explicit.kind === "field") return normalizeFieldKey(explicit.key);
  if (override && override.kind === "object") {
    return normalizeFieldKey(input.selectedFieldKey);
  }
  return normalizeFieldKey(input.selectedFieldKey);
}

function resolveExplicitObjectIdentifiers(
  input: CausalityInput,
  override?: CausalityObjectSelection | CausalityFieldSelection | null,
): { objectId?: string; address?: number } | null {
  const fromSelection = (
    value: CausalitySelection | CausalityObjectSelection | CausalityFieldSelection | null | undefined,
  ): { objectId?: string; address?: number } | null => {
    if (!value || (value.kind !== "object" && value.kind !== "field")) return null;
    const objectId = isNonEmptyString(value.objectId) ? value.objectId.trim() : undefined;
    const address = isFiniteNumber(value.address) ? value.address : undefined;
    if (objectId === undefined && address === undefined) return null;
    return {
      ...(objectId !== undefined ? { objectId } : {}),
      ...(address !== undefined ? { address } : {}),
    };
  };
  if (override) {
    const fromOverride = fromSelection(override);
    if (fromOverride) return fromOverride;
  }
  const fromExplicit = fromSelection(input.selection);
  if (fromExplicit) return fromExplicit;
  const selected = input.selectedObject;
  if (selected && typeof selected === "object") {
    const objectId = isNonEmptyString(selected.objectId) ? selected.objectId.trim() : undefined;
    const address = isFiniteNumber(selected.address) ? selected.address : undefined;
    if (objectId !== undefined || address !== undefined) {
      return {
        ...(objectId !== undefined ? { objectId } : {}),
        ...(address !== undefined ? { address } : {}),
      };
    }
  }
  return null;
}

function hasObjectIntent(input: CausalityInput): boolean {
  const explicit = input.selection;
  if (explicit && (explicit.kind === "object" || explicit.kind === "field")) return true;
  if (input.selectedObject !== undefined && input.selectedObject !== null) return true;
  if (input.selectedFieldKey !== undefined && input.selectedFieldKey !== null) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* Binding target resolution                                           */
/* ------------------------------------------------------------------ */

type BindingTargetInfo = {
  kind: "register" | "local" | "upvalue";
  label: string;
  available: boolean;
  message: string;
  frame: LuaCallInfo | null;
  frameAddress: number | null;
  activation?: string | null;
  thread: number | null;
  proto: LuaProto | null;
  protoAddress: number | null;
  scope: CausalityScope | null;
  register: number | null;
  slot: number | null;
  slotStatus: BindingSlotStatus;
  localName: string | null;
  localRange: { startPc: number; endPc: number } | null;
  upvalueName: string | null;
  currentValue: LuaObservedValue | null;
  currentValueText: string;
};

type FrameLookup =
  | { ok: true; frame: LuaCallInfo; proto: LuaProto | null }
  | { ok: false; message: string };

function selectLuaFrame(
  input: CausalityInput,
  request: { frameAddress?: number; activation?: string },
): FrameLookup {
  const snapshot = input.snapshot;
  if (!snapshot || typeof snapshot !== "object") {
    return { ok: false, message: "A live snapshot is unavailable at this position." };
  }
  if (request.frameAddress !== undefined && request.frameAddress !== null && !isFiniteNumber(request.frameAddress)) {
    return { ok: false, message: "Frame address is invalid." };
  }
  if (request.activation !== undefined && request.activation !== null && typeof request.activation !== "string") {
    return { ok: false, message: "Activation name is invalid." };
  }
  const frames = listOf(snapshot.callInfos)
    .filter((frame): frame is LuaCallInfo => Boolean(frame && typeof frame === "object" && frame.isLua));

  if (request.frameAddress !== undefined && request.frameAddress !== null) {
    const frame = frames.find((item) => item.address === request.frameAddress);
    if (!frame) {
      return {
        ok: false,
        message: `Frame ${formatAddress(request.frameAddress)} is not an active Lua frame at this position.`,
      };
    }
    if (isNonEmptyString(request.activation)) {
      const proto = findProtoByAddress(input.proto, input.protos, frame.proto);
      // Runtime activation IDs (for example "act1") are distinct from
      // prototype names. A transition can bind that ID to this exact frame;
      // only use it when the transition explicitly names the same frame.
      const transition = input.transition;
      const runtimeActivation = transition
        && transition.frameAddress === frame.address
        && isNonEmptyString(transition.activation)
        ? transition.activation.trim()
        : null;
      const name = frame.activation ?? runtimeActivation
        ?? (proto && typeof proto.name === "string" ? proto.name.trim() : "");
      if (name !== request.activation.trim()) {
        return {
          ok: false,
          message: `Frame ${formatAddress(request.frameAddress)} does not belong to activation "${request.activation.trim()}".`,
        };
      }
      return { ok: true, frame, proto };
    }
    return {
      ok: true,
      frame,
      proto: findProtoByAddress(input.proto, input.protos, frame.proto),
    };
  }

  if (isNonEmptyString(request.activation)) {
    const wanted = request.activation.trim();
    let sawNamedProto = false;
    const matches: Array<{ frame: LuaCallInfo; proto: LuaProto | null }> = [];
    for (const frame of frames) {
      const proto = findProtoByAddress(input.proto, input.protos, frame.proto);
      const name = proto && typeof proto.name === "string" ? proto.name.trim() : "";
      if (name) {
        sawNamedProto = true;
        if (name === wanted) matches.push({ frame, proto });
      }
    }
    if (matches.length === 1) return { ok: true, ...matches[0] };
    if (matches.length > 1) {
      return {
        ok: false,
        message: `Activation "${wanted}" matches multiple active frames; select a frame address to disambiguate.`,
      };
    }
    return {
      ok: false,
      message: sawNamedProto
        ? `Activation "${wanted}" is not active at this position.`
        : `Prototype metadata is unavailable to resolve activation "${wanted}".`,
    };
  }

  const current = frames.find((frame) => frame.current) ?? frames[frames.length - 1];
  if (!current) return { ok: false, message: "No Lua frame is active at this position." };
  return {
    ok: true,
    frame: current,
    proto: findProtoByAddress(input.proto, input.protos, current.proto),
  };
}

function unavailableBindingInfo(
  selection: CausalityBindingSelection,
  top: Pick<BindingTargetInfo, "kind" | "label" | "thread" | "frameAddress" | "localName" | "upvalueName">,
  message: string,
): BindingTargetInfo {
  return {
    kind: top.kind,
    label: top.label,
    available: false,
    message,
    frame: null,
    frameAddress: top.frameAddress,
    thread: top.thread,
    proto: null,
    protoAddress: null,
    scope: null,
    register: selection.kind === "register" && isFiniteNumber(selection.register) && selection.register >= 0
      ? selection.register
      : null,
    slot: null,
    slotStatus: "unavailable",
    localName: top.localName,
    localRange: null,
    upvalueName: top.upvalueName,
    currentValue: null,
    currentValueText: "unavailable",
  };
}

function resolveBindingInfo(
  input: CausalityInput,
  override?: CausalityBindingSelection | null,
): BindingTargetInfo | null {
  const selection = resolveBindingSelection(input, override);
  if (!selection) return null;
  const thread = isFiniteNumber(selection.thread)
    ? selection.thread
    : (isFiniteNumber(input.thread) ? input.thread : null);

  if (selection.kind === "register") {
    const register = selection.register;
    const rawLabel = `R${isFiniteNumber(register) ? register : "?"}`;
    if (!isFiniteNumber(register) || !Number.isInteger(register) || register < 0) {
      return unavailableBindingInfo(selection, {
        kind: "register",
        label: rawLabel,
        thread,
        frameAddress: null,
        localName: null,
        upvalueName: null,
      }, "Register must be a non-negative integer.");
    }
    const lookup = selectLuaFrame(input, selection);
    if (!lookup.ok) {
      return unavailableBindingInfo(selection, {
        kind: "register",
        label: rawLabel,
        thread,
        frameAddress: null,
        localName: null,
        upvalueName: null,
      }, lookup.message);
    }
    const { frame, proto } = lookup;
    const scope = deriveFrameOwnerScope({ frame, proto, protos: input.protos, thread });
    const frameAddress = isFiniteNumber(frame.address) ? frame.address : null;
    const protoAddress = isFiniteNumber(frame.proto) ? frame.proto : (proto?.address ?? null);
    const local = findActiveLocalForRegister(proto, frame.pc, register);
    const localName = local?.name ?? null;
    const label = `R${register}${localName ? ` (${localName})` : ""}`;
    let slot: number | null = null;
    let slotStatus: BindingSlotStatus = "unavailable";
    let currentValue: LuaObservedValue | null = null;
    let message = `${label} resolved in ${scope?.label ?? "the active frame"}.`;
    let available = true;

    if (!isFiniteNumber(frame.baseSlot) || !isFiniteNumber(frame.topSlot)) {
      slotStatus = "unavailable";
      message = `The stack window for ${label} is unavailable at this position.`;
    } else if (register >= frame.topSlot - frame.baseSlot) {
      slotStatus = "outside-window";
      message = `${label} is outside the active frame's stack window.`;
    } else {
      const slotNumber = frame.baseSlot + register;
      const rawSlot = listOf(input.snapshot?.stack).find((entry) => entry && entry.slot === slotNumber);
      if (!rawSlot) {
        slotStatus = "not-captured";
        message = `${label} was not captured in the current stack window.`;
      } else {
        slot = slotNumber;
        slotStatus = "captured";
        currentValue = observedFromSlot(rawSlot);
        if (!currentValue) {
          message = `${label} was captured but its typed value could not be read.`;
        }
      }
    }

    return {
      kind: "register",
      label,
      available,
      message,
      frame,
      frameAddress,
      thread,
      proto,
      protoAddress,
      scope,
      register,
      slot,
      slotStatus,
      localName,
      localRange: local ? { startPc: local.startPc, endPc: local.endPc } : null,
      upvalueName: null,
      currentValue,
      currentValueText: currentValue ? formatObservedValue(currentValue) : "unavailable",
    };
  }

  if (selection.kind === "local") {
    const name = typeof selection.local === "string" ? selection.local.trim() : "";
    if (!name) {
      return unavailableBindingInfo(selection, {
        kind: "local",
        label: "local ?",
        thread,
        frameAddress: null,
        localName: null,
        upvalueName: null,
      }, "A local name is required.");
    }
    const lookup = selectLuaFrame(input, selection);
    if (!lookup.ok) {
      return unavailableBindingInfo(selection, {
        kind: "local",
        label: `local ${name}`,
        thread,
        frameAddress: null,
        localName: name,
        upvalueName: null,
      }, lookup.message);
    }
    const { frame, proto } = lookup;
    const scope = deriveFrameOwnerScope({ frame, proto, protos: input.protos, thread });
    const frameAddress = isFiniteNumber(frame.address) ? frame.address : null;
    const protoAddress = isFiniteNumber(frame.proto) ? frame.proto : (proto?.address ?? null);
    const label = `local ${name}`;

    if (!proto) {
      return {
        kind: "local",
        label,
        available: false,
        message: `Prototype metadata for the active frame is unavailable; ${label} cannot be mapped to a register.`,
        frame,
        frameAddress,
        thread,
        proto: null,
        protoAddress,
        scope,
        register: null,
        slot: null,
        slotStatus: "unavailable",
        localName: name,
        localRange: null,
        upvalueName: null,
        currentValue: null,
        currentValueText: "unavailable",
      };
    }

    const local = findActiveRegisterForLocal(proto, frame.pc, name);
    if (!local) {
      return {
        kind: "local",
        label,
        available: false,
        message: `${label} is not active at PC ${frame.pc}.`,
        frame,
        frameAddress,
        thread,
        proto,
        protoAddress,
        scope,
        register: null,
        slot: null,
        slotStatus: "unavailable",
        localName: name,
        localRange: null,
        upvalueName: null,
        currentValue: null,
        currentValueText: "unavailable",
      };
    }

    let slot: number | null = null;
    let slotStatus: BindingSlotStatus = "unavailable";
    let currentValue: LuaObservedValue | null = null;
    let message = `${label} resolves to R${local.register} in ${scope?.label ?? "the active frame"}.`;
    if (!isFiniteNumber(frame.baseSlot) || !isFiniteNumber(frame.topSlot)) {
      slotStatus = "unavailable";
      message = `The stack window for ${label} is unavailable at this position.`;
    } else if (local.register >= frame.topSlot - frame.baseSlot) {
      slotStatus = "outside-window";
      message = `${label} (R${local.register}) is outside the active frame's stack window.`;
    } else {
      const slotNumber = frame.baseSlot + local.register;
      const rawSlot = listOf(input.snapshot?.stack).find((entry) => entry && entry.slot === slotNumber);
      if (!rawSlot) {
        slotStatus = "not-captured";
        message = `${label} resolves to R${local.register}, which was not captured in the current stack window.`;
      } else {
        slot = slotNumber;
        slotStatus = "captured";
        currentValue = observedFromSlot(rawSlot);
        if (!currentValue) message = `${label} was captured but its typed value could not be read.`;
      }
    }

    return {
      kind: "local",
      label,
      available: true,
      message,
      frame,
      frameAddress,
      thread,
      proto,
      protoAddress,
      scope,
      register: local.register,
      slot,
      slotStatus,
      localName: name,
      localRange: { startPc: local.startPc, endPc: local.endPc },
      upvalueName: null,
      currentValue,
      currentValueText: currentValue ? formatObservedValue(currentValue) : "unavailable",
    };
  }

  // Upvalue selection.
  const name = typeof selection.local === "string" ? selection.local.trim() : "";
  if (!name) {
    return unavailableBindingInfo(selection, {
      kind: "upvalue",
      label: "upvalue ?",
      thread,
      frameAddress: null,
      localName: null,
      upvalueName: null,
    }, "An upvalue name is required.");
  }
  const lookup = selectLuaFrame(input, selection);
  if (!lookup.ok) {
    return unavailableBindingInfo(selection, {
      kind: "upvalue",
      label: `upvalue ${name}`,
      thread,
      frameAddress: null,
      localName: null,
      upvalueName: name,
    }, lookup.message);
  }
  const { frame, proto } = lookup;
  const scope = deriveFrameOwnerScope({ frame, proto, protos: input.protos, thread });
  const frameAddress = isFiniteNumber(frame.address) ? frame.address : null;
  const protoAddress = isFiniteNumber(frame.proto) ? frame.proto : (proto?.address ?? null);
  const label = `upvalue ${name}`;
  if (!proto) {
    return {
      kind: "upvalue",
      label,
      available: false,
      message: `Prototype metadata is unavailable to verify ${label}.`,
      frame,
      frameAddress,
      thread,
      proto: null,
      protoAddress,
      scope,
      register: null,
      slot: null,
      slotStatus: "unavailable",
      localName: null,
      localRange: null,
      upvalueName: name,
      currentValue: null,
      currentValueText: "unavailable",
    };
  }
  const declared = listOf(proto.upvalues).some((upvalue) => upvalue && upvalue.name === name);
  if (!declared) {
    return {
      kind: "upvalue",
      label,
      available: false,
      message: `${label} is not declared by prototype ${proto.name?.trim() || formatAddress(proto.address)}.`,
      frame,
      frameAddress,
      thread,
      proto,
      protoAddress,
      scope,
      register: null,
      slot: null,
      slotStatus: "unavailable",
      localName: null,
      localRange: null,
      upvalueName: name,
      currentValue: null,
      currentValueText: "unavailable",
    };
  }
  return {
    kind: "upvalue",
    label,
    available: true,
    message: `${label} is declared by ${scope?.label ?? "the active frame"}; its current value is not captured directly in the snapshot.`,
    frame,
    frameAddress,
    thread,
    proto,
    protoAddress,
    scope,
    register: null,
    slot: null,
    slotStatus: "unavailable",
    localName: null,
    localRange: null,
    upvalueName: name,
    currentValue: null,
    currentValueText: "unavailable",
  };
}

function enrichBindingInfoWithObject(
  info: BindingTargetInfo,
  identity: CausalityObjectIdentity,
): BindingTargetInfo {
  if (!info.currentValue) return info;
  const value = copyObservedValue(info.currentValue);
  if (!value) return info;
  const addressMatches = identity.address !== undefined
    && value.objectAddress !== undefined
    && identity.address === value.objectAddress;
  const idMatches = identity.objectId !== undefined && value.objectId === identity.objectId;
  if ((addressMatches || idMatches) && identity.objectId && value.objectId === undefined) {
    value.objectId = identity.objectId;
  }
  return {
    ...info,
    currentValue: value,
    currentValueText: formatObservedValue(value),
  };
}

/* ------------------------------------------------------------------ */
/* Changes and binding write causality                                 */
/* ------------------------------------------------------------------ */

function registerFromChange(change: LuaChange): number | undefined {
  if (isFiniteNumber(change.register)) return change.register;
  if (change.kind === "register" || change.kind === "binding") {
    const parsed = parseRegisterNumber(change.subject);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

function localNameMatch(want: string | null, change: LuaChange): boolean {
  if (!want) return false;
  if (change.local !== undefined && change.local !== null) {
    return typeof change.local === "string" && change.local === want;
  }
  if (change.kind === "binding" || change.kind === "upvalue") {
    const label = typeof change.label === "string" ? change.label.trim() : "";
    if (!label) return false;
    if (label === want) return true;
    return label === `${want}()` || label.endsWith(` ${want}`) || label.endsWith(` ${want}()`);
  }
  return false;
}

function scopeChangeMatches(change: LuaChange, info: BindingTargetInfo): boolean {
  if (isFiniteNumber(change.thread) && info.thread !== null && change.thread !== info.thread) return false;
  if (isFiniteNumber(change.frameAddress)) {
    if (info.frameAddress === null || change.frameAddress !== info.frameAddress) return false;
  }
  if (typeof change.activation === "string" && change.activation.trim()) {
    if (info.activation === null || change.activation.trim() !== info.activation) return false;
  }
  const proto = (change as LuaChange & { proto?: number }).proto;
  if (isFiniteNumber(proto) && info.protoAddress !== null && proto !== info.protoAddress) return false;
  return true;
}

function changeMatchesBindingTarget(change: LuaChange, info: BindingTargetInfo): boolean {
  if (!change || typeof change !== "object" || typeof change.kind !== "string") return false;
  if (!info.frame || !info.scope) return false;
  if (!scopeChangeMatches(change, info)) return false;

  if (info.kind === "upvalue") {
    if (change.kind !== "upvalue") return false;
    return localNameMatch(info.upvalueName, change);
  }

  if (change.kind === "binding") {
    const changeRegister = registerFromChange(change);
    if (info.localName && localNameMatch(info.localName, change)) {
      if (changeRegister !== undefined && info.register !== null && changeRegister !== info.register) return false;
      return true;
    }
    if (changeRegister !== undefined && info.register !== null && changeRegister === info.register) {
      if (typeof change.local === "string" && change.local && info.localName && change.local !== info.localName) {
        return false;
      }
      return true;
    }
    return false;
  }

  if (change.kind === "register") {
    const changeRegister = registerFromChange(change);
    if (changeRegister !== undefined) {
      return info.register !== null && changeRegister === info.register;
    }
    return info.localName !== null && localNameMatch(info.localName, change);
  }

  return false;
}

function categoryLabel(category: CausalityChangeCategory): string {
  switch (category) {
    case "binding": return "binding change";
    case "field-mutation": return "field mutation";
    case "object-mutation": return "object mutation";
    case "allocation": return "allocation";
    case "free": return "object free";
    default: return "change";
  }
}

function makeChangeMatch(
  change: LuaChange,
  category: CausalityChangeCategory,
  transition: LuaTransition | null,
  identityBasis: HistoryIdentityBasis,
): CausalityChangeMatch {
  const before = copyObservedValue(change.before);
  const after = copyObservedValue(change.after);
  const label = typeof change.label === "string" && change.label.trim()
    ? change.label.trim()
    : (typeof change.kind === "string" ? changeKindLabel(change.kind) : "change");
  const match: CausalityChangeMatch = {
    change,
    category,
    categoryLabel: categoryLabel(category),
    label,
    transitionId: transition && isNonEmptyString(transition.id) ? transition.id : null,
    step: transition && isFiniteNumber(transition.step) ? transition.step : null,
    fromStep: transition && isFiniteNumber(transition.fromStep) ? transition.fromStep : null,
    toStep: transition && isFiniteNumber(transition.toStep) ? transition.toStep : null,
    arrow: formatSafeArrow(before, after),
    identityBasis,
  };
  if (before) match.before = before;
  if (after) match.after = after;
  return match;
}

function bindingTransitionStatus(
  transition: LuaTransition | null,
  info: BindingTargetInfo,
): { status: TransitionMatchStatus; message: string } {
  if (!transition || typeof transition !== "object") {
    return { status: "unavailable", message: "No transition has been observed." };
  }
  if (info.thread !== null && isFiniteNumber(transition.thread) && transition.thread !== info.thread) {
    return {
      status: "thread-mismatch",
      message: `The supplied transition is on thread ${transition.thread}, not thread ${info.thread}.`,
    };
  }
  if (info.frameAddress !== null && isFiniteNumber(transition.frameAddress) && transition.frameAddress !== info.frameAddress) {
    return {
      status: "scope-mismatch",
      message: `The supplied transition belongs to frame ${formatAddress(transition.frameAddress)}, not ${formatAddress(info.frameAddress)}.`,
    };
  }
  const activation = info.activation ?? info.scope?.activation ?? null;
  if (
    activation !== null
    && isNonEmptyString(transition.activation)
    // The proto-name scope label is not a runtime activation ID. When the
    // transition is explicitly bound to the resolved frame, frame identity
    // has already been established and its activation was checked during
    // frame selection.
    && (info.frame?.activation || !(info.frameAddress !== null && transition.frameAddress === info.frameAddress))
    && transition.activation.trim() !== activation
  ) {
    return {
      status: "scope-mismatch",
      message: `The supplied transition belongs to activation "${transition.activation.trim()}", not "${activation}".`,
    };
  }
  if (
    info.protoAddress !== null
    && isFiniteNumber(transition.proto)
    && transition.proto !== info.protoAddress
  ) {
    return {
      status: "scope-mismatch",
      message: `The supplied transition belongs to proto ${formatAddress(transition.proto)}, not ${formatAddress(info.protoAddress)}.`,
    };
  }
  return { status: "matched", message: "The supplied transition matches this binding's frame and activation scope." };
}

function buildBindingCausality(input: CausalityInput, info: BindingTargetInfo): BindingCausality {
  const transition = input.transition && typeof input.transition === "object" ? input.transition : null;
  const transitionCheck = bindingTransitionStatus(transition, info);
  const transitionStatus: TransitionMatchStatus = info.frame ? transitionCheck.status : "unavailable";
  const partial = Boolean(transition && transition.operation === "in-progress");
  const writes: CausalityChangeMatch[] = [];
  const changesArrayAvailable = Boolean(transition && Array.isArray(transition.changes));

  if (info.frame && transition && transitionStatus === "matched") {
    for (const raw of listOf(transition.changes)) {
      if (!raw || typeof raw !== "object" || typeof raw.kind !== "string") continue;
      const change = raw as LuaChange;
      if (changeMatchesBindingTarget(change, info)) {
        writes.push(makeChangeMatch(change, "binding", transition, "scope"));
      }
    }
  }

  const lastWrite = writes.length ? writes[writes.length - 1] : null;
  let writeStatus: BindingWriteStatus;
  let writeMessage: string;

  if (!info.frame) {
    writeStatus = "unavailable";
    writeMessage = `Cannot determine writes for ${info.label}: ${info.message}`;
  } else if (!transition) {
    writeStatus = "transition-unavailable";
    writeMessage = `No transition was supplied; no observed write to ${info.label} at this position.`;
  } else if (transitionStatus !== "matched") {
    writeStatus = "transition-mismatch";
    writeMessage = `${transitionCheck.message} No write to ${info.label} was observed at this position.`;
  } else if (lastWrite) {
    writeStatus = "observed";
    const stepText = lastWrite.step !== null ? ` at step ${lastWrite.step}` : "";
    const opText = transition.opcode ? ` (${transition.opcode})` : "";
    writeMessage = partial
      ? `Observed write so far to ${info.label}${stepText}${opText}: ${lastWrite.arrow}.`
      : `Observed write to ${info.label}${stepText}${opText}: ${lastWrite.arrow}.`;
  } else if (partial) {
    writeStatus = "in-progress";
    writeMessage = `No write to ${info.label} has been observed so far; the operation is still in progress.`;
  } else if (!changesArrayAvailable) {
    writeStatus = "not-observed";
    writeMessage = `No observed write to ${info.label} at this position; the transition's change list is unavailable or malformed.`;
  } else {
    writeStatus = "not-observed";
    writeMessage = `No observed write to ${info.label} at this position.`;
    if (transition.changesTruncated) {
      writeMessage += " The transition's change list is truncated, so an earlier write may be missing.";
    }
  }

  const after = lastWrite?.after ?? null;
  const afterMatchesCurrent = after && info.currentValue
    ? compareObservedValues(after, info.currentValue)
    : null;

  return {
    kind: info.kind,
    label: info.label,
    available: info.available,
    message: info.message,
    register: info.register,
    slot: info.slot,
    slotStatus: info.slotStatus,
    localName: info.localName,
    localRange: info.localRange,
    upvalueName: info.upvalueName,
    frameAddress: info.frameAddress,
    thread: info.thread,
    protoAddress: info.protoAddress,
    scope: info.scope,
    currentValue: info.currentValue,
    currentValueText: info.currentValueText,
    transitionStatus,
    partial,
    writes,
    lastWrite,
    writeStatus,
    writeMessage,
    afterMatchesCurrent,
  };
}

/* ------------------------------------------------------------------ */
/* Object target resolution                                            */
/* ------------------------------------------------------------------ */

type ObjectTargetInfo = {
  identity: CausalityObjectIdentity | null;
  inspection: LuaObjectInspection | null;
  inspectionStatus: ObjectInspectionStatus;
  inspectionSupplied: boolean;
  fieldKey: string | number | null;
  source: "selection" | "binding" | "inspection" | "none";
  objectRequested: boolean;
  message: string;
};

function inspectionIdentity(inspection: LuaObjectInspection | null | undefined): {
  objectId?: string;
  address?: number;
  valid: boolean;
} {
  if (!inspection || typeof inspection !== "object") return { valid: false };
  const objectId = isNonEmptyString(inspection.objectId) ? inspection.objectId : undefined;
  const address = isFiniteNumber(inspection.address) ? inspection.address : undefined;
  return {
    ...(objectId !== undefined ? { objectId } : {}),
    ...(address !== undefined ? { address } : {}),
    valid: objectId !== undefined || address !== undefined,
  };
}

function matchInspection(
  request: { objectId?: string; address?: number },
  inspection: LuaObjectInspection | null,
): { status: ObjectInspectionStatus; inspection: LuaObjectInspection | null } {
  if (!inspection) return { status: "not-supplied", inspection: null };
  const id = inspectionIdentity(inspection);
  if (!id.valid) return { status: "mismatched", inspection: null };
  const idConflict = request.objectId !== undefined && id.objectId !== undefined && request.objectId !== id.objectId;
  const addrConflict = request.address !== undefined && id.address !== undefined && request.address !== id.address;
  const idMatch = request.objectId !== undefined && id.objectId !== undefined && request.objectId === id.objectId;
  const addrMatch = request.address !== undefined && id.address !== undefined && request.address === id.address;
  if (idConflict || addrConflict || (!idMatch && !addrMatch)) {
    return { status: "mismatched", inspection: null };
  }
  return { status: "matched", inspection };
}

function observedValueMatchesIdentity(
  value: LuaObservedValue | null | undefined,
  identity: CausalityObjectIdentity,
  allowAddress: boolean,
): boolean {
  if (!value) return false;
  const explicitId = isNonEmptyString(value.objectId) ? value.objectId : undefined;
  if (identity.objectId) {
    if (explicitId !== undefined) return explicitId === identity.objectId;
    if (!allowAddress) return false;
    return identity.address !== undefined
      && isFiniteNumber(value.objectAddress)
      && value.objectAddress === identity.address;
  }
  if (!allowAddress || identity.address === undefined) return false;
  return isFiniteNumber(value.objectAddress) && value.objectAddress === identity.address;
}

function bindingChangeReferencesObject(
  change: LuaChange,
  identity: CausalityObjectIdentity,
  allowAddress: boolean,
): boolean {
  if (!change || typeof change !== "object") return false;
  if (isNonEmptyString(change.objectId) && identity.objectId && change.objectId === identity.objectId) {
    return true;
  }
  if (observedValueMatchesIdentity(change.before, identity, allowAddress)) return true;
  if (observedValueMatchesIdentity(change.after, identity, allowAddress)) return true;
  if (identity.objectId && change.subject === identity.objectId) return true;
  return false;
}

function changeExplicitObjectIds(change: LuaChange): string[] {
  const ids: string[] = [];
  if (isNonEmptyString(change.objectId)) ids.push(change.objectId);
  if (isNonEmptyString(change.before?.objectId)) ids.push(change.before!.objectId!);
  if (isNonEmptyString(change.after?.objectId)) ids.push(change.after!.objectId!);
  return ids;
}

function objectChangeMatchesIdentity(
  change: LuaChange,
  identity: CausalityObjectIdentity,
  allowAddress: boolean,
): boolean {
  if (!change || typeof change !== "object") return false;
  const explicitIds = changeExplicitObjectIds(change);
  if (identity.objectId) {
    if (explicitIds.length) return explicitIds.includes(identity.objectId);
    if (typeof change.subject === "string" && change.subject === identity.objectId) return true;
    if (typeof change.subject === "string" && change.subject.trim() === identity.objectId) return true;
    if (!allowAddress || identity.address === undefined) return false;
    if (typeof change.subject === "number" || typeof change.subject === "string") {
      if (subjectMatchesAddress(change.subject, identity.address)) return true;
    }
    if (change.before && isFiniteNumber(change.before.objectAddress) && change.before.objectAddress === identity.address) return true;
    if (change.after && isFiniteNumber(change.after.objectAddress) && change.after.objectAddress === identity.address) return true;
    return false;
  }
  if (!allowAddress || identity.address === undefined) return false;
  if (typeof change.subject === "number" || typeof change.subject === "string") {
    if (subjectMatchesAddress(change.subject, identity.address)) return true;
  }
  if (change.before && isFiniteNumber(change.before.objectAddress) && change.before.objectAddress === identity.address) return true;
  if (change.after && isFiniteNumber(change.after.objectAddress) && change.after.objectAddress === identity.address) return true;
  return false;
}

function objectIdentityBasis(change: LuaChange, identity: CausalityObjectIdentity): HistoryIdentityBasis {
  if (identity.objectId) {
    const ids = changeExplicitObjectIds(change);
    if (ids.includes(identity.objectId)) return "object-id";
    if (typeof change.subject === "string" && change.subject.trim() === identity.objectId) return "object-id";
  }
  return "address";
}

function bindingObjectBasis(change: LuaChange, identity: CausalityObjectIdentity): HistoryIdentityBasis {
  if (identity.objectId) {
    if (isNonEmptyString(change.objectId) && change.objectId === identity.objectId) return "object-id";
    if (change.before?.objectId === identity.objectId) return "object-id";
    if (change.after?.objectId === identity.objectId) return "object-id";
    if (change.subject === identity.objectId) return "object-id";
  }
  return "address";
}

function classifyChangeForObject(
  change: LuaChange,
  identity: CausalityObjectIdentity,
  fieldKey: string | number | null,
  allowAddress: boolean,
): { category: CausalityChangeCategory; basis: HistoryIdentityBasis } | null {
  if (!change || typeof change !== "object" || typeof change.kind !== "string") return null;
  if (change.kind === "object") {
    if (!objectChangeMatchesIdentity(change, identity, allowAddress)) return null;
    const isField = fieldKey !== null && changeMatchesField(change, fieldKey);
    return {
      category: isField ? "field-mutation" : "object-mutation",
      basis: objectIdentityBasis(change, identity),
    };
  }
  if (change.kind === "allocation" || change.kind === "free") {
    if (!objectChangeMatchesIdentity(change, identity, allowAddress)) return null;
    return { category: change.kind, basis: objectIdentityBasis(change, identity) };
  }
  if (change.kind === "register" || change.kind === "binding" || change.kind === "upvalue") {
    if (!bindingChangeReferencesObject(change, identity, allowAddress)) return null;
    return { category: "binding", basis: bindingObjectBasis(change, identity) };
  }
  return null;
}

function makeIdentity(params: {
  objectId?: string;
  address?: number;
  kind: string | null;
  label: string | null;
  source: CausalityObjectIdentity["source"];
  inspectionStatus: ObjectInspectionStatus;
  inspection: LuaObjectInspection | null;
  currentValue: LuaObservedValue | null;
}): CausalityObjectIdentity {
  const objectId = params.objectId;
  const address = params.address;
  const kind = params.kind && params.kind.trim() ? params.kind.trim() : null;
  const inspectionLabel = params.label && params.label.trim() ? params.label.trim() : null;
  const fallbackLabel = `${kind ?? "object"} ${objectId ?? (address !== undefined ? formatAddress(address) : "identity unavailable")}`;
  const current = copyObservedValue(params.currentValue);
  if (current) {
    if (objectId && current.objectId === undefined) current.objectId = objectId;
    if (address !== undefined && current.objectAddress === undefined) current.objectAddress = address;
  }
  const freedStep = params.inspection?.gc?.freedStep;
  return {
    ...(objectId !== undefined ? { objectId } : {}),
    ...(address !== undefined ? { address } : {}),
    key: objectId !== undefined ? `id:${objectId}` : (address !== undefined ? `addr:${address}` : null),
    label: inspectionLabel ?? fallbackLabel,
    kind,
    source: params.source,
    inspectionStatus: params.inspectionStatus,
    inspectionAvailable: Boolean(params.inspection),
    inspectionTruncated: Boolean(params.inspection?.truncated),
    ...(isFiniteNumber(freedStep) && freedStep > 0 ? { freedStep } : {}),
    currentValue: current,
    currentValueText: current ? formatObservedValue(current) : "unavailable",
  };
}

function resolveObjectTarget(
  input: CausalityInput,
  binding: BindingTargetInfo | null,
  override?: CausalityObjectSelection | CausalityFieldSelection | null,
): ObjectTargetInfo {
  const fieldKey = resolveFieldKey(input, override);
  const explicit = resolveExplicitObjectIdentifiers(input, override);
  const objectRequested = Boolean(override || explicit || hasObjectIntent(input));
  const rawInspection = input.inspection && typeof input.inspection === "object" ? input.inspection : null;
  const inspectionSupplied = input.inspection !== undefined && input.inspection !== null;
  const bindingValue = binding?.currentValue ?? null;

  let identity: CausalityObjectIdentity | null = null;
  let matchedInspection: LuaObjectInspection | null = null;
  let inspectionStatus: ObjectInspectionStatus = inspectionSupplied ? "mismatched" : "not-supplied";
  let source: ObjectTargetInfo["source"] = "none";
  let message = "No object identity is available for the current selection.";

  const resolveInspectionFor = (request: { objectId?: string; address?: number }): void => {
    if (!inspectionSupplied) {
      inspectionStatus = "not-supplied";
      matchedInspection = null;
      return;
    }
    if (!rawInspection) {
      inspectionStatus = "mismatched";
      matchedInspection = null;
      return;
    }
    const match = matchInspection(request, rawInspection);
    inspectionStatus = match.status;
    matchedInspection = match.inspection;
  };

  if (explicit) {
    source = "selection";
    resolveInspectionFor(explicit);
    const selectedInspection = matchedInspection as LuaObjectInspection | null;
    const inspectionIds = selectedInspection ? inspectionIdentity(selectedInspection) : { valid: false };
    const objectId = explicit.objectId ?? inspectionIds.objectId;
    const address = explicit.address ?? inspectionIds.address;
    const bindingSameObject: boolean = Boolean(bindingValue
      && ((objectId !== undefined && bindingValue.objectId === objectId)
        || (address !== undefined && bindingValue.objectAddress === address)));
    const currentValue: LuaObservedValue | null = bindingSameObject && bindingValue
      ? bindingValue
      : selectedInspection?.value ?? null;
    identity = makeIdentity({
      ...(objectId !== undefined ? { objectId } : {}),
      ...(address !== undefined ? { address } : {}),
      kind: selectedInspection?.kind ?? rawInspection?.kind ?? null,
      label: selectedInspection?.label ?? null,
      source,
      inspectionStatus,
      inspection: selectedInspection,
      currentValue,
    });
    message = `Object ${identity.label} was selected.`;
  } else {
    const fromBinding: { objectId?: string; address?: number } | null = bindingValue && (
      isNonEmptyString(bindingValue.objectId) || isFiniteNumber(bindingValue.objectAddress)
    )
      ? {
        ...(isNonEmptyString(bindingValue.objectId) ? { objectId: bindingValue.objectId } : {}),
        ...(isFiniteNumber(bindingValue.objectAddress) ? { address: bindingValue.objectAddress } : {}),
      }
      : null;

    if (fromBinding) {
      source = "binding";
      resolveInspectionFor(fromBinding);
      const selectedInspection = matchedInspection as LuaObjectInspection | null;
      const inspectionIds = selectedInspection ? inspectionIdentity(selectedInspection) : { valid: false };
      const objectId = fromBinding.objectId ?? inspectionIds.objectId;
      const address = fromBinding.address ?? inspectionIds.address;
      identity = makeIdentity({
        ...(objectId !== undefined ? { objectId } : {}),
        ...(address !== undefined ? { address } : {}),
        kind: selectedInspection?.kind ?? bindingValue?.tag ?? null,
        label: selectedInspection?.label ?? null,
        source,
        inspectionStatus,
        inspection: selectedInspection,
        currentValue: bindingValue,
      });
      message = `Object ${identity.label} is held by ${binding?.label ?? "the selected binding"}.`;
    } else if (!binding && rawInspection) {
      const ids = inspectionIdentity(rawInspection);
      if (ids.valid) {
        source = "inspection";
        inspectionStatus = "matched";
        matchedInspection = rawInspection;
        identity = makeIdentity({
          ...(ids.objectId !== undefined ? { objectId: ids.objectId } : {}),
          ...(ids.address !== undefined ? { address: ids.address } : {}),
          kind: rawInspection.kind ?? null,
          label: rawInspection.label ?? null,
          source,
          inspectionStatus,
          inspection: rawInspection,
          currentValue: rawInspection.value ?? null,
        });
        message = `Object ${identity.label} was taken from the supplied object inspection.`;
      } else if (inspectionSupplied) {
        inspectionStatus = "mismatched";
        message = "The supplied object inspection has no valid object identity.";
      }
    } else if (inspectionSupplied && !rawInspection) {
      inspectionStatus = "mismatched";
      message = "The supplied object inspection is malformed or unavailable.";
    }
  }

  return {
    identity,
    inspection: matchedInspection,
    inspectionStatus,
    inspectionSupplied,
    fieldKey,
    source,
    objectRequested,
    message,
  };
}

/* ------------------------------------------------------------------ */
/* Alias discovery                                                     */
/* ------------------------------------------------------------------ */

function normalizeRelationship(value: unknown): LuaObjectRef["relationship"] {
  if (
    value === "root" || value === "strong" || value === "weak" || value === "ephemeron"
    || value === "capture" || value === "metatable" || value === "prototype" || value === "field"
  ) {
    return value;
  }
  return "strong";
}

function refMatchesIdentity(
  ref: LuaObjectRef,
  identity: CausalityObjectIdentity,
  allowAddress: boolean,
): boolean {
  if (!ref || typeof ref !== "object") return false;
  if (identity.objectId) {
    if (isNonEmptyString(ref.objectId)) return ref.objectId === identity.objectId;
    if (!allowAddress || identity.address === undefined) return false;
    return isFiniteNumber(ref.address) && ref.address === identity.address;
  }
  if (!allowAddress || identity.address === undefined) return false;
  return isFiniteNumber(ref.address) && ref.address === identity.address;
}

function buildAliases(
  input: CausalityInput,
  objectInfo: ObjectTargetInfo,
  binding: BindingTargetInfo | null,
): CausalityAlias[] {
  const identity = objectInfo.identity;
  if (!identity) return [];
  const aliases: CausalityAlias[] = [];
  const seen = new Set<string>();
  const add = (alias: CausalityAlias) => {
    if (seen.has(alias.id)) return;
    seen.add(alias.id);
    aliases.push(alias);
  };

  const snapshot = input.snapshot;
  const stack = listOf(snapshot?.stack);
  const frames = listOf(snapshot?.callInfos)
    .filter((frame): frame is LuaCallInfo => Boolean(frame && typeof frame === "object" && frame.isLua));

  for (const frame of frames) {
    if (!isFiniteNumber(frame.baseSlot) || !isFiniteNumber(frame.topSlot)) continue;
    const proto = findProtoByAddress(input.proto, input.protos, frame.proto);
    const scope = deriveFrameOwnerScope({
      frame,
      proto,
      protos: input.protos,
      thread: isFiniteNumber(input.thread) ? input.thread : null,
    });
    for (const rawSlot of stack) {
      if (!rawSlot || typeof rawSlot !== "object" || !isFiniteNumber(rawSlot.slot)) continue;
      if (rawSlot.slot < frame.baseSlot || rawSlot.slot >= frame.topSlot) continue;
      const register = rawSlot.slot - frame.baseSlot;
      const value = observedFromSlot(rawSlot);
      if (!value) continue;
      let matches = false;
      if (identity.objectId && isNonEmptyString(value.objectId)) {
        matches = value.objectId === identity.objectId;
      }
      if (!matches && identity.address !== undefined && isFiniteNumber(value.objectAddress)) {
        matches = value.objectAddress === identity.address;
      }
      if (!matches) continue;
      if (identity.objectId && value.objectId === undefined && identity.address !== undefined
        && value.objectAddress === identity.address) {
        value.objectId = identity.objectId;
      }
      const local = findActiveLocalForRegister(proto, frame.pc, register);
      const localName = local?.name ?? null;
      const selected = Boolean(binding && binding.kind !== "upvalue"
        && binding.frameAddress !== null
        && binding.frameAddress === frame.address
        && (
          binding.register !== null
            ? binding.register === register
            : (binding.localName !== null && binding.localName === localName)
        ));
      const stackAddress = isFiniteNumber(rawSlot.address) ? rawSlot.address : undefined;
      add({
        id: `register:${isFiniteNumber(frame.address) ? frame.address : "frame"}:${register}`,
        kind: localName ? "local" : "register",
        label: `R${register}${localName ? ` (${localName})` : ""}`,
        relationship: "register",
        source: scope?.label ?? `frame ${formatAddress(frame.address)}`,
        ...(isFiniteNumber(frame.address) ? { frameAddress: frame.address } : {}),
        ...(scope?.activation ? { activation: scope.activation } : {}),
        ...(isFiniteNumber(frame.proto) ? { protoAddress: frame.proto } : {}),
        register,
        ...(localName ? { local: localName } : {}),
        slot: rawSlot.slot,
        ...(stackAddress !== undefined ? { stackAddress } : {}),
        value,
        valueText: formatObservedValue(value),
        selected,
        live: true,
        weak: false,
        ephemeron: false,
      });
    }
  }

  const openUpvalues = listOf(snapshot?.openUpvalues);
  for (const open of openUpvalues) {
    if (!open || typeof open !== "object") continue;
    const matchingSlot = stack.find((entry) => {
      if (!entry || typeof entry !== "object") return false;
      if (isFiniteNumber(open.stackAddress) && isFiniteNumber(entry.address) && entry.address === open.stackAddress) {
        return true;
      }
      return isFiniteNumber(open.slot) && entry.slot === open.slot;
    });
    if (!matchingSlot) continue;
    const value = observedFromSlot(matchingSlot);
    if (!value) continue;
    let matches = false;
    if (identity.objectId && isNonEmptyString(value.objectId)) matches = value.objectId === identity.objectId;
    if (!matches && identity.address !== undefined && isFiniteNumber(value.objectAddress)) {
      matches = value.objectAddress === identity.address;
    }
    if (!matches) continue;
    if (identity.objectId && value.objectId === undefined && identity.address !== undefined
      && value.objectAddress === identity.address) {
      value.objectId = identity.objectId;
    }
    const slotAddress = isFiniteNumber(matchingSlot.address) ? matchingSlot.address : undefined;
    add({
      id: `upvalue:${isFiniteNumber(open.address) ? open.address : (isFiniteNumber(open.stackAddress) ? open.stackAddress : open.slot)}`,
      kind: "upvalue",
      label: `open upvalue ${isFiniteNumber(open.address) ? formatAddress(open.address) : "capture"}`,
      relationship: "upvalue",
      source: `open upvalue capturing stack slot ${isFiniteNumber(open.slot) ? open.slot : matchingSlot.slot}`,
      ...(isFiniteNumber(open.address) ? { upvalueAddress: open.address } : {}),
      ...(isFiniteNumber(open.slot) ? { slot: open.slot } : {}),
      ...(slotAddress !== undefined ? { stackAddress: slotAddress, objectAddress: identity.address } : {}),
      value,
      valueText: formatObservedValue(value),
      selected: false,
      live: true,
      weak: false,
      ephemeron: false,
    });
  }

  if (objectInfo.inspection) {
    const incoming = listOf(objectInfo.inspection.incoming);
    for (const [index, rawRef] of incoming.entries()) {
      if (!rawRef || typeof rawRef !== "object") continue;
      const ref = rawRef as LuaObjectRef;
      const relationship = normalizeRelationship(ref.relationship);
      const label = isNonEmptyString(ref.label)
        ? ref.label.trim()
        : (isNonEmptyString(ref.objectId)
          ? ref.objectId
          : (isFiniteNumber(ref.address) ? formatAddress(ref.address) : "object"));
      const source = isNonEmptyString(ref.source) ? ref.source.trim() : "incoming reference";
      const value = copyObservedValue(ref.value);
      add({
        id: `object:incoming:${ref.objectId ?? ref.address ?? index}:${relationship}:${source}`,
        kind: "object",
        label,
        relationship,
        source,
        ...(isNonEmptyString(ref.objectId) ? { objectId: ref.objectId } : {}),
        ...(isFiniteNumber(ref.address) ? { objectAddress: ref.address } : {}),
        ...(value ? { value, valueText: formatObservedValue(value) } : { valueText: "unavailable" }),
        selected: false,
        live: true,
        weak: relationship === "weak",
        ephemeron: relationship === "ephemeron",
      });
    }

    const references = listOf(objectInfo.inspection.references);
    for (const [index, rawRef] of references.entries()) {
      if (!rawRef || typeof rawRef !== "object") continue;
      const ref = rawRef as LuaObjectRef;
      if (!refMatchesIdentity(ref, identity, true)) continue;
      const relationship = normalizeRelationship(ref.relationship);
      const label = isNonEmptyString(ref.label)
        ? ref.label.trim()
        : (isNonEmptyString(ref.objectId)
          ? ref.objectId
          : (isFiniteNumber(ref.address) ? formatAddress(ref.address) : "object"));
      const source = isNonEmptyString(ref.source) ? ref.source.trim() : "self reference";
      const value = copyObservedValue(ref.value);
      add({
        id: `object:self:${ref.objectId ?? ref.address ?? index}:${relationship}:${source}`,
        kind: "object",
        label,
        relationship,
        source,
        ...(isNonEmptyString(ref.objectId) ? { objectId: ref.objectId } : {}),
        ...(isFiniteNumber(ref.address) ? { objectAddress: ref.address } : {}),
        ...(value ? { value, valueText: formatObservedValue(value) } : { valueText: "unavailable" }),
        selected: false,
        live: true,
        weak: relationship === "weak",
        ephemeron: relationship === "ephemeron",
      });
    }
  }

  return aliases;
}

/* ------------------------------------------------------------------ */
/* Object and field causality                                          */
/* ------------------------------------------------------------------ */

function objectTransitionStatus(
  input: CausalityInput,
  transition: LuaTransition | null,
): { status: TransitionMatchStatus; message: string } {
  if (!transition || typeof transition !== "object") {
    return { status: "unavailable", message: "No transition has been supplied." };
  }
  const thread = isFiniteNumber(input.thread) ? input.thread : null;
  if (thread !== null && isFiniteNumber(transition.thread) && transition.thread !== thread) {
    return {
      status: "thread-mismatch",
      message: `The supplied transition is on thread ${transition.thread}, not thread ${thread}.`,
    };
  }
  return { status: "matched", message: "The supplied transition is applicable to this position." };
}

function findInspectionEntry(
  inspection: LuaObjectInspection | null,
  key: string | number,
): LuaObjectInspection["entries"] extends Array<infer T> | undefined ? T | null : never {
  if (!inspection) return null;
  for (const entry of listOf(inspection.entries)) {
    if (!entry || typeof entry !== "object" || !entry.key) continue;
    const parsed = entryKeyValue(entry.key);
    if (parsed.ok && sameFieldKey(parsed.key, key)) return entry;
  }
  return null;
}

function buildFieldProvenance(input: CausalityInput, objectInfo: ObjectTargetInfo): FieldProvenance | null {
  const key = objectInfo.fieldKey;
  if (key === null) return null;
  const identity = objectInfo.identity;
  const keyLabel = formatKeyLabel(key);
  const transition = input.transition && typeof input.transition === "object" ? input.transition : null;
  const transitionCheck = objectTransitionStatus(input, transition);
  const transitionStatus = transitionCheck.status;
  const partial = Boolean(transition && transition.operation === "in-progress");
  const matches: CausalityChangeMatch[] = [];

  if (identity && transition && transitionStatus === "matched") {
    for (const raw of listOf(transition.changes)) {
      if (!raw || typeof raw !== "object" || typeof raw.kind !== "string") continue;
      const change = raw as LuaChange;
      const classified = classifyChangeForObject(change, identity, key, true);
      if (!classified) continue;
      matches.push(makeChangeMatch(change, classified.category, transition, classified.basis));
    }
  }

  const mutations = matches.filter((match) => match.category === "field-mutation");
  const otherMutations = matches.filter((match) => match.category === "object-mutation");
  const bindings = matches.filter((match) => match.category === "binding");
  const otherChanges = matches.filter((match) => match.category === "allocation" || match.category === "free");
  const lastMutation = mutations.length ? mutations[mutations.length - 1] : null;

  let fieldFound = false;
  let observedValue: LuaObservedValue | null = null;
  if (identity && objectInfo.inspection) {
    const entry = findInspectionEntry(objectInfo.inspection, key);
    if (entry) {
      fieldFound = true;
      observedValue = copyObservedValue(entry.value);
    }
  }

  let status: FieldProvenanceStatus;
  if (!identity) status = "object-unavailable";
  else if (lastMutation) status = "mutated";
  else if (identity.inspectionStatus !== "matched") status = "unverified";
  else if (fieldFound) status = "not-observed";
  else status = "field-not-in-inspection";

  const objectName = identity?.label ?? "the selected object";
  const fieldText = `field ${keyLabel}`;
  let message: string;
  if (status === "object-unavailable") {
    message = `Cannot explain ${fieldText}: no object identity or matching inspection is available at this position.`;
  } else if (status === "mutated" && lastMutation) {
    const stepText = lastMutation.step !== null ? ` at step ${lastMutation.step}` : "";
    const countText = mutations.length > 1 ? ` (latest of ${mutations.length} observed mutations)` : "";
    message = partial
      ? `Observed mutation so far to ${fieldText} on ${objectName}${stepText}: ${lastMutation.arrow}${countText}.`
      : `Field ${keyLabel} on ${objectName} was mutated${stepText}: ${lastMutation.arrow}${countText}.`;
  } else if (status === "not-observed") {
    const currentText = observedValue
      ? `current value is ${formatObservedValue(observedValue)}`
      : "current value is unavailable";
    if (partial) {
      message = `No mutation to ${fieldText} on ${objectName} has been observed so far; the operation is still in progress.`;
    } else if (!transition) {
      message = `No transition was supplied; no observed mutation to ${fieldText} on ${objectName} at this position; ${currentText}.`;
    } else if (transitionStatus !== "matched") {
      message = `${transitionCheck.message} No observed mutation to ${fieldText} on ${objectName} at this position; ${currentText}.`;
    } else {
      message = `No observed mutation to ${fieldText} on ${objectName} at this position; ${currentText}.`;
    }
  } else if (status === "field-not-in-inspection") {
    message = `Field ${keyLabel} was not found in the current inspection of ${objectName}, and no mutation to it was observed at this position.`;
  } else {
    message = `No observed mutation to ${fieldText} on ${objectName} at this position; the current field value could not be verified because a matching object inspection is unavailable.`;
  }

  const after = lastMutation?.after ?? null;
  const afterMatchesCurrent = lastMutation && observedValue
    ? compareObservedValues(after, observedValue)
    : null;

  return {
    key,
    keyLabel,
    object: identity,
    status,
    message,
    transitionStatus,
    partial,
    fieldFound,
    observedValue,
    observedValueText: observedValue ? formatObservedValue(observedValue) : null,
    mutations,
    otherMutations,
    bindings,
    otherChanges,
    lastMutation,
    before: lastMutation?.before ?? null,
    after,
    arrow: lastMutation?.arrow ?? null,
    afterMatchesCurrent,
  };
}

function buildObjectCausality(
  input: CausalityInput,
  objectInfo: ObjectTargetInfo,
  aliases: CausalityAlias[],
): ObjectCausality | null {
  const identity = objectInfo.identity;
  if (!identity) return null;
  const transition = input.transition && typeof input.transition === "object" ? input.transition : null;
  const transitionCheck = objectTransitionStatus(input, transition);
  const partial = Boolean(transition && transition.operation === "in-progress");
  const changes: CausalityChangeMatch[] = [];

  if (transition && transitionCheck.status === "matched") {
    for (const raw of listOf(transition.changes)) {
      if (!raw || typeof raw !== "object" || typeof raw.kind !== "string") continue;
      const change = raw as LuaChange;
      const classified = classifyChangeForObject(change, identity, objectInfo.fieldKey, true);
      if (!classified) continue;
      changes.push(makeChangeMatch(change, classified.category, transition, classified.basis));
    }
  }

  const lastChange = changes.length ? changes[changes.length - 1] : null;
  const mutationChanges = changes.filter((match) => match.category === "field-mutation" || match.category === "object-mutation");
  const lastMutation = mutationChanges.length ? mutationChanges[mutationChanges.length - 1] : null;

  let message: string;
  if (lastChange) {
    const stepText = lastChange.step !== null ? ` at step ${lastChange.step}` : "";
    const fieldText = typeof lastChange.change.field === "string" && lastChange.change.field
      ? ` ${lastChange.change.field}`
      : "";
    if (lastChange.category === "binding") {
      message = `Last observed change to references of ${identity.label}${stepText}: ${lastChange.categoryLabel} ${lastChange.arrow}.`;
    } else {
      message = `Last observed change to ${identity.label}${stepText}: ${lastChange.categoryLabel}${fieldText} ${lastChange.arrow}.`;
    }
    if (partial) message = `Observed so far — ${message}`;
  } else if (!transition) {
    message = `No transition was supplied; no changes to ${identity.label} were observed at this position.`;
  } else if (transitionCheck.status !== "matched") {
    message = `${transitionCheck.message} No changes to ${identity.label} were observed at this position.`;
  } else if (partial) {
    message = `No changes to ${identity.label} have been observed so far; the operation is still in progress.`;
  } else {
    message = `No observed changes to ${identity.label} at this position.`;
  }

  const otherAliases = aliases.filter((alias) => !alias.selected);
  let aliasMessage: string;
  if (otherAliases.length === 0) {
    aliasMessage = `No other live aliases reference ${identity.label} in the supplied state.`;
  } else {
    const names = otherAliases.map((alias) => alias.label).join(", ");
    aliasMessage = `${otherAliases.length} other live alias${otherAliases.length === 1 ? "" : "es"} reference ${identity.label}: ${names}.`;
  }
  if (identity.objectId && identity.address === undefined) {
    aliasMessage += " The object address is unavailable, so live stack slots could not be matched by address.";
  }

  return {
    identity,
    transitionStatus: transitionCheck.status,
    partial,
    changes,
    lastMutation,
    lastChange,
    aliases,
    aliasMessage,
    message,
  };
}

/* ------------------------------------------------------------------ */
/* Recent-write history                                                */
/* ------------------------------------------------------------------ */

function crossStepBindingVerified(transition: LuaTransition, info: BindingTargetInfo): boolean {
  const scope = info.scope;
  if (!scope || !scope.stable) return false;
  if (!scope.activation || scope.protoAddress === null || scope.frameAddress === null) return false;
  if (!isNonEmptyString(transition.activation) || transition.activation.trim() !== scope.activation) return false;
  if (!isFiniteNumber(transition.proto) || transition.proto !== scope.protoAddress) return false;
  if (!isFiniteNumber(transition.frameAddress) || transition.frameAddress !== scope.frameAddress) return false;
  return true;
}

function buildRecentWriteHistory(
  input: CausalityInput,
  binding: BindingTargetInfo | null,
  objectInfo: ObjectTargetInfo,
): RecentWriteHistory {
  const limit = normalizeHistoryLimit(input.historyLimit);
  let scope: RecentWriteHistory["scope"] = "none";
  if (binding) scope = "binding";
  else if (objectInfo.identity && objectInfo.fieldKey !== null) scope = "field";
  else if (objectInfo.identity) scope = "object";

  const base: RecentWriteHistory = {
    scope,
    available: false,
    limit,
    entries: [],
    totalMatched: 0,
    truncated: false,
    partial: false,
    identityLimited: false,
    transitionsConsidered: 0,
    transitionsSkipped: 0,
    transitionsMalformed: 0,
    message: "",
  };

  if (input.includeHistory === false) {
    return {
      ...base,
      unavailableReason: "Recent-write history was disabled by the caller.",
      message: "Recent-write history is disabled.",
    };
  }
  if (scope === "none") {
    return {
      ...base,
      unavailableReason: "No binding, field, or object target is available for history.",
      message: "Recent-write history is unavailable because no target was resolved.",
    };
  }

  const rawRecent = Array.isArray(input.recentTransitions) ? input.recentTransitions : [];
  const currentTransition = input.transition && typeof input.transition === "object" ? input.transition : null;
  const sequence: LuaTransition[] = [];
  const seenIds = new Set<string>();
  const seenObjects = new Set<object>();
  let malformed = 0;

  const addTransition = (raw: unknown): void => {
    if (!raw || typeof raw !== "object") {
      malformed += 1;
      return;
    }
    const transition = raw as LuaTransition;
    if (isNonEmptyString(transition.id)) {
      if (seenIds.has(transition.id)) return;
      seenIds.add(transition.id);
    } else {
      if (seenObjects.has(transition)) return;
      seenObjects.add(transition);
    }
    sequence.push(transition);
  };

  for (const raw of rawRecent) addTransition(raw);
  if (currentTransition) addTransition(currentTransition);

  if (sequence.length === 0) {
    return {
      ...base,
      transitionsMalformed: malformed,
      unavailableReason: "No transitions were supplied for recent-write history.",
      message: "Recent-write history is unavailable: no transitions were supplied.",
    };
  }

  if (scope === "binding" && (!binding || !binding.frame || !binding.scope)) {
    return {
      ...base,
      available: true,
      identityLimited: true,
      transitionsSkipped: sequence.length,
      transitionsMalformed: malformed,
      unavailableReason: "Binding scope could not be resolved for recent-write history.",
      message: `Recent-write history cannot link transitions because ${binding?.message ?? "the binding scope is unavailable"}`,
    };
  }

  const currentId = currentTransition && isNonEmptyString(currentTransition.id) ? currentTransition.id : null;
  const isCurrentTransition = (transition: LuaTransition): boolean => Boolean(
    currentTransition && (transition === currentTransition || (currentId !== null && transition.id === currentId)),
  );
  const inputThread = isFiniteNumber(input.thread) ? input.thread : null;
  const currentThread = inputThread ?? (
    currentTransition && isFiniteNumber(currentTransition.thread) ? currentTransition.thread : null
  );
  const targetThread = scope === "binding" && binding
    ? (binding.thread ?? currentThread)
    : currentThread;

  const entriesChronological: CausalityHistoryEntry[] = [];
  let considered = 0;
  let skipped = 0;
  let partial = false;
  let identityLimited = false;

  for (const transition of sequence) {
    const current = isCurrentTransition(transition);
    if (targetThread !== null && isFiniteNumber(transition.thread) && transition.thread !== targetThread) {
      skipped += 1;
      continue;
    }

    if (scope === "binding" && binding) {
      const transitionCheck = bindingTransitionStatus(transition, binding);
      if (transitionCheck.status !== "matched") {
        skipped += 1;
        continue;
      }
      if (!current && !crossStepBindingVerified(transition, binding)) {
        identityLimited = true;
        skipped += 1;
        continue;
      }
      considered += 1;
      if (!Array.isArray(transition.changes) || transition.changesTruncated === true) partial = true;
      let index = 0;
      for (const raw of listOf(transition.changes)) {
        const changeIndex = index++;
        if (!raw || typeof raw !== "object" || typeof raw.kind !== "string") continue;
        const change = raw as LuaChange;
        if (!changeMatchesBindingTarget(change, binding)) continue;
        const match = makeChangeMatch(change, "binding", transition, "scope");
        entriesChronological.push({
          id: `${isNonEmptyString(transition.id) ? transition.id : "transition"}:${isNonEmptyString(change.id) ? change.id : "change"}@${changeIndex}`,
          transitionId: isNonEmptyString(transition.id) ? transition.id : null,
          step: isFiniteNumber(transition.step) ? transition.step : null,
          fromStep: isFiniteNumber(transition.fromStep) ? transition.fromStep : null,
          toStep: isFiniteNumber(transition.toStep) ? transition.toStep : null,
          opcode: isNonEmptyString(transition.opcode) ? transition.opcode : null,
          line: isFiniteNumber(transition.line) ? transition.line : null,
          transitionKind: typeof transition.kind === "string" ? transition.kind : null,
          operation: typeof transition.operation === "string" ? transition.operation : null,
          change,
          match,
          current,
          identityBasis: "scope",
          before: match.before ?? null,
          after: match.after ?? null,
          arrow: match.arrow,
          description: `${match.categoryLabel}${match.label ? ` · ${match.label}` : ""} · ${match.arrow}`,
        });
      }
    } else if (objectInfo.identity) {
      const identity = objectInfo.identity;
      const fieldScope = scope === "field";
      const fieldKey = fieldScope ? objectInfo.fieldKey : null;
      if (!current && !identity.objectId) {
        identityLimited = true;
        skipped += 1;
        continue;
      }
      considered += 1;
      if (!Array.isArray(transition.changes) || transition.changesTruncated === true) partial = true;
      const allowAddress = current;
      let index = 0;
      for (const raw of listOf(transition.changes)) {
        const changeIndex = index++;
        if (!raw || typeof raw !== "object" || typeof raw.kind !== "string") continue;
        const change = raw as LuaChange;
        const classified = classifyChangeForObject(change, identity, fieldKey, allowAddress);
        if (!classified) continue;
        if (fieldScope && classified.category === "object-mutation" && fieldKey !== null) continue;
        if (!fieldScope && !current && classified.basis !== "object-id") continue;
        const match = makeChangeMatch(change, classified.category, transition, classified.basis);
        entriesChronological.push({
          id: `${isNonEmptyString(transition.id) ? transition.id : "transition"}:${isNonEmptyString(change.id) ? change.id : "change"}@${changeIndex}`,
          transitionId: isNonEmptyString(transition.id) ? transition.id : null,
          step: isFiniteNumber(transition.step) ? transition.step : null,
          fromStep: isFiniteNumber(transition.fromStep) ? transition.fromStep : null,
          toStep: isFiniteNumber(transition.toStep) ? transition.toStep : null,
          opcode: isNonEmptyString(transition.opcode) ? transition.opcode : null,
          line: isFiniteNumber(transition.line) ? transition.line : null,
          transitionKind: typeof transition.kind === "string" ? transition.kind : null,
          operation: typeof transition.operation === "string" ? transition.operation : null,
          change,
          match,
          current,
          identityBasis: classified.basis,
          before: match.before ?? null,
          after: match.after ?? null,
          arrow: match.arrow,
          description: `${match.categoryLabel}${match.label ? ` · ${match.label}` : ""} · ${match.arrow}`,
        });
      }
    }
  }

  const totalMatched = entriesChronological.length;
  const bounded = totalMatched > limit
    ? entriesChronological.slice(totalMatched - limit)
    : entriesChronological;
  const entries = [...bounded].reverse();
  const truncated = totalMatched > limit;
  let message: string;
  if (entries.length === 0) {
    message = identityLimited
      ? "No safe cross-step history entries matched; address-only or unverified identities were not linked across steps."
      : "No matching writes were observed in the supplied transitions.";
  } else {
    message = `Showing ${entries.length} of ${totalMatched} matching write${totalMatched === 1 ? "" : "s"}${truncated ? ` (limited to ${limit})` : ""}${identityLimited ? "; some earlier entries were not linked because identity could not be verified across steps" : ""}.`;
  }

  return {
    scope,
    available: true,
    limit,
    entries,
    totalMatched,
    truncated,
    partial,
    identityLimited,
    transitionsConsidered: considered,
    transitionsSkipped: skipped,
    transitionsMalformed: malformed,
    message,
  };
}

/* ------------------------------------------------------------------ */
/* Top-level selectors                                                 */
/* ------------------------------------------------------------------ */

/**
 * Explain the last observed write to a selected register, local, or upvalue.
 * Returns null when the input contains no binding selection.
 */
export function deriveBindingCausality(
  input: CausalityInput,
  selection?: CausalityBindingSelection | null,
): BindingCausality | null {
  const safeInput: CausalityInput = input && typeof input === "object" ? input : {};
  const info = resolveBindingInfo(safeInput, selection ?? null);
  if (!info) return null;
  const objectInfo = resolveObjectTarget(safeInput, info);
  const enriched = objectInfo.identity ? enrichBindingInfoWithObject(info, objectInfo.identity) : info;
  return buildBindingCausality(safeInput, enriched);
}

/**
 * Derive provenance for the selected table field, keeping direct field
 * mutations distinct from binding changes that reference the same object.
 * Returns null when no field key is selected.
 */
export function deriveFieldProvenance(input: CausalityInput): FieldProvenance | null {
  const safeInput: CausalityInput = input && typeof input === "object" ? input : {};
  const bindingInfo = resolveBindingInfo(safeInput);
  const objectInfo = resolveObjectTarget(safeInput, bindingInfo);
  if (objectInfo.fieldKey === null) return null;
  return buildFieldProvenance(safeInput, objectInfo);
}

/**
 * List live locals/registers/upvalues and inspected object references that
 * currently alias the selected object identity.
 */
export function deriveObjectAliases(
  input: CausalityInput,
  selection?: CausalityObjectSelection | CausalityFieldSelection | null,
): CausalityAlias[] {
  const safeInput: CausalityInput = input && typeof input === "object" ? input : {};
  const bindingInfo = resolveBindingInfo(safeInput);
  const objectInfo = resolveObjectTarget(safeInput, bindingInfo, selection ?? null);
  if (!objectInfo.identity) return [];
  return buildAliases(safeInput, objectInfo, bindingInfo);
}

/**
 * Build a bounded, newest-first recent-write history from the supplied
 * transitions. Address-only object identities and unverified binding scopes
 * are never linked across steps.
 */
export function deriveRecentWriteHistory(input: CausalityInput): RecentWriteHistory {
  const safeInput: CausalityInput = input && typeof input === "object" ? input : {};
  const bindingInfo = resolveBindingInfo(safeInput);
  const objectInfo = resolveObjectTarget(safeInput, bindingInfo);
  return buildRecentWriteHistory(safeInput, bindingInfo, objectInfo);
}

function resolveImplicitSelectionKind(input: CausalityInput): CausalityTargetKind | null {
  const explicit = input.selection;
  if (explicit) return explicit.kind;
  if (input.selectedFieldKey !== undefined && input.selectedFieldKey !== null) return "field";
  if (input.selectedObject !== undefined && input.selectedObject !== null) return "object";
  if (isFiniteNumber(input.selectedRegister)) return "register";
  if (isNonEmptyString(input.selectedLocal)) return "local";
  if (isNonEmptyString(input.selectedUpvalue)) return "upvalue";
  return null;
}

/**
 * Derive the complete causality/explainability view for a selected register,
 * local, upvalue, object, or table field. Pure: inputs are never mutated and
 * no Lua code is invoked.
 */
export function deriveCausality(input: CausalityInput): CausalityExplanation {
  const safeInput: CausalityInput = input && typeof input === "object" ? input : {};
  const notices: CausalityNotice[] = [];
  const pushNotice = (tone: CausalityNoticeTone, text: string): void => {
    if (!text) return;
    if (notices.some((notice) => notice.text === text)) return;
    notices.push({ tone, text });
  };

  const snapshot = safeInput.snapshot && typeof safeInput.snapshot === "object" ? safeInput.snapshot : null;
  const bindingInfo = resolveBindingInfo(safeInput);
  const objectInfo = resolveObjectTarget(safeInput, bindingInfo);
  const enrichedBinding = bindingInfo && objectInfo.identity
    ? enrichBindingInfoWithObject(bindingInfo, objectInfo.identity)
    : bindingInfo;
  const binding = enrichedBinding ? buildBindingCausality(safeInput, enrichedBinding) : null;
  const aliases = objectInfo.identity
    ? buildAliases(safeInput, objectInfo, enrichedBinding)
    : [];
  const field = objectInfo.fieldKey !== null
    ? buildFieldProvenance(safeInput, objectInfo)
    : null;
  const object = objectInfo.identity
    ? buildObjectCausality(safeInput, objectInfo, aliases)
    : null;
  const history = buildRecentWriteHistory(safeInput, enrichedBinding, objectInfo);

  if (!snapshot && (bindingInfo || objectInfo.objectRequested || objectInfo.identity)) {
    pushNotice("unavailable", "A live snapshot is unavailable; current register values and live aliases may be incomplete.");
  }
  if (snapshot) {
    if (!Array.isArray(snapshot.callInfos)) {
      pushNotice("warning", "Snapshot frame data is malformed or unavailable; frame mapping may be incomplete.");
    }
    if (!Array.isArray(snapshot.stack)) {
      pushNotice("warning", "Snapshot stack data is malformed or unavailable; current values may be unavailable.");
    }
    if (snapshot.openUpvalues !== undefined && !Array.isArray(snapshot.openUpvalues)) {
      pushNotice("warning", "Snapshot upvalue data is malformed; live upvalue aliases may be incomplete.");
    }
  }

  if (binding && !binding.available) {
    pushNotice("warning", binding.message);
  } else if (bindingInfo && (bindingInfo.slotStatus === "outside-window" || bindingInfo.slotStatus === "not-captured")) {
    pushNotice("warning", bindingInfo.message);
  }

  const transition = safeInput.transition && typeof safeInput.transition === "object"
    ? safeInput.transition
    : null;
  if (!transition && (binding || objectInfo.fieldKey !== null || objectInfo.identity)) {
    pushNotice("unavailable", "No transition was supplied; last-write and field-mutation explanations are unavailable at this position.");
  }
  if (transition) {
    if (!Array.isArray(transition.changes)) {
      pushNotice("warning", "The supplied transition's change list is malformed or unavailable; no writes could be read from it.");
    } else if (transition.changesTruncated) {
      pushNotice("warning", "The current transition's change list is truncated; some observed writes may be missing.");
    }
    if (transition.operation === "in-progress") {
      pushNotice("info", "The current operation is in progress; observed writes and mutations are partial.");
    }
  }

  if (objectInfo.inspectionStatus === "mismatched" && objectInfo.inspectionSupplied) {
    pushNotice("warning", "The supplied object inspection belongs to a different object or has no valid identity; object entries and references were ignored.");
  }
  if (objectInfo.identity?.inspectionTruncated) {
    pushNotice("warning", "The supplied object inspection is truncated; field values and incoming references may be incomplete.");
  }
  if (objectInfo.identity?.freedStep !== undefined) {
    pushNotice("warning", `The selected object was freed at step ${objectInfo.identity.freedStep}.`);
  }
  if (objectInfo.identity?.objectId && objectInfo.identity.address === undefined && snapshot && listOf(snapshot.stack).length > 0) {
    pushNotice("warning", "The object address is unavailable; live stack slots could not be matched by address.");
  }
  if (!objectInfo.identity && (objectInfo.objectRequested || objectInfo.fieldKey !== null)) {
    pushNotice("unavailable", objectInfo.message);
  }

  if (history.transitionsMalformed > 0) {
    pushNotice("warning", `${history.transitionsMalformed} supplied transition record${history.transitionsMalformed === 1 ? " was" : "s were"} malformed and skipped while building recent-write history.`);
  }
  if (history.identityLimited) {
    pushNotice("warning", "Recent-write history could not link some earlier transitions because identity was address-only or scope metadata was incomplete.");
  }
  if (history.scope !== "none" && !history.available && history.unavailableReason) {
    pushNotice("unavailable", `Recent-write history is unavailable: ${history.unavailableReason}`);
  }

  const kinds: CausalityTargetKind[] = [];
  if (bindingInfo) kinds.push(bindingInfo.kind);
  if (objectInfo.fieldKey !== null) kinds.push("field");
  else if (objectInfo.objectRequested || objectInfo.identity) kinds.push("object");

  const keyLabel = objectInfo.fieldKey !== null ? formatKeyLabel(objectInfo.fieldKey) : null;
  let label: string;
  if (binding) label = binding.label;
  else if (objectInfo.fieldKey !== null && objectInfo.identity) label = `field ${keyLabel} of ${objectInfo.identity.label}`;
  else if (objectInfo.fieldKey !== null) label = `field ${keyLabel}`;
  else if (objectInfo.identity) label = objectInfo.identity.label;
  else if (objectInfo.objectRequested) label = "selected object";
  else label = "No causality target";

  let targetMessage: string;
  if (binding) targetMessage = binding.writeMessage;
  else if (field) targetMessage = field.message;
  else if (object) targetMessage = object.message;
  else if (objectInfo.fieldKey !== null) targetMessage = `Cannot explain field ${keyLabel}: no object identity or matching inspection is available at this position.`;
  else if (objectInfo.objectRequested) targetMessage = objectInfo.message;
  else targetMessage = "No causality target is available from the supplied state.";

  let summary: string;
  if (binding) summary = binding.writeMessage;
  else if (field) summary = field.message;
  else if (object) summary = object.message;
  else summary = targetMessage;

  const target: CausalityTarget = {
    requestedKind: resolveImplicitSelectionKind(safeInput),
    kinds,
    label,
    available: Boolean(binding || objectInfo.identity || field),
    message: targetMessage,
  };

  return {
    target,
    snapshotStep: snapshot && isFiniteNumber(snapshot.step) ? snapshot.step : null,
    binding,
    object,
    field,
    aliases,
    history,
    notices,
    summary,
  };
}
