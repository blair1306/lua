import { describe, expect, it } from "vitest";
import { parseMemoryAddress } from "./HexViewer";

describe("parseMemoryAddress", () => {
  it("accepts in-bounds hexadecimal and decimal addresses", () => {
    expect(parseMemoryAddress("0x2a", 100)).toBe(42);
    expect(parseMemoryAddress("42", 100)).toBe(42);
    expect(parseMemoryAddress(" 0Xff ", 256)).toBe(255);
    expect(parseMemoryAddress("+0x10", 100, 42)).toBe(58);
    expect(parseMemoryAddress("-2", 100, 42)).toBe(40);
  });

  it("rejects malformed, unsafe and out-of-bounds addresses", () => {
    expect(parseMemoryAddress("-1", 100)).toBeNull();
    expect(parseMemoryAddress("0x100", 256)).toBeNull();
    expect(parseMemoryAddress("-43", 100, 42)).toBeNull();
    expect(parseMemoryAddress("12xyz", 100)).toBeNull();
    expect(parseMemoryAddress("9007199254740992", Number.MAX_SAFE_INTEGER)).toBeNull();
  });
});
