import { useMemo, useState } from "react";
import type { LuaChange, LuaTrace, LuaTransition } from "../worker/protocol";
import "./execution-timeline.css";

export type ExecutionTimelineItem =
  | { kind: "transition"; position: number; transition: LuaTransition; label?: string }
  | { kind: "event"; position: number; event: LuaTrace; label?: string }
  | { kind: "watch-match"; position: number; change: LuaChange; watchLabel: string; label?: string };

export type ExecutionTimelineTrack = {
  id: string;
  label: string;
  items: readonly ExecutionTimelineItem[];
};

export type ExecutionTimelineProps = {
  tracks: readonly ExecutionTimelineTrack[];
  cursor: number;
  range: { start: number; end: number };
  history: { earliest: number; latest: number; hasEarlier: boolean; hasLater: boolean };
  unavailable?: boolean | string;
  onSeek?: (position: number) => void;
  message?: string;
  className?: string;
  defaultExpanded?: boolean;
};

export function clampTimelinePosition(position: number, start: number, end: number): number {
  const low = Math.min(start, end);
  const high = Math.max(start, end);
  return Math.max(low, Math.min(high, Number.isFinite(position) ? position : low));
}

export function timelineSeekForKey(key: string, cursor: number, start: number, end: number): number | null {
  if (key === "ArrowLeft" || key === "ArrowDown") return clampTimelinePosition(cursor - 1, start, end);
  if (key === "ArrowRight" || key === "ArrowUp") return clampTimelinePosition(cursor + 1, start, end);
  if (key === "Home") return Math.min(start, end);
  if (key === "End") return Math.max(start, end);
  return null;
}

export function groupTimelineItems(tracks: readonly ExecutionTimelineTrack[]): Map<string, ExecutionTimelineItem[]> {
  const grouped = new Map<string, ExecutionTimelineItem[]>();
  for (const track of tracks) grouped.set(track.id, [...track.items].sort((a, b) => a.position - b.position));
  return grouped;
}

const MAX_TICKS = 200;

export function ExecutionTimeline({
  tracks, cursor, range, history, unavailable, onSeek, className,
  message, defaultExpanded = false,
}: ExecutionTimelineProps) {
  const [activeTrack, setActiveTrack] = useState(tracks[0]?.id ?? "");
  const [expanded, setExpanded] = useState(defaultExpanded);
  const start = Math.min(range.start, range.end);
  const end = Math.max(range.start, range.end);
  const position = clampTimelinePosition(cursor, start, end);
  const selected = tracks.find((track) => track.id === activeTrack) ?? tracks[0];
  const grouped = useMemo(() => groupTimelineItems(tracks), [tracks]);
  const ticks = (selected ? grouped.get(selected.id) ?? [] : [])
    .filter((item) => item.position >= start && item.position <= end)
    .slice(0, MAX_TICKS);
  const unavailableText = typeof unavailable === "string" ? unavailable : unavailable ? "Recorded data is unavailable." : null;

  return <section className={`execution-timeline ${className ?? ""}`} aria-label="Visual execution history">
    <div className="execution-timeline-heading">
      <span className="timeline-label">EXECUTION</span>
      <span className="timeline-current">Step {String(position).padStart(5, "0")}</span>
      {message && <span className="timeline-event" role="status">{message}</span>}
      <button type="button" className="execution-timeline-expand" aria-expanded={expanded} aria-controls="execution-timeline-details" onClick={() => setExpanded((value) => !value)}>
        {expanded ? "Hide tracks" : "Tracks"}
      </button>
    </div>
    <div className="execution-timeline-range" aria-label={`Available range ${start} to ${end}`}>
      <span>{start}</span>
      <div className="execution-timeline-rail">
        <input
          type="range" min={start} max={end} value={position}
          aria-label="Execution timeline" aria-valuetext={`Position ${position}`}
          disabled={!onSeek || Boolean(unavailableText)}
          onChange={(event) => onSeek?.(clampTimelinePosition(Number(event.currentTarget.value), start, end))}
        />
        <div className="execution-timeline-ticks" role="group" aria-label={`${selected?.label ?? "Execution"} events`}>
          {ticks.map((item, index) => {
            const label = item.label ?? (item.kind === "transition" ? item.transition.description : item.kind === "event" ? item.event.name : `${item.watchLabel}: ${item.change.label}`);
            const offset = end === start ? 0 : ((item.position - start) / (end - start)) * 100;
            return <button
              type="button" key={`${item.kind}-${item.position}-${index}`}
              className={`execution-timeline-tick execution-timeline-tick-${item.kind}`}
              style={{ left: `${offset}%` }}
              aria-label={`${item.kind} at ${item.position}: ${label}`}
              aria-current={item.position === position ? "step" : undefined}
              disabled={!onSeek || Boolean(unavailableText)}
              onClick={() => onSeek?.(clampTimelinePosition(item.position, start, end))}
              title={label}
            />;
          })}
        </div>
      </div>
      <span>{end}</span>
    </div>
    {expanded && <div id="execution-timeline-details" className="execution-timeline-details">
      <div role="group" aria-label="Timeline tracks" className="execution-timeline-tracks">
        {tracks.map((track) => <button
          type="button" key={track.id} aria-pressed={track.id === selected?.id}
          onClick={() => setActiveTrack(track.id)}
        >{track.label}</button>)}
      </div>
      {unavailableText && <p role="status">Unavailable — {unavailableText}</p>}
      {(history.hasEarlier || history.hasLater) && <p role="status">
        {history.hasEarlier && `Earlier history before ${history.earliest} is not loaded. `}
        {history.hasLater && `Later history after ${history.latest} is not loaded.`}
      </p>}
      <p className="execution-timeline-cursor" aria-live="polite">
        Inspecting {position}{selected ? ` · ${selected.label}` : ""}
      </p>
    </div>}
  </section>;
}
