import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { clampPlaybackPhase, InstructionPlayback, movePlaybackPhase, playbackDelayMs } from "./InstructionPlayback";
import type { LuaTransition } from "../worker/protocol";

const transition: LuaTransition = {
  id: "transition-1", step: 5, fromStep: 4, toStep: 5, kind: "instruction", status: 0,
  thread: null, frameAddress: null, activation: null, proto: null, pc: 2, word: null,
  opcode: "ADD", line: 3, operation: "completed",
  operands: [{ label: "left", register: 1, value: { tag: "integer", value: 6 } }],
  branches: [], changes: [{ id: "change-1", kind: "register", label: "R0 written", subject: "R0", register: 0,
    before: { tag: "integer", value: 2 }, after: { tag: "integer", value: 8 } }],
  eventHooks: [], description: "Captured instruction completed",
};

describe("InstructionPlayback", () => {
  it("clamps phase navigation to its fixed three-phase sequence", () => {
    expect(clampPlaybackPhase(-1)).toBe(0);
    expect(clampPlaybackPhase(2.9)).toBe(2);
    expect(clampPlaybackPhase(12)).toBe(2);
    expect(clampPlaybackPhase(Number.NaN)).toBe(0);
    expect(movePlaybackPhase(0, -1)).toBe(0);
    expect(movePlaybackPhase(0, 1)).toBe(1);
    expect(movePlaybackPhase(2, 1)).toBe(2);
    expect(movePlaybackPhase(2, -1)).toBe(1);
  });

  it("removes playback delay when reduced motion is requested", () => {
    expect(playbackDelayMs(1, true)).toBeUndefined();
    expect(playbackDelayMs(2, false)).toBe(400);
  });

  it("starts at Read, labels evidence, and provides composable playback controls", () => {
    const reverse = vi.fn();
    const html = renderToStaticMarkup(<InstructionPlayback transition={transition} onReverse={reverse} />);
    expect(html).toContain("Read · captured operands");
    expect(html).toContain("left · R1");
    expect(html).toContain("Observed transition · completed · step 4 → 5");
    expect(html).toContain(">Play</button>");
    expect(html).toContain("Previous transition");
    expect(html).toContain('aria-label="Playback speed"');
    expect(html).toContain('aria-label="Phase navigation"');
    expect(html).toContain('aria-label="Show read phase"');
    expect(html).toContain("Next phase");
    expect(html).toContain('Previous phase</button>');
    expect(html).toContain("no uncaptured sub-events are inferred");
    expect(reverse).not.toHaveBeenCalled();
  });

  it("disables automatic playback when the user requests reduced motion", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    try {
      const html = renderToStaticMarkup(<InstructionPlayback transition={transition} />);
      expect(html).toContain("Playback disabled by reduced-motion preference");
      expect(html).toContain("automatic playback is disabled");
      expect(html).toContain("Next phase");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("does not add unrecorded operands or branches", () => {
    const html = renderToStaticMarkup(<InstructionPlayback transition={{
      ...transition, operands: [], branches: [], changes: [],
    }} />);
    expect(html).toContain("No operands captured.");
    expect(html).not.toContain("left");
    expect(html).not.toContain("No branch outcomes captured.");
    expect(html).not.toContain("R0 written");
  });

  it("renders an animated execution flow with only captured operands and effects", () => {
    const html = renderToStaticMarkup(<InstructionPlayback transition={transition} />);
    expect(html).toContain('aria-label="Animated execution flow"');
    expect(html).toContain('data-phase="read"');
    expect(html).toContain('class="instruction-playback__node" data-stage="read" aria-current="step"');
    expect(html).toContain('data-stage="execute"');
    expect(html).toContain('data-stage="write"');
    expect(html).toContain("left · R1: integer: 6");
    expect(html).toContain("R0 written: integer: 8");
    expect(html).toContain('data-connector="read-execute"');
    expect(html).toContain('data-connector="execute-write"');
    expect(html).not.toContain("is-animating");
  });

  it("labels missing flow evidence without inventing values", () => {
    const html = renderToStaticMarkup(<InstructionPlayback transition={{
      ...transition, operands: [], changes: [],
    }} />);
    expect(html).toContain("No operands captured");
    expect(html).toContain("No changes captured");
    expect(html).toContain("0 operands");
    expect(html).toContain("0 changes");
  });
});
