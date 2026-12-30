import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryObjectExplorer } from "./MemoryObjectExplorer";
import type { LuaObjectInspection } from "../worker/protocol";

const blocks = [{ address: 0x1234, size: 32, tag: 5, born: 2, freed: 0 }];
const inspection: LuaObjectInspection = {
  address: 0x1234, objectId: "table-1", kind: "table", label: "table",
  references: [{ address: 0x5678, objectId: "table-2", kind: "table", label: "child", relationship: "strong" }],
};
describe("MemoryObjectExplorer", () => {
  it("only lists supplied allocations and references for a matching inspection", () => {
    const html = renderToStaticMarkup(<MemoryObjectExplorer blocks={blocks}
      inspection={inspection} selectedAddress={0x1234} onSelectAddress={() => {}} />);
    expect(html).toContain("0x00001234");
    expect(html).toContain("32 bytes · tag 5 · born step 2");
    expect(html).toContain("strong");
    expect(html).toContain("0x00005678");
    expect(html).toContain('aria-label="Captured object graph"');
    expect(html).toContain('aria-label="Outgoing reference"');
  });
  it("does not claim references for an unmatched address", () => {
    const html = renderToStaticMarkup(<MemoryObjectExplorer blocks={blocks}
      inspection={inspection} selectedAddress={0x5678} onSelectAddress={() => {}} />);
    expect(html).toContain("Object inspection unavailable for this address");
    expect(html).not.toContain("strong</strong>");
  });
  it("distinguishes supplied incoming edges and warns when inspection was truncated", () => {
    const html = renderToStaticMarkup(<MemoryObjectExplorer blocks={blocks}
      inspection={{
        ...inspection, references: [], truncated: true,
        incoming: [{ address: 0x9876, objectId: "root", kind: "table",
          label: "owner", relationship: "strong" }],
      }} selectedAddress={0x1234} onSelectAddress={() => {}} />);
    expect(html).toContain('aria-label="Incoming reference"');
    expect(html).toContain("0x00009876");
    expect(html).toContain("other references may exist");
    expect(html).not.toContain('aria-label="Outgoing reference"');
  });
});
