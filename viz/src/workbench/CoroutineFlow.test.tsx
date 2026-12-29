import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { LuaChange, LuaSnapshot, LuaThreadInfo, LuaTransition } from "../worker/protocol";
import { CoroutineFlow, coroutineFlowDelayMs, coroutineFlowRegisterAccess } from "./CoroutineFlow";

const mainThread: LuaThreadInfo = {
  address: 0x1000, isMain: true, isActive: false, status: 1,
  statusName: "suspended", stackSlots: 3, stackCapacity: 8, frameCount: 1,
};
const workerThread: LuaThreadInfo = {
  address: 0x2000, isMain: false, isActive: true, status: 0,
  statusName: "running", stackSlots: 4, stackCapacity: 16, frameCount: 2,
};

const snapshot: LuaSnapshot = {
  step: 7, status: 1, result: { count: 0, startSlot: 0 },
  event: { valid: true, proto: 0x3001, pc: 2, word: 0, line: 4 }, frames: 2,
  callInfos: [
    { address: 0x4000, activation: "main chunk", funcSlot: 0, baseSlot: 0, topSlot: 3, callstatus: 0, isLua: true, current: false, proto: 0x3000, pc: 5 },
    { address: 0x4001, activation: "worker", funcSlot: 3, baseSlot: 4, topSlot: 7, callstatus: 0, isLua: true, current: true, proto: 0x3001, pc: 2 },
  ],
  stack: [
    { slot: 0, address: 0x5000, tag: "function", value: "main" },
    { slot: 1, address: 0x5001, tag: "integer", value: 1 },
    { slot: 2, address: 0x5002, tag: "string", value: "outer" },
    { slot: 3, address: 0x5003, tag: "function", value: "worker" },
    { slot: 4, address: 0x5004, tag: "integer", value: 10 },
    { slot: 5, address: 0x5005, tag: "integer", value: 20 },
    { slot: 6, address: 0x5006, tag: "boolean", value: true },
  ],
  openUpvalues: [], tbc: [],
};

function change(overrides: Partial<LuaChange> = {}): LuaChange {
  return {
    id: "c1", kind: "register", label: "R0 changed", subject: "R0",
    thread: workerThread.address, frameAddress: 0x4001, activation: "worker", register: 0,
    before: { tag: "integer", value: 10 }, after: { tag: "integer", value: 11 },
    ...overrides,
  };
}

function transition(changes: LuaChange[] = [], overrides: Partial<LuaTransition> = {}): LuaTransition {
  return {
    id: "t1", step: 7, fromStep: 6, toStep: 7, kind: "instruction", status: 1,
    thread: workerThread.address, frameAddress: 0x4001, activation: "worker",
    proto: 0x3001, pc: 2, word: 0, opcode: "ADDI", line: 4, operation: "completed",
    operands: [], branches: [], changes, eventHooks: [], description: "Captured instruction completed",
    ...overrides,
  };
}

describe("CoroutineFlow", () => {
  it("renders captured thread lanes and marks the active thread", () => {
    const html = renderToStaticMarkup(<CoroutineFlow threads={[mainThread, workerThread]} snapshot={snapshot} />);
    expect(html).toContain("Main thread 0x1000");
    expect(html).toContain("Coroutine 0x2000");
    expect(html).toContain("suspended (1)");
    expect(html).toContain("running (0)");
    expect(html).toContain("3 / 8 stack slots");
    expect(html).toContain("4 / 16 stack slots");
    expect(html).toContain("2 frames");
    expect(html).toContain('>Active</span>');
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('aria-label="Play focus playback"');
    expect(html).not.toContain("Yield observed");
    expect(html).not.toContain("Resume observed");
  });

  it("shows call frames and registers from the supplied snapshot", () => {
    const html = renderToStaticMarkup(<CoroutineFlow threads={[mainThread, workerThread]} snapshot={snapshot} />);
    expect(html).toContain("Lua frame 0x4001");
    expect(html).toContain("Activation worker");
    expect(html).toContain("slots 4–7");
    expect(html).toContain("Lua frame 0x4000");
    expect(html).toContain("Activation main chunk");
    expect(html).toContain('aria-label="Register R0, slot 4, integer 10"');
    expect(html).toContain('aria-label="Register R1, slot 5, integer 20"');
    expect(html).toContain('aria-label="Register R2, slot 6, boolean true"');
    expect(html).toContain("integer: 10");
    expect(html).toContain("integer: 20");
    expect(html).toContain("boolean: true");
  });

  it("highlights reads and writes only from matching transition changes", () => {
    const html = renderToStaticMarkup(
      <CoroutineFlow threads={[mainThread, workerThread]} snapshot={snapshot} transition={transition([change()])} />,
    );
    expect(html).toMatch(/data-access="read-write"[^>]*aria-label="Register R0/);
    expect(html).not.toMatch(/data-access="(read|write|read-write)"[^>]*aria-label="Register R1/);
    expect(html).toContain("Read (before)");
    expect(html).toContain("Write (after)");
    expect(html).toContain("before: integer: 10 → after: integer: 11");
  });

  it("distinguishes read-only and write-only evidence", () => {
    const readOnly = renderToStaticMarkup(
      <CoroutineFlow threads={[mainThread, workerThread]} snapshot={snapshot}
        transition={transition([change({ id: "read", after: undefined })])} />,
    );
    expect(readOnly).toMatch(/data-access="read"[^>]*aria-label="Register R0/);
    expect(readOnly).toContain("before: integer: 10 → after: not captured");

    const writeOnly = renderToStaticMarkup(
      <CoroutineFlow threads={[mainThread, workerThread]} snapshot={snapshot}
        transition={transition([change({ id: "write", before: undefined })])} />,
    );
    expect(writeOnly).toMatch(/data-access="write"[^>]*aria-label="Register R0/);
    expect(writeOnly).toContain("before: not captured → after: integer: 11");
  });

  it("ignores changes whose thread, frame, register, or kind does not match", () => {
    const mismatched = [
      change({ id: "other-thread", thread: mainThread.address }),
      change({ id: "other-frame", frameAddress: 0x9999 }),
      change({ id: "other-register", register: 7 }),
      change({ id: "other-kind", kind: "upvalue", subject: "u1" }),
      change({ id: "missing-scope", thread: undefined, frameAddress: undefined }),
    ];
    const html = renderToStaticMarkup(
      <CoroutineFlow threads={[mainThread, workerThread]} snapshot={snapshot} transition={transition(mismatched)} />,
    );
    expect(html).not.toContain('data-access="read"');
    expect(html).not.toContain('data-access="write"');
    expect(html).not.toContain('data-access="read-write"');
    expect(html).toContain("No register reads or writes captured in this transition.");
    expect(html).not.toContain("before: integer: 10 → after: integer: 11");
  });

  it("does not apply transition highlights to another thread", () => {
    const html = renderToStaticMarkup(
      <CoroutineFlow threads={[mainThread, workerThread]} snapshot={snapshot}
        selectedThreadAddress={mainThread.address} transition={transition([change()])} />,
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Transition evidence unavailable for this thread.");
    expect(html).not.toContain('data-access="read-write"');
  });

  it("matches change scope strictly in the evidence helper", () => {
    const changes = [change()];
    expect(coroutineFlowRegisterAccess(changes, workerThread.address, 0x4001, 0))
      .toMatchObject({ read: true, write: true });
    expect(coroutineFlowRegisterAccess(changes, mainThread.address, 0x4001, 0).changes).toEqual([]);
    expect(coroutineFlowRegisterAccess(changes, workerThread.address, 0x4000, 0).changes).toEqual([]);
    expect(coroutineFlowRegisterAccess(changes, workerThread.address, 0x4001, 1).changes).toEqual([]);
    expect(coroutineFlowRegisterAccess(undefined, workerThread.address, 0x4001, 0).changes).toEqual([]);
  });

  it("never invokes selection callbacks during render", () => {
    const onSelectThread = vi.fn();
    const onSelectRegister = vi.fn();
    renderToStaticMarkup(
      <CoroutineFlow threads={[mainThread, workerThread]} snapshot={snapshot}
        transition={transition([change()])}
        onSelectThread={onSelectThread} onSelectRegister={onSelectRegister} />,
    );
    expect(onSelectThread).not.toHaveBeenCalled();
    expect(onSelectRegister).not.toHaveBeenCalled();
  });

  it("labels missing threads, frames, registers, and transition evidence as unavailable", () => {
    const empty = renderToStaticMarkup(<CoroutineFlow />);
    expect(empty).toContain("Thread inventory unavailable.");
    expect(empty).toContain("Focus unavailable: no captured thread or frame data.");
    expect(empty).toContain("Playback unavailable: insufficient captured focus targets");

    const noActive = renderToStaticMarkup(<CoroutineFlow threads={[mainThread]} snapshot={snapshot} />);
    expect(noActive).toContain("Active thread unavailable");

    const missingSelected = renderToStaticMarkup(
      <CoroutineFlow threads={[mainThread, workerThread]} selectedThreadAddress={0x9999} snapshot={snapshot} />,
    );
    expect(missingSelected).toContain("Selected thread 0x9999 unavailable in captured thread inventory.");

    const noSnapshot = renderToStaticMarkup(<CoroutineFlow threads={[mainThread, workerThread]} />);
    expect(noSnapshot).toContain("Frame and stack snapshot unavailable.");
    expect(noSnapshot).toContain("Stack registers unavailable.");
    expect(noSnapshot).toContain("Transition evidence unavailable.");

    const emptySnapshot = renderToStaticMarkup(
      <CoroutineFlow threads={[mainThread, workerThread]}
        snapshot={{ ...snapshot, callInfos: [], stack: [], stackTruncated: true }} />,
    );
    expect(emptySnapshot).toContain("Call frames unavailable in this snapshot.");
    expect(emptySnapshot).toContain("Stack registers unavailable.");

    const truncatedStack = renderToStaticMarkup(
      <CoroutineFlow threads={[mainThread, workerThread]}
        snapshot={{ ...snapshot, stack: [], stackTruncated: true }} />,
    );
    expect(truncatedStack).toContain("Stack registers unavailable for this frame (snapshot truncated).");
  });

  it("disables automatic playback when reduced motion is requested", () => {
    expect(coroutineFlowDelayMs(true)).toBeUndefined();
    expect(coroutineFlowDelayMs(false)).toBe(900);
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    try {
      const html = renderToStaticMarkup(
        <CoroutineFlow threads={[mainThread, workerThread]} snapshot={snapshot} transition={transition([change()])} />,
      );
      expect(html).toContain("Playback disabled by reduced-motion preference");
      expect(html).toContain("Play unavailable");
      expect(html).toContain("Automatic playback is disabled");
      expect(html).toContain('aria-label="Previous captured focus target"');
      expect(html).toContain('aria-label="Next captured focus target"');
      expect(html).not.toContain("is-animating");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
