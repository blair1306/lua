import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { LuaBlock, LuaChange, LuaObjectInspection, LuaObjectRef, LuaObservedValue, LuaProto, LuaSnapshot, LuaTrace } from "../worker/protocol";
import {
  buildObjectReferenceGraph,
  changeKindLabel,
  changesForObject,
  deriveObjectEvidence,
  describeRootPath,
  findBlockForAddress,
  formatAddress,
  formatChangeArrow,
  formatObservedValue,
  type ObjectGraphEdge,
  type ObjectGraphNode,
  type ObjectReferenceGraph,
  type ObjectSelectionTarget,
} from "../engine/machineModel";
import { addressButtonTitle, parseLuaAddress, splitAddressText } from "../engine/referenceTargets";
import "../machine.css";
import type { PinWatchRequest } from "./OperationPane";

export type { ObjectSelectionTarget, ObjectReferenceGraph, ObjectGraphNode, ObjectGraphEdge } from "../engine/machineModel";

export type ObjectPaneProps = {
  inspection?: LuaObjectInspection | null;
  selectedObjectId?: string | null;
  /** Stable cross-pane selection identity. A matching object ID or address is highlighted. */
  highlightedTarget?: ObjectSelectionTarget | null;
  snapshot?: LuaSnapshot | null;
  proto?: LuaProto | null;
  blocks?: LuaBlock[] | null;
  /** Last-step observed changes; null/undefined means unavailable. */
  changes?: LuaChange[] | null;
  /** Whether changes describe the live step or a selected historical transition. */
  changeContext?: "live-step" | "selected-transition";
  traces?: LuaTrace[] | null;
  /** Optional override for inspection.rootPath. */
  rootPath?: LuaObjectRef[] | null;
  /** Optional prebuilt graph; otherwise built from inspection/snapshot/proto/blocks. */
  graph?: ObjectReferenceGraph | null;
  unavailableReason?: string;
  onSelectObject?: (target: ObjectSelectionTarget) => void;
  onPinWatch?: (request: PinWatchRequest) => void;
  /** Inspect any rendered Lua address by numeric address. */
  onInspectAddress?: (address: number) => void;
  onRequestIncoming?: (target: ObjectSelectionTarget) => void;
  onRequestOutgoing?: (target: ObjectSelectionTarget) => void;
  onOpenCImplementation?: () => void;
  onReturnToExecution?: () => void;
  defaultStorage?: "logical" | "physical";
  storage?: "logical" | "physical";
  onStorageChange?: (storage: "logical" | "physical") => void;
  defaultDirection?: "neighborhood" | "outgoing" | "incoming";
  className?: string;
};

function nodeTarget(node: ObjectGraphNode): ObjectSelectionTarget {
  return { objectId: node.objectId, address: node.address };
}

function refTarget(ref: LuaObjectRef): ObjectSelectionTarget {
  return { objectId: ref.objectId, address: ref.address };
}

function entryKeyLabel(value: LuaObservedValue): string {
  if (value.tag.toLowerCase() === "string") return String(value.value);
  return formatObservedValue(value);
}

function entryMatchesChange(entry: { key: LuaObservedValue }, change: LuaChange): boolean {
  if (change.field === undefined) return false;
  const raw = String(entry.key.value);
  const formatted = formatObservedValue(entry.key);
  return change.field === raw || change.field === formatted || `[${change.field}]` === raw;
}

const ENTRY_INITIAL = 24;
const ENTRY_STEP = 24;
const EDGE_INITIAL = 16;
const EDGE_STEP = 16;
const NODE_INITIAL = 24;
const NODE_STEP = 24;

function AddressControl({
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
  if (!onInspectAddress) return <code className={className}>{label}</code>;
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
      ? <AddressControl key={`address-${index}`} address={part.address} subject={subject} onInspectAddress={onInspectAddress}>{part.text}</AddressControl>
      : part.text)}
  </span>;
}

function SelectableAddressText({
  text,
  subject,
  onInspectAddress,
  onSelect,
  selectTitle,
  pressed,
  strong,
}: {
  text: string;
  subject?: string;
  onInspectAddress?: (address: number) => void;
  onSelect?: () => void;
  selectTitle?: string;
  pressed?: boolean;
  strong?: boolean;
}) {
  const parts = splitAddressText(text);
  const hasAddress = parts.some((part) => part.kind === "address");
  if (onInspectAddress && hasAddress) {
    return <span className="machine-v2-address-text">
      {parts.map((part, index) => {
        if (part.kind === "address") {
          return <AddressControl key={`address-${index}`} address={part.address} subject={subject} onInspectAddress={onInspectAddress}>{part.text}</AddressControl>;
        }
        if (onSelect && part.text.trim()) {
          return <button
            key={`select-${index}`}
            type="button"
            className="machine-v2-link machine-v2-label-select"
            onClick={onSelect}
            aria-pressed={pressed}
            title={selectTitle}
          >{strong ? <strong>{part.text}</strong> : part.text}</button>;
        }
        return strong ? <strong key={`text-${index}`}>{part.text}</strong> : part.text;
      })}
    </span>;
  }
  const content = strong ? <strong>{text}</strong> : text;
  if (onSelect) {
    return <button
      type="button"
      className="machine-v2-link machine-v2-label-select"
      onClick={onSelect}
      aria-pressed={pressed}
      title={selectTitle}
    >{content}</button>;
  }
  return strong ? <strong>{text}</strong> : <>{text}</>;
}

function LinkedTypedValue({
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
  const text = formatObservedValue(value);
  if (onInspectAddress && parseLuaAddress(text) !== undefined) {
    return <span className="machine-v2-value-typed">
      <AddressText text={text} subject="referenced object" onInspectAddress={onInspectAddress} />
    </span>;
  }
  if (target && onSelectObject) {
    return <button
      type="button"
      className="machine-v2-link machine-v2-value-typed"
      onClick={() => onSelectObject(target)}
      title="Select referenced object"
    >{text}</button>;
  }
  return <span className="machine-v2-value-typed">{text}</span>;
}

function relationLabel(relationship: string): string {
  if (relationship === "strong") return "strong";
  if (relationship === "weak") return "weak";
  if (relationship === "ephemeron") return "ephemeron";
  if (relationship === "capture") return "capture";
  if (relationship === "metatable") return "metatable";
  if (relationship === "prototype") return "prototype";
  if (relationship === "root") return "root";
  if (relationship === "register") return "register reference";
  return relationship || "field";
}

export function ObjectPane({
  inspection,
  selectedObjectId,
  highlightedTarget,
  snapshot,
  proto,
  blocks,
  changes,
  changeContext = "live-step",
  traces,
  rootPath,
  graph: suppliedGraph,
  unavailableReason,
  onSelectObject,
  onPinWatch,
  onInspectAddress,
  onRequestIncoming,
  onRequestOutgoing,
  onOpenCImplementation,
  onReturnToExecution,
  defaultStorage = "logical",
  storage,
  onStorageChange,
  defaultDirection = "neighborhood",
  className,
}: ObjectPaneProps) {
  const [localStorageView, setLocalStorageView] = useState<"logical" | "physical">(defaultStorage);
  const storageView = storage ?? localStorageView;
  const setStorageView = onStorageChange ?? setLocalStorageView;
  const [direction, setDirection] = useState<"neighborhood" | "outgoing" | "incoming">(defaultDirection);
  const [entryLimit, setEntryLimit] = useState(ENTRY_INITIAL);
  const [outgoingLimit, setOutgoingLimit] = useState(EDGE_INITIAL);
  const [incomingLimit, setIncomingLimit] = useState(EDGE_INITIAL);
  const [nodeLimit, setNodeLimit] = useState(NODE_INITIAL);

  useEffect(() => {
    setEntryLimit(ENTRY_INITIAL);
    setOutgoingLimit(EDGE_INITIAL);
    setIncomingLimit(EDGE_INITIAL);
    setNodeLimit(NODE_INITIAL);
  }, [inspection?.objectId, inspection?.address]);

  const graph = useMemo<ObjectReferenceGraph>(() => suppliedGraph ?? buildObjectReferenceGraph({
    inspection,
    snapshot,
    proto,
    blocks,
    selectedObjectId: selectedObjectId ?? inspection?.objectId,
  }), [suppliedGraph, inspection, snapshot, proto, blocks, selectedObjectId]);

  const evidence = useMemo(() => deriveObjectEvidence(inspection, traces), [inspection, traces]);
  const relevantChanges = useMemo(() => changesForObject(changes, inspection), [changes, inspection]);
  const selectedNode = useMemo(
    () => graph.nodes.find((node) => node.id === graph.selectedNodeId),
    [graph.nodes, graph.selectedNodeId],
  );
  const nodeById = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const outgoingEdges = useMemo(
    () => graph.edges.filter((edge) => edge.direction === "outgoing" && (!selectedNode || edge.from === selectedNode.id)),
    [graph.edges, selectedNode],
  );
  const incomingEdges = useMemo(
    () => graph.edges.filter((edge) => edge.direction === "incoming" && (!selectedNode || edge.to === selectedNode.id)),
    [graph.edges, selectedNode],
  );
  const rootPathView = useMemo(() => describeRootPath(inspection, rootPath ?? undefined), [inspection, rootPath]);
  const evidenceByEntry = useMemo(() => {
    const map = new Map<number, { kind: string; text: string; nodeIndex?: number; mainPosition?: number }>();
    for (const item of evidence) {
      if (item.entryIndex === undefined) continue;
      const current = map.get(item.entryIndex);
      if (!current || item.kind === "collision" || item.kind === "displacement") {
        map.set(item.entryIndex, {
          kind: item.kind,
          text: item.detail,
          nodeIndex: item.nodeIndex,
          mainPosition: item.mainPosition,
        });
      }
    }
    return map;
  }, [evidence]);
  const changedEntries = useMemo(() => {
    if (!inspection?.entries) return new Set<number>();
    const set = new Set<number>();
    inspection.entries.forEach((entry, index) => {
      if (relevantChanges.some((change) => entryMatchesChange(entry, change))) set.add(index);
    });
    return set;
  }, [inspection, relevantChanges]);

  const selectedTarget: ObjectSelectionTarget | null = inspection
    ? { objectId: inspection.objectId, address: inspection.address }
    : selectedObjectId
      ? { objectId: selectedObjectId }
      : null;
  const inspectionHighlighted = Boolean(inspection && highlightedTarget && (
    (highlightedTarget.objectId && highlightedTarget.objectId === inspection.objectId)
    || (highlightedTarget.address !== undefined && highlightedTarget.address === inspection.address)
  ));
  const blockAssist = selectedNode?.block
    ? { block: selectedNode.block, live: selectedNode.blockLive !== false, freedStep: selectedNode.freedStep }
    : findBlockForAddress(blocks, inspection?.address);
  const visibleWarnings = graph.warnings.filter((warning) => !warning.startsWith("Incoming references were not supplied"));

  const selectNode = (node: ObjectGraphNode) => {
    if (!onSelectObject) return;
    onSelectObject(nodeTarget(node));
  };

  const renderEdge = (edge: ObjectGraphEdge, mode: "outgoing" | "incoming") => {
    const sourceNode = nodeById.get(edge.from);
    const targetNode = nodeById.get(edge.to);
    const relationship = relationLabel(edge.relationship);
    const edgeClass = edge.ephemeron
      ? "machine-v2-edge-ephemeron"
      : edge.weak
        ? "machine-v2-edge-weak"
        : edge.relationship === "strong"
          ? "machine-v2-edge-strong"
          : "machine-v2-edge-other";
    return <li className={`machine-v2-edge ${edgeClass}`} key={edge.id}>
      <span className={`machine-v2-badge machine-v2-badge-relation machine-v2-relation-${edge.relationship}`}>{relationship}</span>
      <div className="machine-v2-edge-body">
        <div className="machine-v2-edge-endpoints">
          {mode === "incoming" && sourceNode ? (
            <SelectableAddressText
              text={sourceNode.label}
              subject={`${sourceNode.kind} object`}
              onInspectAddress={onInspectAddress}
              onSelect={onSelectObject ? () => selectNode(sourceNode) : undefined}
              selectTitle={`Select ${sourceNode.label}`}
            />
          ) : <span className="machine-v2-muted">this object</span>}
          <span aria-hidden="true">→</span>
          {mode === "outgoing" && targetNode ? (
            <SelectableAddressText
              text={targetNode.label}
              subject={`${targetNode.kind} object`}
              onInspectAddress={onInspectAddress}
              onSelect={onSelectObject ? () => selectNode(targetNode) : undefined}
              selectTitle={`Select ${targetNode.label}`}
            />
          ) : <span className="machine-v2-muted">this object</span>}
        </div>
        <div className="machine-v2-edge-meta">
          {edge.label && edge.label !== relationship ? <span><AddressText text={edge.label} onInspectAddress={onInspectAddress} /></span> : null}
          {edge.source ? <span>source: <AddressText text={edge.source} onInspectAddress={onInspectAddress} /></span> : null}
          {sourceNode?.address !== undefined && mode === "incoming"
            ? <AddressControl address={sourceNode.address} subject={`${sourceNode.kind} source object`} onInspectAddress={onInspectAddress} />
            : null}
          {targetNode?.address !== undefined && mode === "outgoing"
            ? <AddressControl address={targetNode.address} subject={`${targetNode.kind} target object`} onInspectAddress={onInspectAddress} />
            : null}
          {edge.weak ? <span className="machine-v2-badge machine-v2-badge-weak">weak edge</span> : null}
          {edge.ephemeron ? <span className="machine-v2-badge machine-v2-badge-ephemeron">ephemeron edge</span> : null}
        </div>
      </div>
    </li>;
  };

  const renderNodeList = (nodes: ObjectGraphNode[]) => <ul className="machine-v2-object-node-list">
    {nodes.map((node) => {
      const externallyHighlighted = Boolean(highlightedTarget && (
        (highlightedTarget.objectId && highlightedTarget.objectId === node.objectId)
        || (highlightedTarget.address !== undefined && highlightedTarget.address === node.address)
      ));
      if (!onInspectAddress) {
        const content = <>
          <div className="machine-v2-node-title">
            <strong>{node.label}</strong>
            <span className="machine-v2-badge">{node.kind}</span>
            {node.address !== undefined ? <code>{formatAddress(node.address)}</code> : null}
            {node.selected ? <span className="machine-v2-badge machine-v2-badge-selected">selected</span> : null}
            {node.inspected ? <span className="machine-v2-badge">inspected</span> : null}
            {node.block && node.blockLive === false
              ? <span className="machine-v2-badge machine-v2-badge-warn">freed at step {node.freedStep}</span>
              : null}
          </div>
          {node.aliases.length ? <div className="machine-v2-node-aliases">
            <span className="machine-v2-kicker">aliases</span>
            {node.aliases.map((alias) => <span className="machine-v2-alias-chip" key={alias.id} title={`${alias.source}`}>
              {alias.label} <span className="machine-v2-muted">· {alias.source}</span>
            </span>)}
          </div> : null}
        </>;
        return <li className={`machine-v2-object-node ${node.selected ? "machine-v2-object-node-selected" : ""} ${externallyHighlighted ? "machine-v2-object-node-highlighted" : ""}`} key={node.id} aria-label={externallyHighlighted ? `${node.label}, selected in another pane` : undefined}>
          {onSelectObject
            ? <button type="button" className="machine-v2-node-select" onClick={() => selectNode(node)} aria-pressed={node.selected}>{content}</button>
            : <div className="machine-v2-node-select">{content}</div>}
        </li>;
      }
      return <li className={`machine-v2-object-node ${node.selected ? "machine-v2-object-node-selected" : ""} ${externallyHighlighted ? "machine-v2-object-node-highlighted" : ""}`} key={node.id} aria-label={externallyHighlighted ? `${node.label}, selected in another pane` : undefined}>
        <div className="machine-v2-node-select">
          <div className="machine-v2-node-title">
            <SelectableAddressText
              text={node.label}
              subject={`${node.kind} object`}
              onInspectAddress={onInspectAddress}
              onSelect={onSelectObject ? () => selectNode(node) : undefined}
              selectTitle={`Select ${node.label}`}
              pressed={node.selected}
              strong
            />
            <span className="machine-v2-badge">{node.kind}</span>
            {node.address !== undefined
              ? <AddressControl address={node.address} subject={`${node.kind} object`} onInspectAddress={onInspectAddress} />
              : null}
            {node.selected ? <span className="machine-v2-badge machine-v2-badge-selected">selected</span> : null}
            {node.inspected ? <span className="machine-v2-badge">inspected</span> : null}
            {node.block && node.blockLive === false
              ? <span className="machine-v2-badge machine-v2-badge-warn">freed at step {node.freedStep}</span>
              : null}
          </div>
          {node.aliases.length ? <div className="machine-v2-node-aliases">
            <span className="machine-v2-kicker">aliases</span>
            {node.aliases.map((alias) => <span className="machine-v2-alias-chip" key={alias.id} title={`${alias.source}`}>
              <AddressText text={alias.label} onInspectAddress={onInspectAddress} />
              <span className="machine-v2-muted">· <AddressText text={alias.source} onInspectAddress={onInspectAddress} /></span>
            </span>)}
          </div> : null}
        </div>
      </li>;
    })}
  </ul>;

  return <section className={`machine-v2-pane machine-v2-object-pane ${className ?? ""}`} aria-label="Object memory">
    <header className="machine-v2-pane-head">
      <div className="machine-v2-pane-title">
        <h2>Selected object</h2>
        {inspection && <span className="machine-v2-badge">{inspection.kind}</span>}
        {inspection && <code className="machine-v2-object-id">{inspection.objectId}</code>}
      </div>
      <div className="machine-v2-pane-actions">
        {inspection && (onRequestOutgoing || !graph.outgoingAvailable) && <button
          type="button"
          className="machine-v2-button"
          onClick={() => onRequestOutgoing?.(selectedTarget!)}
          disabled={!onRequestOutgoing}
          title={onRequestOutgoing
            ? "Request outgoing references for the selected object"
            : "Load outgoing unavailable — no outgoing request callback was supplied."}
        >Load outgoing</button>}
        {inspection && (onRequestIncoming || !graph.incomingAvailable) && <button
          type="button"
          className="machine-v2-button"
          onClick={() => onRequestIncoming?.(selectedTarget!)}
          disabled={!onRequestIncoming}
          title={onRequestIncoming
            ? "Request incoming references for the selected object"
            : "Load incoming unavailable — no incoming request callback was supplied."}
        >Load incoming</button>}
        {onOpenCImplementation && <button type="button" className="machine-v2-button" onClick={onOpenCImplementation}>C implementation</button>}
        {onReturnToExecution && <button type="button" className="machine-v2-button" onClick={onReturnToExecution}>Return to execution</button>}
      </div>
    </header>

    <div className="machine-v2-pane-body">
      {!inspection ? <>
        <div className="machine-v2-empty machine-v2-empty-card" role="status">
          <strong>{unavailableReason ? "Object inspection unavailable" : "No object selected"}</strong>
          <p>{unavailableReason || "Select a register, table or reference to inspect the object it points to."}</p>
          {selectedObjectId ? <p className="machine-v2-muted">Selected object: {selectedObjectId}</p> : null}
        </div>
        {selectedObjectId && graph.warnings.length ? <div className="machine-v2-notice" role="status">
          {graph.warnings.map((warning) => <p key={warning}><AddressText text={warning} onInspectAddress={onInspectAddress} /></p>)}
        </div> : null}
        {graph.nodes.length > 0 && <section className="machine-v2-section">
          <div className="machine-v2-section-head">
            <h3>Selected frame references</h3>
            <span className="machine-v2-muted">{graph.nodes.length} object{graph.nodes.length === 1 ? "" : "s"}</span>
          </div>
          {renderNodeList(graph.nodes)}
        </section>}
      </> : <>
        {visibleWarnings.length > 0 && <div className="machine-v2-notice machine-v2-notice-warn" role="status">
          {visibleWarnings.map((warning) => <p key={warning}><AddressText text={warning} onInspectAddress={onInspectAddress} /></p>)}
        </div>}
        {inspection.truncated && <div className="machine-v2-notice machine-v2-notice-warn" role="status">
          Partial inspection — object contents or references are truncated; missing entries are not absent entries. The worker scan limit was reached; this pane cannot request additional entries or references from the worker.
        </div>}
        {blockAssist && blockAssist.live === false && <div className="machine-v2-notice machine-v2-notice-warn" role="status">
          Allocation block was freed{blockAssist.freedStep !== undefined ? ` at step ${blockAssist.freedStep}` : ""}; displayed contents are historical and must not be attributed to a newer live block at this address.
        </div>}

        <section className={`machine-v2-section machine-v2-object-identity ${inspectionHighlighted ? "machine-v2-object-identity-highlighted" : ""}`} aria-label={inspectionHighlighted ? `${inspection.label || inspection.objectId}, selected in another pane` : undefined}>
          <div className="machine-v2-section-head">
            <h3><AddressText text={inspection.label || inspection.objectId} subject={`${inspection.kind} object`} onInspectAddress={onInspectAddress} /></h3>
            <AddressControl address={inspection.address} subject={`${inspection.kind} object`} onInspectAddress={onInspectAddress} />
            <span className="machine-v2-badge">selected object</span>
          </div>
          <dl className="machine-v2-object-meta">
            <div><dt>objectId</dt><dd><code>{inspection.objectId}</code></dd></div>
            <div><dt>kind</dt><dd>{inspection.kind}</dd></div>
            <div><dt>value</dt><dd><LinkedTypedValue value={inspection.value} onSelectObject={onSelectObject} onInspectAddress={onInspectAddress} /></dd></div>
            {blockAssist ? <div><dt>allocation</dt><dd>
              <AddressControl address={blockAssist.block.address} subject="allocation block" onInspectAddress={onInspectAddress} /> · {blockAssist.block.size} B · born step {blockAssist.block.born}
              {blockAssist.live ? " · live" : ` · freed step ${blockAssist.freedStep ?? blockAssist.block.freed}`}
              {blockAssist.block.id ? ` · ${blockAssist.block.id}` : ""}
            </dd></div> : <div><dt>allocation</dt><dd className="machine-v2-muted">unavailable</dd></div>}
            {inspection.gc ? <div><dt>GC</dt><dd>
              {inspection.gc.color ?? "color n/a"}{inspection.gc.age ? ` · age ${inspection.gc.age}` : ""}{inspection.gc.marked !== undefined ? ` · marked ${inspection.gc.marked}` : ""}{inspection.gc.weakMode ? ` · weak ${inspection.gc.weakMode}` : ""}{inspection.gc.finalizable ? " · finalizable" : ""}{inspection.gc.freedStep !== undefined ? ` · freed step ${inspection.gc.freedStep}` : ""}
            </dd></div> : null}
          </dl>
        </section>

        <section className="machine-v2-section">
          <div className="machine-v2-section-head">
            <h3>Retaining path</h3>
            <span className={`machine-v2-badge ${rootPathView.verified ? "machine-v2-badge-verified" : "machine-v2-badge-unavailable"}`}>
              {rootPathView.verified ? "verified" : "no verified path"}
            </span>
          </div>
          {rootPathView.verified ? <ol className="machine-v2-root-path">
            {rootPathView.steps.map((step, index) => <li key={`${step.objectId}-${index}`}>
              <span className="machine-v2-root-step-index">{index + 1}</span>
              <span className={`machine-v2-badge machine-v2-relation-${step.relationship}`}>{relationLabel(step.relationship)}</span>
              <SelectableAddressText text={step.label || step.objectId} subject={`${step.kind} object`} onInspectAddress={onInspectAddress} strong />
              {step.kind ? <span className="machine-v2-muted">{step.kind}</span> : null}
              {step.address !== undefined
                ? <AddressControl address={step.address} subject={`${step.kind} object`} onInspectAddress={onInspectAddress} />
                : null}
              {step.source ? <span className="machine-v2-muted">via <AddressText text={step.source} onInspectAddress={onInspectAddress} /></span> : null}
            </li>)}
          </ol> : <p className="machine-v2-empty" role="status">{rootPathView.label}</p>}
        </section>

        <section className="machine-v2-section">
          <div className="machine-v2-section-head">
            <h3>Frame references and aliases</h3>
            <span className="machine-v2-muted">{selectedNode?.aliases.length ?? 0} alias{selectedNode?.aliases.length === 1 ? "" : "es"}</span>
          </div>
          {selectedNode?.aliases.length ? <ul className="machine-v2-alias-list">
            {selectedNode.aliases.map((alias) => <li key={alias.id}>
              <span className="machine-v2-badge machine-v2-badge-relation">{relationLabel(alias.relationship)}</span>
              <SelectableAddressText text={alias.label} onInspectAddress={onInspectAddress} strong />
              <span className="machine-v2-muted">from <AddressText text={alias.source} onInspectAddress={onInspectAddress} /></span>
            </li>)}
          </ul> : <p className="machine-v2-empty" role="status">No register aliases for this object in the selected frame.</p>}
        </section>

        <section className="machine-v2-section">
          <div className="machine-v2-section-head">
            <h3>References</h3>
            <div className="machine-v2-segmented" role="group" aria-label="Reference direction">
              {(["neighborhood", "outgoing", "incoming"] as const).map((option) => <button
                type="button"
                key={option}
                className={`machine-v2-segment ${direction === option ? "machine-v2-segment-active" : ""}`}
                aria-pressed={direction === option}
                onClick={() => setDirection(option)}
              >{option === "neighborhood" ? "Neighborhood" : option === "outgoing" ? "Outgoing" : "Incoming"}
                <span className="machine-v2-count">{option === "outgoing" ? outgoingEdges.length : option === "incoming" ? incomingEdges.length : outgoingEdges.length + incomingEdges.length}</span>
              </button>)}
            </div>
          </div>
          {(direction === "neighborhood" || direction === "outgoing") && <div className="machine-v2-reference-group">
            <div className="machine-v2-subhead">
              <h4>Outgoing references</h4>
              <span className="machine-v2-muted">strength is edge-specific</span>
            </div>
            {!graph.outgoingAvailable
              ? <p className="machine-v2-empty" role="status">
                Outgoing references unavailable for this inspection. {onRequestOutgoing
                  ? "Use Load outgoing to request them."
                  : "Loading outgoing references is unavailable because no request callback was supplied."}
              </p>
              : outgoingEdges.length
                ? <>
                  <ul className="machine-v2-edge-list">{outgoingEdges.slice(0, outgoingLimit).map((edge) => renderEdge(edge, "outgoing"))}</ul>
                  {outgoingEdges.length > outgoingLimit && <button
                    type="button"
                    className="machine-v2-button machine-v2-show-more"
                    onClick={() => setOutgoingLimit((limit) => Math.min(outgoingEdges.length, limit + EDGE_STEP))}
                    title={`Show more supplied outgoing references (${outgoingEdges.length} total)`}
                  >Show more outgoing ({Math.min(outgoingLimit, outgoingEdges.length)} of {outgoingEdges.length})</button>}
                </>
                : <p className="machine-v2-empty" role="status">No outgoing references recorded.</p>}
          </div>}
          {(direction === "neighborhood" || direction === "incoming") && <div className="machine-v2-reference-group">
            <div className="machine-v2-subhead">
              <h4>Incoming references</h4>
              <span className="machine-v2-muted">incoming navigation</span>
            </div>
            {!graph.incomingAvailable
              ? <p className="machine-v2-empty" role="status">
                Incoming references unavailable — not supplied by this inspection. {onRequestIncoming
                  ? "Use Load incoming to request them."
                  : "Loading incoming references is unavailable because no request callback was supplied."}
              </p>
              : incomingEdges.length
                ? <>
                  <ul className="machine-v2-edge-list">{incomingEdges.slice(0, incomingLimit).map((edge) => renderEdge(edge, "incoming"))}</ul>
                  {incomingEdges.length > incomingLimit && <button
                    type="button"
                    className="machine-v2-button machine-v2-show-more"
                    onClick={() => setIncomingLimit((limit) => Math.min(incomingEdges.length, limit + EDGE_STEP))}
                    title={`Show more supplied incoming references (${incomingEdges.length} total)`}
                  >Show more incoming ({Math.min(incomingLimit, incomingEdges.length)} of {incomingEdges.length})</button>}
                </>
                : <p className="machine-v2-empty" role="status">No incoming references recorded.</p>}
          </div>}
        </section>

        <section className="machine-v2-section">
          <div className="machine-v2-section-head">
            <h3>Neighborhood objects</h3>
            <span className="machine-v2-muted">one node per identity · {graph.nodes.length} total</span>
          </div>
          {graph.nodes.length
            ? <>
              {renderNodeList(graph.nodes.slice(0, nodeLimit))}
              {graph.nodes.length > nodeLimit && <button
                type="button"
                className="machine-v2-button machine-v2-show-more"
                onClick={() => setNodeLimit((limit) => Math.min(graph.nodes.length, limit + NODE_STEP))}
                title={`Show more supplied neighborhood objects (${graph.nodes.length} total)`}
              >Show more objects ({Math.min(nodeLimit, graph.nodes.length)} of {graph.nodes.length})</button>}
            </>
            : <p className="machine-v2-empty" role="status">No objects are present in the supplied reference neighborhood.</p>}
          <p className="machine-v2-footnote">
            Weak and ephemeron edges do not by themselves retain an object. Only an explicitly supplied retaining path is shown as verified; absence of one is not proof of unreachability.
          </p>
        </section>

      <section className="machine-v2-section">
        <div className="machine-v2-section-head">
            <h3>{changeContext === "selected-transition" ? "Selected-transition changes" : "Last-step changes"}</h3>
            <span className={`machine-v2-badge ${changes === null || changes === undefined ? "machine-v2-badge-unavailable" : "machine-v2-badge-observed-write"}`}>
              {changes === null || changes === undefined ? "unavailable" : "observed"}
            </span>
          </div>
          {changes === null || changes === undefined
            ? <p className="machine-v2-empty" role="status">
              {changeContext === "selected-transition"
                ? "Unavailable — changes for the selected transition were not supplied for this object."
                : "Unavailable — last-step changes were not supplied for this object."}
            </p>
            : relevantChanges.length
              ? <ul className="machine-v2-object-change-list">
                {relevantChanges.map((change, index) => <li className="machine-v2-object-change-row machine-v2-change-write" key={`${change.id}-${index}`}>
                  <span className="machine-v2-badge machine-v2-change-kind">{changeKindLabel(change.kind)}</span>
                  <span><AddressText text={change.label} onInspectAddress={onInspectAddress} /></span>
                  {change.field !== undefined ? <span className="machine-v2-muted">field {change.field}</span> : null}
                  <strong><AddressText text={formatChangeArrow(change)} onInspectAddress={onInspectAddress} /></strong>
                </li>)}
              </ul>
              : <p className="machine-v2-empty" role="status">No observed change to this object on the last step.</p>}
        </section>

        <section className="machine-v2-section">
          <div className="machine-v2-section-head">
            <h3>Typed contents</h3>
            <div className="machine-v2-segmented" role="group" aria-label="Storage representation">
              <button
                type="button"
                className={`machine-v2-segment ${storageView === "logical" ? "machine-v2-segment-active" : ""}`}
                aria-pressed={storageView === "logical"}
                onClick={() => setStorageView("logical")}
              >Logical</button>
              <button
                type="button"
                className={`machine-v2-segment ${storageView === "physical" ? "machine-v2-segment-active" : ""}`}
                aria-pressed={storageView === "physical"}
                onClick={() => setStorageView("physical")}
              >Physical storage</button>
            </div>
          </div>
          {!Array.isArray(inspection.entries)
            ? <p className="machine-v2-empty" role="status">Typed contents unavailable for this object.</p>
            : inspection.entries.length === 0
              ? <p className="machine-v2-empty" role="status">No entries were recorded for this object.</p>
              : storageView === "logical"
                ? <ul className="machine-v2-entry-list">
                  {inspection.entries.slice(0, entryLimit).map((entry, index) => {
                    const changed = changedEntries.has(index);
                    const evidenceForEntry = evidenceByEntry.get(index);
                    return <li className={`machine-v2-entry-row ${changed ? "machine-v2-entry-changed" : ""}`} key={`logical-${index}-${formatObservedValue(entry.key)}`}>
                        <div className="machine-v2-entry-key">
                          <LinkedTypedValue value={entry.key} onSelectObject={onSelectObject} onInspectAddress={onInspectAddress} />
                        </div>
                        {onPinWatch && <button
                          type="button"
                          className="machine-v2-button"
                          title={`Pin table field ${entryKeyLabel(entry.key)}`}
                          aria-label={`Pin table field ${entryKeyLabel(entry.key)}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            const key = entry.key.tag.toLowerCase() === "number" && typeof entry.key.value === "number"
                              ? entry.key.value
                              : String(entry.key.value);
                            onPinWatch({ kind: "field", objectId: inspection.objectId, objectAddress: inspection.address, key });
                          }}
                        >Pin</button>}
                      <span className="machine-v2-entry-arrow" aria-hidden="true">→</span>
                      <div className="machine-v2-entry-value">
                        <LinkedTypedValue value={entry.value} onSelectObject={onSelectObject} onInspectAddress={onInspectAddress} />
                      </div>
                      <div className="machine-v2-entry-badges">
                        {changed ? <span className="machine-v2-badge machine-v2-badge-observed-write">{changeContext === "selected-transition" ? "changed in selected transition" : "changed on last step"}</span> : null}
                        {evidenceForEntry?.kind === "collision" ? <span className="machine-v2-badge machine-v2-badge-collision">collision</span> : null}
                        {evidenceForEntry?.kind === "main-position" ? <span className="machine-v2-badge machine-v2-badge-mainpos">main position</span> : null}
                      </div>
                    </li>;
                  })}
                </ul>
                : <div className="machine-v2-table-scroll">
                  <table className="machine-v2-physical-table">
                    <thead>
                      <tr>
                        <th scope="col">Storage</th>
                        <th scope="col">Slot / node</th>
                        <th scope="col">Main position</th>
                        <th scope="col">Key</th>
                        <th scope="col">Value</th>
                        <th scope="col">Evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inspection.entries.slice(0, entryLimit).map((entry, index) => {
                        const changed = changedEntries.has(index);
                        const evidenceForEntry = evidenceByEntry.get(index);
                        const collision = entry.mainPosition !== undefined
                          && entry.nodeIndex !== undefined
                          && entry.mainPosition !== entry.nodeIndex;
                        const classNames = [
                          changed ? "machine-v2-entry-changed" : "",
                          collision ? "machine-v2-entry-collision" : "",
                          evidenceForEntry?.kind === "displacement" ? "machine-v2-entry-displaced" : "",
                        ].filter(Boolean).join(" ");
                        return <tr className={classNames} key={`physical-${index}-${formatObservedValue(entry.key)}`}>
                          <td>{entry.storage ?? "unspecified"}</td>
                          <td>{entry.nodeIndex !== undefined ? `node #${entry.nodeIndex}` : entry.storage === "array" ? "array" : "—"}</td>
                          <td>{entry.mainPosition !== undefined ? `#${entry.mainPosition}` : "—"}</td>
                        <td>
                          <LinkedTypedValue value={entry.key} onSelectObject={onSelectObject} onInspectAddress={onInspectAddress} />
                          {onPinWatch && <button
                            type="button"
                            className="machine-v2-button"
                            title={`Pin table field ${entryKeyLabel(entry.key)}`}
                            aria-label={`Pin table field ${entryKeyLabel(entry.key)}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              const key = entry.key.tag.toLowerCase() === "number" && typeof entry.key.value === "number"
                                ? entry.key.value
                                : String(entry.key.value);
                              onPinWatch({ kind: "field", objectId: inspection.objectId, objectAddress: inspection.address, key });
                            }}
                          >Pin</button>}
                        </td>
                          <td><LinkedTypedValue value={entry.value} onSelectObject={onSelectObject} onInspectAddress={onInspectAddress} /></td>
                          <td>
                            {collision ? <span className="machine-v2-badge machine-v2-badge-collision">collision: stored #{entry.nodeIndex} ≠ main #{entry.mainPosition}</span>
                              : entry.mainPosition !== undefined && entry.nodeIndex !== undefined
                                ? <span className="machine-v2-badge machine-v2-badge-mainpos">main position #{entry.nodeIndex}</span>
                                : <span className="machine-v2-muted">no placement evidence</span>}
                            {changed ? <span className="machine-v2-badge machine-v2-badge-observed-write">{changeContext === "selected-transition" ? "changed in selected transition" : "changed on last step"}</span> : null}
                            {changed ? <span className="machine-v2-sr-only">{changeContext === "selected-transition" ? "Entry changed in the selected transition" : "Entry changed on the last observed step"}</span> : null}
                          </td>
                        </tr>;
                      })}
                    </tbody>
                  </table>
                </div>}
          {Array.isArray(inspection.entries) && inspection.entries.length > entryLimit && <button
            type="button"
            className="machine-v2-button machine-v2-show-more"
            onClick={() => setEntryLimit((limit) => Math.min(inspection.entries!.length, limit + ENTRY_STEP))}
            title={`Show more supplied entries (${inspection.entries.length} total)`}
          >Show more entries ({Math.min(entryLimit, inspection.entries.length)} of {inspection.entries.length})</button>}
        </section>

        <section className="machine-v2-section">
          <div className="machine-v2-section-head">
            <h3>Storage evidence</h3>
            <span className="machine-v2-muted">{evidence.length} recorded</span>
          </div>
          {evidence.length ? <ul className="machine-v2-evidence-list">
            {evidence.map((item) => <li key={item.id} className={`machine-v2-evidence-row machine-v2-evidence-${item.kind}`}>
              <span className={`machine-v2-badge machine-v2-badge-${item.kind === "collision" ? "collision" : item.kind === "main-position" ? "mainpos" : item.kind === "displacement" ? "displacement" : "resize"}`}>
                {item.kind.replace("-", " ")}
              </span>
              <strong><AddressText text={item.label} onInspectAddress={onInspectAddress} /></strong>
              <span><AddressText text={item.detail} onInspectAddress={onInspectAddress} /></span>
            </li>)}
          </ul> : <p className="machine-v2-empty" role="status">No main-position, collision, displacement or resize evidence was supplied for this object.</p>}
        </section>

      </>}
    </div>
  </section>;
}
