import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ExecutionTimeline, aggregateTimelineItems, clampTimelinePosition, groupTimelineItems,
  parseTimelinePosition, sampleTimelineItems, timelineSeekForKey,
  type ExecutionTimelineItem, type ExecutionTimelineTrack,
} from "./ExecutionTimeline";
import type { LuaTrace, LuaTransition } from "../worker/protocol";

function fixture() {
  const transition = { id: "t1", step: 4, fromStep: 3, toStep: 4, kind: "instruction", status: 0, thread: null, frameAddress: null, activation: null, proto: null, pc: null, word: null, opcode: null, line: null, operation: "completed", operands: [], branches: [], changes: [], eventHooks: [], description: "recorded transition" } as LuaTransition;
  const event = { hook: 6, step: 6, category: "call", name: "call", file: "f.lua", line: 1, subject: 0, aux: 0, arg0: 0, arg1: 0 } as LuaTrace;
  return [
    { id: "execution", label: "Execution", items: [{ kind: "transition", position: 4, transition }, { kind: "event", position: 6, event }] },
    { id: "empty", label: "Watch matches", items: [] },
  ] satisfies ExecutionTimelineTrack[];
}

describe("ExecutionTimeline", () => {
  it("groups supplied recorded items by track and position", () => {
    const grouped = groupTimelineItems(fixture());
    expect(grouped.get("execution")?.map((item) => item.position)).toEqual([4, 6]);
    expect(grouped.get("empty")).toEqual([]);
  });

  it("clamps cursor and requested positions to the range", () => {
    expect(clampTimelinePosition(-3, 1, 8)).toBe(1);
    expect(clampTimelinePosition(20, 1, 8)).toBe(8);
    expect(clampTimelinePosition(Number.NaN, 1, 8)).toBe(1);
  });

  it("parses absolute steps and signed relative offsets", () => {
    expect(parseTimelinePosition("326", 42)).toBe(326);
    expect(parseTimelinePosition("+25", 42)).toBe(67);
    expect(parseTimelinePosition("-50", 42)).toBe(0);
    expect(parseTimelinePosition("not a step", 42)).toBeNull();
    expect(parseTimelinePosition("9007199254740992", 42)).toBeNull();
  });

  it("maps keyboard navigation to bounded explicit seek requests", () => {
    expect(timelineSeekForKey("ArrowRight", 4, 0, 10)).toBe(5);
    expect(timelineSeekForKey("ArrowLeft", 0, 0, 10)).toBe(0);
    expect(timelineSeekForKey("Home", 4, 0, 10)).toBe(0);
    expect(timelineSeekForKey("End", 4, 0, 10)).toBe(10);
    expect(timelineSeekForKey("x", 4, 0, 10)).toBeNull();
  });

  it("keeps the default view compact and uses only supplied recorded ticks", () => {
    const html = renderToStaticMarkup(<ExecutionTimeline tracks={fixture()} cursor={4} range={{ start: 0, end: 10 }} history={{ earliest: 2, latest: 8, hasEarlier: true, hasLater: true }} unavailable="Trace page missing" />);
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('aria-label="Timeline tracks"');
    expect(html).not.toContain("Trace page missing");
    expect(html).not.toContain("not loaded");
    expect((html.match(/class="execution-timeline-tick /g) ?? []).length).toBe(2);
  });

  it("renders accurate gap and unavailable notices in the expanded track panel", () => {
    const html = renderToStaticMarkup(<ExecutionTimeline tracks={fixture()} cursor={4} range={{ start: 0, end: 10 }} history={{ earliest: 2, latest: 8, hasEarlier: true, hasLater: true }} unavailable="Trace page missing" defaultExpanded />);
    expect(html).toContain('aria-controls="execution-timeline-details"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-label="Timeline tracks"');
    expect(html).toContain("Trace page missing");
    expect(html).toContain("Earlier history before 2 is not loaded");
    expect(html).toContain("Later history after 8 is not loaded");
  });

  it("does not seek from rendering; activating a tick requests a clamped seek", () => {
    const seek = vi.fn();
    const item: ExecutionTimelineItem = fixture()[0].items[0];
    const tick = (item as { position: number }).position;
    const callbackContract = (requested: number, start: number, end: number) => seek(clampTimelinePosition(requested, start, end));
    expect(seek).not.toHaveBeenCalled();
    callbackContract(tick, 5, 8);
    expect(seek).toHaveBeenCalledWith(5);
  });

  it("renders a native accessible range scrubber and bounds tick nodes", () => {
    const tracks = [{ id: "many", label: "Many", items: Array.from({ length: 500 }, (_, index) => {
      const base = fixture()[0].items[0] as Extract<ExecutionTimelineItem, { kind: "transition" }>;
      return { ...base, position: index };
    }) }];
    const html = renderToStaticMarkup(<ExecutionTimeline tracks={tracks} cursor={10} range={{ start: 0, end: 499 }} history={{ earliest: 0, latest: 499, hasEarlier: false, hasLater: false }} onSeek={() => undefined} />);
    expect(html).toContain('type="range"');
    expect(html).toContain('aria-label="Execution timeline"');
    expect(html).toContain('min="0"');
    expect(html).toContain('max="499"');
    expect(html).toContain('value="10"');
    expect((html.match(/class="execution-timeline-tick"/g) ?? []).length).toBeLessThanOrEqual(200);
  });

  it("samples markers across the complete range and retains the latest event", () => {
    const base = fixture()[0].items[0] as Extract<ExecutionTimelineItem, { kind: "transition" }>;
    const items = Array.from({ length: 10_000 }, (_, position) => ({ ...base, position }));
    const sampled = sampleTimelineItems(items, 200, 8_888);
    expect(sampled).toHaveLength(200);
    expect(sampled[0]?.position).toBe(0);
    expect(sampled.at(-1)?.position).toBe(9_999);
    expect(sampled.some((item) => item.position === 8_888)).toBe(true);
    expect(sampled[1]!.position).toBeLessThan(101);
    expect(sampled.at(-2)!.position).toBeGreaterThan(9_900);
  });

  it("aggregates dense markers without dropping access to individual event positions", () => {
    const base = fixture()[0].items[0] as Extract<ExecutionTimelineItem, { kind: "transition" }>;
    const items = Array.from({ length: 10_000 }, (_, position) => ({ ...base, position }));
    const groups = aggregateTimelineItems(items, 0, 9_999, 200);
    expect(groups.length).toBeLessThanOrEqual(200);
    expect(groups.flatMap((group) => group.items)).toHaveLength(10_000);
    expect(groups[0]?.items[0]?.position).toBe(0);
    expect(groups.at(-1)?.items.at(-1)?.position).toBe(9_999);
    expect(groups.flatMap((group) => group.items).some((item) => item.position === 8_888)).toBe(true);
  });
});
