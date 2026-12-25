import { useState } from "react";
import type { LuaSnapshot, LuaThreadInfo, LuaTransition } from "../worker/protocol";
import "./CoroutinesLab.css";

export type CoroutinesLabProps = {
  threads: readonly LuaThreadInfo[];
  snapshot?: LuaSnapshot | null;
  transition?: LuaTransition | null;
};

const hex = (value: number) => `0x${value.toString(16).toUpperCase()}`;

export function CoroutinesLab({ threads, snapshot, transition }: CoroutinesLabProps) {
  const [selectedAddress, setSelectedAddress] = useState<number | null>(null);
  const selected = threads.find(thread => thread.address === selectedAddress) ?? threads[0];
  const frames = snapshot?.callInfos ?? [];
  const stack = snapshot?.stack ?? [];
  const matchingTransition = Boolean(selected && transition?.thread === selected.address);
  const yieldResume = matchingTransition && (transition?.operation === "yielded" || transition?.description.toLowerCase().includes("resume"));

  return <section className="coroutines-lab" aria-labelledby="coroutines-title">
    <header className="coroutines-lab__header">
      <div><p className="coroutines-lab__eyebrow">Observed runtime state</p><h2 id="coroutines-title">Coroutines lab</h2></div>
      <p className="coroutines-lab__notice">Read-only evidence · no code is run or resumed here</p>
    </header>
    {!threads.length ? <p className="coroutines-lab__empty" role="status">Thread inventory unavailable.</p> : <>
      <div className="coroutines-lab__layout">
        <nav className="coroutines-lab__threads" aria-label="Observed threads">
          {threads.map(thread => <button type="button" key={thread.address} aria-pressed={selected?.address === thread.address} onClick={() => setSelectedAddress(thread.address)}>
            <span className="coroutines-lab__thread-name">{thread.isMain ? "Main thread" : `Coroutine ${hex(thread.address)}`}</span>
            <span className={`coroutines-lab__status coroutines-lab__status--${thread.statusName.toLowerCase()}`}>{thread.statusName}</span>
          </button>)}
        </nav>
        {selected && <article className="coroutines-lab__detail" aria-label="Selected thread evidence">
          <h3>{selected.isMain ? "Main thread" : `Coroutine ${hex(selected.address)}`}</h3>
          <dl className="coroutines-lab__facts">
            <div><dt>Observed status</dt><dd>{selected.statusName} <span>(code {selected.status})</span></dd></div>
            <div><dt>Activity</dt><dd>{selected.isActive ? "Active" : "Not active"}</dd></div>
            <div><dt>Frames</dt><dd>{selected.frameCount}</dd></div>
            <div><dt>Stack slots</dt><dd>{selected.stackSlots} of {selected.stackCapacity}</dd></div>
          </dl>
          <section className="coroutines-lab__evidence" aria-labelledby="coroutines-frames-title">
            <h4 id="coroutines-frames-title">Frame and stack evidence</h4>
            {!snapshot ? <p>Frame and stack snapshot unavailable.</p> : <>
              <p>Snapshot step {snapshot.step}; {frames.length} observed frame{frames.length === 1 ? "" : "s"}.</p>
              {frames.length > 0 && <ol className="coroutines-lab__frames">{frames.map((frame, index) => <li key={`${frame.address}-${index}`}>
                <strong>{frame.isLua ? "Lua frame" : "C frame"}{frame.current ? " · current" : ""}</strong>
                <span>frame {hex(frame.address)} · proto {hex(frame.proto)} · pc {frame.pc}</span>
                <span>slots {frame.baseSlot}–{frame.topSlot} · function slot {frame.funcSlot}</span>
              </li>)}</ol>}
              <p className="coroutines-lab__stack-summary">Stack slots shown: {stack.length}{snapshot.stackTruncated ? " (truncated)" : ""}</p>
              {stack.length > 0 && <ul className="coroutines-lab__stack">{stack.map(slot => <li key={`${slot.slot}-${slot.address}`}><code>slot {slot.slot}</code><span>{slot.tag}: {String(slot.value)}</span></li>)}</ul>}
              {!frames.length && !stack.length && <p>No frame or stack entries were supplied in this snapshot.</p>}
            </>}
          </section>
          <section className="coroutines-lab__boundary" aria-labelledby="coroutines-transition-title">
            <h4 id="coroutines-transition-title">Yield / resume boundary</h4>
            {yieldResume ? <p><strong>{transition?.operation === "yielded" ? "Yield observed" : "Resume evidence observed"}</strong> · {transition?.description} <span>(step {transition?.fromStep} → {transition?.toStep})</span></p> : matchingTransition ? <p>No yield or resume is indicated by the supplied transition ({transition?.operation}).</p> : <p>Yield/resume boundary unavailable: no matching transition evidence was supplied.</p>}
          </section>
        </article>}
      </div>
    </>}
  </section>;
}
