import { exportRowsSQL } from "./db-table-sql.js";

export const rowExportFormats = [
  ["json", "JSON", "json", "application/json"],
  ["ndjson", "JSON lines/NDJSON", "ndjson", "application/x-ndjson"],
  ["sql", "SQL", "sql", "application/sql"],
  ["csv", "CSV file", "csv", "text/csv", ","],
  ["csv-semicolon", "CSV file (semicolon separated)", "csv", "text/csv", ";"],
  ["csv-excel", "CSV file for MS Excel", "csv", "text/csv", ","],
  ["tsv", "TSV file (tab separated)", "tsv", "text/tab-separated-values", "\t"],
  ["xls", "MS Excel", "xls", "application/vnd.ms-excel"],
  ["xml", "XML file", "xml", "application/xml"],
].map(([id, label, extension, mime, separator]) => ({ id, label, extension, mime, separator }));

function xml(value) {
  return String(value).replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "\ufffd")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("\r", "&#13;").replaceAll("\n", "&#10;").replaceAll("\t", "&#9;");
}

export function serializeRows(format, { target, columns, rows }, table) {
  const names = columns.map(({ name }) => name);
  if (format.separator) {
    const field = (value) => {
      const text = String(value ?? "");
      return text.includes(format.separator) || /["\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    const lines = [names, ...rows.map((row) => names.map((name) => row[name]))];
    return (format.id === "csv-excel" ? "\ufeff" : "") + lines.map((line) => line.map(field).join(format.separator)).join("\r\n") + "\r\n";
  }
  switch (format.id) {
    case "json": return JSON.stringify(rows, null, 2) + "\n";
    case "ndjson": return rows.map((row) => JSON.stringify(row) + "\n").join("");
    case "sql": return exportRowsSQL(target.engine, table, columns, rows);
    case "xls": {
      // Excel numeric cells round long integers and decimals. Keep wire values as text.
      const cell = (value) => value == null ? "<Cell/>" : `<Cell><Data ss:Type="String" xml:space="preserve">${xml(value)}</Data></Cell>`;
      const line = (values) => `<Row>${values.map(cell).join("")}</Row>`;
      return '<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n' +
        '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
        '<Worksheet ss:Name="Results"><Table>' + line(names) +
        rows.map((row) => line(names.map((name) => row[name]))).join("") + "</Table></Worksheet></Workbook>\n";
    }
    case "xml": {
      return '<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n' + rows.map((row) => "  <row>" + names.map((name) => {
        const column = `<column name="${xml(name)}"`;
        return row[name] == null ? `${column} null="true"/>` : `${column}>${xml(row[name])}</column>`;
      }).join("") + "</row>\n").join("") + "</rows>\n";
    }
  }
  throw new Error("Unknown row export format.");
}

export function rowExportName(format, table) {
  return `${table.name.replace(/[^\p{L}\p{N}_.-]/gu, "_")}.${format.extension}`;
}

export function copyGoogleExport(win, editor, result, title) {
  const format = rowExportFormats.find(({ id }) => id === "tsv");
  const text = serializeRows(format, result);
  if (editor === "spreadsheets") return win.navigator.clipboard.writeText(text);

  const names = result.columns.map(({ name }) => name);
  const cells = (tag, values) => values.map((value) => `<${tag}>${xml(value ?? "")}</${tag}>`).join("");
  const rows = result.rows.map((row) => `<tr>${cells("td", names.map((name) => row[name]))}</tr>`).join("");
  const html = `<h1>${xml(title)}</h1><table><thead><tr>${cells("th", names)}</tr></thead><tbody>${rows}</tbody></table>`;
  return win.navigator.clipboard.write([new win.ClipboardItem({
    "text/html": new win.Blob([html], { type: "text/html" }),
    "text/plain": new win.Blob([`${title}\r\n${text}`], { type: "text/plain" }),
  })]);
}

export function downloadRows(doc, win, format, result, table) {
  const blob = new win.Blob([serializeRows(format, result, table)], { type: `${format.mime};charset=utf-8` });
  const url = win.URL.createObjectURL(blob);
  const link = doc.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", rowExportName(format, table));
  doc.body.appendChild(link);
  try { link.click(); }
  finally {
    link.remove();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
  }
}
