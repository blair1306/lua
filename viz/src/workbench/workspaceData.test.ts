import { describe, expect, it } from "vitest";
import { chapters } from "../curriculum/chapters";
import { chapterChecks } from "../curriculum/checks";
import { referenceLessonStops, referenceLessonFixture } from "../curriculum/lesson";
import { luaLayers, luaConnections, layerForChapter } from "../curriculum/map";
import {
  createEmptyWorkspace,
  exportWorkspace,
  importWorkspace,
  loadWorkspace,
  saveWorkspace,
  searchNotes,
  validateWorkspace,
  clearWorkspace,
  planWorkspaceImport,
  WORKSPACE_STORAGE_KEY,
} from "./workspaceData";

describe("curriculum map and checks", () => {
  it("assigns every one of the 14 chapters to a layer", () => {
    expect(chapters).toHaveLength(14);
    expect(chapterChecks).toHaveLength(14);
    for (let index = 0; index < chapters.length; index++)
      expect(layerForChapter(index), `chapter ${index + 1}`).toBeDefined();
  });
  it("has connections only between known layers", () => {
    const ids = new Set(luaLayers.map((layer) => layer.id));
    for (const connection of luaConnections) {
      expect(ids.has(connection.from)).toBe(true);
      expect(ids.has(connection.to)).toBe(true);
    }
  });
  it("keeps reference lesson order and separates read from run stops", () => {
    expect(referenceLessonStops.map((stop) => stop.step)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(referenceLessonStops.filter((stop) => stop.action.kind === "read")).toHaveLength(4);
    expect(referenceLessonFixture).toContain("local c = a + b");
  });
});

describe("local workspace", () => {
  it("round-trips through export/import and rejects malformed data", () => {
    const workspace = createEmptyWorkspace();
    workspace.view = "guided";
    workspace.chapterIndex = 5;
    workspace.lessonStop = 3;
    const imported = importWorkspace(exportWorkspace(workspace));
    expect(imported.data).toMatchObject({ view: "guided", chapterIndex: 5, lessonStop: 3 });
    expect(validateWorkspace({ version: 99 })).toBe(false);
    expect(importWorkspace("not json").error).toBeTruthy();
    expect(importWorkspace(JSON.stringify({ version: 1 })).error).toBeTruthy();
    expect(importWorkspace(JSON.stringify({ ...workspace, checkResponses: null })).error).toBeTruthy();
  });
  it("persists to storage and safely loads corrupt data", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    };
    const workspace = createEmptyWorkspace();
    workspace.notes.push({
      id: "n1",
      chapterIndex: 5,
      file: "lvm.c",
      line: 1512,
      symbol: "OP_ADD",
      text: "Fast path skips MMBIN",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(saveWorkspace(workspace, storage).ok).toBe(true);
    expect(loadWorkspace(storage).data.notes).toHaveLength(1);
    store.set(WORKSPACE_STORAGE_KEY, "{broken");
    expect(loadWorkspace(storage).error).toMatch(/could not be read/);
    expect(searchNotes(workspace.notes, "mmbin")).toHaveLength(1);
    expect(searchNotes(workspace.notes, "lvm.c")).toHaveLength(1);
    expect(searchNotes(workspace.notes, "missing")).toHaveLength(0);
    expect(clearWorkspace(storage).ok).toBe(true);
    expect(loadWorkspace(storage).restored).toBe(false);
  });
  it("rejects malformed nested workspace data and previews conflicts", () => {
    const workspace = createEmptyWorkspace();
    workspace.chapterIndex = 5;
    workspace.notes.push({
      id: "n1", chapterIndex: 5, file: "lvm.c", line: 1512, text: "existing",
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const badCollections = [
      { ...workspace, checkResponses: null },
      { ...workspace, notes: [{ ...workspace.notes[0], line: 0 }] },
      { ...workspace, notes: [workspace.notes[0], workspace.notes[0]] },
      { ...workspace, completedStops: ["x", "x"] },
      { ...workspace, layout: { ...workspace.layout, colWeights: [1, 2] } },
      { ...workspace, experimentsByChapter: { 99: "return 1" } },
    ];
    for (const candidate of badCollections) expect(validateWorkspace(candidate)).toBe(false);
    const incoming = { ...createEmptyWorkspace(), notes: [{ ...workspace.notes[0], text: "incoming" }] };
    const plan = planWorkspaceImport(workspace, JSON.stringify(incoming));
    expect(plan.error).toBeUndefined();
    expect(plan.conflicts?.some((conflict) => conflict.kind === "note")).toBe(true);
    expect(planWorkspaceImport(workspace, JSON.stringify({ ...incoming, version: 1 })).error).toContain("Unsupported");
  });
  it("migrates version 1 experiments without restoring execution targets", () => {
    const old = {
      version: 1, view: "guided", chapterIndex: 5, lessonStop: 2, sourceFile: "lvm.c",
      sourceLine: 1512, code: "return 1", experiment: "return 2", experimentDrafts: ["return 3"],
      completedStops: ["a"], checkResponses: {}, notes: [], bookmarks: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const store = new Map([["lua-internals-lab.workspace.v1", JSON.stringify(old)]]);
    const loaded = loadWorkspace({ getItem: (key) => store.get(key) ?? null });
    expect(loaded.restored).toBe(true);
    expect(loaded.data.experimentsByChapter["5"]).toBe("return 2");
    expect(loaded.data.experimentHistoryByChapter["5"]).toEqual(["return 3"]);
  });
});
