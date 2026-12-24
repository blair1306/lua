#ifndef LUAVIZ_BRIDGE_H
#define LUAVIZ_BRIDGE_H

#include <stddef.h>
#include <stdint.h>

int viz_init(void);
int viz_load(const char *source, size_t length);
int viz_step(void);
int viz_micro_replay(unsigned int target, unsigned int instruction_budget,
                     int restart);
int viz_gc_step(void);
void viz_reset(void);
const char *viz_get_snapshot(void);
const char *viz_get_thread_snapshot_json(uint32_t address);
const char *viz_get_proto(void);
const char *viz_get_blocks(void);
const char *viz_get_blocks_all(void);
const char *viz_get_trace(void);
const char *viz_get_trace_since(uint32_t from_hook);
uint32_t viz_get_trace_total(void);
uint32_t viz_get_runtime_hook_total(void);
const char *viz_get_console_since(uint32_t from_seq);
const char *viz_get_abi_json(void);
const char *viz_get_gc_json(void);
const char *viz_inspect_gc_list_json(unsigned int list_id, unsigned int offset,
                                     unsigned int page_size);
const char *viz_inspect_table_json(uint32_t address, unsigned int array_offset,
                                   unsigned int node_offset,
                                   unsigned int page_size);
const char *viz_inspect_string_json(uint32_t address, unsigned int chain_offset,
                                    unsigned int page_size);
const char *viz_symbolic_json(uint32_t proto_address, int last_pc, int reg);
const char *viz_error_symbolic_json(void);
const char *viz_index_json(int idx);
const char *viz_get_threads_json(void);

#endif
