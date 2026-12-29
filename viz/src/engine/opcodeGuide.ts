import type { DecodedInstruction } from "./opcodes";
import { registerAccess } from "./registerAccess";

export type InstructionExplanation = {
  title: string;
  expression: string;
  summary: string;
  cSymbol: string;
  category: "load" | "move" | "arithmetic" | "comparison" | "table" | "call" | "control" | "upvalue" | "misc";
};

const guide: Record<string, Omit<InstructionExplanation, "title">> = {
  MOVE: {
    expression: "R[A] = R[B]",
    summary: "Copies one register into another. No implicit conversion or allocation takes place.",
    cSymbol: "luaV_execute",
    category: "move",
  },
  LOADI: {
    expression: "R[A] = signed(Bx)",
    summary: "Decodes the 17-bit signed immediate and stores it as a Lua integer TValue.",
    cSymbol: "setivalue",
    category: "load",
  },
  LOADF: {
    expression: "R[A] = fltvalue(Bx)",
    summary: "Stores an immediate floating-point constant in a register.",
    cSymbol: "setfltvalue",
    category: "load",
  },
  LOADK: {
    expression: "R[A] = K[Bx]",
    summary: "Copies a constant from the current Proto's constant table into a register.",
    cSymbol: "luaV_execute",
    category: "load",
  },
  LOADTRUE: {
    expression: "R[A] = true",
    summary: "Writes the boolean true value into a register.",
    cSymbol: "setbtvalue",
    category: "load",
  },
  LOADFALSE: {
    expression: "R[A] = false",
    summary: "Writes the boolean false value into a register.",
    cSymbol: "setbfvalue",
    category: "load",
  },
  LOADNIL: {
    expression: "R[A] .. R[A+B] = nil",
    summary: "Clears a range of consecutive registers.",
    cSymbol: "setnilvalue",
    category: "load",
  },
  ADDI: {
    expression: "R[A] = R[B] + int(C)",
    summary: "Adds a small immediate integer to a register using the integer fast path.",
    cSymbol: "op_arithI",
    category: "arithmetic",
  },
  ADD: {
    expression: "R[A] = R[B] + R[C]",
    summary: "Fast path for integer or floating-point addition. On success Lua skips the following MMBIN fallback.",
    cSymbol: "op_arith",
    category: "arithmetic",
  },
  SUB: {
    expression: "R[A] = R[B] - R[C]",
    summary: "Fast path for numeric subtraction; non-numbers fall through to OP_MMBIN.",
    cSymbol: "op_arith",
    category: "arithmetic",
  },
  MUL: {
    expression: "R[A] = R[B] * R[C]",
    summary: "Fast path for numeric multiplication; integer overflow follows the float path before metamethods.",
    cSymbol: "op_arith",
    category: "arithmetic",
  },
  DIV: {
    expression: "R[A] = R[B] / R[C]",
    summary: "Floating-point division fast path with metamethod fallback.",
    cSymbol: "op_arith",
    category: "arithmetic",
  },
  MMBIN: {
    expression: "R[A] = metamethod(R[B], R[C])",
    summary: "Fallback after a failed fast path: looks up the metamethod for the arithmetic or bitwise operation.",
    cSymbol: "luaT_trybinTM",
    category: "arithmetic",
  },
  UNM: {
    expression: "R[A] = -R[B]",
    summary: "Unary numeric negation with integer/float fast paths and a metamethod fallback.",
    cSymbol: "luaV_finishOp",
    category: "arithmetic",
  },
  LEN: {
    expression: "R[A] = #R[B]",
    summary: "Computes the Lua length operator via strings, tables, or the __len metamethod.",
    cSymbol: "luaV_objlen",
    category: "misc",
  },
  CONCAT: {
    expression: "R[A] = R[B] .. ... .. R[C]",
    summary: "Concatenates a register range, using string or number coercion and __concat fallback.",
    cSymbol: "luaV_concat",
    category: "misc",
  },
  EQ: {
    expression: "if not (R[A] == R[B]) == k then pc++",
    summary: "Equality comparison followed by a conditional jump encoded in the preceding/comparison protocol.",
    cSymbol: "luaV_equalobj",
    category: "comparison",
  },
  LT: {
    expression: "if (R[A] < R[B]) ~= k then pc++",
    summary: "Order comparison; numbers compare directly, other values try metamethods.",
    cSymbol: "luaV_lessthan",
    category: "comparison",
  },
  LE: {
    expression: "if (R[A] <= R[B]) ~= k then pc++",
    summary: "Less-than-or-equal comparison with numeric and metamethod paths.",
    cSymbol: "luaV_lessequal",
    category: "comparison",
  },
  TEST: {
    expression: "if (truthy(R[A]) ~= k) then pc++",
    summary: "Tests the truthiness of a register and conditionally skips the next instruction.",
    cSymbol: "luaV_execute",
    category: "control",
  },
  TESTSET: {
    expression: "if (truthy(R[B]) == k) R[A] = R[B] else pc++",
    summary: "Conditional move used by short-circuit expressions such as and/or.",
    cSymbol: "luaV_execute",
    category: "control",
  },
  JMP: {
    expression: "pc += sJ",
    summary: "Relative jump within the current Proto. Lua 5.5 uses a 25-bit signed offset.",
    cSymbol: "luaV_execute",
    category: "control",
  },
  FORPREP: {
    expression: "prepare numeric for loop; pc += Bx",
    summary: "Initializes the internal loop state and jumps to the loop body or exits the loop.",
    cSymbol: "forprep",
    category: "control",
  },
  FORLOOP: {
    expression: "R[A+3] += R[A+2]; if R[A+3] <= R[A+1] then pc -= Bx",
    summary: "Advances the numeric for-loop index and jumps back to the body while the limit holds.",
    cSymbol: "floatforloop",
    category: "control",
  },
  GETUPVAL: {
    expression: "R[A] = U[B]",
    summary: "Reads an UpVal pointer from the closure and copies the referenced value into a register.",
    cSymbol: "luaV_execute",
    category: "upvalue",
  },
  SETUPVAL: {
    expression: "U[B] = R[A]",
    summary: "Writes a register through a closure's UpVal and performs the GC write barrier.",
    cSymbol: "luaV_execute",
    category: "upvalue",
  },
  GETTABUP: {
    expression: "R[A] = U[B][K[C]]",
    summary: "Table access through an upvalue (usually _ENV) with __index fallback.",
    cSymbol: "luaV_finishget",
    category: "table",
  },
  GETTABLE: {
    expression: "R[A] = R[B][R[C]]",
    summary: "Indexes a table with a register key; misses flow through luaV_finishget.",
    cSymbol: "luaV_finishget",
    category: "table",
  },
  GETFIELD: {
    expression: "R[A] = R[B][K[C]]",
    summary: "Field lookup with an interned string key from the constant table.",
    cSymbol: "luaV_finishget",
    category: "table",
  },
  SETTABUP: {
    expression: "U[A][K[B]] = R[C]",
    summary: "Assigns through an upvalue table, including __newindex fallback and barriers.",
    cSymbol: "luaV_finishset",
    category: "table",
  },
  SETTABLE: {
    expression: "R[A][R[B]] = R[C]",
    summary: "Table assignment with a register key and __newindex fallback.",
    cSymbol: "luaV_finishset",
    category: "table",
  },
  SETFIELD: {
    expression: "R[A][K[B]] = R[C]",
    summary: "Field assignment with a constant string key and __newindex fallback.",
    cSymbol: "luaV_finishset",
    category: "table",
  },
  NEWTABLE: {
    expression: "R[A] = luaH_new()",
    summary: "Allocates a fresh Table using the encoded array and hash size hints.",
    cSymbol: "luaH_new",
    category: "table",
  },
  SELF: {
    expression: "R[A+1] = R[B]; R[A] = R[B][K[C]]",
    summary: "Prepares a method call by storing the receiver and looking up the method.",
    cSymbol: "luaV_finishget",
    category: "call",
  },
  CALL: {
    expression: "R[A..] = call(R[A], args...)",
    summary: "Calls the function in R[A] with arguments starting at R[A+1]; results replace the call range.",
    cSymbol: "luaD_precall",
    category: "call",
  },
  TAILCALL: {
    expression: "tail call R[A] with args...",
    summary: "Reuses the current Lua frame for a return-call so the call stack does not grow.",
    cSymbol: "luaD_precall",
    category: "call",
  },
  RETURN: {
    expression: "return R[A] .. R[A+B-2]",
    summary: "Unwinds the current CallInfo frame and returns a range of values to the caller.",
    cSymbol: "luaD_poscall",
    category: "call",
  },
  CLOSURE: {
    expression: "R[A] = closure(Proto[Bx])",
    summary: "Creates an LClosure and captures upvalues from the current stack or enclosing closure.",
    cSymbol: "luaF_newLclosure",
    category: "misc",
  },
  VARARG: {
    expression: "R[A..] = varargs",
    summary: "Copies the current function's extra arguments into consecutive registers.",
    cSymbol: "luaT_getvarargs",
    category: "call",
  },
  VARARGPREP: {
    expression: "adjust vararg frame",
    summary: "Prepares the function frame before execution; it is not a source-level operation.",
    cSymbol: "luaT_adjustvarargs",
    category: "misc",
  },
  LOADKX: {
    expression: "R[A] = K[extra arg]",
    summary: "Loads a constant from the following OP_EXTRAARG word when Bx cannot index the constant table.",
    cSymbol: "luaV_execute",
    category: "load",
  },
  LFALSESKIP: {
    expression: "R[A] = false; pc++",
    summary: "Stores false and unconditionally skips the next instruction, used to materialize a boolean.",
    cSymbol: "luaV_execute",
    category: "load",
  },
  GETI: {
    expression: "R[A] = R[B][integer C]",
    summary: "Looks up an integer key in a table without constructing a TValue key on the stack.",
    cSymbol: "luaH_getint",
    category: "table",
  },
  SETI: {
    expression: "R[A][integer B] = RK(C)",
    summary: "Stores the key value in a table at the integer index encoded in B.",
    cSymbol: "luaH_finishset",
    category: "table",
  },
  ADDK: {
    expression: "R[A] = R[B] + K[C]",
    summary: "Adds a constant operand in C; an integer fast path skips the following MMBINK fallback.",
    cSymbol: "op_arithK",
    category: "arithmetic",
  },
  SUBK: {
    expression: "R[A] = R[B] - K[C]",
    summary: "Subtracts the constant operand in C, falling through to MMBINK if numeric conversion fails.",
    cSymbol: "op_arithK",
    category: "arithmetic",
  },
  MULK: {
    expression: "R[A] = R[B] * K[C]",
    summary: "Multiplies a register by a constant, using the numeric fast path or MMBINK fallback.",
    cSymbol: "op_arithK",
    category: "arithmetic",
  },
  MODK: {
    expression: "R[A] = R[B] % K[C]",
    summary: "Computes a modulo with a constant operand and falls back to MMBINK for non-numeric cases.",
    cSymbol: "op_arithK",
    category: "arithmetic",
  },
  POWK: {
    expression: "R[A] = R[B] ^ K[C]",
    summary: "Computes exponentiation with a constant operand and falls back to MMBINK on failure.",
    cSymbol: "op_arithK",
    category: "arithmetic",
  },
  DIVK: {
    expression: "R[A] = R[B] / K[C]",
    summary: "Performs floating-point division by a constant and falls back to MMBINK on failure.",
    cSymbol: "op_arithfK",
    category: "arithmetic",
  },
  IDIVK: {
    expression: "R[A] = R[B] // K[C]",
    summary: "Computes floor division with a constant, preserving integer semantics when possible.",
    cSymbol: "op_arithK",
    category: "arithmetic",
  },
  BANDK: {
    expression: "R[A] = R[B] & K[C]",
    summary: "Bitwise AND with a constant integer operand, with MMBINK fallback on failure.",
    cSymbol: "op_bitwiseK",
    category: "arithmetic",
  },
  BORK: {
    expression: "R[A] = R[B] | K[C]",
    summary: "Bitwise OR with a constant integer operand, with MMBINK fallback on failure.",
    cSymbol: "op_bitwiseK",
    category: "arithmetic",
  },
  BXORK: {
    expression: "R[A] = R[B] ~ K[C]",
    summary: "Bitwise exclusive-or with a constant integer operand, with MMBINK fallback on failure.",
    cSymbol: "op_bitwiseK",
    category: "arithmetic",
  },
  SHLI: {
    expression: "R[A] = int(C) << R[B]",
    summary: "Shifts the signed immediate left by the count in R[B], using the integer fast path.",
    cSymbol: "op_arithI",
    category: "arithmetic",
  },
  SHRI: {
    expression: "R[A] = R[B] >> int(C)",
    summary: "Shifts R[B] right by the signed immediate C and falls through to MMBINI on failure.",
    cSymbol: "op_arithI",
    category: "arithmetic",
  },
  MOD: {
    expression: "R[A] = R[B] % R[C]",
    summary: "Floating/integer modulo with a metamethod fallback through MMBIN.",
    cSymbol: "op_arith",
    category: "arithmetic",
  },
  POW: {
    expression: "R[A] = R[B] ^ R[C]",
    summary: "Exponentiation with numeric fast paths and a MMBIN metamethod fallback.",
    cSymbol: "op_arith",
    category: "arithmetic",
  },
  IDIV: {
    expression: "R[A] = R[B] // R[C]",
    summary: "Floor division with integer/float handling and MMBIN fallback.",
    cSymbol: "op_arith",
    category: "arithmetic",
  },
  BAND: {
    expression: "R[A] = R[B] & R[C]",
    summary: "Bitwise AND over integer representations; non-integers fall through to MMBIN.",
    cSymbol: "op_bitwise",
    category: "arithmetic",
  },
  BOR: {
    expression: "R[A] = R[B] | R[C]",
    summary: "Bitwise OR over integer representations; non-integers fall through to MMBIN.",
    cSymbol: "op_bitwise",
    category: "arithmetic",
  },
  BXOR: {
    expression: "R[A] = R[B] ~ R[C]",
    summary: "Bitwise exclusive-or over integer representations; non-integers fall through to MMBIN.",
    cSymbol: "op_bitwise",
    category: "arithmetic",
  },
  SHL: {
    expression: "R[A] = R[B] << R[C]",
    summary: "Shifts R[B] left by R[C], skipping MMBIN on an integer fast path.",
    cSymbol: "op_bitwise",
    category: "arithmetic",
  },
  SHR: {
    expression: "R[A] = R[B] >> R[C]",
    summary: "Logical shift of R[B] right by R[C], with metamethod fallback through MMBIN.",
    cSymbol: "op_bitwise",
    category: "arithmetic",
  },
  MMBINI: {
    expression: "metamethod(R[A], immediate sB)",
    summary: "Calls the metamethod selected by C with an immediate operand when an immediate arithmetic operation fails.",
    cSymbol: "luaT_trybinTM",
    category: "arithmetic",
  },
  MMBINK: {
    expression: "metamethod(R[A], K[B])",
    summary: "Calls the metamethod selected by C with a constant operand when a constant arithmetic operation fails.",
    cSymbol: "luaT_trybinTM",
    category: "arithmetic",
  },
  BNOT: {
    expression: "R[A] = ~R[B]",
    summary: "Bitwise complement over an integer; otherwise invokes the __bnot fallback.",
    cSymbol: "luaV_finishOp",
    category: "arithmetic",
  },
  NOT: {
    expression: "R[A] = not R[B]",
    summary: "Boolean negation using Lua's nil/false truthiness test; no metamethod is invoked.",
    cSymbol: "luaV_execute",
    category: "misc",
  },
  CLOSE: {
    expression: "close slots >= R[A]",
    summary: "Runs close methods for to-be-closed slots in reverse order and closes upvalues at or above A.",
    cSymbol: "luaF_close",
    category: "upvalue",
  },
  TBC: {
    expression: "mark R[A] to be closed",
    summary: "Links register A into the stack's to-be-closed chain; its value must be false/nil or have __close.",
    cSymbol: "luaF_newtbcupval",
    category: "upvalue",
  },
  EQK: {
    expression: "if R[A] == K[B] ~= k then skip next",
    summary: "Compares a register against a constant using raw equality and conditionally skips the following jump.",
    cSymbol: "luaV_equalobj",
    category: "comparison",
  },
  EQI: {
    expression: "if R[A] == int(sB) ~= k then skip next",
    summary: "Compares a register against a signed immediate and conditionally skips the following jump.",
    cSymbol: "luaV_execute",
    category: "comparison",
  },
  LTI: {
    expression: "if R[A] < int(sB) ~= k then skip next",
    summary: "Compares a register against a signed immediate less-than condition with metamethod fallback.",
    cSymbol: "op_orderI",
    category: "comparison",
  },
  LEI: {
    expression: "if R[A] <= int(sB) ~= k then skip next",
    summary: "Compares a register against a signed immediate less-than-or-equal condition with metamethod fallback.",
    cSymbol: "op_orderI",
    category: "comparison",
  },
  GTI: {
    expression: "if R[A] > int(sB) ~= k then skip next",
    summary: "Compares a register against a signed immediate greater-than condition, swapping operands for metamethod calls.",
    cSymbol: "op_orderI",
    category: "comparison",
  },
  GEI: {
    expression: "if R[A] >= int(sB) ~= k then skip next",
    summary: "Compares a register against a signed immediate greater-than-or-equal condition with reversed metamethod operands.",
    cSymbol: "op_orderI",
    category: "comparison",
  },
  RETURN0: {
    expression: "return",
    summary: "Returns no results after closing captured upvalues and finalizing the frame.",
    cSymbol: "luaD_poscall",
    category: "call",
  },
  RETURN1: {
    expression: "return R[A]",
    summary: "Returns exactly the value in R[A] to the caller after frame cleanup.",
    cSymbol: "luaD_poscall",
    category: "call",
  },
  TFORPREP: {
    expression: "prepare generic-for closing slot and jump",
    summary: "Swaps the initial control variable with the closing slot, marks the slot to be closed, and jumps to the loop state.",
    cSymbol: "luaF_newtbcupval",
    category: "control",
  },
  TFORCALL: {
    expression: "R[A+4..] = R[A](R[A+1], R[A+2])",
    summary: "Copies the iterator, state and control value into call slots and places return values at A+3 and above.",
    cSymbol: "luaD_call",
    category: "call",
  },
  TFORLOOP: {
    expression: "if R[A+3] ~= nil then pc -= Bx",
    summary: "Continues the generic-for loop when the first iterator result is not nil; otherwise falls through.",
    cSymbol: "luaV_execute",
    category: "control",
  },
  SETLIST: {
    expression: "R[A][C+i] = R[A+i]",
    summary: "Stores consecutive list results into an existing table; vB controls the count and k withdraws an EXTRAARG index.",
    cSymbol: "luaH_resizearray",
    category: "table",
  },
  GETVARG: {
    expression: "R[A] = R[B][R[C]]",
    summary: "Indexes the named vararg table in R[B] with the key in R[C].",
    cSymbol: "luaT_getvararg",
    category: "misc",
  },
  ERRNNIL: {
    expression: "if R[A] ~= nil then error(global name)",
    summary: "Checks that a declared global received a value and raises an error using the global name constant.",
    cSymbol: "luaG_errnnil",
    category: "misc",
  },
  EXTRAARG: {
    expression: "Ax = extra instruction argument",
    summary: "Data word consumed by LOADKX, NEWTABLE or SETLIST; it is not independently dispatched.",
    cSymbol: "luaV_execute",
    category: "misc",
  },
};

export function describeInstruction(decoded: DecodedInstruction): InstructionExplanation {
  const access = registerAccess(decoded);
  const a = decoded.fields.find((field) => field.name === "A")?.value;
  const b = decoded.fields.find((field) => field.name === "B")?.value;
  const c = decoded.fields.find((field) => field.name === "C")?.value;
  const explicit = guide[decoded.name];
  if (explicit) {
    return {
      title: decoded.name,
      ...explicit,
      expression: explicit.expression
        .replaceAll("R[A]", a === undefined ? "R[A]" : `R${a}`)
        .replaceAll("R[B]", b === undefined ? "R[B]" : `R${b}`)
        .replaceAll("R[C]", c === undefined ? "R[C]" : `R${c}`),
    };
  }
  const category = /^(?:GET|SET|NEW)/.test(decoded.name) ? "table"
    : /^(?:ADD|SUB|MUL|MOD|POW|DIV|IDIV|BAND|BOR|BXOR|SHL|SHR|UNM|BNOT|ADDI)/.test(decoded.name) ? "arithmetic"
    : /^(?:JMP|FOR|TFOR|TEST|EQ|LT|LE)/.test(decoded.name) ? "control"
    : /^(?:CALL|TAIL|RETURN|VARARG)/.test(decoded.name) ? "call"
    : /^(?:GETUP|SETUP)/.test(decoded.name) ? "upvalue"
    : "misc";
  return {
    title: decoded.name,
    expression: `${decoded.name}${access.writes.length ? ` → ${access.writes.map((register) => `R${register}`).join(", ")}` : ""}${access.reads.length ? ` · reads ${access.reads.map((register) => `R${register}`).join(", ")}` : ""}`,
    summary: `Executes the ${decoded.name} VM instruction using the decoded ${decoded.format} operands.`,
    cSymbol: "luaV_execute",
    category,
  };
}
