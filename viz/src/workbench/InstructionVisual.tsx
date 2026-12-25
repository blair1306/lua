import type { DecodedInstruction } from "../engine/opcodes";
import type { LuaTransition } from "../worker/protocol";
import "./instruction-visual.css";

export type InstructionVisualProps = {
  /** Static decode for the instruction being explained. */
  instruction?: DecodedInstruction | null;
  /** Runtime evidence captured for the corresponding execution. */
  transition?: LuaTransition | null;
  className?: string;
};

type Family = "move-load" | "arithmetic" | "table" | "newtable" | "call-return" | "closure" | "branch" | "metamethod" | "generic";

function familyFor(name: string): Family {
  const op = name.toUpperCase();
  if (/^(MOVE|LOAD)/.test(op)) return "move-load";
  if (/^(ADD|SUB|MUL|MOD|POW|DIV|IDIV|BAND|BOR|BXOR|SHL|SHR|UNM|BNOT|NOT|LEN|CONCAT)/.test(op)) return "arithmetic";
  if (/^(GETTAB|GETI|GETFIELD|GETTABLE|SETTAB|SETI|SETFIELD|SETTABLE)/.test(op)) return "table";
  if (op === "NEWTABLE") return "newtable";
  if (/^(CALL|TAILCALL|RETURN|RETURN0|RETURN1)/.test(op)) return "call-return";
  if (/^(CLOSURE|CLOSE|TBC)/.test(op)) return "closure";
  if (/^(JMP|EQ|LT|LE|TEST|LFALSE|LTRUE|FORLOOP|FORPREP|TFOR)/.test(op)) return "branch";
  if (/^(MM|SELF)/.test(op)) return "metamethod";
  return "generic";
}

const titles: Record<Family, string> = {
  "move-load": "Move or load",
  arithmetic: "Arithmetic or value operation",
  table: "Table lookup or mutation",
  newtable: "Table allocation",
  "call-return": "Call or return",
  closure: "Closure or upvalue",
  branch: "Branch",
  metamethod: "Metamethod fallback",
  generic: "Instruction",
};

function fieldText(instruction: DecodedInstruction): string {
  return instruction.fields.filter((field) => field.name !== "Op" && field.name !== "k")
    .map((field) => `${field.name}=${field.signed ?? field.value}`).join(", ");
}

function evidenceDiagram(family: Family, transition: LuaTransition | null | undefined, matches: boolean) {
  if (!transition || !matches || (!transition.operands.length && !transition.changes.length)
    || !["move-load", "arithmetic", "table", "call-return"].includes(family)) return null;
  const operands = transition.operands;
  const changes = transition.changes;
  const operandName = (index: number) => {
    const item = operands[index];
    return item ? `${item.label}${item.register !== undefined ? ` · R${item.register}` : ""}` : "Unavailable · no captured operand";
  };
  const changedTarget = (index: number) => {
    const item = changes[index];
    return item ? item.label : "Unavailable · no captured change";
  };
  let nodes: Array<{ x: number; label: string; kind: "evidence" | "empty" }>;
  let links: Array<[number, number]>;
  let description: string;
  if (family === "move-load") {
    nodes = [{ x: 18, label: operands.length ? operandName(0) : "Unavailable · no captured source", kind: operands.length ? "evidence" : "empty" },
      { x: 248, label: changedTarget(0), kind: changes.length ? "evidence" : "empty" }];
    links = changes.length && operands.length ? [[0, 1]] : [];
    description = "Observed source operand and changed destination, when captured";
  } else if (family === "arithmetic") {
    nodes = [{ x: 0, label: operandName(0), kind: operands[0] ? "evidence" : "empty" },
      { x: 128, label: operandName(1), kind: operands[1] ? "evidence" : "empty" },
      { x: 256, label: changedTarget(0), kind: changes[0] ? "evidence" : "empty" }];
    links = operands.length >= 2 && changes.length ? [[0, 2], [1, 2]] : [];
    description = "Captured operands and changed destination; no operation result is calculated";
  } else if (family === "table") {
    nodes = [{ x: 0, label: operandName(0), kind: operands[0] ? "evidence" : "empty" },
      { x: 128, label: operands[1] ? operandName(1) : "Unavailable · no captured key", kind: operands[1] ? "evidence" : "empty" },
      { x: 256, label: changes.length ? changedTarget(0) : "Unavailable · no captured table change", kind: changes.length ? "evidence" : "empty" }];
    links = operands.length >= 2 && changes.length ? [[0, 2], [1, 2]] : [];
    description = "Captured table-related operands and change; no table/key meaning is inferred";
  } else {
    nodes = [{ x: 18, label: operands.length ? operandName(0) : "Unavailable · no captured callee/operand", kind: operands.length ? "evidence" : "empty" },
      { x: 248, label: changes.length ? changedTarget(0) : "Unavailable · no captured return/change", kind: changes.length ? "evidence" : "empty" }];
    links = operands.length && changes.length ? [[0, 1]] : [];
    description = "Captured call/return operands and changes; control-flow details are not inferred";
  }
  const width = 376;
  return <svg className="instruction-visual__diagram" viewBox={`0 0 ${width} 92`} role="img" aria-label={`${description}.`}>
    <title>{description}</title>
    <desc>Nodes show only data captured by the matching transition. Dashed nodes mark unavailable evidence. Lines connect only when both sides were captured.</desc>
    {links.map(([from, to], index) => <line key={`link-${index}`} x1={nodes[from].x + 56} y1="45" x2={nodes[to].x + 56} y2="45" className="instruction-visual__link" />)}
    {nodes.map((node, index) => <g key={`node-${index}`} className={`instruction-visual__node instruction-visual__node--${node.kind}`}>
      <rect x={node.x} y="17" width="112" height="56" rx="5" />
      <text x={node.x + 56} y="38" textAnchor="middle">{node.kind === "evidence" ? "Observed" : "Unavailable"}</text>
      <foreignObject x={node.x + 5} y="42" width="102" height="28">
        <div className="instruction-visual__node-label">{node.label}</div>
      </foreignObject>
    </g>)}
  </svg>;
}

/** Compact operation-family graphic with static possibilities kept separate from runtime evidence. */
export function InstructionVisual({ instruction, transition, className }: InstructionVisualProps) {
  const name = instruction?.name ?? transition?.opcode ?? null;
  const family = name ? familyFor(name) : "generic";
  const fields = instruction ? fieldText(instruction) : "";
  const matchingTransition = Boolean(instruction && transition && instruction.name.toUpperCase() === transition.opcode?.toUpperCase());
  const diagram = evidenceDiagram(family, transition, matchingTransition || (!instruction && Boolean(transition)));

  return <section className={`instruction-visual${className ? ` ${className}` : ""}`} aria-label="Instruction family visual">
    <header className="instruction-visual__header">
      <h3>{name ?? "Instruction unavailable"}</h3>
      <span className="instruction-visual__family">{titles[family]}{family === "generic" ? " · no specialized diagram" : ""}</span>
    </header>
    {diagram && <figure className="instruction-visual__figure">
      <figcaption>Observed evidence · {transition?.operation}</figcaption>
      {diagram}
    </figure>}
    {!diagram && <p className="instruction-visual__summary">
      {family === "generic"
        ? "No specialized diagram; supplied decode and transition evidence remain available below."
        : transition && matchingTransition
          ? "No operand or change evidence captured for a diagram."
          : "No matching observed execution; static possibilities are not execution evidence."}
    </p>}
    <details className="instruction-visual__details">
      <summary>Evidence details <span>(collapsed)</span></summary>
      {instruction ? <p className="instruction-visual__static">
        <strong>Static decode · possible, not observed:</strong>{" "}
        {fields || "No operand fields available."}
      </p> : <p className="instruction-visual__static"><strong>Static decode unavailable.</strong> No operands are inferred.</p>}
      {transition ? <div className="instruction-visual__observed" aria-label="Observed execution">
        <strong>Observed execution · {transition.operation}</strong>
        {matchingTransition ? null : instruction ? <p>Transition opcode does not match this decode; evidence is shown separately and is not attributed to it.</p> : null}
        {transition.operands.length
          ? <ul>{transition.operands.map((operand, index) => <li key={`${operand.label}-${index}`}><span>{operand.label}{operand.register !== undefined ? ` (R${operand.register})` : ""}</span><code>{operand.value.tag}: {String(operand.value.value)}</code></li>)}</ul>
          : <p>No typed operands were captured.</p>}
        {transition.changes.length
          ? <ul>{transition.changes.map((change, index) => <li key={`${change.id}-${index}`}><span>{change.label}</span><code>{change.before ? String(change.before.value) : "—"} → {change.after ? String(change.after.value) : "—"}</code></li>)}</ul>
          : <p>No changes were recorded for this transition.</p>}
        {transition.branches.length
          ? <ul>{transition.branches.map((branch, index) => <li key={`${branch.label}-${index}`}><span>{branch.label}</span><code>{branch.outcome}{branch.detail ? ` · ${branch.detail}` : ""}</code></li>)}</ul>
          : null}
      </div> : <p className="instruction-visual__observed">Observed execution unavailable; static possibilities are not execution evidence.</p>}
      {family === "metamethod" && <p className="instruction-visual__note">Metamethod fallback is a possible interpretation of this opcode family; only captured operands, changes, or branches above are observed.</p>}
    </details>
  </section>;
}
