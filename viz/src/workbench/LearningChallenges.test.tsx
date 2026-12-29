import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { LuaGcSnapshot, LuaTransition } from "../worker/protocol";
import {
  compareLearningPrediction,
  DEFAULT_CHALLENGES,
  evaluateLearningChallenge,
  LearningChallenges,
  observedValueText,
} from "./LearningChallenges";

const moveTransition: LuaTransition = {
  id: "t2-3", step: 3, fromStep: 2, toStep: 3, kind: "instruction", status: 1,
  thread: 12874244, frameAddress: 12874192, activation: "act1", proto: 0, pc: 2, word: null,
  opcode: "MOVE", line: 2, operation: "completed",
  operands: [
    { label: "R0 (a)", register: 0, value: { tag: "integer", value: 7 } },
    { label: "R1", register: 1, value: { tag: "nil", value: "nil" } },
  ],
  branches: [],
  changes: [{
    id: "t2-3:c0", kind: "register", label: "register R1 changed", subject: 1,
    thread: 12874244, frameAddress: 12874192, activation: "act1", register: 1,
    before: { tag: "nil", value: "nil" }, after: { tag: "integer", value: 7 },
  }],
  eventHooks: [], description: "Captured MOVE completing",
};

const addTransition: LuaTransition = {
  ...moveTransition,
  id: "t4-5", step: 5, fromStep: 4, toStep: 5, pc: 4,
  opcode: "ADD", description: "Captured ADD completing",
  operands: [
    { label: "R0 (a)", register: 0, value: { tag: "integer", value: 10 } },
    { label: "R1 (b)", register: 1, value: { tag: "integer", value: 20 } },
    { label: "R2 (c)", register: 2, value: { tag: "integer", value: 0 } },
  ],
  changes: [{
    id: "t4-5:c0", kind: "register", label: "register R2 (c) changed", subject: 2,
    register: 2, local: "c", before: { tag: "integer", value: 0 }, after: { tag: "integer", value: 30 },
  }],
};

const getFieldTransition: LuaTransition = {
  ...moveTransition,
  id: "t3-4", step: 4, fromStep: 3, toStep: 4, pc: 4,
  opcode: "GETFIELD", description: "Captured GETFIELD completing",
  operands: [
    { label: "R0 (t)", register: 0, value: { tag: "table", value: "@0x00c49100", objectId: "b247" } },
    { label: 'K[C] "x"', value: { tag: "string", value: "x" } },
    { label: "R1", register: 1, value: { tag: "nil", value: "nil" } },
  ],
  changes: [{
    id: "t3-4:c0", kind: "register", label: "register R1 changed", subject: 1,
    register: 1, before: { tag: "nil", value: "nil" }, after: { tag: "integer", value: 42 },
  }],
};

const gcTransition: LuaTransition = {
  ...moveTransition,
  id: "t98-99", step: 99, fromStep: 98, toStep: 99,
  opcode: "CONCAT", description: "Captured CONCAT with collector activity",
  changes: [
    { id: "t98-99:c1", kind: "allocation", label: "allocation (211 bytes, tag 4)", subject: "b245" },
    { id: "t98-99:c7", kind: "gc", label: "GC state 7 -> 8", subject: "gc" },
  ],
};

const gcSnapshot: LuaGcSnapshot = {
  state: 8, stateName: "pause", kind: 1, kindName: "incremental",
  totalBytes: 15805, debt: 0, marked: 6322, currentwhite: 2,
  allgcHead: 0, sweepCursor: 0, lists: {},
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LearningChallenges", () => {
  it("renders default challenges with prompt, source, question, choices and phase progress", () => {
    const html = renderToStaticMarkup(<LearningChallenges />);
    expect(html).toContain("Predict, then check captured evidence");
    expect(html).toContain("Where does MOVE write?");
    expect(html).toContain("Load the example, predict the destination register");
    expect(html).toContain("local a = 7\nlocal b = a\nreturn b");
    expect(html).toContain("Which register does the captured MOVE instruction write?");
    expect(html).toContain('value="R1"');
    expect(html).toContain("R1 (holds b)");
    expect(html).toContain("Load example");
    expect(html).toContain("Step to compare");
    expect(html).toContain('aria-label="Challenge phases"');
    expect(html).toContain("Predict</span>");
    expect(html).toContain("Run</span>");
    expect(html).toContain("Compare</span>");
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('data-phase="predict"');
    expect(html).toContain('aria-label="Predict, run and compare flow"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Score 0 / 0");
  });

  it("explains a match from a supplied LuaTransition", () => {
    const challenge = DEFAULT_CHALLENGES[0];
    const comparison = compareLearningPrediction(challenge, "R1", { transition: moveTransition });
    expect(comparison.status).toBe("match");
    if (comparison.status !== "match") return;
    expect(comparison.expectedChoiceId).toBe("R1");
    expect(comparison.observed).toContain("Step 2 → 3 (MOVE)");
    expect(comparison.observed).toContain("register R1 changed: nil: nil → integer: 7");
    expect(comparison.explanation).toContain("matches the captured evidence");
    expect(comparison.transitionId).toBe("t2-3");
  });

  it("explains a mismatch with the observed answer from a supplied LuaTransition", () => {
    const challenge = DEFAULT_CHALLENGES[0];
    const comparison = compareLearningPrediction(challenge, "R0", { transition: moveTransition });
    expect(comparison.status).toBe("mismatch");
    if (comparison.status !== "mismatch") return;
    expect(comparison.expectedChoiceId).toBe("R1");
    expect(comparison.explanation).toContain("R0 (holds a)");
    expect(comparison.explanation).toContain('observed answer is "R1 (holds b)"');
    expect(comparison.observed).toContain("register R1 changed: nil: nil → integer: 7");
  });

  it("derives ADD, GETFIELD and GC answers from captured evidence rather than constants", () => {
    const add = compareLearningPrediction(DEFAULT_CHALLENGES[1], "30", { transition: addTransition });
    expect(add.status).toBe("match");
    const getField = compareLearningPrediction(DEFAULT_CHALLENGES[2], "42", { transition: getFieldTransition });
    expect(getField.status).toBe("match");
    if (add.status === "match") expect(add.observed).toContain("integer: 0 → integer: 30");
    if (getField.status === "match") expect(getField.observed).toContain("integer: 42");

    const gc = compareLearningPrediction(DEFAULT_CHALLENGES[3], "changed", {
      transition: gcTransition, gc: gcSnapshot,
    });
    expect(gc.status).toBe("match");
    if (gc.status === "match") expect(gc.observed).toContain("GC state changes: GC state 7 → 8");
  });

  it("does not claim a result when evidence is missing", () => {
    const html = renderToStaticMarkup(<LearningChallenges />);
    expect(html).toContain("No captured transition yet");
    expect(html).not.toContain("Match — prediction agrees");
    expect(html).not.toContain("Mismatch — prediction differs");
    expect(html).not.toContain("Observed:");
    expect(evaluateLearningChallenge(DEFAULT_CHALLENGES[0], null).status).toBe("no-evidence");
  });

  it("asks the user to load and step when the captured instruction does not match", () => {
    const wrong = evaluateLearningChallenge(DEFAULT_CHALLENGES[0], { transition: addTransition });
    expect(wrong.status).toBe("wrong-instruction");
    if (wrong.status !== "wrong-instruction") return;
    expect(wrong.message).toContain("ADD");
    expect(wrong.message).toContain("MOVE");
    expect(wrong.message).toContain("Load the example and step");
    const html = renderToStaticMarkup(<LearningChallenges transition={addTransition} />);
    expect(html).toContain("Captured step 5 is ADD, not the MOVE instruction");
    expect(html).not.toContain("Match — prediction agrees");
  });

  it("shows observed captured evidence without claiming a verdict before comparison", () => {
    const html = renderToStaticMarkup(<LearningChallenges transition={moveTransition} />);
    expect(html).toContain("Captured evidence:");
    expect(html).toContain("register R1 changed: nil: nil → integer: 7");
    expect(html).toContain("No verdict yet");
    expect(html).not.toContain("Match — prediction agrees");
    expect(html).not.toContain("Mismatch — prediction differs");
  });

  it("disables automatic phase animation when reduced motion is requested", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    const html = renderToStaticMarkup(<LearningChallenges transition={moveTransition} />);
    expect(html).toContain("Reduced motion is enabled");
    expect(html).toContain('data-reduced-motion="true"');
    expect(html).not.toContain("is-animating");
  });

  it("formats observed values without inventing missing data", () => {
    expect(observedValueText({ tag: "integer", value: 7 })).toBe("integer: 7");
    expect(observedValueText(null)).toBe("not captured");
  });
});
