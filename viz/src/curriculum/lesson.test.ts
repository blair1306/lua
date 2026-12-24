import { describe, expect, it } from "vitest";
import { evaluateLessonEvidence, referenceLessonStops, referenceLessonFixture } from "../curriculum/lesson";
import type { Opcode } from "../engine/opcodes";
import opcodeData from "../generated/opcodes.json";
import type { LuaProto, LuaSnapshot } from "../worker/protocol";

const opcodes = opcodeData as Opcode[];
const addId = opcodes.findIndex((opcode) => opcode.name === "ADD");
const mmbinId = opcodes.findIndex((opcode) => opcode.name === "MMBIN");
const returnId = opcodes.findIndex((opcode) => opcode.name === "RETURN");
const word = (opcode: number, a: number, b: number, c: number) =>
  (opcode | (a << 7) | (b << 16) | (c << 24)) >>> 0;

const proto: LuaProto[] = [{
  name: "main",
  address: 100,
  depth: 0,
  maxStack: 4,
  numParams: 0,
  isVararg: true,
  instructions: [
    { pc: 0, word: 0, line: 1 },
    { pc: 1, word: 0, line: 1 },
    { pc: 2, word: 0, line: 2 },
    { pc: 3, word: word(addId, 2, 0, 1), line: 3 },
    { pc: 4, word: word(mmbinId, 6, 2, 1), line: 3 },
    { pc: 5, word: word(returnId, 2, 2, 0), line: 4 },
  ],
  constants: [],
  upvalues: [],
  locals: [],
}];

function snapshot(event: { pc: number; word: number } | null, stackValues: unknown[], status = 1): LuaSnapshot {
  return {
    step: 3,
    status,
    result: { count: status === 0 ? 1 : -1, startSlot: status === 0 ? 1 : -1 },
    event: event ? { valid: true, proto: 100, pc: event.pc, word: event.word, line: 3 }
      : { valid: false, proto: 100, pc: 5, word: 0, line: 4 },
    frames: 1,
    callInfos: [{ address: 1, funcSlot: 0, baseSlot: 1, topSlot: 5, callstatus: 0, isLua: true, current: true, proto: 100, pc: event?.pc ?? 5 }],
    stack: stackValues.map((value, index) => ({ slot: index, address: 1000 + index, tag: typeof value === "number" ? "integer" : "nil", value: value as number })),
    openUpvalues: [],
    tbc: [],
  };
}

describe("reference lesson", () => {
  it("keeps the scripted fixture and stops aligned with the spec", () => {
    expect(referenceLessonFixture).toContain("local c = a + b");
    expect(referenceLessonStops.map((stop) => stop.id)).toEqual([
      "lex-plus", "emit-add", "dispatch", "run-to-add", "read-macro", "step-add", "complete-return",
    ]);
  });
  it("verifies ADD operands, the skipped MMBIN and the destination", () => {
    const context = {};
    const runAdd = referenceLessonStops.find((stop) => stop.id === "run-to-add")!;
    const before = snapshot({ pc: 3, word: word(addId, 2, 0, 1) }, [10, 20, 30], 1);
    // Stack layout above is shifted; map slots base+register explicitly for evidence.
    before.stack = [
      { slot: 0, address: 1000, tag: "nil", value: "nil" },
      { slot: 1, address: 1001, tag: "integer", value: 10 },
      { slot: 2, address: 1002, tag: "integer", value: 20 },
      { slot: 3, address: 1003, tag: "nil", value: "nil" },
    ];
    before.callInfos[0].baseSlot = 1;
    const reached = evaluateLessonEvidence(runAdd, "reached", before, proto, opcodes, context);
    expect(reached.ok).toBe(true);
    expect(reached.text).toContain("R2=nil");
    expect(reached.text).toContain("R0=10");
    expect(reached.text).toContain("R1=20");

    const stepStop = referenceLessonStops.find((stop) => stop.id === "step-add")!;
    const after = snapshot({ pc: 5, word: word(returnId, 2, 2, 0) }, [], 1);
    after.callInfos[0].baseSlot = 1;
    after.stack = [
      { slot: 0, address: 1000, tag: "nil", value: "nil" },
      { slot: 1, address: 1001, tag: "integer", value: 10 },
      { slot: 2, address: 1002, tag: "integer", value: 20 },
      { slot: 3, address: 1003, tag: "integer", value: 30 },
    ];
    const stepped = evaluateLessonEvidence(stepStop, "reached", after, proto, opcodes, context);
    expect(stepped.ok).toBe(true);
    expect(stepped.text).toContain("next PC 5");
    expect(stepped.text).toContain("R2=30");
    expect(stepped.text).toContain("OP_MMBIN");
  });
  it("rejects wrong typed operands, other frames and wrong result slots", () => {
    const runAdd = referenceLessonStops.find((stop) => stop.id === "run-to-add")!;
    const before = snapshot({ pc: 3, word: word(addId, 2, 0, 1) }, [], 1);
    before.stack = [
      { slot: 0, address: 1000, tag: "nil", value: "nil" },
      { slot: 1, address: 1001, tag: "number", value: 10 },
      { slot: 2, address: 1002, tag: "integer", value: 20 },
      { slot: 3, address: 1003, tag: "nil", value: "nil" },
    ];
    expect(evaluateLessonEvidence(runAdd, "reached", before, proto, opcodes, {}, 100).ok).toBe(false);
    expect(evaluateLessonEvidence(runAdd, "reached", before, proto, opcodes, {}, 999).ok).toBe(false);

    const complete = referenceLessonStops.find((stop) => stop.id === "complete-return")!;
    const good = snapshot(null, [], 0);
    good.result = { count: 1, startSlot: 1 };
    good.stack = [
      { slot: 0, address: 1000, tag: "nil", value: "nil" },
      { slot: 1, address: 1001, tag: "integer", value: 30 },
    ];
    expect(evaluateLessonEvidence(complete, "reached", good, proto, opcodes, {}).ok).toBe(true);
    const wrongSlot = { ...good, stack: [
      { slot: 0, address: 1000, tag: "integer", value: 30 },
      { slot: 1, address: 1001, tag: "nil", value: "nil" },
    ] };
    expect(evaluateLessonEvidence(complete, "reached", wrongSlot, proto, opcodes, {}).ok).toBe(false);
    const wrongTag = { ...good, stack: [
      { slot: 0, address: 1000, tag: "nil", value: "nil" },
      { slot: 1, address: 1001, tag: "number", value: 30 },
    ] };
    expect(evaluateLessonEvidence(complete, "reached", wrongTag, proto, opcodes, {}).ok).toBe(false);
    const extra = { ...good, result: { count: 2, startSlot: 1 }, stack: [
      { slot: 0, address: 1000, tag: "nil", value: "nil" },
      { slot: 1, address: 1001, tag: "integer", value: 30 },
      { slot: 2, address: 1002, tag: "boolean", value: true },
    ] };
    expect(evaluateLessonEvidence(complete, "reached", extra, proto, opcodes, {}).ok).toBe(false);
  });
  it("rejects a completed chunk when the target opcode was never reached", () => {
    const stop = referenceLessonStops.find((item) => item.id === "run-to-add")!;
    const result = evaluateLessonEvidence(stop, "complete", snapshot(null, [], 0), proto, opcodes, {});
    expect(result.ok).toBe(false);
    expect(result.error).toContain("completed before reaching");
  });
});
