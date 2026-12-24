import type { AbiLayout } from "../worker/protocol";

export function allocationKind(tag: number, size = 0, abi?: AbiLayout) {
  switch (tag & 0x0f) {
    case 4: return ["string", "string"];
    case 5: return ["table", "table"];
    case 6: return ["function", "proto"];
    case 7: return ["userdata", "table"];
    case 8:
      if (abi && size >= (abi.structs.global_State?.size ?? Number.POSITIVE_INFINITY))
        return ["global_State", "stack"];
      return ["thread", "stack"];
    case 9: return ["upvalue", "table"];
    case 10: return ["proto", "proto"];
    default: return [`allocator tag ${tag}`, "auxiliary"];
  }
}
