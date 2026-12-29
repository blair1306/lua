# Instrumentation and capture

## INS-001 — Hook coverage

Every event and payload in product §3.4 is required. The following table states the evidence each family must support. For each hook specify the original branch, whether capture precedes or follows the effect, and how a record resolves any supplementary data.

| Family | Required distinction |
|---|---|
| Allocation | Fresh allocation, failed attempt, resize in place, movement and free; retain old and new extents |
| Fetch | Instruction about to execute, prototype-relative PC, frame base and top |
| Calls and stack | Call entry, result transfer, tail replacement, relocation and throw status |
| Upvalues and closing | Open, reuse, close, mark and close-list pop with affected slot |
| Coroutines | Source or destination thread, resume arguments and yielded count |
| Strings | Hash/bucket, intern hit or creation, cache probe, kind and table resize |
| Tables | Ideal position, chain link, displaced node and old/new rehash capacities |
| Metamethods | Cached absence, actual lookup, selected event and each delegation hop |
| Compiler | Token extent, expression stage, register watermark, pending jumps, emission and patch |
| Symbolic analysis | Candidate setter and reconstructed kind/name for the selected query |
| Collector | State, markings, list membership, sweep and direction of barrier |

Verify effect sites in the original source. For example, `ltable.c:luaH_newkey` calls `insertkey`, which performs collision relocation. `luaT_trybinTM` is defined in `ltm.c` and called from `lvm.c`. Preserve both call-site and definition links. A hook at function entry alone cannot prove which branch ran.

## INS-002 — Original locations

Restore original `__FILE__` and `__LINE__` with `#line` immediately after insertions. Validate the captured location and following unmodified lines against the root copy, including consecutive insertions, multiline macros and alternative dispatch paths. Report the decisive source site; an injected line is never a reader anchor.

## INS-003 — Generation failure

Require exactly one intended match per anchor within its declared scope. Missing, duplicate, unexpectedly changed or out-of-order anchors stop generation with file, function, expected text and candidate locations. A failed generation must never present a previous overlay as current. Regenerating from identical inputs must preserve mappings.

## INS-004 — Records and allocation ledger

Use the §4.1 40-byte `VizEvent` layout in a dedicated arena outside Lua allocation accounting. Validate size, offsets, event kind and field ranges. Represent unavailable PC and line as specified. Detect unrepresentable values explicitly; never wrap one valid location into another. Preserve monotonic record IDs, parent instruction, flags, pointers and category-specific payload references.

For each `VizBlock` retain address, size, tag, allocation step and free step. Reuse of an address begins a new lifetime. Failed reallocations preserve the old allocation. Reconcile live bytes with Lua's own totals at equivalent boundaries, accounting for the initial state block. Diffs retain address, length, old bytes and new bytes for stack and affected tracked allocations. Do not infer a read from an unchanged byte.

## INS-005 — Event positions

Distinguish compilation ordinals, VM fetch boundaries, cumulative runtime hook ordinals and explicit GC actions. Only enclosed runtime events use an instruction parent. A ring page names its first and last available positions and any missing interval. Pagination across wrap must neither duplicate nor silently omit an event. A full ring does not reset an occurrence counter. Compilation observations remain bound to their producing compilation.
