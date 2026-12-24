export const WORKSPACE_VERSION = 2 as const;
export const WORKSPACE_STORAGE_KEY = "lua-internals-lab.workspace.v2";
export const LEGACY_WORKSPACE_STORAGE_KEYS = ["lua-internals-lab.workspace.v1"] as const;

export type WorkspaceView = "map" | "guided" | "workbench";
export type LayoutPreset = "default" | "compiler" | "table" | "guided" | "gc" | "custom";

export type ReadingNote = {
  id: string;
  chapterIndex: number;
  file: string;
  line: number;
  symbol?: string;
  text: string;
  createdAt: string;
  updatedAt: string;
  /** Source revision and excerpt captured with the anchor so drift is visible. */
  sourceRevision?: string;
  excerpt?: string;
};

export type Bookmark = {
  id: string;
  chapterIndex: number;
  file: string;
  line: number;
  label: string;
  sourceRevision?: string;
  excerpt?: string;
};

export type CheckResponse = {
  answer: string;
  citations: string;
  completed: boolean;
};

export type WorkspaceLayout = {
  preset: LayoutPreset;
  colWeights: [number, number, number];
  rowWeights: [number, number];
};

export type WorkspaceData = {
  version: typeof WORKSPACE_VERSION;
  view: WorkspaceView;
  chapterIndex: number;
  lessonStop: number;
  sourceFile: string;
  sourceLine: number;
  code: string;
  /** Current and historical experiments keyed by 0-based chapter index. */
  experimentsByChapter: Record<string, string>;
  experimentHistoryByChapter: Record<string, string[]>;
  activeExperimentChapter?: number;
  completedStops: string[];
  stopEvidence: Record<string, string>;
  predictions: Record<string, string>;
  checkResponses: Record<string, CheckResponse>;
  notes: ReadingNote[];
  bookmarks: Bookmark[];
  layout: WorkspaceLayout;
  editorTab?: "editor" | "compiler";
  pins: string[];
  breakpoints: number[];
  updatedAt: string;
};

export type ImportConflict = {
  kind: "code" | "note" | "bookmark" | "check" | "draft" | "progress" | "layout";
  message: string;
};

export type ImportPlan = {
  data?: WorkspaceData;
  error?: string;
  conflicts?: ImportConflict[];
  summary?: string[];
};

function defaultLocalStorage(): Storage | undefined {
  try {
    return typeof window !== "undefined" ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}

export function createEmptyWorkspace(): WorkspaceData {
  return {
    version: WORKSPACE_VERSION,
    view: "map",
    chapterIndex: -1,
    lessonStop: 0,
    sourceFile: "lvm.c",
    sourceLine: 1204,
    code: "",
    experimentsByChapter: {},
    experimentHistoryByChapter: {},
    completedStops: [],
    stopEvidence: {},
    predictions: {},
    checkResponses: {},
    notes: [],
    bookmarks: [],
    layout: { preset: "default", colWeights: [1, 1.28, 1.17], rowWeights: [1, 1] },
    editorTab: "editor",
    pins: ["lobject.h", "lstate.h"],
    breakpoints: [],
    updatedAt: new Date().toISOString(),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function validIdentifier(value: unknown) {
  return isString(value) && value.length > 0 && value.length <= 200;
}

function validLine(value: unknown) {
  return isInteger(value) && value >= 1 && value <= 1_000_000;
}

function validChapter(value: unknown) {
  return isInteger(value) && value >= -1 && value <= 13;
}

function validDate(value: unknown) {
  return isString(value) && !Number.isNaN(Date.parse(value));
}

function validWeights(value: unknown, length: number) {
  return Array.isArray(value) && value.length === length &&
    value.every((entry) => isNumber(entry) && entry > 0 && entry <= 100) &&
    value.reduce((sum, entry) => sum + (entry as number), 0) > 0;
}

function validateNote(value: unknown): value is ReadingNote {
  return isObject(value) && validIdentifier(value.id) && validChapter(value.chapterIndex) &&
    isString(value.file) && value.file.length > 0 && validLine(value.line) &&
    (value.symbol === undefined || isString(value.symbol)) &&
    isString(value.text) && value.text.length <= 100_000 &&
    validDate(value.createdAt) && validDate(value.updatedAt) &&
    (value.sourceRevision === undefined || isString(value.sourceRevision)) &&
    (value.excerpt === undefined || (isString(value.excerpt) && value.excerpt.length <= 5000));
}

function validateBookmark(value: unknown): value is Bookmark {
  return isObject(value) && validIdentifier(value.id) && validChapter(value.chapterIndex) &&
    isString(value.file) && value.file.length > 0 && validLine(value.line) &&
    isString(value.label) && value.label.length <= 500 &&
    (value.sourceRevision === undefined || isString(value.sourceRevision)) &&
    (value.excerpt === undefined || (isString(value.excerpt) && value.excerpt.length <= 5000));
}

export function validateWorkspace(value: unknown): value is WorkspaceData {
  if (!isObject(value) || value.version !== WORKSPACE_VERSION) return false;
  if (!["map", "guided", "workbench"].includes(value.view as string)) return false;
  if (!validChapter(value.chapterIndex) || !isInteger(value.lessonStop) ||
      value.lessonStop < 0 || value.lessonStop > 1000) return false;
  if (!isString(value.sourceFile) || value.sourceFile.length > 200 ||
      !isString(value.code) || value.code.length > 1_000_000) return false;
  if (!isInteger(value.sourceLine) || value.sourceLine < 0 || value.sourceLine > 1_000_000) return false;
  if (!validDate(value.updatedAt)) return false;
  if (!Array.isArray(value.completedStops) || !value.completedStops.every(validIdentifier) ||
      new Set(value.completedStops).size !== value.completedStops.length) return false;

  if (!isObject(value.experimentsByChapter) ||
      !Object.entries(value.experimentsByChapter).every(([key, entry]) =>
        /^\d+$/.test(key) && Number(key) >= 0 && Number(key) <= 13 && isString(entry) && entry.length <= 1_000_000))
    return false;
  if (!isObject(value.experimentHistoryByChapter) ||
      !Object.entries(value.experimentHistoryByChapter).every(([key, entries]) =>
        /^\d+$/.test(key) && Number(key) >= 0 && Number(key) <= 13 &&
        Array.isArray(entries) && entries.length <= 100 &&
        entries.every((entry) => isString(entry) && entry.length <= 1_000_000)))
    return false;
  if (value.activeExperimentChapter !== undefined &&
      (!isInteger(value.activeExperimentChapter) || value.activeExperimentChapter < 0 || value.activeExperimentChapter > 13))
    return false;

  if (!isObject(value.stopEvidence) ||
      !Object.entries(value.stopEvidence).every(([key, entry]) => validIdentifier(key) && isString(entry)))
    return false;
  if (!isObject(value.predictions) ||
      !Object.entries(value.predictions).every(([key, entry]) => validIdentifier(key) && isString(entry) && entry.length <= 20_000))
    return false;
  if (!isObject(value.checkResponses) ||
      !Object.entries(value.checkResponses).every(([key, response]) =>
        /^\d+$/.test(key) && Number(key) >= 0 && Number(key) <= 13 &&
        isObject(response) && isString(response.answer) && response.answer.length <= 200_000 &&
        isString(response.citations) && response.citations.length <= 50_000 &&
        typeof response.completed === "boolean"))
    return false;

  if (!Array.isArray(value.notes) || value.notes.length > 5000 || !value.notes.every(validateNote)) return false;
  if (new Set(value.notes.map((note) => note.id)).size !== value.notes.length) return false;
  if (!Array.isArray(value.bookmarks) || value.bookmarks.length > 5000 || !value.bookmarks.every(validateBookmark)) return false;
  if (new Set(value.bookmarks.map((bookmark) => bookmark.id)).size !== value.bookmarks.length) return false;

  if (!isObject(value.layout) ||
      !["default", "compiler", "table", "guided", "gc", "custom"].includes(value.layout.preset as string) ||
      !validWeights(value.layout.colWeights, 3) || !validWeights(value.layout.rowWeights, 2)) return false;
  if (value.editorTab !== undefined && value.editorTab !== "editor" && value.editorTab !== "compiler") return false;
  if (!isStringArray(value.pins) || value.pins.length > 32 || value.pins.some((pin) => pin.length > 200)) return false;
  if (!Array.isArray(value.breakpoints) || value.breakpoints.length > 10_000 ||
      !value.breakpoints.every((line) => isInteger(line) && line >= 1 && line <= 1_000_000)) return false;
  return true;
}

export function migrateWorkspace(value: unknown): WorkspaceData | undefined {
  if (!isObject(value)) return undefined;
  if (value.version === WORKSPACE_VERSION && validateWorkspace(value)) return value;
  if (value.version !== 1 || !isObject(value)) return undefined;
  // Version 1 had a single experiment string. Preserve it for the saved
  // chapter while filling independently defaulted layout and anchors.
  const base = createEmptyWorkspace();
  const chapterIndex = validChapter(value.chapterIndex) ? value.chapterIndex as number : -1;
  const experimentsByChapter: Record<string, string> = {};
  if (chapterIndex >= 0 && isString(value.experiment)) experimentsByChapter[String(chapterIndex)] = value.experiment;
  const candidate: Record<string, unknown> = {
    ...base,
    view: ["map", "guided", "workbench"].includes(value.view as string) ? value.view : base.view,
    chapterIndex,
    lessonStop: isInteger(value.lessonStop) && value.lessonStop >= 0 ? value.lessonStop : 0,
    sourceFile: isString(value.sourceFile) ? value.sourceFile : base.sourceFile,
    sourceLine: isInteger(value.sourceLine) && value.sourceLine >= 0 ? value.sourceLine : base.sourceLine,
    code: isString(value.code) ? value.code : base.code,
    experimentsByChapter,
    experimentHistoryByChapter: chapterIndex >= 0 && Array.isArray(value.experimentDrafts)
      ? { [String(chapterIndex)]: value.experimentDrafts.filter(isString) } : {},
    completedStops: Array.isArray(value.completedStops) ? value.completedStops.filter(isString) : [],
    predictions: {},
    checkResponses: isObject(value.checkResponses) ? value.checkResponses : {},
    notes: Array.isArray(value.notes) ? value.notes : [],
    bookmarks: Array.isArray(value.bookmarks) ? value.bookmarks : [],
    updatedAt: validDate(value.updatedAt) ? value.updatedAt : base.updatedAt,
  };
  return validateWorkspace(candidate) ? candidate : undefined;
}

export function loadWorkspace(storage?: Pick<Storage, "getItem">): { data: WorkspaceData; restored: boolean; error?: string } {
  const store = storage ?? defaultLocalStorage();
  if (!store) return { data: createEmptyWorkspace(), restored: false, error: "Local storage is unavailable; export your work to keep it." };
  try {
    let raw = store.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) {
      for (const legacy of LEGACY_WORKSPACE_STORAGE_KEYS) {
        raw = store.getItem(legacy);
        if (raw) break;
      }
    }
    if (!raw) return { data: createEmptyWorkspace(), restored: false };
    const parsed: unknown = JSON.parse(raw);
    const migrated = migrateWorkspace(parsed);
    if (!migrated)
      return { data: createEmptyWorkspace(), restored: false, error: "Saved workspace version or shape is invalid." };
    return { data: migrated, restored: true };
  } catch (error) {
    return {
      data: createEmptyWorkspace(),
      restored: false,
      error: `Saved workspace could not be read: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export function saveWorkspace(data: WorkspaceData, storage?: Pick<Storage, "setItem">): { ok: boolean; error?: string } {
  const store = storage ?? defaultLocalStorage();
  if (!store) return { ok: false, error: "Local storage is unavailable." };
  try {
    store.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ ...data, updatedAt: new Date().toISOString() }));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function clearWorkspace(storage?: Pick<Storage, "removeItem">): { ok: boolean; error?: string } {
  const store = storage ?? defaultLocalStorage();
  if (!store) return { ok: false, error: "Local storage is unavailable." };
  try {
    store.removeItem(WORKSPACE_STORAGE_KEY);
    for (const legacy of LEGACY_WORKSPACE_STORAGE_KEYS) store.removeItem(legacy);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function exportWorkspace(data: WorkspaceData): string {
  return JSON.stringify(data, null, 2);
}

export function importWorkspace(raw: string): { data?: WorkspaceData; error?: string } {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed))
      return { error: "Invalid workspace file: expected a JSON object." };
    if (parsed.version !== WORKSPACE_VERSION)
      return { error: `Unsupported workspace version ${String(parsed.version)}; expected version ${WORKSPACE_VERSION}.` };
    if (!validateWorkspace(parsed))
      return { error: "Invalid workspace shape: check collections, identifiers, ranges and required fields." };
    return { data: parsed };
  } catch (error) {
    return { error: `Workspace import failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export function planWorkspaceImport(current: WorkspaceData, raw: string): ImportPlan {
  const imported = importWorkspace(raw);
  if (!imported.data) return { error: imported.error };
  const next = imported.data;
  const conflicts: ImportConflict[] = [];
  const summary: string[] = [];
  if (current.code !== next.code) conflicts.push({ kind: "code", message: "The editor text will be replaced." });
  if (current.notes.length) conflicts.push({
    kind: "note",
    message: `${current.notes.length} existing note${current.notes.length === 1 ? "" : "s"} will be replaced by ${next.notes.length}.`,
  });
  else if (next.notes.length) summary.push(`Adds ${next.notes.length} note${next.notes.length === 1 ? "" : "s"}.`);
  if (current.bookmarks.length) conflicts.push({
    kind: "bookmark",
    message: `${current.bookmarks.length} existing bookmark${current.bookmarks.length === 1 ? "" : "s"} will be replaced by ${next.bookmarks.length}.`,
  });
  else if (next.bookmarks.length) summary.push(`Adds ${next.bookmarks.length} bookmark${next.bookmarks.length === 1 ? "" : "s"}.`);
  if (JSON.stringify(current.checkResponses) !== JSON.stringify(next.checkResponses) &&
      Object.keys(current.checkResponses).length)
    conflicts.push({ kind: "check", message: "Saved reading-check responses and completion marks will be replaced." });
  else if (Object.keys(next.checkResponses).length) summary.push("Adds reading-check responses.");
  for (const [chapter, draft] of Object.entries(next.experimentsByChapter)) {
    const existing = current.experimentsByChapter[chapter];
    if (existing && existing !== draft)
      conflicts.push({ kind: "draft", message: `Chapter ${Number(chapter) + 1}'s current experiment draft will be replaced.` });
  }
  if (current.completedStops.length && current.completedStops.join("\0") !== next.completedStops.join("\0"))
    conflicts.push({ kind: "progress", message: "Completed lesson evidence identifiers will be replaced." });
  if (JSON.stringify(current.layout) !== JSON.stringify(next.layout) && current.layout.preset !== "default")
    conflicts.push({ kind: "layout", message: "Saved pane sizes and layout preset will be replaced." });
  if (next.view === "guided" || next.view === "workbench") summary.push("No code will run after import; restore requires an explicit action.");
  return { data: next, conflicts, summary };
}

export function searchNotes(notes: readonly ReadingNote[], query: string): ReadingNote[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...notes];
  return notes.filter((note) =>
    note.text.toLowerCase().includes(needle) ||
    note.file.toLowerCase().includes(needle) ||
    (note.symbol ?? "").toLowerCase().includes(needle) ||
    String(note.chapterIndex + 1).includes(needle) ||
    note.excerpt?.toLowerCase().includes(needle));
}
