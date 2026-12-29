# 10 · Metamethods

## CUR-10 — When does an ordinary operation invoke user code?

**Entry:** Chapters 06 and 09. Start at `ltm.h`'s event definitions and follow name initialization, lookup and dispatch in `ltm.c` and `lvm.c`.

1. Compare a raw hit, a table miss without `__index`, a non-table with no applicable method, function delegation and table delegation. In `luaV_finishget` a table miss without a method writes nil; the non-table branch with no method raises a type error. Trace repeated delegation and the `MAXTAGLOOP` error.
2. Follow `luaV_finishset` through insertion, function handling, table delegation and failure. Identify when the target is anchored across allocation and where a backward barrier may run. Compare ordinary assignment and raw assignment.
3. Observe a cached absence on a metatable. Compare flags before and after installing the metatable and before and after adding its missing `__index` field. Follow `luaT_gettm`, `fasttm` and `invalidateTMcache`. `lapi.c:lua_setmetatable` assigns the pointer and handles barrier/finalizer duties. Attribute invalidation to the actual modifying path, such as the insertion branch in `luaV_finishset`. A clear bit permits a lookup; it does not prove presence.
4. Trace two table operands through `ADD`, `MMBIN`, `luaT_trybinTM` and `__add`. Compare a successful right-operand fallback with both methods missing. Relate operand order and destination recovery to the preceding arithmetic instruction.

**Invariant:** Each operation has its own fast path and eligibility rules. Lookup caches belong to the table holding event names.

**Independent check:** Give `{x = false}` a `__newindex` function that only counts calls. Assign `x = 2`, then `y = 3`. Which key reaches the handler?

**Hint:** Check how the implementation represents an absent entry.

**Answer criteria:** Cite the relevant `SETFIELD` fast path, table preset logic and `luaV_finishset`. Verify one call for `y`, raw `x` equal to 2 and raw `y` still nil. Explain why false counts as an existing value.
