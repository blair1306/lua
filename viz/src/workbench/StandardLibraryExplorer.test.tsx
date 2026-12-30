import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LIBRARY_ENTRIES, StandardLibraryExplorer } from "./StandardLibraryExplorer";

describe("StandardLibraryExplorer", () => {
  it("links each catalog entry to a definition in the original Lua sources", () => {
    for (const { api, file, symbol } of LIBRARY_ENTRIES) {
      const source = readFileSync(resolve("..", file), "utf8");
      expect(source, `${api} → ${file}:${symbol}`).toMatch(new RegExp(`\\b(?:static\\s+)?int\\s+${symbol}\\s*\\(`));
    }
  });
  it("uses only supplied source locations", () => {
    const html = renderToStaticMarkup(<StandardLibraryExplorer
      symbols={{ math_sin: [{ file: "lmathlib.c", line: 42 }] }}
      onOpenSource={() => {}} onLoadExample={() => {}} />);
    expect(html).toContain("lmathlib.c");
    expect(html).toContain("line 42");
    expect(html).toContain("definition unavailable in the source index");
    expect(html).toContain('disabled=""');
    expect(LIBRARY_ENTRIES).toHaveLength(8);
  });
});
