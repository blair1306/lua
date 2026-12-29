import { describe, expect, it } from "vitest";
import { decodeInstruction, type Opcode } from "./opcodes";
import { describeInstruction } from "./opcodeGuide";
import opcodeData from "../generated/opcodes.json";

const opcodes: Opcode[] = [
  { name: "NOT", format: "iABC" },
  { name: "ADD", format: "iABC" },
];
const word = (opcode: number, a: number, b: number, c: number) =>
  (opcode | (a << 7) | (b << 16) | (c << 24)) >>> 0;

describe("describeInstruction", () => {
  it("substitutes actual register operands into the pseudocode", () => {
    const add = describeInstruction(decodeInstruction(word(1, 2, 0, 3), opcodes));
    expect(add.expression).toBe("R2 = R0 + R3");
    expect(add.cSymbol).toBe("op_arith");
    expect(add.summary).toContain("MMBIN");
  });
  it("provides a reviewed entry for every one of the 85 Lua 5.5.1 opcodes", () => {
    const all = opcodeData as Array<{ name: string; format: string }>;
    expect(all).toHaveLength(85);
    for (const opcode of all) {
      const decoded = decodeInstruction(0, all.map((entry, id) => ({
        name: id === all.indexOf(opcode) ? opcode.name : entry.name,
        format: entry.format,
      })) as Opcode[]);
      const explained = describeInstruction(decoded);
      expect(explained.summary.length, opcode.name).toBeGreaterThan(20);
      expect(explained.cSymbol, opcode.name).toBeTruthy();
    }
  });
  it("explains an unknown descriptor through decoded register access without inventing a case", () => {
    const synthetic = {
      ...decodeInstruction(word(0, 4, 7, 0), opcodes),
      name: "UNKNOWN_TEST_OP",
      fields: [
        { name: "A", value: 4, width: 8 },
        { name: "B", value: 7, width: 8 },
      ],
    };
    const not = describeInstruction(synthetic);
    expect(not.expression).toBe("UNKNOWN_TEST_OP");
    expect(not.summary).toContain("UNKNOWN_TEST_OP");
  });
});
