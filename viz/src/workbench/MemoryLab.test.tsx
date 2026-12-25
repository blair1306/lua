import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MemoryLab } from "./MemoryLab";
import type { AbiLayout, LuaBlock } from "../worker/protocol";

const abi: AbiLayout = { ptrSize: 8, structs: { Node: { size: 24, fields: { key: 0, next: 16 }, fieldSizes: { key: 16, next: 8 } } } };
const blocks: LuaBlock[] = [{ address: 0x1234, size: 24, tag: 5, born: 2, freed: 0 }];
const render = (props: Parameters<typeof MemoryLab>[0]) => renderToStaticMarkup(<MemoryLab {...props} />);

describe("MemoryLab", () => {
  it("shows only supplied ABI layout, allocation and byte evidence", () => {
    const html = render({ abi, blocks, address: 0x1234, bytes: [0, 255] });
    expect(html).toContain("Node");
    expect(html).toContain("24 bytes");
    expect(html).toContain("0x00001234");
    expect(html).toContain("Not recorded as freed");
    expect(html).toContain(">FF</code>");
    expect(html).toContain("Pointer size:");
  });

  it("clearly marks missing evidence and does not fabricate bytes or layout", () => {
    const html = render({ blocks: [] });
    expect(html).toContain("ABI layout.");
    expect(html).toContain("Address; allocation cannot be matched.");
    expect(html).toContain("Byte data.");
    expect(html).not.toContain("Node");
    expect(html).not.toContain(">00</code>");
  });

  it("reports when a supplied address has no matching allocation", () => {
    expect(render({ blocks, address: 0x9999 })).toContain("No supplied allocation block matches 0x00009999.");
  });
});
