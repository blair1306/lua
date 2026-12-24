import { describe, expect, it } from "vitest";
import { decodeInstruction, type Opcode } from "./opcodes";
import { describeInstruction } from "./opcodeGuide";
import { buildInstructionConcepts } from "./walkthrough";

const opcodes: Opcode[] = [{ name: "ADD", format: "iABC" }];
const word = (opcode: number, a: number, b: number, c: number) =>
  (opcode | (a << 7) | (b << 16) | (c << 24)) >>> 0;

describe("buildInstructionConcepts", () => {
  it("orders dispatch, encoding, helper, then runtime hook", () => {
    const decoded = decodeInstruction(word(0, 2, 0, 3), opcodes);
    const explanation = describeInstruction(decoded);
    const concepts = buildInstructionConcepts({
      decoded,
      explanation,
      opcodeLine: 1300,
      symbols: {
        OP_ADD: [{ file: "lopcodes.h", line: 250 }],
        op_arith: [{ file: "lvm.c", line: 950 }],
      },
      activeTrace: { file: "lvm.c", line: 1301, category: "vm", name: "add", arg0: 2, arg1: 3 },
    });
    expect(concepts.map((concept) => concept.label)).toEqual([
      "VM dispatch · OP_ADD",
      "Instruction format · iABC",
      "C helper · op_arith",
      "Runtime hook · vm.add",
    ]);
  });
});
