import type { LuaProto } from "../worker/protocol";
import "./CompilerLab.css";

export type CompilerInstructionSelection = {
  proto: LuaProto;
  instruction: LuaProto["instructions"][number];
};

export function selectCompilerInstruction(
  onSelect: ((selection: CompilerInstructionSelection) => void) | undefined,
  selection: CompilerInstructionSelection,
) {
  onSelect?.(selection);
}

function flattenProtos(protos: readonly LuaProto[]): LuaProto[] {
  const result: LuaProto[] = [];
  const visit = (proto: LuaProto) => {
    result.push(proto);
    proto.children?.forEach(visit);
  };
  protos.forEach(visit);
  return result;
}

export function CompilerLab({
  source,
  protos,
  onSelectInstruction,
}: {
  source: string;
  protos: LuaProto[];
  onSelectInstruction?: (selection: CompilerInstructionSelection) => void;
}) {
  const allProtos = flattenProtos(protos);
  return <section className="compiler-lab" aria-labelledby="compiler-lab-title">
    <header className="compiler-lab-header">
      <div><p className="compiler-lab-eyebrow">Compiler evidence</p><h2 id="compiler-lab-title">Compiler lab</h2></div>
      <p>Source is shown alongside the prototype data supplied by the runtime.</p>
    </header>
    <div className="compiler-lab-columns">
      <section className="compiler-lab-source" aria-labelledby="compiler-source-title">
        <h3 id="compiler-source-title">Source text</h3>
        <pre><code>{source || "(empty source)"}</code></pre>
      </section>
      <div className="compiler-lab-evidence">
        <section aria-labelledby="compiler-captured-title">
          <h3 id="compiler-captured-title">Captured prototype evidence</h3>
          <p className="compiler-lab-note">These prototypes, constants, locals, upvalues, and instruction words were supplied. They are not a token stream or parser trace.</p>
          {allProtos.length === 0 ? <p>No prototype evidence supplied.</p> : allProtos.map((proto) =>
            <details className="compiler-lab-proto" key={`${proto.address}:${proto.depth}`} open={proto.depth === 0}>
              <summary>{proto.name || "(anonymous function)"} <span>depth {proto.depth} · {proto.instructions.length} instructions</span></summary>
              <dl className="compiler-lab-metadata">
                <div><dt>Parameters</dt><dd>{proto.numParams}{proto.isVararg ? " + varargs" : ""}</dd></div>
                <div><dt>Max stack</dt><dd>{proto.maxStack}</dd></div>
                <div><dt>Constants</dt><dd>{proto.constants.length}</dd></div>
                <div><dt>Locals</dt><dd>{proto.locals.length}</dd></div>
                <div><dt>Upvalues</dt><dd>{proto.upvalues.length}</dd></div>
              </dl>
              {proto.constants.length > 0 && <ul className="compiler-lab-constants" aria-label={`Constants for ${proto.name || "anonymous function"}`}>
                {proto.constants.map((constant, index) => <li key={index}>K{index}: {constant.tag} {String(constant.value)}</li>)}
              </ul>}
              {proto.instructions.length ? <ol className="compiler-lab-instructions" aria-label={`Captured instructions for ${proto.name || "anonymous function"}`}>
                {proto.instructions.map((instruction) => <li key={instruction.pc}>
                  <button type="button" onClick={() => selectCompilerInstruction(onSelectInstruction, { proto, instruction })} aria-label={`Select instruction PC ${instruction.pc}, source line ${instruction.line || "unavailable"}, word ${instruction.word.toString(16)}`}>
                    <span>PC {instruction.pc}</span><code>0x{instruction.word.toString(16).padStart(8, "0")}</code><span>line {instruction.line || "unavailable"}</span>
                  </button>
                </li>)}
              </ol> : <p>No captured instructions in this prototype.</p>}
            </details>)}
        </section>
        <section className="compiler-lab-unavailable" aria-labelledby="compiler-unavailable-title">
          <h3 id="compiler-unavailable-title">Intermediate compiler data</h3>
          <p>Lexer tokens, token boundaries, parser decisions, syntax-tree nodes, and compiler diagnostics are unavailable here. They are not reconstructed from the source or bytecode.</p>
        </section>
      </div>
    </div>
  </section>;
}
