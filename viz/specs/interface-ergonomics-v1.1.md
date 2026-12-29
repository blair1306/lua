# Lua Internals Lab v1.1.0 — Professional Interface Ergonomics

- **Status:** Approved implementation baseline
- **Baseline:** v1.0.0
**Scope:** Interaction consistency, investigation-context preservation, navigation, workspace management, accessibility and visual refinement.

## 1. Objectives and constraints

Improve the efficiency, precision and predictability of Lua Internals Lab for professionals investigating the Lua 5.5 virtual machine, compiler, runtime and memory model. Preserve technical accuracy, evidence density, direct access to runtime evidence, the Machine-first workflow, the five narrow-screen workspace tabs, offline support and Lua execution accuracy.

The interface shall minimize redundant interaction and keyboard/pointer switching, keep application state unambiguous, maintain stable layouts during execution, preserve deliberate selections, and use consistent interaction semantics across workspaces.

### Non-goals

- Beginner modes, mandatory onboarding, terminology simplification or curriculum expansion.
- Removing technical evidence or replacing the execution engine.
- Changes to original Lua sources, headers or makefiles.
- Deployment-size optimization.

Product changes are scoped to `viz/` and the approved Pages workflow.

## 2. Workspace and layout

### UI-001 — Machine workspace

Machine remains the default workspace. Retain the desktop regions for Lua source, bytecode, call stack/registers, instruction effects, object memory, execution timeline, and history/inspectors. Refine the existing layout rather than replacing it. Retain the five narrow-screen tabs: Source, Code, State, Effects and Heap.

### UI-002 — Resizing and maximization

Support resizing principal pane boundaries with pointer and keyboard; provide fine keyboard adjustment, double-click restoration where appropriate, and explicit layout reset. Principal panes can be temporarily maximized without hiding execution controls or position. Restoring a pane recovers prior dimensions, selection, scroll and investigation state. Escape restores a maximized pane when no higher-priority interaction consumes it.

### UI-003 — Layout stability and persistence

Stepping, running, breakpoints, value changes, allocation/collection, console output and changing inspection descriptions shall not unexpectedly resize, reorder, expand or collapse panes. Explicit navigation may reveal a destination.

Persist pane dimensions, inspector height, collapsed regions, table columns, physical-register mode, theme, active inspector, execution unit and speed. Validate restored geometry against the viewport. Reset layout without clearing program, notes, watches, breakpoints or history.

## 3. Execution controls

### UI-010 — Unified controls and semantics

Keep controls in a stable, coherent order. Toolbar, keyboard, palette and contextual actions shall invoke the same operations with the same availability rules. The selected unit controls general forward/reverse step: VM instruction, Lua source line, captured runtime event or explicit GC action. Dedicated per-unit commands remain available.

### UI-011 — Explicit execution state

Represent initializing, compiling, ready, running, paused, finished, runtime error, compile error and replaying states. Enable or disable forward/reverse/run/pause/restart according to state, history, pending operations, shared-link confirmation and evidence availability. Running exposes Pause; paused exposes Resume; terminal runtime states allow history navigation and Restart; compile errors do not enable runtime stepping.

### UI-012 — Frequency and position

Distinguish update frequency (Hz), instruction batch size and execution unit. Show batch size where multiple instructions execute per update.

Provide a compact persistent position indicator with applicable runtime status, prototype, source line, PC, opcode, VM step, active thread and runtime-hook position. Distinguish the last executed instruction from the next instruction. Represent unavailable values explicitly.

## 4. Selection and inspection

### UI-020 — Independent execution and inspection

Maintain separate state for live execution, selected instruction, historical transition, inspected frame/thread/register/object/address and runtime event. Evidence selection does not execute, seek or replay unless the user invokes an explicit action.

### UI-021 — Stable inspection identity

Identify instructions by program generation/prototype/PC; frames and registers by thread/activation/index; objects by allocation identity/address; changes by transition/change; events by recorded hook; memory by address and applicable allocation. Address reuse shall never silently transfer inspection to another allocation or activation.

### UI-022 — Persistent selection and invalidation

Preserve deliberate caller-frame, instruction, object, memory-range, historical-evidence and suspended-thread selections while valid. When unavailable, explain why (for example: returned frame, reclaimed object, reused address, evicted history, recompiled program or unavailable thread). Hover never replaces persistent selection.

### UI-023 — Context and return live

When inspection differs from execution, show both positions and label pane evidence as Live, Recorded, Selected, Stale or Unavailable. Historical data must not appear to be current state.

Expose global **Return live**. It restores executing prototype/instruction, active thread/frame and follow behavior, and clears temporary historical overrides. It preserves execution, breakpoints, watches, pinned references, program, layout and history. Local return commands disclose their scope.

### UI-024 — Selection precedence

Keep live cursor, explicit selection, recorded change, hover correlation and reference/alias visually distinguishable when combined.

## 5. Navigation and focus

### UI-030 — Cross-pane reveal

Explicit navigation reveals and scrolls the destination to the target, including collapsed/inactive panes. Support source↔bytecode correlation, branch targets, register operands, object/address references, closures/upvalues, prototypes, change/watch subjects and instruction→C implementation.

### UI-031 — Inspection history

Provide Back/Forward for inspection, independent of execution. Preserve workspace, pane, prototype/PC, frame, register, object, address, source location, historical selection and scroll where applicable. Navigation must never implicitly rewind or advance execution.

### UI-032 — Focus and scrolling

Explicit navigation moves focus to the destination when appropriate; dismissing a temporary UI restores focus to its origin or nearest valid equivalent. Automatic execution never steals focus. Reveal targets with minimal scrolling, preserve manual position when follow is disabled, and restore prior scroll on return where valid.

## 6. Timeline and replay

### UI-040 — Recorded range and navigation

Represent actual recorded, retained and replayable ranges; distinguish current/furthest position, unavailable ranges and significant events. Do not depict arbitrary unexecuted positions as recorded history.

Allow absolute/relative VM-step, runtime-hook and prototype-local-PC navigation. Relative values accept signed offsets. A request past recorded history is clearly identified as forward execution.

### UI-041 — Markers and seeking

Represent the complete range. Aggregate dense markers without dropping distribution, current position, watch/breakpoint events or access to individual aggregated events. Fixed truncation that hides later events is prohibited.

Scrubbing provides immediate feedback, coalesces superseded seeks, preserves the latest target, distinguishes requested from arrived position, supports keyboard use, and reports incomplete/divergent replay. Runtime-event navigation retains event precision.

### UI-042 — Replay status

During replay show requested destination, progress, restoration checkpoint, replay distance and cancellation availability. Completion distinguishes exact arrival, partial arrival, termination and divergence.

## 7. History and inspectors

### UI-050 — Inspector behavior

Retain Changes, Watches, Events, Console and Raw memory. Support inspector resize/collapse/restore/maximize. Preserve per-tab filters, selection, pagination and scroll across tab changes where valid.

### UI-051 — Filtered history and actions

Previous/Next traverse only filtered results and show selected/total count. Changing a filter reconciles selection. Standardize: Select = inspect evidence; Inspect = reveal target; Go to step/event = seek recorded position; Follow latest = resume automatic selection; Return live = restore live context.

### UI-052 — Console and watches

Respect collapsed/visible preference, indicate unread output, preserve manual scroll while reviewing older output and follow output at end. Console presentations stay synchronized.

Expose watch identity, resolution, current value, last matching change, match history, persistence and unavailability reason. Pinning confirms immediately. A watch cannot silently bind to an unrelated activation/allocation.

## 8. Source, bytecode, frames and registers

### UI-060 — Editor and correlation

Provide conventional Tab/Shift+Tab and multiline indentation, undo/redo, search, focus escape, breakpoints and shortcuts that do not interfere with text entry. Keep the existing 150 ms compile debounce. Correlate source and bytecode bidirectionally; hover is transient, selection persists, and branch navigation reveals the exact target.

### UI-061 — Bytecode table

Retain breakpoint, PC, source line, raw word, opcode, operands and semantic annotation. Allow configurable widths/visibility and persistence. Align numeric fields consistently; truncated values remain inspectable and copyable.

Provide actions to copy PC/raw/decoded instruction, inspect fields/register operands/constants, follow branches, toggle breakpoints and view C implementation.

### UI-062 — Breakpoints

Unify source and instruction breakpoint management: enabled state, type, location, prototype, PC and resolution. Support enable/disable, removal, remove-all, navigation and recompilation reconciliation. Instruction breakpoints must not silently bind to unrelated instructions after recompilation.

### UI-063 — Frames and registers

Distinguish executing/selected frame, activation, Lua/C frames, suspended threads and unavailable data. Preserve selected caller activation while valid.

Registers expose stable IDs, local names, type/value, optional physical slot/address, operand/read/write evidence, aliases and watches. Headers remain visible while scrolling; values/addresses copy. Changes distinguish read, write, read+write, unchanged, unavailable, selection and object reference, attributed to correct activation/position. Physical mode retains Lua stack slots/tags/metadata without losing selection.

## 9. Object and memory inspection

### UI-070 — Object navigation and identity

Navigate referenced objects without losing origin. Show type, address, allocation identity and lifecycle. Distinguish live, unreachable, reclaimed, reused-address and historical observations; historical data keeps original allocation identity.

### UI-071 — Address and raw memory

Allow hex/decimal address, relative offset, copy, previous/next target, containing-allocation return, and structured/raw navigation. Validate against available memory.

Hex viewer supports byte navigation, rows, Page Up/Down, Home/End, direct address, byte-range selection/copy, address copy, field boundaries, changed bytes and address/ASCII correlation. Preserve virtualization.

### UI-072 — Structured memory

Retain technical access to tables, strings, closures, upvalues, prototypes, threads, userdata, GC metadata and raw memory. Structured/raw transitions preserve object and address.

## 10. Commands, shortcuts and context menus

### UI-080 — Shared command registry

Toolbar, shortcuts, context menus and palette use one registry. Commands define stable ID, label, category, availability, behavior, binding and applicable workspace/context.

Palette categories include execution, navigation, inspection, breakpoints, watches, workspace, reference, preferences and data. Show relevant shortcuts; hide or explain unavailable commands.

### UI-081 — Keyboard operation

Defaults: Ctrl/Cmd+K palette; F10 and S forward selected unit; Shift+S reverse selected unit; F11 forward event; L line step; M event step; B reverse event; Shift+B reverse instruction; G explicit GC; Space run/pause outside editable controls; Ctrl/Cmd+Enter run/pause from editor; Shift+F10 context menu; Escape dismiss current temporary UI. Keep dedicated instruction/reverse commands accessible. Document shortcut changes.

Global bindings respect editors, fields, native selection, dialogs, menus, drag operations and OS/browser-reserved keys. One event invokes at most one command. Large virtualized tables/timelines use managed focus rather than excessive tab stops.

### UI-082 — Context menus

Support pointer, keyboard and touch invocation, arrow navigation, Enter, Escape, viewport placement and focus restoration. Keyboard invocation anchors to the invoking element.

## 11. Workspace transitions and data

### UI-090 — Navigation and investigation preservation

Retain Machine, Explore and Learn top-level destinations, with active destination/tool identifiable. Preserve program, execution, prototype/instruction, frame/object/register/address, inspector, scroll and pane configuration across Machine/Explore/Reference. Restore prior context unless user explicitly chooses otherwise.

Machine investigation tools share the active investigation program. Guided examples/experiments retain separate contexts. Preserve drafts and identify active program; no navigation silently discards edits or replaces a program.

### UI-091 — C reference

Support Back/Forward, definition jump/preview, symbol/file search, pinned files, saved scroll, explicit execution following, and return to originating instruction/object. Manual browsing remains stable when following is off.

### UI-092 — Workspace data

Make export/import/share/clear globally accessible. Destructive operations require confirmation; import retains preview/validation; shared links require confirmation before execution or local-content replacement.

## 12. Visual and responsive system

### UI-100 — Visual consistency

Use consistent typography: toolbar 13px, pane headers 12px, editor 14px, bytecode/registers/structured data 12px, secondary metadata 11px and compact annotation 10px. Use monospace for source, instructions, addresses, register IDs, numbers and runtime IDs; numeric widths are stable.

Use shared spacing 2/4/6/8/12/16px. Equivalent controls align and size consistently. Avoid redundant pane titles and descriptions.

Semantic families: live amber; explicit selection blue; read cyan; write green; alias violet; reclaimed memory red; breakpoint red plus distinct marker; unavailable neutral; warnings amber plus icon; errors red plus icon. Never rely on color alone.

Dark/light themes apply across all workspaces, editors, tables, diagrams, memory, menus, dialogs, tooltips, scrollbars and focus. Workspace changes retain theme. Avoid execution-time layout animation, localize updates, reserve numeric space, honor reduced motion.

Preserve technical information density. Use consolidated headers, shared controls, compact metadata, configurable columns and temporary maximization rather than removing evidence.

### UI-101 — Responsive modes

Support wide (indicatively ≥1200px), compact (821–1199px), and narrow (≤820px) layouts based on available space and usable minimums. Keep five narrow tabs and preserve tab state/scroll. Execution does not switch tabs automatically.

Retain compact bottom execution bar (~55px excluding safe areas) with reverse, selected-unit step, run/pause and Options; primary touch targets ≥44×44 CSS px; show active unit; restart/unit/speed in Options; no horizontal scroll of primary controls.

Inactive tabs may show restrained, non-layout-shifting indicators for register/object changes, new evidence, unread console or runtime errors. Frequently used touch actions are practical to activate; secondary target ≥24×24px or equivalent spacing. Mobile cross-tab return restores prior tab, target, scroll, inspector and execution. Start mobile history collapsed unless a persisted preference overrides.

## 13. Accessibility

### UI-110 — Keyboard, focus and names

All principal debugger operations work without a pointer. Every control has visible focus in both themes, distinct from selection/execution. Accessible names are descriptive and include visible labels; icon-only controls have equivalent descriptions/tooltips.

### UI-111 — Contrast and announcements

Target WCAG 2.2 AA: text 4.5:1 (large 3:1), essential components/graphics 3:1. Announce breakpoint arrival, runtime errors, completion, replay completion, invalidated inspection and explicit navigation; do not announce every continuous-execution update.

## 14. Performance and compatibility

### UI-120 — Performance gates

Retain median React commit, browser frame and paint ≤16.67 ms; maximum commit and browser frame <33.33 ms. Measure single-step and timeline scrub independently; record samples, frame counts, medians, maxima and threshold exceedances. Worker compile-to-disassembly remains <15 ms after debounce.

### UI-121 — Data and runtime

Retain virtualization/bounded rendering for bytecode, raw memory, allocation ledgers, history, events and large structured inspections. Do not rebuild unchanged evidence per step or create unbounded DOM.

Preserve Lua 5.5.1 semantics, instrumentation, replay determinism, checkpoints, interruption, native/WASM equivalence, fixtures, offline operation and static hosting. Read v1.0.0 workspace data; deterministic defaults and migrations preserve compatible drafts, notes, completion, breakpoints, watches and replay targets.

## 15. Acceptance scenarios

- **AC-UI-001 Repeated execution:** 100 instruction steps; stable geometry/controls, correct evidence, no focus steal or pane expansion.
- **AC-UI-002 Caller inspection:** selected caller persists through stepping until activation invalidation or Return live.
- **AC-UI-003 Cross-pane path:** instruction → register → table → hash node → string → raw memory → C implementation; Back restores each context and execution stays unchanged.
- **AC-UI-004 Historical inspection:** earlier transition while paused later; positions remain distinct, inspect does not seek, explicit replay works, Return live restores current context.
- **AC-UI-005 Filtered history:** filters for register/type/object; Previous/Next traverse only matches and counts are correct.
- **AC-UI-006 Long timeline:** ≥10,000 instructions; full marker range, numeric/relative navigation, checkpoint replay, event seek, out-of-range behavior and no excessive tab sequence.
- **AC-UI-007 Workspace transitions:** Machine/Explore/Reference preserve program, execution, selection, scroll and preferences.
- **AC-UI-008 Keyboard-only investigation:** edit, breakpoint, run, step/reverse, inspect registers/object/raw memory/C implementation, return live and restart; focus and semantics consistent.
- **AC-UI-009 Layout restoration:** resize, columns, collapse and maximize; reload restores; smaller viewport remains usable.
- **AC-UI-010 Mobile investigation:** edit/compile, choose unit, bytecode, registers, table, memory, history, reverse and return tab; controls/context persist.
- **AC-UI-011 Theme consistency:** representative workflows in both themes; semantics, focus and readability consistent.
- **AC-UI-012 Regression:** all existing functional, native, WASM, curriculum, browser, performance and release qualification tests pass; preserve evidence requirements.

## 16. Qualification and completion

Qualify at 360×800, 390×844, 430×932, 730×705, 820×1180, 1024×768, 1280×720, 1366×768, 1440×900, 1920×1080 and 2560×1440. Test both themes, pointer/keyboard/touch, 100/125/150% zoom, large datasets, continuous/reverse execution, offline, restoration and v1.0.0 upgrade. ARM SBC remains primary performance environment.

Release is complete when mandatory requirements and acceptance scenarios pass; technical capabilities and independent execution/inspection remain; context survives ordinary navigation; input semantics agree; desktop/mobile remain usable; performance and compatibility gates pass; original Lua sources/headers/makefiles are unchanged; and the product owner approves the candidate.
