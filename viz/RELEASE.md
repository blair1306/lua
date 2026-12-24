# Lua Internals Lab — Release Checklist

## Delivered

- **Map of Lua** workspace with five architecture layers, source ownership, traceable connections, stable chapter routes and live reviewed-coverage statistics.
- **Guided source lessons** for all 14 chapters, with chapter-specific questions, per-investigation fixtures and verified result contracts, linked original-C passages, prediction capture preserved next to evidence, separate reading/execution evidence, exact positional warnings when the VM moves away from captured evidence, assigned-passage and invariant summaries, and the chapter-06 addition reference walkthrough followed by its additional investigations. The curriculum now executes 49 runnable investigations (including Chapter 01 math paths, inline-vs-boxed `string.reverse`, and successful-vs-failed anchored captures) with typed WASM checks, plus 2 declared source-only investigations.
- **Full curriculum navigation**: chapter selectors, source jump links, bytecode/VM synchronization, stack/struct/table/string/GC/debug inspectors, and nested macro expansion with argument bindings and cycle guards.
- **Independent reading checks** with hidden hints, worked answers, citation fields, and a fresh example that can be opened as an experiment.
- **Reading tools**: CodeMirror 6 editor with Lua 5.5 lexical highlighting, line numbers, breakpoint gutter, active/error line shading, Tab indentation and stale-disassembly retention; source text search; source-anchored notes with excerpt drift detection and re-anchoring, search, edit and delete; bookmarks; versioned validated local persistence; conflict-previewing JSON import/export and confirmed clear.
- **Experiment isolation**: edits during a lesson fork a separate per-chapter draft and preserve the fixture; drafts survive chapter changes, earlier drafts are retained and can be restored, and a separate check example does not overwrite the lesson or saved draft.
- **Privacy-preserving sharing**: preview lists chapter, step and exact code; notes, answers, bookmarks and unrelated drafts are excluded. Opening a shared link shows a preview without running code or overwriting the saved local workspace, with explicit actions to compile or keep local work.
- **Execution engine**: real Lua 5.5.1 WASM, checkpointed replay with interleaved explicit GC-action history, reverse line stepping, reverse GC stepping, full-window virtualized hex paging, paged traces, C event stops, typed `RUN_TO_STOP` lesson actions with stop ID/occurrence/Proto/frame/destination verification and cancellation, worker generation/request identity, bounded hook slices, and protection against answering memory queries during active replay. An HTML5 canvas heap map renders the full allocation ledger with keyboard selection.
- **Coverage ledger**: 2,601 in-scope symbols across 59 source/header files; 2,511 reviewed, 90 explicitly excluded, 0 pending/unresolved, 176 source-only; 115 reviewed passages; source-hash locks invalidate reviews when files change. Inventory is lexical, ignoring comments/literals and recovering pointer-returning and multiline functions plus typedef aliases and macros.
- **Automated verification**: 49 unit/component tests, native clean-overlay and native smoke tests, WASM smoke plus 14 guided chapter fixtures, 49 runnable investigation fixtures, 2 source-only investigation checks and 13 runnable independent check examples, 22 Playwright acceptance journeys covering desktop, 730×705, offline service worker, CodeMirror/stale disassembly, canvas heap map, workspace import previews, draft persistence, per-investigation lesson fixtures, source-line vs opcode keyboard stepping and Table/hex/disassembly virtualization, benchmark, npm audit and release gate.

## Verification Commands

```sh
npm run release:check
make -C native test-native
```

`release:check` runs:

1. WASM smoke, all 14 chapter fixtures, 49 runnable investigation fixtures with typed result checks, 2 source-only declarations and 13 runnable independent check examples.
2. Node unit suite (49 tests), corrected 2,601-symbol coverage inventory and native clean-overlay test.
3. Production build (`tsc -b` + Vite) including the generated offline service worker.
4. 10,000-step benchmark, including retained-window and baseline outside-window reverse seek.
5. Render benchmark (`scripts/benchmark-render.mjs`): React commit timing plus Chrome tracing for browser frame lifecycle paint/layout/commit and raster tasks, gated against the 4 ms budget.
6. 22 Playwright acceptance tests in installed Chrome (desktop and 730×705), with zero retries.
7. `npm audit` and release verification.
8. Root Lua source cleanliness (`git -C .. diff --check` and no untracked/modified paths outside `viz/`).

Browser tests are launched through `scripts/run-browser-tests.mjs`, which uses `caffeinate` on macOS. On a laptop, closing the lid or allowing a suspend can pause a long browser run; restart after wake instead of treating that as a test failure.

## Current Verification Evidence (2026-12-25)

- `npm run release:check`: **passed**.
  - WASM Lua bridge smoke: 324 resume steps, replayable C micro-step, nested Proto, result 42.
  - WASM chapter examples: all 14 compiled, executed and returned expected values from the exact result interval.
  - WASM investigation fixtures: all 49 runnable investigations compiled, executed and matched their typed result/error contracts; 2 source-only investigations verified.
  - WASM independent checks: 13 runnable examples completed with values; 1 declared source-only.
  - Vitest: 13 files / 49 tests passed.
  - Native overlay smoke: 4 VM steps, nested Proto, result 12, syntax error path.
  - TypeScript checks product and browser test sources with Node typings.
  - Production build: passed; deployed bundle **599.4 KB gzipped** (10 deployed files; limit 600 KB), including the offline service worker.
  - Benchmark: compile **2.985 ms**; 10,000 steps at **0.0484 ms/step**; retained-checkpoint reverse seek median **2.976 ms**; outside-window replay median **343.632 ms**; 8 checkpoints = 134,217,728 bytes.
  - Render benchmark (**<4 ms** budget; React commit + Chrome trace): single step commit median **1.6 ms** / max **2.0 ms**, browser frame (`ProxyMain::BeginMainFrame`, including style/layout/paint/commit) median **2.669 ms** / max **2.838 ms**, paint task median **2.294 ms** / max **2.41 ms**, raster task median **0.37 ms**; timeline scrub commit median **1.5 ms** / max **3.1 ms**, browser frame median **2.389 ms** / max **2.736 ms**, paint task median **2.202 ms** / max **3.819 ms**, raster task median **0.303 ms** (20 step, 17 scrub samples).
  - Playwright: **22 passed** in 2.6 m, including all chapter desktop/narrow journeys, per-investigation fixture loading and verification (49 investigations), Chapter 01 math/reverse/capture contracts, F10 vs Shift+F10 source-line stepping, macro expansion, notes and anchor repair, check-experiment isolation, versioned export/import with conflict preview and cancel preservation, source-only behavior, direct share preview, CodeMirror breakpoint/stale-disassembly behavior, canvas heap map keyboard access, per-chapter draft persistence, map connection endpoints, offline service-worker reload, reverse line/GC replay, full-window virtualized hex paging, virtualized seven-column disassembly, expanded stack capacity, Editor/Compiler tabs, and Table Lab Limbox/`getlastfree(t)` decoding.
  - Coverage gate: 2,601 symbols, 2,511 reviewed, 90 excluded, 0 pending, 0 unresolved, 0 stale/diagnostics, including `lua.h`; lexical checks reject comment false positives and require multi-character definition forms.
  - Opcode gate: 85 unique opcodes and reviewed guide entries; register-effect tests cover every opcode and immediate/K distinction.
  - `npm audit`: 0 vulnerabilities.
  - Root diff and outside-`viz` status: empty.
- `make -C native test-native`: passed against unmodified root sources in `LUA_DEBUG` mode.
- Clean cloned checkout (no generated overlay/WASM/bundle/benchmark artifacts): overlay/WASM rebuild, all 49 Vitest tests, native smoke, WASM smoke, 14 chapter examples, 49 investigation fixtures and 13 independent examples passed; the 10,000-step benchmark and browser-trace render benchmark were rebuilt, and release verification passed against clean Git metadata (root diff empty, bundle 599.4 KB).

## Known Limitations

- Stops are instrumented events and verified VM actions, not arbitrary C statement stepping.
- `liolib.c`, `loslib.c`, `loadlib.c`, `linit.c` selection code and debug-library registration/entry points (`ldblib.c`) are reviewed from source only because the sandbox bridge links/registers only base, math, string, table, UTF-8 and coroutine libraries; package, host I/O/OS and `debug` registration are unavailable.
- Coverage reviews are an agent-authored technical review with source-hash locks and passage rationales, not independent human sign-off. Re-review changed files and deliberately run `npm run review:locks`.
- The offline service worker requires a secure context (localhost or HTTPS) and one online visit to install; first-ever load cannot occur offline.
- Browser acceptance requires installed Google Chrome (`channel: "chrome"`), and host suspend can interrupt long browser runs as noted above.
- The render benchmark combines React commit/layout timing with Chrome trace metrics: `ProxyMain::BeginMainFrame` for the full renderer frame lifecycle including paint, plus `Paint` and `RasterTask` task durations. Commit max, browser frame max, and median paint are gated below the 4 ms budget; the isolated paint-task max is reported for transparency (it can exceed 4 ms in some samples, around 4.5 ms observed, while the full browser frame remains below 4 ms). GPU/compositor wall time outside the renderer is not independently instrumented.
