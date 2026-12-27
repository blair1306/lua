export type ChapterCheck = {
  question: string;
  hints: string[];
  answer: string;
  /** A fresh example that changes the relevant condition from the guided fixture. */
  example: string;
  /** Expected values in the exact Lua return interval for runnable checks. */
  expected?: Array<string | number | boolean | null>;
  /** The browser build cannot execute this check's external host path. */
  sourceOnly?: boolean;
};

/** Independent reading checks for all 14 chapters. Answers are hidden until
 *  requested and explicitly cite the source-level mechanism. */
export const chapterChecks: ChapterCheck[] = [
  {
    question: "Explain why a string pattern near-match fails after a capture has already matched.",
    hints: [
      "Inspect the capture bookkeeping and backtracking state in lstrlib.c.",
      "Distinguish the overall match boundary from capture start/end positions.",
    ],
    answer: "In lstrlib.c, match interprets the pattern one item at a time and writes capture start/length into ms->capture. A '(' calls start_capture, which records the current subject pointer and an unfinished length; ')' calls end_capture, which records the length. When a later pattern item fails, match returns NULL and the enclosing quantifier/match caller tries its next alternative. The failed suffix does not commit a completed match; only start_capture/match_capture/end_capture on a path that reaches the end of the pattern contribute captures to push_captures. Locate the failure return and the recursive match caller before explaining the result.",
    example: `local a, b = string.find("aba", "(ab)a")\nlocal c = string.find("abx", "(ab)a")\nreturn a, b, c`,
    expected: [1, 3, null],
  },
  {
    question: "Explain which index changes meaning after a lua_push* call.",
    hints: ["Read index2value in lapi.c.", "Track L->ci->func and base offsets for positive indices."],
    answer: "index2value maps a positive index through the active CallInfo frame: positive idx addresses ci->func.p[idx], anchored at the frame function slot. A push increases L->top.p, so positive indices for pre-existing values keep referring to the same slots while the new value is at the new top. Negative indices are measured from L->top: -1 was the old top, but after one push the same -1 now names the newly pushed value. Locate the top-relative and ci->func-based branches in lapi.c.",
    example: `local a, b = "first", "second"\n-- after one more push, the old top becomes index -2\nlocal n = select("#", a, b)\nreturn n, select(1, a, b), select(-1, a, b)`,
    expected: [2, "first", "second"],
  },
  {
    question: "How can Lua distinguish integer 1 from floating-point 1.0 even when they compare equal numerically?",
    hints: ["Compare LUA_VNUMINT and LUA_VNUMFLT definitions in lobject.h.", "Find the tag tests used before arithmetic."],
    answer: "Each TValue stores a payload union and a tag in tt_. LUA_VNUMINT and LUA_VNUMFLT share base type LUA_TNUMBER, so ttisnumber accepts both, but they have different variant bits. ttisinteger checks the exact LUA_VNUMINT tag and ttisfloat checks LUA_VNUMFLT. Numeric equality can compare payloads across the two forms, while arithmetic dispatch, math.type and serialization inspect the exact tag to choose integer or floating operations. Cite the tag definitions in lobject.h and a test such as ttisinteger.",
    example: `local a = 1\nlocal b = 1.0\nreturn math.type(a), math.type(b), a == b`,
    expected: ["integer", "float", true],
  },
  {
    question: "Which parts of lua_State and global_State does a new coroutine share with its creator?",
    hints: ["Read lstate.c around lua_newthread and stack initialization.", "Separate globals, registry and strings from per-thread stack/CallInfo."],
    answer: "In lstate.c, lua_newthread allocates a fresh lua_State GCObject, initializes its own stack and base CallInfo, then sets its l_G pointer to the creator's global_State. The new thread shares the registry table, string table and cache, GC lists/bookkeeping, metatables and allocator from global_State. It has a separate stack, top, CallInfo chain and status. Locate the l_G assignment and stack_init rather than assuming each coroutine owns an independent heap.",
    example: `local co = coroutine.create(function() return _G.shared end)\n_G.shared = "shared through globals"\nlocal ok, value = coroutine.resume(co)\nreturn ok, value`,
    expected: [true, "shared through globals"],
  },
  {
    question: "Why does changing a Lua literal change the instruction encoding even when the operation stays the same?",
    hints: ["Inspect the OpMode field layouts in lopcodes.h.", "Check why small constants use immediate fields and larger constants use K[] or EXTRAARG."],
    answer: "An instruction is 32 bits with a 7-bit Op and format-dependent fields. Small integer constants fit in a signed immediate field of an ADDI/LOADI-style instruction. A value outside that immediate range must be stored in the Proto constant table and loaded with LOADK or computed with a constant-index opcode; large constant indices exceed the Bx field and add an OP_EXTRAARG word carrying Ax. The opcode, operand field interpretation and possibly word count therefore change even though the abstract operation is still addition. Cite the field widths in lopcodes.h and the emission choice in lcode.c.",
    example: `local function add128(x) return x + 128 end\nlocal function add129(x) return x + 129 end\nreturn add128(42), add129(42)`,
    expected: [170, 171],
  },
  {
    question: "Compare integer addition and __add: when do they follow the same path and when do they diverge?",
    hints: ["Inspect the integer guard in op_arith_aux and the fallback dispatch in lvm.c.", "Check the next PC after OP_ADD in both cases."],
    answer: "In lvm.c, for two integer operands, OP_ADD takes the fast path in op_arith_aux, computes l_addi, writes with setivalue and executes pc++ so the following OP_MMBIN instruction is skipped. If an operand is not an integer (for example a table with __add), the guard fails and OP_ADD leaves the PC at the MMBIN instruction; OP_MMBIN invokes luaT_trybinTM with the operands and event. The returned value alone does not distinguish the path; inspect the arithmetic guard and the actual successor PC.",
    example: `local function add(a, b) return a + b end\nlocal mt = { __add = function() return 31 end }\nlocal other = setmetatable({}, mt)\nlocal a = add(10, 20)\nlocal b = add(other, 1)\nreturn a, b`,
    expected: [30, 31],
  },
  {
    question: "How does an escaping closure keep a local variable alive after its frame returns?",
    hints: ["Follow luaF_findupval in lfunc.c and luaF_closeupval in lfunc.c.", "Watch whether UpVal->u points to the stack or to a closed heap value."],
    answer: "In lfunc.c, when a closure captures a local still on the stack, luaF_findupval links an open UpVal into L->openupval and points its union at the stack slot. On return or scope exit, luaF_closeupval copies the current TValue into the UpVal's closed storage and moves it off the open list; the closure keeps pointing at the UpVal. Later reads therefore see the copied value after the original frame is gone. Cite the open-to-closed transition rather than only closure allocation.",
    example: `local function make()\n  local count = 0\n  return function() count = count + 1; return count end\nend\nlocal f = make()\nreturn f(), f()`,
    expected: [1, 2],
  },
  {
    question: "Why can two equal long strings have different addresses while duplicate short strings usually share one?",
    hints: ["Read internshrstr and luaS_newlstr in lstring.c.", "Check the short-string length threshold and the long-string allocation path."],
    answer: "Short strings up to LUAI_MAXSHORTLEN are interned in global_State's string table strt: luaS_newlstr calls internshrstr, which hashes and probes buckets and returns an existing TString when lengths and bytes match. Longer strings bypass interning; luaS_createlngstrobj allocates a distinct TString whose bytes may be inline in a larger object or in separate/external storage. Equal long strings compare by contents but normally have different addresses. Locate the length test and both constructors in lstring.c.",
    example: `local a = string.rep("x", 64)\nlocal b = string.rep("x", 64)\nlocal c = "short"\nlocal d = "sh" .. "ort"\nreturn a == b, c == d`,
    expected: [true, true],
  },
  {
    question: "Where does a sparse integer key live after a table resize?",
    hints: ["Read luaH_resize and computesizes in ltable.c.", "Separate the array part (dense integer range) from the hash Node array."],
    answer: "ltable.c's rehash counts keys by candidate array size and calls computesizes to choose a power-of-two array size that best holds dense positive integer keys. luaH_resize installs the new array/hash layout, copies surviving array values, and reinserts keys that belong in the hash part into Node slots. A sparse integer key outside the selected array bounds is found by checking the array range first and then searching hash Nodes via its main-position chain. Cite keyinarray, luaH_resize's copy/reinsert steps and luaH_getint's bounds test.",
    example: `local t = { 1, 2, 3 }\nt[1000] = "far"\nt[4] = 4\nreturn #t, t[1000], t[4]`,
    expected: [4, "far", 4],
  },
  {
    question: "Why does assigning an existing key bypass __newindex?",
    hints: ["Read luaV_finishset in lvm.c and luaH_set in ltable.c.", "Check whether __newindex is consulted only when the key is absent."],
    answer: "In lvm.c, the VM first attempts the raw set for a table assignment. luaH_set/luaH_finishset in ltable.c looks up the key and, if it already exists, stores the value directly. Only when the raw assignment cannot proceed does luaV_finishset fetch __newindex and either call it or repeat the assignment on the table it names. An existing key therefore never triggers __newindex. Cite the present-key store and the missing-key fallback.",
    example: `local log = {}\nlocal t = setmetatable({ a = 1 }, {\n  __newindex = function(t, k, v) log[#log + 1] = k; rawset(t, k, v) end\n})\nt.a = 2\nt.b = 3\nreturn t.a, t.b, log[1]`,
    expected: [2, 3, "b"],
  },
  {
    question: "In loadlib.c, which branch handles a module search that fails to find a loader?",
    hints: ["Read findloader and ll_require in loadlib.c.", "Follow the error-message construction path after searching searchers."],
    answer: "In loadlib.c, findloader walks package.searchers in order, calling each with the module name and checking whether it returned a loader plus optional data. A searcher that fails must return a message string (or push a message) that is appended to the error buffer. If all searchers fail, findloader raises an error containing the accumulated messages. ll_require calls findloader only after checking package.loaded. Locate the searcher loop, the failure-message concatenation and the final error call.",
    example: `-- Source-only in the browser build: package/loadlib is not loaded.\nlocal ok, err = pcall(require, "definitely_missing_module_xyz")\nreturn ok, type(err)`,
    sourceOnly: true,
  },
  {
    question: "How does an error message name a missing method field such as 'missing'?",
    hints: ["Read getobjname and findsetreg in ldebug.c.", "Follow the abstract interpretation of the instruction that set the register."],
    answer: "ldebug.c uses findsetreg to scan forward from pc 0 to lastpc, retaining the latest candidate setter that is not hidden behind an unresolved jump target; conditional setter candidates are filtered with filterpc. basicgetobjname then identifies locals, upvalues or a setting opcode. If that does not name the register, getobjname inspects the setter instruction: GETFIELD reads its constant key with kname to return a field name, while SELF returns a method name. varinfo and luaG_typeerror include this description in the error. Cite findsetreg's forward loop, filterpc, and the GETFIELD/SELF branches.",
    example: `local obj = {}\nlocal ok, err = pcall(function() return obj:absent() end)\nreturn ok, type(err), err:find("absent") ~= nil`,
    expected: [false, "string", true],
  },
  {
    question: "Which jump is emitted for the short-circuit path in a and b or c, and what prevents b from being evaluated?",
    hints: ["Read subexpr and luaK_patchlist in lparser.c/lcode.c.", "Trace expdesc jump lists for and/or."],
    answer: "In lparser.c, subexpr calls luaK_infix before and/or and luaK_posfix after the right operand. In lcode.c, for a false constant or false-returning test, luaK_jump/luaK_concat record a pending jump, and luaK_patchlist later patches that jump past the skipped right-hand expression to the merge point. Jump offsets are emitted as instructions; the VM simply skips the instructions that would have evaluated the right operand. A test or constant false condition can also make the parser emit no evaluation path. Cite the jump emission/patch and the destination target.",
    example: `local called = false\nlocal function f() called = true; return "unused" end\nlocal a = false and f() or "fallback"\nreturn a, called`,
    expected: ["fallback", false],
  },
  {
    question: "Why can an object reachable only through a weak value be collected?",
    hints: ["Read traverseweakvalue, clearbyvalues and propagatemark in lgc.c.", "Distinguish strong references from weak keys/values and ephemerons."],
    answer: "In lgc.c, marking starts from roots and traverses only strong references. In a table with weak values, traverseweakvalue marks the keys, metatable and reachable strings but deliberately does not mark the values, so a value referenced only from those weak slots stays white. Atomic/sweep consistency checks clear weak entries whose values are dead, and sweeplist frees white objects. Ephemeron tables use a fixed-point rule instead because a value is live only if its key is live. Cite the weak traversal omission and the clearing/free path.",
    example: `local t = setmetatable({}, { __mode = "v" })\ndo local x = {}; t[1] = x end\ncollectgarbage()\ncollectgarbage()\nreturn t[1] == nil`,
    expected: [true],
  },
];
