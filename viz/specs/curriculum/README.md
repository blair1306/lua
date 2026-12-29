# Curriculum contract

## EDU-001 — Reader and outcome

Assume fluency in C, pointers, macros and conventional debuggers. Introduce each dynamic-language concept at its first use through a concrete representation, the expression interpreting it and the consequence for control or data flow. With the guide hidden the reader must be able to find those sites in a clean checkout and explain the behavior using original identifiers.

## EDU-002 — Chapter contract

Each chapter below specifies its opening question, prerequisites, required investigations, invariant and fresh check. Every numbered investigation requires a linked passage and a prediction about the decisive condition before revealing evidence. Show original C first, then the corresponding observation or source-only reasoning, and link to the next use. End with a summary of invariants and all [assigned passages](coverage.md), including paths absent from the fixtures. Expose one-click lab presets and relevant Lua 5.5 changes. Prerequisites never lock a chapter.

| Layer | Entry points |
|---|---|
| Libraries and embedding | [01 Libraries](01-standard-libraries.md) · [02 C API](02-c-api.md) · [11 Embedding](11-embedding.md) |
| Loading and compilation | [13 Compiler](13-compiler.md) · [05 Instructions](05-instructions.md) |
| Execution and debugging | [06 VM](06-virtual-machine.md) · [07 Calls](07-calls-and-closures.md) · [12 Diagnostics](12-debugging.md) |
| Values and objects | [03 Values](03-values.md) · [08 Strings](08-strings.md) · [09 Tables](09-tables.md) · [10 Metamethods](10-metamethods.md) · [07 Closures](07-calls-and-closures.md) |
| State and collection | [04 State](04-state.md) · [14 Collection](14-garbage-collection.md) |

## EDU-003 — Evidence for a lab

For every runnable case specify the input, relevant build conditions, target sequence, expected typed results or error, decisive state changes and required source anchors. Compile and run against genuine WASM. Confirm the relevant instructions and branches actually occur; a constant-folded expression cannot demonstrate runtime arithmetic. Compare both sides of a branch where requested. For nondeterministic positions or layouts verify relationships and record actual values. If a required path is missed, keep the observation pending.

For a source-only case cite the unavailable capability and trace inputs, condition, effects and continuation in C. Determine availability per path from the exact build. A library file's presence in the index, inclusion in a build and registration with Lua are three separate facts.

## EDU-004 — Independent reading

Present a fresh case changing a meaningful condition. Start with ordinary search and navigation available, commentary collapsed, no automatic jump to an answer, and hints and solution hidden. Let the reader select one or more decisive original C ranges and write an explanation. Reveal a directional hint and the worked answer independently on request. The **answer criteria** in each chapter are for authors and reviewers; they must not leak into the initial prompt.

The worked answer cites the decisive expressions, follows the resulting path and describes how to verify it. Retain the reader's text and citations alongside it. For runnable checks offer a separate experiment. The reader can mark completion or revisit a passage without automatic grading. Persist responses and explicit completion separately from runtime verification and editorial review.
