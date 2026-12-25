import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LuaObjectInspection, LuaSnapshot, LuaTransition } from "../worker/protocol";
import { ClosuresLab } from "./ClosuresLab";

const snapshot: LuaSnapshot = {
  step: 4, status: 1, result: { count: 0, startSlot: 0 },
  event: { valid: false, proto: 0, pc: 0, word: 0, line: 0 }, frames: 0,
  callInfos: [], stack: [{ slot: 2, address: 0x200, tag: "integer", value: 12 }],
  openUpvalues: [{ address: 0x900, slot: 2, stackAddress: 0x200 }], tbc: [],
};
const inspection: LuaObjectInspection = {
  objectId: "opaque", address: 0x900, kind: "upvalue", label: "Upvalue",
  references: [{ objectId: "opaque", address: 0xa00, kind: "closure", label: "capture slot", relationship: "capture", source: "supplied edge" }],
};
const transition: LuaTransition = {
  id: "t", step: 5, fromStep: 4, toStep: 5, kind: "instruction", status: 1,
  thread: null, frameAddress: null, activation: null, proto: null, pc: null, word: null,
  opcode: "CLOSE", line: null, operation: "completed", operands: [], branches: [],
  changes: [{ id: "u", kind: "upvalue", label: "upvalue value", subject: "x", before: { tag: "integer", value: 12 }, after: { tag: "integer", value: 13 } }],
  eventHooks: [], description: "close",
};

describe("ClosuresLab", () => {
  it("renders only observed open cells, capture edges, and transition events", () => {
    const html = renderToStaticMarkup(createElement(ClosuresLab, { snapshot, inspection, history: [transition] }));
    expect(html).toContain("stack slot 2");
    expect(html).toContain("integer: 12");
    expect(html).toContain("Outgoing inspection reference");
    expect(html).toContain("observed opcode CLOSE");
    expect(html).toContain("integer: 12 → integer: 13");
    expect(html).toContain("Pointer strings are not used to infer closure ownership or lifetime.");
  });

  it("labels missing evidence and does not infer capture edges from pointer-like displayed values", () => {
    const html = renderToStaticMarkup(createElement(ClosuresLab, { inspection: { ...inspection, references: [], entries: [{ key: { tag: "string", value: "x" }, value: { tag: "function", value: "@0xa00", objectId: "closure", objectAddress: 0xa00 } }] } }));
    expect(html).toContain("Open upvalue evidence unavailable");
    expect(html).toContain("No capture edges supplied");
    expect(html).toContain("Transition history unavailable");
    expect(html).not.toContain("capture slot");
  });
});
