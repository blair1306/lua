# Desktop and narrow interfaces

## UI-001 — Visual contract

Use §2.1–2.2 colors, palettes, font stacks, tabular numbers, 11.5/16 px code and 12/18 px guide typography, matte fills and 1 px borders. Use instantaneous stepping updates. Exclude shadows, gradients, neon, glass effects and decorative animation. Read, write, allocation, free, selection, breakpoint and execution states need text, icons or shapes in addition to color. Keep keyboard focus visible.

## UI-002 — Guided source

At desktop width dedicate 50–60% of the available workspace width to original C. Place Lua above bytecode on the left and current frame, registers and callers on the right. Keep commentary adjacent to its source. Switch the bottom inspector among Explanation, Memory, Structures, Trace and Console without losing lesson controls or position. Keep the current target and actual execution status distinguishable.

## UI-003 — Full workbench

Provide five resizable panes with toolbar, timeline and status bar as in §2.3. Save and restore Default Debugger, Compiler Focus, Table & RAM Focus, GC Focus and Guided Reading layouts. Switching layout or view preserves the compiled chunk, execution position, breakpoints, source history and selected address. Show run/pause, speed, reset, timeline, pins and sharing controls with accessible names.

## UI-004 — Narrow viewport

At 730 × 705 CSS pixels collapse side panes into keyboard-accessible tabs. Keep navigation, evidence, primary action and recovery controls reachable with no page-level horizontal scrolling. Long lines and wide tables scroll within their own pane. Retain selection, offsets and reading position across tab changes. Apply the same reachability rules to errors, previews and dialogs.

## UI-005 — Keyboard access

Support `F10`/`s` for opcode, `F11`/`m` for captured event, `Shift+F10`/`l` for line, `b` for previous micro-event, `Shift+b` for previous opcode, `g` for collector, Space for run/pause and `[`/`]` for header pins when the workbench owns focus. Keep actions available through buttons if a browser reserves a key. Editable controls and dialogs retain normal text and focus behavior. Keyboard users can select map connections, navigate source, inspect pointers, disclose hints, cite code and return to the originating control. Interactive graphs must provide keyboard-operable selection and movement. Honor `prefers-reduced-motion`: do not autoplay or animate transitions when reduced motion is requested; retain manual, immediate navigation.
