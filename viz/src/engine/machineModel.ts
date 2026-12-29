import type {
  LuaBlock,
  LuaBranch,
  LuaChange,
  LuaHistoryEntry,
  LuaObjectInspection,
  LuaObjectRef,
  LuaObservedValue,
  LuaProto,
  LuaSnapshot,
  LuaTrace,
  LuaTransition,
  LuaWatch,
} from "../worker/protocol";

/* ------------------------------------------------------------------ */
/* Typed value formatting                                              */
/* ------------------------------------------------------------------ */

export type ObjectSelectionTarget = {
  objectId?: string;
  address?: number;
};

const INTEGER_TAGS = new Set(["integer", "int", "luatinteger", "luavnumint", "numint", "i"]);
const FLOAT_TAGS = new Set(["float", "flt", "number", "luatnumber", "luavnumflt", "numflt", "double", "f"]);
const NIL_TAGS = new Set(["nil", "luanil", "none"]);
const BOOLEAN_TAGS = new Set(["boolean", "bool", "luaboolean"]);
const STRING_TAGS = new Set(["string", "luastring", "str"]);
const OBJECT_TAGS = new Set([
  "table", "function", "thread", "userdata", "lightuserdata", "closure", "lclosure", "cclosure",
  "proto", "upvalue", "upval",
]);

function normalizedTag(tag: string): string {
  return (tag || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isCollectableTag(tag: string): boolean {
  return OBJECT_TAGS.has(normalizedTag(tag));
}

export function formatAddress(address?: number | null): string {
  if (address === null || address === undefined || !Number.isFinite(address)) return "—";
  return `@0x${Math.trunc(address).toString(16).padStart(8, "0")}`;
}

function formatFloatText(raw: string | number | boolean): string {
  if (typeof raw === "number") {
    if (Object.is(raw, -0)) return "-0.0";
    const text = String(raw);
    if (/[.eE]/.test(text)) return text;
    return `${text}.0`;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^[+-]?\d+$/.test(trimmed)) return `${trimmed}.0`;
    return trimmed;
  }
  return String(raw);
}

function formatStringText(raw: string | number | boolean): string {
  return JSON.stringify(typeof raw === "string" ? raw : String(raw));
}

/**
 * Format one typed runtime value. Integer and float values stay visibly
 * distinct; strings are quoted; nil is always shown as nil; object values
 * carry their observed address or object identity when present.
 */
export function formatTypedValue(
  tag: string,
  raw: string | number | boolean,
  options: { objectId?: string; objectAddress?: number; truncated?: boolean } = {},
): string {
  const normalized = normalizedTag(tag);
  let text: string;
  if (!normalized) {
    text = raw === "" ? "unavailable" : String(raw);
  } else if (NIL_TAGS.has(normalized)) {
    text = "nil";
  } else if (BOOLEAN_TAGS.has(normalized)) {
    if (typeof raw === "boolean") text = `boolean ${raw}`;
    else if (typeof raw === "string" && raw.trim().toLowerCase() === "false") text = "boolean false";
    else if (typeof raw === "string" && raw.trim().toLowerCase() === "true") text = "boolean true";
    else text = `boolean ${String(raw)}`;
  } else if (STRING_TAGS.has(normalized)) {
    text = `string ${formatStringText(raw)}`;
  } else if (INTEGER_TAGS.has(normalized)) {
    text = `integer ${String(raw).trim()}`;
  } else if (FLOAT_TAGS.has(normalized)) {
    text = `float ${formatFloatText(raw)}`;
  } else if (OBJECT_TAGS.has(normalized)) {
    const label = tag.trim() || "object";
    const rawText = typeof raw === "string" ? raw.trim() : String(raw);
    const hasInlineAddress = /0x[0-9a-f]+/i.test(rawText);
    const parts: string[] = [label];
    if (rawText && rawText !== label) {
      if (hasInlineAddress) {
        parts.push(rawText.startsWith("@") ? rawText : rawText.startsWith("0x") ? `@${rawText}` : rawText);
      } else {
        parts.push(rawText);
      }
    }
    if (options.objectAddress !== undefined && !hasInlineAddress) {
      parts.push(formatAddress(options.objectAddress));
    } else if (options.objectId && !rawText && options.objectAddress === undefined) {
      parts.push(`#${options.objectId}`);
    }
    text = parts.join(" ");
  } else {
    text = `${tag.trim() || "value"} ${String(raw)}`;
  }
  if (options.truncated && !text.endsWith("…")) text += "…";
  return text;
}

export function formatObservedValue(value?: LuaObservedValue | null): string {
  if (!value) return "unavailable";
  return formatTypedValue(value.tag, value.value, {
    objectId: value.objectId,
    objectAddress: value.objectAddress,
    truncated: value.truncated,
  });
}

export function changeKindLabel(kind: LuaChange["kind"]): string {
  switch (kind) {
    case "register": return "register write";
    case "upvalue": return "upvalue change";
    case "object": return "object mutation";
    case "frame": return "frame change";
    case "allocation": return "allocation";
    case "free": return "free";
    case "binding": return "binding change";
    case "return": return "return";
    case "gc": return "GC";
    default: return "change";
  }
}

export function formatChangeArrow(change: LuaChange): string {
  if (change.before && change.after) {
    return `${formatObservedValue(change.before)} → ${formatObservedValue(change.after)}`;
  }
  if (change.after) return `set to ${formatObservedValue(change.after)}`;
  if (change.before) return `was ${formatObservedValue(change.before)} · new value unavailable`;
  return "no typed value recorded";
}

export function formatSubject(subject: string | number | undefined | null): string {
  if (subject === undefined || subject === null || subject === "") return "—";
  return typeof subject === "number" ? String(subject) : subject;
}

/* ------------------------------------------------------------------ */
/* Register bindings                                                   */
/* ------------------------------------------------------------------ */

export type RegisterBinding = {
  slot: number;
  address: number;
  register: number;
  frameAddress: number | null;
  activation: string | null;
  localName?: string;
  tag: string;
  rawValue: string | number | boolean;
  typedValue: string;
  objectAddress?: number;
  observedRead: boolean;
  observedWrite: boolean;
  observedReadValue?: LuaObservedValue;
  observedWriteValue?: LuaObservedValue;
  lastChange?: LuaChange;
};

function liveLocalFor(proto: LuaProto | undefined, pc: number, register: number): string | undefined {
  if (!proto || register < 0) return undefined;
  const locals = Array.isArray(proto.locals) ? proto.locals : [];
  const active = locals.filter((local) => local.startPc <= pc && pc < local.endPc);
  return active[register]?.name;
}

function addressFromRaw(tag: string, raw: string | number | boolean): number | undefined {
  if (!isCollectableTag(tag) || typeof raw !== "string") return undefined;
  const match = raw.match(/@?0x([0-9a-f]+)/i);
  if (!match) return undefined;
  const parsed = Number.parseInt(match[1], 16);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseRegisterNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isInteger(value) && value >= 0 ? value : undefined;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  const direct = trimmed.match(/^(?:R\[|R|register\s*#?)?\s*(\d+)\s*\]?$/i);
  if (!direct) return undefined;
  const parsed = Number.parseInt(direct[1], 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function registerFromChange(change: LuaChange): number | undefined {
  if (typeof change.register === "number") return change.register;
  if (change.kind === "register" || change.kind === "binding") {
    return parseRegisterNumber(change.subject);
  }
  return undefined;
}

/**
 * Build displayable register bindings for the active Lua frame. Observed
 * reads and writes are attached only when a transition actually captured a
 * matching operand or change; static decode is never used here.
 */
export function buildRegisterBindings(
  snapshot?: LuaSnapshot | null,
  proto?: LuaProto | null,
  transition?: LuaTransition | null,
): RegisterBinding[] {
  if (!snapshot) return [];
  const frames = snapshot.callInfos ?? [];
  const current = frames.find((frame) => frame.current && frame.isLua)
    ?? [...frames].reverse().find((frame) => frame.isLua);
  if (!current) return [];
  const frameProto = proto && proto.address === current.proto ? proto : undefined;
  const applies = Boolean(transition && (transition.frameAddress === null || transition.frameAddress === undefined || transition.frameAddress === current.address));
  const stack = Array.isArray(snapshot.stack) ? snapshot.stack : [];
  const bindings: RegisterBinding[] = [];

  for (const slot of stack) {
    if (slot.slot < current.baseSlot || slot.slot >= current.topSlot) continue;
    const register = slot.slot - current.baseSlot;
    const localName = liveLocalFor(frameProto, current.pc, register);
    const objectAddress = addressFromRaw(slot.tag, slot.value);
    const typedValue = formatTypedValue(slot.tag, slot.value, { objectAddress });
    let observedRead = false;
    let observedWrite = false;
    let observedReadValue: LuaObservedValue | undefined;
    let observedWriteValue: LuaObservedValue | undefined;
    let lastChange: LuaChange | undefined;

    if (applies && transition) {
      const operand = (transition.operands ?? []).find((item) => item.register === register);
      if (operand) {
        observedRead = true;
        observedReadValue = operand.value;
      }
      for (const change of transition.changes ?? []) {
        if (change.kind !== "register" && change.kind !== "binding") continue;
        const changeFrameMatches = change.frameAddress === null
          || change.frameAddress === undefined
          || change.frameAddress === current.address;
        if (!changeFrameMatches) continue;
        const changeRegister = registerFromChange(change);
        const localMatch = Boolean(
          localName
          && change.kind === "binding"
          && change.local === localName,
        );
        if (changeRegister === register || localMatch) {
          observedWrite = true;
          observedWriteValue = change.after;
          lastChange = change;
        }
      }
    }

    bindings.push({
      slot: slot.slot,
      address: slot.address,
      register,
      frameAddress: current.address,
      activation: frameProto?.name ?? null,
      localName,
      tag: slot.tag,
      rawValue: slot.value,
      typedValue,
      objectAddress,
      observedRead,
      observedWrite,
      observedReadValue,
      observedWriteValue,
      lastChange,
    });
  }
  return bindings.sort((left, right) => left.register - right.register);
}

/* ------------------------------------------------------------------ */
/* Object reference graph                                              */
/* ------------------------------------------------------------------ */

export type ObjectAlias = {
  id: string;
  label: string;
  source: string;
  relationship: LuaObjectRef["relationship"] | "register";
  register?: number;
  objectId?: string;
  address?: number;
};

export type ObjectGraphNode = {
  id: string;
  objectId?: string;
  address?: number;
  kind: string;
  label: string;
  value?: LuaObservedValue;
  aliases: ObjectAlias[];
  selected: boolean;
  inspected: boolean;
  block?: LuaBlock;
  blockLive?: boolean;
  freedStep?: number;
  gc?: LuaObjectInspection["gc"];
};

export type ObjectGraphEdge = {
  id: string;
  from: string;
  to: string;
  relationship: LuaObjectRef["relationship"];
  label: string;
  source?: string;
  value?: LuaObservedValue;
  weak: boolean;
  ephemeron: boolean;
  direction: "outgoing" | "incoming";
  fieldKey?: string;
  nodeIndex?: number;
  mainPosition?: number;
};

export type ObjectBlockAttachment = {
  block: LuaBlock;
  live: boolean;
  freedStep?: number;
};

export type ObjectReferenceGraph = {
  nodes: ObjectGraphNode[];
  edges: ObjectGraphEdge[];
  selectedNodeId?: string;
  inspectionObjectId?: string;
  inspectionAddress?: number;
  rootPath: LuaObjectRef[];
  rootPathVerified: boolean;
  outgoingAvailable: boolean;
  incomingAvailable: boolean;
  truncated: boolean;
  warnings: string[];
  incoming: LuaObjectRef[];
  outgoing: LuaObjectRef[];
};

export type BuildObjectGraphInput = {
  inspection?: LuaObjectInspection | null;
  snapshot?: LuaSnapshot | null;
  proto?: LuaProto | null;
  blocks?: LuaBlock[] | null;
  selectedObjectId?: string | null;
};

export function findBlockForAddress(
  blocks: LuaBlock[] | null | undefined,
  address: number | undefined,
  born?: number,
): ObjectBlockAttachment | null {
  if (!blocks?.length || address === undefined) return null;
  const matches = blocks.filter((block) => block.address === address);
  if (!matches.length) return null;
  if (born !== undefined) {
    const exact = matches.find((block) => block.born === born);
    if (exact) return { block: exact, live: exact.freed === 0, freedStep: exact.freed || undefined };
  }
  const live = matches.find((block) => block.freed === 0);
  const chosen = live ?? [...matches].sort((left, right) => right.born - left.born)[0];
  return { block: chosen, live: chosen.freed === 0, freedStep: chosen.freed || undefined };
}

function objectIdentityKey(objectId?: string | null, address?: number | null): string | undefined {
  if (objectId) return `id:${objectId}`;
  if (address !== undefined && address !== null) return `addr:${address}`;
  return undefined;
}

function isObjectRefRelationship(value: string): value is LuaObjectRef["relationship"] {
  return value === "root" || value === "strong" || value === "weak" || value === "ephemeron"
    || value === "capture" || value === "metatable" || value === "prototype" || value === "field";
}

/**
 * Build a deduplicated object graph: one node per stable object identity
 * (objectId when present, otherwise address), with register aliases and
 * directed edges. Verified retaining paths are shown only when the
 * inspection explicitly supplies rootPath.
 */
export function buildObjectReferenceGraph(input: BuildObjectGraphInput): ObjectReferenceGraph {
  const { inspection, snapshot, proto, blocks, selectedObjectId } = input;
  const nodes: ObjectGraphNode[] = [];
  const edges: ObjectGraphEdge[] = [];
  const nodeByKey = new Map<string, ObjectGraphNode>();
  const nodeByObjectId = new Map<string, ObjectGraphNode>();
  const nodeByAddress = new Map<number, ObjectGraphNode>();
  const edgeIds = new Map<string, number>();
  const warnings: string[] = [];

  const attachBlock = (node: ObjectGraphNode) => {
    const attachment = findBlockForAddress(blocks, node.address);
    if (!attachment) return;
    node.block = attachment.block;
    node.blockLive = attachment.live;
    node.freedStep = attachment.freedStep;
  };

  const resolveNode = (descriptor: {
    objectId?: string;
    address?: number;
    kind?: string;
    label?: string;
    value?: LuaObservedValue;
  }): ObjectGraphNode => {
    const { objectId, address } = descriptor;
    let node: ObjectGraphNode | undefined;
    if (objectId) node = nodeByObjectId.get(objectId);
    if (!node && address !== undefined && !objectId) node = nodeByAddress.get(address);
    if (!node && objectId && address !== undefined) {
      const byAddress = nodeByAddress.get(address);
      if (byAddress && !byAddress.objectId) node = byAddress;
    }
    if (!node) {
      const key = objectIdentityKey(objectId, address) ?? `anon:${descriptor.kind ?? "object"}:${descriptor.label ?? "?"}:${nodes.length}`;
      node = {
        id: key,
        objectId,
        address,
        kind: descriptor.kind?.trim() || "object",
        label: descriptor.label?.trim() || objectId || (address !== undefined ? formatAddress(address) : "object"),
        value: descriptor.value,
        aliases: [],
        selected: false,
        inspected: false,
      };
      nodes.push(node);
      nodeByKey.set(key, node);
      if (objectId) nodeByObjectId.set(objectId, node);
      if (address !== undefined) nodeByAddress.set(address, node);
      attachBlock(node);
    } else {
      if (objectId && !node.objectId) {
        node.objectId = objectId;
        nodeByObjectId.set(objectId, node);
        nodeByKey.set(`id:${objectId}`, node);
      }
      if (address !== undefined && node.address === undefined) {
        node.address = address;
        if (!nodeByAddress.has(address)) nodeByAddress.set(address, node);
        attachBlock(node);
      }
      if (descriptor.kind && (node.kind === "object" || !node.kind)) node.kind = descriptor.kind.trim();
      if (descriptor.label && (node.label === "object" || !node.label || node.label === formatAddress(node.address))) {
        node.label = descriptor.label.trim();
      }
      if (descriptor.value && !node.value) node.value = descriptor.value;
    }
    return node;
  };

  // Register references from the active frame are roots/aliases, not proof
  // of a GC retaining path.
  const bindings = buildRegisterBindings(snapshot, proto, null);
  for (const binding of bindings) {
    if (!isCollectableTag(binding.tag)) continue;
    const address = binding.objectAddress;
    if (address === undefined) continue;
    const target = resolveNode({ address, kind: binding.tag, label: `${binding.tag} ${formatAddress(address)}` });
    const aliasId = `register:${binding.frameAddress ?? "frame"}:${binding.register}`;
    if (!target.aliases.some((alias) => alias.id === aliasId)) {
      target.aliases.push({
        id: aliasId,
        label: `R${binding.register}${binding.localName ? ` (${binding.localName})` : ""}`,
        source: binding.activation ?? `frame ${formatAddress(binding.frameAddress)}`,
        relationship: "register",
        register: binding.register,
        address,
      });
    }
  }

  let selectedNode: ObjectGraphNode | undefined;
  let inspectionObjectId: string | undefined;
  let inspectionAddress: number | undefined;
  let outgoingAvailable = false;
  let incomingAvailable = false;
  let truncated = false;
  let outgoing: LuaObjectRef[] = [];
  let incoming: LuaObjectRef[] = [];
  let rootPath: LuaObjectRef[] = [];

  const addEdge = (
    fromNode: ObjectGraphNode,
    toNode: ObjectGraphNode,
    relationship: LuaObjectRef["relationship"],
    descriptor: Partial<Pick<ObjectGraphEdge, "label" | "source" | "value" | "direction" | "fieldKey" | "nodeIndex" | "mainPosition">> = {},
  ) => {
    const direction = descriptor.direction ?? "outgoing";
    const signature = [
      fromNode.id,
      toNode.id,
      direction,
      relationship,
      descriptor.label ?? "",
      descriptor.source ?? "",
      descriptor.fieldKey ?? "",
    ].join("|");
    const seen = edgeIds.get(signature);
    if (seen !== undefined) return;
    const count = edges.length + 1;
    edgeIds.set(signature, count);
    edges.push({
      id: `edge:${count}`,
      from: fromNode.id,
      to: toNode.id,
      relationship,
      label: descriptor.label ?? relationship,
      source: descriptor.source,
      value: descriptor.value,
      weak: relationship === "weak",
      ephemeron: relationship === "ephemeron",
      direction,
      fieldKey: descriptor.fieldKey,
      nodeIndex: descriptor.nodeIndex,
      mainPosition: descriptor.mainPosition,
    });
  };

  if (inspection) {
    inspectionObjectId = inspection.objectId;
    inspectionAddress = inspection.address;
    const selected = resolveNode({
      objectId: inspection.objectId,
      address: inspection.address,
      kind: inspection.kind,
      label: inspection.label,
      value: inspection.value,
    });
    selected.inspected = true;
    selected.label = inspection.label?.trim() || selected.label;
    selected.kind = inspection.kind?.trim() || selected.kind;
    selected.address = inspection.address;
    selected.objectId = inspection.objectId;
    selected.gc = inspection.gc;
    if (inspection.value) selected.value = inspection.value;
    // Authoritative inspected address wins even if a root alias existed.
    nodeByObjectId.set(inspection.objectId, selected);
    nodeByKey.set(`id:${inspection.objectId}`, selected);
    nodeByAddress.set(inspection.address, selected);
    attachBlock(selected);
    selectedNode = selected;

    const refs = Array.isArray(inspection.references) ? inspection.references : [];
    outgoing = refs;
    outgoingAvailable = Array.isArray(inspection.references);
    if (!outgoingAvailable) warnings.push("Outgoing references are unavailable for this inspection.");

    for (const ref of refs) {
      if (!ref) continue;
      const relationship = isObjectRefRelationship(ref.relationship) ? ref.relationship : "field";
      const target = resolveNode({
        objectId: ref.objectId,
        address: ref.address,
        kind: ref.kind,
        label: ref.label,
        value: ref.value,
      });
      addEdge(selected, target, relationship, {
        label: ref.label || relationship,
        source: ref.source,
        value: ref.value,
        direction: "outgoing",
      });
    }

    // If the inspection omitted references but did supply typed entries,
    // expose object-valued entries as field edges so the neighborhood is not
    // silently empty.
    if (!outgoingAvailable && Array.isArray(inspection.entries)) {
      for (const entry of inspection.entries) {
        const value = entry?.value;
        if (!value) continue;
        if (!value.objectId && value.objectAddress === undefined) continue;
        const keyLabel = formatObservedValue(entry.key);
        const target = resolveNode({
          objectId: value.objectId,
          address: value.objectAddress,
          kind: value.tag,
          label: `${value.tag} ${value.objectId ?? formatAddress(value.objectAddress)}`,
          value,
        });
        addEdge(selected, target, "field", {
          label: keyLabel,
          source: keyLabel,
          value,
          direction: "outgoing",
          fieldKey: keyLabel,
        });
      }
    } else if (Array.isArray(inspection.entries)) {
      // Supplement with object-valued entries whose target is not already
      // connected to the selected object by the supplied references.
      for (const entry of inspection.entries) {
        const value = entry?.value;
        if (!value || (!value.objectId && value.objectAddress === undefined)) continue;
        const keyLabel = formatObservedValue(entry.key);
        const targetKey = value.objectId ? `id:${value.objectId}` : `addr:${value.objectAddress}`;
        const existing = nodeByKey.get(targetKey)
          ?? (value.objectId ? nodeByObjectId.get(value.objectId) : undefined)
          ?? (value.objectAddress !== undefined ? nodeByAddress.get(value.objectAddress) : undefined)
          ?? resolveNode({
            objectId: value.objectId,
            address: value.objectAddress,
            kind: value.tag,
            label: `${value.tag} ${value.objectId ?? formatAddress(value.objectAddress)}`,
            value,
          });
        const already = edges.some((edge) => edge.from === selected!.id && edge.to === existing.id && edge.direction === "outgoing");
        if (already) continue;
        addEdge(selected, existing, "field", {
          label: keyLabel,
          source: keyLabel,
          value,
          direction: "outgoing",
          fieldKey: keyLabel,
        });
      }
    }

    incomingAvailable = Array.isArray(inspection.incoming);
    if (incomingAvailable) {
      incoming = inspection.incoming ?? [];
      for (const ref of incoming) {
        if (!ref) continue;
        const relationship = isObjectRefRelationship(ref.relationship) ? ref.relationship : "strong";
        const sourceNode = resolveNode({
          objectId: ref.objectId,
          address: ref.address,
          kind: ref.kind,
          label: ref.label,
          value: ref.value,
        });
        addEdge(sourceNode, selected, relationship, {
          label: ref.label || relationship,
          source: ref.source,
          value: ref.value,
          direction: "incoming",
        });
      }
    } else {
      warnings.push("Incoming references were not supplied by this inspection.");
    }

    rootPath = Array.isArray(inspection.rootPath) && inspection.rootPath.length > 0 ? inspection.rootPath : [];
    truncated = Boolean(inspection.truncated);
    if (truncated) warnings.push("Partial inspection: the supplied object data was truncated; some references may be missing.");
  }

  const requestedKey = selectedObjectId
    ? (nodeByObjectId.get(selectedObjectId)?.id ?? nodeByKey.get(selectedObjectId)?.id ?? nodeByKey.get(`id:${selectedObjectId}`)?.id)
    : undefined;
  if (selectedObjectId && selectedNode && selectedNode.id !== requestedKey) {
    warnings.push(`The supplied inspection is for ${inspectionObjectId ?? "a different object"}, not ${selectedObjectId}.`);
  }
  if (selectedNode) selectedNode.selected = true;

  if (!inspection && selectedObjectId) {
    warnings.push("Object inspection is unavailable for the selected object.");
  }

  return {
    nodes,
    edges,
    selectedNodeId: selectedNode?.id,
    inspectionObjectId,
    inspectionAddress,
    rootPath,
    rootPathVerified: Boolean(inspection && rootPath.length > 0),
    outgoingAvailable,
    incomingAvailable,
    truncated,
    warnings,
    incoming,
    outgoing,
  };
}

/* ------------------------------------------------------------------ */
/* Object evidence and retaining path                                  */
/* ------------------------------------------------------------------ */

export type ObjectEvidence = {
  id: string;
  kind: "main-position" | "collision" | "displacement" | "resize";
  label: string;
  detail: string;
  entryIndex?: number;
  nodeIndex?: number;
  mainPosition?: number;
};

export function deriveObjectEvidence(
  inspection?: LuaObjectInspection | null,
  traces?: LuaTrace[] | null,
): ObjectEvidence[] {
  if (!inspection) return [];
  const evidence: ObjectEvidence[] = [];
  const seen = new Set<string>();
  const push = (item: ObjectEvidence) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    evidence.push(item);
  };
  const entries = Array.isArray(inspection.entries) ? inspection.entries : [];
  for (const [index, entry] of entries.entries()) {
    if (entry.nodeIndex === undefined || entry.mainPosition === undefined) continue;
    const keyLabel = formatObservedValue(entry.key);
    if (entry.mainPosition === entry.nodeIndex) {
      push({
        id: `main-position:${index}`,
        kind: "main-position",
        label: keyLabel,
        detail: `stored at its main position #${entry.nodeIndex}`,
        entryIndex: index,
        nodeIndex: entry.nodeIndex,
        mainPosition: entry.mainPosition,
      });
    } else {
      push({
        id: `collision:${index}`,
        kind: "collision",
        label: keyLabel,
        detail: `stored at node #${entry.nodeIndex}; main position is #${entry.mainPosition}`,
        entryIndex: index,
        nodeIndex: entry.nodeIndex,
        mainPosition: entry.mainPosition,
      });
    }
  }

  if (Array.isArray(traces) && traces.length) {
    const address = inspection.address;
    for (const [traceIndex, trace] of traces.entries()) {
      if (!trace) continue;
      const rawSubject: unknown = trace.subject;
      const subjectMatches = rawSubject === address
        || (typeof rawSubject === "string" && (
          rawSubject === String(address)
          || rawSubject.toLowerCase() === `0x${address.toString(16)}`
          || rawSubject.toLowerCase() === formatAddress(address).toLowerCase()
        ));
      if (!subjectMatches) continue;
      const name = (trace.name || "").toLowerCase();
      const category = (trace.category || "").toLowerCase();
      if (trace.rehash) {
        const rehash = trace.rehash;
        push({
          id: `resize:${traceIndex}`,
          kind: "resize",
          label: `${trace.file}:${trace.line}`,
          detail: `rehash array ${rehash.oldArray} → ${rehash.newArray} · hash ${rehash.oldHash} → ${rehash.newHash} · deleted ${rehash.deleted}`,
        });
      }
      if (name === "brent-displace") {
        push({
          id: `displacement:${traceIndex}`,
          kind: "displacement",
          label: `${trace.file}:${trace.line}`,
          detail: trace.text || `Brent displacement: node moved toward free slot #${trace.arg1} (wanted #${trace.arg0})`,
        });
      } else if (name.includes("brent") || name.includes("displace")) {
        push({
          id: `displacement:${traceIndex}`,
          kind: "displacement",
          label: `${trace.file}:${trace.line}`,
          detail: trace.text || `${trace.category}.${trace.name} · node #${trace.arg0} → #${trace.arg1}`,
        });
      } else if (name.includes("mainpos")) {
        push({
          id: `main-position:${traceIndex}`,
          kind: "main-position",
          label: `${trace.file}:${trace.line}`,
          detail: trace.text || `${trace.category}.${trace.name} · main position #${trace.arg0}`,
          nodeIndex: trace.arg0 >= 0 ? trace.arg0 : undefined,
        });
      }
    }
  }
  return evidence;
}

export type RootPathView = {
  verified: boolean;
  available: boolean;
  steps: LuaObjectRef[];
  label: string;
};

export function describeRootPath(inspection?: LuaObjectInspection | null, override?: LuaObjectRef[] | null): RootPathView {
  if (!inspection && !override) {
    return { verified: false, available: false, steps: [], label: "Retaining path unavailable — no object inspection supplied." };
  }
  const steps = Array.isArray(override) ? override : Array.isArray(inspection?.rootPath) ? inspection!.rootPath! : [];
  if (steps.length > 0) {
    const chain = steps
      .map((step) => `${step.label || step.objectId || step.kind}${step.relationship ? ` [${step.relationship}]` : ""}`)
      .join(" → ");
    return { verified: true, available: true, steps, label: chain };
  }
  return {
    verified: false,
    available: true,
    steps: [],
    label: "No verified retaining path supplied. This does not establish that the object is unreachable.",
  };
}

export function changesForObject(changes: LuaChange[] | null | undefined, object: LuaObjectInspection | null | undefined): LuaChange[] {
  if (!changes || !object) return [];
  return changes.filter((change) => {
    if (!change) return false;
    if (change.objectId && change.objectId === object.objectId) return true;
    if (change.kind === "object" && (change.subject === object.objectId || change.subject === object.address)) return true;
    if ((change.kind === "free" || change.kind === "allocation")
      && (change.subject === object.objectId || change.subject === object.address)) return true;
    if (change.before?.objectId === object.objectId || change.after?.objectId === object.objectId) return true;
    if (change.before?.objectAddress === object.address || change.after?.objectAddress === object.address) return true;
    return false;
  });
}

/* ------------------------------------------------------------------ */
/* Transition outcome, successors and branches                         */
/* ------------------------------------------------------------------ */

export type LiveCursor = {
  proto?: number | null;
  pc?: number | null;
  line?: number | null;
  opcode?: string | null;
  word?: number | null;
  label?: string;
  description?: string;
};

export type SuccessorTarget = {
  proto: number | null;
  pc: number | null;
  line: number | null;
  opcode?: string | null;
  label: string;
};

export type SuccessorView = {
  observed: SuccessorTarget | null;
  observedLabel: string;
  observedVerified: boolean;
  current: SuccessorTarget | null;
  currentLabel: string;
  differsFromCurrent?: boolean;
  note?: string;
  skipped: Array<{ proto: number | null; pc: number; opcode: string; word?: number; label: string }>;
};

function targetLabel(target: { pc?: number | null; line?: number | null; proto?: number | null; opcode?: string | null }, protoNames?: Record<number, string>): string {
  const parts: string[] = [];
  if (target.opcode) parts.push(target.opcode);
  if (target.pc !== null && target.pc !== undefined) parts.push(`PC ${target.pc}`);
  if (target.line !== null && target.line !== undefined) parts.push(`line ${target.line}`);
  if (target.proto !== null && target.proto !== undefined) {
    const name = protoNames?.[target.proto];
    parts.push(name ? `${name} (proto ${target.proto})` : `proto ${target.proto}`);
  }
  return parts.length ? parts.join(" · ") : "position unavailable";
}

export function describeTransitionSuccessor(
  transition?: LuaTransition | null,
  options: { live?: LiveCursor | null; protoNames?: Record<number, string> } = {},
): SuccessorView {
  const { live, protoNames } = options;
  if (!transition) {
    const current = live && (live.pc !== undefined && live.pc !== null)
      ? {
        proto: live.proto ?? null,
        pc: live.pc,
        line: live.line ?? null,
        opcode: live.opcode ?? null,
        label: live.label || targetLabel({ ...live }, protoNames),
      }
      : null;
    return {
      observed: null,
      observedLabel: "Unavailable — no transition has been observed.",
      observedVerified: false,
      current,
      currentLabel: current ? `Current cursor: ${current.label}` : "Current cursor not supplied.",
      skipped: [],
    };
  }

  const skipped = transition.operation === "in-progress"
    ? []
    : (transition.skipped ?? []).map((item) => ({
      proto: item.proto ?? null,
      pc: item.pc,
      opcode: item.opcode,
      word: item.word,
      label: `${item.opcode} · PC ${item.pc}${item.word !== undefined ? ` · 0x${item.word.toString(16).padStart(8, "0")}` : ""}`,
    }));

  let observed: SuccessorTarget | null = null;
  let observedLabel: string;
  let observedVerified = false;
  let note: string | undefined;

  if (transition.operation === "in-progress") {
    observedLabel = "Not yet observed — operation is in progress.";
    if (transition.successor) note = "A provisional successor exists on the transition, but it is not treated as observed until the operation completes.";
  } else if (transition.operation === "terminal" || transition.kind === "terminal") {
    observedLabel = "No next instruction — terminal state.";
  } else if (transition.operation === "errored") {
    observedLabel = "Unavailable — the operation ended in error before an observed successor was recorded.";
  } else if (transition.successor) {
    const successor = transition.successor;
    observed = {
      proto: successor.proto ?? null,
      pc: successor.pc ?? null,
      line: successor.line ?? null,
      label: targetLabel({ proto: successor.proto, pc: successor.pc, line: successor.line }, protoNames),
    };
    observedLabel = `Observed successor: ${observed.label}`;
    observedVerified = true;
  } else {
    observedLabel = "Unavailable — no observed successor was recorded for this transition.";
  }

  const current = live && (live.pc !== undefined && live.pc !== null || live.label)
    ? {
      proto: live.proto ?? null,
      pc: live.pc ?? null,
      line: live.line ?? null,
      opcode: live.opcode ?? null,
      label: live.label || targetLabel({ ...live }, protoNames),
    }
    : null;

  let currentLabel: string;
  if (transition.operation === "terminal" || transition.kind === "terminal") {
    currentLabel = "No next instruction — terminal state.";
  } else if (current) {
    currentLabel = `Current next instruction: ${current.label}`;
  } else {
    currentLabel = "Current cursor not supplied (inspection selection does not move execution).";
  }

  let differsFromCurrent: boolean | undefined;
  if (observed && current) {
    const pcDiffers = observed.pc !== null && current.pc !== null && observed.pc !== current.pc;
    const protoDiffers = observed.proto !== null && current.proto !== null && observed.proto !== current.proto;
    differsFromCurrent = pcDiffers || protoDiffers;
    const comparison = differsFromCurrent
      ? "The current cursor differs from the observed successor."
      : "The current cursor matches the observed successor.";
    note = note ? `${note} ${comparison}` : comparison;
  } else if (observed && !current && transition.operation !== "in-progress") {
    note = note || "Observed successor is shown for this transition; the current live cursor was not supplied.";
  }

  return { observed, observedLabel, observedVerified, current, currentLabel, differsFromCurrent, note, skipped };
}

export type TransitionOutcome =
  | "completed" | "called" | "returned" | "tail-call" | "yielded"
  | "errored" | "in-progress" | "terminal" | "unavailable";

export type TransitionOutcomeView = {
  outcome: TransitionOutcome;
  phase: "completed" | "in-progress" | "terminal" | "unavailable";
  label: string;
  detail: string;
  tone: "neutral" | "active" | "call" | "return" | "error" | "terminal";
};

export function describeTransitionOutcome(transition?: LuaTransition | null): TransitionOutcomeView {
  if (!transition) {
    return {
      outcome: "unavailable",
      phase: "unavailable",
      label: "Operation unavailable",
      detail: "No transition has been observed yet. Step the VM to record an operation.",
      tone: "neutral",
    };
  }
  const opcode = transition.opcode?.toUpperCase() ?? transition.kind.toUpperCase();
  const description = transition.description?.trim();
  const op = transition.operation;
  if (op === "in-progress") {
    return {
      outcome: "in-progress",
      phase: "in-progress",
      label: "Operation in progress",
      detail: description || `${opcode} at PC ${transition.pc ?? "?"} is still executing; its effects are not yet complete.`,
      tone: "active",
    };
  }
  if (op === "errored") {
    return {
      outcome: "errored",
      phase: "completed",
      label: "Errored",
      detail: description || `${opcode} raised an error; execution stopped.`,
      tone: "error",
    };
  }
  if (op === "terminal" || transition.kind === "terminal") {
    return {
      outcome: "terminal",
      phase: "terminal",
      label: "Terminal",
      detail: description || "Execution has ended; there is no next instruction.",
      tone: "terminal",
    };
  }
  if (op === "yielded") {
    return {
      outcome: "yielded",
      phase: "completed",
      label: "Yielded",
      detail: description || `${opcode} suspended the coroutine.`,
      tone: "return",
    };
  }
  if (op === "returned") {
    return {
      outcome: "returned",
      phase: "completed",
      label: "Returned",
      detail: description || `${opcode} returned from the current frame.`,
      tone: "return",
    };
  }
  if (op === "called") {
    if (opcode === "TAILCALL") {
      return {
        outcome: "tail-call",
        phase: "completed",
        label: "Tail call",
        detail: description || "Tail call reused the current frame.",
        tone: "call",
      };
    }
    return {
      outcome: "called",
      phase: "completed",
      label: "Called",
      detail: description || `${opcode} entered a callee frame.`,
      tone: "call",
    };
  }
  if (opcode === "TAILCALL") {
    return {
      outcome: "tail-call",
      phase: "completed",
      label: "Tail call",
      detail: description || "Tail call completed and reused the current frame.",
      tone: "call",
    };
  }
  return {
    outcome: "completed",
    phase: "completed",
    label: "Completed",
    detail: description || `${opcode}${transition.pc !== null && transition.pc !== undefined ? ` at PC ${transition.pc}` : ""} completed.`,
    tone: "neutral",
  };
}

export type BranchView = {
  label: string;
  outcome: LuaBranch["outcome"];
  outcomeLabel: string;
  detail?: string;
  source?: string;
};

export function describeBranches(transition?: LuaTransition | null): BranchView[] {
  if (!transition || !Array.isArray(transition.branches)) return [];
  return transition.branches.map((branch) => ({
    label: branch.label,
    outcome: branch.outcome,
    outcomeLabel: branch.outcome === "taken" ? "taken" : branch.outcome === "skipped" ? "skipped" : "not reached",
    detail: branch.detail,
    source: branch.source,
  }));
}

/* ------------------------------------------------------------------ */
/* Change grouping and filtering                                       */
/* ------------------------------------------------------------------ */

export type ChangeGroup = {
  id: string;
  step?: number | null;
  toStep?: number | null;
  transitionId?: string;
  transitionKind?: LuaTransition["kind"];
  title: string;
  order: number;
  changes: LuaChange[];
};

export function groupChangesForTransition(transition: LuaTransition): ChangeGroup {
  const changes = Array.isArray(transition.changes) ? transition.changes : [];
  let title = `Step ${transition.step}`;
  if (transition.kind === "line") title = `Line step ${transition.fromStep} → ${transition.toStep} · constituent changes in execution order`;
  else if (transition.kind === "run") title = `Run ${transition.fromStep} → ${transition.toStep} · constituent changes in execution order`;
  else if (transition.kind === "terminal") title = `Terminal step ${transition.step}`;
  else if (transition.kind === "gc") title = `GC step ${transition.step}`;
  else if (transition.opcode) title = `${transition.opcode} · step ${transition.step}`;
  return {
    id: transition.id,
    step: transition.step,
    toStep: transition.toStep,
    transitionId: transition.id,
    transitionKind: transition.kind,
    title,
    order: 1,
    changes,
  };
}

export function groupChangesByTransition(entries: LuaHistoryEntry[]): ChangeGroup[] {
  const groups = new Map<string, ChangeGroup>();
  let nextOrder = 1;
  for (const entry of entries ?? []) {
    if (!entry) continue;
    const change = entry.change;
    if (!change) continue;
    // A line/run transition can contribute changes at several steps; group by
    // transition identity first so its constituent changes stay in execution
    // order across the whole step.
    const key = entry.transitionId ? `transition:${entry.transitionId}` : `step:${entry.step}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        id: entry.transitionId ?? `step:${entry.step}`,
        step: entry.step ?? null,
        transitionId: entry.transitionId,
        title: entry.transitionId ? `Transition ${entry.transitionId} · step ${entry.step}` : `Step ${entry.step}`,
        order: nextOrder++,
        changes: [],
        transitionKind: entry.transitionId ? "line" : undefined,
      };
      groups.set(key, group);
    }
    group.changes.push(change);
    if (entry.step !== undefined && entry.step !== null) {
      if (group.step === null || group.step === undefined) group.step = entry.step;
      group.toStep = entry.step;
    }
  }
  return [...groups.values()];
}

export function changeSearchText(change: LuaChange): string {
  const valueText = (value?: LuaObservedValue | null) => value ? [
    value.tag,
    String(value.value),
    value.objectId ?? "",
    value.objectAddress !== undefined ? formatAddress(value.objectAddress) : "",
  ].join(" ") : "";
  return [
    change.kind,
    changeKindLabel(change.kind),
    change.label,
    formatSubject(change.subject),
    change.local ? `local ${change.local}` : "",
    change.field !== undefined ? `field ${change.field}` : "",
    change.objectId ? `object ${change.objectId}` : "",
    change.activation ?? "",
    valueText(change.before),
    valueText(change.after),
  ].join(" ").toLowerCase();
}

export function filterChanges(changes: LuaChange[] | null | undefined, query: string): LuaChange[] {
  const list = Array.isArray(changes) ? changes : [];
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return list;
  return list.filter((change) => {
    const haystack = changeSearchText(change);
    return tokens.every((token) => {
      if (token.startsWith("kind:")) {
        const wanted = token.slice(5);
        const kindText = `${change.kind} ${changeKindLabel(change.kind)}`.toLowerCase();
        return kindText.includes(wanted);
      }
      return haystack.includes(token);
    });
  });
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

export function eventRowKey(entry: LuaHistoryEntry): string {
  const trace = entry.trace;
  return [
    entry.transitionId ?? "no-transition",
    entry.step,
    trace?.hook ?? "no-hook",
    trace?.category ?? "",
    trace?.name ?? "",
  ].join(":");
}

export function eventKindLabel(trace: LuaTrace): string {
  const category = trace.category?.trim();
  const name = trace.name?.trim();
  if (category && name) return `${category}.${name}`;
  return name || category || "event";
}

export function eventSubjectLabel(trace: LuaTrace): string {
  const subject = formatSubject(trace.subject);
  return trace.aux !== 0 && trace.aux !== undefined ? `${subject} · aux ${trace.aux}` : subject;
}

export type EventFilter = {
  kind?: string;
  subject?: string;
  query?: string;
};

/**
 * Stable event kind taxonomy. Every canonical option value is also the exact
 * label users see in the Events list (`category.name`, via eventKindLabel);
 * eventKindOptionLabel documents that identity mapping.
 *
 * The list combines the trace labels emitted by the Lua overlay/bridge with
 * the worker's history-kind aliases ("call", "return", "metamethod", "gc",
 * "weak-clear", ...). Keeping the full taxonomy independent of the current
 * trace window means categories such as tail calls, coroutine transfers,
 * errors, upvalues, metamethods, resizes, barriers and finalizers remain
 * selectable even when no matching event is currently retained.
 */
const CANONICAL_EVENT_KIND_VALUES = [
  "alloc.alloc",
  "alloc.free",
  "alloc.realloc",
  "call",
  "call.pop-frame",
  "call.push-frame",
  "call.tail-call",
  "collision",
  "compiler.token",
  "coroutine.resume",
  "coroutine.yield",
  "error.throw",
  "free",
  "gc",
  "gc.finalizer",
  "gc.forward-barrier",
  "gc.state-transition",
  "gc.sweep-free",
  "gc.weak-clear-key",
  "gc.weak-clear-value",
  "metamethod",
  "metamethod.binary-fallback",
  "metamethod.index-call",
  "resize",
  "table.brent-displace",
  "table.rehash",
  "upvalue.close",
  "upvalue.open",
  "vm.fetch",
  "weak-clear",
] as const;

/** Canonical options in predictable (sorted) order. */
export const CANONICAL_EVENT_KINDS: readonly string[] = Object.freeze(
  [...new Set<string>(CANONICAL_EVENT_KIND_VALUES)].sort(),
);

const CANONICAL_EVENT_KIND_SET = new Set(CANONICAL_EVENT_KINDS);
const CANONICAL_EVENT_KIND_LOWER = new Set(CANONICAL_EVENT_KINDS.map((kind) => kind.toLowerCase()));

/**
 * Canonical option values are already the user-facing event labels
 * (`category.name`, e.g. "alloc.alloc" or "gc.weak-clear-value"), so the
 * mapping is intentionally the identity function. Aggregate alias options
 * ("call", "gc", "weak-clear", ...) likewise use their visible alias text.
 */
export function eventKindOptionLabel(option: string): string {
  return option;
}

/**
 * Match a trace against a kind filter using the same category/name/alias
 * semantics as the worker's history queries, plus exact display-label
 * matching for canonical options (e.g. "call.push-frame").
 */
export function eventKindMatches(trace: LuaTrace, kind: string | undefined): boolean {
  const normalized = kind?.trim().toLowerCase() ?? "";
  if (!normalized || normalized === "all") return true;
  const full = eventKindLabel(trace).toLowerCase();
  const category = (trace.category ?? "").trim().toLowerCase();
  const name = (trace.name ?? "").trim().toLowerCase();
  if (full === normalized || category === normalized || name === normalized) return true;
  if (normalized === "allocation" || normalized === "alloc")
    return category === "alloc" && (name === "alloc" || name === "realloc");
  if (normalized === "free")
    return (category === "alloc" && name === "free") || (category === "gc" && name === "sweep-free");
  if (normalized === "gc") return category === "gc";
  if (normalized === "upvalue") return category === "upvalue";
  if (normalized === "table") return category === "table" || trace.rehash !== undefined;
  if (normalized === "resize" || normalized === "rehash") return trace.rehash !== undefined;
  if (normalized === "collision" || normalized === "brent")
    return category === "table" &&
      ["brent-displace", "move-collision", "chain-link", "free-position", "main-position"].includes(name);
  if (normalized === "metamethod") return category === "metamethod";
  if (normalized === "weak-clear" || normalized === "weak")
    return name.startsWith("weak-clear") || (category === "gc" && name.includes("weak"));
  if (normalized === "call")
    return category === "call" && (name === "push-frame" || name === "tail-call");
  if (normalized === "return") return category === "call" && name === "pop-frame";
  if (normalized === "tail-call" || normalized === "tailcall") return category === "call" && name === "tail-call";
  if (normalized === "yield" || normalized === "resume") return category === "coroutine" && name === normalized;
  if (normalized === "error") return category === "error";
  return name.includes(normalized) || category.includes(normalized);
}

export function filterEvents(entries: LuaHistoryEntry[] | null | undefined, filter: EventFilter = {}): LuaHistoryEntry[] {
  const list = (Array.isArray(entries) ? entries : []).filter((entry) => Boolean(entry?.trace));
  const kindFilter = filter.kind?.trim().toLowerCase() ?? "";
  const subjectFilter = filter.subject?.trim().toLowerCase() ?? "";
  const queryFilter = filter.query?.trim().toLowerCase() ?? "";
  return list.filter((entry) => {
    const trace = entry.trace!;
    if (kindFilter && kindFilter !== "all" && !eventKindMatches(trace, kindFilter)) return false;
    if (subjectFilter) {
      const subjectText = [
        String(trace.subject),
        trace.aux !== undefined ? String(trace.aux) : "",
        trace.subject !== undefined ? `@0x${Number(trace.subject).toString(16)}` : "",
      ].join(" ").toLowerCase();
      if (!subjectText.includes(subjectFilter)) return false;
    }
    if (queryFilter) {
      const haystack = [
        eventKindLabel(trace),
        trace.category ?? "",
        trace.name ?? "",
        trace.file ?? "",
        trace.line !== undefined ? String(trace.line) : "",
        trace.file && trace.line !== undefined ? `${trace.file}:${trace.line}` : "",
        trace.text ?? "",
        String(trace.subject),
        trace.aux !== undefined ? String(trace.aux) : "",
      ].join(" ").toLowerCase();
      if (!haystack.includes(queryFilter)) return false;
    }
    return true;
  });
}

export type EventGroup = {
  kind: string;
  title: string;
  entries: LuaHistoryEntry[];
};

export function groupEventsByKind(entries: LuaHistoryEntry[] | null | undefined, filter: EventFilter = {}): EventGroup[] {
  const filtered = filterEvents(entries, filter);
  const groups = new Map<string, EventGroup>();
  for (const entry of filtered) {
    const trace = entry.trace!;
    const kind = eventKindLabel(trace);
    let group = groups.get(kind);
    if (!group) {
      group = { kind, title: kind, entries: [] };
      groups.set(kind, group);
    }
    group.entries.push(entry);
  }
  return [...groups.values()];
}

export function eventKindOptions(entries: LuaHistoryEntry[] | null | undefined): string[] {
  const observed = new Set<string>();
  for (const entry of entries ?? []) {
    if (!entry?.trace) continue;
    const label = eventKindLabel(entry.trace);
    if (!CANONICAL_EVENT_KIND_LOWER.has(label.toLowerCase())) observed.add(label);
  }
  return [
    ...CANONICAL_EVENT_KINDS,
    ...[...observed].filter((label) => !CANONICAL_EVENT_KIND_SET.has(label)).sort(),
  ];
}

/* ------------------------------------------------------------------ */
/* Availability                                                        */
/* ------------------------------------------------------------------ */

export type DataAvailability = {
  unavailable?: boolean | string;
  gap?: boolean | string;
  partial?: boolean;
  detail?: string;
  earliestStep?: number | null;
  latestStep?: number | null;
  total?: number | null;
};

export type AvailabilityNotice = {
  tone: "unavailable" | "gap" | "partial" | "info";
  text: string;
};

export function describeAvailability(availability?: DataAvailability | null, noun = "data"): AvailabilityNotice[] {
  if (!availability) return [];
  const notices: AvailabilityNotice[] = [];
  if (availability.unavailable) {
    const reason = typeof availability.unavailable === "string" ? availability.unavailable : `${noun} is unavailable at this position.`;
    notices.push({ tone: "unavailable", text: `Unavailable — ${reason}` });
  }
  if (availability.gap) {
    const reason = typeof availability.gap === "string" ? availability.gap : "some steps were not retained.";
    notices.push({ tone: "gap", text: `History gap — ${reason}` });
  }
  if (availability.partial) {
    notices.push({ tone: "partial", text: `Partial ${noun} — the retained records are incomplete or truncated.` });
  }
  if (availability.detail) {
    notices.push({ tone: "info", text: availability.detail });
  }
  if (availability.earliestStep !== undefined && availability.earliestStep !== null
    && availability.latestStep !== undefined && availability.latestStep !== null) {
    notices.push({
      tone: "info",
      text: `Retained range: steps ${availability.earliestStep}–${availability.latestStep}${availability.total !== undefined && availability.total !== null ? ` · ${availability.total} recorded` : ""}.`,
    });
  } else if (availability.total !== undefined && availability.total !== null) {
    notices.push({ tone: "info", text: `Total recorded: ${availability.total}.` });
  }
  return notices;
}

/* ------------------------------------------------------------------ */
/* Watches                                                             */
/* ------------------------------------------------------------------ */

export type WatchStatus = "active" | "scope-exited" | "freed" | "unavailable" | "unknown";
export type WatchMatchKind = "binding" | "object-mutation" | "object-freed";
export type WatchMatch = { change: LuaChange; match: WatchMatchKind };

export type WatchOutcome = "changed" | "complete" | "error" | "cancelled" | "exhausted";

export type WatchEntry = {
  id?: string;
  watch: LuaWatch;
  label?: string;
  status?: WatchStatus;
  statusDetail?: string;
  matches?: WatchMatch[];
  lastChange?: LuaChange;
  lastMatchKind?: WatchMatchKind;
  outcome?: WatchOutcome;
  outcomeReason?: string;
};

export type WatchDisplay = {
  id: string;
  watch: LuaWatch;
  label: string;
  target: string;
  status: WatchStatus;
  statusLabel: string;
  statusDetail?: string;
  matches: WatchMatch[];
  last?: WatchMatch;
  lastChange?: LuaChange;
  lastMatchKind?: WatchMatchKind;
  outcome?: WatchOutcome;
  outcomeReason?: string;
  outcomeLabel?: string;
  outcomeDetail?: string;
};

export function watchKey(watch: LuaWatch): string {
  return JSON.stringify([
    watch.kind,
    watch.thread ?? null,
    watch.frameAddress ?? null,
    watch.activation ?? null,
    watch.proto ?? null,
    watch.local ?? null,
    watch.register ?? null,
    watch.objectId ?? null,
    watch.objectAddress ?? null,
    watch.key ?? null,
  ]);
}

export function watchTargetLabel(watch: LuaWatch): string {
  let target: string;
  switch (watch.kind) {
    case "register":
      target = `R${watch.register ?? "?"}`;
      break;
    case "local":
      target = `local ${watch.local ?? watch.label ?? "?"}`;
      break;
    case "upvalue":
      target = `upvalue ${watch.local ?? watch.label ?? "?"}`;
      break;
    case "field":
      target = `${watch.objectId ?? (watch.objectAddress !== undefined ? formatAddress(watch.objectAddress) : "object")}.${watch.key !== undefined ? String(watch.key) : "*"}`;
      break;
    default:
      target = "watch";
  }
  const scopeParts: string[] = [];
  if (watch.activation) scopeParts.push(watch.activation);
  if (watch.frameAddress !== undefined) scopeParts.push(`frame ${formatAddress(watch.frameAddress)}`);
  if (watch.thread !== undefined) scopeParts.push(`thread ${watch.thread}`);
  if (watch.proto !== undefined) scopeParts.push(`proto ${watch.proto}`);
  return scopeParts.length ? `${target} @ ${scopeParts.join(" · ")}` : target;
}

export function watchDescriptor(watch: LuaWatch): string {
  return watch.label ? `${watch.label} · ${watchTargetLabel(watch)}` : watchTargetLabel(watch);
}

function scopeMatchesBinding(watch: LuaWatch, change: LuaChange): boolean {
  if (watch.thread !== undefined && change.thread !== watch.thread) return false;
  if (watch.frameAddress !== undefined && change.frameAddress !== watch.frameAddress) return false;
  if (watch.activation !== undefined && change.activation !== watch.activation) return false;
  if (watch.proto !== undefined) {
    const proto = (change as LuaChange & { proto?: number }).proto;
    // Most observed changes do not carry a proto address; only reject when
    // the change explicitly identifies a different prototype.
    if (proto !== undefined && proto !== watch.proto) return false;
  }
  return true;
}

function localNameMatch(want: string | undefined, change: LuaChange): boolean {
  if (!want) return false;
  if (change.local !== undefined) return change.local === want;
  if (change.kind === "binding" || change.kind === "upvalue") {
    const label = change.label?.trim();
    if (!label) return false;
    if (label === want) return true;
    return label === `${want}()` || label.endsWith(` ${want}`) || label.endsWith(` ${want}()`);
  }
  return false;
}

function watchObjectMatches(watch: LuaWatch, change: LuaChange): boolean {
  if (watch.objectId !== undefined) {
    // An address is not a substitute for an object id: Lua can reuse the
    // address after collection, so an address-only event cannot identify the
    // watched incarnation.
    return change.objectId === watch.objectId
      || (typeof change.subject === "string" && change.subject === watch.objectId)
      || change.before?.objectId === watch.objectId
      || change.after?.objectId === watch.objectId;
  }
  if (watch.objectAddress !== undefined) {
    if (change.subject === watch.objectAddress) return true;
    if (typeof change.subject === "string" && (
      change.subject === formatAddress(watch.objectAddress)
      || change.subject.toLowerCase() === `0x${watch.objectAddress.toString(16)}`
      || change.subject.toLowerCase() === `@0x${watch.objectAddress.toString(16)}`
    )) return true;
  }
  return false;
}

function watchFieldMatches(watch: LuaWatch, change: LuaChange): boolean {
  if (watch.key === undefined) return true;
  const key = String(watch.key);
  if (change.field !== undefined) return change.field === key;
  return change.label === key || change.label?.endsWith(`.${key}`) === true;
}

/**
 * Classify an observed change against a watch. Returns "binding" for a
 * changed slot/local/upvalue, "object-mutation" for a field/object change,
 * "object-freed" for reclamation of a watched object, and null when the
 * change does not belong to this watch. Supplied scope qualifiers must match.
 */
export function classifyWatchChange(watch: LuaWatch, change: LuaChange): WatchMatchKind | null {
  if (!watch || !change) return null;
  const changeRegister = registerFromChange(change);
  if (change.kind === "free" && watchObjectMatches(watch, change)) return "object-freed";

  if (watch.kind === "register") {
    if (watch.register !== undefined && change.kind === "register" && changeRegister === watch.register && scopeMatchesBinding(watch, change)) {
      return "binding";
    }
    if (watch.objectId !== undefined && change.kind === "object" && watchObjectMatches(watch, change) && watchFieldMatches(watch, change)) {
      return "object-mutation";
    }
    return null;
  }

  if (watch.kind === "local") {
    const name = watch.local ?? watch.label;
    const isLocalChange = change.kind === "binding"
      || (change.kind === "register" && change.local !== undefined);
    if (isLocalChange && localNameMatch(name, change) && scopeMatchesBinding(watch, change)) return "binding";
    if (watch.objectId !== undefined && change.kind === "object" && watchObjectMatches(watch, change) && watchFieldMatches(watch, change)) {
      return "object-mutation";
    }
    return null;
  }

  if (watch.kind === "upvalue") {
    const name = watch.local ?? watch.label;
    if (change.kind === "upvalue" && localNameMatch(name, change) && scopeMatchesBinding(watch, change)) return "binding";
    if (watch.objectId !== undefined && change.kind === "object" && watchObjectMatches(watch, change) && watchFieldMatches(watch, change)) {
      return "object-mutation";
    }
    return null;
  }

  if (watch.kind === "field") {
    if (change.kind === "object" && watchObjectMatches(watch, change) && watchFieldMatches(watch, change)) {
      return "object-mutation";
    }
    return null;
  }
  return null;
}

export function watchMatchesChange(watch: LuaWatch, change: LuaChange): boolean {
  return classifyWatchChange(watch, change) !== null;
}

export function watchMatches(watch: LuaWatch, changes: LuaChange[] | null | undefined): WatchMatch[] {
  const matches: WatchMatch[] = [];
  for (const change of changes ?? []) {
    if (!change) continue;
    const match = classifyWatchChange(watch, change);
    if (match) matches.push({ change, match });
  }
  return matches;
}

export function watchStatusLabel(status: WatchStatus): string {
  switch (status) {
    case "active": return "active";
    case "scope-exited": return "scope exited";
    case "freed": return "object freed";
    case "unavailable": return "unavailable";
    default: return "status not supplied";
  }
}

export function watchMatchLabel(match: WatchMatchKind): string {
  switch (match) {
    case "binding": return "binding changed";
    case "object-mutation": return "object mutated";
    case "object-freed": return "object freed";
    default: return "changed";
  }
}

export function watchOutcomeLabel(outcome: WatchOutcome): string {
  switch (outcome) {
    case "changed": return "changed";
    case "complete": return "complete";
    case "error": return "error";
    case "cancelled": return "cancelled";
    case "exhausted": return "exhausted";
    default: return "unavailable";
  }
}

export type WatchOutcomeInfo = {
  outcome: WatchOutcome;
  reason?: string;
  change?: LuaChange | null;
  step?: number | null;
};

export type WatchStatusContext = {
  snapshot?: LuaSnapshot | null;
  proto?: LuaProto | null;
  protos?: LuaProto[] | null;
  blocks?: LuaBlock[] | null;
  inspection?: LuaObjectInspection | null;
  lastChange?: LuaChange | null;
  matches?: WatchMatch[];
  outcome?: WatchOutcomeInfo | null;
};

export type WatchStatusInput = WatchStatusContext & { watch: LuaWatch };

export type WatchStatusResult = {
  status: WatchStatus;
  statusDetail?: string;
  lastMatchKind?: WatchMatchKind;
  lastChange?: LuaChange;
  outcome?: WatchOutcome;
  outcomeReason?: string;
};

type PartialWatchStatus = {
  status?: WatchStatus;
  detail?: string;
  matchKind?: WatchMatchKind;
};

function collectProtoList(list: LuaProto[] | null | undefined, out: LuaProto[] = []): LuaProto[] {
  for (const item of list ?? []) {
    if (!item) continue;
    out.push(item);
    if (Array.isArray(item.children)) collectProtoList(item.children, out);
  }
  return out;
}

function findWatchProto(context: WatchStatusContext, address: number): LuaProto | undefined {
  if (context.proto && context.proto.address === address) return context.proto;
  const list: LuaProto[] = [];
  collectProtoList(context.protos, list);
  if (context.proto) collectProtoList([context.proto], list);
  return list.find((item) => item.address === address);
}

function currentStatusLuaFrame(snapshot: LuaSnapshot): LuaSnapshot["callInfos"][number] | undefined {
  const frames = snapshot.callInfos ?? [];
  return frames.find((frame) => frame.current && frame.isLua)
    ?? [...frames].reverse().find((frame) => frame.isLua);
}

function outcomeReasonDetail(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) return "";
  const known: Record<string, string> = {
    "watch-object-freed": "Watched object was freed.",
    "watch-value-changed": "Watch value changed.",
    "program-complete": "Program completed before the watch changed.",
    "program-already-complete": "Program had already completed.",
    "program-already-errored": "Program had already errored; the watch was not evaluated.",
    "runtime-error": "Program stopped on a runtime error before the watch changed.",
    "breakpoint": "Run stopped at a breakpoint before the watch changed.",
    "step-budget-exhausted": "Run reached the step budget without a change.",
    "cancelled": "Run was cancelled before the watch changed.",
  };
  if (known[trimmed.toLowerCase()]) return known[trimmed.toLowerCase()];
  return trimmed.endsWith(".") ? trimmed : `${trimmed}.`;
}

function classifyWatchReason(reason: string | undefined): PartialWatchStatus | undefined {
  const normalized = reason?.trim().toLowerCase() ?? "";
  if (!normalized) return undefined;
  const detail = outcomeReasonDetail(reason!);
  if (
    normalized === "watch-object-freed"
    || /watched object was freed|watched object.*freed|object was freed|object freed/.test(normalized)
    || /allocation was replaced by a different object/.test(normalized)
  ) {
    return { status: "freed", detail };
  }
  if (
    /frame exited|frame .*not active|frame address was reused|left scope|no longer active|not active at this execution position|is not bound to r/.test(normalized)
  ) {
    return { status: "scope-exited", detail };
  }
  if (
    /subject could not be resolved|watch subject|not a live object identity|prototype is unavailable|prototype is no longer available|not declared by the active prototype|outside the captured stack window|requires a register or local name|does not resolve to a live upvalue|not present in the active closure|requires a lua closure frame|does not reference a collectable closure|subject is not a table|requires a key|unsupported watch kind/.test(normalized)
  ) {
    return { status: "unavailable", detail };
  }
  return undefined;
}

function evaluateWatchOutcome(watch: LuaWatch, outcome: WatchOutcomeInfo | null | undefined): PartialWatchStatus | undefined {
  if (!outcome) return undefined;
  const reason = outcome.reason?.trim() ?? "";
  const reasonClass = classifyWatchReason(reason);
  const matchKind = outcome.change ? classifyWatchChange(watch, outcome.change) ?? undefined : undefined;
  if (matchKind === "object-freed") {
    const step = outcome.step ?? outcome.change?.label?.match(/step (\d+)/i)?.[1];
    return {
      status: "freed",
      detail: `Watched object was freed${step ? ` at step ${step}` : ""}.`,
      matchKind,
    };
  }
  if (reasonClass) return { ...reasonClass, matchKind };
  const detailFor = () => (reason ? outcomeReasonDetail(reason) : undefined);
  if (outcome.outcome === "changed") {
    const step = outcome.step !== undefined && outcome.step !== null ? ` at step ${outcome.step}` : "";
    if (matchKind === "binding") {
      return { status: "active", detail: `Worker observed a binding change${step}.`, matchKind };
    }
    if (matchKind === "object-mutation") {
      return { status: "active", detail: `Worker observed an object mutation${step}.`, matchKind };
    }
    if (matchKind === "object-freed") {
      return { status: "freed", detail: `Worker observed the watched object freed${step}.`, matchKind };
    }
    return {
      status: "active",
      detail: reason && reason !== "watch-value-changed"
        ? `Worker observed a change: ${outcomeReasonDetail(reason)}`
        : `Worker observed a change${step}.`,
      matchKind,
    };
  }
  if (outcome.outcome === "complete") {
    return {
      status: "active",
      detail: reason ? `Worker completed: ${detailFor()}` : "Worker completed without a change.",
      matchKind,
    };
  }
  if (outcome.outcome === "cancelled") {
    return {
      status: "active",
      detail: detailFor() ?? "Run was cancelled before the watch changed.",
      matchKind,
    };
  }
  if (outcome.outcome === "exhausted") {
    return {
      status: "active",
      detail: detailFor() ?? "Run reached the step budget without a change.",
      matchKind,
    };
  }
  if (outcome.outcome === "error") {
    if (reason.toLowerCase() === "runtime-error") {
      return {
        status: "active",
        detail: detailFor() ?? "Program stopped on a runtime error before the watch changed.",
        matchKind,
      };
    }
    if (reason.toLowerCase() === "program-already-errored") {
      return {
        status: "unavailable",
        detail: detailFor() ?? "Program had already errored; the watch was not evaluated.",
        matchKind,
      };
    }
    return {
      status: "unavailable",
      detail: `Worker could not resolve or run this watch${reason ? `: ${outcomeReasonDetail(reason)}` : "."}`,
      matchKind,
    };
  }
  return undefined;
}

function evaluateBindingScope(watch: LuaWatch, context: WatchStatusContext): PartialWatchStatus | undefined {
  if (watch.kind === "field") return undefined;
  if (watch.kind === "upvalue" && (watch.objectId !== undefined || watch.objectAddress !== undefined)) return undefined;
  const snapshot = context.snapshot;
  if (!snapshot) return undefined;
  const frames = (snapshot.callInfos ?? []).filter((frame) => frame.isLua);
  let frame: LuaSnapshot["callInfos"][number] | undefined;
  if (watch.frameAddress !== undefined) {
    frame = frames.find((item) => item.address === watch.frameAddress);
    if (!frame) {
      if (snapshot.step > 0) {
        return {
          status: "scope-exited",
          detail: `Frame ${formatAddress(watch.frameAddress)} is no longer on the stack.`,
        };
      }
      return undefined;
    }
  } else if (watch.activation !== undefined) {
    frame = frames.find((item) => (item.activation ?? findWatchProto(context, item.proto)?.name) === watch.activation);
    if (!frame) {
      if (snapshot.step > 0) {
        return {
          status: "scope-exited",
          detail: `Activation "${watch.activation}" is no longer on the stack.`,
        };
      }
      return undefined;
    }
  } else if (watch.kind === "register" || watch.kind === "local") {
    frame = currentStatusLuaFrame(snapshot);
    if (!frame) {
      if (snapshot.step > 0) {
        return { status: "scope-exited", detail: "No Lua frame is active at this position." };
      }
      return undefined;
    }
  }
  if (!frame) return undefined;
  if (watch.proto !== undefined && frame.proto !== watch.proto) {
    return {
      status: "scope-exited",
      detail: `Frame address was reused by a different activation (proto ${frame.proto}).`,
    };
  }
  const proto = findWatchProto(context, frame.proto);
  if (!proto) {
    if (watch.kind === "register" || watch.kind === "local" || watch.kind === "upvalue") {
      return {
        status: "unavailable",
        detail: `Prototype ${frame.proto} for the watched frame is unavailable.`,
      };
    }
    return undefined;
  }
  if (watch.activation !== undefined && (frame.activation ?? proto.name) !== watch.activation) {
    return {
      status: "scope-exited",
      detail: `Frame address was reused by activation "${frame.activation || proto.name || "unknown"}".`,
    };
  }
  const locals = Array.isArray(proto.locals) ? proto.locals : [];
  const active = locals.filter((local) => local.startPc <= frame!.pc && frame!.pc < local.endPc);
  if (watch.kind === "local") {
    const name = watch.local ?? watch.label;
    if (name && active.findIndex((local) => local.name === name) < 0) {
      return {
        status: "scope-exited",
        detail: `Local ${name} left scope at PC ${frame.pc}.`,
      };
    }
  } else if (watch.kind === "register") {
    if (watch.register === undefined && watch.local === undefined) {
      return { status: "unavailable", detail: "Register watch has neither a register nor a local name." };
    }
    if (watch.register !== undefined) {
      if (watch.register < 0 || frame.baseSlot + watch.register >= frame.topSlot) {
        return {
          status: "scope-exited",
          detail: `Register R${watch.register} is outside the active frame's stack window.`,
        };
      }
      if (watch.local && active[watch.register]?.name !== watch.local) {
        return {
          status: "scope-exited",
          detail: `Local ${watch.local} is no longer bound to R${watch.register} at PC ${frame.pc}.`,
        };
      }
    } else if (watch.local) {
      if (active.findIndex((local) => local.name === watch.local) < 0) {
        return {
          status: "scope-exited",
          detail: `Local ${watch.local} left scope at PC ${frame.pc}.`,
        };
      }
    }
  } else if (watch.kind === "upvalue") {
    const name = watch.local ?? watch.label;
    if (name && !(proto.upvalues ?? []).some((upvalue) => upvalue.name === name)) {
      return {
        status: "scope-exited",
        detail: `Upvalue ${name} is not declared by the active prototype.`,
      };
    }
  }
  return { status: "active" };
}

function evaluateObjectStatus(watch: LuaWatch, context: WatchStatusContext): PartialWatchStatus | undefined {
  const objectTarget = watch.kind === "field" || watch.objectId !== undefined || watch.objectAddress !== undefined;
  if (!objectTarget) return undefined;
  if (watch.kind === "field" && !watch.objectId && watch.objectAddress === undefined) {
    return { status: "unavailable", detail: "Field watch has no object id or object address." };
  }
  const inspection = context.inspection;
  const inspectionMatches = Boolean(inspection && (
    (watch.objectId !== undefined && inspection.objectId === watch.objectId)
    || (watch.objectId === undefined && watch.objectAddress !== undefined && inspection.address === watch.objectAddress)
  ));
  const matchingInspection = inspectionMatches ? inspection : undefined;
  if (matchingInspection?.gc?.freedStep && matchingInspection.gc.freedStep > 0) {
    return {
      status: "freed",
      detail: `Watched object ${matchingInspection.label || matchingInspection.objectId} was freed at step ${matchingInspection.gc.freedStep}.`,
    };
  }
  let address = matchingInspection?.address ?? watch.objectAddress;
  if (address !== undefined && context.blocks?.length) {
    const incarnations = context.blocks.filter((block) => block.address === address);
    const attachment = findBlockForAddress(context.blocks, address);
    // Blocks describe address lifetimes, not object ids. They can prove that
    // an address-only target is currently allocated, but cannot prove that a
    // stale id still denotes the new allocation at the same address.
    if (watch.objectId !== undefined && !matchingInspection) {
      if (incarnations.some((block) => block.freed !== 0) && attachment?.live) {
        return { status: "unknown", detail: `Address ${formatAddress(address)} has been reused; allocation history cannot confirm object ${watch.objectId}.` };
      }
      if (attachment && !attachment.live) {
        return { status: "freed", detail: `Watched object ${watch.objectId} was freed${attachment.freedStep ? ` at step ${attachment.freedStep}` : ""}.` };
      }
      return { status: "unknown", detail: `Allocation data cannot confirm object id ${watch.objectId} at ${formatAddress(address)}.` };
    }
    if (attachment && !attachment.live) {
      return {
        status: "freed",
        detail: `Watched object ${formatAddress(address)} was freed${attachment.freedStep ? ` at step ${attachment.freedStep}` : ""}.`,
      };
    }
    if (attachment && attachment.live) return { status: "active" };
  }
  if (matchingInspection) return { status: "active" };
  if (watch.objectId !== undefined && address !== undefined && !matchingInspection) {
    return { status: "unknown", detail: `No inspection confirms that object id ${watch.objectId} is the current object at ${formatAddress(address)}.` };
  }
  if (inspection && watch.kind === "field" && !inspectionMatches) {
    return {
      status: "unknown",
      detail: `Supplied object inspection is for ${inspection.objectId}, not the watched object.`,
    };
  }
  if (watch.kind === "field" && watch.objectId && !matchingInspection && !context.blocks) {
    return undefined;
  }
  return undefined;
}

/**
 * Combine worker WATCH_RESULT outcome/reason with current blocks, frame
 * activation, and local scope to produce one watch status and detail copy.
 */
export function resolveWatchStatus(input: WatchStatusInput): WatchStatusResult {
  const { watch, outcome } = input;
  const lastChange = input.lastChange ?? outcome?.change ?? input.matches?.at(-1)?.change ?? undefined;
  const matchKind = lastChange ? classifyWatchChange(watch, lastChange) ?? undefined : undefined;
  const outcomeStatus = evaluateWatchOutcome(watch, outcome);
  const scopeStatus = evaluateBindingScope(watch, input);
  const objectStatus = evaluateObjectStatus(watch, input);
  const outcomeMeta = outcome
    ? { outcome: outcome.outcome, outcomeReason: outcome.reason }
    : {};

  let result: WatchStatusResult;
  if (!watch) {
    result = { status: "unavailable", statusDetail: "Watch target is unavailable.", ...outcomeMeta };
  } else if (objectStatus?.status === "freed") {
    result = { status: "freed", statusDetail: objectStatus.detail, ...outcomeMeta };
  } else if (outcomeStatus?.status === "freed") {
    result = { status: "freed", statusDetail: outcomeStatus.detail, ...outcomeMeta };
  } else if (scopeStatus?.status === "scope-exited") {
    result = { status: "scope-exited", statusDetail: scopeStatus.detail, ...outcomeMeta };
  } else if (outcomeStatus?.status === "scope-exited") {
    result = { status: "scope-exited", statusDetail: outcomeStatus.detail, ...outcomeMeta };
  } else if (outcomeStatus?.status === "unavailable") {
    result = { status: "unavailable", statusDetail: outcomeStatus.detail, ...outcomeMeta };
  } else if (scopeStatus?.status === "unavailable") {
    result = { status: "unavailable", statusDetail: scopeStatus.detail, ...outcomeMeta };
  } else if (objectStatus?.status === "unavailable") {
    result = { status: "unavailable", statusDetail: objectStatus.detail, ...outcomeMeta };
  } else if (scopeStatus?.status === "active" || objectStatus?.status === "active") {
    result = {
      status: "active",
      statusDetail: outcomeStatus?.status === "active" ? outcomeStatus.detail : undefined,
      ...outcomeMeta,
    };
  } else if (outcomeStatus?.status) {
    result = {
      status: outcomeStatus.status,
      statusDetail: outcomeStatus.detail,
      ...outcomeMeta,
    };
  } else if (scopeStatus?.status === "unknown" || objectStatus?.status === "unknown") {
    result = {
      status: "unknown",
      statusDetail: scopeStatus?.detail ?? objectStatus?.detail,
      ...outcomeMeta,
    };
  } else {
    const hasEvidence = Boolean(input.snapshot || input.outcome || input.inspection || input.blocks?.length);
    result = {
      status: "unknown",
      statusDetail: hasEvidence
        ? "Watch status could not be confirmed from the supplied state."
        : undefined,
      ...outcomeMeta,
    };
  }
  if (lastChange) result.lastChange = lastChange;
  if (matchKind) result.lastMatchKind = matchKind;
  else if (outcomeStatus?.matchKind) result.lastMatchKind = outcomeStatus.matchKind;
  return result;
}

/** Apply resolveWatchStatus to a WatchEntry, preserving existing matches/history. */
export function resolveWatchEntryStatus(entry: WatchEntry, context: WatchStatusContext = {}): WatchEntry {
  const outcome = context.outcome ?? (entry.outcome
    ? { outcome: entry.outcome, reason: entry.outcomeReason, change: entry.lastChange ?? null }
    : null);
  const result = resolveWatchStatus({
    ...context,
    watch: entry.watch,
    lastChange: context.lastChange ?? entry.lastChange ?? null,
    matches: context.matches ?? entry.matches,
    outcome,
  });
  return {
    ...entry,
    ...(entry.watch ? { watch: entry.watch } : {}),
    status: result.status,
    statusDetail: result.statusDetail,
    ...(entry.lastMatchKind ?? result.lastMatchKind
      ? { lastMatchKind: entry.lastMatchKind ?? result.lastMatchKind }
      : {}),
    ...(entry.lastChange ?? result.lastChange
      ? { lastChange: entry.lastChange ?? result.lastChange }
      : {}),
    ...(entry.outcome
      ? { outcome: entry.outcome, outcomeReason: entry.outcomeReason }
      : result.outcome
        ? { outcome: result.outcome, outcomeReason: result.outcomeReason }
        : {}),
  };
}

export function resolveWatchDisplay(entry: WatchEntry, changes?: LuaChange[] | null): WatchDisplay {
  const id = entry.id ?? watchKey(entry.watch);
  const status = entry.status ?? "unknown";
  let matches: WatchMatch[];
  if (entry.matches) {
    matches = entry.matches;
  } else if (Array.isArray(changes)) {
    matches = watchMatches(entry.watch, changes);
  } else {
    matches = [];
  }
  if (entry.lastChange) {
    const existing = matches.find((item) => item.change === entry.lastChange);
    if (!existing) {
      const match = entry.lastMatchKind ?? classifyWatchChange(entry.watch, entry.lastChange);
      if (match) matches = [...matches, { change: entry.lastChange, match }];
    }
  }
  let last: WatchMatch | undefined;
  if (entry.lastChange) {
    last = matches.find((item) => item.change === entry.lastChange);
    if (!last) {
      const kind = entry.lastMatchKind ?? classifyWatchChange(entry.watch, entry.lastChange);
      if (kind) {
        last = { change: entry.lastChange, match: kind };
        matches = [...matches, last];
      }
    }
  } else {
    last = matches[matches.length - 1];
  }
  const outcomeLabel = entry.outcome ? watchOutcomeLabel(entry.outcome) : undefined;
  const outcomeDetail = entry.outcome
    ? `Worker outcome: ${outcomeLabel}${entry.outcomeReason ? ` — ${entry.outcomeReason}` : ""}.`
    : undefined;
  return {
    id,
    watch: entry.watch,
    label: entry.label ?? watchDescriptor(entry.watch),
    target: watchTargetLabel(entry.watch),
    status,
    statusLabel: watchStatusLabel(status),
    statusDetail: entry.statusDetail,
    matches,
    last,
    lastChange: entry.lastChange ?? last?.change,
    lastMatchKind: last?.match,
    outcome: entry.outcome,
    outcomeReason: entry.outcomeReason,
    outcomeLabel,
    outcomeDetail,
  };
}

export function isWatchTerminal(status: WatchStatus | undefined): boolean {
  return status === "scope-exited" || status === "freed" || status === "unavailable";
}

export * from "./watchTargets";
