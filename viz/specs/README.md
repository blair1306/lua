# Lua Internals Lab · v1.0 specifications

The release outcome is independent source reading. Given a fresh example and an unmodified Lua 5.5.1 checkout, a reader familiar with C can locate the decisive condition, follow its effects across files, and explain the result with original identifiers. The workbench lets the reader check that explanation against execution.

## Reading order

1. [Product specification](../SPEC.md) defines scope, visual tokens, technical constraints and required labs.
2. [Requirement registry](requirements.yaml) maps stable IDs to the product sections, detailed specifications, acceptance scenarios and required evidence.
3. [Architecture](architecture.md) defines ownership, identity and invariants shared by the features.
4. [Curriculum](curriculum/README.md) defines the chapter contract and links to the fourteen chapter specifications. [Coverage](curriculum/coverage.md) defines what counts as teaching a symbol.
5. [Acceptance](acceptance.md) defines cross-feature scenarios. [Release](release.md) defines evidence, measurements and the release decision.

## v1.1.0 ergonomics revision

[Professional Interface Ergonomics](interface-ergonomics-v1.1.md) is the implementation baseline for the v1.1.0 interface revision. It refines interactions and workspace behavior without replacing v1.0.0 runtime, evidence, curriculum or compatibility contracts. Where an interaction default is explicitly revised by v1.1.0, use the newer behavior; all unchanged v1.0.0 requirements remain binding.

## Feature index

| Area | Contracts |
|---|---|
| Execution | [Engine](features/01-engine.md) · [Instrumentation](features/02-instrumentation.md) · [Replay](features/03-replay.md) |
| Program | [Editor and compiler](features/04-editor.md) · [Disassembly](features/05-disassembler.md) · [Stack](features/06-stack.md) |
| Objects | [Memory](features/07-memory.md) · [Specialized inspectors](features/08-inspectors.md) |
| Reading | [C reader](features/09-source-reader.md) · [Investigations](features/10-investigations.md) · [Map](features/11-architecture-map.md) |
| Workspace | [Local work](features/12-workspace.md) · [Sharing](features/13-sharing.md) · [Interface](features/14-interface.md) |

## Authority and change control

All registered requirements are mandatory for v1.0. Each detail heading owns the behavior and local acceptance conditions for its ID. The referenced product sections remain binding, including tables, hook payloads, labs and keyboard bindings. Examples illustrate a condition; an explicitly required fixture or comparison is binding. Terms such as *must*, *require* and imperatives express obligations.

Lua's original sources at the target revision determine what the interpreter does. Resolve factual discrepancies by citing the relevant expression and recording the discrepancy. Keep an unsatisfied product requirement open if the implementation cannot demonstrate it. Existing UI behavior, generated counts and passing scripts cannot change scope.

Keep IDs stable across edits. A scope change, technology substitution, exclusion rule or budget change requires an explicit decision recording old and new wording, rationale, approval and affected evidence. Preserve superseded IDs for traceability. No such change is authorized by this suite.

## Registry conventions

Each `groups` entry supplies `file`, `source` (sections of `SPEC.md`), `verify` and `scenarios` to every ID in `ids`. The matching `## ID` heading in that file contains the requirement. Scenario IDs identify headings in [acceptance.md](acceptance.md). Methods apply to the group's relevant behaviors; for example, a source-only branch has source review and browser evidence of disabled execution. It cannot claim a successful runtime observation. A group's evidence must identify the individual IDs it covers.

Track **delivery** (`specified`, `implemented`) separately from **verification** (`unverified`, `verified`, `failed`, `blocked`, `stale`). Initially a specification carries no claim about implementation or verification. Record results outside the normative documents. Verification requires all applicable local criteria and shared scenarios for the exact candidate. A changed dependency invalidates affected evidence until repeated. A failed check remains visible with its cause and affected IDs.
