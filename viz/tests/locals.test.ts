import { describe, expect, it } from "vitest";
import type { LuaProto } from "../src/worker/protocol";
import { liveLocalName } from "../src/workbench/locals";

const proto = {
  name: "nested",
  address: 1,
  depth: 1,
  maxStack: 4,
  numParams: 1,
  isVararg: false,
  instructions: [],
  constants: [],
  upvalues: [],
  locals: [
    { name: "arg", startPc: 0, endPc: 10 },
    { name: "inner", startPc: 3, endPc: 7 },
    { name: "later", startPc: 7, endPc: 10 },
  ],
} satisfies LuaProto;

describe("Proto local lifetimes", () => {
  it("uses inclusive start and exclusive end PCs", () => {
    expect(liveLocalName(proto, 2, 0)).toBe("arg");
    expect(liveLocalName(proto, 3, 1)).toBe("inner");
    expect(liveLocalName(proto, 7, 1)).toBe("later");
    expect(liveLocalName(proto, 10, 0)).toBeUndefined();
  });

  it("does not label invalid register indices", () => {
    expect(liveLocalName(proto, 4, 8)).toBeUndefined();
    expect(liveLocalName(proto, 4, -1)).toBeUndefined();
  });
});
