export type InstructionFormat = "iABC" | "ivABC" | "iABx" | "iAsBx" | "iAx" | "isJ";

export type Opcode = {
  name: string;
  format: InstructionFormat;
};

export type DecodedInstruction = {
  word: number;
  opcode: number;
  name: string;
  format: InstructionFormat;
  fields: Array<{ name: string; value: number; width: number; signed?: number }>;
};

const ranges: Record<InstructionFormat, Array<[string, number, number, boolean?]>> = {
  iABC: [["C", 24, 8], ["B", 16, 8], ["k", 15, 1], ["A", 7, 8], ["Op", 0, 7]],
  ivABC: [["vC", 22, 10], ["vB", 16, 6], ["k", 15, 1], ["A", 7, 8], ["Op", 0, 7]],
  iABx: [["Bx", 15, 17], ["A", 7, 8], ["Op", 0, 7]],
  iAsBx: [["sBx", 15, 17, true], ["A", 7, 8], ["Op", 0, 7]],
  iAx: [["Ax", 7, 25], ["Op", 0, 7]],
  isJ: [["sJ", 7, 25, true], ["Op", 0, 7]],
};

export function decodeInstruction(word: number, opcodes: Opcode[]): DecodedInstruction {
  const unsigned = word >>> 0;
  const opcode = unsigned & 0x7f;
  const descriptor = opcodes[opcode];
  if (!descriptor) throw new RangeError(`Opcode ${opcode} is not defined`);
  const fields = ranges[descriptor.format].map(([name, shift, width, isSigned]) => {
    const raw = (unsigned >>> shift) & ((2 ** width) - 1);
    if (!isSigned) return { name, value: raw, width };
    const bias = Math.floor(((2 ** width) - 1) / 2);
    return { name, value: raw, width, signed: raw - bias };
  });
  return { word: unsigned, opcode, name: descriptor.name, format: descriptor.format, fields };
}

export function fieldBits(value: number, width: number): string {
  return (value >>> 0).toString(2).padStart(width, "0").slice(-width);
}
