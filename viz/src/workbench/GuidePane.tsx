import { useEffect, useState } from "react";
import type { Chapter } from "../curriculum/chapters";
import type { ChapterCheck } from "../curriculum/checks";
import type { ReferenceLessonStop } from "../curriculum/lesson";
import type { InstructionExplanation } from "../engine/opcodeGuide";
import type { ConceptStep } from "../engine/walkthrough";
import type { LuaProto, LuaSnapshot } from "../worker/protocol";
import type { Bookmark, CheckResponse, ReadingNote } from "./workspaceData";
import { ReadingCheckPanel } from "./ReadingCheckPanel";
import { NotesPanel } from "./NotesPanel";

export type LessonController = {
  stops: ReferenceLessonStop[];
  index: number;
  completed: string[];
  evidence: Record<string, string>;
  pending: boolean;
  error?: string;
  canReverse: boolean;
  onSelectStop: (index: number) => void;
  onRunAction: () => void;
  onReverse: () => void;
  prediction: string;
  onPrediction: (value: string) => void;
};

export function GuidePane({
  chapter,
  chapterIndex,
  sourceName,
  sourceLine,
  activeProto,
  activePc,
  snapshot,
  explanation,
  activeTrace,
  concepts,
  activeConcept,
  onJumpLink,
  onLoadLab,
  onOpenChapters,
  onSelectConcept,
  lesson,
  check,
  checkResponse,
  onCheckResponse,
  onRunCheckExample,
  notes,
  bookmarks,
  onAddNote,
  onEditNote,
  onDeleteNote,
  onOpenNote,
  onAddBookmark,
  onDeleteBookmark,
  onOpenBookmark,
  sourceLineAt,
  onRepairNote,
  onRepairBookmark,
}: {
  chapter?: Chapter;
  chapterIndex: number;
  sourceName: string;
  sourceLine: number;
  activeProto?: LuaProto;
  activePc: number;
  snapshot?: LuaSnapshot;
  explanation?: InstructionExplanation;
  activeTrace?: { file: string; line: number; category: string; name: string };
  concepts: ConceptStep[];
  activeConcept: number;
  onJumpLink: (file: string, line: number) => void;
  onLoadLab: (example: string) => void;
  onOpenChapters: () => void;
  onSelectConcept: (index: number) => void;
  lesson?: LessonController;
  check?: ChapterCheck;
  checkResponse?: CheckResponse;
  onCheckResponse?: (next: CheckResponse) => void;
  onRunCheckExample?: (example: string) => void;
  notes: ReadingNote[];
  bookmarks: Bookmark[];
  onAddNote: (text: string, file: string, line: number) => void;
  onEditNote: (id: string, text: string) => void;
  onDeleteNote: (id: string) => void;
  onOpenNote: (note: ReadingNote) => void;
  onAddBookmark: (file: string, line: number) => void;
  onDeleteBookmark: (id: string) => void;
  onOpenBookmark: (bookmark: Bookmark) => void;
  sourceLineAt?: (file: string, line: number) => string | undefined;
  onRepairNote?: (id: string, file: string, line: number, excerpt: string) => void;
  onRepairBookmark?: (id: string, file: string, line: number, excerpt: string) => void;
}) {
  const [tab, setTab] = useState<"guide" | "check" | "notes">("guide");
  const [hintOpen, setHintOpen] = useState(false);
  useEffect(() => {
    setHintOpen(false);
  }, [lesson?.index]);
  const stop = lesson?.stops[lesson.index];
  const stopComplete = stop ? lesson?.completed.includes(stop.id) : false;
  const stopEvidence = stop ? lesson?.evidence[stop.id] : undefined;
  const evidenceStep = stopEvidence ? Number(stopEvidence.match(/\bstep (\d+)\b/i)?.[1] ?? NaN) : NaN;
  const liveStep = snapshot?.step ?? 0;
  const positionDrift = Number.isFinite(evidenceStep) && evidenceStep !== liveStep;

  return (
    <section className="guide-pane" aria-label="Guided source reading">
      <div className="guide-head">
        <div>
          <span className="guide-eyebrow">GUIDED SOURCE READING</span>
          <strong>{chapter ? `${String(chapterIndex + 1).padStart(2, "0")} · ${chapter.title}` : "Sandbox · Read the implementation"}</strong>
        </div>
        <div className="guide-tabs" role="tablist" aria-label="Reading tools">
          <button role="tab" aria-selected={tab === "guide"} className={tab === "guide" ? "selected-tab" : ""} onClick={() => setTab("guide")}>Guide</button>
          <button role="tab" aria-selected={tab === "check"} className={tab === "check" ? "selected-tab" : ""} onClick={() => setTab("check")}>Check</button>
          <button role="tab" aria-selected={tab === "notes"} className={tab === "notes" ? "selected-tab" : ""} onClick={() => setTab("notes")}>Notes <small>{notes.length}</small></button>
        </div>
        <button onClick={onOpenChapters}>{chapter ? "Next chapter →" : "Start Chapter 01"}</button>
      </div>
      {tab === "check" ? (
        check && checkResponse && onCheckResponse
          ? <div className="guide-tab-body"><ReadingCheckPanel key={chapterIndex} check={check} response={checkResponse} onChange={onCheckResponse} onRunExample={onRunCheckExample} /></div>
          : <div className="guide-empty">Select a chapter to open its independent reading check.</div>
      ) : tab === "notes" ? (
        <div className="guide-tab-body"><NotesPanel
          notes={notes}
          bookmarks={bookmarks}
          currentFile={sourceName}
          currentLine={sourceLine > 0 ? sourceLine : 1}
          chapterIndex={chapterIndex}
          onAdd={onAddNote}
          onEdit={onEditNote}
          onDelete={onDeleteNote}
          onOpen={onOpenNote}
          onAddBookmark={onAddBookmark}
          onDeleteBookmark={onDeleteBookmark}
          onOpenBookmark={onOpenBookmark}
          sourceLineAt={sourceLineAt}
          onRepairNote={onRepairNote}
          onRepairBookmark={onRepairBookmark}
        /></div>
      ) : (
        <div className="guide-body">
          <div className="guide-lesson" data-stop-id={stop?.id} data-action={stop?.action.kind}>
            {lesson && stop ? <>
              <div className="lesson-progress">
                <span>STEP {lesson.index + 1} / {lesson.stops.length}</span>
                <span className={`stop-kind ${stop.action.kind === "read" ? "stop-read" : "stop-run"}`}>{stop.sourceOnlyReason ? "Source-only" : stop.action.kind === "read" ? "Read source" : "Run to event"}</span>
                <small>{lesson.completed.length} complete</small>
              </div>
              {(stop.investigationTitle || stop.fixtureLabel) && <div className="lesson-investigation">
                <strong>{stop.investigationTitle ?? "Investigation"}</strong>
                {stop.fixtureLabel && stop.fixtureLabel !== stop.investigationTitle && <span>{stop.fixtureLabel}</span>}
              </div>}
              <p className="guide-focus">{stop.question}</p>
              <p className="guide-note">{stop.body}</p>
              {stop.sourceOnlyReason && <p className="lesson-source-only"><strong>Browser limitation:</strong> {stop.sourceOnlyReason} Read the highlighted branch and its effects; execution is disabled for this passage.</p>}
              {stop.action.kind !== "read" && <label className="prediction-field">
                <span>Predict before {stop.action.kind === "complete" ? "completing" : "running"}</span>
                <textarea aria-label={`Prediction for ${stop.title}`} value={lesson.prediction}
                  placeholder="Optional: write the branch, value or PC you expect before execution."
                  onChange={(event) => lesson.onPrediction(event.target.value)} />
              </label>}
              <div className="lesson-actions">
                <button disabled={lesson.index <= 0} onClick={() => lesson.onSelectStop(lesson.index - 1)}>← Prev</button>
                <button disabled={lesson.index >= lesson.stops.length - 1 || (stop.action.kind !== "read" && !stopComplete)}
                  onClick={() => lesson.onSelectStop(lesson.index + 1)}>Next →</button>
                {stop.action.kind === "read"
                  ? <span className="lesson-badge">{stopComplete ? "✓ read" : "reading stop"}</span>
                  : stopComplete
                    ? <button className="lesson-replay" disabled={lesson.pending} onClick={lesson.onRunAction} title="Run this verification again; prior evidence stays labeled with its capture step">
                        {lesson.pending ? "Replaying…" : "Replay to verify"}
                      </button>
                    : <button className="primary-button" disabled={lesson.pending} onClick={lesson.onRunAction}>
                        {lesson.pending ? "Running…" : stop.action.kind === "reach-opcode" ? "Run to ADD" : stop.action.kind === "step-once" ? "Step ADD →" : "Run to completion"}
                      </button>}
              </div>
              {stop.action.kind !== "read" && !stopComplete && <button className="hint-toggle" onClick={() => setHintOpen((value) => !value)}>{hintOpen ? "Hide hint" : "Show hint"}</button>}
              {hintOpen && <p className="lesson-hint">{stop.hint}</p>}
              {stopEvidence && <div className="lesson-evidence"><strong>{stopComplete ? "✓ " : ""}{stop.evidenceLabel ?? "Verified evidence"}</strong><span>{stopEvidence}</span></div>}
              {stopComplete && lesson.prediction.trim() && <div className="prediction-captured"><strong>Your prediction</strong><span>{lesson.prediction}</span></div>}
              {positionDrift && <div className="lesson-position-warning" role="status">Live VM is at step {liveStep}; this evidence was captured at step {evidenceStep}. Earlier evidence is preserved unchanged; use Replay to verify from the current live position.</div>}
              {lesson.error && <div className="lesson-error">{lesson.error}</div>}
              {lesson.canReverse && <button className="reverse-button" onClick={lesson.onReverse}>⟲ Reverse to ADD boundary</button>}
              <button className="lesson-source-link" onClick={() => onJumpLink(stop.file, stop.line)}>Read {stop.file}:{stop.line}</button>
            </> : chapter ? <>
              <p className="guide-focus">{chapter.focus}</p>
              <p className="guide-note">{chapter.note}</p>
              <div className="guide-checkpoints">
                {chapter.links.map((link) => {
                  const active = link.file === sourceName && Math.abs(link.line - sourceLine) <= 3;
                  return <button key={`${link.file}:${link.line}`} className={active ? "checkpoint-active" : ""}
                    onClick={() => onJumpLink(link.file, link.line)}>
                    <span>{active ? "▶" : "·"}</span>
                    <strong>{link.label}</strong>
                    <code>{link.file}:{link.line}</code>
                  </button>;
                })}
              </div>
              <div className="guide-lab-row">
                <span>LAB · {chapter.lab}</span>
                <button onClick={() => onLoadLab(chapter.example)}>Load experiment</button>
              </div>
            </> : <>
              <p className="guide-focus">Follow one Lua operation from source to bytecode to C.</p>
              <p className="guide-note">Click icons, struct names, and macros in the C source to preview their definitions. Turn on Follow to let the debugger bring the active implementation line into view. Pick a chapter from the map for a curated investigation.</p>
              <div className="guide-levels">
                <div><span>LUA</span><strong>line {snapshot?.event.valid ? snapshot.event.line : "—"}</strong></div>
                <div><span>BYTECODE</span><strong>{explanation?.title ?? "—"} · PC {activePc >= 0 ? activePc : "—"}</strong></div>
                <div><span>C</span><strong>{activeTrace ? `${activeTrace.file}:${activeTrace.line}` : sourceName}</strong></div>
              </div>
            </>}
          </div>
          <div className="guide-current">
            <div className="guide-current-head">
              <span>WHAT THIS STEP DOES</span>
              <code>{activeProto?.name || "main chunk"} · PC {activePc >= 0 ? activePc : "—"}</code>
            </div>
            {explanation ? <>
              <div className="guide-expression">{explanation.expression}</div>
              <p>{explanation.summary}</p>
              {concepts.length > 0 && <div className="concept-card">
                <div className="concept-card-head">
                  <span>CONCEPT {activeConcept + 1} / {concepts.length}</span>
                  <div>
                    <button disabled={activeConcept <= 0} onClick={() => onSelectConcept(activeConcept - 1)}>← Prev</button>
                    <button disabled={activeConcept >= concepts.length - 1} onClick={() => onSelectConcept(activeConcept + 1)}>Next →</button>
                  </div>
                </div>
                <strong>{concepts[activeConcept]?.label}</strong>
                <p>{concepts[activeConcept]?.summary}</p>
                <button className="concept-source-link" onClick={() => {
                  const concept = concepts[activeConcept];
                  if (concept) onJumpLink(concept.file, concept.line);
                }}>{concepts[activeConcept]?.file}:{concepts[activeConcept]?.line}</button>
              </div>}
              <div className="guide-followup">
                Read <button onClick={() => onJumpLink("lvm.c", sourceLine)}>{sourceName}:{sourceLine || "—"}</button>
                {activeTrace && <span> · last hook <code>{activeTrace.file}:{activeTrace.line}</code> {activeTrace.category}.{activeTrace.name}</span>}
              </div>
            </> : <p>Compile and step the chunk to see the meaning of the current bytecode instruction.</p>}
          </div>
        </div>
      )}
    </section>
  );
}
