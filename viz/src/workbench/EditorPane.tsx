import { useEffect, useRef, type RefObject } from "react";
import { Compartment, EditorState, StateEffect, StateField, Transaction, type Extension, type Range } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap, indentLess, indentMore, isolateHistory } from "@codemirror/commands";
import { searchKeymap } from "@codemirror/search";
import { keymap } from "@codemirror/view";
import {
  Decoration,
  EditorView,
  GutterMarker,
  ViewPlugin,
  gutter,
  lineNumbers,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import type { LuaConsoleLine } from "../worker/protocol";
import { PaneHeader } from "./Inspectors";

const luaKeywords = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function",
  "global", "goto", "if", "in", "local", "nil", "not", "or", "repeat",
  "return", "then", "true", "until", "while", "const", "close",
]);
const luaBuiltins = new Set([
  "_G", "_VERSION", "assert", "collectgarbage", "error", "getmetatable", "ipairs",
  "load", "next", "pairs", "pcall", "print", "rawequal", "rawget", "rawset",
  "require", "select", "setmetatable", "tonumber", "tostring", "type", "warn", "xpcall",
  "coroutine", "debug", "math", "string", "table", "utf8", "io", "os", "package",
]);

/** Lightweight CodeMirror decoration scanner for Lua 5.5 lexical classes. */
function highlightLua(source: string): DecorationSet {
  const ranges: Array<Range<Decoration>> = [];
  const push = (from: number, to: number, type: string) => {
    if (to > from) ranges.push(Decoration.mark({ class: type }).range(from, to));
  };
  const longClose = (start: number, level: number) => {
    const marker = `]${"=".repeat(level)}]`;
    const found = source.indexOf(marker, start);
    return found < 0 ? source.length : found + marker.length;
  };
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "-" && source[i + 1] === "-") {
      const open = /^--\[(=*)\[/.exec(source.slice(i + 2));
      if (open) {
        const end = longClose(i + 2 + open[0].length, open[1].length);
        push(i, end, "tok-comment"); i = end;
      } else {
        const end = source.indexOf("\n", i);
        const stop = end < 0 ? source.length : end;
        push(i, stop, "tok-comment"); i = stop;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < source.length && source[j] !== ch && source[j] !== "\n") {
        if (source[j] === "\\") j++;
        j++;
      }
      const end = j < source.length && source[j] === ch ? j + 1 : j;
      push(i, end, "tok-string"); i = end; continue;
    }
    if (ch === "[") {
      const open = /^\[(=*)\[/.exec(source.slice(i));
      if (open) {
        const end = longClose(i + open[0].length, open[1].length);
        push(i, end, "tok-string"); i = end; continue;
      }
    }
    const number = /^(?:0[xX][0-9a-fA-F]*(?:\.[0-9a-fA-F]*)?(?:[pP][+-]?\d+)?|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/.exec(source.slice(i));
    if (number && number[0].length) {
      push(i, i + number[0].length, "tok-number"); i += number[0].length; continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < source.length && /\w/.test(source[j])) j++;
      const word = source.slice(i, j);
      if (luaKeywords.has(word)) push(i, j, "tok-keyword");
      else if (luaBuiltins.has(word)) push(i, j, "tok-builtin");
      i = j; continue;
    }
    i++;
  }
  return Decoration.set(ranges, true);
}

const luaHighlighter = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = highlightLua(view.state.doc.toString()); }
  update(update: ViewUpdate) {
    if (update.docChanged) this.decorations = highlightLua(update.state.doc.toString());
  }
}, { decorations: (plugin) => plugin.decorations });

const setActiveLine = StateEffect.define<number | null>();
const setInspectionLine = StateEffect.define<number | null>();
const setHoveredLine = StateEffect.define<number | null>();
const setErrorLine = StateEffect.define<number | null>();

function lineDecorations(state: EditorState, lineNumber: number | null, className: string): DecorationSet {
  if (lineNumber === null || lineNumber < 1 || lineNumber > state.doc.lines) return Decoration.none;
  const line = state.doc.line(lineNumber);
  return Decoration.set([Decoration.line({ class: className }).range(line.from)]);
}

const activeLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(setActiveLine)) next = lineDecorations(transaction.state, effect.value, "cm-exec-active");
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const inspectionLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(setInspectionLine)) next = lineDecorations(transaction.state, effect.value, "cm-inspection-line");
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const errorLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(setErrorLine)) next = lineDecorations(transaction.state, effect.value, "cm-error-line");
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

// A separate field keeps hover and execution highlights independent. They can
// refer to the same line without one effect erasing the other decoration.
const hoveredLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(setHoveredLine)) next = lineDecorations(transaction.state, effect.value, "cm-hover-line");
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

class LineGutterMarker extends GutterMarker {
  line: number;
  active: boolean;
  elementClass: string;
  constructor(line: number, active: boolean) {
    super();
    this.line = line;
    this.active = active;
    this.elementClass = active ? "cm-breakpoint-marker" : "cm-breakpoint-empty";
  }
  toDOM() {
    const marker = document.createElement("span");
    marker.className = "cm-breakpoint-indicator";
    marker.dataset.line = String(this.line);
    marker.setAttribute("aria-hidden", "true");
    return marker;
  }
}

export function EditorPane({
  code,
  activeLine,
  inspectionLine,
  errorLine,
  compileDiagnostic,
  breakpoints,
  onToggleBreakpoint,
  onHoverLine,
  onRevealLine,
  onCodeChange,
  onRunShortcut,
  lines,
  consoleOpen,
  onToggleConsole,
  onClearConsole,
  consoleRef,
  completion,
}: {
  code: string;
  activeLine?: number;
  inspectionLine?: number;
  errorLine?: number | null;
  compileDiagnostic?: string;
  breakpoints: number[];
  onToggleBreakpoint: (line: number) => void;
  onHoverLine?: (line: number | null) => void;
  onRevealLine?: (line: number) => void;
  onCodeChange: (value: string) => void;
  onRunShortcut?: () => void;
  lines: LuaConsoleLine[];
  consoleOpen: boolean;
  onToggleConsole: () => void;
  onClearConsole: () => void;
  consoleRef: RefObject<HTMLDivElement>;
  completion?: { kind: "return" | "error"; text: string };
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView>();
  const breakpointCompartmentRef = useRef<Compartment>();
  const breakpointGutterRef = useRef<(lines: number[]) => Extension>();
  const syncingRef = useRef(false);
  const onCodeChangeRef = useRef(onCodeChange);
  const onToggleBreakpointRef = useRef(onToggleBreakpoint);
  const onHoverLineRef = useRef(onHoverLine);
  const revealRef = useRef(onRevealLine);
  revealRef.current = onRevealLine;
  const onRunShortcutRef = useRef(onRunShortcut);
  const breakpointsRef = useRef(breakpoints);
  onCodeChangeRef.current = onCodeChange;
  onToggleBreakpointRef.current = onToggleBreakpoint;
  onHoverLineRef.current = onHoverLine;
  onRunShortcutRef.current = onRunShortcut;
  breakpointsRef.current = breakpoints;

  useEffect(() => {
    if (!hostRef.current) return;
    const toggleAt = (lineNumber: number) => onToggleBreakpointRef.current(lineNumber);
    const breakpointCompartment = new Compartment();
    const makeBreakpointGutter = (lines: number[]) => gutter({
      class: "cm-breakpoint-gutter",
      lineMarker(view, line) {
        const number = view.state.doc.lineAt(line.from).number;
        return new LineGutterMarker(number, lines.includes(number));
      },
    });
    breakpointCompartmentRef.current = breakpointCompartment;
    breakpointGutterRef.current = makeBreakpointGutter;

    const runFromEditor = () => {
      onRunShortcutRef.current?.();
      return true;
    };
    const state = EditorState.create({
      doc: code,
      extensions: [
        lineNumbers(),
        luaHighlighter,
        EditorState.tabSize.of(2),
        history(),
        keymap.of([
          { key: "Ctrl-Enter", run: runFromEditor },
          { key: "Meta-Enter", run: runFromEditor },
          ...searchKeymap, ...historyKeymap, {
          key: "Escape", run(view) {
            view.setTabFocusMode(2000);
            return true;
          },
        }, {
          key: "Tab", shift(view) {
            view.dispatch({ annotations: isolateHistory.of("full") });
            return indentLess(view);
          }, run(view) {
            view.dispatch({ annotations: isolateHistory.of("full") });
            if (!view.state.selection.main.empty) return indentMore(view);
            view.dispatch(view.state.replaceSelection("  "));
            return true;
          },
        }, ...defaultKeymap]),
        breakpointCompartment.of(makeBreakpointGutter(breakpointsRef.current)),
        activeLineField,
        inspectionLineField,
        hoveredLineField,
        errorLineField,
        EditorView.domEventHandlers({
          dblclick(event, view) {
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos !== null) revealRef.current?.(view.state.doc.lineAt(pos).number);
          },
          keydown(event, view) {
            if (event.key === "F4" && revealRef.current) {
              event.preventDefault();
              revealRef.current(view.state.doc.lineAt(view.state.selection.main.head).number);
              return true;
            }
            if (event.key === "F9") {
              event.preventDefault();
              onToggleBreakpointRef.current(view.state.doc.lineAt(view.state.selection.main.head).number);
              return true;
            }
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || syncingRef.current) return;
          onCodeChangeRef.current(update.state.doc.toString());
        }),
        EditorView.domEventHandlers({
          mousemove(event, view) {
            const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
            const line = position === null ? null : view.state.doc.lineAt(position).number;
            onHoverLineRef.current?.(line);
          },
          mouseleave() {
            onHoverLineRef.current?.(null);
          },
        }),
        EditorView.theme({
          "&": { height: "100%" },
          ".cm-scroller": { overflow: "auto", fontFamily: "inherit" },
          ".cm-content": { fontFamily: "inherit", padding: "0" },
          ".cm-line": { padding: "0 8px 0 4px" },
          ".cm-gutters": { border: "none", background: "transparent" },
          ".cm-breakpoint-gutter .cm-gutterElement": { width: "22px", cursor: "pointer" },
        }),
      ],
    });
    const view = new EditorView({ state, parent: hostRef.current });
    view.contentDOM.setAttribute("aria-label", "Lua source editor");
    view.contentDOM.setAttribute("role", "textbox");
    view.contentDOM.setAttribute("aria-multiline", "true");
    view.contentDOM.spellcheck = false;
    viewRef.current = view;
    const host = hostRef.current;
    const onGutterMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const target = event.target as HTMLElement | null;
      const lineElement = target?.closest("[data-line]");
      if (!lineElement) return;
      const number = Number(lineElement.getAttribute("data-line"));
      if (!Number.isInteger(number) || number < 1 || number > view.state.doc.lines) return;
      event.preventDefault();
      toggleAt(number);
    };
    host?.addEventListener("mousedown", onGutterMouseDown, true);
    view.dispatch({ effects: [
      setActiveLine.of(activeLine ?? null),
      setInspectionLine.of(inspectionLine ?? null),
    ] });
    return () => {
      host?.removeEventListener("mousedown", onGutterMouseDown, true);
      view.destroy();
      viewRef.current = undefined;
    };
    // CodeMirror owns one instance per mount. External updates are dispatched
    // by the effects below so undo history and selection are not discarded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === code) return;
    syncingRef.current = true;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: code },
      annotations: Transaction.addToHistory.of(false),
      effects: [
        setActiveLine.of(activeLine ?? null),
        setInspectionLine.of(inspectionLine ?? null),
      ],
    });
    syncingRef.current = false;
  }, [code, activeLine, inspectionLine]);

  useEffect(() => {
    const view = viewRef.current;
    const compartment = breakpointCompartmentRef.current;
    const makeGutter = breakpointGutterRef.current;
    if (!view || !compartment || !makeGutter) return;
    view.dispatch({ effects: compartment.reconfigure(makeGutter([...breakpoints])) });
  }, [breakpoints]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setActiveLine.of(activeLine ?? null) });
  }, [activeLine]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: setInspectionLine.of(inspectionLine ?? null) });
    if (inspectionLine !== undefined && inspectionLine >= 1 && inspectionLine <= view.state.doc.lines) {
      view.dispatch({
        effects: EditorView.scrollIntoView(view.state.doc.line(inspectionLine).from, { y: "nearest" }),
      });
    }
  }, [inspectionLine]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setErrorLine.of(errorLine ?? null) });
  }, [errorLine]);

  return <>
    <PaneHeader title="Lua Input" subtitle="CODEMIRROR 6 · LUA 5.5" />
    {inspectionLine !== undefined && <p className="machine-inspection-status" role="status">
      Inspecting source line {inspectionLine}; live execution position is unchanged.
    </p>}
    <div className="editor-content">
      <div className="editor-codemirror" ref={hostRef} data-code={code} />
    </div>
    {compileDiagnostic && <div className="compile-diagnostic" role="alert">
      <strong>Compile error</strong> <span>{compileDiagnostic}</span>
      <small>Last valid disassembly is retained and marked stale until this is fixed.</small>
    </div>}
    <section className="console-panel">
      <div className="console-head">
        <strong>LUA OUTPUT <small>{lines.length} lines</small></strong>
        <button aria-expanded={consoleOpen} onClick={onToggleConsole}>{consoleOpen ? "Collapse" : "Expand"}</button>
        <button disabled={lines.length === 0} onClick={onClearConsole}>Clear</button>
      </div>
      {consoleOpen && <div className="console-body" ref={consoleRef}>
        {completion && <div className={`console-line console-${completion.kind}`}>
          <strong>{completion.kind}</strong><code>{completion.text}</code>
        </div>}
        {lines.length
          ? lines.map((line, index) => <div className={`console-line console-${line.stream}`} key={`${line.seq}-${index}`}>
            <span>step {line.step}</span><strong>{line.stream}</strong><code>{line.text}</code>
          </div>)
          : <div className="console-empty">print() and warn() output appears here.</div>}
      </div>}
    </section>
  </>;
}
