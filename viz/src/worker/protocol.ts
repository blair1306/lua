/**
 * Metadata attached to worker requests and echoed on worker replies.
 *
 * - `workspaceId`: optional client workspace identifier. Replies echo the
 *   request's `workspaceId` when present, otherwise the worker's `local` id.
 * - `loadGeneration`: monotonically increasing generation incremented by
 *   `LOAD` and `RESET`. Replies echo the request's `loadGeneration` when
 *   present (except that replies produced by `LOAD`/`RESET` itself report the
 *   new generation). Requests carrying a generation older than the current
 *   one are rejected with an `ERROR` (`code: "STALE_LOAD_GENERATION"`) and
 *   are not executed. Requests without metadata remain valid.
 * - `requestId`: optional client correlation id echoed on the reply.
 *
 * Read-only queries (`READ_MEMORY`, `INSPECT`, `INSPECT_OBJECT`,
 * `QUERY_HISTORY`, `GET_THREADS`, `INSPECT_THREAD`, `INSPECT_GC_LIST`,
 * `RESOLVE_INDEX`, `SYMBOLIC_EXEC`) issued while execution is busy are queued
 * FIFO (bounded) and answered once execution is idle, after the final `STATE`.
 * Queued requests from a superseded load generation are discarded with an
 * `ERROR` (`code: "STALE_LOAD_GENERATION"`). Queue overflow replies with
 * `ERROR` (`code: "QUERY_QUEUE_FULL"`, `retryable: true`) without queueing.
 */
export type ResponseMeta = {
  workspaceId?: string;
  loadGeneration?: number;
  requestId?: number;
};

type WorkerRequestBase =
  | { type: "INIT" }
  | { type: "LOAD"; code: string }
  | { type: "STEP"; direction: 1 | -1 }
  | { type: "MICRO_SEEK"; target: number }
  | { type: "SEEK"; step: number; progress?: boolean }
  | { type: "RUN_CHUNK"; count: number; breakpoints?: string[] }
  | { type: "NEXT_LINE"; direction?: 1 | -1 }
  | { type: "GC_STEP"; direction?: 1 | -1 }
  | { type: "RESET" }
  | { type: "SYMBOLIC_EXEC"; protoAddress: number; lastPc: number; reg: number }
  | { type: "RESOLVE_INDEX"; index: number }
  | { type: "GET_THREADS" }
  | { type: "INSPECT_THREAD"; address: number }
  | { type: "INSPECT_GC_LIST"; name: string; offset: number }
  | {
      type: "INSPECT";
      address?: number;
      kind: "table" | "string" | "none";
      arrayOffset?: number;
      nodeOffset?: number;
      chainOffset?: number;
      pageSize?: number;
    }
  | { type: "READ_MEMORY"; address: number; length: number; requestId?: number }
  | {
      type: "RUN_TO_STOP";
      requestId: number;
      stopId: string;
      stop:
        | { kind: "reach-opcode"; opcode: number; protoAddress?: number; occurrence?: number; fromStep?: number }
        | { kind: "step-once"; fromStep?: number }
        | { kind: "complete" };
      maxSteps?: number;
    }
  | { type: "INSPECT_OBJECT"; requestId?: number; address?: number; objectId?: string }
  | {
      type: "QUERY_HISTORY";
      requestId: number;
      scope: "changes" | "events";
      subject?: string | number;
      kind?: string;
      offset: number;
      limit: number;
    }
  | { type: "RUN_UNTIL_CHANGED"; requestId: number; watch: LuaWatch; breakpoints?: string[]; maxSteps?: number }
  | { type: "CANCEL_STOP"; requestId: number }
  | { type: "CANCEL_SEEK" };

export type WorkerRequest = WorkerRequestBase & ResponseMeta;

export type LuaCallInfo = {
  address: number;
  activation?: string;
  funcSlot: number;
  baseSlot: number;
  topSlot: number;
  callstatus: number;
  isLua: boolean;
  current: boolean;
  proto: number;
  pc: number;
};

export type LuaConsoleLine = {
  seq: number;
  step: number;
  stream: string;
  text: string;
};

export type LuaThreadInfo = {
  address: number;
  isMain: boolean;
  isActive: boolean;
  status: number;
  statusName: string;
  stackSlots: number;
  stackCapacity: number;
  frameCount: number;
};

/** Current runtime hook coordinate at the reported verified state. */
type StateResponse = {
  type: "STATE";
  /** Worker-side time from accepting LOAD through complete Proto/disassembly decode. */
  compileMs?: number;
  status: number;
  snapshot: LuaSnapshot;
  /** Sent with the first STATE after a program load; omitted on later states. */
  proto?: LuaProto[];
  blocks: LuaBlock[];
  traces: LuaTrace[];
  timelineEvents?: LuaTimelineEvent[];
  transition?: LuaTransition;
  history?: { earliestStep: number; latestStep: number; changes: number; events: number };
  object?: LuaObjectInspection | null;
  traceReset?: boolean;
  traceTotal?: number;
  traceEarliest?: number;
  gc: LuaGcSnapshot;
  consoleLines?: LuaConsoleLine[];
  consoleReset?: boolean;
  consoleTotal?: number;
  bytes?: number[];
  breakpoint?: boolean;
  gcResult?: number;
  gcReverse?: "reversed" | "none" | "unreachable";
  memorySize?: number;
  /**
   * Runtime hook coordinate (`_viz_get_runtime_hook_total()`) of the current
   * verified state. Compile traces use `runtimeHook: 0` and are excluded.
   * Seeking to `microPosition + 1` stops at the next runtime hook;
   * `microPosition - 1` goes back when positive. Present on every STATE,
   * including after regular stepping and after micro replay stops.
   */
  microPosition?: number;
  /** Requested absolute hook coordinate while a MICRO_SEEK is active. */
  microTarget?: number;
  microHit?: boolean;
  microIncomplete?: boolean;
  tableInspector?: LuaTableInspection;
  stringInspector?: LuaStringInspection;
  symbolic?: LuaSymbolicTrace;
  gcList?: LuaGcListPage | null;
};

type WorkerResponseBase =
  | { type: "READY"; abi: AbiLayout }
  | StateResponse
  | { type: "REPLAY_PROGRESS"; requestedStep: number; currentStep: number; checkpointStep: number }
  | { type: "REPLAY_CANCELLED"; currentStep: number }
  /** `snapshotStep` is the verified execution step at answer time; discard stale pages. */
  | { type: "MEMORY"; bytes: number[]; address: number; length: number; snapshotStep: number; memorySize: number }
  | { type: "INSPECT"; tableInspector?: LuaTableInspection; stringInspector?: LuaStringInspection }
  | { type: "GC_LIST"; gcList: LuaGcListPage | null }
  | { type: "SYMBOLIC"; symbolic: LuaSymbolicTrace }
  | { type: "INDEX"; result: { index: number; valid?: boolean; address?: number; syntheticNil?: boolean; value?: LuaValueEntry; error?: string } }
  | { type: "THREADS"; threads: LuaThreadInfo[] }
  | { type: "THREAD_SNAPSHOT"; address: number; snapshot: LuaSnapshot | null; error?: string }
  | { type: "OBJECT"; object: LuaObjectInspection | null; error?: string; snapshotStep?: number }
  | { type: "HISTORY"; requestId: number; snapshotStep?: number; page: LuaHistoryPage }
  | {
      type: "WATCH_RESULT";
      requestId: number;
      outcome: "changed" | "complete" | "error" | "cancelled" | "exhausted";
      snapshot: LuaSnapshot;
      transition?: LuaTransition;
      change?: LuaChange;
      reason?: string;
      steps: number;
    }
  | {
      type: "STOP_RESULT";
      requestId: number;
      stopId: string;
      outcome: "reached" | "unreached" | "complete" | "error" | "exhausted" | "cancelled" | "diverged";
      snapshot: LuaSnapshot;
      steps: number;
      proto: LuaProto[];
    }
  | { type: "COMPILE_ERROR"; message: string }
  | {
      type: "ERROR";
      message: string;
      /** Machine-readable reason, e.g. "STALE_LOAD_GENERATION" or "QUERY_QUEUE_FULL". */
      code?: string;
      /** True when the client may retry the same query after the current state settles. */
      retryable?: boolean;
    }
  | { type: "ENGINE_ERROR"; message: string };

export type WorkerResponse = WorkerResponseBase & ResponseMeta;

export type LuaSnapshot = {
  step: number;
  status: number;
  result: { count: number; startSlot: number };
  event: { valid: boolean; proto: number; pc: number; word: number; line: number };
  frames: number;
  stackTopSlot?: number;
  stackCiTopSlot?: number;
  stackDisplayEnd?: number;
  stackCapacity?: number;
  stackIncluded?: number;
  stackTruncated?: boolean;
  callInfos: LuaCallInfo[];
  stack: Array<{ slot: number; address: number; tag: string; value: string | number | boolean }>;
  openUpvalues: Array<{ address: number; slot: number; stackAddress: number }>;
  tbc: Array<{ slot: number; address: number; delta: number; dummy: boolean }>;
};

export type LuaProto = {
  name: string;
  address: number;
  depth: number;
  maxStack: number;
  numParams: number;
  isVararg: boolean;
  instructions: Array<{ pc: number; word: number; line: number }>;
  constants: Array<{ tag: string; value: string | number | boolean }>;
  upvalues: Array<{ name: string; instack: number; index: number; kind: number }>;
  locals: Array<{ name: string; startPc: number; endPc: number }>;
  children?: LuaProto[];
};

export type LuaBlock = {
  id?: string;
  address: number;
  size: number;
  tag: number;
  born: number;
  freed: number;
};

export type LuaValueEntry = {
  tag: string;
  tt: number;
  objectAddress: number | null;
  value: string | number | boolean;
  truncated?: boolean;
};

export type LuaTableInspection = {
  address: number;
  flags: number;
  lsizenode: number;
  asize: number;
  nodeCount: number;
  dummyNode: boolean;
  lenhint: number;
  arrayAddress: number;
  nodeAddress: number;
  hasLastfree: boolean;
  limboxAddress: number;
  limboxSize: number;
  lastfreeAddress: number;
  lastfreeIndex: number;
  array: {
    offset: number;
    total: number;
    entries: Array<{ index: number; valueAddress: number; tagAddress: number; value: LuaValueEntry }>;
    shown: number;
    truncated: boolean;
  };
  nodes: {
    offset: number;
    total: number;
    entries: Array<{
      index: number;
      empty: boolean;
      deadKey: boolean;
      mainPosition: number;
      nextDelta: number;
      nextIndex: number | null;
      key: LuaValueEntry | null;
      value: LuaValueEntry | null;
    }>;
    shown: number;
    truncated: boolean;
  };
};

export type LuaStringInspection = {
  address: number;
  seed: number;
  size: number;
  nuse: number;
  selected: LuaStringEntry;
  longKind: string;
  bucket: number | null;
  bucketChainOffset: number;
  bucketChainTotal: number;
  bucketChain: LuaStringEntry[];
  bucketChainShown: number;
  bucketChainTruncated: boolean;
  cache: Array<{
    slot: number;
    address: number;
    selected: boolean;
    string: LuaStringEntry;
  }>;
};

export type LuaStringEntry = {
  address: number;
  hash: number;
  length: number;
  short: boolean;
  contents: string;
  truncated?: boolean;
};

export type LuaSymbolicTrace = {
  proto: number;
  lastPc: number;
  reg: number;
  timeline: Array<{ pc: number; word: number; setPc: number; kind: string; name: string }>;
  shown: number;
  truncated: boolean;
  error?: string;
};

export type LuaTimelineEvent = {
  runtimeHook: number;
  step: number;
  name: string;
  file: string;
  line: number;
};

export type LuaTrace = {
  hook: number;
  runtimeHook?: number;
  step: number;
  category: string;
  name: string;
  file: string;
  line: number;
  subject: number;
  aux: number;
  arg0: number;
  arg1: number;
  text?: string;
  diffs?: Array<{
    address: number;
    sinceHook: number;
    length: number;
    region: "active-stack" | "tracked-object";
    oldHex: string;
    newHex: string;
  }>;
  diffTruncated?: boolean;
  expdesc?: {
    kind: number;
    info: number;
    t: number;
    f: number;
    pc: number;
    freereg: number;
    nactvar: number;
    nk: number;
    functionDepth: number;
    blockCount: number;
    blocks: Array<{
      address: number;
      firstLabel: number;
      firstGoto: number;
      nactvar: number;
      hasUpvalue: boolean;
      loopState: number;
      insideTbc: boolean;
    }>;
    tableReg: number;
    index: number;
    readOnly: boolean;
    keyString: number;
    regIndex: number;
    varIndex: number;
    integer: number;
    number: number | string;
    stringAddress: number;
    stringValue?: string;
  };
  rehash?: {
    oldArray: number;
    oldHash: number;
    newArray: number;
    newHash: number;
    deleted: number;
  };
};

export type LuaGcObject = {
  address: number;
  type: number;
  marked: number;
  color: "white" | "gray" | "black";
  whiteCycle: "current" | "other" | "none";
  age: string;
};

export type LuaGcList = {
  objects: LuaGcObject[];
  count: number;
  truncated: boolean;
};

export type LuaGcListPage = {
  name: string;
  offset: number;
  objects: LuaGcObject[];
  shown: number;
  hasPrevious: boolean;
  hasNext: boolean;
};

export type LuaGcSnapshot = {
  state: number;
  stateName: string;
  kind: number;
  kindName: string;
  totalBytes: number;
  debt: number;
  marked: number;
  currentwhite: number;
  allgcHead: number;
  sweepCursor: number;
  lists: Record<string, LuaGcList>;
} & Record<string, unknown>;

export type AbiLayout = {
  ptrSize: number;
  structs: Record<string, { size: number; fields: Record<string, number>; fieldSizes: Record<string, number> }>;
};

export type LuaObservedValue = {
  tag: string;
  value: string | number | boolean;
  objectId?: string;
  objectAddress?: number;
  truncated?: boolean;
};

export type LuaBranch = {
  label: string;
  outcome: "taken" | "skipped" | "not-reached";
  detail?: string;
  source?: string;
};

export type LuaChange = {
  id: string;
  kind: "register" | "upvalue" | "object" | "frame" | "allocation" | "free" | "binding" | "return" | "gc" | "other";
  label: string;
  subject: string | number;
  thread?: number;
  frameAddress?: number;
  activation?: string;
  register?: number;
  local?: string;
  field?: string;
  objectId?: string;
  before?: LuaObservedValue;
  after?: LuaObservedValue;
};

export type LuaTransition = {
  id: string;
  step: number;
  fromStep: number;
  toStep: number;
  kind: "instruction" | "line" | "run" | "gc" | "micro" | "compile" | "terminal";
  status: number;
  thread: number | null;
  frameAddress: number | null;
  activation: string | null;
  proto: number | null;
  pc: number | null;
  word: number | null;
  opcode: string | null;
  line: number | null;
  operation: "completed" | "called" | "returned" | "yielded" | "errored" | "in-progress" | "terminal";
  operands: Array<{ label: string; register?: number; value: LuaObservedValue }>;
  successor?: { proto: number; pc: number; line: number };
  skipped?: Array<{ proto: number; pc: number; opcode: string; word?: number }>;
  branches: LuaBranch[];
  changes: LuaChange[];
  eventHooks: number[];
  eventHooksTruncated?: boolean;
  changesTruncated?: boolean;
  description: string;
};

export type LuaObjectRef = {
  objectId: string;
  address: number;
  kind: string;
  label: string;
  relationship: "root" | "strong" | "weak" | "ephemeron" | "capture" | "metatable" | "prototype" | "field";
  source?: string;
  value?: LuaObservedValue;
};

export type LuaObjectInspection = {
  objectId: string;
  address: number;
  kind: string;
  label: string;
  value?: LuaObservedValue;
  entries?: Array<{
    key: LuaObservedValue;
    value: LuaObservedValue;
    storage?: "array" | "hash" | "upvalue";
    mainPosition?: number;
    nodeIndex?: number;
  }>;
  references: LuaObjectRef[];
  incoming?: LuaObjectRef[];
  rootPath?: LuaObjectRef[];
  gc?: {
    color?: "white" | "gray" | "black";
    age?: string;
    marked?: number;
    weakMode?: "keys" | "values" | "all" | "ephemeron";
    finalizable?: boolean;
    freedStep?: number;
  };
  truncated?: boolean;
};

export type LuaWatch = {
  kind: "register" | "local" | "upvalue" | "field";
  thread?: number;
  frameAddress?: number;
  activation?: string;
  proto?: number;
  local?: string;
  register?: number;
  objectId?: string;
  objectAddress?: number;
  key?: string | number;
  label?: string;
};

export type LuaHistoryEntry = {
  step: number;
  transitionId?: string;
  change?: LuaChange;
  trace?: LuaTrace;
};

export type LuaHistoryPage = {
  scope: "changes" | "events";
  offset: number;
  total: number;
  entries: LuaHistoryEntry[];
  earliestStep?: number;
  latestStep?: number;
  unavailable?: string;
};
