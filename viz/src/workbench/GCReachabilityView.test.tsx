import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { GCReachabilityView } from "./GCReachabilityView";
import type { LuaObjectInspection, LuaObjectRef, LuaTrace } from "../worker/protocol";

const ref = (objectId: string, relationship: LuaObjectRef["relationship"] = "strong"): LuaObjectRef => ({
  objectId, address: 0x1000 + Number(objectId.replace(/\D/g, "") || 0), kind: "table",
  label: `Table ${objectId}`, relationship, source: "observed field",
});

function inspection(overrides: Partial<LuaObjectInspection> = {}): LuaObjectInspection {
  return {
    objectId: "table:2", address: 0x1002, kind: "table", label: "Target",
    references: [], ...overrides,
  };
}

const trace = (name: string, step: number): LuaTrace => ({
  hook: step, step, category: "gc", name, file: "lgc.c", line: 1,
  subject: 0x1002, aux: 0, arg0: 0, arg1: 0,
});

describe("GCReachabilityView", () => {
  it("renders only supplied verified root path references", () => {
    const html = renderToStaticMarkup(<GCReachabilityView inspection={inspection({
      rootPath: [ref("table:1", "root"), ref("table:2")],
    })} />);
    expect(html).toContain("Verified reachable");
    expect(html).toContain("Verified path");
    expect(html).toContain("table:1");
    expect(html).toContain("table:2");
    expect(html).toContain("Roots &amp; reachability");
    expect(html).toContain("connects a root to this object");
  });

  it("labels a missing path unknown rather than unreachable", () => {
    const html = renderToStaticMarkup(<GCReachabilityView inspection={inspection()} />);
    expect(html).toContain("Reachability is unknown");
    expect(html).toContain("does not prove unreachable");
    expect(html).not.toContain("Verified reachable");
  });

  it("keeps truncation, weak removal, and actual reclamation distinct", () => {
    const html = renderToStaticMarkup(<GCReachabilityView
      inspection={inspection({ truncated: true })}
      traces={[trace("weak-clear-value", 8), trace("sweep-free", 9), trace("sweep-free", 10)]}
      maxRows={2}
    />);
    expect(html).toContain("Observed weak-reference removal");
    expect(html).toContain("Observed reclamation event");
    expect(html).toContain("Weak-reference removal is not proof that the object was freed");
    expect(html).toContain("Recorded collector steps");
    expect(html).toContain("Truncated:");
    expect(html).not.toContain("Reclamation recorded for this object");
    const reclaimed = renderToStaticMarkup(<GCReachabilityView inspection={inspection({ gc: { freedStep: 9 } })} />);
    expect(reclaimed).toContain("Reclamation recorded for this object at step 9");
  });

  it("reports unavailable inspection and truncated evidence without claiming unreachable", () => {
    const unavailable = renderToStaticMarkup(<GCReachabilityView inspection={null} unavailable="worker did not return inspection" />);
    expect(unavailable).toContain("Unavailable — worker did not return inspection");
    expect(unavailable).toContain("reachability is unknown");
    expect(unavailable).not.toContain("unreachable");
    const truncated = renderToStaticMarkup(<GCReachabilityView inspection={inspection({ truncated: true })} />);
    expect(truncated).toContain("Inspection data was truncated");
    expect(truncated).toContain("No collector trace steps supplied");
    expect(truncated).toContain("No reclamation step is recorded for this object");
  });

  it("shows supplied collector events without implying selected-object reclamation", () => {
    const html = renderToStaticMarkup(<GCReachabilityView
      inspection={inspection()}
      traces={[trace("mark-start", 4), trace("weak-clear-value", 5)]}
    />);
    expect(html).toContain("Observed collector step");
    expect(html).toContain("Observed weak-reference removal");
    expect(html).toContain("No reclamation step is recorded for this object");
    expect(html).not.toContain("Reclamation recorded for this object");
  });

  it("does not label unrelated VM traces as collector steps", () => {
    const html = renderToStaticMarkup(<GCReachabilityView
      inspection={inspection()}
      traces={[{ ...trace("load-constant", 3), category: "vm" }]}
    />);
    expect(html).toContain("No collector trace steps supplied");
    expect(html).not.toContain("load-constant");
  });

  it("bounds rendered evidence rows and exposes selectable identities", () => {
    const onSelectObject = vi.fn();
    const html = renderToStaticMarkup(<GCReachabilityView inspection={inspection({
      references: [ref("table:2"), ...Array.from({ length: 29 }, (_, index) => ref(`table:${index + 3}`))],
    })} maxRows={4} onSelectObject={onSelectObject} />);
    expect((html.match(/class="gc-reachability-identity"/g) ?? []).length).toBe(4);
    expect(html).toContain("26 additional supplied evidence rows not shown");
    expect(html).toContain('aria-pressed="true"');
  });
});
