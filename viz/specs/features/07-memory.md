# Linear memory and object decoding

## MEM-001 — Heap canvas

Render tracked allocations in address order on an HTML5 canvas. Use the actual selected snapshot's block identities, extents and lifetimes. Make adjacent blocks distinguishable, provide address and size on selection, and expose an equivalent keyboard selection path. Resizing preserves the selected address. Include freed blocks as historical observations with their free step.

## MEM-002 — Type and collector palettes

Use §2.1's type categories, separate table suballocations, white variants, gray list labels, black fill and all seven generation badges. Decode color, age and list membership separately. Identify `currentwhite` for the observed cycle. Raw buffers without GC headers cannot inherit an invented color. Changing palettes must preserve the inspected block and position.

## MEM-003 — Hexadecimal view

Virtualize 16 bytes per row with row address, offsets 0–F and corresponding ASCII. Align rows while preserving the precise selected byte. Fetch bytes from the current WASM snapshot, supporting scrolling beyond the focused window. Clip partial rows at bounds. Missing bytes remain explicitly unavailable. A memory read must leave the execution position, allocation ledger and lesson evidence unchanged.

## MEM-004 — Structure view

For every valid field show name, relative offset, width, raw bytes and decoded meaning. Cover `TValue`, `StackValue`, `GCObject`, `TString`, `Table`, `Node`, `Limbox`, `Proto`, `LClosure`, `CClosure`, `UpVal`, `Udata`, `CallInfo`, `lua_State` and `global_State`. Select union interpretations using observed tags or context. Bound variable-length tails by actual allocations and lengths. Display exact Lua integers through the full target range.

## MEM-005 — Synchronization

Following an address in any pane selects its owning allocation, scrolls the hex view to the precise offset and focuses the compatible structure or raw bytes. Hovering or focusing a field outlines exactly its byte span, even across rows. Link operands to registers, `TValue` fields and bytes. Back restores the prior selection and viewport without stepping.

## MEM-006 — Last action

Identify observed reads, writes, allocations and frees with text or icons and §2.1 colors. Distinguish a changed byte from a recorded write that leaves its value unchanged. A decoded possible access stays labeled as such. On relocation show the old and new ranges. Field highlights must agree with the underlying ranges and include only compatible observations.

## MEM-007 — Lifetime and bounds

Reject null dereference, overflow, out-of-range access, invalid type assumptions and stale heap references. Show a readable reason. Distinguish a historical freed object from a live allocation reusing its address. A raw address may still be inspected within valid memory bounds without treating it as the old object.

## MEM-008 — Comparison boundaries

Bind every comparison to a workspace, compilation, run, action and ordered before/after snapshot pair. For an instruction, identify the same dynamic invocation and operand slots. On a missing snapshot, truncation or incompatible lifetime show the gap. After reverse or replay obtain a compatible pair before claiming a change. Cross-run logical equivalence never authorizes subtracting bytes from unrelated heaps.
