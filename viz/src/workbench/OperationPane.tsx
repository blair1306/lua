import type { ReactNode } from "react";
import type { LuaChange, LuaObservedValue, LuaTransition } from "../worker/protocol";
import {
  changeKindLabel,
  describeBranches,
  describeTransitionOutcome,
  describeTransitionSuccessor,
  formatAddress,
  formatChangeArrow,
  formatObservedValue,
  formatSubject,
  groupChangesForTransition,
  parseRegisterNumber,
  type LiveCursor,
  type ObjectSelectionTarget,
} from "../engine/machineModel";
import { addressButtonTitle, parseLuaAddress, splitAddressText } from "../engine/referenceTargets";
import "../machine.css";

export type { ObjectSelectionTarget } from "../engine/machineModel";

/** UI intent for adding a directly observed value to watches. */
export type PinWatchRequest =
  | { kind: "register"; register: number; frameAddress: number; activation?: string; proto?: number }
  | { kind: "local"; local: string; frameAddress: number; activation?: string; proto?: number }
  | { kind: "field"; objectId?: string; objectAddress?: number; key: string | number };

export type PossibleEffect = {
  label: string;
  register?: number;
  objectId?: string;
  objectAddress?: number;
  note?: string;
};

export type OperationStaticEffects = {
  reads?: PossibleEffect[];
  writes?: PossibleEffect[];
  note?: string;
  source?: string;
};

export type OperationCausality = {
  available: boolean;
  label: string;
  writeMessage: string;
  currentValueText?: string;
  scopeLabel?: string;
  lastWrite?: { step?: number | null; label: string; arrow: string };
  /** Evidence source for the displayed current value (not a causal claim). */
  currentValueSource?: string;
  /** Recorded transition endpoints, when both are present. */
  comparison?: { before: string; after: string; label?: string };
  /** Other observed bindings that currently reference the same object. */
  aliases?: string[];
  /** Binding replacement and object/field mutation are different events. */
  distinction?: string;
  recentWrites?: Array<{ step: number | null; category: string; label: string; arrow: string }>;
  historyStatus?: string;
};

export type OperationPaneProps = {
  /** Last observed (or selected historical) transition. */
  transition?: LuaTransition | null;
  /** Verified causality for the selected live register/object target. */
  causality?: OperationCausality | null;
  /** Current live next instruction, shown separately from the transition. */
  nextInstruction?: LiveCursor | null;
  protoNames?: Record<number, string>;
  /** Overrides the live/selected indicator. */
  isLive?: boolean;
  liveTransitionId?: string;
  onReturnToLive?: () => void;
  onSelectRegister?: (register: number) => void;
  onPinWatch?: (request: PinWatchRequest) => void;
  onSelectObject?: (target: ObjectSelectionTarget) => void;
  /** Inspect any rendered Lua address by numeric address. */
  onInspectAddress?: (address: number) => void;
  onSelectPc?: (target: { proto?: number | null; pc: number }) => void;
  onOpenCImplementation?: () => void;
  cImplementationLabel?: string;
  /** Optional static decode. Always labelled unverified/possible. */
  staticEffects?: OperationStaticEffects | null;
  unavailableReason?: string;
  className?: string;
};

function AddressLink({
  address,
  subject,
  onInspectAddress,
  children,
  className,
}: {
  address: number;
  subject?: string;
  onInspectAddress?: (address: number) => void;
  children?: ReactNode;
  className?: string;
}) {
  const label = children ?? formatAddress(address);
  if (!onInspectAddress) return <span className={className}>{label}</span>;
  const title = addressButtonTitle(address, subject);
  return <button
    type="button"
    className={`machine-v2-link machine-v2-address-link${className ? ` ${className}` : ""}`}
    onClick={() => onInspectAddress(address)}
    title={title}
    aria-label={title}
  >{label}</button>;
}

function AddressText({
  text,
  subject,
  onInspectAddress,
  className,
}: {
  text?: string | null;
  subject?: string;
  onInspectAddress?: (address: number) => void;
  className?: string;
}) {
  if (!text) return null;
  if (!onInspectAddress) return <span className={className}>{text}</span>;
  const parts = splitAddressText(text);
  if (!parts.some((part) => part.kind === "address")) return <span className={className}>{text}</span>;
  return <span className={className}>
    {parts.map((part, index) => part.kind === "address"
      ? <AddressLink key={`address-${index}`} address={part.address} subject={subject} onInspectAddress={onInspectAddress}>{part.text}</AddressLink>
      : part.text)}
  </span>;
}

function ObservedValue({
  value,
  onInspectAddress,
}: {
  value?: LuaObservedValue | null;
  onInspectAddress?: (address: number) => void;
}) {
  const text = formatObservedValue(value);
  return <span className="machine-v2-value-typed" title={value ? `${value.tag}${value.truncated ? " (truncated)" : ""}` : undefined}>
    <AddressText text={text} subject={value?.tag ? `${value.tag} value` : undefined} onInspectAddress={onInspectAddress} />
    {value?.truncated ? <span className="machine-v2-badge machine-v2-badge-warn">truncated</span> : null}
  </span>;
}

function LinkedValue({
  value,
  onSelectObject,
  onInspectAddress,
}: {
  value?: LuaObservedValue | null;
  onSelectObject?: (target: ObjectSelectionTarget) => void;
  onInspectAddress?: (address: number) => void;
}) {
  if (!value) return <span className="machine-v2-muted">unavailable</span>;
  const target: ObjectSelectionTarget | null = value.objectId
    ? { objectId: value.objectId, address: value.objectAddress }
    : value.objectAddress !== undefined
      ? { address: value.objectAddress }
      : null;
  const hasAddress = parseLuaAddress(formatObservedValue(value)) !== undefined;
  if (hasAddress && onInspectAddress) {
    return <ObservedValue value={value} onInspectAddress={onInspectAddress} />;
  }
  if (target && onSelectObject) {
    return <button
      type="button"
      className="machine-v2-link machine-v2-value-typed"
      onClick={() => onSelectObject(target)}
      title="Select this object"
    >
      <ObservedValue value={value} />
    </button>;
  }
  return <ObservedValue value={value} />;
}

function ObjectTargetControl({
  target,
  onSelectObject,
  onInspectAddress,
}: {
  target: ObjectSelectionTarget | null;
  onSelectObject?: (target: ObjectSelectionTarget) => void;
  onInspectAddress?: (address: number) => void;
}) {
  if (!target) return null;
  if (target.objectId) {
    return onSelectObject
      ? <button type="button" className="machine-v2-link" onClick={() => onSelectObject(target)} title={`Select object ${target.objectId}`}>{target.objectId}</button>
      : <span>{target.objectId}</span>;
  }
  if (target.address === undefined) return null;
  if (onInspectAddress) {
    return <AddressLink address={target.address} subject="object address" onInspectAddress={onInspectAddress} />;
  }
  return onSelectObject
    ? <button type="button" className="machine-v2-link" onClick={() => onSelectObject(target)} title={`Select object ${formatAddress(target.address)}`}>{formatAddress(target.address)}</button>
    : <span>{formatAddress(target.address)}</span>;
}

function changeTarget(change: LuaChange): ObjectSelectionTarget | null {
  if (change.objectId) return { objectId: change.objectId };
  if ((change.kind === "object" || change.kind === "free" || change.kind === "allocation")
    && typeof change.subject === "number") {
    return { address: change.subject };
  }
  return null;
}

function registerTarget(change: LuaChange): number | undefined {
  if (typeof change.register === "number") return change.register;
  if (change.kind === "register" || change.kind === "binding") return parseRegisterNumber(change.subject);
  return undefined;
}

export function OperationPane({
  transition,
  causality,
  nextInstruction,
  protoNames,
  isLive,
  liveTransitionId,
  onReturnToLive,
  onSelectRegister,
  onPinWatch,
  onSelectObject,
  onInspectAddress,
  onSelectPc,
  onOpenCImplementation,
  cImplementationLabel,
  staticEffects,
  unavailableReason,
  className,
}: OperationPaneProps) {
  const outcome = describeTransitionOutcome(transition);
  const successor = describeTransitionSuccessor(transition, { live: nextInstruction, protoNames });
  const branches = describeBranches(transition);
  const live = isLive ?? (transition && liveTransitionId
    ? transition.id === liveTransitionId
    : !liveTransitionId);
  const terminal = outcome.phase === "terminal";
  const inProgress = outcome.phase === "in-progress";
  const cursors = nextInstruction && (nextInstruction.label || nextInstruction.pc !== undefined && nextInstruction.pc !== null)
    ? nextInstruction
    : null;
  const cursorLabel = cursors
    ? cursors.label || [
      cursors.opcode || null,
      cursors.pc !== undefined && cursors.pc !== null ? `PC ${cursors.pc}` : null,
      cursors.line !== undefined && cursors.line !== null ? `line ${cursors.line}` : null,
      cursors.proto !== undefined && cursors.proto !== null
        ? protoNames?.[cursors.proto] ?? `proto ${cursors.proto}`
        : null,
    ].filter(Boolean).join(" · ") || "position unavailable"
    : null;
  const changeGroup = transition ? groupChangesForTransition(transition) : null;
  const changes = changeGroup?.changes ?? [];
  const hasStaticWrites = staticEffects !== undefined && staticEffects !== null && Array.isArray(staticEffects.writes);

  const cButton = <button
    type="button"
    className="machine-v2-button"
    onClick={onOpenCImplementation}
    disabled={!onOpenCImplementation}
    title={onOpenCImplementation ? "Open the captured C implementation for this operation" : "C implementation callback was not supplied"}
  >
    C implementation{cImplementationLabel ? ` · ${cImplementationLabel}` : ""}
  </button>;

  return <section className={`machine-v2-pane machine-v2-operation ${className ?? ""}`} aria-label="Current operation" tabIndex={0}>
    <header className="machine-v2-pane-head">
      <div className="machine-v2-pane-title">
        <h2>Current operation</h2>
        <span className={`machine-v2-badge ${live ? "machine-v2-badge-live" : "machine-v2-badge-selected"}`}>
          {live ? "live" : "selected · inspection"}
        </span>
      </div>
      <div className="machine-v2-pane-actions">
        {!live && onReturnToLive && <button type="button" className="machine-v2-button" onClick={onReturnToLive}>Return to execution</button>}
      </div>
    </header>

    <div className="machine-v2-pane-body">
      {causality && <details className="machine-v2-section machine-v2-causality">
        <summary className="machine-v2-section-head"><h3>Value causality</h3><span className={`machine-v2-badge ${causality.available ? "machine-v2-badge-observed" : "machine-v2-badge-unavailable"}`}>{causality.label}</span></summary>
        <p className="machine-v2-description">{causality.writeMessage}</p>
        {causality.currentValueText && <div className="machine-v2-causality-value">
          <span className="machine-v2-kicker">Current value</span>
          <code>{causality.currentValueText}</code>
          <span className="machine-v2-muted">{causality.currentValueSource ?? causality.scopeLabel ?? "Current value source unavailable"}</span>
        </div>}
        {causality.lastWrite && <div className="machine-v2-causality-value">
          <span className="machine-v2-kicker">Last observed write · step {causality.lastWrite.step ?? "—"}</span>
          <span>{causality.lastWrite.label}</span>
          <code>{causality.lastWrite.arrow}</code>
        </div>}
        {causality.comparison && <div className="machine-v2-causality-value">
          <span className="machine-v2-kicker">{causality.comparison.label ?? "Recorded before / after"}</span>
          <code>{causality.comparison.before} → {causality.comparison.after}</code>
        </div>}
        {causality.aliases?.length ? <p className="machine-v2-description">
          Current aliases: {causality.aliases.join(", ")}
        </p> : null}
        {causality.distinction && <p className="machine-v2-muted">{causality.distinction}</p>}
        {causality.recentWrites && causality.recentWrites.length > 1 && <ol className="machine-v2-causality-history" aria-label="Recent observed writes">
          {causality.recentWrites.map((write, index) => <li key={`${write.step ?? "unknown"}-${index}`}>
            <span>step {write.step ?? "—"} · {write.category} · {write.label}</span>
            <code>{write.arrow}</code>
          </li>)}
        </ol>}
        {causality.historyStatus && <p className="machine-v2-muted">{causality.historyStatus}</p>}
      </details>}
      {!live && <div className="machine-v2-notice machine-v2-notice-selected" role="status">
        Viewing a selected historical transition. Execution position is unchanged; use Return to execution to follow live state.
      </div>}

      <section className="machine-v2-section machine-v2-next-instruction" aria-label="Next instruction">
        <div className="machine-v2-section-head">
          <h3>Next instruction</h3>
          <span className="machine-v2-badge machine-v2-badge-live">current cursor</span>
        </div>
        {terminal ? <p className="machine-v2-empty" role="status">No next instruction — the run is in a terminal state.</p>
          : cursorLabel ? <div className="machine-v2-cursor-row">
            {cursors!.pc !== undefined && cursors!.pc !== null && onSelectPc
              ? <button
                type="button"
                className="machine-v2-link machine-v2-cursor-value"
                onClick={() => onSelectPc({ proto: cursors!.proto ?? null, pc: cursors!.pc! })}
              >{cursorLabel}</button>
              : <strong className="machine-v2-cursor-value">{cursorLabel}</strong>}
            {cursors!.line !== undefined && cursors!.line !== null && !cursorLabel.includes("line ")
              ? <span className="machine-v2-muted">line {cursors!.line}</span>
              : null}
            {cursors!.description ? <span className="machine-v2-description">{cursors!.description}</span> : null}
          </div>
          : <p className="machine-v2-empty" role="status">Unavailable — no current next instruction was supplied.</p>}
      </section>

      {transition ? <section className="machine-v2-section" aria-label="Last observed transition">
        <div className="machine-v2-section-head">
          <h3>{live ? "Last observed transition" : "Selected transition"}</h3>
          <span className={`machine-v2-badge machine-v2-outcome-badge machine-v2-outcome-${outcome.outcome}`}>{outcome.label}</span>
          <span className="machine-v2-muted machine-v2-meta">
            {transition.kind} · step {transition.fromStep} → {transition.toStep}
          </span>
        </div>

        <div className="machine-v2-op-identity">
          <code className="machine-v2-opcode">{transition.opcode ?? transition.kind}</code>
          {transition.line !== null && transition.line !== undefined
            ? <span>line {transition.line}</span>
            : null}
        </div>

        <div className={`machine-v2-outcome machine-v2-outcome-card-${outcome.outcome}`} role="status">
          <span>{outcome.detail}</span>
          {inProgress && <span className="machine-v2-badge machine-v2-badge-warn">in progress · effects not complete</span>}
        </div>

        {changes.length ? <div className="machine-v2-subsection">
          <div className="machine-v2-subhead"><h4>Observed change</h4><span className="machine-v2-badge machine-v2-badge-observed-write">{inProgress ? "observed so far" : "observed"}</span></div>
          <ol className="machine-v2-change-list">{changes.map((change, index) => {
            const register = registerTarget(change);
            const target = changeTarget(change);
            return <li className="machine-v2-change-row machine-v2-change-write" key={`summary-${change.id}-${index}`}>
              <span className="machine-v2-change-kind">{changeKindLabel(change.kind)}</span>
              <div className="machine-v2-change-main">
                <span className="machine-v2-change-label"><AddressText text={change.label} onInspectAddress={onInspectAddress} /></span>
                <span className="machine-v2-change-subject">
                  {register !== undefined ? (onSelectRegister ? <button type="button" className="machine-v2-link" onClick={() => onSelectRegister(register)}>R{register}</button> : <span>R{register}</span>) : null}
                  <ObjectTargetControl target={target} onSelectObject={onSelectObject} onInspectAddress={onInspectAddress} />
                </span>
                <span className="machine-v2-change-values"><ObservedValue value={change.before} onInspectAddress={onInspectAddress} /> <span aria-hidden="true">→</span> <ObservedValue value={change.after} onInspectAddress={onInspectAddress} /></span>
              </div>
            </li>;
          })}</ol>
        </div> : <p className="machine-v2-empty" role="status">{inProgress ? "No effects have been observed yet — the operation is still in progress." : terminal ? "No changes were recorded for the terminal transition." : "No observed changes were recorded for this transition."}</p>}

        <details className="machine-v2-subsection">
          <summary className="machine-v2-subhead"><h4>Operands, decode &amp; execution details</h4></summary>
          {transition.word !== null && transition.word !== undefined ? <p><span className="machine-v2-kicker">Raw instruction</span> <code>0x{transition.word.toString(16).padStart(8, "0")}</code></p> : null}
          {transition.pc !== null && transition.pc !== undefined ? <p>PC {transition.pc}</p> : null}
          {transition.activation ? <p>Activation: {transition.activation}</p> : null}
          {transition.proto !== null && transition.proto !== undefined ? <p>{protoNames?.[transition.proto] ?? `proto ${transition.proto}`}</p> : null}
          {transition.eventHooks?.length ? <p>Hooks: {transition.eventHooks.join(", ")}</p> : null}
          {transition.description && <p className="machine-v2-description"><AddressText text={transition.description} onInspectAddress={onInspectAddress} /></p>}
        <div className="machine-v2-subsection">
          <div className="machine-v2-subhead">
            <h4>Observed operands</h4>
            <span className="machine-v2-badge machine-v2-badge-observed-read">observed inputs</span>
          </div>
          {transition.operands?.length ? <ol className="machine-v2-operand-list">
            {transition.operands.map((operand, index) => <li className="machine-v2-operand-row" key={`${operand.label}-${operand.register ?? "noreg"}-${index}`}>
              <span className="machine-v2-operand-label">{operand.label}</span>
              {operand.register !== undefined && operand.register !== null ? (
                <span className="machine-v2-operand-register">
                {onSelectRegister
                  ? <button
                    type="button"
                    className="machine-v2-link machine-v2-register-link"
                    onClick={() => onSelectRegister(operand.register!)}
                    title="Select this register"
                  >R{operand.register}</button>
                  : <span className="machine-v2-register-tag">R{operand.register}</span>
                }
                {onPinWatch && transition.frameAddress !== undefined && transition.frameAddress !== null
                  ? <button type="button" className="machine-v2-button" title={`Pin register R${operand.register} from this frame`} aria-label={`Pin register R${operand.register} from this frame`} onClick={(event) => { event.stopPropagation(); onPinWatch({ kind: "register", register: operand.register!, frameAddress: transition.frameAddress!, activation: transition.activation ?? undefined, proto: transition.proto ?? undefined }); }}>Pin</button>
                  : null}
                </span>
              ) : <span className="machine-v2-muted">not a register</span>}
              <span className="machine-v2-chip machine-v2-chip-observed-read">
                <LinkedValue value={operand.value} onSelectObject={onSelectObject} onInspectAddress={onInspectAddress} />
              </span>
            </li>)}
          </ol> : <p className="machine-v2-empty" role="status">No typed operands were captured for this transition.</p>}
        </div>

        <div className="machine-v2-subsection">
          <div className="machine-v2-subhead">
            <h4>Possible destination</h4>
            <span className="machine-v2-badge machine-v2-badge-possible">static decode · unverified</span>
          </div>
          {staticEffects ? <>
            {hasStaticWrites && staticEffects.writes!.length > 0
              ? <ul className="machine-v2-possible-list">
                {staticEffects.writes!.map((effect, index) => <li className="machine-v2-possible-row" key={`${effect.label}-${index}`}>
                  <span className="machine-v2-badge machine-v2-badge-possible">possible write</span>
                  <span>{effect.label}</span>
                  {effect.register !== undefined ? (
                    onSelectRegister
                      ? <button type="button" className="machine-v2-link" onClick={() => onSelectRegister(effect.register!)}>R{effect.register}</button>
                      : <span>R{effect.register}</span>
                  ) : null}
                  {effect.objectId || effect.objectAddress !== undefined ? (
                    <ObjectTargetControl
                      target={{ objectId: effect.objectId, address: effect.objectAddress }}
                      onSelectObject={onSelectObject}
                      onInspectAddress={onInspectAddress}
                    />
                  ) : null}
                  {effect.note ? <span className="machine-v2-muted">{effect.note}</span> : null}
                </li>)}
              </ul>
              : <p className="machine-v2-empty">No destination is implied by the supplied static decode.</p>}
            {staticEffects.reads?.length ? <div className="machine-v2-possible-reads">
              <span className="machine-v2-muted">Possible reads (unverified):</span>
              {staticEffects.reads.map((effect, index) => <span className="machine-v2-possible-row" key={`${effect.label}-${index}`}>
                {effect.label}{effect.register !== undefined ? ` R${effect.register}` : ""}
              </span>)}
            </div> : null}
            {staticEffects.note ? <p className="machine-v2-note">{staticEffects.note}</p> : null}
            {staticEffects.source ? <p className="machine-v2-muted">Decoded from: {staticEffects.source}</p> : null}
          </> : <p className="machine-v2-empty" role="status">Possible destination unavailable — no static decode was supplied. Only observed writes below are verified.</p>}
        </div>

        <div className="machine-v2-subsection">
          <div className="machine-v2-subhead">
            <h4>{transition.kind === "line" || transition.kind === "run" ? "Constituent changes · execution order" : "Observed writes and changes"}</h4>
            <span className={`machine-v2-badge ${inProgress ? "machine-v2-badge-warn" : "machine-v2-badge-observed-write"}`}>
              {inProgress ? "observed so far" : "observed"}
            </span>
          </div>
          {changeGroup && (transition.kind === "line" || transition.kind === "run")
            ? <p className="machine-v2-group-title">{changeGroup.title}</p>
            : null}
          {changes.length ? <ol className="machine-v2-change-list">
            {changes.map((change, index) => {
              const target = changeTarget(change);
              const register = registerTarget(change);
              const isWrite = change.kind === "register" || change.kind === "upvalue" || change.kind === "object" || change.kind === "binding";
              return <li
                className={`machine-v2-change-row ${isWrite ? "machine-v2-change-write" : `machine-v2-change-${change.kind}`}`}
                key={`${change.id}-${index}`}
              >
                <span className="machine-v2-change-order" aria-label={`Change ${index + 1} of ${changes.length}`}>{index + 1}</span>
                <span className="machine-v2-badge machine-v2-change-kind">{changeKindLabel(change.kind)}</span>
                <div className="machine-v2-change-main">
                  <span className="machine-v2-change-label"><AddressText text={change.label} onInspectAddress={onInspectAddress} /></span>
                  <span className="machine-v2-change-subject">
                    {register !== undefined ? (
                      onSelectRegister
                        ? <button type="button" className="machine-v2-link" onClick={() => onSelectRegister(register)}>R{register}</button>
                        : <span>R{register}</span>
                    ) : null}
                    <ObjectTargetControl target={target} onSelectObject={onSelectObject} onInspectAddress={onInspectAddress} />
                    {register === undefined && !target ? <span><AddressText text={formatSubject(change.subject)} onInspectAddress={onInspectAddress} /></span> : null}
                    {change.local ? <span className="machine-v2-muted">local {change.local}</span> : null}
                    {onPinWatch && change.frameAddress !== undefined && change.frameAddress !== null && register !== undefined
                      ? <button type="button" className="machine-v2-button" title={`Pin register R${register} from this frame`} aria-label={`Pin register R${register} from this frame`} onClick={(event) => { event.stopPropagation(); onPinWatch({ kind: "register", register, frameAddress: change.frameAddress!, activation: change.activation ?? transition.activation ?? undefined, proto: transition.proto ?? undefined }); }}>Pin register</button>
                      : null}
                    {onPinWatch && change.frameAddress !== undefined && change.frameAddress !== null && change.local
                      ? <button type="button" className="machine-v2-button" title={`Pin local ${change.local} from this frame`} aria-label={`Pin local ${change.local} from this frame`} onClick={(event) => { event.stopPropagation(); onPinWatch({ kind: "local", local: change.local!, frameAddress: change.frameAddress!, activation: change.activation ?? transition.activation ?? undefined, proto: transition.proto ?? undefined }); }}>Pin local</button>
                      : null}
                    {change.field !== undefined ? <span className="machine-v2-muted">field {change.field}</span> : null}
                  </span>
                  <span className="machine-v2-change-values"><ObservedValue value={change.before} onInspectAddress={onInspectAddress} /> <span aria-hidden="true">→</span> <ObservedValue value={change.after} onInspectAddress={onInspectAddress} /></span>
                  {!change.before && !change.after ? <span className="machine-v2-muted">{formatChangeArrow(change)}</span> : null}
                </div>
                {change.activation || change.frameAddress !== undefined ? <span className="machine-v2-change-scope">
                  {change.activation ?? ""}
                  {change.activation && change.frameAddress !== undefined ? " · " : ""}
                  {change.frameAddress !== undefined
                    ? <AddressLink address={change.frameAddress} subject="frame" onInspectAddress={onInspectAddress}>frame {formatAddress(change.frameAddress)}</AddressLink>
                    : null}
                </span> : null}
              </li>;
            })}
          </ol> : <p className="machine-v2-empty" role="status">
            {inProgress ? "No effects have been observed yet — the operation is still in progress."
              : terminal ? "No changes were recorded for the terminal transition."
                : "No observed changes were recorded for this transition."}
          </p>}
        </div>

        <div className="machine-v2-subsection">
          <div className="machine-v2-subhead">
            <h4>Successor</h4>
            <span className={`machine-v2-badge ${successor.observedVerified ? "machine-v2-badge-observed" : inProgress ? "machine-v2-badge-warn" : "machine-v2-badge-unavailable"}`}>
              {successor.observedVerified ? "observed" : inProgress ? "pending" : "unavailable"}
            </span>
          </div>
          <div className="machine-v2-successor-grid">
            <div className="machine-v2-successor-block">
              <span className="machine-v2-kicker">Observed successor</span>
              {successor.observed ? (
                onSelectPc
                  ? <button
                    type="button"
                    className="machine-v2-link"
                    onClick={() => onSelectPc({ proto: successor.observed!.proto, pc: successor.observed!.pc! })}
                  >{successor.observed.label}</button>
                  : <strong>{successor.observed.label}</strong>
              ) : <span className="machine-v2-muted">{successor.observedLabel}</span>}
            </div>
            <div className="machine-v2-successor-block">
              <span className="machine-v2-kicker">Current cursor</span>
              <span className={successor.differsFromCurrent ? "machine-v2-differs" : undefined}>{successor.currentLabel}</span>
            </div>
          </div>
          {successor.note && <p className="machine-v2-note">{successor.note}</p>}
          {successor.differsFromCurrent === true && <p className="machine-v2-notice machine-v2-notice-selected" role="status">
            Observed successor differs from the current live cursor. This is historical comparison only; execution is unchanged.
          </p>}

          <div className="machine-v2-subhead machine-v2-subhead-spaced">
            <h5>Skipped instructions</h5>
            <span className="machine-v2-badge machine-v2-badge-skipped">{successor.skipped.length} skipped</span>
          </div>
          {successor.skipped.length ? <ul className="machine-v2-skipped-list">
            {successor.skipped.map((item, index) => <li key={`${item.pc}-${item.opcode}-${index}`}>
              <span className="machine-v2-badge machine-v2-badge-skipped">skipped</span>
              {onSelectPc
                ? <button type="button" className="machine-v2-link" onClick={() => onSelectPc({ proto: item.proto, pc: item.pc })}>{item.label}</button>
                : <span>{item.label}</span>}
            </li>)}
          </ul> : <p className="machine-v2-empty">
            {inProgress ? "Skipped instructions are not yet observed while the operation is in progress." : "No skipped instructions were recorded for this transition."}
          </p>}
        </div>

        <div className="machine-v2-subsection">
          <div className="machine-v2-subhead">
            <h4>Branch path</h4>
            <span className="machine-v2-muted">{branches.length} recorded</span>
          </div>
          {branches.length ? <ul className="machine-v2-branch-list">
            {branches.map((branch, index) => <li className={`machine-v2-branch-row machine-v2-branch-${branch.outcome}`} key={`${branch.label}-${index}`}>
              <span className={`machine-v2-badge machine-v2-branch-badge-${branch.outcome}`}>{branch.outcomeLabel}</span>
              <span className="machine-v2-branch-label">{branch.label}</span>
              {branch.detail ? <span className="machine-v2-muted">{branch.detail}</span> : null}
              {branch.source ? <code className="machine-v2-branch-source">{branch.source}</code> : null}
            </li>)}
          </ul> : <p className="machine-v2-empty">
            {inProgress ? "Branch outcomes pending — the operation is in progress." : "No branch outcomes were recorded for this transition."}
          </p>}
        </div>
        </details>
        {onOpenCImplementation && <details className="machine-v2-subsection">
          <summary className="machine-v2-subhead"><h4>C implementation</h4></summary>
          {cButton}
        </details>}
      </section>
      : <div className="machine-v2-empty machine-v2-empty-card" role="status">
        <strong>Operation unavailable</strong>
        <p>{unavailableReason || "No transition has been observed yet. Step the VM to record an operation."}</p>
      </div>}
    </div>
  </section>;
}
