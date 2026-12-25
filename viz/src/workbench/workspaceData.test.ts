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
  migrateWorkspace,
  resolveMachineBreakpoints,
  resolveMachineCode,
  saveWorkspace,
  searchNotes,
  validateWorkspace,
  clearWorkspace,
  planWorkspaceImport,
  resolveReplayTarget,
  validateReplayTarget,
  MAX_REPLAY_STEP,
  WORKSPACE_STORAGE_KEY,
  type WorkspaceData,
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
  it("defaults to the Machine view with independent machine fields", () => {
    const workspace = createEmptyWorkspace();
    expect(workspace.view).toBe("machine");
    expect(workspace.machineCode).toBe("");
    expect(workspace.machineBreakpoints).toEqual([]);
    expect(workspace.machineWatches).toEqual([]);
    expect(validateWorkspace(workspace)).toBe(true);
  });

  it("round-trips through export/import and rejects malformed data", () => {
    const workspace = createEmptyWorkspace();
    workspace.view = "guided";
    workspace.chapterIndex = 5;
    workspace.lessonStop = 3;
    workspace.machineCode = "local machine = 42";
    workspace.machineBreakpoints = [3, 9];
    workspace.machineWatches = [
      { id: "w1", kind: "local", local: "machine", label: "machine" },
      { id: "w2", kind: "upvalue", upvalue: "captured", proto: "main" },
      { id: "w3", kind: "field", local: "t", key: "x" },
      { id: "w4", kind: "object", path: ["t"] },
    ];
    const imported = importWorkspace(exportWorkspace(workspace));
    expect(imported.data).toMatchObject({
      view: "guided",
      chapterIndex: 5,
      lessonStop: 3,
      machineCode: "local machine = 42",
      machineBreakpoints: [3, 9],
      machineWatches: workspace.machineWatches,
    });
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

  it("migrates version 1 experiments without restoring execution targets or fabricating a machine draft", () => {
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
    expect(loaded.data.machineCode).toBeUndefined();
    expect(loaded.data.machineBreakpoints).toBeUndefined();
    expect(resolveMachineCode(loaded.data)).toBe("return 1");
    expect(resolveMachineBreakpoints(loaded.data)).toEqual([]);
  });

  it("accepts legacy v2 workspaces without machine fields and resolves safe defaults", () => {
    const legacy: WorkspaceData = createEmptyWorkspace();
    delete legacy.machineCode;
    delete legacy.machineBreakpoints;
    delete legacy.machineWatches;
    legacy.view = "map";
    legacy.chapterIndex = 5;
    legacy.code = "return 7";
    legacy.breakpoints = [2, 8];
    legacy.experimentsByChapter["5"] = "return 8";
    legacy.notes.push({
      id: "n1", chapterIndex: 5, file: "lvm.c", line: 1512, text: "legacy note",
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    });
    legacy.bookmarks.push({
      id: "b1", chapterIndex: 5, file: "lvm.c", line: 1512, label: "legacy bookmark",
    });
    legacy.checkResponses["5"] = { answer: "a", citations: "lvm.c:1512", completed: true };

    expect(validateWorkspace(legacy)).toBe(true);
    const migrated = migrateWorkspace(legacy);
    expect(migrated).toBeDefined();
    expect(migrated?.code).toBe("return 7");
    expect(migrated?.machineCode).toBeUndefined();
    expect(migrated?.machineBreakpoints).toBeUndefined();
    expect(migrated?.machineWatches).toBeUndefined();
    expect(resolveMachineCode(migrated!)).toBe("return 7");
    expect(resolveMachineBreakpoints(migrated!)).toEqual([2, 8]);
    expect(migrated?.notes[0].text).toBe("legacy note");
    expect(migrated?.bookmarks[0].label).toBe("legacy bookmark");
    expect(migrated?.checkResponses["5"].completed).toBe(true);
    expect(migrated?.experimentsByChapter["5"]).toBe("return 8");

    const imported = importWorkspace(exportWorkspace(legacy));
    expect(imported.data?.notes[0].text).toBe("legacy note");
    expect(imported.data?.machineCode).toBeUndefined();
  });

  it("keeps the independent Machine draft through chapter experiments and reloads", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    };
    const workspace = createEmptyWorkspace();
    workspace.view = "guided";
    workspace.chapterIndex = 5;
    workspace.machineCode = "local machine = 'mine'";
    workspace.machineBreakpoints = [4, 12];
    workspace.machineWatches = [{ id: "w1", kind: "local", local: "machine" }];
    workspace.code = referenceLessonFixture;
    workspace.experimentsByChapter["5"] = "return 99";
    workspace.experimentHistoryByChapter["5"] = ["return 98"];
    workspace.activeExperimentChapter = 5;

    expect(saveWorkspace(workspace, storage).ok).toBe(true);
    const loaded = loadWorkspace(storage);
    expect(loaded.restored).toBe(true);
    expect(loaded.data.machineCode).toBe("local machine = 'mine'");
    expect(loaded.data.machineBreakpoints).toEqual([4, 12]);
    expect(loaded.data.machineWatches).toEqual([{ id: "w1", kind: "local", local: "machine" }]);
    expect(loaded.data.code).toBe(referenceLessonFixture);
    expect(loaded.data.experimentsByChapter["5"]).toBe("return 99");

    const nextChapter = {
      ...loaded.data,
      chapterIndex: 6,
      code: "return 6",
      experimentsByChapter: { ...loaded.data.experimentsByChapter, "6": "return 60" },
      experimentHistoryByChapter: { ...loaded.data.experimentHistoryByChapter, "6": ["return 6"] },
      activeExperimentChapter: 6,
    };
    expect(saveWorkspace(nextChapter, storage).ok).toBe(true);
    const reloaded = loadWorkspace(storage);
    expect(reloaded.data.machineCode).toBe("local machine = 'mine'");
    expect(reloaded.data.machineBreakpoints).toEqual([4, 12]);
    expect(reloaded.data.machineWatches).toEqual([{ id: "w1", kind: "local", local: "machine" }]);
    expect(reloaded.data.code).toBe("return 6");
    expect(reloaded.data.experimentsByChapter["6"]).toBe("return 60");
  });

  it("validates machine fields and repairs malformed machine data without losing other work", () => {
    const workspace = createEmptyWorkspace();
    workspace.chapterIndex = 5;
    workspace.notes.push({
      id: "n1", chapterIndex: 5, file: "lvm.c", line: 1512, text: "existing",
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    });
    workspace.bookmarks.push({
      id: "b1", chapterIndex: 5, file: "lvm.c", line: 1512, label: "existing bookmark",
    });
    workspace.checkResponses["5"] = { answer: "answer", citations: "lvm.c:1512", completed: true };
    workspace.experimentsByChapter["5"] = "return 2";

    const malformed = [
      { ...workspace, machineCode: 7 },
      { ...workspace, machineCode: "x".repeat(1_000_001) },
      { ...workspace, machineBreakpoints: "1,2" },
      { ...workspace, machineBreakpoints: [0] },
      { ...workspace, machineBreakpoints: [1, 1.5] },
      { ...workspace, machineBreakpoints: Array.from({ length: 10_001 }, (_, index) => index + 1) },
      { ...workspace, machineWatches: "x" },
      { ...workspace, machineWatches: [{ id: "w", kind: "local" }] },
      { ...workspace, machineWatches: [{ id: "w", kind: "upvalue" }] },
      { ...workspace, machineWatches: [{ id: "w", kind: "object" }] },
      { ...workspace, machineWatches: [{ id: "w", kind: "field", local: "t" }] },
      { ...workspace, machineWatches: [{ id: "w", kind: "local", local: "x", value: 1 }] },
      { ...workspace, machineWatches: [{ id: "w", kind: "local", local: "x", address: 0x1000 }] },
      { ...workspace, machineWatches: [{ id: "w", kind: "local", local: "x" }, { id: "w", kind: "local", local: "y" }] },
      { ...workspace, machineWatches: [{ id: "w", kind: "local", local: "x", path: [{ nested: true }] }] },
    ];
    for (const candidate of malformed) expect(validateWorkspace(candidate)).toBe(false);
    expect(importWorkspace(JSON.stringify({ ...workspace, machineCode: 7 })).error).toBeTruthy();
    expect(importWorkspace(JSON.stringify({
      ...workspace,
      machineWatches: [{ id: "w", kind: "local", local: "x", address: 0x1000 }],
    })).error).toBeTruthy();

    const corrupt = {
      ...workspace,
      machineCode: 42,
      machineBreakpoints: ["bad"],
      machineWatches: [
        { id: "good", kind: "local", local: "x" },
        { id: "bad", kind: "local", local: "y", address: 0x1234 },
      ],
    };
    const migrated = migrateWorkspace(corrupt);
    expect(migrated).toBeDefined();
    expect(migrated?.machineCode).toBeUndefined();
    expect(migrated?.machineBreakpoints).toBeUndefined();
    expect(migrated?.machineWatches).toEqual([{ id: "good", kind: "local", local: "x" }]);
    expect(migrated?.notes).toEqual(workspace.notes);
    expect(migrated?.bookmarks).toEqual(workspace.bookmarks);
    expect(migrated?.checkResponses).toEqual(workspace.checkResponses);
    expect(migrated?.experimentsByChapter).toEqual(workspace.experimentsByChapter);
  });

  it("exports only stable workspace and watch intent fields", () => {
    const workspace = createEmptyWorkspace();
    workspace.machineCode = "return 1";
    workspace.machineWatches = [{ id: "w", kind: "local", local: "a" }];
    const withRuntime = {
      ...workspace,
      traces: [{ step: 1 }],
      heap: [{ address: 0x1000 }],
      liveValues: { a: { tag: "integer", value: 1 } },
      replayResult: { step: 4 },
      machineWatches: [{ id: "w", kind: "local", local: "a", value: 1, address: 0x1000 }],
    } as unknown as WorkspaceData;
    const exported = JSON.parse(exportWorkspace(withRuntime));
    expect(exported.traces).toBeUndefined();
    expect(exported.heap).toBeUndefined();
    expect(exported.liveValues).toBeUndefined();
    expect(exported.replayResult).toBeUndefined();
    expect(exported.machineCode).toBe("return 1");
    expect(exported.machineWatches).toBeUndefined();
    const safeRaw = exportWorkspace(workspace);
    expect(JSON.parse(safeRaw).machineWatches).toEqual([{ id: "w", kind: "local", local: "a" }]);
    expect(safeRaw).not.toMatch(/address|traces|heap|liveValues|replayResult/);
    const store = new Map<string, string>();
    expect(saveWorkspace(withRuntime, {
      setItem: (key, value) => { store.set(key, value); },
    }).ok).toBe(true);
    const savedRaw = store.get(WORKSPACE_STORAGE_KEY) ?? "";
    expect(savedRaw).not.toMatch(/address|traces|heap|liveValues|replayResult/);
  });

  it("summarizes and flags Machine draft, breakpoint and watch conflicts on import", () => {
    const current = createEmptyWorkspace();
    current.code = "return 1";
    current.machineCode = "return 2";
    current.machineBreakpoints = [3];
    current.machineWatches = [{ id: "w1", kind: "local", local: "a" }];
    const incoming = createEmptyWorkspace();
    incoming.code = "return 1";
    incoming.machineCode = "return 3";
    incoming.machineBreakpoints = [7, 8];
    incoming.machineWatches = [{ id: "w2", kind: "local", local: "b" }];
    const plan = planWorkspaceImport(current, JSON.stringify(incoming));
    expect(plan.error).toBeUndefined();
    expect(plan.conflicts?.map((conflict) => conflict.kind))
      .toEqual(expect.arrayContaining(["machine-draft", "machine-breakpoints", "watch"]));
    expect(plan.conflicts?.some((conflict) => conflict.kind === "code")).toBe(false);
    expect(plan.summary?.some((entry) => entry.includes("No code will run"))).toBe(true);

    const empty = createEmptyWorkspace();
    const added = createEmptyWorkspace();
    added.machineCode = "local added = true";
    added.machineBreakpoints = [5];
    added.machineWatches = [{ id: "n1", kind: "local", local: "added" }];
    const addPlan = planWorkspaceImport(empty, JSON.stringify(added));
    expect(addPlan.conflicts).toEqual([]);
    expect(addPlan.summary?.some((entry) => entry.includes("independent Machine draft"))).toBe(true);
    expect(addPlan.summary?.some((entry) => entry.includes("Machine breakpoint"))).toBe(true);
    expect(addPlan.summary?.some((entry) => entry.includes("Machine watch"))).toBe(true);
  });

  it("defaults to stable Machine browsing tabs without saving a replay target", () => {
    const workspace = createEmptyWorkspace();
    expect(workspace.machineView).toEqual({ inspectorTab: "changes", narrowWorkspaceTab: "operation" });
    expect(workspace.replayTarget).toBeUndefined();
    expect(validateWorkspace(workspace)).toBe(true);
  });

  it("round-trips saved replay target and Machine view choices through storage and export", () => {
    const workspace = createEmptyWorkspace();
    workspace.chapterIndex = 5;
    workspace.lessonStop = 2;
    workspace.replayTarget = { step: 17, view: "guided", chapterIndex: 5, lessonStop: 2 };
    workspace.machineView = { inspectorTab: "watches", narrowWorkspaceTab: "objects" };
    expect(validateWorkspace(workspace)).toBe(true);
    expect(resolveReplayTarget(workspace)).toEqual(workspace.replayTarget);

    const imported = importWorkspace(exportWorkspace(workspace));
    expect(imported.error).toBeUndefined();
    expect(imported.data?.replayTarget).toEqual({
      step: 17, view: "guided", chapterIndex: 5, lessonStop: 2,
    });
    expect(imported.data?.machineView).toEqual({
      inspectorTab: "watches", narrowWorkspaceTab: "objects",
    });

    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    };
    expect(saveWorkspace(workspace, storage).ok).toBe(true);
    const loaded = loadWorkspace(storage);
    expect(loaded.restored).toBe(true);
    expect(loaded.data.replayTarget).toEqual(workspace.replayTarget);
    expect(loaded.data.machineView).toEqual(workspace.machineView);

    const noLessonStop = {
      ...workspace,
      replayTarget: { step: 0, view: "machine" as const, chapterIndex: -1 },
    };
    expect(validateWorkspace(noLessonStop)).toBe(true);
    expect(importWorkspace(exportWorkspace(noLessonStop)).data?.replayTarget).toEqual({
      step: 0, view: "machine", chapterIndex: -1,
    });
    expect(resolveReplayTarget(noLessonStop)).toEqual({ step: 0, view: "machine", chapterIndex: -1 });
  });

  it("keeps older v2 saves without replay target or Machine view state valid", () => {
    const legacy = createEmptyWorkspace();
    delete legacy.replayTarget;
    delete legacy.machineView;
    legacy.view = "guided";
    legacy.machineCode = "return 1";
    legacy.machineWatches = [{ id: "w1", kind: "local", local: "a" }];
    const raw = JSON.parse(JSON.stringify(legacy));
    expect("replayTarget" in raw).toBe(false);
    expect("machineView" in raw).toBe(false);
    expect(validateWorkspace(raw)).toBe(true);

    const migrated = migrateWorkspace(raw);
    expect(migrated).toBeDefined();
    expect(migrated?.machineCode).toBe("return 1");
    expect(migrated?.machineWatches).toEqual([{ id: "w1", kind: "local", local: "a" }]);
    expect(migrated?.replayTarget).toBeUndefined();
    expect(migrated?.machineView).toBeUndefined();
    expect(resolveReplayTarget(migrated!)).toBeUndefined();
    expect(importWorkspace(JSON.stringify(raw)).data?.machineView).toBeUndefined();
  });

  it("validates replay target bounds and view/chapter fields", () => {
    const workspace = createEmptyWorkspace();
    const withTarget = (replayTarget: unknown) => ({ ...workspace, replayTarget }) as unknown as WorkspaceData;
    for (const step of [0, 1, 1000, MAX_REPLAY_STEP]) {
      expect(validateWorkspace(withTarget({ step, view: "machine", chapterIndex: 13 })), `step ${step}`).toBe(true);
    }
    for (const step of [-1, 0.5, NaN, Infinity, MAX_REPLAY_STEP + 1, Number.MAX_SAFE_INTEGER]) {
      expect(validateWorkspace(withTarget({ step, view: "machine", chapterIndex: 0 })), `step ${step}`).toBe(false);
    }
    expect(validateWorkspace(withTarget({ step: 1, view: "map", chapterIndex: -1 }))).toBe(true);
    expect(validateWorkspace(withTarget({ step: 1, view: "workbench", chapterIndex: 0, lessonStop: 0 }))).toBe(true);
    expect(validateWorkspace(withTarget({ step: 1, view: "reference", chapterIndex: 13, lessonStop: 1000 }))).toBe(true);
    for (const target of [
      { step: 1, view: "compiler", chapterIndex: 0 },
      { step: 1, view: "machine", chapterIndex: -2 },
      { step: 1, view: "machine", chapterIndex: 14 },
      { step: 1, view: "machine", chapterIndex: 0, lessonStop: -1 },
      { step: 1, view: "machine", chapterIndex: 0, lessonStop: 1001 },
      { step: 1, view: "machine", chapterIndex: 0, lessonStop: 1.5 },
      { step: 1, view: "machine", chapterIndex: 0, pc: 12 },
      { step: 1, view: "machine", chapterIndex: 0, address: 0x1000 },
      { step: 1, view: "machine" },
    ]) {
      expect(validateReplayTarget(target)).toBe(false);
      expect(validateWorkspace(withTarget(target))).toBe(false);
      expect(importWorkspace(JSON.stringify(withTarget(target))).error).toBeTruthy();
    }
    expect(resolveReplayTarget(withTarget({ step: -1, view: "machine", chapterIndex: 0 }))).toBeUndefined();
    expect(resolveReplayTarget(withTarget({ step: 1, view: "machine", chapterIndex: 0, address: 1 }))).toBeUndefined();
  });

  it("repairs malformed replay target and Machine view fields but rejects strict imports", () => {
    const workspace = createEmptyWorkspace();
    workspace.chapterIndex = 5;
    workspace.notes.push({
      id: "n1", chapterIndex: 5, file: "lvm.c", line: 1512, text: "existing",
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    });
    workspace.bookmarks.push({
      id: "b1", chapterIndex: 5, file: "lvm.c", line: 1512, label: "existing bookmark",
    });
    workspace.checkResponses["5"] = { answer: "answer", citations: "lvm.c:1512", completed: true };
    workspace.experimentsByChapter["5"] = "return 2";

    const malformed = [
      { replayTarget: "step 1" },
      { replayTarget: { step: -1, view: "machine", chapterIndex: 0 } },
      { replayTarget: { step: 1.5, view: "machine", chapterIndex: 0 } },
      { replayTarget: { step: MAX_REPLAY_STEP + 1, view: "machine", chapterIndex: 0 } },
      { replayTarget: { step: 1, view: "bogus", chapterIndex: 0 } },
      { replayTarget: { step: 1, view: "machine", chapterIndex: 14 } },
      { replayTarget: { step: 1, view: "machine", chapterIndex: 0, lessonStop: 1001 } },
      { replayTarget: { step: 1, view: "machine", chapterIndex: 0, address: 0x1000 } },
      { machineView: "watches" },
      { machineView: { inspectorTab: "heap" } },
      { machineView: { narrowWorkspaceTab: "console" } },
      { machineView: { inspectorTab: "watches", pc: 12 } },
    ];
    for (const candidate of malformed) {
      const bad = { ...workspace, ...candidate };
      expect(validateWorkspace(bad)).toBe(false);
      expect(importWorkspace(JSON.stringify(bad)).error).toBeTruthy();
    }

    const corrupt = {
      ...workspace,
      replayTarget: { step: 9_999_999, view: "machine", chapterIndex: 0 },
      machineView: { inspectorTab: "events", narrowWorkspaceTab: "heap", address: 0x1000 },
    };
    const migrated = migrateWorkspace(corrupt);
    expect(migrated).toBeDefined();
    expect(migrated?.replayTarget).toBeUndefined();
    expect(migrated?.machineView).toEqual({ inspectorTab: "events" });
    expect(migrated?.notes).toEqual(workspace.notes);
    expect(migrated?.bookmarks).toEqual(workspace.bookmarks);
    expect(migrated?.checkResponses).toEqual(workspace.checkResponses);
    expect(migrated?.experimentsByChapter).toEqual(workspace.experimentsByChapter);

    const badView = migrateWorkspace({ ...workspace, machineView: "watches" });
    expect(badView).toBeDefined();
    expect(badView?.machineView).toBeUndefined();
    expect(badView?.notes).toEqual(workspace.notes);
  });

  it("summarizes and flags replay target and Machine view conflicts on import", () => {
    const current = createEmptyWorkspace();
    current.replayTarget = { step: 4, view: "guided", chapterIndex: 5, lessonStop: 1 };
    current.machineView = { inspectorTab: "events", narrowWorkspaceTab: "calls" };
    const incoming = createEmptyWorkspace();
    incoming.replayTarget = { step: 9, view: "machine", chapterIndex: -1 };
    incoming.machineView = { inspectorTab: "raw", narrowWorkspaceTab: "objects" };
    const plan = planWorkspaceImport(current, JSON.stringify(incoming));
    expect(plan.error).toBeUndefined();
    expect(plan.conflicts?.map((conflict) => conflict.kind))
      .toEqual(expect.arrayContaining(["replay-target", "machine-view"]));
    expect(plan.conflicts?.find((conflict) => conflict.kind === "replay-target")?.message)
      .toMatch(/explicit action/);
    expect(plan.conflicts?.some((conflict) => conflict.kind === "code")).toBe(false);

    const cleared = createEmptyWorkspace();
    const clearPlan = planWorkspaceImport(current, JSON.stringify(cleared));
    expect(clearPlan.conflicts?.map((conflict) => conflict.kind))
      .toEqual(expect.arrayContaining(["replay-target", "machine-view"]));
    expect(clearPlan.conflicts?.find((conflict) => conflict.kind === "machine-view")?.message)
      .toMatch(/defaults/);

    const empty = createEmptyWorkspace();
    const added = createEmptyWorkspace();
    added.replayTarget = { step: 2, view: "machine", chapterIndex: -1 };
    added.machineView = { inspectorTab: "watches", narrowWorkspaceTab: "editor" };
    const addPlan = planWorkspaceImport(empty, JSON.stringify(added));
    expect(addPlan.conflicts).toEqual([]);
    expect(addPlan.summary?.some((entry) => /replay target/i.test(entry))).toBe(true);
    expect(addPlan.summary?.some((entry) => /Machine inspector/i.test(entry))).toBe(true);
  });

  it("excludes runtime fields and unknown nested properties from canonical replay/Machine exports", () => {
    const workspace = createEmptyWorkspace();
    workspace.chapterIndex = 5;
    workspace.replayTarget = { step: 3, view: "machine", chapterIndex: 5, lessonStop: 0 };
    workspace.machineView = { inspectorTab: "watches", narrowWorkspaceTab: "objects" };
    const withRuntime = {
      ...workspace,
      replayTarget: {
        ...workspace.replayTarget,
        address: 0x1000,
        snapshot: { heap: [] },
        liveValues: { a: 1 },
      },
      machineView: {
        ...workspace.machineView,
        pc: 12,
        selectedObjectId: "o1",
        value: 42,
      },
      heapSnapshots: [{ address: 0x1000 }],
      traces: [{ step: 1 }],
    } as unknown as WorkspaceData;
    expect(validateWorkspace(withRuntime)).toBe(false);
    const exported = JSON.parse(exportWorkspace(withRuntime));
    expect(exported.heapSnapshots).toBeUndefined();
    expect(exported.traces).toBeUndefined();
    expect(exported.replayTarget).toBeUndefined();
    expect(exported.machineView).toEqual({ inspectorTab: "watches", narrowWorkspaceTab: "objects" });
    const raw = exportWorkspace(withRuntime);
    expect(raw).not.toMatch(/address|snapshot|liveValues|selectedObjectId|heapSnapshots|traces/);
    expect(JSON.parse(exportWorkspace(workspace)).replayTarget).toEqual({
      step: 3, view: "machine", chapterIndex: 5, lessonStop: 0,
    });
  });
});
