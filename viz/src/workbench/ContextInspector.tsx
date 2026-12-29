import type { ReactNode } from "react";

export function ContextInspector({
  kind, title, detail, children, onClear,
}: {
  kind: string;
  title: string;
  detail?: string;
  children?: ReactNode;
  onClear: () => void;
}) {
  return <section className="machine-context" aria-label="Context inspector">
    <div className="machine-context-selection">
      <span>{kind}</span>
      <strong>{title}</strong>
      {detail && <p>{detail}</p>}
    </div>
    <div className="machine-context-actions">
      {children}
      <button type="button" className="machine-v2-button" onClick={onClear}>Clear inspection</button>
    </div>
  </section>;
}
