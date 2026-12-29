import type { DecodedInstruction } from "./opcodes";
import type { InstructionExplanation } from "./opcodeGuide";

export type ConceptStep = {
  label: string;
  file: string;
  line: number;
  summary: string;
};

type SymbolSites = Record<string, Array<{ file: string; line: number }>>;

const categoryNotes: Record<InstructionExplanation["category"], string> = {
  load: "Loading a value makes a TValue: it writes the tag and the payload into the destination stack slot.",
  move: "A MOVE copies a TValue between stack slots; registers are just slots in the current CallInfo frame.",
  arithmetic: "Lua tries a fast numeric path first. If the operands are not numbers of the expected type, execution falls through to the metamethod slow path.",
  comparison: "Comparisons produce a boolean condition; the following jump instruction consumes the result of the test.",
  table: "Table access first checks the array/hash representation, then falls back to the __index or __newindex metamethod.",
  call: "Calls move between CallInfo frames. The function and its arguments occupy a contiguous range of the Lua stack.",
  control: "Control instructions change the program counter after decoding operands relative to the current instruction.",
  upvalue: "Upvalues connect a closure to a variable stored either in an enclosing stack frame or in another UpVal.",
  misc: "This helper implements the instruction semantics on top of Lua's tagged values and stack discipline.",
};

export function buildInstructionConcepts({
  decoded,
  explanation,
  opcodeLine,
  symbols,
  activeTrace,
}: {
  decoded?: DecodedInstruction;
  explanation?: InstructionExplanation;
  opcodeLine?: number;
  symbols: SymbolSites;
  activeTrace?: { file: string; line: number; category: string; name: string; arg0: number; arg1: number };
}): ConceptStep[] {
  if (!decoded || !explanation) return [];
  const concepts: ConceptStep[] = [];
  const opcodeSymbol = symbols[`OP_${decoded.name}`]?.[0];
  if (opcodeLine !== undefined) {
    concepts.push({
      label: `VM dispatch · OP_${decoded.name}`,
      file: "lvm.c",
      line: opcodeLine,
      summary: explanation.summary,
    });
  }
  const formatSite = symbols.GETARG_A?.find((site) => site.file === "lopcodes.h")
    ?? symbols.GET_OPCODE?.find((site) => site.file === "lopcodes.h")
    ?? symbols.OpMode?.find((site) => site.file === "lopcodes.h")
    ?? opcodeSymbol
    ?? symbols.OpCode?.[0];
  if (formatSite) {
    const fields = decoded.fields.filter((field) => field.name !== "Op").map((field) => field.name);
    concepts.push({
      label: `Instruction format · ${decoded.format}`,
      file: formatSite.file,
      line: formatSite.line,
      summary: `The ${decoded.word.toString(16).padStart(8, "0")} word uses the ${decoded.format} layout. The low 7 bits select OP_${decoded.name}; the remaining fields are ${fields.join(", ")}.`,
    });
  }
  const helperSites = symbols[explanation.cSymbol];
  const helperSite = helperSites?.[0];
  if (helperSite && !(helperSite.file === "lvm.c" && helperSite.line === opcodeLine)) {
    concepts.push({
      label: `C helper · ${explanation.cSymbol}`,
      file: helperSite.file,
      line: helperSite.line,
      summary: categoryNotes[explanation.category],
    });
  }
  if (activeTrace) {
    const duplicate = concepts.some((concept) => concept.file === activeTrace.file && concept.line === activeTrace.line);
    if (!duplicate) {
      concepts.push({
        label: `Runtime hook · ${activeTrace.category}.${activeTrace.name}`,
        file: activeTrace.file,
        line: activeTrace.line,
        summary: `The instrumented implementation reached this hook with arg0=${activeTrace.arg0} and arg1=${activeTrace.arg1}.`,
      });
    }
  }
  return concepts;
}
