import { effect } from "../grex/grex.js";

const keywords = new Set(("SELECT FROM WHERE JOIN INNER LEFT RIGHT FULL OUTER CROSS ON AS AND OR NOT NULL IS " +
  "IN BETWEEN LIKE ILIKE EXISTS DISTINCT WITH RECURSIVE UNION ALL INTERSECT EXCEPT GROUP BY ORDER HAVING LIMIT " +
  "OFFSET FETCH ASC DESC CASE WHEN THEN ELSE END CREATE TABLE IF INSERT INTO VALUES UPDATE SET DELETE PRIMARY KEY " +
  "FOREIGN REFERENCES DEFAULT CHECK CONSTRAINT UNIQUE RETURNING ALTER DROP INDEX VIEW CASCADE RESTRICT EXPLAIN " +
  "PRAGMA SHOW DESCRIBE TRUE FALSE USING GENERATED ALWAYS STORED VIRTUAL IDENTITY").split(" "));

const clauses = new Set(["FROM", "WHERE", "HAVING", "LIMIT", "OFFSET", "VALUES", "SET", "RETURNING"]);

function tokenize(sql) {
  // Keep strings, quoted names, and comments opaque, including unfinished tokens while typing.
  const pattern = /(?<comment>--[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$))|(?<string>(\$(?:[a-zA-Z_]\w*)?\$)[\s\S]*?(?:\3|$)|'(?:''|\\[\s\S]|[^'\\])*(?:'|\\?$))|(?<identifier>"(?:""|[^"])*(?:"|$)|`(?:``|[^`])*(?:`|$)|\[[^\]]*(?:\]|$))|(?<number>\b\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|(?<word>[_\p{L}][\w$\p{L}\p{M}]*|\$\w+)|(?<space>\s+)|[\s\S]/gu;
  return Array.from(sql.matchAll(pattern), ({ 0: value, groups }) => {
    const kind = groups.word && keywords.has(value.toUpperCase()) ? "keyword" :
      Object.keys(groups).find((key) => groups[key] !== undefined);
    return { value, kind };
  });
}

export function formatSQL(sql) {
  const tokens = tokenize(sql.trim());
  let depth = 0;
  for (const [index, token] of tokens.entries()) {
    if (token.value === "(") depth++;
    if (token.value === ")") depth--;
    if (token.kind !== "keyword") continue;
    const upper = token.value.toUpperCase();
    // Keep keyword-like names after a qualifier and leave literal/comment text intact.
    const previous = tokens[index - 1];
    const previousWord = previous?.kind === "space" ? tokens[index - 2] : previous;
    if (previousWord?.value === ".") continue;
    token.value = upper;
    const afterDelete = upper === "FROM" && previousWord?.value.toUpperCase() === "DELETE";
    const afterDistinct = upper === "FROM" && previousWord?.value.toUpperCase() === "DISTINCT";
    if (depth === 0 && clauses.has(upper) && !afterDelete && !afterDistinct &&
        previous?.kind === "space" && !/[\r\n]/.test(previous.value)) previous.value = "\n";
  }
  return tokens.map(({ value }) => value).join("");
}

export function createSQLEditor(doc, sql) {
  const editor = doc.createElement("section");
  editor.id = "db-ro-sql";
  editor.className = "desk-sql-editor";

  const pre = doc.createElement("pre");
  pre.className = "desk-sql-highlight";
  pre.setAttribute("aria-hidden", "true");
  const code = doc.createElement("code");
  pre.appendChild(code);

  const input = doc.createElement("textarea");
  input.className = "desk-sql-input";
  input.setAttribute("aria-label", "SQL editor");
  input.setAttribute("spellcheck", "false");
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("autocomplete", "off");
  editor.appendChild(pre);
  editor.appendChild(input);

  function syncScroll() {
    pre.scrollLeft = input.scrollLeft;
    pre.style.setProperty("--desk-sql-scroll-left", `${input.scrollLeft}px`);
  }

  const onInput = () => sql.set(input.value);
  const stopHighlighting = effect(() => {
    const value = sql.get();
    if (input.value !== value) input.value = value;
    const lines = [];
    function addLine() {
      const line = doc.createElement("span");
      line.className = "desk-sql-line";
      line.setAttribute("data-line-number", String(lines.length + 1));
      lines.push(line);
      return line;
    }
    let line = addLine();
    for (const token of tokenize(value)) {
      const pieces = token.value.split(/\r\n|\n|\r/);
      for (const [index, piece] of pieces.entries()) {
        if (index > 0) line = addLine();
        if (!piece) continue;
        if (!token.kind || token.kind === "space" || token.kind === "word") {
          line.appendChild(doc.createTextNode(piece));
          continue;
        }
        const span = doc.createElement("span");
        span.className = `desk-sql-${token.kind}`;
        span.textContent = piece;
        line.appendChild(span);
      }
    }
    code.replaceChildren(...lines);
    syncScroll();
  });
  input.addEventListener("input", onInput);
  input.addEventListener("scroll", syncScroll);
  return {
    element: editor,
    dispose() {
      stopHighlighting();
      input.removeEventListener("input", onInput);
      input.removeEventListener("scroll", syncScroll);
    },
  };
}
