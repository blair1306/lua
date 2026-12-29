# Map of Lua

## MAP-001 — First entry

Open the map on a first visit without a direct target. Offer returning readers their saved passage and the map. Expose all five layers and all fourteen chapters through both a diagram and an equivalent keyboard-navigable text view. Prerequisites are advisory. Preserve stable chapter numbers across routes, filters and repeat visits.

## MAP-002 — Layer ownership

| Layer | Chapters | Entry question |
|---|---|---|
| Libraries and embedding | 01, 02, 11 | How does a host exchange values with Lua? |
| Loading and compilation | 13, 05 | How does a stream become a closure? |
| Execution and debugging | 06, 07, 12 | What controls the next operation and frame? |
| Values and objects | 03, 08, 09, 10, 07 | How does representation determine behavior? |
| State, allocation and collection | 04, 14 | Which state is shared and what keeps it alive? |

Selecting a layer shows responsibility, entry points, files including headers, prerequisites, chapters and personal progress. Preserve §6's file ownership and cross-links. Chapter 07 appears in two layers with one progress identity. Display review counts separately.

## MAP-003 — Connections

Distinguish calls, ownership and references with a legend and text labels. Selecting a connection names both endpoints, direction, what crosses the boundary and links to original C at both ends. Back restores the layer, selected connection, route and focus. A static connection carries no implicit execution claim.

## MAP-004 — Trace an example

Overlay the selected program's verified route on the architecture map. For Chapter 06 connect compiler emission, the resulting `Proto`, VM dispatch and destination slot. Each observed segment links to its capture. Show missing segments as unobserved and distinguish a proposed route before execution. Selecting a node opens its passage; returning preserves the route. Recompilation cannot reuse the previous program's observed route.
