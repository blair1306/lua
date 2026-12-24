# 07 · Calls, closures and unwinding

## CUR-07 — What survives when a frame returns, yields or unwinds?

**Entry:** Chapters 04 and 06. Follow `OP_CALL`, `OP_TAILCALL` and return forms into `ldo.c` and `lfunc.c`. Provide separate escaping-closure, coroutine and protected-close presets.

1. Compare a Lua call with a C callback. In `luaD_precall`, a Lua call returns the prepared `CallInfo *`; the normal C path executes through `precallC` and returns `NULL`. Trace `luaD_poscall` and result movement. Contrast `luaD_pretailcall`'s separate return convention and frame reuse. Trigger stack growth and follow `luaD_reallocstack`'s pointer corrections.
2. Have two closures capture one local. Follow `luaF_findupval`, `newupval`, reuse and `luaF_closeupval`. Compare the open pointer and closed `u.value` before and after the parent returns. Confirm both closures see subsequent updates.
3. Yield 41, resume and return 42. Follow `lua_yieldk`, `lua_resume`, `resume` and `unroll`. Compare caller and suspended stacks. Verify that debugger pauses preserve both program transfers.
4. In `pcall`, create two `<close>` locals and raise an error. Follow `luaF_newtbcupval`, `luaD_throw`, the protected boundary, `luaF_close` and `poptbclist`. Verify reverse closing order, the error supplied to handlers and protected return status. Compare normal exit.

**Invariant:** A reference to a captured local can outlive the frame. Closing changes the backing storage while preserving the shared upvalue's identity.

**Independent check:** A factory returns a reader and an incrementer sharing a local initially equal to 5. Call the incrementer after return, then the reader. Where does the reader obtain 6?

**Hint:** Follow the upvalue's `v` pointer before and after closing.

**Answer criteria:** Cite capture reuse, the copy and pointer redirection in `luaF_closeupval`, and the later upvalue read. Demonstrate a shared closed object rather than a lingering live parent slot.
