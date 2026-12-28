import type { DecodedInstruction } from "../engine/opcodes";
import { formatChangeArrow, formatObservedValue } from "../engine/machineModel";
import type { LuaTransition } from "../worker/protocol";
import "./instruction-visual.css";

export type InstructionVisualProps = {
  /** Static decode for the instruction being explained. */
  instruction?: DecodedInstruction | null;
  /** Runtime evidence captured for the corresponding execution. */
  transition?: LuaTransition | null;
  onInspectRegister?: (register: number) => void;
  onInspectObject?: (target: { objectId: string }) => void;
  onInspectSuccessor?: (position: NonNullable<LuaTransition["successor"]>) => void;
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

/** Compact operation-family graphic with static possibilities kept separate from runtime evidence. */
export function InstructionVisual({
  instruction, transition, className, onInspectRegister, onInspectObject, onInspectSuccessor,
}: InstructionVisualProps) {
  const name = instruction?.name ?? transition?.opcode ?? null;
  const family = name ? familyFor(name) : "generic";
  const fields = instruction ? fieldText(instruction) : "";
  const matchingTransition = transition && (!instruction || (
    transition.word === instruction.word && instruction.name.toUpperCase() === transition.opcode?.toUpperCase()
  ));
  const evidence = matchingTransition ? transition : undefined;
  const successor = evidence?.successor;

  return <section className={`instruction-visual${className ? ` ${className}` : ""}`} aria-label="Instruction family visual">
    <header className="instruction-visual__header">
      <h3>{name ?? "Instruction unavailable"}</h3>
      <span className="instruction-visual__family">{titles[family]}</span>
    </header>
    {evidence ? <figure className="instruction-visual__figure">
      <figcaption>Observed evidence · {evidence.operation} · Step {evidence.fromStep} → {evidence.toStep}</figcaption>
      <div className="instruction-visual__flow">
        <section aria-label="Captured operands">
          <h4>Operands</h4>
          {evidence.operands.length ? <ul>{evidence.operands.slice(0, 4).map(({ label, register, value }, index) => {
            const registerName = register === undefined ? undefined : `R${register}`;
            const operandLabel = registerName && label !== registerName && !label.startsWith(`${registerName} (`)
              ? `${label} · ${registerName}` : label;
            return <li key={`${label}-${index}`}>
              {register !== undefined && onInspectRegister
                ? <button type="button" className="machine-v2-link" onClick={() => onInspectRegister(register)}>{operandLabel}</button>
                : <span>{operandLabel}</span>}
              <code>{formatObservedValue(value)}</code>
            </li>;
          })}</ul> : <p>No operands captured.</p>}
        </section>
        <section aria-label="Recorded effects">
          <h4>Effects</h4>
          {evidence.changes.length ? <ul>{evidence.changes.slice(0, 4).map((change) => {
            const { objectId, register } = change;
            const inspect = objectId && onInspectObject ? () => onInspectObject({ objectId })
              : change.kind === "register" && change.frameAddress === evidence.frameAddress
                && register !== undefined && onInspectRegister ? () => onInspectRegister(register) : undefined;
            return <li key={change.id} data-effect={change.kind}>
              {inspect
                ? <button type="button" className="machine-v2-link" onClick={inspect}>{change.label}</button>
                : <span>{change.label}</span>}
              {(change.before || change.after) && <code>{formatChangeArrow(change)}</code>}
            </li>;
          })}</ul> : <p>No changes recorded.</p>}
        </section>
        {(successor || evidence.branches.length > 0) && <section aria-label="Recorded control flow">
          <h4>Control flow</h4>
          {successor && (onInspectSuccessor
            ? <button type="button" className="machine-v2-link" onClick={() => onInspectSuccessor(successor)}>
              → PC {successor.pc} · line {successor.line}
            </button>
            : <code>→ PC {successor.pc} · line {successor.line}</code>)}
          {evidence.branches.length > 0 && <ul>{evidence.branches.slice(0, 4).map((branch, index) =>
            <li key={`${branch.label}-${index}`}><span>{branch.label}</span><strong>{branch.outcome}</strong></li>)}</ul>}
        </section>}
      </div>
      {(evidence.changesTruncated || evidence.operands.length > 4 || evidence.changes.length > 4 || evidence.branches.length > 4)
        && <p>{evidence.changesTruncated ? "Capture truncated. " : ""}Open evidence details for the full recorded list.</p>}
    </figure> : <p className="instruction-visual__summary">No matching observed execution; static decode is separate from captured effects.</p>}
    <details className="instruction-visual__details">
      <summary>Evidence details <span>(collapsed)</span></summary>
      {instruction ? <p className="instruction-visual__static">
        <strong>Static decode · possible, not observed:</strong>{" "}
        {fields || "No operand fields available."}
      </p> : <p className="instruction-visual__static"><strong>Static decode unavailable.</strong> No operands are inferred.</p>}
      {transition ? <div className="instruction-visual__observed" aria-label="Observed execution">
        <strong>Observed execution · {transition.operation}</strong>
        {!matchingTransition && <p>Transition opcode or instruction word does not match this decode; evidence is shown separately and is not attributed to it.</p>}
        {transition.operands.length
          ? <ul>{transition.operands.map((operand, index) => <li key={`${operand.label}-${index}`}><span>{operand.label}{operand.register !== undefined ? ` (R${operand.register})` : ""}</span><code>{formatObservedValue(operand.value)}</code></li>)}</ul>
          : <p>No typed operands were captured.</p>}
        {transition.changes.length
          ? <ul>{transition.changes.map((change) => <li key={change.id}><span>{change.label}</span><code>{formatChangeArrow(change)}</code></li>)}</ul>
          : <p>No changes were recorded for this transition.</p>}
        {transition.branches.length
          ? <ul>{transition.branches.map((branch, index) => <li key={`${branch.label}-${index}`}><span>{branch.label}</span><code>{branch.outcome}{branch.detail ? ` · ${branch.detail}` : ""}</code></li>)}</ul>
          : null}
      </div> : <p className="instruction-visual__observed">Observed execution unavailable; static possibilities are not execution evidence.</p>}
      {family === "metamethod" && <p className="instruction-visual__note">Metamethod fallback is a possible interpretation of this opcode family; only captured operands, changes, or branches above are observed.</p>}
    </details>
  </section>;
}
