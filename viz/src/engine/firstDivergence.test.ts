import { describe, expect, it } from "vitest";
import type { LuaSnapshot } from "../worker/protocol";
import { firstDivergence } from "./firstDivergence";

function snapshot(step: number, value = 1, overrides: Partial<LuaSnapshot> = {}): LuaSnapshot {
  return {
    step, status: 1, result: { count: 0, startSlot: 0 },
    event: { valid: false, proto: 0, pc: 0, word: 0, line: 0 }, frames: 1,
    callInfos: [{ address: 10, funcSlot: 0, baseSlot: 1, topSlot: 2, callstatus: 0, isLua: true, current: true, proto: 20, pc: 1 }],
    stack: [{ slot: 1, address: 30, tag: "integer", value }],
    openUpvalues: [], tbc: [], ...overrides,
  };
}

describe("firstDivergence", () => {
  it("returns the first changed register and both snapshot steps", () => {
    expect(firstDivergence([snapshot(3), snapshot(4), snapshot(5, 2)])).toMatchObject({
      status: "changed", beforeStep: 4, afterStep: 5,
      entry: { status: "changed", register: 0 },
    });
  });

  it("reports no divergence when all comparisons have adequate evidence", () => {
    expect(firstDivergence([snapshot(1), snapshot(2), snapshot(3)])).toEqual({ status: "none" });
  });

  it("does not treat truncated or missing evidence as equal", () => {
    expect(firstDivergence([snapshot(1), snapshot(2, 1, { stackTruncated: true })])).toMatchObject({
      status: "unavailable", reason: "incomplete-evidence",
    });
    expect(firstDivergence([snapshot(1), snapshot(2, 1, { stack: [] })])).toMatchObject({
      status: "unavailable", reason: "incomplete-evidence",
    });
  });

  it("reports a scope discontinuity as unavailable", () => {
    expect(firstDivergence([snapshot(1), snapshot(2, 1, { callInfos: [] })])).toMatchObject({
      status: "unavailable", reason: "scope-mismatch",
    });
  });
});
