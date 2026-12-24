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
  | { type: "SEEK"; step: number }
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
  | { type: "CANCEL_STOP"; requestId: number };

export type WorkerRequest = WorkerRequestBase & ResponseMeta;

export type LuaCallInfo = {
  address: number;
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

type WorkerResponseBase =
  | { type: "READY"; abi: AbiLayout }
  | { type: "STATE"; status: number; snapshot: LuaSnapshot; proto: LuaProto[]; blocks: LuaBlock[]; traces: LuaTrace[]; traceReset?: boolean; traceTotal?: number; traceEarliest?: number; gc: LuaGcSnapshot; consoleLines?: LuaConsoleLine[]; consoleReset?: boolean; consoleTotal?: number; bytes?: number[]; breakpoint?: boolean; gcResult?: number; gcReverse?: "reversed" | "none" | "unreachable"; memorySize?: number; microTarget?: number; microHit?: boolean; microIncomplete?: boolean; tableInspector?: LuaTableInspection; stringInspector?: LuaStringInspection; symbolic?: LuaSymbolicTrace; gcList?: LuaGcListPage | null }
  | { type: "MEMORY"; bytes: number[]; address: number; length: number; snapshotStep: number; memorySize: number }
  | { type: "INSPECT"; tableInspector?: LuaTableInspection; stringInspector?: LuaStringInspection }
  | { type: "GC_LIST"; gcList: LuaGcListPage | null }
  | { type: "SYMBOLIC"; symbolic: LuaSymbolicTrace }
  | { type: "INDEX"; result: { index: number; valid?: boolean; address?: number; syntheticNil?: boolean; value?: LuaValueEntry; error?: string } }
  | { type: "THREADS"; threads: LuaThreadInfo[] }
  | { type: "THREAD_SNAPSHOT"; address: number; snapshot: LuaSnapshot | null; error?: string }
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
  | { type: "ERROR"; message: string }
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

export type LuaTrace = {
  hook: number;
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
