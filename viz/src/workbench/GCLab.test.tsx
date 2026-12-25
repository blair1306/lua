import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { GCLab } from "./GCLab";
import type { LuaGcSnapshot, LuaObjectInspection, LuaTrace } from "../worker/protocol";

const snapshot: LuaGcSnapshot = {
  state: 2, stateName: "propagate", kind: 0, kindName: "generational",
  totalBytes: 4096, debt: 32, marked: 8, currentwhite: 1, allgcHead: 0x1000,
  sweepCursor: 0x1010, lists: { allgc: { objects: [], count: 8, truncated: false } },
};
const object: LuaObjectInspection = {
  objectId: "table:1", address: 0x1000, kind: "table", label: "target", references: [],
};
const trace = (name: string, step: number, category = "gc"): LuaTrace => ({
  hook: step, step, category, name, file: "lgc.c", line: 1,
  subject: 0x1000, aux: 0, arg0: 0, arg1: 0,
});

describe("GCLab", () => {
  it("renders supplied snapshot, list page and object evidence", () => {
    const html = renderToStaticMarkup(<GCLab
      snapshot={snapshot}
      listPage={{ name: "allgc", offset: 0, objects: [{ address: 0x1000, type: 5, marked: 1, color: "black", whiteCycle: "current", age: "old" }], shown: 1, hasPrevious: false, hasNext: true }}
      inspection={{ ...object, rootPath: [{ objectId: "root:1", address: 0x2000, kind: "thread", label: "main", relationship: "root" }] }}
    />);
    expect(html).toContain("Collector snapshot");
    expect(html).toContain("4096");
    expect(html).toContain("allgc");
    expect(html).toContain("0x1000");
    expect(html).toContain("Verified reachable");
  });

  it("keeps unavailable, weak removal, global traces, and object reclamation distinct", () => {
    const html = renderToStaticMarkup(<GCLab
      inspection={object}
      traces={[trace("weak-clear-value", 4), trace("sweep-free", 5), trace("unrelated", 6, "vm")]}
    />);
    expect(html).toContain("No reclamation step is recorded for this object");
    expect(html).toContain("weak removal");
    expect(html).toContain("Weak removal does not establish");
    expect(html).toContain("reclamation event");
    expect(html).toContain("No verified root path supplied");
    expect(html).not.toContain("unrelated");
    expect(html).not.toContain("Reclamation recorded for this object");

    const unavailable = renderToStaticMarkup(<GCLab unavailable="worker did not respond" />);
    expect(unavailable).toContain("Unavailable — worker did not respond");
    expect(unavailable).toContain("Object inspection unavailable");
  });

  it("only reports object reclamation when inspection carries a freed step", () => {
    const html = renderToStaticMarkup(<GCLab inspection={{ ...object, gc: { freedStep: 12 } }} />);
    expect(html).toContain("Reclamation recorded for this object at step 12");
  });
});
