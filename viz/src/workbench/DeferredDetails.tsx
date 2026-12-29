import { useState, type ReactNode, type SyntheticEvent } from "react";

export function DeferredDetails({
  className,
  summary,
  children,
}: {
  className?: string;
  summary: ReactNode;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.open) setOpened(true);
  };
  return <details className={className} onToggle={onToggle}>
    <summary>{summary}</summary>
    {opened ? children : null}
  </details>;
}
