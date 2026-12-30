import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { JOURNEY_STAGES, LearningJourney, type JourneyStage } from "./LearningJourney";

describe("LearningJourney", () => {
  it("does not mark unavailable evidence complete or infer GC activity", () => {
    const evidence = Object.fromEntries(JOURNEY_STAGES.map(({ id }) => [id, id === "source"])) as Record<JourneyStage, boolean>;
    const html = renderToStaticMarkup(<LearningJourney evidence={evidence} onLoadExample={() => {}} onOpenStage={() => {}} />);
    expect(html).toContain("From Lua source to garbage collection");
    expect(html).toContain("0 of 6 stops completed");
    expect(html).toContain("Evidence not yet available");
    expect((html.match(/disabled=""/g) ?? [])).toHaveLength(5);
  });
});
