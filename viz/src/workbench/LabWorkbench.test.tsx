import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { chooseLuaLabModule, LabWorkbench, LUA_LAB_MODULES } from "./LabWorkbench";

describe("LabWorkbench", () => {
  it("offers all seven typed modules and does not render a lab before selection", () => {
    const renderLab = vi.fn(() => <div>Lab body</div>);
    const html = renderToStaticMarkup(<LabWorkbench renderLab={renderLab} />);

    expect(LUA_LAB_MODULES).toHaveLength(7);
    expect(html).toContain('aria-label="Laboratory module"');
    expect(html).toContain("Select a module to open its workspace.");
    expect(renderLab).not.toHaveBeenCalled();
  });

  it("calls the selection callback only for a known module", () => {
    const onSelect = vi.fn();
    expect(chooseLuaLabModule("closures", onSelect)?.title).toBe("Closures");
    expect(chooseLuaLabModule("unknown", onSelect)).toBeUndefined();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].id).toBe("closures");
  });

  it("displays supplied evidence and limitations without inventing runtime results", () => {
    const html = renderToStaticMarkup(
      <LabWorkbench
        renderLab={() => null}
        evidence={{ status: "unavailable", reason: "runtime capture is not connected" }}
        limitations={["Only Lua 5.4 behavior is modeled."]}
      />,
    );

    expect(html).toContain("unavailable — runtime capture is not connected");
    expect(html).toContain("Only Lua 5.4 behavior is modeled.");
    expect(html).not.toMatch(/observed result/i);
  });
});
