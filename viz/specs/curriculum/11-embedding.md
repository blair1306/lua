# 11 · Embedding and host services

## CUR-11 — How does the host expose services and preserve Lua invariants?

**Entry:** Chapters 02, 07, 09 and 10. Revisit `lapi.c` with the object and execution models in view.

1. Follow a table mutation through the normal and raw APIs. Track stack consumption, possible metamethod dispatch, cache invalidation and the applicable collector barrier. Link `lua_setmetatable` to its barrier and finalizer checks.
2. Run `pairs` over a table with sequence and string keys. Trace `lbaselib.c:luaB_pairs`, `luaB_next`, `lua_next` and `luaH_next`. Inspect key replacement and value push, the transition from array into nodes and final key removal. Compare a custom `__pairs`.
3. Follow protected success, error and a permitted yield through `lua_pcallk`, the saved continuation, `ldo.c:resume` and `unroll`. Identify saved context, status and where results re-enter the caller. Explain the non-yieldable branch.
4. Connect `lualib.h`, `linit.c:luaL_openselectedlibs`, `luaL_requiref`, the registry's loaded/preload tables and library registration. Compare the browser bridge's selected opens with upstream initialization. Follow a table-library operation and a multibyte UTF-8 operation from registration to their C API effects. Account for base, coroutine, math, string, table and UTF-8 entry points through primary or linked chapters.
5. Trace package searchers, native loading and failure in `loadlib.c`; file operations and closing in `liolib.c`; and platform services in `loslib.c`. Name the exact host dependency for each unavailable path. Include `linit.c`'s unlinked policy and distinguish runtime debug machinery from registration of `ldblib.c` in Chapter 12. No host operation is required of the reader.

**Invariant:** Compiling a library, making it available for loading and registering globals are distinct host decisions.

**Independent check:** For a host with the ordinary package library and no loaded or discoverable module called `missing.lab`, locate the branch that constructs the final error. In the browser configuration without the package library this is a source-only check.

**Hint:** Follow what each unsuccessful searcher leaves for the next iteration.

**Answer criteria:** Cite `ll_require`, `findloader` and the searcher list. Trace cache miss, accumulation of diagnostics and exhaustion of the list leading to `luaL_error`. Distinguish this path from attempting to call an absent `require` global.
