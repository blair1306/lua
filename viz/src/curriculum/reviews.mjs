// Human-readable curriculum coverage reviews for Lua 5.5.1.
// `chapter` is 1-based to match the published chapter numbers.
// `scripts/update-review-locks.mjs` records source hashes after a review;
// build-coverage.mjs refuses to mark symbols reviewed when a file changes.
export const reviewPolicy = {
  luaVersion: "5.5.1",
  reviewer: "OpenCode source review",
  reviewedAt: "2026-12-24",
  mechanicalExclusions: [
    {
      test: "file guard",
      pattern: "^[a-z0-9]+_[ch]$",
      reason: "Preprocessor include guard or translation-unit marker; no runtime behavior.",
    },
    {
      test: "build decoration",
      names: ["LUA_CORE", "LUA_LIB"],
      reason: "Selects export/visibility decoration for core or library compilation; no runtime behavior.",
    },
  ],
};

/** @type {Record<string, {chapter: number, evidence: "runnable" | "source-only", summary: string, sections?: Array<{from: number, to: number, title: string, rationale: string, evidence?: "runnable" | "source-only"}>}>} */
export const fileReviews = {
  "lapi.c": {
    chapter: 2, evidence: "runnable",
    summary: "Implements the public C API. index2value/index2stack translate positive, negative and pseudo-indices using the active CallInfo and stack top; wrappers enforce stack balance and GC anchoring before reading typed values, pushing results, mutating tables (raw and metamethod paths), calling/pcallk continuations, iterating with lua_next, loading/dumping, GC control and allocator hooks.",
    sections: [
      { from: 1, to: 108, title: "Index validation and pseudo-indices", rationale: "index/isvalid/ispseudo/isupvalue plus index2value/index2stack map API indices to TValue/stack slots, checking pseudo-index ranges and API invariants." },
      { from: 109, to: 520, title: "Stack, query and conversion functions", rationale: "checkstack/xmove/top management, rotate/copy/pushvalue, type predicates, arithmetic/comparison, numeric/string conversions and pointer queries; each reads or writes the active frame through the index helpers." },
      { from: 521, to: 690, title: "Push constructors", rationale: "Push nil/numbers/strings/userdata/functions/booleans/threads into L->top, ensure capacity and use tag-specific TValue setters so GC sees complete values." },
      { from: 691, to: 1028, title: "Table access and mutation", rationale: "get/set global, field, integer and raw table operations resolve the table index, anchor keys/values on the stack, call raw or metamethod-aware table paths and pop operands in the required order." },
      { from: 1029, to: 1272, title: "Calls, loading and GC control", rationale: "lua_callk/lua_pcallk bridge protected execution and continuations; lua_load invokes the parser callback; lua_dump calls the writer; lua_gc exposes collector states; lua_error raises the top value." },
      { from: 1273, to: 1480, title: "Iteration, concatenation, allocator and warnings", rationale: "lua_next wraps luaH_next and stack top management; concat/len dispatch value operations; allocator getters/setters, warning callbacks and lua_upvaluejoin adjust controlled shared state." },
    ],
  },
  "lapi.h": {
    chapter: 2, evidence: "runnable",
    summary: "Internal API helper macros. api_check/api_checknelems validate indices and stack balances in debug builds; api_incr_top maintains the stack pointer; lua_lock/unlock wrap non-reentrant API sections; adjustresults normalizes expected result counts after calls.",
  },
  "lauxlib.c": {
    chapter: 1, evidence: "runnable",
    summary: "Implements the auxiliary library surface used by standard libraries: argument checking and error construction (argerror/typeerror/tag_error/interror), traceback and where helpers, metatable/table registry helpers, option/type/stack checks, luaL_Buffer inline/boxed storage and growth, reference tables (luaL_ref/unref), file/string/buffer loading wrappers, metafield/call/length helpers and code/message facilities including file loading.",
    sections: [
      { from: 1, to: 320, title: "Error and file-result reporting", rationale: "findfield/pushglobalfuncname/name tracing build qualified function names; argerror/typeerror/tag_error/interror format argument failures; where/error and file-result helpers translate errno/host results into Lua return conventions." },
      { from: 321, to: 472, title: "Arguments, metatables and checks", rationale: "newmetatable/setmetatable implement named metatables; option/type/stack/any/number/integer checks convert or report exact argument types; luaL_opt wrappers apply defaults." },
      { from: 473, to: 748, title: "luaL_Buffer and references", rationale: "UBox userdata and box/gc/newbox manage a buffer grown via realloc; prepbuffsize/copy/pushresult expose pieces of one string; luaL_ref/unref implement integer-keyed reference tables with a free list." },
      { from: 749, to: 1040, title: "Reader, loader and helper wrappers", rationale: "getF/errfile/skip BOM/comment and string reader adapt files/strings to lua_load; loadbuffer/loadstring/getmetafield/callmeta/len/getsubtable/requiref/addgsub are higher-level helpers." },
      { from: 1041, to: 1216, title: "Allocator, panic, warnings and version", rationale: "luaL_alloc, panic, warning continuation state, deterministic seed generation (luai_makeseed) and luaL_checkversion_ check host ABI/type sizes and provide runtime defaults." },
    ],
  },
  "lauxlib.h": {
    chapter: 1, evidence: "runnable",
    summary: "Declares the auxiliary library's public types and inline convenience macros: luaL_Reg and luaL_Buffer layouts, string/option/check helpers, luaL_newlib/argcheck/argexpected macros, error and file-handle constants, buffer append/prep helpers, and compatibility integer/unsigned wrappers.",
  },
  "lbaselib.c": {
    chapter: 1, evidence: "runnable",
    summary: "Defines the base library: print/warn, tonumber and error, metatable access, raw operations, collectgarbage, type/next/pairs/ipairs and continuation-aware iterators, load/loadfile/dofile, assert/select, pcall/xpcall and tostring. Each function validates its arguments and returns a documented count of stack results.",
  },
  "lcode.c": {
    chapter: 13, evidence: "runnable",
    summary: "Emits and patches Lua bytecode for one FuncState. It manages register freeing, constant-table interning (numbers, strings, integers, booleans, nil), expression discharge into registers/constants/RK operands, jump-list concatenation/patching, line-info recording, table constructor sizing, binary/unary operator codegen (including OP_MMBIN fallbacks), and final Proto cleanup.",
    sections: [
      { from: 1, to: 233, title: "Expression constants and control jumps", rationale: "hasjumps/tonumeral/exp2const read expdesc state; semerror reports compiler errors; nil/ret/condjump create instructions; getjump/fixjump/jump encode and decode signed jump offsets." },
      { from: 234, to: 475, title: "Patch lists and emission primitives", rationale: "getlabel/patchtestreg/removevalues/patchlistaux rewrite pending jump lists; luaK_patchlist/tohere finalize targets; savelineinfo records PC-to-line data; luaK_code and codeABCk/ABx/codeAsBx/codesJ construct 32-bit words; codeextraarg emits Ax." },
      { from: 476, to: 800, title: "Registers, constants and materialization", rationale: "checkstack/reserveregs/freereg manage the register watermark; addk/key table-side entries store constants; luaK_codek/intK/floatK/stringK emit loads; exp2const and setreturns/luaK_vapar2local handle multiple returns and varargs." },
      { from: 801, to: 1320, title: "Expression discharge and conditions", rationale: "dischargevars/discharge2reg/exp2nextreg/exp2anyreg/exp2RK place an expression in a register or RK operand; storevar emits assignments; goiftrue/goiffalse and jumps/not handle boolean conditions; indexed/self emit table field access." },
      { from: 1321, to: 1935, title: "Operators, constructors and prototype finish", rationale: "validop/constfolding fold constants; codebinexpval/finishbinexpval pair arithmetic with fallback instructions; prefix/infix/posfix implement unary, binary, comparison, concat and logical operators; settablesize prepares NEWTABLE; luaK_finish finalizes the code array." },
    ],
  },
  "lcode.h": {
    chapter: 5, evidence: "runnable",
    summary: "Declares compiler-codegen interfaces: NO_JUMP sentinel, BinOpr/UnOpr operator enums, luaK_codeABC and instruction constructors, jump-patch and expression-discharge entry points, line info and prototype sizing hooks used by lparser.c.",
  },
  "lcorolib.c": {
    chapter: 1, evidence: "runnable",
    summary: "Implements the coroutine library: auxresume validates and transfers arguments/results around lua_resume, luaB_coresume/cowrap/auxwrap expose resumes and wrapped errors, create/status/running/yieldable query or drive coroutine state, yield suspends the current thread, and close reports/forces closure.",
  },
  "lctype.c": {
    chapter: 13, evidence: "runnable",
    summary: "Provides the default locale-independent ctype lookup tables used when Lua does not compile with the system ctype implementation. It defines identifier/character class bit masks used by the lexer.",
  },
  "lctype.h": {
    chapter: 13, evidence: "runnable",
    summary: "Defines Lua's lexer character-class tests. With LUA_USE_CTYPE it delegates to system ctype; otherwise it uses bit tests (ALPHABIT..XDIGITBIT and lislalpha/lisdigit/lisspace/lisprint/lisxdigit/ltolower) so source classification does not depend on process locale.",
  },
  "ldblib.c": {
    chapter: 12, evidence: "runnable",
    summary: "Implements the debug library as a thin layer over ldebug.c and lua_State internals: registry/metatable/uservalue access, stack and local/upvalue inspection, upvalue IDs/join, hook get/set with masks/counts, debug.debug prompt loop, and traceback construction. Host prompt/IO paths are not used by the curriculum fixtures.",
  },
  "ldebug.c": {
    chapter: 12, evidence: "runnable",
    summary: "Implements line lookup, hooks and symbolic diagnostics. getfuncline/getbaseline decode lineinfo and abslineinfo; get/setstack/local info inspect CallInfo frames; findsetreg and getobjname/basicgetobjname reconstruct register/field/method names from bytecode; error formatters attach variable information; traceexec/tracecall invoke hooks and count events.",
    sections: [
      { from: 1, to: 180, title: "PC-to-line and hooks", rationale: "currentpc/getbaseline/getfuncline/getcurrentline convert PCs into source lines; settraps resets hook state; hook getters/setters and getstack expose frame positions." },
      { from: 181, to: 440, title: "Local, line and function introspection", rationale: "upvalname/findvararg/findlocal/getlocal/setlocal resolve variable names and slots; funcinfo/collectvalidlines/auxgetinfo/lua_getinfo fill lua_Debug fields from closures and frames." },
      { from: 441, to: 680, title: "Abstract interpretation for names", rationale: "filterpc/findsetreg trace register writes backward; kname/basicgetobjname/rname/isEnv/getobjname map setting opcodes to local/upvalue/global/field/method names; funcnamefromcode/call derive traceback names." },
      { from: 681, to: 980, title: "Error and hook reporting", rationale: "instack/getupvalname/varinfo describe operand locations; typeerror/callerror/forerror/concat/order/integer/global errors build messages; addinfo/errormsg/runerror attach locations; tracecall/traceexec dispatch hooks." },
    ],
  },
  "ldebug.h": {
    chapter: 12, evidence: "runnable",
    summary: "Declares debug internals: pcRel relative PC type, ci_func access to a frame's closure, resethookcount, ABSLINEINFO encoding macros and MAXIWTHABS; these are shared by the VM and debug/error code.",
  },
  "ldo.c": {
    chapter: 7, evidence: "runnable",
    summary: "Drives calls, stack growth and protected execution. luaD_precall/pretailcall/poscall create and finish C/Lua frames; relstack/correctstack/reallocstack/growstack relocate stack pointers safely; luaD_rawrunprotected plus throw/errerr implement longjmp recovery; resume/yieldk handle coroutines; parser calls and anchorobject handle protected parsing/objects; close paths invoke __close.",
    sections: [
      { from: 1, to: 230, title: "Protected-call and error primitives", rationale: "lua_longjmp and LUAI_TRY/THROW implement error jumps; seterrorobj places error values; throw/baselevel/errerr unwind or panic; rawrunprotected saves/restores errorJmp/status." },
      { from: 231, to: 440, title: "Stack primitives", rationale: "checkminstack/growstack/reallocstack/shrinkstack allocate and relocate stack slots; relstack/correctstack update state/frame/upvalue pointers after movement; stackinuse/stacksize compute usage." },
      { from: 441, to: 605, title: "Calls, hooks and argument movement", rationale: "luaD_hook/hookcall/rethook invoke debug hooks; tryfuncTM tries __call; genmoveresults/moveresults shift call arguments/results; luaD_poscall completes a frame and restores the caller." },
      { from: 606, to: 805, title: "Precall, tailcalls and Lua call entry", rationale: "precallC opens C frames; luaD_pretailcall and luaD_precall set up CallInfo for Lua closures, adjust parameters and return to the VM; luaD_call/callnoyield invoke functions from C." },
      { from: 806, to: 1175, title: "Resume, yield, close and protected parser", rationale: "finishpcallk/finishCcall/findpcall manage C continuations and pcall unwinding; resume/resume_error/precover/lua_resume and lua_yieldk run coroutines; closeprotected/close upvalues and TBC; f_parser invokes parser/undump inside protected execution." },
    ],
  },
  "ldo.h": {
    chapter: 7, evidence: "runnable",
    summary: "Declares call/stack/error APIs and fast inline helpers: condmovestack/condmovestack variants, luaD_checkstack macros, savestack/restorestack, checkstackp, and LUAI_MAXCCALLS for recursion limits.",
  },
  "ldump.c": {
    chapter: 13, evidence: "runnable",
    summary: "Serializes a compiled Proto tree into Lua's binary chunk format. DumpState buffers through a lua_Writer; dumpVector/Literal/Block/Align/Byte/Varint/Size/Int/Number/Integer/String write typed fields; dumpHeader/Function/Code/Constants/Protos/Upvalues/Debug recursively describe chunk content with deduplicated strings.",
  },
  "lfunc.c": {
    chapter: 7, evidence: "runnable",
    summary: "Creates and maintains closures, UpVals, to-be-closed slots and Protos. newCclosure/newLclosure reserve upvalue arrays; findupval/open/close upvalues transition between stack pointers and closed values; newtbcupval/closeprotected via close manage __close order; newproto/freeproto allocate/free prototype arrays; getlocalname reads debug locals.",
    sections: [
      { from: 1, to: 110, title: "Closures and open upvalues", rationale: "newCclosure/newLclosure allocate closure objects and initialize upvalue lists; initupvals sets closed values; newupval/findupval link open UpVals to stack levels." },
      { from: 111, to: 240, title: "To-be-closed values and upvalue closing", rationale: "callclosemethod/checkclosemth/prepcallclosemth locate and invoke __close; newtbcupval links tbclist entries; unlink/closeupval copy open values when leaving scope; poptbclist walks deltas." },
      { from: 241, to: 315, title: "Proto allocation and locals", rationale: "luaF_newproto allocates and initializes arrays/fields, freeproto releases them, and getlocalname scans Proto locvars for debug names." },
    ],
  },
  "lfunc.h": {
    chapter: 7, evidence: "runnable",
    summary: "Declares closure/UpVal/Proto helpers and layout macros: sizeCclosure/sizeLclosure calculate object sizes, isintwups identifies UpVals embedded in closures, MAXUPVAL, upisopen/uplevel test open pointers, MAXMISS and CLOSEKTOP support close handling.",
  },
  "lgc.c": {
    chapter: 14, evidence: "runnable",
    summary: "Implements Lua's collector: allocation and GC debt, barrier marking, tricolor propagation through tables/protos/closures/threads/userdata, weak/ephemeron fixpoints, finalizer lists, incremental atomic/sweep phases, and generational minor/major collection with age promotion and mode entry/exit.",
    sections: [
      { from: 1, to: 330, title: "Color tests, barriers and allocation", rationale: "mask/color helpers and markvalue/key/object macros set gray/black states; objsize dispatches object sizes; clearkey/iscleared identify dead weak keys; barrier/barrierback preserve invariants for black mutations; fix marks permanent objects; newobj allocates GC objects with debt updates." },
      { from: 331, to: 830, title: "Graph traversal and weak tables", rationale: "markmt/beingfnz/upvals and restartcollection seed roots; traverseweakvalue/ephemeron/strongtable handle weak values/keys and ephemerons; traverseudata/proto/closures/thread walk fields; propagatemark drains gray lists; convergeephemerons computes liveness fixpoint while clearbykeys/values clean dead weak entries." },
      { from: 831, to: 1230, title: "Freeing, sweeping and finalizers", rationale: "freeupval/freeobj release object payloads; sweeplist/sweeptolive sweep lists based on white marks; checkSizes/tryagain (via lmem) account frees; udata2finalize/GCTM/callallpendingfinalizers run __gc; checkfinalizer moves objects to finobj; sweep2old/sweepgen partition generational lists." },
      { from: 1231, to: 1535, title: "Generational phases and cycle finishing", rationale: "correctgraylists/markold/finishgencycle maintain age/old lists; youngcollection/minor2inc/entergen/luaC_changemode/fullgen implement minor collections and mode switching; atomic resolves finalizers/weak tables; freeallobjects closes a state." },
      { from: 1536, to: 1805, title: "Incremental atomic/sweep and stepping", rationale: "atomic finishes marking and fixes white state; sweepstep/step2pause/atomicstep/step2minor/singlestep implement the phase state machine; luaC_step/fullgc/runtilstate run bounded or full cycles; condGC/checkGC macros drive steps at allocation points." },
    ],
  },
  "lgc.h": {
    chapter: 14, evidence: "runnable",
    summary: "Defines collector constants and inline operations. It names all nine gcstate phases and GCSTP stop bits, provides bit/color helpers (WHITE0/1, BLACK, FINALIZED, age tags G_NEW..G_OLD, getage/setage/isold), pause/step constants, and barrier/gc macros used across Lua.",
  },
  "linit.c": {
    chapter: 11, evidence: "runnable",
    summary: "Defines the standard library table and luaL_openselectedlibs, which walks enabled library entries, opens each with luaL_requiref and balances the stack. The browser WASM build opens the non-host libraries while io/os/package remain source-only.",
  },
  "liolib.c": {
    chapter: 11, evidence: "source-only",
    summary: "Implements Lua's host I/O library over C stdio. Its helper layer adapts fopen/fread/fwrite/fseek/ferror/clearerr, file userdata holds FILE* and close state, metatable methods implement open/close/read/write/seek/flush/lines, and standard streams plus default input/output are bound at open time. Browser WASM does not expose this host filesystem path.",
  },
  "ljumptab.h": {
    chapter: 6, evidence: "runnable",
    summary: "Provides VM dispatch macros for jump-table and switch builds. vmdispatch computes goto targets, vmcase labels opcodes, and vmbreak refetches the next instruction and dispatches; both layouts share the same vmcase bodies in lvm.c.",
  },
  "llex.c": {
    chapter: 13, evidence: "runnable",
    summary: "Implements incremental Lua lexing. save/save_and_next accumulate token bytes; luaX_init interns reserved words; errors include source/token text; luaX_setinput initializes the lexer; read_numeral/read_string/read_long_string decode literals and escapes; llex classifies the next token; luaX_next/lookahead advance tokens using the ZIO stream.",
    sections: [
      { from: 1, to: 243, title: "Lexer state, errors and reserved words", rationale: "lexerror/token2str/syntaxerror build diagnostics; luaX_newstring interns names; inclinenumber/setinput initialize position/source/buffers; check_next1/2 scan multi-character operators." },
      { from: 244, to: 466, title: "Literal scanning", rationale: "read_numeral parses integer/float forms; skip_sep/read_long_string handle bracket strings; esccheck/gethexa/readhexa/utf8/readdecesc decode escapes; read_string scans delimited strings and reports malformed escapes." },
      { from: 467, to: 605, title: "Token classification and advance", rationale: "llex skips whitespace/comments and switches on digits, identifiers/underscores, quotes and operators; luaX_next updates token/line state; lookahead fills a second token without consuming it." },
    ],
  },
  "llex.h": {
    chapter: 13, evidence: "runnable",
    summary: "Declares token codes, reserved-word limits, Token/SemInfo, LexState (stream, buffers, current token, lookahead, source/line counters) and FuncState/LexState glue plus Dyndata; shared by lexer, parser and error formatting.",
  },
  "llimits.h": {
    chapter: 4, evidence: "runnable",
    summary: "Defines platform-independent limits, casts and numeric hooks. It centralizes pointer/integer bits, size and memory limits, pointer-to-integer conversions, branch hints, assertion macros, numeric operation wrappers (idiv/mod/pow/etc.) and number-to-integer conversion tests.",
  },
  "lmathlib.c": {
    chapter: 1, evidence: "runnable",
    summary: "Implements the math library: checked numeric unary/binary functions (abs/sin/cos/tan/asin/acos/atan/floor/ceil/fmod/modf/sqrt/ult/log/exp/deg/rad/frexp/ldexp/min/max/type), conversion helpers preserving integer results, and a deterministic-seed-capable random implementation with integer-range handling plus hyperbolic/log10 extensions.",
  },
  "lmem.c": {
    chapter: 14, evidence: "runnable",
    summary: "Provides the memory allocation primitives over the global allocator. firsttry/cantryagain/tryagain call the allocator, update GCdebt, trigger emergency full GC when allowed and retry before raising memory errors; luaM_toobig reports overflow; grow/shrinkarray and malloc/free/safe wrappers check sizes and maintain linked blocks.",
    sections: [
      { from: 1, to: 160, title: "Allocation retry and size errors", rationale: "firsttry/cantryagain/tryagain call the allocator, track GC debt and attempt emergency collection; toobig/free provide the final error and free accounting." },
      { from: 161, to: 216, title: "Reallocation and vector helpers", rationale: "luaM_realloc_ handles alloc/free/realloc plus debt; saferealloc/malloc wrap failure handling; growaux/shrinkvector check sizes and reallocate arrays." },
    ],
  },
  "lmem.h": {
    chapter: 14, evidence: "runnable",
    summary: "Defines memory allocation macros and declarations: size checks/tests, limitN safeguards, luaM_realloc/free/new/newvector/growvector/shrinkvector wrappers and object/block allocation helpers; every allocation path preserves GC debt accounting.",
  },
  "loadlib.c": {
    chapter: 11, evidence: "source-only",
    summary: "Implements the package/require machinery and dynamic library loader. Path substitution and searchers (preload, Lua file, C library, C root) locate loaders; checkload executes loader functions; findloader/ll_require implement caching and error aggregation; platform branches call dlopen/dlsym or Windows equivalents. Browser WASM does not include host filesystem/dynamic-loader support, so this file is reviewed from source only.",
  },
  "lobject.c": {
    chapter: 3, evidence: "runnable",
    summary: "Implements value-centric helpers: integer/float arithmetic and raw operations, hexadecimal/manual float parsing and string-to-number conversion, UTF-8 encoding, number-to-string formatting, generic string conversion, formatted message construction via a growable buffer, and chunk-id shortening for diagnostics.",
    sections: [
      { from: 1, to: 196, title: "Numeric arithmetic and conversion", rationale: "ceil/mantissa/applyparam adapt double math helpers; intarith/numarith/rawarith perform checked integer or float operations; luaO_arith layers metamethod fallback via ltm.c." },
      { from: 197, to: 383, title: "String/number parsing", rationale: "hex digit helpers, hex float parsing, decimal parsing and luaO_str2num validate syntax, whitespace and overflow before writing integer/float TValues." },
      { from: 384, to: 700, title: "UTF-8, formatting, messages and chunk ids", rationale: "luaO_utf8esc encodes codepoints; tostringbuff/luaO_tostring format numbers; BuffFS builds vfstring output incrementally; luaO_chunkid shortens long/filename sources for error prefixes." },
    ],
  },
  "lobject.h": {
    chapter: 3, evidence: "runnable",
    summary: "Defines Lua's tagged value and object layout. It specifies tag bits/variants and constants, the Value/TValue/StackValue layouts, accessors and setters for every tag, CommonHeader/GCObject, TString/Table/Node/UpVal/Closure/Proto/Udata/thread structures, collectable tags, key encoding and helper macros.",
    sections: [
      { from: 1, to: 66, title: "Base tags, variants and Value union", rationale: "LUA_T* extra tags, makevariant, Value union, GCObject forward declaration and TValuefields define the raw representation shared by all values." },
      { from: 67, to: 370, title: "TValue tests, accessors and setters", rationale: "raw/variant tag helpers, checktag/type, nil/boolean/thread tags and setters, collectable bit, numeric/string variants, value accessors and setobj family implement tagged-value safety." },
      { from: 371, to: 540, title: "Strings, userdata and tables", rationale: "short/long/external TString tags and accessors, Udata/UValue layouts, table accessors and allocation/wrapper helpers define collectable payload access." },
      { from: 541, to: 736, title: "Proto, closures and upvalues", rationale: "Upvaldesc/LocVar/AbsLineInfo and Proto layout, Proto flags/helpers, closure variant tags and CClosure/LClosure/Closure/UpVal layouts plus accessors support functions and captures." },
      { from: 737, to: 840, title: "Tables, nodes, keys and formatting", rationale: "Node/NodeKey fields and key test/set helpers, Table layout and accessors, modulo/size helpers, UTF8 buffer size and pushvfstring declaration complete the object model." },
    ],
  },
  "lopcodes.c": {
    chapter: 5, evidence: "runnable",
    summary: "Stores the opcode metadata table luaP_opmodes. Its opmode() rows bind each opcode to an encoding format, A/B/C/test/mode flags and display name; luaP_isIT/testITMode classify immediate/test operand forms used by codegen and the disassembler.",
  },
  "lopcodes.h": {
    chapter: 5, evidence: "runnable",
    summary: "Defines the 32-bit instruction encoding and opcode set. Bit positions/sizes for Op, A, B/C/vB/vC, Bx, Ax, sBx, sJ and k are given with getters/setters and constructors; limit constants describe signed/unsigned ranges; the OpCode enum lists all Lua 5.5 instructions and query helpers expose modes/flags.",
    sections: [
      { from: 1, to: 220, title: "Field layout, getters/setters and constructors", rationale: "SIZE/POS constants, signed offset helpers, GETARG/SETARG and CREATE_* macros encode/decode every instruction form, while MAXARG limits and MAXINDEXRK bound operands." },
      { from: 221, to: 445, title: "Opcode enum and metadata access", rationale: "The enum assigns numeric opcode IDs in canonical order; NUM_OPCODES, mode/flag query helpers and luaP_opmodes declarations explain dispatch and codegen metadata." },
    ],
  },
  "lopnames.h": {
    chapter: 5, evidence: "runnable",
    summary: "Defines the luaP_opnames[] string table whose entries correspond one-to-one with the OpCode enum order; used for disassembly, diagnostics and the debugger's opcode labels.",
  },
  "loslib.c": {
    chapter: 11, evidence: "source-only",
    summary: "Implements the host OS library: time/date conversion and formatting (strftime/localtime/gmtime and table fields), timezone/difftime, environment variables, temporary names, locale, clock and process exit, plus OS-specific system/execute/remove/rename branches. Browser WASM omits host OS services, so this file is reviewed from source only.",
  },
  "lparser.c": {
    chapter: 13, evidence: "runnable",
    summary: "Implements the single-pass recursive-descent parser. It manages LexState and nested FuncState/BlockCnt scopes, register/local variable allocation and upvalue discovery, block/label/goto resolution, function bodies and parameters, table constructors, expression precedence via subexpr, and all Lua 5.5 statements including global declarations, attributes and to-be-closed locals.",
    sections: [
      { from: 1, to: 560, title: "Parser state, locals, variables and assignments", rationale: "token checks/errors, local variable registration and scope adjustment, upvalue search/allocation, var/global lookup and singlevaraux resolve names into expdesc; buildvar/singlevar apply declaration forms." },
      { from: 561, to: 900, title: "Blocks, labels, gotos and function frames", rationale: "closegoto/solvegotos/createlabel manage labels and pending gotos; enter/leaveblock enforce scope rules; open_func/close_func create/finalize FuncState and Proto and link nested prototypes." },
      { from: 901, to: 1330, title: "Fields, constructors, functions and expressions", rationale: "field/yindex/recfield/listfield parse table constructors and call fields; parlist/body/funcargs handle function definitions and calls; primary/suffixed/simpleexp parse primary and unary expressions." },
      { from: 1331, to: 1610, title: "Operator precedence and control statements", rationale: "getbinopr/subexpr/expr implement precedence climbing and operator lowering via lcode; assign/conflict checks handle assignments; condition/goto/break/label/while/repeat statements generate jumps and scope updates." },
      { from: 1611, to: 2194, title: "Loops, conditionals, declarations and chunk entry", rationale: "forbody/fornum/forlist compile numeric/generic loops; if/while/repeat tests compile conditions; localfunc/attr/localstat and globalstat/function forms implement declarations; retstat/statement and mainfunc finish chunk parsing." },
    ],
  },
  "lparser.h": {
    chapter: 13, evidence: "runnable",
    summary: "Defines parser state shared with lcode: expdesc and expkind values, Vardesc/Labeldesc/Labellist/Dyndata, BlockCnt scope flags, FuncState and LexState links, register/variable predicates and the parser/statement declarations.",
  },
  "lprefix.h": {
    chapter: 2, evidence: "runnable",
    summary: "Sets portability feature macros before system headers (POSIX/XOPEN, large-file offsets, MSVC CRT warnings). Its contents are compile-time environment configuration and do not implement runtime Lua behavior.",
  },
  "lstate.c": {
    chapter: 4, evidence: "runnable",
    summary: "Creates, initializes, resets and destroys lua_State/global_State objects. Stack init/free, CallInfo allocation/shrink, registry/global/string/GC initialization, protected state opening/closing, warning dispatch and per-thread memory accounting live here; lua_newthread shares the global_State while giving each thread its own stack/frames.",
    sections: [
      { from: 1, to: 162, title: "State/memory helpers and CallInfo allocation", rationale: "setdebt and memory helpers adjust GC debt; fromstate, freeCI/shrinkCI and resetCI allocate/recycle CallInfo frames; checkcstack/incCstack enforce C-call limits." },
      { from: 163, to: 340, title: "Stack, registry, global init and thread creation", rationale: "stack_init/freestack allocate/free thread stacks; init_registry sets registry roots; f_luaopen initializes shared subsystems in protected context; preinit_thread/open_state/close_state manage lifecycle; newthread/freethread and closthread create/dispose threads." },
      { from: 341, to: 426, title: "State creation, shutdown and warnings", rationale: "lua_newstate allocates initial state and global pool; lua_close closes via protected close_state; warning helpers dispatch warning callbacks with continuation state." },
    ],
  },
  "lstate.h": {
    chapter: 4, evidence: "runnable",
    summary: "Defines per-thread and shared runtime structures. CallInfo unions/status bits, lua_State stack/GC/upvalue/frame fields, global_State allocator/GC/string/registry/metatable/thread fields, GCUnion type conversion macros, string-table/cache and stack limits are all declared here.",
    sections: [
      { from: 1, to: 186, title: "CallInfo, stack references and limits", rationale: "CallInfo layout/unions and callstatus constants describe frames; yieldable/getCcalls/incnny counts; EXTRA_STACK/STACK sizes and lua_State forward declarations support stack handling." },
      { from: 187, to: 284, title: "lua_State details", rationale: "CallInfo fields (func/top/previous/next/u/status) and lua_State stack, status, l_G, ci, stack limits, openupval, tbclist, base_ci, nci, errorJmp and hook fields define a thread." },
      { from: 285, to: 452, title: "global_State and GC unions", rationale: "global_State fields group allocator, GC lists/state/marks, strings, registry, metatables, warning/panic and mainthread; GCUnion and conversion macros recover typed objects from GCObject pointers." },
    ],
  },
  "lstring.c": {
    chapter: 8, evidence: "runnable",
    summary: "Implements string storage, hashing and interning. Short strings are registered in the seeded G(L)->strt bucket table (resize/tablerehash/rehash), while long and external strings may have separate storage. Creation, cache clearing, dead-string removal and short/long/external constructors maintain GC ownership and remove dead entries when needed.",
    sections: [
      { from: 1, to: 148, title: "Hashing, resize and cache", rationale: "luaS_hash hashes bytes with the per-state seed; luaS_hashlongstr caches long hashes; tablerehash/luaS_resize move short strings between buckets; clearcache/setup initialize string table, cache and reserved names." },
      { from: 149, to: 242, title: "Long/external headers and interning", rationale: "sizelngstr computes long-string storage; createstrobj fills header/contents; luaS_createlngstrobj creates long strings; luaS_remove unlinks short strings; growstrtab/internshrstr implement lookup and insertion into G(L)->strt." },
      { from: 243, to: 354, title: "String constructors and external strings", rationale: "luaS_newlstr chooses interning/long allocation; luaS_new creates from NUL-terminated text; newly external strings and normalization helpers set markers/ownership for collector-aware lifetime." },
    ],
  },
  "lstring.h": {
    chapter: 8, evidence: "runnable",
    summary: "Declares string creation/comparison helpers and inline constructors: luaS_hash/eqstr, short/long length limits, sizestrshr, luaS_newliteral, reserved-name test and eqshrstr used by parser/VM/GC.",
  },
  "lstrlib.c": {
    chapter: 1, evidence: "runnable",
    summary: "Implements Lua's string library. It includes length/substring/reverse/case/repetition/byte/char/dump, arithmetic helpers on string coercion, a backtracking pattern engine (character classes, sets, captures, quantifiers, anchors, gsub/gmatch), printf-style formatting, and binary pack/unpack with endianness/alignment/size validation.",
    sections: [
      { from: 1, to: 350, title: "Basic string operations and arithmetic conversion", rationale: "length/position helpers and byte/char/rep/lower/upper/dump functions read strings and build results; tonumber/arith/trymt mirror arithmetic string coercion and metamethod errors." },
      { from: 351, to: 980, title: "Pattern matching and substitution", rationale: "MatchState and Match captures track subject/pattern positions; class tests, match/quantifiers/captures implement a recursive matcher; find/match/gmatch iterate matches; gsub collects replacements and recursively expands function/table/string values." },
      { from: 981, to: 1400, title: "Number formatting", rationale: "adddigit/num2straux/quotefloat/checkformat build protected buffers and validate format directives; str_format handles flags, width, precision and integer/float argument conversion." },
      { from: 1401, to: 1901, title: "Binary pack/unpack and library registration", rationale: "Header/KOption parsing validates little/big endian, alignment and integer sizes; pack/unpack read/write bytes with sign/overflow checks; meta tables and luaopen_string register the functions." },
    ],
  },
  "ltable.c": {
    chapter: 9, evidence: "runnable",
    summary: "Implements Lua tables. It maintains the inverted array layout (values before t->array, length hint, forward tag bytes), computes main positions/hash chains for arbitrary keys, handles lookup/insert/set and Brent's variation in luaH_newkey, resizes/rehashes with optimal array sizing, iterates array/hash entries in luaH_next, and answers length via luaH_getn.",
    sections: [
      { from: 1, to: 390, title: "Hash functions, node access and iteration", rationale: "array/node limit helpers, hashpow2/hashmod/hashstr/hashboolean/hashpointer and hashfloat choose bucket positions; mainposition/equalkey/getgeneric implement lookup; keyinarray/testarrayindex classify integer keys; luaH_next walks array then nodes." },
      { from: 391, to: 760, title: "Table sizing and resize/rehash", rationale: "sizehash/freehash compute allocation/free; computesizes/countint/numusearray/numusehash measure occupancy; resizearray/setnodevector allocate layouts; reinsert/exchange/slice helpers move data; luaH_resize/rehash choose and apply the new layout." },
      { from: 761, to: 1230, title: "Insertion, lookups and writes", rationale: "luaH_new sets up an empty table; luaH_newkey resolves collisions with Brent displacement; getint/getshortstr/getstr/get implement specialized lookups; pset/rawfinishnodeset and luaH_set/finishset perform writes; luaH_getn finds border length." },
      { from: 1231, to: 1356, title: "Node metadata and key handling", rationale: "remaining helpers find free nodes, adjust node keys, handle dead keys and finish node placement ensuring bins/main positions remain consistent." },
    ],
  },
  "ltable.h": {
    chapter: 9, evidence: "runnable",
    summary: "Declares/defines table layout accessors: Node key/value helper macros, TM cache invalidation, dummynode/BITDUMMY flags, allocation sizing, array indexing helpers (inverted storage: values before t->array, lenhint, forward tags), fast integer access and result-status codes HOK/HNOTFOUND/HNOTATABLE.",
  },
  "ltablib.c": {
    chapter: 1, evidence: "runnable",
    summary: "Implements the table library: table length/argument checks, create/insert/remove/move, concat with buffer and numeric separators, pack/unpack, and a quicksort for table.sort with comparator support, pivot selection and bounded recursion.",
  },
  "ltm.c": {
    chapter: 10, evidence: "runnable",
    summary: "Implements metamethod storage and lookup: initialization of interned TM names, event-table lookups with negative cache registration, per-type metatable selection, calling unary/binary metamethods with stack-prepared arguments, arithmetic/order event dispatch, vararg tables/buildhiddenargs/adjustvarargs and vararg retrieval.",
    sections: [
      { from: 1, to: 180, title: "TM names, gettm and call helpers", rationale: "luaT_init interns metadata names; gettm/gettmbyobj resolve event values from tables/metatables; objtypename reports types; callTM prepares function and arguments and moves results back; callbinTM/trybinTM select and invoke binary events." },
      { from: 181, to: 365, title: "Operator-specific and vararg helpers", rationale: "binary integer/associative and comparison helpers wire events to specific operand layouts; createvarargtab/buildhiddenargs/adjustvarargs/getvararg(s) implement Lua 5.5 vararg-table conventions." },
    ],
  },
  "ltm.h": {
    chapter: 10, evidence: "runnable",
    summary: "Declares the TMS event enum/names and metamethod lookup helpers plus inline fasttm/gfasttm/checknoTM/maskflags/notm operations that read or record table metamethod caches; ttypename returns type names for diagnostics.",
  },
  "lua.h": {
    chapter: 2, evidence: "runnable",
    summary: "Declares the complete public Lua C API and constants: version numbers, type tags, status codes, registry/upvalue pseudo-indices, thread/state lifecycle, stack push/query/conversion, table access, loading/dumping, calls/continuations, GC control, hooks, warnings and debug APIs. Function declarations are decorated with LUA_API and parenthesized to avoid macro collisions.",
  },
  "luaconf.h": {
    chapter: 2, evidence: "runnable",
    summary: "Provides configuration macro definitions for platform/library exports, integer/float number types and formatting, API check macros, path/init environment variables, library names, buffer limits and platform feature switches (POSIX/Windows/C89/ctype). Its defaults choose the build's numeric precision and host-independent limits.",
  },
  "lualib.h": {
    chapter: 11, evidence: "runnable",
    summary: "Declares the standard library module names, require-table keys and open functions (base, package, coroutine, table, io, os, string, math, utf8 and debug), including compatibility helpers for opening libraries.",
  },
  "lundump.c": {
    chapter: 13, evidence: "runnable",
    summary: "Loads binary chunks into Proto/Closure objects. LoadState wraps a ZIO and checks header signature/version/format/size/endianness; loadByte/int/size/number/integer/string/varint read encoded fields; loadFunction/Code/Constants/Protos/Upvalues/Debug reconstruct the whole Proto tree; luaU_undump validates the header and returns the main closure.",
  },
  "lundump.h": {
    chapter: 13, evidence: "runnable",
    summary: "Defines binary chunk data codes (LUAC_DATA/INT/INST/NUM), version/format constants and the luaU_undump/luai_verifycode declarations shared with ldump/ldo.",
  },
  "lutf8lib.c": {
    chapter: 1, evidence: "runnable",
    summary: "Implements the UTF-8 library: codepoint decoding with strict/lax modes, length/codepoint/char/offset/iteration functions, relative position conversion, byte-range validation and generator state stored in userdata. It validates continuation bytes, overlong forms, surrogates and codepoint maxima.",
  },
  "lvm.c": {
    chapter: 6, evidence: "runnable",
    summary: "Implements the register VM and value/opcode helpers. It converts numbers, computes for-loop limits/steps, indexes with __index chains, concatenates/compares/lengths values, creates closures/varargs, and luaV_execute fetches each instruction and executes all opcode cases including fast arithmetic paths and slow MMBIN/metamethod fallbacks.",
    sections: [
      { from: 1, to: 290, title: "Conversions and numeric for-control helpers", rationale: "tonumber/float-to-integer conversion and forlimit/forprep/floatforloop implement exact integer/float loop setup and stepping rules." },
      { from: 291, to: 839, title: "Indexing, ordering, equality and concat", rationale: "finishget/finishset chain __index/__newindex; comparisons implement numeric/string/general ordering; equalobj implements Lua equality; concat collects strings/numbers or calls concat metamethod; objlen handles strings/tables/__len." },
      { from: 840, to: 1203, title: "Closures, finishOp and execute prologue", rationale: "pushclosure captures upvalues into a closure; finishOp completes instructions after metamethod yields; luaV_execute sets local base/ci pointers and handles initial entry before dispatch." },
      { from: 1204, to: 1979, title: "Opcode dispatch loop", rationale: "vmfetch/vmdispatch decode operands and enter vmcase bodies: moves/loads, arithmetic fast paths that skip MMBIN, comparisons/jumps, calls/returns, table/string/upvalue operations, vararg and close instructions." },
    ],
  },
  "lvm.h": {
    chapter: 6, evidence: "runnable",
    summary: "Declares VM-facing value helpers and inline conversion macros (tonumber/tonumberns/tointeger/tointegerns, intop, luaV_tonumber_, luaV_flttointeger, luaV_tointeger, comparisons/equality/order, concat/len/finishget/finishset, execute/objlen).",
  },
  "lzio.c": {
    chapter: 13, evidence: "runnable",
    summary: "Implements Lua's buffered input stream abstraction. luaZ_fill refills from the reader callback; luaZ_init sets reader/data; checkbuffer/luaZ_read copy bytes for loaders; luaZ_getaddr exposes available buffer windows for binary undumping.",
  },
  "lzio.h": {
    chapter: 13, evidence: "runnable",
    summary: "Defines ZIO (current/end pointers, reader/data, L) and Mbuffer buffers plus inline buffer access/reset/append macros and declarations for luaZ_init/fill/read/getaddr used by lexer and undump.",
  },
};
