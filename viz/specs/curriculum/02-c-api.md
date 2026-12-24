# 02 · C API indexing

## CUR-02 — Which address does a Lua API index designate?

**Entry:** Chapter 01. Start with `lua.h`'s pseudo-index definitions, `luaconf.h`, `lapi.h` checks and `lapi.c:index2value`.

1. Pause in a C callback with multiple arguments. Relate `ci->func.p`, `ci->top.p` and `L->top.p` to indices `1`, `2`, `-1` and `-2`. Verify each resolved address against the unified stack.
2. Compare an actual nil slot with an acceptable positive index beyond the live top. Locate the shared sentinel. Contrast `index2stack`'s preconditions with `index2value`. Explain `api_check` for zero and unacceptable ranges without issuing unsafe calls.
3. Resolve `LUA_REGISTRYINDEX`, a captured C closure upvalue and an absent upvalue. Follow `lua_upvalueindex` and the conversion to a zero-based array index. Distinguish a C closure from a light C function.

**Invariant:** A positive index is relative to the active function; an ordinary negative index is relative to the current top. Pseudo-indices have separate storage rules.

**Independent check:** In a C frame containing `"a"`, `"b"`, compare indices `1`, `-1` and the registry immediately before and after pushing `"c"`. Which changes meaning?

**Hint:** Identify which base pointer each branch uses.

**Answer criteria:** Cite the positive, negative and registry branches in `index2value`. Show the first value remains `"a"`, the top-relative value changes from `"b"` to `"c"` and the registry persists. If the stack moved, distinguish logical identity from the new address.
