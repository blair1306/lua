export function breakpointKey(proto: number, pc: number): string {
  return `${proto}:${pc}`;
}

export function matchesBreakpoint(breakpoints: readonly string[], proto: number, pc: number): boolean {
  return breakpoints.includes(breakpointKey(proto, pc));
}
