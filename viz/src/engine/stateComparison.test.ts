import { describe, expect, it } from "vitest";
import type { LuaSnapshot } from "../worker/protocol";
import { compareSnapshots } from "./stateComparison";

function snapshot(overrides: Partial<LuaSnapshot> = {}): LuaSnapshot {
  return {
    step: 1, status: 1, result: { count: 0, startSlot: 0 },
    event: { valid: true, proto: 10, pc: 0, word: 0, line: 1 }, frames: 1,
    callInfos: [{
      address: 20, funcSlot: 0, baseSlot: 1, topSlot: 4, callstatus: 0,
      isLua: true, current: true, proto: 10, pc: 0,
    }],
    stack: [
      { slot: 1, address: 101, tag: "integer", value: 7 },
      { slot: 2, address: 102, tag: "integer", value: 8 },
      { slot: 3, address: 103, tag: "table", value: "display A" },
    ],
    openUpvalues: [], tbc: [],
    ...overrides,
  };
}

describe("compareSnapshots", () => {
  it("compares registers by frame and register identity", () => {
    const after = snapshot({
      step: 2,
      stack: [
        { slot: 1, address: 201, tag: "integer", value: 7 },
        { slot: 2, address: 202, tag: "integer", value: 9 },
        { slot: 3, address: 203, tag: "table", value: "display B" },
      ],
    });
    expect(compareSnapshots(snapshot(), after).entries.map((entry) => entry.status))
      .toEqual(["unchanged", "changed", "unavailable"]);
  });

  it("uses explicit object identity, not display strings", () => {
    const before = snapshot({ stack: [{ slot: 3, address: 103, tag: "table", value: "x", objectId: "a" }] as unknown as LuaSnapshot["stack"] });
    const after = snapshot({ stack: [{ slot: 3, address: 103, tag: "table", value: "y", objectId: "a" }] as unknown as LuaSnapshot["stack"] });
    expect(compareSnapshots(before, after).entries[2]).toMatchObject({ status: "unchanged", evidence: "object-identity" });
  });

  it("reports missing slots and truncated evidence as unavailable", () => {
    const result = compareSnapshots(snapshot(), snapshot({ stack: [], stackTruncated: true }));
    expect(result.truncated).toBe(true);
    expect(result.entries.every((entry) => entry.status === "unavailable")).toBe(true);
    expect(result.entries[0].reason).toBe("truncated");
  });

  it("flags frames whose stable scope disappeared", () => {
    const result = compareSnapshots(snapshot(), snapshot({ callInfos: [] }));
    expect(result.scopeMismatch).toBe(true);
    expect(result.entries[0]).toMatchObject({ status: "unavailable", reason: "missing-frame" });
  });
});
