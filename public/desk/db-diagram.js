import { renderNode } from "../grex/grex.js";
import { deskIcon } from "./desk-icons.js";
import { primaryColumns, referencesText, tableName } from "./db-table-sql.js";

const svgNS = "http://www.w3.org/2000/svg";
const headerHeight = 36;
const rowHeight = 27;
const footerHeight = 35;
const gap = 90;
const pad = 50;
const accents = ["#065f46", "#115e59", "#1e40af", "#3730a3"];

const sqlType = (column) => column.type || "untyped";
const tableID = (table) => JSON.stringify([table.schema, table.name]);

export function createDatabaseDiagram(tables, doc, win, openTable) {
  const section = (attrs, children) => ({ tag: "section", attrs, children });
  const svgnode = (tag, attrs, content) => {
    const element = doc.createElementNS(svgNS, tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, String(value));
    if (content !== undefined) element.textContent = content;
    return element;
  };
  const text = (x, y, value, attrs = {}) => svgnode("text", { x, y, ...attrs }, value);
  function keyBadge(text, label, className, iconKey) {
    const icon = deskIcon(doc, iconKey, className);
    return { tag: "span", attrs: { class: className, "data-tooltip": label, "aria-label": label }, children: [icon, text] };
  }
  const displayedTables = new Map(tables.map((table) => [tableID(table), table]));
  function referenceTable(schema, name, column, outgoing) {
    const id = tableID({ schema, name });
    if (!displayedTables.has(id)) displayedTables.set(id, { schema, name, external: true, columns: [], foreign_keys: [] });
    const table = displayedTables.get(id);
    if (table.external && column && !table.columns.some((col) => col.name === column)) table.columns.push({ name: column });
    if (table.external && outgoing) table.foreign_keys.push(outgoing);
  }
  for (const table of tables) {
    for (const key of table.foreign_keys || []) referenceTable(key.ref_schema || table.schema, key.ref_table, key.ref_column);
    for (const key of table.incoming_foreign_keys || []) referenceTable(key.schema, key.table, key.column, key);
  }
  const nodes = Array.from(displayedTables.values(), (table, index) => {
    const columns = table.columns || [];
    const foreign = new Set((table.foreign_keys || []).map((key) => key.column));
    const primary = new Set(primaryColumns(table));
    const group = table.name.split("_")[0];
    const accent = accents[Array.from(group).reduce((sum, char) => sum + char.codePointAt(0), 0) % accents.length];
    const width = Math.max(245, tableName(table).length * 9 + 24,
      ...columns.map((col) => 85 + 8 * (col.name.length + sqlType(col).length)));
    return {
      table, index, columns, primary, foreign, accent, width,
      height: headerHeight + columns.length * rowHeight + footerHeight,
      x: pad, y: pad,
    };
  });
  const byTable = new Map(nodes.map((node) => [tableID(node.table), node]));
  const connections = nodes.flatMap((source) => (source.table.foreign_keys || []).map((key) => {
    const reference = { schema: key.ref_schema || source.table.schema, name: key.ref_table };
    const target = byTable.get(tableID(reference));
    return {
      source, target, key,
      from: source.columns.findIndex((col) => col.name === key.column),
      to: target?.columns.findIndex((col) => col.name === key.ref_column),
      label: referencesText({ source: source.table, target: reference, key }),
    };
  }));
  const linked = connections.filter(({ target, from, to }) => target && from >= 0 && to >= 0);
  let zoom = 1;
  let width = 0;
  let height = 0;
  let dragging;
  const motion = () => win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "instant" : "smooth";

  function geometry({ source, target, from, to }) {
    const y1 = source.y + headerHeight + (from + 0.5) * rowHeight;
    const y2 = target.y + headerHeight + (to + 0.5) * rowHeight;
    const right = source.x + source.width;
    const targetRight = target.x + target.width;
    let x1 = right;
    let x2 = target.x;
    let elbow = (x1 + x2) / 2;
    if (right + 36 > target.x) {
      if (targetRight + 36 <= source.x) {
        x1 = source.x;
        x2 = targetRight;
        elbow = (x1 + x2) / 2;
      } else {
        x2 = targetRight;
        elbow = Math.max(right, targetRight) + 30;
      }
    }
    if (Math.abs(y1 - y2) < 2 && elbow > Math.max(x1, x2)) {
      return `M${x1} ${y1} H${elbow - 9} Q${elbow} ${y1} ${elbow} ${y1 - 9} v-12 q0 -9 9 -9 h7 q9 0 9 9 v12 q0 9 -9 9 H${x2}`;
    }
    const sign = Math.sign(y2 - y1);
    const radius = Math.min(10, Math.abs(y2 - y1) / 2, Math.abs(elbow - x1), Math.abs(elbow - x2));
    const fromSide = Math.sign(elbow - x1);
    const toSide = Math.sign(x2 - elbow);
    return `M${x1} ${y1} H${elbow - fromSide * radius} Q${elbow} ${y1} ${elbow} ${y1 + sign * radius} V${y2 - sign * radius} Q${elbow} ${y2} ${elbow + toSide * radius} ${y2} H${x2}`;
  }

  function makeWires(svg, color) {
    const defs = svgnode("defs", {});
    for (const [id, shape] of [["desk-er-many", "M1 1 9 5 1 9 M1 5 H9"], ["desk-er-one", "M2 1 V9 M2 5 H9"]]) {
      const marker = svgnode("marker", {
        id, viewBox: "0 0 10 10", refX: 1, refY: 5, markerWidth: 9, markerHeight: 9,
        markerUnits: "userSpaceOnUse", orient: "auto-start-reverse",
      });
      marker.appendChild(svgnode("path", { d: shape, fill: "none", stroke: color, "stroke-width": 1.5 }));
      defs.appendChild(marker);
    }
    svg.appendChild(defs);
    return linked.map((connection) => {
      const line = svgnode("path", {
        d: geometry(connection), fill: "none", stroke: color, "stroke-width": 1.5,
        "marker-start": "url(#desk-er-many)", "marker-end": "url(#desk-er-one)",
      });
      line.appendChild(svgnode("title", {}, connection.label));
      svg.appendChild(line);
      return line;
    });
  }

  const wires = svgnode("svg", { id: "desk-er-wires", "aria-hidden": "true" });
  const paths = makeWires(wires, "var(--grex-focus-ring)");
  const toolbarButton = (label, click, attrs = {}) => ({
    tag: "button", attrs: { type: "button", class: "grex-button", ...attrs }, text: label, on: { click },
  });
  const diagram = renderNode(section({ class: "desk-er-workspace", "aria-label": "Entity-relationship diagram" }, [
    section({ class: "desk-er-toolbar", role: "group", "aria-label": "Diagram tools" }, [
      toolbarButton("Arrange", () => arrange()),
      toolbarButton("Zoom In", () => setZoom(zoom * 1.25)),
      toolbarButton("Zoom Out", () => setZoom(zoom / 1.25)),
      toolbarButton("Reset Zoom", () => setZoom(1)),
      { tag: "span", attrs: { class: "desk-er-zoom", role: "status", "aria-label": "Diagram zoom" }, text: "100%" },
      toolbarButton("Export SVG", () => download(), { disabled: !nodes.length }),
    ]),
    ...(!nodes.length ? [{ tag: "p", text: "No tables found." }] : []),
    section({ id: "desk-er-canvas", tabindex: "0", "aria-label": "Scrollable diagram canvas" }, [
      section({ class: "desk-er-size" }, [
        section({ class: "desk-er-stage" }, [
          wires,
          ...nodes.map((node) => {
            const { table, index, columns, primary, foreign } = node;
            const isForeign = (column) => connections.filter((link) => link.source === node && link.key.column === column.name);
            return {
              tag: "article",
              attrs: { id: `desk-er-card-${index}`, class: "desk-db-entity", "aria-labelledby": `desk-er-title-${index}` },
              children: [
                { tag: "header", attrs: { class: "desk-er-card-header", tabindex: "0", "aria-label": `Move ${tableName(table)} with arrow keys` }, children: [
                  { tag: "h5", attrs: { id: `desk-er-title-${index}` }, text: tableName(table) },
                ], on: {
                  pointerdown: (event) => {
                    if (event.button !== 0 || dragging) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    dragging = { node, pointer: event.pointerId, x: event.clientX, y: event.clientY, originX: node.x, originY: node.y };
                  },
                  pointermove: (event) => {
                    if (dragging?.pointer !== event.pointerId || dragging.node !== node) return;
                    const scale = zoom * (event.currentTarget.currentCSSZoom || 1);
                    move(node, dragging.originX + (event.clientX - dragging.x) / scale,
                      dragging.originY + (event.clientY - dragging.y) / scale);
                  },
                  lostpointercapture: () => { if (dragging?.node === node) dragging = null; },
                  keydown: (event) => {
                    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
                    if (!delta) return;
                    event.preventDefault();
                    const step = event.shiftKey ? 40 : 10;
                    move(node, node.x + delta[0] * step, node.y + delta[1] * step);
                  },
                } },
                { tag: "ul", attrs: { "aria-label": "Columns" }, children: columns.map((col) => ({
                  tag: "li", children: [
                    ...(primary.has(col.name) ? [keyBadge("PK", "Primary key", "desk-er-pk", "erPrimaryKey")] : []),
                    ...(foreign.has(col.name) ? [keyBadge("FK", "Foreign key: " + isForeign(col).map((link) => link.label).join(", "), "desk-er-fk", "erForeignKey")] : []),
                    { tag: "span", text: col.name },
                    ...(col.type ? [{ tag: "code", text: col.type }] : []),
                  ],
                })) },
                { tag: "footer", children: [table.external
                  ? { tag: "span", attrs: { class: "desk-muted" }, text: "Related table outside this schema" }
                  : toolbarButton("Open table", () => openTable(table), { "aria-label": `Open table ${tableName(table)}` })] },
              ],
            };
          }),
        ]),
      ]),
    ]),
  ]), { document: doc });

  const canvas = diagram.element.querySelector("#desk-er-canvas");
  const size = canvas.querySelector(".desk-er-size");
  const stage = size.querySelector(".desk-er-stage");
  const zoomLabel = diagram.element.querySelector(".desk-er-zoom");
  for (const node of nodes) {
    node.element = stage.querySelector(`#desk-er-card-${node.index}`);
    node.element.style.setProperty("--desk-er-accent", node.accent);
    node.element.style.setProperty("width", `${node.width}px`);
  }

  function setZoom(value) {
    zoom = Math.max(0.4, Math.min(2.5, value));
    size.style.setProperty("width", `${width * zoom}px`);
    size.style.setProperty("height", `${height * zoom}px`);
    stage.style.setProperty("transform", `scale(${zoom})`);
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  }

  function position(node) {
    node.element.style.setProperty("left", `${node.x}px`);
    node.element.style.setProperty("top", `${node.y}px`);
  }

  function redraw() {
    width = Math.max(0, ...nodes.map((node) => node.x + node.width + 80));
    height = Math.max(0, ...nodes.map((node) => node.y + node.height + pad));
    wires.setAttribute("width", String(width));
    wires.setAttribute("height", String(height));
    linked.forEach((connection, index) => paths[index].setAttribute("d", geometry(connection)));
    setZoom(zoom);
  }

  function move(node, x, y) {
    node.x = Math.max(12, x);
    node.y = Math.max(44, y);
    position(node);
    redraw();
  }

  function arrange() {
    const typical = Math.max(245, ...nodes.slice(0, 24).map((node) => node.width));
    const available = canvas.clientWidth || 950;
    const lanes = Math.max(1, Math.floor((available - pad + gap) / (typical + gap)));
    let y = pad;
    for (let start = 0; start < nodes.length; start += lanes) {
      let x = pad;
      const row = nodes.slice(start, start + lanes);
      for (const node of row) {
        Object.assign(node, { x, y });
        position(node);
        x += node.width + gap;
      }
      y += Math.max(...row.map((node) => node.height)) + gap;
    }
    redraw();
    canvas.scrollTo?.({ left: 0, top: 0, behavior: motion() });
  }

  function download() {
    const attributes = { xmlns: svgNS, width, height, viewBox: `0 0 ${width} ${height}` };
    const svg = svgnode("svg", attributes);
    svg.appendChild(svgnode("title", {}, "Database entity-relationship diagram"));
    svg.appendChild(svgnode("rect", { width, height, fill: "#f8fafc" }));
    makeWires(svg, "#184dbb");
    for (const node of nodes) {
      const { x, y, width: w, height: h } = node;
      const group = svgnode("g", { "font-family": "monospace", "font-size": 13, fill: "#0f172a" });
      group.appendChild(svgnode("rect", { x, y, width: w, height: h - footerHeight + 6, rx: 5, fill: "#fff", stroke: "#64748b" }));
      group.appendChild(svgnode("rect", { x, y, width: w, height: headerHeight, rx: 4, fill: node.accent }));
      group.appendChild(text(x + 12, y + 23, tableName(node.table), { fill: "#fff", "font-weight": 700 }));
      node.columns.forEach((col, index) => {
        const baseline = y + headerHeight + index * rowHeight + 18;
        const prefix = [node.primary.has(col.name) ? "PK" : "", node.foreign.has(col.name) ? "FK" : ""].filter(Boolean).join(" ");
        group.appendChild(text(x + 10, baseline, [prefix, col.name].filter(Boolean).join("  ")));
        if (col.type) group.appendChild(text(x + w - 10, baseline, col.type, { "text-anchor": "end", fill: "#475569" }));
      });
      svg.appendChild(group);
    }
    const source = new win.XMLSerializer().serializeToString(svg);
    const url = win.URL.createObjectURL(new win.Blob([source], { type: "image/svg+xml;charset=utf-8" }));
    const link = doc.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "datagrab-er-diagram.svg");
    doc.body.appendChild(link);
    link.click();
    link.remove();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
  }

  arrange();
  return {
    ...diagram,
    focusTable(table) {
      const node = byTable.get(tableID(table));
      if (!node) return;
      node.element.querySelector(".desk-er-card-header").focus({ preventScroll: true });
      canvas.scrollTo?.({
        left: (node.x + node.width / 2) * zoom - canvas.clientWidth / 2,
        top: (node.y + node.height / 2) * zoom - canvas.clientHeight / 2,
        behavior: motion(),
      });
    },
  };
}
