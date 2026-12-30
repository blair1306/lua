import type { LuaTrace, LuaTransition } from "../worker/protocol";
import "./MetamethodsLab.css";

export function MetamethodsLab({
  transitions = [],
  traces = [],
}: {
  transitions?: readonly LuaTransition[];
  traces?: readonly LuaTrace[];
}) {
  const evidence = transitions.filter((item) =>
    item.operation === "called" || item.branches.length > 0 ||
    /fallback/i.test(item.description),
  );

  return <section className="metamethods-lab" aria-labelledby="metamethods-lab-title">
    <h2 id="metamethods-lab-title">Metamethods lab</h2>
    <p className="metamethods-lab-note">Runtime observations below come only from supplied transitions and traces. Static explanations are not inferred from them.</p>

    <section aria-labelledby="metamethods-runtime-title">
      <h3 id="metamethods-runtime-title">Runtime evidence</h3>
      {evidence.length ? <>
        <p>{evidence.length} captured step{evidence.length === 1 ? "" : "s"} with call/branch evidence.</p>
        <ol className="metamethods-lab-timeline" aria-label="Metamethod dispatch evidence">
          {evidence.map((transition) => <li key={transition.id}>
            <strong>Step {transition.step}: {transition.operation === "called" ? "call observed" : "transition evidence"}</strong>
            <p>{transition.description || "No transition description supplied."}</p>
            {transition.branches.length > 0 && <ul aria-label={`Branches at step ${transition.step}`}>
              {transition.branches.map((branch, index) => <li key={`${branch.label}-${index}`}>
                {branch.label}: {branch.outcome}{branch.detail ? ` — ${branch.detail}` : ""}
              </li>)}
            </ul>}
          </li>)}
        </ol>
      </> : <p>No call, fallback, or branch evidence supplied. Metamethod dispatch cannot be established from these records.</p>}
      <h4>Trace records</h4>
      {traces.length ? <ul>
        {traces.map((trace, index) => <li key={`${trace.hook}-${index}`}>
          Hook {trace.hook} · {trace.category} · {trace.name}
          {trace.text ? ` — ${trace.text}` : ""}
        </li>)}
      </ul> : <p>No trace records supplied.</p>}
    </section>

    <section aria-labelledby="metamethods-static-title">
      <h3 id="metamethods-static-title">Static / unavailable</h3>
      <p>No named metamethod is identified unless a supplied record names it explicitly. Lua’s static metamethod rules are not established by these runtime records.</p>
    </section>
  </section>;
}
