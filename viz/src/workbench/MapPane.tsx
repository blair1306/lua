import { useEffect, useState } from "react";
import type { Chapter } from "../curriculum/chapters";
import { luaConnections, luaLayers } from "../curriculum/map";

type CoverageSummary = {
  totals: { symbols: number; reviewed: number; pending: number; excluded: number; unresolved?: number; runnable: number; sourceOnly: number };
  byFile: Record<string, [number, number, number, number]>;
};

export function MapPane({
  chapters,
  completedChecks,
  onOpenChapter,
  onOpenFile,
  onResume,
  hasResume,
  onExport,
  onImport,
  onClear,
  traceEvidence,
}: {
  chapters: Chapter[];
  completedChecks: number[];
  onOpenChapter: (index: number, lesson?: boolean) => void;
  onOpenFile: (file: string) => void;
  onResume?: () => void;
  hasResume: boolean;
  onExport: () => void;
  onImport: (file: File) => void;
  onClear: () => void;
  traceEvidence?: Array<{ label: string; file: string; line: number; observed: boolean }>;
}) {
  const [selectedId, setSelectedId] = useState(luaLayers[2].id);
  const [traceRoute, setTraceRoute] = useState(false);
  const [selectedConnection, setSelectedConnection] = useState<string>();
  const [coverage, setCoverage] = useState<CoverageSummary>();
  const selected = luaLayers.find((layer) => layer.id === selectedId) ?? luaLayers[0];
  const connections = luaConnections.filter((connection) =>
    connection.from === selected.id || connection.to === selected.id);
  useEffect(() => {
    let active = true;
    void fetch(new URL(`${import.meta.env.BASE_URL}generated/curriculumCoverage.json`, window.location.href).href)
      .then((response) => response.ok ? response.json() : undefined)
      .then((data: CoverageSummary | undefined) => { if (active && data) setCoverage(data); })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  const sourceFileFor = (layer: (typeof luaLayers)[number] | undefined) => {
    const first = layer?.files[0] ?? "lvm";
    return /\.(?:c|h)$/.test(first) ? first : `${first}.c`;
  };
  const layerFiles = new Set(selected.files.flatMap((stem) => /\.(?:c|h)$/.test(stem) ? [stem] : [`${stem}.c`, `${stem}.h`]));
  const layerCoverage = coverage
    ? Object.entries(coverage.byFile)
      .filter(([file]) => layerFiles.has(file))
      .reduce((sum, [, row]) => ({
        total: sum.total + row[0],
        reviewed: sum.reviewed + row[1],
        pending: sum.pending + row[2],
        excluded: sum.excluded + row[3],
      }), { total: 0, reviewed: 0, pending: 0, excluded: 0 })
    : undefined;
  return (
    <section className="map-view" aria-label="Map of Lua">
      <header className="map-header">
        <div>
          <span className="map-eyebrow">LEARN · LUA 5.5.1</span>
          <h1>Map of Lua</h1>
          <p>Start with a verified execution, pick a subsystem, or open any of the {chapters.length} chapters directly.</p>
        </div>
        <div className="map-actions">
          {hasResume && <button onClick={onResume}>Resume last passage</button>}
          <button className="primary-button" onClick={() => onOpenChapter(5, true)}>Start addition lesson →</button>
          <button className={traceRoute ? "selected-tab" : ""} aria-pressed={traceRoute} onClick={() => setTraceRoute((value) => !value)}>Trace an example</button>
          <button onClick={onExport}>Export</button>
          <label className="map-file-button">Import<input type="file" accept="application/json,.json" onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onImport(file);
            event.target.value = "";
          }} /></label>
          <button onClick={onClear}>Clear</button>
        </div>
      </header>
      {traceRoute && <div className="map-route" aria-label="Trace an addition example through Lua layers">
        <strong>TRACE AN EXAMPLE · Lua source → compiler → Proto → VM → slot</strong>
        {(traceEvidence ?? [
          { label: "llex.c token → lparser.c OPR_ADD", file: "llex.c", line: 577, observed: false },
          { label: "lcode.c emits ADD + MMBIN", file: "lcode.c", line: 1515, observed: false },
          { label: "lvm.c fetches and dispatches OP_ADD", file: "lvm.c", line: 1512, observed: false },
          { label: "lobject.h TValue tag/payload write → lstate.c stack slot", file: "lobject.h", line: 67, observed: false },
        ]).map((step, index) => <span key={step.label} className={`map-route-step ${step.observed ? "map-route-observed" : ""}`}>
          <button onClick={() => onOpenFile(step.file)}>{index + 1}. {step.label}</button>
          <code>{step.file}:{step.line}</code>
          <small>{step.observed ? "observed in the verified lesson run" : "static source route · not yet observed"}</small>
        </span>)}
        <small>Static relationships never masquerade as runtime evidence. A new compilation invalidates previous observations.</small>
      </div>}
      <div className="map-layout">
        <nav className="map-layers" aria-label="Lua layers">
          {luaLayers.map((layer, index) => <button
            key={layer.id}
            className={`map-layer ${layer.id === selected.id ? "map-layer-selected" : ""} ${traceRoute ? "map-layer-route" : ""}`}
            onClick={() => setSelectedId(layer.id)}
          >
            <span>{String(index + 1).padStart(2, "0")}</span>
            <strong>{layer.name}</strong>
            <small>{layer.chapters.length} chapters · {layer.files.length} files</small>
          </button>)}
          <div className="map-legend">
            <span><i className="map-key-call" />calls</span>
            <span><i className="map-key-ref" />references / owns</span>
            <span><i className="map-key-gc" />GC / allocation</span>
          </div>
        </nav>
        <div className="map-detail">
          <div className="map-detail-head">
            <span>SELECTED LAYER</span>
            <h2>{selected.name}</h2>
            <p>{selected.question}</p>
          </div>
          <p className="map-summary">{selected.summary}</p>
          <div className="map-section">
            <h3>Entry points</h3>
            <div className="map-chips">{selected.entryPoints.map((name) => <code key={name}>{name}</code>)}</div>
          </div>
          <div className="map-section">
            <h3>Source ownership</h3>
            <div className="map-files">{selected.files.map((stem) => <button key={stem} title={`Open ${stem}.c in Guided source`} onClick={() => onOpenFile(`${stem}.c`)}>{stem}<span>.c / .h</span></button>)}</div>
          </div>
          <div className="map-section">
            <h3>Connections</h3>
            <div className="map-connections">
              {connections.map((connection) => {
                const from = luaLayers.find((layer) => layer.id === connection.from);
                const to = luaLayers.find((layer) => layer.id === connection.to);
                const outward = connection.from === selected.id;
                const key = `${connection.from}-${connection.to}-${connection.label}`;
                const active = selectedConnection === key;
                return <div className={`map-connection ${active ? "map-connection-selected" : ""}`} key={key}>
                  <button className="map-connection-select" aria-expanded={active} onClick={() => setSelectedConnection(active ? undefined : key)}>
                    <span className="map-connection-arrow">{outward ? `${selected.name} → ${to?.name}` : `${from?.name} → ${selected.name}`}</span>
                    <strong>{connection.label}</strong>
                  </button>
                  <p>{connection.description}</p>
                  {active && <div className="map-connection-detail">
                    <span><b>Caller</b> {from?.name}</span>
                    <button onClick={() => setSelectedId(connection.from)}>Show caller layer</button>
                    <button onClick={() => onOpenFile(sourceFileFor(from))}>Open caller source</button>
                    <span><b>Callee</b> {to?.name}</span>
                    <button onClick={() => setSelectedId(connection.to)}>Show callee layer</button>
                    <button onClick={() => onOpenFile(sourceFileFor(to))}>Open callee source</button>
                    <small>Data crossing: {connection.label} · {connection.description}</small>
                  </div>}
                </div>;
              })}
            </div>
          </div>
        </div>
        <aside className="map-chapters">
          <div className="map-detail-head">
            <span>CHAPTERS IN THIS LAYER</span>
            <h2>Reading paths</h2>
          </div>
          {selected.chapters.map((chapterIndex) => {
            const chapter = chapters[chapterIndex];
            return <button key={chapterIndex} className="map-chapter" onClick={() => onOpenChapter(chapterIndex)}>
              <span>{String(chapterIndex + 1).padStart(2, "0")}</span>
              <div>
                <strong>{chapter.title}</strong>
                <small>{chapter.files.join(" · ")}</small>
              </div>
              {completedChecks.includes(chapterIndex) && <b title="Independent check completed">✓</b>}
            </button>;
          })}
          <details className="map-chapter-index">
            <summary>Browse all {chapters.length} chapters <small>{completedChecks.length} checks completed</small></summary>
            <ol>
              {chapters.map((chapter, index) => <li key={chapter.title}>
                <button type="button" onClick={() => onOpenChapter(index)}>
                  <span>{chapter.title}</span>
                  {completedChecks.includes(index) && <small>Check complete</small>}
                </button>
              </li>)}
            </ol>
          </details>
          {coverage && <div className="map-coverage">
            <strong>Coverage inventory</strong>
            <span>{coverage.totals.symbols} symbols · {coverage.totals.reviewed} reviewed · {coverage.totals.pending} pending · {coverage.totals.unresolved ?? 0} unresolved · {coverage.totals.excluded} excluded</span>
            <small>{coverage.totals.runnable} runnable · {coverage.totals.sourceOnly} source-only</small>
            {layerCoverage && <small>Selected layer: {layerCoverage.total} symbols · {layerCoverage.reviewed} reviewed · {layerCoverage.pending} pending</small>}
          </div>}
        </aside>
      </div>
    </section>
  );
}
