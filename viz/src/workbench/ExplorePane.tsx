type Tool = { label: string; description: string; question: string; open: () => void };

export function ExplorePane({
  views, onMachine, onLearn,
}: {
  views: readonly Tool[];
  onMachine: () => void;
  onLearn: () => void;
}) {
  return <section className="explore-view" aria-labelledby="explore-title">
    <header>
      <span className="explore-eyebrow">LUA 5.5.1 · INTERNALS</span>
      <h1 id="explore-title">Explore the machine</h1>
      <p>Open a focused view of the current program. Switching tools does not step or replay the VM.</p>
    </header>
    <ul className="explore-cards">
      {views.map((view) => <li key={view.label}>
        <button type="button" onClick={view.open}>
          <strong>{view.label} <span aria-hidden="true">↗</span></strong>
          <span>{view.question}</span>
          <small>{view.description}</small>
        </button>
      </li>)}
    </ul>
    <footer>
      <button type="button" onClick={onMachine}>Back to Machine</button>
      <button type="button" onClick={onLearn}>Open the Map of Lua</button>
    </footer>
  </section>;
}
