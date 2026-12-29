import { useEffect, useRef, useState } from "react";

type Command = { label: string; description: string; run: () => void };

export function CommandPalette({ commands, triggerLabel = "Commands" }: { commands: readonly Command[]; triggerLabel?: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const skipCloseRestoreRef = useRef(false);
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const matches = commands.filter(({ label, description }) =>
    `${label} ${description}`.toLowerCase().includes(search));

  const open = () => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : triggerRef.current;
    setQuery("");
    dialog.showModal();
    inputRef.current?.focus();
  };

  const close = () => {
    if (dialogRef.current?.open) {
      skipCloseRestoreRef.current = true;
      dialogRef.current.close();
    }
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (target?.isConnected) target.focus();
    else triggerRef.current?.focus();
  };

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      open();
    };
    window.addEventListener("keydown", onShortcut, true);
    return () => window.removeEventListener("keydown", onShortcut, true);
  }, []);

  const activate = (command: Command) => {
    close();
    command.run();
  };

  return <>
    <button ref={triggerRef} type="button" onClick={open} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
      {triggerLabel}
    </button>
    <dialog ref={dialogRef} className="command-palette" aria-labelledby="command-palette-title" onClose={() => {
      if (skipCloseRestoreRef.current) {
        skipCloseRestoreRef.current = false;
        return;
      }
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      if (target?.isConnected) target.focus();
      else triggerRef.current?.focus();
    }} onKeyDown={(event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("li button"));
      if (!items.length) return;
      const current = items.findIndex((item) => item === document.activeElement);
      if (current < 0 && event.target !== inputRef.current) return;
      const next = event.key === "ArrowDown" ? current + 1 : current < 0 ? items.length - 1 : current - 1;
      event.preventDefault();
      if (next < 0 || next >= items.length) inputRef.current?.focus();
      else items[next].focus();
    }}>
      <header>
        <h2 id="command-palette-title">Commands</h2>
        <button type="button" aria-label="Close commands" onClick={close}>Esc</button>
      </header>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (matches[0]) activate(matches[0]);
      }}>
        <input ref={inputRef} type="search" aria-label="Find a command" placeholder="Find a view or tool…" value={query} onChange={(event) => setQuery(event.target.value)} />
      </form>
      {matches.length ? <ul>
        {matches.map((command) => <li key={command.label}>
          <button type="button" onClick={() => activate(command)}>
            <strong>{command.label}</strong>
            <span>{command.description}</span>
          </button>
        </li>)}
      </ul> : <p role="status">No matching commands.</p>}
    </dialog>
  </>;
}
