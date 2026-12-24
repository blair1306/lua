# 05 · Instructions and operands

## CUR-05 — How does the same 32-bit word encode different operand roles?

**Entry:** Chapter 03. Read `lopcodes.h` together with mode metadata in `lopcodes.c`, names in `lopnames.h` and instruction emission in `lcode.c`.

1. Decode the seven-bit opcode and all six formats in the [bit ribbon](../features/05-disassembler.md). Reconstruct a word from its fields. Compare the ordinary and variant B/C widths, the k flag and excess-K signed operands.
2. Compile examples producing `ADDI`, `LOADK`, `NEWTABLE` with `EXTRAARG`, `EQI` and `JMP`. Use a parameter for comparisons and arithmetic so the compiler cannot fold the operation. Verify the actual opcode, field interpretation and dispatch case for each example.
3. Follow extension words consumed by `LOADKX`, `NEWTABLE` and applicable `SETLIST` forms. Distinguish a consumed data word from a conditional skip. Trace a forward and backward target with the correct post-fetch PC.

**Invariant:** Field meaning depends on the opcode as well as its format. The same encoded number can designate a register, a constant, an immediate or a count.

**Independent check:** Compare the compiled bodies of `function(x) return x + 128 end` and `function(x) return x + 129 end` in otherwise identical small chunks.

**Hint:** Compute the inclusive range of a signed eight-bit operand using `OFFSET_sC`.

**Answer criteria:** Cite `fitsC`, `codecommutative` and `codearith`. Verify that 128 fits the biased range −127…128, while 129 requires the constant path in this small prototype. Identify `ADDI`/`MMBINI` versus `ADDK`/`MMBINK` and check both bodies with the same numeric argument.
