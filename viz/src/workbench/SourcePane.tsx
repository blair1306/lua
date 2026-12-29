import { memo, useMemo, useState, type RefObject } from "react";
import type { Chapter } from "../curriculum/chapters";
import type { CToken, MacroExpansion, SymbolPreview } from "../engine/cSource";
import { tokenizeCLine } from "../engine/cSource";
import { PaneHeader } from "./Inspectors";

const EMPTY_ANNOTATIONS: SourceAnnotation[] = [];

type SourceLineProps = {
  lineNumber: number;
  tokens?: CToken[];
  plain?: string;
  lineText: string;
  active: boolean;
  jump: boolean;
  symbols?: Record<string, Array<{ file: string; line: number }>>;
  activeSymbol?: string;
  annotations: SourceAnnotation[];
  openKey: string;
  onSymbolClick?: (word: string, callLine?: string) => void;
  onToggleAnnotation?: (id: string) => void;
};

const MemoSourceLine = memo(function MemoSourceLine({
  lineNumber,
  tokens,
  plain,
  lineText,
  active,
  jump,
  symbols,
  activeSymbol,
  annotations,
  openKey,
  onSymbolClick,
  onToggleAnnotation,
}: SourceLineProps) {
  const openIds = new Set(openKey ? openKey.split("|") : []);
  return <>
    <div className={`source-line ${active ? "source-active-line" : ""} ${jump ? "source-jump-line" : ""}`}>
      <span className="line-number">{lineNumber}</span>
      <code>{tokens ? tokens.map((token, tokenIndex) => {
        const known = token.kind === "identifier" && symbols && symbols[token.text]?.length;
        if (!known || !onSymbolClick)
          return <span className={`c-token c-${token.kind}`} key={tokenIndex}>{token.text}</span>;
        return <button
          className={`c-token c-identifier c-symbol-link ${token.text === activeSymbol ? "c-symbol-active" : ""}`}
          key={tokenIndex}
          title={`${token.text} · ${symbols[token.text][0].file}:${symbols[token.text][0].line}${symbols[token.text].length > 1 ? ` (+${symbols[token.text].length - 1} definitions)` : ""}`}
          onClick={() => onSymbolClick(token.text, lineText)}
        >{token.text}</button>;
      }) : (plain || " ")}</code>
    </div>
    {annotations.map((annotation) => {
      const expanded = openIds.has(annotation.id);
      return <div className={`inline-annotation ${expanded ? "inline-annotation-open" : ""} annotation-${annotation.kind ?? "lesson"}`} key={annotation.id}>
        <button className="inline-annotation-toggle" aria-expanded={expanded} onClick={() => onToggleAnnotation?.(annotation.id)}>
          <span>{expanded ? "▾" : "▸"}</span>
          <strong>{annotation.title}</strong>
          <small>commentary</small>
        </button>
        {expanded && <div className="inline-annotation-body">
          {annotation.question && <p className="inline-annotation-question"><strong>Question:</strong> {annotation.question}</p>}
          <p>{annotation.body}</p>
        </div>}
      </div>;
    })}
  </>;
}, (previous, next) =>
  previous.lineNumber === next.lineNumber &&
  previous.tokens === next.tokens &&
  previous.plain === next.plain &&
  previous.lineText === next.lineText &&
  previous.active === next.active &&
  previous.jump === next.jump &&
  previous.symbols === next.symbols &&
  previous.activeSymbol === next.activeSymbol &&
  previous.annotations === next.annotations &&
  previous.openKey === next.openKey);

export type SourceAnnotation = {
  id: string;
  file: string;
  line: number;
  title: string;
  question?: string;
  body: string;
  kind?: "lesson" | "link" | "note";
};

export type SymbolMatch = {
  name: string;
  sites: Array<{ file: string; line: number }>;
  site: { file: string; line: number };
};

export function SourcePane({
  chapter,
  chapterIndex,
  chapterExpanded,
  onToggleChapter,
  onCloseChapter,
  onChapterNav,
  followExecution,
  onToggleFollow,
  sourceNames,
  sourceName,
  onSourceChange,
  pinned,
  symbolQuery,
  onSymbolQueryChange,
  symbolMatches,
  onJumpSymbol,
  sourcePaneRef,
  onScroll,
  lines,
  sourceLine,
  jumpLine,
  onJumpLink,
  onFileClick,
  onLoadLab,
  onSourceWord,
  symbols,
  symbolPreview,
  onSymbolClick,
  onOpenDefinition,
  onClosePreview,
  macroTrail = [],
  onExpandNestedMacro,
  onBack,
  canGoBack = false,
  onForward,
  canGoForward = false,
  activeSymbol,
  annotations = [],
  expandedAnnotations = [],
  onToggleAnnotation,
}: {
  chapter?: Chapter;
  chapterIndex: number;
  chapterExpanded: boolean;
  onToggleChapter: () => void;
  onCloseChapter: () => void;
  onChapterNav: (index: number) => void;
  followExecution: boolean;
  onToggleFollow: () => void;
  sourceNames: string[];
  sourceName: string;
  onSourceChange: (value: string) => void;
  pinned: string[];
  symbolQuery: string;
  onSymbolQueryChange: (value: string) => void;
  symbolMatches: SymbolMatch[];
  onJumpSymbol: (name: string) => void;
  sourcePaneRef: RefObject<HTMLDivElement>;
  onScroll: () => void;
  lines: string[];
  sourceLine: number;
  jumpLine?: number;
  onJumpLink: (file: string, line: number) => void;
  onFileClick: (file: string) => void;
  onLoadLab: (file: string, example: string) => void;
  onSourceWord: (word: string) => void;
  symbols?: Record<string, Array<{ file: string; line: number }>>;
  symbolPreview?: SymbolPreview;
  onSymbolClick?: (word: string, callLine?: string) => void;
  onOpenDefinition?: (file: string, line: number) => void;
  onClosePreview?: () => void;
  macroTrail?: MacroExpansion[];
  onExpandNestedMacro?: (callText: string, name: string) => void;
  onBack?: () => void;
  canGoBack?: boolean;
  onForward?: () => void;
  canGoForward?: boolean;
  activeSymbol?: string;
  annotations?: SourceAnnotation[];
  expandedAnnotations?: string[];
  onToggleAnnotation?: (id: string) => void;
}) {
  const tokenized = useMemo(
    () => onSymbolClick ? lines.map(tokenizeCLine) : undefined,
    [lines, Boolean(onSymbolClick)],
  );
  const [findQuery, setFindQuery] = useState("");
  const [findCursor, setFindCursor] = useState(0);
  const findMatches = useMemo(() => {
    const needle = findQuery.trim().toLowerCase();
    if (!needle) return [];
    return lines
      .map((text, index) => text.toLowerCase().includes(needle) ? index + 1 : -1)
      .filter((line) => line > 0);
  }, [lines, findQuery]);
  const annotationsByLine = useMemo(() => {
    const result = new Map<number, SourceAnnotation[]>();
    annotations.filter((annotation) => annotation.file === sourceName).forEach((annotation) => {
      const bucket = result.get(annotation.line) ?? [];
      bucket.push(annotation);
      result.set(annotation.line, bucket);
    });
    return result;
  }, [annotations, sourceName]);
  return (
    <section className="pane source-pane">
      <PaneHeader title="C Source" subtitle={followExecution ? "FOLLOW EXECUTION" : "FREE BROWSE"} actions={<div className="source-actions">
        {onBack && <button onClick={onBack} disabled={!canGoBack} title="Back to the previously viewed C definition">← Back</button>}
        {onForward && <button onClick={onForward} disabled={!canGoForward} title="Forward to the next viewed C definition">Forward →</button>}
        <button className={`follow-toggle ${followExecution ? "selected-tab" : ""}`} aria-pressed={followExecution} onClick={onToggleFollow} title="Automatically switch C source files as execution advances">{followExecution ? "Follow on" : "Follow off"}</button>
        <select aria-label="C source file" value={sourceName} onChange={(event) => onSourceChange(event.target.value)}>{sourceNames.map((name) => <option key={name}>{name}</option>)}</select>
      </div>} />
      <div className="source-tabs">{pinned.map((name) => <button key={name} onClick={() => onSourceChange(name)} className={sourceName === name ? "active-source-tab" : ""}>{name}</button>)}</div>
      <div className="symbol-tools">
        <input aria-label="Jump to C symbol" placeholder="Jump to C symbol… (or click an identifier)" value={symbolQuery} onChange={(event) => onSymbolQueryChange(event.target.value)} />
        <div className="source-find">
          <input aria-label="Find in C source" placeholder="Find text in this file…" value={findQuery}
            onChange={(event) => { setFindQuery(event.target.value); setFindCursor(0); }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && findMatches.length) {
                event.preventDefault();
                const next = findMatches[findCursor % findMatches.length];
                setFindCursor((value) => value + 1);
                onJumpLink(sourceName, next);
              }
            }} />
          <span>{findQuery.trim() ? `${findMatches.length ? (findCursor % findMatches.length) + 1 : 0} / ${findMatches.length}` : ""}</span>
          <button disabled={!findMatches.length} onClick={() => {
            const next = findMatches[findCursor % findMatches.length];
            setFindCursor((value) => value + 1);
            onJumpLink(sourceName, next);
          }}>Next match</button>
        </div>
        {symbolQuery.trim() && <div className="symbol-results">
          {symbolMatches.length
            ? symbolMatches.map((match) => <button key={match.name} onClick={() => onJumpSymbol(match.name)}>
              <strong>{match.name}</strong><span>{match.site.file}:{match.site.line}{match.sites.length > 1 ? ` (+${match.sites.length - 1})` : ""}</span>
            </button>)
            : <span className="symbol-empty">No matching C symbol in the bundled sources.</span>}
        </div>}
      </div>
      {symbolPreview && <aside className="symbol-preview" aria-label={`Definition of ${symbolPreview.name}`}>
        <div className="symbol-preview-head">
          <span className="symbol-kind">{symbolPreview.kind}</span>
          <strong>{symbolPreview.name}</strong>
          <span>{symbolPreview.file}:{symbolPreview.line}</span>
          {onOpenDefinition && <button onClick={() => onOpenDefinition(symbolPreview.file, symbolPreview.line)}>Open definition</button>}
          {onClosePreview && <button aria-label="Close definition preview" onClick={onClosePreview}>×</button>}
        </div>
        <div className="symbol-preview-code">
          {symbolPreview.snippet.map((line) => <div key={line.number} className={line.number === symbolPreview.line ? "symbol-definition-line" : ""}>
            <span>{line.number}</span><code>{line.text || " "}</code>
          </div>)}
        </div>
        {symbolPreview.kind === "macro" && <div className="symbol-preview-note">
          Macro definition. The preprocessor expands this text before the C compiler sees the call site.
        </div>}
        {(symbolPreview.expansion || macroTrail.length > 0) && <div className="macro-expansion">
          <span>CALL-SITE EXPANSION · EXPLANATORY SUBSTITUTION</span>
          {macroTrail.length > 0 ? macroTrail.map((step, index) => <section className={`macro-step ${step.cycle ? "macro-step-cycle" : ""}`} key={`${step.name}-${index}`}>
            <div className="macro-step-head">
              <b>LEVEL {index + 1}</b>
              <strong>{step.name}{step.bindings.length ? "(…)" : ""}</strong>
              <code>{step.file}:{step.line}</code>
            </div>
            {step.bindings.length > 0 && <div className="macro-bindings">
              {step.bindings.map((binding) => <code key={binding.param}>{binding.param} = {binding.argument || "∅"}</code>)}
            </div>}
            <pre>{step.body}</pre>
            {step.warning && <div className="macro-warning">{step.warning}</div>}
            {index === macroTrail.length - 1 && step.nestedCalls.length > 0 && <div className="macro-nested">
              <span>Expand one level at a time:</span>
              {step.nestedCalls.map((call) => <button key={call.name} title={`Expand ${call.name}${call.callText} from ${call.file}:${call.line}`}
                onClick={() => onExpandNestedMacro?.(call.callText, call.name)}>
                {call.name}{call.callText} →
              </button>)}
            </div>}
          </section>) : <pre>{symbolPreview.expansion}</pre>}
          <small>Parameter substitution is shown for explanation only; the real C preprocessor still handles tokenization, pasting and recursive expansion.</small>
        </div>}
      </aside>}
      {chapter && <aside className={`chapter-card chapter-drawer ${chapterExpanded ? "" : "chapter-collapsed"}`}>
        <div className="chapter-drawer-head">
          <span className="chapter-eyebrow">GUIDED READING · {String(chapterIndex + 1).padStart(2, "0")} / 14</span>
          <strong>{chapter.title}</strong>
          <button className="chapter-toggle" aria-expanded={chapterExpanded} onClick={onToggleChapter}>{chapterExpanded ? "Collapse guide ▴" : "Open guide ▾"}</button>
          <button className="chapter-close" aria-label="Close chapter guide" onClick={onCloseChapter}>×</button>
        </div>
        {chapterExpanded && <div className="chapter-drawer-body">
          <p>{chapter.focus}</p>
          <p className="chapter-note">{chapter.note}</p>
          <div className="chapter-file-list">{chapter.files.map((file) => <button key={file} onClick={() => onFileClick(file)}>{file}</button>)}</div>
          <div className="chapter-links" aria-label="Chapter source deep links">
            {chapter.links.map((link) => <button key={`${link.file}:${link.line}`} onClick={() => onJumpLink(link.file, link.line)}><code>{link.file}:{link.line}</code> {link.label}</button>)}
          </div>
          <div className="chapter-lab"><span>LAB</span>{chapter.lab}</div>
          <button className="load-lab" onClick={() => onLoadLab(chapter.files[0], chapter.example)}>Load lab in editor</button>
          <div className="chapter-nav"><button disabled={chapterIndex === 0} onClick={() => onChapterNav(chapterIndex - 1)}>← Previous</button><button disabled={chapterIndex === 13} onClick={() => onChapterNav(chapterIndex + 1)}>Next →</button></div>
        </div>}
      </aside>}
      <div className="source-code" tabIndex={0} ref={sourcePaneRef} onScroll={onScroll} onDoubleClick={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("button")) return;
        const word = window.getSelection()?.toString().trim() ?? "";
        if (/^[A-Za-z_]\w*$/.test(word)) onSourceWord(word);
      }}>
        {lines.map((line, index) => {
          const lineAnnotations = annotationsByLine.get(index + 1) ?? EMPTY_ANNOTATIONS;
          const openKey = lineAnnotations
            .filter((annotation) => expandedAnnotations.includes(annotation.id))
            .map((annotation) => annotation.id)
            .join("|");
          return <MemoSourceLine
            key={index}
            lineNumber={index + 1}
            tokens={tokenized?.[index]}
            plain={tokenized ? undefined : line}
            lineText={line}
            active={index + 1 === sourceLine}
            jump={index + 1 === jumpLine}
            symbols={symbols}
            activeSymbol={activeSymbol}
            annotations={lineAnnotations}
            openKey={openKey}
            onSymbolClick={onSymbolClick}
            onToggleAnnotation={onToggleAnnotation}
          />;
        })}
      </div>
    </section>
  );
}
