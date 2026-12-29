import { useEffect, useId, useMemo, useState } from "react";
import type { LuaChange, LuaSnapshot, LuaThreadInfo, LuaTransition } from "../worker/protocol";
import "./coroutine-flow.css";

export type CoroutineFlowProps = {
  threads?: readonly LuaThreadInfo[];
  snapshot?: LuaSnapshot | null;
  transition?: LuaTransition | null;
  selectedThreadAddress?: number;
  onSelectThread?: (address: number) => void;
  onSelectRegister?: (register: number) => void;
  className?: string;
};

export type CoroutineFlowRegisterAccess = {
  read: boolean;
  write: boolean;
  changes: readonly LuaChange[];
};

export type CoroutineFlowFocus = {
  kind: "thread" | "frame";
  address: number;
  label: string;
};

const hex = (value: number) => `0x${value.toString(16).toUpperCase()}`;
const displayValue = (value: string | number | boolean) => typeof value === "string" ? value : String(value);
const observedValue = (value: { tag: string; value: string | number | boolean } | undefined) =>
  value ? `${value.tag}: ${displayValue(value.value)}` : "not captured";
const threadLabel = (thread: LuaThreadInfo) =>
  thread.isMain ? `Main thread ${hex(thread.address)}` : `Coroutine ${hex(thread.address)}`;

/** Fixed interval for stepping through captured lanes and frames; disabled for reduced motion. */
export function coroutineFlowDelayMs(reducedMotion: boolean): number | undefined {
  return reducedMotion ? undefined : 900;
}

/**
 * Register read/write evidence is taken only from captured register changes
 * whose thread, frame address, and register index all match the inspected item.
 * A recorded `before` value is a read observation; `after` is a write observation.
 */
export function coroutineFlowRegisterAccess(
  changes: readonly LuaChange[] | undefined,
  threadAddress: number | undefined,
  frameAddress: number | undefined,
  register: number | undefined,
): CoroutineFlowRegisterAccess {
  if (threadAddress === undefined || frameAddress === undefined || register === undefined || !changes?.length) {
    return { read: false, write: false, changes: [] };
  }
  const matched = changes.filter((change) =>
    change.kind === "register"
    && change.thread === threadAddress
    && change.frameAddress === frameAddress
    && change.register === register
  );
  return {
    read: matched.some((change) => change.before !== undefined),
    write: matched.some((change) => change.after !== undefined),
    changes: matched,
  };
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/** Visual traversal of captured thread lanes and call frames; no yields or resumes are inferred. */
export function CoroutineFlow({
  threads,
  snapshot,
  transition,
  selectedThreadAddress,
  onSelectThread,
  onSelectRegister,
  className,
}: CoroutineFlowProps) {
  const headingId = useId();
  const threadList = threads ?? [];
  const [fallbackThreadAddress, setFallbackThreadAddress] = useState<number | null>(null);
  const [localFrameAddress, setLocalFrameAddress] = useState<number | null>(null);
  const [localRegister, setLocalRegister] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.("change", update);
    query.addListener?.(update);
    return () => {
      query.removeEventListener?.("change", update);
      query.removeListener?.(update);
    };
  }, []);

  const effectiveThreadAddress = selectedThreadAddress ?? fallbackThreadAddress ?? undefined;
  const explicitThreadMissing = selectedThreadAddress !== undefined
    && !threadList.some((thread) => thread.address === selectedThreadAddress);
  const selectedThread = effectiveThreadAddress !== undefined
    ? threadList.find((thread) => thread.address === effectiveThreadAddress) ?? null
    : threadList.find((thread) => thread.isActive) ?? null;

  const frames = useMemo(() => [...(snapshot?.callInfos ?? [])].reverse(), [snapshot?.callInfos]);
  const selectedFrame = frames.find((frame) => frame.address === localFrameAddress)
    ?? frames.find((frame) => frame.current)
    ?? frames[0]
    ?? null;
  const frameSelectionStale = localFrameAddress !== null
    && selectedFrame !== null
    && selectedFrame.address !== localFrameAddress;

  const registers = useMemo(() => {
    if (!snapshot || !selectedFrame) return [];
    return snapshot.stack.filter((slot) => slot.slot >= selectedFrame.baseSlot && slot.slot < selectedFrame.topSlot);
  }, [snapshot, selectedFrame]);

  const focusSteps: readonly CoroutineFlowFocus[] = useMemo(() => [
    ...threadList.map((thread) => ({ kind: "thread" as const, address: thread.address, label: threadLabel(thread) })),
    ...(selectedThread && snapshot ? frames.map((frame) => ({
      kind: "frame" as const,
      address: frame.address,
      label: `Frame ${hex(frame.address)}`,
    })) : []),
  ], [threadList, selectedThread, snapshot, frames]);
  const focused = focusSteps[Math.min(focusIndex, Math.max(0, focusSteps.length - 1))];

  useEffect(() => {
    setPlaying(false);
    setFocusIndex(0);
  }, [transition?.id, selectedThread?.address]);

  useEffect(() => {
    setFocusIndex((current) => focusSteps.length ? Math.min(current, focusSteps.length - 1) : 0);
  }, [focusSteps.length]);

  useEffect(() => {
    if (!playing) return;
    if (reducedMotion || focusSteps.length < 2 || coroutineFlowDelayMs(reducedMotion) === undefined) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setFocusIndex((current) => (current + 1) % focusSteps.length);
    }, coroutineFlowDelayMs(false));
    return () => window.clearTimeout(timer);
  }, [playing, reducedMotion, focusIndex, focusSteps.length]);

  function togglePlayback() {
    if (reducedMotion || focusSteps.length < 2) return;
    setPlaying((current) => !current);
  }

  function moveFocus(direction: -1 | 1) {
    setPlaying(false);
    if (!focusSteps.length) return;
    setFocusIndex((current) => (current + direction + focusSteps.length) % focusSteps.length);
  }

  const transitionForThread = Boolean(selectedThread && transition
    && (transition.thread === null || transition.thread === selectedThread.address));
  const capturedRegisterIndexes = new Set(registers.map((slot) => slot.slot - (selectedFrame?.baseSlot ?? 0)));
  const frameChanges = transition && selectedThread && selectedFrame && transitionForThread
    ? transition.changes.filter((change) =>
      change.kind === "register"
      && change.thread === selectedThread.address
      && change.frameAddress === selectedFrame.address
      && change.register !== undefined
      && capturedRegisterIndexes.has(change.register))
    : [];
  const hasRegisterHighlights = Boolean(selectedThread && selectedFrame && transitionForThread && frameChanges.length);

  return <section
    className={`coroutine-flow${playing && !reducedMotion ? " is-animating" : ""}${className ? ` ${className}` : ""}`}
    aria-labelledby={headingId}
  >
    <header className="coroutine-flow__header">
      <div>
        <p className="coroutine-flow__eyebrow">Observed runtime state</p>
        <h2 id={headingId}>Call stack &amp; coroutine flow</h2>
        <p className="coroutine-flow__note">Read-only captured evidence · playback does not run, yield, or resume coroutines.</p>
      </div>
      <div className="coroutine-flow__controls" role="group" aria-label="Focus playback controls">
        <button
          type="button"
          className="coroutine-flow__control"
          onClick={togglePlayback}
          disabled={reducedMotion || focusSteps.length < 2}
          aria-pressed={playing}
          aria-label={reducedMotion
            ? "Playback disabled by reduced-motion preference"
            : focusSteps.length < 2
              ? "Playback unavailable: insufficient captured focus targets"
              : playing ? "Pause focus playback" : "Play focus playback"}
        >{reducedMotion ? "Play unavailable" : playing ? "Pause" : "Play"}</button>
        <button type="button" className="coroutine-flow__control" onClick={() => moveFocus(-1)}
          disabled={focusSteps.length < 2} aria-label="Previous captured focus target">Previous</button>
        <button type="button" className="coroutine-flow__control" onClick={() => moveFocus(1)}
          disabled={focusSteps.length < 2} aria-label="Next captured focus target">Next</button>
      </div>
    </header>

    {reducedMotion && <p className="coroutine-flow__status" role="status">Reduced motion is enabled. Automatic playback is disabled; use manual focus navigation.</p>}
    <p className="coroutine-flow__status" aria-live="polite">
      {focused ? `Focus: ${focused.label}` : "Focus unavailable: no captured thread or frame data."}
    </p>

    {!threadList.length && <p className="coroutine-flow__unavailable" role="status">Thread inventory unavailable.</p>}

    <div className="coroutine-flow__layout">
      <section className="coroutine-flow__pane" aria-labelledby={`${headingId}-lanes`}>
        <h3 id={`${headingId}-lanes`}>Thread lanes <span>{threadList.length} captured</span></h3>
        {threadList.length ? <ul className="coroutine-flow__lanes" aria-label="Observed thread lanes">
          {threadList.map((thread, index) => <li key={thread.address}>
            <button
              type="button"
              className="coroutine-flow__lane"
              aria-pressed={selectedThread?.address === thread.address}
              aria-current={thread.isActive ? "true" : undefined}
              data-focused={focused?.kind === "thread" && focused.address === thread.address ? "true" : undefined}
              onClick={() => {
                onSelectThread?.(thread.address);
                if (selectedThreadAddress === undefined) setFallbackThreadAddress(thread.address);
                setFocusIndex(index);
                setPlaying(false);
              }}
            >
              <span className="coroutine-flow__lane-title">
                <strong>{thread.isMain ? "Main thread" : "Coroutine"} {hex(thread.address)}</strong>
                {thread.isActive && <span className="coroutine-flow__badge coroutine-flow__badge--active">Active</span>}
              </span>
              <span className="coroutine-flow__lane-meta">
                <span className="coroutine-flow__status-pill">{thread.statusName} ({thread.status})</span>
                <span>{thread.stackSlots} / {thread.stackCapacity} stack slots</span>
                <span>{thread.frameCount} frame{thread.frameCount === 1 ? "" : "s"}</span>
              </span>
            </button>
          </li>)}
        </ul> : <p className="coroutine-flow__unavailable">Thread lanes unavailable.</p>}
      </section>

      <section className="coroutine-flow__pane" aria-labelledby={`${headingId}-detail`}>
        <h3 id={`${headingId}-detail`}>Selected thread evidence</h3>
        {explicitThreadMissing
          ? <p className="coroutine-flow__unavailable" role="status">Selected thread {hex(selectedThreadAddress!)} unavailable in captured thread inventory.</p>
          : !selectedThread
            ? <p className="coroutine-flow__unavailable" role="status">Active thread unavailable: no captured thread is marked active.</p>
            : <>
              <dl className="coroutine-flow__facts">
                <div><dt>Thread</dt><dd>{threadLabel(selectedThread)}</dd></div>
                <div><dt>Status</dt><dd>{selectedThread.statusName} ({selectedThread.status})</dd></div>
                <div><dt>Activity</dt><dd>{selectedThread.isActive ? "Active" : "Not active"}</dd></div>
                <div><dt>Stack</dt><dd>{selectedThread.stackSlots} of {selectedThread.stackCapacity} slots</dd></div>
                <div><dt>Frames</dt><dd>{selectedThread.frameCount}</dd></div>
              </dl>

              <section className="coroutine-flow__subpane" aria-labelledby={`${headingId}-frames`}>
                <h4 id={`${headingId}-frames`}>Call frames <span>{frames.length} captured · top first</span></h4>
                {frameSelectionStale && <p className="coroutine-flow__status" role="status">Selected frame unavailable in this snapshot; showing the captured current frame.</p>}
                {!snapshot
                  ? <p className="coroutine-flow__unavailable" role="status">Frame and stack snapshot unavailable.</p>
                  : !frames.length
                    ? <p className="coroutine-flow__unavailable" role="status">Call frames unavailable in this snapshot.</p>
                    : <ol className="coroutine-flow__frames" aria-label="Captured call frames">
                      {frames.map((frame, index) => <li key={`${frame.address}-${index}`}>
                        <button
                          type="button"
                          className="coroutine-flow__frame"
                          aria-current={frame.current ? "true" : undefined}
                          aria-pressed={selectedFrame?.address === frame.address}
                          data-focused={focused?.kind === "frame" && focused.address === frame.address ? "true" : undefined}
                          onClick={() => {
                            setLocalFrameAddress(frame.address);
                            setFocusIndex(threadList.length + index);
                            setPlaying(false);
                          }}
                        >
                          <span className="coroutine-flow__frame-title">
                            <strong>{frame.isLua ? "Lua" : "C"} frame {hex(frame.address)}</strong>
                            {frame.current && <span className="coroutine-flow__badge">Current</span>}
                          </span>
                          <span className="coroutine-flow__frame-meta">
                            {frame.activation ? `Activation ${frame.activation}` : "Activation unavailable"}
                            <span>proto {hex(frame.proto)} · PC {frame.pc}</span>
                            <span>slots {frame.baseSlot}–{frame.topSlot} · func slot {frame.funcSlot}</span>
                          </span>
                        </button>
                      </li>)}
                    </ol>}
              </section>

              <section className="coroutine-flow__subpane" aria-labelledby={`${headingId}-registers`}>
                <h4 id={`${headingId}-registers`}>Frame registers <span>{selectedFrame ? hex(selectedFrame.address) : "unavailable"}</span></h4>
                {!snapshot || !selectedFrame
                  ? <p className="coroutine-flow__unavailable" role="status">Stack registers unavailable.</p>
                  : !registers.length
                    ? <p className="coroutine-flow__unavailable" role="status">Stack registers unavailable for this frame{snapshot.stackTruncated ? " (snapshot truncated)" : ""}.</p>
                    : <ul className="coroutine-flow__registers" aria-label="Captured frame registers">
                      {registers.map((slot) => {
                        const register = slot.slot - selectedFrame.baseSlot;
                        const access = coroutineFlowRegisterAccess(
                          transitionForThread ? transition?.changes : undefined,
                          selectedThread.address,
                          selectedFrame.address,
                          register,
                        );
                        const accessKind = access.read && access.write
                          ? "read-write"
                          : access.read ? "read" : access.write ? "write" : undefined;
                        const annotations = [
                          access.read && "recorded read",
                          access.write && "recorded write",
                        ].filter(Boolean);
                        return <li key={slot.slot}>
                          <button
                            type="button"
                            className="coroutine-flow__register"
                            data-access={accessKind}
                            aria-pressed={localRegister === register}
                            aria-label={`Register R${register}, slot ${slot.slot}, ${slot.tag} ${displayValue(slot.value)}${annotations.length ? `, ${annotations.join(", ")}` : ""}`}
                            onClick={() => {
                              onSelectRegister?.(register);
                              setLocalRegister(register);
                              setPlaying(false);
                            }}
                          >
                            <span className="coroutine-flow__register-name">R{register}</span>
                            <span className="coroutine-flow__register-value">{slot.tag}: {displayValue(slot.value)}</span>
                            <small className="coroutine-flow__register-meta">slot {slot.slot}</small>
                            {annotations.length > 0 && <small className="coroutine-flow__register-access">{annotations.join(" + ")}</small>}
                          </button>
                        </li>;
                      })}
                    </ul>}
              </section>

              <section className="coroutine-flow__subpane" aria-labelledby={`${headingId}-changes`}>
                <h4 id={`${headingId}-changes`}>Observed register changes</h4>
                {!transition
                  ? <p className="coroutine-flow__unavailable" role="status">Transition evidence unavailable.</p>
                  : !transitionForThread
                    ? <p className="coroutine-flow__unavailable" role="status">Transition evidence unavailable for this thread.</p>
                    : <>
                      <p className="coroutine-flow__status">
                        Captured transition {transition.id} · step {transition.fromStep} → {transition.toStep} · operation {transition.operation}
                      </p>
                      {hasRegisterHighlights && <div className="coroutine-flow__legend" aria-label="Register highlight legend">
                        <span data-access="read">Read (before)</span>
                        <span data-access="write">Write (after)</span>
                      </div>}
                      {frameChanges.length
                        ? <ul className="coroutine-flow__changes">
                          {frameChanges.map((change) => <li key={change.id} data-access={
                            change.before !== undefined && change.after !== undefined
                              ? "read-write"
                              : change.before !== undefined ? "read" : "write"
                          }>
                            <strong>R{change.register} · {change.label}</strong>
                            <span>before: {observedValue(change.before)} → after: {observedValue(change.after)}</span>
                          </li>)}
                        </ul>
                        : <p className="coroutine-flow__status">No register reads or writes captured in this transition.</p>}
                    </>}
              </section>
            </>}
      </section>
    </div>
  </section>;
}
