import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LuaTableInspection } from "../worker/protocol";
import { selectTableEntry, TablesLab } from "./TablesLab";

const inspection: LuaTableInspection = {
  address: 0x1000, flags: 0, lsizenode: 1, asize: 1, nodeCount: 2, dummyNode: false, lenhint: 0,
  arrayAddress: 0x1100, nodeAddress: 0x1200, hasLastfree: false, limboxAddress: 0, limboxSize: 0,
  lastfreeAddress: 0, lastfreeIndex: 0,
  array: { offset: 0, total: 1, shown: 1, truncated: false, entries: [{ index: 0, valueAddress: 0x1100, tagAddress: 0x1108, value: { tag: "integer", tt: 3, value: "7", objectAddress: null, truncated: false } }] },
  nodes: { offset: 0, total: 2, shown: 1, truncated: true, entries: [{ index: 0, empty: false, deadKey: false, mainPosition: 0, nextDelta: 0, nextIndex: null, key: { tag: "string", tt: 4, value: "key", objectAddress: null, truncated: false }, value: { tag: "integer", tt: 3, value: "9", objectAddress: null, truncated: false } }] },
};

describe("TablesLab", () => {
  it("renders only supplied partitions and labels absent rehash evidence unavailable", () => {
    const html = renderToStaticMarkup(createElement(TablesLab, { inspection }));
    expect(html).toContain("Array part");
    expect(html).toContain("Hash part");
    expect(html).toContain("key");
    expect(html).toContain("Rehash evidence unavailable.");
  });

  it("passes the selected supplied entry to the callback", () => {
    const onSelect = vi.fn();
    selectTableEntry(onSelect, { storage: "array", entry: inspection.array.entries[0] });
    selectTableEntry(onSelect, { storage: "hash", entry: inspection.nodes.entries[0] });
    expect(onSelect).toHaveBeenNthCalledWith(1, { storage: "array", entry: inspection.array.entries[0] });
    expect(onSelect).toHaveBeenNthCalledWith(2, { storage: "hash", entry: inspection.nodes.entries[0] });
  });
});
