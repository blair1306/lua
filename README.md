# Lua Internals Lab

**Live site: [blair1306.github.io/lua](https://blair1306.github.io/lua/)**

Lua Internals Lab is a browser workbench for seeing how Lua 5.5.1 works underneath the language. Paste a program, step through its execution, and follow values through registers, call frames, objects and the original C implementation. At every stop the interface answers three questions: where execution is paused, what just changed, and which operation caused it.

The lab runs this repository's Lua 5.5.1 sources in WebAssembly, using an instrumented build overlay. The root C sources, headers and makefile stay unchanged, so every observation comes from the real runtime rather than a JavaScript model of it.

## What you can do

- **Machine:** step by VM instruction, Lua line, runtime event or GC action, and reverse each one. Follow the highlighted source, bytecode, registers, upvalues and object changes.
- **Explore:** view compiler output, object memory, the collector's reachability, and the original C implementation side by side with the running program.
- **Learn:** read the Map of Lua and fourteen guided chapters. Each chapter uses the same tools available for any program.

The site works offline after one online visit and runs as a static page with no backend.

## Repository layout

- `viz/`: the lab, a React and TypeScript single-page app built with Vite. It includes the WebAssembly overlay, tests, specifications and release records.
- `viz/specs/`: normative specifications, including the [interface ergonomics specification](viz/specs/interface-ergonomics-v1.1.md).
- `viz/RELEASE.md`: release qualification records. `viz/CHANGELOG.md`: release notes.
- The Lua 5.5.1 sources at the root (`*.c`, `*.h`, `makefile`, `manual/`, `testes/`) are unchanged upstream sources.

## Run locally

Requirements: Node.js 20.19+ and npm, plus `make`, a C compiler and Emscripten.

```sh
cd viz
npm ci
npm run dev
```

See [`viz/README.md`](viz/README.md) for test commands, the release checks and the build.

## Releases

Releases are published through the GitHub Pages workflow on `lab-v*` tags. The latest release is [v1.1.1](https://github.com/blair1306/lua/releases/tag/lab-v1.1.1).

## About Lua

Lua is a lightweight, embeddable scripting language. Official releases and documentation are at [Lua.org](https://www.lua.org/). The upstream development repository's issue and mailing-list policy still applies: please do not send pull requests for Lua itself; report issues to the [Lua mailing list](https://www.lua.org/lua-l.html).
