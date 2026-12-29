import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const repo = resolve(import.meta.dirname, "../..");
const overlay = resolve(import.meta.dirname, "../native/build/src");
const hooks = resolve(import.meta.dirname, "../native/luaviz_hooks.h");
const files = await readdir(repo, { withFileTypes: true });

await rm(overlay, { recursive: true, force: true });
await mkdir(overlay, { recursive: true });
for (const entry of files) {
  if (entry.isFile() && /\.(?:c|h)$/.test(entry.name)) {
    await cp(resolve(repo, entry.name), resolve(overlay, entry.name));
  }
}
await cp(hooks, resolve(overlay, "luaviz_hooks.h"));

const transforms = {
  "lcode.c": [
    ["  f->code[fs->pc++] = i;", '  f->code[fs->pc++] = i;\n  VIZ_TRACE("compiler", "emit", f, NULL, (int)i, fs->pc - 1);'],
    ["void luaK_patchlist (FuncState *fs, int list, int target) {", 'void luaK_patchlist (FuncState *fs, int list, int target) {\n  VIZ_TRACE("compiler", "patch-list", fs, NULL, list, target);'],
    ["int luaK_exp2anyreg (FuncState *fs, expdesc *e) {", "int luaK_exp2anyreg (FuncState *fs, expdesc *e) {\n  VIZ_EXPTRACE(e, fs);"],
  ],
  "lparser.c": [
    ["  buildvar(ls, str_checkname(ls), var);", "  buildvar(ls, str_checkname(ls), var);\n  VIZ_EXPTRACE(var, ls->fs);"],
    ["  else simpleexp(ls, v);", "  else simpleexp(ls, v);\n  VIZ_EXPTRACE(v, ls->fs);"],
    ["  leavelevel(ls);\n  return op;  /* return first untreated operator */", "  leavelevel(ls);\n  VIZ_EXPTRACE(v, ls->fs);\n  return op;  /* return first untreated operator */"],
  ],
  "llex.c": [
    ["    ls->t.token = llex(ls, &ls->t.seminfo);  /* read next token */", '    ls->t.token = llex(ls, &ls->t.seminfo);  /* read next token */\n  VIZ_TOKEN_TRACE(ls);'],
  ],
  "lapi.c": [
    ["  more = luaH_next(L, t, L->top.p - 1);", '  more = luaH_next(L, t, L->top.p - 1);\n  VIZ_TRACE("api", "table-next", t, L->top.p - 1, more, (int)(L->top.p - L->stack.p));'],
  ],
  "lfunc.c": [
    ["      return p;  /* return it */", '      VIZ_TRACE("upvalue", "reuse-open", p, level, (int)(level - L->stack.p), p->tt);\n      return p;  /* return it */'],
    ["  return newupval(L, level, pp);", '  { UpVal *uv = newupval(L, level, pp);\n    VIZ_TRACE("upvalue", "open", uv, level, (int)(level - L->stack.p), 0);\n    return uv;\n  }'],
    ["  L->tbclist.p = level;", '  L->tbclist.p = level;\n  VIZ_TRACE("upvalue", "tbc-mark", L, level, (int)(level - L->stack.p), level->tbclist.delta);'],
    ["  L->tbclist.p = tbc;", '  VIZ_TRACE("upvalue", "tbc-pop", L, tbc, (int)(tbc - L->stack.p), tbc->tbclist.delta);\n  L->tbclist.p = tbc;'],
    ["    setobj(L, slot, uv->v.p);", '    VIZ_TRACE("upvalue", "close", uv, uv->v.p, (int)(uv->v.p - s2v(L->stack.p)), (int)(level - L->stack.p));\n    setobj(L, slot, uv->v.p);'],
  ],
  "ldo.c": [
    ["l_noret luaD_throw (lua_State *L, TStatus errcode) {", 'l_noret luaD_throw (lua_State *L, TStatus errcode) {\n  VIZ_TRACE("error", "throw", L, L->errorJmp, errcode, L->status);'],
    ["  L->stack_last.p = L->stack.p + newsize;", '  L->stack_last.p = L->stack.p + newsize;\n  VIZ_TRACE("stack", "realloc", newstack, oldstack, oldsize, newsize);'],
    ["  ci->top.p = top;", '  ci->top.p = top;\n  VIZ_TRACE("call", "push-frame", ci, func, status, (int)(func - L->stack.p));'],
    ["  L->ci = ci->previous;  /* back to caller (after closing variables) */", '  VIZ_TRACE("call", "pop-frame", ci, ci->previous, nres, ci->callstatus);\n  L->ci = ci->previous;  /* back to caller (after closing variables) */'],
    ["      ci->callstatus |= CIST_TAIL;", '      VIZ_TRACE("call", "tail-call", ci, p, narg1, fsize);\n      ci->callstatus |= CIST_TAIL;'],
    ["  status = luaD_rawrunprotected(L, resume, &nargs);", '  VIZ_TRACE("coroutine", "resume", L, from, nargs, L->status);\n  status = luaD_rawrunprotected(L, resume, &nargs);'],
    ["  L->status = LUA_YIELD;", '  VIZ_TRACE("coroutine", "yield", L, ci, nresults, L->nci);\n  L->status = LUA_YIELD;'],
  ],
  "ltm.c": [
    ["    events->flags |= cast_byte(1u<<event);  /* cache this fact */", '    VIZ_TRACE("metamethod", "negative-cache", events, ename, event, events->flags);\n    events->flags |= cast_byte(1u<<event);  /* cache this fact */'],
    ["  else return tm;", '  else { VIZ_TRACE("metamethod", "lookup-hit", events, tm, event, ttype(tm)); return tm; }'],
    ["void luaT_trybinTM (lua_State *L, const TValue *p1, const TValue *p2,\n                    StkId res, TMS event) {", 'void luaT_trybinTM (lua_State *L, const TValue *p1, const TValue *p2,\n                    StkId res, TMS event) {\n  VIZ_TRACE("metamethod", "binary-fallback", (void *)p1, (void *)p2, event, ttype(p1));'],
  ],
  "lvm.c": [
    ["    vmfetch();", '    vmfetch();\n  VIZ_TRACE("vm", "fetch", ci, pc - 1, GET_OPCODE(i), (int)(pc - cl->p->code - 1));'],
    ["        setobj(L, uv->v.p, s2v(ra));", '        VIZ_TRACE("upvalue", "write", uv, uv->v.p, (int)(uv->v.p - s2v(L->stack.p)), (int)ttypetag(s2v(ra)));\n        setobj(L, uv->v.p, s2v(ra));'],
    ["      tag = luaT_callTMres(L, tm, t, key, val);  /* call it */", '      VIZ_TRACE("metamethod", "index-call", (void *)tm, (void *)t, loop, tag);\n      tag = luaT_callTMres(L, tm, t, key, val);  /* call it */'],
    ["    t = tm;  /* else try to access 'tm[key]' */", '    VIZ_TRACE("metamethod", "index-chain", (void *)t, (void *)tm, loop, tag);\n    t = tm;  /* else try to access \'tm[key]\' */'],
    ["      luaT_callTM(L, tm, t, key, val);", '      VIZ_TRACE("metamethod", "newindex-call", (void *)tm, (void *)t, loop, hres);\n      luaT_callTM(L, tm, t, key, val);'],
    ["    t = tm;  /* else must repeat assignment over 'tm' */", '    VIZ_TRACE("metamethod", "newindex-chain", (void *)t, (void *)tm, loop, hres);\n    t = tm;  /* else must repeat assignment over \'tm\' */'],
  ],
  "lstring.c": [
    ["  int osize = tb->size;", '  int osize = tb->size;\n  VIZ_TRACE("string", "table-resize", tb, tb->hash, osize, nsize);'],
    ["  TString **list = &tb->hash[lmod(h, tb->size)];", '  TString **list = &tb->hash[lmod(h, tb->size)];\n  VIZ_TRACE("string", "hash", *list, NULL, (int)h, (int)l);'],
    ["      /* found! */", '      VIZ_TRACE("string", "intern-hit", ts, NULL, (int)h, (int)l);\n      /* found! */'],
    ["  /* else must create a new string */", '  VIZ_TRACE("string", "intern-miss", *list, NULL, (int)h, (int)l);\n  /* else must create a new string */'],
    ["    if (strcmp(str, getstr(p[j])) == 0)  /* hit? */\n      return p[j];  /* that is it */", '    if (strcmp(str, getstr(p[j])) == 0) {  /* hit? */\n      VIZ_TRACE("string", "cache-hit", p[j], str, (int)i, j);\n      return p[j];  /* that is it */\n    }\n    VIZ_TRACE("string", "cache-miss", p[j], str, (int)i, j);'],
  ],
  "ltable.c": [
    ["  Node *mp = mainpositionTV(t, key);", '  Node *mp = mainpositionTV(t, key);\n  VIZ_TRACE("table", "main-position", t, mp, (int)(mp - t->node), t->lsizenode);'],
    ["    Node *f = getfreepos(t);  /* get a free place */", '    Node *f = getfreepos(t);  /* get a free place */\n    VIZ_TRACE("table", "free-position", t, f, (int)(mp - t->node), f != NULL ? (int)(f - t->node) : -1);'],
    ["    if (othern != mp) {  /* is colliding node out of its main position? */", '    if (othern != mp) {  /* is colliding node out of its main position? */\n      VIZ_TRACE("table", "brent-displace", t, othern, (int)(mp - t->node), (int)(f - t->node));'],
    ["      gnext(mp) = cast_int(f - mp);", '      gnext(mp) = cast_int(f - mp);\n      VIZ_TRACE("table", "chain-link", mp, f, (int)(mp - t->node), (int)(f - t->node));'],
    ["      *f = *mp;  /* copy colliding node into free pos. (mp->next also goes) */", '      VIZ_TRACE("table", "move-collision", mp, f, (int)(mp - t->node), (int)(f - t->node));\n      *f = *mp;  /* copy colliding node into free pos. (mp->next also goes) */'],
    ["  luaH_resize(L, t, asize, nsize);", "  VIZ_REHASH(t, ek, t->asize, sizenode(t), asize, nsize, ct.deleted);\n  luaH_resize(L, t, asize, nsize);"],
  ],
  "lgc.c": [
    ["  l_mem stepresult;", "  l_mem stepresult;\n  int oldstate = g->gcstate;"],
    ["  switch (g->gcstate) {", '  VIZ_TRACE("gc", "single-step", g, NULL, g->gcstate, fast);\n  switch (g->gcstate) {'],
    ["  g->gcstopem = 0;\n  return stepresult;", '  VIZ_TRACE("gc", "state-transition", g, NULL, oldstate, g->gcstate);\n  g->gcstopem = 0;\n  return stepresult;'],
    ["  GCObject *o = g->gray;\n  nw2black(o);", '  GCObject *o = g->gray;\n  VIZ_TRACE("gc", "mark-object", o, g->gray, o->tt, o->marked);\n  nw2black(o);'],
    ["  g->gcstate = GCSatomic;", '  VIZ_TRACE("gc", "atomic-start", g, grayagain, g->gcstate, g->gckind);\n  g->gcstate = GCSatomic;'],
    ["  if (g->sweepgc)\n    g->sweepgc = sweeplist(L, g->sweepgc, fast ? MAX_LMEM : GCSWEEPMAX);", '  VIZ_TRACE("gc", "sweep-step", g, g->sweepgc != NULL ? *g->sweepgc : NULL, nextstate, fast);\n  if (g->sweepgc)\n    g->sweepgc = sweeplist(L, g->sweepgc, fast ? MAX_LMEM : GCSWEEPMAX);'],
    ["static void atomic2gen (lua_State *L, global_State *g) {", 'static void atomic2gen (lua_State *L, global_State *g) {\n  VIZ_TRACE("gc", "generational-transition", g, g->allgc, g->gckind, KGC_GENMINOR);'],
    ["void luaC_barrier_ (lua_State *L, GCObject *o, GCObject *v) {", 'void luaC_barrier_ (lua_State *L, GCObject *o, GCObject *v) {\n  VIZ_TRACE("gc", "forward-barrier", o, v, G(L)->gcstate, G(L)->gckind);'],
    ["void luaC_barrierback_ (lua_State *L, GCObject *o) {", 'void luaC_barrierback_ (lua_State *L, GCObject *o) {\n  VIZ_TRACE("gc", "backward-barrier", o, G(L)->grayagain, G(L)->gcstate, getage(o));'],
    ["static void freeobj (lua_State *L, GCObject *o) {", 'static void freeobj (lua_State *L, GCObject *o) {\n  VIZ_TRACE("gc", "sweep-free", o, o->next, o->tt, o->marked);'],
    ["      if (iscleared(g, gckeyN(n)))  /* unmarked key? */\n        setempty(gval(n));  /* remove entry */", '      if (iscleared(g, gckeyN(n))) {  /* unmarked key? */\n        VIZ_TRACE("gc", "weak-clear-key", h, n, (int)(n - gnode(h, 0)), (int)(size_t)gckeyN(n));\n        setempty(gval(n));  /* remove entry */\n      }'],
    ["      GCObject *o = gcvalarr(h, i);\n      if (iscleared(g, o))  /* value was collected? */\n        *getArrTag(h, i) = LUA_VEMPTY;  /* remove entry */", '      GCObject *o = gcvalarr(h, i);\n      if (iscleared(g, o)) {  /* value was collected? */\n        VIZ_TRACE("gc", "weak-clear-value", h, o, (int)i, -1);\n        *getArrTag(h, i) = LUA_VEMPTY;  /* remove entry */\n      }'],
    ["      if (iscleared(g, gcvalueN(gval(n))))  /* unmarked value? */\n        setempty(gval(n));  /* remove entry */", '      if (iscleared(g, gcvalueN(gval(n)))) {  /* unmarked value? */\n        VIZ_TRACE("gc", "weak-clear-value", h, gcvalueN(gval(n)), -1, (int)(n - gnode(h, 0)));\n        setempty(gval(n));  /* remove entry */\n      }'],
  ],
};

for (const [file, replacements] of Object.entries(transforms)) {
  let content = await readFile(resolve(overlay, file), "utf8");
  const original = content;
  for (const [anchor, insertion] of replacements) {
    const count = content.split(anchor).length - 1;
    if (count !== 1) throw new Error(`${file}: expected one occurrence of overlay anchor, found ${count}: ${anchor}`);
    const line = original.slice(0, original.indexOf(anchor)).split("\n").length;
    const code = insertion.replaceAll("\n", `\n#line ${line + 1} "${file}"\n`);
    content = content.replace(anchor, `${code}\n#line ${line + 1} "${file}"`);
  }
  content = `#include "luaviz_hooks.h"\n#line 1 "${file}"\n${content}`;
  await writeFile(resolve(overlay, file), content);
}
{
  const file = "ltable.c";
  const path = resolve(overlay, file);
  const content = await readFile(path, "utf8");
  const anchor = "\n\n\nl_sinline Node *mainpositionfromnode";
  const count = content.split(anchor).length - 1;
  if (count !== 1) throw new Error(`${file}: expected one main-position helper anchor, found ${count}`);
  const original = await readFile(resolve(repo, file), "utf8");
  const symbolLine = original.slice(0, original.indexOf("l_sinline Node *mainpositionfromnode")).split("\n").length;
  await writeFile(path, content.replace(anchor,
    "\n\n\nNode *viz_luaH_mainposition (const Table *t, const TValue *key) {\n" +
    "  return mainpositionTV(t, key);\n}\n\n" +
    `#line ${symbolLine} "${file}"\n` +
    "l_sinline Node *mainpositionfromnode"));
}
{
  const file = "ldebug.c";
  const path = resolve(overlay, file);
  const content = await readFile(path, "utf8");
  const anchor = "\n\n/*\n** Try to find a name for a function based on the code that called it.";
  const count = content.split(anchor).length - 1;
  if (count !== 1) throw new Error(`${file}: expected one symbolic-execution helper anchor, found ${count}`);
  const original = await readFile(resolve(repo, file), "utf8");
  const symbolLine = original.slice(0, original.indexOf("/*\n** Try to find a name for a function based on the code that called it.")).split("\n").length;
  await writeFile(path, content.replace(anchor,
    "\n\nint viz_lua_findsetreg (const Proto *p, int lastpc, int reg) {\n" +
    "  if (lastpc < 0 || lastpc >= p->sizecode || reg < 0 || reg >= p->maxstacksize)\n" +
    "    return -1;\n" +
    "  return findsetreg(p, lastpc, reg);\n" +
    "}\n\n" +
    "const char *viz_lua_getobjname (const Proto *p, int lastpc, int reg,\n" +
    "                                const char **name) {\n" +
    "  return getobjname(p, lastpc, reg, name);\n" +
    "}\n\n" +
    `#line ${symbolLine} "${file}"\n` +
    "/*\n** Try to find a name for a function based on the code that called it."));
}
{
  const file = "lapi.c";
  const path = resolve(overlay, file);
  const content = await readFile(path, "utf8");
  const anchor = "/*\n** Convert a valid actual index (not a pseudo-index) to its address.\n*/";
  const count = content.split(anchor).length - 1;
  if (count !== 1) throw new Error(`${file}: expected one index2value helper anchor, found ${count}`);
  await writeFile(path, content.replace(anchor,
    "TValue *viz_lua_index2value (lua_State *L, int idx) {\n" +
    "  return index2value(L, idx);\n" +
    "}\n\n" +
    "#line 90 \"lapi.c\"\n\n" +
    anchor));
}
console.log(`Prepared clean overlay with ${files.filter((f) => f.isFile() && /\.(?:c|h)$/.test(f.name)).length} source files and ${Object.values(transforms).flat().length} C trace anchors.`);
