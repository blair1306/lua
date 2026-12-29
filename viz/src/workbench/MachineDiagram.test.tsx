import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LuaObjectInspection, LuaSnapshot, LuaTransition } from "../worker/protocol";
import { MachineDiagram } from "./MachineDiagram";

const snapshot: LuaSnapshot = {
  step: 1, status: 1, result: { count: 0, startSlot: 0 },
  event: { valid: false, proto: 0, pc: 0, word: 0, line: 0 }, frames: 1,
  callInfos: [{ address: 0x80, funcSlot: 0, baseSlot: 0, topSlot: 3, callstatus: 0, isLua: true, current: true, proto: 1, pc: 0 }], stack: [
    { slot: 0, address: 0x100, tag: "table", value: "@0x00001000" },
    { slot: 1, address: 0x104, tag: "integer", value: 7 },
    { slot: 2, address: 0x108, tag: "table", value: "@0x00001000" },
  ], openUpvalues: [], tbc: [],
};
const inspection: LuaObjectInspection = {
  objectId: "table:a", address: 0x1000, kind: "table", label: "Table A",
  references: [
    { objectId: "table:a", address: 0x1000, kind: "table", label: "stack[0]", relationship: "root", source: "stack[0]" },
    { objectId: "table:a", address: 0x1000, kind: "table", label: "stack[2]", relationship: "root", source: "stack[2]" },
  ],
  entries: [
    { key: { tag: "string", value: "child" }, value: { tag: "table", value: "@0x2000", objectId: "table:b", objectAddress: 0x2000 } },
    { key: { tag: "string", value: "answer" }, value: { tag: "integer", value: 42 } },
  ],
};

describe("MachineDiagram", () => {
  it("keeps aliases on one stable identity, and doesn't connect non-pointer values", () => {
    const html = renderToStaticMarkup(createElement(MachineDiagram, { snapshot, inspection }));
    expect(html).toContain("raw ID table:a");
    expect(html.match(/class="machine-diagram-object/g)).toHaveLength(2);
    expect(html).toContain("R0");
    expect(html).toContain("R2");
    expect(html).toContain("integer: 7");
    expect(html).toContain("observed root");
    expect(html).toContain("Stack root");
    expect(html).toContain("Table field object reference");
    expect(html).toContain("object:table:a@4096");
  });

  it("connects stack aliases from the worker's incoming root evidence", () => {
    const incomingRoot: LuaObjectInspection = {
      ...inspection,
      references: [],
      incoming: [
        { objectId: "table:a", address: 0x1000, kind: "table", label: "stack[0]", relationship: "root", source: "stack[0]" },
        { objectId: "table:a", address: 0x1000, kind: "table", label: "stack[2]", relationship: "root", source: "stack[2]" },
      ],
      entries: [],
    };
    const html = renderToStaticMarkup(createElement(MachineDiagram, { snapshot, inspection: incomingRoot }));
    expect(html).toContain("observed root");
    expect((html.match(/Stack root:/g) ?? []).length).toBe(2);
  });

  it("renders explicit unavailable and truncated graph states without inferring references", () => {
    const html = renderToStaticMarkup(createElement(MachineDiagram, {
      snapshot: { ...snapshot, stackTruncated: true },
      inspection: { ...inspection, references: [], entries: undefined, truncated: true },
    }));
    expect(html).toContain("Captured stack window is truncated");
    expect(html).toContain("Field data unavailable");
    expect(html).toContain("Inspection data is truncated");
    expect(html).not.toContain("observed root");
    expect(html).not.toContain("No references inferred from displayed values");
  });

  it("bounds rows, reports omitted data, displays observed before/after, and selects targets", () => {
    const changes = [{ id: "c", kind: "object" as const, label: "field changed", subject: "table:a", before: { tag: "integer", value: 1 }, after: { tag: "integer", value: 2 } }];
    const transition: LuaTransition = {
      id: "t", step: 2, fromStep: 1, toStep: 2, kind: "instruction", status: 1,
      thread: null, frameAddress: null, activation: null, proto: null, pc: null, word: null,
      opcode: null, line: null, operation: "completed", operands: [], branches: [], changes,
      eventHooks: [], description: "changed",
    };
    const onSelectTarget = vi.fn();
    const html = renderToStaticMarkup(createElement(MachineDiagram, {
      snapshot, inspection, transition, maxRegisters: 1, maxFields: 1,
      selectedTarget: { objectId: "table:a" }, onSelectTarget,
    }));
    expect(html).toContain("Showing 1 of 3 captured active-frame slots");
    expect(html).toContain("Showing 1 of 2 fields");
    expect(html).toContain("integer: 1 → integer: 2");
    expect(html).toContain('aria-pressed="true"');
    expect(onSelectTarget).not.toHaveBeenCalled();
  });

  it("uses the active frame base for register labels and preserves the physical slot", () => {
    const basedSnapshot: LuaSnapshot = {
      ...snapshot,
      callInfos: [{ address: 9, funcSlot: 4, baseSlot: 4, topSlot: 7, callstatus: 0, isLua: true, current: true, proto: 1, pc: 0 }],
      stack: [{ slot: 5, address: 0x114, tag: "integer", value: 10 }],
    };
    const html = renderToStaticMarkup(createElement(MachineDiagram, { snapshot: basedSnapshot }));
    expect(html).toContain("<strong>R1</strong>");
    expect(html).toContain("physical slot 5");
  });

  it("shows only captured slots inside the active frame base..top window", () => {
    const rangedSnapshot: LuaSnapshot = {
      ...snapshot,
      callInfos: [{ address: 9, funcSlot: 4, baseSlot: 4, topSlot: 6, callstatus: 0, isLua: true, current: true, proto: 1, pc: 0 }],
      stack: [
        { slot: 2, address: 0x108, tag: "integer", value: 99 },
        { slot: 4, address: 0x110, tag: "integer", value: 10 },
        { slot: 5, address: 0x114, tag: "integer", value: 11 },
        { slot: 6, address: 0x118, tag: "integer", value: 12 },
      ],
    };
    const html = renderToStaticMarkup(createElement(MachineDiagram, { snapshot: rangedSnapshot }));
    expect(html).toContain("physical slot 4");
    expect(html).toContain("physical slot 5");
    expect(html).not.toContain("physical slot 2");
    expect(html).not.toContain("physical slot 6");
    expect(html).not.toContain("Register unavailable");
  });

  it("does not draw a root connector from a label without supplied source evidence", () => {
    const html = renderToStaticMarkup(createElement(MachineDiagram, {
      snapshot,
      inspection: {
        ...inspection,
        references: [{ objectId: "table:a", address: 0x1000, kind: "table", label: "stack[0]", relationship: "root" }],
        entries: [],
      },
    }));
    expect(html).not.toContain("observed root");
    expect(html).not.toContain("<path");
  });

  it("keeps colliding IDs at distinct addresses separate and only draws supplied exact links", () => {
    const collisionInspection: LuaObjectInspection = {
      ...inspection,
      references: [
        { objectId: "same-id", address: 0x1000, kind: "table", label: "stack[0]", relationship: "root", source: "stack[0]" },
        { objectId: "same-id", address: 0x3000, kind: "table", label: "elsewhere", relationship: "strong", source: "unknown" },
      ],
      entries: [{ key: { tag: "string", value: "n" }, value: { tag: "integer", value: 1 } }],
      objectId: "same-id",
    };
    const html = renderToStaticMarkup(createElement(MachineDiagram, { snapshot, inspection: collisionInspection }));
    expect(html).toContain("address 0x00001000");
    expect(html).toContain("address 0x00003000");
    expect(html).toContain("Stack root");
    expect(html).not.toContain("Table field object reference");
    expect(html).toContain("<strong>table · same-id</strong>");
  });
  it("labels object mutation and binding changes without inventing identity", () => {
    const transition: LuaTransition = {
      id: "t2", step: 3, fromStep: 2, toStep: 3, kind: "instruction", status: 1,
      thread: null, frameAddress: null, activation: null, proto: null, pc: null, word: null,
      opcode: null, line: null, operation: "completed", operands: [], branches: [],
      changes: [
        { id: "mut", kind: "object", label: "field update", subject: "table:a", objectId: "table:a", before: { tag: "integer", value: 1 }, after: { tag: "integer", value: 2 } },
        { id: "bind", kind: "binding", label: "local reassigned", subject: "x", before: { tag: "integer", value: 1 }, after: { tag: "integer", value: 1 } },
      ], eventHooks: [], description: "update",
    };
    const html = renderToStaticMarkup(createElement(MachineDiagram, { snapshot, transition }));
    expect(html).toContain("Object mutation");
    expect(html).toContain("object table:a");
    expect(html).toContain("Binding / register change");
    expect(html).not.toContain("Stack root");
    expect(html).toContain("No identity links supported");
  });

  it("does not connect matching displayed values without identity evidence", () => {
    const html = renderToStaticMarkup(createElement(MachineDiagram, {
      snapshot: { ...snapshot, stack: snapshot.stack.map((slot) => ({ ...slot, value: "@0x00001000" })) },
      inspection: { ...inspection, references: [], entries: [{ key: { tag: "string", value: "same" }, value: { tag: "table", value: "@0x00001000" } }] },
    }));
    expect(html).not.toContain("Stack root");
    expect(html).not.toContain("Table field object reference");
    expect(html).toContain("No identity links supported");
  });
});
