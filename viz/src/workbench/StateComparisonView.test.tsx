import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { LuaSnapshot } from "../worker/protocol";
import { StateComparisonView } from "./StateComparisonView";

function snapshot(overrides: Partial<LuaSnapshot> = {}): LuaSnapshot {
  return {
    step: 4, status: 1, result: { count: 0, startSlot: 0 },
    event: { valid: true, proto: 10, pc: 0, word: 0, line: 1 }, frames: 1,
    callInfos: [{ address: 20, funcSlot: 0, baseSlot: 1, topSlot: 4, callstatus: 0, isLua: true, current: true, proto: 10, pc: 0 }],
    stack: [{ slot: 1, address: 101, tag: "integer", value: 7 }, { slot: 2, address: 102, tag: "table", value: "display" }, { slot: 3, address: 103, tag: "integer", value: 3 }],
    openUpvalues: [], tbc: [], ...overrides,
  };
}

describe("StateComparisonView", () => {
  it("offers explicit pin actions and does not claim an unpinned comparison", () => {
    const html = renderToStaticMarkup(<StateComparisonView snapshot={snapshot()} />);
    expect(html).toContain("Pin current snapshot as A");
    expect(html).toContain("Pin current snapshot as B");
    expect(html).toContain("Pin both snapshots");
    expect(html).not.toContain("unchanged");
  });

  it("discloses unavailable snapshot evidence rather than calling it unchanged", () => {
    const html = renderToStaticMarkup(<StateComparisonView />);
    expect(html).toContain("No current snapshot is available to pin");
    expect(html).not.toContain("unchanged");
  });

  it("shows changed, unchanged, and unavailable registers when pinned evidence exists", () => {
    const before = snapshot();
    const after = snapshot({ step: 5, stack: [
      { slot: 1, address: 201, tag: "integer", value: 7 },
      { slot: 2, address: 202, tag: "table", value: "different display" },
      { slot: 3, address: 203, tag: "integer", value: 9 },
    ] });
    const html = renderToStaticMarkup(<StateComparisonView snapshot={after} pins={{ a: before, b: after }} />);
    expect(html).toContain("unchanged");
    expect(html).toContain("changed");
    expect(html).toContain("unavailable");
    expect(html).toContain("object identity unavailable");
    expect(html).toContain("First divergence unavailable");
  });

  it("shows scope and truncation warnings", () => {
    const html = renderToStaticMarkup(<StateComparisonView snapshot={snapshot({ stackTruncated: true, callInfos: [] })}
      pins={{ a: snapshot(), b: snapshot({ stackTruncated: true, callInfos: [] }) }} />);
    expect(html).toContain("Scope mismatch");
    expect(html).toContain("Snapshot data is truncated");
  });
});
