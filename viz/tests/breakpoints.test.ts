import { describe, expect, it } from "vitest";
import { breakpointKey, matchesBreakpoint } from "../src/worker/breakpoints";

describe("Proto-scoped breakpoints", () => {
  it("distinguishes identical PCs in different nested functions", () => {
    const breakpoints = [breakpointKey(0x1000, 3)];
    expect(matchesBreakpoint(breakpoints, 0x1000, 3)).toBe(true);
    expect(matchesBreakpoint(breakpoints, 0x2000, 3)).toBe(false);
  });
});
