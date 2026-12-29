# Local workspace and recovery

## WKS-001 — Durable reading state

Persist a versioned local record of chapter, investigation, passage, stop, selected source, layout, pins, breakpoints, progress, check responses and citations, notes, bookmarks, experiments and logical replay targets. Include source and build identities for validation. Never persist an operational heap, live pointer or trace buffer as restorable runtime state.

## WKS-002 — First edit

On the first change to a guided fixture, create a distinct experiment with its own identity and compilation generation before applying the edit. Keep the first keystroke, paste, deletion or invalid input. Further edits update that draft. A runnable check example opens its own experiment and cannot silently replace a prior draft.

## WKS-003 — Lesson isolation

Preserve fixture text, reading cursor, verified target, breakpoints, notes and progress separately from experiments. Returning restores reading context immediately. If the original run remains valid show it; otherwise show the saved target with an explicit replay action. Experiment observations cannot complete a lesson. Restart applies only to the active investigation.

## WKS-004 — Draft history

Retain drafts across chapter changes, switching views, opening a check example and reloading. Identify the origin and distinguish the active draft from earlier versions. Resuming or restoring an earlier draft must preserve later unsaved work or require an explicit conflict choice. Invalid and empty code are legitimate drafts.

## WKS-005 — Recovery

Restore text, layout and reading position first. No execution or replay occurs until explicitly requested. Revalidate source and build compatibility before using a target. A mismatch preserves readable work and reports the incompatible target. When no recovery record exists return to the map. A damaged record cannot be silently overwritten by startup defaults.

## WKS-006 — Notes and bookmarks

Attach plain-text notes and bookmarks to a selected source range or lesson stop. Retain chapter, subsystem, file, symbol, revision, anchor and excerpt. Support search by text and context, edit, deletion and navigation back to the exact source or stop. Render note contents literally. Editing a note preserves its anchor unless explicitly reassigned.

## WKS-007 — Anchor repair

Re-resolve against current source using identity and excerpt. A unique compatible relocation can be offered with its new location. Flag missing, ambiguous and changed matches, preserve original content and allow manual repair. Never silently attach a note to another definition at the same line number.

## WKS-008 — Export and import

Export the durable record with an explicit format version, excluding heaps, pointers and trace buffers. Before applying any import validate version, object and collection shapes, IDs, types, ranges, references, source compatibility and nested responses. Reject malformed input, unsupported versions and contradictory identities with a useful diagnostic. Stale but repairable anchors retain their original context.

Preview additions and conflicts before confirmation. Cancellation, validation failure or application failure preserves the prior workspace. A successful round trip restores all durable fields, including answers, citations and earlier drafts, without running code.

## WKS-009 — Storage failure

Handle denied reads, unavailable storage, quota exhaustion and failed writes. Preserve in-memory work, distinguish unsaved state, explain the failure and offer export. Do not announce successful persistence after a failed write. A failed save must leave the last usable persisted record intact.

## WKS-010 — Clear

Explain the scope of **Clear local workspace** and require confirmation. Cancel leaves memory and storage unchanged. Confirm removes the application's durable data and pending writes, clears the corresponding in-memory state and returns to the initial map. Preserve unrelated origin storage. Report partial failure instead of claiming a clean reset.
