# Lua 5.5.1 Interactive Virtual Machine — Specification

## 1. Overview & Goals

### 1.1 Purpose
Build a reversible Lua 5.5.1 machine in the browser. A user can paste a Lua program, step through its execution, and follow a value through registers, stack frames and objects. At every stop the interface must answer three questions: **Where is execution paused? What just changed? Which operation caused it?**

**Audience.** Assume familiarity with Lua. A user needs no C knowledge to operate the machine, understand the path an instruction took, inspect a shared object or reverse a mutation. An implementer can inspect the same observation down to its bytes and original C expression.

**Three levels of detail, one execution:**

| Level | What the user sees | How to reach it |
|---|---|---|
| **Machine** | Lua, bytecode, the current operation, typed values, calls, objects, references and changes over time | Default workspace |
| **Internals** | Instruction bits, raw tags, addresses, stack slots, allocation layout, collector metadata and bytes | Expand the selected instruction, value, frame or object |
| **Implementation** | Original C files, headers, macros and captured C events | **View implementation** on the selection, or open **Reference** |

**Guide** is an optional companion for learning to read Lua's implementation (§6). Its fourteen chapters use the same machine and inspection tools available to arbitrary programs. No machine feature requires chapter selection, a lesson fixture or progress through a course.

### 1.2 Hard Constraints & Non-Goals
- **Clean Overlay (Zero Root Source Mutation)**: `git diff` across the root Lua 5.5.1 files (`/*.c`, `/*.h`, `/makefile`) MUST remain completely empty. All instrumentation is applied to build-time copies inside `viz/native/build/src/` (gitignored) using C `#line` directives so `__FILE__` and `__LINE__` match the unmodified root files verbatim.
- **100% Authentic Lua 5.5.1 Semantics**: No JavaScript re-simulation of Lua execution, hashing, table layout, or garbage collection. Every pointer, byte, tag, bucket, and state transition rendered in the UI comes from the `wasm32` Lua 5.5.1 runtime.
- **Zero Backend**: Pure static SPA (React + TypeScript + Vite) in `viz/`, deployable to any static host and runnable offline.
- **mGBA-Like Light Theme, Zero Light Pollution**: Flat, matte, high-density desktop utility aesthetic—no drop shadows, glowing borders, gradients, glassmorphism, neon accents, or decorative animations.

---

## 2. Visual & Interaction Specification ("mGBA Light")

### 2.1 Surface & Color Tokens
All surfaces use matte, paper/desktop-utility grays and crisp `1px solid` hairline borders modeled after Qt desktop hardware debuggers (mGBA Disassembler / Memory Viewer / I/O Viewer).

| CSS Variable | Hex | Purpose |
|---|---|---|
| `--bg-chrome` | `#F3F3F0` | Top toolbar, pane headers, inactive tabs, status bar |
| `--bg-surface` | `#FFFFFF` | Primary data grids, disassembly table, hex dump, C source view |
| `--bg-subtle` | `#EAEAE5` | Line/address gutters, table column headers, bitfield headers |
| `--bg-selected` | `#E4E9F2` | Selected row / selected heap block / active tree item |
| `--border-hairline` | `#CCCCCA` | Pane splitters, table gridlines, bitfield cell dividers |
| `--border-strong` | `#8E8E8A` | Active focus border, struct boundary outlines |
| `--ink-primary` | `#181816` | Primary monospace data, code, hex bytes, register values |
| `--ink-secondary` | `#575753` | Comments, ASCII column, byte offsets, type labels |
| `--ink-muted` | `#8A8A84` | Zeroed memory (`00`), unused stack capacity, disabled controls |
| `--ink-link` | `#1D4ED8` | Clickable memory pointers (`@0x00104a0`) and C symbol links |
| `--state-pc-bg` | `#FFF3BF` | Live Lua line, PC row and corresponding captured C location when open (`2px solid #B45309` left indicator) |
| `--state-write-bg` | `#FCE8E6` | Bytes, registers, or struct fields written on last step (ink `#991B1B`) |
| `--state-read-bg` | `#E8F0FE` | Bytes, registers, or struct fields read on last step (ink `#1E3A5F`) |
| `--state-alloc-bg` | `#E6F4EA` | Heap block allocated on last step (ink `#137333`) |
| `--state-free-bg` | `#F1F3F4` | Heap block freed/swept on last step (strikethrough ink `#7F1D1D`) |
| `--state-bp` | `#B91C1C` | Gutter breakpoint marker (solid `8x8` square) |

#### Heap Tile Map Drafting Palette
- **By-Type Mode** (flat fills with `1px solid` darker border):
  - `TString`: `#DCE8F5` (short) / `#B9D2EE` (long/external)
  - `Table` header: `#F6E6CC` | `Table` inverted array block: `#F2D4A7` | `Node[]` hash block: `#EAD0B3`
  - `Proto`: `#E3DDF2`
  - `LClosure` / `CClosure`: `#D7ECE2`
  - `UpVal`: `#F5DCE8`
  - `lua_State` / `StackValue[]`: `#E2E8CE`
  - `Udata`: `#E5E5E0`
- **By-GC Mode**:
  - `WHITE0`: `#FFFFFF` fill, solid `#8E8E8A` border
  - `WHITE1`: `#F6F6F3` fill, dashed `#8E8E8A` border (distinguishes `currentwhite` from `otherwhite` dead objects during sweep)
  - `GRAY`: `#C4C7CC` fill, solid `#374151` border, corner list tag (`G`, `GA`, `W`, `E`, `AW`)
  - `BLACK`: `#27272A` fill, `#FFFFFF` label ink
  - **Generational Age Badge**: `N` (`G_NEW`), `S` (`G_SURVIVAL`), `O0` (`G_OLD0`), `O1` (`G_OLD1`), `O` (`G_OLD`), `T1` (`G_TOUCHED1`), `T2` (`G_TOUCHED2`).

### 2.2 Typography, Density & Motion Rules
- **Monospace Font**: `'SF Mono', 'JetBrains Mono', 'Menlo', monospace` at `11.5px` (`line-height: 16px`), `font-variant-numeric: tabular-nums`. Used for all addresses, hex bytes, registers, opcodes, bitfields, Lua code, and C source.
- **UI & Guide Font**: `-apple-system, BlinkMacSystemFont, 'Inter', sans-serif` at `12px` (`line-height: 18px`).
- **Motion Policy**: Instantaneous state updates (`0ms` transitions) when stepping—matching native hardware debuggers (`mGBA`, `x64dbg`, `gdb -tui`) with zero pulsing or glowing effects.
- **Universal Pointer Linking**: Every address (`@0x...`) rendered anywhere in the UI is clickable and focuses that address in the RAM Tile Map, Hex Dump, and Typed Struct Overlay.

### 2.3 Machine workspace and navigation
**First visit.** Open **Machine** with the editable Lua example from §2.5, compiled and ready for the first step. Show its actual bytecode immediately. Wait for an explicit execution action. Keep chapter navigation, C files, header pins and lesson commentary out of the default layout and primary toolbar.

**Returning users.** Restore the local draft and layout; offer to resume a saved investigation. Show any saved replay target separately from the live position. Direct links open an isolated preview. Opening, restoring or switching views never runs code, seeks or replaces a draft.

**Controls.** Group Restart, Step back, Step forward, Run/Pause, speed and breakpoints together. Use one step-unit selector, initially **Instruction**, with **Lua line**, **Captured event** and **GC step** available. Label explicit GC actions separately from ordinary execution. Keep the active thread, function, Lua line, PC and run status visible when applicable. On completion or error show the actual outcome.

**Desktop layout.** Use five resizable areas: Lua editor, instructions, frames and registers, current operation, and object memory. Keep the panes in place while stepping. The timeline and bottom inspector span the workspace. This sketch shows the references immediately before `b.x = 100`; the object label and decoded instruction display are illustrative.

```text
+-----------------------------------------------------------------------------------+
| Lua 5.5.1   Machine   Compiler   Memory   GC   Reference   Guide      Open  Share |
| Restart    <   >   [Instruction]    Run    Speed    Breakpoints      Paused :3    |
+--------------------------+-----------------------------+--------------------------+
| Lua                      | Instructions                | Call stack / Registers   |
|   local a = { x = 42 }   | ...                         | main                     |
|   local b = a            |   MOVE      R1 R0           | R0  a   table #1         |
| > b.x = 100              | > SETFIELD  R1 "x" 100      | R1  b   table #1         |
|   return a.x             |   GETFIELD  R2 R0 "x"       |                          |
|                          +-----------------------------+                          |
|                          | Next: store 100 in R1["x"]  |                          |
+--------------------------+-----------------------------+--------------------------+
| Objects      a (R0) ----+                                                         |
|                         +----> Table #1   x: integer 42                           |
|              b (R1) ----+                                                         |
+-----------------------------------------------------------------------------------+
| Timeline     -------------------o-----------------------    Previous / Next event |
| Changes    Watches    Events    Console    Raw memory                             |
+-----------------------------------------------------------------------------------+
```

**Views.** Compiler focuses on compilation and prototypes, Memory on objects and storage, and GC on reachability and collection. Reference opens the C reader. Guide opens the Map of Lua or a saved passage. Keep the active program, breakpoints, execution position, selection and history across views. Loading a lesson fixture is a separate explicit action that preserves the user's program (§5.6–5.7).

Retain saved layouts (`Default Debugger`, `Compiler Focus`, `Table & RAM Focus`, `GC Focus`, `Guided Reading`). `Default Debugger` uses the Machine layout. In Guided Reading, give original C 50–60% of desktop width, Lua above bytecode on the left, and registers and callers on the right. Keep commentary inline, lesson navigation visible and the bottom inspector switchable among Explanation, Memory, Structures, Trace and Console.

**Narrow layout.** At 730 × 705, keep execution controls, position and the latest change visible. Collapse side panes into keyboard-accessible tabs. Preserve focus, selections, scroll offsets and lesson progress. Scroll long lines and wide tables locally. Provide a keyboard-navigable list equivalent for each diagram. Distinguish execution, inspection and changes by text or shape as well as color.

### 2.4 Keyboard Shortcuts
| Key | Action |
|---|---|
| `F10` / `s` | Step VM Opcode (`vmfetch`) |
| `F11` / `m` | Advance to the next verified C trace event |
| `Shift+F10` / `l` | Step Lua Source Line |
| `b` | Step Backward (1 Micro-Op; `Shift+b` = 1 VM Opcode) |
| `g` | Step Garbage Collector (`singlestep`) |
| `Space` | Run / Pause continuous clock |
| `[` / `]` | Toggle pinned `lobject.h` / `lstate.h` reference drawers |

Shortcuts apply when the workbench owns focus. Preserve normal editing and dialog behavior. Provide button equivalents, visible keyboard focus and a keyboard alternative to every context menu.

### 2.5 First interaction: follow a shared table

```lua
local a = { x = 42 }
local b = a
b.x = 100
return a.x
```

1. Step until `b` is in scope. Show two register bindings leading to **one** table, with `x: integer 42`. Selecting either binding focuses that same table and highlights both references.
2. Step the store. Keep the table selected and show `x: integer 42 → integer 100` on the object and in **Changes**. Identify `b.x = 100` and the executed instruction as the cause. Both registers still contain the same reference.
3. Reverse the store. Restore `42`, both references and the instruction boundary. Step forward again and finish. Show the returned integer `100`.
4. Replace `local b = a` with `local b = { x = 42 }`. Two objects with equal contents now appear. Only `b.x` changes; the result is `42`.

These interactions must work with Guide and Reference closed. All names, relationships and changes come from the user's compiled program and live run. The example uses ordinary editor and debugger behavior throughout.

### 2.6 Execution, inspection and history

- **Execution cursor.** Mark the next instruction at a paused VM boundary. Show the last completed operation and its effects separately. At a captured event inside an instruction, identify the enclosing instruction and mark the operation in progress. A terminal state has no next instruction.
- **Inspection cursor.** Selecting a different instruction, prototype, caller, suspended coroutine or object changes only the inspection context. Keep the live location visible, distinguish the selection and offer **Return to execution**. Never attach live register values to an unrelated frame or PC.
- **Changes.** Show typed before/after values, changed references, calls, returns, allocations, frees and control transfers for the selected transition. Link each change to its cause and subject. For a line step, group the constituent instructions in execution order. A long seek identifies its destination and the adjacent transition shown.
- **Watches.** Pin a local, upvalue, object or table field. Show its history, jump to a previous or next recorded change, or **Run until changed**. Identify a change of binding separately from mutation of the referenced object. Show when a local goes out of scope or an object is freed. Inspection must never invoke Lua code, including metamethods, or keep an object alive.
- **Events.** Filter the timeline by subject or event kind, including calls, returns, tail calls, coroutine transfers, errors, upvalue closes, metamethods, allocations, resizes, barriers and GC phases. Browsing a record leaves execution in place. **Go to event** explicitly seeks to that occurrence. Show the available history range and gaps.

---

## 3. Clean-Overlay Build & WebAssembly Engine (`viz/native/`)

### 3.1 Clean-Overlay Source Pipeline (`viz/scripts/prepare-overlay.mjs`)
1. Reads the unmodified Lua 5.5.1 core and standard library C/H files from the repository root (`lapi.c`, `lauxlib.c`, `lbaselib.c`, `lcode.c`, `lcorolib.c`, `lctype.c`, `ldblib.c`, `ldebug.c`, `ldo.c`, `ldump.c`, `lfunc.c`, `lgc.c`, `llex.c`, `lmathlib.c`, `lmem.c`, `lobject.c`, `lopcodes.c`, `lparser.c`, `lstate.c`, `lstring.c`, `lstrlib.c`, `ltable.c`, `ltablib.c`, `ltm.c`, `lundump.c`, `lutf8lib.c`, `lvm.c`, `lzio.c`, and all `*.h`).
   - Excludes standalone executables (`lua.c`, `onelua.c`, `ltests.c`) and host OS/filesystem libraries (`liolib.c`, `loslib.c`, `loadlib.c`), providing deterministic sandboxed `print` / `warn` hooks in `bridge.c`.
2. Writes copied files into `viz/native/build/src/` (gitignored).
3. Applies anchor-verified source overlays to inject `VIZ_TRACE_*` macros into target functions.
4. **Line-Number Preservation Rule**: Immediately after every injected trace statement, the generator emits:
   ```c
   #line <exact_original_root_line_number> "<original_filename.c>"
   ```
   This guarantees `__FILE__` and `__LINE__` reported by every trace event correspond 1:1 to the unmodified C files in `/Users/zhen/work/lua/`.
5. If any expected anchor string fails to match, `prepare-overlay.mjs` exits non-zero with file and anchor diagnostics.

### 3.2 WebAssembly Toolchain & Compilation Flags
- **Compiler**: Emscripten (`emcc`) targeting 32-bit WebAssembly (`wasm32`).
- **Why `emcc`**: Lua's protected execution (`ldo.c` `luaD_rawrunprotected` via `LUAI_TRY` / `LUAI_THROW`) requires working `setjmp`/`longjmp` across C call frames, which Emscripten supports cleanly in WASM.
- **Flags**:
  ```text
  -Oz -std=gnu99 -DLUAVIZ=1
  -I viz/native -I viz/native/build/src
  -s WASM=1
  -s MODULARIZE=1 -s EXPORT_ES6=1
  -s INITIAL_MEMORY=16777216 -s ALLOW_MEMORY_GROWTH=1
  -s EXPORTED_RUNTIME_METHODS=['HEAPU8','HEAPU32','UTF8ToString','stringToUTF8']
  ```
- **Outputs**: `viz/src/wasm/luaviz.js` and `viz/src/wasm/luaviz.wasm`.

### 3.3 Self-Describing ABI Metadata Contract (`viz_get_abi_json`)
In `wasm32`, pointers and `size_t` are `4` bytes while `lua_Integer` (`long long`) and `lua_Number` (`double`) are `8` bytes. To prevent any hardcoded offset bugs, `bridge.c` exports `const char *viz_get_abi_json(void)` returning Clang-computed `sizeof` and `offsetof` values at startup:

```json
{
  "ptrSize": 4,
  "structs": {
    "TValue": { "size": 16, "fields": { "value_": 0, "tt_": 8 } },
    "StackValue": { "size": 16, "fields": { "val": 0, "tbclist_delta": 10 } },
    "GCObject": { "size": 12, "fields": { "next": 0, "tt": 4, "marked": 5 } },
    "TString": { "size": 32, "fields": { "extra": 6, "shrlen": 7, "hash": 8, "u": 12, "contents": 16, "falloc": 20, "ud": 24 } },
    "Table": { "size": 32, "fields": { "flags": 6, "lsizenode": 7, "asize": 8, "array": 12, "node": 16, "metatable": 20, "gclist": 24 } },
    "Node": { "size": 32, "fields": { "i_val": 0, "key_tt": 8, "next": 12, "key_val": 16 } },
    "Limbox": { "size": 8, "fields": { "lastfree": 0 } },
    "Proto": { "size": 88, "fields": { "numparams": 6, "flag": 7, "maxstacksize": 8, "sizeupvalues": 12, "sizek": 16, "sizecode": 20, "sizelineinfo": 24, "sizep": 28, "sizelocvars": 32, "sizeabslineinfo": 36, "linedefined": 40, "lastlinedefined": 44, "k": 48, "code": 52, "p": 56, "upvalues": 60, "lineinfo": 64, "abslineinfo": 68, "locvars": 72, "source": 76 } },
    "UpVal": { "size": 32, "fields": { "v": 8, "u": 16 } },
    "LClosure": { "size": 20, "fields": { "nupvalues": 6, "gclist": 8, "p": 12, "upvals": 16 } },
    "CClosure": { "size": 32, "fields": { "nupvalues": 6, "gclist": 8, "f": 12, "upvalue": 16 } },
    "CallInfo": { "size": 40, "fields": { "func": 0, "top": 4, "previous": 8, "next": 12, "u": 16, "u2": 28, "callstatus": 32 } },
    "lua_State": { "size": 128, "fields": { "status": 7, "top": 8, "l_G": 12, "ci": 16, "stack_last": 20, "stack": 24, "openupval": 28, "tbclist": 32, "base_ci": 48, "nci": 100 } },
    "global_State": { "size": 760, "fields": { "GCtotalbytes": 8, "GCdebt": 12, "GCmarked": 16, "strt": 24, "l_registry": 40, "nilvalue": 56, "seed": 72, "currentwhite": 83, "gcstate": 84, "gckind": 85, "allgc": 92, "sweepgc": 96, "finobj": 100, "gray": 104, "grayagain": 108, "weak": 112, "ephemeron": 116, "allweak": 120, "tobefnz": 124, "fixedgc": 128, "survival": 132, "old1": 136, "reallyold": 140, "tmname": 168, "mt": 268, "strcache": 304, "mainth": 736 } }
  },
  "constants": { ... }
}
```
*(Exact numbers above are illustrative; runtime JSON uses actual `sizeof`/`offsetof` emitted by `bridge.c`.)*

### 3.4 Complete C Instrumentation Hook Matrix

| Category | Target File & Function | Hook Mechanism | Recorded Micro-Event Payload |
|---|---|---|---|
| **RAM / Heap** | `lmem.c` via `lua_newstate(viz_alloc, ud)` | Built-in `lua_Alloc` callback (`lmem.c:206` passes `LUA_T*` tag in `osize` when `ptr == NULL`) | `ALLOC(new_ptr, size, lua_tag)`, `REALLOC(old_ptr, new_ptr, osize, nsize)`, `FREE(old_ptr, osize)` |
| **VM Fetch** | `lvm.c`: `vmfetch()` & `vmcase(op)` | Macro hook in `lvm.c` | `VM_OP(L, ci, pc, instr, opcode, base, top, c_line)` |
| **Instruction effects** | `lvm.c` dispatch, arithmetic helpers, stores and fallback paths | Capture executed branches and accesses in the overlay; correlate with the next boundary or interruption | Executing thread/frame, operation occurrence, operand source, actual destination, branch outcome and successor when known |
| **Calls & Stack** | `ldo.c`: `luaD_precall`, `luaD_poscall`, `luaD_pretailcall`, `luaD_reallocstack`, `luaD_throw` | Overlay trace | `CALL_PUSH`, `CALL_POP`, `TAILCALL`, `STACK_REALLOC(old_base, new_base, new_size)`, `ERR_THROW(status)` |
| **Upvalues & TBC** | `lfunc.c`: `luaF_findupval`, `luaF_closeupval`, `luaF_newtbcupval`, `poptbclist` | Overlay trace | `UPVAL_OPEN(upv, stk_slot)`, `UPVAL_REUSE(upv)`, `UPVAL_CLOSE(upv, val_addr)`, `TBC_MARK(stk_slot, delta)`, `TBC_CLOSE(stk_slot)` |
| **Coroutines** | `ldo.c`: `lua_yieldk`, `resume` | Overlay trace | `CORO_YIELD(from_L, nyield)`, `CORO_RESUME(to_L, nargs)` |
| **Strings** | `lstring.c`: `internshrstr`, `luaS_newlstr`, `luaS_new`, `luaS_resize` | Overlay trace | `STR_HASH(hash, bucket)`, `STR_INTERN_HIT(ts)`, `STR_INTERN_NEW(ts, kind)`, `STRCACHE_PROBE(set, hit)`, `STRT_RESIZE(old_sz, new_sz)` |
| **Tables** | `ltable.c`: `luaH_newkey`, `luaH_resize`, `rehash`, `computesizes` | Overlay trace | `TAB_MAINPOS(t, mp_idx)`, `TAB_BRENT_MOVE(t, old_idx, free_idx)`, `TAB_CHAIN_LINK(t, mp_idx, free_idx)`, `TAB_REHASH(t, old_asize, new_asize, old_hsize, new_hsize)` |
| **Metamethods** | `ltm.c`: `luaT_gettm`, `luaT_gettmbyobj`; `lvm.c`: `luaV_finishget`, `luaV_finishset`, `luaT_trybinTM` | Overlay trace | `TM_FAST_MISS(t, tm_bit, flags)`, `TM_LOOKUP(obj, tm_event, found_ptr)`, `TM_CHAIN_HOP(hop_idx, target_ptr)` |
| **Lexer & Parser** | `llex.c`: `llex`; `lparser.c`: `subexpr`, `singlevar`; `lcode.c`: `luaK_code`, `luaK_patchlist`, `discharge2reg` | Overlay trace (enabled during compile phase) | `LEX_TOKEN(tok, line, col, len)`, `PARSE_EXPDESC(stage, expkind, info, freereg, t_jmp, f_jmp)`, `CODE_EMIT(proto, pc, instr)`, `CODE_PATCH(proto, pc, target_pc)` |
| **Symbolic Exec** | `ldebug.c`: `findsetreg`, `getobjname` | Callable diagnostic tracer + runtime error hook | `SYMB_STEP(proto, pc, reg, set_pc_table_snapshot)`, `SYMB_RESULT(kind_str, name_str)` |
| **Garbage Collector** | `lgc.c`: `singlestep`, `propagatemark`, `atomic`, `sweeplist`, `luaC_barrier_`, `luaC_barrierback_` | Overlay trace | `GC_STATE(old_st, new_st, gckind, debt)`, `GC_MARK(gco, old_marked, new_marked, list_id)`, `GC_SWEEP_FREE(gco)`, `GC_BARRIER(parent_gco, child_gco, is_back)` |

---

## 4. Event Ring-Buffer, Memory Diffing & Time-Travel Engine

### 4.1 Binary Trace Record (`VizEvent`, 40 bytes aligned)
Stored inside a dedicated WASM arena outside `lua_Alloc` so tracing never perturbs Lua's heap layout or `GCtotalbytes`:

```c
typedef struct VizEvent {
  uint32_t step_id;            /* monotonic 0..N */
  uint32_t parent_op_step_id;  /* encloses C micro-ops under active VM instruction */
  uint16_t c_line;             /* #line-accurate line in root C file */
  uint16_t lua_line;           /* 1-based Lua source line (0 if N/A) */
  uint16_t pc;                 /* Proto instruction index (0xFFFF if N/A) */
  uint8_t  category;           /* VizCategory enum */
  uint8_t  kind;               /* VizEventKind enum */
  uint8_t  c_file_id;          /* index into static root filename table */
  uint8_t  flags;              /* bit0: has_mem_diff, bit1: has_console_out */
  uint16_t reserved;
  uint32_t L_ptr;              /* active lua_State* */
  uint32_t subject_ptr;        /* primary pointer (Table*, GCObject*, Proto*, etc.) */
  uint32_t aux_ptr;            /* secondary pointer (Node*, UpVal*, target, etc.) */
  int32_t  arg0;               /* event-specific integer payload */
  int32_t  arg1;               /* event-specific integer payload */
} VizEvent;
```

### 4.2 Allocation Ledger & Byte-Level Diff Log
- **Allocation ledger (`VizBlock`)**: Give each allocation a run-local identity and track `{ id, addr, size, lua_tag, alloc_step, free_step }`. Index live blocks by address. Keep the lifetime and relocation history separately so reuse of a freed address creates a distinct identity. Preserve an object's identity when its backing storage changes, e.g. during table resize. Label historical bytes with their capture position.
- **Per-step byte diffs**: Before and after each step, `bridge.c` compares active `L->stack` slots and dirty-flagged tracked allocations, recording compact `{ addr: u32, len: u16, old_bytes, new_bytes }` records. Highlight changed bytes in the Hex Dump and fields in the Struct Decoder. Only recorded accesses can establish a read or a write of an unchanged value.

### 4.3 Checkpointed replay and verified events
- A **C micro-operation** means an instrumented event. Between events the reader can browse arbitrary statements; only captured locations have runtime observations. Distinguish compiler events, VM instruction boundaries, runtime hooks and explicit GC actions. Each has its own position; never infer a hook number from a PC or retained ring length.
- Keep a post-compile baseline. Every 64 VM steps save a bounded checkpoint with the cumulative runtime hook count, VM step, and action history position. Evict older checkpoints under memory pressure. Show the retained range and report missing history. Compiler observations come from the matching compilation.
- For a seek, restore the nearest compatible checkpoint preceding the target, falling back to the baseline. Replay the recorded actions in order. A hook stop must capture the requested occurrence, including when that hook is reached many times in one loop. Cancel superseded requests and discard stale responses.
- Verify the compilation, phase, thread, frame, prototype, PC and event occurrence wherever applicable. Match logical identities across runs; raw addresses belong to one run. Report divergence, unavailable evidence, or budget exhaustion and offer retry or restart. Never substitute the latest available hook. Display only diffs from compatible snapshots and identify gaps or truncation.
- **Infinite-Loop Isolation**: All WASM execution lives in a Web Worker (`luaWorker.ts`), executing in bounded slices (`<= 2,000` micro-steps per tick) so `while true do end` remains smoothly pauseable, scrubbable, and editable.

### 4.4 Execution transitions

The worker associates each observed operation with its before and after positions, thread, frame activation, prototype, PC, occurrence, typed effects and relevant events. Distinguish instructions that complete, enter another frame, suspend, fail or remain in progress. Preserve the association with the initiating operation when a result arrives on return. Multiple visits to one PC and recursive calls must remain distinguishable.

Use these transitions for the operation display, history, changes and watches. Track a local by thread, activation and live range; follow a captured variable through its upvalue identity. Stack growth, frame reuse and address reuse must never silently redirect a watch. Use bounded indexes and paged queries, recovering older observations by verified replay when possible. Report unavailable or partial history explicitly. Discard observations from an incompatible compilation.

---

## 5. Machine views and optional tools

### 5.1 Lua input and single-pass compiler
1. **`[Editor]` Tab**:
   - CodeMirror 6 configured with Lua 5.5 syntax (including Lua 5.4/5.5 `<const>`, `<close>`, and `global` declarations), line numbers, clickable breakpoint gutter, and active execution line shading (`--state-pc-bg`).
   - Hovering or focusing a source line highlights matching bytecode rows. Selecting an instruction reveals its Lua line.
   - Live compile debounce (`150 ms`): show diagnostics on the reported Lua line. Keep the previous valid disassembly clearly labeled stale while the edit is invalid. Prevent stepping stale code. Successful compilation prepares the new chunk and waits for an execution action.
2. **`[Compiler]` Tab** (`llex.c`, `lparser.c`, `lcode.c`):
   - **Token Stream Strip**: Shows lexed tokens with lookahead token highlighted.
   - **`FuncState` & `expdesc` Inspector**: When stepping through the compile phase (`step_id` in `COMPILE` range), displays:
     - Active `FuncState`: `freereg` (scratch register watermark), `nactvar`, `nk`, `pc`, nested `BlockCnt` chain.
     - Active `expdesc` card: `expkind` (`VVOID`, `VNIL`, `VKINT`, `VKFLT`, `VKSTR`, `VLOCAL`, `VUPVAL`, `VGLOBAL`, `VVARGVAR`, `VINDEXED`, `VINDEXUP`, `VINDEXI`, `VINDEXSTR`, `VJMP`, `VRELOC`, `VNONRELOC`, `VCALL`, `VVARARG`), payload union fields, and pending patch lists (`t`, `f`).

### 5.2 Instructions and current operation

Show the operation in terms of named locals, typed operands and their destinations. For example, before `ADD`, show `R0 (a): integer 10` and `R1 (b): integer 20` feeding a possible write to `R2`. After stepping, show the observed result, actual successor and any skipped fallback. If dispatch enters a metamethod, follow the call and show where its result eventually lands. The operand display must also handle constants, immediates, upvalues, variable result ranges and operations with no register destination.

Label decoded effects as possible until verified. Use observed read/write colors only for captured effects. Keep the last operation visible as the PC advances. Selecting an operand focuses its register, constant, upvalue, object or jump target.

1. **`Proto` Tree Header**:
   - Selectable tree of `main` chunk `Proto` and nested `p[0..sizep-1]` child prototypes with summary badges (`numparams`, `isvararg` flags `PF_VAHID`/`PF_VATAB`, `maxstacksize`, `sizecode`, RAM `@0x...`).
2. **Disassembly Grid**:
   - Machine shows the breakpoint gutter, PC, Lua line, opcode and resolved operands. Expanded disassembly shows `BP | PC | Line | Raw Hex | Opcode | Operands | Semantic Annotation`.
   - Left margin renders crisp rectilinear jump connectors for `OP_JMP`, `OP_FORPREP`, `OP_FORLOOP`, `OP_TFORPREP`, `OP_TFORLOOP`, and 1-instruction conditional skips (`OP_EQ*`, `OP_LT*`, `OP_LE*`, `OP_TEST*`, `OP_LFALSESKIP`, and arithmetic `OP_ADD*` skipping `OP_MMBIN*`).
3. **32-Bit Instruction Bitfield Ribbon** (pinned in expanded disassembly):
   - Displays all 32 bits (`31..0`) of the selected/active `Instruction` split into exact Lua 5.5 `OpMode` bit ranges (`lopcodes.h:19-26`):
     - `iABC`: `C[31:24] | B[23:16] | k[15] | A[14:7] | Op[6:0]`
     - `ivABC`: `vC[31:22] | vB[21:16] | k[15] | A[14:7] | Op[6:0]`
     - `iABx`: `Bx[31:15] | A[14:7] | Op[6:0]`
     - `iAsBx`: `sBx[31:15] (unsigned - 65535) | A[14:7] | Op[6:0]`
     - `iAx`: `Ax[31:7] | Op[6:0]`
     - `isJ`: `sJ[31:7] (unsigned - 16777215) | Op[6:0]`
4. **`[K / Upv / Loc]` Sub-Tab**:
   - Tables for `Proto->k[]` constants, `Proto->upvalues[]` (`name`, `instack`, `idx`, `kind`), and `Proto->locvars[]` (`varname`, `startpc..endpc`).

### 5.3 Frames, registers and stack

Start with callers and the current frame's register names, local names when in scope, Lua types and values. Distinguish integer and float, `nil`, unused capacity and unavailable data. Expand the same rows into physical slots. Show arguments becoming callee registers, results reaching the caller, tail calls reusing frames and coroutines retaining separate stacks. Label native frames even with the C reader closed.

Selecting a captured local reveals every known closure sharing its upvalue. Show the open link to its stack slot, then the closed value inside the same upvalue after the frame exits. Keep the selection through closing and subsequent writes.

1. **`[Unified L->stack]` View**:
   - Continuous vertical table of `StackValue` slots from `L->stack[0]` through `max(L->top, ci->top)` (expandable to `L->stack_last` + `EXTRA_STACK`).
   - Left frame gutter draws nested `CallInfo` brackets (`base_ci` $\to$ `ci`), labeling `func` and the current function's **Register Window** `R[0] .. R[maxstacksize - 1]` (`base = ci->func + 1`).
   - Columns: `StackIdx | Frame:Reg | Address | tt_ (hex + tag/variant) | Decoded Value / @Ptr | Local Name`.
   - Right wire gutter renders:
     - **Open `UpVal` pointers** from `L->openupval` into live stack slots (detaching into closed heap `UpVal->u.value` upon `OP_CLOSE` / `OP_RETURN`).
     - **To-Be-Closed (`tbclist`) links** showing `StackValue.tbclist.delta` backward hops from `L->tbclist`.
2. **`[C-API]` Virtual Stack View**:
   - Displays the active `CallInfo` frame using C API indexing: positive (`1..n`), negative (`-n..-1`), `LUA_REGISTRYINDEX`, and `lua_upvalueindex(1..nupvalues)`, plus an interactive `index2value(L, idx)` input box showing how `lapi.c` resolves any integer index.
3. **`[Coroutines]` Thread Switcher**:
   - Lists `mainthread(G)` and all live `LUA_VTHREAD` objects (`status`: `LUA_OK`, `LUA_YIELD`, `LUA_ERRRUN`, stack depth, `nci`) so users can inspect suspended and active coroutine stacks side by side.

### 5.4 Objects, memory and collection

**Object memory.** Start with the selected frame's references and the selected object's immediate neighborhood. Display one node per object with a stable short label, typed contents and named edges. Show aliases, cycles and shared children without duplicating objects. Expand incoming or outgoing references on demand. Keep unrelated objects in place. Selecting an edge identifies both endpoints and its source slot, field, key or capture.

**Tables.** Start with logical keys and values. Expand a key to locate its physical storage. During insertion show the observed main position, collision, displacement or chain link, and any resize with the old and new layouts. Preserve selection by table and key across storage changes. Distinguish a raw entry from a value supplied by `__index`.

**GC.** Follow a selected object from allocation through changes in reachability, marking, barriers and reclamation. Show a verified retaining path from a root when available. Distinguish strong references, weak keys and values, conditional ephemeron edges and collector bookkeeping links. Show finalization separately from freeing. A partial graph or an object's color alone cannot establish unreachability.

**Expanded inspectors:**

1. **`[Heap Map + Hex/Struct]`**:
   - **Canvas Heap Tile Map**: Renders all `VizBlock` allocations in address order with `By Type` or `By GC` flat palettes, marking last-step reads (`--state-read-bg`), writes (`--state-write-bg`), allocations (`--state-alloc-bg`), and frees (`--state-free-bg`).
   - **16-Column Raw Hex Dump**: Virtualized viewer over `wasmMemory.buffer` (`Address | +0..+F hex | ASCII`), synchronized with the selected heap block or pointer. Hovering a field in the Struct Decoder outlines its exact bytes in the Hex Dump.
   - **Typed C Struct Overlay**: Renders field offsets, byte widths, raw hex, and decoded Lua semantics for `TValue`, `TString`, `Table`, `Node`, `Proto`, `LClosure`, `CClosure`, `UpVal`, `Udata`, `CallInfo`, `lua_State`, and `global_State`.
2. **`[Table Lab]` Sub-Inspector (`ltable.h`, `ltable.c`)**:
   - Visualizes any selected `Table @ 0x...` accurate to **Lua 5.5.1**:
     - **Inverted Array Block** centered on `t->array`:
       `[Value(asize-1)] ... [Value(1)] [Value(0)] | [uint32 lenhint] | [Tag(0)] [Tag(1)] ... [Tag(asize-1)]`
       showing how `getArrVal(t, k)` indexes backward (`t->array - 1 - k`) while `getArrTag(t, k)` indexes forward (`(lu_byte*)t->array + sizeof(unsigned) + k`).
     - **Hash Part (`Limbox` + `Node[]`)**: Displays `getlastfree(t)` (when `lsizenode >= 3`), `dummynode` indicator (`BITDUMMY` in `flags`), every `Node` slot (`i_val`, `key_tt`, `next`, `key_val`), each key's ideal `mainposition`, and rectilinear `next` collision arrows—highlighting **Brent's displacement** whenever an existing non-main-position occupant is evicted to a free slot.
     - **`flags` Metamethod Negative Cache**: 6 individual bit cells (`TM_INDEX`, `TM_NEWINDEX`, `TM_GC`, `TM_MODE`, `TM_LEN`, `TM_EQ`) showing `1 = known absent` vs `0 = maybe present` + `BITDUMMY`.
3. **`[strt]` String Interning Sub-Inspector (`lstring.c`)**:
   - Shows `G(L)->seed`, `G(L)->strt` (`size`, `nuse`, bucket chains `hash[0..size-1]`), `G(L)->strcache[53][2]`, and short-string inline `contents` (`shrlen >= 0`) vs long/external strings (`LSTRREG = -1`, `LSTRFIX = -2`, `LSTRMEM = -3`).
4. **`[GC Lists]` Garbage Collector Sub-Inspector (`lgc.c`, `lgc.h`)**:
   - Displays the 9-stage `gcstate` state-machine strip (`GCSpropagate` $\to$ `GCSenteratomic` $\to$ `GCSatomic` $\to$ `GCSswpallgc` $\to$ `GCSswpfinobj` $\to$ `GCSswptobefnz` $\to$ `GCSswpend` $\to$ `GCScallfin` $\to$ `GCSpause`), `gckind` (`KGC_INC`, `KGC_GENMINOR`, `KGC_GENMAJOR`), `GCtotalbytes`, `GCdebt`, `GCmarked`, `currentwhite`, and clickable object chains for `allgc` (partitioned by `survival`, `old1`, `reallyold` markers and `sweepgc` cursor), `gray`, `grayagain`, `weak`, `ephemeron`, `allweak`, `finobj`, `tobefnz`, and `fixedgc`.
5. **`[Debug]` Symbolic Execution Sub-Inspector (`ldebug.c`)**:
   - Interactive frontend for `getobjname(p, lastpc, reg, &name)` / `findsetreg`: select any `(Proto, lastpc, reg)` (auto-populated whenever a runtime error occurs) and scrub `pc = 0 .. lastpc` to watch Lua's abstract interpreter track which instruction last wrote each register to reconstruct variable/field/method/global names for tracebacks.

### 5.5 Reference — C source and pinned headers
- **View implementation**: Expose this action for instructions, types, fields and events through selection controls and a keyboard-accessible context menu. Open the corresponding original definition, dispatch case or captured event. Identify which kind of location is shown. Opening and closing Reference preserves the machine's position, selection, layout and focus. Stepping never opens Reference automatically.
- **Bundled Root C Codebase**: Build script `viz/scripts/bundle-c-sources.mjs` packages all root `*.c` and `*.h` files plus a symbol definition map (`struct`, `typedef`, `#define`, functions $\to$ `{ file, line }`).
- **Execution Cursor Sync**: With the reader open and **Follow Execution** enabled, scroll to and highlight the matching captured `(c_file, c_line)` in `--state-pc-bg`. Label a static dispatch link separately when no C event is available.
- **Pinned `lobject.h` & `lstate.h` Tabs**: Reader toolbar toggles keep `lobject.h` and `lstate.h` open in split sub-panes or instant-switch tabs with preserved scroll offsets.
- **Inline commentary**: Place an expandable explanation immediately after its anchored passage. Preserve original source text, numbering, search results, selection and copy behavior. Expanding one passage keeps its first line in view. Each explanation names the implementation question, the relevant invariant and a linked next use or definition. Collapse all commentary for independent reading.
- **Guided reading and execution**: Distinguish the selected source location and instruction from the live program counter. Mark each stop as **Read source** or **Run to event**. Reading leaves the VM unchanged; execution runs or replays to a verified state. Report an unmatched stop instead of displaying unrelated trace data.
- **Verified navigation**: Resolve source anchors from the bundled Lua 5.5.1 sources by file, symbol, and matching text, validating anchors during the build. Back restores the prior file, selection, and scroll position. Manual browsing suspends automatic following until resumed.
- **Macro comprehension**: Clicking a macro opens its original definition and call-site argument substitution. Nested calls expand one level at a time with parameter bindings preserved. Label substitutions as explanatory, guard against cycles, and flag unsupported preprocessing constructs.
- **Observed versus derived data**: Label observed runtime values, decoded operands, and explanatory pseudocode separately. Derive register addresses from the matching frame and ABI. Show a C local only when instrumented at that location. Link operands to their stack slot, `TValue` fields, and bytes. Compare snapshots bracketing the same dynamic instruction.
- **Source-only passages**: When browser WASM cannot faithfully exercise a path, identify the missing facility, build flag or platform condition. Walk through the actual branch and its effects. Disable execution for that passage and show the reason. Never fabricate a trace or require a native exercise.

### 5.6 Guide — investigation controls

| Action | Required behavior |
|---|---|
| Previous / Next passage | Move the reading cursor only. Show the target file, symbol, stop type and position in the investigation. At a required execution stop, Next waits for verified evidence. |
| Load example | Identify the fixture and preserve the active Machine draft, breakpoints and position separately. Switching to a fixture requires an explicit action; returning to the user's program offers replay if necessary. |
| Run to event | Separate button naming the target and whether it will replay. Permit a prediction first. Stop at the requested occurrence and show the matching observation. A breakpoint, cancellation, error or timeout reports the actual stop and leaves the required evidence pending. |
| Inspect / Back | Follow a symbol, field, byte range or pointer without advancing execution. Return to the prior reading location with the original expansion state. |
| Step / Reverse | Move the VM independently. Show when the live position differs from the lesson target. Keep earlier evidence labeled with its capture position; offer explicit replay to return. |
| Edit example | On the first edit fork a separate experiment. Preserve the fixture, lesson stop, verified position, breakpoints and notes. Keep the edit, including invalid Lua, in the experiment. Subsequent edits stay there. Never overwrite another draft silently. |
| Return to lesson | Restore the reading position. If the original VM is unavailable, offer explicit replay to the saved stop. Keep the experiment available separately. |
| Restart | Reset only the active run, observations and current investigation cursor. Preserve drafts, notes, bookmarks and completed investigations. |

### 5.7 Local workspace and reading notes

- Save the independent Machine draft, breakpoints and layout alongside chapter, passage, completed investigations, reading-check responses, experiment code and replay targets locally. On reopening, restore text and browsing position first. Require an explicit action to run or replay. Revalidate targets against the source and build version.
- Attach plain-text notes and bookmarks to a selected source range or lesson stop. Index them by chapter, subsystem, file and symbol. Support search, edit, delete and navigation back to context. Store source revision, anchor and excerpt; flag ambiguous or missing matches for manual repair.
- Provide versioned local export/import and confirmed **Clear local workspace**. Validate imports before applying them; preview conflicts and preserve existing work on failure. Exclude raw heaps, runtime pointers and trace buffers. Warn when saving fails and offer export. Keep private notes, answers and unrelated drafts out of share links. Preview included code before sharing.

---

## 6. The 14-Chapter Guided Reading Curriculum (Lua 5.5.1)

**Guide entry: Map of Lua.** On first opening Guide, show a layered architecture diagram with a keyboard-navigable text equivalent. Chapter numbers remain stable references for links and citations. All subsystems are directly accessible. Selecting a layer reveals its responsibility, entry points, chapters, files, prerequisites and reading progress. Selecting a connection shows the caller, callee and data crossing that boundary, with links to both ends.

**Reading outcome.** The guide assumes familiarity with C. Start each investigation with a concrete question, show a short passage in its original file, invite a prediction, then check it against execution where available. Trace the result to the decisive expression, branch or invariant. Afterward, the reader should be able to locate the code in an unmodified checkout, follow the control or data flow across files and explain the behavior using the original identifiers.

| Layer | Question and entry points | Chapters | Source ownership |
|---|---|---|---|
| Libraries and embedding | How does a C host expose functions and exchange values? Start at `luaL_openlibs`, library registration and `index2value`. | 01, 02, 11 | `linit`, `lualib`, `lauxlib`, `lapi`, `lua.h`, `lbaselib`, `lmathlib`, `lstrlib`, `ltablib`, `lutf8lib`, `lcorolib`, `ldblib`, `liolib`, `loslib`, `loadlib` |
| Loading and compilation | How does `lua_load` turn a stream into a closure? Compare source parsing, dumping and binary loading. | 13, 05 | `lzio`, `lctype`, `llex`, `lparser`, `lcode`, `ldump`, `lundump`, `lopcodes`, `lopnames` |
| Execution and debugging | How does `luaV_execute` fetch instructions, change frames, yield, unwind and reconstruct names? | 06, 07, 12 | `lvm`, `ljumptab`, `ldo`, `ldebug` |
| Values and objects | How do tags, strings, tables, closures and metamethods implement dynamic behavior? | 03, 08, 09, 10, 07 | `lobject`, `lstring`, `ltable`, `lfunc`, `ltm` |
| State, allocation and collection | What is shared, what is per thread, and how does Lua keep objects alive? | 04, 14 | `lstate`, `lmem`, `lgc`, `llimits`, `luaconf`, `lprefix` |

File stems include all matching `.c` and `.h` files. The lower layers serve several callers. Distinguish calls, ownership and references in the map legend. **Trace an example** overlays the selected program's route through these layers. Distinguish source relationships from verified events. For example, the addition lesson should show how compilation produces a `Proto`, how the VM reads it, and how a result reaches a stack slot. Selecting a node opens the corresponding passage; returning preserves the route.

**Complete source reading.** Each chapter must account for every major function in its target files, including paths the example never takes. For each function, explain its role, its callers, the state it depends on or changes, and where control goes next. Identify paths covered by source reading alone. Shared files can link to coverage in another chapter.

**Independent reading check.** End each chapter with a fresh example that changes a relevant condition. Ask the reader to select one or more decisive C ranges as citations and write a short explanation. Initially hide commentary, hints, automatic jumps to the answer, and the worked explanation. Keep ordinary source search and navigation available. Reveal hints and the answer separately on request. The answer cites the original source, explains the decisive condition and shows how to verify the result. Preserve the reader's response alongside it. The reader marks the check complete or revisits a passage; there is no automatic grade.

Chapter references:

| Ch | Target Files | Reading Focus & Lua 5.5.1 Notes | Interactive Workbench Lab |
|---|---|---|---|
| **01** | `lmathlib.c`, `lstrlib.c` | External C API basics (`luaL_check*`, `lua_push*`, `luaL_Buffer`), then string pattern matching, captures and backtracking (`str_find_aux` / `match`). | Step `math.sin`, `math.max`, and `string.reverse("hello")` with `[C-API]` stack view active. Compare a successful capture with a failed match. |
| **02** | `lapi.c`, `lua.h`, `luaconf.h` | How C API calls map onto internal structures via `index2value`, pseudo-indices (`LUA_REGISTRYINDEX`, `lua_upvalueindex`), and `api_check`. | Probe positive, negative, registry, and upvalue indices live in the `index2value` resolver. |
| **03** | `lobject.h` *(Pin Open)* | `Value` union, `TValue` `tt_` tag layout (`bits 0..3` base tag, `bits 4..5` variant such as `LUA_VNUMINT`/`LUA_VNUMFLT`, `bit 6` `BIT_ISCOLLECTABLE`), `StackValue`, `CommonHeader`. | Inspect raw `wasm32` hex bytes and tag bits of all 9 basic types + variants side by side. |
| **04** | `lstate.h` *(Pin Open)* | Per-thread `lua_State` vs shared `global_State`, `CallInfo` doubly-linked list and `callstatus` bits, `StkIdRel` pointer/offset union. | Explore `G(L)` startup graph (`mainth`, `l_registry`, `strt`, `mt[]`, `tmname[]`, `allgc`). |
| **05** | `lopcodes.h`, `lopcodes.c` | 32-bit instruction encoding. *5.5 Note*: 7-bit opcodes (85 total), 6 formats (`iABC`, `ivABC`, `iABx`, `iAsBx`, `iAx`, `isJ`), `k` bit flag, excess-$K$ signed fields, `OP_EXTRAARG`. | Toggle and compare bitfields across `ADDI`, `LOADK`, `NEWTABLE`+`EXTRAARG`, `EQI`, and `JMP`. |
| **06** | `lvm.c` *(Pass 1)* | `luaV_execute` main loop (`vmfetch`, `vmdispatch`), register window macros (`RA`, `RB`, `RC`), fast-path numeric ops skipping `OP_MMBIN*`, `Protect()` state-saving macros. | Step a numeric `for` loop (`OP_FORPREP` / `OP_ADDI` / `OP_FORLOOP`) watching register diffs. |
| **07** | `ldo.c`, `lfunc.c` | `luaD_precall` / `luaD_poscall`, `OP_TAILCALL`, `luaD_reallocstack` (`StkIdRel` relocation), `UpVal` open-to-closed lifecycle, `LUAI_TRY` exceptions, coroutines, `<close>` `tbclist`. | 3 presets: (a) escaping closure closing `UpVal`, (b) `coroutine.yield`/`resume`, (c) `pcall` + `<close>` unwind. |
| **08** | `lstring.c` | Short-string interning (`<= 40` bytes) in `G(L)->strt`, hash seed, `strcache[53][2]`. *5.5 Note*: inline short `contents` vs `-1/-2/-3` regular/fixed/external long strings. | Compare RAM addresses & `TString` layouts of duplicate short strings vs duplicate 64-byte long strings. |
| **09** | `ltable.c`, `ltable.h` | Hybrid array + hash table, `dummynode`, `Limbox.lastfree`, chained scatter table with **Brent's variation**, `rehash` optimal power-of-2 sizing. *5.5 Note*: **inverted `Values | lenhint | Tags` array** eliminating `TValue` alignment padding. | Step through Brent's collision displacement in `luaH_newkey` and trigger `rehash` on mixed integer/string keys. |
| **10** | `ltm.c` + `lvm.c` *(Pass 2)* | Tag methods (`TMS`), `Table->flags` fast negative cache, `luaV_finishget`/`finishset` `__index` table-chain loop (`MAXTAGLOOP`), `OP_MMBIN*` fallback execution. | Trace `v1 + v2` (`OP_ADD` $\to$ `OP_MMBIN` $\to$ `__add`) and `Table->flags` invalidation on `setmetatable`. |
| **11** | `lapi.c` *(Pass 2)* | Re-read with full context: write barriers in C API mutations, `lua_next` iteration across array and hash parts, `lua_pcallk` continuation passing. | Step `for k, v in pairs(t)` watching `luaH_next` cross from the inverted array into `Node[]`. |
| **12** | `ldebug.c` | Abstract interpretation (`getobjname` / `findsetreg`) deducing variable/field/method names for error tracebacks. *5.5 Note*: 5.1's `luaG_checkcode` verifier was removed in Lua 5.2; symbolic execution remains for diagnostics. | Trigger `local t = {}; t.missing()` and step `findsetreg` forward from `pc = 0` to watch `"field 'missing'"` emerge. |
| **13** | `lparser.c`, `lcode.c`, `llex.c` | Single-pass recursive-descent compiler (`chunk` $\to$ `statlist` $\to$ `subexpr`) emitting register bytecode directly via `expdesc` and jump patch lists. *5.5 Note*: `VGLOBAL` explicit `global` declarations & `VVARGVAR` named vararg tables. | Step compilation of `local x = a and b or c` token-by-token in the `[Compiler]` `expdesc` timeline. |
| **14** | `lgc.c`, `lgc.h` | Incremental tricolor mark-and-sweep (`WHITE0`/`WHITE1`, `GRAY`, `BLACK`) + **Generational mode** (`G_NEW`..`G_OLD`), `grayagain`, forward vs backward write barriers, ephemeron tables, `__gc` finalizers. | Drive a full GC cycle via `[GC Step>]` and mutate a `BLACK` table with a new string to watch `luaC_barrierback_` move it to `grayagain`. |

### 6.1 Chapter 06 Reference Lesson — Why Does Addition Skip an Instruction?

```lua
local a = 10
local b = 20
local c = a + b
return c
```

The first complete guided walkthrough must connect all three levels of execution:

1. Read the `+` token in `llex.c` and its binary-operator mapping in `lparser.c`.
2. Find the arithmetic instruction and fallback emission in `lcode.c`. Locate both in the compiled `Proto` and link them to line 3.
3. Follow `luaV_execute`, `vmfetch`, operand decoding in `lopcodes.h`, and dispatch to `vmcase(OP_ADD)` in `lvm.c`.
4. Pause before `ADD`. Decode operands A, B, and C. Inspect both integer operands (10 and 20) and the destination slot before the write.
5. Expand `op_arith` -> `op_arith_aux`. Follow `vRB`, `vRC`, `ttisinteger`, `ivalue`, `RA`, `l_addi`, and `setivalue`. Ask which instruction executes next and why.
6. Execute `ADD` once. Compare the destination tag, payload, and bytes. Show the observed integer 30 and the actual next PC. Highlight `pc++` in `op_arith_aux` and the skipped `OP_MMBIN` in the disassembly.
7. Follow the emitted return opcode through frame completion and verify the actual return value. Reverse to the `ADD` boundary and repeat.

Each stop must show the original C source and distinguish live runtime observations from explanatory derivations. Steps 1–3 and 5 are reading stops. Step 4 requires **Run to ADD**, step 6 requires one verified VM step, and step 7 requires completion and reverse replay. For this fixture, the successor PC must equal the ADD PC plus two. Confirm the intervening instruction is `OP_MMBIN` in the same prototype.

**Independent check:** Replace the left operand with a table whose `__add` returns 30. Ask whether the same return value implies the same instruction path. The hidden answer must cite the arithmetic guard and fallback dispatch and compare the actual successor PCs.

### 6.2 Coverage inventory and chapter requirements

The release scope is the entire Lua 5.5.1 core, auxiliary API and standard libraries, including headers, internal helpers, conditional implementations and libraries omitted from the WASM executable. The standalone driver `lua.c`, amalgamation wrapper `onelua.c` and test harness `ltests.c` / `ltests.h` are outside required teaching coverage. The file list in §3.1 controls execution only.

1. Generate a revision-specific inventory of every function, type and macro from the original files. Include static helpers, multiline definitions and inactive conditional branches. Key entries by file, kind, name and definition anchor, distinguishing same-name variants. Associate declarations with their definitions.
2. Assign each entry a primary chapter and passage, evidence mode (runnable or source-only), source range and review status. Related helpers can share a passage if it explains each role. Require a reviewed reason for mechanical exclusions such as header guards. A missing browser capability never justifies omitting a symbol.
3. Show counts of reviewed, pending, unresolved and excluded entries per file and subsystem, separately from the reader's personal progress. A source change invalidates affected reviews. The build reports missing, duplicate or ambiguous anchors with file and symbol diagnostics.
4. Each chapter includes an opening question, linked investigations, all assigned source passages, a summary of invariants and an independent check. The chapter table lists entry points and representative labs. The inventory determines completeness.

| Chapter | Required investigation | Fresh example for independent reading |
|---|---|---|
| 01 | Follow argument validation, integer and float library paths, buffers, patterns and captures. | Explain why a near-match fails after a capture. |
| 02 | Resolve positive, negative and pseudo-indices through the current frame. | Explain which index changes meaning after a push. |
| 03 | Follow a value from its constructor to a tag test and payload read. | Distinguish integer `1` and float `1.0` despite numeric equality. |
| 04 | Trace state initialization, registry roots and creation of a second thread. | Determine which state a resumed coroutine shares with its caller. |
| 05 | Connect field widths, signed decoding, opcode metadata and extra words. | Explain why changing a literal changes its instruction encoding. |
| 06 | Complete §6.1 and account for every opcode case, dispatch variant and helper. | Compare integer addition and `__add` as specified above. |
| 07 | Follow calls, tail calls, captures, coroutine suspension, protected errors and closing. | Locate the transition that keeps a captured local alive after return. |
| 08 | Follow short-string interning, cache probes, long strings and external storage. | Explain equal string contents at distinct addresses. |
| 09 | Trace array and hash lookup, collision handling, resize, length and iteration. | Explain where a sparse integer key is found after a resize. |
| 10 | Follow raw hits, misses, event lookup, chained delegation and fallback errors. | Explain why an existing key bypasses `__newindex`. |
| 11 | Connect API mutation, barriers, continuations, library initialization, module loading and host services. | Find the branch that handles a failed module search in `loadlib.c`. |
| 12 | Follow line metadata, hooks, name reconstruction, errors and the debug library. | Explain how a missing method is named in an error. |
| 13 | Follow stream reads, lexical classes, parsing, register allocation, patching and binary chunk I/O. | Locate the jump that prevents evaluation of a short-circuited call. |
| 14 | Follow allocation failure, reachability, sweeping, weak references, barriers and both collector modes. | Identify why an object reachable only through a weak value can disappear. |

---

## 7. Frontend Architecture, Worker RPC & Repository Layout

### 7.1 Directory Structure (`viz/`)

The following is a target organization. The worker owns execution, object lifetimes, transitions and evidence. The UI owns inspection, watches, navigation and local drafts. Machine views operate directly on worker observations independently of the curriculum. The curriculum owns the map, inventory, passages, fixtures and independent checks. The source reader resolves anchors and renders original text with separate annotations. A lesson can request a stop and describe an expected result; only the worker can report what actually happened.
```text
viz/
├── SPEC.md                       # This specification
├── package.json
├── tsconfig.json
├── vite.config.ts
├── index.html
├── scripts/
│   ├── prepare-overlay.mjs       # Clean-overlay copy + #line-accurate trace hook injection
│   └── bundle-c-sources.mjs      # Indexes root *.c/*.h into generated JSON for Reference
├── native/
│   ├── Makefile                  # Runs prepare-overlay.mjs + emcc -> ../src/wasm/luaviz.{js,wasm}
│   ├── luaviz_hooks.h            # Trace macro definitions included into overlay build
│   ├── bridge.h                  # VizEvent, VizBlock, checkpoint & ABI export declarations
│   ├── bridge.c                  # viz_alloc, VM hooks, ring buffer, snapshots, ABI JSON, symbexec API
│   └── build/                    # Gitignored overlay C copies & *.o artifacts
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── styles/
    │   └── mgba-light.css        # Design tokens, 1px hairline layout, tabular monospace resets
    ├── wasm/                     # luaviz.js + luaviz.wasm
    ├── generated/                # Gitignored cSources.json + cSymbols.json
    ├── worker/
    │   ├── protocol.ts           # Typed Worker request/response discriminated unions
    │   └── luaWorker.ts          # Owns WASM instance, checkpoint ring, bounded loop execution
    ├── engine/
    │   ├── abiLayout.ts          # Runtime struct offset registry from viz_get_abi_json()
    │   ├── memoryDecoder.ts      # DataView decoders for Lua 5.5 structs in WASM linear memory
    │   ├── opcodeDecoder.ts      # 85-opcode Lua 5.5 metadata & 32-bit bitfield decoder
    │   └── urlState.ts           # Shareable URL hash compression (#code=...&ch=...&step=...)
    ├── state/
    │   └── workbenchStore.ts     # Active step state, breakpoints, selected address, layout & pins
    ├── components/
    │   ├── Toolbar.tsx
    │   ├── TimelineBar.tsx
    │   ├── EditorPane.tsx
    │   ├── DisasmPane.tsx
    │   ├── OperationPane.tsx
    │   ├── StackPane.tsx
    │   ├── ObjectPane.tsx
    │   ├── ChangesPane.tsx
    │   ├── RamPane.tsx
    │   ├── SubInspectors.tsx
    │   └── CSourcePane.tsx
    └── curriculum/
        └── chapters.ts           # 14 Guided Reading chapters, C deep links & lab presets
```

### 7.2 Web Worker RPC Protocol (`protocol.ts`)
- **Request identity**: Attach a workspace ID, compilation generation and request ID to execution and inspection messages. Reject obsolete replies, including memory reads arriving after a seek. Keep lesson and experiment generations separate.
- **Lesson stop**: Define a stable ID, question, source anchors, stop type, optional prediction prompt, expected evidence and next stop. A runnable stop additionally specifies phase, event selector, occurrence, execution budget and verification predicate. A source-only stop carries a reason. Validate all references before publishing the curriculum.
- **Evidence**: Return a matching stop ID, run identity, capture position, available typed observations and comparison boundaries. Use explicit outcomes for reached, interrupted, unavailable, diverged, failed and budget exceeded. Reading navigation and note editing must never issue execution requests.
- **UI $\to$ Worker Requests**:
  - `RUN_TO_EVENT { stopId, selector, occurrence, budget }` / `CANCEL { requestId }`: Execute or replay in bounded slices; preserve the last verified state on cancellation.
  - `INIT`: Load WASM, return `AbiLayout` + bundled metadata.
  - `LOAD_SCRIPT { code: string, maxInitialSteps: number, traceCompile: boolean }`: Compile chunk and extract the full `Proto` tree. Use zero initial steps for editor compilation and first visit. A positive step budget requires explicit execution consent.
  - `STEP_TO { stepId: number }` / `STEP_DELTA { granularity: 'micro' | 'op' | 'line' | 'gc', direction: 1 | -1 }`: Restore nearest checkpoint, advance to target step, return `StepSnapshot`.
  - `CONTINUE_STEPS { count: number, breakpoints: BreakpointSpec }`
  - `READ_MEMORY { addr: number, length: number }`: Fetch raw slice of `wasmMemory.buffer` for hex scrolling.
  - `INSPECT_OBJECT` / `QUERY_HISTORY`: Request a bounded page of references, retaining paths, changes or events for a specific run, position and subject. Include coverage limits and continuation information. Read-only queries preserve the visible execution cursor.
  - `RUN_UNTIL_CHANGED`: Watch a specific binding, upvalue or field within a bounded, cancellable execution request. Report the actual stop reason, including expiry of the watched subject.
  - `TRACE_SYMBEXEC { protoAddr: number, lastPc: number, reg: number }`: Run `ldebug.c` symbolic execution trace on demand.
- **Worker $\to$ UI `StepSnapshot` Payload**:
  - Verified execution cursor, transition (§4.4), object identities and available history range. Keep large histories and object graphs paged outside the step payload.
  - Current `VizEvent`, active `Proto` + `pc`, decoded `lua_State` threads + `CallInfo` frames + `StackValue[]`, `global_State` summary + GC lists, `VizBlock[]` allocation map, last-step byte read/write ranges, console output up to `stepId`, and focused 4 KB memory window around `subject_ptr`.

### 7.3 Performance & Quality Targets
- **Deployment Size**: Report the exact total compressed size of every deployed asset, including already compressed assets once at their shipped size. This is a reporting metric, not a release threshold; no maximum bundle size is specified.
- **Compile-to-Disassembly Latency**: `< 15 ms` in Worker after `150 ms` editor debounce.
- **Single-Step & Timeline Scrub Render**: `< 4 ms` for the maximum measured React commit and browser frame, and `< 4 ms` for median paint duration, measured independently for stepping and timeline scrubbing in the production build. Record sample counts, visible panes, environment, maxima and over-budget samples; report raster duration diagnostically without treating it as a separate gate. Use virtualized hex/disassembly tables and an HTML5 `<canvas>` heap tile renderer.
- **Root Repo Cleanliness**: Automated check `git diff --exit-code -- ':!viz'` must always pass.

---

## 8. Foundation and Visualization Milestones

The seven numbered foundation milestones below define the original curriculum and workbench delivery sequence. The visualization extension uses `VIS-M6` through `VIS-M10`, the labels from the subsequent machine-visualization roadmap; the `VIS-` prefix distinguishes this workstream from foundation milestone numbers. Both workstreams are part of the product contract.

1. **Milestone 1 — Clean-Overlay WASM Core & Automated ABI/Memory Tests**
   - Build `prepare-overlay.mjs`, `luaviz_hooks.h`, `bridge.c`, and `viz/native/Makefile`.
   - Verify `git status` on root Lua 5.5.1 sources stays untouched.
   - Add headless Vitest suite loading `luaviz.wasm` to validate `viz_get_abi_json()`, `Proto` extraction, `viz_alloc` block tracking against `gettotalbytes(G(L))`, and 64-step checkpoint restore determinism.
2. **Milestone 2 — Interactive Machine**
   - Implement the default Machine layout, separate execution and inspection cursors, operation display, shared object references and reversible changes (§2.3–2.6).
   - Ship live editor $\to$ Lua 5.5 85-opcode disassembler + 32-bit bitfield ribbon + jump arcs, unified `L->stack` & `CallInfo` register windows, `<canvas>` RAM tile map + synchronized hex dump + `TValue`/core struct decoder, synced C source reader with pinned `lobject.h`/`lstate.h`, and forward/backward opcode/line stepping.
3. **Milestone 3 — Sub-Algorithm Micro-Tracing & Hardware Sub-Inspectors**
   - Complete overlay hooks and specialized sub-inspectors for Lua 5.5 `Table` (inverted array + Brent's collision + `rehash` + `flags`), `TString` interning (`strt` + `strcache`), `UpVal` open/close + `<close>` `tbclist` wires, single-pass compiler `expdesc` timeline, `ldebug.c` `findsetreg` symbolic executor, and `lgc.c` incremental/generational `singlestep` + write barriers.
4. **Milestone 4 — 14-Chapter Guided Reading Tour & Shareable Links**
   - Populate all 14 chapter entry points with verified root C line deep-links, Lua 5.5.1 evolution notes, one-click lab presets, keyboard navigation, and URL hash state sharing.
5. **Milestone 5 — Guided Execution and First Complete Source Lesson**
   - Implement the Chapter 06 reference lesson: synchronize Lua source, bytecode, C implementation, registers, and memory observations while separating reading from execution.
   - Support nested macro expansion with argument bindings, clickable C symbols with definition history, and first-class **Read source** versus **Run to event** stops.
   - Acceptance criteria:
     - Unit tests validate source anchors, nested macro substitution, instruction decoding, and separation of selection from execution.
     - WASM tests verify operand values, destination state, the skipped `OP_MMBIN` fallback, returned value, and checkpoint/full-replay equivalence for the fixture.
     - Playwright completes the lesson at desktop and narrow widths, expands a macro and returns, inspects memory, reverses, restarts, and edits the example, asserting visible source and VM state at each stop.
     - Existing 14 chapter examples, native smoke tests, and production build continue to pass. Root Lua sources remain unchanged.
     - Defer additional scripted chapters until this reference lesson passes. Arbitrary C statement stepping and unrestricted C-local inspection remain outside this milestone.
6. **Milestone 6 — Complete the subsystem curriculum**
   - Apply the verified lesson format to all five layers and 14 chapters. Publish an internal coverage report for every required source file and symbol. Review each passage against Lua 5.5.1, including source-only branches. Verify the independent examples differ meaningfully from the guided fixtures.
   - Complete the architecture map, inline commentary, separate experiments, local recovery, searchable notes, bookmarks and self-checks. Validate the full route from a map connection to a cited passage and back.
7. **Milestone 7 — Release: interactive machine and companion curriculum**
   - Require the independent Machine journeys in §8.1. Verify the same execution remains available when opening Reference and Guide.
   - Complete every chapter, required investigation and independent check. Require zero unassigned symbols, unresolved anchors, unreviewed passages or unjustified exclusions. Reviewers must confirm that cited code supports each explanation.
   - Run every runnable fixture against the real WASM build. Verify outputs, event order, frame identity and relevant state changes. Check all 85 opcode descriptions and register effects against `lopcodes.h` and `lvm.c`, including conditional writes, variable ranges and non-register fields. Verify source-only paths explain limitations and cannot display stale execution evidence.
   - Run Playwright journeys for every chapter at desktop size and 730 × 705. Exercise map navigation, inline expansion, keyboard access, hints, citations, self-checks and return to source. Check that reading leaves the VM unchanged and execution cannot silently pass a missed stop.
   - Exercise interrupted replay, trace rollover, invalid edits, experiment isolation, reload without execution, offline use, unavailable storage, workspace export/import, clear and share-link privacy. Verify notes and bookmarks survive navigation and stale anchors are reported.
   - From a clean checkout, rebuild the source index, overlay, WASM and static site. Run unit, native, WASM and browser suites. Record bundle size, latency and checkpoint memory against §7.3, including a 10,000-instruction run and reverse seeks inside and outside the retained checkpoint window. Verify root Lua sources remain unchanged.

### 8.1 Machine visualization extension (VIS-M6–VIS-M12)

These milestones add evidence-backed views to the Machine without replacing the foundation behavior above.

6. **VIS-M6 — Captured instruction playback**
   - Present phases and effects only from a captured runtime transition. Manual phase navigation and automatic playback must remain tied to that transition.
   - Reverse through the runtime history; do not synthesize inverse effects or claim a phase that was not captured. Respect reduced-motion preferences.
7. **VIS-M7 — Interactive heap graph**
   - Navigate observed objects and references by stable runtime identity. Distinguish known edges from missing or truncated evidence.
   - Support keyboard selection and movement as well as pointer interaction; never use color as the only state indicator.
8. **VIS-M8 — Snapshot comparison and divergence**
   - Compare two explicitly pinned snapshots and identify the earliest observed divergence only when ordered, compatible evidence establishes it.
   - Explain scope mismatch, truncation and missing history as unavailable evidence rather than unchanged state.
9. **VIS-M9 — Evidence-backed laboratory workbench**
   - Let the learner explicitly select a laboratory. Show runtime-backed observations alongside static explanations, with provenance kept distinct.
   - Do not infer missing runtime payloads (for example, table rehash detail) from the final state or from a static source description.
10. **VIS-M10 — Comparative program experiments**
    - Let the learner prepare two program variants, make an explicit prediction, and explicitly Step or Run each variant in isolation.
    - Bind evidence to the originating action and derive outcomes only from that variant's captured runtime transitions. Compare completed runs; identify interrupted, failed, truncated or incomplete evidence as unavailable rather than as a result.
     - Report the first supported divergence and the observed differences without implying that correlation proves causation beyond the captured evidence.
11. **VIS-M11 — Machine clarity and viewport acceptance**
    - Keep the current execution position, latest observed change, and follow-latest state distinguishable from historical inspection. Following latest must advance with runtime transitions; manual history selection must pause following until explicitly resumed.
    - Make the editor, register window, object memory, operation summary, and instruction diagram usable at 1440 × 900, 1280 × 800, and 730 × 705 without horizontal page overflow or overlapping diagram labels. Narrow-screen entry must show the Lua editor while retaining visible execution controls.
    - Put the opcode/source line, observed effect, and typed before → after change first in the operation summary. Keep operands, branch paths, causal history, and C implementation reachable as explicit details. Label evidence as unavailable rather than implying an unobserved result.
    - Acceptance tests must exercise all three viewports, the latest-change follow/pause/resume behavior, and the `SETFIELD` → `GETFIELD` causality sequence. Visual review must record pane bounds and identify any remaining clipping or nested-scroll bottleneck; the 1280 × 800 register window must expose useful live rows without forcing page-level overflow.
12. **VIS-M12 — Connected execution story**
    - Connect one selected runtime transition across Lua source, decoded instruction, register window, object memory, and the observed change list using the transition's captured thread, frame, activation, prototype, PC, source line, and stable object identity.
    - Distinguish the live execution cursor from selected historical inspection in every pane. Selecting evidence may navigate inspection but must not seek or mutate execution unless the learner explicitly chooses a seek action.
    - Selecting a captured register or object change must focus the matching register/object and show its recorded before → after values. Selecting an instruction must reveal its source line and observed effects; static decode remains separately labeled as possible rather than observed.
    - Missing, truncated, incompatible, or stale evidence must be shown as unavailable with provenance; never join evidence across mismatched activations, frames, threads, prototypes, or objects.
    - Acceptance tests must follow the shared-table example from `b.x = 100` through its `SETFIELD` write, aliases in registers, the shared heap object, and the following `GETFIELD` read. Historical inspection must leave the live execution step unchanged; explicit seek and reverse must restore the expected value and selection links.

### 8.2 Independent Machine acceptance

Run these journeys against real WASM at desktop size and 730 × 705 with Guide and Reference closed. Enter programs through the ordinary editor. Verify visible state against runtime observations, including after reverse steps. Repeat with changed inputs and local names to rule out fixture-specific presentation.

| Journey | Required visible evidence |
|---|---|
| First visit and shared table (§2.5) | Machine opens ready to step. Two references share one object, the field changes once, reverse restores it, and the independent-table variant returns a different value. |
| Arithmetic and delegation (§6.1) | Both programs return `30`. Show the integer operation skipping `MMBIN` and the other path entering `__add`, including the actual successor and resulting frame changes. |
| Shared capture | Return two closures over one mutable local `x = 0`, one incrementing and one reading. Show one shared open upvalue, its closing on return and writes `0 → 1 → 2`. Reverse across closing and recover the stack link. |
| Table collision and resize | Observe a real collision, displacement and resize. Follow a selected key across the layout change. Reverse the insertion and verify links, keys and values against the prior state. |
| Inspection and history | Browse another prototype and a suspended thread while paused. Verify the live PC and frame stay fixed. Find a previous field change, seek explicitly, then run until it changes again. Reused storage must not inherit a watch. |
| Collection | Inspect a strongly held object also referenced by a weak value. Remove the strong path, drive collection and distinguish weak-entry clearing from actual reclamation. A pinned inspector must not retain the object. |

Separately open **View implementation** from a paused instruction, follow a definition, visit **Guide → Map of Lua**, then return to Machine. Verify unchanged program text, breakpoint set, execution position, selected object and history. Repeat the first-visit flow using only the keyboard.

### 8.3 Entry-point decision and companion requirements

The requested change from a source-reading workbench to a directly operable VM replaces “Map of Lua opens on first visit” with “Machine opens on first visit; Map of Lua opens on first entry to Guide.” This lets a Lua programmer inspect a program immediately while preserving the source-reading curriculum. The default five areas now include the current operation and object memory. C source remains available through Reference and Guided Reading.

For this revision, §2.3 governs first entry and the default layout wherever the [v1 companion specifications](specs/README.md) differ. Retain `MAP-001` for Guide entry, `UI-002` for Guided Reading and `UI-003` for the Machine layout. Repeat `AC-MAP` from Guide and `AC-LAYOUT` from Machine, alongside §8.1. Earlier map-first browser evidence does not verify this revision.
