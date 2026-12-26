# Acceptance scenarios

These are required observations for a candidate, not test results. Run the browser journeys against the production site through ordinary controls. Verify user-visible source, state and outcomes; an internal success flag alone is insufficient. Inspect worker and WASM records separately for identities and effects the UI cannot prove. Record the exact candidate, fixture, expected and observed outcomes and evidence references for each applicable requirement.

## AC-BUILD — Reproducible release

Start from a clean checkout of the candidate with no generated assets, overlay, installed dependencies or reused build products. Install from the lockfile. Rebuild the index, overlay, native targets, WASM and static site. Verify the original and overlay native smoke paths, ABI, protected errors, nested prototypes and typed results. Compare upstream files before and after, including staged and untracked changes.

In isolated copies exercise missing and duplicate overlay anchors. Both must fail with actionable diagnostics and no apparent successful publication. Verify a fresh build without repository metadata cannot silently certify repository cleanliness.

## AC-EXEC — Runtime semantics

Compile a chunk containing nested functions and output. Before execution the entire prototype hierarchy is available and the console has no program output. Run it in original Lua and WASM. Compare ordered results including a middle nil, an integer beyond exact JavaScript number precision, a float, a binary string and a captured value. Compare sandbox console ordering, protected errors, uncaught status, recovery, explicit yield and continuation. Verify the documented library capabilities from actual registration and calls.

## AC-TRACE — Dynamic hooks

Exercise every §3.4 hook family with a fixture reaching the decisive branch. For each event confirm original file/line, phase, dynamic parent when applicable, subject, payload and action order against adjacent state. Include compile-time patching, stack growth, string reuse, both table collision paths and collector activity. Track the same event kind repeatedly through ring rollover. Read overlapping and consecutive pages; distinguish a retention gap from an empty page and verify no duplicate observations.

## AC-REPLAY — Equivalent histories

Run a deterministic loop through multiple checkpoints, repeated hook sites, console writes and explicit GC actions. Capture boundaries at steps 0, 63, 64, 65, a later retained step, an evicted step and an interior hook. Seek backwards and forwards to each, including two GC actions at one VM step. Compare baseline replay, independent checkpoint restoration and original uninterrupted execution using [RPL-009](features/03-replay.md). Verify output prefixes, history extent and restoration strategy. Force insufficient history and divergence; both require an explicit outcome.

## AC-INTERRUPT — Control during long work

Start an unbounded loop. Pause, inspect, reverse and edit it into a terminating program. Separately cancel a long replay, supersede it with a newer target, interrupt a search at a breakpoint and exhaust a search budget. Verify bounded worker slices, responsive controls, correct final selection, last verified state on cancellation and an unsatisfied lesson stop for every interrupted attempt. A later retry can obtain the exact target.

## AC-IDENTITY — Similar but incorrect evidence

Use nested prototypes, recursion, two threads and repeated loop visits to the same PC. Request one specific occurrence. Deliver a stale response from another workspace, generation, request or seek, including a delayed memory read and an old error. None may change the selected state or satisfy the request. Repeat after an address is reused. A current reply must match all applicable identity fields and typed predicates. A nonmatching capture remains visibly unverified.

## AC-EDIT — Compilation and experiment boundaries

From a verified lesson stop, create a breakpoint and note. Type a first edit, then a burst ending in a syntax error. Confirm immediate draft creation, last valid disassembly marked stale, correct diagnostic and unchanged lesson. Fix the error. Confirm one current compile after the debounce, with no implicit execution. Run the draft, open a check experiment, switch chapters and return. Recover both drafts, lesson fixture, stop, breakpoint and note. Restart only the active investigation and verify the preserved work.

## AC-COMPILER — Compilation evidence

Compile the Chapter 13 expression and a nested function with named varargs. Select token, lookahead, active function, expression descriptor, register watermark, pending jumps, emitted word and patch. Match the patched PC to final disassembly. Inspect the same numeric PC in another prototype. Scrubbing leaves runtime position unchanged. After recompilation no prior compile event can appear as evidence for the new text.

## AC-OPCODES — Decode and effects

Review one entry for every opcode in the target enum against its mode, definition and effective dispatch code. Require exactly 85 distinct entries. Check bit boundaries and signed extrema for all six modes, high-bit words, invalid opcodes and extension handling. Inspect `ADDI`, `LOADK`, `NEWTABLE`/`EXTRAARG`, `EQI`, jumps, all loop forms, conditional writes, open calls, returns and varargs. Confirm potential register effects with source; compare executed cases with the matching frame snapshots. Record explanations for dispatch shortcuts where a case consumes a following word internally.

## AC-STACK — Frames and suspension

Compare positive, negative, registry and C closure upvalue indices before and after a push. Compare a real nil, an absent acceptable index and invalid input. Observe nested Lua/C calls, tail replacement, stack relocation, a reused open upvalue and its closed storage. Trigger normal and error exits with closing locals. Inspect a coroutine yielding 41 and resuming to return 42. Switching inspection between caller and suspended thread must leave execution unchanged.

## AC-MEMORY — Bytes and objects

From a live operand follow the slot to the canvas, hex and structure views. Match addresses, widths and highlighted bytes to the ABI and actual memory, including a field spanning rows. Switch palettes, scroll beyond the initial window, change focus and return. Compare exact reads, writes, allocations, resize and frees with the ledger. Verify the decoded structures listed in [MEM-004](features/07-memory.md). Exercise null, bounds, growth, reuse, missing diffs and a delayed read after reverse. Each invalid comparison must be visibly unavailable.

## AC-INSPECT — Algorithm evidence

| Fixture | Decisive observations |
|---|---|
| Mixed table keys | Array tag/payload addresses, hash ideal position, both collision outcomes, chain repair, preserved values after growth and cache state |
| Equal independently built strings | Short identity reuse, long object distinction, equal bytes, bucket/cache distinction, applicable ownership |
| Weak and strongly held objects | Observed GC state sequence, list membership, conditional barrier, weak clearing, survivor, age and finalization |
| Failed field and method calls | Correct prototype and register, forward setter scan, actual key and diagnostic classification |

Compare each inspector with its original C passage and matching runtime capture. A fixture that missed a required branch cannot pass by producing the expected final output.

## AC-READ — Source navigation without execution

Pause at a known boundary and record runtime position and console. Search, select, copy, expand commentary, pin both headers, navigate definitions, expand nested macros, follow a pointer, edit a note and go Back. Verify original line numbering, argument bindings including `val_(io)`, expansion history, file, selection and scroll. Exercise quoted commas, nested calls, cycles and unsupported preprocessing. Manual navigation suspends following. Verify unchanged execution and no execution request throughout.

## AC-ANCHORS — Unambiguous resolution

Resolve all authored locations against the pinned original source. In isolated variants move a definition, duplicate its anchor, remove it and change the decisive expression. Verify unique relocation when appropriate, explicit ambiguity and missing-target failures, and invalidation of affected review. For personal annotations preserve the excerpt and offer repair. For published material block unresolved anchors and identify candidates.

## AC-COVERAGE — Inventory and teaching review

Reconcile the pinned checkout's files and definitions with the [coverage contract](curriculum/coverage.md) and the reader's symbol index. Include multiline and pointer-returning functions, anonymous types, same-name alternatives, inactive branches, declaration/definition pairs and comments that resemble C declarations. For each included symbol follow its primary passage and confirm the explanation addresses its role. For each exclusion inspect the individual rationale.

In isolated review data remove one helper's explanation while retaining its enclosing passage, change a cited macro, duplicate a primary assignment and omit an exclusion reason. Require a pending, stale or unresolved decision with a precise diagnostic for each defect. Recomputing a digest must leave substantive gaps open. Reconcile per-file and subsystem counts with the global inventory before and after changing personal reading progress.

## AC-SOURCE — Unavailable path

From a verified runnable stop open an unavailable host path, then a separate branch excluded by registration or build configuration. Confirm each displays the specific reason, original C branch, resulting effect and source navigation. No previous trace appears as evidence, no execution control can run the passage and no native exercise is required. Return to a runnable stop and verify only its compatible observations can reappear.

## AC-MAP — Map to code and back

With empty storage and no link, open the map. Using only the keyboard, inspect each layer and its text equivalent, follow a connection to both endpoints and return. Check responsibility, file ownership, prerequisites, caller, callee, transferred data, legend and progress. Trace the Chapter 06 route through compilation, prototype, dispatch and slot. Verify static and observed paths remain distinct, selected route survives navigation and a new compilation invalidates old observations.

## AC-CHAPTER — All fourteen journeys

For **each** chapter at desktop and 730 × 705, enter from the map and complete **every** required investigation in its [chapter contract](curriculum/README.md). Open each target, inspect inline commentary, follow a definition and return. Predict, run the named action and verify the source and dynamic observation at each runnable stop. Confirm reading leaves execution unchanged, premature Next cannot bypass a mandatory stop and an intentionally missed target cannot pass. Check source-only paths, invariant summary, independent check and return to context. Record chapter, investigation, viewport and outcome separately.

## AC-CHECK — Independent reading

For all fourteen fresh cases verify the intended condition differs from the guided fixture. Inspect actual compiled code and path for runnable examples. Initially hide commentary, hints, automatic answer jumps and worked solutions. Search normally, select decisive C ranges and save a written response. Reveal a hint and solution separately. Compare with the cited answer, reopen a relevant passage, return and self-assess. Verify no automatic grade, preserved response and no substitution of the example for an existing draft.

## AC-CUR-06-001 — Integer addition

Use the exact [seven-stop fixture](curriculum/06-virtual-machine.md) at both viewports. Verify original source and runtime position at every stop. For stops 1–3 and 5 require no VM movement. At stop 4 let p be the selected main prototype's pre-ADD PC. Record A's prior state, `R[B]` integer 10 and `R[C]` integer 20, with slot addresses. Expand the arithmetic macros and return. Execute once. Require `R[A]` integer 30 and its bytes, p+1 containing `MMBIN`, and actual successor p+2. Follow the emitted return and require exactly one integer 30 in the actual result interval.

Reverse and repeat from p. Compare direct, baseline and checkpoint replay, using the baseline for a short run without intermediate checkpoints. Then restart, edit and return. Reject swapped operands, numerically equal floats, another register containing 30, a different invocation, stale evidence or a return with 30 in the wrong slot.

## AC-CUR-06-002 — Equal result through delegation

Run the independent Chapter 06 variant. Determine its own ADD PC q. Verify the table operand, successor q+1, `MMBIN`, the requested `TM_ADD`, entry into the chosen `__add` function, placement into the preceding instruction's destination and one returned integer 30. Contrast with the integer case using relative PCs. Confirm mixed numeric addition can skip fallback through the float branch. Equal final values alone cannot satisfy any path predicate.

## AC-RECOVERY — Durable state

Save a reading location, custom layout, pins, completed and pending work, answer, citations, replay target and two drafts including invalid Lua. Reload and verify text and reading position before any execution. Replay only by explicit action. Repeat with a changed build, changed source, damaged saved record, denied storage and quota exhaustion. Preserve recoverable work, display precise warnings and allow export when persistence fails.

## AC-NOTES — Context and repair

Create a note on a selected range and a bookmark on a lesson stop. Search by subsystem, chapter, symbol, file and text. Edit, navigate away, reload and return to the original contexts. Exercise unique relocation, an ambiguous match and a removed definition. Preserve the original excerpt through manual repair. Verify deletion affects only the chosen item and plain-text content cannot produce active markup.

## AC-IMPORT — Round trip and failures

Export a populated workspace. Confirm the absence of runtime buffers and pointer state. Cancel clearing, then confirm clearing and reload. Import the export after preview and compare every durable field. Repeat with malformed JSON, null collections, an array in place of a response map, unknown versions, invalid ranges, dangling references, duplicate IDs and conflicting drafts. A rejection, preview cancellation or failed storage write leaves existing work recoverable. Clearing must preserve unrelated origin keys.

## AC-SHARE — Privacy and consent

Use distinct identifiable strings in selected code, a note, answer, bookmark and unrelated draft. Inspect the outgoing preview and decoded fragment. Only the selected code, chapter, position and format information may appear. Verify cancel, Unicode round trip, clipboard failure and edits during preview. Open links at step zero and a positive step over a populated local workspace. Compare the saved record before opening, after startup settles and after dismissal. Require no automatic execution, no data replacement and explicit consent for replay. Exercise malformed links and an unreachable target.

## AC-LAYOUT — Reachability

At desktop measure the guided C width, inspect each preset, resize and restore panes. At 730 × 705 reach every lesson control, inspector, dialog and error recovery action with the keyboard. Check page width, local scrolling, focus restoration, selection, non-color indicators and immediate updates. Exercise each §2.4 shortcut and each corresponding control. Repeating a shortcut while entering text must not step the VM. Switching views preserves the same active state.

## AC-VISUAL — Evidence-backed visualization and comparison

For captured-instruction playback, verify each displayed phase is derived from the selected transition, manual navigation does not execute Lua, reduced-motion preference disables autoplay/animation, and reverse restores the actual prior runtime state. For the heap graph, navigate a selected node with pointer and keyboard, follow only identity-backed references, and expose missing/truncated graph data as unavailable.

Pin two compatible runtime snapshots explicitly. Confirm the comparison identifies a first divergence only when ordered captured evidence supports it; test scope mismatch, truncation and missing history and require an unavailable explanation rather than a claim of equality. Select each laboratory explicitly and verify that static explanation is not presented as runtime evidence; where a typed runtime payload is absent, the corresponding result remains unavailable.

For comparative experiments, prepare two distinct program variants and predictions. Run each only after an explicit action and verify each result is bound to that action and derived from its own runtime transitions. Compare completed runs and show observed differences and any supported first divergence. Step-only, interrupted, failed, truncated and otherwise incomplete captures must not be promoted to completed outcomes. Editing or rerunning a variant must invalidate only evidence no longer associated with that exact action.

## AC-OFFLINE — Static operation

Serve only the production output locally with external network access disabled. Start fresh, open a previously unvisited chapter and lazy source/definition assets, compile, step, inspect, replay, edit notes, export and reopen. No action may require a backend or third-party resource. Verify supported offline reopening after initial availability and record its deployment conditions. Missing required browser capabilities must produce an actionable explanation.

## AC-PERFORMANCE — Candidate measurements

Use the production artifacts and the [measurement contract](release.md). Record environment, workload, sample counts and raw measurements sufficient to repeat the decision. Report complete deployment size without applying a size-based pass/fail threshold. Measure initial and steady-state work separately, including render costs during single steps and scrubbing; the §7.3 render gate applies separately to maximum React commit, maximum browser frame and median paint for both workloads. Include 10,000 executed instructions, checkpoint retention, cancellation and both reverse-seek regimes. A missing measurement remains unverified even if a related benchmark passed.
