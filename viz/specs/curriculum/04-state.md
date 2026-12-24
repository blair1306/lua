# 04 · Threads and global state

## CUR-04 — What belongs to a thread, and what belongs to the Lua state?

**Entry:** Chapter 03. Pin `lstate.h`. Start at `lstate.c:lua_newstate` and follow initialization into `f_luaopen`.

1. Trace initial allocation, `stack_init`, `init_registry`, string and tag-method initialization and protected startup failure. Explore `G(L)`, the main thread, registry, global environment, string table, type metatables, `tmname` and `allgc`.
2. Create a second thread via `lua_newthread`. Compare thread objects, stack boundaries, active frame, open upvalues, status and the shared `l_G`. Follow `CallInfo` previous/next links and explain meaningful `callstatus` bits.
3. Relate `StkIdRel`'s pointer and offset forms to relocation in `ldo.c`. Identify which references must be repaired before stack access resumes. Distinguish thread ownership from a value reachable through both stacks.

**Invariant:** Each thread has its own execution stack and active call chain. Threads of one state reach the same `global_State`.

**Independent check:** A coroutine yields a table, its caller mutates a field, and the coroutine reads the field after resumption. Which identities and values should match across the two stacks?

**Hint:** Follow the table pointer and `G(L)` separately.

**Answer criteria:** Cite `lua_newthread`, `G`, and the stack/value transfer path. Demonstrate different thread and stack identities, a shared global state and aliasing of the same table. Explain why shared global state alone would not make two independently created tables identical.
