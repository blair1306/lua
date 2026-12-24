# Stack, frames and threads

## STK-001 — Unified stack

Show slots from `L->stack` to the exclusive upper bound of the larger of `L->top` and the active `ci->top`, expandable through reserved capacity and `EXTRA_STACK`. Distinguish live values, reserved slots and inaccessible storage. Never decode unused bytes as a live value. Show `CallInfo` brackets from `base_ci` to the active frame, the function slot, status, base, top and saved position.

For a Lua frame, `R[n]` is slot `ci->func.p + 1 + n` within its register window. Use the active ABI's `StackValue` stride. Each row shows absolute index, frame-relative label, address, raw tag, variant, decoded value or pointer, and live local name where known. Recursion must yield distinct frame identities. Stack relocation updates links without reassigning logical slots.

## STK-002 — Captures and closing

Draw a link from each open `UpVal` to its live stack slot. Two closures capturing one local must visibly share the upvalue. On close follow the transition to `u.value` and removal from the open list. Independently show the `tbclist` path from its head, decoding backward deltas and intermediate long-distance markers according to `lfunc.c`. Show closing order on normal return and protected error. A corrupt link ends traversal with a diagnostic.

## STK-003 — C API indexing

Show each valid positive and negative index for the selected C frame, the registry and available C closure upvalues. The resolver takes an integer and exposes the applicable `lapi.c:index2value` branch, backing slot or pseudo-index target, and result. Distinguish an acceptable but absent index, a real nil, and an unacceptable index. Reject unsafe requests before invoking assertion-sensitive C code. Explain why a light C function has no captured upvalues.

## STK-004 — Threads

Enumerate the main thread and live thread objects with status, active/suspended state, stack depth and `nci`. Allow side-by-side stack comparison. Changing inspection focus cannot resume a coroutine or redirect stepping. On collection or restart mark a formerly selected thread unavailable and invalidate its memory links.
