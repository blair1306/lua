# Prototypes and disassembly

## DIS-001 — Complete instruction inventory

Resolve all 85 opcodes from the target revision. Each entry needs ordinal, name, mode, field meanings, C dispatch anchor, semantic annotation, control flow and register effects. Cross-check `lopcodes.h`, `lopcodes.c`, `lopnames.h` and the effective `lvm.c` case including expanded helpers. Report conflicting descriptions for review. Unknown or truncated words cannot borrow another opcode's annotation.

## DIS-002 — Exact decoding

Use the original unsigned 32-bit word. Opcode occupies bits 6–0. In the first four formats below A occupies 14–7.

| Mode | Other fields, high to low |
|---|---|
| `iABC` | C 31–24, B 23–16, k 15 |
| `ivABC` | vC 31–22, vB 21–16, k 15 |
| `iABx` | Bx 31–15 |
| `iAsBx` | sBx 31–15, subtract 65,535 |
| `iAx` | Ax 31–7 |
| `isJ` | sJ 31–7, subtract 16,777,215 |

For signed subfields apply the field-specific excess-K bias. Check encoded zero, bias, maximum and the upper word bit. Follow `EXTRAARG` consumption for the appropriate producer and flag. An extension word consumed as data must not appear as a separately executed instruction.

## DIS-003 — Prototype context

Select the main prototype or any nested child by its unique path. Show address, parameter/vararg metadata, maximum stack, code size, constants with tags, upvalue name/index/kind/`instack`, and local live ranges. Resolve names for the selected PC. The virtualized grid shows BP, PC, line, raw hex, opcode, operands and semantic annotation. A viewed child does not change the active frame.

## DIS-004 — Bit ribbon

Pin all 32 selectable bits with field boundaries, encoded values and interpreted operands. Selecting an operand links to the appropriate register, constant, upvalue, target or flag. Keep the ribbon consistent with the viewed instruction while the execution cursor remains visible independently.

## DIS-005 — Control flow

Show directed connectors for jumps, numeric and generic loops, comparisons, tests, false skips and arithmetic fallback pairs. Resolve offsets from the correct post-fetch PC and mode. Distinguish alternate static edges from the observed successor. Out-of-range or missing targets report a diagnostic and never cross into another prototype.

## DIS-006 — Register effects

State unconditional and conditional reads/writes, ranges, top-dependent counts, input/output frame and non-register fields. Handle `LOADNIL`'s inclusive range, open calls/returns, `VARARG`, `TESTSET`, loop updates, metamethod results and skipped words. A k flag, immediate, upvalue index or constant index cannot become a register by numeric coincidence. Decoded effects and observed byte changes remain separately labeled, including a write of the existing value.
