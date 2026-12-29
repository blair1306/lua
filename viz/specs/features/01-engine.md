# Engine and sandbox

## ENG-001 — Compilation without execution

Given valid editor text, compile it with the target Lua parser. Return the complete main and nested `Proto` tree, source metadata and post-compile state before the first instruction executes. Load and execution are separate actions for restored or shared text. Invalid input reports the compiler's diagnostic and Lua source location. Never run the previous valid chunk under a newer text label.

Inventory actual capabilities from the linked sources, library registration and active build flags. Confirm base, math, string, table, UTF-8 and coroutine operations with representative calls. Keep host filesystem, OS and native module loading unavailable. Include source-only libraries in reading coverage. Distinguish the editor's text loader from other Lua loading paths.

## ENG-002 — Semantic fidelity

Compare typed results and result count with original Lua for integer/float arithmetic, nil-containing multiple returns, nested calls, tail calls, captured variables, protected errors, coroutine yield/resume and closing variables. Preserve integer precision, binary strings, tag variants and error status across the bridge. Compare run-dependent identities by role. Test both caught errors and an uncaught error followed by a successful fresh run.

Distinguish ready, compiled, running, paused, yielded, completed, compile failure and runtime failure. Pausing the debugger must preserve the program's own yield values and requested continuation. Completion reports the actual result interval after frame completion.

## ENG-003 — Console

Capture sandboxed `print` and warning output in emission order with channel, text and position. Preserve multiple arguments, line boundaries and warning continuations. Replay shows precisely the prefix at the selected position. A repeated seek cannot duplicate lines. Expose truncation; distinguish program output from debugger diagnostics. Reset clears only that run's console.

## ENG-004 — Interruption

Process continuous execution, search and replay in bounded worker slices of at most 2,000 micro-steps per tick. Yield control between slices. During an unbounded loop, the reader can pause, inspect, seek, edit and start a replacement program. If a runtime failure prevents continued inspection, report which state was retained and offer a clean restart. No abandoned work may complete the replacement request.
