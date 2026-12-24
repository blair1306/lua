# 13 · Loading and compilation

## CUR-13 — How does a stream become executable register instructions?

**Entry:** Chapters 03, 05 and 06. Follow `lua_load` through protected parsing in `ldo.c`, `ZIO` and the text/binary choice.

1. Connect reader callbacks, `luaZ_fill`, byte classification in `lctype`, `llex`, `luaX_next` and lookahead. Compare an identifier, reserved word, literal and malformed token. Track source lines across input boundaries and locate the diagnostic.
2. Step compilation of `local x = a and b or c`. Follow `mainfunc`, `statlist`, `subexpr`, precedence, variable resolution, `expdesc` and active block state. Show each relevant token, `freereg`, pending true/false lists, instruction emission and the later target patch. Relate final instructions to the original expression.
3. Compare local, upvalue, explicit `global` and named vararg references. Follow `globalstat`, `singlevar`, `VGLOBAL`, `VVARGVAR`, register discharge and the conditions requiring a materialized vararg table. Inspect prototype flags and nested capture descriptors.
4. Trace `lua_dump` through `ldump.c` and binary loading through `lundump.c`. Compare source parsing with reconstruction of a function's instructions, constants, child prototypes and debug data. Use a self-produced compatible chunk where permitted. Separate editor text-only loading from the capabilities of `string.dump` and Lua's `load`; explain mode or platform restrictions at their actual branches.

**Invariant:** The compiler emits code while parsing. A later patch can change the destination of a previously emitted jump.

**Independent check:** A function returns `enabled and probe()` where `probe` increments a counter and returns 7. Call once with false and once with true. Which instruction prevents the first call to `probe`?

**Hint:** Follow the conditional test and the destination patched after the right-hand expression.

**Answer criteria:** Cite `subexpr`, the `and` handling in `luaK_infix`/`luaK_posfix`, the patching path and the emitted VM branch. Identify actual PCs in the child prototype. Verify false then 7, a final count of one, and absence of a call to `probe` on the false path.
