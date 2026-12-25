import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LuaTrace, LuaTransition } from "../worker/protocol";
import { MetamethodsLab } from "./MetamethodsLab";

const transition: LuaTransition = {
  id: "t1", step: 4, fromStep: 3, toStep: 4, kind: "instruction", status: 0,
  thread: null, frameAddress: null, activation: null, proto: null, pc: null,
  word: null, opcode: null, line: null, operation: "called", operands: [],
  branches: [{ label: "fallback path", outcome: "taken", detail: "observed" }],
  changes: [], eventHooks: [], description: "Supplied call evidence",
};

const trace: LuaTrace = {
  hook: 7, step: 4, category: "runtime", name: "hook-name", file: "x.lua",
  line: 2, subject: 0, aux: 0, arg0: 0, arg1: 0, text: "trace detail",
};

describe("MetamethodsLab", () => {
  it("shows supplied call, branch and trace evidence without inventing a metamethod", () => {
    const html = renderToStaticMarkup(createElement(MetamethodsLab, { transitions: [transition], traces: [trace] }));
    expect(html).toContain("call observed");
    expect(html).toContain("fallback path: taken — observed");
    expect(html).toContain("runtime · hook-name — trace detail");
    expect(html).toContain("No named metamethod is identified");
    expect(html).not.toContain("__index");
  });

  it("marks absent evidence unavailable", () => {
    const html = renderToStaticMarkup(createElement(MetamethodsLab));
    expect(html).toContain("No call, fallback, or branch evidence supplied.");
    expect(html).toContain("No trace records supplied.");
  });
});
