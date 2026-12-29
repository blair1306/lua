export type LuaLayer = {
  id: string;
  name: string;
  question: string;
  chapters: number[];
  files: string[];
  entryPoints: string[];
  summary: string;
};

export type LuaConnection = {
  from: string;
  to: string;
  label: string;
  description: string;
};

export const luaLayers: LuaLayer[] = [
  {
    id: "libraries",
    name: "Libraries and embedding",
    question: "How does a C host expose functions and exchange values?",
    chapters: [0, 1, 10],
    files: [
      "linit", "lualib", "lauxlib", "lapi", "lua.h", "lbaselib",
      "lmathlib", "lstrlib", "ltablib", "lutf8lib", "lcorolib",
      "ldblib", "liolib", "loslib", "loadlib",
    ],
    entryPoints: ["luaL_openlibs", "luaL_register", "index2value", "lua_pcallk"],
    summary: "The public C API, auxiliary library, standard library entry points, and host hooks. Every library converts between stack indices and internal TValue slots.",
  },
  {
    id: "loading",
    name: "Loading and compilation",
    question: "How does lua_load turn a stream into a closure?",
    chapters: [12, 4],
    files: [
      "lzio", "lctype", "llex", "lparser", "lcode", "ldump",
      "lundump", "lopcodes", "lopnames",
    ],
    entryPoints: ["lua_load", "luaY_parser", "luaK_code", "luaU_undump"],
    summary: "ZIO streams, the lexer, the single-pass parser and code generator, instruction encoding, and source/binary chunk serialization.",
  },
  {
    id: "execution",
    name: "Execution and debugging",
    question: "How does luaV_execute fetch instructions, change frames, yield, unwind and reconstruct names?",
    chapters: [5, 6, 11],
    files: ["lvm", "ljumptab", "ldo", "ldebug"],
    entryPoints: ["luaV_execute", "luaD_precall", "luaD_poscall", "getobjname"],
    summary: "The register VM loop, call and return protocols, protected execution, coroutines, error unwinding, hooks, and traceback naming.",
  },
  {
    id: "objects",
    name: "Values and objects",
    question: "How do tags, strings, tables, closures and metamethods implement dynamic behavior?",
    chapters: [2, 7, 8, 9, 6],
    files: ["lobject", "lstring", "ltable", "lfunc", "ltm"],
    entryPoints: ["TValue", "luaS_newlstr", "luaH_get", "luaF_newLclosure", "luaT_gettmbyobj"],
    summary: "Tagged values, strings and interning, hybrid array/hash tables, closure and upvalue layout, and metamethod lookup.",
  },
  {
    id: "memory",
    name: "State, allocation and collection",
    question: "What is shared, what is per thread, and how does Lua keep objects alive?",
    chapters: [3, 13],
    files: ["lstate", "lmem", "lgc", "llimits", "luaconf", "lprefix"],
    entryPoints: ["lua_newstate", "luaM_realloc_", "luaC_step", "singlestep"],
    summary: "The per-thread lua_State, shared global_State, allocator glue, and incremental/generational garbage collection.",
  },
];

export const luaConnections: LuaConnection[] = [
  {
    from: "loading",
    to: "execution",
    label: "Proto → luaV_execute",
    description: "The parser finishes a Proto tree; luaD_precall creates a CallInfo frame that points at the closure and its Proto code.",
  },
  {
    from: "execution",
    to: "objects",
    label: "TValue reads / writes",
    description: "VM opcodes decode tagged values in stack slots, call table and string helpers, and write results back with tag-aware setters.",
  },
  {
    from: "objects",
    to: "memory",
    label: "allocation / GC links",
    description: "Strings, tables, closures, protos and threads are collectable GCObjects linked into global_State lists and managed by lgc.c.",
  },
  {
    from: "libraries",
    to: "execution",
    label: "lua_pcallk / index2value",
    description: "C API calls locate stack slots or pseudo-indices and enter Lua through protected calls or continuations.",
  },
  {
    from: "execution",
    to: "libraries",
    label: "return / error values",
    description: "Results and errors become values on the caller's Lua stack, which library functions read through the C API.",
  },
  {
    from: "libraries",
    to: "loading",
    label: "lua_load / require",
    description: "Host libraries feed source or precompiled chunks into lua_load; package loaders resolve and load modules.",
  },
];

export function layerForChapter(chapterIndex: number) {
  return luaLayers.find((layer) => layer.chapters.includes(chapterIndex));
}
