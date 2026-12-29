import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DecodedInstruction } from "../engine/opcodes";
import type { LuaProto, LuaTrace } from "../worker/protocol";
import { CompilerFlow } from "./CompilerFlow";

function tokenTrace(hook: number, arg0: number, text: string, line: number): LuaTrace {
  return {
    hook, step: hook, category: "compiler", name: "token", file: "llex.c", line,
    subject: 0, aux: 0, arg0, arg1: line, text,
  };
}

function expdescTrace(
  hook: number,
  line: number,
  kind: number,
  overrides: Partial<NonNullable<LuaTrace["expdesc"]>> = {},
): LuaTrace {
  return {
    hook, step: hook, category: "compiler", name: "expdesc", file: "lparser.c", line,
    subject: 0, aux: 0, arg0: kind, arg1: 0,
    expdesc: {
      kind, info: 0, t: -1, f: -1, pc: 4, freereg: 2, nactvar: 1, nk: 3,
      functionDepth: 0, blockCount: 1, blocks: [], tableReg: 0, index: 0,
      readOnly: false, keyString: 0, regIndex: -1, varIndex: -1,
      integer: 0, number: 0, stringAddress: 0,
      ...overrides,
    },
  };
}

const tokens: LuaTrace[] = [
  tokenTrace(1, 258, "local", 11),
  tokenTrace(2, 269, "x", 12),
  tokenTrace(3, 61, "=", 12),
];

const expdescTraces: LuaTrace[] = [
  expdescTrace(2, 12, 9, { pc: 4, freereg: 2, nactvar: 1, nk: 3, t: -1, f: -1, blockCount: 1 }),
  expdescTrace(4, 13, 4, { pc: 5, freereg: 3, nactvar: 1, nk: 4, t: 6, f: 7, blockCount: 2 }),
];

const proto: LuaProto = {
  name: "chunk",
  address: 0x1000,
  depth: 0,
  maxStack: 3,
  numParams: 0,
  isVararg: false,
  instructions: [
    { pc: 0, word: 0x00000001, line: 12 },
    { pc: 1, word: 0x00000002, line: 13 },
  ],
  constants: [{ tag: "string", value: "hello" }],
  upvalues: [{ name: "_ENV", instack: 1, index: 0, kind: 0 }],
  locals: [{ name: "x", startPc: 0, endPc: 2 }],
};

const instruction: DecodedInstruction = {
  word: 0x00000001,
  opcode: 1,
  name: "LOADK",
  format: "iABx",
  fields: [
    { name: "Bx", value: 0, width: 17 },
    { name: "A", value: 0, width: 8 },
    { name: "Op", value: 1, width: 7 },
  ],
};

describe("CompilerFlow", () => {
  it("renders four pipeline stages with real counts, real values, and evidence labels", () => {
    const html = renderToStaticMarkup(<CompilerFlow
      tokens={tokens}
      expdescTraces={expdescTraces}
      proto={proto}
      instruction={instruction}
      selectedHook={2}
    />);
    expect(html).toContain(">Tokens</button>");
    expect(html).toContain(">Expression states</button>");
    expect(html).toContain(">Prototype data</button>");
    expect(html).toContain(">Bytecode</button>");
    expect(html).toContain("3 tokens");
    expect(html).toContain("2 expression snapshots");
    expect(html).toContain("1 K · 1 U · 1 locals · 2 instructions");
    expect(html).toContain("LOADK · 3 fields");
    expect(html).toContain("Captured trace");
    expect(html).toContain("Static evidence");
    expect(html).toContain("x · llex.c:12 · token 269 · hook 2 · step 2");
    expect(html).toContain("VLOCAL · pc 4 · freereg 2 · locals 1 · K 3 · t:-1 f:-1 · blocks 1 · hook 2");
    expect(html).toContain("chunk @0x1000 · depth 0 · params 0 · maxStack 3");
    expect(html).toContain("K[0]");
    expect(html).toContain("hello");
    expect(html).toContain("U[0]");
    expect(html).toContain("_ENV");
    expect(html).toContain("stack[0] · kind 0");
    expect(html).toContain("PC 0–2");
    expect(html).toContain("PC 0 · LOADK · 0x00000001 · iABx · opcode 1");
    expect(html).toContain("no token streams, parser decisions, or sub-events are reconstructed");
    expect(html).toContain('data-active="true"');
    expect(html).toContain('aria-current="step"');
  });

  it("highlights the selected hook and active PC row with aria-pressed and aria-current", () => {
    const html = renderToStaticMarkup(<CompilerFlow
      tokens={tokens}
      expdescTraces={expdescTraces}
      proto={proto}
      instruction={instruction}
      selectedHook={2}
    />);
    expect(html).toContain('aria-pressed="true" aria-current="true" title="llex.c:12 · token 269 · hook 2"');
    expect(html).toContain('aria-pressed="true" aria-current="true" title="lparser.c:12 · hook 2"');
    expect(html).toContain('aria-pressed="true" aria-current="true"><span class="compiler-flow__row-key">PC 0</span>');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(3);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(4);
  });

  it("renders only supplied prototype entries without inventing constants, upvalues, locals, or instructions", () => {
    const sparseProto: LuaProto = {
      ...proto,
      constants: [{ tag: "number", value: 7 }],
      upvalues: [],
      locals: [],
      instructions: [],
    };
    const html = renderToStaticMarkup(<CompilerFlow proto={sparseProto} />);
    expect(html).toContain("K[0]");
    expect(html).toContain(">7<");
    expect(html).toContain("No upvalues in this prototype.");
    expect(html).toContain("No locals in this prototype.");
    expect(html).toContain("No captured instructions in this prototype.");
    expect(html).not.toContain("U[0]");
    expect(html).not.toContain("PC 0");
    expect(html).toContain("Selected hook: unavailable");
  });

  it("labels unavailable stages explicitly when no evidence is supplied", () => {
    const html = renderToStaticMarkup(<CompilerFlow />);
    expect(html).toContain("0 tokens");
    expect(html).toContain("0 expression snapshots");
    expect(html).toContain("0 prototype entries");
    expect(html).toContain("0 decoded instructions");
    expect(html).toContain("Token traces unavailable");
    expect(html).toContain("Expression states unavailable");
    expect(html).toContain("Prototype data unavailable");
    expect(html).toContain("Bytecode unavailable");
    expect(html).toContain("no token streams, parser decisions, or sub-events are reconstructed");
    expect(html).toContain(">Play</button>");
  });

  it("disables automatic playback under reduced motion while keeping manual stage navigation", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    try {
      const html = renderToStaticMarkup(<CompilerFlow tokens={tokens} selectedHook={2} />);
      expect(html).toContain('disabled="" aria-label="Playback disabled by reduced-motion preference"');
      expect(html).toContain("Play unavailable");
      expect(html).toContain("automatic playback is disabled");
      expect(html).toContain("Previous stage");
      expect(html).toContain("Next stage");
      expect(html).not.toContain('class="compiler-flow__flow is-animating"');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
