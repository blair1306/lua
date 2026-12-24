/**
 * Revision-local C inventory for the source reader and coverage ledger.
 *
 * This is deliberately a lexical scanner, not a C compiler: it removes
 * comments and literals, ignores preprocessing directives for declaration
 * recognition, and identifies top-level function definitions, type definitions
 * and macro names. That is enough to avoid prose false positives and missing
 * multiline/pointer-returning definitions without claiming semantic parsing.
 */

const cKeywords = new Set([
  "auto", "break", "case", "char", "const", "continue", "default", "do",
  "double", "else", "enum", "extern", "float", "for", "goto", "if", "inline",
  "int", "long", "register", "restrict", "return", "short", "signed",
  "sizeof", "static", "struct", "switch", "typedef", "union", "unsigned",
  "void", "volatile", "while", "_Bool", "_Complex", "_Imaginary",
]);

function blankPreservingNewlines(value) {
  return value.replace(/[^\n]/g, " ");
}

/** Replace comments and string/character literals with spaces, preserving lines. */
export function maskCLiterals(source) {
  const out = [];
  let i = 0;
  let state = "code";
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (state === "line-comment") {
      if (ch === "\n") { out.push("\n"); state = "code"; }
      else out.push(" ");
      i++;
      continue;
    }
    if (state === "block-comment") {
      if (ch === "*" && next === "/") {
        out.push("  "); i += 2; state = "code";
      } else {
        out.push(ch === "\n" ? "\n" : " "); i++;
      }
      continue;
    }
    if (state === "string" || state === "char") {
      if (ch === "\\") {
        const escaped = source[i + 1] ?? "";
        out.push(" ");
        if (escaped === "\n") out.push("\n"); else out.push(" ");
        i += escaped ? 2 : 1;
      } else if ((state === "string" && ch === '"') || (state === "char" && ch === "'")) {
        out.push(" "); i++; state = "code";
      } else {
        out.push(ch === "\n" ? "\n" : " "); i++;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      out.push("  "); i += 2; state = "line-comment";
    } else if (ch === "/" && next === "*") {
      out.push("  "); i += 2; state = "block-comment";
    } else if (ch === '"') {
      out.push(" "); i++; state = "string";
    } else if (ch === "'") {
      out.push(" "); i++; state = "char";
    } else {
      out.push(ch); i++;
    }
  }
  return out.join("");
}

function tokenize(maskedSource) {
  const tokens = [];
  const lines = maskedSource.split("\n");
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    if (/^\s*#/.test(line)) continue;
    const pattern = /[A-Za-z_]\w*|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}()\[\];,*=]/g;
    let match;
    while ((match = pattern.exec(line))) {
      tokens.push({ text: match[0], line: lineIndex + 1 });
    }
  }
  return tokens;
}

function extractMacros(source) {
  const masked = maskCLiterals(source);
  const result = [];
  const lines = masked.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const match = /^\s*#\s*define\s+([A-Za-z_]\w*)/.exec(lines[index]);
    if (match && !cKeywords.has(match[1])) {
      result.push({ kind: "macro", name: match[1], line: index + 1 });
    }
  }
  return result;
}

function functionNameFromHeader(header) {
  if (header.length < 3 || header[0] === "typedef") return undefined;
  if (!header.some((token) => token.text === "(")) return undefined;
  // Find the last parenthesized group that ends at a `)` in the header. This
  // handles macros and multiline signatures while rejecting initializers.
  let close = -1;
  for (let index = header.length - 1; index >= 0; index--) {
    if (header[index].text === ")") { close = index; break; }
    if (header[index].text === "=" || header[index].text === ";") return undefined;
  }
  if (close < 0) return undefined;
  let depth = 0;
  let open = -1;
  for (let index = close; index >= 0; index--) {
    if (header[index].text === ")") depth++;
    else if (header[index].text === "(") {
      depth--;
      if (depth === 0) { open = index; break; }
    }
  }
  if (open <= 0) return undefined;
  const nameToken = header[open - 1];
  if (!/^[A-Za-z_]\w*$/.test(nameToken.text) || cKeywords.has(nameToken.text)) return undefined;
  // Reject control statements and function-pointer declarations.
  const beforeName = header[open - 2]?.text;
  if (beforeName === "typedef" || beforeName === "struct" || beforeName === "union" || beforeName === "enum") return undefined;
  if (nameToken.text === "sizeof" || nameToken.text === "return") return undefined;
  // The tokens after the parameter list must be declaration suffixes only
  // (no `=`), such as function attributes/macros.
  const suffix = header.slice(close + 1).map((token) => token.text);
  if (suffix.includes("=")) return undefined;
  return { name: nameToken.text, line: nameToken.line };
}

function identifiersInTypedef(declaration) {
  const tokens = declaration.slice(1); // drop 'typedef'
  if (!tokens.length) return [];
  const aliases = [];
  // Function pointer typedef: (* name) or (*name)
  for (let index = 0; index < tokens.length - 2; index++) {
    if (tokens[index].text === "*" && /^[A-Za-z_]\w*$/.test(tokens[index + 1].text) &&
        tokens[index + 2].text === ")") {
      const name = tokens[index + 1];
      if (!cKeywords.has(name.text)) aliases.push(name);
    }
  }
  if (aliases.length) return aliases;
  // Split declarators at commas outside nested (), [], {}. The final
  // identifier at each declarator's top level is the alias name.
  let depth = 0;
  let segment = [];
  const segments = [];
  for (const token of tokens) {
    if (token.text === "(" || token.text === "[" || token.text === "{") depth++;
    if (token.text === ")" || token.text === "]" || token.text === "}") depth--;
    // A top-level comma after a struct body starts the next declarator. Do
    // not split commas inside parameter lists/bodies.
    if (token.text === "," && depth === 0) {
      segments.push(segment); segment = [];
    } else {
      segment.push(token);
    }
  }
  segments.push(segment);
  for (const segmentTokens of segments) {
    for (let index = segmentTokens.length - 1; index >= 0; index--) {
      const candidate = segmentTokens[index];
      if (/^[A-Za-z_]\w*$/.test(candidate.text) && !cKeywords.has(candidate.text)) {
        aliases.push(candidate);
        break;
      }
    }
  }
  return aliases;
}

/** Extract functions, types and macros from one original C/H file. */
export function inventoryFile(source) {
  const entries = extractMacros(source);
  const masked = maskCLiterals(source);
  const tokens = tokenize(masked);
  const lines = masked.split("\n");

  // Named struct/union/enum definitions: keyword, identifier, `{` (possibly
  // after an attribute-free preamble; Lua's definitions follow directly).
  for (let index = 0; index < tokens.length - 2; index++) {
    const keyword = tokens[index].text;
    if ((keyword === "struct" || keyword === "union" || keyword === "enum") &&
        /^[A-Za-z_]\w*$/.test(tokens[index + 1].text) &&
        tokens[index + 2].text === "{") {
      const name = tokens[index + 1];
      if (!cKeywords.has(name.text))
        entries.push({ kind: "type", name: name.text, line: name.line, subtype: keyword });
    }
  }

  // Top-level function definitions and typedef aliases.
  let braceDepth = 0;
  let header = [];
  let typedefTokens = null;
  for (const token of tokens) {
    if (typedefTokens) {
      typedefTokens.push(token);
      if (token.text === ";") {
        for (const alias of identifiersInTypedef(typedefTokens.slice(0, -1))) {
          entries.push({ kind: "type", name: alias.text, line: alias.line, subtype: "typedef" });
        }
        typedefTokens = null;
      }
      continue;
    }
    if (braceDepth === 0 && token.text === "typedef") {
      typedefTokens = [token];
      header = [];
      continue;
    }
    if (braceDepth === 0) {
      if (token.text === ";") {
        header = [];
        continue;
      }
      if (token.text === "{") {
        // Check the accumulated top-level declaration for a function header.
        // Function bodies are skipped by braceDepth; global initializers and
        // struct definitions simply clear the header.
        const fn = functionNameFromHeader(header);
        if (fn) entries.push({ kind: "function", name: fn.name, line: fn.line });
        header = [];
        braceDepth = 1;
        continue;
      }
      header.push(token);
    } else {
      if (token.text === "{") braceDepth++;
      else if (token.text === "}") {
        braceDepth--;
        if (braceDepth === 0) header = [];
      }
    }
  }

  // Deduplicate same file/name/line/kind (e.g. overlapping scans).
  const unique = new Map();
  for (const entry of entries) {
    const key = `${entry.kind}:${entry.name}:${entry.line}`;
    if (!unique.has(key)) unique.set(key, entry);
  }
  return [...unique.values()].sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
}
