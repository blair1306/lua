# Specialized inspectors

Each inspector names its snapshot, selected object or query and applicable source definitions. A selection change must not execute user code. Show missing or truncated data explicitly and bound every chain traversal.

## LAB-001 — Tables

For an array key `k + 1`, show the separately stored payload at `t->array - 1 - k` and tag at the byte address of `t->array` plus `sizeof(unsigned) + k`. Place the length hint between these regions. Distinguish capacity, hint and actual length computation. Empty arrays require no dereference.

Always show dummy state and node capacity. Show `Limbox.lastfree` only when `haslastfree` permits it. For each node show `i_val`, `key_tt`, `key_val`, relative `next`, resolved successor and actual ideal position where applicable. Draw collision chains and distinguish displacement from linking into a free node. On rehash compare capacities and key locations. Decode six negative-cache bits (`TM_INDEX`, `TM_NEWINDEX`, `TM_GC`, `TM_MODE`, `TM_LEN`, `TM_EQ`) separately from `BITDUMMY`; a clear cache bit leaves presence unknown.

## LAB-002 — Strings

Show seed, string-table size and use count, bucket chains, cache sets and both ways of the default 53×2 cache. Link probes to actual hits or misses. Show short inline bytes, length and hash; for long strings distinguish regular, fixed external and allocator-managed external storage. Explain hash validity before and after lazy computation. Compare contents, object identity and backing storage separately.

## LAB-003 — Collection

Display the nine §5.4 states from propagation through pause, active `gckind`, total bytes, debt, marked amount, current white and sweep cursor. Link `allgc`, `gray`, `grayagain`, `weak`, `ephemeron`, `allweak`, `finobj`, `tobefnz`, `fixedgc` and generation boundaries `survival`, `old1`, `reallyold`. Show the appropriate link field per list. Distinguish an empty list from unavailable data.

Each explicit collector step exposes actual before/after phase, age, color and affected chains. Some actions remain in a phase or traverse several states. Identify barrier direction and the objects observed at the call site; `luaC_barrierback_` itself receives the parent. Show an already-linked object without inventing a second insertion.

## LAB-004 — Compiler

Correlate token positions, expression state, register reservation, emission and patches with the active function. Retain the original emitted word and patched target separately. Moving between nested compilation contexts must preserve distinct PC spaces. A final disassembly alone does not establish the intermediate `expdesc` or patch history.

## LAB-005 — Symbolic analysis

Accept a valid `(Proto, lastpc, register)` query and select the failing instruction automatically on a runtime error when available. Present `ldebug.c:findsetreg` in forward order, tracking the candidate setter, jump restrictions, special opcode ranges and any metamethod-bound adjustment. Show `getobjname`'s kind and name, including a legitimate unknown result. Distinguish diagnostic inference from live execution. Reject an out-of-range query without changing the run.

## LAB-006 — Closures

Link closure → prototype → upvalue descriptor → actual `UpVal` → open slot or closed storage. Show creation versus reuse, ordering in the open list, relocation and closing. Display C closure value upvalues through their own layout. Replaying an earlier point must restore the earlier ownership relationships.

## LAB-007 — Coroutines

Follow creation, resume, yield, resume arguments, return and error across the caller and coroutine. Show both stacks' frame chains, status and shared global state. Preserve the distinction between a program yield and a debugger pause inside a resumed thread. Repeated inspection of a suspended thread must leave its status and values unchanged.
