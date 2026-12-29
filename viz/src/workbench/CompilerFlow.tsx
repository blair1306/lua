import { useEffect, useState } from "react";
import type { DecodedInstruction } from "../engine/opcodes";
import type { LuaProto, LuaTrace } from "../worker/protocol";
import "./compiler-flow.css";

export type CompilerFlowProps = {
  tokens?: readonly LuaTrace[];
  expdescTraces?: readonly LuaTrace[];
  proto?: LuaProto | null;
  instruction?: DecodedInstruction | null;
  selectedHook?: number | null;
  onSelectHook?: (hook: number) => void;
  onSelectPc?: (pc: number) => void;
  className?: string;
};

const stages = ["tokens", "expdesc", "proto", "bytecode"] as const;
type Stage = (typeof stages)[number];

const expdescKinds = [
  "VVOID", "VNIL", "VTRUE", "VFALSE", "VK", "VKFLT", "VKINT", "VKSTR",
  "VNONRELOC", "VLOCAL", "VVARGVAR", "VGLOBAL", "VUPVAL", "VCONST",
  "VINDEXED", "VVARGIND", "VINDEXUP", "VINDEXI", "VINDEXSTR", "VJMP",
  "VRELOC", "VCALL", "VVARARG",
];

const tokenLimit = 80;
const expdescLimit = 40;
const stepMs = 1100;

function expdescKindName(kind: number): string {
  return expdescKinds[kind] ?? `kind ${kind}`;
}

function tokenLabel(trace: LuaTrace): string {
  return trace.text ?? String(trace.arg0);
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

function Connector({ active }: { active: boolean }) {
  return <span className="compiler-flow__connector" data-active={active ? "true" : undefined} aria-hidden="true">
    <span className="compiler-flow__packet" />
  </span>;
}

/** Four-stage compiler pipeline rendered only from supplied traces and prototype evidence. */
export function CompilerFlow({
  tokens, expdescTraces, proto, instruction,
  selectedHook, onSelectHook, onSelectPc, className,
}: CompilerFlowProps) {
  const [stageIndex, setStageIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const stage = stages[stageIndex];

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

  useEffect(() => {
    if (!playing) return;
    if (reducedMotion) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStageIndex((current) => {
        if (current >= stages.length - 1) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, stepMs);
    return () => window.clearTimeout(timer);
  }, [playing, stageIndex, reducedMotion]);

  const tokenList = tokens ?? [];
  const expdescList = (expdescTraces ?? []).filter((trace) => trace.expdesc !== undefined);
  const hasSelectedHook = typeof selectedHook === "number";
  const selectedToken = hasSelectedHook ? tokenList.find((trace) => trace.hook === selectedHook) : undefined;
  const selectedExpdesc = hasSelectedHook ? expdescList.find((trace) => trace.hook === selectedHook) : undefined;
  const activePc = instruction && proto
    ? proto.instructions.find((item) => item.word === instruction.word)?.pc ?? null
    : null;

  function selectStage(index: number) {
    setPlaying(false);
    setStageIndex(Math.max(0, Math.min(stages.length - 1, index)));
  }

  function togglePlayback() {
    if (reducedMotion) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (stageIndex >= stages.length - 1) setStageIndex(0);
    setPlaying(true);
  }

  return <section className={`compiler-flow${className ? ` ${className}` : ""}`} aria-labelledby="compiler-flow-title">
    <header className="compiler-flow__header">
      <div className="compiler-flow__heading">
        <p className="compiler-flow__eyebrow">Compiler pipeline · v1.4</p>
        <h2 id="compiler-flow-title">Compiler flow</h2>
        <p className="compiler-flow__note">Captured compiler evidence comes only from supplied llex.c token and expdesc hook traces. Prototype data and bytecode are static compiler evidence from the loaded prototype. Runtime execution evidence is not inferred here; no token streams, parser decisions, or sub-events are reconstructed.</p>
      </div>
      <div className="compiler-flow__controls" role="group" aria-label="Pipeline playback controls">
        <button type="button" onClick={togglePlayback} disabled={reducedMotion}
          aria-label={reducedMotion ? "Playback disabled by reduced-motion preference" : playing ? "Pause stage playback" : "Play stage playback"}>
          {reducedMotion ? "Play unavailable" : playing ? "Pause" : "Play"}
        </button>
        <button type="button" onClick={() => selectStage(stageIndex - 1)} disabled={stageIndex === 0}>Previous stage</button>
        <button type="button" onClick={() => selectStage(stageIndex + 1)} disabled={stageIndex === stages.length - 1}>Next stage</button>
      </div>
    </header>
    {reducedMotion && <p className="compiler-flow__motion" role="status">Reduced motion is enabled. Use stage buttons or Next stage / Previous stage; automatic playback is disabled.</p>}
    <div className={`compiler-flow__flow${playing && !reducedMotion ? " is-animating" : ""}`} data-stage={stage}>
      <ol className="compiler-flow__pipeline" aria-label="Compiler pipeline stages">
        <li className="compiler-flow__stage-item">
          <section className={`compiler-flow__stage${stage === "tokens" ? " is-current" : ""}`} data-evidence="captured" aria-labelledby="compiler-flow-stage-tokens">
            <h3 id="compiler-flow-stage-tokens" className="compiler-flow__stage-title">
              <span className="compiler-flow__stage-index">01</span>
              <button type="button" aria-current={stage === "tokens" ? "step" : undefined} onClick={() => selectStage(0)}>Tokens</button>
            </h3>
            <div className="compiler-flow__stage-meta">
              <span className="compiler-flow__badge compiler-flow__badge--captured">Captured trace</span>
              <span className="compiler-flow__count">{tokenList.length} tokens</span>
            </div>
            <p className="compiler-flow__selected">
              <strong>Selected:</strong>{" "}
              {selectedToken
                ? `${tokenLabel(selectedToken)} · llex.c:${selectedToken.line} · token ${selectedToken.arg0} · hook ${selectedToken.hook} · step ${selectedToken.step}`
                : tokenList.length
                  ? "No token selected · choose a token below"
                  : "Token traces unavailable · no llex.c token hooks were supplied"}
            </p>
            {tokenList.length ? <div className="compiler-flow__list" aria-label="Captured llex.c tokens">
              {tokenList.slice(0, tokenLimit).map((trace, index) => {
                const isSelected = hasSelectedHook && trace.hook === selectedHook;
                return <button type="button" key={`${trace.hook}-${index}`}
                  className={`compiler-flow__row${isSelected ? " is-selected" : ""}`}
                  aria-pressed={isSelected} aria-current={isSelected ? "true" : undefined}
                  title={`llex.c:${trace.line} · token ${trace.arg0} · hook ${trace.hook}`}
                  onClick={() => onSelectHook?.(trace.hook)}>
                  <span className="compiler-flow__row-key">{tokenLabel(trace)}</span>
                  <span className="compiler-flow__row-value">llex.c:{trace.line} · token {trace.arg0} · hook {trace.hook}</span>
                </button>;
              })}
              {tokenList.length > tokenLimit && <p className="compiler-flow__truncation">Showing first {tokenLimit} of {tokenList.length} tokens; further token traces are not inferred.</p>}
            </div> : <p className="compiler-flow__unavailable">Token traces unavailable. No llex.c token hooks were supplied.</p>}
          </section>
          <Connector active={stage === "tokens"} />
        </li>

        <li className="compiler-flow__stage-item">
          <section className={`compiler-flow__stage${stage === "expdesc" ? " is-current" : ""}`} data-evidence="captured" aria-labelledby="compiler-flow-stage-expdesc">
            <h3 id="compiler-flow-stage-expdesc" className="compiler-flow__stage-title">
              <span className="compiler-flow__stage-index">02</span>
              <button type="button" aria-current={stage === "expdesc" ? "step" : undefined} onClick={() => selectStage(1)}>Expression states</button>
            </h3>
            <div className="compiler-flow__stage-meta">
              <span className="compiler-flow__badge compiler-flow__badge--captured">Captured trace</span>
              <span className="compiler-flow__count">{expdescList.length} expression snapshots</span>
            </div>
            <p className="compiler-flow__selected">
              <strong>Selected:</strong>{" "}
              {selectedExpdesc?.expdesc
                ? `${expdescKindName(selectedExpdesc.expdesc.kind)} · pc ${selectedExpdesc.expdesc.pc} · freereg ${selectedExpdesc.expdesc.freereg} · locals ${selectedExpdesc.expdesc.nactvar} · K ${selectedExpdesc.expdesc.nk} · t:${selectedExpdesc.expdesc.t} f:${selectedExpdesc.expdesc.f} · blocks ${selectedExpdesc.expdesc.blockCount} · hook ${selectedExpdesc.hook}`
                : expdescList.length
                  ? "No expression snapshot selected · choose a row below"
                  : "Expression states unavailable · no expdesc snapshots were supplied"}
            </p>
            {expdescList.length ? <div className="compiler-flow__list" aria-label="Captured expdesc snapshots">
              {expdescList.map((trace, index) => ({ trace, index })).slice(-expdescLimit).map(({ trace, index }) => {
                const exp = trace.expdesc;
                if (!exp) return null;
                const isSelected = hasSelectedHook && trace.hook === selectedHook;
                return <button type="button" key={`${trace.hook}-${index}`}
                  className={`compiler-flow__row${isSelected ? " is-selected" : ""}`}
                  aria-pressed={isSelected} aria-current={isSelected ? "true" : undefined}
                  title={`${trace.file}:${trace.line} · hook ${trace.hook}`}
                  onClick={() => onSelectHook?.(trace.hook)}>
                  <span className="compiler-flow__row-key">{expdescKindName(exp.kind)}</span>
                  <span className="compiler-flow__row-value">#{index} · {trace.file}:{trace.line} · pc {exp.pc} · R{exp.freereg} · locals {exp.nactvar} · K{exp.nk} · t:{exp.t} f:{exp.f} · blocks {exp.blockCount}</span>
                </button>;
              })}
              {expdescList.length > expdescLimit && <p className="compiler-flow__truncation">Showing last {expdescLimit} of {expdescList.length} snapshots; further parser traces are not inferred.</p>}
            </div> : <p className="compiler-flow__unavailable">Expression states unavailable. No expdesc snapshots were supplied.</p>}
          </section>
          <Connector active={stage === "expdesc"} />
        </li>

        <li className="compiler-flow__stage-item">
          <section className={`compiler-flow__stage${stage === "proto" ? " is-current" : ""}`} data-evidence="static" aria-labelledby="compiler-flow-stage-proto">
            <h3 id="compiler-flow-stage-proto" className="compiler-flow__stage-title">
              <span className="compiler-flow__stage-index">03</span>
              <button type="button" aria-current={stage === "proto" ? "step" : undefined} onClick={() => selectStage(2)}>Prototype data</button>
            </h3>
            <div className="compiler-flow__stage-meta">
              <span className="compiler-flow__badge compiler-flow__badge--static">Static evidence</span>
              <span className="compiler-flow__count">{proto ? `${proto.constants.length} K · ${proto.upvalues.length} U · ${proto.locals.length} locals · ${proto.instructions.length} instructions` : "0 prototype entries"}</span>
            </div>
            <p className="compiler-flow__selected">
              <strong>Selected:</strong>{" "}
              {proto
                ? `${proto.name || "(anonymous function)"} @0x${proto.address.toString(16)} · depth ${proto.depth} · params ${proto.numParams}${proto.isVararg ? " + varargs" : ""} · maxStack ${proto.maxStack}`
                : "Prototype data unavailable · no prototype was supplied"}
            </p>
            {proto ? <div className="compiler-flow__list">
              <div className="compiler-flow__group">
                <h4>Constants ({proto.constants.length})</h4>
                {proto.constants.length ? <ul>
                  {proto.constants.map((constant, index) => <li key={index}><span>K[{index}]</span> <code>{constant.tag}</code> <span>{String(constant.value)}</span></li>)}
                </ul> : <p className="compiler-flow__empty">No constants in this prototype.</p>}
              </div>
              <div className="compiler-flow__group">
                <h4>Upvalues ({proto.upvalues.length})</h4>
                {proto.upvalues.length ? <ul>
                  {proto.upvalues.map((upvalue, index) => <li key={index}><span>U[{index}]</span> <code>{upvalue.name || "—"}</code> <span>{upvalue.instack ? "stack" : "outer"}[{upvalue.index}] · kind {upvalue.kind}</span></li>)}
                </ul> : <p className="compiler-flow__empty">No upvalues in this prototype.</p>}
              </div>
              <div className="compiler-flow__group">
                <h4>Locals ({proto.locals.length})</h4>
                {proto.locals.length ? <ul>
                  {proto.locals.map((local, index) => <li key={index}><code>{local.name}</code> <span>PC {local.startPc}–{local.endPc}</span></li>)}
                </ul> : <p className="compiler-flow__empty">No locals in this prototype.</p>}
              </div>
              <div className="compiler-flow__group">
                <h4>Instructions ({proto.instructions.length})</h4>
                {proto.instructions.length ? <ul>
                  {proto.instructions.map((entry) => {
                    const isActive = activePc === entry.pc;
                    return <li key={entry.pc}><button type="button"
                      className={`compiler-flow__row${isActive ? " is-selected" : ""}`}
                      aria-pressed={isActive} aria-current={isActive ? "true" : undefined}
                      onClick={() => onSelectPc?.(entry.pc)}>
                      <span className="compiler-flow__row-key">PC {entry.pc}</span>
                      <span className="compiler-flow__row-value">0x{entry.word.toString(16).padStart(8, "0")} · line {entry.line || "unavailable"}</span>
                    </button></li>;
                  })}
                </ul> : <p className="compiler-flow__empty">No captured instructions in this prototype.</p>}
              </div>
            </div> : <p className="compiler-flow__unavailable">Prototype data unavailable. No constants, upvalues, locals, or instructions were supplied; none are reconstructed.</p>}
          </section>
          <Connector active={stage === "proto"} />
        </li>

        <li className="compiler-flow__stage-item">
          <section className={`compiler-flow__stage${stage === "bytecode" ? " is-current" : ""}`} data-evidence="static" aria-labelledby="compiler-flow-stage-bytecode">
            <h3 id="compiler-flow-stage-bytecode" className="compiler-flow__stage-title">
              <span className="compiler-flow__stage-index">04</span>
              <button type="button" aria-current={stage === "bytecode" ? "step" : undefined} onClick={() => selectStage(3)}>Bytecode</button>
            </h3>
            <div className="compiler-flow__stage-meta">
              <span className="compiler-flow__badge compiler-flow__badge--static">Static evidence</span>
              <span className="compiler-flow__count">{instruction ? `${instruction.name} · ${instruction.fields.length} fields` : "0 decoded instructions"}</span>
            </div>
            <p className="compiler-flow__selected">
              <strong>Selected:</strong>{" "}
              {instruction
                ? `PC ${activePc ?? "unavailable"} · ${instruction.name} · 0x${instruction.word.toString(16).padStart(8, "0")} · ${instruction.format} · opcode ${instruction.opcode}`
                : "Bytecode unavailable · no decoded instruction was supplied"}
            </p>
            {instruction ? <div className="compiler-flow__list">
              <div className="compiler-flow__group">
                <h4>Decoded fields</h4>
                <ul>
                  {instruction.fields.map((field) => <li key={field.name}><code>{field.name}</code> <span>{field.signed !== undefined ? `${field.value} (signed ${field.signed})` : String(field.value)} · {field.width} bits</span></li>)}
                </ul>
              </div>
            </div> : <p className="compiler-flow__unavailable">Bytecode unavailable. No decoded instruction or active PC was supplied.</p>}
          </section>
        </li>
      </ol>
    </div>
    <footer className="compiler-flow__footer">
      <span><span className="compiler-flow__legend compiler-flow__legend--captured">Captured trace</span> supplied llex.c / expdesc hooks</span>
      <span><span className="compiler-flow__legend compiler-flow__legend--static">Static evidence</span> loaded prototype &amp; decoded word</span>
      <span>Selected hook: {hasSelectedHook ? selectedHook : "unavailable"}</span>
    </footer>
  </section>;
}
