import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LuaObjectInspection, LuaSnapshot } from "../worker/protocol";
import { HeapGraph, updateHeapNodePosition } from "./HeapGraph";

const snapshot: LuaSnapshot = {
  step: 1, status: 1, result: { count: 0, startSlot: 0 },
  event: { valid: false, proto: 0, pc: 0, word: 0, line: 0 }, frames: 1,
  callInfos: [], stack: [{ slot: 2, address: 0x20, tag: "table", value: "@0x1000" }],
  openUpvalues: [], tbc: [],
};
const inspection: LuaObjectInspection = {
  objectId: "table:a", address: 0x1000, kind: "table", label: "A",
  references: [
    { objectId: "table:a", address: 0x1000, kind: "table", label: "root", relationship: "root", source: "stack[2]" },
    { objectId: "table:b", address: 0x2000, kind: "table", label: "child", relationship: "strong", source: "field child" },
  ],
};

describe("HeapGraph", () => {
  it("renders roots only from supplied matching evidence and uses stable identities", () => {
    const html = renderToStaticMarkup(createElement(HeapGraph, { snapshot, inspection }));
    expect(html).toContain("observed root");
    expect(html).toContain("table:a · 0x00001000");
    expect(html).toContain("table:b · 0x00002000");
    expect(html).toContain("Stack slot 2");
    const unsupported = renderToStaticMarkup(createElement(HeapGraph, {
      snapshot, inspection: { ...inspection, references: inspection.references.map((ref) => ({ ...ref, source: undefined })) },
    }));
    expect(unsupported).not.toContain("observed root");
    expect(unsupported).toContain("No stack roots are supported");
  });

  it("exposes keyboard-operable select, expand/collapse and pin controls", () => {
    const html = renderToStaticMarkup(createElement(HeapGraph, { snapshot, inspection }));
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Expand root"');
    expect(html).toContain(">Pin</button>");
  });

  it("provides keyboard-operable pan and zoom buttons and identity-keyed movable nodes", () => {
    const html = renderToStaticMarkup(createElement(HeapGraph, { snapshot, inspection }));
    expect(html).toContain('role="group" aria-label="Heap graph navigation"');
    expect(html).toContain('aria-label="Pan left"');
    expect(html).toContain('aria-label="Zoom in"');
    expect(html).toContain('aria-label="Zoom out"');
    expect(html).toContain('aria-label="Reset view"');
    expect(html).toContain('data-node-key="table:a@4096"');
    expect(html).toContain('data-node-key="table:b@8192"');
    expect(html).toContain('aria-label="Movable node root; use arrow keys to move"');
    expect(html).toContain('tabindex="0" role="group"');
  });

  it("preserves a dragged position under the same stable identity when inspection data updates", () => {
    const key = "table:a@4096";
    const moved = updateHeapNodePosition({}, key, { x: 35, y: -12 });
    const afterInspectionUpdate = updateHeapNodePosition(moved, "table:b@8192", { x: 0, y: 8 });
    expect(afterInspectionUpdate[key]).toEqual({ x: 35, y: -12 });
    expect(afterInspectionUpdate["table:b@8192"]).toEqual({ x: 0, y: 8 });
    expect(updateHeapNodePosition(afterInspectionUpdate, "table:a@4097", { x: 0, y: 0 })[key]).toEqual({ x: 35, y: -12 });
  });

  it("reports unavailable and truncated evidence explicitly", () => {
    const html = renderToStaticMarkup(createElement(HeapGraph, {
      snapshot: { ...snapshot, stackTruncated: true }, inspection: { ...inspection, truncated: true },
    }));
    expect(html).toContain("Captured stack is truncated");
    expect(html).toContain("Object inspection is truncated");
    const unavailable = renderToStaticMarkup(createElement(HeapGraph, {}));
    expect(unavailable).toContain("Stack snapshot unavailable");
    expect(unavailable).toContain("Object inspection unavailable");
  });
});
