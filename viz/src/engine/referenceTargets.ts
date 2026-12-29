import { formatAddress } from "./machineModel";

export type AddressSegment =
  | { kind: "text"; text: string }
  | { kind: "address"; text: string; address: number };

const LUA_ADDRESS = /@0x[0-9a-f]+/gi;

export function parseLuaAddress(text?: string | null): number | undefined {
  if (!text) return undefined;
  const match = text.match(/@0x([0-9a-f]+)/i);
  if (!match) return undefined;
  const parsed = Number.parseInt(match[1], 16);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function addressButtonTitle(address: number, subject?: string): string {
  const formatted = formatAddress(address);
  return subject ? `Inspect ${subject} at ${formatted}` : `Inspect Lua address ${formatted}`;
}

export function splitAddressText(text: string): AddressSegment[] {
  const segments: AddressSegment[] = [];
  if (!text) return segments;
  let cursor = 0;
  LUA_ADDRESS.lastIndex = 0;
  for (let match = LUA_ADDRESS.exec(text); match; match = LUA_ADDRESS.exec(text)) {
    if (match.index > cursor) {
      segments.push({ kind: "text", text: text.slice(cursor, match.index) });
    }
    const address = Number.parseInt(match[0].slice(3), 16);
    if (Number.isFinite(address)) {
      segments.push({ kind: "address", text: match[0], address });
    } else {
      segments.push({ kind: "text", text: match[0] });
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) segments.push({ kind: "text", text: text.slice(cursor) });
  return segments;
}
