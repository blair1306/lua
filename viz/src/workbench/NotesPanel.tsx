import { useState } from "react";
import { searchNotes, type Bookmark, type ReadingNote } from "./workspaceData";

export function NotesPanel({
  notes,
  bookmarks,
  currentFile,
  currentLine,
  chapterIndex,
  onAdd,
  onEdit,
  onDelete,
  onOpen,
  onAddBookmark,
  onDeleteBookmark,
  onOpenBookmark,
  sourceLineAt,
  onRepairNote,
  onRepairBookmark,
}: {
  notes: ReadingNote[];
  bookmarks: Bookmark[];
  currentFile: string;
  currentLine: number;
  chapterIndex: number;
  onAdd: (text: string, file: string, line: number) => void;
  onEdit: (id: string, text: string) => void;
  onDelete: (id: string) => void;
  onOpen: (note: ReadingNote) => void;
  onAddBookmark: (file: string, line: number) => void;
  onDeleteBookmark: (id: string) => void;
  onOpenBookmark: (bookmark: Bookmark) => void;
  sourceLineAt?: (file: string, line: number) => string | undefined;
  onRepairNote?: (id: string, file: string, line: number, excerpt: string) => void;
  onRepairBookmark?: (id: string, file: string, line: number, excerpt: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string>();
  const [editDraft, setEditDraft] = useState("");
  const matches = searchNotes(notes, query);
  const excerptAt = (file: string, line: number) => sourceLineAt?.(file, line);
  const isStale = (item: { file: string; line: number; excerpt?: string }) => {
    if (item.excerpt === undefined || !sourceLineAt) return false;
    const current = excerptAt(item.file, item.line);
    return current !== undefined && current !== item.excerpt;
  };
  return (
    <div className="notes-panel">
      <div className="notes-head">
        <input aria-label="Search notes" placeholder="Search notes…" value={query} onChange={(event) => setQuery(event.target.value)} />
        <span>{matches.length} note{matches.length === 1 ? "" : "s"} · anchored at {currentFile}:{currentLine}</span>
      </div>
      <div className="notes-list">
        {matches.length ? matches.slice().reverse().map((note) => editingId === note.id
          ? <div className="note-row note-row-editing" key={note.id}>
              <textarea aria-label={`Edit note at ${note.file}:${note.line}`} value={editDraft} onChange={(event) => setEditDraft(event.target.value)} />
              <button className="note-save" onClick={() => { if (editDraft.trim()) onEdit(note.id, editDraft.trim()); setEditingId(undefined); }}>Save</button>
              <button className="note-delete" aria-label={`Cancel editing note at ${note.file}:${note.line}`} onClick={() => setEditingId(undefined)}>×</button>
            </div>
          : <div className="note-row" key={note.id}>
              <button className="note-open" onClick={() => onOpen(note)}>
                <strong>{note.file}:{note.line}{isStale(note) && <em className="anchor-warning"> · anchor changed</em>}</strong>
                <span>{note.text}</span>
              </button>
              {isStale(note) && onRepairNote && <button className="note-repair" title={`Move to ${currentFile}:${currentLine}`} onClick={() => onRepairNote(note.id, currentFile, currentLine, excerptAt(currentFile, currentLine) ?? "")}>Re-anchor here</button>}
              <button className="note-edit" aria-label={`Edit note at ${note.file}:${note.line}`} onClick={() => { setEditingId(note.id); setEditDraft(note.text); }}>✎</button>
              <button className="note-delete" aria-label={`Delete note at ${note.file}:${note.line}`} onClick={() => onDelete(note.id)}>×</button>
            </div>) : <div className="notes-empty">No notes yet. Write a note anchored to the current source line.</div>}
      </div>
      <div className="note-composer">
        <textarea aria-label="New note" placeholder={`Note at ${currentFile}:${currentLine}…`} value={draft}
          onChange={(event) => setDraft(event.target.value)} />
        <button disabled={!draft.trim()} onClick={() => { onAdd(draft.trim(), currentFile, currentLine); setDraft(""); }}>Add note</button>
      </div>
      <div className="bookmarks-head">
        <strong>BOOKMARKS</strong>
        <button onClick={() => onAddBookmark(currentFile, currentLine)}>+ Bookmark {currentFile}:{currentLine}</button>
      </div>
      <div className="bookmarks-list">
        {bookmarks.length ? bookmarks.slice().reverse().map((bookmark) => <div className="bookmark-row" key={bookmark.id}>
          <button className="bookmark-open" onClick={() => onOpenBookmark(bookmark)}>
            <strong>{bookmark.label}{isStale(bookmark) && <em className="anchor-warning"> · anchor changed</em>}</strong><span>{bookmark.chapterIndex >= 0 ? `Chapter ${String(bookmark.chapterIndex + 1).padStart(2, "0")}` : "Sandbox"}</span>
          </button>
          {isStale(bookmark) && onRepairBookmark && <button className="note-repair" onClick={() => onRepairBookmark(bookmark.id, currentFile, currentLine, excerptAt(currentFile, currentLine) ?? "")}>Re-anchor here</button>}
          <button className="note-delete" aria-label={`Delete bookmark ${bookmark.label}`} onClick={() => onDeleteBookmark(bookmark.id)}>×</button>
        </div>) : <div className="notes-empty">No bookmarks. Bookmark the current source line to return later.</div>}
      </div>
    </div>
  );
}
