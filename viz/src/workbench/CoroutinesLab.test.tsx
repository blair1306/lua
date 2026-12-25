import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LuaSnapshot, LuaThreadInfo, LuaTransition } from "../worker/protocol";
import { CoroutinesLab } from "./CoroutinesLab";

const thread: LuaThreadInfo = { address: 0x1234, isMain: false, isActive: false, status: 1, statusName: "yield", stackSlots: 2, stackCapacity: 8, frameCount: 1 };
const snapshot: LuaSnapshot = { step: 7, status: 1, result: { count: 0, startSlot: 0 }, event: { valid: false, proto: 0, pc: 0, word: 0, line: 0 }, frames: 1, callInfos: [{ address: 0x2345, funcSlot: 0, baseSlot: 1, topSlot: 3, callstatus: 0, isLua: true, current: true, proto: 0x3456, pc: 9 }], stack: [{ slot: 1, address: 0x4567, tag: "integer", value: 42 }], openUpvalues: [], tbc: [] };
const transition: LuaTransition = { id: "t1", step: 7, fromStep: 6, toStep: 7, kind: "instruction", status: 1, thread: thread.address, frameAddress: 0x2345, activation: null, proto: null, pc: null, word: null, opcode: "YIELD", line: null, operation: "yielded", operands: [], branches: [], changes: [], eventHooks: [], description: "Coroutine yielded a value" };

describe("CoroutinesLab", () => {
  it("shows supplied status, frame and stack evidence without inventing yield/resume", () => {
    const html = renderToStaticMarkup(createElement(CoroutinesLab, { threads: [thread], snapshot }));
    expect(html).toContain("yield");
    expect(html).toContain("Lua frame");
    expect(html).toContain("integer: 42");
    expect(html).toContain("Yield/resume boundary unavailable");
  });

  it("shows a yield only when a matching transition explicitly records it", () => {
    const html = renderToStaticMarkup(createElement(CoroutinesLab, { threads: [thread], snapshot, transition }));
    expect(html).toContain("Yield observed");
    expect(html).toContain("step 6 → 7");
  });

  it("labels missing snapshots and empty inventories as unavailable", () => {
    const html = renderToStaticMarkup(createElement(CoroutinesLab, { threads: [thread] }));
    expect(html).toContain("Frame and stack snapshot unavailable");
    expect(html).toContain("Yield/resume boundary unavailable");
    expect(renderToStaticMarkup(createElement(CoroutinesLab, { threads: [] }))).toContain("Thread inventory unavailable");
  });
});
