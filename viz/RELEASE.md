# Lua Internals Lab — Release Checklist

## v2.0.0 qualification

Scope: v1.7 discoverability and light default; v1.8 memory/object explorer; v1.9 standard-library internals; v2.0 guided source-to-GC journey. Original Lua root sources remain unchanged, and `master` remains README-only.

Approval status: approved for v2.0.0

- New views use supplied runtime or bundled-source evidence, not inferred pointers or collector events. The guided journey never runs code automatically.
- Browser acceptance covers direct shortcuts, a real captured `MOVE` prediction, memory selection, C-source navigation, and a narrow touch viewport. Scripted contrast checks cover the new views in both themes; these are not a formal WCAG conformance audit.
- This is a hobby project maintained in spare time and shared as-is. Full qualification and deployment results are recorded by the tag workflow.

## v1.6.0 qualification

Scope: interactive prediction challenges checked only against captured runtime evidence.

Approval status: approved for v1.6.0

- The Machine workspace adds a prediction challenge section with loadable examples, capture-gated comparison, explanations citing observed evidence, and session score tracking.
- Contrast audit covers the open challenge panel and welcome screen primary button in both themes. Production browser suite: 133 passed, 0 skipped. Unit suite: 275 passed. Type check and release verification pass.
- This is a hobby project maintained in spare time and shared as-is; the checks here are scripted and practical, not a formal audit.

## v1.5.0 qualification

Scope: call stack and coroutine flow visualization from captured threads, frames and transition changes.

Approval status: approved for v1.5.0

- The Coroutines lab adds thread lanes, selected-thread call frames and registers, transition-backed read/write highlights, selectable lanes and registers, and reduced-motion-safe focus stepping.
- Contrast audit covers the open coroutine flow in both themes. Production browser suite: 131 passed, 0 skipped. Unit suite: 266 passed. Type check and release verification pass.
- This is a hobby project maintained in spare time and shared as-is; the checks here are scripted and practical, not a formal audit.

## v1.4.0 qualification

Scope: interactive compiler pipeline visualization from captured traces and prototype evidence.

Approval status: approved for v1.4.0

- The Compiler lab adds a four-stage pipeline (tokens, expression states, prototype data, bytecode) with captured-vs-static labelling, selectable rows and reduced-motion-safe playback.
- Contrast audit covers the open compiler flow in both themes. Production browser suite: 129 passed, 0 skipped. Unit suite: 256 passed. Type check and release verification pass.
- This is a hobby project maintained in spare time and shared as-is; the checks here are scripted and practical, not a formal audit.

## v1.3.0 qualification

Scope: interactive garbage collector flow for captured GC evidence.

Approval status: approved for v1.3.0

- The GC lab adds an interactive collector state strip, tri-color object summary and captured event timeline driven only by the supplied GC snapshot, lists, traces and object inspection.
- Contrast audit covers the open GC flow in both themes. Production browser suite: 127 passed, 0 skipped. Unit suite: 251 passed. Type check and release verification pass.
- This is a hobby project maintained in spare time and shared as-is; the checks here are scripted and practical, not a formal audit.

## v1.2.0 qualification

Scope: animated execution flow for captured instructions, built from existing runtime evidence.

Approval status: approved for v1.2.0

- Animated flow shows captured operands, operation and effects; users can jump to a phase by clicking its stage, with reduced-motion support.
- Contrast audit covers the open animated flow in both themes. Production browser suite: 125 passed, 0 skipped. Unit suite: 243 passed. Type check and `npm run verify:release` pass.
- This is a hobby project maintained in spare time and shared as-is; the checks here are scripted and practical, not a formal audit.

## v1.1.2 qualification

Scope: dark-mode Explore views (Compiler, Memory, GC, Reference) left open in v1.1.1.

Approval status: approved for v1.1.2

This is a hobby project maintained in spare time and shared as-is. Do not worry too much about formal sign-off or full conformance; the checks here are scripted and practical, not a formal audit.

- Contrast audit (`tests/browser/accessibility.spec.ts`): Explore views pass in both themes with no skipped test. The Explore audit is active again.
- Production browser suite: 123 passed, 0 skipped. Unit suite: 241 passed. Type check and `npm run verify:release` pass.

## v1.1.1 qualification

Scope: the open v1.1.0 gaps for narrow-screen indicators, accessibility, touch and event-range evidence. Performance gates are excluded from this pass by owner decision.

Owner instruction to push and publish was given on 2026-12-29.

Approval status: approved for v1.1.1

- Narrow tabs show non-layout-shifting indicators on inactive tabs for register/frame changes, object changes, compile errors and runtime errors. The state is exposed as the tab's accessible description; the tab name is unchanged.
- The Learn map, lesson, notes and sharing surfaces follow the dark and light themes. Lighter greys in the map and lesson styles were darkened to meet 4.5:1 text contrast in light theme. GC reclamation text uses the theme's error ink.
- Status announcements: the existing polite status message announces breakpoint hits, completion, runtime errors and replay completion. Continuous running updates stay silent (`aria-live="off"` while running). Covered by a browser test.
- Event track: a 10,000-step run with about 4,000 `tostring` calls shows aggregated markers spanning the full recorded range, with markers in at least nine of ten step deciles.
- Touch: at 360×800 and 390×844, Step back, Step forward and Options are at least 44×44 CSS px, the execution bar does not scroll horizontally, and every narrow tab is at least 24 px high.
- Contrast audit (`tests/browser/accessibility.spec.ts`): desktop Machine, narrow Machine tabs in both themes, and the Learn view pass. This is a scripted check of visible text, not a full WCAG conformance audit.
- Dark-mode Explore views (Compiler, Memory, GC, Reference) use centralized theme variables and no longer require the contrast audit to be skipped.
- Production browser suite after these changes: 122 passed, 1 skipped (the Explore audit above). Worker compile-to-disassembly: mean 2.470 ms, max 6.900 ms over 10 samples. Unit suite: 241 passed.

## v1.1.0 ergonomics candidate

Specification: [Professional Interface Ergonomics](specs/interface-ergonomics-v1.1.md). The product owner approved the qualified v1.1.0 candidate on 2026-12-29.

Approval status: approved for v1.1.0

Qualification on the Debian arm64 board with Chrome 159:

- The unit and native overlay suites passed (241 tests across 42 files), as did WASM smoke, runtime transitions, and the chapter, investigation, and independent-check fixtures.
- All 12 ergonomics tests passed against the production build. They include 100 consecutive instruction steps; Chrome page zoom at 100%, 125%, and 150% in both themes at all 11 specified viewport sizes; caller activation selection; bytecode-to-C inspection and Back; workspace scroll restoration; a 10,000-step timeline; keyboard and touch operation; and a v1.0.0 workspace upgrade.
- The full production browser run passed 114 tests, including offline lesson loading and all 14 chapters at both 1440×900 and 730×705. Worker compile-to-disassembly took a mean of 2.510 ms and a maximum of 8.500 ms over 10 samples, below the 15 ms gate. A separate concurrent run exceeded that threshold (22.700 ms). `npm run verify:release` passed with the final browser and render evidence.
- The latest isolated ARM board render run passed the 16.67 ms median and 33.33 ms maximum gates. An earlier run measured a 44.132 ms single-step frame and a 17.161 ms scrub frame median.

  | Action | Samples / frames | React median / max | Frame median / max | Paint median | Frames ≥16.67 / ≥33.33 ms |
  | --- | ---: | ---: | ---: | ---: | ---: |
  | Single instruction | 20 / 142 | 11.2 / 13.2 ms | 11.962 / 21.576 ms | 13.663 ms | 1 / 0 |
  | Timeline scrub | 17 / 97 | 10.7 / 14.0 ms | 16.266 / 25.035 ms | 12.990 ms | 7 / 0 |

- The `/lua/` Pages build passed asset and service-worker precache verification and offline stepping at 390×844 and 1440×900. `npm audit` found no vulnerabilities. Changes are confined to `viz/`; the original Lua sources, headers, and makefiles are unchanged.
- A keyboard smoke check confirmed visible focus after stepping and at least 4.5:1 text contrast on six sampled execution labels in each theme. This is a representative check, not a full WCAG conformance audit.

Browser acceptance evidence by scenario:

| Scenario | Test coverage |
| --- | --- |
| AC-UI-001–003 | `ergonomics.spec.ts`: repeated steps, caller activation, and bytecode-to-C inspection with Back |
| AC-UI-004–005 | `machine-history.spec.ts` and `machine-controls.spec.ts`: browse versus seek, filtered change navigation, replay cancellation |
| AC-UI-006–008 | `ergonomics.spec.ts`: long timeline, workspace scroll restoration, and keyboard execution; `machine.spec.ts`: Guide and Reference round trips |
| AC-UI-009–011 | `ergonomics.spec.ts`, `machine-state.spec.ts`, and `machine-controls.spec.ts`: persisted settings, resize and maximize, touch, theme and zoom |
| AC-UI-012 | Production browser suite, unit/native/WASM tests, compile and render measurements, and Pages/offline verification |

The prior v1.0.0 evidence below is retained as the compatibility baseline.

## v1.0.0 qualification record

Candidate: **v1.0.0**. The production release has not been deployed, tagged, or approved. A separate visibly marked preview may be deployed for owner review.
Approval status: approved

## Delivered

- **Machine-first interactive VM**: the default workspace opens on an editable Lua program and its real bytecode without executing it. Separate execution and inspection cursors, typed operands, actual successor/skipped instructions and branch paths, observed register/upvalue/object changes, independent call-frame inspection, suspended-coroutine inspection, logical/physical object memory, verified root paths, bounded history, watches, canonical event filters, explicit Go to event replay, functional execution-speed control, mouse/keyboard implementation context menus, and keyboard-accessible narrow tabs.
- **History and inspection depth**: worker-backed paginated Changes/Events with Load older, accurate retained-range/gap/unavailable notices, canonical kind/subject filtering across older events, and separate explicit **Go to change** seeking. Universal clickable address links across operation/object/frame views, honest incoming/outgoing availability, bounded Show more lists, typed watch target derivation from frames/objects/fields, direct Pin actions for observed registers/locals/operation changes/table fields, previous/next recorded watch matches, worker-outcome-aware statuses, and persisted local/upvalue watch intent restored after explicit replay.
- **Causality and query reliability**: selected-register provenance shows the current value, owning frame/local and the last matching observed write (or explicitly says no write was observed). A pure causality engine includes bounded recent write, alias and field-versus-binding analysis with incomplete identity reported conservatively. Read-only worker queries use globally unique request IDs and load-generation metadata; history retries bounded queue-overflow responses, and rejected object/memory/history/watch requests are settled or made retryable instead of being left pending.
- **Performance and loading**: the C source bundle, table/GC/hex inspectors, compiler view, Map of Lua and 14-chapter guided curriculum remain available on demand through Reference and Learn. The source payload is an exact lossless byte-pair container; the WASM build uses `-O3`; production JS/CSS use Terser/Lightning CSS.
- **Workspace shell**: persistent layout presets (`Default Debugger`, `Compiler Focus`, `Table & RAM Focus`, `GC Focus`, `Guided Reading`), an independent Machine draft/breakpoints/watches with legacy-workspace migration, explicit saved replay targets that restore text at step 0 and require an explicit Replay action, persisted Machine inspector/narrow tab choices, validated coverage summary, and original C definitions linked from object inspection.
- **Guided source lessons** for all 14 chapters, with chapter-specific questions, per-investigation fixtures and verified result contracts, linked original-C passages, prediction capture preserved next to evidence, separate reading/execution evidence, exact positional warnings when the VM moves away from captured evidence, assigned-passage and invariant summaries, and the chapter-06 addition reference walkthrough followed by its additional investigations. The curriculum now executes 49 runnable investigations (including Chapter 01 math paths, inline-vs-boxed `string.reverse`, and successful-vs-failed anchored captures) with typed WASM checks, plus 2 declared source-only investigations.
- **Full curriculum navigation**: chapter selectors, source jump links, bytecode/VM synchronization, stack/struct/table/string/GC/debug inspectors, and nested macro expansion with argument bindings and cycle guards.
- **Independent reading checks** with hidden hints, worked answers, citation fields, and a fresh example that can be opened as an experiment.
- **Reading tools**: CodeMirror 6 editor with Lua 5.5 lexical highlighting, line numbers, breakpoint gutter, active/error line shading, Tab indentation and stale-disassembly retention; source text search; source-anchored notes with excerpt drift detection and re-anchoring, search, edit and delete; bookmarks; versioned validated local persistence; conflict-previewing JSON import/export and confirmed clear.
- **Experiment isolation**: edits during a lesson fork a separate per-chapter draft and preserve the fixture; drafts survive chapter changes, earlier drafts are retained and can be restored, and a separate check example does not overwrite the lesson or saved draft.
- **Privacy-preserving sharing**: preview lists chapter, step and exact code; notes, answers, bookmarks and unrelated drafts are excluded. Opening a shared link shows a preview without running code or overwriting the saved local workspace, with explicit actions to compile or keep local work.
- **Execution engine**: real Lua 5.5.1 WASM, checkpointed replay with interleaved explicit GC-action history, reverse line stepping, reverse GC stepping, full-window virtualized hex paging, paged traces, C event stops, typed `RUN_TO_STOP` lesson actions with stop ID/occurrence/Proto/frame/destination verification and cancellation, worker generation/request identity, a 500-instruction maximum synchronous batch with lower per-action limits and hook-count yields, and protection against answering memory queries during active replay. An HTML5 canvas heap map renders the full allocation ledger with keyboard selection.
- **Coverage ledger**: 2,601 in-scope symbols across 59 source/header files; 2,511 reviewed, 90 explicitly excluded, 0 pending/unresolved, 176 source-only; 115 reviewed passages; source-hash locks invalidate reviews when files change. Inventory is lexical, ignoring comments/literals and recovering pointer-returning and multiline functions plus typedef aliases and macros.
- **Automated verification**: 234 unit/component tests across 41 files, native clean-overlay and native smoke tests, WASM smoke plus 14 guided chapter fixtures, 49 runnable investigation fixtures, 2 source-only investigation checks and 13 runnable independent check examples, runtime transition/object/history/watch/GC-evidence/micro-position/query-queue tests, and 83 Playwright acceptance journeys (22 acceptance + 36 Machine + 6 controls + 6 GC/collection + 11 Machine state + 2 history) across desktop, medium and 730×705 covering first visit, shared-table aliasing, integer-ADD vs `__add`, shared upvalues, collisions/resize, independent inspection, suspended coroutine inspection, direct watch pinning and persisted watch intent, weak collection vs reclamation, history paging/filtering/Go to change, event replay, execution-speed and keyboard context menus, saved replay targets, Reference/Guide preservation, offline service worker/cache isolation, editing diagnostics, heap map, Table Lab, virtualization and benchmarks.
- **Bundle and verification hardening**: deterministic exact-source encoder/decoder retains every byte of all 59 C/header files. The Emscripten glue is Terser-minified and uses `FILESYSTEM=0`, `emmalloc`, and minimal incoming API; no virtual filesystem is shipped. Browser-shipped Lua, Emscripten, LLVM, musl, React, and CodeMirror notices are included as static deployment assets.

## Verification Commands

```sh
npm run release:check
make -C native test-native
```

`release:check` runs:

1. WASM smoke, runtime transition/inspection/history/watch tests, all 14 chapter fixtures, 49 runnable investigation fixtures with typed result checks, 2 source-only declarations and 13 runnable independent check examples.
2. Node unit suite (234 tests), 2,601-symbol coverage inventory, compact coverage summary and native clean-overlay test.
3. Production build (`tsc -b` + Vite) including the generated offline service worker.
4. 10,000-step and multi-target reverse-seek benchmark, including hook/action counts, checkpoint memory/eviction measurements, state-equivalence checks, and retained/outside-window timing ranges.
5. Render benchmark (`scripts/benchmark-render.mjs`): React commit timing plus Chrome tracing for browser frame lifecycle paint/layout/commit and raster tasks, gated against the 60 FPS median target (16.67 ms) and 30 FPS maximum (33.33 ms).
6. Playwright acceptance tests in installed Chrome (1440×900, 1280×800 and 730×705), with zero retries; includes production worker compile-to-disassembly latency, 150 ms editor debounce/reset, infinite-loop interruption/recovery, and shipped-license-asset checks.
7. `npm audit` and release verification.
8. Root Lua source cleanliness (`git -C .. diff --check` and no untracked/modified paths outside `viz/`).

Browser tests are launched through `scripts/run-browser-tests.mjs`, which uses `caffeinate` on macOS. On a laptop, closing the lid or allowing a suspend can pause a long browser run; restart after wake instead of treating that as a test failure.

## Previous Full-Check Baseline (2026-12-27; commit `05e4d5ae`)

This was a passing baseline before v1.0.0 versioning, license-asset, editor-timing, and expanded benchmark changes. It is not final evidence for the current candidate.

- `npm run release:check`: **passed**.
  - WASM Lua bridge smoke: 324 resume steps, replayable C micro-step, nested Proto, result 42.
  - WASM runtime transition tests: integer ADD vs `__add`, shared aliases, upvalue open/write/close, collisions/re-hash, history invalidation/gaps, object inspection/root paths, watches with scope/reuse/free, weak-clear vs free, micro/line/run/GC transitions.
  - WASM chapter examples: all 14 compiled, executed and returned expected values from the exact result interval.
  - WASM investigation fixtures: all 49 runnable investigations compiled, executed and matched their typed result/error contracts; 2 source-only investigations verified.
  - WASM independent checks: 13 runnable examples completed with values; 1 declared source-only.
  - Vitest: 41 files / 234 tests passed.
  - Native overlay smoke: 4 VM steps, nested Proto, result 12, syntax error path.
  - TypeScript checks product and browser test sources with Node typings.
  - Production build: passed.
  - Worker compile-to-disassembly: 10 browser samples after the 150 ms debounce; mean **5.280 ms**, max **9.900 ms** from worker-side LOAD acceptance through complete Proto decode before posting STATE; all below 15 ms. Separate raw WASM loader timing is recorded in `benchmarks.json`.
  - Benchmark: 10,000 steps/actions; 40,002 runtime hooks; checkpoint baseline 16,777,216 B, retained 134,217,728 B, peak 150,994,944 B and 148 evictions. Six distinct reverse targets (three inside and three outside the retained window), each with three runs, all state-equivalent; medians/ranges are recorded in `benchmarks.json`.
  - Render benchmark (**<4 ms** frame budget; React commit + Chrome trace): single step commit median **2.1 ms** / max **2.4 ms**, browser frame (`ProxyMain::BeginMainFrame`, including style/layout/paint/commit) median **2.315 ms** / max **2.685 ms**, paint task median **2.344 ms** / max **2.977 ms**, raster task median **0.967 ms** / max **4.913 ms**; timeline scrub commit median **1.4 ms** / max **1.6 ms**, browser frame median **1.869 ms** / max **2.236 ms**, paint task median **1.306 ms** / max **1.99 ms**, raster task median **0.457 ms** / max **0.731 ms** (20 step, 17 scrub samples). The measured full browser frame remains below budget; isolated paint/raster tasks are reported separately.
  - Playwright: **83 passed** in 5.6 m at the time of this evidence snapshot: 22 acceptance journeys, 36 Machine journeys across three viewports, 6 control/speed/context-menu/coroutine journeys, 6 GC collection/prototype-inspection journeys, 11 Machine state journeys, and 2 history journeys. Includes historical source/object evidence selection and service-worker cache isolation. Additional v1.0.0 candidate tests are being qualified; final counts must be refreshed before approval.
  - Coverage gate: 2,601 symbols, 2,511 reviewed, 90 excluded, 0 pending, 0 unresolved, 0 stale/diagnostics, including `lua.h`; lexical checks reject comment false positives and require multi-character definition forms.
  - Opcode gate: 85 unique opcodes and reviewed guide entries; register-effect tests cover every opcode and immediate/K distinction.
  - `npm audit`: 0 vulnerabilities.
  - Root diff and outside-`viz` status: empty.
- Candidate qualification environment: macOS 27.3.1 (arm64, Apple M2), Node.js v24.16.0, npm 11.13.0, Google Chrome 159.0.8154.113, Emscripten 7.0.5-git. Emscripten is currently selected from the host (`emcc`), not pinned in the repository; the exact toolchain license provenance remains unresolved.
- `make -C native test-native`: passed against unmodified root sources in `LUA_DEBUG` mode.
- Historical clean-checkout qualification (commit `1f2dfb07`): `npm ci` rebuilt dependencies, then `npm run release:check` passed with 128 Vitest tests and 60 Playwright journeys. Its benchmark and bundle measurements are historical; use the dated candidate evidence above for the current release.

## v1.0.0 Candidate Progress

- Final committed candidate `9ca8496f`: `npm ci && npm run release:check` **passed from a fresh detached Git worktree on 2026-12-28**; this is local preview qualification, not a production-host test.
  - WASM: bridge smoke, runtime transitions, 14 chapter examples, 49 runnable investigations + 2 source-only declarations, and 13 runnable independent checks passed.
  - Vitest: **41 files / 234 tests passed**; native clean-overlay smoke passed (4 VM steps, nested Proto, result 12, syntax-error path); TypeScript and production build passed.
  - Playwright: **89 passed, 0 failed, 0 retries**, one worker, installed Chrome, 6.0 minutes. Includes all 14 chapter journeys at 1440×900 and 730×705 and a separate check of every source-only lesson stop; per-chapter results were written to `test-results/chapter-viewports-{1440x900,730x705}.json`. Also includes 1280×800 Machine journeys, editor debounce, pause/recovery, unavailable storage and deployed notices.
  - Worker compile-to-Proto: **10 samples**, mean **5.980 ms**, max **14.600 ms**, below 15 ms. The browser user agent reported HeadlessChrome 159; viewport 1440×900. A five-run follow-up produced 50 further samples, all passing: per-run means 5.210–5.610 ms and maxima 7.900–12.700 ms. The 14.600 ms full-suite maximum remains reported; production-host measurements are still needed.
  - Numeric-loop benchmark: 10,000 VM steps and actions; 40,002 hooks; 0.1012 ms/step; checkpoint cadence 64, retained limit 8, 148 evictions; baseline 16,777,216 B, retained 134,217,728 B, peak 150,994,944 B. Six reverse targets, three repetitions each, all state-equivalent; latest medians/ranges are available in generated `benchmarks.json`.
  - Render benchmark (1440×900, Chrome trace): single-step 20 samples, React commit median/max 2.1/2.5 ms, frame median/max 2.178/2.447 ms, paint median/max 2.246/3.835 ms, raster median/max 1.079/5.510 ms. Timeline scrub 17 samples, commit median/max 1.5/2.6 ms, frame median/max 1.799/1.995 ms, paint median/max 1.429/2.159 ms, raster median/max 0.513/0.807 ms. The report records action sample counts and aggregates; a per-frame visible-pane inventory and explicit over-budget-frame count remain to be added for full PERF-004 evidence.
  - Deployment inventory: 10 files; **649,984 bytes / 634.8 KiB** using the release accounting convention (gzip level 9 for uncompressed files; shipped `.gz` source asset counted once at shipped bytes; divisor 1,024). `npm audit`: 0 vulnerabilities; release verifier passed; root Lua diff and outside-`viz` status empty.
- Release environment: macOS 27.3.1 (arm64, Apple M2), Node.js v24.16.0, npm 11.13.0, Google Chrome 159.0.8154.113, Emscripten 7.0.5-git selected from host. `npm ci` and the full gate passed in a clean detached worktree at `9ca8496f`; REL-011 local clean-qualification is closed for this candidate.
- **Decision: not approved.** New local evidence now joins all 85 opcode rows to explicit guide entries and records the `OP_TFORLOOP` header/handler discrepancy; it adds replay equivalence across baseline/checkpoint boundaries, same-step GC actions, replay supersession and divergence, plus a genuine-WASM Chapter 06 metamethod negative control. The shipped notice includes Emscripten’s two license texts and the Node.js/musl notices identified by upstream. Broader helper-level opcode semantic review, all replay interruption semantics, other REL evidence gaps, target-machine performance qualification, exact generated-output provenance, and owner acceptance of the license inventory remain unresolved. Human product acceptance is outstanding.
- Before v1.0.0 approval: close every cited evidence gap, resolve or explicitly accept the generated-runtime license provenance, complete performance qualification, and obtain human acceptance. A `lab-preview-*` deployment is separate from and does not satisfy those release gates.

## First Pages preview qualification (2026-12-28)

- The preview was built from `2ad59f55`. `lab-preview-*` tags deploy a visibly marked review build after functional checks and a non-blocking compile diagnostic; `lab-v*` tags require full qualification and `Approval status: approved`.
- Environment: Debian 13 arm64, mixed Cortex-A55/A76 host; Node.js 26.15.1, npm 11.21.3, Chrome 159.0.8154.112, Emscripten 3.1.69. This differs from the earlier Apple M2 / Emscripten 7.0.5-git qualification environment.
- `npm ci`: passed; 172 packages audited, zero reported vulnerabilities.
- `npm run test:wasm`: passed (WASM bridge, runtime transitions including replay equivalence/interruption/divergence, 14 chapters including the Chapter 06 fallback negative control, 49 runnable investigations, and 13 runnable independent checks).
- `npm test`: passed (41 files / 234 tests, coverage inventory, native overlay smoke).
- `make -C native test-native`: passed against original Lua sources.
- Production builds passed both with the default root base and with `PAGES_BASE_PATH=/lua/`; `npm run verify:pages` confirmed all 11 deployed assets and service-worker precache paths. A local `/lua/`-mounted Chrome smoke test confirmed the PREVIEW badge, successful WASM execution, no page or request errors, and service-worker scope `/lua/`.
- Preview functional qualification: `npm run test:wasm`, `npm test` (41 files / 234 tests), and `make -C native test-native` all passed. The updated third-party-notice browser test passed.
- Full browser suite: **88 passed, 1 failed**. The only failure was the compile-to-disassembly performance assertion; 10 samples measured mean **9.570 ms**, max **40.600 ms**, against the unchanged 15 ms maximum. All 88 other browser journeys passed.
- A targeted compile run earlier measured mean **8.840 ms**, max **29.800 ms**; both measurements remain failures against the unchanged threshold.
- `npm run benchmark:render`: failed. With the prototype-transfer optimization and expanded frame evidence, single-step commit max / browser-frame max / median paint were **11.900 / 15.496 / 15.895 ms**, with 43/142 measured frames at or above 4 ms; timeline-scrub values were **12.300 / 18.624 / 16.202 ms**, with 40/82 frames at or above 4 ms.
- `npm run verify:release` is not qualified: compile and render evidence fail their unchanged thresholds. Do not reinterpret these measurements as passes; qualify on the intended release class or optimize and remeasure.
- `lab-preview-v1.0.0-review1` deployed to [GitHub Pages](https://blair1306.github.io/lua/) after the repository allowed preview tags on the `github-pages` environment. See [workflow run 52213051351](https://github.com/blair1306/lua/actions/runs/52213051351).

## Machine redesign preview

- The redesigned Machine includes persistent dark/light themes and keyboard-resizable desktop panes, captured instruction effects and control-flow links, a contextual inspector, and searchable keyboard commands. Explore groups the compiler, memory, GC, and C reference tools; Learn includes the subsystem map and a full chapter index.
- This preview uses the same distribution notices and preview gates as `review1`. The performance thresholds and v1.0.0 approval policy are unchanged.

## Final review candidate

### Clean qualification at `f5f7542f` (2026-12-28)

- Clean checkout, `npm ci`, native and WASM tests, then `npm run release:check` on the Linux arm64 qualification board (Chrome 159, Debian Emscripten 3.1.69). Passed: 236 unit tests, native and WASM fixtures, 96 browser tests including compile-to-disassembly, zero audit vulnerabilities, and `verify:release`.
- Compile (10 scalar samples): mean 2.210 ms, max 7.400 ms; limit 15 ms.
- Single-step render (20 steps, 140 frames): median commit 9.000 ms, max commit 13.700 ms; median browser frame 10.709 ms, max 13.762 ms; median paint 11.419 ms. No frame reached 16.67 ms or 33.33 ms.
- Timeline scrub (17 scrubs, 88 frames): median commit 8.700 ms, max commit 16.000 ms; median browser frame 13.050 ms, max 19.244 ms; median paint 9.935 ms. Five frames reached 16.67 ms; none reached 33.33 ms.
- Local runtime hashes from this clean build, which uses the local toolchain rather than the pinned CI SDK, so they are not deployment evidence: `luaviz.js` `1e543311b392874ea1c783b17747b760cd63a1510c2c611b59d4b002e8d33204`, `luaviz.wasm` `a7c8cb24ec847b89829997fb8dbe317208f7db7233681d20afa062536c7a3abf`.
- Maximum-frame samples vary between runs on this board. Earlier qualification runs reached 36.5 ms in a scrub sample; that is why repeated runs are required before production sign-off.

### Review 9 deployment (`b4adf515`, 2026-12-28)

[`lab-preview-v1.0.0-review9`](https://github.com/blair1306/lua/actions/runs/52308087734) deployed successfully. Live checks confirmed the preview badge, offline stepping after service-worker activation at 390×844 and 1440×900, and byte-for-byte notice files. Runtime hashes from the CI build: `wasm/luaviz.js` `d3e5a4aa2c9233753609c62ad86c9b255f3038b52110808aa1d87b240528f6bb`; `wasm/luaviz.wasm` `4a567a7a2d27878dd19508a0f62ca6e1b676bd2aa9a94deaa6175d07638fcb64`. Its render gate predates the 60 FPS target and does not qualify `f5f7542f`.

Owner sign-off (2026-12-28): the product owner reviewed preview `lab-preview-v1.0.0-review10` (`ed2f1ce5`, run [52313420605](https://github.com/blair1306/lua/actions/runs/52313420605)) and approved v1.0.0 for production. The approved decision covers the revised render thresholds (60 FPS median target, 30 FPS maximum) and the reporting-only deployment-size policy. Production qualification runs in CI for the `lab-v1.0.0` tag; its artifact and live verification are recorded separately.

### Review 8 deployment checks (2026-12-28)

[`6ff5a793` / review8](https://github.com/blair1306/lua/actions/runs/52287520031) deployed successfully as a preview. Initial live offline reloads intermittently returned `ERR_INTERNET_DISCONNECTED`. The original probe could finish before a controller existed. After explicitly waiting for `navigator.serviceWorker.ready` and an activated controller, six fresh sessions returned HTTP 200 via the service worker. Ten more fresh sessions (five 390×844 touch, five 1440×900 desktop, Chrome emulation) reloaded offline and advanced to step 1. The strengthened local offline chapter test passed three independent runs. This verifies installed offline behavior; disconnecting before installation finishes is unsupported.

All three deployed notice files matched the checkout byte for byte. Live runtime SHA-256 values:

- `wasm/luaviz.js`: `043033529e9cf5d0e74c815cfdf3f5db517ea4d3bdaa06e21902bc54778b5690`
- `wasm/luaviz.wasm`: `9372c9979b34eaa1a00b1e1523b00028c0c6e0bef114727112481369bfe228bd`

The owner supplied the [deployment evidence](https://github.com/blair1306/lua/actions/runs/52287520031/artifacts/18048230952) after the unauthenticated download returned HTTP 401. Both live hashes match `wasm-sha256.txt`. The SDK identifies Emscripten 7.0.5 at `8a4769663e53a3b44b1da03809cb079b45e032a4`. The map lists `libc.a`, `libc_optz.a`, `libclang_rt.builtins.a`, `libemcc.a`, `libemmalloc.a`, and `libstubs.a`. The compiler builtins correspond to the LLVM notice; the Emscripten and musl notices accompany the runtime and libc. Each chapter report contains 14 distinct passing chapters in order at its declared viewport (1440×900 and 730×705). This comparison applies to review8 only; rebuilds require fresh evidence.

### ARM board optimization measurements

Same Linux arm64 board (four Cortex-A55 and four Cortex-A76 cores), Chrome 159, Debian Emscripten 3.1.69, preview builds. The pre-change build was `b627b8e0`. The compiler test used ten scalar programs. The 1440×900 Machine trace used five warm-up steps, 20 measured steps and 17 scrubs. These runs compare work on this board only. The older M2 measurements used another revision and toolchain.

| Metric, ms | Before | Optimized |
| --- | ---: | ---: |
| Compile mean / max | 5.78 / 11.10 | 2.58 / 8.80 |
| Step frame median / max | 12.275 / 16.932 | 11.040 / 13.697 |
| Scrub frame median / max | 12.674 / 22.673 | 11.108 / 19.379 |
| Step / scrub median paint | 14.242 / 14.486 | 12.958 / 8.600 |
| Step / scrub maximum commit | 11.8 / 11.0 | 12.2 / 19.2 |

The compile sample was taken after the WASM and worker changes. Rendering still fails the 4 ms gate: 22 step frames and 34 scrub frames at or above budget. Maximum commit times regressed in this run. Do not use these results to qualify another device or production build.

### Qualification and publication

- Scope: freeze the Machine, Explore and Learn features for v1.0.0. The last UX pass adds a collapsible Machine history panel and groups phone sharing and appearance controls under **More**.
- Qualification: use a clean checkout of the tagged candidate. Preserve the browser results for all 14 chapters at both standard viewports; the phone smoke covers stepping, history, the More menu, and reuse of the local workspace. Retain the pinned CI build and notice asset as distribution evidence. Earlier review results are historical.
- Functional baseline (`eb5b275e`, 2026-12-28, Linux arm64, Chrome 159): clean install, TypeScript and Pages build, 236 unit tests, original and overlay native smoke, WASM fixtures and runtime transitions, and dependency audit passed. The functional browser run passed 95 tests, including all 14 chapters at both viewports, source-only behavior, replay, persistence, sharing, offline, and interruption recovery. The compile-latency test was excluded. Separate packaged Pages smoke passed across eight viewport sizes from 360×800 to 1920×1080, including offline stepping at 390×844 and 1440×900. This baseline predates only the companion license assets, their browser assertions, and the Pages evidence upload.
- Emscripten provenance: GitHub Actions pins SDK `7.0.5` (emsdk release `0c579737e35d4ae5609d3984dbda51ac113f7dff`, Emscripten source tag commit `8a4769663e53a3b44b1da03809cb079b45e032a4`). The matching upstream license identifies MIT/NCSA alternatives, the Node.js path helper and the bundled musl libc. The shipped notice records these sources. The review8 archive comparison is recorded above. Owner review of the notice inventory remains open; local runs using Debian `emcc` are a separate toolchain.
- A local Debian Emscripten 3.1.69 link map (`-Wl,-Map,<path>`) identified members of `libc.a`, `libc_optz.a`, `libcompiler_rt.a`, `libemmalloc.a`, and `libstubs.a`. The deployment now includes the full musl copyright and LLVM compiler-rt license files from the pinned upstream source. Use the Pages run’s `lua-lab-deployment-evidence` artifact (exact SDK version, WASM link map and runtime hashes, plus both chapter reports) for the artifact-specific comparison.
- Production still requires all active performance gates. Preview diagnostics do not qualify a production build.
- Owner review: on desktop and a real phone, step through table aliasing; open a changed object, rewind and explicitly restore a saved replay target; open a guided chapter; reopen offline after one successful online visit. Check both themes, and that a shared link asks before executing or replacing local work. Record acceptance against the exact candidate in this file.
- Publication: after full production qualification and explicit owner sign-off, publish `lab-v1.0.0` through the Pages workflow. Smoke-test `/lua/`, including the absence of the preview badge, live WASM stepping, offline reopen and upgrading an existing preview tab. Publish the changelog and the verified Pages artifact with the GitHub release.
- Rollback: rerun the deployment workflow for the previous known-good Pages tag to restore its artifact. Keep existing tags immutable. Verify the serving URL and service-worker update after rollback.

## Known Limitations

- `generated/cSources.json.gz` is an exact lossless byte-pair-encoded source container, not gzip of the plain JSON object. Update `scripts/bundle-c-sources.mjs` and `src/engine/sourceBundle.ts` together; the decoder is part of the tested browser load path.
- Source compression uses `node-zopfli` when installed, with 7-Zip, Python zlib and Node zlib fallbacks.
- Runtime transitions intentionally bound transition payloads (48 changes/hooks) and history retention (4096 changes / 8192 events); older data reports unavailable, partial or gapped rather than inventing observations. Logical object diffs follow live register windows and open upvalues; deeper unreferenced mutations remain available as trace events.
- Stops are instrumented events and verified VM actions, not arbitrary C statement stepping.
- `liolib.c`, `loslib.c`, `loadlib.c`, `linit.c` selection code and debug-library registration/entry points (`ldblib.c`) are reviewed from source only because the sandbox bridge links/registers only base, math, string, table, UTF-8 and coroutine libraries; package, host I/O/OS and `debug` registration are unavailable.
- Coverage reviews are an agent-authored technical review with source-hash locks and passage rationales, not independent human sign-off. Re-review changed files and deliberately run `npm run review:locks`.
- The offline service worker requires a secure context (localhost or HTTPS) and one online visit to install; first-ever load cannot occur offline.
- Browser acceptance requires installed Google Chrome (`channel: "chrome"`), and host suspend can interrupt long browser runs as noted above.
- The render benchmark combines React commit/layout timing with Chrome trace metrics: `ProxyMain::BeginMainFrame` for the full renderer frame lifecycle including paint, plus `Paint` and `RasterTask` task durations. Median commit, median browser frame and median paint must be at or below 16.67 ms (60 FPS target); maximum commit and maximum browser frame must be below 33.33 ms (30 FPS floor). Isolated paint and raster task durations are reported for transparency. GPU/compositor wall time outside the renderer is not independently instrumented.
- **Owner decision (2026-12-28):** the former 4 ms per-frame render budget is replaced by the 60 FPS median target and 30 FPS maximum above. The 15 ms compile limit and the deployment-size reporting policy are unchanged. The owner also directed that qualification use the current ARM SBC rather than comparisons with earlier hardware. Earlier results measured against 4 ms remain historical and are not requalified under this decision.
