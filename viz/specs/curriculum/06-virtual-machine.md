# 06 · Virtual machine

## CUR-06 — Why does successful addition skip an instruction?

**Entry:** Chapters 03–05. Start at `lvm.c:luaV_execute`. Keep Lua, the selected prototype, original C, active frame and memory synchronized. Use the exact §6.1 fixture with its four source lines:

```lua
local a = 10
local b = 20
local c = a + b
return c
```

### Reference investigation

| Stop | Type | Source and required behavior |
|---|---|---|
| 1 | Read source | Follow the single-character token in `llex.c:llex`, `lparser.c:getbinopr` and precedence handling in `subexpr`. Identify the addition operator. |
| 2 | Read source | Follow `luaK_posfix`, `codecommutative`, `codebinexpval` and `finishbinexpval` in `lcode.c`. Locate `ADD` at PC p and `MMBIN` at p+1 in the same prototype, both associated with line 3. |
| 3 | Read source | Follow `vmfetch`, `vmdispatch`, `GET_OPCODE`, operand decoding and `vmcase(OP_ADD)`. Distinguish displayed instruction index from the C instruction pointer after fetch. |
| 4 | Run to ADD | Pause before this dynamic ADD. Decode A, B and C. Resolve exact slots from the current `CallInfo` base and ABI stride. Verify integer 10 in B and integer 20 in C. Record A's prior bytes and validity without assuming its value. |
| 5 | Read source | Expand `op_arith` then `op_arith_aux`. Trace `vRB`, `vRC`, `ttisinteger`, `ivalue`, `RA`, `l_addi`, `setivalue` and the extra `pc++`. Invite a prediction about the next instruction. |
| 6 | One VM instruction | Compare A across this single instruction. Verify integer tag, payload 30 and corresponding bytes. Confirm the next observed PC in the same frame is p+2 and no `MMBIN` executed between. Highlight both the extra increment and skipped word. |
| 7 | Complete and reverse | Follow the emitted return form, its source interval and actual result transfer. Verify exactly one returned integer 30 in the result interval. Reverse to the same pre-ADD boundary and repeat the step and completion. |

At every reading stop record unchanged runtime position. A manual detour requires a labeled return to the correct boundary before a dependent action. Use [the reference scenarios](../acceptance.md) to reject wrong tags, unrelated registers and stale observations.

### Additional investigations

1. Compare an integer pair, a mixed integer/float pair and a nonnumeric operand. `op_arith_aux` can continue to `op_arithf_aux`; failing the integer guard alone does not establish metamethod dispatch. Follow the numeric conversion guards and `setfltvalue`.
2. Step `local n = 0; for i = 1, 3 do n = n + 1 end; return n`. Compare `FORPREP`, `ADDI`, `FORLOOP`, the repeated dynamic occurrences, control registers and final integer 3.
3. Compare dispatch alternatives including `ljumptab.h`, saved PC and `Protect` around operations that can call Lua or move the stack. Account for every opcode case and helper through reviewed links, including continuation after yield.

**Invariant:** The executed successor depends on the path through the handler. A static neighboring word alone cannot prove which path ran.

**Independent check:** Keep the four-line structure but replace the first initializer with `setmetatable({}, {__add = function() return 30 end})`. Does the identical final value establish the same instruction path?

**Hint:** Compare the first successor of each program's own `ADD`.

**Answer criteria:** Cite both arithmetic guards, `vmcase(OP_MMBIN)` and `ltm.c:luaT_trybinTM`. Compare p+2 in the integer case with p+1 in the table case. Follow the metamethod invocation and result placement, then verify both final results. Match the main prototype independently in each compilation.
