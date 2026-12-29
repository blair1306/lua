import { useMemo, useState } from "react";
import type { LuaChange, LuaTimelineEvent, LuaTransition } from "../worker/protocol";
import "./execution-timeline.css";

export type ExecutionTimelineItem =
  | { kind: "breakpoint"; position: number; label: string }
  | { kind: "transition"; position: number; transition: LuaTransition; label?: string }
  | { kind: "event"; position: number; event: Omit<LuaTimelineEvent, "runtimeHook"> & { runtimeHook?: number }; label?: string }
  | { kind: "watch-match"; position: number; change: LuaChange; watchLabel: string; label?: string };

export type ExecutionTimelineTrack = {
  id: string;
  label: string;
  items: readonly ExecutionTimelineItem[] | (() => readonly ExecutionTimelineItem[]);
};

export type ExecutionTimelineProps = {
  tracks: readonly ExecutionTimelineTrack[];
  cursor: number;
  range: { start: number; end: number };
  history: { earliest: number; latest: number; hasEarlier: boolean; hasLater: boolean };
  unavailable?: boolean | string;
  onSeek?: (position: number) => void;
  hook?: number;
  pc?: number;
  onHook?: (hook: number) => void;
  onPc?: (pc: number) => boolean;
  requested?: number;
  running?: boolean;
  message?: string;
  replayProgress?: { requestedStep: number; currentStep: number; checkpointStep: number };
  onCancelReplay?: () => void;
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
  for (const track of tracks) {
    const items = typeof track.items === "function" ? track.items() : track.items;
    grouped.set(track.id, [...items].sort((a, b) => a.position - b.position));
  }
  return grouped;
}

const MAX_TICKS = 200;

function markerLabel(item: ExecutionTimelineItem) {
  if (item.kind === "breakpoint") return item.label;
  if (item.kind === "event") return `${item.event.name} · hook ${item.event.runtimeHook ?? "unavailable"} · ${item.event.file}:${item.event.line}`;
  return item.label ?? (item.kind === "transition" ? item.transition.description : `${item.watchLabel}: ${item.change.label}`);
}

export function sampleTimelineItems(
  items: readonly ExecutionTimelineItem[],
  limit = MAX_TICKS,
  cursor?: number,
): ExecutionTimelineItem[] {
  const sorted = [...items].sort((a, b) => a.position - b.position);
  const count = Math.max(0, Math.floor(limit));
  if (sorted.length <= count) return sorted;
  if (count === 0) return [];
  if (count === 1) return [sorted.at(-1)!];

  const indexes = new Set<number>();
  for (let index = 0; index < count; index += 1) {
    indexes.add(Math.round(index * (sorted.length - 1) / (count - 1)));
  }
  if (cursor !== undefined && ![...indexes].some((index) => sorted[index]?.position === cursor)) {
    let nearestIndex = 0;
    for (let index = 1; index < sorted.length; index += 1) {
      if (Math.abs(sorted[index]!.position - cursor) < Math.abs(sorted[nearestIndex]!.position - cursor)) {
        nearestIndex = index;
      }
    }
    if (![...indexes].some((index) => sorted[index]?.position === sorted[nearestIndex]?.position)) {
      const replaceable = [...indexes]
        .filter((index) => index !== 0 && index !== sorted.length - 1)
        .sort((left, right) =>
          Math.abs(sorted[right]!.position - cursor) - Math.abs(sorted[left]!.position - cursor))[0];
      if (replaceable !== undefined) indexes.delete(replaceable);
      indexes.add(nearestIndex);
    }
  }
  return [...indexes].sort((a, b) => a - b).map((index) => sorted[index]!);
}

export type TimelineMarkerGroup = {
  id: string;
  position: number;
  items: ExecutionTimelineItem[];
};

export function aggregateTimelineItems(
  items: readonly ExecutionTimelineItem[],
  start: number,
  end: number,
  maxGroups = MAX_TICKS,
): TimelineMarkerGroup[] {
  const low = Math.min(start, end);
  const high = Math.max(start, end);
  const sorted = [...items]
    .filter((item) => item.position >= low && item.position <= high)
    .sort((a, b) => a.position - b.position);
  const limit = Math.max(1, Math.floor(maxGroups));
  const groups = new Map<string, ExecutionTimelineItem[]>();
  for (const item of sorted) {
    const bucket = sorted.length <= limit || high === low
      ? `step:${item.position}`
      : `range:${Math.min(limit - 1, Math.floor(((item.position - low) / (high - low)) * limit))}`;
    const group = groups.get(bucket) ?? [];
    group.push(item);
    groups.set(bucket, group);
  }
  return [...groups].map(([id, group]) => ({
    id,
    position: group.reduce((sum, item) => sum + item.position, 0) / group.length,
    items: group,
  }));
}

export function parseTimelinePosition(value: string, cursor: number): number | null {
  const input = value.trim();
  if (!/^(?:\d+|[+-]\d+)$/.test(input)) return null;
  const amount = Number(input);
  if (!Number.isSafeInteger(amount)) return null;
  const target = /^[+-]/.test(input) ? cursor + amount : amount;
  return Number.isSafeInteger(target) ? Math.max(0, target) : null;
}

export function ExecutionTimeline({
  tracks, cursor, range, history, unavailable, onSeek, className, hook, pc, onHook, onPc, requested, running,
  message, replayProgress, onCancelReplay, defaultExpanded = false,
}: ExecutionTimelineProps) {
  const [activeTrack, setActiveTrack] = useState(tracks[0]?.id ?? "");
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [positionInput, setPositionInput] = useState<string | null>(null);
  const [positionError, setPositionError] = useState(false);
  const [coordinate, setCoordinate] = useState("VM step");
  const [markerIndex, setMarkerIndex] = useState(0);
  const [openMarkerGroup, setOpenMarkerGroup] = useState<string>();
  const [markerItemsVisible, setMarkerItemsVisible] = useState(50);
  const start = Math.min(range.start, range.end);
  const end = Math.max(range.start, range.end);
  const position = clampTimelinePosition(cursor, start, end);
  const selected = tracks.find((track) => track.id === activeTrack) ?? tracks[0];
  const markerGroups = useMemo(
    () => aggregateTimelineItems(typeof selected?.items === "function" ? selected.items() : selected?.items ?? [], start, end),
    [selected, start, end],
  );
  const selectedMarkerGroup = markerGroups.find((group) => group.id === openMarkerGroup);
  const markerItems = selectedMarkerGroup?.items.slice(markerItemsVisible - 50, markerItemsVisible) ?? [];
  const origin = coordinate === "PC" ? pc ?? 0 : coordinate === "hook" ? hook ?? 0 : requested ?? position;
  const seekItem = (item: ExecutionTimelineItem) => {
    if (item.kind === "event" && onHook) {
      if (item.event.runtimeHook) onHook(item.event.runtimeHook);
    } else onSeek?.(item.position);
  };
  const unavailableText = typeof unavailable === "string" ? unavailable : unavailable ? "Recorded data is unavailable." : null;

  return <section className={`execution-timeline ${className ?? ""}`} aria-label="Visual execution history">
    <div className="execution-timeline-heading">
      <span className="timeline-label">EXECUTION</span>
      <span className="timeline-current">Step {String(position).padStart(5, "0")}</span>
      <form className="execution-timeline-goto" onSubmit={(event) => {
        event.preventDefault();
        const target = parseTimelinePosition(positionInput ?? String(origin), origin);
        if (target === null || !onSeek || unavailableText) {
          setPositionError(true);
          return;
        }
        setPositionError(false);
        setPositionInput(null);
        if (coordinate === "PC") setPositionError(!onPc?.(target));
        else if (coordinate === "hook") onHook?.(target);
        else onSeek(target);
      }}>
        <select aria-label="Go to coordinate" value={coordinate} onChange={(event) => {
          setCoordinate(event.target.value); setPositionInput(null); setPositionError(false);
        }}>
          <option>VM step</option>
          {onHook && <option>hook</option>}
          {onPc && <option>PC</option>}
        </select>
        <input
          id="execution-timeline-goto"
          type="text"
          aria-label={`Go to ${coordinate}`}
          aria-invalid={positionError || undefined}
          aria-describedby={positionError ? "execution-timeline-goto-error" : undefined}
          placeholder="step or ±offset"
          value={positionInput ?? String(origin)}
          onKeyDown={(event) => { if (event.key === "Escape") setPositionInput(null); }}
          disabled={!onSeek || Boolean(unavailableText)}
          onChange={(event) => {
            setPositionInput(event.currentTarget.value);
            setPositionError(false);
          }}
        />
        <button type="submit" disabled={!onSeek || Boolean(unavailableText)}>Go</button>
      </form>
      {message && <span className="timeline-event" title={message} role={running ? undefined : "status"}>{message}</span>}
      {replayProgress && onCancelReplay && <button type="button" className="execution-timeline-cancel" onClick={onCancelReplay}>
        Cancel replay to {replayProgress.requestedStep}
      </button>}
      <button type="button" className="execution-timeline-expand" aria-expanded={expanded} aria-controls="execution-timeline-details" onClick={() => setExpanded((value) => !value)}>
        {expanded ? "Hide tracks" : "Tracks"}
      </button>
    </div>
    {positionError && <p id="execution-timeline-goto-error" className="execution-timeline-error" role="alert">
        Enter a valid {coordinate} or signed offset, such as 326, +25 or -10.
    </p>}
    <div className="execution-timeline-range" aria-label={`Available range ${start} to ${end}`}>
      <span>{start}</span>
      <div className="execution-timeline-rail">
        <input
          type="range" min={start} max={end} value={clampTimelinePosition(requested ?? position, start, end)}
          aria-label="Execution timeline" aria-valuetext={`Position ${position}`}
          disabled={!onSeek || Boolean(unavailableText)}
          onChange={(event) => onSeek?.(clampTimelinePosition(Number(event.currentTarget.value), start, end))}
        />
        <div className="execution-timeline-ticks" role="group" aria-label={`${selected?.label ?? "Execution"} markers`}>
          {markerGroups.map((group, index) => {
            const item = group.items[0]!;
            const label = markerLabel(item);
            const offset = end === start ? 0 : ((group.position - start) / (end - start)) * 100;
            const count = group.items.length;
            return <button
              type="button" key={group.id}
              tabIndex={index === Math.min(markerIndex, markerGroups.length - 1) ? 0 : -1}
              onKeyDown={(event) => {
                const next = timelineSeekForKey(event.key, index, 0, markerGroups.length - 1);
                if (next === null) return;
                event.preventDefault();
                setMarkerIndex(next);
                (event.currentTarget.parentElement?.children[next] as HTMLElement)?.focus();
              }}
              className={`execution-timeline-tick execution-timeline-tick-${item.kind}`}
              style={{ left: `${offset}%` }}
              aria-label={count === 1 ? `${item.kind} at ${item.position}: ${label}` :
                `${count} recorded items, steps ${item.position} to ${group.items.at(-1)!.position}: ${label}`}
              aria-current={group.items.some((marker) => marker.position === position) ? "step" : undefined}
              aria-expanded={count > 1 ? openMarkerGroup === group.id : undefined}
              disabled={!onSeek || Boolean(unavailableText)}
              onClick={() => {
                if (count === 1) seekItem(item);
                else {
                  setOpenMarkerGroup((current) => current === group.id ? undefined : group.id);
                  setMarkerItemsVisible(50);
                  setExpanded(true);
                }
              }}
              title={count === 1 ? label : `${count} recorded events · open for individual navigation`}
            >{count > 1 ? count : ""}</button>;
          })}
        </div>
      </div>
      <span>{end}</span>
    </div>
    {expanded && <div id="execution-timeline-details" className="execution-timeline-details">
      <div role="group" aria-label="Timeline tracks" className="execution-timeline-tracks">
        {tracks.map((track) => <button
          type="button" key={track.id} aria-pressed={track.id === selected?.id}
          onClick={() => { setActiveTrack(track.id); setMarkerIndex(0); setOpenMarkerGroup(undefined); }}
        >{track.label}</button>)}
      </div>
      {unavailableText && <p role="status">Unavailable — {unavailableText}</p>}
      {(history.hasEarlier || history.hasLater) && <p role="status">
        {history.hasEarlier && `Earlier history before ${history.earliest} is not loaded. `}
        {history.hasLater && `Later history after ${history.latest} is not loaded.`}
      </p>}
      <p className="execution-timeline-cursor">
        Inspecting {position}{selected ? ` · ${selected.label}` : ""}
      </p>
      {selectedMarkerGroup && <div className="execution-timeline-marker-details" role="group" aria-label={`Individual events in marker group (${selectedMarkerGroup.items.length})`}>
        <strong>{selectedMarkerGroup.items.length} recorded items near step {Math.round(selectedMarkerGroup.position)}</strong>
        <ul>
          {markerItems.map((item, index) => {
            const label = markerLabel(item);
            return <li key={`${item.kind}-${item.position}-${index}`}>
              <button type="button" disabled={!onSeek || Boolean(unavailableText)} onClick={() => seekItem(item)}>
                Step {item.position} · {item.kind} · {label}
              </button>
            </li>;
          })}
        </ul>
        {markerItemsVisible > 50 && <button type="button" onClick={() => setMarkerItemsVisible((count) => count - 50)}>Previous 50</button>}
        {markerItemsVisible < selectedMarkerGroup.items.length && <button type="button" onClick={() => setMarkerItemsVisible((count) => count + 50)}>
          Show next {Math.min(50, selectedMarkerGroup.items.length - markerItemsVisible)} items
        </button>}
        <button type="button" onClick={() => setOpenMarkerGroup(undefined)}>Close marker details</button>
      </div>}
    </div>}
  </section>;
}
