import type { LuaTrace } from "../worker/protocol";

export function mergeTraceWindow(
  current: LuaTrace[],
  incoming: LuaTrace[],
  earliest: number,
  reset = false,
): LuaTrace[] {
  if (reset) return incoming.slice(-4096);
  const retained = current.filter((trace) => trace.hook >= earliest);
  return (incoming.length ? [...retained, ...incoming] : retained).slice(-4096);
}

export function latestTraceHook(total: number): number {
  return Math.max(0, total - 1);
}

export function retainedTraceHook(hook: number, traces: readonly LuaTrace[]): number {
  if (!traces.length) return 0;
  const earliest = traces[0].hook;
  const latest = traces.at(-1)!.hook;
  return Math.max(earliest, Math.min(hook, latest));
}
