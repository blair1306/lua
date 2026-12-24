import type { LessonVerification } from "./lesson";

export type InvestigationPassage = {
  file: string;
  line: number;
  title: string;
  question?: string;
  body?: string;
  sourceOnlyReason?: string;
};

export type InvestigationSpec = {
  id: string;
  title: string;
  /** Chapter link index or a custom original-C passage. */
  reads: Array<number | InvestigationPassage>;
  fixture?: string;
  verify?: LessonVerification;
};

const p = (file: string, line: number, title: string): InvestigationPassage => ({ file, line, title });

export const chapterInvestigations: Record<number, InvestigationSpec[]> = {
  0: [
    {
      id: "math-paths", title: "Math paths",
      reads: [0, 2, 6, p("lmathlib.c", 42, "math_sin")],
      fixture: `local sin0 = math.sin(0)
local maxval = math.max(3, 7, 4)
local absInt = math.abs(-42)
local absFloat = math.abs(-42.0)
local ok, err = pcall(math.abs, "bad")
return sin0, maxval, absInt, absFloat, ok, err`,
      verify: { status: 0, resultCount: 6, includes: [0, 7, 42, "false"], typedIncludes: [
        { tag: "number", value: 0 }, { tag: "integer", value: 7 }, { tag: "integer", value: 42 },
        { tag: "number", value: 42 }, { tag: "boolean", value: "false" }], includesText: "number expected" },
    },
    {
      id: "reverse-buffer", title: "Buffer reverse",
      reads: [3, 7, p("lauxlib.c", 624, "luaL_pushresult")],
      fixture: `local short = string.reverse("hello")
local src = string.rep("ab", 300)
local rev = string.reverse(src)
return short, #rev, rev == string.rep("ba", 300), rev:sub(1, 2), rev:sub(-2)`,
      verify: { status: 0, resultCount: 5, includes: ["olleh", 600, "true", "ba"] },
    },
    {
      id: "captures", title: "Anchored capture",
      reads: [5, 4, p("lstrlib.c", 782, "str_find_aux"),
        p("lstrlib.c", 738, "push_captures")],
      fixture: `local ok = string.match("abc:42", "^(%a+):%d+$")
local r1, r2 = string.match("x abc:42", "(%a+):(%d+)")
local miss = string.match("abc:42x", "^(%a+):%d+$")
local s, e = string.find("abc", "bc", 1, true)
return ok, r1, r2, miss, s, e`,
      verify: { status: 0, resultCount: 6, includes: ["abc", "abc", "42", "nil", 2, 3] },
    },
  ],
  1: [
    {
      id: "frame-indices", title: "Frame indices",
      reads: [1, 3, 2],
      fixture: `local function f(a, b, c)
  return a, b, c, select("#", a, b, c)
end
return f("a", "b", "c")`,
      verify: { status: 0, resultCount: 4, includes: ["a", "b", "c", 3] },
    },
    {
      id: "nil-index", title: "Nil and sentinels",
      reads: [2, 3, p("lapi.c", 93, "index2stack")],
      fixture: `local function check(a, b, c)
  return a == nil, b == false, select("#", a, b, c)
end
return check(table.unpack({ nil, false, "x" }, 1, 3))`,
      verify: { status: 0, resultCount: 3, includes: ["true", "true", 3] },
    },
    {
      id: "registry", title: "Registry/upvalues",
      reads: [0, 5, 6, 4],
      fixture: `local function outer()
  local x = 7
  local function inner() return x end
  local co = coroutine.create(inner)
  local ok, value = coroutine.resume(co)
  return ok, value, type(print)
end
return outer()`,
      verify: { status: 0, resultCount: 3, includes: ["true", 7, "function"] },
    },
  ],
  2: [
    {
      id: "constructors", title: "Tagged values",
      reads: [1, 3, 0, 5],
      fixture: `local i, f = 42, 3.14
return i, f, math.type(i), math.type(f), type({})`,
      verify: { status: 0, resultCount: 5, includes: [42, 3.14, "integer", "float", "table"],
        typedIncludes: [{ tag: "integer", value: 42 }, { tag: "number", value: 3.14 }] },
    },
    {
      id: "basic-types", title: "Basic type variants",
      reads: [2, 4],
      fixture: `local co = coroutine.create(function() end)
return type(nil), type(true), type(1), type("s"), type({}), type(print), type(co), math.type(1), math.type(1.0)`,
      verify: { status: 0, resultCount: 9, includes: ["nil", "boolean", "number", "string", "table", "function", "thread", "integer", "float"] },
    },
    {
      id: "stackvalue", title: "StackValue/header",
      reads: [4, 1, 0],
      fixture: `local t = {}
local function f() return t end
return t, f`,
      verify: { status: 0, resultCount: 2, objectPlaceholder: true },
    },
  ],
  3: [
    {
      id: "state-init", title: "State init",
      reads: [4, 2, 3],
      fixture: `local t = {1, 2}
return _G == _ENV, type(_G), t[2]`,
      verify: { status: 0, resultCount: 3, includes: ["true", "table", 2] },
    },
    {
      id: "new-thread", title: "Second thread",
      reads: [5, 0, 1, 2],
      fixture: `local co = coroutine.create(function(value)
  coroutine.yield(value + 1)
  return value + 2
end)
local ok, yielded = coroutine.resume(co, 40)
return ok, yielded`,
      verify: { status: 0, resultCount: 2, includes: ["true", 41] },
    },
    {
      id: "relocation", title: "Relocation/aliasing",
      reads: [1, 2, p("ldo.c", 330, "luaD_reallocstack")],
      fixture: `local t = { v = 1 }
local co = coroutine.create(function()
  local before = t.v
  t.v = 2
  coroutine.yield(t)
  return before, t.v
end)
local _, shared = coroutine.resume(co)
shared.v = 3
local ok, before, after = coroutine.resume(co)
return ok, before, after, t.v == 3`,
      verify: { status: 0, resultCount: 4, includes: ["true", 1, 3, "true"] },
    },
  ],
  4: [
    {
      id: "formats", title: "Formats and fields",
      reads: [0, 1, 2],
      fixture: `local function f(x) return x + 1 end
return f(41)`,
      verify: { status: 0, resultCount: 1, includes: [42] },
    },
    {
      id: "immediate", title: "Immediate/constant",
      reads: [3, 5],
      fixture: `local function add128(x) return x + 128 end
local function add129(x) return x + 129 end
return add128(1), add129(1)`,
      verify: { status: 0, resultCount: 2, includes: [129, 130] },
    },
    {
      id: "extraarg", title: "EXTRAARG/targets",
      reads: [4, 5, p("lcode.c", 308, "luaK_patchlist")],
      fixture: `local function choose(x) return x and 10 or 20 end
return choose(true), choose(false)`,
      verify: { status: 0, resultCount: 2, includes: [10, 20] },
    },
  ],
  5: [
    {
      id: "arithmetic-paths", title: "Arithmetic paths",
      reads: [5, p("lvm.c", 969, "op_arithf_aux"),
        p("ltm.c", 150, "luaT_trybinTM")],
      fixture: `local ints = 7 + 8
local a = 10
local b = 20.0
local mixed = a + b
local mt = { __add = function() return 99 end }
local t = setmetatable({}, mt)
local meta = t + 1
local ok = pcall(function() return {} + {} end)
return ints, mixed, math.type(mixed), meta, ok`,
      verify: { status: 0, resultCount: 5, includes: [15, 30, "float", 99, "false"],
        typedIncludes: [{ tag: "number", value: 30 }] },
    },
    {
      id: "numeric-for", title: "Numeric for loop",
      reads: [1, p("lvm.c", 1837, "OP_FORLOOP"),
        p("lvm.c", 1855, "OP_FORPREP")],
      fixture: `local n = 0
for i = 1, 3 do
  n = n + 1
end
return n`,
      verify: { status: 0, resultCount: 1, includes: [3], typedIncludes: [{ tag: "integer", value: 3 }] },
    },
    {
      id: "dispatch-protect", title: "Dispatch and Protect",
      reads: [0, 1, p("lvm.c", 1204, "luaV_execute dispatch")],
      fixture: `local co = coroutine.create(function()
  local x = 1
  coroutine.yield(x + 1)
  return x + 2
end)
local ok, yielded = coroutine.resume(co)
local ok2, result = coroutine.resume(co)
return ok, yielded, ok2, result`,
      verify: { status: 0, resultCount: 4, includes: ["true", 2, "true", 3] },
    },
  ],
  6: [
    {
      id: "calls-growth", title: "Calls/stack growth",
      reads: [0, 1, 2, p("ldo.c", 671, "luaD_pretailcall")],
      fixture: `local function fact(n)
  if n <= 1 then return 1 end
  return n * fact(n - 1)
end
local function tail(n, acc)
  if n == 0 then return acc end
  return tail(n - 1, acc + n)
end
local function depth(n)
  if n == 0 then return 0 end
  return 1 + depth(n - 1)
end
return fact(5), tail(4, 0), string.reverse("abc"), depth(90)`,
      verify: { status: 0, resultCount: 4, includes: [120, 10, "cba", 90] },
    },
    {
      id: "closures", title: "Escaping closures",
      reads: [6, 7],
      fixture: `local function make()
  local x = 0
  return function() x = x + 1; return x end,
         function() return x end
end
local inc, read = make()
local a = inc()
local b = read()
local c = inc()
local d = read()
return a, b, c, d`,
      verify: { status: 0, resultCount: 4, includes: [1, 1, 2, 2] },
    },
    {
      id: "coroutine", title: "Coroutine suspend",
      reads: [4, 5, p("ldo.c", 918, "resume and unroll")],
      fixture: `local co = coroutine.create(function()
  coroutine.yield(41)
  return 42
end)
local ok1, y = coroutine.resume(co)
local state = coroutine.status(co)
local ok2, r = coroutine.resume(co)
return ok1, y, state, ok2, r`,
      verify: { status: 0, resultCount: 5, includes: ["true", 41, "suspended", "true", 42] },
    },
    {
      id: "pcall-close", title: "Protected close",
      reads: [3, 8],
      fixture: `local log = {}
local mt = { __close = function(o, e) log[#log + 1] = o.name .. ":" .. tostring(e ~= nil) end }
local ok, err = pcall(function()
  local a <close> = setmetatable({ name = "a" }, mt)
  local b <close> = setmetatable({ name = "b" }, mt)
  error("boom")
end)
return ok, log[1], log[2], type(err)`,
      verify: { status: 0, resultCount: 4, includes: ["false", "b:true", "a:true", "string"] },
    },
  ],
  7: [
    {
      id: "interning", title: "Short-string intern",
      reads: [0, 1, 2],
      fixture: `local a = "inter" .. "ned"
local b = table.concat({"inter", "ned"})
local c = string.sub("xinterned", 2)
local l40 = string.rep("a", 40)
local l41 = string.rep("a", 41)
return a == b, b == c, #a, #l40, #l41, l40 == string.rep("a", 40), l41 == string.rep("a", 41)`,
      verify: { status: 0, resultCount: 7, includes: ["true", 8, 40, 41, "true", "true"] },
    },
    {
      id: "api-cache", title: "API cache probes",
      reads: [5, 0, 1],
      fixture: `local a = "abc"
local b = "ab" .. "c"
local c = string.upper("abc"):lower()
return a == b, b == c, type(a)`,
      verify: { status: 0, resultCount: 3, includes: ["true", "true", "string"] },
    },
    {
      id: "long-strings", title: "Long/external strings",
      reads: [3, 4, 1],
      fixture: `local a = string.rep("ab", 32)
local b = string.rep("abab", 16)
local s = string.rep("z", 1000)
return a == b, #a, #s`,
      verify: { status: 0, resultCount: 3, includes: ["true", 64, 1000] },
    },
  ],
  8: [
    {
      id: "array-hash", title: "Array/hash lookup",
      reads: [2, 1, 7],
      fixture: `local t = { 10, 20, label = "v", flag = false }
return t[1], t[2], t[10], t.label, t.flag, t.missing`,
      verify: { status: 0, resultCount: 6, includes: [10, 20, "nil", "v", "false"] },
    },
    {
      id: "limbox", title: "Limbox/collisions",
      reads: [0, 6, 1, p("ltable.c", 52, "Limbox and getlastfree")],
      fixture: `local t = {}
for i = 1, 40 do
  t["k" .. i] = i
end
return #t, t.k1, t.k40`,
      verify: { status: 0, resultCount: 3, includes: [0, 1, 40] },
    },
    {
      id: "rehash", title: "Rehash/sparse keys",
      reads: [5, 4, 6],
      fixture: `local t = {}
t[1000000] = "far"
for i = 1, 32 do
  t[i] = i
end
return t[1], t[32], t[1000000]`,
      verify: { status: 0, resultCount: 3, includes: [1, 32, "far"] },
    },
    {
      id: "iteration", title: "Length/iteration",
      reads: [3, 2],
      fixture: `local t = { 10, 20, 30 }
t[5] = 50
local count, sum = 0, 0
for k, v in pairs(t) do
  count = count + 1
  sum = sum + v
end
return count, sum`,
      verify: { status: 0, resultCount: 2, includes: [4, 110] },
    },
  ],
  9: [
    {
      id: "index", title: "Index delegation",
      reads: [2, 4, 0],
      fixture: `local base = { x = 1 }
local mid = setmetatable({ y = 2 }, { __index = base })
local top = setmetatable({}, { __index = mid })
local fn = setmetatable({}, { __index = function(_, k) return "fn:" .. k end })
local plain = {}
local ok, err = pcall(function()
  local n = 123
  return n.x
end)
return top.x, top.y, plain.missing, fn.hello, ok, type(err)`,
      verify: { status: 0, resultCount: 6, includes: [1, 2, "nil", "fn:hello", "false", "string"] },
    },
    {
      id: "newindex", title: "__newindex assignment",
      reads: [p("lvm.c", 334, "luaV_finishset"), 6],
      fixture: `local log = {}
local t = setmetatable({}, {
  __newindex = function(t, k, v)
    log[#log + 1] = k
    rawset(t, k, v * 2)
  end
})
t.x = 2
rawset(t, "y", 5)
t.z = 3
local target = {}
local proxy = setmetatable({}, { __newindex = target })
proxy.a = 9
local ok = pcall(function()
  local bad = setmetatable({}, { __newindex = 1 })
  bad.q = 1
end)
return t.x, t.y, t.z, #log, target.a, proxy.a, ok`,
      verify: { status: 0, resultCount: 7, includes: [4, 5, 6, 2, 9, 9, "false"] },
    },
    {
      id: "neg-cache", title: "Negative TM cache",
      reads: [1, 6],
      fixture: `local mt = {}
local t = setmetatable({}, mt)
local before = t.added
mt.__index = { added = true }
local after = t.added
return before == nil, after`,
      verify: { status: 0, resultCount: 2, includes: ["true", "true"] },
    },
    {
      id: "mmbin", title: "Binary fallback",
      reads: [5, 3],
      fixture: `local left = setmetatable({}, { __add = function() return 10 end })
local right = setmetatable({}, { __add = function() return 20 end })
local both = setmetatable({}, { __add = function() return 30 end })
local ok = pcall(function() return {} + {} end)
return left + 1, 1 + right, both + both, ok`,
      verify: { status: 0, resultCount: 4, includes: [10, 20, 30, "false"] },
    },
  ],
  10: [
    {
      id: "api-set", title: "API mutation",
      reads: [1, p("lapi.c", 964, "lua_setmetatable")],
      fixture: `local t = {}
local mt = { __index = { hidden = 7 } }
setmetatable(t, mt)
rawset(t, "a", 1)
t.b = 2
return t.hidden, t.a, t.b`,
      verify: { status: 0, resultCount: 3, includes: [7, 1, 2] },
    },
    {
      id: "pairs", title: "pairs and next",
      reads: [0, p("lbaselib.c", 285, "luaB_pairs")],
      fixture: `local t = { "a", "b", x = 3 }
local keys = {}
for k in pairs(t) do keys[#keys + 1] = tostring(k) end
table.sort(keys)
local k2, v2 = next(t, 1)
local custom = setmetatable({}, {
  __pairs = function()
    return function(_, k) if k then return nil end return "s", "v" end, nil, nil
  end
})
local ctx, state, init = pairs(custom)
local pk, pv = ctx(state, init)
return table.concat(keys, ","), k2, v2, pk, pv`,
      verify: { status: 0, resultCount: 5, includes: ["1,2,x", 2, "b", "s", "v"] },
    },
    {
      id: "pcallk", title: "Protected calls",
      reads: [p("lapi.c", 1076, "lua_pcallk"),
        p("ldo.c", 918, "resume and unroll")],
      fixture: `local ok1, v1 = pcall(function() return 10, 20 end)
local ok2, v2 = pcall(function() error("bad") end)
local co = coroutine.create(function()
  coroutine.yield(30)
  return 40
end)
local ok3, y = coroutine.resume(co)
local ok4, r = coroutine.resume(co)
return ok1, v1, v2, ok2, ok3, y, ok4, r`,
      verify: { status: 0, resultCount: 8, includes: ["true", 10, "false", "true", 30, "true", 40], includesText: "bad" },
    },
    {
      id: "libraries", title: "Library setup",
      reads: [
        p("linit.c", 46, "luaL_openselectedlibs"),
        p("lutf8lib.c", 52, "utf8_decode")],
      fixture: `local t = { 3, 1, 2 }
table.sort(t)
local s = utf8.char(0x41, 0xE9)
local cp = utf8.codepoint(s, 2)
return table.concat(t, ","), #s, cp`,
      verify: { status: 0, resultCount: 3, includes: ["1,2,3", 3, 233] },
    },
    {
      id: "host", title: "Host services",
      reads: [2, 3, 4, 5, 6],
    },
  ],
  11: [
    {
      id: "lines", title: "Line metadata/hooks",
      reads: [0, 5],
      fixture: `local total = 0
for i = 1, 3 do
  total = total + i
end
return total`,
      verify: { status: 0, resultCount: 1, includes: [6] },
    },
    {
      id: "error-name", title: "Error field name",
      reads: [3, 4, 2, 1],
      fixture: `local t = {}
return t.missing()`,
      verify: { status: 2, includesText: "field 'missing'" },
    },
    {
      id: "findsetreg", title: "findsetreg scan",
      reads: [1],
      fixture: `local a = 1
local b = a
local function read() return b end
local function viaArg(x) return x end
local t = { b }
return read(), t[1], viaArg(7)`,
      verify: { status: 0, resultCount: 3, includes: [1, 1, 7] },
    },
    {
      id: "debug-api", title: "Debug library API",
      reads: [p("ldblib.c", 150, "db_getinfo")],
    },
  ],
  12: [
    {
      id: "lexer", title: "Streams and tokens",
      reads: [0, 1, 2],
      fixture: `local s = "a\\n\\65\\x42\\u{43}"
local fn = load("local value = 41 return value + 1")
local bad, err = load("local =")
return #s, s:byte(2), s:byte(5), fn(), bad, err:match("near") ~= nil`,
      verify: { status: 0, resultCount: 6, includes: [5, 10, 67, 42, "nil", "true"] },
    },
    {
      id: "codegen", title: "Expression codegen",
      reads: [3, 5],
      fixture: `local called = false
local function f() called = true; return "unused" end
local result = false and f() or "fallback"
return result, called`,
      verify: { status: 0, resultCount: 2, includes: ["fallback", "false"] },
    },
    {
      id: "globals", title: "Globals and varargs",
      reads: [4, p("lparser.c", 1934, "globalstat"),
        p("lparser.c", 1061, "setvararg")],
      fixture: `local function outer(a)
  local x = a
  local function inner(...)
    local n = select("#", ...)
    return x + (select(1, ...) or 0), n
  end
  return inner
end
local f = outer(10)
global gv
gv = 7
local r1, r2 = f(5, 6)
return r1, r2, gv`,
      verify: { status: 0, resultCount: 3, includes: [15, 2, 7] },
    },
    {
      id: "dump", title: "Dump and undump",
      reads: [7, 8],
      fixture: `local function add(a, b) return a + b end
local dumped = string.dump(add)
local loaded, err = load(dumped, nil, "b")
if not loaded then return false, err end
return loaded(20, 22)`,
      verify: { status: 0, resultCount: 1, includes: [42] },
    },
  ],
  13: [
    {
      id: "debt", title: "Allocation debt",
      reads: [0, 1],
      fixture: `local t = {}
for i = 1, 1000 do t[i] = { i } end
return #t`,
      verify: { status: 0, resultCount: 1, includes: [1000] },
    },
    {
      id: "incremental", title: "Incremental cycle",
      reads: [2, 3, 6, 9],
      fixture: `collectgarbage("collect")
local before = collectgarbage("count")
local t = {}
for i = 1, 200 do t[i] = { i } end
t = nil
collectgarbage("step")
local after = collectgarbage("count")
return type(before), type(after), after > 0`,
      verify: { status: 0, resultCount: 3, includes: ["number", "number", "true"] },
    },
    {
      id: "barriers", title: "Write barriers",
      reads: [7, 8],
      fixture: `local keep = {}
collectgarbage("collect")
local t = { x = 1 }
keep[1] = t
local s = "barrier" .. tostring(1)
t.s = s
collectgarbage("step")
return t.s, type(keep[1])`,
      verify: { status: 0, resultCount: 2, includes: ["barrier1", "table"] },
    },
    {
      id: "generational", title: "Generational mode",
      reads: [10, p("lgc.c", 1440, "luaC_changemode")],
      fixture: `local old = {}
local keep = old
old.child = {}
collectgarbage("generational")
collectgarbage("step")
collectgarbage("incremental")
return type(old.child), type(keep)`,
      verify: { status: 0, resultCount: 2, includes: ["table", "table"] },
    },
    {
      id: "weak-final", title: "Weak tables/finalizers",
      reads: [4, 5, 6, p("lgc.c", 968, "GCTM")],
      fixture: `local wv = setmetatable({}, { __mode = "v" })
do local x = {}; wv[1] = x end
collectgarbage("collect")
collectgarbage("collect")
local gone = wv[1] == nil
local strong = {}
wv[2] = strong
collectgarbage("collect")
collectgarbage("collect")
local kept = wv[2] == strong
local eph = setmetatable({}, { __mode = "k" })
local key = {}
eph[key] = "v"
key = nil
collectgarbage("collect")
collectgarbage("collect")
local count = 0
for _ in pairs(eph) do count = count + 1 end
local finalized = false
do
  local obj = setmetatable({}, { __gc = function() finalized = true end })
  obj = nil
end
collectgarbage("collect")
collectgarbage("collect")
return gone, kept, count, finalized`,
      verify: { status: 0, resultCount: 4, includes: ["true", "true", 0, "true"] },
    },
  ],
};
