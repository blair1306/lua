import { describe, expect, it } from "vitest";
import type { LuaTrace } from "../src/worker/protocol";
import { latestTraceHook, mergeTraceWindow, retainedTraceHook } from "../src/workbench/traceWindow";

const event = (hook: number) => ({
  hook,
  step: 0,
  category: "test",
  name: "hook",
  file: "lvm.c",
  line: 1,
  subject: 0,
  aux: 0,
  arg0: 0,
  arg1: 0,
}) satisfies LuaTrace;

describe("trace ring UI window", () => {
  it("trims expired events before appending new absolute hook IDs", () => {
    expect(mergeTraceWindow([event(0), event(1), event(2)], [event(4)], 2))
      .toEqual([event(2), event(4)]);
  });

  it("replaces stale state on a reset and caps retained entries", () => {
    expect(mergeTraceWindow([event(0)], [event(7), event(8)], 7, true))
      .toEqual([event(7), event(8)]);
    const ring = Array.from({ length: 4097 }, (_, hook) => event(hook));
    expect(mergeTraceWindow([], ring, 0)).toHaveLength(4096);
    expect(mergeTraceWindow([], ring, 0)[0].hook).toBe(1);
  });

  it("keeps the selected absolute hook stable, clamping only expired selections", () => {
    const retained = [event(904), event(905), event(906)];
    expect(retainedTraceHook(905, retained)).toBe(905);
    expect(retainedTraceHook(3, retained)).toBe(904);
    expect(retainedTraceHook(9000, retained)).toBe(906);
    expect(latestTraceHook(5000)).toBe(4999);
  });
});
