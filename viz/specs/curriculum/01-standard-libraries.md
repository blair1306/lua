# 01 · Standard libraries

## CUR-01 — How does a C function turn Lua arguments into results?

**Entry:** No prerequisites. Begin at registration in `lmathlib.c` and `lstrlib.c`. Introduce the active C frame, argument validation and the result count before exposing the internals of `TValue`.

1. Step `math.sin(0)` and `math.max(3, 7, 4)` with the C API view active. Follow `math_sin` through number checking and result push; follow `math_max` through comparison and copying the winning argument. Compare integer and float paths in `math_abs` and a rejected argument caught by `pcall`. Check result count, value and variant.
2. Reverse `"hello"` and a string exceeding the inline buffer capacity. In `str_reverse`, `luaL_prepbuffsize` and `luaL_pushresult`, locate the source bytes, reserved storage and final result. For boxed storage follow resizing, termination, clearing the box, ownership transfer through `lua_pushexternalstring` and closing the slot. Explain cleanup on failure.
3. Compare successful and failed anchored captures in `str_find_aux` and `match`. Follow capture start, finish, retry and `push_captures`. Distinguish a pattern match from plain substring search.

**Invariant:** A library callback returns a C count describing results placed on the Lua stack. The lifetime of temporary buffer storage depends on its allocation path.

**Independent check:** Compare `string.match("abc:42", "^(%a+):%d+$")` with the same pattern on `"abc:42x"`. Why can a plausible capture still fail?

**Hint:** Follow the continuation after the closing parenthesis.

**Answer criteria:** Cite `end_capture`, the end-anchor branch in `match` and the failure return in `str_find_aux`. Explain why only the first call returns `"abc"` and the second returns nil after the suffix fails.
