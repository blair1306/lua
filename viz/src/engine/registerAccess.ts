import type { DecodedInstruction } from "./opcodes";

export type RegisterSpan = {
  kind: "open-count" | "fixed-count" | "open-top";
  from: number;
  count?: number;
  label: string;
};

export type RegisterAccess = {
  reads: number[];
  writes: number[];
  /** Subset of writes that occur only on a taken branch or successful outcome. */
  conditionalWrites?: number[];
  /** Effects whose extent is supplied by the current top or result count. */
  variableReads?: RegisterSpan[];
  variableWrites?: RegisterSpan[];
  /** Flags and non-register fields that affect execution. */
  notes?: string[];
};

/**
 * Static register effects from the Lua 5.5.1 VM and lopcodes.h comments.
 * Immediate, constant-table, upvalue, prototype and jump operands are never
 * reported as registers. The function describes potential effects of one
 * decoded instruction, not whether a conditional branch was observed taken.
 */
export function registerAccess(instruction: DecodedInstruction): RegisterAccess {
  const value = (name: string) => instruction.fields.find((field) => field.name === name)?.value;
  const a = value("A");
  const b = value("B");
  const c = value("C");
  const k = value("k");
  const reads = new Set<number>();
  const writes = new Set<number>();
  const conditional = new Set<number>();
  const variableReads: RegisterSpan[] = [];
  const variableWrites: RegisterSpan[] = [];
  const notes: string[] = [];
  const read = (register: number | undefined) => {
    if (register !== undefined && register >= 0) reads.add(register);
  };
  const write = (register: number | undefined, isConditional = false) => {
    if (register === undefined || register < 0) return;
    writes.add(register);
    if (isConditional) conditional.add(register);
  };
  const readRange = (start: number | undefined, endExclusive: number | undefined) => {
    if (start === undefined || endExclusive === undefined) return;
    for (let register = start; register < endExclusive; register++) read(register);
  };
  const writeRange = (start: number | undefined, endExclusive: number | undefined, isConditional = false) => {
    if (start === undefined || endExclusive === undefined) return;
    for (let register = start; register < endExclusive; register++) write(register, isConditional);
  };
  const writeRkOrRc = () => {
    if (k === 1) notes.push("C indexes K; not a register");
    else read(c);
  };

  switch (instruction.name) {
    case "MOVE": read(b); write(a); break;
    case "LOADI": case "LOADF": case "LOADK": case "LOADKX":
    case "LOADFALSE": case "LOADTRUE": case "LOADNIL":
      write(a); break;
    case "LFALSESKIP": write(a); notes.push("always skips the next instruction"); break;
    case "GETUPVAL": write(a); notes.push("B indexes UpValue, not a register"); break;
    case "SETUPVAL": read(a); notes.push("B indexes UpValue, not a register"); break;
    case "GETTABUP": write(a); notes.push("B indexes UpValue; C indexes K"); break;
    case "GETTABLE": read(b); read(c); write(a); break;
    case "GETI": read(b); write(a); break;
    case "GETFIELD": read(b); write(a); notes.push("C indexes K"); break;
    case "SETTABUP": if (k === 1) notes.push("C indexes K; A indexes UpValue and B indexes K"); else { read(c); notes.push("A indexes UpValue; B indexes K"); } break;
    case "SETTABLE": read(a); read(b); writeRkOrRc(); break;
    case "SETI": read(a); writeRkOrRc(); notes.push("B is an integer key"); break;
    case "SETFIELD": read(a); writeRkOrRc(); notes.push("B indexes K"); break;
    case "NEWTABLE": write(a); notes.push("vB/vC and k describe hash/array sizes; k consumes EXTRAARG"); break;
    case "SELF": read(b); write(a); write(a === undefined ? undefined : a + 1); notes.push("C indexes K"); break;
    case "ADDI": case "SHRI": case "SHLI": read(b); write(a); notes.push("C is a signed immediate"); break;
    case "ADDK": case "SUBK": case "MULK": case "MODK": case "POWK": case "DIVK":
    case "IDIVK": case "BANDK": case "BORK": case "BXORK":
      read(b); write(a); notes.push("C indexes K"); break;
    case "ADD": case "SUB": case "MUL": case "MOD": case "POW": case "DIV":
    case "IDIV": case "BAND": case "BOR": case "BXOR": case "SHL": case "SHR":
      read(b); read(c); write(a); notes.push("success skips the following MMBIN variant"); break;
    case "MMBIN": read(a); read(b); notes.push("C is a TMS event; result destination comes from the preceding arithmetic instruction"); break;
    case "MMBINI": read(a); notes.push("B is an immediate; C is a TMS event; k flips operands; result destination comes from the preceding instruction"); break;
    case "MMBINK": read(a); notes.push("B indexes K; C is a TMS event; k flips operands; result destination comes from the preceding instruction"); break;
    case "UNM": case "BNOT": case "NOT": case "LEN": read(b); write(a); break;
    case "CONCAT":
      if (a !== undefined && b !== undefined) readRange(a, a + b);
      write(a); break;
    case "CLOSE": notes.push("A is the stack-level boundary; closes upvalues and to-be-closed slots >= A"); break;
    case "TBC": read(a); notes.push("A is marked to be closed when its scope exits"); break;
    case "JMP": notes.push("sJ is a signed relative jump; no register operands"); break;
    case "EQ": case "LT": case "LE": read(a); read(b); notes.push("k selects the accepted comparison result; may skip next instruction"); break;
    case "EQK": read(a); notes.push("B indexes K; k selects the accepted comparison result"); break;
    case "EQI": case "LTI": case "LEI": case "GTI": case "GEI": read(a); notes.push("sB is an immediate; k selects the accepted comparison result"); break;
    case "TEST": read(a); notes.push("k inverts the tested falsiness; may skip next instruction"); break;
    case "TESTSET": read(b); write(a, true); notes.push("writes R[A] only when the test does not skip"); break;
    case "CALL":
      read(a);
      if (b === 1) notes.push("no arguments");
      else if (b === 0) variableReads.push({ kind: "open-top", from: a ?? 0, label: "function and arguments through L->top" });
      else readRange(a === undefined ? undefined : a + 1, a === undefined || b === undefined ? undefined : a + b);
      if (c === 1) notes.push("no results");
      else if (c === 0) {
        variableWrites.push({ kind: "open-top", from: a ?? 0, label: "results from R[A] through last result; updates L->top" });
      } else writeRange(a, a === undefined || c === undefined ? undefined : a + c - 1, true);
      notes.push("result writes occur after a successful call");
      break;
    case "TAILCALL":
      read(a);
      if (b === 0) variableReads.push({ kind: "open-top", from: a ?? 0, label: "function and arguments through L->top" });
      else readRange(a === undefined ? undefined : a + 1, a === undefined || b === undefined ? undefined : a + b);
      notes.push("reuses the frame; k requests closing; C counts hidden parameters");
      break;
    case "RETURN":
      if (b === 0) variableReads.push({ kind: "open-top", from: a ?? 0, label: "returned values from R[A] through L->top" });
      else if (b !== undefined && a !== undefined) readRange(a, a + Math.max(0, b - 1));
      notes.push("k requests closing upvalues; C relates to hidden parameters");
      break;
    case "RETURN0": notes.push("returns zero values"); break;
    case "RETURN1": read(a); notes.push("returns one value"); break;
    case "FORLOOP":
      read(a); read(a === undefined ? undefined : a + 1); read(a === undefined ? undefined : a + 2);
      write(a, true); write(a === undefined ? undefined : a + 2, true);
      notes.push("updates loop counter/control only when the loop continues"); break;
    case "FORPREP":
      read(a); read(a === undefined ? undefined : a + 1); read(a === undefined ? undefined : a + 2);
      write(a, true); write(a === undefined ? undefined : a + 1, true); write(a === undefined ? undefined : a + 2, true);
      notes.push("prepares or skips the numeric loop; source registers are transformed"); break;
    case "TFORPREP":
      read(a === undefined ? undefined : a + 2); read(a === undefined ? undefined : a + 3);
      write(a === undefined ? undefined : a + 2); write(a === undefined ? undefined : a + 3);
      notes.push("swaps control/closing slots and marks R[A+2] to be closed"); break;
    case "TFORCALL":
      read(a); read(a === undefined ? undefined : a + 1); read(a === undefined ? undefined : a + 2);
      if (c === undefined || c <= 0) notes.push("C gives result count");
      else if (a !== undefined) writeRange(a + 4, a + 3 + c, true);
      notes.push("copies call inputs into R[A+3..A+5] before invoking the iterator"); break;
    case "TFORLOOP":
      read(a === undefined ? undefined : a + 3);
      notes.push("tests the control result at R[A+3] and may jump back"); break;
    case "SETLIST":
      read(a);
      if (b === 0) variableReads.push({ kind: "open-top", from: a === undefined ? 0 : a + 1, label: "values R[A+1] through L->top" });
      else if (a !== undefined && b !== undefined) readRange(a + 1, a + b + 1);
      notes.push("k consumes EXTRAARG for C; mutates the table in R[A]"); break;
    case "CLOSURE": write(a); notes.push("Bx selects a child prototype; captures upvalues"); break;
    case "VARARG":
      if (c === 1) notes.push("no results requested");
      else if (c === 0) variableWrites.push({ kind: "open-top", from: a ?? 0, label: "all varargs from R[A]; updates L->top" });
      else writeRange(a, a === undefined || c === undefined ? undefined : a + c - 1);
      if (k === 1) notes.push("k makes B a vararg-table register; otherwise B is not a register operand");
      break;
    case "GETVARG": read(b); read(c); write(a); notes.push("B is the vararg table register"); break;
    case "ERRNNIL": read(a); notes.push("Bx indexes a global-name constant or 0; may raise an error"); break;
    case "VARARGPREP": notes.push("adjusts the frame for hidden vararg arguments; register layout shifts after base update"); break;
    case "EXTRAARG": notes.push("data word for the preceding instruction; must not execute independently"); break;
    default: notes.push(`unknown opcode ${instruction.name}: no register claim made`);
  }

  const unique = (values: Iterable<number>) => [...values].sort((left, right) => left - right);
  return {
    reads: unique(reads), writes: unique(writes),
    ...(conditional.size ? { conditionalWrites: unique(conditional) } : {}),
    ...(variableReads.length ? { variableReads } : {}),
    ...(variableWrites.length ? { variableWrites } : {}),
    ...(notes.length ? { notes } : {}),
  };
}
