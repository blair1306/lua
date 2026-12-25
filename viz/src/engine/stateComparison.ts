import type { LuaCallInfo, LuaSnapshot } from "../worker/protocol";

export type StateComparisonStatus = "changed" | "unchanged" | "unavailable";
export type StateComparisonEvidence = "frame-register" | "object-identity" | "none";

export type StateComparisonEntry = {
  status: StateComparisonStatus;
  evidence: StateComparisonEvidence;
  frameAddress: number | null;
  proto: number | null;
  register: number | null;
  beforeSlot: number | null;
  afterSlot: number | null;
  reason?: "missing-frame" | "scope-mismatch" | "missing-slot" | "truncated" | "object-identity-unavailable";
};

export type StateComparison = {
  entries: StateComparisonEntry[];
  truncated: boolean;
  scopeMismatch: boolean;
};

type Slot = LuaSnapshot["stack"][number] & {
  objectId?: string;
  objectAddress?: number;
};

function validNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function sameKnownValue(left: Slot, right: Slot): boolean | null {
  const leftId = typeof left.objectId === "string" && left.objectId ? left.objectId : undefined;
  const rightId = typeof right.objectId === "string" && right.objectId ? right.objectId : undefined;
  const leftAddress = validNumber(left.objectAddress) ? left.objectAddress : undefined;
  const rightAddress = validNumber(right.objectAddress) ? right.objectAddress : undefined;

  if (leftId !== undefined && rightId !== undefined) return leftId === rightId;
  if (leftAddress !== undefined && rightAddress !== undefined) return leftAddress === rightAddress;

  const tag = left.tag.trim().toLowerCase();
  const collectable = /table|string|function|thread|userdata|lightuserdata|collectable/.test(tag);
  if (collectable) return null;
  return left.tag === right.tag && typeof left.value === typeof right.value && left.value === right.value;
}

function frameIdentity(frame: LuaCallInfo): string | null {
  if (!validNumber(frame.address) || !validNumber(frame.proto)) return null;
  return `${frame.address}:${frame.proto}`;
}

function selectedFrames(snapshot: LuaSnapshot): LuaCallInfo[] {
  return Array.isArray(snapshot?.callInfos)
    ? snapshot.callInfos.filter((frame) => frame && frame.isLua)
    : [];
}

/**
 * Compare registers of frames that have matching frame-address/prototype identity.
 * Missing evidence is always unavailable; display-formatted values are never parsed.
 */
export function compareSnapshots(before: LuaSnapshot, after: LuaSnapshot): StateComparison {
  const entries: StateComparisonEntry[] = [];
  const oldFrames = selectedFrames(before);
  const newFrames = selectedFrames(after);
  const oldByIdentity = new Map(oldFrames.map((frame) => [frameIdentity(frame), frame]));
  const newByIdentity = new Map(newFrames.map((frame) => [frameIdentity(frame), frame]));
  let scopeMismatch = false;

  const allIds = new Set([...oldByIdentity.keys(), ...newByIdentity.keys()]);
  for (const identity of allIds) {
    if (identity === null) {
      scopeMismatch = true;
      continue;
    }
    const oldFrame = oldByIdentity.get(identity);
    const newFrame = newByIdentity.get(identity);
    if (!oldFrame || !newFrame) {
      scopeMismatch = true;
      entries.push({
        status: "unavailable", evidence: "none",
        frameAddress: oldFrame?.address ?? newFrame?.address ?? null,
        proto: oldFrame?.proto ?? newFrame?.proto ?? null,
        register: null, beforeSlot: null, afterSlot: null, reason: "missing-frame",
      });
      continue;
    }
    if (!validNumber(oldFrame.baseSlot) || !validNumber(newFrame.baseSlot)
      || !validNumber(oldFrame.topSlot) || !validNumber(newFrame.topSlot)) {
      scopeMismatch = true;
      entries.push({
        status: "unavailable", evidence: "none", frameAddress: oldFrame.address,
        proto: oldFrame.proto, register: null, beforeSlot: null, afterSlot: null,
        reason: "scope-mismatch",
      });
      continue;
    }
    const registerCount = Math.max(0, Math.min(oldFrame.topSlot - oldFrame.baseSlot, newFrame.topSlot - newFrame.baseSlot));
    for (let register = 0; register < registerCount; register += 1) {
      const beforeSlot = oldFrame.baseSlot + register;
      const afterSlot = newFrame.baseSlot + register;
      const left = before.stack?.find((slot) => slot.slot === beforeSlot) as Slot | undefined;
      const right = after.stack?.find((slot) => slot.slot === afterSlot) as Slot | undefined;
      if (!left || !right) {
        entries.push({
          status: "unavailable", evidence: "none", frameAddress: oldFrame.address,
          proto: oldFrame.proto, register, beforeSlot: left ? beforeSlot : null,
          afterSlot: right ? afterSlot : null,
          reason: before.stackTruncated || after.stackTruncated ? "truncated" : "missing-slot",
        });
        continue;
      }
      const equal = sameKnownValue(left, right);
      entries.push({
        status: equal === null ? "unavailable" : equal ? "unchanged" : "changed",
        evidence: equal === null ? "none"
          : (left.objectId || right.objectId || left.objectAddress !== undefined || right.objectAddress !== undefined)
            ? "object-identity" : "frame-register",
        frameAddress: oldFrame.address, proto: oldFrame.proto, register, beforeSlot, afterSlot,
        ...(equal === null ? { reason: "object-identity-unavailable" as const } : {}),
      });
    }
  }

  return {
    entries,
    truncated: Boolean(before?.stackTruncated || after?.stackTruncated),
    scopeMismatch,
  };
}
