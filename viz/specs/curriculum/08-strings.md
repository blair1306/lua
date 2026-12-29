# 08 · Strings

## CUR-08 — When do equal strings share an object?

**Entry:** Chapters 03–04. Read `TString` and its storage macros in `lobject.h` alongside `lstring.c`.

1. Construct two equal short strings at runtime and keep both live. Follow `luaS_newlstr`, `internshrstr`, the seed, hash bucket, chain comparison and reuse. Observe a new entry and a subsequent hit. Explain resizing and resurrection of a matching dead short string. Compare lengths at and just above `LUAI_MAXSHORTLEN` (default 40 bytes).
2. Trace a repeated C string through `luaS_new`'s cache probe and possible fallthrough to `luaS_newlstr`. Compare a cache set with a string-table bucket. Show why a cache miss can still find an interned object.
3. Compare two independently constructed 64-byte strings. Inspect `shrlen`, `u.lnglen`, contents, lazy hashing and equality. Follow regular `LSTRREG`, fixed external `LSTRFIX` and allocator-managed `LSTRMEM` paths through `luaS_newextlstr`, `luaS_normstr` and release. Link to Chapter 01's buffer transfer. Label caller-dependent paths with their actual build availability.

**Invariant:** Content equality, interning and cache reuse are different observations. Storage ownership depends on the representation.

**Independent check:** Keep `string.rep("ab", 32)` and `string.rep("abab", 16)` in separate locals and compare them. Why can their object addresses differ?

**Hint:** Follow the length branch after both builders finish.

**Answer criteria:** Cite the allocation path in `luaS_newlstr` and the length/content comparison in `luaS_eqstr`. Verify equal 64-byte contents and distinct live object addresses in one run. Explain why comparing two references to one literal would not demonstrate independent allocation.
