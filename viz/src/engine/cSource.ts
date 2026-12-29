export type CToken = {
  text: string;
  kind: "space" | "identifier" | "number" | "comment" | "string" | "punct";
};

const identifier = /^[A-Za-z_]\w*/;
const number = /^(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/;

/** Splits one C source line into renderable tokens. Intentionally simple: it
 *  only classifies enough syntax to make identifiers clickable without
 *  pretending to be a C parser. */
export function tokenizeCLine(line: string): CToken[] {
  const tokens: CToken[] = [];
  const push = (text: string, kind: CToken["kind"]) => {
    if (text) tokens.push({ text, kind });
  };
  const trimmed = line.trimStart();
  if (trimmed.startsWith("*") || trimmed.startsWith("/*") || trimmed.startsWith("//")) {
    return [{ text: line, kind: "comment" }];
  }
  let index = 0;
  while (index < line.length) {
    const rest = line.slice(index);
    const space = /^\s+/.exec(rest);
    if (space) {
      push(space[0], "space");
      index += space[0].length;
      continue;
    }
    const comment = /^\/\/.*/.exec(rest);
    if (comment) {
      push(comment[0], "comment");
      break;
    }
    const quote = rest[0];
    if (quote === '"' || quote === "'") {
      let end = 1;
      while (end < rest.length) {
        if (rest[end] === "\\") end += 2;
        else if (rest[end] === quote) { end++; break; }
        else end++;
      }
      push(rest.slice(0, Math.min(end, rest.length)), "string");
      index += Math.min(end, rest.length);
      continue;
    }
    const word = identifier.exec(rest);
    if (word) {
      push(word[0], "identifier");
      index += word[0].length;
      continue;
    }
    const digits = number.exec(rest);
    if (digits) {
      push(digits[0], "number");
      index += digits[0].length;
      continue;
    }
    push(rest[0], "punct");
    index++;
  }
  return tokens;
}

export type SymbolSite = { file: string; line: number };

export type SymbolPreview = {
  name: string;
  file: string;
  line: number;
  kind: "function" | "type" | "macro" | "symbol";
  snippet: Array<{ number: number; text: string }>;
  expansion?: string;
};

function joinMacroDefinition(lines: string[], lineNumber: number): string {
  let text = (lines[lineNumber - 1] ?? "").trim();
  let next = lineNumber;
  while (text.endsWith("\\") && next < lines.length) {
    text = text.slice(0, -1).trimEnd() + " " + (lines[next] ?? "").trim();
    next++;
  }
  return text;
}

function parseMacro(definition: string): { params: string[]; body: string } | undefined {
  const match = /^#\s*define\s+[A-Za-z_]\w*(?:\(([^)]*)\))?\s*(.*)$/s.exec(definition);
  if (!match) return undefined;
  const params = (match[1] ?? "").split(",").map((param) => param.trim()).filter(Boolean);
  return { params, body: match[2].trim() };
}

function findCallArguments(line: string, name: string): string[] | undefined {
  const start = new RegExp(`\\b${name}\\s*\\(`).exec(line);
  if (!start) return undefined;
  let index = start.index + start[0].length;
  let depth = 1;
  let quoted: string | undefined;
  let current = "";
  const args: string[] = [];
  while (index < line.length) {
    const character = line[index++];
    if (quoted) {
      current += character;
      if (character === "\\" && index < line.length) current += line[index++];
      else if (character === quoted) quoted = undefined;
      continue;
    }
    if (character === '"' || character === "'") {
      quoted = character;
      current += character;
    } else if (character === "(" || character === "[" || character === "{") {
      depth++;
      if (depth > 1) current += character;
    } else if (character === ")" || character === "]" || character === "}") {
      depth--;
      if (depth === 0) {
        args.push(current.trim());
        return args;
      }
      current += character;
    } else if (character === "," && depth === 1) {
      args.push(current.trim());
      current = "";
    } else {
      current += character;
    }
  }
  return undefined;
}

export function expandMacroAtCall(name: string, definition: string, callLine: string): string | undefined {
  const macro = parseMacro(definition);
  if (!macro) return undefined;
  const args = findCallArguments(callLine, name);
  let body = macro.body;
  if (args && macro.params.length) {
    macro.params.forEach((param, index) => {
      const argument = args[index] ?? "";
      body = body.replace(new RegExp(`\\b${param}\\b`, "g"), argument);
    });
  }
  return body;
}

export function symbolKind(line: string): SymbolPreview["kind"] {
  if (/^\s*#\s*define\b/.test(line)) return "macro";
  if (/^\s*(?:typedef\s+)?(?:struct|union|enum)\b/.test(line)) return "type";
  if (/\([^;]*\)\s*\{?\s*$/.test(line) && /^\s*(?:static\s+|inline\s+|extern\s+)*[\w*]+[\s*]+\w+\s*\(/.test(line))
    return "function";
  return "symbol";
}

export function buildSymbolPreview(
  name: string,
  sites: readonly SymbolSite[] | undefined,
  sources: Record<string, string>,
  radius = 2,
  callLine?: string,
): SymbolPreview | undefined {
  const site = sites?.[0];
  if (!site) return undefined;
  const lines = (sources[site.file] ?? "").split("\n");
  const definition = lines[site.line - 1] ?? "";
  const start = Math.max(1, site.line - radius);
  const end = Math.min(lines.length, site.line + radius);
  const snippet: SymbolPreview["snippet"] = [];
  for (let number = start; number <= end; number++)
    snippet.push({ number, text: lines[number - 1] ?? "" });
  const kind = symbolKind(definition);
  const expansion = kind === "macro" && callLine
    ? expandMacroAtCall(name, joinMacroDefinition(lines, site.line), callLine)
    : undefined;
  return { name, file: site.file, line: site.line, kind, snippet, ...(expansion ? { expansion } : {}) };
}


export type MacroBinding = { param: string; argument: string };

export type MacroNestedCall = {
  name: string;
  callText: string;
  file: string;
  line: number;
};

export type MacroExpansion = {
  name: string;
  file: string;
  line: number;
  definition: string;
  body: string;
  bindings: MacroBinding[];
  nestedCalls: MacroNestedCall[];
  warning?: string;
  cycle?: boolean;
};

type SymbolSites = Record<string, Array<{ file: string; line: number }>>;

function macroDefinitionFor(name: string, sources: Record<string, string>, symbols: SymbolSites):
  { file: string; line: number; definition: string; params: string[]; body: string } | undefined {
  for (const site of symbols[name] ?? []) {
    const lines = (sources[site.file] ?? "").split("\n");
    const definition = joinMacroDefinition(lines, site.line);
    if (!/^\s*#\s*define\b/.test(definition)) continue;
    const macro = parseMacro(definition);
    if (!macro) continue;
    return { file: site.file, line: site.line, definition, ...macro };
  }
  return undefined;
}

/** Extract the call expression that begins at `start` (just after the macro
 *  name), balancing parentheses while respecting string literals. */
function callAt(text: string, start: number): string | undefined {
  let index = start;
  while (index < text.length && /\s/.test(text[index])) index++;
  if (text[index] !== "(") return undefined;
  let depth = 0;
  let quoted: string | undefined;
  const begin = index;
  while (index < text.length) {
    const character = text[index];
    if (quoted) {
      if (character === "\\") index++;
      else if (character === quoted) quoted = undefined;
    } else if (character === '"' || character === "'") {
      quoted = character;
    } else if (character === "(") {
      depth++;
    } else if (character === ")") {
      depth--;
      if (depth === 0) return text.slice(begin, index + 1);
    }
    index++;
  }
  return undefined;
}

function substituteParameters(body: string, params: string[], args: string[]): string {
  let expanded = body;
  for (let index = 0; index < params.length; index++) {
    const param = params[index];
    const argument = args[index] ?? "";
    expanded = expanded.replace(new RegExp(`\\b${param}\\b`, "g"), argument);
  }
  return expanded;
}

/** Expand one macro level at the supplied call text. Nested macro calls are
 *  reported but not expanded recursively; callers request each next level. */
export function buildMacroExpansion(
  name: string,
  sources: Record<string, string>,
  symbols: SymbolSites,
  callText: string,
  ancestors: readonly string[] = [],
): MacroExpansion | undefined {
  const definition = macroDefinitionFor(name, sources, symbols);
  if (!definition) return undefined;
  const cycle = ancestors.includes(name);
  const args = findCallArguments(callText, name) ??
    (callText.trimStart().startsWith("(") ? findCallArguments(`x${callText}`, "x") : undefined);
  const bindings: MacroBinding[] = definition.params.map((param, index) => ({
    param,
    argument: args?.[index] ?? "",
  }));
  let warning: string | undefined;
  if (definition.params.some((param) => param === "..." || param === "__VA_ARGS__"))
    warning = "Variadic macro arguments are shown without recursive substitution.";
  if (/##|#\s*(?:[A-Za-z_]\w*)/.test(definition.body))
    warning = "Preprocessor stringification or token pasting is explanatory only and is not evaluated.";
  if (definition.params.length && !args)
    warning = "Call-site arguments could not be matched; the body is shown with parameter names.";
  if (cycle)
    warning = `Cycle guard: ${name} is already being expanded in this trail.`;
  const body = cycle ? definition.body
    : args && definition.params.length ? substituteParameters(definition.body, definition.params, args)
    : definition.body;
  const nestedCalls: MacroNestedCall[] = [];
  if (!cycle) {
    const candidate = /\b([A-Za-z_]\w*)\b/g;
    let match: RegExpExecArray | null;
    while ((match = candidate.exec(body))) {
      const nestedName = match[1];
      if (nestedName === name || ancestors.includes(nestedName) ||
          nestedCalls.some((item) => item.name === nestedName)) continue;
      const nested = macroDefinitionFor(nestedName, sources, symbols);
      if (!nested || nested.params.length === 0) continue;
      const nestedCall = callAt(body, match.index + nestedName.length);
      if (!nestedCall) continue;
      nestedCalls.push({ name: nestedName, callText: nestedCall, file: nested.file, line: nested.line });
    }
  }
  return {
    name,
    file: definition.file,
    line: definition.line,
    definition: definition.definition,
    body,
    bindings,
    nestedCalls,
    ...(warning ? { warning } : {}),
    ...(cycle ? { cycle: true } : {}),
  };
}

export type IndexedSymbolSite = SymbolSite & { kind: "function" | "type" | "macro" };

function maskSourceForSymbols(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'/g,
    (match) => match.replace(/[^\n]/g, " "));
}

/**
 * Rebuild the definition map from the bundled originals in the browser.
 * Mirrors the lexical rules in scripts/c-inventory.mjs: comments/literals are
 * masked, directives are excluded from declaration scanning, and top-level
 * function headers support multiline and pointer-returning signatures.
 */
export function buildSymbolIndex(sources: Record<string, string>): Record<string, IndexedSymbolSite[]> {
  const symbols: Record<string, IndexedSymbolSite[]> = Object.create(null);
  const cKeywords = new Set(["auto","break","case","char","const","continue","default","do","double","else","enum","extern","float","for","goto","if","inline","int","long","register","restrict","return","short","signed","sizeof","static","struct","switch","typedef","union","unsigned","void","volatile","while","_Bool","_Complex","_Imaginary"]);
  const add = (name: string, file: string, line: number, kind: IndexedSymbolSite["kind"]) => {
    if (!/^[A-Za-z_]\w*$/.test(name) || cKeywords.has(name)) return;
    const site = (symbols[name] ??= []);
    if (!site.some((entry) => entry.file === file && entry.line === line && entry.kind === kind))
      site.push({ file, line, kind });
  };
  for (const [file, raw] of Object.entries(sources)) {
    const masked = maskSourceForSymbols(raw);
    const lines = masked.split("\n");
    lines.forEach((line, index) => {
      const macro = /^\s*#\s*define\s+([A-Za-z_]\w*)/.exec(line);
      if (macro) add(macro[1], file, index + 1, "macro");
    });
    const tokens: Array<{ text: string; line: number }> = [];
    lines.forEach((line, index) => {
      if (/^\s*#/.test(line)) return;
      for (const match of line.matchAll(/[A-Za-z_]\w*|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}()\[\];,*=]/g))
        tokens.push({ text: match[0], line: index + 1 });
    });
    for (let index = 0; index < tokens.length - 2; index++) {
      const keyword = tokens[index].text;
      if (["struct", "union", "enum"].includes(keyword) && /^[A-Za-z_]\w*$/.test(tokens[index + 1].text) &&
          tokens[index + 2].text === "{")
        add(tokens[index + 1].text, file, tokens[index + 1].line, "type");
    }
    let braceDepth = 0;
    let header: typeof tokens = [];
    let typedefTokens: typeof tokens | null = null;
    const finishFunction = (candidate: typeof tokens) => {
      if (candidate.length < 3 || candidate[0].text === "typedef") return;
      let close = -1;
      for (let i = candidate.length - 1; i >= 0; i--) {
        if (candidate[i].text === ")") { close = i; break; }
        if (candidate[i].text === "=" || candidate[i].text === ";") return;
      }
      if (close < 0) return;
      let depth = 0;
      let open = -1;
      for (let i = close; i >= 0; i--) {
        if (candidate[i].text === ")") depth++;
        else if (candidate[i].text === "(" && --depth === 0) { open = i; break; }
      }
      if (open <= 0) return;
      const nameToken = candidate[open - 1];
      const previous = candidate[open - 2]?.text;
      if (!/^[A-Za-z_]\w*$/.test(nameToken.text) || cKeywords.has(nameToken.text)) return;
      if (["typedef", "struct", "union", "enum"].includes(previous ?? "")) return;
      if (candidate.slice(close + 1).some((token) => token.text === "=")) return;
      add(nameToken.text, file, nameToken.line, "function");
    };
    for (const token of tokens) {
      if (typedefTokens) {
        typedefTokens.push(token);
        if (token.text === ";") {
          const declaration = typedefTokens.slice(1, -1);
          const aliases: Array<{ text: string; line: number }> = [];
          for (let i = 0; i < declaration.length - 2; i++)
            if (declaration[i].text === "*" && /^[A-Za-z_]\w*$/.test(declaration[i + 1].text) && declaration[i + 2].text === ")")
              aliases.push(declaration[i + 1]);
          if (!aliases.length) {
            let depth = 0;
            let segment: typeof tokens = [];
            const segments: Array<typeof tokens> = [];
            for (const part of declaration) {
              if (["(", "[", "{"].includes(part.text)) depth++;
              if ([")", "]", "}"].includes(part.text)) depth--;
              if (part.text === "," && depth === 0) { segments.push(segment); segment = []; }
              else segment.push(part);
            }
            segments.push(segment);
            for (const items of segments)
              for (let i = items.length - 1; i >= 0; i--)
                if (/^[A-Za-z_]\w*$/.test(items[i].text) && !cKeywords.has(items[i].text)) { aliases.push(items[i]); break; }
          }
          for (const alias of aliases) add(alias.text, file, alias.line, "type");
          typedefTokens = null;
        }
        continue;
      }
      if (braceDepth === 0 && token.text === "typedef") { typedefTokens = [token]; header = []; continue; }
      if (braceDepth === 0) {
        if (token.text === ";") { header = []; continue; }
        if (token.text === "{") { finishFunction(header); header = []; braceDepth = 1; continue; }
        header.push(token);
      } else if (token.text === "{") braceDepth++;
      else if (token.text === "}" && --braceDepth === 0) header = [];
    }
  }
  return symbols;
}
