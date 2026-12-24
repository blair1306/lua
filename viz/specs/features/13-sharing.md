# Sharing and direct links

## SHR-001 — Outgoing preview

Before publishing or copying a URL fragment, display the exact Lua text, chapter or sandbox identity and requested VM step. Explain that recipients can read the code, including comments. Preview is cancellable. Bind the copied payload to that preview; if the underlying selection changes, refresh the preview or preserve its exact original contents. Round-trip Unicode, newlines and reserved URL characters.

## SHR-002 — Allowed data

Allow only format information needed to decode the link, the selected Lua text, chapter and logical step. Exclude notes, answers, citations, bookmarks, progress, unrelated drafts, layout, stored workspace IDs, raw addresses, traces and heap data. Verify the decoded payload, including compressed links. Never send the workspace to a sharing service. Report unsupported encoding, oversized input or clipboard failure without discarding work.

## SHR-003 — Incoming preview

Decode and validate the fragment before applying a target. Reject malformed encoding, invalid chapter identifiers, invalid step values and unsupported formats with recovery to local work. Present a valid link in isolated preview, showing the code and requested position without running or replaying. Do not show a requested step as observed. Prevent startup saves or delayed replies from replacing the recipient's workspace. Returning restores the local context without executing it.

## SHR-004 — Consent and replay

Require an explicit action labeled with what it does: compile, run or replay to a named position. A step-zero compile stops before execution. A positive target requires an explicit replay choice. If the code fails or stops early show the actual outcome and position. Keep shared work separate from saved local work until an explicit import or save decision. Link opening, reloading and dismissal grant no ongoing execution permission.
