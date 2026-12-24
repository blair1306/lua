# 12 · Debugging and symbolic names

## CUR-12 — How can an error identify a field or method after compilation?

**Entry:** Chapters 05–07. Start from the reported Lua source line and the failed instruction in `ldebug.c`.

1. Trace line reconstruction through `luaG_getfuncline`, line deltas and absolute anchors. Compare a line transition, a repeated loop line and a count hook through `luaG_traceexec`. Explain the distinction between an instruction PC and a saved PC.
2. Trigger `local t = {}; t.missing()`. Capture the failing prototype, call PC and function register before unwinding. Trace `luaG_callerror`, `funcnamefromcall`, `funcnamefromcode` and `getobjname`. Connect `GETFIELD` and its key constant to the reported field.
3. Scrub `findsetreg` **forward from PC 0** to the effective exclusive bound. Track the latest candidate setter, jump restrictions, `filterpc`, special write ranges and handling of a metamethod instruction. Compare a named local, a moved value and a case where no reliable name can be recovered. Explain the purpose of diagnostic inference and the historical removal of the old bytecode verifier.
4. Link public debugging APIs to `ldblib.c` registration, inspection, hooks and traceback construction. Show a source-only reason if the library is absent from the browser build. Core `ldebug.c` remains independently exercisable.

**Invariant:** A reconstructed name depends on the available debug metadata and the code leading to a use. It is a diagnostic inference about that use.

**Independent check:** Compare the field call with `local t = {}; t:missing()`. Why does the diagnostic describe a method?

**Hint:** Inspect the instruction that supplied the failing call's function register.

**Answer criteria:** Cite the `OP_SELF` branch of `getobjname` and the relevant `findsetreg` result. Show the key constant, implicit receiver, failing register and method name. Compare the earlier field classification using the actual diagnostics.
