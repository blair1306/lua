# Lua editor and compiler

## EDT-001 — Source editing

Provide CodeMirror 6 with line numbers and Lua 5.5 syntax, including `<const>`, `<close>`, `global`, long strings, long comments and named varargs. Preserve text and cursor across inspector changes. Typing debugger shortcut characters in an editable field inserts text. An initial lesson edit forks the experiment before replacing any fixture text.

## EDT-002 — Source positions

Gutter clicks toggle breakpoints on the selected source line. Indicate unresolved or non-executable lines explicitly. Show the active line for the current execution frame. Hovering a line highlights all associated instructions in the appropriate prototype; it cannot reposition the VM. Distinguish selection, breakpoint and execution markers even when coincident.

## EDT-003 — Debounce

Schedule compilation 150 ms after the most recent editor change. A burst of edits supersedes earlier pending versions. Accept results only for the current generation. An edit may compile an experiment but cannot automatically execute it. Reopening or previewing a link follows the stricter restoration contracts.

## EDT-004 — Invalid edits

Keep the invalid text and present Lua's diagnostic inline with its Lua line and captured lexer/parser source location when available. Retain and label the last valid disassembly with its generation until corrected or explicitly cleared. If none exists, show an empty state. Running the invalid generation is disabled. Correction replaces stale data atomically and clears obsolete diagnostics.

## EDT-005 — Compiler timeline

Show the token stream, active token and lookahead. At a recorded compilation operation inspect the active `FuncState` (`freereg`, `nactvar`, `nk`, `pc`, `BlockCnt` chain), `expdesc` kind, relevant union fields and true/false patch lists. Support the complete set of kinds in §5.1, including `VGLOBAL` and `VVARGVAR`. Connect emissions and later patches by prototype and PC. Scrubbing compilation must leave runtime execution unchanged. Show unavailable fields explicitly at events lacking them.
