export const tableCommands = ["CREATE TABLE", "SELECT", "INSERT", "UPDATE", "DELETE"];

export function tableName(table) {
  return table.schema && table.schema !== "public" ? `${table.schema}.${table.name}` : table.name;
}

function identifier(engine, name) {
  const quote = engine === "mariadb" ? "`" : '"';
  return quote + name.replaceAll(quote, quote + quote) + quote;
}

function qualified(engine, table) {
  return [table.schema, table.name].filter(Boolean).map((name) => identifier(engine, name)).join(".");
}

export function primaryColumns(table) {
  return table.primary_key?.columns || (table.columns || []).filter((col) => col.primary_key).map((col) => col.name);
}

export function computedExpression(table, column) {
  if (column.computed_expression || !column.generated || !table.create_sql) return column.computed_expression || "";
  // SQLite reports generated-column flags in table_xinfo and the expression in its DDL.
  const tokens = table.create_sql.match(/--[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]|[(),]|\s+|[^\s(),'"\x60\[\]]+/g) || [];
  let depth = 0;
  let name = null;
  let expression = null;
  let afterAs = false;
  for (const token of tokens) {
    if (expression !== null) {
      if (token === ")" && depth === 2) return expression.trim();
      expression += token;
    }
    if (!token.trim() || token.startsWith("--") || token.startsWith("/*")) continue;
    if (token === "(") {
      if (depth === 1 && name === column.name && afterAs) expression = "";
      depth++;
    } else if (token === ")") {
      depth--;
      afterAs = false;
    } else if (depth === 1) {
      if (token === ",") name = null;
      else if (name === null) name = token.replace(/^["'\x60\[]|["'\x60\]]$/g, "");
      else afterAs = token.toUpperCase() === "AS";
    }
  }
  return "";
}

export function dependenciesFor(table, tables) {
  const outgoing = (table.foreign_keys || []).map((key) => ({
    source: table,
    target: { schema: key.ref_schema || table.schema, name: key.ref_table },
    key,
  }));
  const incoming = tables.flatMap((source) => (source.foreign_keys || [])
    .filter((key) => (key.ref_schema || source.schema) === table.schema && key.ref_table === table.name)
    .map((key) => ({ source, target: table, key })));
  for (const key of table.incoming_foreign_keys || []) {
    incoming.push({ source: { schema: key.schema, name: key.table }, target: table, key });
  }
  return { outgoing, incoming };
}

export function referencesText({ source, target, key }) {
  return `${tableName(source)}.${key.column} → ${tableName(target)}` + (key.ref_column ? "." + key.ref_column : "");
}

function textLiteral(engine, value) {
  const quoted = "'" + value.replaceAll("'", "''") + "'";
  if (engine === "postgres" && !value.includes("\\") && !value.includes("\0")) return quoted;
  if (engine !== "postgres" && engine !== "mariadb" && !value.includes("\0")) return quoted;
  const hex = Array.from(new TextEncoder().encode(value), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (engine === "postgres") return `convert_from(decode('${hex}', 'hex'), 'UTF8')`;
  if (engine === "mariadb") return `CONVERT(X'${hex}' USING utf8mb4)`;
  return `CAST(X'${hex}' AS TEXT)`;
}

function literal(engine, column, value) {
  if (value === null) return "NULL";
  const integer = /^(?:tinyint|smallint|mediumint|int(?:eger|[248])?|bigint|serial|bigserial)\b/i.test(column.type || "");
  const decimal = /^(?:decimal|numeric|dec)\b/i.test(column.type || "");
  if (integer || decimal) {
    const pattern = integer ? /^[+-]?\d+$/ : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
    if (!pattern.test(value)) throw new Error(`Enter an exact base-10 ${integer ? "integer" : "decimal"} for ${column.name}.`);
    if ((engine === "sqlite" || engine === "sqlite-bridge") &&
        (!integer || BigInt(value) < -9223372036854775808n || BigInt(value) > 9223372036854775807n)) {
      throw new Error(`${column.name} cannot store this number exactly in SQLite.`);
    }
    return value;
  }
  return textLiteral(engine, value);
}

export function insertRowSQL(engine, table, values) {
  const target = qualified(engine, table);
  const columns = (table.columns || []).filter((col) => !col.generated && Object.hasOwn(values, col.name));
  if (!columns.length) {
    return engine === "mariadb" ? `INSERT INTO ${target} () VALUES ();` : `INSERT INTO ${target} DEFAULT VALUES;`;
  }
  const fields = columns.map((col) => identifier(engine, col.name)).join(", ");
  const data = columns.map((col) => literal(engine, col, values[col.name])).join(", ");
  return `INSERT INTO ${target} (${fields})\nVALUES (${data});`;
}

export function exportRowsSQL(engine, table, columns, rows) {
  const fields = columns.map(({ name }) => identifier(engine, name)).join(", ");
  const target = qualified(engine, table);
  return rows.map((row) => {
    const values = columns.map(({ name, type }) => {
      const value = row[name];
      if (value == null) return "NULL";
      if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
      const text = String(value);
      if (/^(?:tinyint|smallint|mediumint|int(?:eger|[248])?|bigint|serial|bigserial|decimal|numeric|dec|real|float|double)\b/i.test(type || "") &&
          /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return text;
      return textLiteral(engine, text);
    }).join(", ");
    return `INSERT INTO ${target} (${fields}) VALUES (${values});\n`;
  }).join("");
}

export function generateTableSQL(engine, table, command, key = {}) {
  const quote = (name) => identifier(engine, name);
  const target = qualified(engine, table);
  const columns = table.columns || [];
  const editable = columns.filter((col) => !col.generated && !col.identity);
  const primary = primaryColumns(table);
  const names = (list) => list.map(quote).join(", ");
  const predicate = primary.length && primary.every((name) => typeof key[name] === "string")
    ? primary.map((name) => `${quote(name)} = ${textLiteral(engine, key[name])}`).join(" AND ")
    : "1 = 0 /* select a row or enter a WHERE condition */";
  switch (command) {
    case "SELECT":
      return `SELECT ${names(columns.map((col) => col.name)) || "*"}\nFROM ${target};`;
    case "INSERT": {
      const fields = editable.filter((col) => !col.default_val);
      if (!fields.length) return insertRowSQL(engine, table, {});
      const blanks = fields.map((col) => "NULL /* " + quote(col.name).replaceAll("*/", "* /") + " */");
      return `INSERT INTO ${target} (${names(fields.map((col) => col.name))})\nVALUES (${blanks.join(", ")});`;
    }
    case "UPDATE": {
      const field = editable.find((col) => !primary.includes(col.name)) || editable[0];
      if (!field) return "";
      const column = quote(field.name);
      return `UPDATE ${target}\nSET ${column} = ${column} /* enter a replacement value */\nWHERE ${predicate};`;
    }
    case "DELETE":
      return `DELETE FROM ${target}\nWHERE ${predicate};`;
    case "CREATE TABLE": {
      if (table.create_sql) return table.create_sql.trim().replace(/;?$/, ";");
      const definitions = columns.map((col) => {
        let definition = [quote(col.name), col.type].filter(Boolean).join(" ");
        if (col.computed_expression) {
          const storage = col.generated === "virtual" ? "VIRTUAL" : "STORED";
          definition += ` GENERATED ALWAYS AS (${col.computed_expression}) ${storage}`;
        } else if (engine === "postgres" && col.identity) {
          const mode = col.identity === "always" ? "ALWAYS" : "BY DEFAULT";
          definition += ` GENERATED ${mode} AS IDENTITY`;
        } else if (col.default_val) definition += ` DEFAULT ${col.default_val}`;
        if (!col.nullable) definition += " NOT NULL";
        if (engine === "mariadb" && col.identity) definition += " AUTO_INCREMENT";
        return definition;
      });
      if (primary.length) definitions.push(`PRIMARY KEY (${names(primary)})`);
      for (const key of table.unique_constraints || []) {
        const constraint = key.name ? `CONSTRAINT ${quote(key.name)} ` : "";
        definitions.push(`${constraint}UNIQUE (${names(key.columns)})`);
      }
      const foreignKeys = new Map();
      for (const key of table.foreign_keys || []) {
        const id = key.constraint || key;
        if (!foreignKeys.has(id)) foreignKeys.set(id, []);
        foreignKeys.get(id).push(key);
      }
      for (const keys of foreignKeys.values()) {
        const first = keys[0];
        const referenced = qualified(engine, { schema: first.ref_schema || table.schema, name: first.ref_table });
        const fields = keys.every((key) => key.ref_column) ? ` (${names(keys.map((key) => key.ref_column))})` : "";
        definitions.push(`FOREIGN KEY (${names(keys.map((key) => key.column))}) REFERENCES ${referenced}${fields}`);
      }
      return `CREATE TABLE ${target} (\n  ${definitions.join(",\n  ")}\n);`;
    }
    default:
      throw new Error("Unknown table SQL command.");
  }
}
