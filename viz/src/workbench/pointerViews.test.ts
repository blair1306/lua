import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LuaObjectInspection, LuaObjectRef, LuaProto, LuaSnapshot, LuaTransition } from "../worker/protocol";
import { formatAddress } from "../engine/machineModel";
import { addressButtonTitle, parseLuaAddress, splitAddressText } from "../engine/referenceTargets";
import { MachineFramesPane } from "./MachineFramesPane";
import { ObjectPane } from "./ObjectPane";
import { OperationPane } from "./OperationPane";

function expectNoNestedButtons(html: string) {
  let depth = 0;
  for (const match of html.matchAll(/<\/?button\b[^>]*>/gi)) {
    if (match[0].startsWith("</")) {
      depth -= 1;
      expect(depth).toBeGreaterThanOrEqual(0);
    } else {
      depth += 1;
      expect(depth, `nested button in ${html.slice(Math.max(0, match.index! - 80), match.index! + 120)}`).toBeLessThanOrEqual(1);
    }
  }
  expect(depth).toBe(0);
}

function addressButtonTags(html: string): string[] {
  return html.match(/<button\b[^>]*machine-v2-address-link[^>]*>/g) ?? [];
}

function addressButtonBodies(html: string): string[] {
  return html.match(/<button\b[^>]*machine-v2-address-link[^>]*>.*?<\/button>/g) ?? [];
}

function expectAccessibleAddressButtons(html: string) {
  const tags = addressButtonTags(html);
  expect(tags.length).toBeGreaterThan(0);
  for (const tag of tags) {
    expect(tag).toMatch(/title="[^"]*@0x[0-9a-f]{8}[^"]*"/);
    expect(tag).toMatch(/aria-label="[^"]*@0x[0-9a-f]{8}[^"]*"/);
  }
  for (const body of addressButtonBodies(html)) {
    expect(body).toContain("@0x");
  }
}

function expectAddressButton(html: string, address: number) {
  const formatted = formatAddress(address);
  expect(addressButtonTags(html).some((tag) => tag.includes(formatted))).toBe(true);
}

describe("referenceTargets helpers", () => {
  it("parses and splits only @0x Lua addresses, never plain integers", () => {
    expect(parseLuaAddress("table @0x00001000")).toBe(0x1000);
    expect(parseLuaAddress("UpVal @0x2a")).toBe(0x2a);
    expect(parseLuaAddress("R1")).toBeUndefined();
    expect(parseLuaAddress("0x00000005")).toBeUndefined();
    expect(parseLuaAddress("integer 42")).toBeUndefined();
    expect(splitAddressText("table @0x00001000 -> @0x20")).toEqual([
      { kind: "text", text: "table " },
      { kind: "address", text: "@0x00001000", address: 0x1000 },
      { kind: "text", text: " -> " },
      { kind: "address", text: "@0x20", address: 0x20 },
    ]);
    expect(splitAddressText("R1")).toEqual([{ kind: "text", text: "R1" }]);
    expect(addressButtonTitle(0x1000, "table object")).toBe("Inspect table object at @0x00001000");
  });
});

const transition: LuaTransition = {
  id: "t1",
  step: 4,
  fromStep: 3,
  toStep: 4,
  kind: "instruction",
  status: 1,
  thread: 1,
  frameAddress: 0x384,
  activation: "main chunk",
  proto: 500,
  pc: 2,
  word: 0x00000005,
  opcode: "SETFIELD",
  line: 3,
  operation: "completed",
  operands: [
    { label: "b", register: 1, value: { tag: "table", value: "@0x00001000", objectAddress: 0x1000 } },
    { label: "n", register: 2, value: { tag: "integer", value: 42 } },
  ],
  successor: { proto: 500, pc: 4, line: 4 },
  skipped: [],
  branches: [],
  changes: [
    {
      id: "c1",
      kind: "object",
      label: "write @0x00003000",
      subject: "table:1",
      objectId: "table:1",
      field: "x",
      before: { tag: "integer", value: 1 },
      after: { tag: "table", value: "@0x00004000", objectAddress: 0x4000 },
    },
    {
      id: "c2",
      kind: "allocation",
      label: "allocation",
      subject: 0x3000,
      frameAddress: 0x384,
      before: { tag: "integer", value: 0 },
      after: { tag: "table", value: "@0x00003000", objectAddress: 0x3000 },
    },
  ],
  eventHooks: [],
  description: "store at @0x00005000",
};

describe("OperationPane pointer links", () => {
  it("does not create address buttons without onInspectAddress", () => {
    const html = renderToStaticMarkup(createElement(OperationPane, {
      transition,
      nextInstruction: { proto: 500, pc: 4, line: 4 },
      onSelectObject: () => undefined,
      staticEffects: { writes: [{ label: "possible", objectAddress: 0x6000 }] },
    }));
    expect(html).not.toContain("machine-v2-address-link");
    expect(html).toContain("table @0x00001000");
    expectNoNestedButtons(html);
  });

  it("links operand, change, frame, description and static-decode addresses when callback exists", () => {
    const html = renderToStaticMarkup(createElement(OperationPane, {
      transition,
      nextInstruction: { proto: 500, pc: 4, line: 4 },
      onSelectObject: () => undefined,
      onInspectAddress: () => undefined,
      staticEffects: { writes: [{ label: "possible", objectAddress: 0x6000 }] },
    }));
    for (const address of [0x1000, 0x3000, 0x4000, 0x384, 0x5000, 0x6000]) {
      expectAddressButton(html, address);
    }
    expect(html).toContain("frame @0x00000384");
    expect(html).not.toContain("@0x00000005");
    expectAccessibleAddressButtons(html);
    expectNoNestedButtons(html);
  });

  it("renders direct pin actions for observed operation registers and changes", () => {
    const html = renderToStaticMarkup(createElement(OperationPane, {
      transition,
      nextInstruction: { proto: 500, pc: 4, line: 4 },
      onPinWatch: () => undefined,
    }));
    expect(html).toContain('aria-label="Pin register R1 from this frame"');
    expect(html).toContain('aria-label="Pin register R2 from this frame"');
    expectNoNestedButtons(html);
  });
});

const references: LuaObjectRef[] = Array.from({ length: 20 }, (_, index) => ({
  objectId: `table:${index + 2}`,
  address: 0x2000 + index * 0x100,
  kind: "table",
  label: index === 0 ? "table @0x00002000" : `Table #${index + 2}`,
  relationship: index === 1 ? "weak" : "strong",
  source: index === 0 ? "field x" : `field ${index}`,
}));

const incoming: LuaObjectRef[] = Array.from({ length: 18 }, (_, index) => ({
  objectId: `holder:${index}`,
  address: 0x9000 + index * 0x100,
  kind: "table",
  label: index === 0 ? "table @0x00009000" : `Holder #${index}`,
  relationship: "strong",
  source: `R${index}`,
}));

const entries: NonNullable<LuaObjectInspection["entries"]> = Array.from({ length: 30 }, (_, index) => index === 0
  ? {
    key: { tag: "string", value: "x" },
    value: { tag: "table", value: "@0x00002000", objectId: "table:2", objectAddress: 0x2000 },
    storage: "hash",
    mainPosition: 1,
    nodeIndex: 1,
  }
  : {
    key: { tag: "string", value: `k${index}` },
    value: { tag: "integer", value: index },
    storage: "hash",
    mainPosition: index,
    nodeIndex: index,
  });

const inspection: LuaObjectInspection = {
  objectId: "table:1",
  address: 0x1000,
  kind: "table",
  label: "table @0x00001000",
  value: { tag: "table", value: "@0x00001000", objectAddress: 0x1000 },
  entries,
  references,
  incoming,
  rootPath: [
    { objectId: "root", address: 0x10, kind: "thread", label: "main thread", relationship: "root", source: "stack[0]" },
    { objectId: "table:1", address: 0x1000, kind: "table", label: "table @0x00001000", relationship: "strong", source: "field" },
  ],
  truncated: true,
};

describe("ObjectPane pointer links and on-demand exploration", () => {
  it("shows supplied incoming references immediately without dead load controls when callbacks are absent", () => {
    const html = renderToStaticMarkup(createElement(ObjectPane, {
      inspection,
      selectedObjectId: "table:1",
      onSelectObject: () => undefined,
    }));
    expect(html).toContain("table @0x00009000");
    expect(html).toContain("Incoming references");
    expect(html).not.toContain("Load outgoing");
    expect(html).not.toContain("Load incoming");
    expect(html).not.toContain("machine-v2-address-link");
    expect(html).toContain("cannot request additional entries or references from the worker");
    expect(html).toContain("Show more entries (24 of 30)");
    expect(html).toContain("Show more outgoing (16 of 20)");
    expect(html).toContain("Show more incoming (16 of 18)");
    expect(html).toContain("Show more objects (24 of 39)");
    expectNoNestedButtons(html);
  });

  it("explains unavailable incoming loading when neither data nor callback exists", () => {
    const html = renderToStaticMarkup(createElement(ObjectPane, {
      inspection: { ...inspection, incoming: undefined, references: [], entries: [], truncated: false },
      onSelectObject: () => undefined,
    }));
    expect(html).toContain("Loading incoming references is unavailable because no request callback was supplied.");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*title="Load incoming unavailable/);
    expect(html).not.toContain("Load outgoing");
  });

  it("wires explicit load buttons when callbacks exist and links every rendered address", () => {
    const html = renderToStaticMarkup(createElement(ObjectPane, {
      inspection,
      selectedObjectId: "table:1",
      onSelectObject: () => undefined,
      onInspectAddress: () => undefined,
      onRequestIncoming: () => undefined,
      onRequestOutgoing: () => undefined,
    }));
    expect(html).toMatch(/<button[^>]*>Load outgoing<\/button>/);
    expect(html).toMatch(/<button[^>]*>Load incoming<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Load (?:incoming|outgoing)<\/button>/);
    for (const address of [0x1000, 0x2000, 0x9000, 0x10]) {
      expectAddressButton(html, address);
    }
    expectAccessibleAddressButtons(html);
    expectNoNestedButtons(html);

    const physical = renderToStaticMarkup(createElement(ObjectPane, {
      inspection: { ...inspection, truncated: false },
      defaultStorage: "physical",
      onInspectAddress: () => undefined,
      onSelectObject: () => undefined,
    }));
    expectAddressButton(physical, 0x2000);
    expectNoNestedButtons(physical);
  });

  it("offers direct pin actions for inspected table fields", () => {
    const html = renderToStaticMarkup(createElement(ObjectPane, {
      inspection: { ...inspection, truncated: false },
      onPinWatch: () => undefined,
    }));
    expect(html).toContain('aria-label="Pin table field x"');
    expectNoNestedButtons(html);
  });
});

const snapshot: LuaSnapshot = {
  step: 4,
  status: 1,
  result: { count: 0, startSlot: 0 },
  event: { valid: true, proto: 500, pc: 2, word: 0, line: 3 },
  frames: 1,
  callInfos: [{ address: 0x900, funcSlot: 0, baseSlot: 0, topSlot: 2, callstatus: 0, isLua: true, current: true, proto: 500, pc: 2 }],
  stack: [
    { slot: 0, address: 0x64, tag: "table", value: "@0x00001000" },
    { slot: 1, address: 0x68, tag: "integer", value: 42 },
  ],
  openUpvalues: [{ address: 0x200, slot: 0, stackAddress: 0x64 }],
  tbc: [],
};

const protos: LuaProto[] = [{
  name: "main chunk",
  address: 500,
  depth: 0,
  maxStack: 8,
  numParams: 0,
  isVararg: false,
  instructions: [],
  constants: [],
  upvalues: [],
  locals: [],
}];

describe("MachineFramesPane pointer links", () => {
  it("renders no address buttons without callbacks, including physical slots and captures", () => {
    const html = renderToStaticMarkup(createElement(MachineFramesPane, {
      snapshot,
      protos,
      defaultShowPhysical: true,
    }));
    expect(html).not.toContain("machine-v2-address-link");
    expect(html).toContain("machine-v2-capture-address");
    expect(html).not.toMatch(/<button[^>]*>UpVal/);
    expectNoNestedButtons(html);
  });

  it("links physical stack slot and capture addresses and keeps register focus button", () => {
    const html = renderToStaticMarkup(createElement(MachineFramesPane, {
      snapshot,
      protos,
      defaultShowPhysical: true,
      onInspectAddress: () => undefined,
      onInspectValue: () => undefined,
    }));
    expectAddressButton(html, 0x64);
    expectAddressButton(html, 0x200);
    expect(html).toContain(formatAddress(0x64));
    expect(html).toContain("UpVal @0x200");
    expect(html).toMatch(/<button[^>]*class="machine-v2-register-value"[^>]*title="[^"]*@0x00001000/);
    expect(html).toContain("CallInfo @0x00000900");
    expectAccessibleAddressButtons(html);
    expectNoNestedButtons(html);
  });

  it("offers direct pin actions for live registers without nesting buttons", () => {
    const html = renderToStaticMarkup(createElement(MachineFramesPane, {
      snapshot,
      protos,
      onPinWatch: () => undefined,
    }));
    expect(html).toContain('aria-label="Pin register R0 from frame @0x00000900"');
    expectNoNestedButtons(html);
  });
});
