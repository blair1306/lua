import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { InstructionVisual } from "./InstructionVisual";
import type { DecodedInstruction } from "../engine/opcodes";
import type { LuaTransition } from "../worker/protocol";

const decoded = (name: string): DecodedInstruction => ({
  word: 0, opcode: 0, name, format: "iABC",
  fields: [{ name: "A", value: 2, width: 8 }, { name: "B", value: 3, width: 8 }],
});
const transition = (overrides: Partial<LuaTransition> = {}): LuaTransition => ({
  id: "t", step: 1, fromStep: 0, toStep: 1, kind: "instruction", status: 0,
  thread: null, frameAddress: null, activation: null, proto: null, pc: 0, word: 0,
  opcode: "ADD", line: null, operation: "completed",
  operands: [{ label: "left", register: 3, value: { tag: "integer", value: 8 } }],
  branches: [], changes: [], eventHooks: [], description: "", ...overrides,
});

describe("InstructionVisual", () => {
  it("separates possible static fields from observed operands and writes", () => {
    const html = renderToStaticMarkup(<InstructionVisual instruction={decoded("ADD")} transition={transition({
      changes: [{ id: "c", kind: "register", label: "R2 written", subject: "R2", register: 2, after: { tag: "integer", value: 11 } }],
    })} />);
    expect(html).toContain("Static decode · possible, not observed");
    expect(html).toContain("Observed execution");
    expect(html).toContain("integer 8");
    expect(html).toContain("R2 written");
  });
  it("does not invent evidence and handles generic operations", () => {
    const html = renderToStaticMarkup(<InstructionVisual instruction={decoded("CUSTOM")} />);
    expect(html).not.toContain('aria-label="Recorded effects"');
    expect(html).toContain("Observed execution unavailable");
    expect(html).toContain("possible, not observed");
  });
  it("warns when the decoded instruction and transition differ", () => {
    const html = renderToStaticMarkup(<InstructionVisual instruction={decoded("MOVE")} transition={transition()} />);
    expect(html).toContain("Transition opcode or instruction word does not match this decode");
    expect(html).not.toContain('aria-label="Recorded effects"');
  });
  it("renders evidence nodes only from matching observed operands and changes", () => {
    const html = renderToStaticMarkup(<InstructionVisual instruction={decoded("ADD")} transition={transition({
      operands: [
        { label: "left", register: 3, value: { tag: "integer", value: 8 } },
        { label: "right", register: 4, value: { tag: "integer", value: 2 } },
      ],
      changes: [{ id: "c", kind: "register", label: "R2", subject: "R2", register: 2 }],
    })} />);
    expect(html).toContain("Observed evidence · completed");
    expect(html).toContain("left · R3");
    expect(html).toContain("right · R4");
    expect(html).toContain("R2");
    expect(html).not.toContain("Unavailable");
  });
  it("uses labeled unavailable nodes instead of inferring an arithmetic result", () => {
    const html = renderToStaticMarkup(<InstructionVisual instruction={decoded("ADD")} transition={transition({
      operands: [{ label: "left", value: { tag: "integer", value: 8 } }],
      changes: [],
    })} />);
    expect(html).toContain("integer 8");
    expect(html).toContain("No changes recorded.");
    expect(html).not.toContain("16");
  });
  it("keeps verbose evidence collapsed by default and exposes it through a native disclosure", () => {
    const html = renderToStaticMarkup(<InstructionVisual instruction={decoded("MOVE")} transition={transition({
      changes: [{ id: "c", kind: "register", label: "R2 written", subject: "R2", register: 2 }],
    })} />);
    expect(html).toContain("<details");
    expect(html).not.toContain("<details open");
    expect(html).toContain("<summary>Evidence details");
    expect(html).toContain("Static decode · possible, not observed");
    expect(html).toContain("Observed execution · completed");
  });
  it("shows compact generic summary without an evidence diagram", () => {
    const html = renderToStaticMarkup(<InstructionVisual instruction={decoded("CUSTOM")} transition={transition()} />);
    expect(html).not.toContain('aria-label="Recorded effects"');
    expect(html).not.toContain("Observed evidence ·");
  });
  it("does not attach effects to a different instruction with the same opcode", () => {
    const html = renderToStaticMarkup(<InstructionVisual instruction={{ ...decoded("ADD"), word: 1 }} transition={transition()} />);
    expect(html).not.toContain('aria-label="Recorded effects"');
    expect(html).toContain("instruction word does not match");
  });
  it("shows recorded jumps and frame changes without inventing register operands", () => {
    const html = renderToStaticMarkup(<InstructionVisual instruction={decoded("CALL")} transition={transition({
      opcode: "CALL", operation: "called", operands: [],
      successor: { proto: 123, pc: 0, line: 2 },
      changes: [{ id: "frame", kind: "frame", label: "frame entered", subject: 123 }],
    })} />);
    expect(html).toContain("No operands captured.");
    expect(html).toContain("frame entered");
    expect(html).toContain("→ PC 0 · line 2");
  });
});
