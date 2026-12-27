# Lua Internals Lab — Release notes

## 1.0.0 release candidate — 2026-12-27

Proposed first stable release of the browser-based Lua 5.5.1 source-reading and execution workbench. This candidate is not yet published.

### Highlights

- Open an editable Lua program beside its compiled bytecode, then step through real VM instructions, registers, frames, objects, and observed changes.
- Inspect historical evidence without silently moving live execution; reverse execution and compare source, bytecode, and runtime state.
- Explore the original C implementation and a 14-chapter guided curriculum with runnable investigations.
- Save work locally, export/import workspaces, and preview shared programs before explicitly compiling them.
- Reopen the installed application offline after its first successful online visit in a secure context.

### Scope and limitations

- The sandbox opens the base, math, string, table, UTF-8, and coroutine libraries. Host I/O, operating-system access, dynamic loading, and the debug library are not available.
- Some source-only paths are explained rather than executed because the browser runtime intentionally omits those capabilities.
- Offline use requires HTTPS or localhost and a prior online visit that completes service-worker installation.
- Runtime history and transition payloads are bounded; older or unavailable evidence is reported as such rather than reconstructed.
- VM event stops are instrumented events, not arbitrary C-statement stepping.

### Qualification

The release candidate passed `npm run release:check`: 234 unit/component tests, 83 browser journeys across 1440×900, 1280×800, and 730×705, WASM and native checks, dependency audit, performance benchmarks, and release verification. See [RELEASE.md](RELEASE.md) for detailed measurements and criteria.
