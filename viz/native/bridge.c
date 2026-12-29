#include <stdarg.h>
#include <setjmp.h>
#include <math.h>
#include <limits.h>
#include <ctype.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "lua.h"
#include "lauxlib.h"
#include "lualib.h"

#include "ldebug.h"
#include "lgc.h"
#include "lstring.h"
#include "ltable.h"
#include "lobject.h"
#include "lparser.h"
#include "llex.h"
#include "lstate.h"
#include "lopcodes.h"
#include "lopnames.h"
#include "lfunc.h"
#include "lvm.h"
#include "luaviz_hooks.h"

#ifndef LUA_DEBUG
extern Node *viz_luaH_mainposition(const Table *t, const TValue *key);
extern int viz_lua_findsetreg(const Proto *p, int lastpc, int reg);
extern const char *viz_lua_getobjname(const Proto *p, int lastpc, int reg,
                                      const char **name);
extern TValue *viz_lua_index2value(lua_State *L, int idx);
#endif

#define VIZ_MAX_BLOCKS 2048
#define VIZ_MAX_TRACES 4096
#define VIZ_TRACE_PAGE_SIZE 128
#define VIZ_JSON_SIZE 524288
#define VIZ_TRACE_JSON_SIZE 4194304
#define VIZ_GC_JSON_SIZE 32768
#define VIZ_GC_LIST_LIMIT 32
#define VIZ_MICRO_CONTINUE -100
#define VIZ_MICRO_HIT -101
#define VIZ_INSPECT_JSON_SIZE 262144
#define VIZ_CONSOLE_JSON_SIZE 131072
#define VIZ_CONSOLE_LINES 128
#define VIZ_CONSOLE_TEXT 400
#define VIZ_INSPECT_LIMIT 64
#define VIZ_SYMBOLIC_LIMIT 256
#define VIZ_DIFF_CACHE_SIZE 128
#define VIZ_DIFF_WINDOW 64
#define VIZ_DIFF_BYTES 16
#define VIZ_DIFFS_PER_TRACE 16
#define VIZ_TRANSITION_JSON_SIZE 262144
#define VIZ_MAX_SAVED_FRAMES 16
#define VIZ_MAX_SAVED_REGS 2048
#define VIZ_MAX_SAVED_TABLES 4
#define VIZ_MAX_TABLE_ENTRIES 64
#define VIZ_MAX_SAVED_UPVALUES 16
#define VIZ_MAX_TRANSITION_OPERANDS 12
#define VIZ_MAX_TRANSITION_HOOKS 48
#define VIZ_MAX_TRANSITION_CHANGES 48
#define VIZ_MAX_BRANCHES 16

typedef struct VizBlock {
  uint32_t id;
  uint32_t address;
  uintptr_t native_address;
  uint32_t size;
  uint32_t tag;
  uint32_t born;
  uint32_t freed;
} VizBlock;

typedef struct VizDiffRange {
  uint32_t address;
  uint32_t since_hook;
  uint8_t length;
  uint8_t region;
  uint8_t old_bytes[VIZ_DIFF_BYTES];
  uint8_t new_bytes[VIZ_DIFF_BYTES];
} VizDiffRange;

typedef struct VizStackDiffCache {
  const lua_State *state;
  uint8_t *bytes;
  size_t capacity;
  size_t length;
  uint32_t address;
  uint32_t last_hook;
  uint8_t initialized;
} VizStackDiffCache;

typedef struct VizObjectDiffCache {
  uint8_t *bytes;
  uint32_t size;
  uint32_t last_hook;
  uint8_t initialized;
} VizObjectDiffCache;

typedef struct VizConsoleEntry {
  uint32_t seq;
  uint32_t step;
  char stream[8];
  char text[VIZ_CONSOLE_TEXT];
} VizConsoleEntry;

typedef struct VizTrace {
  uint32_t hook;
  /** One-based runtime hook occurrence (0 for compiler-only traces). */
  uint32_t runtime_hook;
  uint32_t step;
  uint32_t subject;
  uint32_t aux;
  int32_t arg0;
  int32_t arg1;
  int32_t line;
  int32_t has_text;
  char text[64];
  int32_t has_rehash;
  uint32_t old_asize;
  uint32_t old_hsize;
  uint32_t new_asize;
  uint32_t new_hsize;
  uint32_t deleted_keys;
  int32_t has_expdesc;
  int32_t exp_kind;
  int32_t exp_info;
  int32_t exp_t;
  int32_t exp_f;
  int32_t fs_pc;
  int32_t fs_freereg;
  int32_t fs_nactvar;
  int32_t fs_nk;
  int32_t fs_depth;
  int32_t fs_block_count;
  uint32_t fs_blocks[16];
  int32_t fs_block_firstlabel[16];
  int32_t fs_block_firstgoto[16];
  int32_t fs_block_nactvar[16];
  uint8_t fs_block_upval[16];
  uint8_t fs_block_isloop[16];
  uint8_t fs_block_insidetbc[16];
  int32_t exp_treg;
  int32_t exp_idx;
  int32_t exp_ro;
  int32_t exp_keystr;
  int32_t exp_regidx;
  int32_t exp_varidx;
  int64_t exp_integer;
  double exp_number;
  uint32_t exp_string_address;
  char exp_string[48];
  uint8_t diff_count;
  uint8_t diff_truncated;
  VizDiffRange diffs[VIZ_DIFFS_PER_TRACE];
  char category[16];
  char name[24];
  char file[24];
} VizTrace;

static lua_State *mainL;
static lua_State *runL;
static int runref = LUA_NOREF;
static int runstatus = LUA_OK;
static int run_result_count = 0;
static int run_result_start = 0;
static uint32_t steps;
static uint32_t micro_target;
static uint32_t micro_seen;
static uint32_t runtime_hook_total;
static int micro_replay_started;
static uint32_t event_pc;
static uint32_t event_proto;
static uint32_t event_word;
static int event_line;
static int event_valid;
static uint32_t runtime_error_proto;
static int runtime_error_pc;
static int runtime_error_reg;
static VizBlock blocks[VIZ_MAX_BLOCKS];
static size_t block_count;
static uint32_t next_block_id = 1;
static VizTrace traces[VIZ_MAX_TRACES];
static size_t trace_count;
static VizObjectDiffCache object_diff_cache[VIZ_MAX_BLOCKS];
static VizStackDiffCache stack_diff_cache;
static int compiling;
static int micro_active;
static int micro_boundary_yield;
static jmp_buf micro_jmp;
static char snapshot_json[VIZ_JSON_SIZE];
static char proto_json[VIZ_JSON_SIZE];
static char blocks_json[VIZ_JSON_SIZE];
static char trace_json[VIZ_TRACE_JSON_SIZE];
static char abi_json[8192];
static char gc_json[VIZ_GC_JSON_SIZE];
static char table_inspect_json[VIZ_INSPECT_JSON_SIZE];
static char string_inspect_json[VIZ_INSPECT_JSON_SIZE];
static char symbolic_json[VIZ_INSPECT_JSON_SIZE];
static char index_json[8192];
static char threads_json[32768];
static char console_json[VIZ_CONSOLE_JSON_SIZE];
static VizConsoleEntry console_entries[VIZ_CONSOLE_LINES];
static uint32_t console_total;
static char warn_buffer[VIZ_CONSOLE_TEXT];
static size_t warn_length;

static uint32_t ptr32(const void *p) {
  return (uint32_t)(uintptr_t)p;
}

static void appendf(char *buffer, size_t capacity, size_t *used,
                    const char *format, ...) {
  va_list args;
  int written;
  if (*used >= capacity)
    return;
  va_start(args, format);
  written = vsnprintf(buffer + *used, capacity - *used, format, args);
  va_end(args);
  if (written > 0) {
    size_t amount = (size_t)written;
    *used += amount < capacity - *used ? amount : capacity - *used - 1;
  }
}

static void json_string(char *buffer, size_t capacity, size_t *used,
                        const char *value) {
  const unsigned char *p = (const unsigned char *)(value != NULL ? value : "");
  appendf(buffer, capacity, used, "\"");
  while (*p != '\0' && *used + 8 < capacity) {
    if (*p == '"' || *p == '\\')
      appendf(buffer, capacity, used, "\\%c", *p);
    else if (*p == '\n')
      appendf(buffer, capacity, used, "\\n");
    else if (*p == '\r')
      appendf(buffer, capacity, used, "\\r");
    else if (*p == '\t')
      appendf(buffer, capacity, used, "\\t");
    else if (*p < 0x20)
      appendf(buffer, capacity, used, "\\u%04x", (unsigned int)*p);
    else
      appendf(buffer, capacity, used, "%c", *p);
    p++;
  }
  appendf(buffer, capacity, used, "\"");
}

static void json_hex_bytes(char *buffer, size_t capacity, size_t *used,
                           const uint8_t *bytes, uint8_t length) {
  uint8_t i;
  appendf(buffer, capacity, used, "\"");
  for (i = 0; i < length; i++)
    appendf(buffer, capacity, used, "%02x", bytes[i]);
  appendf(buffer, capacity, used, "\"");
}

static void json_string_len(char *buffer, size_t capacity, size_t *used,
                            const char *value, size_t length) {
  const unsigned char *p = (const unsigned char *)value;
  size_t i;
  appendf(buffer, capacity, used, "\"");
  for (i = 0; i < length && *used + 8 < capacity; i++, p++) {
    if (*p == '"' || *p == '\\')
      appendf(buffer, capacity, used, "\\%c", *p);
    else if (*p == '\n')
      appendf(buffer, capacity, used, "\\n");
    else if (*p == '\r')
      appendf(buffer, capacity, used, "\\r");
    else if (*p == '\t')
      appendf(buffer, capacity, used, "\\t");
    else if (*p < 0x20)
      appendf(buffer, capacity, used, "\\u%04x", (unsigned int)*p);
    else
      appendf(buffer, capacity, used, "%c", *p);
  }
  appendf(buffer, capacity, used, "\"");
}

static const char *tag_name(const TValue *v) {
  switch (ttype(v)) {
    case LUA_TNIL: return "nil";
    case LUA_TBOOLEAN: return "boolean";
    case LUA_TLIGHTUSERDATA: return "lightuserdata";
    case LUA_TNUMBER: return ttisinteger(v) ? "integer" : "number";
    case LUA_TSTRING: return "string";
    case LUA_TTABLE: return "table";
    case LUA_TFUNCTION: return ttislcf(v) ? "C function" : "function";
    case LUA_TUSERDATA: return "userdata";
    case LUA_TTHREAD: return "thread";
    default: return "unknown";
  }
}

static void write_value(char *buffer, size_t capacity, size_t *used,
                        const TValue *v) {
  switch (ttype(v)) {
    case LUA_TNIL:
      json_string(buffer, capacity, used, "nil");
      break;
    case LUA_TBOOLEAN:
      json_string(buffer, capacity, used, l_isfalse(v) ? "false" : "true");
      break;
    case LUA_TNUMBER:
      if (ttisinteger(v))
        appendf(buffer, capacity, used, "%lld",
                (long long)ivalue(v));
      else if (isfinite(fltvalue(v)))
        appendf(buffer, capacity, used, "%.17g", fltvalue(v));
      else if (isnan(fltvalue(v)))
        json_string(buffer, capacity, used, "nan");
      else
        json_string(buffer, capacity, used, fltvalue(v) < 0 ? "-inf" : "inf");
      break;
    case LUA_TSTRING:
    {
      size_t length;
      const char *string = getlstr(tsvalue(v), length);
      json_string_len(buffer, capacity, used, string, length);
      break;
    }
    case LUA_TTABLE:
    case LUA_TFUNCTION:
    case LUA_TUSERDATA:
    case LUA_TTHREAD:
    case LUA_TLIGHTUSERDATA:
      appendf(buffer, capacity, used, "\"@0x%08x\"",
              ptr32(iscollectable(v) ? gcvalue(v) : pvalue(v)));
      break;
    default:
      json_string(buffer, capacity, used, "?");
      break;
  }
}

static int find_block(void *ptr) {
  size_t i;
  uint32_t address = ptr32(ptr);
  for (i = 0; i < block_count; i++) {
    if (blocks[i].address == address && blocks[i].freed == 0)
      return (int)i;
  }
  return -1;
}

static int find_block_containing(uint32_t address) {
  size_t i;
  for (i = 0; i < block_count; i++) {
    uint64_t start;
    uint64_t end;
    if (blocks[i].freed != 0)
      continue;
    start = blocks[i].address;
    end = start + blocks[i].size;
    if ((uint64_t)address >= start && (uint64_t)address < end)
      return (int)i;
  }
  return -1;
}

static void add_diff_range(VizTrace *trace, uint32_t address,
                           uint32_t since_hook, const uint8_t *old_bytes,
                           const uint8_t *new_bytes, uint8_t length,
                           uint8_t region) {
  VizDiffRange *diff;
  if (length == 0)
    return;
  if (trace->diff_count >= VIZ_DIFFS_PER_TRACE) {
    trace->diff_truncated = 1;
    return;
  }
  diff = &trace->diffs[trace->diff_count++];
  diff->address = address;
  diff->since_hook = since_hook;
  diff->length = length;
  diff->region = region;
  memcpy(diff->old_bytes, old_bytes, length);
  memcpy(diff->new_bytes, new_bytes, length);
}

static void capture_stack_diff(VizTrace *trace, lua_State *L) {
  size_t length;
  size_t common;
  size_t i;
  uint32_t address;
  const uint8_t *current;
  VizStackDiffCache *cache = &stack_diff_cache;
  if (L == NULL || L->stack.p == NULL || L->top.p < L->stack.p)
    return;
  if (cache->state != L) {
    cache->state = L;
    cache->length = 0;
    cache->initialized = 0;
  }
  length = (size_t)(L->top.p - L->stack.p) * sizeof(StackValue);
  address = ptr32(L->stack.p);
  current = (const uint8_t *)L->stack.p;
  if (cache->address != address) {
    cache->address = address;
    cache->initialized = 0;
  }
  if (length > cache->capacity) {
    size_t capacity = cache->capacity != 0 ? cache->capacity : 256;
    uint8_t *bytes;
    while (capacity < length)
      capacity *= 2;
    bytes = (uint8_t *)realloc(cache->bytes, capacity);
    if (bytes == NULL) {
      trace->diff_truncated = 1;
      cache->length = 0;
      return;
    }
    cache->bytes = bytes;
    cache->capacity = capacity;
  }
  if (!cache->initialized) {
    memcpy(cache->bytes, current, length);
    cache->length = length;
    cache->last_hook = trace->hook;
    cache->initialized = 1;
    return;
  }
  common = cache->length < length ? cache->length : length;
  i = 0;
  while (i < common) {
    size_t start;
    uint8_t old_bytes[VIZ_DIFF_BYTES];
    uint8_t new_bytes[VIZ_DIFF_BYTES];
    uint8_t changed = 0;
    if (cache->bytes[i] == current[i]) {
      i++;
      continue;
    }
    start = i;
    while (i < common && cache->bytes[i] != current[i] &&
           changed < VIZ_DIFF_BYTES) {
      old_bytes[changed] = cache->bytes[i];
      new_bytes[changed] = current[i];
      changed++;
      i++;
    }
    add_diff_range(trace, address + (uint32_t)start, cache->last_hook,
                   old_bytes, new_bytes, changed, 1);
  }
  /* Newly active slots were not part of the previous stack snapshot. */
  i = common;
  while (i < length) {
    size_t start;
    uint8_t old_bytes[VIZ_DIFF_BYTES] = {0};
    uint8_t new_bytes[VIZ_DIFF_BYTES];
    uint8_t changed = 0;
    while (i < length && current[i] == 0)
      i++;
    if (i == length)
      break;
    start = i;
    while (i < length && current[i] != 0 && changed < VIZ_DIFF_BYTES) {
      new_bytes[changed++] = current[i++];
    }
    add_diff_range(trace, address + (uint32_t)start, cache->last_hook,
                   old_bytes, new_bytes, changed, 1);
  }
  memcpy(cache->bytes, current, length);
  cache->length = length;
  cache->last_hook = trace->hook;
}

static void capture_object_diffs(VizTrace *trace, lua_State *L) {
  uint32_t stack_start = 0;
  uint32_t stack_end = 0;
  size_t block_index;
  if (L != NULL && L->stack.p != NULL && L->stack_last.p != NULL) {
    stack_start = ptr32(L->stack.p);
    stack_end = ptr32(L->stack_last.p);
  }
  for (block_index = 0; block_index < block_count; block_index++) {
    VizBlock *block = &blocks[block_index];
    VizObjectDiffCache *cache = &object_diff_cache[block_index];
    const uint8_t *current;
    size_t i;
    if (block->freed != 0 || block->size == 0 || block->native_address == 0)
      continue;
    if (stack_start != 0 && block->address >= stack_start &&
        block->address < stack_end)
      continue;  /* full active stack is captured as one dedicated region */
    current = (const uint8_t *)(uintptr_t)block->native_address;
    if (!cache->initialized || cache->size != block->size) {
      uint8_t *bytes = (uint8_t *)realloc(cache->bytes, block->size);
      if (bytes == NULL) {
        trace->diff_truncated = 1;
        continue;
      }
      cache->bytes = bytes;
      cache->size = block->size;
      memcpy(cache->bytes, current, block->size);
      cache->last_hook = trace->hook;
      cache->initialized = 1;
      continue;
    }
    /* Most allocations are unchanged between adjacent hooks. Keep the
       observation timestamp current without rescanning or copying them. */
    if (memcmp(cache->bytes, current, block->size) == 0) {
      cache->last_hook = trace->hook;
      continue;
    }
    i = 0;
    while (i < block->size) {
      size_t start;
      uint8_t old_bytes[VIZ_DIFF_BYTES];
      uint8_t new_bytes[VIZ_DIFF_BYTES];
      uint8_t changed = 0;
      if (cache->bytes[i] == current[i]) {
        i++;
        continue;
      }
      start = i;
      while (i < block->size && cache->bytes[i] != current[i] &&
             changed < VIZ_DIFF_BYTES) {
        old_bytes[changed] = cache->bytes[i];
        new_bytes[changed] = current[i];
        changed++;
        i++;
      }
      add_diff_range(trace, block->address + (uint32_t)start,
                     cache->last_hook, old_bytes, new_bytes, changed, 0);
    }
    memcpy(cache->bytes, current, block->size);
    cache->last_hook = trace->hook;
  }
}

static void capture_trace_diffs(VizTrace *trace, const void *subject,
                                const void *aux) {
  (void)subject;
  (void)aux;
  capture_stack_diff(trace, runL);
  capture_object_diffs(trace, runL);
}

static void reset_object_diff_cache(void) {
  size_t i;
  for (i = 0; i < block_count; i++)
    free(object_diff_cache[i].bytes);
  memset(object_diff_cache, 0, block_count * sizeof(object_diff_cache[0]));
}

static void clear_object_diff_cache(size_t index) {
  if (index >= VIZ_MAX_BLOCKS)
    return;
  free(object_diff_cache[index].bytes);
  memset(&object_diff_cache[index], 0, sizeof(object_diff_cache[index]));
}

static VizBlock *take_block_slot(void) {
  size_t i;
  if (block_count < VIZ_MAX_BLOCKS) {
    i = block_count++;
    memset(&blocks[i], 0, sizeof(blocks[i]));
    clear_object_diff_cache(i);
    return &blocks[i];
  }
  for (i = 0; i < block_count; i++) {
    if (blocks[i].freed != 0) {
      clear_object_diff_cache(i);
      memset(&blocks[i], 0, sizeof(blocks[i]));
      return &blocks[i];
    }
  }
  return NULL;
}

static void *viz_alloc(void *ud, void *ptr, size_t osize, size_t nsize) {
  void *next;
  int index = ptr != NULL ? find_block(ptr) : -1;
  (void)ud;
  if (nsize == 0) {
    if (ptr != NULL) {
      free(ptr);
      if (index >= 0) {
        blocks[index].freed = steps + 1;
        clear_object_diff_cache((size_t)index);
      }
      viz_trace_event("alloc", "free", "lmem.c", 176, ptr, NULL, (int)osize, 0);
    }
    return NULL;
  }
  next = realloc(ptr, nsize);
  if (next == NULL) {
    viz_trace_event("alloc", "failure", "lmem.c", 176, ptr, NULL, (int)osize, (int)nsize);
    return NULL;
  }
  if (ptr == NULL) {
    VizBlock *b = take_block_slot();
    if (b != NULL) {
      b->id = next_block_id++;
      b->address = ptr32(next);
      b->native_address = (uintptr_t)next;
      b->size = (uint32_t)nsize;
      b->tag = (uint32_t)osize;
      b->born = steps + 1;
      b->freed = 0;
    }
    viz_trace_event("alloc", "alloc", "lmem.c", 176, next, NULL, (int)nsize, (int)osize);
  }
  else if (index >= 0) {
    blocks[index].address = ptr32(next);
    blocks[index].native_address = (uintptr_t)next;
    blocks[index].size = (uint32_t)nsize;
    clear_object_diff_cache((size_t)index);
    viz_trace_event("alloc", "realloc", "lmem.c", 176, ptr, next, (int)osize, (int)nsize);
  }
  else {
    VizBlock *b = take_block_slot();
    if (b != NULL) {
      b->id = next_block_id++;
      b->address = ptr32(next);
      b->native_address = (uintptr_t)next;
      b->size = (uint32_t)nsize;
      b->tag = 0;
      b->born = steps + 1;
      b->freed = 0;
    }
    viz_trace_event("alloc", "realloc", "lmem.c", 176, ptr, next, (int)osize, (int)nsize);
  }
  return next;
}

static void copy_label(char *destination, size_t capacity, const char *source) {
  if (source == NULL)
    source = "";
  strncpy(destination, source, capacity - 1);
  destination[capacity - 1] = '\0';
}

static VizTrace *record_trace(const char *category, const char *name,
                              const char *file, int line,
                              const void *subject, const void *aux,
                              int arg0, int arg1) {
  VizTrace *trace;
  trace = &traces[trace_count % VIZ_MAX_TRACES];
  memset(trace, 0, sizeof(*trace));
  trace->hook = (uint32_t)trace_count;
  trace->runtime_hook = compiling ? 0U : runtime_hook_total + 1U;
  trace_count++;
  trace->step = compiling ? 0 : steps + (runL != NULL ? 1U : 0U);
  trace->subject = ptr32(subject);
  trace->aux = ptr32(aux);
  trace->arg0 = arg0;
  trace->arg1 = arg1;
  trace->line = line;
  copy_label(trace->category, sizeof(trace->category), category);
  copy_label(trace->name, sizeof(trace->name), name);
  copy_label(trace->file, sizeof(trace->file), file);
  capture_trace_diffs(trace, subject, aux);
  return trace;
}

static void stop_at_trace_hook(void) {
  if (compiling)
    return;
  runtime_hook_total++;
  if (micro_active && ++micro_seen == micro_target)
    longjmp(micro_jmp, 1);
}

static const char *token_trace_label(int token, char *single, size_t capacity) {
  switch (token) {
    case TK_AND: return "and";
    case TK_BREAK: return "break";
    case TK_DO: return "do";
    case TK_ELSE: return "else";
    case TK_ELSEIF: return "elseif";
    case TK_END: return "end";
    case TK_FALSE: return "false";
    case TK_FOR: return "for";
    case TK_FUNCTION: return "function";
    case TK_GLOBAL: return "global";
    case TK_GOTO: return "goto";
    case TK_IF: return "if";
    case TK_IN: return "in";
    case TK_LOCAL: return "local";
    case TK_NIL: return "nil";
    case TK_NOT: return "not";
    case TK_OR: return "or";
    case TK_REPEAT: return "repeat";
    case TK_RETURN: return "return";
    case TK_THEN: return "then";
    case TK_TRUE: return "true";
    case TK_UNTIL: return "until";
    case TK_WHILE: return "while";
    case TK_IDIV: return "//";
    case TK_CONCAT: return "..";
    case TK_DOTS: return "...";
    case TK_EQ: return "==";
    case TK_GE: return ">=";
    case TK_LE: return "<=";
    case TK_NE: return "~=";
    case TK_SHL: return "<<";
    case TK_SHR: return ">>";
    case TK_DBCOLON: return "::";
    case TK_EOS: return "<eos>";
    case TK_FLT: return "<number>";
    case TK_INT: return "<integer>";
    case TK_NAME: return "<name>";
    case TK_STRING: return "<string>";
    default:
      if (token >= 0 && token < 128 && isprint(token) && capacity >= 2) {
        single[0] = (char)token;
        single[1] = '\0';
        return single;
      }
      return "<token>";
  }
}

void viz_trace_token(const char *file, int line, const void *lexstate_pointer) {
  const LexState *ls = (const LexState *)lexstate_pointer;
  VizTrace *trace;
  char token[2];
  char numeric[64];
  const char *text;
  if (ls == NULL)
    return;
  trace = record_trace("compiler", "token", file, line, NULL, NULL,
                       ls->t.token, ls->linenumber);
  if (trace == NULL)
    return;
  text = token_trace_label(ls->t.token, token, sizeof(token));
  if (ls->t.token == TK_NAME || ls->t.token == TK_STRING) {
    text = getstr(ls->t.seminfo.ts);
  }
  else if (ls->t.token == TK_INT) {
    snprintf(numeric, sizeof(numeric), "%lld",
             (long long)ls->t.seminfo.i);
    text = numeric;
  }
  else if (ls->t.token == TK_FLT) {
    snprintf(numeric, sizeof(numeric), "%.17g", ls->t.seminfo.r);
    text = numeric;
  }
  trace->has_text = 1;
  copy_label(trace->text, sizeof(trace->text), text);
  stop_at_trace_hook();
}

void viz_trace_event(const char *category, const char *name,
                     const char *file, int line, const void *subject,
                     const void *aux, int arg0, int arg1) {
  if (record_trace(category, name, file, line, subject, aux, arg0, arg1) != NULL)
    stop_at_trace_hook();
}

void viz_trace_text_event(const char *category, const char *name,
                          const char *file, int line, const void *subject,
                          const void *aux, int arg0, int arg1,
                          const char *text) {
  VizTrace *trace = record_trace(category, name, file, line, subject, aux,
                                 arg0, arg1);
  char token[2];
  if (trace == NULL)
    return;
  if (text == NULL && strcmp(category, "compiler") == 0 &&
      strcmp(name, "token") == 0)
    text = token_trace_label(arg0, token, sizeof(token));
  if (text != NULL) {
    trace->has_text = 1;
    copy_label(trace->text, sizeof(trace->text), text);
  }
  stop_at_trace_hook();
}

void viz_trace_rehash(const char *file, int line, const void *table,
                      const void *extra_key, unsigned int old_asize,
                      unsigned int old_hsize, unsigned int new_asize,
                      unsigned int new_hsize, unsigned int deleted) {
  VizTrace *trace = record_trace("table", "rehash", file, line, table,
                                 extra_key, (int)old_asize, (int)new_asize);
  if (trace == NULL)
    return;
  trace->has_rehash = 1;
  trace->old_asize = old_asize;
  trace->old_hsize = old_hsize;
  trace->new_asize = new_asize;
  trace->new_hsize = new_hsize;
  trace->deleted_keys = deleted;
  stop_at_trace_hook();
}

void viz_trace_expdesc(const char *file, int line, const void *expdesc_pointer,
                       const void *funcstate_pointer) {
  const expdesc *e = (const expdesc *)expdesc_pointer;
  const FuncState *fs = (const FuncState *)funcstate_pointer;
  struct VizBlockLink {
    struct VizBlockLink *previous;
    int firstlabel;
    int firstgoto;
    short nactvar;
    unsigned char upval;
    unsigned char isloop;
    unsigned char insidetbc;
  };
  const FuncState *outer;
  const struct VizBlockLink *block;
  VizTrace *trace;
  int function_depth = 0;
  int block_count = 0;
  int payload_info = -1;
  if (e == NULL || fs == NULL)
    return;
  trace = record_trace("compiler", "expdesc", file, line, e, fs->f,
                       e->k, fs->pc);
  if (trace == NULL)
    return;
  trace->has_expdesc = 1;
  trace->exp_kind = e->k;
  trace->exp_info = e->u.info;
  trace->exp_t = e->t;
  trace->exp_f = e->f;
  trace->fs_pc = fs->pc;
  trace->fs_freereg = fs->freereg;
  trace->fs_nactvar = fs->nactvar;
  trace->fs_nk = fs->nk;
  for (outer = fs->prev; outer != NULL && function_depth < 32;
       outer = outer->prev)
    function_depth++;
  trace->fs_depth = function_depth;
  for (block = (const struct VizBlockLink *)fs->bl;
       block != NULL && block_count < 16; block = block->previous) {
    trace->fs_blocks[block_count] = ptr32(block);
    trace->fs_block_firstlabel[block_count] = block->firstlabel;
    trace->fs_block_firstgoto[block_count] = block->firstgoto;
    trace->fs_block_nactvar[block_count] = block->nactvar;
    trace->fs_block_upval[block_count] = block->upval;
    trace->fs_block_isloop[block_count] = block->isloop;
    trace->fs_block_insidetbc[block_count] = block->insidetbc;
    block_count++;
  }
  trace->fs_block_count = block_count;
  trace->exp_treg = -1;
  trace->exp_idx = -1;
  trace->exp_ro = 0;
  trace->exp_keystr = -1;
  trace->exp_regidx = -1;
  trace->exp_varidx = -1;
  if (vkisindexed(e->k)) {
    trace->exp_treg = e->u.ind.t;
    trace->exp_idx = e->u.ind.idx;
    trace->exp_ro = e->u.ind.ro;
    trace->exp_keystr = e->u.ind.keystr;
  }
  else if (e->k == VLOCAL || e->k == VVARGVAR) {
    trace->exp_regidx = e->u.var.ridx;
    trace->exp_varidx = e->u.var.vidx;
  }
  switch (e->k) {
    case VK: case VNONRELOC: case VGLOBAL: case VUPVAL: case VCONST:
    case VJMP: case VRELOC: case VCALL: case VVARARG:
      payload_info = e->u.info;
      break;
    default:
      break;
  }
  trace->exp_info = payload_info;
  if (e->k == VKINT)
    trace->exp_integer = (int64_t)e->u.ival;
  else if (e->k == VKFLT)
    trace->exp_number = (double)e->u.nval;
  else if (e->k == VKSTR) {
    trace->exp_string_address = ptr32(e->u.strval);
    if (e->u.strval != NULL)
      copy_label(trace->exp_string, sizeof(trace->exp_string),
                 getstr(e->u.strval));
  }
  stop_at_trace_hook();
}

typedef struct VizSavedOperand {
  char label[32];
  int hasRegister;
  int registerIndex;
  TValue value;
} VizSavedOperand;

typedef struct VizSavedFrame {
  uintptr_t ci_native;
  uintptr_t proto_native;
  uint32_t ci;
  uint32_t proto;
  uint32_t activationId;
  int isLua;
  int funcSlot;
  int baseSlot;
  int topSlot;
  int liveTopSlot;
  int pc;
  uint32_t word;
  int line;
  uint32_t callstatus;
  int regCount;
  int regOffset;
  TValue funcValue;
} VizSavedFrame;

typedef struct VizTableEntry {
  TValue key;
  TValue value;
  int storage;
  int index;
  int mainPosition;
} VizTableEntry;

typedef struct VizSavedTable {
  uintptr_t native_table;
  uint32_t address;
  int count;
  int truncated;
  VizTableEntry entries[VIZ_MAX_TABLE_ENTRIES];
} VizSavedTable;

typedef struct VizSavedUpval {
  uintptr_t native_upvalue;
  uint32_t address;
  TValue value;
  int open;
  int stackSlot;
} VizSavedUpval;

typedef struct VizBoundary {
  int valid;
  uint32_t step;
  uint32_t traceStart;
  uint32_t hookStart;
  int pendingFrameIndex;
  uint32_t pendingCi;
  uint32_t pendingProto;
  uint32_t pendingActivation;
  int pendingPc;
  uint32_t pendingWord;
  int pendingLine;
  int pendingOpcode;
  int operandCount;
  VizSavedOperand operands[VIZ_MAX_TRANSITION_OPERANDS];
  int frameCount;
  VizSavedFrame frames[VIZ_MAX_SAVED_FRAMES];
  int regCount;
  TValue regs[VIZ_MAX_SAVED_REGS];
  int tableCount;
  VizSavedTable tables[VIZ_MAX_SAVED_TABLES];
  int upvalCount;
  VizSavedUpval upvals[VIZ_MAX_SAVED_UPVALUES];
} VizBoundary;

static VizBoundary boundary_state;
static VizBoundary live_state;
static uint32_t activation_sequence;
static char transition_json[VIZ_TRANSITION_JSON_SIZE];
static int last_transition_valid;
static uint32_t last_transition_step;

static uint32_t block_id_for_address(uint32_t address) {
  size_t i;
  for (i = 0; i < block_count; i++) {
    if (blocks[i].address == address && blocks[i].freed == 0)
      return blocks[i].id;
  }
  for (i = block_count; i > 0; i--) {
    if (blocks[i - 1].address == address)
      return blocks[i - 1].id;
  }
  for (i = 0; i < block_count; i++) {
    if ((blocks[i].tag & 0x0f) == 8 && blocks[i].freed == 0 &&
        address >= blocks[i].address &&
        address < blocks[i].address + blocks[i].size)
      return blocks[i].id;
  }
  return 0;
}

static uint32_t block_id_for_freed_address(uint32_t address) {
  size_t i;
  uint32_t best_id = 0;
  for (i = 0; i < block_count; i++) {
    if (blocks[i].address == address && blocks[i].freed != 0 &&
        blocks[i].id > best_id)
      best_id = blocks[i].id;
  }
  return best_id;
}

static int find_live_block_index_for_object(const void *ptr) {
  size_t i;
  uintptr_t native = (uintptr_t)ptr;
  for (i = 0; i < block_count; i++) {
    if (blocks[i].native_address == native && blocks[i].freed == 0)
      return (int)i;
  }
  for (i = 0; i < block_count; i++) {
    if (blocks[i].freed == 0 && (blocks[i].tag & 0x0f) == 8 &&
        native >= blocks[i].native_address &&
        native < blocks[i].native_address + blocks[i].size)
      return (int)i;
  }
  return -1;
}

static const char *object_kind_from_tag(uint32_t tag) {
  switch (tag & 0x0f) {
    case 4: return "string";
    case 5: return "table";
    case 6: return "function";
    case 7: return "userdata";
    case 8: return "thread";
    case 9: return "upvalue";
    case 10: return "proto";
    default: return "object";
  }
}

static void append_observed_value(char *buffer, size_t capacity, size_t *used,
                                  const TValue *value) {
  appendf(buffer, capacity, used, "{\"tag\":");
  json_string(buffer, capacity, used, tag_name(value));
  appendf(buffer, capacity, used, ",\"value\":");
  if (ttype(value) == LUA_TSTRING) {
    size_t length;
    const char *string = getlstr(tsvalue(value), length);
    size_t preview = length < 120 ? length : 120;
    json_string_len(buffer, capacity, used, string, preview);
    if (preview < length)
      appendf(buffer, capacity, used, ",\"truncated\":true");
  }
  else
    write_value(buffer, capacity, used, value);
  if (iscollectable(value)) {
    uint32_t address = ptr32(gcvalue(value));
    int block_index = find_live_block_index_for_object(gcvalue(value));
    appendf(buffer, capacity, used, ",\"objectAddress\":%u", address);
    if (block_index >= 0)
      appendf(buffer, capacity, used, ",\"objectId\":\"b%u\"",
              blocks[block_index].id);
  }
  appendf(buffer, capacity, used, "}");
}

static void append_observed_object_value(char *buffer, size_t capacity,
                                         size_t *used, uint32_t address) {
  uint32_t kind = 0;
  int block_index = find_live_block_index_for_object((void *)(uintptr_t)address);
  if (block_index >= 0)
    kind = blocks[block_index].tag;
  else {
    size_t i;
    for (i = block_count; i > 0; i--) {
      if (blocks[i - 1].address == address) {
        kind = blocks[i - 1].tag;
        break;
      }
    }
  }
  appendf(buffer, capacity, used, "{\"tag\":");
  json_string(buffer, capacity, used, object_kind_from_tag(kind));
  appendf(buffer, capacity, used,
          ",\"value\":\"@0x%08x\",\"objectAddress\":%u", address, address);
  if (block_index >= 0)
    appendf(buffer, capacity, used, ",\"objectId\":\"b%u\"",
            blocks[block_index].id);
  appendf(buffer, capacity, used, "}");
}

static int viz_raw_value_equal(const TValue *left, const TValue *right) {
  uint64_t left_bits = 0;
  uint64_t right_bits = 0;
  if (left->tt_ != right->tt_)
    return 0;
  memcpy(&left_bits, &left->value_, sizeof(left_bits));
  memcpy(&right_bits, &right->value_, sizeof(right_bits));
  return left_bits == right_bits;
}

static void viz_set_nil(TValue *value) {
  memset(value, 0, sizeof(*value));
  value->tt_ = LUA_VNIL;
}

static int viz_is_in_stack(lua_State *L, const TValue *value, int *slot) {
  const uint8_t *ptr;
  const uint8_t *start;
  const uint8_t *limit;
  if (L == NULL || L->stack.p == NULL || L->stack_last.p == NULL)
    return 0;
  ptr = (const uint8_t *)value;
  start = (const uint8_t *)L->stack.p;
  limit = (const uint8_t *)(L->stack_last.p + EXTRA_STACK);
  if (ptr < start || ptr >= limit)
    return 0;
  if (slot != NULL)
    *slot = (int)((ptr - start) / (ptrdiff_t)sizeof(StackValue));
  return 1;
}

static int match_saved_frame(const VizBoundary *previous,
                             const VizSavedFrame *current, int depth,
                             const uint8_t *used) {
  int i;
  if (previous == NULL || !previous->valid)
    return -1;
  for (i = 0; i < previous->frameCount; i++) {
    const VizSavedFrame *candidate = &previous->frames[i];
    if (used[i])
      continue;
    if (candidate->isLua != current->isLua)
      continue;
    if (candidate->ci == current->ci && candidate->proto == current->proto &&
        candidate->funcSlot == current->funcSlot)
      return i;
    if (candidate->isLua && current->isLua && candidate->proto == current->proto &&
        candidate->funcSlot == current->funcSlot &&
        candidate->baseSlot == current->baseSlot &&
        (depth == i || candidate->ci != current->ci))
      return i;
  }
  return -1;
}

static int capture_frames(VizBoundary *destination, lua_State *L,
                          const VizBoundary *previous,
                          const uint32_t *tail_call_ci, int tail_call_count) {
  CallInfo *chain[64];
  uint8_t used[VIZ_MAX_SAVED_FRAMES];
  int count = 0;
  int start;
  int index;
  int depth = 0;
  CallInfo *ci;
  destination->frameCount = 0;
  destination->regCount = 0;
  memset(used, 0, sizeof(used));
  if (L == NULL)
    return 0;
  for (ci = L->ci; ci != NULL; ci = ci->previous) {
    if (count >= 64)
      break;
    chain[count++] = ci;
    if (ci == &L->base_ci)
      break;
  }
  start = count > VIZ_MAX_SAVED_FRAMES ? count - VIZ_MAX_SAVED_FRAMES : count;
  for (index = start - 1; index >= 0; index--) {
    VizSavedFrame *frame;
    CallInfo *entry = chain[index];
    int proto = 0;
    if (destination->frameCount >= VIZ_MAX_SAVED_FRAMES)
      break;
    frame = &destination->frames[destination->frameCount];
    memset(frame, 0, sizeof(*frame));
    frame->ci_native = (uintptr_t)entry;
    frame->ci = ptr32(entry);
    frame->isLua = isLua(entry) ? 1 : 0;
    frame->funcSlot = (int)(entry->func.p - L->stack.p);
    frame->topSlot = (int)(entry->top.p - L->stack.p);
    frame->liveTopSlot = (int)(L->top.p - L->stack.p);
    frame->callstatus = entry->callstatus;
    frame->baseSlot = frame->isLua ? frame->funcSlot + 1 : 0;
    frame->funcValue.tt_ = LUA_VNIL;
    if (frame->funcSlot >= 0 &&
        frame->funcSlot < (int)(L->stack_last.p + EXTRA_STACK - L->stack.p))
      frame->funcValue = *s2v(L->stack.p + frame->funcSlot);
    if (frame->isLua) {
      Proto *p = ci_func(entry)->p;
      proto = ptr32(p);
      if (p != NULL) {
        int pc = pcRel(entry->u.l.savedpc, p);
        frame->proto_native = (uintptr_t)p;
        frame->proto = proto;
        frame->pc = pc;
        if (pc >= 0 && pc < p->sizecode) {
          frame->word = (uint32_t)p->code[pc];
          frame->line = luaG_getfuncline(p, pc);
        }
        {
          int maxregs = p->maxstacksize;
          int available = VIZ_MAX_SAVED_REGS - destination->regCount;
          int i;
          if (maxregs > 255)
            maxregs = 255;
          if (maxregs > available)
            maxregs = available;
          if (maxregs < 0)
            maxregs = 0;
          frame->regCount = maxregs;
          frame->regOffset = destination->regCount;
          for (i = 0; i < maxregs; i++) {
            int slot = frame->baseSlot + i;
            TValue *saved = &destination->regs[destination->regCount++];
            if (slot >= 0 &&
                slot < (int)(L->stack_last.p + EXTRA_STACK - L->stack.p))
              *saved = *s2v(L->stack.p + slot);
            else
              viz_set_nil(saved);
          }
        }
      }
    }
    {
      int matched = match_saved_frame(previous, frame, depth, used);
      int forced_new = 0;
      if (frame->isLua && tail_call_ci != NULL) {
        int k;
        for (k = 0; k < tail_call_count; k++) {
          if (tail_call_ci[k] == frame->ci)
            forced_new = 1;
        }
      }
      if (matched >= 0 && !forced_new) {
        used[matched] = 1;
        frame->activationId = previous->frames[matched].activationId;
      }
      else if (frame->isLua)
        frame->activationId = ++activation_sequence;
      destination->frameCount++;
      depth++;
    }
  }
  return destination->frameCount;
}

static const TValue *saved_register(const VizBoundary *boundary,
                                    const VizSavedFrame *frame, int reg) {
  if (frame == NULL || reg < 0 || reg >= frame->regCount)
    return NULL;
  return &boundary->regs[frame->regOffset + reg];
}

static void local_name_for(const Proto *proto, int pc, int reg,
                           char *buffer, size_t capacity) {
  const char *name = NULL;
  buffer[0] = '\0';
  if (proto == NULL || reg < 0 || pc < 0)
    return;
  name = luaF_getlocalname(proto, reg + 1, pc);
  if (name != NULL)
    copy_label(buffer, capacity, name);
}

static void format_register_label(const Proto *proto, int pc, int reg,
                                  char *buffer, size_t capacity) {
  char name[48];
  local_name_for(proto, pc, reg, name, sizeof(name));
  if (name[0] != '\0')
    snprintf(buffer, capacity, "R%d (%s)", reg, name);
  else
    snprintf(buffer, capacity, "R%d", reg);
}

static void add_operand_register(VizBoundary *boundary,
                                 const VizSavedFrame *frame,
                                 const Proto *proto, int reg) {
  const TValue *value;
  VizSavedOperand *operand;
  if (boundary->operandCount >= VIZ_MAX_TRANSITION_OPERANDS)
    return;
  value = saved_register(boundary, frame, reg);
  if (value == NULL)
    return;
  operand = &boundary->operands[boundary->operandCount++];
  memset(operand, 0, sizeof(*operand));
  format_register_label(proto, frame->pc, reg, operand->label,
                        sizeof(operand->label));
  operand->hasRegister = 1;
  operand->registerIndex = reg;
  operand->value = *value;
}

static void add_operand_labeled_value(VizBoundary *boundary, const char *label,
                                      const TValue *value) {
  VizSavedOperand *operand;
  if (boundary->operandCount >= VIZ_MAX_TRANSITION_OPERANDS || value == NULL)
    return;
  operand = &boundary->operands[boundary->operandCount++];
  memset(operand, 0, sizeof(*operand));
  copy_label(operand->label, sizeof(operand->label), label);
  operand->hasRegister = 0;
  operand->registerIndex = -1;
  operand->value = *value;
}

static void add_operand_immediate(VizBoundary *boundary, const char *label,
                                  lua_Integer value) {
  TValue temp;
  setivalue(&temp, value);
  add_operand_labeled_value(boundary, label, &temp);
}

static void add_operand_constant(VizBoundary *boundary, const Proto *proto,
                                 const char *label, int index) {
  if (proto == NULL || index < 0 || index >= proto->sizek)
    return;
  add_operand_labeled_value(boundary, label, &proto->k[index]);
}

static int table_entry_for_capture(Table *table, int array_index, int node_index,
                                   VizTableEntry *entry) {
  memset(entry, 0, sizeof(*entry));
  if (array_index >= 0) {
    TValue key;
    TValue value;
    value.value_ = *getArrVal(table, array_index);
    value.tt_ = *getArrTag(table, array_index);
    if (ttisnil(&value))
      return 0;
    setivalue(&key, (lua_Integer)array_index + 1);
    entry->key = key;
    entry->value = value;
    entry->storage = 0;
    entry->index = array_index;
    entry->mainPosition = -1;
    return 1;
  }
  else if (node_index >= 0) {
    Node *node = gnode(table, node_index);
    TValue key;
    if (isempty(gval(node)))
      return 0;
    if (keyisdead(node))
      return 0;
    key.value_ = node->u.key_val;
    key.tt_ = node->u.key_tt;
    entry->key = key;
    entry->value = *gval(node);
    entry->storage = 1;
    entry->index = node_index;
    {
      Node *main_position;
#ifdef LUA_DEBUG
      main_position = luaH_mainposition(table, &key);
#else
      main_position = viz_luaH_mainposition(table, &key);
#endif
      entry->mainPosition = (int)(main_position - table->node);
    }
    return 1;
  }
  return 0;
}

static void capture_table_entries(VizSavedTable *saved, Table *table) {
  unsigned int array_count = table->asize;
  unsigned int node_count = isdummy(table) ? 0 : sizenode(table);
  unsigned int i;
  saved->count = 0;
  saved->truncated = 0;
  for (i = 0; i < array_count && saved->count < VIZ_MAX_TABLE_ENTRIES; i++) {
    if (table_entry_for_capture(table, (int)i, -1, &saved->entries[saved->count]))
      saved->count++;
  }
  if (i < array_count)
    saved->truncated = 1;
  for (i = 0; i < node_count && saved->count < VIZ_MAX_TABLE_ENTRIES; i++) {
    if (table_entry_for_capture(table, -1, (int)i, &saved->entries[saved->count]))
      saved->count++;
  }
  if (i < node_count)
    saved->truncated = 1;
}

static void boundary_add_table(VizBoundary *boundary, Table *table) {
  int index;
  VizSavedTable *saved;
  if (table == NULL || boundary->tableCount >= VIZ_MAX_SAVED_TABLES)
    return;
  {
    int block_index = find_live_block_index_for_object(table);
    if (block_index < 0 || (blocks[block_index].tag & 0x0f) != LUA_TTABLE)
      return;
  }
  for (index = 0; index < boundary->tableCount; index++) {
    if (boundary->tables[index].address == ptr32(table))
      return;
  }
  saved = &boundary->tables[boundary->tableCount++];
  memset(saved, 0, sizeof(*saved));
  saved->native_table = (uintptr_t)table;
  saved->address = ptr32(table);
  capture_table_entries(saved, table);
}

static void boundary_add_upval(VizBoundary *boundary, lua_State *L, UpVal *upvalue) {
  int index;
  VizSavedUpval *saved;
  if (upvalue == NULL || boundary->upvalCount >= VIZ_MAX_SAVED_UPVALUES)
    return;
  if (find_live_block_index_for_object(upvalue) < 0)
    return;
  for (index = 0; index < boundary->upvalCount; index++) {
    if (boundary->upvals[index].address == ptr32(upvalue))
      return;
  }
  saved = &boundary->upvals[boundary->upvalCount++];
  memset(saved, 0, sizeof(*saved));
  saved->native_upvalue = (uintptr_t)upvalue;
  saved->address = ptr32(upvalue);
  saved->value.tt_ = LUA_VNIL;
  saved->open = upisopen(upvalue) ? 1 : 0;
  saved->stackSlot = -1;
  if (saved->open) {
    if (upvalue->v.p != NULL) {
      saved->value = *upvalue->v.p;
      if (L != NULL)
        viz_is_in_stack(L, upvalue->v.p, &saved->stackSlot);
    }
  }
  else
    saved->value = upvalue->u.value;
}

static void capture_upvalues(VizBoundary *boundary, lua_State *L) {
  int frame_index;
  int reg_index;
  boundary->upvalCount = 0;
  for (frame_index = 0; frame_index < boundary->frameCount; frame_index++) {
    const VizSavedFrame *frame = &boundary->frames[frame_index];
    if (!frame->isLua)
      continue;
    for (reg_index = 0; reg_index < frame->regCount; reg_index++) {
      const TValue *value = &boundary->regs[frame->regOffset + reg_index];
      if (ttisLclosure(value)) {
        LClosure *closure = clLvalue(value);
        int i;
        for (i = 0; i < closure->nupvalues; i++)
          boundary_add_upval(boundary, L, closure->upvals[i]);
      }
    }
  }
  if (L != NULL) {
    UpVal *upvalue;
    int open_count = 0;
    for (upvalue = L->openupval; upvalue != NULL && open_count < 64;
         upvalue = upvalue->u.open.next, open_count++)
      boundary_add_upval(boundary, L, upvalue);
  }
}

static void capture_tables(VizBoundary *boundary, lua_State *L,
                           const VizBoundary *carry) {
  int i;
  boundary->tableCount = 0;
  if (carry != NULL && carry->valid) {
    for (i = 0; i < carry->tableCount; i++) {
      int block_index = find_live_block_index_for_object(
        (void *)(uintptr_t)carry->tables[i].address);
      if (block_index >= 0 && (blocks[block_index].tag & 0x0f) == LUA_TTABLE)
        boundary_add_table(boundary,
          (Table *)carry->tables[i].native_table);
    }
  }
  for (i = 0; i < boundary->regCount; i++) {
    const TValue *value = &boundary->regs[i];
    if (ttistable(value))
      boundary_add_table(boundary, hvalue(value));
  }
  for (i = 0; i < boundary->upvalCount; i++) {
    const TValue *value = &boundary->upvals[i].value;
    if (ttistable(value))
      boundary_add_table(boundary, hvalue(value));
  }
  (void)L;
}

static void capture_pending_instruction(VizBoundary *boundary,
                                        const VizSavedFrame *frame,
                                        const Proto *proto, lua_State *L,
                                        CallInfo *ci) {
  Instruction word;
  int opcode;
  (void)L;
  (void)ci;
  boundary->pendingFrameIndex = (int)(frame - boundary->frames);
  boundary->pendingCi = frame->ci;
  boundary->pendingProto = frame->proto;
  boundary->pendingActivation = frame->activationId;
  boundary->pendingPc = frame->pc;
  boundary->pendingWord = frame->word;
  boundary->pendingLine = frame->line;
  boundary->pendingOpcode = -1;
  boundary->operandCount = 0;
  if (proto == NULL || frame->pc < 0 || frame->pc >= proto->sizecode)
    return;
  word = proto->code[frame->pc];
  opcode = GET_OPCODE(word);
  boundary->pendingWord = (uint32_t)word;
  boundary->pendingOpcode = opcode;
  {
    int a = GETARG_A(word);
    int b = GETARG_B(word);
    int c = GETARG_C(word);
    int k = GETARG_k(word);
    LClosure *closure = NULL;
    if (ttisLclosure(&frame->funcValue))
      closure = clLvalue(&frame->funcValue);
    switch (opcode) {
      case OP_MOVE:
        add_operand_register(boundary, frame, proto, b);
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_LOADI: case OP_LOADF:
        add_operand_register(boundary, frame, proto, a);
        add_operand_immediate(boundary, "sBx", GETARG_sBx(word));
        break;
      case OP_LOADK:
        add_operand_register(boundary, frame, proto, a);
        add_operand_constant(boundary, proto, "K[Bx]", GETARG_Bx(word));
        break;
      case OP_LOADKX:
        if (frame->pc + 1 < proto->sizecode) {
          int ax = GETARG_Ax(proto->code[frame->pc + 1]);
          add_operand_register(boundary, frame, proto, a);
          add_operand_constant(boundary, proto, "K[Ax]", ax);
        }
        break;
      case OP_LOADFALSE: case OP_LFALSESKIP: case OP_LOADTRUE:
      case OP_LOADNIL:
        add_operand_register(boundary, frame, proto, a);
        if (opcode == OP_LOADNIL)
          add_operand_immediate(boundary, "B", b);
        break;
      case OP_GETUPVAL:
        add_operand_register(boundary, frame, proto, a);
        if (closure != NULL && b >= 0 && b < closure->nupvalues &&
            closure->upvals[b] != NULL)
          add_operand_labeled_value(boundary, "Up[B]", closure->upvals[b]->v.p);
        break;
      case OP_SETUPVAL:
        add_operand_register(boundary, frame, proto, a);
        if (closure != NULL && b >= 0 && b < closure->nupvalues &&
            closure->upvals[b] != NULL)
          add_operand_labeled_value(boundary, "Up[B]", closure->upvals[b]->v.p);
        break;
      case OP_GETTABUP:
        add_operand_register(boundary, frame, proto, a);
        if (closure != NULL && b >= 0 && b < closure->nupvalues &&
            closure->upvals[b] != NULL)
          add_operand_labeled_value(boundary, "Up[B]", closure->upvals[b]->v.p);
        add_operand_constant(boundary, proto, "K[C]", c);
        break;
      case OP_GETTABLE:
        add_operand_register(boundary, frame, proto, b);
        add_operand_register(boundary, frame, proto, c);
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_GETI:
        add_operand_register(boundary, frame, proto, b);
        add_operand_immediate(boundary, "C", c);
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_GETFIELD:
        add_operand_register(boundary, frame, proto, b);
        add_operand_constant(boundary, proto, "K[C]", c);
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_SETTABUP:
        if (closure != NULL && a >= 0 && a < closure->nupvalues &&
            closure->upvals[a] != NULL)
          add_operand_labeled_value(boundary, "Up[A]", closure->upvals[a]->v.p);
        add_operand_constant(boundary, proto, "K[B]", b);
        if (k)
          add_operand_constant(boundary, proto, "K[C]", c);
        else
          add_operand_register(boundary, frame, proto, c);
        break;
      case OP_SETTABLE:
        add_operand_register(boundary, frame, proto, a);
        add_operand_register(boundary, frame, proto, b);
        if (k)
          add_operand_constant(boundary, proto, "K[C]", c);
        else
          add_operand_register(boundary, frame, proto, c);
        break;
      case OP_SETI:
        add_operand_register(boundary, frame, proto, a);
        add_operand_immediate(boundary, "B", b);
        if (k)
          add_operand_constant(boundary, proto, "K[C]", c);
        else
          add_operand_register(boundary, frame, proto, c);
        break;
      case OP_SETFIELD:
        add_operand_register(boundary, frame, proto, a);
        add_operand_constant(boundary, proto, "K[B]", b);
        if (k)
          add_operand_constant(boundary, proto, "K[C]", c);
        else
          add_operand_register(boundary, frame, proto, c);
        break;
      case OP_NEWTABLE:
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_SELF:
        add_operand_register(boundary, frame, proto, b);
        add_operand_constant(boundary, proto, "K[C]", c);
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_ADDI:
      case OP_SHRI:
      case OP_SHLI:
        add_operand_register(boundary, frame, proto, b);
        add_operand_immediate(boundary, "sC", GETARG_sC(word));
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_ADDK: case OP_SUBK: case OP_MULK: case OP_MODK:
      case OP_POWK: case OP_DIVK: case OP_IDIVK: case OP_BANDK:
      case OP_BORK: case OP_BXORK:
        add_operand_register(boundary, frame, proto, b);
        add_operand_constant(boundary, proto, "K[C]", c);
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_ADD: case OP_SUB: case OP_MUL: case OP_MOD:
      case OP_POW: case OP_DIV: case OP_IDIV: case OP_BAND:
      case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SHR:
        add_operand_register(boundary, frame, proto, b);
        add_operand_register(boundary, frame, proto, c);
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_MMBIN:
        add_operand_register(boundary, frame, proto, a);
        add_operand_register(boundary, frame, proto, b);
        break;
      case OP_MMBINI:
        add_operand_register(boundary, frame, proto, a);
        add_operand_immediate(boundary, "sB", GETARG_sB(word));
        break;
      case OP_MMBINK:
        add_operand_register(boundary, frame, proto, a);
        add_operand_constant(boundary, proto, "K[B]", b);
        break;
      case OP_UNM: case OP_BNOT: case OP_NOT: case OP_LEN:
        add_operand_register(boundary, frame, proto, b);
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_CONCAT: {
        int count = b;
        int index;
        if (count > VIZ_MAX_TRANSITION_OPERANDS - 1)
          count = VIZ_MAX_TRANSITION_OPERANDS - 1;
        for (index = 0; index < count; index++)
          add_operand_register(boundary, frame, proto, a + index);
        break;
      }
      case OP_CLOSE: case OP_TBC:
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_EQ: case OP_LT: case OP_LE:
        add_operand_register(boundary, frame, proto, a);
        add_operand_register(boundary, frame, proto, b);
        break;
      case OP_EQK:
        add_operand_register(boundary, frame, proto, a);
        add_operand_constant(boundary, proto, "K[B]", b);
        break;
      case OP_EQI: case OP_LTI: case OP_LEI: case OP_GTI: case OP_GEI:
        add_operand_register(boundary, frame, proto, a);
        add_operand_immediate(boundary, "sB", GETARG_sB(word));
        break;
      case OP_TEST:
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_TESTSET:
        add_operand_register(boundary, frame, proto, b);
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_CALL: case OP_TAILCALL: {
        int arg_count = b > 0 ? b : (frame->liveTopSlot - a);
        int index;
        add_operand_register(boundary, frame, proto, a);
        if (arg_count > 1) {
          arg_count--;
          if (arg_count > VIZ_MAX_TRANSITION_OPERANDS - 2)
            arg_count = VIZ_MAX_TRANSITION_OPERANDS - 2;
          for (index = 0; index < arg_count; index++)
            add_operand_register(boundary, frame, proto, a + 1 + index);
        }
        break;
      }
      case OP_RETURN: {
        int result_count = b > 0 ? b - 1 : (frame->liveTopSlot - a);
        int index;
        if (result_count < 0)
          result_count = 0;
        if (result_count > VIZ_MAX_TRANSITION_OPERANDS)
          result_count = VIZ_MAX_TRANSITION_OPERANDS;
        for (index = 0; index < result_count; index++)
          add_operand_register(boundary, frame, proto, a + index);
        break;
      }
      case OP_RETURN0:
        break;
      case OP_RETURN1:
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_FORLOOP: case OP_FORPREP:
        add_operand_register(boundary, frame, proto, a);
        add_operand_register(boundary, frame, proto, a + 1);
        add_operand_register(boundary, frame, proto, a + 2);
        break;
      case OP_TFORPREP:
        add_operand_register(boundary, frame, proto, a + 2);
        add_operand_register(boundary, frame, proto, a + 3);
        break;
      case OP_TFORCALL:
        add_operand_register(boundary, frame, proto, a);
        add_operand_register(boundary, frame, proto, a + 1);
        add_operand_register(boundary, frame, proto, a + 2);
        break;
      case OP_TFORLOOP:
        add_operand_register(boundary, frame, proto, a + 3);
        break;
      case OP_SETLIST:
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_CLOSURE:
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_VARARG:
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_GETVARG:
        add_operand_register(boundary, frame, proto, b);
        add_operand_register(boundary, frame, proto, c);
        add_operand_register(boundary, frame, proto, a);
        break;
      case OP_ERRNNIL:
        add_operand_register(boundary, frame, proto, a);
        break;
      default:
        break;
    }
  }
}

static void capture_boundary(VizBoundary *destination, lua_State *L,
                             const VizBoundary *previous, uint32_t step_value,
                             int include_pending) {
  const VizSavedFrame *active_lua = NULL;
  memset(destination, 0, sizeof(*destination));
  destination->valid = 1;
  destination->step = step_value;
  destination->traceStart = (uint32_t)trace_count;
  destination->hookStart = runtime_hook_total;
  destination->pendingFrameIndex = -1;
  if (L == NULL)
    return;
  {
    uint32_t tail_call_ci[8];
    int tail_call_count = 0;
    if (previous != NULL && previous->valid && trace_count > previous->traceStart) {
      uint32_t hook;
      uint32_t end_hook = (uint32_t)trace_count;
      uint32_t start_hook = previous->traceStart;
      uint32_t available = end_hook - start_hook;
      if (available > VIZ_MAX_TRACES) {
        start_hook = end_hook - VIZ_MAX_TRACES;
        available = VIZ_MAX_TRACES;
      }
      for (hook = start_hook; hook < end_hook; hook++) {
        const VizTrace *trace = &traces[hook % VIZ_MAX_TRACES];
        if (trace->hook != hook)
          continue;
        if (strcmp(trace->category, "call") == 0 &&
            strcmp(trace->name, "tail-call") == 0 &&
            tail_call_count < 8)
          tail_call_ci[tail_call_count++] = trace->subject;
      }
    }
    capture_frames(destination, L, previous, tail_call_ci, tail_call_count);
  }
  {
    int index;
    for (index = destination->frameCount - 1; index >= 0; index--) {
      if (destination->frames[index].isLua) {
        active_lua = &destination->frames[index];
        break;
      }
    }
  }
  if (include_pending && active_lua != NULL && active_lua->proto_native != 0) {
    const Proto *proto = (const Proto *)active_lua->proto_native;
    capture_pending_instruction(destination, active_lua, proto, L, L->ci);
  }
  capture_upvalues(destination, L);
  capture_tables(destination, L, previous);
}

static int find_live_frame_by_activation(const VizBoundary *state,
                                         uint32_t activation) {
  int i;
  if (activation == 0)
    return -1;
  for (i = 0; i < state->frameCount; i++) {
    if (state->frames[i].isLua && state->frames[i].activationId == activation)
      return i;
  }
  return -1;
}

static int find_live_frame_by_ci(const VizBoundary *state, uint32_t ci) {
  int i;
  for (i = 0; i < state->frameCount; i++) {
    if (state->frames[i].ci == ci)
      return i;
  }
  return -1;
}

static void format_activation(char *buffer, size_t capacity, uint32_t activation) {
  snprintf(buffer, capacity, "act%u", activation);
}

static void format_object_id(char *buffer, size_t capacity, uint32_t address) {
  uint32_t id = block_id_for_address(address);
  if (id != 0)
    snprintf(buffer, capacity, "b%u", id);
  else
    snprintf(buffer, capacity, "mem@0x%08x", address);
}

static void format_freed_object_id(char *buffer, size_t capacity, uint32_t address) {
  uint32_t id = block_id_for_freed_address(address);
  if (id != 0)
    snprintf(buffer, capacity, "b%u", id);
  else
    snprintf(buffer, capacity, "mem@0x%08x", address);
}

static void format_key_field(const TValue *key, char *buffer, size_t capacity) {
  switch (ttype(key)) {
    case LUA_TSTRING: {
      size_t length;
      const char *text = getlstr(tsvalue(key), length);
      size_t copy = length < capacity - 1 ? length : capacity - 1;
      memcpy(buffer, text, copy);
      buffer[copy] = '\0';
      break;
    }
    case LUA_TNUMBER:
      if (ttisinteger(key))
        snprintf(buffer, capacity, "%lld", (long long)ivalue(key));
      else
        snprintf(buffer, capacity, "%.17g", (double)fltvalue(key));
      break;
    case LUA_TBOOLEAN:
      snprintf(buffer, capacity, "%s", l_isfalse(key) ? "false" : "true");
      break;
    case LUA_TNIL:
      snprintf(buffer, capacity, "nil");
      break;
    default:
      snprintf(buffer, capacity, "@0x%08x",
               ptr32(iscollectable(key) ? gcvalue(key) : pvalue(key)));
      break;
  }
}

static void append_change_json(char *buffer, size_t capacity, size_t *used,
                               int *count, const char *transition_id,
                               const char *kind, const char *label,
                               int subject_is_text, const char *subject_text,
                               int subject_number,
                               uint32_t thread, uint32_t frame_address,
                               uint32_t activation, int register_index,
                               const char *local_name, const char *field,
                               const char *object_id,
                               const TValue *before, const TValue *after) {
  char id[96];
  if (*count >= VIZ_MAX_TRANSITION_CHANGES)
    return;
  snprintf(id, sizeof(id), "%s:c%d", transition_id, *count);
  appendf(buffer, capacity, used, "%s{\"id\":", *count == 0 ? "" : ",");
  json_string(buffer, capacity, used, id);
  appendf(buffer, capacity, used, ",\"kind\":");
  json_string(buffer, capacity, used, kind);
  appendf(buffer, capacity, used, ",\"label\":");
  json_string(buffer, capacity, used, label);
  appendf(buffer, capacity, used, ",\"subject\":");
  if (subject_is_text)
    json_string(buffer, capacity, used, subject_text != NULL ? subject_text : "");
  else
    appendf(buffer, capacity, used, "%d", subject_number);
  if (thread != 0)
    appendf(buffer, capacity, used, ",\"thread\":%u", thread);
  if (frame_address != 0)
    appendf(buffer, capacity, used, ",\"frameAddress\":%u", frame_address);
  if (activation != 0) {
    char activation_text[32];
    format_activation(activation_text, sizeof(activation_text), activation);
    appendf(buffer, capacity, used, ",\"activation\":");
    json_string(buffer, capacity, used, activation_text);
  }
  if (register_index >= 0)
    appendf(buffer, capacity, used, ",\"register\":%d", register_index);
  if (local_name != NULL && local_name[0] != '\0') {
    appendf(buffer, capacity, used, ",\"local\":");
    json_string(buffer, capacity, used, local_name);
  }
  if (field != NULL && field[0] != '\0') {
    appendf(buffer, capacity, used, ",\"field\":");
    json_string(buffer, capacity, used, field);
  }
  if (object_id != NULL && object_id[0] != '\0') {
    appendf(buffer, capacity, used, ",\"objectId\":");
    json_string(buffer, capacity, used, object_id);
  }
  if (before != NULL) {
    appendf(buffer, capacity, used, ",\"before\":");
    append_observed_value(buffer, capacity, used, before);
  }
  if (after != NULL) {
    appendf(buffer, capacity, used, ",\"after\":");
    append_observed_value(buffer, capacity, used, after);
  }
  appendf(buffer, capacity, used, "}");
  (*count)++;
}

static void append_branch_json(char *buffer, size_t capacity, size_t *used,
                               int *count, const char *label,
                               const char *outcome, const char *detail,
                               const char *source) {
  if (*count >= VIZ_MAX_BRANCHES)
    return;
  appendf(buffer, capacity, used, "%s{\"label\":", *count == 0 ? "" : ",");
  json_string(buffer, capacity, used, label);
  appendf(buffer, capacity, used, ",\"outcome\":");
  json_string(buffer, capacity, used, outcome);
  if (detail != NULL && detail[0] != '\0') {
    appendf(buffer, capacity, used, ",\"detail\":");
    json_string(buffer, capacity, used, detail);
  }
  if (source != NULL && source[0] != '\0') {
    appendf(buffer, capacity, used, ",\"source\":");
    json_string(buffer, capacity, used, source);
  }
  appendf(buffer, capacity, used, "}");
  (*count)++;
}

static int is_arithmetic_fast_opcode(int opcode) {
  switch (opcode) {
    case OP_ADDI: case OP_ADDK: case OP_SUBK: case OP_MULK:
    case OP_MODK: case OP_POWK: case OP_DIVK: case OP_IDIVK:
    case OP_BANDK: case OP_BORK: case OP_BXORK:
    case OP_SHLI: case OP_SHRI:
    case OP_ADD: case OP_SUB: case OP_MUL: case OP_MOD:
    case OP_POW: case OP_DIV: case OP_IDIV:
    case OP_BAND: case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SHR:
      return 1;
    default:
      return 0;
  }
}

static int is_comparison_or_test_opcode(int opcode) {
  switch (opcode) {
    case OP_EQ: case OP_LT: case OP_LE: case OP_EQK: case OP_EQI:
    case OP_LTI: case OP_LEI: case OP_GTI: case OP_GEI:
    case OP_TEST: case OP_TESTSET:
      return 1;
    default:
      return 0;
  }
}

static int is_return_opcode(int opcode) {
  return opcode == OP_RETURN || opcode == OP_RETURN0 ||
         opcode == OP_RETURN1;
}

static int pending_skip_count(const VizBoundary *before, int opcode) {
  if (opcode == OP_LFALSESKIP)
    return 1;
  if (is_arithmetic_fast_opcode(opcode) || is_comparison_or_test_opcode(opcode) ||
      opcode == OP_TESTSET)
    return 1;
  (void)before;
  return 0;
}

static int find_trace_in_range(const VizBoundary *before, const char *category,
                               const char *name, uint32_t end_trace,
                               uint32_t *first_hook) {
  uint32_t start = before->traceStart;
  uint32_t hook;
  if (end_trace > (uint32_t)trace_count)
    end_trace = (uint32_t)trace_count;
  if (end_trace - start > VIZ_MAX_TRACES)
    start = end_trace - VIZ_MAX_TRACES;
  for (hook = start; hook < end_trace; hook++) {
    const VizTrace *trace = &traces[hook % VIZ_MAX_TRACES];
    if (trace->hook != hook)
      continue;
    if ((category == NULL || strcmp(trace->category, category) == 0) &&
        (name == NULL || strcmp(trace->name, name) == 0)) {
      if (first_hook != NULL)
        *first_hook = hook;
      return 1;
    }
  }
  return 0;
}

typedef struct TransitionEmitContext {
  char *buffer;
  size_t capacity;
  size_t used;
  int change_count;
  int hook_count;
  int hooks_truncated;
  const char *transition_id;
  uint32_t end_trace;
  uint32_t thread;
} TransitionEmitContext;

static void emit_change(TransitionEmitContext *context,
                        const char *kind, const char *label,
                        int subject_is_text, const char *subject_text,
                        int subject_number, uint32_t frame_address,
                        uint32_t activation, int register_index,
                        const char *local_name, const char *field,
                        const char *object_id,
                        const TValue *before, const TValue *after) {
  append_change_json(context->buffer, context->capacity, &context->used,
                     &context->change_count, context->transition_id,
                     kind, label, subject_is_text, subject_text,
                     subject_number, context->thread, frame_address,
                     activation, register_index, local_name, field,
                     object_id, before, after);
}

static void emit_table_differences(TransitionEmitContext *context,
                                   const VizBoundary *before,
                                   const VizBoundary *live) {
  int table_index;
  for (table_index = 0; table_index < before->tableCount; table_index++) {
    const VizSavedTable *old_table = &before->tables[table_index];
    const VizSavedTable *new_table = NULL;
    char object_id[32];
    int i;
    int j;
    uint32_t table_block_id = block_id_for_address(old_table->address);
    if (table_block_id == 0)
      continue;
    for (i = 0; i < live->tableCount; i++) {
      if (live->tables[i].address == old_table->address) {
        new_table = &live->tables[i];
        break;
      }
    }
    if (new_table == NULL)
      continue;
    {
      int matched_flags[VIZ_MAX_TABLE_ENTRIES];
      memset(matched_flags, 0, sizeof(matched_flags));
      snprintf(object_id, sizeof(object_id), "b%u", table_block_id);
      for (i = 0; i < old_table->count; i++) {
        const VizTableEntry *old_entry = &old_table->entries[i];
        int found = -1;
        char field[64];
        for (j = 0; j < new_table->count; j++) {
          if (luaV_equalobj(NULL, &old_entry->key, &new_table->entries[j].key)) {
            found = j;
            break;
          }
        }
        format_key_field(&old_entry->key, field, sizeof(field));
        if (found < 0) {
          TValue nil_value;
          char label[160];
          viz_set_nil(&nil_value);
          snprintf(label, sizeof(label), "table field %s removed", field);
          emit_change(context, "object", label,
                      1, object_id, 0, 0, 0, -1, NULL, field, object_id,
                      &old_entry->value, &nil_value);
        }
        else {
          const VizTableEntry *new_entry = &new_table->entries[found];
          matched_flags[found] = 1;
          if (!viz_raw_value_equal(&old_entry->value, &new_entry->value)) {
            char label[160];
            snprintf(label, sizeof(label), "table field %s changed", field);
            emit_change(context, "object", label,
                        1, object_id, 0, 0, 0, -1, NULL, field, object_id,
                        &old_entry->value, &new_entry->value);
          }
        }
      }
      for (j = 0; j < new_table->count; j++) {
        const VizTableEntry *new_entry = &new_table->entries[j];
        char field[64];
        int found = 0;
        if (matched_flags[j])
          continue;
        for (i = 0; i < old_table->count; i++) {
          if (luaV_equalobj(NULL, &old_table->entries[i].key, &new_entry->key)) {
            found = 1;
            break;
          }
        }
        if (found)
          continue;
        format_key_field(&new_entry->key, field, sizeof(field));
        {
          TValue nil_value;
          char label[160];
          viz_set_nil(&nil_value);
          snprintf(label, sizeof(label), "table field %s added", field);
          emit_change(context, "object", label,
                      1, object_id, 0, 0, 0, -1, NULL, field, object_id,
                      &nil_value, &new_entry->value);
        }
      }
    }
  }
}

static void find_upvalue_local_name(const VizBoundary *before,
                                    const VizBoundary *live,
                                    uint32_t upvalue_address,
                                    char *buffer, size_t capacity) {
  const VizBoundary *states[2];
  int state_index;
  buffer[0] = '\0';
  states[0] = live;
  states[1] = before;
  for (state_index = 0; state_index < 2; state_index++) {
    const VizBoundary *state = states[state_index];
    int frame_index;
    if (state == NULL)
      continue;
    for (frame_index = 0; frame_index < state->frameCount; frame_index++) {
      const VizSavedFrame *frame = &state->frames[frame_index];
      int reg_index;
      int pass;
      if (!frame->isLua)
        continue;
      for (pass = 0; pass < 2; pass++) {
        int start = pass == 0 ? -1 : 0;
        int end = pass == 0 ? 0 : frame->regCount;
        for (reg_index = start; reg_index < end; reg_index++) {
          const TValue *value = reg_index < 0 ? &frame->funcValue
            : &state->regs[frame->regOffset + reg_index];
          if (!ttisLclosure(value))
            continue;
          {
            LClosure *closure = clLvalue(value);
            Proto *proto = closure->p;
            int upvalue_index;
            for (upvalue_index = 0;
                 upvalue_index < closure->nupvalues &&
                 proto != NULL && upvalue_index < proto->sizeupvalues;
                 upvalue_index++) {
              if (closure->upvals[upvalue_index] != NULL &&
                  ptr32(closure->upvals[upvalue_index]) == upvalue_address &&
                  proto->upvalues[upvalue_index].name != NULL) {
                snprintf(buffer, capacity, "%s",
                         getstr(proto->upvalues[upvalue_index].name));
                return;
              }
            }
          }
        }
      }
    }
  }
}

static void emit_upvalue_differences(TransitionEmitContext *context,
                                     const VizBoundary *before,
                                     const VizBoundary *live) {
  int i;
  int j;
  for (i = 0; i < before->upvalCount; i++) {
    const VizSavedUpval *old_upvalue = &before->upvals[i];
    const VizSavedUpval *new_upvalue = NULL;
    char object_id[32];
    uint32_t id = block_id_for_address(old_upvalue->address);
    if (id == 0)
      continue;
    for (j = 0; j < live->upvalCount; j++) {
      if (live->upvals[j].address == old_upvalue->address) {
        new_upvalue = &live->upvals[j];
        break;
      }
    }
    {
      static VizSavedUpval carried_upvalue;
      if (new_upvalue == NULL && old_upvalue->native_upvalue != 0 &&
          find_live_block_index_for_object(
            (const void *)old_upvalue->native_upvalue) >= 0) {
        UpVal *live_upvalue = (UpVal *)old_upvalue->native_upvalue;
        memset(&carried_upvalue, 0, sizeof(carried_upvalue));
        carried_upvalue.address = old_upvalue->address;
        carried_upvalue.native_upvalue = old_upvalue->native_upvalue;
        carried_upvalue.open = upisopen(live_upvalue) ? 1 : 0;
        if (carried_upvalue.open)
          carried_upvalue.value = *live_upvalue->v.p;
        else
          carried_upvalue.value = live_upvalue->u.value;
        new_upvalue = &carried_upvalue;
      }
    }
    if (new_upvalue == NULL)
      continue;
    char local_name[64];
    snprintf(object_id, sizeof(object_id), "b%u", id);
    find_upvalue_local_name(before, live, old_upvalue->address,
                            local_name, sizeof(local_name));
    if (old_upvalue->open && !new_upvalue->open) {
      emit_change(context, "upvalue", "upvalue closed",
                  1, object_id, 0, 0, 0, -1,
                  local_name[0] ? local_name : NULL,
                  "binding", object_id,
                  &old_upvalue->value, &new_upvalue->value);
    }
    else if (!old_upvalue->open && new_upvalue->open) {
      emit_change(context, "upvalue", "upvalue reopened",
                  1, object_id, 0, 0, 0, -1,
                  local_name[0] ? local_name : NULL,
                  "binding", object_id,
                  &old_upvalue->value, &new_upvalue->value);
    }
    if (!viz_raw_value_equal(&old_upvalue->value, &new_upvalue->value)) {
      emit_change(context, "upvalue", "upvalue write",
                  1, object_id, 0, 0, 0, -1,
                  local_name[0] ? local_name : NULL,
                  "value", object_id,
                  &old_upvalue->value, &new_upvalue->value);
    }
  }
  for (j = 0; j < live->upvalCount; j++) {
    const VizSavedUpval *new_upvalue = &live->upvals[j];
    int found = 0;
    char object_id[32];
    uint32_t id = block_id_for_address(new_upvalue->address);
    if (id == 0)
      continue;
    for (i = 0; i < before->upvalCount; i++) {
      if (before->upvals[i].address == new_upvalue->address) {
        found = 1;
        break;
      }
    }
    if (found)
      continue;
    char local_name[64];
    snprintf(object_id, sizeof(object_id), "b%u", id);
    find_upvalue_local_name(before, live, new_upvalue->address,
                            local_name, sizeof(local_name));
    emit_change(context, "upvalue", "upvalue opened",
                1, object_id, 0, 0, 0, -1,
                local_name[0] ? local_name : NULL,
                "binding", object_id,
                NULL, &new_upvalue->value);
  }
}

static void emit_frame_and_register_differences(TransitionEmitContext *context,
                                                const VizBoundary *before,
                                                const VizBoundary *live,
                                                const void *summary_placeholder) {
  int i;
  (void)summary_placeholder;
  for (i = 0; i < before->frameCount; i++) {
    const VizSavedFrame *old_frame = &before->frames[i];
    const VizSavedFrame *new_frame;
    int live_index;
    if (!old_frame->isLua)
      continue;
    live_index = find_live_frame_by_activation(live, old_frame->activationId);
    new_frame = live_index >= 0 ? &live->frames[live_index] : NULL;
    if (new_frame == NULL) {
      char label[160];
      snprintf(label, sizeof(label), "frame exited (Proto @0x%08x)",
               old_frame->proto);
      emit_change(context, "return", label,
                  0, NULL, (int)old_frame->activationId,
                  old_frame->ci, 0, -1, NULL, NULL, NULL, NULL, NULL);
      continue;
    }
    {
      int count = old_frame->regCount < new_frame->regCount
        ? old_frame->regCount : new_frame->regCount;
      int reg;
      const Proto *proto = old_frame->proto_native != 0
        ? (const Proto *)old_frame->proto_native : NULL;
      for (reg = 0; reg < count; reg++) {
        const TValue *old_value = &before->regs[old_frame->regOffset + reg];
        const TValue *new_value = &live->regs[new_frame->regOffset + reg];
        if (!viz_raw_value_equal(old_value, new_value)) {
          char local_name[48];
          char label[192];
          local_name_for(proto, old_frame->pc, reg, local_name,
                         sizeof(local_name));
          if (local_name[0] != '\0')
            snprintf(label, sizeof(label), "register R%d (%s) changed", reg,
                     local_name);
          else
            snprintf(label, sizeof(label), "register R%d changed", reg);
          emit_change(context, "register", label,
                      0, NULL, reg, old_frame->ci,
                      old_frame->activationId, reg,
                      local_name, NULL, NULL, old_value, new_value);
        }
      }
    }
  }
  for (i = 0; i < live->frameCount; i++) {
    const VizSavedFrame *new_frame = &live->frames[i];
    if (!new_frame->isLua)
      continue;
    if (find_live_frame_by_activation(before, new_frame->activationId) >= 0)
      continue;
    {
      char label[160];
      snprintf(label, sizeof(label), "frame entered (Proto @0x%08x)",
               new_frame->proto);
      emit_change(context, "frame", label,
                  0, NULL, (int)new_frame->activationId,
                  new_frame->ci, new_frame->activationId, -1,
                  NULL, NULL, NULL, NULL, &new_frame->funcValue);
    }
  }
}

static int is_driver_coroutine_trace(const VizTrace *trace) {
  if (runL == NULL) return 0;
  if (strcmp(trace->category, "coroutine") == 0 &&
      trace->subject == ptr32(runL) &&
      (strcmp(trace->name, "resume") == 0 || strcmp(trace->name, "yield") == 0))
    return 1;
  if (strcmp(trace->category, "error") == 0 &&
      strcmp(trace->name, "throw") == 0 &&
      trace->subject == ptr32(runL) && trace->arg0 == LUA_YIELD)
    return 1;
  return 0;
}

typedef struct VizTraceSummary {
  int has_tail_call;
  int has_call;
  int has_return;
  int has_yield;
  int has_error;
  int has_metamethod;
  int has_binary_fallback;
  int has_weak_clear;
  int has_rehash;
  int has_alloc;
  int has_free;
  uint32_t tail_ci;
} VizTraceSummary;

static void summarize_traces(const VizBoundary *before, uint32_t end_trace,
                             VizTraceSummary *summary) {
  uint32_t start = before->traceStart;
  uint32_t hook;
  memset(summary, 0, sizeof(*summary));
  if (end_trace > (uint32_t)trace_count)
    end_trace = (uint32_t)trace_count;
  if (end_trace - start > VIZ_MAX_TRACES)
    start = end_trace - VIZ_MAX_TRACES;
  for (hook = start; hook < end_trace; hook++) {
    const VizTrace *trace = &traces[hook % VIZ_MAX_TRACES];
    if (trace->hook != hook)
      continue;
    if (is_driver_coroutine_trace(trace))
      continue;
    if (strcmp(trace->category, "call") == 0) {
      if (strcmp(trace->name, "tail-call") == 0) {
        summary->has_tail_call = 1;
        summary->tail_ci = trace->subject;
      }
      else if (strcmp(trace->name, "push-frame") == 0)
        summary->has_call = 1;
      else if (strcmp(trace->name, "pop-frame") == 0)
        summary->has_return = 1;
    }
    else if (strcmp(trace->category, "coroutine") == 0 &&
             strcmp(trace->name, "yield") == 0)
      summary->has_yield = 1;
    else if (strcmp(trace->category, "error") == 0 &&
             strcmp(trace->name, "throw") == 0)
      summary->has_error = 1;
    else if (strcmp(trace->category, "metamethod") == 0) {
      summary->has_metamethod = 1;
      if (strcmp(trace->name, "binary-fallback") == 0)
        summary->has_binary_fallback = 1;
    }
    else if (strcmp(trace->category, "gc") == 0) {
      if (trace->name[0] == 'w' && strncmp(trace->name, "weak-clear", 10) == 0)
        summary->has_weak_clear = 1;
    }
    else if (trace->has_rehash)
      summary->has_rehash = 1;
    else if (strcmp(trace->category, "alloc") == 0) {
      if (strcmp(trace->name, "free") == 0)
        summary->has_free = 1;
      else
        summary->has_alloc = 1;
    }
  }
}

static void emit_trace_changes(TransitionEmitContext *context,
                               const VizBoundary *before, uint32_t end_trace) {
  uint32_t start = before->traceStart;
  uint32_t hook;
  if (end_trace > (uint32_t)trace_count)
    end_trace = (uint32_t)trace_count;
  if (end_trace - start > VIZ_MAX_TRACES)
    start = end_trace - VIZ_MAX_TRACES;
  for (hook = start; hook < end_trace; hook++) {
    const VizTrace *trace = &traces[hook % VIZ_MAX_TRACES];
    if (trace->hook != hook)
      continue;
    if (is_driver_coroutine_trace(trace))
      continue;
    if (strcmp(trace->category, "alloc") == 0) {
      if (strcmp(trace->name, "free") == 0) {
        char object_id[32];
        char label[160];
        format_freed_object_id(object_id, sizeof(object_id), trace->subject);
        snprintf(label, sizeof(label), "allocation freed (%d bytes)",
                 trace->arg0);
        emit_change(context, "free", label,
                    1, object_id, 0, 0, 0, -1, NULL, NULL, object_id,
                    NULL, NULL);
      }
      else if (strcmp(trace->name, "alloc") == 0) {
        char object_id[32];
        char label[160];
        format_object_id(object_id, sizeof(object_id), trace->subject);
        snprintf(label, sizeof(label), "allocation (%d bytes, tag %d)",
                 trace->arg0, trace->arg1);
        emit_change(context, "allocation", label,
                    1, object_id, 0, 0, 0, -1, NULL, NULL, object_id,
                    NULL, NULL);
      }
      else if (strcmp(trace->name, "realloc") == 0) {
        char object_id[32];
        char label[192];
        format_object_id(object_id, sizeof(object_id), trace->aux);
        snprintf(label, sizeof(label),
                 "reallocation @0x%08x -> @0x%08x (%d -> %d bytes)",
                 trace->subject, trace->aux, trace->arg0, trace->arg1);
        emit_change(context, "allocation", label,
                    1, object_id, 0, 0, 0, -1, NULL, NULL, object_id,
                    NULL, NULL);
      }
    }
    else if (trace->has_rehash) {
      char object_id[32];
      char label[192];
      format_object_id(object_id, sizeof(object_id), trace->subject);
      snprintf(label, sizeof(label),
               "table rehash array %u -> %u, hash %u -> %u",
               trace->old_asize, trace->new_asize,
               trace->old_hsize, trace->new_hsize);
      emit_change(context, "object", label,
                  1, object_id, 0, 0, 0, -1, NULL, "layout", object_id,
                  NULL, NULL);
    }
    else if (strcmp(trace->category, "gc") == 0 &&
             strncmp(trace->name, "weak-clear", 10) == 0) {
      char object_id[32];
      char label[192];
      uint32_t cleared = strcmp(trace->name, "weak-clear-key") == 0
        ? (uint32_t)trace->arg1 : trace->aux;
      format_object_id(object_id, sizeof(object_id), trace->subject);
      snprintf(label, sizeof(label),
               "%s from weak table @0x%08x (cleared @0x%08x)",
               trace->name, trace->subject, cleared);
      emit_change(context, "object", label,
                  1, object_id, 0, 0, 0, -1, NULL, "weak-clear", object_id,
                  NULL, NULL);
    }
    else if (strcmp(trace->category, "gc") == 0 &&
             strcmp(trace->name, "state-transition") == 0) {
      char label[160];
      snprintf(label, sizeof(label), "GC state %d -> %d",
               trace->arg0, trace->arg1);
      emit_change(context, "gc", label,
                  1, "gc", 0, 0, 0, -1, NULL, NULL, NULL,
                  NULL, NULL);
    }
    else if (strcmp(trace->category, "error") == 0 &&
             strcmp(trace->name, "throw") == 0) {
      char label[160];
      snprintf(label, sizeof(label), "Lua error thrown (status %d)",
               trace->arg0);
      emit_change(context, "other", label,
                  1, "error", 0, 0, 0, -1, NULL, NULL, NULL,
                  NULL, NULL);
    }
    else if (strcmp(trace->category, "coroutine") == 0) {
      char label[160];
      snprintf(label, sizeof(label), "coroutine %s (%d)",
               trace->name, trace->arg0);
      emit_change(context, "frame", label,
                  1, "coroutine", 0, trace->subject, 0, -1, NULL, NULL, NULL,
                  NULL, NULL);
    }
    else if (strcmp(trace->category, "metamethod") == 0 &&
             (strcmp(trace->name, "binary-fallback") == 0 ||
              strcmp(trace->name, "index-call") == 0 ||
              strcmp(trace->name, "newindex-call") == 0)) {
      char label[192];
      snprintf(label, sizeof(label), "metamethod %s on @0x%08x",
               trace->name, trace->subject);
      emit_change(context, "other", label,
                  1, "metamethod", 0, 0, 0, -1, NULL, NULL, NULL,
                  NULL, NULL);
    }
  }
}

static void emit_return_result_changes(TransitionEmitContext *context,
                                       const VizBoundary *before,
                                       const VizBoundary *live,
                                       int status, int terminal) {
  const VizSavedFrame *pending = NULL;
  int pending_index = before->pendingFrameIndex;
  int popped;
  int opcode = before->pendingOpcode;
  if (pending_index >= 0 && pending_index < before->frameCount)
    pending = &before->frames[pending_index];
  if (pending == NULL)
    return;
  popped = find_live_frame_by_activation(live, pending->activationId) < 0;
  if (terminal && status == 0) {
    int i;
    char label[160];
    snprintf(label, sizeof(label), "chunk completed with %d result(s)",
             run_result_count);
    emit_change(context, "return", label,
                1, "chunk", 0, 0, 0, -1, NULL, NULL, NULL,
                NULL, NULL);
    for (i = 0; i < run_result_count && i < 4; i++) {
      int slot = run_result_start + i;
      if (slot >= 0 && runL != NULL && runL->stack.p != NULL &&
          slot < (int)(runL->stack_last.p + EXTRA_STACK - runL->stack.p)) {
        char result_label[96];
        snprintf(result_label, sizeof(result_label), "chunk result %d", i);
        emit_change(context, "return", result_label,
                    1, "chunk", 0, 0, 0, -1, NULL, NULL, NULL,
                    NULL, s2v(runL->stack.p + slot));
      }
    }
    return;
  }
  if (terminal && status == 2) {
    char label[160];
    snprintf(label, sizeof(label), "chunk ended with runtime error");
    emit_change(context, "other", label,
                1, "error", 0, 0, 0, -1, NULL, NULL, NULL,
                NULL, NULL);
    return;
  }
  if (!popped || !is_return_opcode(opcode) || pending->proto == 0)
    return;
  {
    int count = 0;
    int a = GETARG_A(before->pendingWord);
    int b = GETARG_B(before->pendingWord);
    int index;
    if (opcode == OP_RETURN1)
      count = 1;
    else if (opcode == OP_RETURN0)
      count = 0;
    else if (b > 0)
      count = b - 1;
    else
      count = pending->liveTopSlot - (pending->baseSlot + a);
    if (count > 4)
      count = 4;
    for (index = 0; index < count; index++) {
      int reg = a + index;
      const TValue *value = saved_register(before, pending, reg);
      char label[96];
      if (value == NULL)
        continue;
      snprintf(label, sizeof(label), "return value %d", index);
      emit_change(context, "return", label,
                  0, NULL, (int)pending->activationId,
                  pending->ci, pending->activationId, reg,
                  NULL, NULL, NULL, NULL, value);
    }
  }
}

static void build_transition_json(lua_State *L, int status,
                                  int terminal, int in_progress,
                                  int successor_valid, uint32_t successor_proto,
                                  uint32_t successor_pc, int successor_line) {
  VizTraceSummary summary;
  TransitionEmitContext context;
  uint32_t end_trace = (uint32_t)trace_count;
  uint32_t from_step;
  uint32_t to_step = (uint32_t)steps;
  int operation_kind;
  const VizSavedFrame *pending = NULL;
  const char *opcode_name = NULL;
  char transition_id[96];
  char activation_text[32];
  char description[768];
  int branch_count = 0;
  int skipped_count = 0;
  int opcode;
  int pending_frame_active = 0;
  int new_lua_frames = 0;
  int has_metamethod_fallback = 0;
  int is_fast_arith = 0;
  int is_conditional = 0;
  int skipped_pc = -1;
  uint32_t skipped_proto = 0;
  uint32_t skipped_word = 0;
  const char *skipped_opcode = NULL;
  int i;
  if (L == NULL || !boundary_state.valid)
    return;
  from_step = boundary_state.step;
  if (terminal)
    to_step = (uint32_t)steps;
  else if (!in_progress)
    to_step = (uint32_t)steps;
  opcode = boundary_state.pendingOpcode;
  if (boundary_state.pendingFrameIndex >= 0 &&
      boundary_state.pendingFrameIndex < boundary_state.frameCount)
    pending = &boundary_state.frames[boundary_state.pendingFrameIndex];
  if (opcode >= 0 && opcode < NUM_OPCODES)
    opcode_name = opnames[opcode];
  if (opcode_name == NULL)
    opcode_name = "?";
  if (in_progress)
    snprintf(transition_id, sizeof(transition_id), "t%u-m%u",
             from_step, (unsigned int)(end_trace - boundary_state.traceStart));
  else
    snprintf(transition_id, sizeof(transition_id), "t%u-%u",
             from_step, to_step);
  memset(&summary, 0, sizeof(summary));
  if (boundary_state.pendingFrameIndex >= 0 && boundary_state.pendingFrameIndex < boundary_state.frameCount)
    pending_frame_active = boundary_state.frames[boundary_state.pendingFrameIndex].activationId;
  if (!in_progress && !terminal) {
    summarize_traces(&boundary_state, end_trace, &summary);
    if (terminal)
      summary.has_return = 1;
  }
  else if (terminal)
    summarize_traces(&boundary_state, end_trace, &summary);
  if (pending != NULL) {
    if (!in_progress && !terminal)
      pending_frame_active = find_live_frame_by_activation(&live_state,
        pending->activationId) >= 0;
    else
      pending_frame_active = 0;
    for (i = 0; i < live_state.frameCount; i++) {
      if (live_state.frames[i].isLua &&
          find_live_frame_by_activation(&boundary_state,
                                        live_state.frames[i].activationId) < 0)
        new_lua_frames++;
    }
  }
  if (is_return_opcode(opcode)) {
    if (!in_progress && !terminal && pending != NULL && !pending_frame_active)
      operation_kind = 1; /* returned */
    else
      operation_kind = 0;
  }
  else
    operation_kind = 0;
  if (in_progress)
    operation_kind = 4; /* in-progress */
  else if (terminal) {
    if (status == 2)
      operation_kind = 5; /* errored */
    else
      operation_kind = 6; /* terminal */
  }
  else if (status == 2 || summary.has_error)
    operation_kind = 5;
  else if (new_lua_frames > 0 || summary.has_tail_call ||
           (opcode == OP_MMBIN || opcode == OP_MMBINI || opcode == OP_MMBINK) &&
           (summary.has_binary_fallback || new_lua_frames > 0))
    operation_kind = 2; /* called */
  else if (summary.has_yield)
    operation_kind = 3; /* yielded */
  is_fast_arith = is_arithmetic_fast_opcode(opcode);
  is_conditional = is_comparison_or_test_opcode(opcode);
  has_metamethod_fallback = summary.has_binary_fallback ||
    (is_fast_arith && new_lua_frames > 0);
  if (!in_progress && !terminal && successor_valid &&
      successor_proto == boundary_state.pendingProto &&
      successor_pc == (uint32_t)boundary_state.pendingPc + 2 &&
      pending_skip_count(&boundary_state, opcode) &&
      pending != NULL && pending->proto_native != 0) {
    const Proto *proto = (const Proto *)pending->proto_native;
    int next_pc = boundary_state.pendingPc + 1;
    if (next_pc >= 0 && next_pc < proto->sizecode) {
      Instruction skipped = proto->code[next_pc];
      int skipped_op = GET_OPCODE(skipped);
      skipped_pc = next_pc;
      skipped_proto = pending->proto;
      skipped_word = (uint32_t)skipped;
      if (skipped_op >= 0 && skipped_op < NUM_OPCODES)
        skipped_opcode = opnames[skipped_op];
    }
  }
  memset(&context, 0, sizeof(context));
  context.buffer = transition_json;
  context.capacity = sizeof(transition_json);
  context.used = 0;
  context.transition_id = transition_id;
  context.end_trace = end_trace;
  context.thread = L != NULL ? ptr32(L) : 0;
  transition_json[0] = '\0';
  appendf(transition_json, sizeof(transition_json), &context.used,
          "{\"id\":");
  json_string(transition_json, sizeof(transition_json), &context.used,
              transition_id);
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"step\":%u,\"fromStep\":%u,\"toStep\":%u,\"kind\":",
          to_step, from_step, to_step);
  json_string(transition_json, sizeof(transition_json), &context.used,
              in_progress ? "micro" : (terminal ? "terminal" : "instruction"));
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"status\":%d,\"thread\":", status);
  if (L != NULL)
    appendf(transition_json, sizeof(transition_json), &context.used, "%u",
            ptr32(L));
  else
    appendf(transition_json, sizeof(transition_json), &context.used, "null");
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"frameAddress\":");
  if (pending != NULL && pending->ci != 0)
    appendf(transition_json, sizeof(transition_json), &context.used, "%u",
            pending->ci);
  else
    appendf(transition_json, sizeof(transition_json), &context.used, "null");
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"activation\":");
  if (pending != NULL && pending->activationId != 0) {
    format_activation(activation_text, sizeof(activation_text),
                      pending->activationId);
    json_string(transition_json, sizeof(transition_json), &context.used,
                activation_text);
  }
  else
    appendf(transition_json, sizeof(transition_json), &context.used, "null");
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"proto\":");
  if (boundary_state.pendingProto != 0)
    appendf(transition_json, sizeof(transition_json), &context.used, "%u",
            boundary_state.pendingProto);
  else
    appendf(transition_json, sizeof(transition_json), &context.used, "null");
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"pc\":");
  if (opcode >= 0)
    appendf(transition_json, sizeof(transition_json), &context.used, "%d",
            boundary_state.pendingPc);
  else
    appendf(transition_json, sizeof(transition_json), &context.used, "null");
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"word\":");
  if (opcode >= 0)
    appendf(transition_json, sizeof(transition_json), &context.used, "%u",
            boundary_state.pendingWord);
  else
    appendf(transition_json, sizeof(transition_json), &context.used, "null");
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"opcode\":");
  if (opcode >= 0)
    json_string(transition_json, sizeof(transition_json), &context.used,
                opcode_name);
  else
    appendf(transition_json, sizeof(transition_json), &context.used, "null");
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"line\":");
  if (opcode >= 0)
    appendf(transition_json, sizeof(transition_json), &context.used, "%d",
            boundary_state.pendingLine);
  else
    appendf(transition_json, sizeof(transition_json), &context.used, "null");
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"operation\":");
  switch (operation_kind) {
    case 1: json_string(transition_json, sizeof(transition_json), &context.used, "returned"); break;
    case 2: json_string(transition_json, sizeof(transition_json), &context.used, "called"); break;
    case 3: json_string(transition_json, sizeof(transition_json), &context.used, "yielded"); break;
    case 4: json_string(transition_json, sizeof(transition_json), &context.used, "in-progress"); break;
    case 5: json_string(transition_json, sizeof(transition_json), &context.used, "errored"); break;
    case 6: json_string(transition_json, sizeof(transition_json), &context.used, "terminal"); break;
    default: json_string(transition_json, sizeof(transition_json), &context.used, "completed"); break;
  }
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"operands\":[");
  for (i = 0; i < boundary_state.operandCount; i++) {
    const VizSavedOperand *operand = &boundary_state.operands[i];
    if (i > 0)
      appendf(transition_json, sizeof(transition_json), &context.used, ",");
    appendf(transition_json, sizeof(transition_json), &context.used,
            "{\"label\":");
    json_string(transition_json, sizeof(transition_json), &context.used,
                operand->label);
    if (operand->hasRegister)
      appendf(transition_json, sizeof(transition_json), &context.used,
              ",\"register\":%d", operand->registerIndex);
    appendf(transition_json, sizeof(transition_json), &context.used,
            ",\"value\":");
    append_observed_value(transition_json, sizeof(transition_json),
                          &context.used, &operand->value);
    appendf(transition_json, sizeof(transition_json), &context.used, "}");
  }
  appendf(transition_json, sizeof(transition_json), &context.used, "]");
  if (!in_progress && !terminal && successor_valid) {
    appendf(transition_json, sizeof(transition_json), &context.used,
            ",\"successor\":{\"proto\":%u,\"pc\":%u,\"line\":%d}",
            successor_proto, successor_pc, successor_line);
  }
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"skipped\":[");
  if (skipped_pc >= 0) {
    appendf(transition_json, sizeof(transition_json), &context.used,
            "{\"proto\":%u,\"pc\":%d,\"opcode\":\"%s\",\"word\":%u}",
            skipped_proto, skipped_pc, skipped_opcode != NULL ? skipped_opcode : "?",
            skipped_word);
    skipped_count = 1;
  }
  appendf(transition_json, sizeof(transition_json), &context.used, "]");
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"branches\":[");
  if (!in_progress && !terminal && successor_valid) {
    if (is_fast_arith) {
      int dest_register = GETARG_A(boundary_state.pendingWord);
      int live_frame_index = pending != NULL
        ? find_live_frame_by_activation(&live_state, pending->activationId) : -1;
      const TValue *dest_value = NULL;
      if (live_frame_index >= 0)
        dest_value = saved_register(&live_state, &live_state.frames[live_frame_index],
                                    dest_register);
      if (skipped_pc >= 0) {
        const char *type_name = dest_value != NULL ? tag_name(dest_value) : "unknown";
        if (dest_value != NULL && ttisinteger(dest_value)) {
          append_branch_json(transition_json, sizeof(transition_json), &context.used,
                             &branch_count, "integer fast path", "taken",
                             "destination holds an integer", "lvm.c");
          append_branch_json(transition_json, sizeof(transition_json), &context.used,
                             &branch_count, "float fast path", "skipped",
                             "integer result observed", "lvm.c");
        }
        else {
          append_branch_json(transition_json, sizeof(transition_json), &context.used,
                             &branch_count, "float fast path", "taken",
                             "destination holds a float number", "lvm.c");
          append_branch_json(transition_json, sizeof(transition_json), &context.used,
                             &branch_count, "integer fast path", "skipped",
                             "float result observed", "lvm.c");
        }
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "MMBIN fallback", "skipped",
                           "next fallback instruction was skipped", "lvm.c");
        (void)type_name;
      }
      else if (has_metamethod_fallback) {
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "integer fast path", "skipped",
                           "fallback path selected", "lvm.c");
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "float fast path", "skipped",
                           "fallback path selected", "lvm.c");
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "metamethod fallback", "taken",
                           summary.has_binary_fallback ? "metamethod fallback trace observed"
                                                       : "execution entered fallback path",
                           "lvm.c");
      }
      else if (successor_proto == boundary_state.pendingProto &&
               successor_pc == (uint32_t)boundary_state.pendingPc + 1) {
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "integer fast path", "skipped",
                           "fallback path selected", "lvm.c");
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "float fast path", "skipped",
                           "fallback path selected", "lvm.c");
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "MMBIN fallback", "taken",
                           "next instruction is the fallback path", "lvm.c");
      }
    }
    else if (is_conditional || opcode == OP_TESTSET) {
      if (has_metamethod_fallback && new_lua_frames > 0) {
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "condition fast path", "skipped",
                           "fallback path selected", "lvm.c");
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "metamethod fallback", "taken",
                           "comparison/test invoked a metamethod", "lvm.c");
      }
      else if (skipped_pc >= 0) {
        char taken_detail[128];
        char skipped_detail[128];
        int k = GETARG_k(boundary_state.pendingWord);
        int condition = !k;
        snprintf(taken_detail, sizeof(taken_detail),
                 "condition result %s (k=%d); following jump instruction skipped",
                 condition ? "true" : "false", k);
        snprintf(skipped_detail, sizeof(skipped_detail),
                 "condition result %s (k=%d)", condition ? "true" : "false", k);
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "condition skipped following jump",
                           "taken", taken_detail, "lvm.c");
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "condition followed jump", "skipped",
                           skipped_detail, "lvm.c");
      }
      else if (successor_proto == boundary_state.pendingProto &&
               successor_pc != (uint32_t)boundary_state.pendingPc + 1) {
        char detail[128];
        char skipped_detail[128];
        int k = GETARG_k(boundary_state.pendingWord);
        int condition = k;
        snprintf(detail, sizeof(detail),
                 "condition result %s (k=%d); jump target PC %u",
                 condition ? "true" : "false", k, successor_pc);
        snprintf(skipped_detail, sizeof(skipped_detail),
                 "condition result %s (k=%d)", condition ? "true" : "false", k);
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "condition followed jump", "taken",
                           detail, "lvm.c");
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "condition skipped following jump",
                           "skipped", skipped_detail, "lvm.c");
      }
      else {
        char detail[128];
        int k = GETARG_k(boundary_state.pendingWord);
        int condition = successor_proto == boundary_state.pendingProto &&
          successor_pc == (uint32_t)boundary_state.pendingPc + 1 ? k : !k;
        snprintf(detail, sizeof(detail),
                 "condition result %s (k=%d); successor is the following instruction",
                 condition ? "true" : "false", k);
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "condition path", "taken",
                           detail, "lvm.c");
      }
    }
    if (opcode == OP_MMBIN || opcode == OP_MMBINI || opcode == OP_MMBINK) {
      char detail[160];
      if (summary.has_binary_fallback)
        snprintf(detail, sizeof(detail), "metamethod fallback trace observed%s",
                 new_lua_frames > 0 ? "; entered Lua frame" : "");
      else if (new_lua_frames > 0)
        snprintf(detail, sizeof(detail), "entered metamethod Lua frame");
      else
        snprintf(detail, sizeof(detail), "fallback instruction executed");
      append_branch_json(transition_json, sizeof(transition_json), &context.used,
                         &branch_count, "metamethod fallback", "taken",
                         detail, "lvm.c");
    }
    if (opcode == OP_JMP) {
      char detail[96];
      snprintf(detail, sizeof(detail), "successor PC %u", successor_pc);
      append_branch_json(transition_json, sizeof(transition_json), &context.used,
                         &branch_count, "jump", "taken", detail, "lvm.c");
    }
    if (opcode == OP_CALL || opcode == OP_TAILCALL) {
      char detail[160];
      const char *label = opcode == OP_TAILCALL ? "tail call" : "call";
      if (summary.has_tail_call)
        snprintf(detail, sizeof(detail), "tail call hook observed");
      else if (new_lua_frames > 0)
        snprintf(detail, sizeof(detail), "entered Lua frame");
      else if (summary.has_call)
        snprintf(detail, sizeof(detail), "call hook observed");
      else
        snprintf(detail, sizeof(detail), "call completed");
      append_branch_json(transition_json, sizeof(transition_json), &context.used,
                         &branch_count, label, "taken", detail, "lvm.c");
      if (opcode == OP_TAILCALL && summary.has_tail_call)
        append_branch_json(transition_json, sizeof(transition_json), &context.used,
                           &branch_count, "tail-call frame reuse", "taken",
                           "tail-call trace hook observed", "ldo.c");
    }
    if (is_return_opcode(opcode)) {
      append_branch_json(transition_json, sizeof(transition_json), &context.used,
                         &branch_count, "return", "taken",
                         pending_frame_active ? "return in progress"
                           : "returned to caller", "lvm.c");
    }
    if (opcode == OP_FORLOOP || opcode == OP_TFORLOOP || opcode == OP_FORPREP) {
      int loop_back = successor_proto == boundary_state.pendingProto &&
                      successor_pc <= (uint32_t)boundary_state.pendingPc;
      append_branch_json(transition_json, sizeof(transition_json), &context.used,
                         &branch_count, loop_back ? "loop continue" : "loop exit",
                         "taken", loop_back ? "control transferred backward"
                                            : "control continued forward",
                         "lvm.c");
    }
    if (has_metamethod_fallback && !is_fast_arith && !is_conditional &&
        opcode != OP_MMBIN && opcode != OP_MMBINI && opcode != OP_MMBINK &&
        !summary.has_error) {
      append_branch_json(transition_json, sizeof(transition_json), &context.used,
                         &branch_count, "metamethod fallback", "taken",
                         "metamethod trace observed", "lvm.c");
    }
  }
  if (summary.has_error || status == 2) {
    append_branch_json(transition_json, sizeof(transition_json), &context.used,
                       &branch_count, "error", "taken",
                       "error trace or runtime status observed", "ldo.c");
  }
  if (summary.has_yield) {
    append_branch_json(transition_json, sizeof(transition_json), &context.used,
                       &branch_count, "yield", "taken",
                       "coroutine yield trace observed", "ldo.c");
  }
  appendf(transition_json, sizeof(transition_json), &context.used, "]");
  appendf(transition_json, sizeof(transition_json), &context.used,
          ",\"changes\":[");
  if (!in_progress) {
    emit_frame_and_register_differences(&context, &boundary_state, &live_state, NULL);
    emit_return_result_changes(&context, &boundary_state, &live_state, status,
                               terminal);
    emit_table_differences(&context, &boundary_state, &live_state);
    emit_upvalue_differences(&context, &boundary_state, &live_state);
    emit_trace_changes(&context, &boundary_state, end_trace);
  }
  else {
    emit_frame_and_register_differences(&context, &boundary_state, &live_state, NULL);
    emit_trace_changes(&context, &boundary_state, end_trace);
    emit_table_differences(&context, &boundary_state, &live_state);
    emit_upvalue_differences(&context, &boundary_state, &live_state);
  }
  appendf(transition_json, sizeof(transition_json), &context.used, "],\"eventHooks\":[");
  /* event hooks list was already appended into a side area during changes;
     emit it now with a new bounded pass over the same hook window. */
  {
    uint32_t start = boundary_state.traceStart;
    uint32_t hook;
    int emitted = 0;
    if (end_trace > (uint32_t)trace_count)
      end_trace = (uint32_t)trace_count;
    if (end_trace - start > VIZ_MAX_TRACES)
      start = end_trace - VIZ_MAX_TRACES;
    for (hook = start; hook < end_trace; hook++) {
      const VizTrace *trace = &traces[hook % VIZ_MAX_TRACES];
      if (trace->hook != hook)
        continue;
      if (emitted >= VIZ_MAX_TRANSITION_HOOKS)
        break;
      if (emitted > 0)
        appendf(transition_json, sizeof(transition_json), &context.used, ",");
      appendf(transition_json, sizeof(transition_json), &context.used, "%u",
              trace->hook);
      emitted++;
    }
    context.hook_count = emitted;
    context.hooks_truncated = (end_trace - start) > VIZ_MAX_TRANSITION_HOOKS;
  }
  appendf(transition_json, sizeof(transition_json), &context.used, "]");
  if (context.hooks_truncated)
    appendf(transition_json, sizeof(transition_json), &context.used,
            ",\"eventHooksTruncated\":true");
  if (context.change_count >= VIZ_MAX_TRANSITION_CHANGES)
    appendf(transition_json, sizeof(transition_json), &context.used,
            ",\"changesTruncated\":true");
  if (terminal) {
    appendf(transition_json, sizeof(transition_json), &context.used,
            ",\"description\":");
    snprintf(description, sizeof(description),
             "%s at Proto @0x%08x PC %d (line %d): %s; %d change(s), %d trace hook(s)",
             summary.has_error || status == 2 ? "Runtime error" : "Chunk terminal state",
             boundary_state.pendingProto, boundary_state.pendingPc,
             boundary_state.pendingLine,
             summary.has_error || status == 2 ? "errored" : "terminal",
             context.change_count, context.hook_count);
    json_string(transition_json, sizeof(transition_json), &context.used,
                description);
  }
  else if (in_progress) {
    appendf(transition_json, sizeof(transition_json), &context.used,
            ",\"description\":");
    snprintf(description, sizeof(description),
             "OP_%s at Proto @0x%08x PC %d (line %d) in progress; %d trace hook(s) observed so far",
             opcode_name, boundary_state.pendingProto,
             boundary_state.pendingPc, boundary_state.pendingLine,
             context.hook_count);
    json_string(transition_json, sizeof(transition_json), &context.used,
                description);
  }
  else {
    char successor_text[96];
    if (!successor_valid)
      snprintf(successor_text, sizeof(successor_text), "no successor");
    else if (successor_proto != boundary_state.pendingProto)
      snprintf(successor_text, sizeof(successor_text),
               "entered Proto @0x%08x PC %u", successor_proto, successor_pc);
    else
      snprintf(successor_text, sizeof(successor_text), "successor PC %u",
               successor_pc);
    appendf(transition_json, sizeof(transition_json), &context.used,
            ",\"description\":");
    snprintf(description, sizeof(description),
             "OP_%s at Proto @0x%08x PC %d (line %d): %s; %s; %d change(s), %d trace hook(s)",
             opcode_name, boundary_state.pendingProto,
             boundary_state.pendingPc, boundary_state.pendingLine,
             operation_kind == 1 ? "returned" :
             operation_kind == 2 ? "called" :
             operation_kind == 3 ? "yielded" :
             operation_kind == 5 ? "errored" : "completed",
             successor_text, context.change_count, context.hook_count);
    json_string(transition_json, sizeof(transition_json), &context.used,
                description);
  }
  appendf(transition_json, sizeof(transition_json), &context.used, "}");
  last_transition_valid = 1;
  last_transition_step = to_step;
}


static void count_hook(lua_State *L, lua_Debug *ar) {
  CallInfo *ci = L->ci;
  (void)ar;
  /* Threads inherit the hook. Only pause the workbench's driver thread;
     yielding inside coroutine.resume would change the chunk's semantics. */
  if (L != runL)
    return;
  if (isLua(ci)) {
    LClosure *closure = ci_func(ci);
    Proto *p = closure->p;
    int pc = pcRel(ci->u.l.savedpc, p);
    if (pc >= 0 && pc < p->sizecode) {
      event_pc = (uint32_t)pc;
      event_proto = ptr32(p);
      event_word = (uint32_t)p->code[pc];
      event_line = luaG_getfuncline(p, pc);
      event_valid = 1;
    }
  }
  steps++;
  capture_boundary(&live_state, L, &boundary_state, steps, 1);
  {
    int successor_index = live_state.pendingFrameIndex;
    int successor_valid = successor_index >= 0 &&
      successor_index < live_state.frameCount &&
      live_state.frames[successor_index].isLua;
    uint32_t successor_proto = successor_valid
      ? live_state.frames[successor_index].proto : 0;
    uint32_t successor_pc = successor_valid
      ? (uint32_t)live_state.frames[successor_index].pc : 0;
    int successor_line = successor_valid
      ? live_state.frames[successor_index].line : 0;
    if (boundary_state.valid)
      build_transition_json(L, 1, 0, 0, successor_valid, successor_proto,
                            successor_pc, successor_line);
    boundary_state = live_state;
  }
  micro_boundary_yield = 1;
  (void)lua_yield(L, 0);
}

static void reset_console(void) {
  console_total = 0;
  warn_length = 0;
  warn_buffer[0] = '\0';
}

static void viz_console_add(const char *stream, const char *text) {
  VizConsoleEntry *entry = &console_entries[console_total % VIZ_CONSOLE_LINES];
  entry->seq = console_total;
  entry->step = compiling ? 0U : steps;
  copy_label(entry->stream, sizeof(entry->stream), stream);
  copy_label(entry->text, sizeof(entry->text), text != NULL ? text : "");
  console_total++;
}

static void append_console_bytes(char **buffer, size_t *length,
                                 size_t *capacity, const char *data,
                                 size_t size) {
  char *grown;
  size_t next_capacity;
  if (*length >= VIZ_CONSOLE_TEXT - 1)
    return;
  if (size > VIZ_CONSOLE_TEXT - 1 - *length)
    size = VIZ_CONSOLE_TEXT - 1 - *length;
  if (*length + size + 1 > *capacity) {
    next_capacity = *capacity != 0 ? *capacity : 64;
    while (next_capacity < *length + size + 1)
      next_capacity *= 2;
    grown = (char *)realloc(*buffer, next_capacity);
    if (grown == NULL)
      return;
    *buffer = grown;
    *capacity = next_capacity;
  }
  memcpy(*buffer + *length, data, size);
  *length += size;
  (*buffer)[*length] = '\0';
}

static int viz_print(lua_State *L) {
  int count = lua_gettop(L);
  int i;
  char *buffer = NULL;
  size_t length = 0;
  size_t capacity = 0;
  for (i = 1; i <= count; i++) {
    size_t part_length;
    const char *part = luaL_tolstring(L, i, &part_length);
    if (i > 1)
      append_console_bytes(&buffer, &length, &capacity, "\t", 1);
    append_console_bytes(&buffer, &length, &capacity, part, part_length);
    lua_pop(L, 1);
  }
  viz_console_add("print", buffer != NULL ? buffer : "");
  free(buffer);
  return 0;
}

static void viz_warn(void *ud, const char *message, int tocont) {
  size_t length = message != NULL ? strlen(message) : 0;
  (void)ud;
  if (warn_length < VIZ_CONSOLE_TEXT - 1) {
    size_t room = VIZ_CONSOLE_TEXT - 1 - warn_length;
    if (length > room)
      length = room;
    memcpy(warn_buffer + warn_length, message, length);
    warn_length += length;
    warn_buffer[warn_length] = '\0';
  }
  if (!tocont) {
    viz_console_add("warn", warn_buffer);
    warn_length = 0;
    warn_buffer[0] = '\0';
  }
}

static void open_selected_libraries(lua_State *L) {
  luaL_requiref(L, LUA_GNAME, luaopen_base, 1);
  lua_pop(L, 1);
  lua_pushcfunction(L, viz_print);
  lua_setglobal(L, "print");
  lua_setwarnf(L, viz_warn, NULL);
  luaL_requiref(L, LUA_MATHLIBNAME, luaopen_math, 1);
  lua_pop(L, 1);
  luaL_requiref(L, LUA_STRLIBNAME, luaopen_string, 1);
  lua_pop(L, 1);
  luaL_requiref(L, LUA_TABLIBNAME, luaopen_table, 1);
  lua_pop(L, 1);
  luaL_requiref(L, LUA_UTF8LIBNAME, luaopen_utf8, 1);
  lua_pop(L, 1);
  luaL_requiref(L, LUA_COLIBNAME, luaopen_coroutine, 1);
  lua_pop(L, 1);
}

void viz_reset(void) {
  if (mainL != NULL)
    lua_close(mainL);
  mainL = NULL;
  runL = NULL;
  runref = LUA_NOREF;
  runstatus = LUA_OK;
  run_result_count = 0;
  run_result_start = 0;
  steps = 0;
  event_pc = 0;
  event_proto = 0;
  event_word = 0;
  event_line = 0;
  event_valid = 0;
  runtime_error_proto = 0;
  runtime_error_pc = -1;
  runtime_error_reg = -1;
  compiling = 0;
  reset_object_diff_cache();
  block_count = 0;
  next_block_id = 1;
  activation_sequence = 0;
  memset(&boundary_state, 0, sizeof(boundary_state));
  memset(&live_state, 0, sizeof(live_state));
  last_transition_valid = 0;
  last_transition_step = 0;
  transition_json[0] = '\0';
  trace_count = 0;
  reset_console();
  free(stack_diff_cache.bytes);
  memset(&stack_diff_cache, 0, sizeof(stack_diff_cache));
  micro_target = 0;
  micro_seen = 0;
  runtime_hook_total = 0;
  micro_replay_started = 0;
  micro_active = 0;
  memset(blocks, 0, sizeof(blocks));
}

int viz_init(void) {
  viz_reset();
  mainL = lua_newstate(viz_alloc, NULL, 0x4c554156U);
  if (mainL == NULL)
    return LUA_ERRMEM;
  open_selected_libraries(mainL);
  return LUA_OK;
}

int viz_load(const char *source, size_t length) {
  int status;
  if (mainL == NULL && viz_init() != LUA_OK)
    return LUA_ERRMEM;
  if (runref != LUA_NOREF)
    luaL_unref(mainL, LUA_REGISTRYINDEX, runref);
  runL = lua_newthread(mainL);
  runref = luaL_ref(mainL, LUA_REGISTRYINDEX);
  steps = 0;
  event_valid = 0;
  event_proto = 0;
  runtime_error_proto = 0;
  runtime_error_pc = -1;
  runtime_error_reg = -1;
  trace_count = 0;
  runtime_hook_total = 0;
  reset_console();
  reset_object_diff_cache();
  stack_diff_cache.state = NULL;
  stack_diff_cache.length = 0;
  stack_diff_cache.initialized = 0;
  micro_replay_started = 0;
  micro_active = 0;
  activation_sequence = 0;
  memset(&boundary_state, 0, sizeof(boundary_state));
  memset(&live_state, 0, sizeof(live_state));
  last_transition_valid = 0;
  last_transition_step = 0;
  transition_json[0] = '\0';
  compiling = 1;
  status = luaL_loadbufferx(runL, source, length, "=editor", "t");
  compiling = 0;
  if (status != LUA_OK) {
    runstatus = status;
    return status;
  }
  lua_sethook(runL, count_hook, LUA_MASKCOUNT, 1);
  runstatus = LUA_YIELD;
  {
    const TValue *chunk = (runL->top.p > runL->stack.p)
      ? s2v(runL->top.p - 1) : NULL;
    if (chunk != NULL && ttisLclosure(chunk)) {
      const Proto *p = clLvalue(chunk)->p;
      memset(&boundary_state, 0, sizeof(boundary_state));
      boundary_state.valid = 1;
      boundary_state.step = 0;
      boundary_state.traceStart = (uint32_t)trace_count;
      boundary_state.hookStart = runtime_hook_total;
      boundary_state.pendingFrameIndex = -1;
      boundary_state.pendingProto = ptr32(p);
      boundary_state.pendingPc = 0;
      boundary_state.pendingOpcode = p != NULL && p->sizecode > 0
        ? GET_OPCODE(p->code[0]) : -1;
      boundary_state.pendingWord = p != NULL && p->sizecode > 0
        ? (uint32_t)p->code[0] : 0;
      boundary_state.pendingLine = p != NULL && p->sizecode > 0
        ? luaG_getfuncline(p, 0) : 0;
      boundary_state.pendingCi = 0;
      boundary_state.pendingActivation = 0;
    }
  }
  return LUA_OK;
}

static void capture_runtime_error_frame(void) {
  CallInfo *ci;
  runtime_error_proto = 0;
  runtime_error_pc = -1;
  runtime_error_reg = -1;
  if (runL == NULL)
    return;
  for (ci = runL->ci; ci != NULL && ci != &runL->base_ci;
       ci = ci->previous) {
    Proto *p;
    int pc;
    int reg;
    if (!isLua(ci))
      continue;
    p = ci_func(ci)->p;
    if (p == NULL || p->sizecode <= 0)
      continue;
    /* Lua's protected VM operations save the PC of the failing instruction. */
    pc = pcRel(ci->u.l.savedpc, p);
    if (pc < 0)
      pc = 0;
    if (pc >= p->sizecode)
      pc = p->sizecode - 1;
    reg = GETARG_A(p->code[pc]);
    if (reg < 0 || reg >= p->maxstacksize)
      reg = 0;
    runtime_error_proto = ptr32(p);
    runtime_error_pc = pc;
    runtime_error_reg = reg;
    return;
  }
}

int viz_step(void) {
  int nresults = 0;
  if (runL == NULL)
    return LUA_ERRRUN;
  if (runstatus != LUA_YIELD && runstatus != LUA_OK)
    return runstatus;
  if (runstatus == LUA_OK)
    return LUA_OK;
  event_valid = 0;
  event_proto = 0;
  nresults = 0;
  micro_boundary_yield = 0;
  runstatus = lua_resume(runL, mainL, 0, &nresults);
  if (runstatus == LUA_OK) {
    /* Results of the resumed main chunk sit immediately above the base
       CallInfo's function slot; retain this interval for exact return checks. */
    run_result_count = nresults;
    run_result_start = (int)((runL->ci->func.p + 1) - runL->stack.p);
  } else {
    run_result_count = 0;
    run_result_start = 0;
  }
  if (runstatus == LUA_ERRRUN)
    capture_runtime_error_frame();
  if (runstatus != LUA_YIELD) {
    if (boundary_state.valid) {
      capture_boundary(&live_state, runL, &boundary_state, steps, 0);
      build_transition_json(runL, runstatus, 1, 0, 0, 0, 0, 0);
    }
    else
      last_transition_valid = 0;
    boundary_state.valid = 0;
  }
  return runstatus;
}

int viz_micro_replay(unsigned int target, unsigned int instruction_budget,
                     int restart) {
  volatile int status = LUA_YIELD;
  volatile unsigned int consumed = 0;
  if (runL == NULL || (runstatus != LUA_YIELD && runstatus != LUA_OK))
    return runstatus;
  if (restart) {
    micro_target = target;
    micro_seen = 0;
    micro_replay_started = target != 0;
  }
  else if (!micro_replay_started || target != micro_target)
    return LUA_ERRRUN;
  if (target == 0) {
    micro_replay_started = 0;
    return runstatus;
  }
  if (instruction_budget == 0)
    instruction_budget = 1;
  if (setjmp(micro_jmp) == 0) {
    micro_active = 1;
    while (runstatus == LUA_YIELD && consumed < instruction_budget) {
      status = viz_step();
      consumed++;
      if (status != LUA_YIELD)
        break;
    }
    micro_active = 0;
    if (status != LUA_YIELD) {
      micro_replay_started = 0;
      return status;
    }
    return VIZ_MICRO_CONTINUE;
  }
  micro_active = 0;
  micro_replay_started = 0;
  if (boundary_state.valid && boundary_state.frameCount > 0 &&
      !micro_boundary_yield) {
    capture_boundary(&live_state, runL, &boundary_state, steps, 0);
    build_transition_json(runL, 1, 0, 1, 0, 0, 0, 0);
    if (boundary_state.pendingOpcode >= 0) {
      event_valid = 1;
      event_proto = boundary_state.pendingProto;
      event_pc = (uint32_t)boundary_state.pendingPc;
      event_word = boundary_state.pendingWord;
      event_line = boundary_state.pendingLine;
    }
  }
  micro_boundary_yield = 0;
  return VIZ_MICRO_HIT;
}

int viz_gc_step(void) {
  if (mainL == NULL)
    return -1;
  return lua_gc(mainL, LUA_GCSTEP, (size_t)0);
}

static void write_proto(char *buffer, size_t capacity, size_t *used,
                        const Proto *p, const char *label, int depth) {
  int i;
  appendf(buffer, capacity, used, "{\"name\":");
  json_string(buffer, capacity, used, label);
  appendf(buffer, capacity, used,
          ",\"address\":%u,\"depth\":%d,\"maxStack\":%u,\"numParams\":%u,\"isVararg\":%s,\"instructions\":[",
          ptr32(p), depth, (unsigned int)p->maxstacksize,
          (unsigned int)p->numparams, isvararg(p) ? "true" : "false");
  for (i = 0; i < p->sizecode; i++) {
    int line = luaG_getfuncline(p, i);
    appendf(buffer, capacity, used,
            "%s{\"pc\":%d,\"word\":%u,\"line\":%d}",
            i == 0 ? "" : ",", i, (unsigned int)p->code[i], line);
  }
  appendf(buffer, capacity, used, "],\"constants\":[");
  for (i = 0; i < p->sizek; i++) {
    appendf(buffer, capacity, used,
            "%s{\"tag\":", i == 0 ? "" : ",");
    json_string(buffer, capacity, used, tag_name(&p->k[i]));
    appendf(buffer, capacity, used, ",\"value\":");
    write_value(buffer, capacity, used, &p->k[i]);
    appendf(buffer, capacity, used, "}");
  }
  appendf(buffer, capacity, used, "],\"upvalues\":[");
  for (i = 0; i < p->sizeupvalues; i++) {
    const Upvaldesc *upvalue = &p->upvalues[i];
    appendf(buffer, capacity, used,
            "%s{\"name\":", i == 0 ? "" : ",");
    json_string(buffer, capacity, used,
                upvalue->name != NULL ? getstr(upvalue->name) : "");
    appendf(buffer, capacity, used,
            ",\"instack\":%u,\"index\":%u,\"kind\":%u}",
            (unsigned int)upvalue->instack, (unsigned int)upvalue->idx,
            (unsigned int)upvalue->kind);
  }
  appendf(buffer, capacity, used, "],\"locals\":[");
  for (i = 0; i < p->sizelocvars; i++) {
    const LocVar *local = &p->locvars[i];
    appendf(buffer, capacity, used, "%s{\"name\":",
            i == 0 ? "" : ",");
    json_string(buffer, capacity, used,
                local->varname != NULL ? getstr(local->varname) : "");
    appendf(buffer, capacity, used, ",\"startPc\":%d,\"endPc\":%d}",
            local->startpc, local->endpc);
  }
  appendf(buffer, capacity, used, "],\"children\":[");
  for (i = 0; i < p->sizep; i++) {
    char child_label[32];
    snprintf(child_label, sizeof(child_label), "child %d", i);
    if (i > 0)
      appendf(buffer, capacity, used, ",");
    write_proto(buffer, capacity, used, p->p[i], child_label, depth + 1);
  }
  appendf(buffer, capacity, used, "]}");
}

const char *viz_get_proto(void) {
  size_t used = 0;
  const TValue *topvalue;
  snapshot_json[0] = '\0';
  proto_json[0] = '\0';
  if (runL == NULL || runL->top.p <= runL->stack.p) {
    strcpy(proto_json, "[]");
    return proto_json;
  }
  topvalue = s2v(runL->top.p - 1);
  if (!ttisLclosure(topvalue)) {
    strcpy(proto_json, "[]");
    return proto_json;
  }
  appendf(proto_json, sizeof(proto_json), &used, "[");
  write_proto(proto_json, sizeof(proto_json), &used,
              clLvalue(topvalue)->p, "main", 0);
  appendf(proto_json, sizeof(proto_json), &used, "]");
  return proto_json;
}

const char *viz_get_blocks(void) {
  size_t used = 0;
  size_t i;
  int first = 1;
  blocks_json[0] = '\0';
  appendf(blocks_json, sizeof(blocks_json), &used, "[");
  for (i = 0; i < block_count; i++) {
    VizBlock *b = &blocks[i];
    if (b->freed != 0)
      continue;
    appendf(blocks_json, sizeof(blocks_json), &used,
            "%s{\"id\":\"b%u\",\"address\":%u,\"size\":%u,\"tag\":%u,\"born\":%u,\"freed\":%u}",
            first ? "" : ",", b->id, b->address, b->size, b->tag, b->born,
            b->freed);
    first = 0;
  }
  appendf(blocks_json, sizeof(blocks_json), &used, "]");
  return blocks_json;
}

/* Complete allocation ledger, including historical freed blocks. */
const char *viz_get_blocks_all(void) {
  size_t used = 0;
  size_t i;
  int first = 1;
  blocks_json[0] = '\0';
  appendf(blocks_json, sizeof(blocks_json), &used, "[");
  for (i = 0; i < block_count; i++) {
    VizBlock *b = &blocks[i];
    appendf(blocks_json, sizeof(blocks_json), &used,
            "%s{\"id\":\"b%u\",\"address\":%u,\"size\":%u,\"tag\":%u,\"born\":%u,\"freed\":%u}",
            first ? "" : ",", b->id, b->address, b->size, b->tag, b->born,
            b->freed);
    first = 0;
  }
  appendf(blocks_json, sizeof(blocks_json), &used, "]");
  return blocks_json;
}

static void append_trace_json_entry(const VizTrace *trace, int first,
                                    size_t *used) {
  appendf(trace_json, sizeof(trace_json), used,
          "%s{\"hook\":%u,\"runtimeHook\":%u,\"step\":%u,\"category\":", first ? "" : ",",
          trace->hook, trace->runtime_hook, trace->step);
  json_string(trace_json, sizeof(trace_json), used, trace->category);
  appendf(trace_json, sizeof(trace_json), used, ",\"name\":");
  json_string(trace_json, sizeof(trace_json), used, trace->name);
  appendf(trace_json, sizeof(trace_json), used, ",\"file\":");
  json_string(trace_json, sizeof(trace_json), used, trace->file);
  appendf(trace_json, sizeof(trace_json), used,
          ",\"line\":%d,\"subject\":%u,\"aux\":%u,\"arg0\":%d,\"arg1\":%d",
          trace->line, trace->subject, trace->aux, trace->arg0, trace->arg1);
  if (trace->has_text) {
    appendf(trace_json, sizeof(trace_json), used, ",\"text\":");
    json_string(trace_json, sizeof(trace_json), used, trace->text);
  }
  if (trace->diff_count > 0) {
    int diff_index;
    appendf(trace_json, sizeof(trace_json), used, ",\"diffs\":[");
    for (diff_index = 0; diff_index < trace->diff_count; diff_index++) {
      const VizDiffRange *diff = &trace->diffs[diff_index];
      appendf(trace_json, sizeof(trace_json), used,
              "%s{\"address\":%u,\"sinceHook\":%u,\"length\":%u,\"region\":\"%s\",\"oldHex\":",
              diff_index == 0 ? "" : ",", diff->address, diff->since_hook,
              (unsigned int)diff->length,
              diff->region == 1 ? "active-stack" : "tracked-object");
      json_hex_bytes(trace_json, sizeof(trace_json), used,
                     diff->old_bytes, diff->length);
      appendf(trace_json, sizeof(trace_json), used, ",\"newHex\":");
      json_hex_bytes(trace_json, sizeof(trace_json), used,
                     diff->new_bytes, diff->length);
      appendf(trace_json, sizeof(trace_json), used, "}");
    }
    appendf(trace_json, sizeof(trace_json), used, "]");
    if (trace->diff_truncated)
      appendf(trace_json, sizeof(trace_json), used,
              ",\"diffTruncated\":true");
  }
  if (trace->has_expdesc) {
    appendf(trace_json, sizeof(trace_json), used,
            ",\"expdesc\":{\"kind\":%d,\"info\":%d,\"t\":%d,\"f\":%d,"
            "\"pc\":%d,\"freereg\":%d,\"nactvar\":%d,\"nk\":%d,"
            "\"functionDepth\":%d,\"blockCount\":%d,\"blocks\":[",
            trace->exp_kind, trace->exp_info, trace->exp_t, trace->exp_f,
            trace->fs_pc, trace->fs_freereg, trace->fs_nactvar, trace->fs_nk,
            trace->fs_depth, trace->fs_block_count);
    {
      int block;
      for (block = 0; block < trace->fs_block_count; block++) {
        appendf(trace_json, sizeof(trace_json), used,
                "%s{\"address\":%u,\"firstLabel\":%d,\"firstGoto\":%d,"
                "\"nactvar\":%d,\"hasUpvalue\":%s,\"loopState\":%u,"
                "\"insideTbc\":%s}",
                block == 0 ? "" : ",", trace->fs_blocks[block],
                trace->fs_block_firstlabel[block],
                trace->fs_block_firstgoto[block],
                trace->fs_block_nactvar[block],
                trace->fs_block_upval[block] ? "true" : "false",
                trace->fs_block_isloop[block],
                trace->fs_block_insidetbc[block] ? "true" : "false");
      }
    }
    appendf(trace_json, sizeof(trace_json), used,
            "],\"tableReg\":%d,\"index\":%d,\"readOnly\":%s,\"keyString\":%d,"
            "\"regIndex\":%d,\"varIndex\":%d,\"integer\":%lld,\"number\":",
            trace->exp_treg, trace->exp_idx, trace->exp_ro ? "true" : "false",
            trace->exp_keystr, trace->exp_regidx, trace->exp_varidx,
            (long long)trace->exp_integer);
    if (isfinite(trace->exp_number))
      appendf(trace_json, sizeof(trace_json), used, "%.17g",
              trace->exp_number);
    else if (isnan(trace->exp_number))
      json_string(trace_json, sizeof(trace_json), used, "nan");
    else
      json_string(trace_json, sizeof(trace_json), used,
                  trace->exp_number < 0 ? "-inf" : "inf");
    appendf(trace_json, sizeof(trace_json), used,
            ",\"stringAddress\":%u", trace->exp_string_address);
    if (trace->exp_kind == VKSTR) {
      appendf(trace_json, sizeof(trace_json), used, ",\"stringValue\":");
      json_string(trace_json, sizeof(trace_json), used, trace->exp_string);
    }
    appendf(trace_json, sizeof(trace_json), used, "}");
  }
  if (trace->has_rehash)
    appendf(trace_json, sizeof(trace_json), used,
            ",\"rehash\":{\"oldArray\":%u,\"oldHash\":%u,"
            "\"newArray\":%u,\"newHash\":%u,\"deleted\":%u}",
            trace->old_asize, trace->old_hsize, trace->new_asize,
            trace->new_hsize, trace->deleted_keys);
  appendf(trace_json, sizeof(trace_json), used, "}");
}

const char *viz_get_trace(void) {
  size_t used = 0;
  size_t i;
  size_t start = trace_count > VIZ_MAX_TRACES
    ? trace_count - VIZ_MAX_TRACES : 0;
  trace_json[0] = '\0';
  appendf(trace_json, sizeof(trace_json), &used, "[");
  for (i = start; i < trace_count; i++)
    append_trace_json_entry(&traces[i % VIZ_MAX_TRACES],
                            i == start, &used);
  appendf(trace_json, sizeof(trace_json), &used, "]");
  return trace_json;
}

uint32_t viz_get_trace_total(void) {
  return (uint32_t)trace_count;
}

uint32_t viz_get_runtime_hook_total(void) {
  return runtime_hook_total;
}

const char *viz_get_trace_since(uint32_t from_hook) {
  size_t used = 0;
  size_t i;
  size_t earliest = trace_count > VIZ_MAX_TRACES
    ? trace_count - VIZ_MAX_TRACES : 0;
  size_t start = from_hook < earliest ? earliest : (size_t)from_hook;
  size_t end;
  if (start > trace_count)
    start = trace_count;
  end = start + VIZ_TRACE_PAGE_SIZE;
  if (end > trace_count)
    end = trace_count;
  trace_json[0] = '\0';
  appendf(trace_json, sizeof(trace_json), &used,
          "{\"total\":%u,\"earliest\":%u,\"next\":%u,\"more\":%s,\"traces\":[",
          (unsigned int)trace_count, (unsigned int)earliest,
          (unsigned int)end, end < trace_count ? "true" : "false");
  for (i = start; i < end; i++)
    append_trace_json_entry(&traces[i % VIZ_MAX_TRACES],
                            i == start, &used);
  appendf(trace_json, sizeof(trace_json), &used, "]}");
  return trace_json;
}

static GCObject **viz_gclist_next(GCObject *object) {
  switch (object->tt) {
    case LUA_VTABLE: return &gco2t(object)->gclist;
    case LUA_VLCL: return &gco2lcl(object)->gclist;
    case LUA_VCCL: return &gco2ccl(object)->gclist;
    case LUA_VTHREAD: return &gco2th(object)->gclist;
    case LUA_VPROTO: return &gco2p(object)->gclist;
    case LUA_VUSERDATA:
      if (gco2u(object)->nuvalue > 0)
        return &gco2u(object)->gclist;
      return NULL;
    default:
      return NULL;
  }
}

static void append_gc_object(size_t *used, GCObject *object, lu_byte currentwhite) {
  static const char *const ages[] = {
    "new", "survival", "old0", "old1", "old", "touched1", "touched2", "invalid"
  };
  const char *color = iswhite(object) ? "white" : (isblack(object) ? "black" : "gray");
  const char *whitecycle = iswhite(object)
    ? (((object->marked & WHITEBITS) == currentwhite) ? "current" : "other")
    : "none";
  unsigned int age = getage(object);
  appendf(gc_json, sizeof(gc_json), used,
          "{\"address\":%u,\"type\":%u,\"marked\":%u,\"color\":\"%s\",\"whiteCycle\":\"%s\",\"age\":\"%s\"}",
          ptr32(object), (unsigned int)object->tt, (unsigned int)object->marked,
          color, whitecycle, ages[age < sizeof(ages) / sizeof(ages[0]) ? age : 7]);
}

static void append_gc_list(size_t *used, const char *name, GCObject *head,
                           int use_gclist, lu_byte currentwhite) {
  GCObject *object = head;
  int count = 0;
  int first = 1;
  appendf(gc_json, sizeof(gc_json), used, "%s", first ? "" : ",");
  json_string(gc_json, sizeof(gc_json), used, name);
  appendf(gc_json, sizeof(gc_json), used, ":{\"objects\":[");
  while (object != NULL && count < VIZ_GC_LIST_LIMIT) {
    GCObject **next;
    if (!first)
      appendf(gc_json, sizeof(gc_json), used, ",");
    append_gc_object(used, object, currentwhite);
    first = 0;
    count++;
    next = use_gclist ? viz_gclist_next(object) : &object->next;
    if (next == NULL) {
      object = NULL;
      break;
    }
    object = *next;
  }
  appendf(gc_json, sizeof(gc_json), used,
          "],\"count\":%d,\"truncated\":%s}",
          count, object != NULL && count == VIZ_GC_LIST_LIMIT ? "true" : "false");
}

const char *viz_get_gc_json(void) {
  static const char *const state_names[] = {
    "propagate", "enter-atomic", "atomic", "sweep-allgc", "sweep-finalizable",
    "sweep-finalizers", "sweep-end", "call-finalizers", "pause"
  };
  static const char *const kind_names[] = {"incremental", "generational-minor", "generational-major"};
  size_t used = 0;
  global_State *g;
  unsigned int state;
  unsigned int kind;
  int first;
  gc_json[0] = '\0';
  if (mainL == NULL) {
    strcpy(gc_json, "{}");
    return gc_json;
  }
  g = G(mainL);
  state = g->gcstate;
  kind = g->gckind;
  appendf(gc_json, sizeof(gc_json), &used,
          "{\"state\":%u,\"stateName\":\"%s\",\"kind\":%u,\"kindName\":\"%s\","
          "\"totalBytes\":%lld,\"debt\":%lld,\"marked\":%lld,\"currentwhite\":%u,"
          "\"allgcHead\":%u,\"sweepCursor\":%u,\"lists\":{",
          state, state < sizeof(state_names) / sizeof(state_names[0]) ? state_names[state] : "unknown",
          kind, kind < sizeof(kind_names) / sizeof(kind_names[0]) ? kind_names[kind] : "unknown",
          (long long)g->GCtotalbytes, (long long)g->GCdebt, (long long)g->GCmarked,
          (unsigned int)g->currentwhite, ptr32(g->allgc), ptr32(g->sweepgc));
  first = 1;
#define APPEND_GC_LIST(name, head, gclist) \
  do { \
    if (!first) appendf(gc_json, sizeof(gc_json), &used, ","); \
    append_gc_list(&used, name, head, gclist, g->currentwhite); \
    first = 0; \
  } while (0)
  APPEND_GC_LIST("allgc", g->allgc, 0);
  APPEND_GC_LIST("sweepgc", g->sweepgc != NULL ? *g->sweepgc : NULL, 0);
  APPEND_GC_LIST("gray", g->gray, 1);
  APPEND_GC_LIST("grayagain", g->grayagain, 1);
  APPEND_GC_LIST("weak", g->weak, 1);
  APPEND_GC_LIST("ephemeron", g->ephemeron, 1);
  APPEND_GC_LIST("allweak", g->allweak, 1);
  APPEND_GC_LIST("finobj", g->finobj, 0);
  APPEND_GC_LIST("tobefnz", g->tobefnz, 0);
  APPEND_GC_LIST("fixedgc", g->fixedgc, 0);
#undef APPEND_GC_LIST
  appendf(gc_json, sizeof(gc_json), &used, "}}");
  return gc_json;
}

const char *viz_inspect_gc_list_json(unsigned int list_id, unsigned int offset,
                                     unsigned int page_size) {
  static const char *const names[] = {
    "allgc", "sweepgc", "finobj", "tobefnz", "fixedgc", "gray",
    "grayagain", "weak", "ephemeron", "allweak"
  };
  global_State *g;
  const char *name;
  GCObject *object = NULL;
  int use_gclist = 0;
  unsigned int list = list_id;
  size_t used = 0;
  unsigned int i;
  unsigned int shown = 0;
  int has_next = 0;
  gc_json[0] = '\0';
  if (mainL == NULL) {
    strcpy(gc_json, "{\"error\":\"Lua state is not initialized\"}");
    return gc_json;
  }
  if (list >= sizeof(names) / sizeof(names[0])) {
    strcpy(gc_json, "{\"error\":\"unknown GC list\"}");
    return gc_json;
  }
  name = names[list];
  if (page_size == 0 || page_size > VIZ_GC_LIST_LIMIT)
    page_size = VIZ_GC_LIST_LIMIT;
  if (offset > 100000U)
    offset = 100000U;
  g = G(mainL);
  switch (list) {
    case 0: object = g->allgc; break;
    case 1: object = g->sweepgc != NULL ? *g->sweepgc : NULL; break;
    case 2: object = g->finobj; break;
    case 3: object = g->tobefnz; break;
    case 4: object = g->fixedgc; break;
    case 5: object = g->gray; use_gclist = 1; break;
    case 6: object = g->grayagain; use_gclist = 1; break;
    case 7: object = g->weak; use_gclist = 1; break;
    case 8: object = g->ephemeron; use_gclist = 1; break;
    case 9: object = g->allweak; use_gclist = 1; break;
  }
  for (i = 0; object != NULL && i < offset; i++) {
    GCObject **next = use_gclist ? viz_gclist_next(object) : &object->next;
    if (next == NULL) {
      object = NULL;
      break;
    }
    object = *next;
  }
  appendf(gc_json, sizeof(gc_json), &used,
          "{\"name\":");
  json_string(gc_json, sizeof(gc_json), &used, name);
  appendf(gc_json, sizeof(gc_json), &used,
          ",\"offset\":%u,\"objects\":[", offset);
  while (object != NULL && shown < page_size) {
    GCObject **next;
    if (shown != 0)
      appendf(gc_json, sizeof(gc_json), &used, ",");
    append_gc_object(&used, object, g->currentwhite);
    shown++;
    next = use_gclist ? viz_gclist_next(object) : &object->next;
    if (next == NULL) {
      object = NULL;
      break;
    }
    object = *next;
  }
  has_next = object != NULL;
  appendf(gc_json, sizeof(gc_json), &used,
          "],\"shown\":%u,\"hasPrevious\":%s,\"hasNext\":%s}",
          shown, offset > 0 ? "true" : "false", has_next ? "true" : "false");
  return gc_json;
}

static void append_value_entry(char *buffer, size_t capacity, size_t *used,
                               const TValue *value) {
  const char *string;
  size_t length;
  appendf(buffer, capacity, used, "{\"tag\":");
  json_string(buffer, capacity, used, tag_name(value));
  appendf(buffer, capacity, used, ",\"tt\":%u,\"objectAddress\":",
          (unsigned int)value->tt_);
  if (iscollectable(value))
    appendf(buffer, capacity, used, "%u", ptr32(gcvalue(value)));
  else
    appendf(buffer, capacity, used, "null");
  appendf(buffer, capacity, used, ",\"value\":");
  if (ttype(value) == LUA_TSTRING) {
    string = getlstr(tsvalue(value), length);
    json_string_len(buffer, capacity, used, string, length < 80 ? length : 80);
    if (length > 80)
      appendf(buffer, capacity, used, ",\"truncated\":true");
  }
  else
    write_value(buffer, capacity, used, value);
  appendf(buffer, capacity, used, "}");
}

const char *viz_index_json(int idx) {
  size_t used = 0;
  index_json[0] = '\0';
#ifdef LUA_DEBUG
  (void)idx;
  strcpy(index_json, "{\"error\":\"index resolver unavailable in root-source build\"}");
  return index_json;
#else
  lua_State *L = runL;
  CallInfo *ci;
  const TValue *value;
  if (L == NULL || L->ci == NULL) {
    strcpy(index_json, "{\"error\":\"Lua runtime has no active frame\"}");
    return index_json;
  }
  ci = L->ci;
  if (idx > 0) {
    if (idx > ci->top.p - (ci->func.p + 1)) {
      strcpy(index_json, "{\"error\":\"positive index beyond frame top\"}");
      return index_json;
    }
  }
  else if (idx < 0 && idx > LUA_REGISTRYINDEX) {
    if (-idx > L->top.p - (ci->func.p + 1)) {
      strcpy(index_json, "{\"error\":\"negative index below frame base\"}");
      return index_json;
    }
  }
  else if (idx == LUA_REGISTRYINDEX) {
    /* valid pseudo-index */
  }
  else if (idx < LUA_REGISTRYINDEX) {
    CClosure *closure;
    int upvalue_slot;
    if (!ttisCclosure(s2v(ci->func.p))) {
      strcpy(index_json, "{\"error\":\"upvalue index requires a C closure frame\"}");
      return index_json;
    }
    closure = clCvalue(s2v(ci->func.p));
    upvalue_slot = LUA_REGISTRYINDEX - idx;
    if (upvalue_slot <= 0 || upvalue_slot > closure->nupvalues) {
      strcpy(index_json, "{\"error\":\"upvalue index outside closure\"}");
      return index_json;
    }
  }
  else {
    strcpy(index_json, "{\"error\":\"invalid index\"}");
    return index_json;
  }
  value = viz_lua_index2value(L, idx);
  appendf(index_json, sizeof(index_json), &used,
          "{\"index\":%d,\"valid\":true,\"address\":%u,\"syntheticNil\":%s,"
          "\"value\":",
          idx, ptr32(value),
          value == &G(L)->nilvalue ? "true" : "false");
  append_value_entry(index_json, sizeof(index_json), &used, value);
  appendf(index_json, sizeof(index_json), &used, "}");
  return index_json;
#endif
}

const char *viz_get_threads_json(void) {
  static const char *const status_names[] = {
    "ok", "yield", "errrun", "errsyntax", "errmem", "errerr", "errcfile"
  };
  size_t used = 0;
  global_State *g;
  GCObject *object;
  int first = 1;
  int saw_main = 0;
  threads_json[0] = '\0';
  if (mainL == NULL) {
    strcpy(threads_json, "{\"error\":\"Lua state is not initialized\"}");
    return threads_json;
  }
  g = G(mainL);
  appendf(threads_json, sizeof(threads_json), &used, "{\"threads\":[");
  for (object = g->allgc; object != NULL; object = object->next) {
    lua_State *thread;
    unsigned int status;
    if (object->tt != LUA_VTHREAD)
      continue;
    thread = gco2th(object);
    if (thread == mainL)
      saw_main = 1;
    status = (unsigned int)thread->status;
    appendf(threads_json, sizeof(threads_json), &used,
            "%s{\"address\":%u,\"isMain\":%s,\"isActive\":%s,\"status\":%u,"
            "\"statusName\":\"%s\",\"stackSlots\":%u,\"stackCapacity\":%u,"
            "\"frameCount\":%u}",
            first ? "" : ",", ptr32(thread),
            thread == mainL ? "true" : "false",
            thread == runL ? "true" : "false", status,
            status < sizeof(status_names) / sizeof(status_names[0])
              ? status_names[status] : "unknown",
            thread->stack.p != NULL && thread->top.p >= thread->stack.p
              ? (unsigned int)(thread->top.p - thread->stack.p) : 0U,
            thread->stack.p != NULL && thread->stack_last.p >= thread->stack.p
              ? (unsigned int)(thread->stack_last.p - thread->stack.p) : 0U,
            (unsigned int)thread->nci);
    first = 0;
  }
  if (!saw_main) {
    lua_State *thread = mainL;
    appendf(threads_json, sizeof(threads_json), &used,
            "%s{\"address\":%u,\"isMain\":true,\"isActive\":%s,\"status\":%u,"
            "\"statusName\":\"ok\",\"stackSlots\":%u,\"stackCapacity\":%u,"
            "\"frameCount\":%u}",
            first ? "" : ",", ptr32(thread),
            thread == runL ? "true" : "false", (unsigned int)thread->status,
            thread->stack.p != NULL && thread->top.p >= thread->stack.p
              ? (unsigned int)(thread->top.p - thread->stack.p) : 0U,
            thread->stack.p != NULL && thread->stack_last.p >= thread->stack.p
              ? (unsigned int)(thread->stack_last.p - thread->stack.p) : 0U,
            (unsigned int)thread->nci);
  }
  appendf(threads_json, sizeof(threads_json), &used, "]}");
  return threads_json;
}

const char *viz_get_console_since(uint32_t from_seq) {
  size_t used = 0;
  uint32_t earliest;
  uint32_t start;
  uint32_t seq;
  int first = 1;
  console_json[0] = '\0';
  earliest = console_total > VIZ_CONSOLE_LINES
    ? console_total - VIZ_CONSOLE_LINES : 0U;
  start = from_seq < earliest ? earliest : from_seq;
  if (start > console_total)
    start = console_total;
  appendf(console_json, sizeof(console_json), &used,
          "{\"total\":%u,\"dropped\":%s,\"entries\":[",
          console_total, start > from_seq ? "true" : "false");
  for (seq = start; seq < console_total; seq++) {
    const VizConsoleEntry *entry = &console_entries[seq % VIZ_CONSOLE_LINES];
    if (entry->seq != seq)
      continue;
    appendf(console_json, sizeof(console_json), &used,
            "%s{\"seq\":%u,\"step\":%u,\"stream\":",
            first ? "" : ",", entry->seq, entry->step);
    json_string(console_json, sizeof(console_json), &used, entry->stream);
    appendf(console_json, sizeof(console_json), &used, ",\"text\":");
    json_string(console_json, sizeof(console_json), &used, entry->text);
    appendf(console_json, sizeof(console_json), &used, "}");
    first = 0;
  }
  appendf(console_json, sizeof(console_json), &used, "]}");
  return console_json;
}

/* Layout mirror of ltable.c's private Limbox header; it sits immediately
   before the Node[] block when lsizenode >= LIMFORLAST (3). */
typedef struct { Node *dummy; Node follows_pNode; } VizLimboxAux;
typedef union {
  Node *lastfree;
  char padding[offsetof(VizLimboxAux, follows_pNode)];
} VizLimbox;

const char *viz_inspect_table_json(uint32_t address, unsigned int array_offset,
                                   unsigned int node_offset,
                                   unsigned int page_size) {
  int block_index = find_block((void *)(uintptr_t)address);
  Table *table;
  unsigned int array_count;
  unsigned int node_count;
  unsigned int i;
  unsigned int shown;
  int has_lastfree;
  Node *lastfree = NULL;
  int lastfree_index = -1;
  uint32_t limbox_address = 0;
  size_t used = 0;
  if (page_size == 0 || page_size > VIZ_INSPECT_LIMIT)
    page_size = VIZ_INSPECT_LIMIT;
  table_inspect_json[0] = '\0';
  if (block_index < 0 || (blocks[block_index].tag & 0x0f) != LUA_TTABLE ||
      blocks[block_index].size < sizeof(Table)) {
    strcpy(table_inspect_json, "{\"error\":\"address is not a live Lua table\"}");
    return table_inspect_json;
  }
  table = (Table *)blocks[block_index].native_address;
  array_count = table->asize;
  node_count = isdummy(table) ? 0 : sizenode(table);
  has_lastfree = !isdummy(table) && table->lsizenode >= 3 && table->node != NULL;
  if (has_lastfree) {
    lastfree = ((VizLimbox *)table->node - 1)->lastfree;
    limbox_address = ptr32((void *)((VizLimbox *)table->node - 1));
    if (lastfree != NULL)
      lastfree_index = (int)(lastfree - table->node);
  }
  appendf(table_inspect_json, sizeof(table_inspect_json), &used,
          "{\"address\":%u,\"flags\":%u,\"lsizenode\":%u,\"asize\":%u,"
          "\"nodeCount\":%u,\"dummyNode\":%s,\"lenhint\":%u,"
          "\"arrayAddress\":%u,\"nodeAddress\":%u,"
          "\"hasLastfree\":%s,\"limboxAddress\":%u,\"limboxSize\":%u,"
          "\"lastfreeAddress\":%u,\"lastfreeIndex\":%d,\"array\":",
          address, (unsigned int)table->flags, (unsigned int)table->lsizenode,
          array_count, node_count, isdummy(table) ? "true" : "false",
          array_count > 0 ? *lenhint(table) : 0U,
          ptr32(table->array), ptr32(table->node),
          has_lastfree ? "true" : "false", limbox_address,
          (unsigned int)sizeof(VizLimbox),
          lastfree != NULL ? ptr32(lastfree) : 0U, lastfree_index);
  shown = array_offset < array_count ? array_count - array_offset : 0;
  if (shown > page_size)
    shown = page_size;
  appendf(table_inspect_json, sizeof(table_inspect_json), &used,
          "{\"offset\":%u,\"total\":%u,\"entries\":[", array_offset, array_count);
  for (i = 0; i < shown; i++) {
    unsigned int index = array_offset + i;
    TValue value;
    value.value_ = *getArrVal(table, index);
    value.tt_ = *getArrTag(table, index);
    appendf(table_inspect_json, sizeof(table_inspect_json), &used,
            "%s{\"index\":%u,\"valueAddress\":%u,\"tagAddress\":%u,\"value\":",
            i == 0 ? "" : ",", index, ptr32(getArrVal(table, index)),
            ptr32(getArrTag(table, index)));
    append_value_entry(table_inspect_json, sizeof(table_inspect_json), &used, &value);
    appendf(table_inspect_json, sizeof(table_inspect_json), &used, "}");
  }
  appendf(table_inspect_json, sizeof(table_inspect_json), &used,
          "],\"shown\":%u,\"truncated\":%s},\"nodes\":{\"offset\":%u,\"total\":%u,\"entries\":[",
          shown, array_offset + shown < array_count ? "true" : "false",
          node_offset, node_count);
  shown = node_offset < node_count ? node_count - node_offset : 0;
  if (shown > page_size)
    shown = page_size;
  for (i = 0; i < shown; i++) {
    unsigned int index = node_offset + i;
    Node *node = gnode(table, index);
    int empty = isempty(gval(node));
    int dead_key = keyisdead(node);
    int delta = gnext(node);
    int next_index = (int)index + delta;
    int main_index = -1;
    TValue key;
    key.value_ = node->u.key_val;
    key.tt_ = node->u.key_tt;
    if (!empty) {
      Node *main;
#ifdef LUA_DEBUG
      main = luaH_mainposition(table, &key);
#else
      main = viz_luaH_mainposition(table, &key);
#endif
      main_index = (int)(main - table->node);
    }
    appendf(table_inspect_json, sizeof(table_inspect_json), &used,
            "%s{\"index\":%u,\"empty\":%s,\"deadKey\":%s,\"mainPosition\":%d,\"nextDelta\":%d,\"nextIndex\":",
            i == 0 ? "" : ",", index, empty ? "true" : "false",
            dead_key ? "true" : "false", main_index, delta);
    if (delta != 0 && next_index >= 0 && (unsigned int)next_index < node_count)
      appendf(table_inspect_json, sizeof(table_inspect_json), &used, "%d", next_index);
    else
      appendf(table_inspect_json, sizeof(table_inspect_json), &used, "null");
    appendf(table_inspect_json, sizeof(table_inspect_json), &used, ",\"key\":");
    if (empty && !dead_key)
      appendf(table_inspect_json, sizeof(table_inspect_json), &used, "null");
    else if (dead_key)
      appendf(table_inspect_json, sizeof(table_inspect_json), &used,
              "{\"tag\":\"dead key\",\"tt\":%u,\"objectAddress\":%u,\"value\":\"@0x%08x\"}",
              (unsigned int)node->u.key_tt, ptr32(node->u.key_val.gc),
              ptr32(node->u.key_val.gc));
    else
      append_value_entry(table_inspect_json, sizeof(table_inspect_json), &used, &key);
    appendf(table_inspect_json, sizeof(table_inspect_json), &used, ",\"value\":");
    if (empty)
      appendf(table_inspect_json, sizeof(table_inspect_json), &used, "null");
    else
      append_value_entry(table_inspect_json, sizeof(table_inspect_json), &used, gval(node));
    appendf(table_inspect_json, sizeof(table_inspect_json), &used, "}");
  }
  appendf(table_inspect_json, sizeof(table_inspect_json), &used,
          "],\"shown\":%u,\"truncated\":%s}}",
          shown, node_offset + shown < node_count ? "true" : "false");
  return table_inspect_json;
}

static void append_string_entry(size_t *used, TString *string) {
  size_t length = tsslen(string);
  size_t preview = length < 80 ? length : 80;
  appendf(string_inspect_json, sizeof(string_inspect_json), used,
          "{\"address\":%u,\"hash\":%u,\"length\":%u,\"short\":%s,\"contents\":",
          ptr32(string), string->hash, (unsigned int)length,
          strisshr(string) ? "true" : "false");
  json_string_len(string_inspect_json, sizeof(string_inspect_json), used,
                  getstr(string), preview);
  if (preview < length)
    appendf(string_inspect_json, sizeof(string_inspect_json), used, ",\"truncated\":true");
  appendf(string_inspect_json, sizeof(string_inspect_json), used, "}");
}

const char *viz_inspect_string_json(uint32_t address, unsigned int chain_offset,
                                    unsigned int page_size) {
  int block_index = find_block((void *)(uintptr_t)address);
  TString *selected;
  stringtable *table;
  size_t used = 0;
  unsigned int bucket;
  unsigned int i;
  unsigned int chain_total = 0;
  TString *item;
  string_inspect_json[0] = '\0';
  if (page_size == 0 || page_size > VIZ_INSPECT_LIMIT)
    page_size = VIZ_INSPECT_LIMIT;
  if (mainL == NULL || block_index < 0 ||
      (blocks[block_index].tag & 0x0f) != LUA_TSTRING ||
      blocks[block_index].size < offsetof(TString, contents)) {
    strcpy(string_inspect_json, "{\"error\":\"address is not a live Lua string\"}");
    return string_inspect_json;
  }
  selected = (TString *)blocks[block_index].native_address;
  table = &G(mainL)->strt;
  bucket = table->size > 0 ? selected->hash % table->size : 0;
  appendf(string_inspect_json, sizeof(string_inspect_json), &used,
          "{\"address\":%u,\"seed\":%u,\"size\":%u,\"nuse\":%u,\"selected\":",
          address, (unsigned int)G(mainL)->seed, (unsigned int)table->size,
          (unsigned int)table->nuse);
  append_string_entry(&used, selected);
  appendf(string_inspect_json, sizeof(string_inspect_json), &used,
          ",\"longKind\":");
  if (strisshr(selected))
    json_string(string_inspect_json, sizeof(string_inspect_json), &used, "short-interned");
  else if (selected->shrlen == LSTRREG)
    json_string(string_inspect_json, sizeof(string_inspect_json), &used, "long-regular");
  else if (selected->shrlen == LSTRFIX)
    json_string(string_inspect_json, sizeof(string_inspect_json), &used, "long-fixed-external");
  else
    json_string(string_inspect_json, sizeof(string_inspect_json), &used, "long-managed-external");
  if (strisshr(selected))
    appendf(string_inspect_json, sizeof(string_inspect_json), &used,
            ",\"bucket\":%u", bucket);
  else
    appendf(string_inspect_json, sizeof(string_inspect_json), &used,
            ",\"bucket\":null");
  {
    unsigned int chain_shown = 0;
    unsigned int walked = 0;
    if (strisshr(selected))
      item = table->hash[bucket];
    else
      item = NULL;
    while (item != NULL && walked < (unsigned int)table->nuse) {
      chain_total++;
      item = item->u.hnext;
      walked++;
    }
    item = strisshr(selected) ? table->hash[bucket] : NULL;
    walked = 0;
    while (item != NULL && walked < chain_offset && walked < (unsigned int)table->nuse) {
      item = item->u.hnext;
      walked++;
    }
    appendf(string_inspect_json, sizeof(string_inspect_json), &used,
            ",\"bucketChainOffset\":%u,\"bucketChainTotal\":%u,\"bucketChain\":[",
            chain_offset, chain_total);
    for (; item != NULL && chain_shown < page_size && walked < (unsigned int)table->nuse;
         item = item->u.hnext, chain_shown++) {
      if (chain_shown > 0)
        appendf(string_inspect_json, sizeof(string_inspect_json), &used, ",");
      append_string_entry(&used, item);
      walked++;
    }
    appendf(string_inspect_json, sizeof(string_inspect_json), &used,
            "],\"bucketChainShown\":%u,\"bucketChainTruncated\":%s",
            chain_shown, chain_offset + chain_shown < chain_total ? "true" : "false");
  }
  appendf(string_inspect_json, sizeof(string_inspect_json), &used, ",\"cache\":[");
  for (i = 0; i < STRCACHE_N * STRCACHE_M; i++) {
    TString *cached = G(mainL)->strcache[i / STRCACHE_M][i % STRCACHE_M];
    appendf(string_inspect_json, sizeof(string_inspect_json), &used,
            "%s{\"slot\":%u,\"address\":%u,\"selected\":%s,\"string\":",
            i == 0 ? "" : ",", i, ptr32(cached),
            cached == selected ? "true" : "false");
    append_string_entry(&used, cached);
    appendf(string_inspect_json, sizeof(string_inspect_json), &used, "}");
  }
  appendf(string_inspect_json, sizeof(string_inspect_json), &used, "]}");
  return string_inspect_json;
}

const char *viz_symbolic_json(uint32_t proto_address, int last_pc, int reg) {
  int block_index = find_block((void *)(uintptr_t)proto_address);
  size_t used = 0;
  Proto *p;
  int pc;
  int shown;
  symbolic_json[0] = '\0';
#ifdef LUA_DEBUG
  (void)block_index;
  (void)last_pc;
  (void)reg;
  strcpy(symbolic_json, "{\"error\":\"symbolic overlay helper unavailable in root-source build\"}");
  return symbolic_json;
#else
  if (block_index < 0 || (blocks[block_index].tag & 0x0f) != LUA_TPROTO ||
      blocks[block_index].size < sizeof(Proto)) {
    strcpy(symbolic_json, "{\"error\":\"address is not a live Lua Proto\"}");
    return symbolic_json;
  }
  p = (Proto *)blocks[block_index].native_address;
  if (p->sizecode == 0 || reg < 0 || reg >= p->maxstacksize) {
    strcpy(symbolic_json, "{\"error\":\"register or Proto has no executable code\"}");
    return symbolic_json;
  }
  if (last_pc < 0)
    last_pc = 0;
  if (last_pc >= p->sizecode)
    last_pc = p->sizecode - 1;
  shown = last_pc + 1;
  if (shown > VIZ_SYMBOLIC_LIMIT)
    shown = VIZ_SYMBOLIC_LIMIT;
  appendf(symbolic_json, sizeof(symbolic_json), &used,
          "{\"proto\":%u,\"lastPc\":%d,\"reg\":%d,\"timeline\":[",
          proto_address, last_pc, reg);
  for (pc = 0; pc < shown; pc++) {
    const char *name = NULL;
    const char *kind = viz_lua_getobjname(p, pc, reg, &name);
    size_t name_length;
    int set_pc = viz_lua_findsetreg(p, pc, reg);
    if (name == NULL)
      name = "?";
    name_length = strlen(name);
    if (name_length > 120)
      name_length = 120;
    appendf(symbolic_json, sizeof(symbolic_json), &used,
            "%s{\"pc\":%d,\"word\":%u,\"setPc\":%d,\"kind\":",
            pc == 0 ? "" : ",", pc, (unsigned int)p->code[pc], set_pc);
    json_string(symbolic_json, sizeof(symbolic_json), &used,
                kind != NULL ? kind : "unknown");
    appendf(symbolic_json, sizeof(symbolic_json), &used, ",\"name\":");
    json_string_len(symbolic_json, sizeof(symbolic_json), &used, name, name_length);
    appendf(symbolic_json, sizeof(symbolic_json), &used, "}");
  }
  appendf(symbolic_json, sizeof(symbolic_json), &used,
          "],\"shown\":%d,\"truncated\":%s}",
          shown, shown < last_pc + 1 ? "true" : "false");
  return symbolic_json;
#endif
}

const char *viz_error_symbolic_json(void) {
  if (runtime_error_proto == 0 || runtime_error_pc < 0 || runtime_error_reg < 0) {
    strcpy(symbolic_json, "{\"error\":\"runtime error has no active Lua frame\"}");
    return symbolic_json;
  }
  return viz_symbolic_json(runtime_error_proto, runtime_error_pc,
                           runtime_error_reg);
}

static const char *build_snapshot_json(lua_State *L, char *buffer,
                                       size_t capacity, uint32_t step,
                                       int status, int active) {
  size_t used = 0;
  int i;
  unsigned int list_count;
  ptrdiff_t stack_top = 0, stack_ci_top = 0, stack_display_end = 0;
  ptrdiff_t stack_capacity = 0, stack_included = 0;
  int stack_truncated = 0;
  if (L != NULL && L->stack.p != NULL) {
    stack_top = L->top.p - L->stack.p;
    if (L->ci != NULL && L->ci->top.p >= L->stack.p)
      stack_ci_top = L->ci->top.p - L->stack.p;
    stack_capacity = (L->stack_last.p + EXTRA_STACK) - L->stack.p;
    if (stack_capacity < 0) stack_capacity = 0;
    stack_display_end = stack_top > stack_ci_top ? stack_top : stack_ci_top;
    if (stack_display_end < 0) stack_display_end = 0;
    if (stack_display_end > stack_capacity) stack_display_end = stack_capacity;
    stack_included = stack_capacity > 1024 ? 1024 : stack_capacity;
    stack_truncated = stack_capacity > stack_included;
  }
  buffer[0] = '\0';
  appendf(buffer, capacity, &used,
          "{\"step\":%u,\"status\":%d,\"result\":{\"count\":%d,\"startSlot\":%d},"
          "\"stackTopSlot\":%d,\"stackCiTopSlot\":%d,\"stackDisplayEnd\":%d,"
          "\"stackCapacity\":%d,\"stackIncluded\":%d,\"stackTruncated\":%s,"
          "\"event\":{\"valid\":%s,\"proto\":%u,\"pc\":%u,\"word\":%u,\"line\":%d},"
          "\"frames\":%d,\"stack\":",
          step, status,
          active && status == LUA_OK ? run_result_count : -1,
          active && status == LUA_OK ? run_result_start : -1,
          (int)stack_top, (int)stack_ci_top, (int)stack_display_end,
          (int)stack_capacity, (int)stack_included,
          stack_truncated ? "true" : "false",
          active && event_valid ? "true" : "false",
          active && event_valid ? event_proto : 0U,
          active ? event_pc : 0U, active ? event_word : 0U,
          active ? event_line : 0, L != NULL ? L->nci : 0);
  if (L == NULL) {
    appendf(buffer, capacity, &used,
            "[],\"openUpvalues\":[],\"tbc\":[],\"callInfos\":[]}");
    return buffer;
  }
  appendf(buffer, capacity, &used, "[");
  if (L->stack.p != NULL) {
    for (i = 0; i < (int)stack_included; i++) {
      const TValue *v = s2v(L->stack.p + i);
      appendf(buffer, capacity, &used,
              "%s{\"slot\":%d,\"address\":%u,\"tag\":",
              i == 0 ? "" : ",", i, ptr32(s2v(L->stack.p + i)));
      json_string(buffer, capacity, &used, tag_name(v));
      appendf(buffer, capacity, &used, ",\"value\":");
      write_value(buffer, capacity, &used, v);
      appendf(buffer, capacity, &used, "}");
    }
  }
  appendf(buffer, capacity, &used, "],\"openUpvalues\":[");
  list_count = 0;
  {
    UpVal *upvalue;
    for (upvalue = L->openupval; upvalue != NULL && list_count < 256;
         upvalue = upvalue->u.open.next, list_count++) {
      StkId slot = cast(StkId, upvalue->v.p);
      ptrdiff_t index = slot - L->stack.p;
      appendf(buffer, capacity, &used,
              "%s{\"address\":%u,\"slot\":%d,\"stackAddress\":%u}",
              list_count == 0 ? "" : ",", ptr32(upvalue),
              index >= 0 && index < L->top.p - L->stack.p ? (int)index : -1,
              index >= 0 && index < L->top.p - L->stack.p
                ? ptr32(s2v(slot)) : 0U);
    }
  }
  appendf(buffer, capacity, &used, "],\"tbc\":[");
  list_count = 0;
  {
    StkId cursor = L->tbclist.p;
    StkId stack_end = L->stack.p + (L->top.p - L->stack.p);
    while (cursor > L->stack.p && cursor < stack_end && list_count < 256) {
      unsigned short delta = cursor->tbclist.delta;
      int dummy = delta == 0;
      ptrdiff_t index = cursor - L->stack.p;
      appendf(buffer, capacity, &used,
              "%s{\"slot\":%d,\"address\":%u,\"delta\":%u,\"dummy\":%s}",
              list_count == 0 ? "" : ",", (int)index,
              ptr32(s2v(cursor)), (unsigned int)delta,
              dummy ? "true" : "false");
      list_count++;
      if (dummy)
        cursor -= USHRT_MAX;
      else
        cursor -= delta;
    }
  }
  appendf(buffer, capacity, &used, "],\"callInfos\":[");
  {
    CallInfo *chain[64];
    int chain_count = 0;
    CallInfo *cursor;
    int index;
    for (cursor = L->ci; cursor != NULL && chain_count < 64;
         cursor = cursor->previous) {
      chain[chain_count++] = cursor;
      if (cursor == &L->base_ci)
        break;
    }
    for (index = chain_count - 1; index >= 0; index--) {
      CallInfo *ci = chain[index];
      ptrdiff_t func_slot = ci->func.p - L->stack.p;
      ptrdiff_t top_slot = ci->top.p - L->stack.p;
      Proto *frame_proto = NULL;
      int frame_pc = -1;
      if (isLua(ci)) {
        frame_proto = ci_func(ci)->p;
        if (frame_proto != NULL)
          frame_pc = pcRel(ci->u.l.savedpc, frame_proto);
      }
      appendf(buffer, capacity, &used,
              "%s{\"address\":%u,\"funcSlot\":%d,\"baseSlot\":%d,"
              "\"topSlot\":%d,\"callstatus\":%u,\"isLua\":%s,\"current\":%s,"
              "\"proto\":%u,\"pc\":%d",
              index == chain_count - 1 ? "" : ",",
              ptr32(ci), (int)func_slot, (int)(func_slot + 1), (int)top_slot,
              (unsigned int)ci->callstatus,
              isLua(ci) ? "true" : "false",
              ci == L->ci ? "true" : "false",
              frame_proto != NULL ? ptr32(frame_proto) : 0U, frame_pc);
      /* Carry the same activation identity used by recorded transitions. */
      if (active && frame_proto != NULL) {
        for (int i = 0; i < live_state.frameCount; ++i) {
          const VizSavedFrame *saved = &live_state.frames[i];
          if (saved->ci_native == (uintptr_t)ci &&
              saved->proto_native == (uintptr_t)frame_proto &&
              saved->funcSlot == func_slot && saved->activationId != 0) {
            appendf(buffer, capacity, &used, ",\"activation\":\"act%u\"",
                    saved->activationId);
            break;
          }
        }
      }
      appendf(buffer, capacity, &used, "}");
    }
  }
  appendf(buffer, capacity, &used, "]");
  if (active && last_transition_valid && transition_json[0] != '\0')
    appendf(buffer, capacity, &used, ",\"transition\":%s", transition_json);
  appendf(buffer, capacity, &used, "}");
  return buffer;
}

const char *viz_get_snapshot(void) {
  return build_snapshot_json(runL, snapshot_json, sizeof(snapshot_json),
                             steps, runstatus, 1);
}

const char *viz_get_thread_snapshot_json(uint32_t address) {
  GCObject *object;
  lua_State *thread = NULL;
  if (mainL == NULL) {
    strcpy(snapshot_json, "{\"error\":\"Lua state is not initialized\"}");
    return snapshot_json;
  }
  for (object = G(mainL)->allgc; object != NULL; object = object->next) {
    lua_State *candidate;
    if (object->tt != LUA_VTHREAD)
      continue;
    candidate = gco2th(object);
    if (ptr32(candidate) == address) {
      thread = candidate;
      break;
    }
  }
  if (thread == NULL && ptr32(mainL) == address)
    thread = mainL;
  if (thread == NULL) {
    strcpy(snapshot_json, "{\"error\":\"address is not a live Lua thread\"}");
    return snapshot_json;
  }
  return build_snapshot_json(thread, snapshot_json, sizeof(snapshot_json),
                             steps, thread->status, thread == runL);
}

typedef struct AbiField {
  const char *name;
  size_t offset;
  size_t size;
} AbiField;

#define ABI_FIELD(type, field) {#field, offsetof(type, field), sizeof(((type *)0)->field)}
#define ABI_NAMED(name_, type, field) {name_, offsetof(type, field), sizeof(((type *)0)->field)}

static void append_abi_struct(size_t *used, int first, const char *name,
                              size_t size, const AbiField *fields,
                              size_t field_count) {
  size_t i;
  appendf(abi_json, sizeof(abi_json), used, "%s", first ? "" : ",");
  json_string(abi_json, sizeof(abi_json), used, name);
  appendf(abi_json, sizeof(abi_json), used,
          ":{\"size\":%u,\"fields\":{", (unsigned int)size);
  for (i = 0; i < field_count; i++) {
    if (i > 0)
      appendf(abi_json, sizeof(abi_json), used, ",");
    json_string(abi_json, sizeof(abi_json), used, fields[i].name);
    appendf(abi_json, sizeof(abi_json), used, ":%u",
            (unsigned int)fields[i].offset);
  }
  appendf(abi_json, sizeof(abi_json), used, "},\"fieldSizes\":{");
  for (i = 0; i < field_count; i++) {
    if (i > 0)
      appendf(abi_json, sizeof(abi_json), used, ",");
    json_string(abi_json, sizeof(abi_json), used, fields[i].name);
    appendf(abi_json, sizeof(abi_json), used, ":%u",
            (unsigned int)fields[i].size);
  }
  appendf(abi_json, sizeof(abi_json), used, "}}");
}

const char *viz_get_abi_json(void) {
  static const AbiField valueFields[] = {
    ABI_FIELD(Value, gc), ABI_FIELD(Value, p), ABI_FIELD(Value, i),
    ABI_FIELD(Value, n), ABI_FIELD(Value, ub)
  };
  static const AbiField tvalue[] = {
    ABI_FIELD(TValue, value_), ABI_FIELD(TValue, tt_)
  };
  static const AbiField stackvalue[] = {
    ABI_FIELD(StackValue, val), ABI_FIELD(StackValue, tbclist)
  };
  static const AbiField gcobject[] = {
    ABI_FIELD(GCObject, next), ABI_FIELD(GCObject, tt),
    ABI_FIELD(GCObject, marked)
  };
  static const AbiField tstring[] = {
    ABI_FIELD(TString, next), ABI_FIELD(TString, tt),
    ABI_FIELD(TString, marked),
    ABI_FIELD(TString, extra), ABI_FIELD(TString, shrlen),
    ABI_FIELD(TString, hash), ABI_NAMED("u.lnglen", TString, u.lnglen),
    ABI_NAMED("u.hnext", TString, u.hnext), ABI_FIELD(TString, contents),
    ABI_FIELD(TString, falloc), ABI_FIELD(TString, ud)
  };
  static const AbiField udata[] = {
    ABI_FIELD(Udata, next), ABI_FIELD(Udata, tt),
    ABI_FIELD(Udata, marked),
    ABI_FIELD(Udata, nuvalue), ABI_FIELD(Udata, len),
    ABI_FIELD(Udata, metatable), ABI_FIELD(Udata, gclist),
    ABI_FIELD(Udata, uv)
  };
  static const AbiField table[] = {
    ABI_FIELD(Table, next), ABI_FIELD(Table, tt),
    ABI_FIELD(Table, marked),
    ABI_FIELD(Table, flags), ABI_FIELD(Table, lsizenode),
    ABI_FIELD(Table, asize), ABI_FIELD(Table, array),
    ABI_FIELD(Table, node), ABI_FIELD(Table, metatable),
    ABI_FIELD(Table, gclist)
  };
  static const AbiField node[] = {
    ABI_NAMED("u.key_tt", Node, u.key_tt),
    ABI_NAMED("u.next", Node, u.next),
    ABI_NAMED("u.key_val", Node, u.key_val),
    ABI_NAMED("i_val.value_", Node, i_val.value_),
    ABI_NAMED("i_val.tt_", Node, i_val.tt_)
  };
  static const AbiField proto[] = {
    ABI_FIELD(Proto, next), ABI_FIELD(Proto, tt),
    ABI_FIELD(Proto, marked),
    ABI_FIELD(Proto, numparams), ABI_FIELD(Proto, flag),
    ABI_FIELD(Proto, maxstacksize), ABI_FIELD(Proto, sizeupvalues),
    ABI_FIELD(Proto, sizek), ABI_FIELD(Proto, sizecode),
    ABI_FIELD(Proto, sizelineinfo), ABI_FIELD(Proto, sizep),
    ABI_FIELD(Proto, sizelocvars), ABI_FIELD(Proto, linedefined),
    ABI_FIELD(Proto, lastlinedefined), ABI_FIELD(Proto, k),
    ABI_FIELD(Proto, code), ABI_FIELD(Proto, p),
    ABI_FIELD(Proto, upvalues), ABI_FIELD(Proto, lineinfo),
    ABI_FIELD(Proto, locvars), ABI_FIELD(Proto, source)
  };
  static const AbiField upval[] = {
    ABI_FIELD(UpVal, next), ABI_FIELD(UpVal, tt),
    ABI_FIELD(UpVal, marked),
    ABI_NAMED("v.p", UpVal, v.p),
    ABI_NAMED("u.open.next", UpVal, u.open.next),
    ABI_NAMED("u.open.previous", UpVal, u.open.previous),
    ABI_NAMED("u.value.value_", UpVal, u.value.value_),
    ABI_NAMED("u.value.tt_", UpVal, u.value.tt_)
  };
  static const AbiField lclosure[] = {
    ABI_FIELD(LClosure, next), ABI_FIELD(LClosure, tt),
    ABI_FIELD(LClosure, marked),
    ABI_FIELD(LClosure, nupvalues), ABI_FIELD(LClosure, gclist),
    ABI_FIELD(LClosure, p), ABI_FIELD(LClosure, upvals)
  };
  static const AbiField cclosure[] = {
    ABI_FIELD(CClosure, next), ABI_FIELD(CClosure, tt),
    ABI_FIELD(CClosure, marked),
    ABI_FIELD(CClosure, nupvalues), ABI_FIELD(CClosure, gclist),
    ABI_FIELD(CClosure, f), ABI_FIELD(CClosure, upvalue)
  };
  static const AbiField callinfo[] = {
    ABI_FIELD(CallInfo, func), ABI_FIELD(CallInfo, top),
    ABI_FIELD(CallInfo, previous), ABI_FIELD(CallInfo, next),
    ABI_FIELD(CallInfo, u), ABI_FIELD(CallInfo, u2),
    ABI_FIELD(CallInfo, callstatus)
  };
  static const AbiField luastate[] = {
    ABI_FIELD(lua_State, next), ABI_FIELD(lua_State, tt),
    ABI_FIELD(lua_State, marked),
    ABI_FIELD(lua_State, allowhook), ABI_FIELD(lua_State, status),
    ABI_NAMED("top.p", lua_State, top.p), ABI_FIELD(lua_State, l_G),
    ABI_FIELD(lua_State, ci), ABI_NAMED("stack_last.p", lua_State, stack_last.p),
    ABI_NAMED("stack.p", lua_State, stack.p), ABI_FIELD(lua_State, openupval),
    ABI_NAMED("tbclist.p", lua_State, tbclist.p),
    ABI_FIELD(lua_State, gclist), ABI_FIELD(lua_State, twups),
    ABI_FIELD(lua_State, base_ci), ABI_FIELD(lua_State, nci)
  };
  static const AbiField globalstate[] = {
    ABI_FIELD(global_State, GCtotalbytes), ABI_FIELD(global_State, GCdebt),
    ABI_FIELD(global_State, GCmarked), ABI_FIELD(global_State, strt),
    ABI_FIELD(global_State, l_registry), ABI_FIELD(global_State, nilvalue),
    ABI_FIELD(global_State, seed), ABI_FIELD(global_State, currentwhite),
    ABI_FIELD(global_State, gcstate), ABI_FIELD(global_State, gckind),
    ABI_FIELD(global_State, allgc), ABI_FIELD(global_State, sweepgc),
    ABI_FIELD(global_State, finobj), ABI_FIELD(global_State, gray),
    ABI_FIELD(global_State, grayagain), ABI_FIELD(global_State, weak),
    ABI_FIELD(global_State, ephemeron), ABI_FIELD(global_State, allweak),
    ABI_FIELD(global_State, tobefnz), ABI_FIELD(global_State, fixedgc),
    ABI_FIELD(global_State, survival), ABI_FIELD(global_State, old1),
    ABI_FIELD(global_State, reallyold), ABI_FIELD(global_State, tmname),
    ABI_FIELD(global_State, mt), ABI_FIELD(global_State, strcache),
    ABI_FIELD(global_State, mainth)
  };
  size_t used = 0;
  abi_json[0] = '\0';
  appendf(abi_json, sizeof(abi_json), &used,
          "{\"ptrSize\":%u,\"structs\":{", (unsigned int)sizeof(void *));
#define APPEND_ABI(name, type, fields) \
  append_abi_struct(&used, first, name, sizeof(type), fields, \
                    sizeof(fields) / sizeof((fields)[0])); \
  first = 0
  {
    int first = 1;
    APPEND_ABI("Value", Value, valueFields);
    APPEND_ABI("TValue", TValue, tvalue);
    APPEND_ABI("StackValue", StackValue, stackvalue);
    APPEND_ABI("GCObject", GCObject, gcobject);
    APPEND_ABI("TString", TString, tstring);
    APPEND_ABI("Udata", Udata, udata);
    APPEND_ABI("Table", Table, table);
    APPEND_ABI("Node", Node, node);
    APPEND_ABI("Proto", Proto, proto);
    APPEND_ABI("UpVal", UpVal, upval);
    APPEND_ABI("LClosure", LClosure, lclosure);
    APPEND_ABI("CClosure", CClosure, cclosure);
    APPEND_ABI("CallInfo", CallInfo, callinfo);
    APPEND_ABI("lua_State", lua_State, luastate);
    APPEND_ABI("global_State", global_State, globalstate);
  }
#undef APPEND_ABI
  appendf(abi_json, sizeof(abi_json), &used, "}}");
  return abi_json;
}

#undef ABI_FIELD
#undef ABI_NAMED
