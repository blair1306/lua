export type SharedWorkbenchState = {
  code: string;
  chapter: number;
  step: number;
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64ToBytes(value: string): Uint8Array {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export const MAX_SHARE_CODE_BYTES = 200_000;

export async function encodeWorkbenchHash(state: SharedWorkbenchState): Promise<string> {
  const source = new TextEncoder().encode(state.code);
  if (source.byteLength > MAX_SHARE_CODE_BYTES)
    throw new Error(`Shared code is too large (${source.byteLength} bytes; limit ${MAX_SHARE_CODE_BYTES})`);
  if (!Number.isInteger(state.chapter) || state.chapter < -1 || state.chapter > 13)
    throw new Error("Shared link chapter must be -1 or 0..13");
  if (!Number.isSafeInteger(state.step) || state.step < 0)
    throw new Error("Shared link step must be a non-negative safe integer");
  let mode = "b";
  let payload = source;
  if (typeof CompressionStream !== "undefined") {
    try {
      const compressed = new Blob([source]).stream().pipeThrough(new CompressionStream("gzip"));
      payload = new Uint8Array(await new Response(compressed).arrayBuffer());
      mode = "g";
    } catch {
      // Base64 remains a valid portable fallback in older or restricted browsers.
    }
  }
  const params = new URLSearchParams({
    lua: `${mode}${bytesToBase64(payload)}`,
    ch: String(state.chapter),
    step: String(Math.max(0, Math.trunc(state.step))),
  });
  return `#${params.toString()}`;
}

export async function decodeWorkbenchHash(hash: string): Promise<SharedWorkbenchState | undefined> {
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const encoded = params.get("lua");
  if (!encoded || encoded.length < 2) return undefined;
  if (encoded.length > MAX_SHARE_CODE_BYTES * 2 + 4096)
    throw new Error("Shared link payload exceeds the supported size");
  const mode = encoded[0];
  if (!/^[A-Za-z0-9_-]+$/.test(encoded.slice(1)))
    throw new Error("Shared link contains invalid base64url data");
  let bytes = base64ToBytes(encoded.slice(1));
  if (mode === "g") {
    if (typeof DecompressionStream === "undefined")
      throw new Error("This browser cannot open a gzip-compressed Lua share link");
    const compressedBytes = new Uint8Array(bytes.byteLength);
    compressedBytes.set(bytes);
    const stream = new Blob([compressedBytes.buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  } else if (mode !== "b") {
    throw new Error("Unknown Lua share-link encoding");
  }
  const chapter = Number(params.get("ch") ?? -1);
  const step = Number(params.get("step") ?? 0);
  if (!Number.isInteger(chapter) || chapter < -1 || chapter > 13)
    throw new Error("Shared link chapter must be -1 or 0..13");
  if (!Number.isSafeInteger(step) || step < 0 || step > 1_000_000_000)
    throw new Error("Shared link step must be a non-negative safe integer");
  return {
    code: new TextDecoder().decode(bytes),
    chapter,
    step,
  };
}
