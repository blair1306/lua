# Lua Internals Lab

Lua Internals Lab is a browser workbench for developers who want to see how Lua 5.5.1 works under the hood. It runs this repository’s Lua sources in WebAssembly using an instrumented build overlay. The original C sources stay intact.

**[Open Lua Internals Lab](https://blair1306.github.io/lua/)** / [Release notes](CHANGELOG.md) / [Qualification record](RELEASE.md)

1. Open **Machine → Start here** for a six-stop journey from Lua source to garbage collection. Load the example explicitly, step the VM, and mark stops complete when evidence is available.
2. Use **GC**, **Compiler**, **Coroutines**, **Memory**, **Libraries**, and **Challenges** for direct access to the interactive tools. The starter program demonstrates why changing `b.x` changes what `a.x` reads.
3. Open **Explore** for the full workbench or **Learn** for the Map of Lua and all 14 guided chapters. Chapter 06 traces an addition through the VM.

On phones, switch to the **Effects** pane for the learning tools. Step is in the bottom bar, execution settings are under **Options**, and sharing and appearance are under **More**. Open **Show history and inspectors** whenever you need Changes, Watches, Events, Console, or Raw memory. Light mode is the default; the appearance switch preserves your choice.

## Requirements

- Node.js 20.19+ and npm
- `make`, a C compiler, and Emscripten (`brew install emscripten` on macOS)

## Run

```sh
cd viz
npm ci
npm run dev
```

`npm run dev` prepares the clean source overlay, builds `public/wasm/luaviz.{js,wasm}`, then starts Vite. Production output is built with `npm run build`.

Third-party attribution and applicable license texts for software
redistributed in the browser deployment are available at
[`/THIRD-PARTY-NOTICES.txt`](public/THIRD-PARTY-NOTICES.txt). Vite copies
this file from `public/` to the deployment root. The notices distinguish
browser-shipped software from build/test tooling and identify unresolved
Emscripten toolchain evidence.

The Lua runtime is sandboxed: it opens the base, math, string, table, UTF-8, and coroutine libraries. OS, I/O, and dynamic loading libraries are not opened.

## Tests and release checks

See [release notes](CHANGELOG.md) and the [release qualification record](RELEASE.md) for shipped scope, limitations, test evidence, and measurements.

```sh
npm test                    # unit tests, coverage inventory, native overlay smoke test
npm run test:wasm           # build WASM and run bridge, chapter and independent-check examples
npm run benchmark           # 10,000-step and reverse-replay benchmark
npm run benchmark:render    # single-step and timeline-scrub render budget (60 FPS median target, 30 FPS maximum)
npm run test:browser        # build and run Playwright acceptance journeys in installed Chrome
npm run verify:release      # coverage, benchmark, source cleanliness and deployment inventory
npm run release:check       # complete verification pipeline
make -C native test-native  # bridge against unmodified root sources
```

## Guided source workflow

- The first visit opens the **Machine** on an editable Lua example, real disassembly and step controls without executing the program. **Learn** opens the Map of Lua, a layered architecture view of the five subsystems, source ownership, selectable connections, keyboard-accessible text equivalents, example route and chapter paths.
- Any chapter can be opened as a guided lesson. Reading stops move only the C source cursor; execution stops require verified worker evidence before advancing. Chapter 06 is the complete addition reference walkthrough.
- All 14 chapters include multiple reviewed C passages with specific questions and explanations, plus an independent reading check with a fresh example, hidden hints and a worked answer. All 13 runnable independent examples are compiled and executed by `tests/check-examples.mjs`; the package-loading example is explicitly source-only. Predictions are preserved beside verified observations. Notes can be added, searched, edited, repaired, flagged when their source excerpt drifts, and deleted; bookmarks navigate back to source, and coverage inventory status (reviewed, pending, unresolved, excluded, runnable, source-only) is shown on the map.
- Commentary expands inline below the exact C source line while preserving original text, numbering and copy behavior.
- Edits made during a lesson fork a separate experiment and preserve the lesson fixture, stop and evidence; drafts are stored per chapter, survive chapter changes, and earlier drafts can be restored. Workspaces persist locally with versioned, validated data including layouts, pins, breakpoints, predictions and annotations; imports are validated and previewed for conflicts before applying and preserve existing work on cancel/failure. Share links preview the exact code first and exclude notes, answers, bookmarks and unrelated drafts.
- A direct share link opens in preview mode without running the code or overwriting the saved workspace. **Compile and run shared code** is an explicit action; **Keep my local workspace** restores the local reading state.
- `scripts/build-coverage.mjs` inventories every in-scope Lua 5.5.1 function, type and macro across 59 files (including `lua.h`). Every non-excluded symbol is assigned to a reviewed passage in `src/curriculum/reviews.mjs`, keyed to a source hash in `src/curriculum/review-locks.json`. Mechanical exclusions (include guards and build decoration macros) carry explicit reasons. A source edit makes affected reviews stale until `npm run review:locks` is deliberately run after re-review; the release gate requires zero pending or stale entries.

`scripts/prepare-overlay.mjs` copies root C/H inputs into `native/build/src/` and injects trace points only into those copies. `native/build/` and `public/wasm/` are generated and ignored. `scripts/bundle-c-sources.mjs` builds opcode metadata and the gzip-compressed `public/generated/cSources.json.gz`; the browser rebuilds the definition index from those bundled originals with the same lexical rules as `scripts/c-inventory.mjs`, so no duplicate symbol payload is shipped. The deployed coverage file is a small summary; the full per-symbol ledger remains in `src/generated` for verification. The excluded standalone drivers and test harness are not part of the curriculum or browser source bundle. A build-time service worker caches the production files for offline reopening after one online visit.

## Current interaction model

- Edit Lua in a CodeMirror 6 editor with Lua 5.5 lexical highlighting (`global`, `<const>`, `<close>` attributes), line numbers, clickable breakpoint gutter, active execution/target line and error line shading, hover line reporting and 150 ms debounced compilation. Tab indents and `Cmd/Ctrl+Enter` starts execution. Invalid edits show an inline compile diagnostic while the last valid disassembly and breakpoint set stay retained and marked stale.
- Step, run, reverse-replay, scrub VM instruction counts, or ask Lua's C API to perform one incremental GC step. Backward stepping restores the nearest saved WASM memory checkpoint (every 64 VM steps, bounded ring, with the post-compile base as fallback) and replays the remaining distance instead of recompiling the chunk.
- Reverse line stepping replays to the previous source-line boundary; GC stepping logs explicit collector actions and `◀ GC step` restores the position before the latest action through checkpoint replay. Replaying across checkpoints reconstructs interleaved VM steps and collector actions.
- The full-workbench disassembly grid is virtualized in a 23 px-row window (with visible-row jump arcs), so large functions mount only viewport rows plus overscan. Its grid provides the seven required columns (`BP | PC | Line | Raw Hex | Opcode | Operands | Semantic Annotation`). Pane A has separate **Editor** and **Compiler** tabs; the Compiler tab exposes the captured token strip, `expdesc`/`FuncState` snapshots, patch lists and BlockCnt chain. The unified stack snapshot carries slots through `max(L->top, ci->top)` with metadata for `L->stack_last + EXTRA_STACK`, and the stack bar exposes a reserve-stack toggle for the full capacity.
- `print()` and `warn()` output is captured with VM step metadata and shown in a collapsible Lua Output panel under the editor, along with compile errors.
- Trace events and console lines are delivered incrementally to the UI (from the last seen hook/sequence) instead of resending the full history on every VM step.
- The disassembly, constants, local-variable lifetimes, upvalue descriptors, and nested prototype metadata come from Lua's internal `Proto` objects; jump and loop instructions show their computed target PC, constant/upvalue/closure operands are annotated from the `Proto`, and the 32-bit ribbon is grouped by exact Lua 5.5 `OpMode` field ranges. VM events and `CallInfo` frames identify their active `Proto` and saved PC, so stepping follows nested functions, breakpoints are keyed by `(Proto, PC)`, and stack registers show active local names.
- C traces are stored in a circular ring with monotonic hook IDs; `viz_get_trace_since` exposes the retained window (`total`, `earliest`, paged entries, and continuation cursor) so long runs keep recording past 4,096 hooks without overflowing the JSON buffer.
- VM checkpoints are recorded with cumulative runtime C-hook counts. C micro-replay restores the nearest earlier VM-boundary checkpoint and replays the remaining hook delta; the WASM regression test compares the resulting VM snapshot and logical stopping hook against replay from the compile boundary.
- The C source selector covers all 59 in-scope C/header files. Symbol search, text search within the current file, and double-clicking an identifier use the definition index rebuilt from the bundled originals to jump to definitions. Macro previews show the call-site argument bindings and expand one nested macro call at a time, guard cycles, and flag stringification/token-pasting as explanatory. Back restores prior location, expanded commentary and scroll position. The timeline range keeps the maximum step reached so scrubbing backward doesn't shrink the timeline.
- The stack and allocator map show live internal Lua state; selecting an allocation reads WASM memory and uses compiler-reported offsets for `TValue`, `TString`, `Table`, `Node`, `Proto`, closures, `UpVal`, `CallInfo`, `lua_State`, and `global_State`. Hovering a decoded struct field previews its exact byte range, pointer navigation keeps a back history, and the coroutine tab can open any live thread's stack snapshot.
- Table inspection decodes Lua 5.5's reversed array values and split tag bytes, every paginated array slot and hash node, key/value tags, computed main positions, and relative collision links. For real hash arrays with `lsizenode >= 3`, it decodes the `Limbox` header immediately before `Node[]` and `getlastfree(t)` (`lastfree` address and node-relative cursor index); smaller/dummy tables explicitly report no Limbox. Pointer-valued table/string entries navigate to their live object.
- Table diagnostics show metamethod negative-cache bits, dummy-node state, Brent displacement hooks, and captured old/new array/hash sizing for rehashes.
- String inspection reports the selected short/long string, short-string intern bucket and paginated collision chain, plus all 106 entries in Lua's API string cache.
- Stack snapshots expose slots from `L->stack[0]` through `max(L->top, ci->top)`, expandable to `L->stack_last + EXTRA_STACK`, plus live open `UpVal` links, real `CallInfo` frame boundaries/register windows, and Lua 5.5 to-be-closed stack deltas; stack rows link to the corresponding `UpVal` or `StackValue`. A lapi.c `index2value()` resolver evaluates positive, negative, registry, and closure-upvalue indices against the active frame, and the coroutine tab enumerates live `lua_State` threads.
- The `ldebug.c` symbolic panel runs the overlay's real `findsetreg` / `getobjname` logic and lists each instruction's inferred register name, kind, and last setter.
- Compile diagnostics show a token strip and captured `expdesc` / `FuncState` snapshots, including register watermarks, active locals/constants, nested function depth, block addresses, payload fields, and pending true/false jump lists.
- At each C hook, the complete active `L->stack[0..top)` byte range and the live bytes of every tracked Lua allocation are compared with the prior hook capture. Changed runs identify their region, old/new bytes, and prior hook ID; selecting a run opens that address in the scrollable hex viewer with changed bytes highlighted. Tracking continues past 2,048 total allocations by reusing freed slots, and each trace lists up to 16 changed ranges before marking truncation.
- On an uncaught Lua runtime error, the bridge captures the active Lua frame's `Proto`, saved PC, and instruction A register; the worker runs Lua's real `ldebug.c` symbolic-name analysis and opens that trace automatically.
- `C μ-op` stops at an instrumented C hook and runs in bounded worker slices, so an unavailable hook cannot block the UI. C-hook deltas are based on an explicit runtime-hook counter rather than inferred from the trace ring.
- Instrumented hooks cover VM instruction fetches; lexer/parser/codegen and jump patches; C API table iteration; string/table algorithms; call/stack; upvalue/TBC; coroutine; metamethod; error; and GC mark/atomic/sweep, generational transitions, and write barriers. Uninstrumented C statements are not individual stop points.
- The GC inspector reports all collector stages, live phase/counters, current/other white and generational age, plus pageable real GC object chains (including the active sweep suffix). Recent phase/barrier hooks are selectable in the synchronized C source view.
- Select a reading chapter, then choose **Load lab in editor** to populate that chapter's example. The guide is docked at the top of the C source pane and can be expanded/collapsed without covering the workspace; C source following can be toggled off for free browsing.
- Trace events include previous/next navigation and keep the selected event visible, and the recent-event strip marks events that changed memory.
- **Share** opens a privacy preview listing the chapter, VM step and exact Lua code to include; notes, check answers, bookmarks and unrelated drafts are marked excluded. Copying writes a gzip-compressed source/chapter/step link. Opening a shared link shows a preview banner, does not execute code, and does not overwrite the saved local workspace until the reader chooses an explicit action.
- The RAM pane has working Heap map / Hex / Struct views: the heap map renders the full allocation ledger (live and historical freed blocks) on an HTML5 canvas with By-type and By-GC palettes, last-step allocation/read/write/free markers, pointer hit testing and a keyboard-accessible allocation selector; the virtualized hex viewer covers the full WASM linear-memory window in 16-byte rows with offsets 0–F, ASCII, changed-byte/field/selected highlights and paged 4 KiB reads beyond the focused read window; Struct shows decoded ABI layouts plus the live table/string inspectors. Worker memory reads, inspectors, GC-list pages, symbolic traces, index resolution, and thread queries are returned as targeted payloads instead of resending the full trace log.
- The five-pane grid has draggable column/row splitters and layout presets (`Default`, `Compiler`, `Table & RAM`, `Guided Reading`, `GC Focus`). Disassembly annotations cover all 85 opcodes, field layouts, conditional writes and variable-range register effects; the release gate verifies every opcode has a reviewed guide entry. A service worker caches the complete production deployment for offline reopening. The extracted inspector/readout components live in `viz/src/workbench/Inspectors.tsx` and allocation tagging in `kinds.ts`.

Comparing non-Lua allocator metadata and exhaustive source-hook coverage remain follow-on work. Per-hook diffs cover the entire active stack and every live Lua allocation tracked by `lua_Alloc`; each event stores up to 16 changed ranges and marks the event when further ranges were omitted. GC chains are navigated in fixed-size pages rather than materialized all at once.

## Known limitations

- Instrumented C events are verified stops; arbitrary C statements and unrestricted C locals are not individually debug-stepped.
- Host OS, filesystem and dynamic-loading libraries (`liolib.c`, `loslib.c`, `loadlib.c`), `linit.c` library-selection code, and the debug library registration/entry points (`ldblib.c`) are source-only in the browser build: the sandbox bridge registers a fixed subset (base, math, string, table, UTF-8, coroutine) and omits package/io/os and `debug`.
- Coverage reviews are an agent-authored technical review with source-hash locks and passage rationales, not an independent human sign-off. They can be re-audited by changing `reviews.mjs`, re-reading the affected ranges and then running `npm run review:locks`.
- The offline service worker requires a secure context (localhost or HTTPS) and one online visit to install; first-ever load cannot occur offline.
- The Playwright runner (`scripts/run-browser-tests.mjs`) wraps Chrome tests with macOS `caffeinate` and uses installed Google Chrome. On a laptop, closing the lid or letting the machine suspend can pause the wall clock; a suspended run should be restarted rather than treated as a code failure.

## Debugger shortcuts (v1.1)

Use Ctrl/Cmd+K for commands. F10 or S steps the selected unit; Shift+S reverses it.
Shift+F10 now opens the context menu. L steps a Lua line, F11 or M advances a
runtime hook, B reverses a hook, Shift+B reverses a VM instruction, and G requests GC.
Space toggles execution outside controls. In the editor use Ctrl/Cmd+Enter to run
or pause, F9 to toggle a breakpoint, Ctrl/Cmd+F to search, Tab/Shift+Tab to indent
or outdent, F4 to reveal the line’s bytecode, and Escape then Tab to leave.
In bytecode, use arrows, Home/End and F9.
Use Tools for columns, breakpoints and instruction copying. In raw memory, Shift
extends selection and Ctrl/Cmd+C copies bytes. Timeline coordinates accept signed
offsets; selecting a prototype-local PC leaves execution unchanged.
