import { describe, expect, it } from "vitest";
import { buildMacroExpansion, buildSymbolPreview, symbolKind, tokenizeCLine } from "./cSource";

describe("tokenizeCLine", () => {
  it("keeps strings and comments separate from identifiers", () => {
    const tokens = tokenizeCLine('const char *name = "lua"; // return value');
    expect(tokens.filter((token) => token.kind === "identifier").map((token) => token.text))
      .toEqual(["const", "char", "name"]);
    expect(tokens.find((token) => token.kind === "string")?.text).toBe('"lua"');
    expect(tokens.at(-1)).toEqual({ text: "// return value", kind: "comment" });
  });
  it("classifies the whole line as a comment when it starts a block comment", () => {
    expect(tokenizeCLine(" * lua_State is a per-thread state")).toEqual([
      { text: " * lua_State is a per-thread state", kind: "comment" },
    ]);
  });
  it("turns escaped quotes inside a character literal into one token", () => {
    expect(tokenizeCLine("c = '\\'';").find((token) => token.kind === "string"))
      .toEqual({ text: "'\\''", kind: "string" });
  });
});

describe("symbol preview", () => {
  it("recognizes macros and builds a surrounding context snippet", () => {
    const sources = { "lobject.h": "line1\n#define setivalue(v,x) \\\nline3" };
    expect(symbolKind("#define setivalue(v,x)")).toBe("macro");
    const preview = buildSymbolPreview("setivalue", [{ file: "lobject.h", line: 2 }], sources);
    expect(preview).toMatchObject({ kind: "macro", file: "lobject.h", line: 2 });
    expect(preview?.snippet.map((line) => line.number)).toEqual([1, 2, 3]);
  });
  it("returns undefined when the symbol has no recorded definition", () => {
    expect(buildSymbolPreview("missing", undefined, {})).toBeUndefined();
  });
  it("substitutes call-site arguments into a multi-line macro definition", () => {
    const sources = {
      "lobject.h": "#define setivalue(obj,x) \\\n  { TValue *io=(obj); val_(io).i=(x); }",
    };
    const preview = buildSymbolPreview(
      "setivalue",
      [{ file: "lobject.h", line: 1 }],
      sources,
      1,
      "setivalue(ra, result);",
    );
    expect(preview?.expansion).toBe("{ TValue *io=(ra); val_(io).i=(result); }");
  });
  it("keeps nested parentheses inside macro arguments", () => {
    const sources = { "x.h": "#define twice(x) ((x) + (x))" };
    expect(buildSymbolPreview("twice", [{ file: "x.h", line: 1 }], sources, 1, "twice(f(a, b))")?.expansion)
      .toBe("((f(a, b)) + (f(a, b)))");
  });
  it("reports one nested macro level with preserved argument bindings", () => {
    const sources = {
      "x.h": [
        "#define setvalue(obj,x) { TValue *io=(obj); val_(io).i=(x); }",
        "#define val_(o) ((o)->value_)",
      ].join("\n"),
    };
    const symbols = {
      setvalue: [{ file: "x.h", line: 1 }],
      val_: [{ file: "x.h", line: 2 }],
    };
    const first = buildMacroExpansion("setvalue", sources, symbols, "setvalue(ra, result)");
    expect(first?.bindings).toEqual([
      { param: "obj", argument: "ra" },
      { param: "x", argument: "result" },
    ]);
    expect(first?.nestedCalls.map((call) => call.name)).toEqual(["val_"]);
    const second = buildMacroExpansion("val_", sources, symbols,
      first!.nestedCalls[0].callText, ["setvalue"]);
    expect(second?.bindings).toEqual([{ param: "o", argument: "io" }]);
    expect(second?.body).toBe("((io)->value_)");
  });
  it("guards macro cycles and flags preprocessor stringification", () => {
    const sources = {
      "x.h": [
        "#define twice(x) (x + twice(x))",
        "#define text(x) #x",
      ].join("\n"),
    };
    const symbols = {
      twice: [{ file: "x.h", line: 1 }],
      text: [{ file: "x.h", line: 2 }],
    };
    const cycle = buildMacroExpansion("twice", sources, symbols, "twice(1)", ["twice"]);
    expect(cycle?.cycle).toBe(true);
    expect(cycle?.warning).toContain("Cycle guard");
    const pasted = buildMacroExpansion("text", sources, symbols, "text(hello)");
    expect(pasted?.warning).toContain("stringification");
  });
});
