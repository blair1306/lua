import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LuaProto } from "../worker/protocol";
import { CompilerLab, selectCompilerInstruction } from "./CompilerLab";

const proto: LuaProto = {
  name: "chunk", address: 0x1000, depth: 0, maxStack: 2, numParams: 0, isVararg: true,
  instructions: [{ pc: 0, word: 0x123, line: 1 }],
  constants: [{ tag: "string", value: "hello" }],
  upvalues: [{ name: "_ENV", instack: 1, index: 0, kind: 0 }],
  locals: [{ name: "x", startPc: 0, endPc: 1 }],
  children: [{
    name: "inner", address: 0x2000, depth: 1, maxStack: 1, numParams: 1, isVararg: false,
    instructions: [{ pc: 0, word: 0x456, line: 2 }], constants: [], upvalues: [], locals: [],
  }],
};

describe("CompilerLab", () => {
  it("shows supplied source and nested prototype evidence without claiming lexer/parser capture", () => {
    const html = renderToStaticMarkup(createElement(CompilerLab, { source: "local x = 'hello'", protos: [proto] }));
    expect(html).toContain("local x = &#x27;hello&#x27;");
    expect(html).toContain("Captured prototype evidence");
    expect(html).toContain("inner");
    expect(html).toContain("0x00000123");
    expect(html).toContain("Lexer tokens");
    expect(html).toContain("unavailable here");
    expect(html).not.toContain("captured tokens");
  });

  it("reports missing prototype evidence", () => {
    const html = renderToStaticMarkup(createElement(CompilerLab, { source: "", protos: [] }));
    expect(html).toContain("No prototype evidence supplied.");
    expect(html).toContain("(empty source)");
  });

  it("passes the exact selected prototype and instruction to the callback", () => {
    const onSelect = vi.fn();
    const instruction = proto.instructions[0];
    selectCompilerInstruction(onSelect, { proto, instruction });
    expect(onSelect).toHaveBeenCalledWith({ proto, instruction });
  });
});
