import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DeferredDetails } from "./DeferredDetails";

describe("DeferredDetails", () => {
  it("keeps collapsed content out of the initial tree until the person opens it", () => {
    const html = renderToStaticMarkup(
      <DeferredDetails summary="Explore details"><div>Expensive hidden panel</div></DeferredDetails>,
    );
    expect(html).toContain("<summary>Explore details</summary>");
    expect(html).not.toContain("Expensive hidden panel");
  });
});
