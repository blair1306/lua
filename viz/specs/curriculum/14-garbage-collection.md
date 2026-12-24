# 14 · Allocation and garbage collection

## CUR-14 — Which objects must Lua revisit before reclaiming memory?

**Entry:** Chapters 03, 04, 07 and 09. Read `lmem.c`, `lgc.h`, `lgc.c` and the collector fields in `lstate.h`.

1. Trace allocation, reallocation, debt, failure and the conditions for `tryagain` and emergency collection. Follow propagation of an unrecoverable error. Explain any failure branch that the sandbox cannot trigger safely from the original source.
2. Drive an incremental cycle with explicit GC actions. Follow roots, propagation, atomic work, white-set transition, sweep, finalizers and pause using `singlestep`. Compare observed `marked` bits with `currentwhite`, `otherwhite`, gray and black predicates. A white object is not necessarily dead. Link each change to the relevant object list or sweep cursor.
3. During marking, obtain a verified black table and a newly created white string. Store the string and observe the backward barrier, parent color and `grayagain` membership. Confirm the preconditions at mutation, since an intern hit or intervening collection can change them. Contrast `luaC_barrier_`'s forward marking and incremental sweep handling with `luaC_barrierback_`. Account for `G_TOUCHED2` objects already linked.
4. Compare incremental and generational modes, minor and major collection, age transitions, generation boundaries and old-to-young references. Inspect `luaC_changemode` and `youngcollection`. Record actual phase transitions instead of assuming every action advances one phase.
5. Compare strong, weak-value, weak-key and all-weak tables. Follow `traversetable`, `convergeephemerons`, `clearbykeys`, `clearbyvalues`, `sweeplist` and `GCTM`. Separate removal of an entry, finalization, possible resurrection and eventual freeing.

**Invariant:** Reachability depends on roots and edge semantics. Collector color, generation, phase and list membership jointly determine the next action.

**Independent check:** Put a fresh table into a weak-value table, drop its last strong reference, force a full collection and look up the key. Compare a second run retaining a strong reference through the lookup.

**Hint:** Inspect what the collector marks when traversing a weak-value table.

**Answer criteria:** Cite the `__mode` decision, weak traversal, `iscleared`, `atomic` and `clearbyvalues`. Verify nil for the weak-only case and the original object for the strongly retained case. Use a collectible table as the value and explain the collector's special treatment of strings.
