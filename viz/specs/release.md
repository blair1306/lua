# First-release qualification

Scope: the full Lua 5.5.1 curriculum and production workbench. Foundation milestones 1–6 in [the product specification](../SPEC.md) are internal checkpoints; `VIS-M6` through `VIS-M12` are visualization milestones with acceptance criteria. This document defines a decision procedure and carries no release result.

## Measurement contract

Record candidate and upstream revisions, build flags, dependency lock identity, toolchain, browser and OS versions, hardware, viewport, fixture, warm-up policy, sample count, raw units, distribution and maximum. Identify cold starts, interruptions and incomplete samples separately. Use identical declared conditions for comparisons. Report build, worker, replay and rendering costs separately.

## PERF-001 — Deployment size

Report the complete static deployment size; this metric has **no release threshold**. Enumerate every deployed file and sum its compressed bytes, including JS, CSS, HTML, WASM, worker, source, symbol, curriculum and other shipped assets. Count already gzip-compressed files at their shipped size once per deployed copy. Report exact bytes, compression settings and divisor; use the existing release accounting convention of 1,024 bytes per KB. Compare before rounding. Size changes remain visible for review but do not independently block release.

### Approved specification decision — DS-001

On 2026-12-26, the product owner approved replacing the former “under 600 KB gzipped” requirement with reporting-only PERF-001. The reason is to retain visibility into deployment growth without making an arbitrary fixed size limit override the product's learning, correctness, offline and rendering requirements. The affected evidence is PERF-001 and REL-010; future candidates must still report exact deployment size. This decision changes the specification only and does not itself change automated tooling.

## PERF-002 — Compilation

Worker compile-to-disassembly latency must be **under 15 ms** after debounce. Measure from accepting the current compile request through availability of complete disassembly data, including nested prototypes, before transmission. Report worker initialization, debounce and UI rendering separately. Record the fixture and trace settings; execution of the resulting chunk is outside this interval.

## PERF-003 — Editor delay

The live editor schedules compilation **150 ms** after the latest change. Verify timer reset during a burst and absence of intermediate accepted generations. Distinguish the configured delay from scheduling jitter and compiler latency.

## PERF-004 — Rendering

Single-step and timeline scrub rendering must each take **under 4 ms per frame**. Measure production browser render work for frames updating the visible workbench, including component updates, virtualized rows, canvas drawing, style, layout and paint. Identify frame boundaries and trace method. Report both actions separately with visible panes, frame counts, worst frame and over-budget frames. Worker time per instruction and display refresh interval cannot stand in for this measurement.

## PERF-005 — Worker slices

Bound execution to **at most 2,000 micro-steps per tick**. Record the largest slice and demonstrate interruption of continuous execution and replay. Verify with actual event counts, including repeated hooks within one instruction.

## PERF-006 — Checkpoint cadence

Keep the post-compile baseline and capture every **64 VM steps**. Verify boundary positions, action cursors and cumulative hook counts across eviction. Report skipped or failed captures and memory pressure explicitly.

## PERF-007 — Sustained execution

Measure a run of **10,000 executed VM instructions**. Record exact count, elapsed time, time per instruction, action and hook counts, workload and whether checkpoints and trace capture are enabled. Separate compilation and browser rendering from this run.

## PERF-008 — Reverse seeks

Measure several targets within and outside the retained checkpoint window. Record starting position, requested position, actual restoration point, replay distance, elapsed time and equivalence result. Report each population separately with median and range. Both populations require actual samples. Product §7.3 specifies no numeric reverse-seek latency limit. Disclose any additional script thresholds separately; changing one cannot revise the product specification.

## PERF-009 — Retained memory

Record baseline bytes, checkpoint count, retained and peak checkpoint bytes, memory per checkpoint, active WASM memory, retention bound, evictions and fallback behavior. State which allocations overlap to avoid double counting. Product §7.3 supplies no fixed byte ceiling for checkpoints; bounded retention and correct recovery remain mandatory.

## Release decision

Review the evidence for each gate below against one candidate. A later change requires renewed evidence for each affected gate. The release decision records any gaps by requirement ID.

## REL-001 — Evidence completeness

For each registered ID retain candidate identity, applicable method and scenario, inputs, expected behavior, observed behavior, date, evidence location and verification decision. Link shared evidence to every claim it actually supports. Evaluate the remaining gates before this final decision. Reject a candidate with failed, blocked, stale, omitted or unverified mandatory criteria. An unapproved substitution or budget change cannot satisfy a requirement.

## REL-002 — Curriculum

Require all fourteen opening questions, investigations, assigned passages, invariant summaries and independent checks. Verify that every fresh case changes a relevant condition and its worked answer is supported by original C. A fixture that merely terminates cannot complete a chapter.

## REL-003 — Coverage

Require a reconciled revision-specific inventory with zero unassigned entries, unresolved anchors, pending or stale reviews, unreviewed passages and unjustified exclusions. Include original-source review decisions and diagnostics. Separate editorial coverage from reader progress.

## REL-004 — Opcodes

Require a complete 85-entry comparison of definition, mode, disassembly, actual handler and effects. Resolve discrepancies in conditional writes, open ranges, internally fetched words and operands that do not denote registers. Keep source citations and observed representative boundaries.

## REL-005 — Execution

Every runnable fixture, including independent checks, must exercise its intended path on the genuine WASM build. Confirm output, result interval, event order and applicable thread/frame/prototype identities and state changes. Require positive and negative controls for the Chapter 06 reference lesson.

## REL-006 — Source-only paths

For each source-only designation verify the actual missing capability, explanation of the branch, disabled execution and absence of stale observations. Re-evaluate when build flags, registration or platform capabilities change.

## REL-007 — Browser journeys

Record a result per chapter and viewport for desktop and 730 × 705. Run Playwright against production using installed Chrome, one worker, zero retries and ordinary interactions. Include keyboard navigation, map round trips, macro expansion, memory inspection, hints, citations and returning to source. Keep failures and interrupted runs visible; a suspended run has no passing result.

## REL-008 — Replay integrity

Require matching direct and replayed observations across baseline, retained and evicted checkpoints. Include interruption, stale replies, ring rollover, repeated occurrences, explicit GC actions, invalid comparisons, unavailable evidence and program errors.

## REL-009 — Local and offline behavior

Require isolated experiments, invalid drafts, explicit recovery and replay, unavailable storage, versioned round trips, conflict preview, confirmed clear, anchor repair, private sharing and offline operation. Preserve the existing workspace on failed import or direct-link preview.

## REL-010 — Budgets

Require evidence for PERF-001 through PERF-009. Apply strict thresholds where specified. Publish the measurements for reporting-only metrics with their conditions and any separate engineering limits. Record failures even when a different aggregate passes.

## REL-011 — Clean qualification

From a clean checkout with a fresh dependency install rebuild all generated material and the static site. Require type checking of product and test sources, unit and component checks, native original and overlay checks, WASM and browser suites, dependency audit, benchmarks and release verification. Record actual command outcomes, tool versions and artifact inventory. A copied directory sharing dependencies or lacking version-control metadata cannot establish this gate.

## REL-012 — Upstream cleanliness

Require `git diff --exit-code -- ':!viz' ':!.github/workflows/lua-internals-lab-pages.yml'` from the repository root, plus verification of staged changes and unexpected new files outside `viz/` and the approved Pages workflow before and after qualification. Root Lua sources, headers and build inputs must match the target revision. Missing Git metadata leaves this gate unverified. Report the final decision with all unresolved items; publication, tagging and signing are separate actions.

### Approved specification decision — DS-002

On 2026-12-28, the product owner approved adding `.github/workflows/lua-internals-lab-pages.yml` outside `viz/` solely to build and deploy the static lab to GitHub Pages. This exception does not authorize changes to any Lua source, header, makefile, or other file outside `viz/`; all such paths remain subject to REL-012. The workflow deploys only from an explicitly versioned `lab-v*` tag and runs the release qualification gate before deployment. This decision does not approve a release or create a tag.

### Approved specification decision — DS-003

On 2026-12-28, the product owner approved a separate, visibly marked GitHub Pages preview using `lab-preview-*` tags so the owner can review the product before v1.0.0 qualification. Preview deployment requires WASM, unit, native and functional browser checks plus the `/lua/` asset verifier. The compile-latency browser test runs as a non-blocking diagnostic for preview only; its outcome and measurements remain visible and do not satisfy PERF-002. Preview is not a release, does not change any performance threshold, and does not authorize a `lab-v*` deployment.
