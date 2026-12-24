export type ChapterLink = {
  file: string;
  line: number;
  label: string;
  /** Concrete question answered by the highlighted source passage. */
  question: string;
  /** Reviewed explanation grounded in the original identifiers at this location. */
  explanation: string;
  hint?: string;
  /** True when the passage is read-only in the browser build. */
  sourceOnly?: boolean;
  reason?: string;
};

export type Chapter = {
  title: string;
  files: string[];
  focus: string;
  lab: string;
  note: string;
  example: string;
  links: ChapterLink[];
};

export const chapters: Chapter[] = [
  {
    title: "Easy library functions",
    files: ["lmathlib.c", "lstrlib.c", "lauxlib.c", "lbaselib.c", "ltablib.c", "lutf8lib.c", "lcorolib.c", "ldblib.c"],
    focus: "Follow library calls from argument checking through buffers, pattern backtracking and returned values.",
    lab: "math.abs(-42) · string.reverse('lua')",
    note: "A standard library entry point receives a lua_State, validates arguments through lauxlib, builds results on the API stack and returns an integer count. Each helper below either reads or writes only that stack window or immutable string bytes.",
    example: `local n = math.abs(-42)\nlocal text = string.reverse("lua")\nreturn n, text`,
    links: [
      {
        file: "lmathlib.c", line: 30, label: "math_abs",
        question: "How does math.abs preserve the distinction between integer and float inputs?",
        explanation: "math_abs selects its branch with lua_isinteger(L, 1). The integer path calls luaL_checkinteger, negates only when the argument is negative and pushes with lua_pushinteger. A non-integer argument goes through luaL_checknumber/lua_pushnumber, so -42 stays an integer while -42.0 stays a float after the sign change. Both branches return 1, the number of results left on the stack.",
        hint: "Compare the integer branch and float branch below the lua_isinteger test.",
      },
      {
        file: "lmathlib.c", line: 80, label: "math_toint",
        question: "When can a Lua number become a Lua integer without rounding?",
        explanation: "math_toint calls lua_tointegerx, which accepts an integer directly and converts a float only when it has an exact integer value. Success pushes the integer and returns 1; failure pushes nil and returns 1, allowing math.toint to report failure without raising an argument error.",
        hint: "Follow the boolean success result from lua_tointegerx.",
      },
      {
        file: "lmathlib.c", line: 248, label: "math_max",
        question: "How does math.max compare heterogeneous numeric arguments?",
        explanation: "math_max checks that at least one argument exists, initialises best = 1, then scans arguments 2..n with lua_compare(L, best, i, LUA_OPLT). Whenever the current argument is greater than the retained index, best changes to i. It pushes the single winning argument's original TValue, preserving its integer or float subtype.",
        hint: "Read the loop bound initialized from lua_gettop and the LUA_OPLT comparison.",
      },
      {
        file: "lstrlib.c", line: 97, label: "str_reverse",
        question: "How is a reversed Lua string built without modifying the source string?",
        explanation: "str_reverse obtains the source bytes and length with luaL_checklstring, reserves a fresh mutable buffer through luaL_buffinitsize, copies bytes from the end toward the beginning, and publishes it with luaL_pushresultsize. The original TString remains unchanged and the result is a new Lua string of the same length.",
        hint: "Track the loop indices writing into the buffer slot after the source read.",
      },
      {
        file: "lstrlib.c", line: 561, label: "match_capture",
        question: "How does a back-reference compare two captures without allocating a substring?",
        explanation: "match_capture resolves capture index l with check_capture, reads its saved start and length from ms->capture, and compares the pattern bytes at s against that recorded span using memcmp. On mismatch it returns NULL so the enclosing match loop can backtrack; on success it returns s advanced by the captured length.",
        hint: "Look at the saved Capture start/length pair and the memcmp failure return.",
      },
      {
        file: "lstrlib.c", line: 572, label: "match",
        question: "How does the pattern matcher preserve capture state when a later item fails?",
        explanation: "match interprets one pattern item at a time. A '(' commits a new start capture and initialises its length; ')' completes it. Quantifiers call max_expand or min_expand, which recursively try longer/shorter repetition counts and return NULL on exhaustion. Because captures and repetitions are re-entered along this call chain, a failure discards positions written by the failed suffix and the caller tries its next alternative.",
        hint: "Follow the switch on *p and the NULL-returning branches that trigger recursion backtracking.",
      },
      {
        file: "lauxlib.c", line: 448, label: "luaL_checkinteger",
        question: "How does the auxiliary library turn a wrong argument into a Lua error?",
        explanation: "luaL_checkinteger calls lua_tointegerx on the requested stack index. If conversion fails, it calls interror, which reports that the value has no integer representation, or luaL_argerror with the function name and argument position. The no-return error path grows the stack through luaL_where/luaL_error rather than returning a sentinel to the library function.",
        hint: "Follow the failed conversion into interror and luaL_argerror.",
      },
      {
        file: "lauxlib.c", line: 577, label: "prepbuffsize",
        question: "Why is a luaL_Buffer represented by userdata and a box userdata?",
        explanation: "A luaL_Buffer starts with bytes inline in B->init and switches to a heap block when growth requires it. prepbuffsize allocates that block through resizebox after placing a separate UBox userdata on the stack with newbox; boxmt gives the box __gc and __close metamethods as a fallback cleanup path. luaL_pushresult shrinks the box, writes the terminator, clears its bsize/box fields, transfers the block to an external string with lua_pushexternalstring, and closes the box slot so ownership is not freed twice.",
        hint: "Compare the inline buffer branch with the newbox branch and read newbuffsize.",
      },
      {
        file: "lbaselib.c", line: 25, label: "luaB_print",
        question: "How does print convert arbitrary arguments to strings?",
        explanation: "luaB_print loops from 1 to n, calls luaL_tolstring for each argument (which honors __tostring), prints tabs between values and a newline at the end, then balances the stack. It uses the real host print callback to emit the assembled text, so library conversion semantics are separate from the output bridge.",
        hint: "Check the order of luaL_tolstring, the separator, and the final lua_settop balance.",
      },
      {
        file: "ltablib.c", line: 344, label: "auxsort",
        question: "How does table.sort use a Lua comparator without reimplementing it in C?",
        explanation: "auxsort partitions a range around a pivot using sort_comp; sort_comp pushes the two array elements and invokes the comparator through lua_call when a comparator was supplied, otherwise uses lua_compare. Partitioning only moves elements via set2/exchange on the table's array range, and recursion handles the smaller segment first to bound stack depth.",
        hint: "Find where sort_comp calls the user function and how partition swaps elements.",
      },
      {
        file: "lutf8lib.c", line: 52, label: "utf8_decode",
        question: "How does UTF-8 decoding validate continuation bytes and codepoint limits?",
        explanation: "utf8_decode reads the lead byte, chooses how many continuation bytes it requires, and accumulates low six-bit groups. It rejects invalid lead bytes, non-continuation bytes and values above the maximum allowed codepoint/surrogate range. In strict mode it also rejects overlong encodings; returning NULL leaves the caller to report the exact offending byte.",
        hint: "Count the continuation bytes and inspect the checks before returning the decoded value.",
      },
      {
        file: "lcorolib.c", line: 33, label: "auxresume",
        question: "How does the coroutine library translate lua_resume's status into Lua results and errors?",
        explanation: "auxresume validates the coroutine stack space, moves arguments from the caller onto the coroutine stack, calls lua_resume and then translates the status. On LUA_OK or LUA_YIELD it moves results back and returns their count; on error it copies the error object to the caller and leaves the coroutine stack in a reportable state for coroutine.close.",
        hint: "Compare the result-moving path with the error object transfer.",
      },
      {
        file: "ldblib.c", line: 150, label: "db_getinfo", sourceOnly: true, reason: "The debug library is not registered by the sandbox bridge in this browser build.",
        question: "How is debug.getinfo assembled from lua_getinfo?",
        explanation: "db_getinfo resolves the target level or function, parses the option string and calls lua_getinfo to fill a lua_Debug. It then builds a result table using settabs* helpers for fields such as source, short_src, currentline and function, and moves active/local lines into array fields. The C structure is the source of truth; the table is only a Lua-facing projection.",
        hint: "Follow how each letter of the options string maps to a lua_Debug field.",
      },
    ],
  },
  {
    title: "The external API",
    files: ["lapi.c", "lua.h", "luaconf.h", "lapi.h"],
    focus: "Resolve stack indices, pseudo-indices and protected calls from the C API into internals.",
    lab: "Resolve positive, negative, registry, and upvalue indices.",
    note: "The C API exposes an indexed view of the active CallInfo's stack. Positive indices are measured from ci->func, negative indices from L->top, and values at or below LUA_REGISTRYINDEX are pseudo-indices that do not name ordinary stack slots.",
    example: `local function read(value)\n  return value\nend\nreturn read("stack value")`,
    links: [
      {
        file: "lua.h", line: 43, label: "LUA_REGISTRYINDEX",
        question: "Why are registry and upvalue indices negative addresses below every real stack slot?",
        explanation: "LUA_REGISTRYINDEX is defined as -(INT_MAX/2 + 1000), and lua_upvalueindex(i) subtracts i from it. These values are far below any possible stack offset from ci->func, so index2value can distinguish pseudo-indices before treating an index as a stack position.",
        hint: "Read the definitions of LUA_REGISTRYINDEX and lua_upvalueindex next to each other.",
      },
      {
        file: "lapi.c", line: 58, label: "index2value",
        question: "How does one function map positive, negative and pseudo-indices to a TValue address?",
        explanation: "index2value first checks if idx is positive. It bounds idx against ci->func.p + idx <= ci->top.p and returns &ci->func.p[idx]; an acceptable slot at or above L->top is absent and resolves to G(L)->nilvalue instead of a live stack value. Negative idx is added to L->top and checked against the active frame. Pseudo-indices below LUA_REGISTRYINDEX are special-cased: LUA_REGISTRYINDEX returns &G(L)->l_registry, while upvalue indices select a CClosure upvalue entry or the nil sentinel. api_check validates these ranges rather than reading unrelated memory.",
        hint: "Branch by the sign of idx and compare the resulting pointer with &L->top.p.",
      },
      {
        file: "lapi.c", line: 179, label: "lua_settop",
        question: "What happens to removed or newly exposed slots in lua_settop?",
        explanation: "lua_settop turns a negative index into a position relative to L->top, validates the new top, fills any newly exposed slots with nil so stale pointers cannot be observed, and moves L->top.p to the new boundary. On shrinking it simply moves the top down; the garbage collector no longer treats the abandoned slots as roots.",
        hint: "Find both the nil-filling loop and the final assignment to L->top.p.",
      },
      {
        file: "lapi.c", line: 268, label: "lua_pushvalue",
        question: "How can pushing a value copy from the stack invalidate a previously computed index?",
        explanation: "lua_pushvalue resolves the source through index2value, reads the TValue copy, ensures stack capacity, then setobj2s writes it at L->top and increments top. Existing positive indices still refer to the same slots because they are anchored at ci->func, while negative indices now address one slot lower than before the push.",
        hint: "Locate api_incr_top and compare the positive and negative index formulas in index2value.",
      },
      {
        file: "lapi.c", line: 1273, label: "lua_next",
        question: "How does lua_next expose the table's array and hash parts as one iteration?",
        explanation: "lua_next reads the key at the top, checks the table, calls luaH_next and adjusts the stack. A nil key starts at array index 0. luaH_next scans the array part first and then hash Nodes; when an entry is found it pushes the key and value for the next call, and when iteration ends it removes the key and returns 0.",
        hint: "Follow luaH_next's switch from the array loop to the Node loop.",
      },
      {
        file: "lapi.c", line: 1076, label: "lua_pcallk",
        question: "How does lua_pcallk handle an error without unwinding arbitrary host frames?",
        explanation: "lua_pcallk resolves an optional error-handler function from errfunc and checks pop/results balance. If k is NULL or the thread cannot yield, it performs a conventional protected luaD_pcall through f_call. Otherwise it installs k/ctx and CIST_YPCALL on the current CallInfo, calls the target with luaD_call while protected by lua_resume, and restores the previous error handler. Called from a yieldable C function, the continuation k receives results after resumption.",
        hint: "Find luaD_pcall and read how the error handler index is resolved before the call.",
      },
      {
        file: "luaconf.h", line: 315, label: "LUA_API",
        question: "Why are public API declarations wrapped in LUA_API and some calls parenthesized?",
        explanation: "LUA_API expands to the platform's export/import decoration and is applied to the public function declarations in lua.h. The parenthesized names such as (lua_gettop) defeat function-like macros of the same name in the caller, ensuring the library's actual declared function is referenced rather than a macro substituted before the declaration is parsed.",
        hint: "Compare LUA_API's export macro with the parenthesized function names in lua.h.",
      },
    ],
  },
  {
    title: "Tagged values",
    files: ["lobject.h", "lobject.c"],
    focus: "Read TValue, tag bits, payload unions, collectable headers and numeric operations.",
    lab: "Inspect nil, numbers, strings, tables, and closures.",
    note: "A TValue is a value payload union plus an 8-bit tag. Bits 0..3 hold the base LUA_T* type, bits 4..5 the variant, and bit 6 marks a collectable object; setters must update tag and payload together.",
    example: `local values = { nil, false, 42, 3.14, "lua", {} }\nreturn values[2], values[3], values[5], values[6]`,
    links: [
      {
        file: "lobject.h", line: 49, label: "Value union",
        question: "Why can a Value hold both an integer and a pointer without changing its size?",
        explanation: "Value is a union of every immediate representation: GCObject pointer, void pointer, Lua C function, lua_Integer, lua_Number and a byte fallback. All members alias the same storage, so the tag alone says which member may be read. In wasm32 pointers are 4 bytes while lua_Integer/lua_Number are 8, making the union 8 bytes before TValue's tag padding.",
        hint: "Inspect the union members and the ABI layout for TValue in the struct inspector.",
      },
      {
        file: "lobject.h", line: 67, label: "TValue",
        question: "How does TValue associate a tag with its payload?",
        explanation: "TValue contains TValuefields, which expands to a Value value_ plus lu_byte tt_. Accessors never inspect a union member before checking tt_: ivalue requires LUA_VNUMINT, fltvalue requires LUA_VNUMFLT, and gcvalue requires a collectable tag. setivalue/setfltvalue write payload and tag in adjacent statements so copied values remain self-describing.",
        hint: "Read the ttis* tests and the setter macros immediately below the struct.",
      },
      {
        file: "lobject.h", line: 314, label: "iscollectable",
        question: "Why does bit 6 mark collectable values instead of using a separate table?",
        explanation: "BIT_ISCOLLECTABLE is OR-ed into tags for strings, tables, closures, userdata and threads. iscollectable tests that single bit, letting generic code decide whether val_(o).gc needs a GC barrier or traversal without decoding the base type. Variants still fit in bits 4..5, so no extra header is needed.",
        hint: "Compare ctb(t) with makevariant and the tag constants around it.",
      },
      {
        file: "lobject.h", line: 337, label: "numeric tags",
        question: "How do LUA_VNUMINT and LUA_VNUMFLT let Lua distinguish equal numbers?",
        explanation: "Both integer and float numbers share base tag LUA_TNUMBER, which ttisnumber checks, but have different variant bits: LUA_VNUMINT versus LUA_VNUMFLT. ttisinteger and ttisfloat require the exact variant tag. Equality may compare numerically across variants, while arithmetic dispatch, math.type and table key canonicalization inspect the exact tag to choose an operation or representation.",
        hint: "Find the makevariant definitions and the three numeric test macros.",
      },
      {
        file: "lobject.h", line: 302, label: "CommonHeader",
        question: "What must every collectable object begin with?",
        explanation: "CommonHeader puts next/tt/marked at offset zero of every GCObject, including TString, Table, Proto, closures, UpVal and lua_State. The collector can therefore advance through arbitrary objects as a GCObject list and update 'marked' without knowing the concrete type; tt identifies the object kind when it is visited or freed.",
        hint: "Compare CommonHeader with the definitions of TString and Table.",
      },
      {
        file: "lobject.c", line: 188, label: "luaO_arith",
        question: "How does luaO_arith separate raw numeric arithmetic from metamethod fallback?",
        explanation: "luaO_arith first calls luaO_rawarith for both operands. If it succeeds the result is already in the destination TValue and no metamethod is consulted. Only when raw arithmetic returns false does luaO_arith call luaT_trybinTM, which attempts string-to-number coercion or looks up the arithmetic event; failure then raises the appropriate operand error.",
        hint: "Follow the boolean result of luaO_rawarith into the string conversion and TM path.",
      },
    ],
  },
  {
    title: "Lua state",
    files: ["lstate.h", "lstate.c"],
    focus: "Distinguish per-thread lua_State from shared global_State and follow stack/frame setup.",
    lab: "Explore the main thread, stack, frames, and global state.",
    note: "Each coroutine owns a lua_State with its stack and CallInfo chain, but all threads point l_G at one global_State. That shared structure holds the registry, string table, GC lists, metatables, allocator context and main thread pointer.",
    example: `local co = coroutine.create(function(value)\n  coroutine.yield(value + 1)\n  return value + 2\nend)\nreturn coroutine.resume(co, 40)`,
    links: [
      {
        file: "lstate.h", line: 187, label: "CallInfo",
        question: "What does a CallInfo record for one active function frame?",
        explanation: "CallInfo stores the function slot (func), the expected result top (top), previous/next links and a union for Lua or C frames. Lua frames use u.l fields such as base, savedpc and trap; C frames use u.c.k and ctx for continuations. callstatus carries status bits (fresh, yieldable, finalizer call, hook yield) used when the frame returns or yields.",
        hint: "Read both union members and list at least three callstatus flags.",
      },
      {
        file: "lstate.h", line: 285, label: "lua_State",
        question: "Which pointers in lua_State move when the stack is reallocated?",
        explanation: "lua_State stores L->stack and L->stack_last as StkIdRel relative references, along with top, ci, base_ci, openupval and tbclist. When the stack grows, luaD_reallocstack relocates the blocks and calls correctstack to adjust every pointer or offset that references a slot; StackValue.tbclist deltas make some forward links relative across the move.",
        hint: "Inspect StkIdRel and where lua_State keeps stack, top, ci and openupval.",
      },
      {
        file: "lstate.h", line: 327, label: "global_State",
        question: "Which resources are shared by every Lua thread?",
        explanation: "global_State holds the allocator function/ud, GC bookkeeping and lists, the string table strt and strcache, the registry table l_registry, metatables mt, fixed TValue constants, seed and warning state, plus mainthread. Threads share these roots and have their own stacks, so interning, GC barriers and registry lookups operate on global_State regardless of the current coroutine.",
        hint: "Locate l_registry, strt, mainth and the GC list heads in global_State.",
      },
      {
        file: "lstate.c", line: 163, label: "stack_init",
        question: "How is a new thread's stack initialized and anchored?",
        explanation: "stack_init allocates the initial stack with luaM_newvector, fills slots with nil, sets L1->stack and stack_last, and creates the base CallInfo. It also places a nil sentinel and anchors the stack's GC references so luaD_reallocstack can grow the block later. The initial top/base_ci layout gives the thread a valid empty frame before any Lua function runs.",
        hint: "Count the reservations in stack_init and identify what base_ci points to.",
      },
      {
        file: "lstate.c", line: 212, label: "f_luaopen",
        question: "In what order are shared and per-thread structures initialized by lua_newstate?",
        explanation: "f_luaopen runs inside luaD_rawrunprotected during lua_newstate. It initializes the main thread stack, creates the registry, initializes the string table and string cache, intern strings for metamethod and lexer names (luaT_init/luaX_init), enables collection and marks the state complete, then calls luai_userstateopen. The library tables themselves are opened later by the host; if an allocation step raises, lua_newstate closes the partially initialized state.",
        hint: "Follow the calls from f_luaopen through init_registry and stack_init.",
      },
      {
        file: "lstate.c", line: 278, label: "lua_newthread",
        question: "How does lua_newthread create a coroutine that shares the caller's globals?",
        explanation: "lua_newthread allocates a new lua_State GCObject, links it into the GC allgc list, initializes its stack and preinit fields, then points its l_G at the caller's global_State. It pushes the new thread onto the caller's stack and returns L1. The new thread shares strt, registry, metatables and GC state but has a fresh stack and CallInfo.",
        hint: "Find the l_G assignment and the stack object pushed back to the caller.",
      },
    ],
  },
  {
    title: "Instruction encoding",
    files: ["lopcodes.h", "lopcodes.c", "lcode.c"],
    focus: "Decode Lua 5.5's 32-bit instruction formats and follow how the code generator emits words.",
    lab: "Decode a selected 32-bit instruction word.",
    note: "All instructions occupy one 32-bit word plus optional EXTRAARG words. The low 7 bits are the opcode; the remaining 25 bits are interpreted according to the instruction's OpMode format, so changing an operand or mode changes the raw word and sometimes adds extra words.",
    example: `local n = 20\nreturn n + 22`,
    links: [
      {
        file: "lopcodes.h", line: 19, label: "OpMode bit layout",
        question: "Why does the opcode sit in the low bits of every instruction format?",
        explanation: "GET_OPCODE extracts the low SIZE_OP (7) bits and GETARG_A the next 8 bits, regardless of format. Each OpMode declares which fields exist and how many bits they use: iABC packs C/B/k/A, ivABC uses variable-width vB/vC, iABx/iAsBx use Bx, iAx uses Ax, and isJ uses signed sJ. Keeping Op fixed lets the dispatch loop decode the operation before knowing the layout of its operands.",
        hint: "Compare the POS_* and SIZE_* constants with GET_OPCODE and each GETARG_* macro.",
      },
      {
        file: "lopcodes.h", line: 231, label: "OpCode enum",
        question: "What metadata does the OpCode enum and its companion table provide?",
        explanation: "The enum assigns stable numeric opcodes and the luaP_opmodes/luaP_opnames tables describe each one's OpMode, test flag, set-A flag and name. The compiler uses opmodes to reserve or free registers and determine whether an instruction writes A; the debugger uses names and modes to decode words and annotate effects.",
        hint: "Use the generated 85-opcode table and compare one row with its enum entry and lopcodes.c data.",
      },
      {
        file: "lopcodes.c", line: 16, label: "opmode",
        question: "How does lopcodes.c bind metadata to each opcode index?",
        explanation: "The opmode macro initializes an OpMode entry with an encoded instruction format, test/set-A flags and the mnemonic in luaP_opmodes. The enum order and the table rows must stay in lockstep because C indexes the table by the enum value; a mismatch would make register allocation and the disassembler disagree about an instruction's operands.",
        hint: "Check the macro fields and compare the first few entries with the OpCode enum order.",
      },
      {
        file: "lcode.c", line: 399, label: "luaK_codeABCk",
        question: "How are A, B, C and the k flag packed into an instruction word?",
        explanation: "luaK_codeABCk calls CREATE_ABCk, which shifts A, B, C and k into their fixed positions and ORs the OpCode in the low bits. The resulting Instruction goes to luaK_code, which appends it to Proto->code and calculates the line number. For formats with different ranges the generator calls luaK_codeABx, luaK_codevABCk or codesJ instead.",
        hint: "Read CREATE_ABCk in lopcodes.h and follow luaK_code's append and lineinfo updates.",
      },
      {
        file: "lcode.c", line: 450, label: "codeextraarg",
        question: "When does a constant operand require an additional instruction word?",
        explanation: "Bx in iABx is 17 bits, so luaK_codek switches to EXTRAARG when the constant index exceeds the largest Bx. codeextraarg emits a second instruction whose Ax field carries the upper index, then the caller uses the sequence. The extra word is not an independent opcode semantically; decode it together with its preceding instruction and account for both PCs when computing jumps.",
        hint: "Find the index threshold in codeextraarg and where luaK_codek emits the two words.",
      },
      {
        file: "lcode.c", line: 384, label: "luaK_code",
        question: "What bookkeeping accompanies every emitted instruction?",
        explanation: "luaK_code grows Proto->code if needed, stores the Instruction at index fs->pc, records the current source line into lineinfo/abslineinfo through savelineinfo, increments pc and updates the maximum register count. The emitted word and its line metadata are therefore appended together; the VM later maps a PC back to a Lua line rather than storing line numbers in the word itself.",
        hint: "Read the code growth, savelineinfo call and fs->pc increment.",
      },
    ],
  },
  {
    title: "The virtual machine",
    files: ["lvm.c", "ldebug.h"],
    focus: "Start at luaV_execute and follow fetch, dispatch, operand reads, fast arithmetic paths and returns.",
    lab: "Step a small numeric loop and watch registers change.",
    note: "luaV_execute is a register machine loop over the active Proto. It decodes instruction words through lopcodes.h macros, resolves registers relative to ci->u.l.base, and writes typed results back into stack slots. Arithmetic fast paths can skip the following OP_MMBIN instruction; metamethod fallbacks execute it.",
    example: `local total = 0\nfor i = 1, 4 do\n  total = total + i\nend\nreturn total`,
    links: [
      {
        file: "lvm.c", line: 1191, label: "vmfetch",
        question: "How does the dispatch loop fetch the next instruction and synchronize saved state?",
        explanation: "vmfetch reads the current Instruction at ci->u.l.savedpc, advances savedpc, decodes A/RB/RC or other operands from i, and updates trap/hook checks. The macro expands separately for the jump-table and switch builds, but both fetch the same word and execute the same opcode bodies. A step boundary in the debugger corresponds to a vmfetch iteration, not to a C statement.",
        hint: "Read the expansion of vmfetch together with ljumptab.h's vmdispatch/vmcase/vmbreak macros.",
      },
      {
        file: "lvm.c", line: 1204, label: "luaV_execute",
        question: "How does the VM enter and leave a Lua frame?",
        explanation: "luaV_execute saves the current CallInfo, sets the base to ci->u.l.base, fetches instructions, and dispatches to each vmcase. OP_CALL/OP_TAILCALL/OP_RETURN modify the frame chain and may return to C or continue another Lua frame; on return, luaD_poscall or the caller resume path finishes the call. The loop is therefore re-entered rather than recursively calling itself for ordinary Lua calls.",
        hint: "Find the saved base/ci setup at entry and each branch that returns from the function.",
      },
      {
        file: "lvm.c", line: 291, label: "luaV_finishget",
        question: "How does table indexing fall back to __index chains?",
        explanation: "luaV_finishget is entered after a raw get misses or the base value is not a table. For a table, fasttm checks the metatable's __index cache; when there is no method it writes nil to the destination and returns LUA_VNIL rather than raising an error. A non-table obtains its type metamethod with luaT_gettmbyobj and raises an indexing type error if absent. A function method is called; a table method repeats the raw lookup, with MAXTAGLOOP bounding an endless __index chain and raising an error on exhaustion.",
        hint: "Inspect the tm pointer, the table-versus-function branch and MAXTAGLOOP.",
      },
      {
        file: "lvm.c", line: 334, label: "luaV_finishset",
        question: "Why does assignment call __newindex only when raw assignment fails?",
        explanation: "luaV_finishset runs when the target is not a directly assignable existing value. It checks __newindex through luaT_gettmbyobj; if the event is callable, the key/value are pushed and the metamethod runs. If __newindex is a table, the assignment repeats on that table, while a nil metamethod produces the assignment error. Existing keys in luaH_set therefore bypass __newindex entirely.",
        hint: "Follow the present-key path in luaH_set before luaV_finishset and compare the table/function branches here.",
      },
      {
        file: "lvm.c", line: 690, label: "luaV_concat",
        question: "How does concatenation combine multiple stack strings or numbers?",
        explanation: "luaV_concat is called with a count of operands. It first handles two operands: strings/numbers are coerced with tostring and joined into a new string, with length-triggered stack growth to limit quadratic copying. If an operand is not string/number it calls luaT_tryconcatTM. The loop repeats until the count is consumed, appending results into the destination slot.",
        hint: "Read the two-operand fast path, the total string length check and the concat metamethod call.",
      },
      {
        file: "lvm.c", line: 1010, label: "op_arith_aux",
        question: "What condition makes integer arithmetic skip OP_MMBIN?",
        explanation: "op_arith fetches v1 = vRB(i) and v2 = vRC(i), then invokes op_arith_aux with those TValue pointers. op_arith_aux tests ttisinteger(v1) && ttisinteger(v2). On the integer path it computes the integer operation, writes setivalue(s2v(ra), result), and executes pc++ to skip the following OP_MMBIN. Otherwise it calls op_arithf_aux: if both convert with tonumberns it writes a float result and still advances pc; if that conversion also fails neither helper advances, so dispatch reaches OP_MMBIN for the metamethod.",
        hint: "Compare the ttisinteger branch and its pc++ with the fallthrough to OP_MMBIN.",
      },
    ],
  },
  {
    title: "Calls, stacks, and errors",
    files: ["ldo.c", "lfunc.c"],
    focus: "Follow calls, returns, stack relocation, open upvalues, protected errors, coroutines and closing.",
    lab: "Trace nested calls and a coroutine yield.",
    note: "Call processing creates and removes CallInfo frames, relocates stack slots when growing, and closes to-be-closed variables and upvalues on return or error. Protected calls use luaD_rawrunprotected plus longjmp-based recovery; coroutine resume/yield move values between independent lua_State stacks.",
    example: `local function outer(x)\n  local function inner(y) return x + y end\n  return inner(7)\nend\nreturn outer(35)`,
    links: [
      {
        file: "ldo.c", line: 717, label: "luaD_precall",
        question: "How does a call prepare either a C or Lua frame?",
        explanation: "luaD_precall switches on the tag of the function at func. C closures and light C functions call precallC immediately and return NULL so the caller continues after results are placed. A Lua closure checks/expands the stack, allocates a new CallInfo with savedpc at code start, pads missing parameters with nil and returns that CallInfo for luaD_call to enter luaV_execute. A non-function retries through tryfuncTM, which inserts the __call metamethod and original object as first argument.",
        hint: "Separate the C-function return path from the Lua CallInfo setup branch.",
      },
      {
        file: "ldo.c", line: 607, label: "luaD_poscall",
        question: "Where do returned values move when a function frame finishes?",
        explanation: "luaD_poscall receives the number of results and the completed frame's CallInfo. If a return hook is required it runs rethook first (unless a to-be-closed slot must be closed first); moveresults copies the produced values to the destination beginning at ci->func.p, honoring the caller's requested result count and any to-be-closed state. It then restores L->ci = ci->previous so the caller can continue its C code or Lua VM at the saved PC.",
        hint: "Compare ci->func with the first result destination and follow the previous CallInfo restore.",
      },
      {
        file: "ldo.c", line: 330, label: "luaD_reallocstack",
        question: "How are pointers into the stack kept valid after reallocation?",
        explanation: "luaD_reallocstack allocates a new stack block of the requested size, fills new capacity with nil, and calls correctstack with the old pointer. correctstack rewrites every lua_State and CallInfo stack pointer and recalculates open UpVal and to-be-closed references, using relative StkIdRel values. The old block is then freed and the new stack bounds recorded.",
        hint: "Inspect correctstack and the fields it rewrites before the old block is freed.",
      },
      {
        file: "ldo.c", line: 125, label: "luaD_throw",
        question: "How does a runtime error leave nested C and Lua calls?",
        explanation: "luaD_throw first checks L->errorJmp. If a protected boundary is active it stores errcode in the jump record and calls LUAI_THROW to longjmp to luaD_rawrunprotected, bypassing ordinary returns. Without a local handler it closes upvalues and resets the thread with luaE_resetthread, stores the resulting status in L->status, and either rethrows on the main thread's handler or invokes the panic callback and aborts.",
        hint: "Read the errorJmp branch and the no-handler panic path.",
      },
      {
        file: "ldo.c", line: 968, label: "lua_resume",
        question: "How does resume start or continue a coroutine?",
        explanation: "lua_resume validates the thread status, moves arguments to the coroutine stack, and calls resume through luaD_rawrunprotected. If the coroutine yields, the entry point returns LUA_YIELD after luaD_poscall/return handling; if it finishes, results remain on the coroutine stack and status becomes LUA_OK or an error status. The caller's stack is not used as execution stack during the coroutine's run.",
        hint: "Read how arguments are copied and how the LUA_YIELD result is distinguished from LUA_OK.",
      },
      {
        file: "ldo.c", line: 1008, label: "lua_yieldk",
        question: "What does yielding preserve for later resumption?",
        explanation: "lua_yieldk unwinds the current C frame by longjmp after marking the thread LUA_YIELD, storing a continuation k/ctx if supplied and keeping the yielded values on the coroutine stack. On the next resume, the VM or C call mechanism uses the saved continuation to return into the yield point. A yield without a continuation requires the function's C frame to be gone, which is why k is checked.",
        hint: "Look for the continuation argument and the check that it is present when needed after resume.",
      },
      {
        file: "lfunc.c", line: 87, label: "luaF_findupval",
        question: "How does an open upvalue point at a live stack slot?",
        explanation: "luaF_findupval searches L->openupval for an UpVal whose level equals the requested stack slot. If none exists, newupval allocates an UpVal, links it into the open list and sets its union v.p to the stack slot address. The closure and UpVal can then share the local; when the stack moves, correction updates that pointer.",
        hint: "Compare the existing-upval return with newupval's stack address assignment.",
      },
      {
        file: "lfunc.c", line: 197, label: "luaF_closeupval",
        question: "What changes when a captured local leaves scope?",
        explanation: "luaF_closeupval walks L->openupval while the head slot is at or above level. For each UpVal it unlinks it from the open list, copies the live stack TValue into uv->u.value, repoints uv->v to that closed field, and if the object is not white makes it black/gray-safe with nw2black plus a GC barrier. The UpVal remains a GC object reachable from closures; it simply changes where its value lives, so later reads see the copied value rather than a dead stack slot.",
        hint: "Find the TValue copy, the union update and the list move into the collector list.",
      },
      {
        file: "lfunc.c", line: 172, label: "luaF_newtbcupval",
        question: "How does a to-be-closed variable enter the cleanup list?",
        explanation: "luaF_newtbcupval first returns without linking when the slot is false (which includes nil). Otherwise checkclosemth verifies it has an accessible __close metamethod and raises an error if not. If the distance from the previous tbclist head exceeds MAXDELTA, it inserts dummy nodes with delta 0 at MAXDELTA hops; then stores the real backward delta in level->tbclist.delta and makes level the new L->tbclist head. luaF_close later pops entries down to the closing level and invokes their __close methods with the exit error value.",
        hint: "Follow the delta calculation and the tbclist head update.",
      },
    ],
  },
  {
    title: "String interning",
    files: ["lstring.c", "lstring.h"],
    focus: "See how short strings are interned, how long strings allocate storage, and how the string table grows.",
    lab: "Compare duplicate short strings with long strings.",
    note: "Short strings are interned in global_State.strt, so equal short byte sequences return the same TString pointer. Long strings store their bytes separately or via external markers; equal long strings may therefore have distinct addresses. Hash values use a per-state seed to resist adversarial collisions.",
    example: `local a = "interned"\nlocal b = "interned"\nlocal long = string.rep("x", 64)\nreturn a == b, #long`,
    links: [
      {
        file: "lstring.c", line: 214, label: "internshrstr",
        question: "How does interning find and return an equal short string?",
        explanation: "internshrstr computes the seeded hash, chooses a bucket in g->strt, and traverses the TString chain while checking length and bytes. A match returns the existing object. Otherwise it creates a short TString with inline contents (createstrobj), links it at the bucket head and updates nuse; a table resize may happen before or after insertion when load grows.",
        hint: "Read the hash bucket walk and the new-strobj insertion order.",
      },
      {
        file: "lstring.c", line: 249, label: "luaS_newlstr",
        question: "Where does luaS_newlstr branch between interning and fresh long strings?",
        explanation: "luaS_newlstr tests l <= LUAI_MAXSHORTLEN. Short strings go to internshrstr so equal values share identity. Longer strings allocate a fresh TString through luaS_createlngstrobj with the byte count stored in the long-size field; no interning lookup occurs, so duplicate long strings have different pointers and may compare by bytes.",
        hint: "Locate LUAI_MAXSHORTLEN in lstring.h and follow both branches of the length test.",
      },
      {
        file: "lstring.c", line: 95, label: "luaS_resize",
        question: "What happens to existing string chains when the table grows or shrinks?",
        explanation: "luaS_resize allocates a new bucket vector, then moves every short TString from old buckets to the new bucket based on its cached hash modulo the new size. It updates g->strt.size and frees the old vector. Because the strings themselves are GC objects, only bucket links are rebuilt; long strings live in GC lists and do not participate.",
        hint: "Trace each old bucket chain being relinked and the new vector installation.",
      },
      {
        file: "lstring.c", line: 179, label: "luaS_createlngstrobj",
        question: "How is a long string represented separately from its bytes?",
        explanation: "luaS_createlngstrobj computes the header plus the requested storage with luaS_sizelngstr, calls createstrobj with LUA_VLNGSTR, writes the length and hash, and returns the new object. The bytes may be inline after the header or held by a separate allocation/external representation; the TString header records the variant and size so the collector can free the right payload.",
        hint: "Compare the header layout with the storage returned by luaS_sizelngstr.",
      },
      {
        file: "lstring.c", line: 318, label: "luaS_newextlstr",
        question: "How does an external long string refer to memory owned outside Lua's allocator?",
        explanation: "luaS_newextlstr creates an external long-string TString with shrlen set to LSTRFIX when falloc is NULL, or LSTRMEM when a deallocator is supplied. The string's contents point to the caller's buffer rather than inline storage. LSTRFIX has no falloc/ud fields and the collector leaves its bytes alone; LSTRMEM stores falloc/ud and freeobj in lgc.c calls falloc(ud, contents, len+1, 0) when collecting, while luaS_sizelngstr sizes the header accordingly.",
        hint: "Read the marker stored in the string header and the corresponding free/GC path.",
      },
      {
        file: "lstring.c", line: 120, label: "luaS_clearcache",
        question: "Why does the string table keep a small strcache in global_State?",
        explanation: "The API string cache stores the last few TString pointers in a 53-by-2 table keyed by the C string pointer, avoiding bucket traversal for repeated C literals. On a hit luaS_new compares bytes with strcmp and returns the cached string; on a miss it shifts entries and calls luaS_newlstr. luaS_clearcache does not mark cached strings as roots: during collection it replaces white entries with the fixed memerrmsg sentinel, so the cache cannot keep an otherwise dead string alive.",
        hint: "Read the cache entry invalidation test and compare it with STRING_HASH in lstate.h.",
      },
    ],
  },
  {
    title: "Tables",
    files: ["ltable.c", "ltable.h"],
    focus: "Study the inverted array, hash Nodes, collision chains, resizing and iteration.",
    lab: "Insert mixed integer and string keys.",
    note: "A Table combines an array of dense integer values stored in an inverted memory layout (values grow backward from t->array, tags forward after a lenhint word) with a chained hash part of Node slots. New keys find an ideal main position, deal with collisions and possibly trigger rehash, which computes optimal array/hash sizes.",
    example: `local t = {10, 20, label = "value"}\nt[100] = "sparse"\nt.extra = t[1] + t[2]\nreturn t.extra, t[100]`,
    links: [
      {
        file: "ltable.h", line: 31, label: "BITDUMMY",
        question: "How does Lua mark a table whose hash part is only a placeholder?",
        explanation: "BITDUMMY is a flag in Table.flags. When a table has no hash allocation, t->node points to the shared dummynode and the flag indicates it must not be treated as real Nodes; LSDYNAMIC etc. flag bits also cache absent metamethods. Setter helpers update flags so allocation, traversal and node access know the difference without a separate boolean.",
        hint: "Compare BITDUMMY, NOTBITDUMMY and isdummy with the fields in Table.",
      },
      {
        file: "ltable.c", line: 145, label: "hashint",
        question: "How do integer keys and string keys reach hash buckets?",
        explanation: "hashint maps a Lua integer through its unsigned bit pattern into an index below the node power of two; hashfloat handles numeric floats by converting exactly-integral floats to integers before hashing, so 1 and 1.0 find the same key slot. String keys use the TString hash. The resulting bucket is then multiplied/shifted by the sizenode power-of-two mask.",
        hint: "Trace the conversion of integral floats and the final modulo/mask in mainposition.",
      },
      {
        file: "ltable.c", line: 333, label: "keyinarray",
        question: "What decides whether an integer key belongs in the array or hash part?",
        explanation: "keyinarray tests whether the integer key is positive and less than t->asize; only then does it return the array index. Keys outside that range, zero and negative integers go through Node lookup. Resizing can move the boundary, at which point the table copies values into or out of the inverted array and reinserts the rest into hash Nodes.",
        hint: "Follow luaH_getint and luaH_setint through the array-bounds check and into the Node branch.",
      },
      {
        file: "ltable.c", line: 361, label: "luaH_next",
        question: "How does table iteration order array entries and hash Nodes?",
        explanation: "luaH_next starts from the key passed on the stack. A nil key begins at index 0; integer keys advance through the array range, while non-array keys continue through Node slots. The first live entry (nonempty value and non-dead key) is returned as key/value into the caller's stack. The iterator is stateless: the key itself encodes the current position.",
        hint: "Read the array loop then the Node loop and the dead-key check.",
      },
      {
        file: "ltable.c", line: 715, label: "luaH_resize",
        question: "How does luaH_resize move between array and hash layouts without losing entries?",
        explanation: "luaH_resize first builds a new hash part in a temporary Table. If the array shrinks, it exchanges hash parts temporarily and calls reinsertOldSlice to move elements from the vanishing array slice into that new hash. It then reallocates the array; on failure it frees the new hash and preserves the old table. After success it installs the new array/hash, sets lenhint, marks newly exposed array entries empty with clearNewSlice, reinserts entries from the old hash into the new layout with reinserthash, and frees the old hash storage.",
        hint: "Trace old array copy, Node reinsertion and the resizearray/setnodevector steps.",
      },
      {
        file: "ltable.c", line: 761, label: "rehash",
        question: "How does Lua choose new table sizes when inserting a missing key?",
        explanation: "rehash counts occupied array and hash entries, then computesizes evaluates candidate power-of-two array sizes for how many integer keys would fit. It chooses the size maximizing array occupancy; the remaining keys are hashed. luaH_resize then installs the new layout and inserts ek. Expected cost is amortized because each resize increases capacity.",
        hint: "Read computesizes and how numusearray/numusehash produce the counts.",
      },
      {
        file: "ltable.c", line: 913, label: "luaH_newkey",
        question: "How does Lua handle a collision and Brent's variation when inserting a new key?",
        explanation: "luaH_newkey validates that the value is non-nil and calls insertkey. insertkey computes the main position and, when occupied, gets a free node. If the colliding node is not at its own main position it updates the chain predecessor, copies that node into the free position, adjusts moved next offsets and clears the old slot; otherwise it links the new node from the main-position node and places it in the free slot. luaH_newkey responds to insertkey returning 0 by calling rehash and newcheckedkey; after insertion it applies luaC_barrierback for collectable keys.",
        hint: "Read the two branches in luaH_newkey: moving the colliding node versus occupying a free node.",
      },
      {
        file: "ltable.c", line: 974, label: "luaH_Hgetshortstr",
        question: "What shortcut does Lua use for string-keyed table lookup?",
        explanation: "For a short string, luaH_Hgetshortstr computes its hash and looks at the hash part only, walking the next chain with key equality checks. If the table has no hash part (dummynode) it returns absent immediately. The specialized entry point avoids generic TValue type dispatch for field accesses, which are dominated by string keys.",
        hint: "Compare the fast string-key path with generic luaH_get and the dummynode check.",
      },
    ],
  },
  {
    title: "Metamethods",
    files: ["ltm.c", "lvm.c", "ltable.h"],
    focus: "Follow metamethod caches, event lookup, table delegation chains and binary fallback calls.",
    lab: "Trace __index and an arithmetic metamethod.",
    note: "Metamethod dispatch first checks the fast per-type cache in Table.flags, then resolves the event name through the object's metatable or per-type event table. Binary operators have a slow fallback path (OP_MMBIN*) that calls luaT_trybinTM when the fast numeric operation declines to handle the operands.",
    example: `local vector = {}\nvector.__index = vector\nfunction vector.__add(a, b) return setmetatable({x = a.x + b.x}, vector) end\nlocal a = setmetatable({x = 2}, vector)\nlocal b = setmetatable({x = 3}, vector)\nreturn (a + b).x`,
    links: [
      {
        file: "ltm.c", line: 38, label: "luaT_init",
        question: "How are metamethod names like __index and __add interned at startup?",
        explanation: "luaT_init interns each TM_* keyword into g->tmname at state creation. String keys are then canonical TString pointers, allowing field lookups by pointer/hash without reallocating names. It also links the event name into the cache structure so repeated lookups on tables can mark absence in Table.flags.",
        hint: "Read the loop interning tmname entries for TM_INDEX through TM_* and the metatable setup.",
      },
      {
        file: "ltm.c", line: 60, label: "luaT_gettm",
        question: "How does the event table lookup avoid repeated absent-metamethod searches?",
        explanation: "luaT_gettm looks up the event name in the metatable with luaH_Hgetshortstr. If the event is not present it sets bit `1u << event` in that metatable's flags and returns NULL, caching a known absence; otherwise it returns the event value. fasttm consults this cache only for events whose absence bits are meaningful. lua_setmetatable merely assigns the metatable pointer (with barrier/finalizer duties), so a metatable already used as an events table keeps its cached flags when installed; invalidation happens where a cached table's event fields can change, such as luaV_finishset after storing into a table.",
        hint: "Read the nil-entry branch and the flag bit update.",
      },
      {
        file: "ltm.c", line: 71, label: "luaT_gettmbyobj",
        question: "Where does Lua find a metamethod for values that are not tables?",
        explanation: "luaT_gettmbyobj switches on the value's type. Tables use the table's metatable and userdata use the userdata's metatable; every other type reads G(L)->mt[ttype]. It then looks up G(L)->tmname[event] in that metatable with luaH_Hgetshortstr, returning the event's TValue pointer or G(L)->nilvalue. No metamethod is called here; luaT_callTMres later pushes the selected function and operands.",
        hint: "Follow the type branches and the metatable events field.",
      },
      {
        file: "ltm.c", line: 150, label: "luaT_trybinTM",
        question: "How does a binary metamethod receive both operands and produce one result?",
        explanation: "luaT_trybinTM delegates to callbinTM: it asks luaT_gettmbyobj for the first operand's event and, only if that is absent, asks the second operand. If a method is found, luaT_callTMres pushes the function and the two operands above the stack top, calls it with one requested result (no-yield when called outside Lua code), restores the destination across possible stack movement, moves the result there and returns its tag. If neither operand provides the event, luaT_trybinTM selects the operation-specific type or arithmetic error.",
        hint: "Trace how the two operand TValues and the function value are placed for the call.",
      },
      {
        file: "lvm.c", line: 291, label: "__index delegation loop",
        question: "How does __index travel through a chain of tables?",
        explanation: "luaV_finishget's loop uses the current object t as the starting table. For each step it gets the __index event, replaces t with either the function or table result, and if a table is returned repeats luaH_get. The MAXTAGLOOP bound prevents infinite cycles; a function eventually ends the lookup by returning a value or error. This is where an existing raw key stops before any metamethod.",
        hint: "Mark every place t is reassigned and the loop counter.",
      },
      {
        file: "lvm.c", line: 1562, label: "OP_MMBIN fallback",
        question: "Why does integer ADD skip the following MMBIN instruction, while __add executes it?",
        explanation: "lcode.c emits OP_ADD then OP_MMBIN for the same source addition. OP_ADD's fast path in op_arith_aux checks ttisinteger for both operands, computes and stores the integer result, and increments pc past MMBIN. When the guard fails, OP_ADD leaves pc at the MMBIN instruction; the VM dispatches that instruction, which calls luaT_trybinTM with the original operand registers and the fallback event.",
        hint: "Compare the PC one step after OP_ADD in both cases and the operands passed to OP_MMBIN.",
      },
      {
        file: "ltable.h", line: 23, label: "invalidateTMcache",
        question: "When is a table's negative metamethod cache invalidated?",
        explanation: "invalidateTMcache clears the flags bits that record known-absent metamethods. It is called when a table is created or mutated in ways that can change lookup results, especially setmetatable and direct metamethod field assignment. Without invalidation, luaT_gettm would keep returning nil even after __index or __newindex was added.",
        hint: "Search for invalidateTMcache callers in lapi.c and ltable.c and read which flags it clears.",
      },
    ],
  },
  {
    title: "The API, again",
    files: ["lapi.c", "linit.c", "lualib.h", "loadlib.c", "liolib.c", "loslib.c"],
    focus: "Revisit API mutation with GC context, library initialization, module search and host services.",
    lab: "Inspect a table update and iteration.",
    note: "At this point the C API reads differently: mutation functions must preserve stack anchoring for GC, write barriers and continuation semantics. Standard libraries are opened through luaL_openlibs/linit, modules are found by package searchers in loadlib.c, and host file/OS libraries are source-only in the browser build.",
    example: `local t = {a = 1, b = 2}\nlocal total = 0\nfor _, value in pairs(t) do total = total + value end\nreturn total`,
    links: [
      {
        file: "lapi.c", line: 1273, label: "lua_next",
        question: "Why does lua_next keep the previous key on the stack?",
        explanation: "The key must remain reachable while the table is scanned, and luaH_next uses it as the cursor. lua_next validates the table, reads key at top-1, then replaces/pushes the next key and value. On the final call it pops the key and returns 0. Because keys and values are live stack roots, GC barriers during table changes cannot lose them.",
        hint: "Trace how the top is adjusted before and after luaH_next.",
      },
      {
        file: "lapi.c", line: 902, label: "lua_setfield",
        question: "How does a C API table mutation handle the value being popped and GC barriers?",
        explanation: "lua_setfield resolves the table index, creates the key string, calls the internal finishset helper, then decrements top. The set path goes through luaH_set/luaH_finishset, which may allocate a Node and must apply luaC_barrierback when an old table receives a collectable value. The value stays anchored on the stack until the store is complete.",
        hint: "Compare lua_setfield with lua_rawset and look for the barrier in ltable.c.",
      },
      {
        file: "linit.c", line: 46, label: "luaL_openselectedlibs", sourceOnly: true, reason: "linit.c is not linked into the execution build; the browser bridge registers a fixed subset of libraries directly.",
        question: "How does luaL_openlibs decide which standard libraries to register?",
        explanation: "linit.c lists each library with its name and open function. luaL_openselectedlibs walks a requested mask, calls luaL_requiref to register and cache each enabled library in package.loaded, and leaves the stack balanced. The browser build includes math, string, table, utf8, coroutine and base; host-dependent io/os/package are omitted.",
        hint: "Read the loadedlibs table and the bit mask loop in luaL_openselectedlibs.",
      },
      {
        file: "loadlib.c", line: 618, label: "findloader", sourceOnly: true, reason: "loadlib.c and package searchers are omitted from the sandboxed browser build.",
        question: "What happens when no module searcher finds the requested name?",
        explanation: "findloader loops over package.searchers, calling each with the module name and checking for a function loader plus data. Each searcher may append a message. If none returns a loader, findloader builds a Lua error containing the accumulated messages (often 'no field package.preload' and tried file paths) and raises it. The loader itself is returned only after a successful searcher.",
        hint: "Follow the searcher result count test and the error-message concatenation on failure.",
      },
      {
        file: "loadlib.c", line: 650, label: "ll_require", sourceOnly: true, reason: "loadlib.c and package searchers are omitted from the sandboxed browser build.",
        question: "How does require avoid loading the same module twice?",
        explanation: "ll_require checks package.loaded[name]; a non-nil entry is returned immediately. Otherwise it calls findloader, then invokes the loader with the module name and loader data. The loader's non-nil result is stored in package.loaded unless the entry was already set. A true result from luaL_dofile/etc is normalized to the module name. If the loader errors, the error propagates and no loaded entry is committed.",
        hint: "Read the loaded-cache check, findloader call and loader result handling.",
      },
      {
        file: "liolib.c", line: 268, label: "io_open",
        question: "How does io.open create a file handle usable by Lua code?",
        explanation: "io_open parses the filename and mode, calls fopen through the host C library, and wraps the FILE* in a Lua userdata with an io metatable. On failure it returns nil plus the C library error string. The handle registers its close behavior/finalizer; the actual file operations are source-only in the browser demonstration because no host filesystem is exposed.",
        hint: "Find the fopen call and how the FILE* is stored in userdata.",
        sourceOnly: true,
        reason: "The browser WASM runtime has no host filesystem; this path is reviewed from source only.",
      },
      {
        file: "loslib.c", line: 305, label: "os_date",
        question: "How does os.date convert a time value and format string into Lua data?",
        explanation: "os_date validates the optional time argument, obtains a struct tm with localtime/gmtime or uses the current time, then formats via strftime or returns a table of date fields. Invalid format specifiers raise an argument error. In the browser build the os library is omitted, so this passage is source-only.",
        hint: "Inspect the strftime call and the table branch for '*t' formats.",
        sourceOnly: true,
        reason: "The browser demonstration does not expose host OS time/locale services; inspect the C source only.",
      },
    ],
  },
  {
    title: "Debugging internals",
    files: ["ldebug.c", "ldebug.h"],
    focus: "Follow line metadata, hooks, traceback naming and abstract interpretation of register writes.",
    lab: "Trigger an error and inspect the reported function/field.",
    note: "ldebug.c maps PCs to source lines, invokes debug hooks and reconstructs human-readable names from the bytecode. It does not store variable names in every instruction; findsetreg scans bytecode forward from pc 0 to lastpc, tracking the latest candidate setter and the current jump target so conditional writes are excluded, then getobjname recovers a local, upvalue, global or field name from that setter.",
    example: `local t = {}\nreturn t.missing()`,
    links: [
      {
        file: "ldebug.c", line: 85, label: "luaG_getfuncline",
        question: "How does a PC map back to the original Lua line?",
        explanation: "luaG_getfuncline uses Proto->lineinfo and abslineinfo. lineinfo entries encode deltas, and getbaseline locates the nearest absolute line entry when present. The function walks/decodes from the baseline to the target PC, producing a line without allocating. If no line info exists it returns -1 so diagnostics can omit the location.",
        hint: "Read getbaseline and the delta accumulation from the chosen base.",
      },
      {
        file: "ldebug.c", line: 443, label: "findsetreg",
        question: "How does Lua determine which instruction last assigned a register?",
        explanation: "findsetreg initializes setreg to -1 and jmptarget to 0, optionally decrements lastpc when lastpc holds a metamethod instruction, then scans forward `for (pc = 0; pc < lastpc; pc++)`. It recognizes ranged writes such as LOADNIL, TESTSET and calls, tracks JMP destinations in jmptarget, and records a candidate setter through filterpc(pc, jmptarget) so a write before an unresolved jump target is treated as conditional. The final setreg is the latest usable setter or -1, not necessarily the last textual write.",
        hint: "Read the skip/jump tests and the final check against the target reg.",
      },
      {
        file: "ldebug.c", line: 569, label: "getobjname",
        question: "How does a register write become a field or method name in an error?",
        explanation: "getobjname first calls basicgetobjname, which uses findsetreg to locate the setter and consults locals, upvalues, constants or the setting opcode. When that returns no name and a last PC remains, getobjname inspects that instruction: GETTABUP/GETFIELD extract a constant key via kname, GETTABLE/GETVARG use rname for the key register, GETI reports a field with integer index, and SELF reports a method. If no reliable pattern applies it returns NULL so callers report only what is known.",
        hint: "Follow the switch on the setting opcode and the constant key extraction.",
      },
      {
        file: "ldebug.c", line: 757, label: "luaG_typeerror",
        question: "How do runtime operations attach a variable/field description to a type error?",
        explanation: "luaG_typeerror calls varinfo, which uses getobjname and getupvalname to describe the offending operand. It then calls luaG_runerror with the operation and the recovered description (for example, 'attempt to index a nil value (field ...)'). The message is built via luaO_pushvfstring and anchored to the current function/line before tracing.",
        hint: "Read varinfo's use of getobjname and the format string passed to luaG_runerror.",
      },
      {
        file: "ldebug.c", line: 615, label: "funcnamefromcode",
        question: "How are functions named in tracebacks when called through a field or method?",
        explanation: "funcnamefromcode examines the caller's instruction around the call PC and recovers its operation via GET_OPCODE. For CALL/TAILCALL it uses getobjname on the register that held the function, yielding field/method/constant names. This is why `t:run()` can appear as `method 'run'` even though the VM only sees a prototype and a call instruction.",
        hint: "Compare the CALL and getobjname branches with the caller instruction word.",
      },
      {
        file: "ldebug.c", line: 133, label: "lua_sethook",
        question: "How do hooks get triggered during VM execution?",
        explanation: "lua_sethook stores the hook function, mask and count in lua_State and sets base hook state. luaG_traceexec checks mask programs against each fetched instruction and decrements the countdown, invoking the hook with LUA_HOOKCOUNT/LINE/CALL/RETURN or TAILCALL as appropriate. Setting a count resets the countdown; clearing the function disables calls.",
        hint: "Link lua_sethook's mask/count fields with luaG_traceexec's checks.",
      },
    ],
  },
  {
    title: "Parser and code generator",
    files: ["lparser.c", "lcode.c", "llex.c", "ldump.c", "lundump.c", "lzio.c", "lopcodes.h"],
    focus: "Follow input streaming, lexing, single-pass parsing, register allocation, patching and chunk serialization.",
    lab: "Compile a short-circuit expression.",
    note: "The parser reads tokens through LexState, builds a FuncState for each active function, represents expressions as expdesc and emits instructions directly into the Proto. Jump lists remain at sentinel indices until patched. Binary chunks use ldump/lundump with size/format/endianness checks.",
    example: `local a = false\nlocal b = "fallback"\nlocal result = a and "unused" or b\nreturn result`,
    links: [
      {
        file: "lzio.c", line: 24, label: "luaZ_fill",
        question: "How does the lexer get bytes from any Lua source stream?",
        explanation: "luaZ_fill calls the reader callback with its data pointer when the ZIO buffer is exhausted, updates n/p/end to the returned block, and returns the first byte (or EOZ). The lexer therefore sees a uniform character source for files, strings, binary chunk readers and streaming `load`. Unexpired pushback is discarded by luaZ_read/ZIO state before refill.",
        hint: "Read the reader invocation and the buffer pointer updates.",
      },
      {
        file: "llex.c", line: 467, label: "llex",
        question: "How does the lexer distinguish numbers, names, strings and reserved words?",
        explanation: "llex skips whitespace and comments, then handles digits (including leading '.') by calling read_numeral, letters/_ by scanning names and looking them up in ls->h (or using fixed reserved tokens), quotes by calling read_string, and multi-character operator cases one by one. It returns the token number and fills SemInfo; luaX_next wraps llex, updates ls->lastline and linennumber.",
        hint: "Follow the switch cases for digits, identifiers and quotes and how luaX_next advances.",
      },
      {
        file: "llex.c", line: 404, label: "read_string",
        question: "How are escape sequences turned into bytes and validated?",
        explanation: "read_string scans until the matching delimiter, handles line continuations, and for each backslash reads escape forms: simple escapes, decimal digits, hex digits, Unicode UTF-8 escapes and newline normalization. Invalid escapes call esccheck and raise a syntax error with the token/source line. The resulting TString is created through luaX_newstring, which interns it.",
        hint: "List the escape branches in the loop and the esccheck failure path.",
      },
      {
        file: "lparser.c", line: 1377, label: "subexpr",
        question: "How does the parser handle operator precedence without building a tree?",
        explanation: "subexpr parses unary/primary operands, then loops while the next binary operator's priority is above the limit. It calls luaK_infix to prepare the left expression and gives the recursive right side a lower limit for right associativity. luaK_posfix emits the operation and frees operands as it returns; the expdesc carries any pending jump list or register destination.",
        hint: "Compare the priority test, recursive limit and luaK_infix/luaK_posfix calls.",
      },
      {
        file: "lparser.c", line: 829, label: "close_func",
        question: "What finalizes a Proto when the parser closes a function scope?",
        explanation: "close_func emits a final return (luaK_ret), calls luaK_finish, removes local variable debug ranges, strips lineinfo when configured, links the Proto into the enclosing parent's p list, and releases the FuncState. The Proto then has final code, constants, upvalues, locals and line metadata ready for the VM or dump.",
        hint: "Read the order: final return, luaK_finish, debug/local cleanup, parent linking.",
      },
      {
        file: "lcode.c", line: 308, label: "luaK_patchlist",
        question: "How are forward jump labels connected after later instructions are emitted?",
        explanation: "luaK_patchlist computes the target offset relative to the jump PC and calls patchlistaux to walk the linked list of sentinel instructions. Each list node stores the next index in its Bx/sJ field; patchlistaux rewrites the jump destination to target and may patch test registers when needed. Pending lists use NO_JUMP (-1) as terminator.",
        hint: "Trace the list traversal in patchlistaux and compare with luaK_concat's list building.",
      },
      {
        file: "lcode.c", line: 1489, label: "finishbinexpval",
        question: "How does the code generator emit an arithmetic instruction and its fallback together?",
        explanation: "finishbinexpval frees the operand expressions, emits the calculation opcode and a following fallback instruction (OP_MMBIN, OP_MMBINI or OP_MMBINK depending on operand form), then sets up e1 to receive the result. The fallback mentions the same operands and metamethod event. The VM fast path's pc++ skips this second instruction, while the slow path executes it.",
        hint: "Read the emitted opcode sequence and compare it with OP_ADD/OP_MMBIN in the disassembly.",
      },
      {
        file: "ldump.c", line: 288, label: "luaU_dump",
        question: "What does a binary dump include besides instruction words?",
        explanation: "luaU_dump writes a header (signature, version, format, sizes), then dumps each Proto recursively: constants, upvalues, nested prototypes, code, lineinfo/abslineinfo and debug names. Sizes are encoded with dumpSize/varint helpers and strings are deduplicated via a dumped-string table. The writer callback receives the byte stream without the loader needing to know memory layout.",
        hint: "Follow dumpFunction's sequence and dumpHeader's format fields.",
      },
      {
        file: "lundump.c", line: 395, label: "luaU_undump",
        question: "How does loading a binary chunk verify compatibility before running it?",
        explanation: "luaU_undump creates a LoadState around the ZIO, reads and validates the header signature/version/format/type sizes, then reads persisted string/constant/prototype tables and reconstructs the Proto tree. checkHeader rejects mismatched word sizes, number representations or endianness. If verification mode is enabled, luai_verifycode checks instruction sanity; then it returns an LClosure for the main Proto.",
        hint: "Read checkHeader's literal comparisons and loadFunction's recursive Proto reconstruction.",
      },
    ],
  },
  {
    title: "Garbage collection",
    files: ["lgc.c", "lgc.h", "lmem.c", "lmem.h"],
    focus: "Follow allocation, tricolor marking, weak tables, barriers, finalizers and incremental/generational modes.",
    lab: "Observe collection and object reachability.",
    note: "Lua's collector is incremental tricolor mark-and-sweep with an optional generational mode. White objects are unmarked; gray objects are on gray/grayagain/weak/ephemeron/allweak lists; black objects are marked. Write barriers keep the tri-color invariant when black objects are mutated. Finalizers and weak tables require special ordering in atomic and sweep.",
    example: `local function make_objects()\n  local t = {name = "temporary", child = {1, 2, 3}}\n  return t.name\nend\nlocal result = make_objects()\ncollectgarbage("collect")\nreturn result`,
    links: [
      {
        file: "lmem.c", line: 176, label: "luaM_realloc_",
        question: "How does Lua centralize allocation failure handling?",
        explanation: "luaM_realloc_ calls the global allocator, updates GCdebt, and on failure tries the emergency GC path before raising memory error. It tracks old and new sizes and handles ptr == NULL and nsize == 0. Because every allocation goes through this wrapper, GC debt accounting sees both growth and freeing without scanning memory globally.",
        hint: "Read the call to firsttry/tryagain and the debt adjustment.",
      },
      {
        file: "lmem.c", line: 162, label: "tryagain",
        question: "What does Lua do when an allocation fails but emergency collection could free memory?",
        explanation: "tryagain calls luaC_fullgc(L, 1) in emergency mode and retries the allocator. If it still fails, luaM_toobig raises a memory error. This runs at allocation points where Lua's own state is consistent enough; C library/auxiliary code that cannot tolerate a Lua longjmp must use its own protected allocation path or avoid treating failure as recoverable.",
        hint: "Count the retry loop limit and read luaM_toobig's error path.",
      },
      {
        file: "lgc.c", line: 339, label: "reallymarkobject",
        question: "How does marking an object move it from white to gray?",
        explanation: "reallymarkobject switches on o->tt. Simple objects such as strings/protos/closures can be marked black immediately; containers are linked onto gray or special lists. Genuine objects start white and are made gray/black according to type and current GC mode. Marking never assumes an object's payload is collectable just from its base type; it checks tag/type specifics.",
        hint: "Read the key type switch and which objects go to gray/grayagain vs black.",
      },
      {
        file: "lgc.c", line: 727, label: "propagatemark",
        question: "How does GC traversal use gray lists without recursion?",
        explanation: "propagatemark takes the head object from g->gray, removes it, switches on its type and calls the matching traverse* routine. Traversal marks children and moves their objects to gray lists, then implicitly makes the container black. Repeating until gray is empty completes the mark closure without C recursion depth proportional to object graph depth.",
        hint: "Trace the gray-list pop and the per-type traverse call.",
      },
      {
        file: "lgc.c", line: 487, label: "traverseweakvalue",
        question: "Why does a table with weak values not mark its values?",
        explanation: "For a table with weak values, traverseweakvalue marks the table's metatable and array/hash keys/strings as appropriate, but does not mark the corresponding values. Those values become reachable only through a weak edge, so if no strong reference remains they stay white and are swept; clearbyvalues later removes surviving keys whose values became white. This is the distinction behind weak-value collection.",
        hint: "Compare which fields traverseweakvalue marks versus a strong table traversal.",
      },
      {
        file: "lgc.c", line: 541, label: "traverseephemeron",
        question: "How does an ephemeron table handle a key/value dependency?",
        explanation: "An ephemeron table uses weak keys and requires a fixpoint: it marks a value only after its key is known to be live. traverseephemeron scans entries, marking reachable keys and values when key liveness is established, and may put the table on the grayagain/ephemeron list for later convergence. convergeephemerons iterates until no new markings appear, so one pass cannot leave a live key without its value counted.",
        hint: "Read the ephemeron passes and where tables are returned to the grayagain list.",
      },
      {
        file: "lgc.c", line: 892, label: "sweeplist",
        question: "How does sweeping decide whether to free or keep a white object?",
        explanation: "sweeplist walks a GC list through the next pointer. For each object, if its color is white (i.e., not marked live) it unlinks and frees it, invoking finalizer/special handling as needed; otherwise it paints the object's color for the next cycle and keeps it. The list cursor and sweep limit allow incremental work across steps.",
        hint: "Read the white test, unlink update and color repaint for survivors.",
      },
      {
        file: "lgc.c", line: 246, label: "luaC_barrier_",
        question: "What write requires a forward barrier and why?",
        explanation: "luaC_barrier_ handles a black parent o that acquires a white child v while the collector must preserve marking invariants. It marks v with reallymarkobject; in generational mode an old parent also makes the child G_OLD0. During sweep, in incremental mode it instead whitens the parent so later barriers will be processed and the object is revisited; generational minor collection skips that whitening because its sweep does not distinguish white from dead. It does not move the parent onto grayagain.",
        hint: "Compare luaC_barrier_ with luaC_barrierback_ and look at the color checks.",
      },
      {
        file: "lgc.c", line: 268, label: "luaC_barrierback_",
        question: "Why do tables often use a backward barrier instead of a forward barrier?",
        explanation: "luaC_barrierback_ handles a black container whose contents changed. If its age is G_TOUCHED2 it is already linked in grayagain, so set2gray leaves it in place; otherwise linkobjgclist inserts it at the head of grayagain and it becomes gray. In generational mode an old container is set to G_TOUCHED1 so the current cycle rescans it. The collector revisits grayagain eventually; this differs from a forward barrier, which marks the child immediately.",
        hint: "Read the black/white condition and the list (grayagain) used by the backward barrier.",
      },
      {
        file: "lgc.c", line: 1543, label: "atomic",
        question: "What must be completed in the atomic phase before sweeping starts?",
        explanation: "atomic finishes the current mark closure: it traverses remaining gray objects, handles threads and roots, converges ephemerons/weak tables, separates unreachable finalizable objects and marks their metatables/values, then flips white values for the next cycle. Only after this consistency check can sweeping free unreachable white objects without missing a newly discovered reference.",
        hint: "Read the propagation/convergence calls and the white color switch at the end.",
      },
      {
        file: "lgc.c", line: 1428, label: "entergen",
        question: "How does generational mode organize minor versus major collections?",
        explanation: "entergen initializes age counters/survival thresholds and changes the collector's mode. In generational mode, luaC_step performs limited young-object collections using remembered old-to-young references instead of rescanning the whole heap each time. It still moves objects through ages and periodically runs a full major cycle. enterinc switches back to incremental marking and restores the relevant invariants.",
        hint: "Compare entergen with enterinc and read the age fields in global_State.",
      },
    ],
  },
];

export function chapterForFile(file: string): number {
  const indices = chapters
    .map((chapter, index) => chapter.files.includes(file) ? index : -1)
    .filter((index) => index >= 0);
  if (!indices.length) return -1;
  // Prefer the most specific chapter: the file appearing first there is primary.
  return indices[0];
}
