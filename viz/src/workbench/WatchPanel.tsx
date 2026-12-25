import { useState, type FormEvent } from "react";
import type { LuaChange, LuaWatch } from "../worker/protocol";
import {
  formatChangeArrow,
  isWatchTerminal,
  parseRegisterNumber,
  resolveWatchDisplay,
  watchKey,
  watchMatchLabel,
  watchStatusLabel,
  type WatchEntry,
  type WatchStatus,
} from "../engine/machineModel";
import "../machine.css";

export type { WatchEntry, WatchStatus, WatchMatch, WatchMatchKind } from "../engine/machineModel";

export type WatchPanelProps = {
  entries: WatchEntry[];
  /** Optional observed changes used to evaluate matches when entries do not supply them. */
  changes?: LuaChange[] | null;
  unavailable?: boolean | string;
  selectedWatchId?: string;
  busyWatchId?: string | null;
  onAddWatch?: (watch: LuaWatch) => void;
  onRemoveWatch?: (watch: LuaWatch, id: string) => void;
  onRunUntilChanged?: (watch: LuaWatch, id: string) => void;
  onCancelRun?: (watch: LuaWatch, id: string) => void;
  onSelectMatch?: (change: LuaChange, watch: LuaWatch) => void;
  onSelectWatch?: (watch: LuaWatch, id: string) => void;
  defaultAddKind?: LuaWatch["kind"];
  className?: string;
};

function parseOptionalInt(raw: string): { ok: boolean; value?: number } {
  const text = raw.trim();
  if (!text) return { ok: true };
  const value = /^0x[0-9a-f]+$/i.test(text) ? Number.parseInt(text, 16) : Number(text);
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) return { ok: false };
  return { ok: true, value };
}

function parseIntegerText(raw: string): { ok: boolean; value?: number } {
  const text = raw.trim();
  if (!text) return { ok: true };
  const value = /^[+-]?0x[0-9a-f]+$/i.test(text)
    ? Number.parseInt(text.replace(/^\+/, ""), 16)
    : /^[+-]?\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isFinite(value) || !Number.isInteger(value)) return { ok: false };
  return { ok: true, value };
}

function statusCopy(status: WatchStatus, detail?: string): string | undefined {
  if (detail) return detail;
  if (status === "scope-exited") return "Scope exited — this binding is no longer live at the current position.";
  if (status === "freed") return "Object freed — the watched object was reclaimed.";
  if (status === "unavailable") return "Status unavailable from the supplied model adapter.";
  return undefined;
}

export function WatchPanel({
  entries,
  changes,
  unavailable,
  selectedWatchId,
  busyWatchId,
  onAddWatch,
  onRemoveWatch,
  onRunUntilChanged,
  onCancelRun,
  onSelectMatch,
  onSelectWatch,
  defaultAddKind = "register",
  className,
}: WatchPanelProps) {
  const unavailableText = typeof unavailable === "string"
    ? unavailable
    : unavailable
      ? "Watch data is unavailable at this position."
      : undefined;
  const [addOpen, setAddOpen] = useState(entries.length === 0);
  const [kind, setKind] = useState<LuaWatch["kind"]>(defaultAddKind);
  const [registerInput, setRegisterInput] = useState("0");
  const [localInput, setLocalInput] = useState("");
  const [objectIdInput, setObjectIdInput] = useState("");
  const [objectAddressInput, setObjectAddressInput] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [keyType, setKeyType] = useState<"string" | "integer">("string");
  const [labelInput, setLabelInput] = useState("");
  const [activationInput, setActivationInput] = useState("");
  const [frameInput, setFrameInput] = useState("");
  const [threadInput, setThreadInput] = useState("");
  const [protoInput, setProtoInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const disabledByData = Boolean(unavailableText);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!onAddWatch || disabledByData) return;
    setFormError(null);
    const watch: LuaWatch = { kind };
    if (labelInput.trim()) watch.label = labelInput.trim();
    if (activationInput.trim()) watch.activation = activationInput.trim();
    const frame = parseOptionalInt(frameInput);
    if (!frame.ok) { setFormError("Frame address must be a non-negative integer or 0x hex value."); return; }
    if (frame.value !== undefined) watch.frameAddress = frame.value;
    const thread = parseOptionalInt(threadInput);
    if (!thread.ok) { setFormError("Thread must be a non-negative integer."); return; }
    if (thread.value !== undefined) watch.thread = thread.value;
    const proto = parseOptionalInt(protoInput);
    if (!proto.ok) { setFormError("Proto must be a non-negative integer."); return; }
    if (proto.value !== undefined) watch.proto = proto.value;

    if (kind === "register") {
      const register = parseRegisterNumber(registerInput);
      if (register === undefined) { setFormError("Enter a register index such as 0 or R0."); return; }
      watch.register = register;
    } else if (kind === "local" || kind === "upvalue") {
      if (!localInput.trim()) { setFormError(`Enter a ${kind === "local" ? "local" : "upvalue"} name.`); return; }
      watch.local = localInput.trim();
    } else if (kind === "field") {
      if (!objectIdInput.trim() && !objectAddressInput.trim()) {
        setFormError("Enter an object id or address for the field watch.");
        return;
      }
      if (objectIdInput.trim()) watch.objectId = objectIdInput.trim();
      const address = parseOptionalInt(objectAddressInput);
      if (!address.ok) { setFormError("Object address must be a non-negative integer or 0x hex value."); return; }
      if (address.value !== undefined) watch.objectAddress = address.value;
      if (!keyInput.trim()) { setFormError("Enter the table field key."); return; }
      if (keyType === "integer") {
        const parsed = parseIntegerText(keyInput);
        if (!parsed.ok || parsed.value === undefined) { setFormError("Integer field key must be an integer."); return; }
        watch.key = parsed.value;
      } else {
        watch.key = keyInput;
      }
    }
    const id = watchKey(watch);
    if (entries.some((entry) => (entry.id ?? watchKey(entry.watch)) === id)) {
      setFormError("This watch is already pinned.");
      return;
    }
    onAddWatch(watch);
    setLocalInput("");
    setObjectIdInput("");
    setObjectAddressInput("");
    setKeyInput("");
    setLabelInput("");
  };

  return <section className={`machine-v2-watches ${className ?? ""}`} aria-label="Watches">
    {unavailableText && <div className="machine-v2-notice machine-v2-notice-warn" role="status">Unavailable — {unavailableText}</div>}
    {onAddWatch && <details
      className="machine-v2-watch-add"
      open={addOpen}
      onToggle={(event) => setAddOpen(event.currentTarget.open)}
    >
      <summary>Pin a watch</summary>
      <form className="machine-v2-watch-form" onSubmit={submit} aria-label="Add watch">
        <label className="machine-v2-field">
          <span>Kind</span>
          <select value={kind} onChange={(event) => { setKind(event.target.value as LuaWatch["kind"]); setFormError(null); }} disabled={disabledByData}>
            <option value="register">Register</option>
            <option value="local">Local</option>
            <option value="upvalue">Upvalue</option>
            <option value="field">Object / table field</option>
          </select>
        </label>
        {kind === "register" && <label className="machine-v2-field">
          <span>Register</span>
          <input value={registerInput} onChange={(event) => setRegisterInput(event.target.value)} placeholder="R0 or 0" disabled={disabledByData} />
        </label>}
        {(kind === "local" || kind === "upvalue") && <label className="machine-v2-field">
          <span>{kind === "local" ? "Local name" : "Upvalue name"}</span>
          <input value={localInput} onChange={(event) => setLocalInput(event.target.value)} placeholder="a" disabled={disabledByData} />
        </label>}
        {kind === "field" && <>
          <label className="machine-v2-field">
            <span>Object id</span>
            <input value={objectIdInput} onChange={(event) => setObjectIdInput(event.target.value)} placeholder="object id" disabled={disabledByData} />
          </label>
          <label className="machine-v2-field">
            <span>Object address (optional)</span>
            <input value={objectAddressInput} onChange={(event) => setObjectAddressInput(event.target.value)} placeholder="0x..." disabled={disabledByData} />
          </label>
          <label className="machine-v2-field">
            <span>Field key</span>
            <input value={keyInput} onChange={(event) => setKeyInput(event.target.value)} placeholder="x" disabled={disabledByData} />
          </label>
          <label className="machine-v2-field">
            <span>Key type</span>
            <select value={keyType} onChange={(event) => setKeyType(event.target.value as "string" | "integer")} disabled={disabledByData}>
              <option value="string">string</option>
              <option value="integer">integer</option>
            </select>
          </label>
        </>}
        <label className="machine-v2-field">
          <span>Label (optional)</span>
          <input value={labelInput} onChange={(event) => setLabelInput(event.target.value)} placeholder="friendly name" disabled={disabledByData} />
        </label>
        <details className="machine-v2-watch-scope">
          <summary>Scope qualifiers (optional)</summary>
          <div className="machine-v2-watch-scope-grid">
            <label className="machine-v2-field">
              <span>Activation</span>
              <input value={activationInput} onChange={(event) => setActivationInput(event.target.value)} placeholder="main chunk" disabled={disabledByData} />
            </label>
            <label className="machine-v2-field">
              <span>Frame address</span>
              <input value={frameInput} onChange={(event) => setFrameInput(event.target.value)} placeholder="0x..." disabled={disabledByData} />
            </label>
            <label className="machine-v2-field">
              <span>Thread</span>
              <input value={threadInput} onChange={(event) => setThreadInput(event.target.value)} placeholder="0" disabled={disabledByData} />
            </label>
            <label className="machine-v2-field">
              <span>Proto</span>
              <input value={protoInput} onChange={(event) => setProtoInput(event.target.value)} placeholder="address" disabled={disabledByData} />
            </label>
          </div>
        </details>
        {formError && <p className="machine-v2-form-error" role="alert">{formError}</p>}
        <div className="machine-v2-form-actions">
          <button type="submit" className="machine-v2-button machine-v2-button-primary" disabled={disabledByData}>Add watch</button>
          <span className="machine-v2-muted">Watch inspection never invokes Lua code or keeps an object alive.</span>
        </div>
      </form>
    </details>}

    {entries.length === 0 ? <div className="machine-v2-empty" role="status">
      <strong>No watches pinned</strong>
      <p>{onAddWatch ? "Pin a register, local, upvalue or object field to follow its observed history." : "No watches pinned and no add callback was supplied."}</p>
    </div> : <ul className="machine-v2-watch-list">
      {entries.map((entry) => {
        const display = resolveWatchDisplay(entry, changes);
        const terminal = isWatchTerminal(display.status);
        const busy = busyWatchId === display.id;
        const selected = selectedWatchId === display.id;
        const statusDetail = statusCopy(display.status, display.statusDetail);
        const unclassifiedLast = display.lastChange && !display.last
          ? display.lastChange
          : undefined;
        const runDisabled = !onRunUntilChanged || disabledByData || terminal || busy;
        const runTitle = !onRunUntilChanged
          ? "Run-until-changed callback was not supplied"
          : disabledByData
            ? "Unavailable at this position"
            : terminal
              ? `Watch is ${display.statusLabel}`
              : busy
                ? "Already running until changed"
                : "Run execution until this watch changes";
        return <li
          className={`machine-v2-watch-row machine-v2-watch-status-${display.status} ${selected ? "machine-v2-watch-selected" : ""}`}
          key={display.id}
        >
          <div className="machine-v2-watch-head">
            <div className="machine-v2-watch-title">
              <strong>{display.label}</strong>
              <span className="machine-v2-muted">{display.target}</span>
            </div>
            <span className={`machine-v2-badge machine-v2-watch-status-badge machine-v2-watch-status-badge-${display.status}`}>
              {display.statusLabel}
            </span>
            <div className="machine-v2-watch-actions">
              {onSelectWatch && <button type="button" className="machine-v2-button" onClick={() => onSelectWatch(entry.watch, display.id)}>Select</button>}
              <button
                type="button"
                className="machine-v2-button"
                onClick={() => onRunUntilChanged?.(entry.watch, display.id)}
                disabled={runDisabled}
                title={runTitle}
              >{busy ? "Running until changed…" : "Run until changed"}</button>
              {busy && onCancelRun && <button type="button" className="machine-v2-button" onClick={() => onCancelRun(entry.watch, display.id)}>Cancel</button>}
              <button
                type="button"
                className="machine-v2-button"
                onClick={() => onRemoveWatch?.(entry.watch, display.id)}
                disabled={!onRemoveWatch}
                title={onRemoveWatch ? "Remove watch" : "Remove callback was not supplied"}
              >Remove</button>
            </div>
          </div>
          {statusDetail && <p className={`machine-v2-watch-status-detail machine-v2-watch-status-detail-${display.status}`}>{statusDetail}</p>}
          {display.last && display.lastChange && <button
            type="button"
            className="machine-v2-watch-last"
            onClick={() => onSelectMatch?.(display.last!.change, entry.watch)}
            disabled={!onSelectMatch}
            title={onSelectMatch ? "Jump to this recorded change" : "Change selection callback was not supplied"}
          >
            <span className="machine-v2-badge machine-v2-watch-match-label">{watchMatchLabel(display.last.match)}</span>
            <span className="machine-v2-watch-last-label">{display.lastChange.label}</span>
            <span className="machine-v2-value-typed">{formatChangeArrow(display.lastChange)}</span>
          </button>}
          {unclassifiedLast && <div className="machine-v2-watch-last machine-v2-watch-last-unclassified">
            <span className="machine-v2-badge">observed change</span>
            <span>{unclassifiedLast.label}</span>
            <span className="machine-v2-value-typed">{formatChangeArrow(unclassifiedLast)}</span>
          </div>}
          {display.matches.length > 1 && <div className="machine-v2-watch-history">
            <div className="machine-v2-subhead">
              <h4>Recorded history</h4>
              <span className="machine-v2-muted">{display.matches.length} match{display.matches.length === 1 ? "" : "es"}</span>
            </div>
            <ul className="machine-v2-watch-history-list">
              {display.matches.map((item, index) => <li key={`${item.change.id}-${index}`}>
                <button
                  type="button"
                  className="machine-v2-watch-history-row"
                  onClick={() => onSelectMatch?.(item.change, entry.watch)}
                  disabled={!onSelectMatch}
                  title={onSelectMatch ? "Jump to this recorded change" : "Change selection callback was not supplied"}
                >
                  <span className="machine-v2-badge machine-v2-watch-match-label">{watchMatchLabel(item.match)}</span>
                  <span>{item.change.label}</span>
                  <span className="machine-v2-value-typed">{formatChangeArrow(item.change)}</span>
                </button>
              </li>)}
            </ul>
          </div>}
          {!display.last && !unclassifiedLast && display.matches.length === 0 && <p className="machine-v2-watch-no-change" role="status">
            {display.status === "scope-exited"
              ? "No further observations — the scope exited."
              : display.status === "freed"
                ? "No further observations — the watched object was freed."
                : "No recorded change matches this watch."}
          </p>}
        </li>;
      })}
    </ul>}
  </section>;
}
