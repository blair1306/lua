# Replay and stepping

## RPL-001 — Baseline

Keep a compatible post-compilation, pre-execution baseline for the active chunk. Capture the inputs needed to reproduce the run, including execution-relevant configuration. Seeking to zero restores the initial stack, PC, console and action cursor. Compiler events remain inspectable separately. Discard incompatible history on recompilation.

## RPL-002 — Checkpoints

After each 64 completed VM instructions save a bounded checkpoint with VM position, cumulative runtime hook count, run identity and action cursor. Capture sufficient runtime and host state to resume deterministically, including explicit GC actions, output and relevant external state. Under pressure evict older checkpoints while preserving baseline fallback. A failed capture must leave existing history usable or identify its loss.

## RPL-003 — Granularities

| Command | Forward target | Reverse target |
|---|---|---|
| Micro | Next captured event of the active trace | Previous captured event |
| Opcode | Boundary after exactly one dynamic instruction, or its terminal outcome | Previous instruction boundary |
| Line | Next executable source-line transition, including a frame change or loop re-entry | Preceding recorded line boundary |
| GC | One explicit collector action with before/after observations | Restore the position before that action through replay |

Show thread and frame changes. A micro-step makes no claim about uncaptured statements. At the initial or terminal boundary explain unavailable movement. Show the actual stop if an error, breakpoint or yield wins. Scrubbing backwards preserves the furthest recorded position.

## RPL-004 — Ordered restoration

Choose the latest compatible checkpoint at or before the target in **action order**. For an interior hook the checkpoint must precede that occurrence. Otherwise start at baseline. Replay the recorded actions, including collector actions at identical VM steps. A new action at an earlier cursor invalidates any incompatible future. Inspection alone keeps that future available.

## RPL-005 — Exact occurrence

An event selector declares phase, kind, source site, applicable thread/frame/prototype/PC, search origin and one-based occurrence among matches after that origin. Establish whether a starting boundary is eligible explicitly. Checkpoint restoration preserves the occurrence relative to the declared origin. A missing event remains missing even when another occurrence or the same PC is present.

## RPL-006 — Cancellation

An explicit cancel, replacement request or workspace change supersedes outstanding replay. Preserve the last verified position until a compatible replacement result is ready. Discard stale snapshots, console updates, errors and memory reads. Cancelling an event search cannot satisfy the lesson stop.

## RPL-007 — Failure outcomes

Distinguish reached, interrupted, unavailable, diverged, failed and budget exceeded. Include the requested target, actual last verified position, reason and valid recovery actions. A breakpoint or program error reports its own location. Offer retry or restart where valid. Never silently substitute a nearby occurrence or report success after exhausting the budget.

## RPL-008 — History visibility

Show current and furthest positions, retained checkpoint window, trace gaps and the need for longer replay from baseline. Distinguish evicted checkpoints from irrecoverable history. A truncated comparison identifies which side is missing.

## RPL-009 — Equivalence

Compare uninterrupted execution, baseline replay and independent checkpoint restoration at the same logical boundary. Require identical phase, action order, logical hook fields and occurrence, prototype path, frame relationships, PC, relevant tagged values, observable object relationships, output, error/yield status and results. Compare affected bytes within each compatible heap. Transient addresses, storage padding and differing diff encodings may vary; pointer aliasing and observable changes must agree. Report the first differing observation.
