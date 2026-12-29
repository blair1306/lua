import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { GCInteractiveFlow, summarizeGcColors } from "./GCInteractiveFlow";
import type { LuaGcSnapshot, LuaGcObject, LuaObjectInspection, LuaTrace } from "../worker/protocol";

const object = (
  address: number,
  color: LuaGcObject["color"],
  marked: number,
  age: string,
): LuaGcObject => ({ address, type: 5, marked, color, whiteCycle: "none", age });

const snapshot: LuaGcSnapshot = {
  state: 3, stateName: "atomic", kind: 1, kindName: "incremental",
  totalBytes: 4096, debt: 32, marked: 99, currentwhite: 1, allgcHead: 0x1000,
  sweepCursor: 0x1010,
  lists: {
    allgc: {
      count: 3, truncated: false,
      objects: [object(0x1000, "white", 1, "new"), object(0x1001, "gray", 0, "new"), object(0x1002, "black", 3, "old")],
    },
    finobj: {
      count: 1, truncated: true,
      objects: [object(0x1002, "black", 3, "old"), object(0x1003, "black", 2, "old")],
    },
  },
};

const trace = (name: string, step: number, category = "gc", text?: string): LuaTrace => ({
  hook: step, step, category, name, file: "lgc.c", line: 12,
  subject: 0x1000, aux: 0, arg0: 0, arg1: 0, text,
});

const inspection: LuaObjectInspection = {
  objectId: "table:2", address: 0x1002, kind: "table", label: "Target table",
  rootPath: [{ objectId: "root:1", address: 0x2000, kind: "thread", label: "main", relationship: "root", source: "registry" }],
  references: [{ objectId: "table:1", address: 0x1000, kind: "table", label: "Container", relationship: "strong", source: "field 1" }],
};

describe("GCInteractiveFlow", () => {
  it("highlights the actual snapshot state among the nine collector states", () => {
    const html = renderToStaticMarkup(<GCInteractiveFlow snapshot={snapshot} />);
    expect(html).toContain('data-active-state="atomic"');
    expect(html).toContain('aria-current="step"');
    expect(html.match(/aria-current="step"/g)?.length).toBe(1);
    expect(html).toContain(">atomic<span class=\"gc-flow__state-tag\">active</span></button>");
    expect(html).toContain("Observed collector state: <strong>atomic</strong>");
    expect(html).toContain("state code 3 · incremental");
    for (const state of ["propagate", "enter-atomic", "sweep-allgc", "sweep-finalizable", "sweep-finalizers", "sweep-end", "call-finalizers", "pause"]) {
      expect(html).toContain(`>${state}</button>`);
    }
  });

  it("does not invent an active state for an unlisted state name", () => {
    const html = renderToStaticMarkup(<GCInteractiveFlow snapshot={{ ...snapshot, stateName: "custom-phase" }} />);
    expect(html).toContain("Unlisted state reported: custom-phase");
    expect(html).toContain("Collector state unavailable");
    expect(html).not.toContain('aria-current="step"');
  });

  it("derives tri-color counts, marked objects and ages only from supplied list objects", () => {
    const summary = summarizeGcColors([
      { ...object(0x1000, "black", 1, "old"), lists: ["allgc"] },
      { ...object(0x1001, "black", 0, "new"), lists: ["allgc"] },
    ]);
    expect(summary.black.objects.length).toBe(2);
    expect(summary.black.marked).toBe(1);
    expect(summary.black.ages).toEqual([{ age: "old", count: 1 }, { age: "new", count: 1 }]);
    expect(summary.white.objects.length).toBe(0);

    const html = renderToStaticMarkup(<GCInteractiveFlow snapshot={snapshot} selectedObjectAddress={0x1000} />);
    expect(html).toContain('data-color="white"');
    expect(html).toContain('data-color="gray"');
    expect(html).toContain('data-color="black"');
    expect(html).toContain("<strong class=\"gc-flow__color-count\">1</strong><span class=\"gc-flow__color-meta\">1 marked · age new 1</span>");
    expect(html).toContain("<strong class=\"gc-flow__color-count\">2</strong><span class=\"gc-flow__color-meta\">2 marked · age old 2</span>");
    expect(html).toContain("0x1003");
    expect((html.match(/0x1002/g) ?? []).length).toBe(1);
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("truncated list: finobj");
    expect(html).not.toContain("99 marked");
  });

  it("shows only captured gc and alloc/free events with their step, name and text", () => {
    const html = renderToStaticMarkup(<GCInteractiveFlow traces={[
      trace("load-constant", 3, "vm", "unrelated vm event"),
      trace("propagate", 8, "gc", "marking objects"),
      trace("weak-clear-value", 9, "gc", "removed weak value"),
      trace("free", 10, "alloc", "table freed"),
      trace("allocate", 11, "alloc", "unrelated allocation"),
    ]} />);
    expect(html).toContain("Showing 3 of 3 matching captured events");
    expect(html).toContain("Step 8");
    expect(html).toContain("propagate");
    expect(html).toContain("marking objects");
    expect(html).toContain("weak-clear-value");
    expect(html).toContain("Weak-reference removal is not proof that an object was freed.");
    expect(html).toContain("Step 10");
    expect(html).toContain("table freed");
    expect(html).toContain("Reclamation event");
    expect(html).toContain("Inspected event · Step 8: propagate");
    expect(html).toContain('aria-label="Play events"');
    expect(html).toContain("Previous event");
    expect(html).toContain("Next event");
    expect(html).not.toContain("load-constant");
    expect(html).not.toContain("unrelated vm event");
    expect(html).not.toContain("allocate");
    expect(html).not.toContain("unrelated allocation");
  });

  it("disables automatic playback when reduced motion is requested", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    try {
      const html = renderToStaticMarkup(<GCInteractiveFlow traces={[trace("propagate", 8)]} />);
      expect(html).toContain("Playback disabled by reduced-motion preference");
      expect(html).toContain("automatic playback is disabled");
      expect(html).toContain("Next event");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows supplied root-path and reference evidence without claiming reclamation", () => {
    const onSelectObject = vi.fn();
    const html = renderToStaticMarkup(<GCInteractiveFlow
      inspection={inspection}
      selectedObjectAddress={0x1000}
      onSelectObject={onSelectObject}
    />);
    expect(html).toContain("Selected object: <strong>Target table</strong> · table · table:2 · 0x1002");
    expect(html).toContain("Verified reachable");
    expect(html).toContain("root: main (thread) · root:1 · 0x2000 · registry");
    expect(html).toContain("Observed references");
    expect(html).toContain("strong: Container (table) · table:1 · 0x1000 · field 1");
    expect(html).toContain("No reclamation step is recorded for this object");
    expect(html).not.toContain("Reclamation recorded for this object");
    expect(onSelectObject).not.toHaveBeenCalled();
  });

  it("reports object reclamation only when the inspection records a freed step", () => {
    const html = renderToStaticMarkup(<GCInteractiveFlow
      inspection={{ ...inspection, gc: { freedStep: 10 }, truncated: true }}
    />);
    expect(html).toContain("Reclamation recorded for this object at step 10");
    expect(html).toContain("Inspection data was truncated");
    expect(html).not.toContain("No reclamation step is recorded");
  });

  it("reports missing evidence without inventing values", () => {
    const html = renderToStaticMarkup(<GCInteractiveFlow />);
    expect(html).toContain("Collector state unavailable; no active state is highlighted.");
    expect(html).toContain("No object lists supplied; tri-color counts are unavailable.");
    expect(html).toContain("No captured GC or free events supplied.");
    expect(html).toContain("Object inspection unavailable; root path and references are unknown.");
    expect(html).not.toContain("Observed collector state");
    expect(html).not.toContain("Verified reachable");
    expect(html).not.toContain("Step 0");
    expect(html).not.toContain("0x0");

    const emptyInspection = renderToStaticMarkup(<GCInteractiveFlow inspection={{ ...inspection, rootPath: [], references: [] }} />);
    expect(emptyInspection).toContain("No verified root path supplied. Reachability is unknown; this does not prove unreachable.");
    expect(emptyInspection).toContain("No references supplied for this object.");
    expect(emptyInspection).not.toContain("Verified reachable");
  });
});
