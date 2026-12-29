import type { LuaProto } from "../worker/protocol";

export function liveLocalName(proto: LuaProto, pc: number, register: number): string | undefined {
  if (register < 0) return undefined;
  return proto.locals
    .filter((local) => local.startPc <= pc && pc < local.endPc)[register]
    ?.name;
}
