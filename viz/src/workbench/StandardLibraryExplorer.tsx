import { useState } from "react";
import "./standard-library-explorer.css";

/** These identifiers are checked against the bundled Lua source index before navigation. */
export const LIBRARY_ENTRIES = [
  { api: "math.sin", file: "lmathlib.c", symbol: "math_sin", example: "return math.sin(0)" },
  { api: "math.floor", file: "lmathlib.c", symbol: "math_floor", example: "return math.floor(3.75)" },
  { api: "string.sub", file: "lstrlib.c", symbol: "str_sub", example: 'return string.sub("Lua", 1, 2)' },
  { api: "string.find", file: "lstrlib.c", symbol: "str_find", example: 'return string.find("Lua", "u")' },
  { api: "table.insert", file: "ltablib.c", symbol: "tinsert", example: "local t = { 1 }\ntable.insert(t, 2)\nreturn t[2]" },
  { api: "coroutine.resume", file: "lcorolib.c", symbol: "luaB_coresume", example: "local co = coroutine.create(function () return 42 end)\nreturn coroutine.resume(co)" },
  { api: "utf8.len", file: "lutf8lib.c", symbol: "utflen", example: 'return utf8.len("Lua")' },
  { api: "ipairs", file: "lbaselib.c", symbol: "luaB_ipairs", example: "local sum = 0\nfor _, n in ipairs({ 1, 2 }) do sum = sum + n end\nreturn sum" },
] as const;

type Props = {
  symbols: Record<string, Array<{ file: string; line: number }>>;
  onOpenSource: (file: string, line: number) => void;
  onLoadExample: (source: string) => void;
};

export function StandardLibraryExplorer({ symbols, onOpenSource, onLoadExample }: Props) {
  const [query, setQuery] = useState("");
  const visible = LIBRARY_ENTRIES.filter((entry) => `${entry.api} ${entry.file}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="standard-library-explorer" aria-label="Standard library internals">
    <header>
      <h2>Standard library internals</h2>
      <p>Run a small Lua example, then jump to its implementation in the bundled original C source. Static source links are not runtime call traces.</p>
    </header>
    <label>Find a library function
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="e.g. table or string" />
    </label>
    <ul>{visible.map((entry) => {
      const location = symbols[entry.symbol]?.find((site) => site.file === entry.file);
      return <li key={entry.api}>
        <h3>{entry.api}</h3>
        <p><code>{entry.file}</code> · <code>{entry.symbol}</code>
          {location ? ` · line ${location.line}` : " · definition unavailable in the source index"}</p>
        <pre><code>{entry.example}</code></pre>
        <div>
          <button type="button" onClick={() => onLoadExample(entry.example)}>Load example</button>
          <button type="button" disabled={!location} onClick={() => {
            if (location) onOpenSource(location.file, location.line);
          }}>Open C implementation</button>
        </div>
      </li>;
    })}</ul>
    {!visible.length && <p>No library functions match this filter.</p>}
  </section>;
}
