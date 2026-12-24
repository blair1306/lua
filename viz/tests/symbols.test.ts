import { describe, expect, it } from "vitest";
import symbolData from "../src/generated/cSymbols.json";
import sourceData from "../src/generated/cSources.json";
import { buildSymbolIndex } from "../src/engine/cSource";

const symbols = symbolData as Record<string, Array<{ file: string; line: number }>>;
const keywords = ["if", "for", "while", "return", "struct", "typedef", "define"];

describe("bundled C symbol index", () => {
  it("contains real function, type, and macro definitions", () => {
    expect(symbols.luaH_newkey?.some((site) => site.file === "ltable.c")).toBe(true);
    expect(symbols.TValue?.length).toBeGreaterThan(0);
    expect(symbols.LUA_REGISTRYINDEX?.some((site) => site.file === "lua.h")).toBe(true);
    for (const name of ["index2value", "luaD_precall", "internshrstr", "op_arith_aux"])
      expect(symbols[name]?.length, name).toBeGreaterThan(0);
  });

  it("ignores declaration-like prose and keyword-like function names", () => {
    for (const fake of ["index", "functions", "later", "if", "return"])
      expect(symbols[fake]).toBeUndefined();
  });

  it("rebuilds the definition index from bundled originals in the browser", () => {
    const rebuilt = buildSymbolIndex(sourceData as Record<string, string>);
    for (const name of ["index2value", "luaD_precall", "internshrstr", "op_arith_aux", "TValue", "LUA_REGISTRYINDEX"]) {
      expect(rebuilt[name]?.length, name).toBeGreaterThan(0);
      expect(rebuilt[name][0]).toHaveProperty("kind");
    }
    for (const fake of ["index", "functions", "later"]) expect(rebuilt[fake]).toBeUndefined();
    expect(Object.keys(rebuilt).length).toBeGreaterThan(1500);
  });
  it("excludes C keywords and numeric pseudo-symbols", () => {
    for (const keyword of keywords)
      expect(symbols[keyword]).toBeUndefined();
    expect(Object.keys(symbols).every((name) => /^[A-Za-z_]\w*$/.test(name))).toBe(true);
  });
});
