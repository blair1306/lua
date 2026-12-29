export const WORKSPACE_VERSION = 2 as const;
export const WORKSPACE_STORAGE_KEY = "lua-internals-lab.workspace.v2";
export const LEGACY_WORKSPACE_STORAGE_KEYS = ["lua-internals-lab.workspace.v1"] as const;

export type WorkspaceView = "machine" | "reference" | "map" | "guided" | "workbench";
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

export type MachineWatchKind = "local" | "upvalue" | "field" | "object";
export type MachineWatchKey = string | number;

/**
 * A saved investigation target, never execution evidence. Restoring it only
 * restores where the user was looking; running or replaying requires a
 * separate explicit action and must revalidate the target against the current
 * source and build.
 */
export type ReplayTarget = {
  step: number;
  view: WorkspaceView;
  chapterIndex: number;
  lessonStop?: number;
};

export const MAX_REPLAY_STEP = 1_000_000;

export type MachineInspectorTab = "changes" | "watches" | "events" | "console" | "raw";
export type MachineNarrowTab = "editor" | "instructions" | "calls" | "operation" | "objects";

/**
 * Stable browsing choices for the Machine view. Only fixed UI enums are
 * persisted; addresses, object IDs, snapshots, PCs and live values are not.
 */
export type MachineViewState = {
  inspectorTab?: MachineInspectorTab;
  narrowWorkspaceTab?: MachineNarrowTab;
};

/**
 * Stable user intent for a pinned Machine watch. Live values, run-local
 * identity, addresses and history are resolved from the runtime and are never
 * persisted or exported.
 */
export type MachineWatch = {
  id: string;
  kind: MachineWatchKind;
  label?: string;
  /** Stable prototype label/path within the chunk, not a runtime address. */
  proto?: string;
  local?: string;
  upvalue?: string;
  key?: MachineWatchKey;
  path?: MachineWatchKey[];
};

export type WorkspaceData = {
  version: typeof WORKSPACE_VERSION;
  view: WorkspaceView;
  chapterIndex: number;
  lessonStop: number;
  sourceFile: string;
  sourceLine: number;
  code: string;
  /** Independent Machine editor draft; chapter fixtures/experiments never replace it. */
  machineCode?: string;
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
  /** Independent Machine breakpoint lines, kept apart from chapter/source breakpoints. */
  machineBreakpoints?: number[];
  /** Optional validated stable watch intent for the Machine view. */
  machineWatches?: MachineWatch[];
  /** Optional saved replay target; restoring it never runs or seeks by itself. */
  replayTarget?: ReplayTarget;
  /** Optional stable Machine inspector and narrow-workspace tab choices. */
  machineView?: MachineViewState;
  updatedAt: string;
};

export type ImportConflict = {
  kind: "code" | "note" | "bookmark" | "check" | "draft" | "progress" | "layout"
    | "machine-draft" | "machine-breakpoints" | "watch" | "replay-target" | "machine-view";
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
    view: "machine",
    chapterIndex: -1,
    lessonStop: 0,
    sourceFile: "lvm.c",
    sourceLine: 1204,
    code: "",
    machineCode: "",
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
    machineBreakpoints: [],
    machineWatches: [],
    machineView: { inspectorTab: "changes", narrowWorkspaceTab: "operation" },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Legacy v2 workspaces have only `code`/`breakpoints`. Read through these
 * helpers so old saved work remains usable in the Machine view without
 * inventing independent fields during migration.
 */
export function resolveMachineCode(data: Pick<WorkspaceData, "code" | "machineCode">): string {
  return data.machineCode ?? data.code;
}

export function resolveMachineBreakpoints(
  data: Pick<WorkspaceData, "breakpoints" | "machineBreakpoints">,
): number[] {
  return data.machineBreakpoints ?? data.breakpoints;
}

/**
 * Return a safe copy of the saved replay target, or undefined when absent or
 * invalid. The result is only a navigation/replay intent, not evidence that
 * the target was reached.
 */
export function resolveReplayTarget(
  data: Pick<WorkspaceData, "replayTarget">,
): ReplayTarget | undefined {
  return validateReplayTarget(data.replayTarget) ? canonicalReplayTarget(data.replayTarget) : undefined;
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

function validView(value: unknown): value is WorkspaceView {
  return value === "machine" || value === "reference" || value === "map" || value === "guided" || value === "workbench";
}

function validCode(value: unknown) {
  return isString(value) && value.length <= 1_000_000;
}

function validBreakpointLines(value: unknown) {
  return Array.isArray(value) && value.length <= 10_000 && value.every(validLine);
}

function validWeights(value: unknown, length: number) {
  return Array.isArray(value) && value.length === length &&
    value.every((entry) => isNumber(entry) && entry > 0 && entry <= 100) &&
    value.reduce((sum, entry) => sum + (entry as number), 0) > 0;
}

const REPLAY_TARGET_KEYS = new Set(["step", "view", "chapterIndex", "lessonStop"]);
const MACHINE_VIEW_KEYS = new Set(["inspectorTab", "narrowWorkspaceTab"]);
const MACHINE_INSPECTOR_TABS: readonly MachineInspectorTab[] = ["changes", "watches", "events", "console", "raw"];
const MACHINE_NARROW_TABS: readonly MachineNarrowTab[] = ["editor", "instructions", "calls", "operation", "objects"];

function validLessonStop(value: unknown) {
  return isInteger(value) && value >= 0 && value <= 1000;
}

export function validateReplayTarget(value: unknown): value is ReplayTarget {
  if (!isObject(value) || !Object.keys(value).every((key) => REPLAY_TARGET_KEYS.has(key))) return false;
  if (!isInteger(value.step) || value.step < 0 || value.step > MAX_REPLAY_STEP) return false;
  if (!validView(value.view)) return false;
  if (!validChapter(value.chapterIndex)) return false;
  if (value.lessonStop !== undefined && !validLessonStop(value.lessonStop)) return false;
  return true;
}

export function canonicalReplayTarget(target: ReplayTarget): ReplayTarget {
  return {
    step: target.step,
    view: target.view,
    chapterIndex: target.chapterIndex,
    ...(target.lessonStop !== undefined ? { lessonStop: target.lessonStop } : {}),
  };
}

function validInspectorTab(value: unknown): value is MachineInspectorTab {
  return MACHINE_INSPECTOR_TABS.includes(value as MachineInspectorTab);
}

function validNarrowTab(value: unknown): value is MachineNarrowTab {
  return MACHINE_NARROW_TABS.includes(value as MachineNarrowTab);
}

function validateMachineView(value: unknown): value is MachineViewState {
  if (!isObject(value) || !Object.keys(value).every((key) => MACHINE_VIEW_KEYS.has(key))) return false;
  if (value.inspectorTab !== undefined && !validInspectorTab(value.inspectorTab)) return false;
  if (value.narrowWorkspaceTab !== undefined && !validNarrowTab(value.narrowWorkspaceTab)) return false;
  return true;
}

function canonicalMachineView(view: MachineViewState): MachineViewState {
  return {
    ...(view.inspectorTab !== undefined ? { inspectorTab: view.inspectorTab } : {}),
    ...(view.narrowWorkspaceTab !== undefined ? { narrowWorkspaceTab: view.narrowWorkspaceTab } : {}),
  };
}

const MACHINE_WATCH_KEYS = new Set(["id", "kind", "label", "proto", "local", "upvalue", "key", "path"]);
const MACHINE_WATCH_KINDS: readonly MachineWatchKind[] = ["local", "upvalue", "field", "object"];

function validWatchKey(value: unknown): value is MachineWatchKey {
  return (isString(value) && value.length <= 1000) || isNumber(value);
}

function validateMachineWatch(value: unknown): value is MachineWatch {
  if (!isObject(value) || !Object.keys(value).every((key) => MACHINE_WATCH_KEYS.has(key))) return false;
  if (!validIdentifier(value.id) || !MACHINE_WATCH_KINDS.includes(value.kind as MachineWatchKind)) return false;
  if (value.label !== undefined && (!isString(value.label) || value.label.length > 500)) return false;
  if (value.proto !== undefined && (!isString(value.proto) || value.proto.length > 200)) return false;
  if (value.local !== undefined && !validIdentifier(value.local)) return false;
  if (value.upvalue !== undefined && !validIdentifier(value.upvalue)) return false;
  if (value.key !== undefined && !validWatchKey(value.key)) return false;
  if (value.path !== undefined &&
      (!Array.isArray(value.path) || value.path.length > 32 || !value.path.every(validWatchKey))) return false;
  const pathLength = Array.isArray(value.path) ? value.path.length : 0;
  if (value.kind === "local" && value.local === undefined) return false;
  if (value.kind === "upvalue" && value.upvalue === undefined) return false;
  if (value.kind === "object" &&
      value.local === undefined && value.upvalue === undefined && pathLength === 0) return false;
  if (value.kind === "field" &&
      (value.key === undefined && pathLength === 0 ||
       value.local === undefined && value.upvalue === undefined && pathLength === 0)) return false;
  return true;
}

function validMachineWatches(value: unknown): value is MachineWatch[] {
  return Array.isArray(value) && value.length <= 1000 && value.every(validateMachineWatch) &&
    new Set(value.map((watch) => watch.id)).size === value.length;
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
  if (!validView(value.view)) return false;
  if (!validChapter(value.chapterIndex) || !isInteger(value.lessonStop) ||
      value.lessonStop < 0 || value.lessonStop > 1000) return false;
  if (!isString(value.sourceFile) || value.sourceFile.length > 200 ||
      !validCode(value.code)) return false;
  if (!isInteger(value.sourceLine) || value.sourceLine < 0 || value.sourceLine > 1_000_000) return false;
  if (!validDate(value.updatedAt)) return false;
  if (!Array.isArray(value.completedStops) || !value.completedStops.every(validIdentifier) ||
      new Set(value.completedStops).size !== value.completedStops.length) return false;

  if (value.machineCode !== undefined && !validCode(value.machineCode)) return false;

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
  if (!validBreakpointLines(value.breakpoints)) return false;
  if (value.machineBreakpoints !== undefined && !validBreakpointLines(value.machineBreakpoints)) return false;
  if (value.machineWatches !== undefined && !validMachineWatches(value.machineWatches)) return false;
  if (value.replayTarget !== undefined && !validateReplayTarget(value.replayTarget)) return false;
  if (value.machineView !== undefined && !validateMachineView(value.machineView)) return false;
  return true;
}

function canonicalWatch(watch: MachineWatch): MachineWatch {
  return {
    id: watch.id,
    kind: watch.kind,
    ...(watch.label !== undefined ? { label: watch.label } : {}),
    ...(watch.proto !== undefined ? { proto: watch.proto } : {}),
    ...(watch.local !== undefined ? { local: watch.local } : {}),
    ...(watch.upvalue !== undefined ? { upvalue: watch.upvalue } : {}),
    ...(watch.key !== undefined ? { key: watch.key } : {}),
    ...(watch.path !== undefined ? { path: [...watch.path] } : {}),
  };
}

function canonicalNote(note: ReadingNote): ReadingNote {
  return {
    id: note.id,
    chapterIndex: note.chapterIndex,
    file: note.file,
    line: note.line,
    ...(note.symbol !== undefined ? { symbol: note.symbol } : {}),
    text: note.text,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    ...(note.sourceRevision !== undefined ? { sourceRevision: note.sourceRevision } : {}),
    ...(note.excerpt !== undefined ? { excerpt: note.excerpt } : {}),
  };
}

function canonicalBookmark(bookmark: Bookmark): Bookmark {
  return {
    id: bookmark.id,
    chapterIndex: bookmark.chapterIndex,
    file: bookmark.file,
    line: bookmark.line,
    label: bookmark.label,
    ...(bookmark.sourceRevision !== undefined ? { sourceRevision: bookmark.sourceRevision } : {}),
    ...(bookmark.excerpt !== undefined ? { excerpt: bookmark.excerpt } : {}),
  };
}

/**
 * Copy only known persistent fields so runtime observations or extension
 * properties supplied by callers never reach storage or export files.
 */
function canonicalizeWorkspace(data: WorkspaceData): WorkspaceData {
  return {
    version: WORKSPACE_VERSION,
    view: data.view,
    chapterIndex: data.chapterIndex,
    lessonStop: data.lessonStop,
    sourceFile: data.sourceFile,
    sourceLine: data.sourceLine,
    code: data.code,
    ...(data.machineCode !== undefined ? { machineCode: data.machineCode } : {}),
    experimentsByChapter: { ...data.experimentsByChapter },
    experimentHistoryByChapter: Object.fromEntries(
      Object.entries(data.experimentHistoryByChapter).map(([key, entries]) => [key, [...entries]])),
    ...(data.activeExperimentChapter !== undefined ? { activeExperimentChapter: data.activeExperimentChapter } : {}),
    completedStops: [...data.completedStops],
    stopEvidence: { ...data.stopEvidence },
    predictions: { ...data.predictions },
    checkResponses: Object.fromEntries(Object.entries(data.checkResponses).map(([key, response]) => [key, {
      answer: response.answer,
      citations: response.citations,
      completed: response.completed,
    }])),
    notes: data.notes.map(canonicalNote),
    bookmarks: data.bookmarks.map(canonicalBookmark),
    layout: {
      preset: data.layout.preset,
      colWeights: [data.layout.colWeights[0], data.layout.colWeights[1], data.layout.colWeights[2]],
      rowWeights: [data.layout.rowWeights[0], data.layout.rowWeights[1]],
    },
    ...(data.editorTab !== undefined ? { editorTab: data.editorTab } : {}),
    pins: [...data.pins],
    breakpoints: [...data.breakpoints],
    ...(data.machineBreakpoints !== undefined ? { machineBreakpoints: [...data.machineBreakpoints] } : {}),
    ...(data.machineWatches !== undefined ? { machineWatches: data.machineWatches.map(canonicalWatch) } : {}),
    ...(data.replayTarget !== undefined ? { replayTarget: canonicalReplayTarget(data.replayTarget) } : {}),
    ...(data.machineView !== undefined ? { machineView: canonicalMachineView(data.machineView) } : {}),
    updatedAt: data.updatedAt,
  };
}

/**
 * Repair malformed optional Machine, replay-target and Machine-view fields
 * while preserving every unrelated valid workspace field. Returns undefined
 * when nothing needed repair.
 */
function repairMachineFields(value: Record<string, unknown>): Record<string, unknown> | undefined {
  let changed = false;
  const repaired: Record<string, unknown> = { ...value };
  if ("machineCode" in repaired && !validCode(repaired.machineCode)) {
    delete repaired.machineCode;
    changed = true;
  }
  if ("machineBreakpoints" in repaired && !validBreakpointLines(repaired.machineBreakpoints)) {
    delete repaired.machineBreakpoints;
    changed = true;
  }
  if ("machineWatches" in repaired) {
    const watches = repaired.machineWatches;
    if (!Array.isArray(watches)) {
      delete repaired.machineWatches;
      changed = true;
    } else {
      const seen = new Set<string>();
      const valid: MachineWatch[] = [];
      for (const watch of watches) {
        if (validateMachineWatch(watch) && !seen.has(watch.id)) {
          seen.add(watch.id);
          valid.push(canonicalWatch(watch));
        }
      }
      if (valid.length !== watches.length) changed = true;
      if (valid.length === 0 && watches.length > 0) delete repaired.machineWatches;
      else if (valid.length !== watches.length) repaired.machineWatches = valid;
    }
  }
  if ("replayTarget" in repaired && !validateReplayTarget(repaired.replayTarget)) {
    delete repaired.replayTarget;
    changed = true;
  }
  if ("machineView" in repaired) {
    const view = repaired.machineView;
    if (!isObject(view)) {
      delete repaired.machineView;
      changed = true;
    } else {
      const nextView: Record<string, unknown> = {};
      let viewChanged = Object.keys(view).some((key) => !MACHINE_VIEW_KEYS.has(key));
      if (view.inspectorTab !== undefined) {
        if (validInspectorTab(view.inspectorTab)) nextView.inspectorTab = view.inspectorTab;
        else viewChanged = true;
      }
      if (view.narrowWorkspaceTab !== undefined) {
        if (validNarrowTab(view.narrowWorkspaceTab)) nextView.narrowWorkspaceTab = view.narrowWorkspaceTab;
        else viewChanged = true;
      }
      if (viewChanged) {
        if (Object.keys(nextView).length) repaired.machineView = nextView;
        else delete repaired.machineView;
        changed = true;
      }
    }
  }
  return changed ? repaired : undefined;
}

function normalizeWorkspace(value: unknown): WorkspaceData | undefined {
  if (!isObject(value) || value.version !== WORKSPACE_VERSION) return undefined;
  if (validateWorkspace(value)) return canonicalizeWorkspace(value);
  const repaired = repairMachineFields(value);
  return repaired && validateWorkspace(repaired) ? canonicalizeWorkspace(repaired) : undefined;
}

export function migrateWorkspace(value: unknown): WorkspaceData | undefined {
  if (!isObject(value)) return undefined;
  if (value.version === WORKSPACE_VERSION) return normalizeWorkspace(value);
  if (value.version !== 1) return undefined;
  // Version 1 had a single experiment string. Preserve it for the saved
  // chapter while filling independently defaulted layout and anchors.
  const base = createEmptyWorkspace();
  const chapterIndex = validChapter(value.chapterIndex) ? value.chapterIndex as number : -1;
  const experimentsByChapter: Record<string, string> = {};
  if (chapterIndex >= 0 && isString(value.experiment)) experimentsByChapter[String(chapterIndex)] = value.experiment;
  const candidate: Record<string, unknown> = {
    ...base,
    view: validView(value.view) ? value.view : base.view,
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
  // Do not fabricate an independent Machine draft from a legacy single-code
  // workspace; consumers read old work through resolveMachineCode/Breakpoints.
  delete candidate.machineCode;
  delete candidate.machineBreakpoints;
  delete candidate.machineWatches;
  delete candidate.replayTarget;
  delete candidate.machineView;
  return validateWorkspace(candidate) ? canonicalizeWorkspace(candidate) : undefined;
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
  const normalized = normalizeWorkspace(data);
  if (!normalized) return { ok: false, error: "Workspace data is invalid and was not saved." };
  try {
    store.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ ...normalized, updatedAt: new Date().toISOString() }));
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
  const normalized = normalizeWorkspace(data);
  return JSON.stringify(normalized ?? data, null, 2);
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
    return { data: canonicalizeWorkspace(parsed) };
  } catch (error) {
    return { error: `Workspace import failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function sameBreakpoints(left: readonly number[], right: readonly number[]) {
  if (left.length !== right.length) return false;
  const leftSorted = [...left].sort((a, b) => a - b);
  const rightSorted = [...right].sort((a, b) => a - b);
  return leftSorted.every((value, index) => value === rightSorted[index]);
}

function sameReplayTarget(left: ReplayTarget | undefined, right: ReplayTarget | undefined) {
  if (!left || !right) return left === right;
  return left.step === right.step && left.view === right.view &&
    left.chapterIndex === right.chapterIndex && left.lessonStop === right.lessonStop;
}

export function planWorkspaceImport(current: WorkspaceData, raw: string): ImportPlan {
  const imported = importWorkspace(raw);
  if (!imported.data) return { error: imported.error };
  const next = imported.data;
  const conflicts: ImportConflict[] = [];
  const summary: string[] = [];
  if (current.code !== next.code) conflicts.push({ kind: "code", message: "The editor text will be replaced." });

  const currentMachineCode = resolveMachineCode(current);
  const nextMachineCode = resolveMachineCode(next);
  if (currentMachineCode !== nextMachineCode) {
    if (currentMachineCode.length)
      conflicts.push({
        kind: "machine-draft",
        message: nextMachineCode.length
          ? "The independent Machine draft will be replaced."
          : "The saved independent Machine draft will be cleared.",
      });
    else if (nextMachineCode.length) summary.push("Adds an independent Machine draft.");
  }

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

  const currentMachineBreakpoints = resolveMachineBreakpoints(current);
  const nextMachineBreakpoints = resolveMachineBreakpoints(next);
  if (!sameBreakpoints(currentMachineBreakpoints, nextMachineBreakpoints)) {
    if (currentMachineBreakpoints.length) {
      const count = currentMachineBreakpoints.length;
      conflicts.push({
        kind: "machine-breakpoints",
        message: nextMachineBreakpoints.length
          ? `${count} saved Machine breakpoint${count === 1 ? "" : "s"} will be replaced by ${nextMachineBreakpoints.length}.`
          : `Saved Machine breakpoint${count === 1 ? "" : "s"} will be removed.`,
      });
    } else if (nextMachineBreakpoints.length) {
      summary.push(`Adds ${nextMachineBreakpoints.length} Machine breakpoint${nextMachineBreakpoints.length === 1 ? "" : "s"}.`);
    }
  }

  const currentWatches = current.machineWatches ?? [];
  const nextWatches = next.machineWatches ?? [];
  if (JSON.stringify(currentWatches) !== JSON.stringify(nextWatches)) {
    if (currentWatches.length) {
      const count = currentWatches.length;
      conflicts.push({
        kind: "watch",
        message: nextWatches.length
          ? `${count} saved Machine watch${count === 1 ? "" : "es"} will be replaced by ${nextWatches.length}.`
          : `Saved Machine watch${count === 1 ? "" : "es"} will be removed.`,
      });
    } else if (nextWatches.length) {
      summary.push(`Adds ${nextWatches.length} Machine watch${nextWatches.length === 1 ? "" : "es"}.`);
    }
  }

  const currentReplayTarget = resolveReplayTarget(current);
  const nextReplayTarget = resolveReplayTarget(next);
  if (!sameReplayTarget(currentReplayTarget, nextReplayTarget)) {
    if (currentReplayTarget) {
      conflicts.push({
        kind: "replay-target",
        message: nextReplayTarget
          ? "Saved replay target will be replaced; replay still requires an explicit action."
          : "Saved replay target will be removed.",
      });
    } else if (nextReplayTarget) {
      summary.push("Adds a saved replay target; replay still requires an explicit action.");
    }
  }

  const currentMachineView = {
    inspectorTab: current.machineView?.inspectorTab ?? "changes",
    narrowWorkspaceTab: current.machineView?.narrowWorkspaceTab ?? "operation",
  };
  const nextMachineView = {
    inspectorTab: next.machineView?.inspectorTab ?? "changes",
    narrowWorkspaceTab: next.machineView?.narrowWorkspaceTab ?? "operation",
  };
  if (currentMachineView.inspectorTab !== nextMachineView.inspectorTab ||
      currentMachineView.narrowWorkspaceTab !== nextMachineView.narrowWorkspaceTab) {
    const currentCustom = currentMachineView.inspectorTab !== "changes" ||
      currentMachineView.narrowWorkspaceTab !== "operation";
    const nextCustom = nextMachineView.inspectorTab !== "changes" ||
      nextMachineView.narrowWorkspaceTab !== "operation";
    if (currentCustom) {
      conflicts.push({
        kind: "machine-view",
        message: nextCustom
          ? "Saved Machine inspector and workspace tab choices will be replaced."
          : "Saved Machine inspector and workspace tab choices will be reset to defaults.",
      });
    } else if (nextCustom) {
      summary.push("Adds saved Machine inspector and workspace tab choices.");
    }
  }

  if (next.view === "machine" || next.view === "guided" || next.view === "workbench")
    summary.push("No code will run after import; restore requires an explicit action.");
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
