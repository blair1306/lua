# Lua Internals Lab — Release notes

## 2.0.0

- **v1.7 · Find the tools:** direct Machine shortcuts for GC, Compiler, Coroutines, Memory, Libraries, Challenges and the guided journey. Light theme is now the default; saved theme preferences still win. Compiler traces are available in Machine mode, and the theme-switch button names the action it performs.
- **v1.8 · Inspect memory:** filter captured allocations, select an address, and browse only object references returned by inspection. Raw bytes are not interpreted as pointers.
- **v1.9 · Read the standard library:** searchable examples for eight Lua functions link to their definitions in the bundled original C source, when indexed.
- **v2.0 · Follow the journey:** six guided stops take one program from Lua source through compiled bytecode, observed execution, memory, collector state and C source. Stops are gated on supplied evidence; progress stays in this browser tab.
- Prediction challenges now wait for a newly captured instruction after loading the matching example before showing a verdict. The new views have mobile and light/dark contrast checks.

See the [qualification record](RELEASE.md). This is a hobby project, not a formal accessibility certification.

## 1.6.0

- The Machine workspace adds prediction challenges: load a small example, choose what you predict the VM will do, step, and compare your answer against the captured register, value or GC evidence.
- Challenges track your score across the session and explain mismatches from observed data. A source-mismatch notice tells you when the latest transition predates the loaded example.
- Dark-theme contrast of the welcome screen Step button was fixed; prediction challenges are contrast-checked in both themes.

See the [qualification record](RELEASE.md).

## 1.5.0

- The Coroutines lab now opens with a call-stack and coroutine flow: captured thread lanes with the active thread highlighted, its call frames and registers, and read/write highlights from the current transition.
- Click a thread lane or register to inspect it, and step visual focus between captured lanes and frames. Reduced-motion preference keeps manual focus stepping without automatic motion.
- The coroutine flow is contrast-checked in both themes.

See the [qualification record](RELEASE.md).

## 1.4.0

- The Compiler lab now opens with an interactive pipeline: captured llex.c tokens, parser expression states (expdesc), prototype constants, upvalues and locals, and the decoded bytecode instruction.
- Click a token, expression snapshot or prototype instruction to inspect it, and step the pipeline stages with play/pause. Reduced-motion preference keeps manual navigation without automatic motion.
- The compiler flow is contrast-checked in both themes.

See the [qualification record](RELEASE.md).

## 1.3.0

- The Garbage collection lab now opens with an interactive GC flow: the live collector state strip, white/gray/black object counts from the captured GC lists, and the recent captured collector events.
- Click a tri-color card to filter objects, click an address to inspect it, and step the captured collector events at your own pace. Reduced-motion preference disables automatic motion.
- The GC flow is contrast-checked in both themes.

See the [qualification record](RELEASE.md).

## 1.2.0

- Captured instruction playback now shows an animated execution flow: Read, Execute and Write stages with real operand and effect values from the selected transition.
- Click any flow stage to jump to that phase, or play/pause the animation at the selected speed. Reduced-motion preference keeps manual phase navigation without automatic motion.
- The flow is contrast-checked in both themes, and the production browser suite has no skipped tests.

See the [qualification record](RELEASE.md).

## 1.1.2

- Dark-mode Explore views (Compiler, Memory, GC, Reference) use theme variables for their panels, traces, heap, RAM and GC surfaces. Light-theme greys in these views were darkened to meet 4.5:1 text contrast.
- The Explore contrast audit now runs in both themes and is no longer skipped.

This is a hobby project maintained in spare time and shared as-is. Do not worry too much about formal sign-off or full conformance; the checks above are scripted and practical, not a formal audit.

See the [qualification record](RELEASE.md).

## 1.1.1

- Narrow Machine tabs show non-layout-shifting indicators for register/frame changes, object changes, compile errors and runtime errors. The state is exposed as the tab description.
- The Learn map, lesson, notes and sharing surfaces follow the theme, with improved light-theme text contrast.
- Touch targets, status announcements, event-range evidence and scripted contrast checks are covered by browser tests.
- Dark-mode Explore views (Compiler, Memory, GC, Reference) remain deferred by owner decision.

See the [qualification record](RELEASE.md).

## 1.1.0

- Step and reverse using the selected VM instruction, Lua line, runtime event, or GC unit. Use the timeline to enter absolute positions or signed offsets and monitor or cancel replay.
- Browse recorded evidence without moving execution. Use inspection Back/Forward to revisit a selection or **Return live** to follow execution again.
- Resize and temporarily maximize Machine panes, configure bytecode columns, manage source and instruction breakpoints, and navigate or copy raw memory ranges.
- Use **F10** or **S** to step and **Shift+F10** to open the context menu. The Lua editor adds search, undo/redo, and multiline indentation.

See the [ergonomics specification](specs/interface-ergonomics-v1.1.md) and the [qualification record](RELEASE.md).

## 1.0.0 release candidate

Proposed first stable release of the browser-based Lua 5.5.1 source-reading and execution workbench. This candidate is not yet published.

### Highlights

- Open an editable Lua program beside its compiled bytecode, then step through real VM instructions, registers, frames, objects, and observed changes.
- Inspect historical evidence without silently moving live execution; reverse execution and compare source, bytecode, and runtime state.
- Explore the original C implementation and a 14-chapter guided curriculum with runnable investigations.
- Save work locally, export/import workspaces, and preview shared programs before explicitly compiling them.
- Reopen the installed application offline after its first successful online visit in a secure context.
- Use resizable desktop Machine panes or a phone layout with a compact bottom execution bar, short pane tabs, and collapsible history.

### Scope and limitations

- The sandbox opens the base, math, string, table, UTF-8, and coroutine libraries. Host I/O, operating-system access, dynamic loading, and the debug library are not available.
- Some source-only paths are explained rather than executed because the browser runtime intentionally omits those capabilities.
- Offline use requires HTTPS or localhost and a prior online visit that completes service-worker installation.
- Runtime history and transition payloads are bounded; older or unavailable evidence is reported as such rather than reconstructed.
- VM event stops are instrumented events, not arbitrary C-statement stepping.

### Qualification

Final qualification for this v1.0.0 candidate is in progress; the previous release-check baseline is not the final result. See [RELEASE.md](RELEASE.md) for current evidence, remaining gates, and the release decision.
