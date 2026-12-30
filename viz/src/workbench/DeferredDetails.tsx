import { useState, type ReactNode, type SyntheticEvent } from "react";

export function DeferredDetails({
  className,
  summary,
  children,
  open,
  onOpenChange,
}: {
  className?: string;
  summary: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [opened, setOpened] = useState(false);
  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.open) setOpened(true);
    onOpenChange?.(event.currentTarget.open);
  };
  return <details className={className} open={open ? true : undefined} onToggle={onToggle}>
    <summary>{summary}</summary>
    {opened || open ? children : null}
  </details>;
}
