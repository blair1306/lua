# 09 · Tables

## CUR-09 — Where does Lua store a key after a collision or resize?

**Entry:** Chapters 03 and 08. Start with `Table` and `Node` in `lobject.h`, then read `ltable.h` and `ltable.c`.

1. Compare an empty table with a dense sequence and mixed string/integer keys. Follow `luaH_getint` and hash lookup. Map Lua key 1 to zero-based array position 0. Locate the reversed `Value` storage, central length hint and forward tags via `getArrVal` and `getArrTag`. Contrast a missing entry with a live false value.
2. Inspect dummy-node state, `Limbox`, `haslastfree` and free-position selection. Follow `luaH_newkey` into `insertkey`. Demonstrate both branches: the resident occupies its own main position, or a displaced resident must move. Verify original and new ideal positions, predecessor link, relative offsets and key/value preservation.
3. Drive a mixed-key insertion to `rehash`, `computesizes` where applicable and `luaH_resize`. Record old/new capacities and actual locations. Select collisions from runtime-observed positions; never depend on a fixed seed or simulate Lua hashing in JavaScript.
4. Compare `luaH_getn` with the length hint on dense and sparse tables. Trace `findindex` and `luaH_next` across both storage regions. Explain sequence borders and why hash order is unsuitable as a language guarantee.

**Invariant:** The lookup path must still reach every surviving key after movement. An integer key need not reside in the array.

**Independent check:** Set key 1000000 to `"far"` in an empty table, then insert keys 1 through 32. Where does the original key live after the observed resize?

**Hint:** Compare the key with the observed array capacity before reading any array bytes.

**Answer criteria:** Cite `rehash`, `luaH_getint` and `getintfromhash`. Show an actual resize, the sparse key outside the resulting array, its hash lookup and the preserved value. Verify by following its current node rather than reusing the old address.
