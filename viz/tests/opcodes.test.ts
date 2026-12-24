import { describe, expect, it } from "vitest";
import opcodes from "../src/generated/opcodes.json";
import { decodeInstruction, fieldBits, type Opcode } from "../src/engine/opcodes";

const descriptors = opcodes as Opcode[];
const id = (name: string) => {
  const index = descriptors.findIndex((opcode) => opcode.name === name);
  if (index < 0) throw new Error(`Unknown opcode ${name}`);
  return index;
};

describe("Lua 5.5 instruction decoder", () => {
  it("uses the opcode order and instruction formats from the repository C sources", () => {
    expect(descriptors).toHaveLength(85);
    expect(descriptors[id("NEWTABLE")].format).toBe("ivABC");
    expect(descriptors[id("JMP")].format).toBe("isJ");
    expect(descriptors[id("EXTRAARG")].format).toBe("iAx");
  });

  it("decodes the 7-bit opcode and standard ABC fields", () => {
    const word = id("MOVE") | (7 << 7) | (19 << 16) | (23 << 24);
    const decoded = decodeInstruction(word, descriptors);
    expect(decoded.name).toBe("MOVE");
    expect(decoded.format).toBe("iABC");
    expect(decoded.fields).toEqual([
      { name: "C", value: 23, width: 8 },
      { name: "B", value: 19, width: 8 },
      { name: "k", value: 0, width: 1 },
      { name: "A", value: 7, width: 8 },
      { name: "Op", value: id("MOVE"), width: 7 },
    ]);
  });

  it("exposes the raw Bx value and excess-K signed sBx value", () => {
    const word = id("LOADI") | (4 << 7);
    const decoded = decodeInstruction(word, descriptors);
    expect(decoded.format).toBe("iAsBx");
    expect(decoded.fields[0]).toMatchObject({ name: "sBx", value: 0, signed: -65535 });
  });

  it("decodes variant ABC widths and signed 25-bit jumps", () => {
    const tableWord = id("NEWTABLE") | (3 << 7) | (5 << 16) | (777 << 22);
    const table = decodeInstruction(tableWord, descriptors);
    expect(table.fields[0]).toMatchObject({ name: "vC", value: 777, width: 10 });
    expect(table.fields[1]).toMatchObject({ name: "vB", value: 5, width: 6 });

    const jump = decodeInstruction(id("JMP") | (0x00ffffff << 7), descriptors);
    expect(jump.fields[0]).toMatchObject({ name: "sJ", value: 0x00ffffff, signed: 0 });
  });

  it("formats bitfield strings at exact widths", () => {
    expect(fieldBits(5, 8)).toBe("00000101");
    expect(fieldBits(0xffffffff, 7)).toBe("1111111");
  });
});
