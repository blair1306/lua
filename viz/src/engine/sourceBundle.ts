/**
 * Decode the compact exact-source bundle written by bundle-c-sources.mjs.
 * Layout: 32-byte token bitset, two bytes per rule in ascending token order,
 * then the byte-pair-encoded container. Expanded bytes are:
 *   file names separated by newline, NUL, file contents separated by NUL.
 */
export function decodeSourceBundle(encoded: Uint8Array): Record<string, string> {
  if (encoded.length < 32) throw new Error("Source bundle is truncated.");
  const tokens: number[] = [];
  for (let byte = 0; byte < 256; byte++) {
    if (encoded[byte >> 3] & (1 << (byte & 7))) tokens.push(byte);
  }
  const payloadStart = 32 + tokens.length * 2;
  if (encoded.length < payloadStart) throw new Error("Source bundle rules are truncated.");
  const expansions: Array<Uint8Array | undefined> = new Array(256);
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const first = encoded[32 + index * 2];
    const second = encoded[32 + index * 2 + 1];
    const left = expansions[first] ?? Uint8Array.of(first);
    const right = expansions[second] ?? Uint8Array.of(second);
    const expanded = new Uint8Array(left.length + right.length);
    expanded.set(left, 0);
    expanded.set(right, left.length);
    expansions[token] = expanded;
  }
  const payload = encoded.subarray(payloadStart);
  let length = 0;
  for (const byte of payload) length += expansions[byte]?.length ?? 1;
  const decoded = new Uint8Array(length);
  let offset = 0;
  for (const byte of payload) {
    const expansion = expansions[byte];
    if (expansion) {
      decoded.set(expansion, offset);
      offset += expansion.length;
    } else {
      decoded[offset++] = byte;
    }
  }
  const text = new TextDecoder().decode(decoded);
  const separator = text.indexOf("\0");
  if (separator < 0) throw new Error("Source bundle header is missing.");
  const names = text.slice(0, separator).split("\n");
  const bodies = text.slice(separator + 1).split("\0");
  if (names.length !== bodies.length) throw new Error("Source bundle file count does not match its header.");
  const sources: Record<string, string> = {};
  names.forEach((name, index) => { sources[name] = bodies[index]; });
  return sources;
}
