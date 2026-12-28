import { expect, test } from "@playwright/test";

test("production deployment serves Lua and runtime third-party notices", async ({ page }) => {
  await page.goto("/");
  const response = await page.request.get(new URL("./THIRD-PARTY-NOTICES.txt", page.url()).toString());
  expect(response.ok()).toBe(true);
  const notices = await response.text();
  expect(notices).toContain("Lua 5.5.1");
  expect(notices).toContain("Lua.org, PUC-Rio");
  expect(notices).toContain("Emscripten-generated JavaScript glue");
  expect(notices).toContain("Node.js source portions included by Emscripten");
  expect(notices).toContain("musl libc included by Emscripten");
  expect(notices).toContain("@codemirror/state");
  expect(notices).toContain("Copyright (c) Facebook, Inc.");
});
