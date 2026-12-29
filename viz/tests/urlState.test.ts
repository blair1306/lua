import { describe, expect, it } from "vitest";
import { decodeWorkbenchHash, encodeWorkbenchHash } from "../src/engine/urlState";

describe("shareable workbench state", () => {
  it("round-trips UTF-8 Lua source and execution context", async () => {
    const state = {
      code: `local greeting = "こんにちは"\nreturn greeting .. " 🌙"\n`.repeat(8),
      chapter: 8,
      step: 37,
    };
    const hash = await encodeWorkbenchHash(state);
    await expect(decodeWorkbenchHash(hash)).resolves.toEqual(state);
  });

  it("ignores an empty hash and rejects invalid chapters, steps and encodings", async () => {
    await expect(decodeWorkbenchHash("#")).resolves.toBeUndefined();
    const hash = await encodeWorkbenchHash({ code: "return 1", chapter: -1, step: 0 });
    await expect(decodeWorkbenchHash(hash)).resolves.toEqual({ code: "return 1", chapter: -1, step: 0 });
    await expect(decodeWorkbenchHash("#lua=bcmV0dXJuIDE&ch=99&step=0")).rejects.toThrow("chapter");
    await expect(decodeWorkbenchHash("#lua=bcmV0dXJuIDE&ch=-1&step=-4")).rejects.toThrow("step");
    await expect(decodeWorkbenchHash("#lua=z***&ch=-1&step=0")).rejects.toThrow("base64");
    await expect(encodeWorkbenchHash({ code: "x".repeat(200_001), chapter: -1, step: 0 })).rejects.toThrow("too large");
  });
});
