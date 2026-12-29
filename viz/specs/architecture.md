# Architecture and invariants

The reader can browse freely while a program is paused. The architecture must therefore preserve three answers independently: what the reader selected, what the interpreter is doing, and what evidence the reader has already collected.

## ARC-001 — Interpreter authority

The execution target is the repository's Lua 5.5.1 built for wasm32 with the §3.2 Emscripten contract, including working protected calls, modular ES output and growable linear memory. The editor and all exercises use this target. A missing or incompatible runtime disables execution and reports the cause; original source remains readable when available.

## ARC-002 — Immutable upstream tree

Clean builds, failed builds, tests and cleanup must leave all upstream files and the index untouched. Compare root state before and after each release qualification, including staged changes and newly created files. All product sources and build outputs belong beneath `viz/`.

## ARC-003 — Overlay boundary

Only generated copies under `viz/native/build/src/` receive instrumentation. Use the same original revision for overlays, source display, definition index, opcode metadata and review anchors. A version mismatch invalidates affected observations and blocks release. The native comparison uses an uninstrumented upstream build and an independently built overlay.

## ARC-004 — Runtime ownership

In the browser, the worker owns WASM, compilation generations, action history, checkpoint retention and event matching. React owns presentation, reading navigation and local drafts. The curriculum describes targets and predicates. Only a worker observation can satisfy an execution predicate.

Support §7.2's initialization, load, event search, cancel, seek, step, continue, memory read and symbolic analysis operations. A snapshot includes the event and position, prototype, threads, frames, slots, collector, allocation ledger, observed ranges, console prefix and focused 4 KiB memory window, clipped at memory bounds. Mark missing fields explicitly.

## ARC-005 — ABI contract

Before interpreting memory, load the compiler's sizes, alignments where needed, offsets, field widths, constants and tags. Validate pointer and numeric widths against the active build. The sample layout in §3.3 is illustrative. A missing field disables that decode with a diagnostic. Memory growth invalidates views over the previous buffer.

## ARC-006 — Static operation

The React/TypeScript/Vite output must work from a static host without an application backend. A locally served release must support reading, compilation, execution, inspection, replay, notes and export without internet access. Once available offline, previously unopened chapters and lazy assets must also work. Declare browser capabilities needed for WASM, workers, compressed assets and persistence; explain unavailable capabilities without losing user work.

## ARC-007 — Independent state

| Owner | State | Allowed changes |
|---|---|---|
| Reader | File, range, viewed instruction, scroll, pins, expansion stack | Navigation and explicit following |
| Runtime | Workspace, compilation, run, phase, cursor, memory | Compile, start, step, replay, GC or reset |
| Investigation | Stop ID, prediction, captured evidence, saved target | Lesson navigation and verified observations |
| Local workspace | Drafts, checks, notes, bookmarks, layout, completion | Reader changes and validated recovery |

Reading cannot advance execution. A manual VM step cannot silently advance a lesson. Completing a check requires a reader action. A persisted replay target describes a request; restoring it grants no execution permission.

## ARC-008 — Request and observation identity

Every execution and inspection request and reply carries workspace, compilation generation and request ID. Additionally bind reads to a run and snapshot position. Invalidate outstanding work on replacement, recompilation, reset or an incompatible seek, even if the new PC or numerical address matches. An obsolete success, error or completion cannot change current data, progress, busy state or messages.

Identify a dynamic event by phase, logical thread, frame invocation, prototype path, instruction position, event kind and occurrence as applicable. Distinguish recursion, repeated loop iterations and identical PCs in different functions. Use zero-based prototype PCs internally; label any display conversion. A raw pointer is meaningful only in its originating heap and lifetime.

## ARC-009 — Provenance

Classify information as **observed** (runtime record or bytes), **decoded** (deterministic interpretation with stated input and ABI), or **explanation** (source reasoning or prediction). Lua determines hashing, placement, GC, dispatch and execution. A browser calculation may decode captured bits or offsets; it cannot supply a missing runtime action. Carry source revision, build identity and capture position with evidence.

## ARC-010 — Source identity

Anchor a passage by upstream file, definition identity, matching text and revision, retaining the resolved line range. Source text and line numbers must match the original checkout. Generated code, commentary, macro substitutions and overlay line directives stay outside that text. A failed resolution identifies the missing or ambiguous definition and prevents an unrelated jump.
