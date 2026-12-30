import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";

declare global {
  interface Window {
    __luaRenderTimings?: number[];
  }
}
import opcodeData from "../generated/opcodes.json";
import opcodeLocations from "../generated/opcodeLocations.json";
import implementationLocations from "../generated/implementationLocations.json";
import { chapters } from "../curriculum/chapters";
import { chapterChecks } from "../curriculum/checks";
import { evaluateLessonEvidence, referenceLessonFixture, type LessonRunContext, type ReferenceLessonStop } from "../curriculum/lesson";
import { lessonStopsFor } from "../curriculum/chapterLessons";
import { decodeInstruction, type DecodedInstruction, type Opcode } from "../engine/opcodes";
import { describeInstruction } from "../engine/opcodeGuide";
import { buildMacroExpansion, buildSymbolIndex, buildSymbolPreview, type MacroExpansion, type SymbolPreview } from "../engine/cSource";
import { decodeSourceBundle } from "../engine/sourceBundle";
import { decodeWorkbenchHash, encodeWorkbenchHash } from "../engine/urlState";
import type { AbiLayout, LuaBlock, LuaChange, LuaConsoleLine, LuaGcListPage, LuaGcObject, LuaGcSnapshot, LuaHistoryEntry, LuaHistoryPage, LuaObjectInspection, LuaProto, LuaSnapshot, LuaStringInspection, LuaSymbolicTrace, LuaTableInspection, LuaThreadInfo, LuaTimelineEvent, LuaTrace, LuaTransition, LuaValueEntry, LuaWatch, WorkerResponse } from "../worker/protocol";
import { PaneHeader, TValueReadout, InspectorValue, TableInspector, StringInspector, TableReadout, NodeReadout, formatBytes, GcObjectLink, AllocationStructReadout } from "./Inspectors";
import { allocationKind } from "./kinds";
import { HeapCanvas } from "./HeapCanvas";
import { HexViewer, HEX_PAGE_SIZE } from "./HexViewer";
import { VirtualDisassembly } from "./VirtualDisassembly";
import { InstructionTools, defaultColumns, validColumns, type BreakpointRow } from "./InstructionTools";
import { SourcePane } from "./SourcePane";
import { latestTraceHook, mergeTraceWindow, retainedTraceHook } from "./traceWindow";
import { liveLocalName } from "./locals";
import { EditorPane } from "./EditorPane";
import { registerAccess } from "../engine/registerAccess";
import { deriveCausality } from "../engine/causality";
import { MachineFramesPane } from "./MachineFramesPane";
import { MachineWorkspace, type TabIndicator, type WorkspaceAreaKey } from "./MachineWorkspace";
import { CommandPalette } from "./CommandPalette";
import { ContextInspector } from "./ContextInspector";
import { ExplorePane } from "./ExplorePane";
import { ExecutionTimeline, type ExecutionTimelineItem } from "./ExecutionTimeline";
import { MachineWelcome, MACHINE_WELCOME_EXAMPLES } from "./MachineWelcome";
import { MachineDiagram } from "./MachineDiagram";
import { InstructionVisual } from "./InstructionVisual";
import { InstructionPlayback } from "./InstructionPlayback";
import { GCInteractiveFlow } from "./GCInteractiveFlow";
import { CompilerFlow } from "./CompilerFlow";
import { CoroutineFlow } from "./CoroutineFlow";
import { LearningChallenges } from "./LearningChallenges";
import { HeapGraph } from "./HeapGraph";
import { StateComparisonView } from "./StateComparisonView";
import { TablesLab } from "./TablesLab";
import { LabWorkbench } from "./LabWorkbench";
import { ClosuresLab } from "./ClosuresLab";
import { MetamethodsLab } from "./MetamethodsLab";
import { GCLab } from "./GCLab";
import { CoroutinesLab } from "./CoroutinesLab";
import { CompilerLab } from "./CompilerLab";
import { MemoryLab } from "./MemoryLab";
import { MemoryObjectExplorer } from "./MemoryObjectExplorer";
import { StandardLibraryExplorer } from "./StandardLibraryExplorer";
import { LearningJourney, type JourneyStage } from "./LearningJourney";
import { ComparativeExperiment, type ComparativeAction, type ComparativeEvidence } from "./ComparativeExperiment";
import { deriveComparativeOutcome } from "../engine/comparativeOutcome";
import { DeferredDetails } from "./DeferredDetails";
import { GCReachabilityView } from "./GCReachabilityView";
import { VisualExperiment, type VisualExperimentEvidence } from "./VisualExperiment";
import { OperationPane, type OperationCausality, type PinWatchRequest } from "./OperationPane";
import { ObjectPane } from "./ObjectPane";
import { ChangesPane, type ChangesTab } from "./ChangesPane";
import { eventRowKey, filterEvents, formatChangeArrow, groupChangesByTransition, groupChangesForTransition, resolveWatchEntryStatus, watchKey, watchMatches, type DataAvailability, type WatchEntry, type WatchOutcome } from "../engine/machineModel";
import { deriveWatchTarget, persistWatchIntent, resolveMachineWatch } from "../engine/watchTargets";
import { GuidePane } from "./GuidePane";
import { BytecodePane } from "./BytecodePane";
import { buildInstructionConcepts } from "../engine/walkthrough";
import { MapPane } from "./MapPane";
import type { SourceAnnotation } from "./SourcePane";
import {
  clearWorkspace,
  exportWorkspace,
  loadWorkspace,
  planWorkspaceImport,
  resolveMachineBreakpoints,
  resolveMachineCode,
  resolveReplayTarget,
  saveWorkspace,
  type Bookmark,
  type CheckResponse,
  type ImportPlan,
  type MachineWatch,
  type ReadingNote,
  type ReplayTarget,
  type WorkspaceData,
} from "./workspaceData";

const demo = `local a = { x = 42 }
local b = a
b.x = 100
return a.x`;

const MACHINE_THEME_KEY = "lua-lab-machine-theme";

function loadMachineTheme(): "light" | "dark" {
  try {
    return window.localStorage.getItem(MACHINE_THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

const MACHINE_VISUAL_EXPERIMENTS = [
  {
    id: "locals",
    title: "A local value",
    prompt: "The program starts by loading the literal 2. Will the first VM instruction record any state change?",
    predictions: [
      { id: "changed", label: "At least one state change will be recorded" },
      { id: "unchanged", label: "No state changes will be recorded" },
    ],
  },
  {
    id: "branch",
    title: "A small branch",
    prompt: "The first instruction evaluates the branch condition. Will it change VM state before the jump is taken?",
    predictions: [
      { id: "changed", label: "At least one state change will be recorded" },
      { id: "unchanged", label: "No state changes will be recorded" },
    ],
  },
  {
    id: "function",
    title: "A function call",
    prompt: "The first instruction initializes the function's local value. Will that initialization appear in captured changes?",
    predictions: [
      { id: "changed", label: "At least one state change will be recorded" },
      { id: "unchanged", label: "No state changes will be recorded" },
    ],
  },
] as const;

const COMPARATIVE_ALLOCATION_PREDICTIONS = [
  { id: "allocation-count:0", label: "0 allocation records" },
  { id: "allocation-count:1", label: "1 allocation record" },
  { id: "allocation-count:2", label: "2 allocation records" },
  { id: "allocation-count:3", label: "3 allocation records" },
  { id: "allocation-count:4", label: "4 allocation records" },
  { id: "allocation-count:5+", label: "5 or more allocation records" },
] as const;

const COMPARATIVE_VARIANTS = [
  {
    id: "one-table",
    label: "One table, two bindings",
    program: "local a = { x = 1 }\nlocal b = a\nreturn a, b",
    outcomes: COMPARATIVE_ALLOCATION_PREDICTIONS,
  },
  {
    id: "two-tables",
    label: "Two independent tables",
    program: "local a = { x = 1 }\nlocal b = { x = 1 }\nreturn a, b",
    outcomes: COMPARATIVE_ALLOCATION_PREDICTIONS,
  },
] as const;

type ComparativePendingAction = { action: ComparativeAction; mode: "step" | "run" };
type ComparativeCapture = { actionId: string; variantId: string; mode: "step" | "run"; transitions: Array<{ actionId: string; transition: LuaTransition }> };

type WorkspaceMode = "machine" | "explore" | "compiler" | "memory" | "gc" | "reference" | "guide" | "map" | "guided" | "workbench";
type MemoryTarget = { address: number; label: string; size: number; allocation?: string };
type SourceLocation = { file: string; line: number; scrollTop?: number; expanded: string[] };
const allocationIdentity = (block: LuaBlock) => block.id ?? `blk-${block.address}-${block.born}`;

type InspectionHistoryEntry = {
  workspaceMode: WorkspaceMode;
  inspectorTab: ChangesTab;
  narrowWorkspaceTab: WorkspaceAreaKey;
  sourceName: string;
  jumpTarget?: { file: string; line: number };
  selectedProtoAddress?: number;
  selectedPc?: number;
  selectedRegister?: number;
  objectTarget?: { address?: number; objectId?: string };
  objectStorage: "logical" | "physical";
  hexSelectedAddress?: number;
  hexAnchor?: number;
  selectedTransitionId?: string;
  selectedChangeId?: string;
  selectedEventKey?: string;
  scroll: Record<string, [number, number]>;
  historyOpen: boolean;
  frame?: LuaSnapshot["callInfos"][number];
  thread?: number;
  memoryTarget?: MemoryTarget;
  follow: boolean;
  layoutPreset: string;
  ramView: "map" | "hex" | "struct";
};
const scrollSelectors = [".cm-scroller", ".disassembly-flow", ".source-code", ".machine-v2-register-table",
  ".machine-v2-frames-body", ".machine-v2-frame-list", ".hex-virtual-scroll", ".machine-v2-tabpanel:not([hidden])",
  ".machine-v2-operation", ".machine-v2-object", ".console-body"];

type HistoryPager = {
  entries: LuaHistoryEntry[];
  start: number;
  total: number;
  earliestStep?: number;
  latestStep?: number;
  unavailable?: string;
  loaded: boolean;
  loading: boolean;
  pagedOlder?: boolean;
};

const HISTORY_PAGE = 40;
const emptyHistoryPager = (): HistoryPager => ({ entries: [], start: 0, total: 0, loaded: false, loading: false });

function historyEntryKey(scope: "changes" | "events", entry: LuaHistoryEntry): string {
  return scope === "changes"
    ? entry.change?.id ?? `${entry.transitionId ?? "no-transition"}:${entry.step}:${entry.change?.label ?? ""}`
    : eventRowKey(entry);
}

function historyKindQuery(kind?: string): string | undefined {
  const normalized = kind?.trim().toLowerCase() ?? "";
  if (!normalized || normalized === "all") return undefined;
  return normalized.includes(".") ? normalized.slice(normalized.lastIndexOf(".") + 1) : normalized;
}

function historyKindCorrection(kind?: string): string | undefined {
  const normalized = kind?.trim().toLowerCase();
  return normalized === "alloc.alloc" ? "realloc" : normalized === "alloc.free" ? "sweep-free" : undefined;
}

function historySubjectQuery(subject?: string): string | number | undefined {
  const trimmed = subject?.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const hex = trimmed.replace(/^@/, "");
  if (/^0x[0-9a-f]+$/i.test(hex)) return Number.parseInt(hex.slice(2), 16);
  return trimmed;
}

function applyHistoryUnavailable(availability: DataAvailability, unavailable?: string): DataAvailability {
  if (!unavailable) return availability;
  const text = unavailable.toLowerCase();
  if (text.includes("evicted")) {
    availability.partial = true;
    availability.gap = unavailable;
  } else if (text.includes("gap")) {
    availability.gap = unavailable;
  } else if (text.includes("offset is beyond") && !availability.total) {
    availability.unavailable = unavailable;
  } else {
    availability.detail = unavailable;
  }
  return availability;
}

const sourcePriority = ["lua.h", "luaconf.h", "lobject.h", "lstate.h", "lopcodes.h", "lvm.c", "ldo.c", "ldebug.c", "lapi.c", "lfunc.c", "lgc.c", "ltable.h", "ltable.c", "lstring.c", "ltm.c", "llex.c", "lparser.c", "lcode.c", "lmathlib.c", "lstrlib.c"];
const LUA_REGISTRYINDEX = -1073742823;
const LUA_UPVALUE1 = LUA_REGISTRYINDEX - 1;
const constantFieldByOpcode: Record<string, string> = {
  LOADK: "Bx", GETTABUP: "C", GETFIELD: "C", SETTABUP: "B", SETFIELD: "B", SELF: "C",
  ADDK: "C", SUBK: "C", MULK: "C", MODK: "C", POWK: "C", DIVK: "C", IDIVK: "C",
  BANDK: "C", BORK: "C", BXORK: "C", EQK: "B", MMBINK: "B", EXTRAARG: "Ax",
};
const upvalueFieldByOpcode: Record<string, string> = {
  GETUPVAL: "B", SETUPVAL: "B", GETTABUP: "B", SETTABUP: "A",
};

function withFieldRanges(decoded: DecodedInstruction) {
  let remaining = 32;
  return decoded.fields.map((field, index) => {
    remaining -= field.width;
    return { ...field, index, shift: remaining, high: remaining + field.width - 1 };
  });
}

function instructionAnnotation(decoded: DecodedInstruction, proto?: LuaProto, pc = -1): string {
  if (!proto) return "";
  const fieldValue = (name: string) => decoded.fields.find((field) => field.name === name)?.value;
  const parts: string[] = [];
  const upvalueField = upvalueFieldByOpcode[decoded.name];
  if (upvalueField) {
    const index = fieldValue(upvalueField);
    if (index !== undefined && proto.upvalues[index]) {
      const upvalue = proto.upvalues[index];
      parts.push(`U[${index}] = ${upvalue.name || "?"}${upvalue.instack ? " (stack)" : " (outer)"}`);
    }
  }
  const constantField = constantFieldByOpcode[decoded.name];
  if (constantField) {
    const index = fieldValue(constantField);
    if (index !== undefined && proto.constants[index]) {
      const constant = proto.constants[index];
      parts.push(`K[${index}] = ${typeof constant.value === "string" ? JSON.stringify(constant.value) : String(constant.value)}`);
    }
  }
  if (decoded.name === "CLOSURE") {
    const index = fieldValue("Bx");
    if (index !== undefined && proto.children?.[index])
      parts.push(`Proto ${proto.children[index].name}`);
  }
  const destination = fieldValue("A");
  const destinationName = destination === undefined
    ? undefined
    : liveLocalName(proto, pc, destination);
  if (destinationName) parts.push(`A=R${destination}(${destinationName})`);
  return parts.length ? `; ${parts.join(" · ")}` : "";
}
const expKinds = [
  "VVOID", "VNIL", "VTRUE", "VFALSE", "VK", "VKFLT", "VKINT", "VKSTR",
  "VNONRELOC", "VLOCAL", "VVARGVAR", "VGLOBAL", "VUPVAL", "VCONST",
  "VINDEXED", "VVARGIND", "VINDEXUP", "VINDEXI", "VINDEXSTR", "VJMP",
  "VRELOC", "VCALL", "VVARARG",
];

function getBranchTarget(decoded: DecodedInstruction, pc: number): number | undefined {
  const field = (name: string) => decoded.fields.find((item) => item.name === name);
  if (decoded.name === "JMP") {
    const offset = field("sJ")?.signed;
    return offset === undefined ? undefined : pc + 1 + offset;
  }
  if (decoded.name === "FORLOOP" || decoded.name === "TFORLOOP") {
    const offset = field("Bx")?.value;
    return offset === undefined ? undefined : pc + 1 - offset;
  }
  if (decoded.name === "FORPREP") {
    const offset = field("Bx")?.value;
    return offset === undefined ? undefined : pc + offset + 2;
  }
  if (decoded.name === "TFORPREP") {
    const offset = field("Bx")?.value;
    return offset === undefined ? undefined : pc + 1 + offset;
  }
  if (decoded.name === "LFALSESKIP" ||
      ["EQ", "LT", "LE", "EQK", "EQI", "LTI", "LEI", "GTI", "GEI", "TEST", "TESTSET"].includes(decoded.name))
    return pc + 2;
  if (["ADDI", "ADDK", "SUBK", "MULK", "MODK", "POWK", "DIVK", "IDIVK", "BANDK", "BORK", "BXORK",
       "SHLI", "SHRI", "ADD", "SUB", "MUL", "MOD", "POW", "DIV", "IDIV", "BAND", "BOR", "BXOR", "SHL", "SHR"].includes(decoded.name))
    return pc + 2;
  return undefined;
}

function useStoredPreference<T>(
  key: string,
  fallback: T,
  valid: (value: unknown) => value is T,
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
      return valid(stored) ? stored : fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Preferences are optional. */ }
  }, [key, value]);
  return [value, setValue];
}

const isSpeedPreference = (value: unknown): value is number =>
  typeof value === "number" && [1, 5, 10, 25, 50].includes(value);
const isStepUnitPreference = (value: unknown): value is "instruction" | "line" | "micro" | "gc" =>
  value === "instruction" || value === "line" || value === "micro" || value === "gc";
const isLayoutPresetPreference = (value: unknown): value is string =>
  value === "default" || value === "compiler" || value === "table" || value === "guided" || value === "gc" || value === "custom";
const isColumnWeightsPreference = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length === 3
  && value.every((item) => typeof item === "number" && Number.isFinite(item) && item >= 0.2 && item <= 4);
const isRowWeightsPreference = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length === 2
  && value.every((item) => typeof item === "number" && Number.isFinite(item) && item >= 0.2 && item <= 4);
const isInspectorPreference = (value: unknown): value is ChangesTab =>
  value === "changes" || value === "watches" || value === "events" || value === "console" || value === "raw";

function App() {
  const [machineTheme, setMachineTheme] = useState(loadMachineTheme);
  const [machineLayoutResetVersion, setMachineLayoutResetVersion] = useState(0);
  const [maximizedMachineArea, setMaximizedMachineArea] = useState<WorkspaceAreaKey>();
  const [code, setCode] = useState(demo);
  const [machineDraft, setMachineDraft] = useState(demo);
  const [machineBreakpoints, setMachineBreakpoints] = useState<number[]>([]);
  const [sources, setSources] = useState<Record<string, string>>({});
  const [cSymbols, setCSymbols] = useState<Record<string, Array<{ file: string; line: number }>>>({});
  const [chapterIndex, setChapterIndex] = useState(-1);
  const [sourceName, setSourceName] = useState("lvm.c");
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useStoredPreference("lua-lab-execution-speed", 10, isSpeedPreference);
  const [machineMenu, setMachineMenu] = useState<{ area: "operation" | "object" | "workspace"; x: number; y: number; trigger?: HTMLElement | null }>();
  const [step, setStep] = useState(0);
  const [requestedTimelinePosition, setRequestedTimelinePosition] = useState<number>();
  const [replayProgress, setReplayProgress] = useState<{ requestedStep: number; currentStep: number; checkpointStep: number }>();
  const pendingTimelineSeekRef = useRef<number>();
  const seekId = useRef(0);
  const timelineSeekFrameRef = useRef(0);
  const [message, setMessage] = useState("Initializing Lua 5.5.1 WebAssembly runtime");
  const [engineReady, setEngineReady] = useState(false);
  const [proto, setProto] = useState<LuaProto[]>([]);
  const [selectedProtoAddress, setSelectedProtoAddress] = useState<number>();
  const [snapshot, setSnapshot] = useState<LuaSnapshot>();
  const [blocks, setBlocks] = useState<LuaBlock[]>([]);
  const [{ traces, traceCursor }, setTraceWindow] = useState<{ traces: LuaTrace[]; traceCursor: number }>({
    traces: [], traceCursor: 0,
  });
  const setTraceCursor = (traceCursor: number) => setTraceWindow((current) =>
    current.traceCursor === traceCursor ? current : { ...current, traceCursor });
  const [gc, setGc] = useState<LuaGcSnapshot>();
  const [gcListPage, setGcListPage] = useState<LuaGcListPage>();
  const [traceEarliest, setTraceEarliest] = useState(0);
  const [microTarget, setMicroTarget] = useState(0);
  const [selectedPc, setSelectedPc] = useState<number>();
  const selectedInstructionRef = useRef(false);
  selectedInstructionRef.current = selectedPc !== undefined;
  const [breakpoints, setBreakpoints] = useState<string[]>([]);
  const [disabledPoints, setDisabledPoints] = useState<string[]>([]);
  const [columns, setColumns] = useStoredPreference("lua-lab-bytecode-columns", defaultColumns, validColumns);
  const toolsDialog = useRef<HTMLDialogElement>(null);
  const importFile = useRef<HTMLInputElement>(null);
  const [sourceBreakpoints, setSourceBreakpoints] = useState<number[]>([]);
  const [linkReady, setLinkReady] = useState(false);
  const [hexBytes, setHexBytes] = useState<number[]>([]);
  const [memorySize, setMemorySize] = useState(0);
  const [memoryRevision, setMemoryRevision] = useState(0);
  const [memoryPagesVersion, setMemoryPagesVersion] = useState(0);
  const [hexSelectedAddress, setHexSelectedAddress] = useState<number>();
  const [hexAnchor, setHexAnchor] = useState<number>();
  const memoryPagesRef = useRef<Map<number, Uint8Array>>(new Map());
  const memoryPendingPagesRef = useRef<Set<number>>(new Set());
  const memoryPageRequestsRef = useRef<Map<number, number>>(new Map());
  const memoryRequestIdRef = useRef(0);
  const focusMemoryRequestRef = useRef(0);
  const memoryStepRef = useRef(0);
  const hexScrollPositionRef = useRef(0);
  const [allocationLedger, setAllocationLedger] = useState<LuaBlock[]>([]);
  const [hoveredSourceLine, setHoveredSourceLine] = useState<number | null>(null);
  const [compileDiagnostic, setCompileDiagnostic] = useState<string>();
  const [programLoadPending, setProgramLoadPending] = useState(false);
  const compileErrorLine = compileDiagnostic
    ? Number(compileDiagnostic.match(/:(\d+):/)?.[1] ?? 0) || null
    : null;
  const [selectedBlock, setSelectedBlock] = useState<LuaBlock>();
  const [memoryTarget, setMemoryTarget] = useState<MemoryTarget>();
  const [tableInspector, setTableInspector] = useState<LuaTableInspection>();
  const [stringInspector, setStringInspector] = useState<LuaStringInspection>();
  const [symbolicTrace, setSymbolicTrace] = useState<LuaSymbolicTrace>();
  const [symbolicReg, setSymbolicReg] = useState(0);
  const [tableArrayOffset, setTableArrayOffset] = useState(0);
  const [tableNodeOffset, setTableNodeOffset] = useState(0);
  const [stringChainOffset, setStringChainOffset] = useState(0);
  const [abi, setAbi] = useState<AbiLayout>();
  const [pinned, setPinned] = useState<string[]>(["lobject.h", "lstate.h"]);
  const [ramView, setRamView] = useState<"map" | "hex" | "struct">("map");
  const [heapPalette, setHeapPalette] = useState<"type" | "gc">("type");
  const [colWeights, setColWeights] = useStoredPreference("lua-lab-workbench-columns", [1, 1.28, 1.17], isColumnWeightsPreference);
  const [rowWeights, setRowWeights] = useStoredPreference("lua-lab-workbench-rows", [1, 1], isRowWeightsPreference);
  const [layoutPreset, setLayoutPreset] = useStoredPreference("lua-lab-workbench-layout", "default", isLayoutPresetPreference);
  const gridRef = useRef<HTMLElement | null>(null);
  const [stackTab, setStackTab] = useState<"stack" | "capi">("stack");
  const [showReservedStack, setShowReservedStack] = useState(false);
  const [indexInput, setIndexInput] = useState("1");
  const [indexResult, setIndexResult] = useState<{ index: number; valid?: boolean; address?: number; syntheticNil?: boolean; value?: LuaValueEntry; error?: string }>();
  const [threads, setThreads] = useState<LuaThreadInfo[]>([]);
  const [jumpTarget, setJumpTarget] = useState<{ file: string; line: number }>();
  const [followExecution, setFollowExecution] = useState(true);
  const [chapterExpanded, setChapterExpanded] = useState(false);
  const [consoleLines, setConsoleLines] = useState<LuaConsoleLine[]>([]);
  const [consoleOpen, setConsoleOpen] = useStoredPreference("lua-lab-console", true, (value): value is boolean => typeof value === "boolean");
  const [lastRead, setLastRead] = useState(-1);
  const consoleFollow = useRef(true);
  const [maxInspector, setMaxInspector] = useState(false);
  const [maxStep, setMaxStep] = useState(0);
  const [breakpointHits, setBreakpointHits] = useState<ExecutionTimelineItem[]>([]);
  const timelineEventsRef = useRef(new Map<number, LuaTimelineEvent>());
  const timelineHookRef = useRef(0);
  const [transition, setTransition] = useState<LuaTransition>();
  const [transitions, setTransitions] = useState<LuaTransition[]>([]);
  const [historyRange, setHistoryRange] = useState<{ earliestStep: number; latestStep: number; changes: number; events: number }>();
  const [changePager, setChangePager] = useState<HistoryPager>(emptyHistoryPager);
  const [eventBasePager, setEventBasePager] = useState<HistoryPager>(emptyHistoryPager);
  const [eventFilterPager, setEventFilterPager] = useState<HistoryPager>(emptyHistoryPager);
  const [eventKindFilter, setEventKindFilter] = useState("");
  const [changeFilter, setChangeFilter] = useState("");
  const [eventSubjectFilter, setEventSubjectFilter] = useState("");
  const [changeSeekStatus, setChangeSeekStatus] = useState<string>();
  const [historyTicket, setHistoryTicket] = useState(0);
  const [objectTarget, setObjectTarget] = useState<{ address?: number; objectId?: string }>();
  const [objectStorage, setObjectStorage] = useState<"logical" | "physical">("logical");
  const [explicitObjectInspection, setExplicitObjectInspection] = useState(false);
  const [selectedObject, setSelectedObject] = useState<LuaObjectInspection>();
  const [objectError, setObjectError] = useState<string>();
  const [stepUnit, setStepUnit] = useStoredPreference("lua-lab-step-unit", "instruction", isStepUnitPreference);
  const [selectedTransitionId, setSelectedTransitionId] = useState<string>();
  const [selectedChangeId, setSelectedChangeId] = useState<string>();
  const [selectedEventKey, setSelectedEventKey] = useState<string>();
  const [selectedRegister, setSelectedRegister] = useState<number>();
  const [visualExperimentId, setVisualExperimentId] = useState<string>();
  const [visualExperimentEvidence, setVisualExperimentEvidence] = useState<VisualExperimentEvidence>();
  const [comparativeEvidence, setComparativeEvidence] = useState<Record<string, ComparativeEvidence | undefined>>({});
  const visualExperimentRequestedRef = useRef<string>();
  const visualExperimentIdRef = useRef<string>();
  const visualExperimentBaselineRef = useRef<number>();
  const visualExperimentEvidenceRef = useRef<VisualExperimentEvidence>();
  const comparativePendingRef = useRef<ComparativePendingAction>();
  const comparativeCaptureRef = useRef<ComparativeCapture>();
  const comparativeEvidenceRef = useRef<Record<string, ComparativeEvidence | undefined>>({});
  const [programReloadToken, setProgramReloadToken] = useState(0);
  const [visualExperimentResetKey, setVisualExperimentResetKey] = useState(0);
  const [hasInspectorPreference] = useState(() => {
    try { return isInspectorPreference(JSON.parse(localStorage.getItem("lua-lab-inspector-tab") ?? "null")); }
    catch { return false; }
  });
  const [inspectorTab, setInspectorTab] = useStoredPreference("lua-lab-inspector-tab", "changes", isInspectorPreference);
  const [narrowWorkspaceTab, setNarrowWorkspaceTab] = useState<WorkspaceAreaKey>("editor");
  const [phoneOptionsRequested, setPhoneOptionsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(() => {
    try {
      const stored = window.localStorage.getItem("lua-lab-history-open");
      return stored === "true" || (stored !== "false" && !window.matchMedia("(max-width: 820px)").matches);
    } catch { return !window.matchMedia("(max-width: 820px)").matches; }
  });
  const [historyHeight, setHistoryHeight] = useState(() => {
    try {
      const stored = Number(window.localStorage.getItem("lua-lab-inspector-height"));
      return Number.isFinite(stored) && stored >= 120 && stored <= 520 ? stored : 178;
    } catch { return 178; }
  });
  const historyResizeRef = useRef<{ pointerId: number; startY: number; height: number }>();
  useEffect(() => {
    try {
      window.localStorage.setItem("lua-lab-history-open", String(historyOpen));
      window.localStorage.setItem("lua-lab-inspector-height", String(historyHeight));
    } catch { /* Preferences are optional. */ }
  }, [historyOpen, historyHeight]);
  const [phoneViewport, setPhoneViewport] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 820px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 820px)");
    const update = () => setPhoneViewport(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const [followLatestChange, setFollowLatestChange] = useState(true);
  const followLatestChangeRef = useRef(true);
  const setChangeFollowing = (value: boolean) => {
    followLatestChangeRef.current = value;
    setFollowLatestChange(value);
  };
  const [busyWatchId, setBusyWatchId] = useState<string>();
  const [watches, setWatches] = useState<LuaWatch[]>([]);
  const [watchOutcome, setWatchOutcome] = useState<{ outcome: WatchOutcome; reason?: string; change?: LuaChange; step?: number; watchId?: string }>();
  const [machineWatches, setMachineWatches] = useState<MachineWatch[]>([]);
  const objectRequestRef = useRef(0);
  const watchRequestRef = useRef(0);
  const watchIdRef = useRef<string>();
  const watchIntentRef = useRef(new Map<string, string>());
  const localWatchIntentsRef = useRef(new Set<string>());
  const [symbolQuery, setSymbolQuery] = useState("");
  const [hoveredField, setHoveredField] = useState<{ offset: number; width: number; label: string }>();
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("machine");
  const [quickTool, setQuickTool] = useState<"gc" | "compiler" | "coroutines" | "memory" | "stdlib" | "challenges" | "journey" | undefined>("journey");
  const [toolsOpen, setToolsOpen] = useState(true);
  const [editorPaneTab, setEditorPaneTab] = useState<"editor" | "compiler">("editor");
  const [conceptIndex, setConceptIndex] = useState(0);
  const [lessonStopIndex, setLessonStopIndex] = useState(0);
  const [completedStops, setCompletedStops] = useState<string[]>([]);
  const [stopEvidence, setStopEvidence] = useState<Record<string, string>>({});
  const [predictions, setPredictions] = useState<Record<string, string>>({});
  const [lessonPending, setLessonPending] = useState(false);
  const [lessonError, setLessonError] = useState<string>();
  const [expandedAnnotations, setExpandedAnnotations] = useState<string[]>([]);
  const [checkResponses, setCheckResponses] = useState<Record<string, CheckResponse>>({});
  const [notes, setNotes] = useState<ReadingNote[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [experimentsByChapter, setExperimentsByChapter] = useState<Record<number, string>>({});
  const [experimentHistoryByChapter, setExperimentHistoryByChapter] = useState<Record<number, string[]>>({});
  const [experimentActive, setExperimentActive] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPlan>();
  const [workspaceNotice, setWorkspaceNotice] = useState<string>();
  const [savedReplayTarget, setSavedReplayTarget] = useState<ReplayTarget>();
  const [pendingReplayStep, setPendingReplayStep] = useState<number>();
  const workspaceReadyRef = useRef(false);
  const sharedLinkActiveRef = useRef(false);
  const [sharedLinkPreview, setSharedLinkPreview] = useState<{ code: string; chapter: number; step: number }>();
  const stopRequestRef = useRef(0);
  const pendingStopRef = useRef<{ requestId: number; stop: ReferenceLessonStop }>();
  const lessonContextRef = useRef<LessonRunContext>({});
  const protoRef = useRef<LuaProto[]>([]);
  const [symbolPreview, setSymbolPreview] = useState<SymbolPreview>();
  const [macroTrail, setMacroTrail] = useState<MacroExpansion[]>([]);
  const [sharePreview, setSharePreview] = useState<{ url: string; code: string; chapter: number; step: number }>();
  const [sourceHistory, setSourceHistory] = useState<SourceLocation[]>([]);
  const [sourceForward, setSourceForward] = useState<SourceLocation[]>([]);
  const [memoryHistory, setMemoryHistory] = useState<MemoryTarget[]>([]);
  const [inspectedThread, setInspectedThread] = useState<{ address: number; snapshot: LuaSnapshot }>();
  const [inspectedThreadAddress, setInspectedThreadAddress] = useState<number>();
  const [frame, setFrame] = useState<LuaSnapshot["callInfos"][number]>();
  const threadRef = useRef<number>();
  const inspectThread = (address?: number) => {
    threadRef.current = address;
    setInspectedThreadAddress(address);
    setInspectedThread(undefined);
    if (address) workerRef.current?.postMessage({ type: "INSPECT_THREAD", address });
  };
  const inspectionHistoryRef = useRef<InspectionHistoryEntry[]>([]);
  const inspectionHistoryIndexRef = useRef(-1);
  const restoringInspectionHistoryRef = useRef(false);
  const paneScrollRef = useRef(new Map<string, [number, number]>());
  const paneScrollKey = (selector: string) => {
    if (selector === ".machine-v2-tabpanel:not([hidden])") return `${workspaceMode}:${inspectorTab}:${selector}`;
    if (selector === ".source-code") return `${workspaceMode}:${sourceName}:${selector}`;
    return `${workspaceMode}:${selector}`;
  };
  const [inspectionHistoryVersion, setInspectionHistoryVersion] = useState(0);
  const followExecutionRef = useRef(true);
  const currentInspectionHistoryEntry: InspectionHistoryEntry = {
    workspaceMode, inspectorTab, narrowWorkspaceTab, sourceName, jumpTarget,
    selectedProtoAddress: selectedPc === undefined ? undefined : selectedProtoAddress,
    selectedPc, selectedRegister, objectTarget: explicitObjectInspection ? objectTarget : undefined, objectStorage,
    hexSelectedAddress, hexAnchor, selectedTransitionId, selectedChangeId: followLatestChange ? undefined : selectedChangeId, selectedEventKey,
    scroll: {}, historyOpen, frame, thread: inspectedThreadAddress, memoryTarget, follow: followLatestChange, layoutPreset, ramView,
  };
  useLayoutEffect(() => {
    inspectionHistoryRef.current = [];
    inspectionHistoryIndexRef.current = -1;
    restoringInspectionHistoryRef.current = false;
    paneScrollRef.current.clear();
    setFrame(undefined);
    inspectThread();
    setHexAnchor(undefined);
    setHexSelectedAddress(undefined);
    setChangeFollowing(true);
    setBreakpoints([]);
    setDisabledPoints([]);
  }, [code]);
  useLayoutEffect(() => {
    if (restoringInspectionHistoryRef.current) return;
    const restore = requestAnimationFrame(() => {
      for (const selector of scrollSelectors) {
        const position = paneScrollRef.current.get(paneScrollKey(selector));
        if (!position) continue;
        const element = document.querySelector<HTMLElement>(selector);
        if (element?.getClientRects().length) element.scrollTo(...position);
      }
    });
    return () => cancelAnimationFrame(restore);
  }, [workspaceMode, narrowWorkspaceTab, inspectorTab, historyOpen]);
  useEffect(() => {
    if (restoringInspectionHistoryRef.current) {
      restoringInspectionHistoryRef.current = false;
      return;
    }
    const entries = inspectionHistoryRef.current;
    const previous = entries[inspectionHistoryIndexRef.current];
    if (previous && JSON.stringify({ ...previous, scroll: {} }) === JSON.stringify(currentInspectionHistoryEntry)) return;
    const next = entries.slice(0, inspectionHistoryIndexRef.current + 1);
    const scroll = workspaceMode === previous?.workspaceMode ? { ...previous.scroll } : {};
    for (const selector of scrollSelectors) {
      const element = document.querySelector<HTMLElement>(selector);
      if (element?.getClientRects().length) scroll[selector] = [element.scrollLeft, element.scrollTop];
    }
    next.push({ ...currentInspectionHistoryEntry, scroll });
    inspectionHistoryRef.current = next.slice(-100);
    inspectionHistoryIndexRef.current = inspectionHistoryRef.current.length - 1;
    setInspectionHistoryVersion((version) => version + 1);
  }, [code, workspaceMode, inspectorTab, narrowWorkspaceTab, sourceName, jumpTarget, frame, inspectedThreadAddress,
    selectedPc === undefined ? undefined : selectedProtoAddress, selectedPc, selectedRegister,
    explicitObjectInspection ? objectTarget?.objectId ?? objectTarget?.address : undefined, objectStorage,
    hexSelectedAddress, hexAnchor, selectedTransitionId, followLatestChange ? undefined : selectedChangeId, selectedEventKey, ramView]);
  const moveInspectionHistory = (direction: -1 | 1, targetIndex = inspectionHistoryIndexRef.current + direction) => {
    const entry = inspectionHistoryRef.current[targetIndex];
    if (!entry) return;
    inspectionHistoryIndexRef.current = targetIndex;
    restoringInspectionHistoryRef.current = true;
    setWorkspaceMode(entry.workspaceMode);
    setInspectorTab(entry.inspectorTab);
    setNarrowWorkspaceTab(entry.narrowWorkspaceTab);
    setSourceName(entry.sourceName);
    setJumpTarget(entry.jumpTarget);
    setSelectedProtoAddress(entry.selectedProtoAddress ?? snapshot?.event.proto);
    setSelectedPc(entry.selectedPc);
    setSelectedRegister(entry.selectedRegister);
    setObjectTarget(entry.objectTarget);
    setObjectStorage(entry.objectStorage);
    setHexSelectedAddress(entry.hexSelectedAddress);
    setHexAnchor(entry.hexAnchor);
    setSelectedTransitionId(entry.selectedTransitionId);
    setSelectedChangeId(entry.selectedChangeId);
    setSelectedEventKey(entry.selectedEventKey);
    setExplicitObjectInspection(Boolean(entry.objectTarget));
    if (entry.objectTarget?.objectId !== objectTarget?.objectId ||
        entry.objectTarget?.address !== objectTarget?.address) setSelectedObject(undefined);
    setHistoryOpen(entry.historyOpen);
    setLayoutPreset(entry.layoutPreset);
    setRamView(entry.ramView);
    setMemoryTarget(entry.memoryTarget);
    setChangeFollowing(entry.follow);
    setFrame(entry.frame);
    if (threadRef.current !== entry.thread) inspectThread(entry.thread);
    setInspectionHistoryVersion((version) => version + 1);
    setMessage(`Inspection ${direction < 0 ? "back" : "forward"} · ${entry.workspaceMode} · execution unchanged`);
    requestAnimationFrame(() => {
      for (const [selector, [left, top]] of Object.entries(entry.scroll)) document.querySelector(selector)?.scrollTo(left, top);
    });
  };
  useEffect(() => {
    followExecutionRef.current = followExecution;
  }, [followExecution]);
  const experimentCode = chapterIndex >= 0 ? experimentsByChapter[chapterIndex] : undefined;
  const experimentDrafts = chapterIndex >= 0 ? experimentHistoryByChapter[chapterIndex] ?? [] : [];
  const workerRef = useRef<Worker | undefined>(undefined);
  const workerLoadGenerationRef = useRef(0);
  const workerRequestIdRef = useRef(0);
  const renderStartRef = useRef(0);
  const sourcePaneRef = useRef<HTMLDivElement>(null);
  const sourceScrollOffsets = useRef(new Map<string, number>());
  const preserveSourceScroll = useRef(false);
  const consoleRef = useRef<HTMLDivElement>(null);
  const pendingSeekRef = useRef(0);
  const immediateLoadedCodeRef = useRef<string>();
  const microTargetRef = useRef(0);
  const historyEpochRef = useRef(0);
  const historySeqRef = useRef(0);
  const historyWaitersRef = useRef(new Map<number, {
    resolve: (page: LuaHistoryPage | null) => void;
    epoch: number;
    loadGeneration: number;
    retry?: () => void;
    retries?: number;
    timer?: number;
  }>());
  const changeHistoryTokenRef = useRef(0);
  const eventBaseHistoryTokenRef = useRef(0);
  const eventFilterHistoryTokenRef = useRef(0);
  const pendingChangeSeekRef = useRef<{ changeId: string; transitionId?: string; step: number; label: string }>();
  const hasEventFilters = Boolean(eventKindFilter.trim() || eventSubjectFilter.trim());

  const settleRejectedWorkerQuery = (requestId: number | undefined, message: string, code?: string): boolean => {
    if (requestId === undefined) return false;
    const waiter = historyWaitersRef.current.get(requestId);
    if (waiter) {
      if (code === "QUERY_QUEUE_FULL" && waiter.retry && (waiter.retries ?? 0) < 2) {
        const attempt = (waiter.retries ?? 0) + 1;
        waiter.retries = attempt;
        if (waiter.timer !== undefined) window.clearTimeout(waiter.timer);
        waiter.timer = window.setTimeout(() => {
          waiter.timer = undefined;
          if (historyWaitersRef.current.get(requestId) !== waiter || waiter.epoch !== historyEpochRef.current) return;
          waiter.retry?.();
        }, 80 * attempt);
        return true;
      }
      if (waiter.timer !== undefined) window.clearTimeout(waiter.timer);
      historyWaitersRef.current.delete(requestId);
      waiter.resolve(null);
    }
    const pageStart = memoryPageRequestsRef.current.get(requestId);
    if (pageStart !== undefined) {
      memoryPageRequestsRef.current.delete(requestId);
      memoryPendingPagesRef.current.delete(pageStart);
      setMemoryPagesVersion((value) => value + 1);
      setMessage(`Memory read at step ${memoryStepRef.current} was rejected${code ? ` (${code})` : ""} — page can be requested again.`);
    }
    if (requestId === objectRequestRef.current) {
      setSelectedObject(undefined);
      setObjectError(code === "QUERY_QUEUE_FULL"
        ? "Object inspection is busy; retry after the current operation settles."
        : code === "STALE_LOAD_GENERATION"
          ? "Object inspection belonged to an earlier load generation; inspect again."
          : `Object inspection failed: ${message}`);
    }
    if (requestId === watchRequestRef.current) {
      setBusyWatchId(undefined);
      setRunning(false);
      setWatchOutcome({ outcome: "error", reason: message, step });
    }
    return false;
  };

  const invalidateHistory = (clearPending = true) => {
    historyEpochRef.current++;
    for (const waiter of historyWaitersRef.current.values()) {
      if (waiter.timer !== undefined) window.clearTimeout(waiter.timer);
      waiter.resolve(null);
    }
    historyWaitersRef.current.clear();
    changeHistoryTokenRef.current++;
    eventBaseHistoryTokenRef.current++;
    eventFilterHistoryTokenRef.current++;
    setChangePager(emptyHistoryPager());
    setEventBasePager(emptyHistoryPager());
    setEventFilterPager(emptyHistoryPager());
    setHistoryTicket((value) => value + 1);
    if (clearPending) {
      pendingChangeSeekRef.current = undefined;
      setChangeSeekStatus(undefined);
    }
  };

  const queryHistoryPage = (scope: "changes" | "events", params: {
    offset: number; limit: number; kind?: string; subject?: string | number;
  }, epoch: number, retries = 0) => new Promise<LuaHistoryPage | null>((resolve) => {
    const worker = workerRef.current;
    if (!worker) {
      resolve(null);
      return;
    }
    const requestId = ++workerRequestIdRef.current;
    historySeqRef.current = requestId;
    const loadGeneration = workerLoadGenerationRef.current;
    const send = () => worker.postMessage({
      type: "QUERY_HISTORY",
      scope,
      offset: Math.max(0, Math.trunc(params.offset)),
      limit: Math.max(1, Math.min(128, Math.trunc(params.limit))),
      ...(params.kind ? { kind: params.kind } : {}),
      ...(params.subject !== undefined ? { subject: params.subject } : {}),
      requestId,
      loadGeneration,
    });
    const retry = () => {
      historyWaitersRef.current.delete(requestId);
      void queryHistoryPage(scope, params, epoch, retries + 1).then(resolve);
    };
    historyWaitersRef.current.set(requestId, { resolve, epoch, loadGeneration, retry, retries });
    send();
  });

  const fetchHistoryPage = async (scope: "changes" | "events", offset: number, limit: number, epoch: number, kind?: string, subject?: string) => {
    const workerKind = scope === "events" ? historyKindQuery(kind) : undefined;
    const correctionKind = scope === "events" ? historyKindCorrection(kind) : undefined;
    const workerSubject = scope === "events" ? historySubjectQuery(subject) : undefined;
    const pagePromise = queryHistoryPage(scope, { offset, limit, kind: workerKind, subject: workerSubject }, epoch);
    const correctionPromise = correctionKind
      ? queryHistoryPage(scope, { offset: 0, limit: 1, kind: correctionKind, subject: workerSubject }, epoch)
      : Promise.resolve(undefined);
    const [page, correction] = await Promise.all([pagePromise, correctionPromise]);
    if (!page || epoch !== historyEpochRef.current) return null;
    if (correctionKind && !correction) return null;
    if (correction) return { ...page, rawTotal: page.total, total: Math.max(0, page.total - correction.total) };
    return { ...page, rawTotal: page.total };
  };

  const loadHistoryLatest = async (
    scope: "changes" | "events",
    kind: string | undefined,
    subject: string | undefined,
    epoch: number,
    tokenRef: { current: number },
    apply: (updater: (previous: HistoryPager) => HistoryPager) => void,
  ) => {
    const token = ++tokenRef.current;
    const first = await fetchHistoryPage(scope, 0, HISTORY_PAGE, epoch, kind, subject);
    if (!first || epoch !== historyEpochRef.current || token !== tokenRef.current) return;
    const rawTotal = first.rawTotal;
    const offset = Math.max(0, rawTotal - HISTORY_PAGE);
    const tail = rawTotal > HISTORY_PAGE
      ? await fetchHistoryPage(scope, offset, HISTORY_PAGE, epoch, kind, subject)
      : first;
    if (!tail || epoch !== historyEpochRef.current || token !== tokenRef.current) return;
    apply((previous) => {
      if (!previous.loaded || !previous.pagedOlder) {
        return {
          entries: tail.entries,
          start: tail.offset,
          total: tail.total,
          earliestStep: tail.earliestStep,
          latestStep: tail.latestStep,
          unavailable: tail.unavailable,
          loaded: true,
          loading: false,
          pagedOlder: false,
        };
      }
      const tailKeys = new Set(tail.entries.map((entry) => historyEntryKey(scope, entry)));
      const firstStep = tail.entries[0]?.step ?? Infinity;
      const older = previous.entries.filter((entry) =>
        !tailKeys.has(historyEntryKey(scope, entry)) && (entry.step ?? 0) <= firstStep);
      return {
        entries: [...older, ...tail.entries],
        start: Math.min(previous.start, tail.offset),
        total: tail.total,
        earliestStep: tail.earliestStep,
        latestStep: tail.latestStep,
        unavailable: tail.unavailable,
        loaded: true,
        loading: false,
        pagedOlder: true,
      };
    });
  };

  const loadHistoryOlder = async (
    scope: "changes" | "events",
    kind: string | undefined,
    subject: string | undefined,
    epoch: number,
    tokenRef: { current: number },
    pager: HistoryPager,
    apply: (updater: (previous: HistoryPager) => HistoryPager) => void,
  ) => {
    if (!pager.loaded || pager.start <= 0 || pager.loading) return;
    const token = ++tokenRef.current;
    const offset = Math.max(0, pager.start - HISTORY_PAGE);
    const limit = Math.min(HISTORY_PAGE, pager.start - offset);
    apply((previous) => ({ ...previous, loading: true }));
    const page = await fetchHistoryPage(scope, offset, limit, epoch, kind, subject);
    if (!page || epoch !== historyEpochRef.current || token !== tokenRef.current) return;
    apply((previous) => {
      if (!previous.loaded) return previous;
      const existingKeys = new Set(previous.entries.map((entry) => historyEntryKey(scope, entry)));
      const older = page.entries.filter((entry) => !existingKeys.has(historyEntryKey(scope, entry)));
      return {
        ...previous,
        entries: [...older, ...previous.entries],
        start: page.offset,
        total: page.total,
        earliestStep: page.earliestStep,
        latestStep: page.latestStep,
        unavailable: page.unavailable,
        loading: false,
        pagedOlder: true,
      };
    });
  };
  const source = sources[sourceName] ?? (Object.keys(sources).length ? "Source file not bundled." : "Loading bundled C sources…");
  const lines = useMemo(() => source.split("\n"), [source]);
  const sourceNames = useMemo(() => {
    const names = Object.keys(sources);
    if (!names.length) return ["lvm.c"];
    return names.sort((left, right) => {
      const leftIndex = sourcePriority.indexOf(left);
      const rightIndex = sourcePriority.indexOf(right);
      if (leftIndex >= 0 || rightIndex >= 0)
        return (leftIndex < 0 ? Number.MAX_SAFE_INTEGER : leftIndex) -
          (rightIndex < 0 ? Number.MAX_SAFE_INTEGER : rightIndex);
      return left.localeCompare(right);
    });
  }, [sources]);
  const symbolMatches = useMemo(() => {
    const query = symbolQuery.trim().toLowerCase();
    if (!query) return [];
    return Object.keys(cSymbols)
      .filter((name) => name.toLowerCase().includes(query))
      .slice(0, 12)
      .map((name) => ({ name, sites: cSymbols[name], site: cSymbols[name][0] }));
  }, [symbolQuery, cSymbols]);
  const chapter = chapterIndex >= 0 ? chapters[chapterIndex] : undefined;
  const lessonStops = lessonStopsFor(chapterIndex);
  const currentLessonStop = lessonStops[Math.min(lessonStopIndex, Math.max(0, lessonStops.length - 1))];
  const activeChapterFixture = chapterIndex >= 0
    ? currentLessonStop?.fixture ?? (chapterIndex === 5 ? referenceLessonFixture : chapter?.example)
    : undefined;
  const opcodeDescriptors = opcodeData as Opcode[];
  const allProtos = useMemo(() => {
    const result: LuaProto[] = [];
    const visit = (items: LuaProto[]) => items.forEach((item) => { result.push(item); if (item.children) visit(item.children); });
    visit(proto);
    return result;
  }, [proto]);
  const activeProto = allProtos.find((item) => item.address === selectedProtoAddress) ?? allProtos[0];
  const livePc = snapshot?.event.valid ? snapshot.event.pc : activeProto?.instructions[0]?.pc ?? -1;
  const viewingOtherProto = Boolean(snapshot?.event.valid && activeProto && activeProto.address !== snapshot.event.proto);
  const activePc = selectedPc ?? (viewingOtherProto ? -1 : livePc);
  const inspectionAwayFromExecution = (selectedPc !== undefined && selectedPc !== livePc) || viewingOtherProto;
  const protoByAddress = useMemo(() =>
    new Map(allProtos.map((item) => [item.address, item])), [allProtos]);
  const breakpointTargets = useMemo(() => allProtos
    .flatMap((item) => item.instructions
      .filter((instruction) => sourceBreakpoints.includes(instruction.line) && !disabledPoints.includes(`line:${instruction.line}`))
      .map((instruction) => `${item.address}:${instruction.pc}`)),
  [allProtos, sourceBreakpoints, disabledPoints]);
  const enabledPoints = useMemo(() => breakpoints.filter((key) => !disabledPoints.includes(key)), [breakpoints, disabledPoints]);

  const applyLayoutPreset = (preset: string) => {
    setLayoutPreset(preset);
    if (preset === "compiler") {
      setColWeights([1.35, 1.35, 0.7]);
      setRowWeights([1, 1]);
    } else if (preset === "table") {
      setColWeights([0.85, 0.95, 1.35]);
      setRowWeights([1, 1]);
    } else if (preset === "guided") {
      setColWeights([0.85, 1.55, 0.95]);
      setRowWeights([1, 1.15]);
    } else if (preset === "gc") {
      setColWeights([0.9, 1.1, 1.25]);
      setRowWeights([0.55, 1.45]);
    } else {
      setColWeights([1, 1.28, 1.17]);
      setRowWeights([1, 1]);
    }
  };
  const switchView = (next: WorkspaceMode) => {
    if (next === workspaceMode) return;
    if (workspaceMode === "machine") {
      setMachineDraft(code);
      setMachineBreakpoints(sourceBreakpoints);
    }
    if (next === "machine") {
      setCode(machineDraft);
      setSourceBreakpoints(machineBreakpoints);
      setWorkspaceMode("machine");
      return;
    }
    if (next === "compiler" || next === "memory" || next === "gc") {
      applyLayoutPreset(next === "compiler" ? "compiler" : next === "memory" ? "table" : "gc");
      setEditorPaneTab(next === "compiler" ? "compiler" : "editor");
      setWorkspaceMode("workbench");
      return;
    }
    if (next === "guide") {
      setWorkspaceMode("map");
      return;
    }
    setWorkspaceMode(next);
  };
  const toggleBreakpointLine = (line: number) => {
    const update = (current: number[]) => current.includes(line)
      ? current.filter((item) => item !== line)
      : [...current, line];
    setSourceBreakpoints(update);
    if (workspaceMode === "machine") setMachineBreakpoints(update);
  };
  const splitter = (kind: "col1" | "col2" | "row1", gridArea: string) => {
    const row = kind === "row1";
    const weights = row ? rowWeights : colWeights;
    const index = kind === "col2" ? 1 : 0;
    const pair = weights[index] + weights[index + 1];
    const update = (ratio: number) => {
      const next = [...weights];
      next[index] = Math.min(pair - 0.25, Math.max(0.25, ratio * pair));
      next[index + 1] = pair - next[index];
      (row ? setRowWeights : setColWeights)(next);
      setLayoutPreset("custom");
    };
    return <div className={`grid-splitter ${row ? "horizontal" : "vertical"}`} style={{ gridArea }}
      role="separator" aria-label={row ? "Resize workbench rows" : `Resize workbench columns ${index + 1} and ${index + 2}`}
      aria-orientation={row ? "horizontal" : "vertical"} tabIndex={0}
      aria-valuenow={Math.round(weights[index] / pair * 100)}
      onDoubleClick={() => update(0.5)}
      onKeyDown={(event) => {
        const delta = event.key === (row ? "ArrowDown" : "ArrowRight") ? 1 :
          event.key === (row ? "ArrowUp" : "ArrowLeft") ? -1 : 0;
        if (!delta && event.key !== "Enter") return;
        event.preventDefault();
        update(delta ? weights[index] / pair + delta * (event.shiftKey ? 0.01 : 0.04) : 0.5);
      }}
      onPointerDown={(event) => startResize(event, kind)} />;
  };
  const startResize = (event: React.PointerEvent<HTMLDivElement>, kind: "col1" | "col2" | "row1") => {
    event.preventDefault();
    const grid = gridRef.current;
    if (!grid) return;
    const rect = grid.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const startCols = [...colWeights];
    const startRows = [...rowWeights];
    const totalCol = startCols.reduce((sum, value) => sum + value, 0);
    const totalRow = startRows.reduce((sum, value) => sum + value, 0);
    const move = (moveEvent: PointerEvent) => {
      setLayoutPreset("custom");
      if (kind === "row1") {
        const delta = (moveEvent.clientY - startY) / Math.max(1, rect.height) * totalRow;
        const row0 = Math.min(totalRow * 0.78, Math.max(totalRow * 0.22, startRows[0] + delta));
        setRowWeights([row0, totalRow - row0]);
      } else {
        const delta = (moveEvent.clientX - startX) / Math.max(1, rect.width) * totalCol;
        const min = totalCol * 0.18;
        if (kind === "col1") {
          const col0 = Math.min(totalCol - min - startCols[2], Math.max(min, startCols[0] + delta));
          const col1 = Math.max(min, startCols[0] + startCols[1] - col0);
          setColWeights([col0, col1, startCols[2]]);
        } else {
          const col2 = Math.min(totalCol - min - startCols[0], Math.max(min, startCols[2] + delta));
          const col1 = Math.max(min, startCols[1] + startCols[2] - col2);
          setColWeights([startCols[0], col1, col2]);
        }
      }
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  const navigateMemory = (target: MemoryTarget, record = true) => {
    const owner = blocks.find((block) => target.address >= block.address && target.address < block.address + block.size);
    const next = { ...target, allocation: target.allocation ?? (owner && allocationIdentity(owner)) };
    if (record && memoryTarget &&
        (memoryTarget.address !== next.address || memoryTarget.label !== next.label || memoryTarget.allocation !== next.allocation))
      setMemoryHistory((current) => [...current.slice(-19), memoryTarget]);
    setMemoryTarget(next);
    setHexBytes([]);
    setHexAnchor(undefined);
    setHexSelectedAddress(target.address);
    hexScrollPositionRef.current = -1;
  };
  const currentSourceLocation = (): SourceLocation => ({
    file: sourceName,
    line: jumpTarget?.file === sourceName ? jumpTarget.line : Math.max(1, sourceLine),
    scrollTop: sourcePaneRef.current?.scrollTop,
    expanded: expandedAnnotations,
  });
  const navigateToSource = (file: string, line: number) => {
    if (file !== sourceName || line !== jumpTarget?.line) {
      const origin = currentSourceLocation();
      setSourceHistory((current) => [...current.slice(-19), origin]);
      setSourceForward([]);
    }
    setSourceName(file);
    setJumpTarget({ file, line });
  };
  const jumpToSymbol = (name: string) => {
    const sites = cSymbols[name];
    if (!sites?.length) return;
    setSymbolPreview(buildSymbolPreview(name, sites, sources));
    setMacroTrail([]);
    navigateToSource(sites[0].file, sites[0].line);
    setSymbolQuery(name);
  };
  const inspectSymbol = (name: string, callLine?: string) => {
    const sites = cSymbols[name];
    if (!sites?.length) return;
    const preview = buildSymbolPreview(name, sites, sources, 2, callLine);
    setSymbolPreview(preview);
    const expansion = preview?.kind === "macro" && callLine
      ? buildMacroExpansion(name, sources, cSymbols, callLine)
      : undefined;
    setMacroTrail(expansion ? [expansion] : []);
    setSymbolQuery(name);
  };
  const expandNestedMacro = (callText: string, name: string) => {
    const next = buildMacroExpansion(name, sources, cSymbols, callText,
      macroTrail.map((entry) => entry.name));
    if (!next) return;
    setMacroTrail((current) => [...current, next]);
  };
  const moveInSource = (direction: -1 | 1) => {
    const destination = (direction < 0 ? sourceHistory : sourceForward).at(-1);
    if (!destination) return;
    const origin = currentSourceLocation();
    const pop = direction < 0 ? setSourceHistory : setSourceForward;
    const push = direction < 0 ? setSourceForward : setSourceHistory;
    pop((current) => current.slice(0, -1));
    push((current) => [...current.slice(-19), origin]);
    setExpandedAnnotations(destination.expanded);
    setFollowExecution(false);
    if (destination.scrollTop !== undefined) {
      const targetTop = destination.scrollTop;
      window.requestAnimationFrame(() => {
        if (sourcePaneRef.current) sourcePaneRef.current.scrollTop = targetTop;
      });
    }
    setSourceName(destination.file);
    setJumpTarget({ file: destination.file, line: destination.line });
  };
  const setExperimentForChapter = (chapter: number, value: string | undefined) => {
    if (chapter < 0) return;
    setExperimentsByChapter((current) => {
      const next = { ...current };
      if (value === undefined) delete next[chapter];
      else next[chapter] = value;
      return next;
    });
  };
  const archiveExperiment = (draft: string | undefined, next: string) => {
    if (chapterIndex < 0 || !draft || draft === next) return;
    setExperimentHistoryByChapter((current) => {
      const filtered = (current[chapterIndex] ?? []).filter((entry) => entry !== draft);
      return { ...current, [chapterIndex]: [...filtered, draft].slice(-10) };
    });
  };
  const loadIntoRuntime = (nextCode: string) => {
    setCode(nextCode);
    setStep(0);
    setMaxStep(0);
    setTraceCursor(0);
    setSnapshot(undefined);
    setProto([]);
    protoRef.current = [];
    setSelectedPc(undefined);
    setSelectedProtoAddress(undefined);
    setTransition(undefined);
    setTransitions([]);
    setHistoryRange(undefined);
    setExplicitObjectInspection(false);
    setObjectTarget(undefined);
    setSelectedObject(undefined);
    setObjectError(undefined);
    setWatches([]);
    watchIntentRef.current.clear();
    localWatchIntentsRef.current.clear();
    setWatchOutcome(undefined);
    setBusyWatchId(undefined);
    setSelectedTransitionId(undefined);
    setSelectedChangeId(undefined);
    setSelectedEventKey(undefined);
    setSelectedRegister(undefined);
    microTargetRef.current = 0;
    setMicroTarget(0);
    lessonContextRef.current = {};
    setLessonPending(false);
    pendingStopRef.current = undefined;
    stopRequestRef.current++;
    invalidateHistory();
    immediateLoadedCodeRef.current = workerRef.current ? nextCode : undefined;
    workerRef.current?.postMessage({ type: "LOAD", code: nextCode });
  };
  const loadExample = (example: string) => {
    loadIntoRuntime(example);
    setExperimentActive(false);
  };
  const startExperiment = (example: string) => {
    if (workspaceMode !== "guided" || chapterIndex < 0) return;
    archiveExperiment(experimentCode, example);
    setExperimentActive(true);
    setExperimentForChapter(chapterIndex, example);
    setLessonError(undefined);
    loadIntoRuntime(example);
    setMessage("Started a separate experiment draft; the lesson fixture is preserved");
  };
  const resumeExperiment = () => {
    if (!experimentCode) return;
    setExperimentActive(true);
    setLessonError(undefined);
    loadIntoRuntime(experimentCode);
    setMessage("Resumed the saved experiment draft");
  };
  const restoreExperimentDraft = () => {
    const draft = experimentDrafts.at(-1);
    if (!draft) return;
    if (chapterIndex < 0) return;
    setExperimentHistoryByChapter((current) => ({ ...current, [chapterIndex]: (current[chapterIndex] ?? []).slice(0, -1) }));
    if (experimentCode && experimentCode !== draft)
      archiveExperiment(experimentCode, draft);
    setExperimentActive(true);
    setExperimentForChapter(chapterIndex, draft);
    loadIntoRuntime(draft);
    setMessage("Restored an earlier experiment draft");
  };
  const selectLessonStop = (index: number) => {
    const stop = lessonStops[index];
    if (!stop) return;
    setLessonStopIndex(index);
    setLessonError(undefined);
    setWorkspaceMode("guided");
    navigateToSource(stop.file, stop.line);
    if (stop.action.kind === "read")
      setCompletedStops((current) => current.includes(stop.id) ? current : [...current, stop.id]);
  };
  const openChapter = (index: number, _startLesson = index >= 0) => {
    setChapterIndex(index);
    setChapterExpanded(false);
    setLessonError(undefined);
    setWorkspaceMode(index >= 0 ? "guided" : "map");
    if (index >= 0) {
      const stops = lessonStopsFor(index);
      const firstStop = stops[0];
      setLessonStopIndex(index === chapterIndex ? Math.min(lessonStopIndex, Math.max(0, stops.length - 1)) : 0);
      setLessonPending(false);
      pendingStopRef.current = undefined;
      lessonContextRef.current = {};
      setExperimentActive(false);
      if (firstStop) {
        if (firstStop.action.kind === "read")
          setCompletedStops((current) => current.includes(firstStop.id) ? current : [...current, firstStop.id]);
        setSourceName(firstStop.file);
        setJumpTarget({ file: firstStop.file, line: firstStop.line });
      } else {
        setSourceName(chapters[index].files[0]);
      }
      setFollowExecution(false);
      loadExample(firstStop?.fixture ?? (index === 5 ? referenceLessonFixture : chapters[index].example));
    } else {
      setLessonStopIndex(0);
      setSourceName("lvm.c");
      setJumpTarget(undefined);
    }
  };
  const changeChapter = (index: number) => openChapter(index, index === 5);
  const runLessonAction = () => {
    const stop = lessonStops[lessonStopIndex];
    if (!stop || stop.action.kind === "read") return;
    if (experimentActive) {
      setLessonError("You are editing an experiment. Return to the lesson fixture before running verified stops.");
      return;
    }
    if (!engineReady) {
      setLessonError("The Lua runtime is not ready yet.");
      return;
    }
    if (sharedLinkPreview) {
      setLessonError("Compile shared content explicitly before running a lesson stop.");
      return;
    }
    if (compileDiagnostic) {
      setLessonError("Fix the compile error before running a verified lesson stop.");
      return;
    }
    const fixture = stop.fixture ?? (chapterIndex === 5 ? referenceLessonFixture : chapter?.example);
    if (fixture && code !== fixture) {
      loadIntoRuntime(fixture);
      setMessage(`Loaded fixture for ${stop.fixtureLabel ?? stop.investigationTitle ?? stop.title}`);
    }
    const requestId = ++workerRequestIdRef.current;
    stopRequestRef.current = requestId;
    let spec: { kind: "reach-opcode"; opcode: number; protoAddress?: number; occurrence?: number } | { kind: "step-once"; fromStep?: number } | { kind: "complete" };
    if (stop.action.kind === "reach-opcode") {
      const targetName = stop.action.opcode;
      const opcode = (opcodeData as Opcode[]).findIndex((item) => item.name === targetName);
      if (opcode < 0) {
        setLessonError(`Opcode ${stop.action.opcode} is not in the descriptor table.`);
        return;
      }
      spec = {
        kind: "reach-opcode",
        opcode,
        protoAddress: protoRef.current[0]?.address,
        occurrence: 1,
      };
    } else if (stop.action.kind === "step-once") {
      if (lessonContextRef.current.addStep === undefined) {
        setLessonError("Run to ADD first so the lesson knows the verified boundary.");
        return;
      }
      spec = { kind: "step-once", fromStep: lessonContextRef.current.addStep };
    } else {
      spec = { kind: "complete" };
    }
    pendingStopRef.current = { requestId, stop };
    setLessonPending(true);
    setLessonError(undefined);
    workerRef.current?.postMessage({ type: "RUN_TO_STOP", requestId, stopId: stop.id, stop: spec, maxSteps: 20_000 });
  };
  const reverseLessonToAdd = () => {
    const addStep = lessonContextRef.current.addStep;
    if (addStep === undefined) {
      setLessonError("Run to ADD first before reversing to its boundary.");
      return;
    }
    setLessonError(undefined);
    invalidateHistory();
    workerRef.current?.postMessage({ type: "SEEK", step: addStep });
    setMessage(`Reversed to the ADD boundary at step ${addStep}`);
  };
  const returnToLesson = () => {
    setExperimentActive(false);
    setLessonError(undefined);
    loadExample(activeChapterFixture ?? referenceLessonFixture);
    setWorkspaceMode("guided");
    setMessage("Returned to the lesson fixture · earlier verified evidence keeps its capture step; use Replay to verify again");
  };
  const cancelPendingTimelineSeek = () => {
    const wasActive = pendingTimelineSeekRef.current !== undefined && !timelineSeekFrameRef.current;
    if (timelineSeekFrameRef.current) cancelAnimationFrame(timelineSeekFrameRef.current);
    timelineSeekFrameRef.current = 0;
    pendingTimelineSeekRef.current = undefined;
    setRequestedTimelinePosition(undefined);
    setReplayProgress(undefined);
    if (wasActive) {
      invalidateHistory();
      workerRef.current?.postMessage({ type: "CANCEL_SEEK", requestId: seekId.current });
    }
  };
  const restartChunk = () => {
    cancelPendingTimelineSeek();
    setLessonError(undefined);
    const chapterIds = new Set(lessonStops.map((stop) => stop.id));
    setStopEvidence((current) => Object.fromEntries(
      Object.entries(current).filter(([id]) => !chapterIds.has(id))));
    loadIntoRuntime(code);
    setMessage("Restarted the active run; drafts, notes and completed reading are preserved");
  };
  const togglePin = (name: string) => {
    setPinned((current) => current.includes(name) ? current.filter((entry) => entry !== name) : [...current, name]);
  };
  const stepForward = (direction: 1 | -1 = 1) => {
    cancelPendingTimelineSeek();
    if (compileDiagnostic) return;
    if (direction < 0) invalidateHistory();
    workerRef.current?.postMessage({ type: "STEP", direction });
  };
  const stepMicro = (delta: 1 | -1 = 1) => {
    cancelPendingTimelineSeek();
    if (compileDiagnostic) return;
    const target = microTargetRef.current + delta;
    if (target < 0) return;
    invalidateHistory();
    microTargetRef.current = target;
    setMicroTarget(target);
    workerRef.current?.postMessage({ type: "MICRO_SEEK", target });
  };
  const blocked = !engineReady || programLoadPending || !!compileDiagnostic || !!sharedLinkPreview || !!busyWatchId || lessonPending;
  const stepDisabled = (direction: 1 | -1, unit = stepUnit) => blocked || running || !snapshot
    || (direction > 0 ? snapshot.status !== 1 : unit === "micro" ? microTarget <= 0 : step === 0 && unit !== "gc");
  const performStep = (direction: 1 | -1, unit = stepUnit) => {
    if (stepDisabled(direction, unit)) return;
    cancelPendingTimelineSeek();
    if (direction < 0 && unit !== "instruction" && unit !== "micro") invalidateHistory();
    if (unit === "instruction") stepForward(direction);
    else if (unit === "line") workerRef.current?.postMessage({ type: "NEXT_LINE", direction });
    else if (unit === "gc") workerRef.current?.postMessage({ type: "GC_STEP", direction });
    else stepMicro(direction);
  };
  const executionCommand = (label: string, keys: string[], direction: 1 | -1, unit = stepUnit) => ({
    label, keys, disabled: stepDisabled(direction, unit), run: () => performStep(direction, unit),
  });
  const commands = {
    forward: executionCommand("Step forward", ["F10", "S"], 1),
    back: executionCommand("Step back", ["Shift+S"], -1),
    instruction: executionCommand("Step VM instruction", [], 1, "instruction"),
    reverse: executionCommand("Reverse VM instruction", ["Shift+B"], -1, "instruction"),
    line: executionCommand("Step Lua line", ["L"], 1, "line"),
    event: executionCommand("Step captured event", ["F11", "M"], 1, "micro"),
    reverseEvent: executionCommand("Reverse captured event", ["B"], -1, "micro"),
    gc: executionCommand("Collect garbage", ["G"], 1, "gc"),
    run: { label: "Run or pause", keys: ["Space", "Ctrl/Cmd+Enter"], disabled: !running && (blocked || snapshot?.status !== 1),
      run: () => {
        if (!running && (blocked || snapshot?.status !== 1)) return;
        cancelPendingTimelineSeek();
        setRunning(!running);
      } },
    restart: { label: "Restart chunk", keys: [], disabled: !engineReady || !!sharedLinkPreview, run: restartChunk },
  };
  const resolveIndex = (index: number) => {
    setIndexInput(String(index));
    workerRef.current?.postMessage({ type: "RESOLVE_INDEX", index });
  };
  const handleCodeChange = (value: string) => {
    setRunning(false);
    cancelPendingTimelineSeek();
    if (breakpoints.length) setWorkspaceNotice("Instruction breakpoints removed because program bytecode changed. Source breakpoints will be resolved again.");
    setBreakpoints([]);
    setProgramLoadPending(true);
    const inReferenceLesson = workspaceMode === "guided" && chapterIndex >= 0 && activeChapterFixture !== undefined;
    if (inReferenceLesson) {
      if (!experimentActive) archiveExperiment(experimentCode, value);
      setExperimentActive(true);
      setExperimentForChapter(chapterIndex, value);
    }
    setCode(value);
    if (workspaceMode === "machine" || (workspaceMode === "workbench" && chapterIndex < 0)) {
      setMachineDraft(value);
    }
    setStep(0);
    setSnapshot(undefined);
    setTransition(undefined);
    setTransitions([]);
    setExplicitObjectInspection(false);
    setObjectTarget(undefined);
    setSelectedObject(undefined);
    setObjectError(undefined);
    setWatchOutcome(undefined);
    setWatches([]);
    setMachineWatches([]);
    watchIntentRef.current.clear();
    localWatchIntentsRef.current.clear();
    setBusyWatchId(undefined);
    setSelectedTransitionId(undefined);
    setSelectedChangeId(undefined);
    setSelectedEventKey(undefined);
    setSelectedRegister(undefined);
    invalidateHistory();
  };
  const applyWorkspaceData = (data: WorkspaceData, restoring = false) => {
    const restoredView: WorkspaceMode = data.view === "workbench"
      ? (data.layout.preset === "compiler" ? "compiler" : data.layout.preset === "table" ? "memory" : data.layout.preset === "gc" ? "gc" : "workbench")
      : data.view;
    const savedMachineCode = resolveMachineCode(data);
    const savedMachineBreakpoints = resolveMachineBreakpoints(data);
    setWorkspaceMode(restoredView);
    setChapterIndex(data.chapterIndex);
    setLessonStopIndex(data.lessonStop);
    setSourceName(data.sourceFile);
    setJumpTarget({ file: data.sourceFile, line: data.sourceLine });
    const activeCode = restoredView === "machine"
      ? (savedMachineCode || demo)
      : data.code || (data.chapterIndex === 5 ? referenceLessonFixture : data.chapterIndex >= 0 ? chapters[data.chapterIndex]?.example ?? "" : demo);
    setCode(activeCode);
    setMachineDraft(savedMachineCode || (data.chapterIndex < 0 ? activeCode : ""));
    setMachineBreakpoints([...savedMachineBreakpoints]);
    if (restoredView === "machine") setSourceBreakpoints([...savedMachineBreakpoints]);
    setCompletedStops(data.completedStops);
    setStopEvidence(data.stopEvidence);
    setPredictions(data.predictions ?? {});
    setCheckResponses(data.checkResponses);
    setNotes(data.notes);
    setBookmarks(data.bookmarks);
    const experiments: Record<number, string> = {};
    for (const [key, value] of Object.entries(data.experimentsByChapter)) experiments[Number(key)] = value;
    const histories: Record<number, string[]> = {};
    for (const [key, value] of Object.entries(data.experimentHistoryByChapter)) histories[Number(key)] = value;
    setExperimentsByChapter(experiments);
    setExperimentHistoryByChapter(histories);
    setExperimentActive(data.activeExperimentChapter === data.chapterIndex &&
      data.chapterIndex >= 0 && data.code === experiments[data.chapterIndex]);
    setPinned(data.pins ?? ["lobject.h", "lstate.h"]);
    if (restoredView !== "machine") setSourceBreakpoints(data.breakpoints ?? []);
    setColWeights([...data.layout.colWeights]);
    setRowWeights([...data.layout.rowWeights]);
    setLayoutPreset(data.layout.preset);
    setEditorPaneTab(data.editorTab ?? "editor");
    const replayTarget = resolveReplayTarget(data);
    setSavedReplayTarget(replayTarget && replayTarget.step > 0 ? replayTarget : undefined);
    setPendingReplayStep(undefined);
    if ((!restoring || !hasInspectorPreference) && isInspectorPreference(data.machineView?.inspectorTab))
      setInspectorTab(data.machineView.inspectorTab);
    if (data.machineView?.narrowWorkspaceTab) setNarrowWorkspaceTab(data.machineView.narrowWorkspaceTab as WorkspaceAreaKey);
    setWatches([]);
    watchIntentRef.current.clear();
    localWatchIntentsRef.current.clear();
    setMachineWatches(data.machineWatches ? [...data.machineWatches] : []);
    invalidateHistory();
  };
  const applyWorkspaceDataRef = useRef(applyWorkspaceData);
  applyWorkspaceDataRef.current = applyWorkspaceData;
  useEffect(() => {
    const loaded = loadWorkspace();
    if (loaded.restored) {
      applyWorkspaceDataRef.current(loaded.data, true);
      setMessage("Lua 5.5.1 runtime ready · local reading workspace restored");
    }
    if (loaded.error) setWorkspaceNotice(loaded.error);
  }, []);

  useEffect(() => {
    if (workspaceMode !== "reference" && workspaceMode !== "guided" && workspaceMode !== "workbench"
      && quickTool !== "stdlib" && quickTool !== "journey") return;
    if (Object.keys(sources).length) return;
    let active = true;
    void (async () => {
      try {
        const response = await fetch(new URL(`${import.meta.env.BASE_URL}generated/cSources.json.gz`, window.location.href));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const buffer = await response.arrayBuffer();
        const bytes = response.headers.get("content-encoding") === "gzip"
          ? new Uint8Array(buffer)
          : new Uint8Array(await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
        const sourceData = decodeSourceBundle(bytes);
        if (active) {
          setSources(sourceData);
          setCSymbols(buildSymbolIndex(sourceData));
        }
      } catch (error) {
        if (active) setMessage(`C source bundle unavailable: ${error instanceof Error ? error.message : String(error)}`);
      }
    })();
    return () => { active = false; };
  }, [workspaceMode, quickTool, sources]);

  useEffect(() => {
    let active = true;
    void decodeWorkbenchHash(window.location.hash).then((shared) => {
      if (!active) return;
      if (shared) {
        sharedLinkActiveRef.current = true;
        const chapter = shared.chapter >= 0 && shared.chapter < chapters.length ? shared.chapter : -1;
        setSharedLinkPreview({ code: shared.code, chapter, step: shared.step });
        setCode(shared.code);
        setChapterIndex(chapter);
        setWorkspaceMode(chapter >= 0 ? "guided" : "machine");
        if (chapter >= 0) {
          const chapterData = chapters[chapter];
          setLessonStopIndex(0);
          setSourceName(chapterData.files[0]);
          setJumpTarget({ file: chapterData.files[0], line: chapterData.links[0]?.line ?? 1 });
        }
        pendingSeekRef.current = shared.step;
        setMessage("Shared example loaded in preview mode · run it explicitly; your saved workspace is untouched");
      }
      setLinkReady(true);
      workspaceReadyRef.current = true;
    }).catch((error: unknown) => {
      if (!active) return;
      setMessage(`Share link could not be decoded: ${error instanceof Error ? error.message : String(error)}`);
      setLinkReady(true);
      workspaceReadyRef.current = true;
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const worker = new Worker(new URL("../worker/luaWorker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      if (response.type === "STATE") renderStartRef.current = performance.now();
      if (response.workspaceId && response.workspaceId !== "local") return;
      if (response.loadGeneration !== undefined) {
        if (response.loadGeneration < workerLoadGenerationRef.current) {
          if (response.type === "ERROR")
            settleRejectedWorkerQuery(response.requestId, response.message, response.code ?? "STALE_LOAD_GENERATION");
          return;
        }
        workerLoadGenerationRef.current = response.loadGeneration;
      }
      if (response.type === "READY") {
        setAbi(response.abi);
        setEngineReady(true);
        setMessage(sharedLinkActiveRef.current
          ? "Shared example loaded in preview mode · run it explicitly; your saved workspace is untouched"
          : "Lua 5.5.1 runtime ready");
      } else if (response.type === "REPLAY_PROGRESS") {
        if (response.requestId !== seekId.current || pendingTimelineSeekRef.current !== response.requestedStep) return;
        setReplayProgress({
          requestedStep: response.requestedStep,
          currentStep: response.currentStep,
          checkpointStep: response.checkpointStep,
        });
        setMessage(`Replaying to step ${response.requestedStep} · at ${response.currentStep} · checkpoint ${response.checkpointStep} · ${Math.abs(response.requestedStep - response.currentStep)} steps remaining`);
      } else if (response.type === "REPLAY_CANCELLED") {
        if (response.requestId !== seekId.current) return;
        setReplayProgress(undefined);
        setRequestedTimelinePosition(undefined);
        pendingTimelineSeekRef.current = undefined;
        setMessage(`Replay cancelled at step ${response.currentStep}`);
      } else if (response.type === "STATE") {
        if (response.requestId !== undefined && response.requestId < 0 && response.requestId !== seekId.current) return;
        setCompileDiagnostic(undefined);
        setProgramLoadPending(false);
        const comparativePending = comparativePendingRef.current;
        if (comparativePending && response.snapshot.step === 0 && !response.transition) {
          comparativePendingRef.current = undefined;
          if (response.status !== 1) {
            const evidence: ComparativeEvidence = {
              actionId: comparativePending.action.actionId,
              status: "unavailable",
              reason: "This variant did not reach a runnable step-zero state.",
            };
            setComparativeEvidence((current) => ({ ...current, [comparativePending.action.variant.id]: evidence }));
          } else {
            comparativeCaptureRef.current = {
              actionId: comparativePending.action.actionId,
              variantId: comparativePending.action.variant.id,
              mode: comparativePending.mode,
              transitions: [],
            };
            if (comparativePending.mode === "run") setRunning(true);
            else workerRef.current?.postMessage({ type: "STEP", direction: 1 });
          }
        }
        if (response.status === 1 && response.snapshot.step === 0 && pendingSeekRef.current > 0) {
          const target = pendingSeekRef.current;
          pendingSeekRef.current = 0;
          workerRef.current?.postMessage({ type: "SEEK", step: target });
          return;
        }
        setSnapshot(response.snapshot);
        if (threadRef.current) worker.postMessage({ type: "INSPECT_THREAD", address: threadRef.current });
        const pendingChangeSeek = pendingChangeSeekRef.current;
        if (response.transition) {
          const nextTransition = response.transition;
          const comparativeCapture = comparativeCaptureRef.current;
          if (comparativeCapture) {
            if (!comparativeCapture.transitions.some((item) => item.transition.id === nextTransition.id))
              comparativeCapture.transitions.push({ actionId: comparativeCapture.actionId, transition: nextTransition });
            if (comparativeCapture.mode === "step") {
              const evidence: ComparativeEvidence = {
                actionId: comparativeCapture.actionId,
                status: "unavailable",
                reason: "A single step does not establish the completed program allocation outcome. Choose Run for this variant.",
              };
              setComparativeEvidence((current) => ({ ...current, [comparativeCapture.variantId]: evidence }));
              comparativeCaptureRef.current = undefined;
            } else if (response.status === 0 || response.breakpoint || response.status === 2) {
              const outcome = deriveComparativeOutcome(
                comparativeCapture.actionId,
                comparativeCapture.transitions,
                response.status === 0 && !response.breakpoint,
              );
              const evidence: ComparativeEvidence = outcome.status === "captured"
                ? {
                    actionId: comparativeCapture.actionId,
                    status: "captured",
                    outcomeId: outcome.outcomeId,
                    observed: `${outcome.allocationCount} allocation record${outcome.allocationCount === 1 ? "" : "s"} captured across the completed run.`,
                    detail: outcome.detailLabels.join("; "),
                    allocations: outcome.allocations,
                  }
                : {
                    actionId: comparativeCapture.actionId,
                    status: "unavailable",
                    reason: response.status === 2
                      ? "The variant ended with a runtime error before a complete comparison could be established."
                      : response.breakpoint
                        ? "Execution stopped at a breakpoint before the variant completed."
                        : outcome.reason === "truncated"
                          ? "One or more captured change lists were truncated."
                          : outcome.reason === "no-evidence"
                            ? "No runtime transitions were captured for this action."
                            : "The variant did not complete.",
                  };
              setComparativeEvidence((current) => ({ ...current, [comparativeCapture.variantId]: evidence }));
              comparativeCaptureRef.current = undefined;
            }
          }
          if (visualExperimentRequestedRef.current
              && visualExperimentRequestedRef.current === visualExperimentIdRef.current
              && visualExperimentEvidenceRef.current === undefined
              && visualExperimentBaselineRef.current !== undefined
              && nextTransition.toStep > visualExperimentBaselineRef.current) {
            const evidence: VisualExperimentEvidence = nextTransition.changes.length > 0 ? {
              status: "captured",
              outcomeId: "changed",
              observed: `${nextTransition.description} · ${nextTransition.changes.length} recorded state change${nextTransition.changes.length === 1 ? "" : "s"}.`,
              detail: nextTransition.changes.map((change) => change.label).join("; "),
            } : nextTransition.changesTruncated ? {
              status: "unavailable",
              reason: "The recorded change list is truncated, so absence of changes cannot be established.",
            } : {
              status: "captured",
              outcomeId: "unchanged",
              observed: `${nextTransition.description} · no state changes were recorded.`,
            };
            visualExperimentEvidenceRef.current = evidence;
            setVisualExperimentEvidence(evidence);
          }
          if (pendingChangeSeek) {
            pendingChangeSeekRef.current = undefined;
            const arrivedStep = response.snapshot.step;
            const arrivedChange = nextTransition.changes?.some((item) => item.id === pendingChangeSeek.changeId);
            const transitionMatches = !pendingChangeSeek.transitionId || nextTransition.id === pendingChangeSeek.transitionId;
            if (arrivedChange && transitionMatches && arrivedStep === pendingChangeSeek.step) {
              setSelectedTransitionId(nextTransition.id);
              setSelectedChangeId(pendingChangeSeek.changeId);
              const status = `Go to change arrived at step ${arrivedStep} · change resolved in ${nextTransition.id}.`;
              setChangeSeekStatus(status);
              setMessage(`${status} ${pendingChangeSeek.label}`);
            } else if (arrivedChange && arrivedStep === pendingChangeSeek.step) {
              setSelectedTransitionId(nextTransition.id);
              setSelectedChangeId(pendingChangeSeek.changeId);
              const status = `Go to change arrived at step ${arrivedStep}; change resolved in ${nextTransition.id}, but exact recorded transition ${pendingChangeSeek.transitionId ?? "metadata"} is unavailable.`;
              setChangeSeekStatus(status);
              setMessage(status);
            } else {
              setSelectedTransitionId(undefined);
              setSelectedChangeId(undefined);
              const status = `Go to change arrived at step ${arrivedStep}${arrivedStep !== pendingChangeSeek.step ? ` (requested ${pendingChangeSeek.step})` : ""}; exact change/transition unavailable in the arrived state.`;
              setChangeSeekStatus(status);
              setMessage(status);
            }
          } else {
            setChangeSeekStatus(undefined);
            if (followLatestChangeRef.current) setSelectedTransitionId(undefined);
            const latestChange = [...nextTransition.changes].reverse().find((change) => change.before || change.after);
            if (followLatestChangeRef.current)
              setSelectedChangeId((current) => latestChange?.id ?? current);
          }
          setTransition(nextTransition);
          setTransitions((current) => {
            const withoutSame = current.filter((entry) => entry.id !== nextTransition.id && entry.step < nextTransition.step);
            return [...withoutSame, nextTransition].slice(-300);
          });
        } else if (pendingChangeSeek) {
          pendingChangeSeekRef.current = undefined;
          const arrivedStep = response.snapshot.step;
          setSelectedTransitionId(undefined);
          setSelectedChangeId(undefined);
          const status = `Go to change arrived at step ${arrivedStep}${arrivedStep !== pendingChangeSeek.step ? ` (requested ${pendingChangeSeek.step})` : ""}; no arrived transition is available to resolve the change.`;
          setChangeSeekStatus(status);
          setMessage(status);
        } else {
          setChangeSeekStatus(undefined);
        }
        if (response.history) setHistoryRange(response.history);
        if (response.object !== undefined) setSelectedObject(response.object ?? undefined);
        if (followExecutionRef.current && response.snapshot.event.proto && !selectedInstructionRef.current)
          setSelectedProtoAddress(response.snapshot.event.proto);
        if (response.proto) {
          setBreakpointHits([]);
          timelineEventsRef.current.clear();
          timelineHookRef.current = 0;
          setProto(response.proto);
          protoRef.current = response.proto;
        }
        setAllocationLedger(response.blocks);
        setBlocks(response.blocks.filter((block) => block.freed === 0));
        setMemorySize(response.memorySize ?? memorySize);
        memoryStepRef.current = response.snapshot.step;
        memoryPagesRef.current.clear();
        memoryPendingPagesRef.current.clear();
        memoryPageRequestsRef.current.clear();
        setMemoryRevision((value) => value + 1);
        setMemoryPagesVersion((value) => value + 1);
        const timelineEvents = timelineEventsRef.current;
        if (response.gcResult !== undefined && response.gcReverse === undefined) {
          for (const hook of timelineEvents.keys()) if (hook > timelineHookRef.current) timelineEvents.delete(hook);
        }
        for (const event of response.timelineEvents ?? []) timelineEvents.set(event.runtimeHook, event);
        for (const { runtimeHook, step, name, file, line } of response.traces) {
          if (runtimeHook) timelineEvents.set(runtimeHook, { runtimeHook, step, name, file, line });
        }
        timelineHookRef.current = response.microPosition ?? 0;
        // Clamp the cursor in the same update as the trace ring. Scheduling a
        // second update from inside this updater re-rendered the whole App.
        setTraceWindow((current) => {
          const traces = mergeTraceWindow(current.traces, response.traces, response.traceEarliest ?? 0, response.traceReset);
          const traceCursor = response.microTarget !== undefined && response.microHit
            ? latestTraceHook(response.traceTotal ?? response.traces.length)
            : retainedTraceHook(current.traceCursor, traces);
          return { traces, traceCursor };
        });
        if (response.traceEarliest !== undefined) setTraceEarliest(response.traceEarliest);
        if (response.consoleReset) {
          setConsoleLines(response.consoleLines ?? []);
        } else if (response.consoleLines?.length) {
          setConsoleLines((current) => [...current, ...(response.consoleLines ?? [])].slice(-400));
        }
        setGc(response.gc);
        setGcListPage(response.gcList ?? undefined);
        setTableInspector(response.tableInspector);
        setStringInspector(response.stringInspector);
        if (response.symbolic !== undefined) {
          setSymbolicTrace(response.symbolic);
          if (response.status === 2) {
            setSelectedProtoAddress(response.symbolic.proto);
            setSelectedPc(response.symbolic.lastPc);
            setSymbolicReg(response.symbolic.reg);
            setSourceName("ldebug.c");
          }
        }
        microTargetRef.current = response.microTarget ?? response.microPosition ?? 0;
        setMicroTarget(microTargetRef.current);
        setStep(response.snapshot.step);
        const requested = response.requestId === seekId.current ? pendingTimelineSeekRef.current : undefined;
        if (requested !== undefined) {
          invalidateHistory();
          pendingTimelineSeekRef.current = undefined;
          setRequestedTimelinePosition(undefined);
          setReplayProgress(undefined);
        }
        setMaxStep((current) => Math.max(current, response.snapshot.step));
        if (response.bytes) setHexBytes(response.bytes);
        if (response.microTarget !== undefined) {
          setRunning(false);
          const trace = response.traces.at(-1);
          setMessage(response.microTarget === 0
            ? "Replayed to the VM instruction boundary"
            : response.microIncomplete
              ? "Micro replay stopped at the 100,000-instruction safety limit"
              : response.microHit && trace
              ? `C micro-step ${response.microTarget} · ${trace.file}:${trace.line} · ${trace.category}.${trace.name}`
              : "No later C trace hook in this execution");
        } else if (response.gcReverse) {
          setRunning(false);
          if (response.gcReverse === "reversed")
            setMessage("Reversed before the most recent explicit GC action · restored by replay from a compatible checkpoint");
          else if (response.gcReverse === "none")
            setMessage("No earlier explicit GC action in this run");
          else
            setMessage("GC history is unavailable; restart or replay from the baseline");
        } else if (response.gcResult !== undefined) {
          setTraceCursor(latestTraceHook(response.traceTotal ?? response.traces.length));
          setMessage(response.gcResult < 0
            ? "Garbage collector is stopped"
            : `GC single-step${response.gcResult === 1 ? " · cycle complete" : ""}`);
        } else if (response.status === 0) {
          setRunning(false);
          setMessage(response.snapshot.event.valid ? `Finished at PC ${response.snapshot.event.pc}` : "Chunk completed");
        } else if (response.status === 1) {
          if (response.breakpoint) {
            setRunning(false);
            const position = response.snapshot.step;
            const label = `Breakpoint · prototype ${response.snapshot.event.proto} PC ${response.snapshot.event.pc}`;
            setBreakpointHits((items) => [...items.filter((item) => item.position !== position),
              { kind: "breakpoint" as const, position, label }]);
            setMessage(`Breakpoint at PC ${response.snapshot.event.pc}`);
          } else {
            setMessage(response.snapshot.event.valid
              ? `PC ${response.snapshot.event.pc} · line ${response.snapshot.event.line} · instruction 0x${response.snapshot.event.word.toString(16).padStart(8, "0")}`
              : response.snapshot.step === 0 ? "Lua 5.5.1 runtime ready" : `VM step ${response.snapshot.step}`);
          }
        } else {
          setRunning(false);
          setMessage(response.status === 2
            ? `Lua runtime error · automatic symbolic trace at PC ${response.symbolic?.lastPc ?? "—"}, R${response.symbolic?.reg ?? "—"}`
            : `Lua runtime returned status ${response.status}`);
        }
        if (requested !== undefined) {
          const arrived = response.snapshot.step;
          const result = arrived === requested ? `Replay completed exactly at step ${arrived}`
            : `${response.status === 1 ? "Replay diverged" : "Execution terminated"} at step ${arrived} · requested ${requested}`;
          setMessage((previous) => `${result} · ${previous}`);
        }
      } else if (response.type === "STOP_RESULT") {
        const pending = pendingStopRef.current;
        if (!pending || pending.requestId !== response.requestId || pending.stop.id !== response.stopId) return;
        pendingStopRef.current = undefined;
        setLessonPending(false);
        const result = evaluateLessonEvidence(
          pending.stop,
          response.outcome,
          response.snapshot,
          response.proto,
          opcodeData as Opcode[],
          lessonContextRef.current,
          protoRef.current[0]?.address,
        );
        if (result.ok) {
          setStopEvidence((current) => ({ ...current, [pending.stop.id]: result.text }));
          setCompletedStops((current) => current.includes(pending.stop.id) ? current : [...current, pending.stop.id]);
          setLessonError(undefined);
          setMessage(result.text);
        } else {
          setLessonError(result.error ?? "Evidence did not verify this stop.");
        }
      } else if (response.type === "ERROR") {
        if (response.code === "STALE_LOAD_GENERATION") {
          settleRejectedWorkerQuery(response.requestId, response.message, response.code);
          return;
        }
        if (response.code === "QUERY_QUEUE_FULL") {
          const scheduled = settleRejectedWorkerQuery(response.requestId, response.message, response.code);
          setMessage(scheduled
            ? "Worker query queue is busy; retrying the inspection after the current operation."
            : response.retryable
              ? "Worker query queue is busy; the inspection was rejected and can be retried after the current operation."
              : "Worker query queue is busy; the inspection was rejected.");
          return;
        }
        settleRejectedWorkerQuery(response.requestId, response.message, response.code);
        setRunning(false);
        setMessage(`Lua error: ${response.message}`);
        setConsoleLines((current) => [...current, { seq: -1, step, stream: "error", text: response.message }].slice(-400));
      } else if (response.type === "MEMORY") {
        if (response.snapshotStep !== memoryStepRef.current) return;
        setMemorySize(response.memorySize);
        if (response.requestId !== undefined && response.requestId === focusMemoryRequestRef.current)
          setHexBytes(response.bytes);
        if (response.requestId !== undefined) {
          const pageStart = memoryPageRequestsRef.current.get(response.requestId);
          if (pageStart !== undefined) {
            memoryPageRequestsRef.current.delete(response.requestId);
            memoryPendingPagesRef.current.delete(pageStart);
            memoryPagesRef.current.set(pageStart, Uint8Array.from(response.bytes));
            while (memoryPagesRef.current.size > 64) {
              const oldest = memoryPagesRef.current.keys().next().value;
              if (oldest === undefined) break;
              memoryPagesRef.current.delete(oldest);
            }
            setMemoryPagesVersion((value) => value + 1);
          }
        }
      } else if (response.type === "INSPECT") {
        setTableInspector(response.tableInspector);
        setStringInspector(response.stringInspector);
      } else if (response.type === "GC_LIST") {
        setGcListPage(response.gcList ?? undefined);
      } else if (response.type === "SYMBOLIC") {
        setSymbolicTrace(response.symbolic);
      } else if (response.type === "INDEX") {
        setIndexResult(response.result);
      } else if (response.type === "THREADS") {
        setThreads(response.threads);
      } else if (response.type === "THREAD_SNAPSHOT") {
        if (threadRef.current !== response.address) return;
        if (response.snapshot) {
          setInspectedThread({ address: response.address, snapshot: response.snapshot });
          setStackTab("stack");
        } else if (response.error) {
          inspectThread();
          setMessage(`Thread inspection failed: ${response.error}`);
        }
      } else if (response.type === "COMPILE_ERROR") {
        setProgramLoadPending(false);
        setCompileDiagnostic(response.message);
        setRunning(false);
        const pending = comparativePendingRef.current;
        const capture = comparativeCaptureRef.current;
        const actionId = pending?.action.actionId ?? capture?.actionId;
        const variantId = pending?.action.variant.id ?? capture?.variantId;
        if (actionId && variantId) {
          setComparativeEvidence((current) => ({
            ...current,
            [variantId]: {
              actionId,
              status: "unavailable",
              reason: "This variant did not compile, so no runtime allocation outcome was captured.",
            },
          }));
          comparativePendingRef.current = undefined;
          comparativeCaptureRef.current = undefined;
        }
        setMessage(`Lua compile error · previous disassembly retained as stale — ${response.message}`);
      } else if (response.type === "OBJECT") {
        if (response.requestId !== undefined && response.requestId !== objectRequestRef.current) return;
        setSelectedObject(response.object ?? undefined);
        setObjectError(response.error);
        if (response.object) {
          const { objectId, address } = response.object;
          const entry = inspectionHistoryRef.current[inspectionHistoryIndexRef.current];
          if (entry?.objectTarget?.address === address && !entry.objectTarget.objectId)
            entry.objectTarget = { objectId, address };
          setObjectTarget((target) => target?.address === address && !target.objectId ? { objectId, address } : target);
        }
      } else if (response.type === "HISTORY") {
        const waiter = historyWaitersRef.current.get(response.requestId);
        if (!waiter) return;
        historyWaitersRef.current.delete(response.requestId);
        if (waiter.epoch !== historyEpochRef.current || response.loadGeneration !== waiter.loadGeneration) {
          waiter.resolve(null);
          return;
        }
        waiter.resolve(response.page);
      } else if (response.type === "WATCH_RESULT") {
        if (response.requestId !== watchRequestRef.current) return;
        setBusyWatchId(undefined);
        setWatchOutcome({
          outcome: response.outcome,
          reason: response.reason,
          change: response.change,
          step: response.snapshot.step,
          watchId: watchIdRef.current,
        });
        if (response.transition) {
          setTransition(response.transition);
          setTransitions((current) => [
            ...current.filter((entry) => entry.id !== response.transition!.id && entry.step < response.transition!.step),
            response.transition!,
          ].slice(-300));
        }
        if (response.snapshot) {
          setSnapshot(response.snapshot);
          setStep(response.snapshot.step);
          setMaxStep((current) => Math.max(current, response.snapshot.step));
        }
        setRunning(false);
        setMessage(response.outcome === "changed" && response.change
          ? `Watch changed at step ${response.snapshot.step} · ${response.change.label}`
          : response.outcome === "cancelled"
            ? "Watch stopped · cancellation requested"
            : response.outcome === "exhausted"
              ? "Watch ended at the step budget without a change"
              : response.outcome === "error"
                ? `Watch stopped on Lua error at step ${response.snapshot.step}`
                : `Watch finished at step ${response.snapshot.step} without a change`);
      } else if (response.type === "ENGINE_ERROR") {
        setEngineReady(false);
        setProgramLoadPending(false);
        setRunning(false);
        setMessage(`WASM engine unavailable: ${response.message}`);
      }
    };
    worker.postMessage({ type: "INIT" });
    return () => {
      worker.terminate();
      workerRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (!engineReady || !linkReady || sharedLinkPreview) return;
    if (immediateLoadedCodeRef.current === code) {
      immediateLoadedCodeRef.current = undefined;
      return;
    }
    immediateLoadedCodeRef.current = undefined;
    invalidateHistory();
    const timeout = window.setTimeout(() => {
      setStep(0);
      setMaxStep(0);
      microTargetRef.current = 0;
      setMicroTarget(0);
      setSnapshot(undefined);
      setTransition(undefined);
      setTransitions([]);
      setHistoryRange(undefined);
      setExplicitObjectInspection(false);
      setObjectTarget(undefined);
      setSelectedObject(undefined);
      setObjectError(undefined);
      setWatchOutcome(undefined);
      setWatches([]);
      setSelectedBlock(undefined);
      setMemoryTarget(undefined);
      setMemoryHistory([]);
      setHoveredField(undefined);
      setTableInspector(undefined);
      setStringInspector(undefined);
      setSymbolicTrace(undefined);
      setTraceWindow({ traces: [], traceCursor: 0 });
      setConsoleLines([]);
      setLastRead(-1);
      setTableArrayOffset(0);
      setTableNodeOffset(0);
      setStringChainOffset(0);
      setSymbolicReg(0);
      setSelectedPc(undefined);
      workerRef.current?.postMessage({ type: "LOAD", code });
    }, 150);
    return () => window.clearTimeout(timeout);
  }, [code, engineReady, linkReady, sharedLinkPreview, programReloadToken]);

  useEffect(() => {
    eventFilterHistoryTokenRef.current++;
    setEventFilterPager(emptyHistoryPager());
  }, [eventKindFilter, eventSubjectFilter, historyTicket]);

  useEffect(() => {
    if (!engineReady || compileDiagnostic || sharedLinkPreview || !snapshot || inspectorTab !== "changes") return;
    const epoch = historyEpochRef.current;
    const timeout = window.setTimeout(() => {
      void loadHistoryLatest("changes", undefined, undefined, epoch, changeHistoryTokenRef, setChangePager);
    }, 140);
    return () => window.clearTimeout(timeout);
  }, [engineReady, compileDiagnostic, sharedLinkPreview, inspectorTab, snapshot?.step, snapshot?.status, transition?.id, historyRange?.changes, historyTicket]);

  useEffect(() => {
    if (!engineReady || compileDiagnostic || sharedLinkPreview || !snapshot || inspectorTab !== "events") return;
    const epoch = historyEpochRef.current;
    const timeout = window.setTimeout(() => {
      void loadHistoryLatest("events", undefined, undefined, epoch, eventBaseHistoryTokenRef, setEventBasePager);
    }, 140);
    return () => window.clearTimeout(timeout);
  }, [engineReady, compileDiagnostic, sharedLinkPreview, inspectorTab, snapshot?.step, snapshot?.status, transition?.id, historyRange?.events, historyTicket]);

  useEffect(() => {
    if (!engineReady || compileDiagnostic || sharedLinkPreview || !snapshot || inspectorTab !== "events" || !hasEventFilters) return;
    const epoch = historyEpochRef.current;
    const kind = eventKindFilter;
    const subject = eventSubjectFilter;
    const timeout = window.setTimeout(() => {
      void loadHistoryLatest("events", kind, subject, epoch, eventFilterHistoryTokenRef, setEventFilterPager);
    }, 140);
    return () => window.clearTimeout(timeout);
  }, [engineReady, compileDiagnostic, sharedLinkPreview, inspectorTab, hasEventFilters, eventKindFilter, eventSubjectFilter, snapshot?.step, snapshot?.status, transition?.id, historyRange?.events, historyTicket]);

  useEffect(() => {
    if (!running) return;
    if (!engineReady || compileDiagnostic || sharedLinkPreview) {
      setRunning(false);
      return;
    }
    const timer = window.setInterval(() => workerRef.current?.postMessage({ type: "RUN_CHUNK", count: 100, breakpoints: [...enabledPoints, ...breakpointTargets] }), 1000 / speed);
    return () => window.clearInterval(timer);
  }, [running, speed, engineReady, compileDiagnostic, sharedLinkPreview, enabledPoints, breakpointTargets]);

  useEffect(() => {
    if (!objectTarget || !engineReady || compileDiagnostic || sharedLinkPreview) return;
    const requestId = ++workerRequestIdRef.current;
    objectRequestRef.current = requestId;
    setObjectError(undefined);
    workerRef.current?.postMessage({
      type: "INSPECT_OBJECT",
      requestId,
      loadGeneration: workerLoadGenerationRef.current,
      ...(objectTarget.objectId ? { objectId: objectTarget.objectId } : { address: objectTarget.address }),
    });
  }, [objectTarget?.address, objectTarget?.objectId, snapshot?.step, snapshot?.status, transition?.id, memoryRevision, engineReady]);

  useEffect(() => {
    if (memoryTarget) {
      const requestId = ++workerRequestIdRef.current;
      memoryRequestIdRef.current = requestId;
      focusMemoryRequestRef.current = requestId;
      workerRef.current?.postMessage({
        type: "READ_MEMORY",
        address: memoryTarget.address,
        length: Math.min(1024, Math.max(256, memoryTarget.size)),
        requestId,
        loadGeneration: workerLoadGenerationRef.current,
      });
    }
  }, [memoryTarget?.address, memoryTarget?.size, memoryRevision]);

  const getMemoryPage = useCallback((pageStart: number) => memoryPagesRef.current.get(pageStart), []);
  const requestMemoryPage = useCallback((pageStart: number) => {
    if (memoryPendingPagesRef.current.has(pageStart)) return;
    memoryPendingPagesRef.current.add(pageStart);
    const requestId = ++workerRequestIdRef.current;
    memoryRequestIdRef.current = requestId;
    memoryPageRequestsRef.current.set(requestId, pageStart);
    workerRef.current?.postMessage({
      type: "READ_MEMORY",
      address: pageStart,
      length: HEX_PAGE_SIZE,
      requestId,
      loadGeneration: workerLoadGenerationRef.current,
    });
  }, []);

  useEffect(() => {
    if (engineReady && workspaceMode === "machine" && snapshot && !running) {
      workerRef.current?.postMessage({ type: "GET_THREADS" });
    }
  }, [engineReady, snapshot?.step, workspaceMode, running]);
  useEffect(() => {
    if (workspaceMode !== "machine") return;
    document.querySelectorAll<HTMLElement>(".machine-v2-operation,.machine-v2-object-pane").forEach((pane) => { pane.tabIndex = 0; });
    const paneOf = (target: EventTarget | null) => (target as Element | null)?.closest?.<HTMLElement>(".machine-v2-operation,.machine-v2-object-pane");
    const open = (pane: HTMLElement, trigger: HTMLElement, x: number, y: number) => setMachineMenu({
      area: pane.classList.contains("machine-v2-operation") ? "operation" : "object", x, y, trigger,
    });
    const onContext = (event: MouseEvent) => {
      const pane = paneOf(event.target);
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable=true], dialog, [role=dialog]") || !window.getSelection()?.isCollapsed) return;
      if (!pane && !target.closest(".machine-v2-machine")) return;
      event.preventDefault();
      if (pane) open(pane, target.closest<HTMLElement>("button,[tabindex]") ?? pane, event.clientX, event.clientY);
      else setMachineMenu({ area: "workspace", x: event.clientX, y: event.clientY, trigger: target.closest<HTMLElement>("button,[tabindex]") });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      if (document.querySelector("dialog[open],[role=dialog],[role=menu]")) return;
      const target = document.activeElement instanceof HTMLElement ? document.activeElement : event.target as HTMLElement | null;
      if (target?.closest("input,textarea,[contenteditable=true]")) return;
      const pane = paneOf(target);
      if (pane) {
        event.preventDefault();
        const rect = (target ?? pane).getBoundingClientRect();
        open(pane, target ?? pane, rect.left + 8, rect.top + 8);
        return;
      }
      const workspace = target?.closest<HTMLElement>(".machine-v2-machine");
      if (!workspace) return;
      event.preventDefault();
      const rect = target?.getBoundingClientRect() ?? workspace.getBoundingClientRect();
      setMachineMenu({
        area: "workspace",
        x: rect.left + 8,
        y: rect.bottom + 4,
        trigger: target,
      });
    };
    document.addEventListener("contextmenu", onContext);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("contextmenu", onContext);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [workspaceMode]);

  useEffect(() => {
    setTableArrayOffset(0);
    setTableNodeOffset(0);
    setStringChainOffset(0);
    setHoveredField(undefined);
  }, [memoryTarget?.address, memoryTarget?.label]);

  useEffect(() => {
    if (memoryTarget?.label === "table" || memoryTarget?.label === "string") {
      workerRef.current?.postMessage({
        type: "INSPECT",
        address: memoryTarget.address,
        kind: memoryTarget.label,
        arrayOffset: tableArrayOffset,
        nodeOffset: tableNodeOffset,
        chainOffset: stringChainOffset,
        pageSize: 24,
      });
    } else {
      setTableInspector(undefined);
      setStringInspector(undefined);
      workerRef.current?.postMessage({ type: "INSPECT", kind: "none" });
    }
  }, [memoryTarget?.address, memoryTarget?.label, tableArrayOffset, tableNodeOffset, stringChainOffset]);

  const selectHeapObject = (address: number, kind: "table" | "string") => {
    const block = blocks.find((item) => item.address === address);
    if (block) setSelectedBlock(block);
    const fallbackSize = abi?.structs[kind === "table" ? "Table" : "TString"]?.size ?? 32;
    navigateMemory({ address, label: kind, size: block?.size ?? fallbackSize });
    setRamView("struct");
  };

  const decodedRows = useMemo(() => {
    if (!activeProto) return [];
    return activeProto.instructions.map((instruction) => {
      const decoded = decodeInstruction(instruction.word, opcodeDescriptors);
      return {
        ...instruction,
        decoded,
        branchTarget: getBranchTarget(decoded, instruction.pc),
        annotation: instructionAnnotation(decoded, activeProto, instruction.pc),
      };
    });
  }, [activeProto, opcodeDescriptors]);
  const selectedInstruction = activeProto?.instructions.find((instruction) => instruction.pc === activePc);
  const selectedDecoded = selectedInstruction ? decodeInstruction(selectedInstruction.word, opcodeDescriptors) : undefined;
  const selectedRegisterAccess = selectedDecoded ? registerAccess(selectedDecoded) : { reads: [], writes: [] };
  const instructionExplanation = selectedDecoded ? describeInstruction(selectedDecoded) : undefined;
  const selectedOpcodeLine = selectedDecoded
    ? (opcodeLocations as Record<string, number>)[selectedDecoded.name]
    : undefined;
  const referenceLessonActive = chapterIndex >= 0 && lessonStops.length > 0;
  const activeLessonStop = referenceLessonActive
    ? lessonStops[Math.min(lessonStopIndex, lessonStops.length - 1)]
    : undefined;
  const sourceAnnotations: SourceAnnotation[] = useMemo(() => referenceLessonActive
    ? lessonStops.map((stop) => ({
      id: stop.id,
      file: stop.file,
      line: stop.line,
      title: stop.title,
      question: stop.question,
      body: stop.body,
      kind: "lesson" as const,
    }))
    : [], [referenceLessonActive, lessonStops]);
  const chapterCheck = chapterIndex >= 0 ? chapterChecks[chapterIndex] : undefined;
  const checkResponse = checkResponses[String(chapterIndex)] ?? { answer: "", citations: "", completed: false };
  const updateCheckResponse = (next: CheckResponse) => {
    if (chapterIndex < 0) return;
    setCheckResponses((current) => ({ ...current, [String(chapterIndex)]: next }));
  };
  const addNote = (text: string, file: string, line: number) => {
    const timestamp = new Date().toISOString();
    setNotes((current) => [...current, {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      chapterIndex,
      file,
      line,
      text,
      createdAt: timestamp,
      updatedAt: timestamp,
      sourceRevision: "Lua 5.5.1",
      excerpt: sources[file]?.split("\n")[line - 1],
    }]);
  };
  const editNote = (id: string, text: string) => setNotes((current) => current.map((note) =>
    note.id === id ? { ...note, text, updatedAt: new Date().toISOString() } : note));
  const deleteNote = (id: string) => setNotes((current) => current.filter((note) => note.id !== id));
  const openNote = (note: ReadingNote) => {
    if (note.chapterIndex >= 0) setChapterIndex(note.chapterIndex);
    setWorkspaceMode("guided");
    navigateToSource(note.file, note.line);
  };
  const addBookmark = (file: string, line: number) => {
    setBookmarks((current) => {
      if (current.some((bookmark) => bookmark.file === file && bookmark.line === line)) return current;
      return [...current, {
        id: `bookmark-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        chapterIndex,
        file,
        line,
        label: `${file}:${line}`,
        sourceRevision: "Lua 5.5.1",
        excerpt: sources[file]?.split("\n")[line - 1],
      }];
    });
  };
  const deleteBookmark = (id: string) => setBookmarks((current) => current.filter((bookmark) => bookmark.id !== id));
  const openBookmark = (bookmark: Bookmark) => {
    if (bookmark.chapterIndex >= 0) setChapterIndex(bookmark.chapterIndex);
    setWorkspaceMode("guided");
    navigateToSource(bookmark.file, bookmark.line);
  };
  const repairNoteAnchor = (id: string, file: string, line: number, excerpt: string) => {
    setNotes((current) => current.map((note) => note.id === id
      ? { ...note, file, line, excerpt, sourceRevision: "Lua 5.5.1", updatedAt: new Date().toISOString() }
      : note));
    setWorkspaceNotice(`Note re-anchored to ${file}:${line}`);
  };
  const repairBookmarkAnchor = (id: string, file: string, line: number, excerpt: string) => {
    setBookmarks((current) => current.map((bookmark) => bookmark.id === id
      ? { ...bookmark, file, line, label: `${file}:${line}`, excerpt, sourceRevision: "Lua 5.5.1" }
      : bookmark));
    setWorkspaceNotice(`Bookmark re-anchored to ${file}:${line}`);
  };
  const completion = snapshot && (snapshot.status === 0 || snapshot.status === 2)
    ? snapshot.status === 2
      ? {
          kind: "error" as const,
          text: String([...snapshot.stack].reverse().find((slot) =>
            typeof slot.value === "string" && /attempt to|error|expected|nil|number|table/i.test(slot.value))?.value ?? "Lua runtime error"),
        }
      : {
          kind: "return" as const,
          text: (() => {
            const result = snapshot.result;
            if (!result || result.count < 0 || result.startSlot < 0) return "(result interval unavailable)";
            const values = snapshot.stack
              .filter((slot) => slot.slot >= result.startSlot && slot.slot < result.startSlot + result.count)
              .map((slot) => `${String(slot.value)} [${slot.tag}]`);
            return values.length ? `${result.count} returned: ${values.join(", ")}` : `${result.count} returned`;
          })(),
        }
    : undefined;
  const consoleVisible = (consoleOpen && (!phoneViewport || narrowWorkspaceTab === "editor")) || (historyOpen && inspectorTab === "console");
  const unread = consoleVisible ? 0 : consoleLines.filter((line) => line.seq > lastRead).length;
  useEffect(() => {
    if (consoleVisible) setLastRead(consoleLines.at(-1)?.seq ?? -1);
  }, [consoleVisible, consoleLines]);
  const currentOpcodeName = selectedDecoded?.name;
  const activeTraceIndex = Math.max(0, traces.findIndex((trace) => trace.hook === traceCursor));
  const activeTrace = traces[activeTraceIndex];
  const concepts = useMemo(
    () => buildInstructionConcepts({
      decoded: selectedDecoded,
      explanation: instructionExplanation,
      opcodeLine: selectedOpcodeLine,
      symbols: cSymbols,
      activeTrace,
    }),
    [selectedDecoded, instructionExplanation, selectedOpcodeLine, cSymbols, activeTrace],
  );
  const activeConcept = Math.min(conceptIndex, Math.max(0, concepts.length - 1));
  useEffect(() => {
    setConceptIndex(0);
  }, [activePc, activeProto?.address]);
  useEffect(() => {
    if (conceptIndex >= concepts.length && concepts.length) setConceptIndex(0);
  }, [concepts.length, conceptIndex]);
  const selectConcept = (index: number) => {
    const concept = concepts[index];
    if (!concept) return;
    setConceptIndex(index);
    navigateToSource(concept.file, concept.line);
  };
  const viewSnapshot = inspectedThread?.snapshot ?? snapshot;
  const stackDisplayEnd = viewSnapshot ? (viewSnapshot.stackDisplayEnd ?? viewSnapshot.stack.length) : 0;
  const stackCapacity = viewSnapshot ? (viewSnapshot.stackCapacity ?? viewSnapshot.stack.length) : 0;
  const stackIncluded = viewSnapshot ? (viewSnapshot.stackIncluded ?? viewSnapshot.stack.length) : 0;
  const stackVisibleSlots = viewSnapshot
    ? viewSnapshot.stack.filter((slot) => showReservedStack || slot.slot < stackDisplayEnd)
    : [];
  const stackReservedCount = viewSnapshot
    ? Math.max(0, Math.min(stackIncluded, stackCapacity) - Math.min(stackDisplayEnd, stackIncluded))
    : 0;
  const gcObjectByAddress = useMemo(() => {
    const result = new Map<number, LuaGcObject>();
    if (gc) Object.values(gc.lists).forEach((list) => list.objects.forEach((object) => result.set(object.address, object)));
    return result;
  }, [gc]);
  const diffBytesByAddress = useMemo(() => {
    const result = new Map<number, { old: number; new: number; sinceHook: number }>();
    for (const diff of activeTrace?.diffs ?? []) {
      for (let index = 0; index < diff.length; index++) {
        result.set(diff.address + index, {
          old: Number.parseInt(diff.oldHex.slice(index * 2, index * 2 + 2), 16),
          new: Number.parseInt(diff.newHex.slice(index * 2, index * 2 + 2), 16),
          sinceHook: diff.sinceHook,
        });
      }
    }
    return result;
  }, [activeTrace]);
  const recentTraceEvents = useMemo(() => {
    if (workspaceMode === "machine" || !traces.length) return [];
    const indices = new Set([activeTraceIndex]);
    let diffs = 0;
    for (let index = traces.length - 1; index >= 0 && (index >= traces.length - 8 || diffs < 4); index--) {
      if (index >= traces.length - 8) indices.add(index);
      if (diffs < 4 && traces[index].diffs?.length) {
        indices.add(index);
        diffs++;
      }
    }
    return [...indices].sort((a, b) => a - b).map((index) => ({ trace: traces[index], index }));
  }, [workspaceMode, traces, activeTraceIndex]);
  const expdescTraces = useMemo(() => workspaceMode === "machine" ? [] : traces
    .map((trace, index) => ({ trace, index }))
    .filter(({ trace }) => trace.expdesc !== undefined), [workspaceMode, traces]);
  const compilerTokens = useMemo(() => workspaceMode === "machine" ? [] : traces.filter((trace) =>
    trace.category === "compiler" && trace.name === "token"), [workspaceMode, traces]);
  const opcodeSourceLine = currentOpcodeName && sourceName === "lvm.c"
    ? (opcodeLocations as Record<string, number>)[currentOpcodeName] ?? -1
    : -1;
  const sourceLine = workspaceMode === "guided" && opcodeSourceLine > 0
    ? opcodeSourceLine
    : activeTrace?.file === sourceName
      ? activeTrace.line
      : opcodeSourceLine;
  const onSourceFileChange = (name: string) => setSourceName(name);
  const liveProto = snapshot?.event.valid ? protoByAddress.get(snapshot.event.proto) : activeProto;
  const liveInstruction = snapshot?.event.valid ? liveProto?.instructions.find((instruction) => instruction.pc === snapshot.event.pc) : undefined;
  const liveDecoded = liveInstruction ? decodeInstruction(liveInstruction.word, opcodeDescriptors) : undefined;
  const liveCursor = snapshot?.event.valid ? {
    proto: snapshot.event.proto,
    pc: snapshot.event.pc,
    line: snapshot.event.line,
    opcode: liveDecoded?.name,
    word: snapshot.event.word,
    label: `${liveDecoded?.name ?? "instruction"} · PC ${snapshot.event.pc}${snapshot.event.line ? ` · line ${snapshot.event.line}` : ""}`,
    description: liveDecoded ? describeInstruction(liveDecoded)?.expression : undefined,
  } : null;
  const selectedHistoricalTransition = selectedTransitionId && selectedTransitionId !== transition?.id
    ? transitions.find((entry) => entry.id === selectedTransitionId)
    : undefined;
  const displayedTransition = selectedHistoricalTransition ?? transition;
  const executionThread = threads.find((thread) => thread.isActive);
  const executionFrame = snapshot?.callInfos.find((frame) => frame.current && frame.isLua);
  const liveRegisterEvidence = !selectedHistoricalTransition && !inspectedThread
    && transition?.kind === "instruction" && transition.toStep === snapshot?.step
    && transition.toStep - transition.fromStep === 1
    && transition.thread !== null && transition.thread === executionThread?.address
    && transition.frameAddress !== null && transition.frameAddress === executionFrame?.address
    ? transition : undefined;
  const liveSummaryChange = transition
    ? [...transition.changes].reverse().find((change) => change.before || change.after)
    : undefined;
  const tabIndicators = useMemo<Partial<Record<WorkspaceAreaKey, TabIndicator>>>(() => {
    const kinds = new Set(transition?.changes.map((change) => change.kind));
    const indicators: Partial<Record<WorkspaceAreaKey, TabIndicator>> = {};
    if (compileDiagnostic) indicators.editor = { tone: "error", label: "compile error" };
    if (kinds.has("register") || kinds.has("frame") || kinds.has("binding") || kinds.has("return") || kinds.has("upvalue"))
      indicators.calls = { tone: "change", label: "register or frame changed" };
    if (snapshot?.status === 2 || transition?.operation === "errored")
      indicators.operation = { tone: "error", label: "runtime error" };
    if (kinds.has("object") || kinds.has("allocation") || kinds.has("free") || kinds.has("gc"))
      indicators.objects = { tone: "change", label: "object changed" };
    return indicators;
  }, [compileDiagnostic, snapshot?.status, transition]);
  const displayedDecoded = displayedTransition?.word !== null && displayedTransition?.word !== undefined
    ? decodeInstruction(displayedTransition.word, opcodeDescriptors)
    : liveDecoded;
  const localChangeEntries = useMemo<LuaHistoryEntry[]>(() => transitions.flatMap((entry) =>
    entry.changes.map((change) => ({ step: entry.step, transitionId: entry.id, change }))), [transitions]);
  const mergedChangeEntries = useMemo(() => {
    const workerEntries = changePager.entries;
    const workerIds = new Set(workerEntries.map((entry) => entry.change?.id).filter(Boolean));
    const maxWorkerStep = workerEntries.length
      ? Math.max(...workerEntries.map((entry) => entry.step ?? 0))
      : -Infinity;
    const localSource = changePager.loaded ? localChangeEntries : localChangeEntries.slice(-HISTORY_PAGE);
    const liveLocal = localSource.filter((entry) =>
      entry.change && !workerIds.has(entry.change.id) && (entry.step ?? 0) > maxWorkerStep);
    return [...workerEntries, ...liveLocal].sort((left, right) => (left.step ?? 0) - (right.step ?? 0));
  }, [changePager.entries, changePager.loaded, localChangeEntries]);
  const allChanges = useMemo(() => mergedChangeEntries
    .map((entry) => entry.change)
    .filter((change): change is LuaChange => Boolean(change)), [mergedChangeEntries]);
  const changeGroups = useMemo(() => {
    const localById = new Map(transitions.map((entry) => [entry.id, entry]));
    return groupChangesByTransition(mergedChangeEntries)
      .sort((left, right) => (left.step ?? 0) - (right.step ?? 0))
      .map((group, index) => {
        const local = group.transitionId ? localById.get(group.transitionId) : undefined;
        if (local) return { ...group, ...groupChangesForTransition(local), order: index + 1 };
        return {
          ...group,
          transitionKind: undefined,
          order: index + 1,
          title: group.step !== null && group.step !== undefined ? `Step ${group.step}` : group.title,
        };
      });
  }, [mergedChangeEntries, transitions]);

  const eventBaselineEntries = useMemo(() => {
    const workerEntries = eventBasePager.entries;
    const workerKeys = new Set(workerEntries.map((entry) => eventRowKey(entry)));
    const maxWorkerStep = workerEntries.length
      ? Math.max(...workerEntries.map((entry) => entry.step ?? 0))
      : -Infinity;
    const localSource = eventBasePager.loaded ? traces : traces.slice(-HISTORY_PAGE);
    const liveLocal = localSource.filter((trace) => trace.step > maxWorkerStep)
      .map((trace) => ({ step: trace.step, trace }))
      .filter((entry) => !workerKeys.has(eventRowKey(entry)));
    return [...workerEntries, ...liveLocal].sort((left, right) =>
      (left.trace?.step ?? 0) - (right.trace?.step ?? 0) || (left.trace?.hook ?? 0) - (right.trace?.hook ?? 0));
  }, [eventBasePager.entries, eventBasePager.loaded, traces]);
  const eventEntries = useMemo(() => {
    if (!hasEventFilters) return eventBaselineEntries;
    const baselineKeys = new Set(eventBaselineEntries.map((entry) => eventRowKey(entry)));
    const extra = eventFilterPager.entries.filter((entry) => !baselineKeys.has(eventRowKey(entry)));
    return [...eventBaselineEntries, ...extra].sort((left, right) =>
      (left.trace?.step ?? 0) - (right.trace?.step ?? 0) || (left.trace?.hook ?? 0) - (right.trace?.hook ?? 0));
  }, [hasEventFilters, eventBaselineEntries, eventFilterPager.entries]);

  const changeAvailability: DataAvailability = changePager.loaded
    ? applyHistoryUnavailable({
        earliestStep: changePager.earliestStep ?? historyRange?.earliestStep,
        latestStep: changePager.latestStep ?? historyRange?.latestStep,
        total: changePager.total,
      }, changePager.unavailable)
    : {
        earliestStep: historyRange?.earliestStep ?? transitions[0]?.fromStep,
        latestStep: historyRange?.latestStep ?? transitions.at(-1)?.toStep,
        total: historyRange?.changes ?? localChangeEntries.length,
        ...(transitions.length >= 300
          ? { partial: true, gap: "older changes are outside the retained local window." }
          : {}),
      };
  const eventAvailabilityPage = hasEventFilters && eventFilterPager.loaded ? eventFilterPager : eventBasePager;
  const eventAvailability: DataAvailability = eventAvailabilityPage.loaded
    ? applyHistoryUnavailable({
        earliestStep: eventAvailabilityPage.earliestStep ?? traces[0]?.step,
        latestStep: eventAvailabilityPage.latestStep ?? traces.at(-1)?.step,
        total: eventBasePager.loaded ? eventBasePager.total : eventAvailabilityPage.total,
        ...(hasEventFilters && eventFilterPager.loaded ? { detail: `Filtered events: ${eventFilterPager.total}.` } : {}),
      }, eventAvailabilityPage.unavailable)
    : {
        earliestStep: traces[0]?.step,
        latestStep: traces.at(-1)?.step,
        total: traces.length,
        ...(traceEarliest ? { partial: true } : {}),
      };
  const loadOlderChanges = () => {
    const epoch = historyEpochRef.current;
    void loadHistoryOlder("changes", undefined, undefined, epoch, changeHistoryTokenRef, changePager, setChangePager);
  };
  const loadOlderEvents = () => {
    const epoch = historyEpochRef.current;
    if (hasEventFilters) {
      void loadHistoryOlder("events", eventKindFilter, eventSubjectFilter, epoch, eventFilterHistoryTokenRef, eventFilterPager, setEventFilterPager);
    } else {
      void loadHistoryOlder("events", undefined, undefined, epoch, eventBaseHistoryTokenRef, eventBasePager, setEventBasePager);
    }
  };
  const allProtoNames = useMemo(() => Object.fromEntries(allProtos.map((item) => [String(item.address), item.name || "main chunk"])), [allProtos]);
  const watchEntries: WatchEntry[] = watches.map((watch) => {
    const id = watchKey(watch);
    const matches = watchMatches(watch, allChanges);
    const lastChange = watchOutcome?.change && watchOutcome.watchId === id && watchMatches(watch, [watchOutcome.change]).length
      ? watchOutcome.change
      : matches.at(-1)?.change;
    const outcome = watchOutcome && watchOutcome.watchId === id
      ? { outcome: watchOutcome.outcome, reason: watchOutcome.reason, change: watchOutcome.change, step: watchOutcome.step }
      : undefined;
    return resolveWatchEntryStatus({ id, watch, matches, lastChange }, {
      snapshot, proto: liveProto, protos: allProtos, blocks, inspection: selectedObject, outcome,
    });
  });
  const timelineTracks = useMemo(() => {
    const executionItems: ExecutionTimelineItem[] = transitions.map((item) => ({
      kind: "transition",
      position: item.step,
      transition: item,
    }));
    const eventItems = (): ExecutionTimelineItem[] => Array.from(timelineEventsRef.current.values(), (event) => ({
      kind: "event", position: event.step, event,
    }));
    const watchItems: ExecutionTimelineItem[] = [];
    for (const watch of watches) {
      for (const entry of mergedChangeEntries) {
        if (!entry.change || !watchMatches(watch, [entry.change]).length) continue;
        watchItems.push({
          kind: "watch-match",
          position: entry.step ?? 0,
          change: entry.change,
          watchLabel: watch.label || watch.local || watch.kind,
        });
      }
    }
    return [
      { id: "execution", label: "Execution", items: executionItems },
      { id: "events", label: "Events", items: eventItems },
      { id: "watches", label: "Watches", items: watchItems },
      { id: "breakpoints", label: "Breakpoints", items: breakpointHits },
    ];
  }, [transitions, traces, watches, mergedChangeEntries, breakpointHits]);
  const timelineEnd = Math.max(maxStep, step);
  const timelineStart = 0;
  const timelineEarliest = historyRange?.earliestStep ?? transitions[0]?.fromStep ?? 0;
  const timelineLatest = historyRange?.latestStep ?? transitions.at(-1)?.toStep ?? step;
  useEffect(() => {
    if (workspaceMode !== "machine" || !snapshot || machineWatches.length === 0) return;
    const context = { snapshot, proto: liveProto, protos: allProtos, inspection: selectedObject, selectedObject: objectTarget, blocks };
    for (const intent of machineWatches) {
      if (localWatchIntentsRef.current.has(intent.id)) continue;
      const resolved = resolveMachineWatch(intent, context);
      if (!resolved.ok) continue;
      const id = watchKey(resolved.watch);
      if (watchIntentRef.current.get(id) === intent.id) continue;
      watchIntentRef.current.set(id, intent.id);
      setWatches((current) => current.some((entry) => watchKey(entry) === id) ? current : [...current, resolved.watch]);
    }
  }, [workspaceMode, snapshot?.step, snapshot?.status, selectedObject?.objectId, machineWatches]);
  const selectObjectTarget = (target: { objectId?: string; address?: number }) => {
    setObjectError(undefined);
    const allocation = target.address === undefined ? undefined : blocks.find((block) => block.address === target.address);
    const objectId = target.objectId ?? (allocation && allocationIdentity(allocation));
    const nextTarget = objectId
      ? { objectId }
      : target.address !== undefined ? { address: target.address } : undefined;
    setExplicitObjectInspection(!!nextTarget);
    if (nextTarget?.objectId === objectTarget?.objectId && nextTarget?.address === objectTarget?.address) return;
    setSelectedObject(undefined);
    setObjectTarget(nextTarget);
  };
  const inspectAddress = (address: number) => {
    const block = blocks.find((item) => address >= item.address && address < item.address + item.size);
    if (block) {
      const [kind] = allocationKind(block.tag, block.size, abi);
      setSelectedBlock(block);
      navigateMemory({ address: block.address, label: kind, size: block.size });
      if (address === block.address && ["table", "string", "proto", "function", "upvalue", "thread", "userdata"].includes(kind))
        selectObjectTarget({ address });
    } else {
      navigateMemory({ address, label: "memory address", size: 16 });
    }
    setHexSelectedAddress(address);
    if (workspaceMode === "machine") {
      setHistoryOpen(true);
      setInspectorTab("raw");
      requestAnimationFrame(() => document.querySelector<HTMLElement>(".machine-v2-raw-memory .hex-virtual-scroll")?.focus({ preventScroll: true }));
    }
  };
  const inspectSlot = (slotNumber: number) => {
    const slot = snapshot?.stack.find((entry) => entry.slot === slotNumber);
    if (!slot) return;
    const pointer = typeof slot.value === "string" && slot.value.startsWith("@0x")
      ? Number.parseInt(slot.value.slice(3), 16)
      : undefined;
    const owner = snapshot?.callInfos.find((entry) => (frame ? entry.address === frame.address : entry.current) && slotNumber >= entry.baseSlot && slotNumber < entry.topSlot);
    if (owner) { setFrame(owner); setSelectedRegister(slotNumber - owner.baseSlot); }
    if (pointer !== undefined) {
      const block = blocks.find((item) => item.address === pointer);
      if (block) setSelectedBlock(block);
      selectObjectTarget({ address: pointer });
    }
  };
  const addWatch = (watch: LuaWatch) => {
    const id = watchKey(watch);
    setWatches((current) => current.some((entry) => watchKey(entry) === id) ? current : [...current, watch]);
    const persisted = persistWatchIntent(watch, {
      snapshot, proto: liveProto, protos: allProtos, inspection: selectedObject,
      selectedObject: objectTarget, blocks, label: watch.label,
    });
    if (persisted.ok) {
      setMessage(`Pinned watch · ${watch.label || watch.local || watch.kind}`);
      localWatchIntentsRef.current.add(persisted.watch.id);
      watchIntentRef.current.set(id, persisted.watch.id);
      setMachineWatches((current) => current.some((entry) => entry.id === persisted.watch.id)
        ? current
        : [...current, persisted.watch]);
    } else {
      setMessage(`Watch active for this run only · ${persisted.message}`);
    }
    setInspectorTab("watches");
    setHistoryOpen(true);
  };
  const pinWatchTarget = (request: PinWatchRequest) => {
    const targetContext = {
      snapshot,
      proto: liveProto,
      protos: allProtos,
      inspection: selectedObject,
      selectedObject: request.kind === "field"
        ? { objectId: request.objectId, address: request.objectAddress }
        : objectTarget,
      blocks,
    };
    const result = request.kind === "register"
      ? deriveWatchTarget(targetContext, {
        kind: "register",
        register: request.register,
        frameAddress: request.frameAddress,
        activation: request.activation,
      })
      : request.kind === "local"
        ? deriveWatchTarget(targetContext, {
          kind: "local",
          local: request.local,
          frameAddress: request.frameAddress,
          activation: request.activation,
        })
        : deriveWatchTarget(targetContext, { kind: "field", key: request.key });
    if (!result.ok) {
      setMessage(`Could not pin watch · ${result.message}`);
      return;
    }
    addWatch(result.watch);
    setMessage(`Pinned ${result.watch.label || result.watch.local || (result.watch.kind === "field" ? String(result.watch.key ?? "object") : result.watch.kind)} to Watches`);
  };
  const runWatch = (watch: LuaWatch, id: string) => {
    if (!engineReady || compileDiagnostic || sharedLinkPreview) return;
    const requestId = ++workerRequestIdRef.current;
    watchRequestRef.current = requestId;
    watchIdRef.current = id;
    setBusyWatchId(id);
    setWatchOutcome(undefined);
    setMessage(`Running until ${watch.label || watch.local || watch.kind} changes…`);
    workerRef.current?.postMessage({
      type: "RUN_UNTIL_CHANGED",
      requestId,
      loadGeneration: workerLoadGenerationRef.current,
      watch,
      breakpoints: [...enabledPoints, ...breakpointTargets],
      maxSteps: 20_000,
    });
  };
  const cancelWatch = (_watch: LuaWatch, _id: string) => {
    workerRef.current?.postMessage({ type: "CANCEL_STOP", requestId: watchRequestRef.current });
  };
  const returnToExecution = () => {
    setSelectedTransitionId(undefined);
    setSelectedChangeId(undefined);
    setSelectedPc(undefined);
    setSelectedProtoAddress(snapshot?.event.proto);
    setSelectedRegister(undefined);
    setChangeSeekStatus(undefined);
  };
  const closeMachineMenu = (restore: boolean) => {
    if (restore) machineMenu?.trigger?.focus();
    setMachineMenu(undefined);
  };
  const moreMenuButton = (area: "operation" | "object") => <button type="button" className="machine-v2-button" aria-haspopup="menu" onClick={(event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setMachineMenu({ area, x: rect.left, y: rect.bottom, trigger: event.currentTarget });
  }}>More implementation actions</button>;
  const openTransitionImplementation = () => {
    const name = displayedDecoded?.name ?? displayedTransition?.opcode ?? selectedDecoded?.name;
    const line = name ? (opcodeLocations as Record<string, number>)[name] : undefined;
    const trace = displayedTransition?.eventHooks?.length
      ? traces.find((item) => item.hook === displayedTransition.eventHooks[0])
      : undefined;
    if (trace) {
      navigateToSource(trace.file, trace.line);
      setMessage(`Captured event ${trace.category}.${trace.name} · ${trace.file}:${trace.line}`);
    } else if (line) {
      navigateToSource("lvm.c", line);
      setMessage(`Opcode dispatch case ${name} · lvm.c:${line}`);
    } else {
      navigateToSource("lvm.c", 1);
      setMessage("No captured event or opcode dispatch location is available for this operation.");
    }
    setWorkspaceMode("reference");
  };
  const openObjectImplementation = () => {
    const kind = (selectedObject?.kind || "").toLowerCase();
    const location = (implementationLocations.objects as Record<string, { file: string; line: number; symbol: string } | null>)[kind];
    if (location) {
      navigateToSource(location.file, location.line);
      setMessage(`Definition of ${location.symbol} · ${location.file}:${location.line}`);
    } else {
      setMessage("No reviewed implementation location is available for this object kind.");
    }
    setWorkspaceMode("reference");
  };
  const inspectObject = () => {
    const target = selectedObject ? { objectId: selectedObject.objectId, address: selectedObject.address } : objectTarget;
    if (target) selectObjectTarget(target);
  };
  const returnToObjectExecution = () => {
    setExplicitObjectInspection(false);
    setObjectTarget(undefined);
    setSelectedObject(undefined);
    setObjectError(undefined);
  };
  const returnLive = () => {
    returnToExecution();
    returnToObjectExecution();
    setSelectedEventKey(undefined);
    setSelectedChangeId(undefined);
    inspectThread();
    setFrame(undefined);
    setMemoryTarget(undefined);
    setHexSelectedAddress(undefined);
    setHexAnchor(undefined);
    setFollowExecution(true);
    setChangeFollowing(true);
    setTraceCursor(0);
  };
  const storedView: WorkspaceData["view"] = workspaceMode === "explore" ? "machine"
    : workspaceMode === "machine" || workspaceMode === "reference" || workspaceMode === "map" || workspaceMode === "guided"
    ? workspaceMode
    : "workbench";
  const activeBreakpoints = workspaceMode === "machine" ? machineBreakpoints : sourceBreakpoints;
  const replayTarget = savedReplayTarget && step === 0
    ? savedReplayTarget
    : step > 0 ? { step, view: storedView, chapterIndex, lessonStop: lessonStopIndex } : undefined;
  const currentWorkspaceData = (): WorkspaceData => ({
    version: 2,
    view: storedView,
    chapterIndex,
    lessonStop: lessonStopIndex,
    sourceFile: sourceName,
    sourceLine: jumpTarget?.file === sourceName ? jumpTarget.line : sourceLine > 0 ? sourceLine : 1,
    code: workspaceMode === "machine" ? machineDraft : code,
    machineCode: machineDraft,
    machineBreakpoints,
    ...(machineWatches.length ? { machineWatches } : {}),
    machineView: { inspectorTab, narrowWorkspaceTab },
    ...(replayTarget ? { replayTarget } : {}),
    experimentsByChapter: Object.fromEntries(Object.entries(experimentsByChapter).map(([key, value]) => [String(key), value])),
    experimentHistoryByChapter: Object.fromEntries(Object.entries(experimentHistoryByChapter)
      .filter(([, entries]) => entries.length).map(([key, value]) => [String(key), value])),
    ...(experimentActive && chapterIndex >= 0 ? { activeExperimentChapter: chapterIndex } : {}),
    completedStops,
    stopEvidence,
    predictions,
    checkResponses,
    notes,
    bookmarks,
    layout: { preset: layoutPreset as WorkspaceData["layout"]["preset"], colWeights: [colWeights[0], colWeights[1], colWeights[2]], rowWeights: [rowWeights[0], rowWeights[1]] },
    editorTab: editorPaneTab,
    pins: pinned,
    breakpoints: activeBreakpoints,
    updatedAt: new Date().toISOString(),
  });
  const exportLocalWorkspace = () => {
    const blob = new Blob([exportWorkspace(currentWorkspaceData())], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "lua-internals-workspace.json";
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage("Workspace exported");
  };
  const importLocalWorkspace = async (file: File) => {
    const plan = planWorkspaceImport(currentWorkspaceData(), await file.text());
    if (!plan.data) {
      setWorkspaceNotice(plan.error ?? "Workspace import failed.");
      return;
    }
    setImportPreview(plan);
  };
  const confirmImport = () => {
    if (!importPreview?.data) return;
    applyWorkspaceData(importPreview.data);
    setImportPreview(undefined);
    setWorkspaceNotice("Workspace imported · restored text has not executed");
  };
  const clearLocalWorkspace = () => {
    if (!window.confirm("Clear the saved local workspace? Notes, drafts and progress will be removed.")) return;
    const cleared = clearWorkspace();
    if (!cleared.ok) {
      setWorkspaceNotice(`Local workspace could not be cleared: ${cleared.error}`);
      return;
    }
    setNotes([]);
    setCheckResponses({});
    setCompletedStops([]);
    setStopEvidence({});
    setPredictions({});
    setBookmarks([]);
    setExperimentsByChapter({});
    setExperimentHistoryByChapter({});
    setExperimentActive(false);
    setImportPreview(undefined);
    setLessonError(undefined);
    setLessonStopIndex(0);
    setChapterIndex(-1);
    setSourceName("lvm.c");
    setJumpTarget(undefined);
    setCode(demo);
    setMachineDraft(demo);
    setWorkspaceMode("machine");
    setTransition(undefined);
    setTransitions([]);
    setExplicitObjectInspection(false);
    setObjectTarget(undefined);
    setSelectedObject(undefined);
    setPinned(["lobject.h", "lstate.h"]);
    setSourceBreakpoints([]);
    setMachineBreakpoints([]);
    setWatchOutcome(undefined);
    setWatches([]);
    setMachineWatches([]);
    watchIntentRef.current.clear();
    localWatchIntentsRef.current.clear();
    setSavedReplayTarget(undefined);
    setPendingReplayStep(undefined);
    setInspectorTab("changes");
    setNarrowWorkspaceTab("editor");
    invalidateHistory();
    setCompileDiagnostic(undefined);
    setColWeights([1, 1.28, 1.17]);
    setRowWeights([1, 1]);
    setLayoutPreset("default");
    setEditorPaneTab("editor");
    setWorkspaceNotice("Local workspace cleared");
  };
  const shareWorkbench = async () => {
    try {
      const hash = await encodeWorkbenchHash({ code, chapter: chapterIndex, step });
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
      setSharePreview({ url, code, chapter: chapterIndex, step });
    } catch (error) {
      setWorkspaceNotice(`Could not prepare share link: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const copyShareLink = async () => {
    if (!sharePreview) return;
    window.history.replaceState(null, "", sharePreview.url);
    setSharePreview(undefined);
    try {
      await navigator.clipboard.writeText(sharePreview.url);
      setMessage("Share link copied to clipboard · code, chapter and step only");
    } catch {
      setMessage("Share link in the address bar · copy it before leaving");
    }
  };

  const activateSharedLink = () => {
    if (!sharedLinkPreview) return;
    const preview = sharedLinkPreview;
    pendingSeekRef.current = preview.step;
    setSharedLinkPreview(undefined);
    setMessage(preview.step > 0 ? `Replaying shared example to step ${preview.step}…` : "Compiled shared example; run it explicitly");
    loadIntoRuntime(preview.code);
  };
  const leaveSharedLink = () => {
    sharedLinkActiveRef.current = false;
    setSharedLinkPreview(undefined);
    pendingSeekRef.current = 0;
    if (window.location.hash)
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    const loaded = loadWorkspace();
    if (loaded.restored) {
      applyWorkspaceDataRef.current(loaded.data);
      setMessage("Lua 5.5.1 runtime ready · returned to your saved local workspace");
      setWorkspaceMode(loaded.data.view);
    } else {
      setWorkspaceMode("machine");
      setChapterIndex(-1);
      setSourceName("lvm.c");
      setJumpTarget(undefined);
      setCode(demo);
      setMachineDraft(demo);
      immediateLoadedCodeRef.current = demo;
      setMessage("Lua 5.5.1 runtime ready · shared preview closed");
    }
  };

  useEffect(() => {
    if (!followExecution) return;
    if (workspaceMode === "guided") {
      if (selectedDecoded && sourceName !== "lvm.c") setSourceName("lvm.c");
      return;
    }
    if (workspaceMode === "workbench" && activeTrace?.file) setSourceName(activeTrace.file);
  }, [activeTrace?.file, activeTrace?.line, followExecution, workspaceMode, selectedDecoded?.name, activePc]);

  const jumpLine = jumpTarget?.file === sourceName ? jumpTarget.line : undefined;
  useEffect(() => {
    if (!activeLessonStop || workspaceMode !== "guided") return;
    setExpandedAnnotations((current) => current.includes(activeLessonStop.id) ? current : [...current, activeLessonStop.id]);
  }, [activeLessonStop?.id, workspaceMode]);
  useEffect(() => {
    if (!workspaceReadyRef.current || sharedLinkActiveRef.current) return;
    const timeout = window.setTimeout(() => {
      const result = saveWorkspace(currentWorkspaceData());
      if (!result.ok) setWorkspaceNotice(`Local workspace not saved: ${result.error}`);
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [
    workspaceMode, chapterIndex, lessonStopIndex, sourceName, jumpTarget?.file,
    jumpTarget?.line, sourceLine, code, machineDraft, machineBreakpoints, experimentsByChapter, experimentHistoryByChapter,
    experimentActive, completedStops, stopEvidence, predictions, checkResponses, notes, bookmarks,
    layoutPreset, colWeights, rowWeights, editorPaneTab, pinned, sourceBreakpoints,
    step, inspectorTab, narrowWorkspaceTab, savedReplayTarget, machineWatches,
  ]);
  useEffect(() => {
    if (step > 0 && savedReplayTarget) setSavedReplayTarget(undefined);
  }, [step, savedReplayTarget]);
  useEffect(() => () => {
    if (timelineSeekFrameRef.current) cancelAnimationFrame(timelineSeekFrameRef.current);
  }, []);
  useEffect(() => {
    if (pendingReplayStep === undefined || !engineReady || compileDiagnostic || sharedLinkPreview) return;
    if (snapshot?.status !== 1) return;
    if (snapshot.step === 0) {
      const target = pendingReplayStep;
      setPendingReplayStep(undefined);
      invalidateHistory();
      workerRef.current?.postMessage({ type: "SEEK", step: target });
      setMessage(`Replaying saved workspace to step ${target}…`);
    } else {
      setPendingReplayStep(undefined);
    }
  }, [pendingReplayStep, engineReady, compileDiagnostic, sharedLinkPreview, snapshot?.status, snapshot?.step]);
  useEffect(() => {
    if (!consoleOpen) return;
    const body = consoleRef.current;
    if (body && consoleFollow.current) body.scrollTop = body.scrollHeight;
  }, [consoleLines, consoleOpen]);
  useEffect(() => {
    const body = consoleRef.current;
    if (!body) return;
    const follow = () => { consoleFollow.current = body.scrollHeight - body.scrollTop - body.clientHeight < 3; };
    body.addEventListener("scroll", follow);
    return () => body.removeEventListener("scroll", follow);
  }, [consoleOpen, workspaceMode]);

  useEffect(() => {
    const pane = sourcePaneRef.current;
    if (preserveSourceScroll.current) {
      preserveSourceScroll.current = false;
      if (pane) pane.scrollTop = sourceScrollOffsets.current.get(sourceName) ?? 0;
      return;
    }
    const line = pane?.querySelector(".source-jump-line") ?? (followExecution ? pane?.querySelector(".source-active-line") : undefined);
    if (!pane || !line) return;
    const offset = line.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 2;
    pane.scrollTop += offset;
  }, [sourceName, followExecution ? sourceLine : undefined, jumpLine]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("textarea, input, select, [contenteditable=true], dialog, [role=dialog], [role=menu]") ||
          document.querySelector("dialog[open], [role=dialog], [role=menu]") || historyResizeRef.current ||
          !window.getSelection()?.isCollapsed) return;
      if (!engineReady || compileDiagnostic || sharedLinkPreview) return;
      if (event.code === "Space" && target?.closest("button, a, [role=button], [role=tab]")) return;
      const chord = `${event.shiftKey ? "Shift+" : ""}${event.code === "Space" ? "Space" : event.key.toUpperCase()}`;
      const command = Object.values(commands).find((entry) => entry.keys.some((key) => key === chord));
      if (command) {
        event.preventDefault();
        if (!command.disabled) command.run();
      } else if (event.key === "[") {
        togglePin("lobject.h");
      } else if (event.key === "]") {
        togglePin("lstate.h");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [microTarget, stepUnit, step, snapshot?.status, workspaceMode, engineReady, compileDiagnostic, sharedLinkPreview, running, blocked, code]);

  useLayoutEffect(() => {
    const start = renderStartRef.current;
    if (!start) return;
    renderStartRef.current = 0;
    const duration = performance.now() - start;
    const samples = (window.__luaRenderTimings ??= []);
    samples.push(duration);
    if (samples.length > 2000) samples.splice(0, samples.length - 2000);
  });

  const machineEditor = <EditorPane
    code={code}
    inspectionLine={selectedHistoricalTransition?.line
      ?? (selectedPc !== undefined ? selectedInstruction?.line : undefined)}
    breakpoints={sourceBreakpoints}
    onToggleBreakpoint={toggleBreakpointLine}
    onCodeChange={handleCodeChange}
    activeLine={snapshot?.event.valid ? snapshot.event.line : undefined}
    errorLine={compileErrorLine}
    compileDiagnostic={compileDiagnostic}
    onHoverLine={setHoveredSourceLine}
    onRevealLine={(line) => {
      const owner = [activeProto, ...allProtos].find((item) => item?.instructions.some((op) => op.line === line));
      const instruction = owner?.instructions.find((op) => op.line === line);
      if (owner && instruction) selectPc(instruction.pc, owner.address);
      else setMessage(`No instruction recorded for line ${line}`);
    }}
    onRunShortcut={commands.run.run}
    lines={consoleLines}
    consoleOpen={consoleOpen}
    onToggleConsole={() => setConsoleOpen((value) => !value)}
    onClearConsole={() => setConsoleLines([])}
    consoleRef={consoleRef}
    completion={completion}
  />;
  const viewedProtoHasLivePc = activeProto?.address === snapshot?.event.proto;
  const togglePc = (pc: number) => {
    if (!activeProto || compileDiagnostic) return;
    const key = `${activeProto.address}:${pc}`;
    setDisabledPoints((list) => list.filter((item) => item !== key));
    setBreakpoints((list) => list.includes(key) ? list.filter((item) => item !== key) : [...list, key]);
  };
  const selectPc = (pc: number, address = activeProto?.address) => {
    setSelectedProtoAddress(address);
    setSelectedPc(pc);
    setSelectedRegister(undefined);
    setNarrowWorkspaceTab("instructions");
    if (maximizedMachineArea && maximizedMachineArea !== "instructions") setMaximizedMachineArea(undefined);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.disassembly-row[data-pc="${pc}"] .disassembly-select`)?.focus());
  };
  const points: BreakpointRow[] = [...sourceBreakpoints.map((line) => `line:${line}`), ...breakpoints].map((key) => {
    const [scope, number] = key.split(":");
    const source = scope === "line";
    const proto = source ? allProtos.find((item) => item.instructions.some((op) => op.line === Number(number))) : protoByAddress.get(Number(scope));
    const instruction = proto?.instructions.find((op) => (source ? op.line : op.pc) === Number(number));
    return {
      key, enabled: !disabledPoints.includes(key),
      label: `${source ? `Source line ${number}` : `Instruction ${key}`} · ${proto?.name ?? "—"} · PC ${instruction?.pc ?? "—"}`,
      reveal: instruction && proto ? () => { switchView("machine"); selectPc(instruction.pc, proto.address); } : undefined,
      toggle: () => setDisabledPoints((list) => list.includes(key) ? list.filter((item) => item !== key) : [...list, key]),
      remove: () => source ? toggleBreakpointLine(Number(number)) : setBreakpoints((list) => list.filter((item) => item !== key)),
    };
  });
  const machineInstructions = <section className="pane machine-v2-bytecode-host" aria-label="Instructions"
    style={{ "--instruction-columns": columns.map((width, i) => i === 5 && width === 120 ? "minmax(0, 1fr)" : `${width}px`).join(" ") } as CSSProperties}>
    <header className="machine-v2-bytecode-head">
      <strong>{activeProto?.name || "main chunk"}</strong>
      <button type="button" onClick={() => toolsDialog.current?.showModal()}>Tools</button>
      <span>{activeProto?.instructions.length ?? 0} instructions · {activeProto?.maxStack ?? 0} registers</span>
      {allProtos.length > 1 && <select aria-label="Viewed prototype" value={activeProto?.address ?? ""} onChange={(event) => setSelectedProtoAddress(Number(event.target.value))}>
        {allProtos.map((item, index) => <option value={item.address} key={item.address}>{`${"· ".repeat(item.depth)}${item.name || `Proto ${index}`}`}</option>)}
      </select>}
      {selectedPc !== undefined && <button type="button" className="machine-v2-button" onClick={() => { setSelectedPc(undefined); setSelectedProtoAddress(snapshot?.event.proto); setSelectedRegister(undefined); }}>Follow live PC</button>}
    </header>
    {selectedPc !== undefined && selectedDecoded && <div className="machine-v2-decoded-selection">
      <strong>Selected · PC {selectedPc}</strong>
      <code>{describeInstruction(selectedDecoded).expression}</code>
    </div>}
    {compileDiagnostic && <div className="disassembly-stale" role="status">Stale disassembly · retained from the last valid compile until the current error is fixed.</div>}
    {decodedRows.length ? <>
      <div className="disassembly-heading" aria-hidden="true">
        <span>·</span><span>PC</span><span>Line</span><span>Word</span><span>Opcode</span><span>Operands</span><span>Details</span>
      </div>
      <VirtualDisassembly
      rows={decodedRows}
      activePc={activePc}
      livePc={viewedProtoHasLivePc ? livePc : undefined}
      protoAddress={activeProto?.address}
      breakpoints={enabledPoints}
      hoveredLine={hoveredSourceLine}
      onSelectRow={(pc) => { setSelectedPc(pc); setSelectedRegister(undefined); }}
      onToggleBreakpoint={togglePc}
      />
    </> : <div className="machine-v2-empty" role="status"><strong>Instructions unavailable</strong><p>{compileDiagnostic ? "Fix the compile error to rebuild bytecode." : "Wait for the Lua compiler."}</p></div>}
  </section>;
  const causalityRegister = selectedRegister
    ?? [...(displayedTransition?.changes ?? [])].reverse().find((change) => change.register !== undefined)?.register;
  const machineCausality = useMemo<OperationCausality | undefined>(() => {
    if (causalityRegister === undefined) return undefined;
    const owner = frame ?? snapshot?.callInfos.find((item) => item.current && item.isLua)
      ?? [...(snapshot?.callInfos ?? [])].reverse().find((item) => item.isLua);
    const historyThrough = selectedHistoricalTransition
      ? displayedTransition?.toStep ?? snapshot?.step ?? Number.POSITIVE_INFINITY
      : snapshot?.step ?? Number.POSITIVE_INFINITY;
    const historyTransitions = transitions.filter((item) => item.toStep <= historyThrough);
    const explanation = deriveCausality({
      snapshot,
      protos: allProtos,
      transition: displayedTransition,
      recentTransitions: historyTransitions,
      inspection: selectedObject,
      historyLimit: 8,
      selection: {
        kind: "register",
        register: causalityRegister,
        ...(owner ? { frameAddress: owner.address } : {}),
        ...(owner?.activation ? { activation: owner.activation } : displayedTransition?.activation ? { activation: displayedTransition.activation } : {}),
        ...(displayedTransition?.thread !== null && displayedTransition?.thread !== undefined
          ? { thread: displayedTransition.thread }
          : {}),
      },
    });
    const binding = explanation.binding;
    const recentWrites = explanation.history.entries.map((entry) => ({
      step: entry.step,
      category: entry.match.categoryLabel,
      label: entry.match.label,
      arrow: entry.arrow,
    }));
    const last = explanation.history.entries[0];
    const historyStatus = explanation.history.identityLimited
      ? "Some older transitions were skipped because stable binding scope could not be verified."
      : explanation.history.partial
        ? "Recent-write history is partial because one or more captured change lists were truncated."
        : !explanation.history.available && explanation.history.unavailableReason
          ? explanation.history.unavailableReason
          : transitions.length >= 300
            ? "Only the retained transition window is available; earlier writes may not be loaded."
            : undefined;
    return {
      available: binding?.available ?? false,
      label: binding?.label ?? `R${causalityRegister}`,
      writeMessage: binding?.writeMessage ?? explanation.summary,
      ...(binding?.currentValue ? { currentValueText: binding.currentValueText } : {}),
      scopeLabel: binding?.scope?.label ?? "scope unavailable",
      ...(snapshot ? {
        currentValueSource: selectedHistoricalTransition
          ? `Live runtime snapshot at step ${snapshot.step}; comparison below is from the selected recorded transition.`
          : `Live runtime snapshot at step ${snapshot.step}.`,
      } : {}),
      ...(last ? {
        lastWrite: {
          step: last.step,
          label: last.match.label,
          arrow: last.arrow,
        },
        comparison: {
          before: last.before ? `${last.before.tag} ${String(last.before.value)}` : "unavailable",
          after: last.after ? `${last.after.tag} ${String(last.after.value)}` : "unavailable",
          label: selectedHistoricalTransition ? "Selected historical write" : "Most recent observed write",
        },
      } : {}),
      ...(explanation.aliases.length ? { aliases: explanation.aliases.map((alias) => `${alias.label} · ${alias.relationship}`) } : {}),
      ...(last ? { distinction: last.match.categoryLabel } : {}),
      ...(recentWrites.length ? { recentWrites } : {}),
      ...(historyStatus ? { historyStatus } : {}),
    };
  }, [snapshot, allProtos, displayedTransition, selectedHistoricalTransition, causalityRegister, transitions, selectedObject, frame]);
  const selectedRegisterPointerAddress = useMemo(() => {
    if (selectedRegister === undefined) return undefined;
    const owner = frame ?? snapshot?.callInfos.find((item) => item.current && item.isLua)
      ?? [...(snapshot?.callInfos ?? [])].reverse().find((item) => item.isLua);
    const slot = owner && snapshot
      ? snapshot.stack.find((item) => item.slot === owner.baseSlot + selectedRegister)
      : undefined;
    const match = typeof slot?.value === "string" ? slot.value.match(/^@0x([0-9a-f]+)$/i) : null;
    return match ? Number.parseInt(match[1], 16) : undefined;
  }, [snapshot, selectedRegister, frame]);
  const highlightedTarget = selectedRegister !== undefined
    ? (selectedRegisterPointerAddress === undefined ? undefined : { address: selectedRegisterPointerAddress })
    : selectedObject
      ? { objectId: selectedObject.objectId, address: selectedObject.address }
      : objectTarget;
  const highlightedObjectAddress = highlightedTarget?.address
    ?? (highlightedTarget?.objectId === selectedObject?.objectId ? selectedObject?.address : undefined);
  const clearContextInspection = () => {
    returnToExecution();
    returnToObjectExecution();
  };
  const focusMachineArea = (area: WorkspaceAreaKey) => {
    setMaxInspector(false);
    if (maximizedMachineArea && maximizedMachineArea !== area) setMaximizedMachineArea(undefined);
    setNarrowWorkspaceTab(area);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-machine-area="${area}"]`)?.focus());
  };
  const inspectSelectedOpcodeSource = (name: string, line: number) => {
    navigateToSource("lvm.c", line);
    setMessage(`Opcode dispatch case ${name} · lvm.c:${line}`);
    switchView("reference");
  };
  const contextInspector = selectedRegister !== undefined && !inspectedThread ? <ContextInspector
    kind={selectedHistoricalTransition ? "Register · recorded history" : "Register"}
    title={machineCausality?.label ?? `R${selectedRegister}`}
    detail={machineCausality?.lastWrite
      ? `Last recorded write · step ${machineCausality.lastWrite.step ?? "—"} · ${machineCausality.lastWrite.arrow}`
      : machineCausality?.writeMessage}
    onClear={clearContextInspection}
  >
    {machineCausality?.available && machineCausality.currentValueText && <code>Live: {machineCausality.currentValueText}</code>}
    {machineCausality?.currentValueText && <button type="button" className="machine-v2-button" onClick={async () => {
      try {
        await navigator.clipboard.writeText(machineCausality.currentValueText!);
        setMessage(`Copied register R${selectedRegister}`);
      } catch {
        setMessage("Clipboard unavailable. Select the displayed value to copy it.");
      }
    }}>Copy register value</button>}
    {selectedRegisterPointerAddress !== undefined && <button type="button" className="machine-v2-button" onClick={() => {
      selectObjectTarget({ address: selectedRegisterPointerAddress });
      setSelectedRegister(undefined);
      setSelectedPc(undefined);
      focusMachineArea("objects");
    }}>Inspect referenced object</button>}
    <button type="button" className="machine-v2-button" onClick={() => focusMachineArea("calls")}>Show registers</button>
  </ContextInspector> : selectedPc !== undefined && selectedDecoded ? <ContextInspector
    kind="Bytecode · static decode"
    title={`PC ${selectedPc} · ${selectedDecoded.name}`}
    detail={instructionExplanation?.expression}
    onClear={clearContextInspection}
  >
    {selectedDecoded && selectedOpcodeLine !== undefined && <button type="button" className="machine-v2-button"
      onClick={() => inspectSelectedOpcodeSource(selectedDecoded.name, selectedOpcodeLine)}>Open opcode in C</button>}
    <button type="button" className="machine-v2-button" onClick={() => focusMachineArea("editor")}>Show source</button>
    {selectedDecoded && viewedProtoHasLivePc && [...new Set([...selectedRegisterAccess.reads, ...selectedRegisterAccess.writes])].slice(0, 8).map((register) =>
      <button key={register} type="button" className="machine-v2-button" onClick={() => {
        setFrame(executionFrame); setSelectedRegister(register); focusMachineArea("calls");
        requestAnimationFrame(() => document.querySelector<HTMLElement>(".machine-v2-register-selected .machine-v2-register-value")?.focus());
      }}>Inspect R{register}</button>)}
  </ContextInspector> : selectedObject && explicitObjectInspection ? <ContextInspector
    kind="Heap object"
    title={`${selectedObject.kind} #${selectedObject.objectId}`}
    detail={`${selectedObject.references.length} outgoing references captured`}
    onClear={clearContextInspection}
  >
    <button type="button" className="machine-v2-button" onClick={() => focusMachineArea("objects")}>Show heap object</button>
    <button type="button" className="machine-v2-button" onClick={openObjectImplementation}>Open object type in C</button>
    <button type="button" className="machine-v2-button" onClick={() => inspectAddress(selectedObject.address)}>Show raw bytes</button>
  </ContextInspector> : null;
  const machineVisualClosureCaptures = selectedObject?.kind === "closure"
    ? [{
        closureAddress: selectedObject.address,
        upvalueAddresses: selectedObject.references
          .filter((ref) => ref.relationship === "capture" && ref.kind === "upvalue")
          .map((ref) => ref.address),
      }]
    : selectedObject?.kind === "upvalue"
      ? (selectedObject.incoming ?? [])
        .filter((ref) => ref.relationship === "capture" && ref.kind === "closure")
        .map((ref) => ({ closureAddress: ref.address, upvalueAddresses: [selectedObject.address] }))
      : [];
  const machineFrameTransitions = transitions.slice(-256).map((item) => ({
    step: item.step,
    fromStep: item.fromStep,
    toStep: item.toStep,
    opcode: item.opcode,
    changes: item.changes,
  }));
  const visualExperiment = <VisualExperiment
    key={visualExperimentResetKey}
    examples={MACHINE_VISUAL_EXPERIMENTS}
    evidence={visualExperimentEvidence}
    canExecute={engineReady && snapshot?.status === 1 && !programLoadPending && !compileDiagnostic && !running}
    onSelect={(example) => {
      const sourceExample = MACHINE_WELCOME_EXAMPLES.find((item) => item.id === example.id);
      visualExperimentIdRef.current = example.id;
      visualExperimentRequestedRef.current = undefined;
      visualExperimentBaselineRef.current = undefined;
      visualExperimentEvidenceRef.current = undefined;
      setVisualExperimentId(example.id);
      setVisualExperimentEvidence(undefined);
      if (sourceExample) {
        setProgramLoadPending(true);
        setCode(sourceExample.source);
        setMessage(`Loaded example: ${sourceExample.title} · step when ready`);
      }
    }}
    onStep={({ example }) => {
      visualExperimentIdRef.current = example.id;
      visualExperimentRequestedRef.current = example.id;
      visualExperimentBaselineRef.current = snapshot?.step;
      visualExperimentEvidenceRef.current = undefined;
      setVisualExperimentId(example.id);
      setVisualExperimentEvidence(undefined);
      performStep(1);
    }}
    onRun={({ example }) => {
      visualExperimentIdRef.current = example.id;
      visualExperimentRequestedRef.current = example.id;
      visualExperimentBaselineRef.current = snapshot?.step;
      visualExperimentEvidenceRef.current = undefined;
      setVisualExperimentId(example.id);
      setVisualExperimentEvidence(undefined);
      setRunning(true);
    }}
  />;
  const startComparativeAction = (action: ComparativeAction, mode: "step" | "run") => {
    comparativePendingRef.current = { action, mode };
    comparativeCaptureRef.current = undefined;
    setComparativeEvidence((current) => ({ ...current, [action.variant.id]: undefined }));
    setProgramLoadPending(true);
    setCode(action.variant.program);
    setMachineDraft(action.variant.program);
    if (code === action.variant.program) setProgramReloadToken((current) => current + 1);
    setMessage(`${action.variant.label} selected for explicit ${mode === "run" ? "Run" : "Step"} · loading before execution`);
  };
  const atProgramStart = snapshot?.step === 0 && !transition;
  const machineExamples = atProgramStart
      ? <MachineWelcome
        programText={code}
        bytecodeCount={decodedRows.length}
        compileError={compileDiagnostic}
        compileState={compileDiagnostic ? "error" : engineReady && snapshot && !programLoadPending ? "ready" : "compiling"}
        onStep={() => {
          if (visualExperimentId) {
            visualExperimentRequestedRef.current = visualExperimentId;
            visualExperimentIdRef.current = visualExperimentId;
            visualExperimentBaselineRef.current = snapshot?.step;
            visualExperimentEvidenceRef.current = undefined;
            setVisualExperimentEvidence(undefined);
          }
          performStep(1);
        }}
        onRun={() => {
          if (visualExperimentId) {
            visualExperimentRequestedRef.current = visualExperimentId;
            visualExperimentIdRef.current = visualExperimentId;
            visualExperimentBaselineRef.current = snapshot?.step;
            visualExperimentEvidenceRef.current = undefined;
            setVisualExperimentEvidence(undefined);
          }
          setRunning(true);
        }}
        onChooseExample={(example) => {
          setProgramLoadPending(true);
          setCode(example.source);
          setMessage(`Loaded example: ${example.title} · step when ready`);
          setVisualExperimentId(undefined);
          visualExperimentIdRef.current = undefined;
          visualExperimentRequestedRef.current = undefined;
          visualExperimentBaselineRef.current = undefined;
          visualExperimentEvidenceRef.current = undefined;
          setVisualExperimentEvidence(undefined);
          setVisualExperimentResetKey((value) => value + 1);
        }}
      />
      : null;
  const firstBytecode = !compileDiagnostic && !programLoadPending ? decodedRows[0] : undefined;
  const explainDecoded = displayedDecoded ?? liveDecoded;
  const machineOperationEvidence = atProgramStart && firstBytecode ? <section className="machine-entry-instruction" aria-label="First instruction">
    <span>COMPILED BYTECODE · NOT YET EXECUTED</span>
    <div><small>PC {firstBytecode.pc}</small> <strong>{firstBytecode.decoded.name}</strong></div>
    <code>{describeInstruction(firstBytecode.decoded).expression}</code>
    <p>{describeInstruction(firstBytecode.decoded).summary} Step to capture the first operation and its effects.</p>
  </section> : <>
    {explainDecoded && <section className="machine-entry-instruction" aria-label="Instruction explanation">
      <span>{displayedTransition ? "CURRENT INSTRUCTION" : "NEXT INSTRUCTION"}</span>
      <div><small>PC {displayedTransition?.pc ?? frame?.pc ?? "?"}</small> <strong>{explainDecoded.name}</strong></div>
      <code>{describeInstruction(explainDecoded).expression}</code>
      <p>{describeInstruction(explainDecoded).summary}</p>
    </section>}
    {displayedTransition && <InstructionVisual instruction={displayedDecoded} transition={displayedTransition}
      onInspectRegister={liveRegisterEvidence ? (register) => {
        setSelectedRegister(register);
        focusMachineArea("calls");
      } : undefined}
      onInspectObject={(target) => {
        selectObjectTarget(target);
        setSelectedRegister(undefined);
        setSelectedPc(undefined);
        focusMachineArea("objects");
      }}
      onInspectSuccessor={({ proto: address, pc }) => {
        setSelectedProtoAddress(address);
        setSelectedPc(pc);
        focusMachineArea("instructions");
      }}
    />}
    <OperationPane
    transition={displayedTransition}
    causality={machineCausality}
    nextInstruction={liveCursor}
    protoNames={allProtoNames}
    isLive={!selectedHistoricalTransition}
    liveTransitionId={transition?.id}
    onReturnToLive={returnToExecution}
    onSelectRegister={(register) => setSelectedRegister(register)}
    onPinWatch={pinWatchTarget}
    onSelectObject={selectObjectTarget}
    onInspectAddress={inspectAddress}
    onSelectPc={({ proto, pc }) => {
      if (proto !== null && proto !== undefined) setSelectedProtoAddress(proto);
      setSelectedPc(pc);
    }}
    onOpenCImplementation={openTransitionImplementation}
    cImplementationLabel={displayedDecoded?.name ?? displayedTransition?.opcode ?? liveDecoded?.name}
    staticEffects={displayedDecoded ? {
      reads: registerAccess(displayedDecoded).reads.map((register) => ({ label: `R${register}` , register })),
      writes: registerAccess(displayedDecoded).writes.map((register) => ({ label: `R${register}`, register })),
      source: `lopcodes.h / lvm.c · ${displayedDecoded.name}`,
    } : undefined}
    unavailableReason={compileDiagnostic ? "The current program has a compile error."
      : snapshot?.step === 0 ? "Nothing has executed. Step to see the first instruction’s effects."
      : undefined}
    />
  </>;
  const machineOperation = <div className="machine-v2-operation-stack">
    <nav className="machine-v2-quick-tools" aria-label="Learning tools">
      {([
        ["journey", "Start here"],
        ["gc", "GC"],
        ["compiler", "Compiler"],
        ["coroutines", "Coroutines"],
        ["memory", "Memory"],
        ["stdlib", "Libraries"],
        ["challenges", "Challenges"],
      ] as const).map(([id, label]) => <button key={id} type="button" className={id === "journey" ? "machine-v2-quick-tools-primary" : undefined} onClick={() => {
        setQuickTool(id);
        setToolsOpen(true);
        setNarrowWorkspaceTab("operation");
      }} aria-current={quickTool === id ? "true" : undefined}>{label}</button>)}
    </nav>
    <DeferredDetails className="machine-v2-investigation-tools" summary="Explore captured execution and labs" open={toolsOpen} onOpenChange={setToolsOpen}>
      {machineExamples}
      {visualExperiment}
      <details className="machine-v2-learning-journey" open={quickTool === "journey" || quickTool === undefined ? true : undefined}
        onToggle={(event) => { if (!event.currentTarget.open && quickTool === "journey") setQuickTool(undefined); }}>
        <summary>Journey from source to GC</summary>
        <LearningJourney
          evidence={{
            source: Boolean(code.trim()),
            bytecode: decodedRows.length > 0 && !compileDiagnostic && !programLoadPending,
            execution: Boolean(displayedTransition),
            memory: blocks.length > 0,
            gc: Boolean(gc),
            reference: Boolean(sources["lvm.c"]),
          }}
          onLoadExample={() => handleCodeChange('local a = { x = 42 }\nlocal b = a\nb.x = 100\ncollectgarbage("step")\nreturn a.x')}
          onOpenStage={(stage: JourneyStage) => {
            if (stage === "reference") {
              switchView("reference");
              navigateToSource("lvm.c", 1);
            } else if (stage === "source" || stage === "execution") {
              setQuickTool(undefined);
              if (stage === "execution") focusMachineArea("instructions");
            } else {
              setQuickTool(stage === "bytecode" ? "compiler" : stage);
            }
          }}
        />
      </details>
      {displayedTransition && <details className="machine-v2-execution-playback">
        <summary>Animate captured instruction</summary>
        <InstructionPlayback transition={displayedTransition} onReverse={() => performStep(-1)} />
      </details>}
      <details className="machine-v2-learning-challenges" open={quickTool === "challenges" ? true : undefined}
        onToggle={(event) => { if (!event.currentTarget.open && quickTool === "challenges") setQuickTool(undefined); }}>
        <summary>Practice with prediction challenges</summary>
        <LearningChallenges
          transition={displayedTransition ?? null}
          snapshot={snapshot ?? null}
          gc={gc ?? null}
          source={code}
          programLoadPending={programLoadPending}
          onLoadSource={handleCodeChange}
          onStep={() => performStep(1)}
        />
      </details>
    <details className="machine-v2-state-comparison">
      <summary>Compare two captured states</summary>
      <StateComparisonView snapshot={snapshot ?? undefined} />
    </details>
    <details className="machine-v2-labs" open={quickTool && quickTool !== "challenges" && quickTool !== "journey" ? true : undefined}
      onToggle={(event) => { if (!event.currentTarget.open && quickTool && quickTool !== "challenges" && quickTool !== "journey") setQuickTool(undefined); }}>
      <summary>Explore Lua internals laboratories</summary>
      <LabWorkbench
        initialSelectedId={quickTool === "challenges" || quickTool === "journey" ? undefined : quickTool}
        onSelect={(module) => {
          setQuickTool(module.id === "gc" || module.id === "compiler" || module.id === "coroutines"
            || module.id === "memory" || module.id === "stdlib" ? module.id : undefined);
        }}
        limitations={[
          "Each laboratory displays only supplied runtime and ABI evidence.",
          "Unavailable fields are not inferred from formatted values or static descriptions.",
        ]}
        renderLab={(module) => {
          switch (module.id) {
            case "tables":
              return <TablesLab inspection={tableInspector} transition={displayedTransition} />;
            case "closures":
              return <ClosuresLab snapshot={snapshot} inspection={selectedObject} history={transitions} />;
            case "metamethods":
              return <MetamethodsLab transitions={transitions} traces={traces} />;
            case "gc":
              return <>
                <GCInteractiveFlow
                  snapshot={gc}
                  traces={traces}
                  inspection={selectedObject}
                  selectedObjectAddress={objectTarget?.address ?? selectedObject?.address}
                  onSelectObject={(address) => selectObjectTarget({ address })}
                />
                <GCLab snapshot={gc} listPage={gcListPage} inspection={selectedObject} traces={traces} />
              </>;
            case "coroutines":
              return <>
                <CoroutineFlow
                  threads={threads}
                  snapshot={inspectedThread?.snapshot ?? snapshot}
                  transition={displayedTransition}
                  onSelectThread={(address) => inspectThread(address)}
                  onSelectRegister={(register) => {
                    setSelectedRegister(register);
                    focusMachineArea("calls");
                  }}
                />
                <CoroutinesLab threads={threads} snapshot={inspectedThread?.snapshot ?? snapshot} transition={displayedTransition} />
              </>;
            case "compiler":
              return <>
                <CompilerFlow
                  tokens={traces.filter((trace) => trace.category === "compiler" && trace.name === "token")}
                  expdescTraces={traces.filter((trace) => trace.expdesc !== undefined)}
                  proto={activeProto}
                  instruction={displayedDecoded}
                  selectedHook={traceCursor}
                  onSelectHook={setTraceCursor}
                  onSelectPc={(pc) => {
                    if (activeProto) setSelectedProtoAddress(activeProto.address);
                    setSelectedPc(pc);
                  }}
                />
                <CompilerLab source={code} protos={allProtos} onSelectInstruction={({ proto, instruction }) => {
                  setSelectedProtoAddress(proto.address);
                  setSelectedPc(instruction.pc);
                }} />
              </>;
            case "memory":
              return <>
                <MemoryObjectExplorer blocks={blocks} inspection={selectedObject}
                  selectedAddress={memoryTarget?.address ?? selectedObject?.address}
                  onSelectAddress={(address) => {
                    navigateMemory({ address, label: "selected allocation", size: blocks.find((block) => block.address === address)?.size ?? 16 });
                    selectObjectTarget({ address });
                  }} />
                <MemoryLab abi={abi} blocks={blocks} address={memoryTarget?.address} bytes={memoryTarget && hexBytes.length ? hexBytes : undefined} />
              </>;
            case "stdlib":
              return <StandardLibraryExplorer symbols={cSymbols}
                onLoadExample={handleCodeChange}
                onOpenSource={(file, line) => {
                  switchView("reference");
                  navigateToSource(file, line);
                }} />;
          }
        }}
      />
    </details>
    <details className="machine-v2-comparative-experiment">
      <summary>Compare two explicit program runs</summary>
      <ComparativeExperiment
        variants={COMPARATIVE_VARIANTS}
        evidence={comparativeEvidence}
        canExecute={engineReady && !programLoadPending && !compileDiagnostic && !running}
        onStep={(action) => startComparativeAction(action, "step")}
        onRun={(action) => startComparativeAction(action, "run")}
      />
    </details>
    </DeferredDetails>
    {machineOperationEvidence}
  </div>;
  const machineObject = <div className="machine-v2-object-composite">
    <ObjectPane
    inspection={selectedObject}
    selectedObjectId={selectedObject?.objectId ?? objectTarget?.objectId}
    highlightedTarget={highlightedTarget}
    snapshot={snapshot}
    proto={liveProto}
    blocks={blocks}
    changes={displayedTransition?.changes ?? []}
    changeContext={selectedHistoricalTransition ? "selected-transition" : "live-step"}
    traces={traces}
    storage={objectStorage}
    onStorageChange={setObjectStorage}
    onSelectObject={selectObjectTarget}
    onInspectAddress={inspectAddress}
    onPinWatch={pinWatchTarget}
    onOpenCImplementation={selectedObject ? openObjectImplementation : undefined}
    onReturnToExecution={objectTarget ? returnToObjectExecution : undefined}
    unavailableReason={objectError
      ? objectError
      : objectTarget && !selectedObject
        ? "Select a register or linked value to inspect an object."
        : undefined}
    />
    {selectedObject && <MachineDiagram
      snapshot={snapshot}
      inspection={selectedObject}
      transition={displayedTransition}
      selectedTarget={objectTarget}
      highlightedTarget={highlightedTarget}
      onSelectTarget={selectObjectTarget}
      maxRegisters={8}
      maxFields={8}
    />}
    <details className="machine-v2-gc-reachability">
      <summary>GC reachability evidence</summary>
    <GCReachabilityView
        inspection={selectedObject ?? null}
        traces={traces}
        selectedObjectId={selectedObject?.objectId}
        onSelectObject={selectObjectTarget}
      />
    </details>
    <DeferredDetails className="machine-v2-heap-graph" summary="Explore heap references">
      <HeapGraph
        snapshot={snapshot}
        inspection={selectedObject}
        selectedTarget={objectTarget}
        onSelectTarget={selectObjectTarget}
        onExpand={selectObjectTarget}
      />
    </DeferredDetails>
  </div>;
  useEffect(() => {
    if (workspaceMode !== "machine" || !snapshot || objectTarget || compileDiagnostic || sharedLinkPreview) return;
    const activeFrame = snapshot.callInfos.find((frame) => frame.current && frame.isLua)
      ?? [...snapshot.callInfos].reverse().find((frame) => frame.isLua);
    if (!activeFrame) return;
    const windowSlots = snapshot.stack.filter((slot) => slot.slot >= activeFrame.baseSlot && slot.slot < activeFrame.topSlot);
    for (const slot of windowSlots) {
      if (typeof slot.value !== "string" || !slot.value.startsWith("@0x")) continue;
      const address = Number.parseInt(slot.value.slice(3), 16);
      const block = blocks.find((candidate) => candidate.address === address && candidate.freed === 0);
      if (!block) continue;
      const [kind] = allocationKind(block.tag, block.size, abi);
      if (kind === "table") {
        setObjectTarget({ address });
        return;
      }
    }
  }, [workspaceMode, snapshot?.step, snapshot?.status, objectTarget, blocks, abi, compileDiagnostic, sharedLinkPreview]);
  const machineConsole = <div className="machine-v2-console-lines" role="log" aria-label="Program console">
    {completion && <div>{completion.kind} · <code>{completion.text}</code></div>}
    {consoleLines.length ? consoleLines.map((line, index) => <div className={`console-line console-${line.stream}`} key={`${line.seq}-${index}`}>
      <span className="console-seq">{line.step}</span><span>{line.stream}</span><code>{line.text}</code>
    </div>) : <p className="machine-v2-empty">No output yet. `print` writes here while the program runs.</p>}
  </div>;
  const memoryNeighbor = (direction: -1 | 1) => {
    const entries = inspectionHistoryRef.current;
    for (let i = inspectionHistoryIndexRef.current + direction; entries[i]; i += direction) {
      if (entries[i].hexSelectedAddress !== undefined && entries[i].hexSelectedAddress !== hexSelectedAddress)
        return () => moveInspectionHistory(direction, i);
    }
  };
  const containing = hexSelectedAddress === undefined ? undefined :
    blocks.find((block) => block.address <= hexSelectedAddress && hexSelectedAddress < block.address + block.size);
  const memoryAllocationUnavailable = memoryTarget?.allocation && snapshot &&
    !blocks.some((block) => allocationIdentity(block) === memoryTarget.allocation);
  const memoryNavigation = {
    rangeAnchor: hexAnchor, onRangeAnchor: setHexAnchor,
    onPrevious: memoryNeighbor(-1), onNext: memoryNeighbor(1),
    onContainingAllocation: containing ? () => {
      const [label] = allocationKind(containing.tag, containing.size, abi);
      setSelectedBlock(containing);
      navigateMemory({ address: containing.address, size: containing.size, label });
      if (workspaceMode === "machine") {
        selectObjectTarget({ address: containing.address });
        focusMachineArea("objects");
      } else setRamView("struct");
    } : undefined,
  };
  const machineRawMemory = <div className="machine-v2-raw-memory">
    {memoryAllocationUnavailable && <p role="status">
      Allocation {memoryTarget.allocation} is unavailable at this execution position. Raw bytes show current linear memory.
    </p>}
    <HexViewer
      {...memoryNavigation}
      memoryTarget={memoryTarget}
      memorySize={memorySize}
      focusAddress={hexSelectedAddress ?? memoryTarget?.address ?? 0}
      selectedAddress={hexSelectedAddress}
      onSelectAddress={setHexSelectedAddress}
      scrollPositionRef={hexScrollPositionRef}
      pagesVersion={memoryPagesVersion}
      getPage={getMemoryPage}
      requestPage={requestMemoryPage}
      diffBytesByAddress={diffBytesByAddress}
      stepKey={`${snapshot?.step ?? 0}:${memoryRevision}`}
      pointerWidth={abi?.ptrSize}
    />
  </div>;
  const eventPagerForPaging = hasEventFilters ? eventFilterPager : eventBasePager;
  const selectChangeForNavigation = (target: LuaChange | undefined) => {
    if (!target) return;
    setChangeFollowing(false);
    const owner = transitions.find((entry) => entry.changes.some((item) => item.id === target.id));
    if (owner) {
      setSelectedTransitionId(owner.id);
      if (owner.proto !== null) setSelectedProtoAddress(owner.proto);
      if (owner.pc !== null) setSelectedPc(owner.pc);
    } else {
      setSelectedTransitionId(undefined);
    }
    setSelectedChangeId(target.id);
    if (target.register !== undefined) setSelectedRegister(target.register);
    if (target.objectId) selectObjectTarget({ objectId: target.objectId });
    else if ((target.kind === "object" || target.kind === "free" || target.kind === "allocation") && typeof target.subject === "number")
      selectObjectTarget({ address: target.subject });
  };
  const machineBottom = <ChangesPane
    changeFilter={changeFilter}
    onFilterChange={setChangeFilter}
    activeTab={inspectorTab}
    onTabChange={setInspectorTab}
    changeGroups={changeGroups}
    changeAvailability={changeAvailability}
    changeSeekStatus={changeSeekStatus}
    selectedChangeId={selectedChangeId}
    followLatestChange={followLatestChange}
    onFollowLatestChange={() => {
      setChangeFollowing(true);
      setSelectedTransitionId(undefined);
      setSelectedPc(undefined);
      setSelectedProtoAddress(snapshot?.event.proto);
      const latestChange = transition
        ? [...transition.changes].reverse().find((change) => change.before || change.after)
        : undefined;
      if (latestChange) setSelectedChangeId(latestChange.id);
    }}
    onSelectChange={(change) => {
      setChangeFollowing(false);
      const owner = transitions.find((entry) => entry.changes.some((item) => item.id === change.id));
      if (owner) {
        setSelectedTransitionId(owner.id);
        if (owner.proto !== null) setSelectedProtoAddress(owner.proto);
        if (owner.pc !== null) setSelectedPc(owner.pc);
      }
      else {
        setSelectedTransitionId(undefined);
        setSelectedPc(undefined);
        const meta = mergedChangeEntries.find((entry) => entry.change?.id === change.id);
        if (meta?.step !== undefined)
          setMessage(`Inspecting change at step ${meta.step} · execution unchanged; use Go to change to seek there`);
      }
      setSelectedChangeId(change.id);
      if (change.register !== undefined) setSelectedRegister(change.register);
      if (change.objectId) selectObjectTarget({ objectId: change.objectId });
      else if ((change.kind === "object" || change.kind === "free" || change.kind === "allocation") && typeof change.subject === "number")
        selectObjectTarget({ address: change.subject });
    }}
    onFocusSubject={(subject, change) => {
      if (change.objectId) {
        selectObjectTarget({ objectId: change.objectId });
        focusMachineArea("objects");
      } else if (change.register !== undefined || change.kind === "frame") {
        const owner = snapshot?.callInfos.find((entry) => entry.address === change.frameAddress &&
          (!change.activation || change.activation === entry.activation));
        if (!owner) {
          setMessage("The recorded frame activation is unavailable at the current execution position.");
          return;
        }
        setFrame(owner);
        setSelectedRegister(change.register);
        focusMachineArea("calls");
      } else if (typeof subject === "number") {
        inspectAddress(subject);
      }
    }}
    onGoToChange={(change, group) => {
      const meta = mergedChangeEntries.find((entry) => entry.change?.id === change.id);
      const targetStep = group.step ?? meta?.step;
      if (typeof targetStep !== "number" || !Number.isFinite(targetStep)) {
        const status = "Go to change unavailable: the recorded step is missing.";
        setChangeSeekStatus(status);
        setMessage(status);
        return;
      }
      if (!engineReady || compileDiagnostic || sharedLinkPreview) {
        const status = "Go to change unavailable at this runtime position.";
        setChangeSeekStatus(status);
        setMessage(status);
        return;
      }
      invalidateHistory(false);
      pendingChangeSeekRef.current = {
        changeId: change.id,
        transitionId: group.transitionId ?? meta?.transitionId,
        step: targetStep,
        label: change.label,
      };
      setSelectedChangeId(change.id);
      setSelectedTransitionId(undefined);
      const status = `Seeking to change at step ${targetStep}…`;
      setChangeSeekStatus(status);
      setMessage(status);
      workerRef.current?.postMessage({ type: "SEEK", step: targetStep });
    }}
    onLoadOlderChanges={loadOlderChanges}
    canLoadOlderChanges={changePager.loaded && changePager.start > 0 && !changePager.loading}
    loadingChanges={changePager.loading}
    onPreviousChange={selectChangeForNavigation}
    onNextChange={selectChangeForNavigation}
    canPreviousChange={allChanges.length > 0}
    canNextChange={allChanges.length > 0}
    watchEntries={inspectorTab === "watches" ? watchEntries : []}
    watchChanges={inspectorTab === "watches" ? allChanges : []}
    selectedWatchId={busyWatchId}
    busyWatchId={busyWatchId}
    onAddWatch={addWatch}
    onRemoveWatch={(watch, id) => {
      setWatches((current) => current.filter((entry) => watchKey(entry) !== id));
      const key = watchKey(watch);
      const intentId = watchIntentRef.current.get(key);
      watchIntentRef.current.delete(key);
      if (intentId) {
        localWatchIntentsRef.current.delete(intentId);
        setMachineWatches((current) => current.filter((entry) => entry.id !== intentId));
      }
      if (busyWatchId === id) cancelWatch(watch, id);
    }}
    onRunUntilChanged={runWatch}
    onCancelRun={cancelWatch}
    onSelectWatchMatch={(change) => {
      const owner = transitions.find((entry) => entry.changes.some((item) => item.id === change.id));
      if (owner) setSelectedTransitionId(owner.id);
      setSelectedChangeId(change.id);
      setInspectorTab("changes");
    }}
    eventEntries={inspectorTab === "events" ? eventEntries : undefined}
    eventAvailability={eventAvailability}
    eventTotal={hasEventFilters ? eventBaselineEntries.length : undefined}
    eventKind={eventKindFilter}
    onEventKindChange={setEventKindFilter}
    eventSubject={eventSubjectFilter}
    onEventSubjectChange={setEventSubjectFilter}
    onLoadOlderEvents={loadOlderEvents}
    canLoadOlderEvents={eventPagerForPaging.loaded && eventPagerForPaging.start > 0 && !eventPagerForPaging.loading}
    loadingEvents={eventPagerForPaging.loading}
    selectedEventKey={selectedEventKey}
    onSelectEvent={(trace, entry) => {
      setSelectedEventKey(eventRowKey(entry));
      if (traces.some((item) => item.hook === trace.hook)) setTraceCursor(trace.hook);
      else setMessage(`Browsing event at step ${entry.step} · execution unchanged`);
    }}
    onGoToEvent={(trace, entry) => {
      setSelectedEventKey(eventRowKey(entry));
      if (traces.some((item) => item.hook === trace.hook)) setTraceCursor(trace.hook);
      if (!trace.runtimeHook) {
        setMessage(`Compilation event at ${trace.file}:${trace.line} · choose a runtime event to seek`);
        return;
      }
      invalidateHistory();
      const target = trace.runtimeHook;
      microTargetRef.current = target;
      setMicroTarget(target);
      workerRef.current?.postMessage({ type: "MICRO_SEEK", target });
    }}
    console={inspectorTab === "console" ? machineConsole : undefined}
    rawMemory={inspectorTab === "raw" ? machineRawMemory : undefined}
  />;
  const referencePane = <section className="pane reference-pane">
    <SourcePane
      chapter={chapter}
      chapterIndex={chapterIndex}
      chapterExpanded={chapterExpanded}
      onToggleChapter={() => setChapterExpanded((value) => !value)}
      onCloseChapter={() => setChapterIndex(-1)}
      onChapterNav={changeChapter}
      followExecution={followExecution}
      onToggleFollow={() => setFollowExecution((value) => !value)}
      sourceNames={sourceNames}
      sourceName={sourceName}
      onSourceChange={(name) => {
        if (name !== sourceName) preserveSourceScroll.current = true;
        setSourceName(name);
      }}
      pinned={pinned}
      symbolQuery={symbolQuery}
      onSymbolQueryChange={setSymbolQuery}
      symbolMatches={symbolMatches}
      onJumpSymbol={jumpToSymbol}
      sourcePaneRef={sourcePaneRef}
      onScroll={() => {
        if (sourcePaneRef.current)
          sourceScrollOffsets.current.set(sourceName, sourcePaneRef.current.scrollTop);
      }}
      lines={lines}
      sourceLine={sourceLine}
      jumpLine={jumpLine}
      onJumpLink={(file, line) => navigateToSource(file, line)}
      onFileClick={setSourceName}
      onLoadLab={(file, example) => { setSourceName(file); loadExample(example); }}
      onSourceWord={(word) => { if (cSymbols[word]) jumpToSymbol(word); }}
      symbols={cSymbols}
      symbolPreview={symbolPreview}
      onSymbolClick={inspectSymbol}
      onOpenDefinition={(file, line) => navigateToSource(file, line)}
      onClosePreview={() => { setSymbolPreview(undefined); setMacroTrail([]); }}
      macroTrail={macroTrail}
      onExpandNestedMacro={expandNestedMacro}
      onBack={() => moveInSource(-1)}
      canGoBack={sourceHistory.length > 0}
      onForward={() => moveInSource(1)}
      canGoForward={sourceForward.length > 0}
      activeSymbol={symbolPreview?.name}
      annotations={sourceAnnotations}
      expandedAnnotations={expandedAnnotations}
      onToggleAnnotation={(id) => setExpandedAnnotations((current) =>
        current.includes(id) ? current.filter((item) => item !== id) : [...current, id])}
    />
  </section>;

  const exploreViews = [
    { mode: "compiler", label: "Compiler", description: "Tokens, prototypes and generated bytecode", question: "What code did Lua generate?", active: workspaceMode === "compiler" || (workspaceMode === "workbench" && layoutPreset === "compiler") },
    { mode: "memory", label: "Memory", description: "Object storage, tables and raw bytes", question: "How is this value represented?", active: workspaceMode === "memory" || (workspaceMode === "workbench" && layoutPreset === "table") },
    { mode: "gc", label: "GC", description: "Reachability and collection", question: "What keeps an object alive?", active: workspaceMode === "gc" || (workspaceMode === "workbench" && layoutPreset === "gc") },
    { mode: "reference", label: "Reference", description: "Search the original C implementation", question: "Where does Lua implement this?", active: workspaceMode === "reference" },
  ] as const;
  const activeExploreView = exploreViews.find((view) => view.active);
  const timeline = <ExecutionTimeline
    tracks={timelineTracks}
    cursor={step}
    requested={requestedTimelinePosition}
    running={running}
    hook={microTarget}
    pc={activePc}
    onPc={(target) => {
      if (!decodedRows.some((row) => row.pc === target)) return false;
      setSelectedPc(target);
      setNarrowWorkspaceTab("instructions");
      setMessage(`Selected PC ${target} · execution unchanged`);
      return true;
    }}
    onHook={(target) => {
      setRunning(false);
      cancelPendingTimelineSeek();
      invalidateHistory();
      microTargetRef.current = target;
      workerRef.current?.postMessage({ type: "MICRO_SEEK", target });
    }}
    range={{ start: timelineStart, end: timelineEnd }}
    message={message}
    replayProgress={replayProgress}
    onCancelReplay={cancelPendingTimelineSeek}
    history={{
      earliest: timelineEarliest,
      latest: timelineLatest,
      hasEarlier: timelineEarliest > 0,
      hasLater: timelineLatest < timelineEnd && timelineLatest < maxStep,
    }}
    unavailable={!snapshot ? "No runtime position has been recorded yet." : false}
    onSeek={sharedLinkPreview ? undefined : (position) => {
      setRunning(false);
      seekId.current--;
      pendingTimelineSeekRef.current = position;
      setRequestedTimelinePosition(position);
      setMessage(position > maxStep
        ? `Forward execution to step ${position}…`
        : `Replaying to step ${position}…`);
      if (timelineSeekFrameRef.current) return;
      timelineSeekFrameRef.current = requestAnimationFrame(() => {
        timelineSeekFrameRef.current = 0;
        const target = pendingTimelineSeekRef.current;
        if (target === undefined) return;
        workerRef.current?.postMessage({ type: "SEEK", step: target, requestId: seekId.current, progress: true });
      });
    }}
  />;
  const machineStatus = !engineReady ? "Initializing" : compileDiagnostic ? "Compile error"
    : requestedTimelinePosition !== undefined ? "Replaying"
    : programLoadPending || !snapshot ? "Compiling"
    : running ? "Running"
    : snapshot.status === 2 ? "Runtime error"
    : snapshot.status === 0 ? "Finished"
    : snapshot.step === 0 ? "Ready"
    : "Paused";

  const stepTitle = `Step forward one ${stepUnit === "instruction" ? "VM instruction" : stepUnit === "micro" ? "captured event" : stepUnit === "gc" ? "explicit GC action" : "Lua line"}`;
  const restartButton = <button onClick={commands.restart.run} disabled={commands.restart.disabled} title="Compile and reset the chunk">⟲ Restart</button>;
  const backButton = <button aria-label="Step back" onClick={() => performStep(-1)} disabled={stepDisabled(-1)} title={`Step back one ${stepUnit === "instruction" ? "VM instruction" : stepUnit === "micro" ? "captured event" : stepUnit === "gc" ? "explicit GC action" : "Lua line"}`}>◀</button>;
  const stepUnitSelect = <label className="step-unit-label">
    <select aria-label="Step unit" value={stepUnit} onChange={(event) => setStepUnit(event.target.value as typeof stepUnit)}>
      <option value="instruction">Instruction</option>
      <option value="line">Lua line</option>
      <option value="micro">Captured event</option>
      <option value="gc">GC step</option>
    </select>
  </label>;
  const stepForwardButton = <button aria-label="Step forward" onClick={commands.forward.run} disabled={commands.forward.disabled} title={stepTitle}>Step <span aria-hidden="true">{phoneViewport ? ({instruction:"VM",micro:"event",line:"line",gc:"GC"})[stepUnit] : "→"}</span></button>;
  const stepWarning = stepUnit === "gc" ? <span className="step-unit-warning">explicit GC action</span> : null;
  const nextConceptButton = workspaceMode === "guided" ? <button onClick={() => selectConcept(activeConcept + 1)} disabled={activeConcept >= concepts.length - 1} title="Move through the C implementation concepts for this instruction">Next concept →</button> : null;
  const runButton = <button onClick={commands.run.run} disabled={commands.run.disabled} className="primary-button">{running ? "Pause" : machineStatus === "Paused" ? "Resume" : "Run"}</button>;
  const speedControl = <label className="speed-control">
    <span className="speed-label">Speed {speed} Hz</span>
    <select aria-label="Execution speed" title={`${speed} Hz`} value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
      {[1, 5, 10, 25, 50].map((hz) => <option key={hz} value={hz}>{hz} Hz</option>)}
    </select>
  </label>;
  const phoneTransport = phoneViewport && (workspaceMode === "machine" || workspaceMode === "guided" || workspaceMode === "workbench");
  const phoneOptionsOpen = phoneOptionsRequested && phoneTransport;
  const toggleTheme = () => {
    const next = machineTheme === "dark" ? "light" : "dark";
    setMachineTheme(next);
    try { window.localStorage.setItem(MACHINE_THEME_KEY, next); } catch { /* Optional preference. */ }
  };

  return (
    <main className="app-shell machine-shell" data-machine-theme={machineTheme}
      onScrollCapture={(event) => {
        const element = event.target;
        if (!(element instanceof HTMLElement)) return;
        const entry = inspectionHistoryRef.current[inspectionHistoryIndexRef.current];
        const selector = scrollSelectors.find((item) => element.matches(item));
        if (selector && element.getClientRects().length) {
          const position: [number, number] = [element.scrollLeft, element.scrollTop];
          paneScrollRef.current.set(paneScrollKey(selector), position);
          if (entry) entry.scroll[selector] = position;
        }
      }}
      onKeyDownCapture={(event) => {
        if (event.key === "Escape" && maxInspector && !machineMenu && !document.querySelector("dialog[open],[role=dialog]")) {
          event.preventDefault(); setMaxInspector(false);
        }
      }}>
      <input type="file" hidden accept=".json" ref={importFile} onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void importLocalWorkspace(file);
        event.target.value = "";
      }} />
      <InstructionTools dialog={toolsDialog} row={decodedRows.find((row) => row.pc === activePc)} columns={columns}
        update={setColumns} points={points} toggle={() => togglePc(activePc)} select={selectPc}
        removeAll={() => {
          if (!window.confirm("Remove all source and instruction breakpoints?")) return;
          setSourceBreakpoints([]); setMachineBreakpoints([]); setBreakpoints([]); setDisabledPoints([]);
        }} />
      <header className="toolbar">
        <div className="brand"><span className="brand-mark">L</span><strong>Lua 5.5.1</strong><span className="version">VM</span>
          {import.meta.env.VITE_LAB_STAGE === "preview" && <span className="release-stage-badge" title="Release qualification and owner acceptance are still in progress">PREVIEW</span>}
        </div>
        {(workspaceMode === "map" || workspaceMode === "guided") && <label className="select-label workspace-select">Guide
          <select value={chapterIndex} disabled={Boolean(sharedLinkPreview)} onChange={(event) => changeChapter(Number(event.target.value))}>
            <option value={-1}>Map of Lua</option>
            {chapters.map((item, index) => <option key={item.title} value={index}>Chapter {String(index + 1).padStart(2, "0")} · {item.title}</option>)}
          </select>
        </label>}
        <nav className="main-view-tabs" aria-label="Workspace view">
          <button aria-current={workspaceMode === "machine" ? "page" : undefined} onClick={() => switchView("machine")}>Machine</button>
          <details className="explore-nav" onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
          }} onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }}>
            <summary aria-current={activeExploreView || workspaceMode === "explore" ? "page" : undefined}>
              {activeExploreView ? `Explore · ${activeExploreView.label}` : "Explore"}
            </summary>
            <div className="explore-nav-options">
              {[{ mode: "explore", label: "All tools", description: "Find the right view for your question" } as const, ...exploreViews].map((view) => <button key={view.mode} type="button" onClick={(event) => {
                const disclosure = event.currentTarget.closest("details");
                if (disclosure) {
                  disclosure.open = false;
                  disclosure.querySelector("summary")?.focus();
                }
                switchView(view.mode);
              }}>
                <strong>{view.label}</strong>
                <span>{view.description}</span>
              </button>)}
            </div>
          </details>
          <button aria-current={workspaceMode === "map" || workspaceMode === "guided" ? "page" : undefined} onClick={() => switchView("guide")}>Learn</button>
        </nav>
        {!phoneViewport && <div className="toolbar-controls execution-controls">
          {restartButton}
          {backButton}
          {stepUnitSelect}
          {stepForwardButton}
          {stepWarning}
          {nextConceptButton}
          {runButton}
          {speedControl}
        </div>}
        <div className="toolbar-right">
          {workspaceMode === "workbench" && <select className="layout-preset" aria-label="Layout preset" value={layoutPreset} onChange={(event) => applyLayoutPreset(event.target.value)}>
            <option value="compiler">Layout: Compiler</option>
            <option value="table">Layout: Table &amp; RAM</option>
            <option value="guided">Layout: Guided Reading</option>
            <option value="gc">Layout: GC Focus</option>
            {layoutPreset === "custom" && <option value="custom">Layout: Custom</option>}
          </select>}
           <CommandPalette triggerLabel={phoneViewport ? "More" : "Commands"} commands={[
            { label: "Machine", description: "Edit Lua, step and replay execution", run: () => switchView("machine") },
            { label: "Explore", description: "Browse all investigation tools", run: () => switchView("explore") },
             ...exploreViews.map((view) => ({ label: view.label, description: view.description, run: () => switchView(view.mode) })),
              { label: "Learn", description: "Map of Lua and guided chapters", run: () => switchView("guide") },
              ...Object.entries(commands).filter(([, command]) => !command.disabled).map(([id, command]) =>
                ({ ...command, id, description: `Execution · ${command.keys.join(" / ") || command.label}` })),
              { label: "Reset layout", description: "Restore Machine and workbench pane defaults without clearing investigation data", run: () => {
                setLayoutPreset("default");
                setColWeights([1, 1.28, 1.17]);
                setRowWeights([1, 1]);
                setHistoryHeight(178);
                setMaxInspector(false);
                setConsoleOpen(true);
                setColumns(defaultColumns);
                setHistoryOpen(!phoneViewport);
                setMachineLayoutResetVersion((version) => version + 1);
              } },
              { label: "Inspection back", description: "Return to the previous inspection context without changing execution", run: () => moveInspectionHistory(-1) },
              { label: "Inspection forward", description: "Advance to the next inspection context without changing execution", run: () => moveInspectionHistory(1) },
              { label: "Return live", description: "Restore live execution, thread, frame and object context", run: returnLive },
              { label: "Instruction tools", description: "Breakpoints · columns · copy decoded instruction · follow branch", run: () => toolsDialog.current?.showModal() },
              { label: "Export workspace", description: "Data · save JSON", run: exportLocalWorkspace },
              { label: "Import workspace", description: "Data · preview JSON", run: () => importFile.current?.click() },
              { label: "Clear local workspace", description: "Data · confirm removal", run: clearLocalWorkspace },
              { label: "Show watches", description: "Watches · inspect bindings", run: () => { switchView("machine"); setHistoryOpen(true); setInspectorTab("watches"); } },
               { label: "Share", description: "Copy a link with source, chapter, and VM step", run: () => void shareWorkbench() },
                {
                  label: machineTheme === "dark" ? "Switch to light theme" : "Switch to dark theme",
                  description: "Change the application appearance",
                  run: toggleTheme,
                },
           ]} />
            {!phoneViewport && <button type="button" onClick={toggleTheme}>{machineTheme === "light" ? "Dark theme" : "Light theme"}</button>}
           {!phoneViewport && <button type="button" aria-label="Inspection back" title="Previous inspection context" data-history-version={inspectionHistoryVersion} disabled={inspectionHistoryIndexRef.current <= 0} onClick={() => moveInspectionHistory(-1)}>← Inspect</button>}
           {!phoneViewport && <button type="button" aria-label="Inspection forward" title="Next inspection context" disabled={inspectionHistoryIndexRef.current >= inspectionHistoryRef.current.length - 1} onClick={() => moveInspectionHistory(1)}>Inspect →</button>}
           {!phoneViewport && <button onClick={() => void shareWorkbench()} title="Copy a share link with source, chapter, and VM step">Share</button>}
        </div>
      </header>

      {workspaceMode !== "machine" && timeline}

      {workspaceNotice && <div className="workspace-notice" role="status">{workspaceNotice}<button onClick={() => setWorkspaceNotice(undefined)}>Dismiss</button></div>}
      {savedReplayTarget && step === 0 && !sharedLinkPreview && <div className="shared-link-banner replay-banner" role="status">
        <strong>Saved replay target</strong>
        <span>{savedReplayTarget.view === "guided" && savedReplayTarget.chapterIndex >= 0 ? `Chapter ${savedReplayTarget.chapterIndex + 1} · ` : ""}step {savedReplayTarget.step}. Your text and layout are restored at step 0; nothing has been replayed.</span>
        <button onClick={() => { setPendingReplayStep(savedReplayTarget.step); setSavedReplayTarget(undefined); }} disabled={!engineReady || Boolean(compileDiagnostic)}>Replay to step {savedReplayTarget.step}</button>
        <button onClick={() => setSavedReplayTarget(undefined)}>Dismiss</button>
      </div>}
      {sharedLinkPreview && <div className="shared-link-banner" role="status">
        <strong>Shared example · preview only</strong>
        <span>Code, {sharedLinkPreview.chapter >= 0 ? `Chapter ${String(sharedLinkPreview.chapter + 1).padStart(2, "0")}` : "Sandbox"}, and VM step {sharedLinkPreview.step}. Nothing has run and your saved workspace has not been overwritten. Local notes, answers and drafts are absent.</span>
        <button onClick={leaveSharedLink}>Keep my local workspace</button>
        <button className="primary-button" onClick={activateSharedLink}>Compile and run shared code</button>
      </div>}
      {experimentActive && <div className="experiment-banner" role="status">
        <strong>Experiment draft</strong>
        <span>{chapter ? `Separate from Chapter ${String(chapterIndex + 1).padStart(2, "0")} · ${chapter.title}.` : "Separate from the lesson fixture."} The lesson fixture and its verified evidence are preserved; run controls are limited to the experiment until you return.</span>
        {experimentDrafts.length > 0 && <button onClick={restoreExperimentDraft}>Restore earlier draft ({experimentDrafts.length})</button>}
        {chapterIndex >= 0 && <button onClick={returnToLesson}>Return to lesson</button>}
      </div>}
      {!experimentActive && experimentCode && workspaceMode === "guided" && chapterIndex >= 0 && <div className="experiment-banner experiment-paused" role="status">
        <strong>Saved experiment draft</strong>
        <span>Your earlier edit is preserved separately and is not overwritten by the lesson fixture.</span>
        {experimentDrafts.length > 0 && <button onClick={restoreExperimentDraft}>Restore earlier draft ({experimentDrafts.length})</button>}
        <button onClick={resumeExperiment}>Resume draft</button>
      </div>}

      {workspaceMode === "machine" ? (
        <MachineWorkspace
          className="machine-v2-default"
          ariaLabel="Lua machine workspace"
          areaHeaderActions={{ operation: moreMenuButton("operation"), objects: moreMenuButton("object") }}
          tabIndicators={tabIndicators}
          narrowTab={narrowWorkspaceTab}
          onNarrowTabChange={setNarrowWorkspaceTab}
          maximized={maximizedMachineArea}
          onMaximize={setMaximizedMachineArea}
          resetVersion={machineLayoutResetVersion}
          banner={<><div className="machine-v2-position-strip" role={running ? undefined : "status"}>
            <strong className="machine-status" data-status={machineStatus}>{machineStatus}</strong>
            <span>{liveProto?.name || "main chunk"}</span>
            {snapshot?.event.valid && <><span data-live-line={snapshot.event.line}>line {snapshot.event.line}</span><span>PC {snapshot.event.pc}</span></>}
            {executionThread && <span className="machine-live-thread">{executionThread.isMain ? "thread main" : `thread @0x${executionThread.address.toString(16)}`}</span>}
            <span>Next {snapshot?.event.valid ? opcodeData[snapshot.event.word & 127]?.name ?? "—" : "—"} · last {transition?.opcode ?? "—"} · hook {microTarget} · 100 VM instructions/update</span>
            {inspectionAwayFromExecution && <>
              <span className="machine-v2-inspection-flag">{viewingOtherProto ? `Inspecting prototype ${activeProto?.name || "?"} · live ${liveProto?.name || "main chunk"} PC ${livePc}` : `Inspecting PC ${activePc} · live PC ${livePc}`}</span>
              <button type="button" className="machine-v2-button" onClick={returnToExecution}>Return to execution</button>
            </>}
            {transition?.description && <span className="machine-v2-last-event">{transition.description}</span>}
            {liveSummaryChange && <span className="machine-v2-latest-change">
              {transition?.changesTruncated ? "Captured change" : "Latest change"} · {liveSummaryChange.label} · {formatChangeArrow(liveSummaryChange)}
            </span>}
          </div>{contextInspector}</>}
          editor={machineEditor}
          instructions={() => machineInstructions}
          callsAndRegisters={<MachineFramesPane
            snapshot={snapshot}
            protos={allProtos}
            threads={threads}
            inspectedThread={inspectedThread}
            selectedFrame={frame}
            onFrame={(target) => { setFrame(target); setSelectedRegister(undefined); }}
            onSelectThread={(address) => {
              const thread = threads.find((item) => item.address === address);
              setFrame(undefined);
              setSelectedRegister(undefined);
              inspectThread(thread && !thread.isActive ? address : undefined);
            }}
            onInspectValue={inspectedThread ? undefined : inspectSlot}
            onInspectUpvalue={inspectedThread ? undefined : (address) => selectObjectTarget({ address })}
            onInspectAddress={inspectAddress}
            onPinWatch={inspectedThread ? undefined : pinWatchTarget}
            selectedRegister={selectedRegister}
            highlightedObjectAddress={highlightedObjectAddress}
            closureCaptures={machineVisualClosureCaptures}
            transitions={machineFrameTransitions}
            registerEvidence={liveRegisterEvidence}
          />}
          operation={machineOperation}
          objectMemory={machineObject}
          bottom={<>
            {timeline}
            <div className="inspector-controls">
            <button type="button" className="machine-history-toggle" aria-expanded={historyOpen} aria-controls="machine-history" onClick={() => { setMaxInspector(false); setHistoryOpen((open) => !open); }}>
              {historyOpen ? "Hide history and inspectors" : "Show history and inspectors"}
              {unread > 0 && ` · ${unread} unread`}
            </button>
            {historyOpen && <button aria-pressed={maxInspector} onClick={() => setMaxInspector(!maxInspector)}>
              {maxInspector ? "Restore inspectors" : "Maximize inspectors"}
            </button>}
            </div>
            {historyOpen && !maxInspector && <div
              className="machine-inspector-resizer"
              onDoubleClick={() => setHistoryHeight(178)}
              role="separator"
              aria-label="Resize history and inspector area"
              aria-orientation="horizontal"
              aria-valuemin={120}
              aria-valuemax={520}
              aria-valuenow={historyHeight}
              aria-valuetext={`${historyHeight} pixels`}
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === "Home") {
                  event.preventDefault();
                  setHistoryHeight(178);
                } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                  event.preventDefault();
                  const delta = event.key === "ArrowUp" ? 1 : -1;
                  setHistoryHeight((height) => Math.max(120, Math.min(520, height + delta * (event.shiftKey ? 2 : 16))));
                }
              }}
              onPointerDown={(event) => {
                if (event.button !== 0 || !event.isPrimary) return;
                event.currentTarget.focus();
                event.currentTarget.setPointerCapture(event.pointerId);
                historyResizeRef.current = { pointerId: event.pointerId, startY: event.clientY, height: historyHeight };
              }}
              onPointerMove={(event) => {
                const drag = historyResizeRef.current;
                if (!drag || drag.pointerId !== event.pointerId || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                setHistoryHeight(Math.round(Math.max(120, Math.min(520, drag.height + drag.startY - event.clientY))));
              }}
              onPointerUp={() => { historyResizeRef.current = undefined; }}
              onPointerCancel={() => { historyResizeRef.current = undefined; }}
              title="Drag to resize; use arrow keys for precise adjustment; Enter restores default"
            />}
            <div id="machine-history" data-maximized={maxInspector} hidden={!historyOpen} style={{ "--machine-inspector-height": `${historyHeight}px` } as CSSProperties}>{machineBottom}</div>
          </>}
        />
      ) : workspaceMode === "explore" ? <ExplorePane
        views={exploreViews.map((view) => ({ ...view, open: () => switchView(view.mode) }))}
        onMachine={() => switchView("machine")}
        onLearn={() => switchView("guide")}
      /> : workspaceMode === "reference" ? referencePane : workspaceMode === "map" ? (
        <MapPane
          chapters={chapters}
          completedChecks={Object.entries(checkResponses).filter(([, response]) => response.completed).map(([index]) => Number(index))}
          onOpenChapter={(index, lesson) => openChapter(index, Boolean(lesson))}
          onOpenFile={(file) => {
            setSourceName(file);
            setJumpTarget({ file, line: 1 });
            setWorkspaceMode("guided");
          }}
          hasResume={chapterIndex >= 0 || notes.length > 0}
          onResume={() => switchView(chapterIndex >= 0 ? "guided" : "machine")}
          onExport={exportLocalWorkspace}
          onImport={(file) => void importLocalWorkspace(file)}
          onClear={clearLocalWorkspace}
          traceEvidence={chapterIndex === 5 && code === referenceLessonFixture ? [
            { label: "llex.c token → lparser.c OPR_ADD", file: "llex.c", line: 577, observed: false },
            { label: "lcode.c emits ADD + MMBIN", file: "lcode.c", line: 1515, observed: false },
            { label: "lvm.c fetches and dispatches OP_ADD", file: "lvm.c", line: 1512, observed: completedStops.includes("run-to-add") && Boolean(stopEvidence["run-to-add"]) },
            { label: "lobject.h TValue write → lstate.c stack slot", file: "lobject.h", line: 67, observed: completedStops.includes("step-add") && Boolean(stopEvidence["step-add"]) },
          ] : undefined}
        />
      ) : workspaceMode === "guided" ? (
        <section className="study-grid">
          <section className="pane editor-pane study-program">
            <EditorPane
              code={code}
              breakpoints={sourceBreakpoints}
              onToggleBreakpoint={(line) => setSourceBreakpoints((current) =>
                current.includes(line) ? current.filter((item) => item !== line) : [...current, line])}
              onCodeChange={handleCodeChange}
              activeLine={snapshot?.event.valid ? snapshot.event.line : undefined}
              errorLine={compileErrorLine}
              compileDiagnostic={compileDiagnostic}
              onHoverLine={setHoveredSourceLine}
              onRunShortcut={commands.run.run}
              lines={consoleLines}
              consoleOpen={consoleOpen}
              onToggleConsole={() => setConsoleOpen((value) => !value)}
              onClearConsole={() => setConsoleLines([])}
              consoleRef={consoleRef}
              completion={completion}
            />
            <BytecodePane
              rows={decodedRows}
              activePc={activePc}
              activeProto={activeProto}
              allProtos={allProtos}
              onSelectPc={setSelectedPc}
              onSelectProto={setSelectedProtoAddress}
              highlightedLine={hoveredSourceLine}
              stale={Boolean(compileDiagnostic) && decodedRows.length > 0}
            />
          </section>
          <div className="study-center">
            <SourcePane
              chapter={undefined}
              chapterIndex={chapterIndex}
              chapterExpanded={false}
              onToggleChapter={() => {}}
              onCloseChapter={() => {}}
              onChapterNav={changeChapter}
              followExecution={followExecution}
              onToggleFollow={() => setFollowExecution((value) => !value)}
              sourceNames={sourceNames}
              sourceName={sourceName}
              onSourceChange={(name) => {
                if (name !== sourceName) preserveSourceScroll.current = true;
                setSourceName(name);
              }}
              pinned={pinned}
              symbolQuery={symbolQuery}
              onSymbolQueryChange={setSymbolQuery}
              symbolMatches={symbolMatches}
              onJumpSymbol={jumpToSymbol}
              sourcePaneRef={sourcePaneRef}
              onScroll={() => {
                if (sourcePaneRef.current)
                  sourceScrollOffsets.current.set(sourceName, sourcePaneRef.current.scrollTop);
              }}
              lines={lines}
              sourceLine={sourceLine}
              jumpLine={jumpLine}
              onJumpLink={(file, line) => navigateToSource(file, line)}
              onFileClick={setSourceName}
              onLoadLab={(file, example) => { setSourceName(file); loadExample(example); }}
              onSourceWord={(word) => { if (cSymbols[word]) jumpToSymbol(word); }}
              symbols={cSymbols}
              symbolPreview={symbolPreview}
              onSymbolClick={inspectSymbol}
              onOpenDefinition={(file, line) => navigateToSource(file, line)}
              onClosePreview={() => { setSymbolPreview(undefined); setMacroTrail([]); }}
              macroTrail={macroTrail}
              onExpandNestedMacro={expandNestedMacro}
              onBack={() => moveInSource(-1)}
              canGoBack={sourceHistory.length > 0}
              onForward={() => moveInSource(1)}
              canGoForward={sourceForward.length > 0}
              activeSymbol={symbolPreview?.name}
              annotations={sourceAnnotations}
              expandedAnnotations={expandedAnnotations}
              onToggleAnnotation={(id) => setExpandedAnnotations((current) =>
                current.includes(id) ? current.filter((item) => item !== id) : [...current, id])}
            />
            <GuidePane
              chapter={chapter}
              chapterIndex={chapterIndex}
              sourceName={sourceName}
              sourceLine={jumpLine ?? sourceLine}
              activeProto={activeProto}
              activePc={activePc}
              snapshot={snapshot}
              explanation={instructionExplanation}
              activeTrace={activeTrace}
              concepts={concepts}
              activeConcept={activeConcept}
              onJumpLink={(file, line) => navigateToSource(file, line)}
              onLoadLab={loadExample}
              onOpenChapters={() => changeChapter(chapterIndex >= 0 && chapterIndex < chapters.length - 1 ? chapterIndex + 1 : 0)}
              onSelectConcept={selectConcept}
              lesson={referenceLessonActive ? {
                stops: lessonStops,
                index: Math.min(lessonStopIndex, lessonStops.length - 1),
                completed: completedStops,
                evidence: stopEvidence,
                pending: lessonPending,
                error: lessonError,
                canReverse: lessonContextRef.current.addStep !== undefined && completedStops.includes("complete-return"),
                onSelectStop: selectLessonStop,
                onRunAction: runLessonAction,
                onReverse: reverseLessonToAdd,
                prediction: predictions[activeLessonStop?.id ?? ""] ?? "",
                onPrediction: (value: string) => {
                  const id = lessonStops[Math.min(lessonStopIndex, lessonStops.length - 1)]?.id;
                  if (!id) return;
                  setPredictions((current) => ({ ...current, [id]: value }));
                },
              } : undefined}
              check={chapterCheck}
              checkResponse={checkResponse}
              onCheckResponse={updateCheckResponse}
              onRunCheckExample={startExperiment}
              notes={notes}
              bookmarks={bookmarks}
              onAddNote={addNote}
              onEditNote={editNote}
              onDeleteNote={deleteNote}
              onOpenNote={openNote}
              onAddBookmark={addBookmark}
              onDeleteBookmark={deleteBookmark}
              onOpenBookmark={openBookmark}
              sourceLineAt={(file, line) => sources[file]?.split("\n")[line - 1]}
              onRepairNote={repairNoteAnchor}
              onRepairBookmark={repairBookmarkAnchor}
            />
          </div>
          <section className="pane machine-pane guided-machine" aria-label="Machine state">
            <PaneHeader title="Machine State" subtitle="PC · REGISTERS · CALL STACK" />
            <div className="machine-current">
              {selectedDecoded && instructionExplanation ? <>
                <div className="instruction-title">
                  <code>{selectedDecoded.name}</code>
                  <span>line {selectedInstruction?.line ?? "—"}</span>
                  <span>0x{selectedDecoded.word.toString(16).padStart(8, "0")}</span>
                </div>
                <div className="instruction-expression">{instructionExplanation.expression}</div>
                <p className="instruction-summary">{instructionExplanation.summary}</p>
                <div className="implementation-link">
                  <span>C implementation</span>
                  <button onClick={() => navigateToSource("lvm.c", selectedOpcodeLine ?? (activeTrace?.file === "lvm.c" ? activeTrace.line : 1))}>lvm.c:{selectedOpcodeLine ?? "?"} · {instructionExplanation.cSymbol}</button>
                </div>
              </> : <div className="machine-empty">Select an instruction or step the VM to inspect it.</div>}
            </div>
            <MachineFramesPane
              snapshot={snapshot}
              protos={allProtos}
              onInspectValue={inspectSlot}
              onInspectUpvalue={(address) => selectObjectTarget({ address })}
              onPinWatch={pinWatchTarget}
              selectedRegister={selectedRegister}
              highlightedObjectAddress={highlightedObjectAddress}
              closureCaptures={machineVisualClosureCaptures}
              transitions={machineFrameTransitions}
            />
          </section>
        </section>
      ) : (
      <section
        className="workbench-grid"
        ref={gridRef}
        style={{
          gridTemplateColumns: `${colWeights[0]}fr 5px ${colWeights[1]}fr 5px ${colWeights[2]}fr`,
          gridTemplateRows: `${rowWeights[0]}fr 5px ${rowWeights[1]}fr`,
          gridTemplateAreas: '"editor v1a disasm v2 stack" "h h h h h" "ram v1b source source source"',
        }}
      >
        {splitter("col1", "v1a")}
        {splitter("col1", "v1b")}
        {splitter("col2", "v2")}
        {splitter("row1", "h")}
        <section className="pane editor-pane">
          <div className="pane-tabs editor-view-tabs" role="tablist" aria-label="Editor and compiler views">
            <button role="tab" aria-selected={editorPaneTab === "editor"} className={editorPaneTab === "editor" ? "selected-tab" : ""} onClick={() => setEditorPaneTab("editor")}>Editor</button>
            <button role="tab" aria-selected={editorPaneTab === "compiler"} className={editorPaneTab === "compiler" ? "selected-tab" : ""} onClick={() => setEditorPaneTab("compiler")}>Compiler</button>
            <span className="editor-tab-hint">{editorPaneTab === "editor" ? "Lua input & console" : "llex.c · lparser.c · lcode.c"}</span>
          </div>
          {editorPaneTab === "editor" ? <>
          <EditorPane
            code={code}
            breakpoints={sourceBreakpoints}
            onToggleBreakpoint={(line) => setSourceBreakpoints((current) =>
              current.includes(line) ? current.filter((item) => item !== line) : [...current, line])}
            onCodeChange={handleCodeChange}
            activeLine={snapshot?.event.valid ? snapshot.event.line : undefined}
            errorLine={compileErrorLine}
            compileDiagnostic={compileDiagnostic}
            onHoverLine={setHoveredSourceLine}
            onRunShortcut={commands.run.run}
            lines={consoleLines}
            consoleOpen={consoleOpen}
            onToggleConsole={() => setConsoleOpen((value) => !value)}
            onClearConsole={() => setConsoleLines([])}
            consoleRef={consoleRef}
            completion={completion}
          />
          <div className="pane-footer"><span>Tab indent</span><span>⌘/Ctrl+Enter run</span><span>Lua 5.5</span><span>{code.split("\n").length} lines</span></div>
          </> : <div className="compiler-tab" role="tabpanel" aria-label="Compiler inspection">
          <section className="compiler-timeline">
            <div className="compiler-heading">
              <strong>llex.c · lcode.c · expdesc</strong>
              <span>{compilerTokens.length} tokens · {expdescTraces.length} expression snapshots</span>
            </div>
            {compilerTokens.length > 0 && <div className="token-strip" aria-label="Compiler token stream">
              {compilerTokens.slice(0, 80).map((token, index) => <button
                key={`${token.line}-${token.arg0}-${index}`}
                title={`llex.c:${token.line} · token ${token.arg0}`}
                onClick={() => {
                  setTraceCursor(token.hook);
                }}
              >{token.text ?? token.arg0}</button>)}
              {compilerTokens.length > 80 && <span>+{compilerTokens.length - 80}</span>}
            </div>}
            {expdescTraces.length > 0
              ? <div className="expdesc-list">
                {expdescTraces.slice(-40).map(({ trace, index }) => {
                  const exp = trace.expdesc!;
                  return <button className={`expdesc-row ${trace.hook === traceCursor ? "expdesc-selected" : ""}`} key={`${trace.hook}-${index}`} onClick={() => setTraceCursor(trace.hook)}>
                    <span>{String(index).padStart(4, "0")} · {trace.file}:{trace.line}</span>
                    <strong>{expKinds[exp.kind] ?? `kind ${exp.kind}`}</strong>
                    <span>pc {exp.pc} · R{exp.freereg} · locals {exp.nactvar} · K{exp.nk}</span>
                    <span>{exp.info >= 0 ? `info ${exp.info}` : "payload"} · t:{exp.t} f:{exp.f} · blocks {exp.blockCount}</span>
                  </button>;
                })}
              </div>
              : <div className="compiler-empty">Compile the chunk to capture parser expression states.</div>}
            {activeTrace?.expdesc && <div className="expdesc-detail">
              <strong>{expKinds[activeTrace.expdesc.kind] ?? `kind ${activeTrace.expdesc.kind}`}</strong>
              <span>FuncState depth {activeTrace.expdesc.functionDepth} · pc {activeTrace.expdesc.pc} · freereg {activeTrace.expdesc.freereg} · nactvar {activeTrace.expdesc.nactvar} · nk {activeTrace.expdesc.nk}</span>
              <span>union: info {activeTrace.expdesc.info} · reg {activeTrace.expdesc.regIndex} · var {activeTrace.expdesc.varIndex} · table R{activeTrace.expdesc.tableReg} · index {activeTrace.expdesc.index}</span>
              <span>patch lists: true={activeTrace.expdesc.t}, false={activeTrace.expdesc.f}</span>
              <span className="expdesc-block-chain">BlockCnt chain:
                {activeTrace.expdesc.blocks.length
                  ? activeTrace.expdesc.blocks.map((block, index) => <button key={block.address} title={`BlockCnt ${index} · first label ${block.firstLabel} · first goto ${block.firstGoto}`}
                    onClick={() => setMemoryTarget({ address: block.address, label: "BlockCnt", size: 20 })}>
                    {index ? " → " : " "}@0x{block.address.toString(16)}(act={block.nactvar}, labels={block.firstLabel}, gotos={block.firstGoto}, loop={block.loopState}, up={block.hasUpvalue ? 1 : 0}, tbc={block.insideTbc ? 1 : 0})
                  </button>)
                  : " none"}
              </span>
              {activeTrace.expdesc.kind === 6 && <span>integer {activeTrace.expdesc.integer}</span>}
              {activeTrace.expdesc.kind === 5 && <span>number {String(activeTrace.expdesc.number)}</span>}
              {activeTrace.expdesc.kind === 7 && <span>string {JSON.stringify(activeTrace.expdesc.stringValue)} · @0x{activeTrace.expdesc.stringAddress.toString(16)}</span>}
            </div>}
          </section>
            <div className="pane-footer"><span>single-pass parser</span><span>{compilerTokens.length} tokens</span><span>{expdescTraces.length} expdesc snapshots</span><span>Lua 5.5</span></div>
          </div>}
        </section>

        <section className="pane disasm-pane">
          <PaneHeader title="Prototype & Disassembly" subtitle="BYTECODE · PROTO TREE" actions={allProtos.length > 1 ? <select aria-label="Select function prototype" value={activeProto?.address ?? ""} onChange={(event) => setSelectedProtoAddress(Number(event.target.value))}>{allProtos.map((item, index) => <option value={item.address} key={item.address}>{`${"· ".repeat(item.depth)}${item.name || `Proto ${index}`}`}</option>)}</select> : undefined} />
          {decodedRows.length ? <div className="disassembly-table">
            {compileDiagnostic && <div className="disassembly-stale" role="status">Stale disassembly · retained from the last valid compile until the current error is fixed.</div>}
            <div className="proto-summary">
              <span>{activeProto?.name}</span><span>{activeProto?.instructions.length} instructions</span><span>{activeProto?.maxStack} registers</span><span>{activeProto?.numParams} parameters</span>
            </div>
            <div className="disassembly-heading"><span>BP</span><span>PC</span><span>Line</span><span>Raw Hex</span><span>Opcode</span><span>Operands</span><span>Semantic Annotation</span></div>
            <VirtualDisassembly
              rows={decodedRows}
              activePc={activePc}
              protoAddress={activeProto?.address}
              breakpoints={breakpoints}
              hoveredLine={hoveredSourceLine}
              onSelectRow={(pc) => { setSelectedPc(pc); onSourceFileChange("lvm.c"); }}
              onToggleBreakpoint={(pc) => {
                const bpKey = `${activeProto?.address}:${pc}`;
                setBreakpoints((current) => current.includes(bpKey)
                  ? current.filter((key) => key !== bpKey)
                  : [...current, bpKey]);
              }}
            />
            <details className="proto-metadata">
              <summary>Prototype data · {activeProto?.constants.length ?? 0} constants · {activeProto?.upvalues.length ?? 0} upvalues · {activeProto?.locals.length ?? 0} locals</summary>
              <div className="proto-metadata-grid">
                <section><strong>Constants</strong>{activeProto?.constants.map((constant, index) => <div key={index}><span>K[{index}]</span><code>{constant.tag}</code><span>{String(constant.value)}</span></div>)}</section>
                <section><strong>Upvalues</strong>{activeProto?.upvalues.map((upvalue, index) => <div key={index}><span>U[{index}]</span><code>{upvalue.name || "—"}</code><span>{upvalue.instack ? "stack" : "outer"}[{upvalue.index}] · kind {upvalue.kind}</span></div>)}</section>
                <section><strong>Locals</strong>{activeProto?.locals.map((local, index) => <div key={index}><span>{local.name}</span><code>PC {local.startPc}–{local.endPc}</code></div>)}</section>
              </div>
            </details>
            <section className="symbolic-panel">
              <div className="symbolic-controls">
                <strong>ldebug.c · symbolic register names</strong>
                <label>R
                  <select aria-label="Symbolic register" value={symbolicReg} onChange={(event) => setSymbolicReg(Number(event.target.value))}>
                    {Array.from({ length: activeProto?.maxStack ?? 0 }, (_, index) => <option value={index} key={index}>{index}</option>)}
                  </select>
                </label>
                <button disabled={!activeProto?.instructions.length} onClick={() => {
                  if (!activeProto) return;
                  const lastPc = Math.max(0, Math.min(
                    activePc >= 0 ? activePc : activeProto.instructions.length - 1,
                    activeProto.instructions.length - 1,
                  ));
                  workerRef.current?.postMessage({
                    type: "SYMBOLIC_EXEC",
                    protoAddress: activeProto.address,
                    lastPc,
                    reg: symbolicReg,
                  });
                }}>Trace names</button>
                <span>through PC {activePc >= 0 ? activePc : (activeProto?.instructions.length ?? 1) - 1}</span>
              </div>
              {symbolicTrace?.proto === activeProto?.address && <div className="symbolic-results">
                {symbolicTrace.error
                  ? <div className="inspector-truncated">{symbolicTrace.error}</div>
                  : <>
                    {symbolicTrace.timeline.map((entry) => {
                      const decoded = decodeInstruction(entry.word, opcodeDescriptors);
                      return <button className="symbolic-row" key={entry.pc} onClick={() => setSelectedPc(entry.pc)}>
                        <code>PC {String(entry.pc).padStart(3, "0")}</code>
                        <span>{decoded.name}</span>
                        <span>set by {entry.setPc < 0 ? "—" : `PC ${entry.setPc}`}</span>
                        <strong>{entry.kind}: {entry.name}</strong>
                      </button>;
                    })}
                    {symbolicTrace.truncated && <div className="inspector-truncated">Showing the first {symbolicTrace.shown} symbolic steps.</div>}
                  </>}
              </div>}
            </section>
          </div> : <div className="empty-engine">
            <div className="engine-icon">VM</div>
            <strong>{engineReady ? "Compile and run the chunk" : "Awaiting Lua runtime"}</strong>
            <p>{engineReady ? "The embedded Lua 5.5.1 compiler will produce real Proto bytecode here." : "Bytecode and execution state will appear here when the WebAssembly engine is built."}</p>
            <div className="empty-meta">Source: <code>lopcodes.h</code> · <code>lvm.c</code></div>
          </div>}
          {traces.length > 0 && <div className="trace-strip">
            <div className="section-label">C MICRO-TRACE <span>{traces.length} retained · hooks {traces[0]?.hook ?? traceEarliest}..{traces.at(-1)?.hook ?? "—"} · selected {activeTrace?.hook} · {activeTraceIndex + 1} / {traces.length}</span></div>
            <div className="trace-event-list">
              {recentTraceEvents.map(({ trace, index }) => <button
                className={trace.hook === traceCursor ? "trace-event-selected" : ""}
                key={`${trace.hook}-${index}`}
                title={`${trace.file}:${trace.line} · hook ${trace.hook}`}
                onClick={() => setTraceCursor(trace.hook)}
              >{trace.category}.{trace.name}{trace.diffs?.length ? ` · Δ${trace.diffs.length}` : ""}</button>)}
            </div>
            <div className="trace-detail">
              <button className="trace-step-button" disabled={activeTraceIndex <= 0} onClick={() => setTraceCursor(traces[activeTraceIndex - 1]?.hook ?? traceCursor)}>◀ prev</button>
              <button className="trace-step-button" disabled={activeTraceIndex >= traces.length - 1} onClick={() => setTraceCursor(traces[activeTraceIndex + 1]?.hook ?? traceCursor)}>next ▶</button>
              <strong>{activeTrace?.category}.{activeTrace?.name}</strong>
              <span>hook {activeTrace?.hook} · {activeTrace?.file}:{activeTrace?.line}</span>
              <code>arg0={activeTrace?.arg0} · arg1={activeTrace?.arg1}</code>
            </div>
            {activeTrace?.diffs?.length
              ? <div className="trace-diffs">
                <strong>Observed byte changes <small>(since the prior captured hook across active stack and tracked heap allocations)</small></strong>
                {activeTrace.diffs.map((diff, index) => <button key={`${diff.address}-${index}`}
                  title={`Changed ${diff.length} bytes since hook ${diff.sinceHook}`}
                  onClick={() => {
                    navigateMemory({
                      address: diff.address,
                      label: "hook byte diff",
                      size: diff.length,
                    });
                    setRamView("hex");
                  }}>
                  <code>{diff.region} · @0x{diff.address.toString(16).padStart(8, "0")} · hook {diff.sinceHook} → {activeTrace.hook}</code>
                  <span><del>{diff.oldHex}</del><b>→</b><ins>{diff.newHex}</ins></span>
                </button>)}
                {activeTrace.diffTruncated && <small>Additional changed ranges were omitted.</small>}
              </div>
              : <div className="trace-diff-empty">No tracked heap or active-stack byte changes were observed since the prior hook.</div>}
          </div>}
          <div className="bitfield-placeholder">
            <div className="section-label">INSTRUCTION WORD <span>32 BITS · {selectedDecoded?.format ?? "—"}</span></div>
            {selectedDecoded ? <>
              {(() => {
                const fields = withFieldRanges(selectedDecoded);
                return <>
                  <div className="bit-ribbon segmented" title={`0x${selectedDecoded.word.toString(16).padStart(8, "0")}`}>
                    {fields.map((field) => <div className={`bit-group bit-group-${field.index}`} style={{ flexGrow: field.width, flexBasis: 0 }} key={field.name} title={`${field.name}[${field.high}:${field.shift}] = ${field.signed ?? field.value}`}>
                      <span className="bit-group-name">{field.name}</span>
                      <div className="bit-group-bits">
                        {Array.from({ length: field.width }, (_, index) => {
                          const bit = field.width - 1 - index;
                          const absolute = field.shift + bit;
                          const set = ((selectedDecoded.word >>> absolute) & 1) === 1;
                          return <span key={bit} className={set ? "bit-set" : ""} title={`bit ${absolute} · ${field.name}`}>{(selectedDecoded.word >>> absolute) & 1}</span>;
                        })}
                      </div>
                    </div>)}
                  </div>
                  <div className="bitfield-legend">{fields.map((field) => <span className={`bit-legend bit-group-${field.index}`} key={field.name}>{field.name}[{field.high}:{field.shift}]: {field.signed ?? field.value}</span>)}</div>
                </>;
              })()}
            </> : <>
              <div className="bit-ribbon">{Array.from({ length: 32 }, (_, index) => <span key={index}>·</span>)}</div>
              <div className="bitfield-legend"><span>No instruction selected</span></div>
            </>}
          </div>
        </section>

        <section className="pane stack-pane">
          <PaneHeader title="VM Registers & Stack" subtitle="L->STACK · CALLINFO" />
          <div className="stack-tabs">
            <button className={stackTab === "stack" ? "selected-tab" : ""} onClick={() => setStackTab("stack")}>Unified stack</button>
            <button className={stackTab === "capi" ? "selected-tab" : ""} onClick={() => setStackTab("capi")}>C-API index</button>
          </div>
          {stackTab === "stack" && <>
            {inspectedThread && <div className="stack-view-bar">
              <span>Viewing coroutine @0x{inspectedThread.address.toString(16).padStart(8, "0")}</span>
              <button onClick={() => inspectThread()}>Return to active thread</button>
            </div>}
            {viewSnapshot && <div className="stack-view-bar stack-window-bar">
              <span>
                L-&gt;top {viewSnapshot.stackTopSlot ?? "?"} · ci-&gt;top {viewSnapshot.stackCiTopSlot ?? "?"}
                {" "}· showing {showReservedStack ? `0..${Math.min(stackIncluded, stackCapacity) - 1}` : `0..${Math.max(0, stackDisplayEnd - 1)}`} of {stackCapacity} slots
                {viewSnapshot.stackTruncated ? ` · snapshot capped at ${stackIncluded}` : ""}
              </span>
              {(stackReservedCount > 0 || showReservedStack) && <button aria-expanded={showReservedStack} onClick={() => setShowReservedStack((value) => !value)}>
                {showReservedStack ? "Collapse to active window" : `Show reserved stack (${stackReservedCount})`}
              </button>}
            </div>}
            <div className="stack-table">
              <div className="table-heading"><span>SLOT</span><span>FRAME / REG</span><span>TAG</span><span>VALUE</span></div>
              {viewSnapshot && stackVisibleSlots.length ? stackVisibleSlots.map((slot) => {
                const openUpvalues = viewSnapshot.openUpvalues.filter((upvalue) => upvalue.slot === slot.slot);
                const tbc = viewSnapshot.tbc.find((entry) => entry.slot === slot.slot);
                const callInfo = [...viewSnapshot.callInfos].reverse().find((frame) =>
                  frame.funcSlot === slot.slot ||
                  (slot.slot >= frame.baseSlot && slot.slot < frame.topSlot));
                const slotLabel = callInfo
                  ? slot.slot === callInfo.funcSlot
                    ? `func @0x${callInfo.address.toString(16).slice(-5)}`
                    : `R[${slot.slot - callInfo.baseSlot}]`
                  : slot.slot >= stackDisplayEnd && showReservedStack
                    ? `reserved / ${slot.slot}`
                    : `stack / ${slot.slot}`;
                const frameProto = callInfo ? protoByAddress.get(callInfo.proto) : undefined;
                const localName = callInfo && frameProto && slot.slot >= callInfo.baseSlot
                  ? liveLocalName(frameProto, callInfo.pc, slot.slot - callInfo.baseSlot)
                  : undefined;
                const register = callInfo && slot.slot >= callInfo.baseSlot ? slot.slot - callInfo.baseSlot : -1;
                const isCurrentFrame = callInfo?.current && callInfo.proto === activeProto?.address;
                const registerAccessClass = isCurrentFrame && register >= 0
                  ? selectedRegisterAccess.writes.includes(register)
                    ? " register-write"
                    : selectedRegisterAccess.reads.includes(register) ? " register-read" : ""
                  : "";
                const reservedClass = slot.slot >= stackDisplayEnd ? " stack-reserved" : "";
                return <div data-slot={slot.slot} className={`stack-row ${slot.address === selectedBlock?.address ? "stack-selected" : ""} ${callInfo?.funcSlot === slot.slot ? "stack-frame-start" : ""}${registerAccessClass}${reservedClass}`} key={slot.slot}>
                <span>{String(slot.slot).padStart(3, "0")}</span><span className="stack-location">
                  {slotLabel}{localName ? ` · ${localName}` : ""}
                  {(openUpvalues.length > 0 || tbc) && <small className="stack-wires">
                    {openUpvalues.map((upvalue) => <button key={upvalue.address} title={`Open UpVal @0x${upvalue.address.toString(16)} points to stack slot ${slot.slot}`} onClick={() => {
                      const block = blocks.find((item) => item.address === upvalue.address);
                      if (block) setSelectedBlock(block);
                      setMemoryTarget({ address: upvalue.address, label: "upvalue", size: block?.size ?? abi?.structs.UpVal?.size ?? 32 });
                    }}>UpVal @0x{upvalue.address.toString(16).slice(-5)}</button>)}
                    {tbc && <button className="tbc-wire" title={`To-be-closed stack link delta ${tbc.delta}`} onClick={() => {
                      setMemoryTarget({ address: tbc.address, label: "StackValue / TValue", size: abi?.structs.StackValue?.size ?? 16 });
                    }}>{tbc.dummy ? "TBC dummy" : `TBC Δ${tbc.delta}`}</button>}
                  </small>}
                </span><span>{slot.tag}</span><button className="value-link" onClick={() => {
                  const pointer = typeof slot.value === "string" && slot.value.startsWith("@0x")
                    ? Number.parseInt(slot.value.slice(3), 16)
                    : undefined;
                  const block = pointer === undefined ? undefined : blocks.find((item) => item.address === pointer);
                  if (block) {
                    setSelectedBlock(block);
                    navigateMemory({ address: block.address, label: allocationKind(block.tag, block.size, abi)[0], size: block.size });
                  } else {
                    setSelectedBlock(undefined);
                    navigateMemory({ address: slot.address, label: "StackValue / TValue", size: 16 });
                  }
                  setRamView("struct");
                }}>{typeof slot.value === "string" && slot.value.startsWith("@0x") ? slot.value : String(slot.value)}</button>
              </div>;
              }) : Array.from({ length: 10 }, (_, index) => <div className="stack-row stack-unused" key={index}>
                <span>{String(index).padStart(3, "0")}</span><span>—</span><span>—</span><span>—</span>
              </div>)}
            </div>
            <div className="stack-marker">
              <span>L-&gt;top · {viewSnapshot ? `${viewSnapshot.stack.length} snapshot slots · capacity ${stackCapacity} · ${viewSnapshot.frames} frames` : "Not running"}</span>
              <span>{viewSnapshot ? `${viewSnapshot.openUpvalues.length} open UpVal · ${viewSnapshot.tbc.filter((entry) => !entry.dummy).length} TBC` : ""}</span>
            </div>
          </>}
          {stackTab === "capi" && <div className="capi-panel">
            <div className="capi-controls">
              <label>index <input aria-label="Stack index" value={indexInput} onChange={(event) => setIndexInput(event.target.value)} onKeyDown={(event) => {
                if (event.key === "Enter") resolveIndex(Number(indexInput));
              }} /></label>
              <button onClick={() => resolveIndex(Number(indexInput))}>Resolve</button>
            </div>
            <div className="capi-quick">
              <button onClick={() => resolveIndex(1)}>1</button>
              <button onClick={() => resolveIndex(-1)}>-1</button>
              <button onClick={() => resolveIndex(LUA_REGISTRYINDEX)}>LUA_REGISTRYINDEX</button>
              <button onClick={() => resolveIndex(LUA_UPVALUE1)}>lua_upvalueindex(1)</button>
            </div>
            {indexResult ? <div className="capi-result">
              {indexResult.error
                ? <span className="inspector-truncated">{indexResult.error}</span>
                : <>
                  <strong>index {indexResult.index} → @0x{(indexResult.address ?? 0).toString(16).padStart(8, "0")}{indexResult.syntheticNil ? " · synthetic nil" : ""}</strong>
                  {indexResult.value && <InspectorValue value={indexResult.value} blocks={blocks} onSelect={selectHeapObject} />}
                </>}
            </div> : <div className="capi-hint">Resolve live indices against lapi.c index2value(). Positive, negative, registry, and closure-upvalue pseudo-indices use the real active CallInfo frame.</div>}
          </div>}
        </section>

        <section className="pane ram-pane">
          <PaneHeader title="RAM Map & Struct Inspector" subtitle="WASM LINEAR MEMORY" />
          <div className="ram-controls">
            <button className={ramView === "map" ? "selected-tab" : ""} onClick={() => setRamView("map")}>Heap map</button>
            <button className={ramView === "hex" ? "selected-tab" : ""} onClick={() => setRamView("hex")}>Hex</button>
            <button className={ramView === "struct" ? "selected-tab" : ""} onClick={() => setRamView("struct")}>Struct</button>
            <button disabled={memoryHistory.length === 0} title="Return to the previously inspected pointer" onClick={() => {
              const previous = memoryHistory.at(-1);
              if (!previous) return;
              setMemoryHistory((current) => current.slice(0, -1));
              setMemoryTarget(previous);
            }}>← Back</button>
            <span>{blocks.length} live blocks</span>
          </div>
          {ramView === "map" && <>
            <div className="ram-mode-strip">
              <button className={heapPalette === "type" ? "selected-tab" : ""} onClick={() => setHeapPalette("type")}>By type</button>
              <button className={heapPalette === "gc" ? "selected-tab" : ""} onClick={() => setHeapPalette("gc")}>By GC</button>
              {selectedBlock
                ? <>
                  <button onClick={() => setRamView("hex")}>Hex selected</button>
                  <button onClick={() => setRamView("struct")}>Struct selected</button>
                </>
                : <span>select a tile to inspect</span>}
            </div>
            {gc && <details className="gc-inspector" open>
              <summary>GC · {gc.stateName} · {gc.kindName} · {formatBytes(gc.totalBytes)} · debt {gc.debt}</summary>
              <div className="gc-state-strip" aria-label="Garbage collector state machine">
                {["propagate", "enter-atomic", "atomic", "sweep-allgc", "sweep-finalizable", "sweep-finalizers", "sweep-end", "call-finalizers", "pause"].map((state, index) =>
                  <span key={state} className={gc.state === index ? "gc-state-active" : ""}>{state}</span>)}
              </div>
              <div className="gc-summary">
                <span>marked {gc.marked}</span><span>white 0x{gc.currentwhite.toString(16)}</span>
                <span>sweep cursor @0x{gc.sweepCursor.toString(16).padStart(8, "0")}</span>
                <span>mode {gc.kindName}</span>
              </div>
              <div className="gc-lists">
                {Object.entries(gc.lists).map(([name, list]) => <section key={name}>
                  <strong>{name} <small>{list.count}</small></strong>
                  {(() => {
                    const page = gcListPage?.name === name ? gcListPage : undefined;
                    const objects = page?.objects ?? list.objects;
                    const hasPrevious = page?.hasPrevious ?? false;
                    const hasNext = page?.hasNext ?? list.truncated;
                    const offset = page?.offset ?? 0;
                    return <>
                  <div>{objects.length ? objects.map((object) => <GcObjectLink
                    key={object.address}
                    object={object}
                    blocks={blocks}
                    abi={abi}
                    onSelect={(block, kind, size) => {
                      if (block) setSelectedBlock(block);
                      navigateMemory({ address: object.address, label: kind, size });
                      setRamView("struct");
                    }}
                  />) : <span className="gc-empty">empty</span>}</div>
                  {(hasPrevious || hasNext) && <div className="gc-page-controls">
                    <span>{page ? `objects ${offset + 1}–${offset + page.shown}` : `first ${list.objects.length}`}</span>
                    {hasPrevious && <button onClick={() => workerRef.current?.postMessage({
                      type: "INSPECT_GC_LIST", name, offset: Math.max(0, offset - 32),
                    })}>Previous 32</button>}
                    {hasNext && <button onClick={() => workerRef.current?.postMessage({
                      type: "INSPECT_GC_LIST", name, offset: page ? offset + page.shown : list.objects.length,
                    })}>Next 32</button>}
                  </div>}
                  </>;
                  })()}
                </section>)}
              </div>
              <div className="gc-event-strip">
                <strong>Recent collector hooks</strong>
                {traces.filter((trace) => trace.category === "gc").slice(-8).reverse().map((trace, index) =>
                  <button key={`${trace.step}-${trace.name}-${index}`} title={`${trace.file}:${trace.line} · ${trace.arg0}, ${trace.arg1}`}
                    onClick={() => { setTraceCursor(trace.hook); setSourceName(trace.file); }}>
                    {trace.name} · {trace.arg0} → {trace.arg1}
                  </button>)}
              </div>
            </details>}
            <div className="ram-map" aria-label="Heap allocation map">
              <div className="ram-address">{selectedBlock ? `0x${selectedBlock.address.toString(16).padStart(8, "0")}` : "WASM ADDRESS SPACE"}</div>
              {!allocationLedger.length && <div className="ram-empty">No Lua allocations recorded</div>}
              <HeapCanvas
                blocks={allocationLedger}
                palette={heapPalette}
                abi={abi}
                gcObjects={gcObjectByAddress}
                selected={selectedBlock}
                activeTrace={activeTrace}
                currentStep={step}
                onSelect={(block) => {
                  setSelectedBlock(block);
                  const [kind] = allocationKind(block.tag, block.size, abi);
                  if (block.freed !== 0) {
                    setMessage(`Historical allocation @0x${block.address.toString(16)} was freed at step ${block.freed}; its current bytes may belong to another live block`);
                  }
                  navigateMemory({ address: block.address, label: kind, size: block.size });
                }}
              />
            </div>
            <div className="ram-legend"><span><i className="legend-string" />String / table</span><span><i className="legend-table" />VM objects</span><span><i className="legend-proto" />Auxiliary blocks</span><span><i className="legend-stack" />Stack</span></div>
          </>}
          {ramView === "hex" && <HexViewer
            memoryTarget={memoryTarget}
            memorySize={memorySize}
            focusAddress={hexSelectedAddress ?? memoryTarget?.address ?? 0}
            selectedAddress={hexSelectedAddress}
            {...memoryNavigation}
            onSelectAddress={setHexSelectedAddress}
            scrollPositionRef={hexScrollPositionRef}
            pagesVersion={memoryPagesVersion}
            getPage={getMemoryPage}
            requestPage={requestMemoryPage}
            diffBytesByAddress={diffBytesByAddress}
            fieldRange={memoryTarget && hoveredField ? {
              start: memoryTarget.address + hoveredField.offset,
              end: memoryTarget.address + hoveredField.offset + hoveredField.width,
              label: hoveredField.label,
            } : undefined}
            stepKey={`${snapshot?.step ?? 0}:${memoryRevision}`}
            pointerWidth={abi?.ptrSize}
          />}
          {ramView === "struct" && <div className="hex-view full struct-pane">
            {memoryTarget ? <>
              <div className="hex-meta">{memoryTarget.label} · @0x{memoryTarget.address.toString(16).padStart(8, "0")} · {memoryTarget.size} bytes · ABI pointer width {abi?.ptrSize ?? "?"}</div>
              {memoryTarget.label === "StackValue / TValue" && abi && hexBytes.length >= (abi.structs.TValue?.size ?? 0) && <TValueReadout bytes={hexBytes} abi={abi} />}
              {memoryTarget.label === "table" && abi && selectedBlock && <TableReadout bytes={hexBytes} abi={abi} />}
              {memoryTarget.label === "node" && abi && <NodeReadout bytes={hexBytes} abi={abi} />}
              {memoryTarget.label === "table" && tableInspector && <TableInspector
                data={tableInspector}
                blocks={blocks}
                onSelect={selectHeapObject}
                traces={traces}
                nodeSize={abi?.structs.Node?.size ?? 0}
                arrayOffset={tableArrayOffset}
                nodeOffset={tableNodeOffset}
                onArrayOffset={setTableArrayOffset}
                onNodeOffset={setTableNodeOffset}
              />}
              {memoryTarget.label === "table" && tableInspector && <DeferredDetails className="machine-v2-tables-lab" summary="Tables lab · array/hash evidence">
                <TablesLab inspection={tableInspector} transition={displayedTransition} />
              </DeferredDetails>}
              {memoryTarget.label === "string" && stringInspector && <StringInspector
                data={stringInspector}
                blocks={blocks}
                onSelect={selectHeapObject}
                chainOffset={stringChainOffset}
                onChainOffset={setStringChainOffset}
              />}
              {hoveredField && <div className="hover-hex">
                <strong>{hoveredField.label} · +{hoveredField.offset.toString(16).padStart(2, "0")} · {hoveredField.width} bytes</strong>
                <code>{hexBytes.slice(hoveredField.offset, hoveredField.offset + hoveredField.width).map((byte) => byte.toString(16).padStart(2, "0")).join(" ")}</code>
              </div>}
              {memoryTarget.label !== "StackValue / TValue" && abi && <AllocationStructReadout
                label={memoryTarget.label}
                bytes={hexBytes}
                abi={abi}
                blocks={blocks}
                onHoverField={setHoveredField}
                onPointer={(address, field) => {
                  const block = blocks.find((item) => address >= item.address && address < item.address + item.size);
                  if (!block) return;
                  const fieldName = field.split(".").at(-1);
                  const [blockKind] = allocationKind(block.tag, block.size, abi);
                  const kind = fieldName === "node" ? "node" : blockKind;
                  setSelectedBlock(block);
                  navigateMemory({ address: block.address, label: kind, size: block.size });
                }}
              />}
            </> : <div className="inspector-truncated">Select a heap block or pointer to decode C struct fields.</div>}
          </div>}
        </section>

        <SourcePane
          chapter={chapter}
          chapterIndex={chapterIndex}
          chapterExpanded={chapterExpanded}
          onToggleChapter={() => setChapterExpanded((value) => !value)}
          onCloseChapter={() => setChapterIndex(-1)}
          onChapterNav={changeChapter}
          followExecution={followExecution}
          onToggleFollow={() => setFollowExecution((value) => !value)}
          sourceNames={sourceNames}
          sourceName={sourceName}
          onSourceChange={(name) => {
            if (name !== sourceName) preserveSourceScroll.current = true;
            setSourceName(name);
          }}
          pinned={pinned}
          symbolQuery={symbolQuery}
          onSymbolQueryChange={setSymbolQuery}
          symbolMatches={symbolMatches}
          onJumpSymbol={jumpToSymbol}
          sourcePaneRef={sourcePaneRef}
          onScroll={() => {
            if (sourcePaneRef.current)
              sourceScrollOffsets.current.set(sourceName, sourcePaneRef.current.scrollTop);
          }}
          lines={lines}
          sourceLine={sourceLine}
          jumpLine={jumpLine}
          onJumpLink={(file, line) => { setSourceName(file); setJumpTarget({ file, line }); }}
          onFileClick={setSourceName}
          onLoadLab={(file, example) => { setSourceName(file); setCode(example); setStep(0); }}
          onSourceWord={(word) => { if (cSymbols[word]) jumpToSymbol(word); }}
          symbols={cSymbols}
          symbolPreview={symbolPreview}
          onSymbolClick={inspectSymbol}
          onOpenDefinition={(file, line) => navigateToSource(file, line)}
          onClosePreview={() => { setSymbolPreview(undefined); setMacroTrail([]); }}
          macroTrail={macroTrail}
          onExpandNestedMacro={expandNestedMacro}
          onBack={() => moveInSource(-1)}
          canGoBack={sourceHistory.length > 0}
          onForward={() => moveInSource(1)}
          canGoForward={sourceForward.length > 0}
          activeSymbol={symbolPreview?.name}
          annotations={sourceAnnotations}
          expandedAnnotations={expandedAnnotations}
          onToggleAnnotation={(id) => setExpandedAnnotations((current) =>
            current.includes(id) ? current.filter((item) => item !== id) : [...current, id])}
        />
      </section>
      )}

      {importPreview?.data && <div className="modal-backdrop" role="presentation" onClick={(event) => {
        if (event.target === event.currentTarget) setImportPreview(undefined);
      }}>
        <section className="share-dialog" role="dialog" aria-modal="true" aria-labelledby="import-preview-title">
          <div className="share-dialog-head">
            <div>
              <span>VALIDATED IMPORT · VERSION {importPreview.data.version}</span>
              <h2 id="import-preview-title">Import preview</h2>
            </div>
            <button onClick={() => setImportPreview(undefined)} aria-label="Close import preview">×</button>
          </div>
          <p className="share-scope">Review what will replace your local workspace. Nothing has run and the incoming text will not execute on import. Cancel preserves all existing work.</p>
          <dl className="share-summary">
            <div><dt>Notes</dt><dd>{importPreview.data.notes.length} incoming</dd></div>
            <div><dt>Bookmarks</dt><dd>{importPreview.data.bookmarks.length} incoming</dd></div>
            <div><dt>Check responses</dt><dd>{Object.keys(importPreview.data.checkResponses).length} chapters</dd></div>
            <div><dt>Draft chapters</dt><dd>{Object.keys(importPreview.data.experimentsByChapter).length} with experiments</dd></div>
          </dl>
          <div className="import-preview-body">
            {importPreview.conflicts?.length ? <>
              <strong>Will replace</strong>
              <ul>{importPreview.conflicts.map((conflict, index) => <li key={`${conflict.kind}-${index}`}>{conflict.message}</li>)}</ul>
            </> : <p>No existing notes, drafts or answers conflict with this import.</p>}
            {importPreview.summary?.length ? <><strong>Incoming</strong><ul>{importPreview.summary.map((entry) => <li key={entry}>{entry}</li>)}</ul></> : null}
          </div>
          <div className="share-actions">
            <button onClick={() => setImportPreview(undefined)}>Cancel</button>
            <button className="primary-button" onClick={confirmImport}>Apply imported workspace</button>
          </div>
        </section>
      </div>}
      {sharePreview && <div className="modal-backdrop" role="presentation" onClick={(event) => {
        if (event.target === event.currentTarget) setSharePreview(undefined);
      }}>
        <section className="share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-preview-title">
          <div className="share-dialog-head">
            <div>
              <span>PRIVACY PREVIEW</span>
              <h2 id="share-preview-title">Share preview</h2>
            </div>
            <button onClick={() => setSharePreview(undefined)} aria-label="Close share preview">×</button>
          </div>
          <p className="share-scope">Only the Lua code, chapter and VM step are included. Notes, answers, bookmarks and unrelated drafts are excluded.</p>
          <dl className="share-summary">
            <div><dt>Chapter</dt><dd>{sharePreview.chapter >= 0 ? `${String(sharePreview.chapter + 1).padStart(2, "0")} · ${chapters[sharePreview.chapter]?.title}` : "Sandbox"}</dd></div>
            <div><dt>VM step</dt><dd>{sharePreview.step}</dd></div>
            <div><dt>Local notes</dt><dd>Not included</dd></div>
            <div><dt>Reading-check answers</dt><dd>Not included</dd></div>
          </dl>
          <div className="share-code-preview"><span>CODE TO SHARE</span><pre>{sharePreview.code}</pre></div>
          <div className="share-actions">
            <button onClick={() => setSharePreview(undefined)}>Cancel</button>
            <button className="primary-button" onClick={() => void copyShareLink()}>Copy link</button>
          </div>
        </section>
      </div>}

      {machineMenu && <div role="menu" className="machine-menu"
        ref={(menu) => {
          if (!menu) return;
          menu.style.left = `${Math.max(0, Math.min(machineMenu.x, innerWidth - menu.offsetWidth))}px`;
          menu.style.top = `${Math.max(0, Math.min(machineMenu.y, innerHeight - menu.offsetHeight))}px`;
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) closeMachineMenu(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeMachineMenu(true);
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const buttons = [...event.currentTarget.children] as HTMLElement[];
            const index = buttons.indexOf(document.activeElement as HTMLElement);
            buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
          }
        }}>
        {([
          ...(machineMenu.area === "workspace"
            ? [...[commands.forward, commands.back].map((cmd) => [cmd.label, cmd.run, cmd.disabled]), ["Return live", returnLive]]
            : [["View implementation", machineMenu.area === "operation" ? openTransitionImplementation : openObjectImplementation]]),
          ...(machineMenu.area === "workspace"
            ? []
            : machineMenu.area === "operation"
              ? [["Return to execution", returnToExecution]]
              : [["Inspect object", inspectObject], ["Return to execution", returnToObjectExecution]]),
        ] as Array<[string, () => void, boolean?]>).map(([label, run, disabled], index) => <button key={label} type="button" role="menuitem" aria-disabled={disabled} autoFocus={index === 0} onClick={() => {
          if (disabled) return;
          closeMachineMenu(true);
          run();
        }}>{label}</button>)}
      </div>}

      <footer className="status-bar">
        <span className={`status-dot ${engineReady ? "status-ready" : ""}`} /> <span aria-live={running ? "off" : "polite"}>{message}</span>
        <span className="status-right">{engineReady ? `${activeProto?.instructions.length ?? 0} instructions · ${blocks.length} live blocks` : "No VM"} · source bundle {Object.keys(sources).length} files</span>
      </footer>
      {phoneTransport && <nav className="phone-transport" aria-label="Execution controls">
        {phoneOptionsOpen && <div className="phone-transport-options" id="phone-transport-options">
          {restartButton}
          {stepUnitSelect}
          {stepWarning}
          {speedControl}
          {nextConceptButton}
        </div>}
        <div className="phone-transport-primary">
          {backButton}
          {stepForwardButton}
          {runButton}
          <button type="button" className="phone-transport-toggle" aria-expanded={phoneOptionsOpen} aria-controls="phone-transport-options" onClick={() => setPhoneOptionsOpen((open) => !open)}>Options</button>
        </div>
      </nav>}
    </main>
  );
}

export default App;
