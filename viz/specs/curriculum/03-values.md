# 03 · Values and tags

## CUR-03 — Which bytes determine how a payload is interpreted?

**Entry:** Chapter 02. Pin `lobject.h`. Introduce the `Value` union and `TValuefields` before decoding a live slot.

1. Follow integer construction through `setivalue`, the `ttisinteger` guard and `ivalue`. Repeat for floats and a collectable value. Relate each expression to raw bytes and ABI offsets.
2. Compare the nine public basic types and relevant variants side by side, including light/full userdata, short/long strings, light C functions and closures. Use actual runtime or bridge-created specimens with declared origins. Distinguish internal empty/absent tags from public nil.
3. Decode bits 0–3 for base type, 4–5 for variant and bit 6 for collectability. Compare `StackValue` with a `TValue` and follow a valid GC pointer to `CommonHeader`. Show the relationship between the value tag and object header.

**Invariant:** The tag selects the valid union member. The payload alone cannot establish type or whether a pointer is safe to follow.

**Independent check:** With `local i, f = 1, 1.0; return i == f, i, f`, why can equality succeed while the returned representations differ?

**Hint:** Inspect both slots before comparison, then locate the mixed-numeric branch.

**Answer criteria:** Cite integer and float tags and accessors in `lobject.h` and numeric comparison handling in `lvm.c`. Show true followed by an integer and a float. Verify type and bytes independently of formatted decimal output.
