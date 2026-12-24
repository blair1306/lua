# Original C reader

## SRC-001 — Verbatim text

Provide the root C/header bundle and definition map required by §5.5. The teaching exclusions in §6.2 and execution omissions in §3.1 have separate purposes. They do not remove the source-browser obligation. Compare displayed lines, copied selections and search ranges against the pinned checkout. Load failures identify the missing asset and allow recovery; never replace original text with generated overlay code.

## SRC-002 — Anchors and search

Support file selection, text search, symbol search and identifier navigation for definitions of functions, structures, typedefs and macros. Resolve authored anchors by file, definition variant and matching text. Show declaration and definition alternatives for ambiguous names or inactive configurations. Build validation rejects a missing, duplicate or ambiguous authored target with candidate locations. A raw line number alone cannot establish identity.

## SRC-003 — Reading history

Record file, selected range, scroll offsets, expanded passages, macro trail and follow state when leaving a location. After following multiple symbols, fields or pointers, Back restores each prior context in order. A manual jump pauses following. A failed jump leaves the previous location intact.

## SRC-004 — Pinned headers

Provide independently toggled `lobject.h` and `lstate.h` references with preserved selection and scroll offsets. Opening one must preserve the active source passage and the other pin's position. Switching between tabs and split panes keeps each location.

## SRC-005 — Macro comprehension

Show the original definition, exact invocation, parameter bindings and one explanatory substitution. Respect balanced nested parentheses, quoted commas, escapes, comments and identifier boundaries. Selecting a nested invocation carries the substituted argument text into that level and preserves the parent trail. A selected `val_(io)` binds `o` to `io`. Back restores the parent expansion.

Stop cycles with an explanation. Flag unsupported preprocessing, including stringification or token pasting, unresolved conditional definitions and unmatched argument counts. Preserve original tokens when substitution would be misleading. Never claim a C local's runtime value from textual substitution.

## SRC-006 — Commentary

Insert an expandable explanation immediately below the anchored range. It names a question, the decisive condition or invariant and a linked definition or next use. Expanding keeps the first source line in view. Folding all commentary, copying a range and searching must preserve original numbering and text. Independent checks start with commentary hidden.

## SRC-007 — Two cursors

Show selected source and viewed instruction independently of the live C event and VM PC. Use distinct labels or icons even when they coincide. Follow Execution scrolls to verified capture sites; manual browsing suspends it until resumed. A statement between trace sites is readable without implying a runtime observation there.
