# Coverage and teaching review

## COV-001 — Scope

Enumerate all original Lua 5.5.1 core, API, auxiliary library and standard library C files and headers at the pinned revision. Include `lua.h`, configuration headers, host libraries and libraries omitted from WASM. Only `lua.c`, `onelua.c`, `ltests.c` and `ltests.h` are outside required teaching scope. Reconcile the discovered file list against §6 ownership; an unknown file is a diagnostic.

## COV-002 — Inventory accuracy

Identify functions, types and macros across active and inactive conditional branches. Include internal and inline helpers, multiline declarations and definitions, pointer returns, function-pointer typedefs, tagged and anonymous aggregates, object-like and function-like macros and continued directives. Associate declarations with definitions and distinguish variants. Ignore comments, literals, calls, parameters and ordinary control statements. Retain the enclosing conditional path.

Demonstrate positive cases including `lapi.c:index2value`, `ldo.c:luaD_precall`, `lstring.c:internshrstr`, `lobject.h:TValue` and `lvm.c:op_arith_aux`. Check false positives in prose comments and multiline macro bodies. Reconcile the inventory with an independent reading of definitions per file and the navigation index. A historical symbol count is never the completeness criterion.

## COV-003 — Record identity

Each entry needs source revision, file, kind, name or stable anonymous identity, definition anchor and range, conditional variant, related declarations, primary chapter, passage, evidence mode and review state. Use explicit links for secondary chapters. Distinct definitions of the same spelling require distinct identities. A file-level default cannot establish an individual review.

## COV-004 — Teaching content

For each function identify its role, callers or entry mechanism, preconditions, relevant state, decisive branch, effects and continuation. For a type explain meaningful fields, layout assumptions, lifetime and consumers. For a macro explain arguments, expansion effects, constraints and an actual use. Cite the source range supporting each claim. Include exceptional paths and conditional variants where behavior differs.

## COV-005 — Shared passages

Related helpers may share an explanation when the passage identifies each helper and its contribution to the data or control flow. A broad range containing several symbols without those explanations leaves the uncovered entries pending. For example, distinguish the caller `luaH_newkey`, collision handling in `insertkey` and the growth decision leading to `rehash`.

## COV-006 — Exclusions

Record the individual symbol, precise mechanical purpose, rationale, revision and reviewer decision. Header guards or pure build decoration may qualify after review. A helper's size, platform restriction, inactivity or omission from WASM cannot justify exclusion. Source-only is an evidence mode for included material.

## COV-007 — Review validity

Bind review to source content, resolved definitions, passage text, relevant claims and evidence dependencies. Invalidate affected records when source, a referenced macro, explanatory text, fixture or execution capability changes. A changed line offset requires re-resolution. Updating a digest alone cannot restore a review. Preserve historical provenance separately from the current decision.

## COV-008 — Diagnostics

Report each missing, ambiguous, overlapping ownership, duplicate, orphaned or stale assignment with file, kind, name, expected anchor and candidate ranges. Validate cross-file links, declaration associations, chapter targets, cited definitions and passage existence. One primary owner is required; intentional secondary references remain visible. Fail publication on unresolved mandatory content.

## COV-009 — Accounting

For each file, subsystem and total, partition unique entries into reviewed, pending, unresolved and justified exclusions. Report stale entries explicitly within pending and distinguish them from new work. Count runnable and source-only coverage separately for included entries. Reconcile totals across shared files without counting secondary links twice. Personal reading completion cannot change these counts.

## COV-010 — Review evidence

Record reviewer identity and kind, review date, source revision, precise passage and entries checked, decision, rationale and applicable runtime or source-only evidence. Confirm the cited code supports each causal claim and that a fresh example changes the intended condition. Record discrepancies with the affected IDs. Mechanical extraction, source locks and passage-range containment alone cannot confer reviewed status. Describe the actual review process accurately, including whether an independent review occurred.
