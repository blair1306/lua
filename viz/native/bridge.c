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
#define VIZ_JSON_SIZE 131072
#define VIZ_TRACE_JSON_SIZE 4194304
#define VIZ_GC_JSON_SIZE 32768
#define VIZ_GC_LIST_LIMIT 32
#define VIZ_MICRO_CONTINUE -100
#define VIZ_MICRO_HIT -101
#define VIZ_INSPECT_JSON_SIZE 131072
#define VIZ_CONSOLE_JSON_SIZE 131072
#define VIZ_CONSOLE_LINES 128
#define VIZ_CONSOLE_TEXT 400
#define VIZ_INSPECT_LIMIT 64
#define VIZ_SYMBOLIC_LIMIT 256
#define VIZ_DIFF_CACHE_SIZE 128
#define VIZ_DIFF_WINDOW 64
#define VIZ_DIFF_BYTES 16
#define VIZ_DIFFS_PER_TRACE 16

typedef struct VizBlock {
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
static VizTrace traces[VIZ_MAX_TRACES];
static size_t trace_count;
static VizObjectDiffCache object_diff_cache[VIZ_MAX_BLOCKS];
static VizStackDiffCache stack_diff_cache;
static int compiling;
static int micro_active;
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
  for (i = 0; i < VIZ_MAX_BLOCKS; i++) {
    free(object_diff_cache[i].bytes);
    memset(&object_diff_cache[i], 0, sizeof(object_diff_cache[i]));
  }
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
  block_count = 0;
  trace_count = 0;
  reset_console();
  reset_object_diff_cache();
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
  compiling = 1;
  status = luaL_loadbufferx(runL, source, length, "=editor", "t");
  compiling = 0;
  if (status != LUA_OK) {
    runstatus = status;
    return status;
  }
  lua_sethook(runL, count_hook, LUA_MASKCOUNT, 1);
  runstatus = LUA_YIELD;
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
            "%s{\"address\":%u,\"size\":%u,\"tag\":%u,\"born\":%u,\"freed\":%u}",
            first ? "" : ",", b->address, b->size, b->tag, b->born,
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
            "%s{\"address\":%u,\"size\":%u,\"tag\":%u,\"born\":%u,\"freed\":%u}",
            first ? "" : ",", b->address, b->size, b->tag, b->born,
            b->freed);
    first = 0;
  }
  appendf(blocks_json, sizeof(blocks_json), &used, "]");
  return blocks_json;
}

static void append_trace_json_entry(const VizTrace *trace, int first,
                                    size_t *used) {
  appendf(trace_json, sizeof(trace_json), used,
          "%s{\"hook\":%u,\"step\":%u,\"category\":", first ? "" : ",",
          trace->hook, trace->step);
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
              "\"proto\":%u,\"pc\":%d}",
              index == chain_count - 1 ? "" : ",",
              ptr32(ci), (int)func_slot, (int)(func_slot + 1), (int)top_slot,
              (unsigned int)ci->callstatus,
              isLua(ci) ? "true" : "false",
              ci == L->ci ? "true" : "false",
              frame_proto != NULL ? ptr32(frame_proto) : 0U, frame_pc);
    }
  }
  appendf(buffer, capacity, &used, "]}");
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
