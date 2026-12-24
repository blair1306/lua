import { describe, expect, it } from "vitest";
import { decodeInstruction, type Opcode } from "./opcodes";
import { registerAccess } from "./registerAccess";

const opcodes: Opcode[] = [
  { name: "MOVE", format: "iABC" },
  { name: "ADDI", format: "iABC" },
  { name: "CALL", format: "iABC" },
];
const word = (opcode: number, a: number, b: number, c: number) =>
  (opcode | (a << 7) | (b << 16) | (c << 24)) >>> 0;

describe("registerAccess", () => {
  it("distinguishes MOVE source and destination", () => {
    expect(registerAccess(decodeInstruction(word(0, 3, 5, 0), opcodes)))
      .toEqual({ reads: [5], writes: [3] });
  });
  it("does not mistake an immediate operand for a register", () => {
    const access = registerAccess(decodeInstruction(word(1, 2, 4, 7), opcodes));
    expect(access.reads).toEqual([4]);
    expect(access.writes).toEqual([2]);
    expect(access.notes).toContain("C is a signed immediate");
  });
  it("accounts for every generated Lua 5.5.1 opcode without an unknown fallback", () => {
    const opcodeData = JSON.parse(require("node:fs").readFileSync(new URL("../generated/opcodes.json", import.meta.url), "utf8")) as Array<{ name: string; format: string }>;
    expect(opcodeData).toHaveLength(85);
    for (const [index, opcode] of opcodeData.entries()) {
      const decoded = decodeInstruction(index, opcodeData.map((entry) => ({ name: entry.name, format: entry.format as Opcode["format"] })));
      const access = registerAccess(decoded);
      expect(access.notes?.join(" ") ?? "", opcode.name).not.toContain("unknown opcode");
    }
  });
  it("mark non-register constant and immediate fields explicitly", () => {
    const table = registerAccess(decodeInstruction(
      (0 | (1 << 7) | (2 << 16) | (3 << 24) | (1 << 15)) >>> 0,
      [{ name: "GETTABLE", format: "iABC" }, { name: "ADDK", format: "iABC" }],
    ));
    expect(table.reads).toEqual([2, 3]);
    expect(table.writes).toEqual([1]);
    const addk = registerAccess(decodeInstruction(
      (1 | (1 << 7) | (2 << 16) | (3 << 24)) >>> 0,
      [{ name: "GETTABLE", format: "iABC" }, { name: "ADDK", format: "iABC" }],
    ));
    expect(addk.reads).toEqual([2]);
    expect(addk.notes?.[0]).toContain("K");
  });
  it("marks call arguments as reads and result range as writes", () => {
    const access = registerAccess(decodeInstruction(word(2, 1, 3, 3), opcodes));
    expect(access.reads).toEqual([1, 2, 3]);
    expect(access.writes).toEqual([1, 2]);
    expect(access.conditionalWrites).toEqual([1, 2]);
    expect(access.notes).toContain("result writes occur after a successful call");
  });
});
