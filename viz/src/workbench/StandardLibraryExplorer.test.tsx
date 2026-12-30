import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LIBRARY_ENTRIES, StandardLibraryExplorer } from "./StandardLibraryExplorer";

describe("StandardLibraryExplorer", () => {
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
