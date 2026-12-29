ROOT := ../..
BUILD := build
OVERLAY := $(BUILD)/src
OUT := ../public/wasm
CORE := lapi lcode lctype ldebug ldo ldump lfunc lgc llex lmem lobject lopcodes lparser lstate lstring ltable ltm lundump lvm lzio
LIBS := lauxlib lbaselib lcorolib lmathlib lstrlib ltablib lutf8lib
SOURCES := $(addprefix $(OVERLAY)/,$(addsuffix .c,$(CORE) $(LIBS))) bridge.c
OBJECTS := $(addprefix $(BUILD)/,$(notdir $(SOURCES:.c=.o)))
EMCC ?= emcc
NATIVE_CC ?= cc
# The VM exposes Lua's core and library functions over the C bridge and never
# touches Emscripten's virtual filesystem. Compiling the runtime without the
# filesystem and with emmalloc's smaller allocator, minifying the generated ES
# module glue, and declaring only the incoming locateFile option keeps the
# deployed wasm loader small while preserving its exported module API, wasm
# behavior, and standard malloc/free semantics.
EMCC_RUNTIME_FLAGS := -s FILESYSTEM=0 -s MALLOC=emmalloc -s INCOMING_MODULE_JS_API='["locateFile"]'
TERSER ?= node ../node_modules/terser/bin/terser

.PHONY: all clean overlay
all: $(OUT)/luaviz.js

overlay:
	node ../scripts/prepare-overlay.mjs

$(BUILD):
	mkdir -p $(BUILD)

$(OUT)/luaviz.js: overlay $(SOURCES) bridge.h | $(BUILD)
	mkdir -p $(OUT)
	$(EMCC) -O3 -std=gnu99 -DLUAVIZ=1 -I$(OVERLAY) -I. \
		$(SOURCES) -lm \
		$(EMCC_RUNTIME_FLAGS) \
		-s MODULARIZE=1 -s EXPORT_ES6=1 -s ENVIRONMENT=web,worker,node \
		-s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=16777216 \
		-s EXPORTED_FUNCTIONS='["_malloc","_free","_viz_init","_viz_load","_viz_step","_viz_micro_replay","_viz_gc_step","_viz_reset","_viz_get_snapshot","_viz_get_thread_snapshot_json","_viz_get_proto","_viz_get_blocks","_viz_get_blocks_all","_viz_get_trace","_viz_get_trace_since","_viz_get_trace_total","_viz_get_runtime_hook_total","_viz_get_console_since","_viz_get_abi_json","_viz_get_gc_json","_viz_inspect_gc_list_json","_viz_inspect_table_json","_viz_inspect_string_json","_viz_symbolic_json","_viz_error_symbolic_json","_viz_index_json","_viz_get_threads_json"]' \
		-s EXPORTED_RUNTIME_METHODS='["UTF8ToString","stringToUTF8","HEAPU8"]' \
		-o $(BUILD)/luaviz.js
	cp $(BUILD)/luaviz.wasm $(OUT)/luaviz.wasm
	$(TERSER) $(BUILD)/luaviz.js --module --ecma 2022 \
		--compress passes=2 --mangle --format comments=false \
		-o $@

clean:
	rm -f $(BUILD)/*.o $(BUILD)/luaviz.js $(BUILD)/luaviz.wasm $(OUT)/luaviz.js $(OUT)/luaviz.wasm

.PHONY: test-native
test-native: | $(BUILD)
	$(NATIVE_CC) -O1 -std=gnu99 -DLUA_DEBUG -I$(ROOT) -I. \
		$(addprefix $(ROOT)/,$(addsuffix .c,$(CORE) $(LIBS))) bridge.c ../tests/native-smoke.c \
		-lm -o $(BUILD)/native-smoke
	$(BUILD)/native-smoke

.PHONY: test-overlay
test-overlay: overlay | $(BUILD)
	$(NATIVE_CC) -O1 -std=gnu99 -DOVERLAY_TEST -I$(OVERLAY) -I. \
		$(addprefix $(OVERLAY)/,$(addsuffix .c,$(CORE) $(LIBS))) bridge.c ../tests/native-smoke.c \
		-lm -o $(BUILD)/overlay-smoke
	$(BUILD)/overlay-smoke
