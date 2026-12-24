import { useState } from "react";
import type { ChapterCheck } from "../curriculum/checks";
import type { CheckResponse } from "./workspaceData";

export function ReadingCheckPanel({
  check,
  response,
  onChange,
  onRunExample,
}: {
  check: ChapterCheck;
  response: CheckResponse;
  onChange: (next: CheckResponse) => void;
  onRunExample?: (example: string) => void;
}) {
  const [hintVisible, setHintVisible] = useState(false);
  const [answerVisible, setAnswerVisible] = useState(false);
  void hintVisible; // hint state is local to the mounted chapter check
  void answerVisible;
  return (
    <div className="check-panel">
      <div className="check-question">
        <span>INDEPENDENT READING CHECK</span>
        <p>{check.question}</p>
      </div>
      <label className="check-field">Your explanation
        <textarea value={response.answer} placeholder="Explain the decisive condition in your own words…"
          onChange={(event) => onChange({ ...response, answer: event.target.value })} />
      </label>
      <label className="check-field">C citations
        <input value={response.citations} placeholder="e.g. lvm.c:1512-1530, lobject.h:358"
          onChange={(event) => onChange({ ...response, citations: event.target.value })} />
      </label>
      <div className="check-example">
        <div><strong>FRESH EXAMPLE</strong><span>{check.sourceOnly ? "Source-only in this browser build" : "Changes the condition from the guided fixture"}</span></div>
        <pre>{check.example}</pre>
        {onRunExample && !check.sourceOnly && <button onClick={() => onRunExample(check.example)}>Open check example as an experiment</button>}
      </div>
      <div className="check-actions">
        <button onClick={() => { setHintVisible((value) => !value); setAnswerVisible(false); }}>{hintVisible ? "Hide hints" : "Reveal hints"}</button>
        <button onClick={() => { setAnswerVisible((value) => !value); setHintVisible(false); }}>{answerVisible ? "Hide answer" : "Reveal answer"}</button>
        <label className="check-complete"><input type="checkbox" checked={response.completed}
          onChange={(event) => onChange({ ...response, completed: event.target.checked })} /> Mark complete</label>
      </div>
      {hintVisible && <ul className="check-hints">{check.hints.map((hint) => <li key={hint}>{hint}</li>)}</ul>}
      {answerVisible && <div className="check-answer"><span>WORKED ANSWER</span><p>{check.answer}</p></div>}
    </div>
  );
}
