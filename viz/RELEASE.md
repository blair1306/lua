# Lua Internals Lab — Release Checklist

## Delivered

- **Machine-first interactive VM**: the default workspace opens on an editable Lua program and its real bytecode without executing it. Separate execution and inspection cursors, typed operands, actual successor/skipped instructions and branch paths, observed register/upvalue/object changes, independent call-frame inspection, suspended-coroutine inspection, logical/physical object memory, verified root paths, bounded history, watches, canonical event filters, explicit Go to event replay, functional execution-speed control, mouse/keyboard implementation context menus, and keyboard-accessible narrow tabs.
- **History and inspection depth**: worker-backed paginated Changes/Events with Load older, accurate retained-range/gap/unavailable notices, canonical kind/subject filtering across older events, and separate explicit **Go to change** seeking. Universal clickable address links across operation/object/frame views, honest incoming/outgoing availability, bounded Show more lists, typed watch target derivation from frames/objects/fields, direct Pin actions for observed registers/locals/operation changes/table fields, previous/next recorded watch matches, worker-outcome-aware statuses, and persisted local/upvalue watch intent restored after explicit replay.
- **Causality and query reliability**: selected-register provenance shows the current value, owning frame/local and the last matching observed write (or explicitly says no write was observed). A pure causality engine includes bounded recent write, alias and field-versus-binding analysis with incomplete identity reported conservatively. Read-only worker queries use globally unique request IDs and load-generation metadata; history retries bounded queue-overflow responses, and rejected object/memory/history/watch requests are settled or made retryable instead of being left pending.
- **Performance and loading**: the C source bundle, table/GC/hex inspectors, compiler view, Map of Lua and 14-chapter guided curriculum remain available on demand through Reference and Guide. The source payload is an exact lossless byte-pair container; the WASM build uses `-Oz`; production JS/CSS use Terser/Lightning CSS.
- **Workspace shell**: persistent layout presets (`Default Debugger`, `Compiler Focus`, `Table & RAM Focus`, `GC Focus`, `Guided Reading`), an independent Machine draft/breakpoints/watches with legacy-workspace migration, explicit saved replay targets that restore text at step 0 and require an explicit Replay action, persisted Machine inspector/narrow tab choices, validated coverage summary, and original C definitions linked from object inspection.
- **Guided source lessons** for all 14 chapters, with chapter-specific questions, per-investigation fixtures and verified result contracts, linked original-C passages, prediction capture preserved next to evidence, separate reading/execution evidence, exact positional warnings when the VM moves away from captured evidence, assigned-passage and invariant summaries, and the chapter-06 addition reference walkthrough followed by its additional investigations. The curriculum now executes 49 runnable investigations (including Chapter 01 math paths, inline-vs-boxed `string.reverse`, and successful-vs-failed anchored captures) with typed WASM checks, plus 2 declared source-only investigations.
- **Full curriculum navigation**: chapter selectors, source jump links, bytecode/VM synchronization, stack/struct/table/string/GC/debug inspectors, and nested macro expansion with argument bindings and cycle guards.
- **Independent reading checks** with hidden hints, worked answers, citation fields, and a fresh example that can be opened as an experiment.
- **Reading tools**: CodeMirror 6 editor with Lua 5.5 lexical highlighting, line numbers, breakpoint gutter, active/error line shading, Tab indentation and stale-disassembly retention; source text search; source-anchored notes with excerpt drift detection and re-anchoring, search, edit and delete; bookmarks; versioned validated local persistence; conflict-previewing JSON import/export and confirmed clear.
- **Experiment isolation**: edits during a lesson fork a separate per-chapter draft and preserve the fixture; drafts survive chapter changes, earlier drafts are retained and can be restored, and a separate check example does not overwrite the lesson or saved draft.
- **Privacy-preserving sharing**: preview lists chapter, step and exact code; notes, answers, bookmarks and unrelated drafts are excluded. Opening a shared link shows a preview without running code or overwriting the saved local workspace, with explicit actions to compile or keep local work.
- **Execution engine**: real Lua 5.5.1 WASM, checkpointed replay with interleaved explicit GC-action history, reverse line stepping, reverse GC stepping, full-window virtualized hex paging, paged traces, C event stops, typed `RUN_TO_STOP` lesson actions with stop ID/occurrence/Proto/frame/destination verification and cancellation, worker generation/request identity, bounded hook slices, and protection against answering memory queries during active replay. An HTML5 canvas heap map renders the full allocation ledger with keyboard selection.
- **Coverage ledger**: 2,601 in-scope symbols across 59 source/header files; 2,511 reviewed, 90 explicitly excluded, 0 pending/unresolved, 176 source-only; 115 reviewed passages; source-hash locks invalidate reviews when files change. Inventory is lexical, ignoring comments/literals and recovering pointer-returning and multiline functions plus typedef aliases and macros.
- **Automated verification**: 128 unit/component tests across 19 files, native clean-overlay and native smoke tests, WASM smoke plus 14 guided chapter fixtures, 49 runnable investigation fixtures, 2 source-only investigation checks and 13 runnable independent check examples, runtime transition/object/history/watch/GC-evidence/micro-position/query-queue tests, and 60 Playwright acceptance journeys (22 acceptance + 20 Machine + 6 controls + 6 GC/collection + 4 Machine state + 2 history) across desktop and 730×705 covering first visit, shared-table aliasing, integer-ADD vs `__add`, shared upvalues, collisions/resize, independent inspection, suspended coroutine inspection, direct watch pinning and persisted watch intent, weak collection vs reclamation, history paging/filtering/Go to change, event replay, execution-speed and keyboard context menus, saved replay targets, Reference/Guide preservation, offline service worker, editing diagnostics, heap map, Table Lab, virtualization and benchmarks.
- **Bundle and verification hardening**: deployed gzip total 594.2 KB with all required assets; deterministic exact-source encoder/decoder retains every byte of all 59 C/header files. The Emscripten glue is Terser-minified and uses `FILESYSTEM=0`, `emmalloc`, and minimal incoming API; no virtual filesystem is shipped.

## Verification Commands

```sh
npm run release:check
make -C native test-native
```

`release:check` runs:

1. WASM smoke, runtime transition/inspection/history/watch tests, all 14 chapter fixtures, 49 runnable investigation fixtures with typed result checks, 2 source-only declarations and 13 runnable independent check examples.
2. Node unit suite (128 tests), 2,601-symbol coverage inventory, compact coverage summary and native clean-overlay test.
3. Production build (`tsc -b` + Vite) including the generated offline service worker.
4. 10,000-step benchmark, including retained-window and baseline outside-window reverse seek.
5. Render benchmark (`scripts/benchmark-render.mjs`): React commit timing plus Chrome tracing for browser frame lifecycle paint/layout/commit and raster tasks, gated against the 4 ms budget.
6. 60 Playwright acceptance tests in installed Chrome (desktop and 730×705), with zero retries.
7. `npm audit` and release verification.
8. Root Lua source cleanliness (`git -C .. diff --check` and no untracked/modified paths outside `viz/`).

Browser tests are launched through `scripts/run-browser-tests.mjs`, which uses `caffeinate` on macOS. On a laptop, closing the lid or allowing a suspend can pause a long browser run; restart after wake instead of treating that as a test failure.

## Current Verification Evidence (2026-12-25)

- `npm run release:check`: **passed**.
  - WASM Lua bridge smoke: 324 resume steps, replayable C micro-step, nested Proto, result 42.
  - WASM runtime transition tests: integer ADD vs `__add`, shared aliases, upvalue open/write/close, collisions/re-hash, history invalidation/gaps, object inspection/root paths, watches with scope/reuse/free, weak-clear vs free, micro/line/run/GC transitions.
  - WASM chapter examples: all 14 compiled, executed and returned expected values from the exact result interval.
  - WASM investigation fixtures: all 49 runnable investigations compiled, executed and matched their typed result/error contracts; 2 source-only investigations verified.
  - WASM independent checks: 13 runnable examples completed with values; 1 declared source-only.
  - Vitest: 19 files / 128 tests passed.
  - Native overlay smoke: 4 VM steps, nested Proto, result 12, syntax error path.
  - TypeScript checks product and browser test sources with Node typings.
  - Production build: passed; deployed bundle **594.2 KB gzipped** (9 deployed files; 608,412 B; limit 614,400 B, headroom 5,988 B), including the offline service worker. The source bundle is 217,989 B gzip; WASM is 105,062 B gzip and its glue 2,202 B gzip.
  - Benchmark: compile **3.101 ms**; 10,000 steps at **0.1013 ms/step**; retained-checkpoint reverse seek median **5.992 ms**; outside-window replay median **820.417 ms**; 8 checkpoints = 134,217,728 bytes.
  - Render benchmark (**<4 ms** budget; React commit + Chrome trace): single step commit median **1.7 ms** / max **2.1 ms**, browser frame (`ProxyMain::BeginMainFrame`, including style/layout/paint/commit) median **2.047 ms** / max **2.359 ms**, paint task median **1.72 ms** / max **2.046 ms**, raster task median **0.73 ms** / max **3.876 ms**; timeline scrub commit median **1.1 ms** / max **1.4 ms**, browser frame median **1.701 ms** / max **1.905 ms**, paint task median **1.467 ms** / max **2.236 ms**, raster task median **0.406 ms** / max **0.8 ms** (20 step, 17 scrub samples).
  - Playwright: **60 passed** in 4.7 m: 22 acceptance journeys, 20 independent Machine journeys, 6 control/speed/context-menu/coroutine journeys, 6 GC collection/prototype-inspection journeys, 4 Machine state journeys (relative captured-event stepping, guarded shortcuts, saved replay, local watch restoration and direct pinning), and 2 history journeys (paging, filtering, gap notices and explicit Go to change).
  - Coverage gate: 2,601 symbols, 2,511 reviewed, 90 excluded, 0 pending, 0 unresolved, 0 stale/diagnostics, including `lua.h`; lexical checks reject comment false positives and require multi-character definition forms.
  - Opcode gate: 85 unique opcodes and reviewed guide entries; register-effect tests cover every opcode and immediate/K distinction.
  - `npm audit`: 0 vulnerabilities.
  - Root diff and outside-`viz` status: empty.
- `make -C native test-native`: passed against unmodified root sources in `LUA_DEBUG` mode.
- Clean cloned checkout (no generated overlay/WASM/bundle/benchmark artifacts): `npm ci` rebuilt dependencies, then `npm run release:check` passed at commit `1f2dfb07` with 128 Vitest tests, 60 Playwright journeys, all WASM/native checks, audit, benchmarks (compile 2.607 ms, 0.0885 ms/step, reverse seek 5.221 ms median), release verification (bundle 608,412 B = 594.2 KB gzip, 9 files, 59 source files) and an empty Git status after ignored build outputs.

## Known Limitations

- `generated/cSources.json.gz` is an exact lossless byte-pair-encoded source container, not gzip of the plain JSON object. Update `scripts/bundle-c-sources.mjs` and `src/engine/sourceBundle.ts` together; the decoder is part of the tested browser load path.
- Source compression uses `node-zopfli` when installed, with 7-Zip, Python zlib and Node zlib fallbacks; output sizes can vary slightly by available compressor. The release gate enforces the bundle limit with the generated artifact.
- Runtime transitions intentionally bound transition payloads (48 changes/hooks) and history retention (4096 changes / 8192 events); older data reports unavailable, partial or gapped rather than inventing observations. Logical object diffs follow live register windows and open upvalues; deeper unreferenced mutations remain available as trace events.
- Stops are instrumented events and verified VM actions, not arbitrary C statement stepping.
- `liolib.c`, `loslib.c`, `loadlib.c`, `linit.c` selection code and debug-library registration/entry points (`ldblib.c`) are reviewed from source only because the sandbox bridge links/registers only base, math, string, table, UTF-8 and coroutine libraries; package, host I/O/OS and `debug` registration are unavailable.
- Coverage reviews are an agent-authored technical review with source-hash locks and passage rationales, not independent human sign-off. Re-review changed files and deliberately run `npm run review:locks`.
- The offline service worker requires a secure context (localhost or HTTPS) and one online visit to install; first-ever load cannot occur offline.
- Browser acceptance requires installed Google Chrome (`channel: "chrome"`), and host suspend can interrupt long browser runs as noted above.
- The render benchmark combines React commit/layout timing with Chrome trace metrics: `ProxyMain::BeginMainFrame` for the full renderer frame lifecycle including paint, plus `Paint` and `RasterTask` task durations. Commit max, browser frame max, and median paint are gated below the 4 ms budget; the isolated paint-task max is reported for transparency (it can exceed 4 ms in some samples, around 4.5 ms observed, while the full browser frame remains below 4 ms). GPU/compositor wall time outside the renderer is not independently instrumented.
