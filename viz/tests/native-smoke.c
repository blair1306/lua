#include <stdio.h>
#include <string.h>

#include "bridge.h"
#include "lua.h"

int main(void) {
  const char *code = "local factor = 2\nlocal function twice(x) return x * factor end\nlocal t = setmetatable({}, {__index = {key = \"value\"}})\nt.extra = t.key\nlocal lhs = setmetatable({x = 1}, {__add = function(a, b) return a.x + b.x end})\nlocal result = lhs + {x = 2}\nlocal sum = 0\nfor i = 1, 3 do sum = sum + i end\nreturn twice(sum) + result - 3";
  const char *proto;
  const char *snapshot;
  int status;
  int count = 0;
  int saw_event = 0;
  const char *inspection_code =
    "local t = {}; t[1] = 11; t[2] = 22; t.label = 'intern-key'; "
    "for i = 1, 40 do t['k' .. i] = i end; "
    "_G.__inspect_table = t; _G.__inspect_string = 'intern-key'; return 0";

  if (viz_init() != LUA_OK) {
    fputs("viz_init failed\n", stderr);
    return 1;
  }
  if (viz_load(code, strlen(code)) != LUA_OK) {
    fputs("viz_load failed\n", stderr);
    return 1;
  }
  proto = viz_get_proto();
#ifdef OVERLAY_TEST
  {
    const char *address_field = strstr(proto, "\"address\":");
    const char *symbolic;
    unsigned int proto_address = 0;
    if (address_field == NULL ||
        sscanf(address_field, "\"address\":%u", &proto_address) != 1) {
      fputs("Proto address missing for symbolic execution\n", stderr);
      return 1;
    }
    symbolic = viz_symbolic_json(proto_address, 4, 0);
    if (strstr(symbolic, "\"timeline\":[") == NULL ||
        strstr(symbolic, "\"setPc\":") == NULL ||
        strstr(symbolic, "\"error\"") != NULL) {
      fputs("overlay symbolic register trace failed\n", stderr);
      return 1;
    }
  }
#endif
  if (strstr(proto, "\"instructions\"") == NULL || strstr(proto, "\"pc\":0") == NULL ||
      strstr(proto, "\"children\":[{\"name\":\"child 0\"") == NULL ||
      strstr(proto, "\"upvalues\":[{\"name\":\"factor\"") == NULL ||
      strstr(proto, "\"locals\":[") == NULL) {
    fputs("prototype bytecode missing\n", stderr);
    return 1;
  }
  do {
    status = viz_step();
    snapshot = viz_get_snapshot();
    if (strstr(snapshot, "\"valid\":true") != NULL)
      saw_event = 1;
    count++;
  } while (status == LUA_YIELD && count < 500);

  if (status != LUA_OK) {
    fprintf(stderr, "execution returned %d after %d steps\n", status, count);
    return 1;
  }
  if (!saw_event || count < 4) {
    fprintf(stderr, "instruction stepping did not produce enough events (%d)\n", count);
    return 1;
  }
  if (strstr(snapshot, "\"value\":12") == NULL) {
    fprintf(stderr, "expected returned result 12 in snapshot: %s\n", snapshot);
    return 1;
  }
  if (strstr(snapshot, "\"callInfos\":[") == NULL ||
      strstr(viz_get_threads_json(), "\"threads\":[") == NULL ||
      strstr(viz_get_trace_since(0), "\"total\":") == NULL ||
      strstr(viz_get_console_since(0), "\"entries\":[") == NULL ||
      strstr(viz_get_thread_snapshot_json(0xffffffffU), "\"error\"") == NULL) {
    fputs("CallInfo frame, thread, incremental trace, or console inspection missing\n", stderr);
    return 1;
  }
#ifndef LUA_DEBUG
  if (strstr(viz_index_json(-1073742823), "\"valid\":true") == NULL) {
    fputs("C API index resolution missing\n", stderr);
    return 1;
  }
#endif
  if (strstr(viz_get_abi_json(), "\"TValue\"") == NULL ||
      strstr(viz_get_blocks(), "\"address\"") == NULL ||
      strstr(viz_get_gc_json(), "\"stateName\"") == NULL ||
      strstr(viz_get_gc_json(), "\"allgc\"") == NULL ||
      strstr(viz_get_gc_json(), "\"count\"") == NULL ||
      strstr(viz_get_gc_json(), "\"whiteCycle\"") == NULL) {
    fputs("ABI or allocator metadata missing\n", stderr);
    return 1;
  }
  if (strstr(viz_inspect_gc_list_json(0, 0, 4), "\"objects\":[") == NULL ||
      strstr(viz_inspect_gc_list_json(0, 0, 4), "\"hasNext\":") == NULL) {
    fputs("paginated GC list inspector failed\n", stderr);
    return 1;
  }
  if (viz_gc_step() < 0) {
    fputs("Lua GC single-step failed\n", stderr);
    return 1;
  }
#ifdef OVERLAY_TEST
  if (strstr(viz_get_trace(), "\"category\":\"compiler\"") == NULL ||
      strstr(viz_get_trace(), "\"file\":\"lcode.c\"") == NULL ||
      strstr(viz_get_trace(), "\"expdesc\":{\"kind\":") == NULL ||
      strstr(viz_get_trace(), "\"blocks\":[{\"address\":") == NULL ||
       strstr(viz_get_trace(), "\"file\":\"lparser.c\"") == NULL ||
       strstr(viz_get_trace(), "\"category\":\"vm\",\"name\":\"fetch\"") == NULL ||
       strstr(viz_get_trace(), "\"category\":\"table\"") == NULL ||
      strstr(viz_get_trace(), "\"file\":\"ltable.c\"") == NULL ||
      strstr(viz_get_trace(), "\"category\":\"gc\"") == NULL ||
      strstr(viz_get_trace(), "\"category\":\"call\"") == NULL ||
      strstr(viz_get_trace(), "\"category\":\"upvalue\"") == NULL ||
      strstr(viz_get_trace(), "\"category\":\"coroutine\"") == NULL ||
      strstr(viz_get_trace(), "\"category\":\"metamethod\"") == NULL) {
    fprintf(stderr, "expected compiler/table/GC/call/upvalue/coroutine/metamethod overlay traces, got: %s\n", viz_get_trace());
    return 1;
  }
  if (strstr(viz_get_trace(), "\"diffs\":[{") == NULL ||
      strstr(viz_get_trace(), "\"region\":\"active-stack\"") == NULL ||
      strstr(viz_get_trace(), "\"oldHex\":") == NULL ||
      strstr(viz_get_trace(), "\"newHex\":") == NULL) {
    fputs("per-hook memory-diff payload missing from native trace\n", stderr);
    return 1;
  }
#endif
  if (viz_load(inspection_code, strlen(inspection_code)) != LUA_OK) {
    fputs("inspector fixture did not compile\n", stderr);
    return 1;
  }
  status = LUA_YIELD;
  count = 0;
  while (status == LUA_YIELD && count++ < 1000)
    status = viz_step();
  if (status != LUA_OK) {
    fputs("inspector fixture did not execute\n", stderr);
    return 1;
  }
#ifdef OVERLAY_TEST
  if (strstr(viz_get_trace(), "\"rehash\":{\"oldArray\":") == NULL) {
    fputs("table rehash sizing trace missing\n", stderr);
    return 1;
  }
#endif
  {
    const char *all_blocks = viz_get_blocks();
    const char *cursor = all_blocks;
    const char *table_json = NULL;
    const char *string_json = NULL;
    unsigned int table_address = 0;
    unsigned int string_address = 0;
    while ((cursor = strstr(cursor, "\"address\":")) != NULL) {
      unsigned int address;
      unsigned int size;
      unsigned int tag;
      if (sscanf(cursor, "\"address\":%u,\"size\":%u,\"tag\":%u",
                 &address, &size, &tag) == 3) {
        if ((tag & 0x0f) == 5 && table_address == 0) {
          unsigned int offset;
          for (offset = 0; offset < 256; offset += 24) {
            const char *candidate =
              viz_inspect_table_json(address, 0, offset, 24);
            if (strstr(candidate, "\"asize\":2") != NULL &&
                strstr(candidate, "\"value\":\"label\"") != NULL &&
                strstr(candidate, "\"value\":\"intern-key\"") != NULL) {
              table_address = address;
              table_json = candidate;
              break;
            }
            if (strstr(candidate, "\"nodes\":{\"offset\":") == NULL ||
                strstr(candidate, "\"truncated\":false}}") != NULL)
              break;
          }
        }
        if ((tag & 0x0f) == 4 && string_address == 0) {
          const char *candidate = viz_inspect_string_json(address, 0, 24);
          if (strstr(candidate, "\"contents\":\"intern-key\"") != NULL) {
            string_address = address;
            string_json = candidate;
          }
        }
      }
      cursor++;
    }
    if (table_address == 0 || table_json == NULL ||
        strstr(table_json, "\"nodes\":{\"offset\":") == NULL ||
        strstr(viz_inspect_table_json(table_address, 1, 0, 1),
               "\"value\":22") == NULL ||
        strstr(viz_inspect_table_json(table_address, 0, 24, 1),
               "\"offset\":24") == NULL) {
      fputs("native Table array/hash inspector failed\n", stderr);
      return 1;
    }
    if (string_address == 0 || string_json == NULL ||
        strstr(string_json, "\"short-interned\"") == NULL ||
        strstr(string_json, "\"slot\":105") == NULL) {
      fputs("native string intern/cache inspector failed\n", stderr);
      return 1;
    }
  }
  if (viz_load("local captured = 7; local function read() return captured end; return read()",
               strlen("local captured = 7; local function read() return captured end; return read()")) != LUA_OK) {
    fputs("UpVal fixture did not compile\n", stderr);
    return 1;
  }
  status = LUA_YIELD;
  count = 0;
  while (status == LUA_YIELD && count++ < 100) {
    status = viz_step();
    snapshot = viz_get_snapshot();
    if (strstr(snapshot, "\"openUpvalues\":[{") != NULL)
      break;
  }
  if (strstr(snapshot, "\"openUpvalues\":[{") == NULL) {
    fputs("open UpVal stack links were not exported\n", stderr);
    return 1;
  }
  {
    const char *tbc_code =
      "local mt = {__close = function() end}; "
      "local guard <close> = setmetatable({}, mt); return 1";
    if (viz_load(tbc_code, strlen(tbc_code)) != LUA_OK) {
      fputs("TBC fixture did not compile\n", stderr);
      return 1;
    }
  }
  status = LUA_YIELD;
  count = 0;
  while (status == LUA_YIELD && count++ < 100) {
    status = viz_step();
    snapshot = viz_get_snapshot();
    if (strstr(snapshot, "\"tbc\":[{") != NULL)
      break;
  }
  if (strstr(snapshot, "\"tbc\":[{") == NULL) {
    fputs("to-be-closed stack links were not exported\n", stderr);
    return 1;
  }
  status = LUA_YIELD;
  count = 0;
  while (status == LUA_YIELD && count++ < 100)
    status = viz_step();
  if (status != LUA_OK) {
    fputs("TBC fixture did not close normally\n", stderr);
    return 1;
  }
#ifdef OVERLAY_TEST
  if (strstr(viz_get_trace(), "\"category\":\"upvalue\",\"name\":\"tbc-pop\"") == NULL) {
    fputs("tbclist removal hook was not recorded\n", stderr);
    return 1;
  }
#endif
  {
    const char *runtime_error_code = "local t = {}; return t.missing()";
    if (viz_load(runtime_error_code, strlen(runtime_error_code)) != LUA_OK) {
      fputs("runtime-error fixture did not compile\n", stderr);
      return 1;
    }
    status = LUA_YIELD;
    count = 0;
    while (status == LUA_YIELD && count++ < 100)
      status = viz_step();
    if (status != LUA_ERRRUN) {
      fputs("intentional nil call did not return LUA_ERRRUN\n", stderr);
      return 1;
    }
#ifdef OVERLAY_TEST
    {
      const char *automatic = viz_error_symbolic_json();
      if (strstr(automatic, "\"proto\":") == NULL ||
          strstr(automatic, "\"kind\":\"field\"") == NULL ||
          strstr(automatic, "\"name\":\"missing\"") == NULL) {
        fprintf(stderr, "automatic runtime-error symbol trace failed: %s\n", automatic);
        return 1;
      }
    }
#endif
  }
  if (viz_load("local =", 7) != LUA_ERRSYNTAX) {
    fputs("invalid source did not return a syntax error\n", stderr);
    return 1;
  }
  printf("native Lua bridge smoke test passed: %d VM steps, nested Proto, result 12, syntax error\n", count);
  viz_reset();
  return 0;
}
