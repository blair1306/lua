import { memo, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { LuaChange, LuaHistoryEntry, LuaTrace, LuaWatch } from "../worker/protocol";
import {
  changeKindLabel,
  describeAvailability,
  eventKindLabel,
  eventKindOptionLabel,
  eventKindOptions,
  eventRowKey,
  eventSubjectLabel,
  filterChanges,
  formatChangeArrow,
  formatSubject,
  groupChangesByTransition,
  groupEventsByKind,
  type ChangeGroup,
  type DataAvailability,
  type WatchEntry,
} from "../engine/machineModel";
import { WatchPanel } from "./WatchPanel";
import "../machine.css";

export type { ChangeGroup, DataAvailability, WatchEntry } from "../engine/machineModel";

export type ChangesTab = "changes" | "watches" | "events" | "console" | "raw";

// Retained observations are immutable. Keep the selection and seek handlers
// on the parent buttons so they always see the current runtime position.
const ChangeDetails = memo(function ChangeDetails({ change }: { change: LuaChange }) {
  return <>
    <span className="machine-v2-badge machine-v2-change-kind">{changeKindLabel(change.kind)}</span>
    <span className="machine-v2-change-main">
      <span className="machine-v2-change-label">{change.label}</span>
      <span className="machine-v2-change-subject">
        <span>{formatSubject(change.subject)}</span>
        {change.local ? <span className="machine-v2-muted">local {change.local}</span> : null}
        {change.field !== undefined ? <span className="machine-v2-muted">field {change.field}</span> : null}
        {change.objectId ? <span className="machine-v2-muted">object {change.objectId}</span> : null}
      </span>
      <span className="machine-v2-change-values">{formatChangeArrow(change)}</span>
    </span>
    {change.activation || change.frameAddress !== undefined ? <span className="machine-v2-change-scope">
      {change.activation ?? ""}{change.frameAddress !== undefined ? ` · frame 0x${change.frameAddress.toString(16)}` : ""}
    </span> : null}
  </>;
});

export const CHANGES_TABS: Array<{ id: ChangesTab; label: string }> = [
  { id: "changes", label: "Changes" },
  { id: "watches", label: "Watches" },
  { id: "events", label: "Events" },
  { id: "console", label: "Console" },
  { id: "raw", label: "Raw memory" },
];

export type ChangesPaneProps = {
  activeTab?: ChangesTab;
  defaultTab?: ChangesTab;
  onTabChange?: (tab: ChangesTab) => void;

  /* Changes tab */
  changes?: LuaChange[];
  changeEntries?: LuaHistoryEntry[];
  changeGroups?: ChangeGroup[];
  changeAvailability?: DataAvailability;
  selectedChangeId?: string;
  followLatestChange?: boolean;
  onFollowLatestChange?: () => void;
  /** Selects a change row (and typically focuses its subject). */
  onSelectChange?: (change: LuaChange) => void;
  /** Optional explicit subject focus invoked when a change row is selected. */
  onFocusSubject?: (subject: string | number, change: LuaChange) => void;
  onPreviousChange?: (target?: LuaChange) => void;
  onNextChange?: (target?: LuaChange) => void;
  canPreviousChange?: boolean;
  canNextChange?: boolean;
  changeFilter?: string;
  onFilterChange?: (query: string) => void;
  /** Explicit seek action, separate from selecting a change for inspection. */
  onGoToChange?: (change: LuaChange, group: ChangeGroup) => void;
  onLoadOlderChanges?: () => void;
  canLoadOlderChanges?: boolean;
  loadingChanges?: boolean;
  changeSeekStatus?: string;

  /* Watches tab */
  watchEntries?: WatchEntry[];
  watchChanges?: LuaChange[];
  watchAvailability?: DataAvailability;
  selectedWatchId?: string;
  busyWatchId?: string | null;
  onAddWatch?: (watch: LuaWatch) => void;
  onRemoveWatch?: (watch: LuaWatch, id: string) => void;
  onRunUntilChanged?: (watch: LuaWatch, id: string) => void;
  onCancelRun?: (watch: LuaWatch, id: string) => void;
  onSelectWatch?: (watch: LuaWatch, id: string) => void;
  onSelectWatchMatch?: (change: LuaChange, watch: LuaWatch) => void;

  /* Events tab */
  eventEntries?: LuaHistoryEntry[];
  eventAvailability?: DataAvailability;
  selectedEventKey?: string;
  /** Browse selection only; does not seek execution. */
  onSelectEvent?: (event: LuaTrace, entry: LuaHistoryEntry) => void;
  /** Explicit seek callback, separate from browsing. */
  onGoToEvent?: (event: LuaTrace, entry: LuaHistoryEntry) => void;
  eventKind?: string;
  onEventKindChange?: (kind: string) => void;
  eventSubject?: string;
  onEventSubjectChange?: (subject: string) => void;
  onLoadOlderEvents?: () => void;
  canLoadOlderEvents?: boolean;
  loadingEvents?: boolean;
  eventTotal?: number;

  /* Console / Raw memory slots */
  console?: ReactNode;
  rawMemory?: ReactNode;
  className?: string;
};

function AvailabilityNotices({ availability, noun }: { availability?: DataAvailability; noun: string }) {
  const notices = describeAvailability(availability, noun);
  if (!notices.length) return null;
  return <div className="machine-v2-availability-notices">
    {notices.map((notice, index) => <p key={`${notice.tone}-${index}`} className={`machine-v2-notice machine-v2-notice-${notice.tone}`} role="status">{notice.text}</p>)}
  </div>;
}

export function ChangesPane({
  activeTab,
  defaultTab = "changes",
  onTabChange,
  changes,
  changeEntries,
  changeGroups,
  changeAvailability,
  selectedChangeId,
  followLatestChange,
  onFollowLatestChange,
  onSelectChange,
  onFocusSubject,
  onPreviousChange,
  onNextChange,
  canPreviousChange,
  canNextChange,
  changeFilter,
  onFilterChange,
  onGoToChange,
  onLoadOlderChanges,
  canLoadOlderChanges,
  loadingChanges,
  changeSeekStatus,
  watchEntries = [],
  watchChanges,
  watchAvailability,
  selectedWatchId,
  busyWatchId,
  onAddWatch,
  onRemoveWatch,
  onRunUntilChanged,
  onCancelRun,
  onSelectWatch,
  onSelectWatchMatch,
  eventEntries,
  eventAvailability,
  selectedEventKey,
  onSelectEvent,
  onGoToEvent,
  eventKind,
  onEventKindChange,
  eventSubject,
  onEventSubjectChange,
  onLoadOlderEvents,
  canLoadOlderEvents,
  loadingEvents,
  eventTotal,
  console,
  rawMemory,
  className,
}: ChangesPaneProps) {
  const [internalTab, setInternalTab] = useState<ChangesTab>(defaultTab);
  const tab = activeTab ?? internalTab;
  const setTab = (next: ChangesTab) => {
    if (activeTab === undefined) setInternalTab(next);
    onTabChange?.(next);
  };
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const selectedChangeRef = useRef<HTMLButtonElement | null>(null);
  const [internalFilter, setInternalFilter] = useState("");
  const [internalKindFilter, setInternalKindFilter] = useState("");
  const [internalSubjectFilter, setInternalSubjectFilter] = useState("");
  const query = changeFilter ?? internalFilter;
  const setQuery = (next: string) => {
    if (changeFilter === undefined) setInternalFilter(next);
    onFilterChange?.(next);
  };
  const kindFilter = eventKind ?? internalKindFilter;
  const setKindFilter = (next: string) => {
    if (eventKind === undefined) setInternalKindFilter(next);
    onEventKindChange?.(next);
  };
  const subjectFilter = eventSubject ?? internalSubjectFilter;
  const setSubjectFilter = (next: string) => {
    if (eventSubject === undefined) setInternalSubjectFilter(next);
    onEventSubjectChange?.(next);
  };

  /* Changes model */
  const derivedGroups: ChangeGroup[] = changeGroups && changeGroups.length > 0
    ? changeGroups
    : changeEntries && changeEntries.length > 0
      ? groupChangesByTransition(changeEntries)
      : changes && changes.length > 0
        ? [{ id: "changes", title: "Observed changes", order: 1, changes }]
        : [];
  const flatChanges = derivedGroups.flatMap((group) => group.changes);
  const allowedChanges = query ? new Set(filterChanges(flatChanges, query)) : null;
  const filteredGroups = derivedGroups
    .map((group) => ({
      group,
      rows: group.changes
        .map((change, index) => ({ change, index }))
        .filter((row) => !allowedChanges || allowedChanges.has(row.change)),
    }))
    .filter((item) => item.rows.length > 0);
  const visibleChangeCount = filteredGroups.reduce((total, item) => total + item.rows.length, 0);
  const visibleChanges = filteredGroups.flatMap(({ rows }) => rows.map(({ change }) => change));
  const selectedChangeIndex = selectedChangeId
    ? visibleChanges.findIndex((change) => change.id === selectedChangeId)
    : -1;
  const hasChangeNavigation = Boolean(onSelectChange || onPreviousChange || onNextChange);
  useEffect(() => {
    if (query && selectedChangeIndex < 0 && visibleChanges.length && tab === "changes") onSelectChange?.(visibleChanges[0]);
  }, [query]);
  const previousDisabled = visibleChanges.length === 0
    || (!onPreviousChange && !onSelectChange)
    || selectedChangeIndex === 0;
  const nextDisabled = visibleChanges.length === 0
    || (!onNextChange && !onSelectChange)
    || selectedChangeIndex === visibleChanges.length - 1;
  const goRelativeChange = (delta: number) => {
    const callback = delta < 0 ? onPreviousChange : onNextChange;
    if (visibleChanges.length === 0) return;
    const start = selectedChangeIndex >= 0 ? selectedChangeIndex : delta > 0 ? -1 : visibleChanges.length;
    const target = visibleChanges[Math.max(0, Math.min(visibleChanges.length - 1, start + delta))];
    if (target && callback) callback(target);
    else if (target) onSelectChange?.(target);
  };
  const hasAnyChanges = flatChanges.length > 0;
  const changesUnavailable = describeAvailability(changeAvailability, "changes").some((notice) => notice.tone === "unavailable");

  useEffect(() => {
    if (tab === "changes" && selectedChangeId) selectedChangeRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedChangeId, tab]);

  /* Events model */
  const eventCount = eventEntries?.reduce((count, entry) => count + (entry?.trace ? 1 : 0), 0) ?? 0;
  const kindOptions = tab === "events" ? eventKindOptions(eventEntries) : [];
  const effectiveKindOptions = kindFilter && !kindOptions.includes(kindFilter) ? [...kindOptions, kindFilter] : kindOptions;
  const eventGroups = tab === "events" ? groupEventsByKind(eventEntries, { kind: kindFilter, subject: subjectFilter }) : [];
  const filteredCount = eventGroups.reduce((count, group) => count + group.entries.length, 0);
  const hasEventFilters = Boolean(kindFilter || subjectFilter.trim());
  const eventsUnavailable = describeAvailability(eventAvailability, "events").some((notice) => notice.tone === "unavailable");

  const onTabKeyDown = (event: KeyboardEvent<HTMLElement>, current: ChangesTab) => {
    const index = CHANGES_TABS.findIndex((item) => item.id === current);
    let nextIndex = index;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % CHANGES_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + CHANGES_TABS.length) % CHANGES_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = CHANGES_TABS.length - 1;
    else return;
    event.preventDefault();
    const next = CHANGES_TABS[nextIndex];
    if (!next) return;
    setTab(next.id);
    tabRefs.current[next.id]?.focus();
  };

  const tabCounts: Partial<Record<ChangesTab, number>> = {
    changes: flatChanges.length,
    watches: watchEntries.length,
    events: eventCount,
  };

  return <section className={`machine-v2-pane machine-v2-changes ${className ?? ""}`} aria-label="Changes, watches and events">
    <div className="machine-v2-changes-tabs" role="tablist" aria-label="History and inspectors">
      {CHANGES_TABS.map((item) => {
        const selected = item.id === tab;
        const count = tabCounts[item.id];
        return <button
          key={item.id}
          ref={(node) => { tabRefs.current[item.id] = node; }}
          type="button"
          role="tab"
          id={`machine-v2-tab-${baseId}-${item.id}`}
          aria-selected={selected}
          aria-controls={`machine-v2-panel-${baseId}-${item.id}`}
          tabIndex={selected ? 0 : -1}
          className={`machine-v2-changes-tab ${selected ? "machine-v2-changes-tab-active" : ""}`}
          onClick={() => setTab(item.id)}
          onKeyDown={(event) => onTabKeyDown(event, item.id)}
        >
          {item.label}
          {count !== undefined && count > 0 ? <span className="machine-v2-tab-count">{count}</span> : null}
        </button>;
      })}
    </div>

    <div
      role="tabpanel"
      id={`machine-v2-panel-${baseId}-changes`}
      aria-labelledby={`machine-v2-tab-${baseId}-changes`}
      hidden={tab !== "changes"}
      className="machine-v2-tabpanel"
    >
      <AvailabilityNotices availability={changeAvailability} noun="changes" />
      {changeSeekStatus ? <p className="machine-v2-history-status" role="status">{changeSeekStatus}</p> : null}
      <div className="machine-v2-changes-toolbar">
        <label className="machine-v2-filter-label">
          <span>Filter</span>
          <input
            type="search"
            className="machine-v2-filter-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="label, kind:object, R0, field…"
            aria-label="Filter changes"
          />
        </label>
        {query && <button type="button" className="machine-v2-button" onClick={() => setQuery("")}>Clear filter</button>}
        <span className="machine-v2-filter-count" role="status">
          {query ? `${visibleChangeCount} of ${flatChanges.length} changes` : `${flatChanges.length} change${flatChanges.length === 1 ? "" : "s"}`}
        </span>
        {followLatestChange
          ? <span className="machine-v2-follow-latest-status" role="status">Following latest</span>
          : onFollowLatestChange
            ? <button type="button" className="machine-v2-button" onClick={onFollowLatestChange}>Follow latest</button>
            : null}
        <div className="machine-v2-change-nav" role="group" aria-label="Change navigation">
          <button
            type="button"
            className="machine-v2-button"
            onClick={() => goRelativeChange(-1)}
            disabled={previousDisabled || !hasChangeNavigation}
            title="Previous change"
          >← Previous</button>
          <span className="machine-v2-nav-position">{selectedChangeIndex >= 0 ? `${selectedChangeIndex + 1} / ${visibleChanges.length}` : `— / ${visibleChanges.length}`}</span>
          <button
            type="button"
            className="machine-v2-button"
            onClick={() => goRelativeChange(1)}
            disabled={nextDisabled || !hasChangeNavigation}
            title="Next change"
          >Next →</button>
        </div>
      </div>
      {onLoadOlderChanges ? <div className="machine-v2-history-bar" role="group" aria-label="Change history paging">
        <button
          type="button"
          className="machine-v2-button"
          onClick={onLoadOlderChanges}
          disabled={!canLoadOlderChanges || loadingChanges}
          title="Load older retained changes from the worker history"
        >Load older</button>
        {loadingChanges ? <span role="status">Loading older changes…</span> : null}
      </div> : null}
      {!hasAnyChanges
        ? <div className="machine-v2-empty" role="status">
          <strong>{changesUnavailable ? "Changes unavailable" : "No changes"}</strong>
          <p>{changesUnavailable
            ? "The retained history does not provide changes for this position."
            : "No observed changes are available in the retained history."}</p>
        </div>
        : visibleChangeCount === 0
          ? <div className="machine-v2-empty" role="status">
            <strong>No matching changes</strong>
            <p>No changes match the current filter.</p>
            <button type="button" className="machine-v2-button" onClick={() => setQuery("")}>Clear filter</button>
          </div>
          : <div className="machine-v2-change-groups">
            {filteredGroups.map(({ group, rows }) => <section className={`machine-v2-change-group ${group.transitionKind === "line" || group.transitionKind === "run" ? "machine-v2-change-group-line" : ""}`} key={group.id}>
              <div className="machine-v2-change-group-head">
                <h3>{group.title}</h3>
                <span className="machine-v2-muted">{rows.length} constituent change{rows.length === 1 ? "" : "s"} · execution order</span>
              </div>
              <ul className="machine-v2-change-list">
                {rows.map(({ change, index }) => {
                  const selected = change.id === selectedChangeId;
                  return <li key={`${change.id}-${index}`} className="machine-v2-change-item">
                    <button
                      type="button"
                      ref={selected ? selectedChangeRef : undefined}
                      className={`machine-v2-change-row machine-v2-change-row-button machine-v2-change-${change.kind} ${selected ? "machine-v2-change-row-selected" : ""}`}
                      onClick={() => onSelectChange?.(change)}
                      disabled={!onSelectChange}
                      aria-pressed={selected}
                      title="Select this recorded change without moving execution"
                    >
                      <span className="machine-v2-change-order" aria-hidden="true">{(group.transitionKind === "line" || group.transitionKind === "run") ? index + 1 : group.order}</span>
                      <ChangeDetails change={change} />
                    </button>
                    {selected && onFocusSubject && (change.objectId || change.register !== undefined || typeof change.subject === "number") && <button
                      type="button"
                      className="machine-v2-button machine-v2-go-change"
                      onClick={() => onFocusSubject(change.subject, change)}
                    >Inspect subject</button>}
                    <button
                      type="button"
                      className="machine-v2-button machine-v2-go-change"
                      onClick={() => onGoToChange?.(change, group)}
                      disabled={!onGoToChange}
                      title={onGoToChange ? "Seek execution to this change's recorded step" : "Go to change callback was not supplied"}
                    >Go to change</button>
                  </li>;
                })}
              </ul>
            </section>)}
          </div>}
    </div>

    <div
      role="tabpanel"
      id={`machine-v2-panel-${baseId}-watches`}
      aria-labelledby={`machine-v2-tab-${baseId}-watches`}
      hidden={tab !== "watches"}
      className="machine-v2-tabpanel"
    >
      <AvailabilityNotices availability={watchAvailability} noun="watch data" />
      <WatchPanel
        entries={watchEntries}
        changes={watchChanges}
        unavailable={watchAvailability?.unavailable
          ? typeof watchAvailability.unavailable === "string" ? watchAvailability.unavailable : "Watch data is unavailable at this position."
          : undefined}
        selectedWatchId={selectedWatchId}
        busyWatchId={busyWatchId}
        onAddWatch={onAddWatch}
        onRemoveWatch={onRemoveWatch}
        onRunUntilChanged={onRunUntilChanged}
        onCancelRun={onCancelRun}
        onSelectWatch={onSelectWatch}
        onSelectMatch={onSelectWatchMatch}
      />
    </div>

    <div
      role="tabpanel"
      id={`machine-v2-panel-${baseId}-events`}
      aria-labelledby={`machine-v2-tab-${baseId}-events`}
      hidden={tab !== "events"}
      className="machine-v2-tabpanel"
    >
      {tab === "events" && <>
      <AvailabilityNotices availability={eventAvailability} noun="events" />
      <div className="machine-v2-events-toolbar">
        <label className="machine-v2-field machine-v2-field-inline">
          <span>Kind</span>
          <select value={kindFilter} onChange={(event) => setKindFilter(event.target.value)} aria-label="Filter events by kind">
            <option value="">All kinds</option>
            {effectiveKindOptions.map((option) => <option value={option} key={option}>{eventKindOptionLabel(option)}</option>)}
          </select>
        </label>
        <label className="machine-v2-field machine-v2-field-inline">
          <span>Subject</span>
          <input
            value={subjectFilter}
            onChange={(event) => setSubjectFilter(event.target.value)}
            placeholder="address / aux"
            aria-label="Filter events by subject"
          />
        </label>
        {hasEventFilters && <button type="button" className="machine-v2-button" onClick={() => { setKindFilter(""); setSubjectFilter(""); }}>Clear filters</button>}
        <span className="machine-v2-filter-count" role="status">{filteredCount} of {Math.max(eventTotal ?? eventCount, filteredCount)} events</span>
      </div>
      {onLoadOlderEvents ? <div className="machine-v2-history-bar" role="group" aria-label="Event history paging">
        <button
          type="button"
          className="machine-v2-button"
          onClick={onLoadOlderEvents}
          disabled={!canLoadOlderEvents || loadingEvents}
          title="Load older retained events from the worker history"
        >Load older</button>
        {loadingEvents ? <span role="status">Loading older events…</span> : null}
      </div> : null}
      <p className="machine-v2-footnote">
        Browsing an event leaves execution in place. <strong>Go to event</strong> explicitly seeks execution to that occurrence; available history may be partial or gapped.
      </p>
      {eventCount === 0
        ? <div className="machine-v2-empty" role="status">
          <strong>{eventsUnavailable ? "Events unavailable" : "No events"}</strong>
          <p>{eventsUnavailable
            ? "The retained history does not provide events for this position."
            : eventEntries === undefined
              ? "Event history was not supplied."
              : "No captured events are available in the retained history."}</p>
        </div>
        : filteredCount === 0
          ? <div className="machine-v2-empty" role="status">
            <strong>No matching events</strong>
            <p>No events match the current kind or subject filters.</p>
            <button type="button" className="machine-v2-button" onClick={() => { setKindFilter(""); setSubjectFilter(""); }}>Clear filters</button>
          </div>
          : <div className="machine-v2-event-groups">
            {eventGroups.map((group) => <section className="machine-v2-event-group" key={group.kind}>
              <div className="machine-v2-event-group-head">
                <h3>{group.title}</h3>
                <span className="machine-v2-muted">{group.entries.length}</span>
              </div>
              <ul className="machine-v2-event-list">
                {group.entries.map((entry, index) => {
                  const trace = entry.trace!;
                  const rowKey = eventRowKey(entry);
                  const selected = selectedEventKey === rowKey || selectedEventKey === `${rowKey}:${index}`;
                  return <li key={`${rowKey}:${index}`} className={`machine-v2-event-row ${selected ? "machine-v2-event-row-selected" : ""}`}>
                    <button
                      type="button"
                      className="machine-v2-event-browse"
                      onClick={() => onSelectEvent?.(trace, entry)}
                      disabled={!onSelectEvent}
                      aria-pressed={selected}
                      title={onSelectEvent ? "Browse this event without changing execution" : "Event browsing callback was not supplied"}
                    >
                      <span className="machine-v2-event-step">step {entry.step}</span>
                      {entry.transitionId ? <span className="machine-v2-event-transition">{entry.transitionId}</span> : null}
                      <span className="machine-v2-event-hook">hook {trace.hook}</span>
                      <span className="machine-v2-event-kind">{eventKindLabel(trace)}</span>
                      <span className="machine-v2-event-subject">subject {eventSubjectLabel(trace)}</span>
                      <span className="machine-v2-event-line">{trace.file}:{trace.line}</span>
                      {trace.text ? <span className="machine-v2-event-text">{trace.text}</span> : null}
                    </button>
                    <button
                      type="button"
                      className="machine-v2-button machine-v2-go-event"
                      onClick={() => onGoToEvent?.(trace, entry)}
                      disabled={!onGoToEvent}
                      title={onGoToEvent ? "Seek execution to this recorded event" : "Go to event callback was not supplied"}
                    >Go to event</button>
                  </li>;
                })}
              </ul>
            </section>)}
          </div>}
      </>}
    </div>

    <div
      role="tabpanel"
      id={`machine-v2-panel-${baseId}-console`}
      aria-labelledby={`machine-v2-tab-${baseId}-console`}
      hidden={tab !== "console"}
      className="machine-v2-tabpanel machine-v2-slot-panel"
    >
      {console !== undefined && console !== null && console !== false
        ? <div className="machine-v2-slot-content">{console}</div>
        : <div className="machine-v2-empty" role="status">
          <strong>Console unavailable</strong>
          <p>No console content was supplied for this position.</p>
        </div>}
    </div>

    <div
      role="tabpanel"
      id={`machine-v2-panel-${baseId}-raw`}
      aria-labelledby={`machine-v2-tab-${baseId}-raw`}
      hidden={tab !== "raw"}
      className="machine-v2-tabpanel machine-v2-slot-panel"
    >
      {rawMemory !== undefined && rawMemory !== null && rawMemory !== false
        ? <div className="machine-v2-slot-content">{rawMemory}</div>
        : <div className="machine-v2-empty" role="status">
          <strong>Raw memory unavailable</strong>
          <p>No raw memory viewer was supplied for this position.</p>
        </div>}
    </div>
  </section>;
}
