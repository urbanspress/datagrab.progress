import { ForEach, Input, Modal, batch, computed, effect, renderNode, signal, untrack } from "../grex/grex.js";
import { deskConfirmCheckIcon, deskControlIcon, deskIcon, deskSortIcon } from "./desk-icons.js";
import { createDatabaseDiagram } from "./db-diagram.js";
import { createSQLEditor, formatSQL } from "./db-sql-editor.js";
import { enableTabReordering } from "./db-tab-drag.js";
import { createTableIconSlot, createTableIconStore, tableIconAccept } from "./db-table-icons.js";
import { computedExpression, dependenciesFor, generateTableSQL, insertRowSQL, primaryColumns, tableCommands, tableName } from "./db-table-sql.js";
import { copyGoogleExport, downloadRows, rowExportFormats, rowExportName, serializeRows } from "./db-row-export.js";

const CONN_STORAGE_KEY = "groxy_desk_db_connections";

// The names describe the arrows. aria-sort reports the actual row order.
const sortOrders = { desc: "ascending", asc: "descending" };
const compareText = new Intl.Collator(undefined, { sensitivity: "base" }).compare;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function decimalKey(text) {
  const parts = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!parts || !(parts[2] || parts[3])) return null;
  const [, sign, whole, fraction = "", exponent = "0"] = parts;
  const digits = (whole + fraction).replace(/^0+/, "");
  if (!digits) return [0, 0n, ""];
  return [sign === "-" ? -1 : 1, BigInt(exponent) + BigInt(digits.length - fraction.length), digits.replace(/0+$/, "")];
}

function compareDecimal(a, b) {
  return compare(a[0], b[0]) || a[0] * (compare(a[1], b[1]) || compare(a[2], b[2]));
}

function dateKey(text) {
  const parts = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?)(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i.exec(text);
  if (!parts) return null;
  const [, date, time = "00:00:00", fraction = "", zone = "Z"] = parts;
  const instant = Date.parse(`${date}T${time}${zone.length === 3 ? zone + ":00" : zone}`);
  return Number.isFinite(instant) ? [instant, fraction.replace(/0+$/, "")] : null;
}

function sortRows(rows, { name, direction }, type) {
  const values = rows.map((entry) => ({ entry, value: entry.row[name], key: null }));
  const numeric = /^(?:tinyint|smallint|mediumint|int(?:eger|2|4|8)?|big\s*int|u(?:tiny|small|big)?int|hugeint|decimal|dec|fixed|numeric|number|money|smallmoney|real|double|float[48]?|serial|bigserial|smallserial|unsigned\s+big\s+int)\b/i.test(type);
  const temporal = /^(?:date|datetime(?:2|offset)?|timestamp(?:tz)?)\b/i.test(type);
  const infer = !type || /^(?:any|null|unknown)$/i.test(type);
  const present = values.filter(({ value }) => value != null);
  const parse = numeric || (infer && present.every(({ value }) => decimalKey(String(value))))
    ? decimalKey : temporal || (infer && present.every(({ value }) => dateKey(String(value)))) ? dateKey : null;
  if (parse) for (const value of present) value.key = parse(String(value.value));
  const compareKey = parse === decimalKey ? compareDecimal : (a, b) => compare(a[0], b[0]) || compare(a[1], b[1]);
  const order = direction === "desc" ? 1 : -1;
  return values.sort((a, b) => {
    const nullOrder = compare(a.value == null, b.value == null);
    if (nullOrder || a.value == null) return nullOrder;
    const keyOrder = compare(a.key === null, b.key === null);
    if (keyOrder) return keyOrder;
    return order * (a.key ? compareKey(a.key, b.key) : compareText(String(a.value), String(b.value)));
  }).map(({ entry }) => entry);
}

const keywords = {
  sqlite: ["SELECT", "FROM", "WHERE", "JOIN", "GROUP BY", "ORDER BY", "LIMIT", "PRAGMA", "EXPLAIN QUERY PLAN"],
  postgres: ["SELECT", "FROM", "WHERE", "JOIN", "GROUP BY", "ORDER BY", "LIMIT", "ILIKE", "DISTINCT ON", "EXPLAIN"],
  mariadb: ["SELECT", "FROM", "WHERE", "JOIN", "GROUP BY", "ORDER BY", "LIMIT", "SHOW", "DESCRIBE", "EXPLAIN"],
};

const engines = [
  { value: "sqlite", label: "Workspace SQLite" },
  { value: "sqlite-bridge", label: "Remote SQLite via Gashboard" },
  { value: "postgres", label: "PostgreSQL over SSH" },
  { value: "mariadb", label: "MariaDB or MySQL over SSH" },
];

const profileKeys = {
  name: "name", engine: "engine", path: "sqlite_path", host: "db_host", port: "db_port", user: "db_user",
  password: "db_password", database: "db_name", schema: "schema_name", bearer: "bridge_bearer",
  sshHost: "ssh_host", sshPort: "ssh_port", sshUser: "ssh_user", knownHosts: "known_hosts_path",
  pin: "pinned_fingerprint", privateKey: "ssh_private_key_path",
  remotePort: "remote_db_port", uploadDirectory: "upload_directory",
};

function sanitizeConnectionForCache(conn) {
  if (!conn || typeof conn !== "object") return null;
  const id = String(conn.id || "").trim();
  const engine = String(conn.engine || "sqlite").trim();
  if (!id) return null;
  return {
    id,
    name: String(conn.name || id).trim(),
    engine,
    sqlite_path: String(conn.sqlite_path || "").trim(),
    db_host: String(conn.db_host || "127.0.0.1").trim(),
    db_port: String(conn.db_port || "").trim(),
    db_user: String(conn.db_user || "").trim(),
    db_name: String(conn.db_name || "").trim(),
    schema_name: String(conn.schema_name || "").trim(),
    upload_directory: String(conn.upload_directory || "").trim(),
    has_db_password: Boolean(conn.has_db_password),
    has_bridge_bearer: Boolean(conn.has_bridge_bearer),
    ssh_enabled: Boolean(conn.ssh_enabled),
    ssh_host: String(conn.ssh_host || "").trim(),
    ssh_port: String(conn.ssh_port || "22").trim(),
    ssh_user: String(conn.ssh_user || "").trim(),
    ssh_private_key_path: String(conn.ssh_private_key_path || "").trim(),
    known_hosts_path: String(conn.known_hosts_path || "").trim(),
    pinned_fingerprint: String(conn.pinned_fingerprint || "").trim(),
    remote_db_port: String(conn.remote_db_port || "").trim(),
    has_ssh_password: Boolean(conn.has_ssh_password),
  };
}

function readCachedConnections() {
  try {
    const raw = globalThis.localStorage?.getItem(CONN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeConnectionForCache).filter(Boolean);
  } catch {
    return [];
  }
}

function writeCachedConnections(list) {
  try {
    const clean = (Array.isArray(list) ? list : []).map(sanitizeConnectionForCache).filter(Boolean);
    globalThis.localStorage?.setItem(CONN_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

function makeTab(id, scope, selectedTable = null, target = scope?.target, showColumns = true) {
  return {
    id,
    scope,
    target,
    selectedTable,
    panelView: signal("data"),
    inspectorOpen: signal(false),
    sql: signal("SELECT 1 AS ok"),
    sqlAction: signal(null),
    rowLimit: signal("100"),
    queryResult: signal(null),
    write: signal(""),
    table: signal(selectedTable?.name || ""),
    columnSort: signal(null),
    columnFilters: signal({}),
    columnsOpen: signal(showColumns),
    hiddenColumns: signal(new Set()),
    selectGrid: signal(false),
    highlightedColumn: signal(null),
    result: signal(null),
    message: signal(""),
    submittedRows: signal(null),
    plan: signal(null),
    applied: signal(null),
    restoreConflict: signal(false),
    postgresAdmissionUser: signal(""),
    postgresAdmissionPassword: signal(""),
    exportPath: signal(""),
    diagramPath: signal(""),
    importPath: signal(""),
    cell: signal(null),
    inlineCell: signal(null),
    newRow: signal(null),
    revertedDraft: signal(null),
    replacement: signal(""),
    format: signal("text"),
    compare: signal(null),
    busy: signal(false),
    refreshing: signal(false),
    query: signal(null),
    rowRequest: null,
  };
}

function targetFor(tab) {
  return tab.target;
}

function labelTarget(target) {
  if (target.engine === "sqlite-bridge") return `${target.sqlite_path} via ${target.tunnel_id}`;
  return target.engine === "sqlite" ? target.sqlite_path : `${target.db_name || "Database"} via ${target.tunnel_id}`;
}

function sameTarget(a, b) {
  return Boolean(a && b) && [
    "connection_id", "engine", "sqlite_path", "tunnel_id", "db_user", "db_password",
    "db_name", "schema_name", "bridge_bearer",
  ].every((field) => (a[field] || "") === (b[field] || ""));
}

const paragraph = (text, attrs) => ({ type: "Text", tag: "p", attrs, props: { text } });
const button = (id, text, onClick, disabled, className, attrs = {}) => ({
  type: "Button",
  attrs: id ? { id, ...attrs } : attrs,
  className,
  props: { type: "button", text, onClick, disabled },
});
const iconButton = (doc, id, text, icon, click, disabled) => ({
  tag: "button",
  attrs: { id, type: "button", class: "grex-button desk-button-icon", disabled },
  on: { click },
  children: [deskIcon(doc, icon), { tag: "span", text }],
});
const input = (name, label, value, type = "text", placeholder = "") => ({
  type: "Input",
  attrs: { id: name },
  props: { name, label, value, type, ...(placeholder ? { placeholder } : {}) },
});
const select = (name, label, value, options) => ({
  type: "Select",
  props: { name, label, value, options },
});
const controls = (label, children) => ({
  type: "Section",
  tag: "section",
  className: "desk-studio-controls",
  props: { label },
  children,
});
const connectionRow = (children, hasPort = false) => ({
  type: "Section",
  className: `desk-conn-field-row${hasPort ? " desk-conn-field-row-port" : ""}`,
  children,
});
const matchesText = (value, filter) => (value === null ? "null" : String(value ?? "")).toLowerCase().includes(filter);

export function createDBStudioPanelNode(store, actions, doc = globalThis.document, win = globalThis.window, options = {}) {
  let nextQuery = 0;
  let nextRender = 0;
  const scope = signal({
    target: { engine: "sqlite", sqlite_path: "data/app.db" },
    profileId: "workspace-sqlite",
    catalog: signal(null),
  });
  const workspace = signal(makeTab("workspace", scope.peek()));
  const openTabs = signal([]);
  const sqlTabs = () => openTabs.peek().filter((tab) => !tab.selectedTable);
  const tableTabs = () => openTabs.peek().filter((tab) => tab.selectedTable);
  const activeSQL = signal(null);
  const comparisonSources = new Map();
  const activeDocument = signal(null);
  const view = signal("data");
  const mountedTabs = new Map();
  const tableIcons = createTableIconStore(win, actions.gallery);
  const iconForTable = ({ target, profileId }, table) => tableIcons.forTable(target.connection_id || profileId,
    table.schema || target.schema_name || "main", table.name);
  const iconForTab = (tab) => iconForTable({ target: tab.target, profileId: tab.scope.profileId }, tab.selectedTable);
  const tableBadge = () => deskIcon(doc, "tableGrid", "desk-db-table-icon", "16");
  const sourceTab = signal("");
  const objectFilter = signal("");
  const tablePickerMode = signal(null);
  const tablePickerTrigger = signal(null);
  const duplicateRequest = signal(null);
  const duplicateOpen = signal(false);
  const tableContext = signal(null);
  const exportMenuTrigger = signal(null);
  const connDialogOpen = store.dbDrawerOpen;
  const connectionTab = signal("general");
  const connectionBusy = signal(false);
  const connectionSwitcherOpen = signal(false);
  const deleteConnectionTarget = signal(null);
  const deleteConnectionChecked = signal(false);
  const editReady = signal(false);
  const modeLabel = () => editReady.get() ? "Edit-ready" : "Read-only";
  const canSetEditMode = () => Boolean(store.dbConnectionStatus.get()) &&
    scope.get()?.target.engine !== "sqlite-bridge" && !connectionBusy.get() &&
    ![workspace.get(), ...openTabs.get()].some((tab) => tab.busy.get());
  const setEditMode = (enabled) => {
    if (!canSetEditMode()) return;
    batch(() => {
      editReady.set(enabled);
      if (enabled) return;
      for (const tab of [workspace.peek(), ...openTabs.peek()]) {
        tab.revertDraft?.();
        tab.cell.set(null);
        tab.revertedDraft.set(null);
        tab.plan.set(null);
        tab.postgresAdmissionPassword.set("");
      }
    });
  };
  const requireEditReady = () => {
    if (!editReady.peek()) throw new Error("Enable Edit-ready mode in Database Connections before reviewing a write.");
  };
  const connectionMessage = signal("");
  const localConnections = signal(readCachedConnections());
  const tunnelsByProfile = new Map();
  const defaultForm = {
    id: "", name: "", engine: "sqlite", path: "data/app.db", host: "127.0.0.1",
    port: "", user: "", password: "", database: "", schema: "public", bearer: "",
    tunnel: "", sshHost: "", sshPort: "22", sshUser: "", knownHosts: "", pin: "",
    privateKey: "", remotePort: "", uploadDirectory: "",
  };
  const form = Object.fromEntries(Object.entries(defaultForm).map(([key, value]) => [key, signal(value)]));
  const profileFields = Object.keys(profileKeys);
  const formBaseline = signal(defaultForm);
  const formValues = computed(() => Object.fromEntries(profileFields.map((key) => [key, form[key].get()])));
  const changedFields = computed(() => {
    const baseline = formBaseline.get();
    const values = formValues.get();
    return profileFields.filter((key) => values[key] !== baseline[key]);
  });
  const openConnectionPicker = signal(null);

  const queryView = (viewName) => viewName === "sql" || viewName === "sql-export";
  const currentTab = () => (queryView(view.get()) && activeSQL.get()) || activeDocument.get() || workspace.get();
  const canRefreshRows = () => {
    const tab = activeDocument.get();
    return Boolean(tab && !tab.busy.get());
  };
  const refreshRows = async () => {
    const tab = activeDocument.peek();
    if (!tab || !canRefreshRows()) return;
    tab.refreshing.set(true);
    try {
      await loadTable(tab, false, true);
    } finally {
      tab.refreshing.set(false);
    }
  };
  const columnsTab = () => activeDocument.get() || workspace.get();
  const currentCatalog = () => scope.get()?.catalog.get();
  const documentRows = (tab) => tab.result.get()?.rows || [];
  const documentTable = (tab) => tab.selectedTable &&
    findTable(tab.scope.catalog.get(), tab.target, tab.selectedTable.name);
  const documentColumns = (tab) => {
    const schema = documentTable(tab)?.columns || tab.selectedTable?.columns || [];
    const fetched = tab.result.get()?.columns;
    if (!fetched) return schema;
    const byName = new Map(schema.map((column) => [column.name, column]));
    return fetched.map((column) => byName.get(column.name) || column);
  };
  const databaseName = () => {
    const target = scope.get()?.target;
    return target?.db_name || target?.sqlite_path?.split(/[\\/]/).at(-1) || "Database";
  };
  const showView = (next) => {
    batch(() => {
      if (next === "sql") {
        const tab = currentTab();
        if (tab.selectedTable && !tab.sqlAction.peek()) setSQLAction(tab, "SELECT");
      }
      const nextView = next === "export" && queryView(view.peek()) ? "sql-export" : next;
      if (!queryView(nextView)) activeSQL.set(null);
      view.set(nextView);
    });
  };
  const saveChanges = () => {
    const tab = currentTab();
    if (editReady.peek()) return tab.saveDraft?.() || openWriteInspector(tab);
  };
  const canSave = () => {
    const tab = currentTab();
    return editReady.get() && !tab.busy.get() && Boolean(targetFor(tab)) && (view.get() !== "data" || Boolean(activeDocument.get()));
  };
  const hasDraft = (tab) => {
    const cell = tab.cell.get();
    return tab.newRow.get() || tab.inlineCell.get() ||
      (cell?.editable && (tab.replacement.get() !== (cell.before ?? "") || tab.format.get() !== cell.kind));
  };
  const canRevert = () => !currentTab().busy.get() && Boolean(hasDraft(currentTab()));
  const revert = () => {
    const tab = currentTab();
    tab.revertedDraft.set({
      cell: tab.cell.peek(), row: tab.newRow.peek(), inline: tab.inlineCell.peek(),
      value: tab.replacement.peek(), format: tab.format.peek(), result: tab.result.peek(),
    });
    tab.revertDraft();
  };
  const canRedo = (tab) => {
    const draft = tab.revertedDraft.get();
    return Boolean(draft && (!draft.cell || draft.cell === tab.cell.get()) && draft.result === tab.result.get() &&
      !hasDraft(tab) && !tab.busy.get() && !tab.plan.get());
  };
  const redo = () => {
    const tab = currentTab();
    if (!canRedo(tab)) return false;
    const draft = tab.revertedDraft.peek();
    batch(() => {
      tab.revertedDraft.set(null);
      tab.newRow.set(draft.row);
      tab.inlineCell.set(draft.inline);
      tab.replacement.set(draft.value);
      tab.format.set(draft.format);
    });
    return true;
  };
  let stopColumnsAnimation;
  const toggleColumns = (animate) => {
    const tab = columnsTab();
    const open = !tab.columnsOpen.peek();
    const pane = contentSlot.querySelector("#desk-db-columns-pane");
    if (animate && pane && !win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      stopColumnsAnimation?.();
      pane.setAttribute("data-animating", "true");
      const onEnd = (event) => {
        if (event.target === pane && event.propertyName === "width") stopColumnsAnimation?.();
      };
      const timer = setTimeout(() => stopColumnsAnimation?.(), 220);
      pane.addEventListener("transitionend", onEnd);
      stopColumnsAnimation = () => {
        clearTimeout(timer);
        pane.removeEventListener("transitionend", onEnd);
        pane.removeAttribute("data-animating");
        stopColumnsAnimation = null;
      };
    } else {
      stopColumnsAnimation?.();
    }
    tab.columnsOpen.set(open);
    return open;
  };
  const onColumnOutsideClick = (event) => {
    if (!event.target?.closest?.(".desk-db-column-option button")) {
      activeDocument.peek()?.highlightedColumn.set(null);
    }
  };
  doc.addEventListener("click", onColumnOutsideClick, true);
  const scrollBehavior = () => win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "instant" : "smooth";

  const mergedConnections = () => {
    const remote = store.dbConnections && typeof store.dbConnections.get === "function"
      ? store.dbConnections.get()
      : [];
    const cached = localConnections.get();
    const byId = new Map();
    for (const c of cached) {
      const clean = sanitizeConnectionForCache(c);
      if (clean) byId.set(clean.id, clean);
    }
    for (const c of remote) {
      const clean = sanitizeConnectionForCache(c);
      if (clean) byId.set(clean.id, clean);
    }
    return Array.from(byId.values());
  };

  const syncLocalCache = (list) => {
    const clean = list.map(sanitizeConnectionForCache).filter(Boolean);
    localConnections.set(clean);
    writeCachedConnections(clean);
    if (store.dbConnections && typeof store.dbConnections.set === "function") {
      store.dbConnections.set(clean);
    }
  };

  const repeat = (items, render, label) =>
    ForEach(
      {
        items,
        key: (item) => item.id,
        render,
        parent: { type: "Section", tag: "section", props: { label } },
      },
      { document: doc }
    );

  async function run(tab, action, quiet = false) {
    if (!tab.scope || tab.scope !== scope.peek() || tab.busy.peek()) return;
    batch(() => {
      tab.busy.set(true);
      if (!quiet) tab.message.set("");
    });
    try {
      await action();
    } catch (error) {
      if (!quiet) tab.message.set(error.name === "AbortError" ? "Query canceled." : error.message);
    } finally {
      tab.busy.set(false);
    }
  }

  const subTabButton = (viewId, domId, label, icon, description) => ({
    tag: "button",
    attrs: {
      id: domId,
      type: "button",
      "data-tooltip": description,
      "aria-label": description,
      "aria-controls": `db-subpanel-${viewId}`,
      role: "tab",
      "aria-selected": () => (view.get() === viewId ? "true" : "false"),
      class: "grex-button desk-db-subtab desk-button-icon",
    },
    on: { click: () => showView(view.peek() === viewId ? "data" : viewId) },
    children: [{ tag: "span", text: label }, deskIcon(doc, icon)],
  });

  const tableViewToggle = {
    tag: "button",
    attrs: {
      id: "db-toggle-structure-btn",
      type: "button",
      role: "tab",
      class: "grex-button desk-db-subtab desk-button-icon",
      disabled: () => !activeDocument.get(),
      "aria-selected": () => String(view.get() === "structure"),
      "aria-controls": "db-subpanel-structure",
      "aria-label": "Table structure",
      "data-tooltip": () => view.get() === "structure" ? "Return to the data grid" : "View table structure",
    },
    on: { click: () => showView(view.peek() === "structure" ? "data" : "structure") },
    children: [{ tag: "span", text: "Structure" }, deskIcon(doc, "structureBrick")],
  };

  const historyButton = (id, label, shortcut, click, disabled, iconName) => ({
    tag: "button",
    attrs: { id, type: "button", class: "grex-button", "aria-label": label, "data-tooltip": `${label} (${shortcut})`, disabled },
    on: { click },
    children: [deskIcon(doc, iconName)],
  });

  const exportResult = (tab) => (queryView(view.get()) || !tab.selectedTable ? tab.queryResult : tab.result).get();
  const closeExportMenu = (restoreFocus = false) => {
    const trigger = exportMenuTrigger.peek();
    exportMenuTrigger.set(null);
    if (restoreFocus && trigger) focusSectionControl(`#${trigger}`);
  };
  const openAdvancedExport = () => {
    closeExportMenu();
    showView("export");
    focusSectionControl(currentTab().selectedTable ? "#db-export-path input" : "#db-subpanel-export");
  };
  const exportItems = () => Array.from(doc.querySelectorAll('#desk-db-export-menu [role="menuitem"]'))
    .filter((item) => !item.hasAttribute("disabled"));
  function openExportMenu(last = false, triggerId = "db-subtab-export") {
    closeTablePicker();
    exportMenuTrigger.set(triggerId);
    const menu = doc.querySelector("#desk-db-export-menu");
    const trigger = doc.getElementById(triggerId);
    if (trigger.getBoundingClientRect && menu.parentNode.getBoundingClientRect) {
      const anchor = trigger.getBoundingClientRect();
      const bounds = menu.parentNode.getBoundingClientRect();
      const zoom = trigger.currentCSSZoom || 1;
      const left = Math.max(bounds.left, Math.min(anchor.left, bounds.right - menu.offsetWidth * zoom));
      menu.style.setProperty("left", `${(left - bounds.left) / zoom}px`);
      menu.style.setProperty("top", `${(anchor.bottom - bounds.top) / zoom + 4}px`);
      menu.style.setProperty("max-height", `${Math.max(0, (bounds.bottom - anchor.bottom) / zoom - 8)}px`);
    }
    (last ? exportItems().at(-1) : exportItems()[0])?.focus();
  }
  async function quickExport(format) {
    const tab = currentTab();
    const result = exportResult(tab);
    if (exportMenuTrigger.peek()) closeExportMenu(true);
    if (!result) return;
    const table = tab.selectedTable && !queryView(view.peek())
      ? { ...tab.selectedTable, schema: tab.target.engine === "mariadb" ? (tab.target.db_name || tab.selectedTable.schema) : tab.selectedTable.schema }
      : { name: tab.queryNumber ? `query_${tab.queryNumber}` : "query_results" };
    try {
      if (store.exportFolder?.peek()) {
        const saved = await actions.saveDesktopExport(rowExportName(format, table), serializeRows(format, result, table));
        tab.message.set(`Exported results to ${saved.path}.`);
      } else {
        downloadRows(doc, win, format, result, table);
      }
    } catch (error) {
      tab.message.set(`Export failed: ${error.message}`);
    }
  }
  async function googleExport(editor, label) {
    const tab = currentTab();
    const result = exportResult(tab);
    closeExportMenu(true);
    if (!result) return;
    const title = (queryView(view.peek()) ? "" : tab.selectedTable?.name) ||
      result.target?.db_name || tab.target?.db_name || "Query results";
    const url = `https://docs.google.com/${editor}/create?title=${encodeURIComponent(title)}`;
    try {
      await copyGoogleExport(win, editor, result, title);
      options.openGoogleExport ? options.openGoogleExport(url) : win.open(url, "_blank", "noopener,noreferrer");
      tab.message.set(`Copied “${title}”. Paste the results into ${label}.`);
    } catch (error) {
      tab.message.set(`Export failed: ${error.message}`);
    }
  }
  const exportMenu = {
    tag: "section",
    attrs: { id: "desk-db-export-menu", class: "desk-menu-popup desk-db-export-menu", role: "menu",
      "aria-labelledby": exportMenuTrigger, hidden: () => !exportMenuTrigger.get() },
    on: { keydown: (event) => {
      const { key } = event;
      if (key === "Escape" || key === "Tab") {
        closeExportMenu(true);
        if (key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
      event.preventDefault();
      const items = exportItems();
      const index = items.indexOf(doc.activeElement);
      if (key === "Home") items[0]?.focus();
      else if (key === "End") items.at(-1)?.focus();
      else items[(index + (key === "ArrowUp" ? -1 : 1) + items.length) % items.length]?.focus();
    } },
    children: [
      ...[["spreadsheets", "Google Sheets"], ["document", "Google Docs"]].map(([editor, label]) => ({
        tag: "button",
        attrs: { type: "button", role: "menuitem", tabindex: "-1", class: "desk-menu-command",
          disabled: () => !exportResult(currentTab()) },
        on: { click: () => googleExport(editor, label) },
        text: label,
      })),
      ...rowExportFormats.map((format) => ({
        tag: "button",
        attrs: { type: "button", role: "menuitem", tabindex: "-1", class: "desk-menu-command",
          disabled: () => !exportResult(currentTab()) },
        on: { click: () => quickExport(format) },
        text: format.label,
      })),
    ],
  };
  const columnsExpanded = () => String(columnsTab().columnsOpen.get());
  const rowCount = () => exportResult(currentTab())?.rows?.length ?? currentTab().submittedRows.get();
  const rowStatus = {
    tag: "span",
    attrs: { class: "grex-text statusbar-submitted-rows-dynamic-span",
      hidden: () => rowCount() == null, "aria-live": "polite" },
    text: () => {
      const count = rowCount();
      return count == null ? "" : `LOADED ${count} SUBMITTED ROWS`;
    },
  };
  const toolbar = {
    type: "Section",
    tag: "section",
    id: "desk-db-subtabs",
    attrs: { id: "desk-db-subtabs", "data-theme-picker-open": () => options.themePickerOpen?.() ? "true" : null },
    className: "desk-db-subtabs",
    children: [
      ...(options.detached ? [] : [{
        tag: "button",
        attrs: { id: "desk-rail-collapse-btn", type: "button", class: "grex-button collapse-pane", "data-tooltip": "Toggle Columns Sidebar",
          "aria-label": "Toggle Columns Sidebar", "aria-controls": "desk-db-columns-pane",
          "aria-expanded": columnsExpanded, "aria-pressed": columnsExpanded },
        on: { click: () => { showView("data"); toggleColumns(true); } },
      }]),
      rowStatus,
      {
        type: "Stack",
        tag: "nav",
        id: "desk-db-view-tabs",
        attrs: { id: "desk-db-view-tabs", role: "tablist", "aria-label": "Database Center Sub-Views" },
        className: "desk-db-view-tabs",
        children: [
          tableViewToggle,
          ...(options.detached ? [] : [
            subTabButton("sql", "db-subtab-sql", "SQL", "sql", "Open the SQL editor"),
            subTabButton("er", "db-subtab-er", "Diagram", "diagram", "View the database relationship diagram"),
          ]),
        ],
      },
      ...(options.detached ? [button("db-detached-edit-mode", modeLabel, () => setEditMode(!editReady.peek()),
        () => !canSetEditMode(), undefined, { "aria-pressed": () => String(editReady.get()),
          "data-tooltip": "Toggle editing database rows", "aria-label": "Toggle editing database rows" })] : []),
      {
        tag: "button",
        attrs: { id: "db-subtab-export", type: "button", class: "grex-button desk-db-subtab desk-button-icon",
          "data-tooltip": "Export the current table or query results", "aria-label": "Export table or query results",
          "aria-controls": "desk-db-export-menu", "aria-haspopup": "menu",
          "aria-expanded": () => String(exportMenuTrigger.get() === "db-subtab-export") },
        on: {
          click: () => exportMenuTrigger.peek() === "db-subtab-export" ? closeExportMenu(true) : openExportMenu(),
          keydown: (event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            openExportMenu(event.key === "ArrowUp");
          },
        },
        children: [
          { tag: "span", text: "Export" }, deskIcon(doc, "export"),
        ],
      },
      button("db-new-row-btn", "New Row", () => {
        if (!editReady.peek()) return;
        const tab = activeDocument.peek();
        view.set("data");
        tab.newRow.set({});
        queueMicrotask(() => {
          const row = doc.querySelector(".desk-grid-new-row");
          for (const field of row?.querySelectorAll("input") || []) field.value = "";
          row?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: scrollBehavior() });
          row?.querySelector("input:not([disabled]):not([hidden])")?.focus({ preventScroll: true });
        });
      }, () => {
        const tab = activeDocument.get();
        return !editReady.get() || !tab || !tab.result.get() || tab.busy.get() || Boolean(tab.newRow.get() || tab.inlineCell.get()) ||
          targetFor(tab)?.engine === "sqlite-bridge";
      }, undefined, { "data-tooltip": "Insert a row into the current table", "aria-label": "Insert a new row" }),
      historyButton("db-undo-btn", "Undo", "Ctrl+Z", revert, () => !canRevert(), "undo"),
      ...(options.detached ? [] : [{
        tag: "button",
        attrs: { id: "db-undock-table-btn", type: "button", class: "grex-button",
          "aria-label": "Undock view", "data-tooltip": "Undock this spreadsheet into a separate window",
          disabled: () => !activeDocument.get() || !options.canUndock?.() },
        on: { click: () => {
          const tab = activeDocument.peek();
          if (!tab) return;
          const target = targetFor(tab);
          options.undock?.({
            conn: target.connection_id || tab.scope.profileId,
            db: target.db_name || target.sqlite_path,
            table: tab.selectedTable.name,
            schema: target.schema_name,
            tunnel: target.tunnel_id,
          });
        } },
        children: [deskIcon(doc, "undock")],
      }]),
      historyButton("db-redo-btn", "Redo", "Ctrl+Y", redo, () => !canRedo(currentTab()), "redo"),
      {
        tag: "button",
        attrs: { id: "db-refresh-btn", type: "button", class: "grex-button", "aria-label": "Refresh table data",
          "data-tooltip": "Refresh table data", disabled: () => !canRefreshRows(),
          "aria-busy": () => String(Boolean(activeDocument.get()?.refreshing.get())) },
        on: { click: refreshRows },
        children: [deskIcon(doc, "refreshThin")],
      },
      ...(options.themePicker ? [options.themePicker] : []),
    ],
  };

  function focusSectionControl(selector) {
    doc.querySelector(selector)?.focus();
  }

  function toggleTablePicker(mode, trigger) {
    if (tablePickerTrigger.peek() === trigger) closeTablePicker();
    else openTablePicker(mode, trigger);
  }

  function openTablePicker(mode = "add", trigger = "#db-add-table-tab-btn") {
    closeExportMenu();
    batch(() => {
      tablePickerTrigger.set(trigger);
      tablePickerMode.set(mode);
    });
    const picker = doc.querySelector("#desk-db-table-picker");
    const anchor = doc.querySelector(trigger);
    if (anchor?.getBoundingClientRect && picker?.parentNode?.getBoundingClientRect) {
      const bounds = picker.parentNode.getBoundingClientRect();
      const zoom = anchor.currentCSSZoom || 1;
      const left = Math.max(bounds.left, Math.min(anchor.getBoundingClientRect().left, bounds.right - picker.offsetWidth * zoom - 4));
      picker.style.setProperty("margin-inline-start", `${(left - bounds.left) / zoom}px`);
    }
    focusSectionControl("#desk-db-object-filter");
  }

  function closeTablePicker(restoreFocus = false) {
    const trigger = tablePickerTrigger.peek();
    batch(() => {
      closeTableContextMenu();
      tablePickerTrigger.set(null);
      tablePickerMode.set(null);
    });
    if (restoreFocus && trigger) focusSectionControl(trigger);
  }

  const openConnections = () => {
    closeTablePicker();
    closeExportMenu();
    connDialogOpen.set(true);
  };
  const lockIconDisposers = [];
  function activeConnectionIcon(hidden, className) {
    const icon = deskIcon(doc, "padlockLocked", className, "14", "currentColor", "0 0 32 32");
    const paths = [...icon.querySelectorAll("path")];
    const closed = paths.map((path) => path.getAttribute("d"));
    const open = [...deskIcon(doc, "padlockUnlocked").querySelectorAll("path")].map((path) => path.getAttribute("d"));
    lockIconDisposers.push(effect(() => {
      const geometry = editReady.get() ? open : closed;
      paths.forEach((path, index) => path.setAttribute("d", geometry[index]));
    }));
    return {
      tag: "span",
      attrs: { role: "img", "aria-label": modeLabel, "data-tooltip": modeLabel, hidden },
      children: [icon],
    };
  }
  const connectionPillAttrs = { "aria-haspopup": "dialog", "aria-controls": "desk-db-conn-drawer" };
  const tablePickerAttrs = (trigger) => ({
    "aria-controls": "desk-db-table-picker",
    "aria-expanded": () => String(tablePickerTrigger.get() === trigger),
  });
  const connected = () => Boolean(store.dbConnectionStatus.get());
  const connectionLabel = () => connected() ? `Connected: ${store.dbConnectionStatus.get()}` : "Disconnected";
  const footerPower = deskControlIcon(doc, "power", "var(--grex-accent)");
  footerPower.removeAttribute("aria-hidden");
  const status = {
    type: "Stack",
    tag: "section",
    className: "desk-db-status",
    attrs: { "aria-label": "Database status", hidden: () => store.activeStudio.get() !== "database" || store.settingsActive.get() },
    children: [{
      tag: "button",
      attrs: { id: "desk-status-db", type: "button", class: "grex-button desk-status-item desk-status-pill",
        ...connectionPillAttrs, "data-connected": () => String(connected()) },
      on: { click: openConnections },
      children: [
        footerPower,
        { tag: "span", attrs: { role: "img", "aria-label": modeLabel, "data-tooltip": modeLabel, hidden: () => !connected() } },
        { tag: "span", attrs: { "aria-live": "polite", "data-tooltip": connectionLabel }, text: connectionLabel },
      ],
    }],
  };

  function openWriteInspector(tab) {
    if (view.peek() === "structure") view.set("data");
    tab.inspectorOpen.set(true);
    focusSectionControl(tab.cell.peek() ? "#db-cell-value input" : "#db-mutate-sql textarea");
  }

  function renderTab(tab) {
    const disabled = () => tab.busy.get() || !targetFor(tab);
    const inspectorOpen = tab.inspectorOpen;
    const currentCatalog = () => tab.scope?.catalog.get();
    const catalogForTarget = () => currentCatalog()?.tables || [];
    const fullPostgres = () => currentCatalog()?.fullPostgres === true;
    const fullMariaDB = () => currentCatalog()?.fullMariaDB === true;
    const sqlWriteTarget = () => fullPostgres() ? {
      ...targetFor(tab),
      maintenance_user: tab.postgresAdmissionUser.peek().trim(),
      maintenance_password: tab.postgresAdmissionPassword.peek(),
    } : targetFor(tab);
    const canReviewWrite = () => editReady.get() &&
      (targetFor(tab)?.engine === "sqlite" || fullMariaDB() ||
        (fullPostgres() && Boolean(tab.postgresAdmissionUser.get().trim())));
    const sqlWriteHelp = () => editReady.get() && fullPostgres()
      ? "Enter the PostgreSQL admission login in the snapshot guard to review SQL."
      : "Enable Edit-ready mode in Database Connections before reviewing a write.";

    const runReadOnlyQuery = () =>
      run(tab, async () => {
        const target = targetFor(tab);
        const revision = tab.scope.dataRevision;
        const controller = new AbortController();
        tab.query.set(controller);
        try {
          const res = await actions.dbQuery({
            target, sql: tab.sql.peek(), ...(tab.rowLimit.peek() === "unlimited" ? { unlimited_rows: true } : {}),
          }, controller.signal);
          if (controller.signal.aborted) {
            tab.message.set("Query canceled.");
            return;
          }
          if (revision !== tab.scope.dataRevision) return;
          setQueryResult(tab, res, target, null);
          tab.message.set(res.truncated ? `Showing the first ${res.row_count} rows.` : `Read-only query returned ${res.row_count} rows.`);
        } finally {
          tab.query.set(null);
        }
      });

    function executeSQL() {
      const sql = tab.sql.peek().trim();
      if (!/^(CREATE|INSERT|UPDATE|DELETE)\b/i.test(sql)) return runReadOnlyQuery();
      return run(tab, async () => {
        tab.write.set(sql);
        if (!canReviewWrite()) {
          openWriteInspector(tab);
          throw new Error(sqlWriteHelp());
        }
        await planWrite({ sql }, sqlWriteTarget());
      });
    }

    const selectAction = (command) => {
      if (tab.sqlAction.peek() !== command) setSQLAction(tab, command);
    };
    const templateButtons = () => tableCommands.map((command) => button(null, command, () => {
      selectAction(command);
      showView("sql");
      focusSectionControl("#db-ro-sql textarea");
    }, () => !targetFor(tab), "desk-sql-template"));
    const actionID = (command) => `db-sql-action-${command.toLowerCase().replace(" ", "-")}`;
    const activeAction = () => tab.sqlAction.get() || "SELECT";
    const sqlActions = {
      tag: "nav",
      attrs: { class: "desk-sql-actions", role: "tablist", "aria-label": "SQL statements" },
      children: tableCommands.map((command, index) => ({
        tag: "button",
        attrs: { id: actionID(command), type: "button", class: "grex-button desk-sql-template",
          role: "tab", "aria-controls": "db-sql-action-panel",
          "aria-selected": () => String(activeAction() === command),
          tabindex: () => activeAction() === command ? "0" : "-1" },
        on: {
          click: () => selectAction(command),
          keydown: (event) => {
            const length = tableCommands.length;
            const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? length - 1
              : step ? (index + step + length) % length : -1;
            if (nextIndex < 0) return;
            event.preventDefault();
            const next = tableCommands[nextIndex];
            selectAction(next);
            focusSectionControl(`#${actionID(next)}`);
          },
        },
        text: command,
      })),
    };

    async function planWrite(operation, target = targetFor(tab), draft = false) {
      requireEditReady();
      tab.plan.set(null);
      const request = { target, ...operation };
      const plan = await actions.dbMutatePlan(request);
      tab.plan.set({ type: "write", plan, request, draft });
      inspectorOpen.set(true);
      tab.message.set(plan.plain_summary || "Verified the recovery snapshot.");
    }

    async function reviewRestore(force = false) {
      requireEditReady();
      const applied = tab.applied.peek();
      if (!applied) return;
      tab.plan.set(null);
      const request = force ? { ...applied, force: true } : applied;
      try {
        const plan = await actions.dbRestorePlan(request);
        if (force) request.baseline_sha256 = plan.baseline_sha256;
        tab.plan.set({ type: "restore", plan, request });
        inspectorOpen.set(true);
        tab.message.set(plan.plain_summary);
      } catch (error) {
        tab.restoreConflict.set(error.status === 409);
        throw error;
      }
    }

    const approve = async () => {
      let changed = false;
      await run(tab, async () => {
        const pending = tab.plan.peek();
        if (!pending) return;
        requireEditReady();
        tab.plan.set(null);
        const request = { ...pending.request, approval_token: pending.plan.approval_token };
        if (pending.type === "restore") {
          let result;
          try {
            result = await actions.dbRestore(request);
          } catch (error) {
            tab.restoreConflict.set(error.status === 409);
            throw error;
          }
          tab.applied.set(null);
          tab.submittedRows.set(null);
          tab.restoreConflict.set(false);
          tab.message.set(`Restored the saved data and schema. SHA-256 ${result.restored_sha256}.`);
        } else {
          const applyWrite = { import: actions.dbImportApply, media: actions.dbMediaApply }[pending.type] || actions.dbMutateApply;
          const result = await applyWrite(request);
          tab.applied.set({ target: request.target, snapshot_id: result.snapshot_id });
          tab.submittedRows.set(result.affected_rows ?? null);
          tab.restoreConflict.set(false);
          tab.message.set(`Saved ${result.affected_rows} affected rows. A verified snapshot is available for rollback.`);
        }
        batch(() => {
          changed = true;
          tab.scope.dataRevision = (tab.scope.dataRevision || 0) + 1;
          for (const cached of [workspace.peek(), ...openTabs.peek()]) {
            if (cached.scope !== tab.scope) continue;
            cached.result.set(null);
            cached.queryResult.set(null);
            cached.cell.set(null);
            cached.inlineCell.set(null);
            if (cached === tab && pending.draft) cached.newRow.set(null);
            cached.plan.set(null);
            if (cached !== tab) cached.message.set("");
          }
        });
      });
      if (!changed || tab.scope !== scope.peek()) return;
      // Refresh the catalog for every open document, and reload the affected visible page.
      const activeTable = activeDocument.peek();
      await loadSchema(tab);
      if (activeTable) await loadTable(activeTable);
    };

    function chooseCell(result, row, name, dataType, editable, open = editable) {
      tab.selectGrid.set(false);
      const table = findTable(currentCatalog(), result.target, result.table);
      const key = Object.fromEntries((table ? primaryColumns(table) : []).map((name) => [name, row[name]]));
      const before = row[name];
      const previous = tab.cell.peek();
      if (previous?.row === row && previous.name === name) {
        if (open) inspectorOpen.set(!tab.inlineCell.peek());
        return;
      }
      if (tab.inlineCell.peek()) return;
      const kind = /DECIMAL|NUMERIC/i.test(dataType) ? "decimal" : /INT/i.test(dataType) ? "integer" : "text";
      tab.replacement.set(before ?? "");
      tab.format.set(kind);
      tab.cell.set({ result, row, key, name, before, kind, editable });
      if (open) inspectorOpen.set(true);
    }

    const activeTableSchema = () => findTable(currentCatalog(), targetFor(tab), tab.table.get().trim());
    const reviewCell = (cell) => {
      const kind = tab.format.peek();
      return planWrite({ edit: {
        table: cell.result.table, column: cell.name, key: cell.key, before: cell.before,
        value: kind === "null" ? null : tab.replacement.peek(),
        value_kind: kind === "null" ? "" : kind,
      } }, cell.result.target, true);
    };
    tab.saveDraft = () => {
      const row = tab.newRow.peek();
      const cell = tab.cell.peek();
      if (row) return run(tab, async () => {
        const table = activeTableSchema();
        if (!table) throw new Error("Refresh the table structure before saving the new row.");
        if (!canReviewWrite()) {
          openWriteInspector(tab);
          throw new Error(sqlWriteHelp());
        }
        await planWrite({ sql: insertRowSQL(targetFor(tab).engine, table, row) }, sqlWriteTarget(), true);
      });
      if (cell?.editable && (tab.replacement.peek() !== (cell.before ?? "") || tab.format.peek() !== cell.kind)) {
        return run(tab, () => reviewCell(cell));
      }
      return null;
    };
    tab.revertDraft = () => batch(() => {
      const cell = tab.cell.peek();
      tab.inlineCell.set(null);
      tab.newRow.set(null);
      if (cell) {
        tab.replacement.set(cell.before ?? "");
        tab.format.set(cell.kind);
      }
      if (tab.plan.peek()?.draft) tab.plan.set(null);
    });
    const columnHidden = (name) => () => tab.hiddenColumns.get().has(name);
    const columnHighlight = (name) => () => tab.highlightedColumn.get() === name ? "" : null;
    const transferPath = (field, folder, fallback = "") => {
      const value = field.peek().trim() || fallback;
      const directory = folder?.peek();
      return directory && value && !/[/\\:]/.test(value) ? `${directory}/${value}` : value;
    };
    const exportName = () => rowExportName({ extension: "csv" }, { name: tab.table.peek().trim() || "table" });

    function renderResults(entry) {
      const result = entry.peek();
      const local = result.target.engine === "sqlite";
      const table =
        result.target.engine !== "sqlite-bridge" && sameTarget(result.target, targetFor(tab))
          ? findTable(currentCatalog(), result.target, result.table)
          : null;
      const columns = new Map((table?.columns || []).map((col) => [col.name, col]));
      const primary = (table?.columns || []).filter((entry) => entry.primary_key);
      // Keep large pages scrollable without laying out rows outside the grid viewport.
      const windowed = () => entry.get().rows.length > 25 && entry.get().rows.length * result.columns.length > 600;
      const visibleRange = signal({ first: 0, last: 25 });
      const rowHeight = 36;
      const rowPadding = 2;
      const cellText = (value) => value === null ? "NULL" : value === "" ? "(empty string)" : value ?? "";
      const measure = doc.createElement("canvas").getContext?.("2d");
      if (measure) measure.font = '12px Consolas, "Cascadia Code", "Courier New", monospace';
      const valueWidths = () => {
        const widths = new Map();
        for (const row of entry.get().rows) {
          for (const { name } of result.columns) {
            const value = cellText(row[name]);
            if (value.length < 10) continue;
            const width = measure?.measureText(value).width ?? value.length * 8;
            if (width > (widths.get(name) || 0)) widths.set(name, width);
          }
        }
        return widths;
      };
      const widths = signal(new Map());
      const stopMeasuring = effect(() => widths.set(valueWidths()));

      const activeSort = () => {
        const sort = tab.columnSort.get();
        if (sort && result.columns.some(({ name }) => name === sort.name)) return sort;
        return result.columns.length ? { name: result.columns[0].name, direction: "desc" } : null;
      };
      const displayedRows = computed(() => {
        const current = entry.get();
        const rowOffset = (Number(current.page) - 1) * Number(current.limit);
        const filters = tab.columnFilters.get() || {};
        const activeFilters = Object.entries(filters)
          .map(([name, value]) => [name, value.trim().toLowerCase()])
          .filter(([, value]) => value);
        const rows = current.rows.map((row, idx) => ({ __rowKey: `${current.version}-${idx}`, __rowNum: rowOffset + idx + 1, row }))
          .filter(({ row }) => activeFilters.every(([name, filter]) => matchesText(row[name], filter)));
        const sort = activeSort();
        const column = sort && result.columns.find(({ name }) => name === sort.name);
        return column ? sortRows(rows, sort, columns.get(column.name)?.type || column.type || "") : rows;
      });
      const copyRows = () => {
        const names = result.columns.map(({ name }) => name).filter((name) => !tab.hiddenColumns.peek().has(name));
        return displayedRows.get().map(({ row }) => names.map((name) => {
          const value = String(row[name] ?? "");
          return /[\t\r\n"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
        }).join("\t")).join("\r\n");
      };
      if (result.table) tab.copyRows = copyRows;

      const tbodyHandle = ForEach(
        {
          items: () => {
            const rows = displayedRows.get();
            const { first, last } = windowed() ? visibleRange.get() : { first: 0, last: rows.length };
            const start = Math.min(first, Math.max(0, rows.length - (last - first)));
            const end = Math.min(rows.length, start + last - first);
            return [
              ...(start ? [{ __rowKey: "above", spacer: start }] : []),
              ...rows.slice(start, end).map((row, index) => ({ ...row, position: start + index + 3 })),
              ...(end < rows.length ? [{ __rowKey: "below", spacer: rows.length - end }] : []),
            ];
          },
          key: (item) => item.__rowKey,
          parent: { tag: "tbody" },
          render: (rowEntrySig) => {
            if (rowEntrySig.peek().spacer) {
              return {
                tag: "tr",
                attrs: { "aria-hidden": "true", class: "desk-grid-spacer" },
                tokens: { "--grex-grid-spacer-size": () => `${rowEntrySig.get().spacer * rowHeight}px` },
                children: [{
                  tag: "td",
                  attrs: { colspan: () => result.columns.filter(({ name }) => !tab.hiddenColumns.get().has(name)).length + 1 },
                }],
              };
            }
            const { __rowNum, row } = rowEntrySig.peek();
            return {
              tag: "tr",
              attrs: {
                "aria-rowindex": () => windowed() ? rowEntrySig.get().position : null,
              },
              children: [
                { tag: "th", attrs: { scope: "row", class: "dynamic-cell-text-row-submissions desk-grid-gutter" }, text: String(__rowNum) },
                ...result.columns.map(({ name }) => {
                  const col = columns.get(name);
                  const text = cellText(row[name]);
                  const editable =
                    col &&
                    !col.generated &&
                    !col.primary_key &&
                    (local ? /INT|TEXT|CHAR|CLOB/i : /INT|TEXT|CHAR|DECIMAL|NUMERIC/i).test(col.type) &&
                    (local ? primary.length > 0 : primary.length === 1) &&
                    primary.every((entry) => typeof row[entry.name] === "string");
                  const editing = () => tab.inlineCell.get()?.row === row && tab.inlineCell.get()?.name === name;
                  const canEdit = () => Boolean(editable && editReady.get());
                  const click = () => chooseCell(result, row, name, col?.type || "", canEdit(), true);
                  const startEdit = () => {
                    if (!canEdit() || tab.busy.peek() || tab.newRow.peek()) return;
                    chooseCell(result, row, name, col.type, true, false);
                    const cell = tab.cell.peek();
                    if (cell?.row !== row || cell.name !== name) return;
                    tab.inlineCell.set(cell);
                    inspectorOpen.set(false);
                    const field = doc.querySelector(".desk-grid-inline-input:not([hidden])");
                    if (field) {
                      field.value = tab.replacement.peek();
                      field.focus({ preventScroll: true });
                    }
                  };
                  return {
                    tag: "td",
                    attrs: {
                      class: () => canEdit() ? "desk-grid-cell-editable" : "",
                      hidden: columnHidden(name),
                      "data-column-highlight": columnHighlight(name),
                      "data-active-cell": () => tab.cell.get()?.row === row && tab.cell.get()?.name === name ? "" : null,
                    },
                    on: { click: (event) => {
                      if (event.target === event.currentTarget) click();
                    } },
                    children: [
                      {
                        tag: "button",
                        attrs: {
                          type: "button",
                          class: () => canEdit() ? "grex-button desk-grid-cell-btn" : "grex-button desk-grid-value-btn",
                          "aria-label": () => `${canEdit() ? "Edit" : "Select"} ${name}, row ${__rowNum}: ${text}`,
                          hidden: editing,
                        },
                        text,
                        on: { click, dblclick: startEdit, keydown: (event) => {
                          if (event.key === "F2" && canEdit()) {
                            event.preventDefault();
                            startEdit();
                          }
                        } },
                      },
                      ...(editable ? [{
                        tag: "input",
                        attrs: {
                          class: "desk-grid-inline-input", type: "text", hidden: () => !editing(),
                          "aria-label": `Edit ${name}, row ${__rowNum}`,
                          value: () => editing() ? tab.replacement.get() : "",
                          disabled: () => tab.busy.get() || Boolean(tab.plan.get()),
                        },
                        on: {
                          input: (event) => tab.replacement.set(event.target.value),
                          keydown: (event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              tab.saveDraft();
                            }
                          },
                        },
                      }] : []),
                    ],
                  };
                }),
              ],
            };
          },
        },
        { document: doc }
      );

      const isSortColumn = (name) => activeSort()?.name === name;
      const sortDirection = (name) => isSortColumn(name) ? activeSort().direction : "desc";
      const nextSort = (name) => {
        const selected = tab.columnSort.get();
        return selected?.name === name && selected.direction === "desc" ? "asc" : "desc";
      };
      const sortColumn = (name) => {
        tab.columnSort.set({ name, direction: nextSort(name) });
        viewport.scrollTop = 0;
        updateRange();
      };
      const grid = renderNode({
        tag: "section",
        attrs: {
          class: "desk-db-grid desk-db-grid-wrap",
          tabindex: "0", "aria-label": "Scrollable data grid",
          "data-select-all": () => result.table && tab.selectGrid.get() ? "" : null,
        },
        children: [
          {
            tag: "table",
            attrs: {
              class: "desk-grid-table",
              "aria-rowcount": () => windowed() ? displayedRows.get().length + 2 : null,
            },
            children: [
              { tag: "caption", attrs: { class: "desk-sr-only" }, text: `${result.table || "Query"} results on ${labelTarget(result.target)}` },
              {
                tag: "colgroup",
                children: [
                  { tag: "col", attrs: { class: "desk-grid-gutter-col" } },
                  ...result.columns.map(({ name }) => ({
                    tag: "col", attrs: { hidden: columnHidden(name) },
                    tokens: { "--grex-grid-column-width": () => `${Math.max(110, (widths.get().get(name) || 0) + 17)}px` },
                  })),
                ],
              },
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    attrs: { class: "desk-grid-header-row" },
                    children: [
                      { tag: "th", attrs: { scope: "col", class: "desk-grid-gutter" }, text: "Submissions" },
                      ...result.columns.map((col) => {
                        const meta = columns.get(col.name);
                        const colType = col.type || meta?.type || "";
                        return {
                          tag: "th",
                          attrs: { scope: "col", "data-tooltip": [col.name, colType].filter(Boolean).join(" · "), hidden: columnHidden(col.name),
                            "data-column-highlight": columnHighlight(col.name),
                            "aria-sort": () => isSortColumn(col.name) ? sortOrders[sortDirection(col.name)] : null },
                          on: { click: () => sortColumn(col.name) },
                          children: [
                            { tag: "span", attrs: { class: "desk-col-name" }, text: col.name },
                            ...(colType ? [{ tag: "span", attrs: { class: "desk-col-type" }, text: colType }] : []),
                          ],
                        };
                      }),
                    ],
                  },
                  {
                    tag: "tr",
                    attrs: { class: "desk-grid-filter-row" },
                    children: [
                      { tag: "th", attrs: { class: "desk-grid-gutter" },
                        text: () => String((result.table ? tab.result.get()?.rows.length : result.rows.length) ?? 0) },
                      ...result.columns.map((col) => ({
                        tag: "th",
                        attrs: { class: "desk-col-filter-cell", hidden: columnHidden(col.name), "data-column-highlight": columnHighlight(col.name) },
                        children: [{
                          tag: "span",
                          attrs: { class: "grex-stack desk-col-filter-wrap" },
                          children: [
                            {
                              tag: "input",
                              attrs: {
                                type: "search",
                                class: "desk-col-filter",
                                "aria-label": `Filter column ${col.name}`,
                                placeholder: " ",
                                value: String((tab.columnFilters.peek() || {})[col.name] || ""),
                              },
                              on: {
                                input: (ev) => {
                                  const val = ev && ev.target ? String(ev.target.value || "") : "";
                                  const next = { ...(tab.columnFilters.peek() || {}), [col.name]: val };
                                  tab.columnFilters.set(next);
                                },
                              },
                            },
                            {
                              tag: "button",
                              attrs: {
                                type: "button",
                                class: "desk-col-sort-btn",
                                "data-sort": () => sortDirection(col.name),
                                "data-sort-active": () => isSortColumn(col.name) ? "" : null,
                                "data-tooltip": () => `Sort ${sortOrders[nextSort(col.name)]}`,
                                "aria-label": () => `${col.name}: sort ${sortOrders[nextSort(col.name)]}`,
                              },
                              on: {
                                // Leave the caret in the search field when sorting with the pointer.
                                mousedown: (event) => {
                                  if (event.button === 0 && doc.activeElement?.matches(".desk-col-filter")) {
                                    event.preventDefault();
                                  }
                                },
                                click: () => sortColumn(col.name),
                              },
                              children: [deskSortIcon(doc)],
                            },
                          ],
                        }],
                      })),
                    ],
                  },
                ],
              },
              tbodyHandle.element,
              ...(tab.selectedTable && result.table ? [{
                tag: "tbody",
                attrs: { hidden: () => !tab.newRow.get() },
                children: [{
                  tag: "tr",
                  attrs: { class: "desk-grid-new-row" },
                  children: [
                    { tag: "th", attrs: { scope: "row", class: "desk-grid-gutter" }, text: "New" },
                    ...result.columns.map(({ name }) => ({
                      tag: "td",
                      attrs: { hidden: columnHidden(name), "data-column-highlight": columnHighlight(name) },
                      children: [{
                        tag: "input",
                        attrs: {
                          type: "text", class: "desk-grid-inline-input",
                          "aria-label": `New row ${name}`,
                          placeholder: columns.get(name)?.generated ? "Computed" : "Default",
                          disabled: () => !tab.newRow.get() || Boolean(columns.get(name)?.generated || tab.busy.get() || tab.plan.get()),
                          hidden: columnHidden(name),
                          value: () => tab.newRow.get()?.[name] ?? "",
                        },
                        on: { input: (event) => {
                          const next = { ...tab.newRow.peek() };
                          next[name] = event.target.value;
                          tab.newRow.set(next);
                        } },
                      }],
                    })),
                  ],
                }],
              }] : []),
            ],
          },
        ],
      }, { document: doc });
      const viewport = grid.element;
      const revealColumn = (name) => {
        const index = result.columns.findIndex((col) => col.name === name);
        if (index < 0 || tab.hiddenColumns.peek().has(name) || !viewport.clientWidth) return;
        const header = viewport.querySelector(".desk-grid-header-row");
        const cell = header.children[index + 1].getBoundingClientRect();
        const bounds = viewport.getBoundingClientRect();
        const zoom = viewport.currentCSSZoom || 1;
        const left = bounds.left + header.children[0].offsetWidth * zoom;
        if (cell.left < left || cell.right > bounds.left + viewport.clientWidth * zoom) {
          viewport.scrollBy({ left: (cell.left - left) / zoom, behavior: scrollBehavior() });
        }
      };
      if (result.table) tab.revealColumn = revealColumn;
      let scrollTop = 0;
      let scrollLeft = 0;
      const updateRange = () => {
        if (!viewport.clientHeight) return;
        scrollTop = viewport.scrollTop;
        scrollLeft = viewport.scrollLeft;
        if (!windowed()) return;
        const first = Math.max(0, Math.floor(scrollTop / rowHeight) - rowPadding);
        const last = Math.ceil((scrollTop + viewport.clientHeight - 2 * rowHeight) / rowHeight) + rowPadding;
        const previous = visibleRange.peek();
        if (first !== previous.first || last !== previous.last) visibleRange.set({ first, last });
      };
      const restoreScroll = () => {
        if (!scrollTop && !scrollLeft) return;
        viewport.scrollTop = scrollTop;
        viewport.scrollLeft = scrollLeft;
      };
      tab.restoreGridScroll = restoreScroll;
      const observer = typeof win?.ResizeObserver === "function" ? new win.ResizeObserver(updateRange) : null;
      const stopUpdatingRange = effect(() => {
        if (windowed()) queueMicrotask(updateRange);
      });
      viewport.addEventListener("scroll", updateRange);
      observer?.observe(viewport);
      return {
        element: viewport,
        dispose() {
          if (tab.restoreGridScroll === restoreScroll) tab.restoreGridScroll = null;
          if (tab.revealColumn === revealColumn) tab.revealColumn = null;
          if (tab.copyRows === copyRows) tab.copyRows = null;
          viewport.removeEventListener("scroll", updateRange);
          observer?.disconnect();
          stopUpdatingRange();
          stopMeasuring();
          grid.dispose();
          tbodyHandle.dispose();
          displayedRows.dispose();
        },
      };
    }

    const completion = () => {
      const query = tab.sql.get();
      const prefix = /[a-z_][a-z0-9_]*$/i.exec(query)?.[0] || "";
      if (!prefix) return [];
      const schema = catalogForTarget() || [];
      const names = schema.flatMap((table) => [table.name, ...(table.columns || []).map((col) => col.name)]);
      return [...new Set([...(keywords[targetFor(tab)?.engine] || []), ...names])]
        .filter((word) => word.toUpperCase().startsWith(prefix.toUpperCase()) && word !== prefix)
        .slice(0, 8)
        .map((word) => ({ id: word }));
    };

    const columnOptions = () => repeat(
      () => documentColumns(tab).map((col) => ({ ...col, id: col.name })),
      (entry) => {
        const { name } = entry.peek();
        return {
          tag: "section",
          attrs: { class: "desk-db-column-option", "data-column-highlight": columnHighlight(name) },
          children: [
            {
              tag: "input",
              attrs: { type: "checkbox", checked: () => !tab.hiddenColumns.get().has(name), "aria-label": `Show column ${name}` },
              on: { change: (event) => {
                const hidden = new Set(tab.hiddenColumns.peek());
                if (event.target.checked) hidden.delete(name);
                else hidden.add(name);
                tab.hiddenColumns.set(hidden);
                if (event.target.checked && tab.highlightedColumn.peek() === name) tab.revealColumn?.(name);
              } },
            },
            {
              tag: "button",
              attrs: { type: "button", class: "grex-button", "aria-label": name,
                "aria-pressed": () => String(tab.highlightedColumn.get() === name) },
              on: { click: () => {
                tab.highlightedColumn.set(name);
                tab.revealColumn?.(name);
              } },
              children: [
                { tag: "span", text: name },
                { tag: "small", attrs: { class: "desk-col-type" }, text: () => entry.get().type || "" },
              ],
            },
          ],
        };
      }
    );

    const [tableHeading, ...iconControls] = tab.selectedTable ? tableIconHeading(tab) : [{ tag: "h5", text: "NONE" }];
    const columnsPane = {
      type: "Section",
      tag: "aside",
      attrs: {
        id: "desk-db-columns-pane",
        "aria-label": "Columns",
        hidden: () => !tab.columnsOpen.get(),
        inert: () => !tab.columnsOpen.get(),
      },
      children: [
        tableHeading,
        {
          type: "Section",
          className: "desk-db-column-lists",
          children: [{
            type: "Section",
            className: "desk-db-column-list",
            attrs: { "aria-label": "Column visibility" },
            children: tab.selectedTable ? [columnOptions()] : [],
          }],
        },
        ...iconControls,
      ],
    };

    const lazyChildren = (when, children, label) => {
      if (!tab.selectedTable) return children();
      let visited = false;
      return [repeat(() => {
        visited ||= when();
        return visited ? [tab] : [];
      }, () => ({ type: "Section", tag: "section", className: "desk-lazy-content", children: children() }), label)];
    };

    const centerWorkspace = {
      type: "Section",
      tag: "section",
      id: "desk-db-center",
      attrs: { id: "desk-db-center" },
      className: "desk-db-center",
      props: { label: "Data Grid, Structure, SQL Query, ER Diagram and Export Workspace" },
      children: [
        { type: "Heading", className: "desk-sr-only", props: { level: 4, text: "SQL Editor & Data Grid" } },
        // Sub-View 1: Data (Default Full-Screen Spreadsheet Grid)
        {
          type: "Section",
          tag: "section",
          id: "db-subpanel-data",
          attrs: {
            id: "db-subpanel-data",
            role: "tabpanel",
            "aria-label": "Data grid",
            hidden: () => tab.panelView.get() !== "data",
            "aria-hidden": () => (tab.panelView.get() !== "data" ? "true" : "false"),
          },
          className: "desk-db-subpanel desk-db-subpanel-data",
          children: [{
            type: "Section",
            tag: "section",
            className: "desk-db-data-body",
            children: [
              columnsPane,
              tab.selectedTable
                ? repeat(
                  () => {
                    const result = tab.result.get();
                    const columns = documentColumns(tab);
                    return [{
                      target: targetFor(tab), table: tab.selectedTable.name,
                      page: "1", limit: "100", ...result, columns, rows: documentRows(tab),
                      id: JSON.stringify([currentCatalog()?.id, columns.map(({ name, type }) => [name, type])]),
                    }];
                  },
                  renderResults,
                  "Spreadsheet data grid"
                ) : {
                  type: "Section",
                  className: "desk-db-empty-grid",
                  children: [
                    paragraph(() => catalogForTarget().length
                      ? "Choose a table from the Tables dropdown."
                      : "Open Connections to select a database."),
                  ],
                },
            ],
          }],
        },
        // Sub-View 2: Structure
        {
          type: "Section",
          tag: "section",
          id: "db-subpanel-structure",
          attrs: {
            id: "db-subpanel-structure",
            role: "tabpanel",
            "aria-label": "Table structure",
            hidden: () => tab.panelView.get() !== "structure",
            "aria-hidden": () => (tab.panelView.get() !== "structure" ? "true" : "false"),
          },
          className: "desk-db-subpanel desk-db-structure",
          children: [
            ...(tab.selectedTable ? [controls("Table SQL templates", templateButtons())] : []),
            repeat(
              () => {
                const tbl = tab.selectedTable && (findTable(currentCatalog(), tab.target, tab.selectedTable.name) || tab.selectedTable);
                return tbl ? [{ ...tbl, id: `struct-${tbl.schema}-${tbl.name}-${currentCatalog()?.id || 0}` }] : [];
              },
              (entry) => {
                const tbl = entry.peek();
                const primary = { name: tbl.primary_key?.name, columns: primaryColumns(tbl) };
                const { incoming, outgoing } = dependenciesFor(tbl, catalogForTarget());
                const unique = tbl.unique_constraints || [];
                const indexes = tbl.indexes || [];
                const columns = tbl.columns || [];
                const structureSection = (heading, headers, rows) => ({
                  tag: "section",
                  attrs: { class: "desk-db-structure-section", "aria-label": heading },
                  children: [
                    { tag: "h4", text: heading },
                    rows.length ? {
                      tag: "table",
                      attrs: { class: "desk-grid-table desk-db-structure-table" },
                      children: [
                        { tag: "thead", children: [{
                          tag: "tr",
                          children: headers.map((text) => ({ tag: "th", attrs: { scope: "col" }, text })),
                        }] },
                        { tag: "tbody", children: rows.map((row) => ({
                          tag: "tr",
                          children: row.map((text, index) => index === 0
                            ? { tag: "th", attrs: { scope: "row" }, text }
                            : { tag: "td", text }),
                        })) },
                      ],
                    } : { tag: "p", attrs: { class: "desk-muted" }, text: "None" },
                  ],
                });
                const keyRows = (keys) => keys.map(({ name, columns }) => [name || "—", columns.join(", ")]);
                const references = (entries, direction) => entries.map(({ source, target, key }) => [
                  direction, key.constraint || "—", `${tableName(source)}.${key.column}`,
                  key.ref_column ? `${tableName(target)}.${key.ref_column}` : tableName(target),
                ]);
                return {
                  tag: "section",
                  attrs: { class: "desk-db-structure-content" },
                  children: [
                    structureSection(`Columns (${columns.length})`,
                      ["Name", "Nullability", "Data Type", "Default Value", "Computed Expression"],
                      columns.map((col) => [
                        col.name, col.nullable ? "NULL" : "NOT NULL", col.type || "",
                        col.default_val ?? "—", computedExpression(tbl, col) || "—",
                      ])),
                    structureSection("Primary Key", ["Name", "Columns"], keyRows(primary.columns.length ? [primary] : [])),
                    structureSection(`Indexes (${indexes.length})`, ["Name"], indexes.map((name) => [name])),
                    structureSection(`Unique Constraints (${unique.length})`, ["Name", "Columns"], keyRows(unique)),
                    structureSection(`Dependencies (${incoming.length + outgoing.length})`,
                      ["Direction", "Foreign Key", "Source", "References"],
                      [...references(outgoing, "Outgoing"), ...references(incoming, "Incoming")]),
                  ],
                };
              },
              "Table structure"
            ),
          ],
        },
        // Sub-View 3: SQL Query
        {
          type: "Section",
          tag: "section",
          attrs: {
            id: "db-subpanel-sql",
            role: "tabpanel",
            "aria-labelledby": "db-subtab-sql",
            hidden: () => tab.panelView.get() !== "sql",
            "aria-hidden": () => String(tab.panelView.get() !== "sql"),
          },
          className: "desk-db-subpanel desk-db-sql",
          children: [
            {
              type: "Section",
              tag: "section",
              attrs: { class: "desk-sql-toolbar", "aria-label": "SQL execution controls" },
              children: [
                button("db-query-btn", "▶ Execute", executeSQL,
                  () => disabled() || !tab.sql.get().trim() || targetFor(tab)?.engine === "sqlite-bridge",
                  "desk-btn-primary"),
                button("db-kill-query-btn", "× Kill", () => tab.query.peek()?.abort(),
                  () => !tab.query.get() || tab.query.get().signal.aborted),
                button(null, "Format code", () => {
                  tab.sql.set(formatSQL(tab.sql.peek()));
                  focusSectionControl("#db-ro-sql textarea");
                }),
                {
                  type: "Select",
                  attrs: { id: "db-sql-row-limit" },
                  props: { label: "Result rows", bare: true, value: tab.rowLimit, options: [
                    { value: "100", label: "LIMIT 100" },
                    { value: "unlimited", label: "Unlimited rows" },
                  ] },
                },
                sqlActions,
              ],
            },
            {
              type: "Section",
              tag: "section",
              attrs: { id: "db-sql-action-panel", class: "desk-sql-action-panel", role: "tabpanel",
                "aria-labelledby": () => actionID(activeAction()) },
              children: [createSQLEditor(doc, tab.sql)],
            },
            repeat(
              completion,
              (entry) =>
                button(null, () => entry.get().id, () => {
                  tab.sql.set(tab.sql.peek().replace(/[a-z_][a-z0-9_]*$/i, () => entry.peek().id) + " ");
                  focusSectionControl("#db-ro-sql textarea");
                }),
              "SQL completions"
            ),
            repeat(
              () => {
                const result = tab.queryResult.get();
                return result ? [result] : [];
              },
              renderResults,
              "SQL query results"
            ),
          ],
        },
        // Sub-View 4: ER Diagram
        {
          type: "Section",
          tag: "section",
          id: "db-subpanel-er",
          attrs: {
            id: "db-subpanel-er",
            role: "tabpanel",
            "aria-labelledby": "db-subtab-er",
            hidden: () => tab.panelView.get() !== "er",
            "aria-hidden": () => (tab.panelView.get() !== "er" ? "true" : "false"),
          },
          className: "desk-db-subpanel",
        },
        // Sub-View 5: Export & Diff
        {
          type: "Section",
          tag: "section",
          id: "db-subpanel-export",
          attrs: {
            id: "db-subpanel-export",
            tabindex: "-1",
            "aria-labelledby": "db-subtab-export",
            hidden: () => tab.panelView.get() !== "export",
            "aria-hidden": () => (tab.panelView.get() !== "export" ? "true" : "false"),
          },
          className: "desk-db-subpanel",
          children: lazyChildren(() => tab.panelView.get() === "export", () => [
            ...(tab.selectedTable || tab === workspace.peek() ? [controls("Export a table page", [
              input("db-export-path", "Workspace output path (.csv, .xlsx, .json, or .sql)", tab.exportPath),
              button(
                null,
                "Export table page",
                () =>
                  run(tab, async () => {
                    const target = targetFor(tab);
                    const saved = await actions.dbExportPage({
                      target,
                      path: transferPath(tab.exportPath, store.exportFolder, store.exportFolder?.peek() ? exportName() : ""),
                      table: tab.table.peek().trim(),
                      page: "1",
                      limit: "100",
                    });
                    tab.message.set(`Exported ${saved.rows_exported} rows from ${saved.table} on ${labelTarget(target)} to ${saved.path}.`);
                  }),
                disabled
              ),
            ])] : []),
            { type: "Section", tag: "section", attrs: { hidden: () => !queryView(view.get()) }, children: [
              controls("Download query results", rowExportFormats.map((format) =>
                button(null, format.label, () => quickExport(format), () => !exportResult(tab)))),
            ] },
            controls("Export the relationship diagram", [
              input("db-diagram-path", "Workspace diagram path (.html)", tab.diagramPath),
              button(
                null,
                "Export relationship diagram",
                () =>
                  run(tab, async () => {
                    const target = targetFor(tab);
                    const path = transferPath(tab.diagramPath, store.exportFolder, store.exportFolder?.peek() ? "relationships.html" : "");
                    const saved = await actions.dbExportDiagram({ target, path });
                    tab.message.set(`Exported the diagram for ${labelTarget(target)} to ${saved.path}.`);
                  }),
                disabled
              ),
            ]),
            controls("Import rows or SQL", [
              input("db-import-path", "Workspace import path (.csv, .xlsx, .json, or .sql)", tab.importPath),
              button(
                null,
                "Review import",
                () =>
                  run(tab, async () => {
                    requireEditReady();
                    tab.plan.set(null);
                    const request = { target: sqlWriteTarget(),
                      path: transferPath(tab.importPath, store.importFolder), table: tab.table.peek().trim() };
                    const plan = await actions.dbImportPlan(request);
                    tab.plan.set({ type: "import", plan, request });
                    inspectorOpen.set(true);
                    tab.message.set(plan.plain_summary);
                  }),
                () => tab.busy.get() || !canReviewWrite()
              ),
            ]),
            controls("Compare database schemas", [
              input("db-compare-source", "Source tab number", sourceTab),
              button(
                null,
                "Compare source with this tab",
                () =>
                  run(tab, async () => {
                    const id = sourceTab.peek().trim();
                    const other = sqlTabs().find((candidate) => String(candidate.queryNumber) === id && candidate !== tab);
                    const source = other?.target || comparisonSources.get(id);
                    if (!source) throw new Error("Enter the number of a query opened on the source connection.");
                    const destination = targetFor(tab);
                    const comparison = await actions.dbCompare({ source, destination });
                    tab.compare.set({ id: ++nextRender, comparison, destination });
                    tab.message.set(`Found ${comparison.changes.length} schema differences.`);
                  }),
                disabled
              ),
            ]),
            repeat(
              () => (tab.compare.get() ? [tab.compare.get()] : []),
              (entry) => {
                const { comparison, destination } = entry.peek();
                return {
                  tag: "table",
                  attrs: { class: "desk-grid-table" },
                  children: [
                    { tag: "caption", text: `Schema comparison from ${comparison.source.engine} to ${comparison.destination.engine}` },
                    {
                      tag: "thead",
                      children: [
                        {
                          tag: "tr",
                          children: ["Object", "Source", "Destination", "Migration review"].map((text) => ({
                            tag: "th",
                            attrs: { scope: "col" },
                            text,
                          })),
                        },
                      ],
                    },
                    {
                      tag: "tbody",
                      children: comparison.changes.map((change) => ({
                        tag: "tr",
                        children: [
                          { tag: "th", attrs: { scope: "row" }, text: `${change.table}${change.object ? "." + change.object : ""}` },
                          { tag: "td", text: change.source === undefined ? "—" : JSON.stringify(change.source) },
                          { tag: "td", text: change.destination === undefined ? "—" : JSON.stringify(change.destination) },
                          {
                            tag: "td",
                            children: [
                              { tag: "p", text: [change.proposed_sql, change.review].filter(Boolean).join(" · ") || "Manual review" },
                              ...(change.proposed_sql && (comparison.destination.postgres_replay_candidate || comparison.destination.mariadb_replay_candidate)
                                ? [
                                    {
                                      tag: "button",
                                      attrs: {
                                        type: "button",
                                        class: "grex-button",
                                        disabled: () => tab.busy.get() || !canReviewWrite(),
                                      },
                                      text: "Review migration",
                                      on: {
                                        click: () =>
                                          run(tab, () => {
                                            if (!sameTarget(destination, targetFor(tab))) {
                                              throw new Error("Compare the current target before reviewing a migration.");
                                            }
                                            return planWrite({ sql: change.proposed_sql }, sqlWriteTarget());
                                          }),
                                      },
                                    },
                                  ]
                                : []),
                            ],
                          },
                        ],
                      })),
                    },
                  ],
                };
              },
              "Schema comparison results"
            ),
          ], "Export tools"),
        },
      ],
    };

    const rightInspector = {
      type: "Section",
      tag: "aside",
      id: "desk-db-inspector",
      className: "desk-db-inspector",
      attrs: {
        id: "desk-db-inspector",
        "data-collapsed": () => (inspectorOpen.get() ? "false" : "true"),
        "aria-hidden": () => (!inspectorOpen.get() || tab.panelView.get() === "structure") ? "true" : "false",
        hidden: () => !inspectorOpen.get() || tab.panelView.get() === "structure",
      },
      props: { label: "Row Inspector, Pre-Mutation Snapshot Guard and GROXY-SAFE-001 Drawer" },
      children: lazyChildren(() => inspectorOpen.get(), () => [
        {
          type: "Section",
          tag: "section",
          className: "desk-db-inspector-header",
          children: [
            { type: "Heading", props: { level: 4, text: "Row Inspector & Safety Gate" } },
            button("db-inspector-close-btn", "Close", () => inspectorOpen.set(false), undefined, "desk-conn-action-btn"),
          ],
        },
        controls("Inline cell edit", [
          paragraph(() => {
            const table = tab.selectedTable;
            return `table - ${table ? tableName(table) : "Query result"}`;
          }, { id: "desk-db-inspector-table", hidden: () => !tab.cell.get() }),
          paragraph(() => {
            const cell = tab.cell.get();
            if (!cell) return "Select a cell in the grid to inspect its exact value.";
            return `column - ${cell.name}`;
          }, { id: "desk-db-inspector-value", tabindex: "-1" }),
          { tag: "p", attrs: { class: "desk-db-cell-preview", hidden: () => !tab.cell.get(), "aria-label": "Current cell value" },
            text: () => {
              const cell = tab.cell.get();
              if (!cell) return "";
              const value = cell.before === null ? "NULL" : cell.before === "" ? "(empty string)" : cell.before;
              return `current value - ${value}`;
            } },
          { type: "Section", tag: "section", attrs: {
            class: "desk-db-cell-editor",
            hidden: () => !tab.cell.get()?.editable,
            inert: () => tab.busy.get() || Boolean(tab.plan.get()),
          }, children: [
          input("db-cell-value", "Replacement value", tab.replacement),
          select(
            "db-cell-type",
            "Value type",
            tab.format,
            ["text", "integer", "decimal", "null"].map((value) => ({ value, label: value }))
          ),
          button(
            null,
            "Review cell change",
            () =>
              run(tab, () => {
                const cell = tab.cell.peek();
                if (cell?.editable && !tab.newRow.peek()) return reviewCell(cell);
              }),
            () => tab.busy.get() || !tab.cell.get()?.editable || Boolean(tab.newRow.get())
          ),
          ] },
          button(null, "Cancel cell edit", () => {
            tab.inlineCell.set(null);
            tab.cell.set(null);
            inspectorOpen.set(false);
          }, () => !tab.cell.get()),
        ]),
        {
          type: "Text",
          tag: "p",
          className: "desk-status-banner",
          props: {
            text: () => {
              if (!editReady.get()) return "Read-only. Enable Edit-ready mode in Database Connections to review a write.";
              if (targetFor(tab)?.engine === "mariadb") {
                return "Pre-Mutation Snapshot Guard: MariaDB requires target-only least-privilege grants (409 write_fence_unavailable if any global *.* write exists).";
              }
              return "Pre-Mutation Snapshot Guard: GROXY-SAFE-001 captures a verified SHA-256 snapshot before any approved write.";
            },
          },
        },
        controls("Guarded database changes", [
          repeat(
            () => editReady.get() && fullPostgres() && tab.plan.get()?.type !== "media" ? [tab] : [],
            () => controls("PostgreSQL SQL admission", [
              input("db-maintenance-user", "Admission administrator on the postgres database", tab.postgresAdmissionUser),
              input("db-maintenance-password", "Admission administrator password", tab.postgresAdmissionPassword, "password"),
            ]),
            "PostgreSQL SQL admission credentials"
          ),
          input("db-mutate-sql", "Write SQL", tab.write, "textarea"),
          button(
            "db-mutate-plan-btn",
            "Review SQL write",
            () => run(tab, () => planWrite({ sql: tab.write.peek() }, sqlWriteTarget())),
            () => tab.busy.get() || !canReviewWrite()
          ),
          iconButton(doc, null, "Undo last database change", "history", () => run(tab, () => reviewRestore()), () => !editReady.get() || tab.busy.get() || !tab.applied.get()),
          button(null, "Review forced restore", () => run(tab, () => reviewRestore(true)), () => {
            const engine = tab.applied.get()?.target.engine;
            return !editReady.get() || tab.busy.get() || !tab.restoreConflict.get() || !["postgres", "mariadb"].includes(engine);
          }),
          paragraph(() => {
            const pending = tab.plan.get();
            if (!pending) return "";
            const { request } = pending;
            const detail =
              request.sql ||
              pending.plan.reviewed_sql ||
              (request.path
                ? `${request.path} · ${pending.plan.plain_summary}`
                : request.edit
                  ? JSON.stringify(request.edit)
                  : pending.plan.plain_summary);
            return `${labelTarget(request.target)} — ${detail}`;
          }),
          button(
            "db-mutate-apply-btn",
            () => {
              const pending = tab.plan.get();
              if (pending?.type !== "restore") return "Approve database change";
              return pending.request.force ? "Approve overwriting the reviewed changes" : "Approve restore";
            },
            approve,
            () => !editReady.get() || tab.busy.get() || !tab.plan.get(),
            "desk-btn-primary"
          ),
          button(null, "Discard approval", () => tab.plan.set(null), () => !tab.plan.get()),
        ]),
      ], "Database change review"),
    };

    return {
      type: "Section",
      tag: "section",
      className: "desk-db-content",
      props: { label: "Database workspace" },
      on: {
        keydown: (event) => {
          if (event.key !== "Escape") return;
          if (tab.query.peek()) tab.query.peek().abort();
          else if (tab.selectGrid.peek()) tab.selectGrid.set(false);
          else if (tab.plan.peek()) tab.plan.set(null);
          else if (tab.inlineCell.peek() || tab.newRow.peek()) tab.revertDraft();
          else if (tab.cell.peek()) tab.cell.set(null);
          else if (inspectorOpen.peek()) inspectorOpen.set(false);
        },
      },
      children: [centerWorkspace, rightInspector],
    };
  }

  function tableIconHeading(tab) {
    const entry = iconForTab(tab);
    const name = tab.selectedTable.name.toUpperCase();
    const error = signal("");
    const picker = doc.createElement("input");
    picker.setAttribute("id", "db-table-icon-file-input");
    picker.setAttribute("type", "file");
    picker.setAttribute("accept", tableIconAccept);
    picker.setAttribute("aria-label", `Custom icon file for ${name}`);
    picker.setAttribute("hidden", "");
    const upload = async () => {
      const file = picker.files?.[0];
      if (!file) return;
      picker.value = "";
      error.set("");
      try {
        await entry.upload(file);
      } catch (cause) {
        error.set(cause.message);
      }
    };
    picker.addEventListener("change", upload);
    const openPicker = () => picker.click();
    const icon = createTableIconSlot(doc, win, entry.icon.get, tableBadge);
    const heading = renderNode({
      tag: "h5",
      attrs: { id: "db-table-icon-trigger", role: "button", tabindex: "0",
        "data-tooltip": "Click to upload custom icon for this table", "aria-label": `Upload custom icon for ${name}` },
      on: { click: openPicker, keydown: (event) => {
        if (!["Enter", " "].includes(event.key)) return;
        event.preventDefault();
        if (!event.repeat) openPicker();
      } },
      children: [
        { tag: "span", text: name },
        { tag: "span", attrs: { class: "desk-db-table-icon-upload", "aria-hidden": "true" }, children: [
          icon.element,
          { tag: "span", attrs: { class: "desk-db-table-icon-add" } },
        ] },
      ],
    }, { document: doc });
    return [
      { element: heading.element, dispose() { heading.dispose(); icon.dispose(); } },
      button("db-table-icon-clear", "×", async () => {
        try {
          contentSlot.querySelector("#db-table-icon-trigger")?.focus();
          await entry.clear();
          error.set("");
        } catch (cause) {
          error.set(cause.message);
        }
      }, undefined, "desk-db-table-icon-clear", {
        "aria-label": `Reset custom icon for ${name}`, "data-tooltip": "Reset custom icon", hidden: () => !entry.icon.get(),
      }),
      { element: picker, dispose() { picker.removeEventListener("change", upload); } },
      { tag: "output", attrs: { hidden: () => !error.get(), role: "status", class: "desk-db-table-icon-error" }, text: error },
    ];
  }

  function findTable(catalog, target, name) {
    return catalog?.tables.find((table) =>
      table.name === name && (target?.engine !== "postgres" || (table.schema || "public") === (target.schema_name || "public"))
    ) || null;
  }

  function catalogFrom(res) {
    return {
      id: ++nextRender,
      tables: [...(res.tables || [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
      views: res.views || [],
      triggers: res.triggers || [],
      fullPostgres: res.postgres_replay_candidate,
      fullMariaDB: res.mariadb_replay_candidate,
    };
  }

  function setQueryResult(tab, response, target, table) {
    const rows = response.rows || [];
    const columns = response.columns || Object.keys(rows[0] || {}).map((name) => ({ name }));
    batch(() => {
      if (!table && !tab.selectedTable) {
        tab.columnFilters.set({});
      }
      if (table || !tab.selectedTable) {
        const sort = tab.columnSort.peek();
        const names = new Set(columns.map(({ name }) => name));
        if (sort && (!table || !names.has(sort.name))) tab.columnSort.set(null);
        const filters = Object.entries(tab.columnFilters.peek());
        if (filters.some(([name]) => !names.has(name))) {
          tab.columnFilters.set(Object.fromEntries(filters.filter(([name]) => names.has(name))));
        }
      }
      const destination = table ? tab.result : tab.queryResult;
      destination.set({
        id: ++nextRender, version: nextRender, target, table, columns, rows,
        totalRows: response.total_rows,
        page: response.page || "1",
        limit: response.limit || String(rows.length || 25),
      });
      if (table || !tab.selectedTable) tab.cell.set(null);
      if (table) {
        const highlighted = tab.highlightedColumn.peek();
        if (highlighted !== null && !columns.some((column) => column.name === highlighted)) tab.highlightedColumn.set(null);
        tab.inlineCell.set(null);
        tab.selectGrid.set(false);
      }
    });
  }

  function loadSchema(tab) {
    return run(tab, async () => {
      const target = tab.scope.target;
      const res = await actions.dbSchema(target);
      tab.scope.catalog.set(catalogFrom(res));
      if (tab.scope === scope.peek() && !store.dbConnectionStatus.peek()) {
        store.dbConnectionStatus.set(labelTarget(target));
      }
      tab.message.set(`Loaded ${res.tables?.length || 0} tables from ${labelTarget(target)}.`);
    });
  }

  function loadTable(tab, preview = false, quiet = false) {
    return run(tab, async () => {
      const target = targetFor(tab);
      const table = tab.selectedTable.name;
      const revision = tab.scope.dataRevision;
      const controller = new AbortController();
      tab.rowRequest = controller;
      try {
        const res = await actions.dbRows({
          target, table, page: "1", limit: "100", ...(preview ? { preview } : {}),
        }, controller.signal);
        if (revision !== tab.scope.dataRevision || !openTabs.peek().includes(tab)) return;
        if (!preview && !tab.scope.catalog.peek()) {
          const schema = await actions.dbSchema(tab.scope.target);
          if (revision !== tab.scope.dataRevision || !openTabs.peek().includes(tab)) return;
          tab.scope.catalog.set(catalogFrom(schema));
        }
        batch(() => {
          const catalog = tab.scope.catalog.peek();
          if (catalog && typeof res.total_rows === "string" && /^\d+$/.test(res.total_rows)) {
            const previous = findTable(catalog, target, table);
            if (previous && previous.row_count !== res.total_rows) {
              tab.scope.catalog.set({ ...catalog, tables: catalog.tables.map((entry) =>
                entry === previous ? { ...entry, row_count: res.total_rows } : entry) });
            }
          }
          setQueryResult(tab, res, target, table);
        });
      } finally {
        tab.rowRequest = null;
      }
    }, quiet);
  }

  function openTable(table, mode = "reuse") {
    const current = scope.peek();
    if (!current) return;
    const target = current.target.engine === "postgres"
      ? { ...current.target, schema_name: table.schema || current.target.schema_name || "public" }
      : current.target;
    const matchesTable = (tab) => tableKey(tab.selectedTable) === tableKey(table) && sameTarget(tab.target, target);
    const matchingTabs = tableTabs().filter(matchesTable);
    const selected = activeDocument.peek();
    const existing = matchesTable(selected || {}) ? selected : matchingTabs[0];
    if (existing && (mode === "add" || mode === "replace")) {
      duplicateRequest.set({ table, existing, scope: current });
      duplicateOpen.set(true);
      return;
    }
    if (existing && mode === "reuse") return selectDocument(existing);

    const replacing = mode === "replace" ? selected : null;
    const tab = makeTab(`table-${++nextRender}`, current, table, target, store.dbColumnsByDefault.get());
    tab.tableOrdinal = matchingTabs.reduce((highest, match) => Math.max(highest, match.tableOrdinal), 0) + 1;
    const open = openTabs.peek();
    const index = replacing ? open.indexOf(replacing) : mode === "reuse"
      ? open.findLastIndex((entry) => entry.selectedTable) + 1 : open.length;
    batch(() => {
      openTabs.set(open.toSpliced(index, replacing ? 1 : 0, tab));
      activeDocument.set(tab);
      activeSQL.set(null);
      view.set("data");
    });
    if (replacing) disposeTab(replacing);
    return loadTable(tab, true);
  }

  function resolveDuplicate(openDuplicate) {
    const request = duplicateRequest.peek();
    duplicateOpen.set(false);
    if (!request || request.scope !== scope.peek() || !openTabs.peek().includes(request.existing)) return;
    const loading = openDuplicate ? openTable(request.table, "duplicate") : selectDocument(request.existing, true);
    focusDocument();
    return loading;
  }

  async function openSpreadsheet({ conn, db, table, schema, tunnel }) {
    const current = scope.peek();
    const matchesDatabase = current?.profileId === conn &&
      (current.target.db_name || current.target.sqlite_path) === db && (current.target.tunnel_id || "") === (tunnel || "");
    if (matchesDatabase) {
      const existing = tableTabs().find((tab) => tab.selectedTable.name === table &&
        (tab.target.schema_name || "") === (schema || ""));
      if (existing) return selectDocument(existing);
    }

    let target = current?.target;
    let catalog = matchesDatabase ? current.catalog.peek() : null;
    let connection;
    if (!matchesDatabase) {
      if (conn === "workspace-sqlite" && db === "data/app.db" && !tunnel && !schema) {
        target = { engine: "sqlite", sqlite_path: db };
      } else {
        connection = (await actions.loadDBConnections()).find((entry) => entry.id === conn);
        if (!connection || (connection.db_name || connection.sqlite_path) !== db ||
            (connection.engine === "sqlite") === Boolean(tunnel)) {
          throw new Error("This spreadsheet's database connection is unavailable.");
        }
        target = profileTarget(connection, conn, tunnel ? { id: tunnel } : null);
      }
    }
    const lookup = target.engine === "postgres" ? { ...target, schema_name: schema } : target;
    let selected = findTable(catalog, lookup, table);
    if (!selected) {
      catalog = catalogFrom(await actions.dbSchema(lookup));
      selected = findTable(catalog, lookup, table);
    }
    if (!selected) throw new Error("This spreadsheet's table is unavailable.");
    if (scope.peek() !== current) return;
    if (matchesDatabase) {
      current.catalog.set(catalog);
      if (!store.dbConnectionStatus.peek()) store.dbConnectionStatus.set(labelTarget(target));
    } else {
      setScope({ target, label: connection?.name || labelTarget(target), profileId: conn,
        host: connection && engineHost(connection), catalog: signal(catalog) });
    }
    await openTable(selected);
  }

  function selectDocument(tab, fadeColumns = false) {
    const previous = activeDocument.peek();
    const fade = fadeColumns && previous?.selectedTable && previous !== tab && previous.columnsOpen.peek() &&
      tab?.columnsOpen.peek() && view.peek() === "data" && !win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const previousList = fade && contentSlot.querySelector("#desk-db-columns-pane .desk-db-column-list");
    const previousScroll = previousList?.scrollTop;
    batch(() => {
      activeDocument.set(tab);
      activeSQL.set(null);
      view.set("data");
    });
    if (previousList) fadeColumnLists(previousList, previousScroll);
    if (tab && !tab.result.peek() && !tab.busy.peek()) return loadTable(tab);
  }

  function fadeColumnLists(previousList, previousScroll) {
    const incoming = contentSlot.querySelector("#desk-db-columns-pane .desk-db-column-list");
    if (!incoming?.animate) return;
    const outgoing = previousList.cloneNode(true);
    outgoing.setAttribute("class", "desk-db-column-list desk-db-column-list-outgoing");
    outgoing.setAttribute("aria-hidden", "true");
    outgoing.setAttribute("inert", "");
    incoming.parentNode.appendChild(outgoing);
    outgoing.scrollTop = previousScroll;
    const timing = { duration: 90, easing: "ease-out" };
    incoming.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    const fade = outgoing.animate([{ opacity: 1 }, { opacity: 0 }], timing);
    const removeOutgoing = () => outgoing.remove();
    fade.finished.then(removeOutgoing, removeOutgoing);
  }

  function closeDocuments(closing, restoreFocus = true) {
    const open = tableTabs();
    const previous = activeDocument.peek();
    const index = open.indexOf(previous);
    const remaining = open.filter((entry) => !closing.includes(entry));
    const selected = closing.includes(previous) ? remaining[Math.min(index, remaining.length - 1)] || null : previous;
    if (selected !== previous && tablePickerMode.peek() === "replace") closeTablePicker();
    batch(() => {
      openTabs.set(openTabs.peek().filter((entry) => !closing.includes(entry)));
      if (selected !== previous) {
        if (queryView(view.peek()) && activeSQL.peek()) activeDocument.set(selected);
        else selectDocument(selected);
      }
    });
    for (const tab of closing) disposeTab(tab);
    if (restoreFocus) focusDocument();
  }

  function setSQLAction(tab, command) {
    const table = documentTable(tab) || tab.selectedTable || tab.querySource?.table;
    const key = tab.selectedTable ? tab.cell.peek()?.key : tab.querySource?.key;
    const sql = table || command !== "SELECT"
      ? generateTableSQL(tab.target?.engine, table || {
        name: "example_table",
        columns: [{ name: "id", type: "INTEGER", nullable: false, primary_key: true }],
      }, command, key)
      : "SELECT 1 AS ok";
    batch(() => {
      tab.sqlAction.set(command);
      tab.sql.set(sql);
    });
  }

  function addSQLTab(source = currentTab()) {
    const current = scope.peek();
    const number = ++nextQuery;
    const tab = makeTab(`query-${number}`, current, null, source?.target || current?.target);
    tab.queryNumber = number;
    const table = source?.selectedTable;
    tab.querySource = table ? {
      table: documentTable(source) || table,
      key: source.cell.peek()?.key,
    } : source?.querySource;

    setSQLAction(tab, "SELECT");
    batch(() => {
      openTabs.set([...openTabs.peek(), tab]);
      selectSQLTab(tab);
    });
    focusSectionControl("#db-ro-sql textarea");
  }

  function selectSQLTab(tab) {
    if (tablePickerMode.peek() === "replace") closeTablePicker();
    batch(() => {
      activeSQL.set(tab);
      view.set("sql");
    });
  }

  function closeSQLTab(tab) {
    const open = sqlTabs();
    const remaining = open.filter((entry) => entry !== tab);
    const wasVisible = currentTab() === tab;
    batch(() => {
      openTabs.set(openTabs.peek().filter((entry) => entry !== tab));
      if (activeSQL.peek() !== tab) return;
      const neighbor = remaining[Math.min(open.indexOf(tab), remaining.length - 1)] || null;
      activeSQL.set(neighbor);
      if (wasVisible) view.set(neighbor ? "sql" : "data");
    });
    disposeTab(tab);
    focusDocument();
  }

  function focusDocument() {
    const selected = currentTab();
    focusSectionControl(selected !== workspace.peek() ? `#db-document-${selected.id}` : "#db-add-table-tab-btn");
  }

  function closeAllTabs() {
    duplicateOpen.set(false);
    closeTablePicker();
    closeExportMenu();
    const closing = openTabs.peek();
    comparisonSources.clear();
    batch(() => {
      openTabs.set([]);
      activeDocument.set(null);
      activeSQL.set(null);
      view.set("data");
    });
    for (const tab of closing) disposeTab(tab);
    focusDocument();
  }

  function setScope(next) {
    duplicateOpen.set(false);
    const previousQuery = activeSQL.peek();
    const queries = sqlTabs();
    const previousTabs = [workspace.peek(), ...openTabs.peek()];
    comparisonSources.clear();
    if (next) {
      for (const tab of queries) {
        if (tab !== previousQuery && tab.target) comparisonSources.set(String(tab.queryNumber), tab.target);
      }
    }
    batch(() => {
      editReady.set(false);
      scope.set(next);
      workspace.set(makeTab("workspace", next));
      openTabs.set([]);
      activeDocument.set(null);
      view.set("data");
      activeSQL.set(null);
      store.dbConnectionStatus.set(next?.label || "");
    });
    closeTablePicker();
    for (const tab of previousTabs) disposeTab(tab);
  }

  async function runConnection(action) {
    if (connectionBusy.peek()) return;
    connectionBusy.set(true);
    connectionMessage.set("");
    try {
      await action();
    } catch (error) {
      connectionMessage.set(error.message);
    } finally {
      connectionBusy.set(false);
    }
  }

  function connectionAction(icon, iconClass, label, click, disabled, viewBox = "0 0 24 24") {
    return {
      tag: "button",
      attrs: { type: "button", class: "grex-button desk-conn-action-btn desk-button-icon", disabled },
      on: { click },
      children: [icon === "bot" ? deskControlIcon(doc, icon) : deskIcon(doc, icon, iconClass, "24", "none", viewBox),
        { tag: "span", text: label }],
    };
  }

  function switchConnection(conn, connect) {
    const action = connectionAction("switchProfile", "svgrepo-switch", "Switch", () => runConnection(connect),
      connectionBusy, "0 0 64 64");
    action.attrs.hidden = () => !store.dbConnectionStatus.get() || scope.get()?.profileId === conn.id;
    action.attrs["aria-label"] = `Switch to ${conn.name}`;
    return action;
  }

  function connectButton(connect, { disabled, name, ...attrs } = {}) {
    const phase = signal("");
    return {
      tag: "button",
      attrs: {
        type: "button",
        ...attrs,
        class: () => [
          "grex-button desk-btn-primary desk-conn-connect-cta",
          phase.get() && "is-connecting",
          phase.get() === "complete" && "is-connection-complete",
        ].filter(Boolean).join(" "),
        "aria-label": name ? () => phase.get() ? `Connecting... (${name()})` : `Connect to ${name()}` : null,
        "aria-busy": () => String(Boolean(phase.get())),
        disabled: () => connectionBusy.get() || Boolean(disabled?.()),
      },
      on: {
        click: () => runConnection(async () => {
          phase.set("waiting");
          try {
            await connect();
            if (win?.matchMedia?.("(prefers-reduced-motion: no-preference)")?.matches) {
              phase.set("complete");
              await new Promise((resolve) => setTimeout(resolve, 180));
            }
            connDialogOpen.set(false);
          } finally {
            phase.set("");
          }
        }),
      },
      children: [deskControlIcon(doc, "power"), { tag: "span", text: () => phase.get() ? "Connecting..." : "Connect" }],
    };
  }

  function populateForm(conn = {}, keepView = false, pending = {}) {
    hideConnectionPasswords();
    openConnectionPicker.set(null);
    batch(() => {
      if (!keepView) connectionTab.set("general");
      const values = {
        id: conn.id || "", name: conn.name || "", engine: conn.engine || "sqlite",
        path: conn.sqlite_path || "data/app.db", host: conn.db_host || "127.0.0.1",
        port: conn.db_port || "", user: conn.db_user || "", password: "", database: conn.db_name || "",
        schema: conn.schema_name || "public", bearer: "",
        tunnel: keepView ? form.tunnel.peek() : tunnelsByProfile.get(conn.id)?.id || "",
        sshHost: conn.ssh_host || "", sshPort: conn.ssh_port || "22", sshUser: conn.ssh_user || "",
        knownHosts: conn.known_hosts_path || "", pin: conn.pinned_fingerprint || "",
        privateKey: conn.ssh_private_key_path || "", remotePort: conn.remote_db_port || "",
        uploadDirectory: conn.upload_directory || "",
      };
      for (const [key, value] of Object.entries(values)) form[key].set(pending[key] ?? value);
      formBaseline.set(values);
    });
  }

  async function saveConnectionFields() {
    const fields = changedFields.peek();
    if (!fields.length) return;
    await runConnection(async () => {
      const values = formValues.peek();
      const id = form.id.peek();
      const selected = Object.fromEntries(fields.map((key) => [key, values[key]]));
      const payload = id
        ? { id, fields: fields.map((key) => profileKeys[key]), ...connectionFields(selected) }
        : { ...readForm({ ...defaultForm, ...selected }), ...connectionFields(selected) };
      const saved = await saveCurrentConnection(payload);
      const latest = formValues.peek();
      const baseline = formBaseline.peek();
      const remaining = Object.fromEntries(profileFields
        .filter((key) => latest[key] !== (fields.includes(key) ? values[key] : baseline[key]))
        .map((key) => [key, latest[key]]));
      populateForm(saved, true, remaining);
      connectionMessage.set(`Saved ${fields.length === 1 ? "1 field" : `${fields.length} fields`} in “${saved.name}”.`);
    });
  }

  function connectionFields(values) {
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [profileKeys[key], value]));
  }

  function tunnelConfig(conn) {
    return {
      engine: conn.engine,
      ssh_host: conn.ssh_host || "",
      ssh_port: conn.ssh_port || "22",
      ssh_user: conn.ssh_user || "",
      known_hosts_path: conn.known_hosts_path || "",
      pinned_fingerprint: conn.pinned_fingerprint || "",
      ssh_private_key_path: conn.ssh_private_key_path || "",
      remote_db_host: conn.db_host || "127.0.0.1",
      remote_db_port: conn.remote_db_port || conn.db_port || "",
    };
  }

  function readForm(values = { ...formValues.peek(), id: form.id.peek() }) {
    const read = (key) => values[key].trim();
    const engine = read("engine");
    return {
      id: read("id") || `conn-${Date.now().toString(36)}`,
      name: read("name") || (engine === "sqlite" ? read("path") : read("database") || read("sshHost")) || engine,
      engine,
      sqlite_path: read("path"),
      db_host: read("host") || "127.0.0.1",
      db_port: read("port"),
      db_user: read("user"),
      db_password: values.password,
      db_name: read("database"),
      schema_name: read("schema") || "public",
      upload_directory: read("uploadDirectory"),
      bridge_bearer: values.bearer,
      ssh_enabled: engine !== "sqlite" || Boolean(read("sshHost") || read("pin")),
      ssh_host: read("sshHost"),
      ssh_port: read("sshPort") || "22",
      ssh_user: read("sshUser"),
      ssh_private_key_path: read("privateKey"),
      known_hosts_path: read("knownHosts"),
      pinned_fingerprint: read("pin"),
      remote_db_port: read("remotePort") || read("port"),
    };
  }

  async function saveCurrentConnection(payload) {
    const saved = await actions.saveDBConnection(payload);
    if (!saved && payload.fields) throw new Error("The saved connection profile could not be read.");
    const entry = sanitizeConnectionForCache(saved || {
      ...payload,
      has_db_password: Boolean(payload.db_password),
      has_ssh_password: Boolean(payload.ssh_password),
      has_bridge_bearer: Boolean(payload.bridge_bearer),
    });
    syncLocalCache([...mergedConnections().filter((conn) => conn.id !== entry.id), entry]);
    return entry;
  }

  async function openProfileTunnel(conn, savedID, explicitID) {
    const config = tunnelConfig(conn);
    const key = JSON.stringify(config);
    const previous = tunnelsByProfile.get(conn.id);
    if (previous?.key === key && (!explicitID || explicitID === previous.id)) {
      return { id: previous.id, key };
    }
    if (explicitID && explicitID !== previous?.id) return { id: explicitID, key };
    const { tunnel } = await actions.dbTunnelOpen({
      ...config,
      connection_id: savedID,
    });
    if (!tunnel?.tunnel_id) throw new Error("The host did not return an SSH tunnel.");
    return { id: tunnel.tunnel_id, key, opened: true };
  }

  function profileTarget(conn, savedID, tunnel) {
    const engine = conn.engine;
    const base = savedID ? { connection_id: savedID } : {};
    return engine === "sqlite"
      ? { ...base, engine, sqlite_path: conn.sqlite_path }
      : engine === "sqlite-bridge"
        ? { ...base, engine, sqlite_path: conn.sqlite_path, tunnel_id: tunnel.id }
        : { ...base, engine, tunnel_id: tunnel.id, db_user: conn.db_user, db_name: conn.db_name, schema_name: conn.schema_name };
  }

  async function probeProfile(conn, { saved = true, draft = false, tunnel: tunnelID } = {}) {
    const savedID = saved ? conn.id : "";
    const tunnel = conn.engine === "sqlite" ? null
      : await openProfileTunnel(conn, savedID, tunnelID);
    const target = profileTarget(conn, savedID, tunnel);
    try {
      const probe = draft && conn.engine !== "sqlite"
        ? { ...target, db_password: conn.db_password, bridge_bearer: conn.bridge_bearer }
        : target;
      return { target, tunnel, schema: await actions.dbSchema(probe) };
    } catch (error) {
      if (tunnel?.opened) await actions.dbTunnelClose({ tunnel_id: tunnel.id }).catch(() => {});
      throw error;
    }
  }

  async function connectProfile(conn, options = {}) {
    const result = await probeProfile(conn, options);
    await activateConnection(conn, result);
    if (options.saved !== false && form.id.peek() !== conn.id) populateForm(conn);
  }

  async function connectDraft(payload) {
    const result = await actions.connectDBConnection(payload);
    const conn = sanitizeConnectionForCache(result.connection);
    const tunnel = result.tunnel ? { id: result.tunnel.tunnel_id, key: JSON.stringify(tunnelConfig(conn)) } : null;
    syncLocalCache([...mergedConnections().filter((entry) => entry.id !== conn.id), conn]);
    await activateConnection(conn, {
      target: profileTarget(conn, conn.id, tunnel), tunnel, schema: result.schema,
    }, true);
    if (pendingTunnel?.opened && pendingTunnel.id !== tunnel?.id &&
        store.dbTunnels.peek().some((entry) => entry.tunnel_id === pendingTunnel.id)) {
      await actions.dbTunnelClose({ tunnel_id: pendingTunnel.id }).catch(() => {});
    }
    pendingTunnel = null;
    form.tunnel.set(tunnel?.id || "");
    populateForm(conn, true);
  }

  async function activateConnection(conn, { target, tunnel, schema }, replace = false) {
    const prior = tunnelsByProfile.get(conn.id);
    if (tunnel) tunnelsByProfile.set(conn.id, { id: tunnel.id, key: tunnel.key });
    else tunnelsByProfile.delete(conn.id);
    const catalog = catalogFrom(schema);
    const current = scope.peek();
    const host = engineHost(conn);
    if (!replace && current?.profileId === conn.id && current.host === host && sameTarget(current.target, target)) {
      batch(() => {
        current.catalog.set(catalog);
        store.dbConnectionStatus.set(conn.name);
      });
    } else {
      setScope({ target, label: conn.name, host, profileId: conn.id, catalog: signal(catalog) });
    }
    const name = store.startupTable?.peek();
    const startupTable = (name && findTable(catalog, target, name)) || catalog.tables[0];
    if (startupTable && !tableTabs().length) openTable(startupTable);
    if (prior?.id && prior.id !== tunnel?.id) {
      await actions.dbTunnelClose({ tunnel_id: prior.id }).catch(() => {});
    }
  }

  function engineHost(conn) {
    if (conn.engine === "sqlite") return "Local workspace";
    if (conn.engine === "sqlite-bridge") return conn.ssh_host;
    return conn.db_host || "127.0.0.1";
  }

  async function disconnectProfile(conn) {
    const current = scope.peek();
    const tunnel = tunnelsByProfile.get(conn.id)?.id || (current?.profileId === conn.id ? current.target.tunnel_id : "");
    if (tunnel) await actions.dbTunnelClose({ tunnel_id: tunnel });
    tunnelsByProfile.delete(conn.id);
    if (scope.peek()?.profileId === conn.id) setScope(null);
    if (form.tunnel.peek() === tunnel) form.tunnel.set("");
  }

  async function deleteProfile(conn) {
    if (scope.peek()?.profileId === conn.id || tunnelsByProfile.has(conn.id)) await disconnectProfile(conn);
    await actions.deleteDBConnection(conn.id);
    syncLocalCache(mergedConnections().filter((entry) => entry.id !== conn.id));
    if (form.id.peek() === conn.id) populateForm();
    connectionMessage.set(`Deleted connection profile "${conn.name}".`);
  }

  function setDeleteConnectionTarget(id = null) {
    batch(() => {
      deleteConnectionTarget.set(id);
      deleteConnectionChecked.set(false);
    });
  }

  let observedTunnels = new Set();
  const stopWatchingTunnels = effect(() => {
    const listed = new Set(store.dbTunnels.get().map((tunnel) => tunnel.tunnel_id));
    const current = scope.peek();
    const id = current?.target.tunnel_id;
    for (const [profile, tunnel] of tunnelsByProfile) {
      if (observedTunnels.has(tunnel.id) && !listed.has(tunnel.id)) tunnelsByProfile.delete(profile);
    }
    if (id && observedTunnels.has(id) && !listed.has(id)) setScope(null);
    observedTunnels = listed;
  });
  let tunnelPoll;
  const stopPollingTunnel = effect(() => {
    const current = scope.get();
    if (tunnelPoll !== undefined) win.clearInterval(tunnelPoll);
    tunnelPoll = undefined;
    const id = current?.target.tunnel_id;
    if (!id || !win?.setInterval) return;
    let checking = false;
    tunnelPoll = win.setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        const listed = await actions.loadDBTunnels();
        if (listed && scope.peek() === current && !listed.some((tunnel) => tunnel.tunnel_id === id)) {
          tunnelsByProfile.delete(current.profileId);
          setScope(null);
        }
      } catch {
        // A loopback request failure does not by itself confirm the tunnel is closed.
      } finally {
        checking = false;
      }
    }, 10000);
  });

  const catalogForTarget = () => currentCatalog()?.tables || [];
  const tableKey = (table) => table ? JSON.stringify([table.schema || "main", table.name]) : "";
  const matchesFilter = (name) => name.toLowerCase().includes(objectFilter.get().trim().toLowerCase());
  const matchingTables = () => catalogForTarget().filter((table) => matchesFilter(tableName(table)));
  const isPostgresConnection = () => scope.get()?.target.engine === "postgres";

  const isInTablePicker = (target) => Boolean(target?.closest?.(
    '#desk-db-table-picker, #desk-db-table-context-menu, #db-add-table-tab-btn, button.desk-db-table-tab[aria-pressed="true"]'
  ));
  const closeTablePickerOnOutsidePress = (event) => {
    if (tableContext.peek() && !event.target?.closest?.("#desk-db-table-context-menu")) closeTableContextMenu();
    if (tablePickerMode.peek() && !isInTablePicker(event.target)) closeTablePicker();
    if (exportMenuTrigger.peek() && !event.target?.closest?.("#desk-db-export-menu, #db-subtab-export")) closeExportMenu();
  };
  doc.addEventListener("pointerdown", closeTablePickerOnOutsidePress);

  const catalogObjectList = (kind, label) => {
    const matching = () => (currentCatalog()?.[kind] || [])
      .map((item) => item.name || String(item)).filter(matchesFilter);
    return {
      type: "Section",
      tag: "section",
      attrs: { hidden: () => !matching().length, class: "desk-db-picker-objects" },
      children: [
        { tag: "h4", text: label },
        repeat(() => matching().map((name, id) => ({ id: `${id}-${name}`, name })),
          (entry) => paragraph(() => entry.get().name), label),
      ],
    };
  };

  const contextItems = () => Array.from(doc.querySelectorAll('#desk-db-table-context-menu [role="menuitem"]'));

  function openTableContextMenu(event, table) {
    if (!tablePickerMode.peek()) return;
    event.preventDefault();
    const trigger = event.target.closest(".desk-db-picker-row").querySelector(".desk-tree-item");
    tableContext.set({ table, trigger });
    const menu = doc.querySelector("#desk-db-table-context-menu");
    if (menu.parentNode.getBoundingClientRect) {
      const bounds = menu.parentNode.getBoundingClientRect();
      const anchor = trigger.getBoundingClientRect();
      const byPointer = event.type === "contextmenu" && (event.clientX || event.clientY);
      const zoom = menu.currentCSSZoom || 1;
      const x = ((byPointer ? event.clientX : anchor.left) - bounds.left) / zoom;
      const y = ((byPointer ? event.clientY : anchor.bottom) - bounds.top) / zoom;
      const left = Math.max(0, Math.min(x, bounds.width / zoom - menu.offsetWidth));
      const top = Math.max(0, Math.min(y, bounds.height / zoom - menu.offsetHeight));
      menu.style.setProperty("left", `${left}px`);
      menu.style.setProperty("top", `${top}px`);
    }
    contextItems()[0]?.focus({ preventScroll: true });
  }

  function closeTableContextMenu(restoreFocus = false) {
    const context = tableContext.peek();
    tableContext.set(null);
    if (restoreFocus) context?.trigger.focus({ preventScroll: true });
  }

  function openContextTable(nextView, command) {
    const context = tableContext.peek();
    if (!context) return;
    const { table } = context;
    let loading;
    batch(() => {
      closeTablePicker();
      loading = openTable(table);
      if (command) setSQLAction(currentTab(), command);
      if (nextView !== "export") showView(nextView);
    });
    if (nextView === "export") openExportMenu();
    else if (nextView === "sql") focusSectionControl("#db-ro-sql textarea");
    else if (nextView === "er") diagramHandle?.focusTable(table);
    else focusDocument();
    return loading;
  }

  async function copyContextTableName() {
    const context = tableContext.peek();
    if (!context) return;
    const tab = currentTab();
    closeTableContextMenu(true);
    try {
      const clipboard = win?.navigator?.clipboard;
      if (!clipboard) throw new Error("System clipboard is unavailable.");
      await clipboard.writeText(context.table.name);
    } catch (error) {
      tab.message.set(`Could not copy table name: ${error.message}`);
    }
  }

  const tableContextMenu = {
    tag: "section",
    attrs: { id: "desk-db-table-context-menu", class: "desk-menu-popup desk-db-table-context-menu", role: "menu",
      "aria-label": () => tableContext.get() ? `Actions for ${tableName(tableContext.get().table)}` : "Table actions",
      hidden: () => !tableContext.get(),
    },
    on: {
      keydown: (event) => {
        const { key } = event;
        if (key === "Escape" || key === "Tab") {
          closeTableContextMenu(true);
          if (key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }
        if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
        event.preventDefault();
        const items = contextItems();
        const index = items.indexOf(doc.activeElement);
        if (key === "Home") items[0]?.focus();
        else if (key === "End") items.at(-1)?.focus();
        else items[(index + (key === "ArrowUp" ? -1 : 1) + items.length) % items.length]?.focus();
      },
      focusout: (event) => {
        if (!event.relatedTarget || event.relatedTarget.closest("#desk-db-table-context-menu")) return;
        closeTableContextMenu();
        if (!isInTablePicker(event.relatedTarget)) closeTablePicker();
      },
    },
    children: [
      ["Open data", () => openContextTable("data")],
      ["Open structure", () => openContextTable("structure")],
      ["Show SQL", () => openContextTable("sql", "CREATE TABLE")],
      null,
      ["SQL template", () => openContextTable("sql", "SELECT")],
      ["Copy table name", copyContextTableName],
      ["Show diagram", () => openContextTable("er")],
      null,
      ["Export", () => openContextTable("export")],
    ].map((action) => action ? {
      tag: "button",
      attrs: { type: "button", role: "menuitem", tabindex: "-1", class: "desk-menu-command" },
      text: action[0],
      on: { click: action[1] },
    } : { tag: "hr", attrs: { role: "separator", class: "desk-db-export-divider" } }),
  };

  function renderPickerTable(entry) {
    const expanded = signal(false);
    const name = () => tableName(entry.get());
    const columnsId = `desk-db-picker-columns-${++nextRender}`;
    const selected = () => tableKey(activeDocument.get()?.selectedTable) === tableKey(entry.peek());
    const icon = createTableIconSlot(doc, win, () => {
      const current = scope.get();
      if (current && tablePickerMode.get()) return iconForTable(current, entry.get()).icon.get();
    }, () => deskIcon(doc, "tableGrid", "desk-db-picker-table-icon", "16"), true);
    const columns = ForEach({
      items: () => {
        if (!expanded.get()) return [];
        const table = entry.get();
        const primary = new Set(primaryColumns(table));
        const foreign = new Set((table.foreign_keys || []).map(({ column }) => column));
        return (table.columns || []).map((column) => ({
          ...column,
          keyLabel: primary.has(column.name) ? "Primary key" : foreign.has(column.name) ? "Foreign key" : "",
        }));
      },
      key: ({ name, keyLabel }) => JSON.stringify([name, keyLabel]),
      parent: { tag: "ul", attrs: { id: columnsId, class: "desk-db-picker-columns", hidden: () => !expanded.get(),
        "aria-label": () => `Columns in ${name()}` } },
      render: (column) => {
        const { name, keyLabel } = column.peek();
        return {
          tag: "li",
          attrs: { class: "desk-db-picker-column", "data-tooltip": keyLabel || null },
          children: [
            deskIcon(doc, keyLabel ? "key" : "columnGrid", keyLabel ? "desk-inline-icon desk-db-picker-key" : "desk-inline-icon"),
            { tag: "span", text: name },
            ...(keyLabel ? [{ tag: "span", attrs: { class: "desk-sr-only" }, text: keyLabel }] : []),
          ],
        };
      },
    }, { document: doc });

    const row = renderNode({
      tag: "li",
      children: [{
        tag: "section",
        attrs: { class: "desk-db-picker-row" },
        on: {
          contextmenu: (event) => openTableContextMenu(event, entry.peek()),
          keydown: (event) => {
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
              openTableContextMenu(event, entry.peek());
            }
          },
        },
        children: [
          {
            tag: "button",
            attrs: { type: "button", class: "grex-button desk-db-picker-chevron", "aria-controls": columnsId,
              "aria-expanded": () => String(expanded.get()),
              "aria-label": () => `${expanded.get() ? "Hide" : "Show"} columns in ${name()}` },
            on: { click: () => expanded.set(!expanded.peek()) },
            children: [deskIcon(doc, "chevronDown")],
          },
          {
            tag: "button",
            attrs: { type: "button", class: "grex-button desk-tree-item", "aria-keyshortcuts": "Shift+F10",
              "aria-current": () => selected() ? "true" : null, "data-selected": () => String(selected()), "data-tooltip": name },
            on: { click: () => {
              const mode = tablePickerMode.peek();
              if (!mode) return;
              closeTablePicker(true);
              const loading = openTable(entry.peek(), mode);
              if (mode === "replace" && !duplicateOpen.peek()) focusDocument();
              return loading;
            } },
            children: [
              icon.element,
              { tag: "span", attrs: { class: "desk-db-picker-name" }, text: name },
            ],
          },
        ],
      }, columns.element],
    }, { document: doc });
    return { element: row.element, dispose() { row.dispose(); columns.dispose(); icon.dispose(); } };
  }

  const tablePicker = {
    type: "Section",
    tag: "aside",
    className: "desk-db-table-picker",
    attrs: {
      id: "desk-db-table-picker",
      hidden: () => !tablePickerMode.get(),
      "data-mode": tablePickerMode,
      "aria-label": () => tablePickerMode.get() === "replace" ? "Replace Active Tab" : "Database tables",
    },
    on: {
      keydown: (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        closeTablePicker(true);
      },
      focusout: (event) => {
        if (event.relatedTarget && !isInTablePicker(event.relatedTarget)) closeTablePicker();
      },
    },
    children: [
      {
        type: "Stack",
        tag: "section",
        className: "desk-search-control",
        children: [
          {
            tag: "span",
            attrs: { class: "desk-db-search-mark", "aria-hidden": "true" },
            children: [
              activeConnectionIcon(() => !isPostgresConnection()),
              { tag: "span", attrs: { hidden: isPostgresConnection }, children: [deskIcon(doc, "search")] },
            ],
          },
          {
            type: "Input",
            id: "desk-db-object-filter-field",
            className: "desk-db-filter-field",
            props: {
              inputId: "desk-db-object-filter",
              name: "db-object-filter",
              label: "Filter schema objects",
              type: "search",
              placeholder: "Search tables, views, triggers…",
              value: objectFilter,
              bare: true,
            },
          },
        ],
      },
      {
        type: "Section",
        tag: "section",
        attrs: { class: "desk-db-picker-list" },
        children: [
          paragraph(() => catalogForTarget().length ? "No matching tables." : "No tables available.", {
            hidden: () => Boolean(matchingTables().length),
          }),
          ForEach({
            items: matchingTables,
            key: tableKey,
            parent: { tag: "ul", attrs: { class: "desk-db-picker-tables", "aria-label": "Tables list" } },
            render: renderPickerTable,
          }, { document: doc }),
          catalogObjectList("views", "Views"),
          catalogObjectList("triggers", "Triggers"),
        ],
      },
    ],
  };


  const canSwitchProfiles = () => mergedConnections().length > 0;
  const switcherVisible = () => canSwitchProfiles() && connectionSwitcherOpen.get();
  const displayedProfile = computed(() => {
    const profiles = mergedConnections();
    return profiles.find(({ id }) => id === form.id.get()) ||
      profiles.find(({ id }) => id === scope.get()?.profileId) || profiles[0];
  });
  const toggleProfileSwitcher = () => {
    if (!canSwitchProfiles() || connectionBusy.peek()) return;
    connectionSwitcherOpen.set(!connectionSwitcherOpen.peek());
    if (switcherVisible()) focusSectionControl('#desk-conn-profile-popup [aria-current="true"]');
  };
  const profileSwitcher = ForEach({
    items: mergedConnections,
    key: (conn) => conn.id,
    parent: { tag: "section", attrs: { class: "desk-conn-profile-options", role: "radiogroup",
      "aria-label": "Saved connection profiles", inert: connectionBusy } },
    render: (entry) => {
      const selected = () => displayedProfile.get()?.id === entry.peek().id;
      const selectProfile = async () => {
        if (connectionBusy.peek()) return;
        const conn = entry.peek();
        setDeleteConnectionTarget();
        closeProfileSwitcher();
        if (form.id.peek() !== conn.id) populateForm(conn);
        if (scope.peek()?.profileId !== conn.id || !store.dbConnectionStatus.peek()) {
          await runConnection(() => connectProfile(conn));
        }
        focusSectionControl("#desk-conn-switcher-trigger");
      };
      const option = renderNode({ tag: "label", children: [
        { tag: "input", attrs: { type: "radio", name: "desk-db-connection-profile",
          "aria-current": () => selected() ? "true" : null },
          on: { click: () => { if (selected()) return selectProfile(); },
            change: ({ target }) => { if (target.checked && !selected()) return selectProfile(); } } },
        { tag: "span", text: () => entry.get().name },
      ] }, { document: doc });
      const radio = option.element.querySelector("input");
      const stop = effect(() => { radio.checked = selected(); });
      return { element: option.element, dispose() { stop(); option.dispose(); } };
    },
  }, { document: doc });

  function closeProfileSwitcher(restoreFocus = false) {
    if (!connectionSwitcherOpen.peek()) return;
    connectionSwitcherOpen.set(false);
    if (restoreFocus) focusSectionControl("#desk-conn-switcher-trigger");
  }

  const connectionsPane = {
    type: "Section",
    tag: "section",
    className: "desk-db-connections-pane",
    props: { label: "Saved Connections" },
    children: [
      {
        type: "Section",
        tag: "header",
        attrs: { class: "desk-db-section-header" },
        children: [
          {
            type: "Section",
            tag: "section",
            attrs: { class: "desk-conn-profile-controls", role: "group", "aria-label": "Saved connection controls" },
            children: [
              { tag: "section", attrs: { class: "desk-conn-actions" }, children: [
                { ...connectionAction("plus", "svgrepo-plus", "New Connection", () => {
                  setDeleteConnectionTarget();
                  populateForm();
                  connectionMessage.set("");
                  doc.querySelector("#db-conn-name input")?.focus();
                }, connectionBusy, "0 0 64 64"), id: "desk-conn-new-btn" },
                connectionAction("bot", "desk-icon-bot", "Grex AI Setup",
                  () => options.openGroxySetup?.(), () => !options.openGroxySetup || connectionBusy.get()),
              ] },
            ],
          },
        ],
      },
      {
        type: "Section",
        tag: "section",
        id: "desk-db-connections-list",
        attrs: { id: "desk-db-connections-list" },
        className: "desk-db-connections-list",
        props: { label: "Saved Database Connections" },
        children: [
          ForEach(
            {
              items: () => mergedConnections(),
              key: (item) => item.id,
              parent: { type: "Stack", tag: "ul", className: "desk-db-conn-ul",
                attrs: { id: "desk-db-conn-carousel" }, props: { label: "Saved connection profiles" } },
              empty: () => ({
                tag: "li",
                attrs: { class: "desk-db-conn-item desk-db-conn-empty" },
                children: [
                  { tag: "header", attrs: { class: "desk-conn-card-heading" }, children: [
                    deskIcon(doc, "database"),
                    { tag: "span", attrs: { class: "desk-conn-name" }, text: "Workspace SQLite (data/app.db)" },
                  ] },
                  { tag: "section", attrs: { class: "desk-conn-actions" }, children: [
                  connectButton(() => connectProfile({
                    id: "workspace-sqlite", name: "Workspace SQLite", engine: "sqlite", sqlite_path: "data/app.db",
                  }, { saved: false }), { id: "db-quick-sqlite-btn" }),
                  connectionAction("minus", "svgrepo-minus", "Disconnect",
                    () => runConnection(() => disconnectProfile({
                      id: "workspace-sqlite", name: "Workspace SQLite",
                    })),
                    () => connectionBusy.get() || scope.get()?.profileId !== "workspace-sqlite" || !store.dbConnectionStatus.get()),
                  switchConnection({ id: "workspace-sqlite", name: "Workspace SQLite" }, () => connectProfile({
                    id: "workspace-sqlite", name: "Workspace SQLite", engine: "sqlite", sqlite_path: "data/app.db",
                  }, { saved: false })),
                  ] },
                ],
              }),
              render: (entrySig) => {
                const conn = entrySig.peek();
                const isConnected = () => scope.get()?.profileId === conn.id && Boolean(store.dbConnectionStatus.get());
                const confirmingDelete = () => deleteConnectionTarget.get() === conn.id;
                const cancelDelete = (event) => {
                  const card = event.currentTarget.closest(".desk-db-conn-item");
                  setDeleteConnectionTarget();
                  card.querySelector(".desk-conn-delete-trigger")?.focus();
                };
                const deleteButton = connectionAction("trash", "svgrepo-trash", "Delete", (event) => {
                  const card = event.currentTarget.closest(".desk-db-conn-item");
                  setDeleteConnectionTarget(conn.id);
                  const checkbox = card.querySelector(".desk-conn-confirm-check input");
                  checkbox.checked = false;
                  checkbox.focus();
                }, connectionBusy);
                deleteButton.attrs.class += " desk-conn-delete-trigger";
                deleteButton.attrs.hidden = confirmingDelete;
                return {
                  tag: "li",
                  attrs: {
                    class: () => (isConnected() ? "desk-db-conn-item is-connected" : "desk-db-conn-item"),
                    hidden: () => displayedProfile.get()?.id !== conn.id,
                  },
                  children: [
                    {
                      tag: "header",
                      attrs: { class: "desk-conn-card-heading" },
                      children: [
                        { tag: "span", attrs: { class: "desk-conn-current",
                          hidden: () => !isConnected() }, text: "Current" },
                        {
                          tag: "button",
                          attrs: { id: () => displayedProfile.get()?.id === conn.id ? "desk-conn-switcher-trigger" : null,
                            type: "button", class: "grex-button desk-conn-profile-switcher",
                            "aria-expanded": () => String(switcherVisible()), "aria-controls": "desk-conn-profile-popup",
                            disabled: connectionBusy },
                          on: { click: toggleProfileSwitcher },
                          children: [
                            { tag: "span", attrs: { class: "desk-conn-name" }, text: () => {
                              const c = entrySig.get();
                              const d = c.engine === "sqlite" ? c.sqlite_path || "data/app.db" : c.db_name || c.ssh_host || c.engine;
                              return `${c.name} · ${d}`;
                            } },
                          ],
                        },
                      ],
                    },
                    {
                      tag: "section",
                      attrs: { class: "desk-conn-actions" },
                      children: [
                        connectButton(() => connectProfile(entrySig.peek()), {
                          name: () => entrySig.get().name,
                          disabled: isConnected,
                        }),
                        connectionAction("minus", "svgrepo-minus", "Disconnect",
                          () => runConnection(() => disconnectProfile(entrySig.peek())),
                          () => connectionBusy.get() || (!isConnected() && (
                              !store.dbTunnels.get().some((tunnel) => tunnel.tunnel_id === tunnelsByProfile.get(conn.id)?.id)
                            ))),
                        deleteButton,
                        switchConnection(conn, () => connectProfile(entrySig.peek())),
                      ],
                    },
                    { tag: "section", attrs: { class: "desk-conn-confirm-delete", hidden: () => !confirmingDelete(),
                      role: "group", "aria-label": "Delete connection profile" }, children: [
                      { tag: "label", attrs: { class: "desk-conn-confirm-check" }, children: [
                        { tag: "input", attrs: { type: "checkbox", disabled: connectionBusy },
                          on: { change: (event) => deleteConnectionChecked.set(event.target.checked) } },
                        deskConfirmCheckIcon(doc, "#ffffff"),
                        { tag: "span", text: "Confirm deleting connection" },
                      ] },
                      { tag: "button", attrs: { type: "button", class: "grex-button desk-conn-delete-final",
                        disabled: () => !deleteConnectionChecked.get() || connectionBusy.get() },
                      text: "Delete connection", on: { click: async (event) => {
                        if (!confirmingDelete() || !deleteConnectionChecked.peek()) return;
                        const card = event.currentTarget.closest(".desk-db-conn-item");
                        setDeleteConnectionTarget();
                        await runConnection(() => deleteProfile(entrySig.peek()));
                        if (card.isConnected) card.querySelector(".desk-conn-delete-trigger")?.focus();
                        else focusSectionControl("#desk-conn-new-btn");
                      } } },
                      { tag: "button", attrs: { type: "button", class: "grex-button", disabled: connectionBusy },
                        text: "Cancel", on: { click: cancelDelete } },
                    ] },
                  ],
                };
              },
            },
            { document: doc }
          ),
        ],
      },
      { type: "Section", tag: "section", attrs: { id: "desk-conn-profile-popup", class: "desk-conn-profile-popup",
        "data-open": () => String(switcherVisible()), inert: () => !switcherVisible() },
      children: [profileSwitcher] },
      repeat(
        () => store.dbTunnels.get().map((tunnel) => ({ ...tunnel, id: tunnel.tunnel_id })),
        (entry) =>
          paragraph(() => {
            const tunnel = entry.get();
            return `Tunnel ${tunnel.tunnel_id} · ${tunnel.engine} · ${tunnel.local_bind_addr}`;
          }, { class: "desk-muted desk-mono desk-conn-tunnel-summary" }),
        "Active SSH database tunnels"
      ),
    ],
  };


  let pendingTunnel = null;
  function draftOptions(payload) {
    const tunnel = form.tunnel.peek().trim();
    if (pendingTunnel?.id === tunnel && pendingTunnel.key !== JSON.stringify(tunnelConfig(payload))) {
      throw new Error("Close the draft tunnel before using the updated settings.");
    }
    return { saved: Boolean(form.id.peek()), tunnel };
  }

  function setPasswordVisibility(field, toggle, visible) {
    field.setAttribute("type", visible ? "text" : "password");
    toggle.setAttribute("aria-pressed", String(visible));
    toggle.replaceChildren(deskIcon(doc, visible ? "eyeOpen" : "eyeOff",
      visible ? "desk-icon-eye-open" : "desk-icon-eye-off", "18"));
  }

  function hideConnectionPasswords() {
    for (const toggle of doc.querySelectorAll('#desk-db-conn-drawer .desk-password-toggle[aria-pressed="true"]')) {
      setPasswordVisibility(doc.getElementById(toggle.getAttribute("aria-controls")), toggle, false);
    }
  }

  const connectionConfirm = {
    tag: "label",
    attrs: { class: "desk-conn-confirm-check desk-conn-bulk-confirm", hidden: () => !changedFields.get().length },
    children: [
      { tag: "input", attrs: { id: "db-conn-bulk-confirm", type: "checkbox", disabled: connectionBusy,
        "aria-controls": "db-conn-save-btn" },
      on: { change: async ({ target }) => {
        if (!target.checked) return;
        await saveConnectionFields();
        target.checked = false;
        if (connDialogOpen.peek()) {
          focusSectionControl(changedFields.peek().length ? "#db-conn-bulk-confirm" : "#db-conn-close-btn");
        }
      } } },
      deskConfirmCheckIcon(doc, "var(--grex-accent-text)"),
      { tag: "span", attrs: { id: "db-conn-bulk-question" }, text: "Confirm saving changes" },
    ],
  };

  function connectionPicker(name, label, value, items, editor = false) {
    const listId = `${name}-options`;
    const triggerId = `${name}-picker`;
    const opened = () => openConnectionPicker.get() === name;
    const close = (restoreFocus = false) => {
      openConnectionPicker.set(null);
      if (restoreFocus) doc.getElementById(editor ? triggerId : `${name}-input`)?.focus({ preventScroll: true });
    };
    const buttons = () => Array.from(doc.getElementById(listId).querySelectorAll('[role="option"]'));
    const show = (anchorElement, { focusOption = true, last = false, pointer = true } = {}) => {
      if (connectionBusy.peek() || !items().length) return;
      openConnectionPicker.set(name);
      const list = doc.getElementById(listId);
      list.toggleAttribute("data-pointer-input", pointer);
      if (anchorElement.getBoundingClientRect) {
        const drawer = doc.getElementById("desk-db-conn-drawer").getBoundingClientRect();
        const anchor = anchorElement.getBoundingClientRect();
        list.toggleAttribute("data-above", drawer.bottom - anchor.bottom < 180 && anchor.top - drawer.top > 180);
      }
      if (!focusOption) return;
      const options = buttons();
      (last ? options.at(-1) : options.find((option) => option.getAttribute("aria-selected") === "true") || options[0])?.focus();
    };
    const onArrowKey = (event) => {
      if ((event.key !== "ArrowDown" && event.key !== "ArrowUp") || !items().length) return;
      event.preventDefault();
      show(event.currentTarget, { last: event.key === "ArrowUp", pointer: false });
    };
    return {
      fieldAttrs: { "aria-controls": listId },
      fieldEvents: {
        click: ({ currentTarget }) => show(currentTarget, { focusOption: editor }),
        keydown: (event) => {
          if (event.key === "Escape" && opened()) {
            event.preventDefault();
            event.stopPropagation();
            close();
            return;
          }
          onArrowKey(event);
        },
      },
      trigger: {
        tag: "button",
        attrs: { id: triggerId, type: "button", class: "grex-button desk-conn-picker-trigger",
          "aria-label": () => editor ? `${label}: ${items().find((entry) => entry.value === value.get())?.label || ""}` : `Remembered ${label}`,
          "aria-haspopup": "listbox", "aria-expanded": () => String(opened()), "aria-controls": listId,
          disabled: () => connectionBusy.get() || !items().length },
        on: { click: ({ currentTarget, detail }) => opened() ? close() : show(currentTarget, { pointer: detail !== 0 }),
          keydown: onArrowKey },
        children: [deskIcon(doc, "chevronDown", "desk-conn-picker-chevron", "16")],
      },
      list: ForEach({
        items,
        key: (entry) => entry.value,
        render: (entry) => ({
          tag: "button", attrs: { type: "button", role: "option", tabindex: "-1",
            "aria-selected": () => String(value.get() === entry.get().value) },
          text: () => entry.get().label,
          on: { click: () => { value.set(entry.peek().value); close(true); } },
        }),
        parent: {
        tag: "section", attrs: { id: listId, class: "desk-conn-picker-list", role: "listbox", "aria-label": label,
          hidden: () => !opened() },
        on: {
          pointermove: ({ currentTarget }) => currentTarget.setAttribute("data-pointer-input", ""),
          pointerleave: ({ currentTarget }) => currentTarget.setAttribute("data-pointer-input", ""),
          keydown: (event) => {
          const { key } = event;
          if (key === "Escape" || key === "Tab") {
            close(true);
            if (key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
            }
            return;
          }
          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
          event.preventDefault();
          event.currentTarget.removeAttribute("data-pointer-input");
          const options = buttons();
          const index = options.indexOf(doc.activeElement);
          const next = key === "Home" ? 0 : key === "End" ? options.length - 1
            : (index + (key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
          options[next]?.focus();
        } },
        },
      }, { document: doc }),
    };
  }

  function connectionField(name, label, key, { type = "text", history, placeholder, browse, engine = false } = {}) {
    const controlId = `${name}-input`;
    const value = form[key];
    const items = () => {
      const engine = form.engine.get();
      const values = mergedConnections().filter((conn) => conn.engine === engine)
        .map((conn) => conn[profileKeys[key]]).filter(Boolean);
      return [...new Set(values)].slice(0, 25).map((text) => ({ value: text, label: text }));
    };
    const picker = engine || history ? connectionPicker(name, label, value, engine ? () => engines : items, engine) : null;
    const labelText = `Show ${label.toLowerCase()}`;
    const password = type === "password" && {
      tag: "button",
      attrs: { type: "button", class: "grex-button desk-password-toggle", "aria-label": labelText,
        "data-tooltip": labelText, "aria-pressed": "false", "aria-controls": controlId },
      on: { click: ({ currentTarget }) => setPasswordVisibility(doc.getElementById(controlId), currentTarget,
        currentTarget.getAttribute("aria-pressed") !== "true") },
      children: [deskIcon(doc, "eyeOff", "desk-icon-eye-off", "18")],
    };
    const config = input(name, label, engine ? () => engines.find((entry) => entry.value === value.get())?.label || "" : value,
      type, placeholder);
    config.props.inputId = controlId;
    config.props.bare = true;
    config.attrs = { class: "desk-conn-field-value", autocomplete: "off", ...picker?.fieldAttrs };
    config.on = picker?.fieldEvents;
    const field = engine ? {
      tag: "input",
      attrs: { ...config.attrs, id: controlId, type: "text", readonly: true, tabindex: "-1", value: config.props.value },
      on: config.on,
    } : Input(config, { document: doc });
    return { type: "Section", id: name, attrs: { id: name, class: "desk-conn-field-row-control" },
      children: [
        { tag: "label", attrs: { class: "grex-label", for: controlId }, text: label },
        { type: "Section", className: "desk-conn-input-row", children: [
          { type: "Section", className: password ? "desk-conn-input-box desk-conn-password-box" : "desk-conn-input-box", children: [
            field, ...(password ? [password] : []),
            ...(picker ? [picker.trigger, picker.list] : []),
          ] },
          ...(browse ? [button("db-ssh-key-browse", "Browse…", browse, connectionBusy, undefined,
            { "aria-label": "Browse for a private SSH key" })] : []),
        ] },
      ],
    };
  }

  const browseSSHKey = options.browseSSHKey ? () => runConnection(async () => {
    const { path } = await options.browseSSHKey();
    if (path) form.privateKey.set(path);
  }) : null;

  const connectionDialog = Modal({
    id: "desk-db-conn-dialog",
    className: "desk-db-conn-dialog",
    attrs: { id: "desk-db-conn-dialog", "aria-labelledby": "desk-db-conn-dialog-title" },
    props: { open: connDialogOpen },
    children: [
      {
        type: "Section",
        tag: "aside",
        className: "desk-db-conn-drawer",
        attrs: { id: "desk-db-conn-drawer", "aria-labelledby": "desk-db-conn-dialog-title" },
        children: [
          {
            type: "Section",
            tag: "header",
            attrs: { class: "desk-db-section-header" },
            children: [
              {
                tag: "h3",
                attrs: { id: "desk-db-conn-dialog-title", class: "grex-heading" },
                children: [doc.getElementById("desk-db-conn-wordmark")?.content?.firstElementChild?.cloneNode(true) ||
                  { tag: "span", text: "Database Connections" }],
              },
            ],
          },
          connectionsPane,
          { tag: "output", attrs: { class: "grex-text desk-muted", role: "status", hidden: () => !connectionMessage.get() },
            text: connectionMessage },
          { type: "Heading", attrs: { hidden: () => !form.id.get() }, props: { level: 4, text: "Edit Connection" } },
          {
            type: "Section",
            tag: "section",
            attrs: { class: "desk-db-conn-fields", inert: connectionBusy, "aria-label": "Connection settings" },
            children: [
              {
                type: "Tabs",
                id: "desk-db-conn-tabs",
                className: "desk-db-conn-tabs",
                props: {
                  label: "Connection profile tabs",
                  activeId: connectionTab,
                  tabs: [
                    {
                      id: "general",
                      label: "General",
                      content: [
                        controls("General connection settings", [
                          connectionField("db-conn-name", "Connection name", "name", { placeholder: "e.g. Production PostgreSQL" }),
                          connectionField("engine", "Engine", "engine", { engine: true }),
                          connectionRow([
                            connectionField("db-server", "Server", "host", { history: true, placeholder: "127.0.0.1" }),
                            connectionField("db-port", "Port", "port", { history: true, placeholder: "5432" }),
                          ], true),
                          connectionRow([
                            connectionField("db-user", "User", "user", { history: true }),
                            connectionField("db-password", "Password", "password", { type: "password" }),
                          ]),
                          connectionField("db-sqlite-path", "SQLite path relative to workspace or bridge root", "path"),
                          connectionField("db-database", "Default database", "database", { history: true }),
                          { tag: "section", attrs: { class: "desk-db-edit-mode" }, children: [
                            { tag: "label", attrs: { for: "db-conn-edit-ready" }, children: [
                              { tag: "input", attrs: { id: "db-conn-edit-ready", type: "checkbox", checked: editReady,
                                disabled: () => !canSetEditMode() }, on: { change: ({ target }) => setEditMode(target.checked) } },
                              { tag: "span", text: "Edit-ready mode (allow database writes)" },
                            ] },
                            activeConnectionIcon(() => false),
                          ] },
                        ]),
                      ],
                    },
                    {
                      id: "ssh",
                      label: "SSH Tunnel",
                      content: [
                        controls("SSH tunnel settings", [
                          connectionRow([
                            connectionField("db-ssh-host", "SSH host", "sshHost", { history: true }),
                            connectionField("db-ssh-port", "SSH port", "sshPort", { history: true }),
                          ], true),
                          connectionField("db-ssh-user", "SSH login", "sshUser", { history: true }),
                          connectionField("db-ssh-key", "Private key path", "privateKey", { history: true, browse: browseSSHKey }),
                          connectionField("db-ssh-known-hosts", "known_hosts path (optional)", "knownHosts"),
                          connectionField("db-ssh-pin", "SHA-256 fingerprint (optional)", "pin"),
                          paragraph("DataGrab remembers the SSH host key on first use and checks it on reconnect.", { class: "desk-muted" }),
                          connectionField("db-ssh-target-port", "Remote port", "remotePort", { history: true }),
                          button(null, "Open SSH tunnel", () => runConnection(async () => {
                            const conn = readForm();
                            const { tunnel: tunnelID } = draftOptions(conn);
                            const tunnel = await openProfileTunnel(conn, form.id.peek(), tunnelID);
                            pendingTunnel = tunnel;
                            form.tunnel.set(tunnel.id);
                            connectionMessage.set("Opened an SSH tunnel.");
                          }), () => connectionBusy.get() || form.engine.get() === "sqlite"),
                          button(null, "Close this SSH tunnel", () => runConnection(async () => {
                            const id = form.tunnel.peek().trim();
                            await actions.dbTunnelClose({ tunnel_id: id });
                            if (scope.peek()?.target.tunnel_id === id) setScope(null);
                            if (pendingTunnel?.id === id) pendingTunnel = null;
                            form.tunnel.set("");
                            connectionMessage.set("SSH tunnel closed.");
                          }), () => connectionBusy.get() || !form.tunnel.get()),
                        ]),
                      ],
                    },
                    {
                      id: "options",
                      label: "Extended Options",
                      content: [controls("Extended connection options", [
                        connectionField("db-schema", "PostgreSQL schema", "schema", { history: true }),
                        connectionField("db-bridge-bearer", "Gashboard bridge bearer", "bearer", { type: "password" }),
                        connectionField("db-upload-directory", "GrabLab uploads directory on the SSH server", "uploadDirectory",
                          { history: true, placeholder: "/path/to/grablab/uploads" }),
                      ])],
                    },
                  ],
                },
              },
            ],
          },
          {
            type: "Section",
            tag: "footer",
            attrs: { class: "desk-db-dialog-footer" },
            children: [
              connectionConfirm,
              connectButton(() => connectDraft(readForm()), { id: "db-conn-connect-btn" }),
              button("db-conn-test-btn", "Test", () => runConnection(async () => {
                const payload = readForm();
                const { tunnel } = await probeProfile(payload, { ...draftOptions(payload), draft: true });
                if (tunnel?.opened) await actions.dbTunnelClose({ tunnel_id: tunnel.id });
                connectionMessage.set(`Connection test passed for ${payload.name}.`);
              }), connectionBusy, "desk-btn-primary"),
              button("db-conn-save-btn", () => changedFields.get().length ? `Save(${changedFields.get().length})` : "Save",
                () => focusSectionControl("#db-conn-bulk-confirm"),
                () => connectionBusy.get() || !changedFields.get().length, "desk-btn-primary",
                { "aria-describedby": "db-conn-bulk-question" }),
              {
                tag: "button",
                attrs: { id: "db-conn-close-btn", type: "button", class: "grex-button", "aria-label": "Close Database Connections",
                  "data-tooltip": "Close Database Connections" },
                on: { click: () => connDialogOpen.set(false) },
                children: [deskIcon(doc, "minus", "desk-conn-close-icon", "22")],
              },
            ],
          },
        ],
      },
    ],
  }, { document: doc });
  const connectionDrawer = connectionDialog.element.querySelector("#desk-db-conn-drawer");
  const stopDrawerReset = effect(() => {
    if (connDialogOpen.get()) {
      connectionDrawer.scrollTop = 0;
      return;
    }
    hideConnectionPasswords();
    closeProfileSwitcher();
    setDeleteConnectionTarget();
    openConnectionPicker.set(null);
  });
  const stopPickerReset = effect(() => {
    connectionTab.get();
    if (openConnectionPicker.peek()) openConnectionPicker.set(null);
  });
  const stopSwitcherReset = effect(() => {
    if (!canSwitchProfiles()) closeProfileSwitcher();
  });

  const carousel = connectionDialog.element.querySelector("#desk-db-conn-carousel");
  const onCarouselClick = (event) => {
    if (!event.target.closest("button, label, input, .desk-conn-confirm-delete")) toggleProfileSwitcher();
  };
  carousel.addEventListener("click", onCarouselClick);

  const closeOnBackdrop = (event) => {
    if (event.target === connectionDialog.element) connDialogOpen.set(false);
  };
  const closePickerOutside = (event) => {
    const picker = openConnectionPicker.peek();
    if (picker && !event.target.closest(`#${picker}-options, [aria-controls="${picker}-options"]`)) openConnectionPicker.set(null);
  };
  const closeSwitcherOutside = (event) => {
    if (!event.target.closest("#desk-db-conn-carousel, #desk-conn-profile-popup")) closeProfileSwitcher();
    closePickerOutside(event);
  };
  const closeSwitcherOnEscape = (event) => {
    if (event.key !== "Escape" || !switcherVisible()) return;
    event.preventDefault();
    event.stopPropagation();
    closeProfileSwitcher(true);
  };
  connectionDialog.element.addEventListener("click", closeOnBackdrop);
  connectionDialog.element.addEventListener("pointerdown", closeSwitcherOutside);
  connectionDialog.element.addEventListener("focusin", closePickerOutside);
  connectionDialog.element.addEventListener("keydown", closeSwitcherOnEscape, true);

  const addTableTab = { id: "add-table" };
  const duplicateDialog = Modal({
    id: "desk-db-duplicate-dialog",
    className: "desk-menu-dialog",
    attrs: { id: "desk-db-duplicate-dialog", "aria-labelledby": "desk-db-duplicate-title" },
    props: { open: duplicateOpen, onClose: () => duplicateRequest.set(null) },
    children: [
      { tag: "h2", attrs: { id: "desk-db-duplicate-title" },
        text: () => duplicateRequest.get() ? `"${duplicateRequest.get().table.name}" is already open. Open a duplicate tab?` : "" },
      { type: "Stack", tag: "section", className: "desk-duplicate-actions", children: [
        button("db-duplicate-switch-btn", "Switch to Existing", () => resolveDuplicate(false)),
        button("db-duplicate-open-btn", "Open Duplicate Tab", () => resolveDuplicate(true), undefined, "desk-btn-primary"),
      ] },
    ],
  }, { document: doc });
  const documentTabs = ForEach({
    items: () => [...openTabs.get(), addTableTab],
    key: (tab) => tab.id,
    parent: {
      type: "Stack",
      tag: "nav",
      className: "desk-db-open-tabs",
      attrs: { id: "desk-db-open-tabs", "aria-label": "Open tables and queries" },
    },
    render: (entry) => {
      const tab = entry.peek();
      if (tab === addTableTab) return {
        tag: "button",
        attrs: { id: "db-add-table-tab-btn", type: "button", class: "grex-button desk-button-icon",
          ...tablePickerAttrs("#db-add-table-tab-btn") },
        on: { click: () => toggleTablePicker("add", "#db-add-table-tab-btn") },
        children: [deskIcon(doc, "plus", "svgrepo-plus", "24", "none", "0 0 64 64"),
          { tag: "span", text: "Add Table" }],
      };
      const table = tab.selectedTable;
      const suffix = tab.tableOrdinal > 1 ? ` (${tab.tableOrdinal})` : "";
      const name = table ? `${table.name}${suffix}` : `Query #${tab.queryNumber}`;
      const label = table ? `${tableName(table)}${suffix}` : name;
      const isActive = () => currentTab() === tab;
      const icon = table ? createTableIconSlot(doc, win, iconForTab(tab).icon.get, tableBadge, true) : null;
      const selectTab = renderNode({
        tag: "button",
        attrs: { id: `db-document-${tab.id}`, class: `grex-button desk-button-icon${table ? " desk-db-table-tab" : ""}`, type: "button",
          "aria-pressed": () => String(isActive()),
          "aria-keyshortcuts": "Alt+Shift+ArrowLeft Alt+Shift+ArrowRight",
          "aria-controls": () => table && isActive() ? "desk-db-table-picker" : null,
          "aria-expanded": () => table && isActive() ? String(tablePickerTrigger.get() === `#db-document-${tab.id}`) : null,
          "data-tooltip": label },
        on: { click: () => {
          if (table && isActive()) return toggleTablePicker("replace", `#db-document-${tab.id}`);
          closeTablePicker();
          return table ? selectDocument(tab, true) : selectSQLTab(tab);
        } },
        children: [icon ? icon.element : deskIcon(doc, "sqlDocument", "desk-db-sql-icon", "16"), { tag: "span", text: name }],
      }, { document: doc });
      return {
        type: "Section",
        tag: "section",
        attrs: { class: "desk-db-document" },
        children: [
          { element: selectTab.element, dispose() { selectTab.dispose(); icon?.dispose(); } },
          button(null, "×", () => table ? closeDocuments([tab]) : closeSQLTab(tab), undefined, "desk-db-document-close", {
            "aria-label": table ? `Close table ${label}` : `Close ${label}`,
          }),
        ],
      };
    },
  }, { document: doc });
  const tabReorder = enableTabReordering(documentTabs.element, doc, win, (from, to) => {
    const ordered = [...openTabs.peek()];
    const [tab] = ordered.splice(from, 1);
    ordered.splice(to, 0, tab);
    openTabs.set(ordered);
  });
  const stopWatchingTabOrder = effect(() => {
    openTabs.get();
    tabReorder.cancel();
  });
  const documentGroup = {
    type: "Section",
    tag: "section",
    attrs: { class: "desk-db-tab-viewport", hidden: options.detached },
    children: [{
      type: "Section",
      tag: "section",
      attrs: { id: "desk-db-tab-group" },
      children: [
        {
          type: "Section",
          tag: "header",
          attrs: { id: "desk-db-group-header", "aria-label": databaseName },
          children: [
            activeConnectionIcon(() => !scope.get()),
            { tag: "span", text: databaseName, attrs: { class: "desk-db-group-name" } },
            button("desk-db-close-group", "×", closeAllTabs, undefined,
              "desk-db-document-close", { hidden: () => !openTabs.get().length, "aria-label": () => `Close all ${databaseName()} tabs` }),
          ],
        },
        { element: documentTabs.element, dispose() {
          stopWatchingTabOrder();
          tabReorder.dispose();
          documentTabs.dispose();
        } },
      ],
    }],
  };

  let diagramVisited = false;
  let diagramHandle;
  const diagram = repeat(
    () => {
      diagramVisited ||= view.get() === "er";
      const catalog = currentCatalog();
      return diagramVisited && catalog ? [{ id: catalog.id, tables: catalog.tables }] : [];
    },
    (entry) => {
      diagramHandle = createDatabaseDiagram(entry.peek().tables, doc, win, openTable);
      return diagramHandle;
    },
    "Database tables and relationships"
  );

  const contentSlot = doc.createElement("section");
  contentSlot.setAttribute("class", "desk-db-content-slot");

  function disposeTab(tab) {
    tab.query.peek()?.abort();
    tab.rowRequest?.abort();
    const pane = mountedTabs.get(tab);
    if (pane) {
      const diagramPanel = pane.element.querySelector("#db-subpanel-er");
      if (diagram.element.parentNode === diagramPanel) diagramPanel.removeChild(diagram.element);
      pane.dispose();
    }
    mountedTabs.delete(tab);
  }

  const stopMountingTabs = effect(() => {
    const tab = currentTab();
    const viewName = view.get();
    const activeView = viewName === "sql-export" ? "export" : viewName;
    untrack(() => {
      tab.panelView.set(activeView);
      let pane = mountedTabs.get(tab);
      if (!pane) {
        pane = renderNode(renderTab(tab), { document: doc });
        mountedTabs.set(tab, pane);
      }
      if (activeView === "er") {
        const panel = pane.element.querySelector("#db-subpanel-er");
        if (diagram.element.parentNode !== panel) panel.appendChild(diagram.element);
      }
      if (contentSlot.firstChild !== pane.element) {
        stopColumnsAnimation?.();
        contentSlot.replaceChildren(pane.element);
      } else if (activeView !== "data") {
        stopColumnsAnimation?.();
      }
      if (tab.restoreGridScroll && (activeView === "data" || activeView === "sql")) {
        // Let Grex apply the subpanel visibility before restoring the native scroll offset.
        queueMicrotask(() => {
          if (contentSlot.firstChild === pane.element && tab.panelView.peek() === activeView) tab.restoreGridScroll?.();
        });
      }
    });
  });

  const node = {
    type: "Card",
    tag: "section",
    attrs: { id: "desk-db-studio-panel", hidden: () => store.activeStudio.get() !== "database" || store.settingsActive.get(),
      "data-sql-wrap": () => store.dbSQLWrap.get() ? "on" : "off" },
    className: "desk-card desk-db-studio-root",
    children: [
      { type: "Heading", className: "desk-sr-only", props: { level: 3, text: "Visual Database Workbench" } },
      {
        type: "Section",
        tag: "section",
        className: "desk-db-three-pane",
        attrs: {
          "data-inspector-open": () => view.get() !== "structure" && currentTab().inspectorOpen.get() ? "true" : "false",
        },
        children: [documentGroup, toolbar, exportMenu, tablePicker, tableContextMenu, {
          element: contentSlot,
          dispose() {
            stopColumnsAnimation?.();
            doc.removeEventListener("click", onColumnOutsideClick, true);
            doc.removeEventListener("pointerdown", closeTablePickerOnOutsidePress);
            stopMountingTabs();
            for (const tab of mountedTabs.keys()) disposeTab(tab);
            tableIcons.dispose();
            diagram.dispose();
          },
        }],
      },
      { tag: "output", attrs: { id: "desk-db-operation-output", class: "desk-sr-only", "aria-live": "polite" },
        text: () => currentTab().message.get() },
      duplicateDialog,
      {
        element: connectionDialog.element,
        dispose() {
          stopWatchingTunnels();
          stopDrawerReset();
          stopSwitcherReset();
          displayedProfile.dispose();
          changedFields.dispose();
          formValues.dispose();
          stopPollingTunnel();
          if (tunnelPoll !== undefined) win.clearInterval(tunnelPoll);
          connectionDialog.element.removeEventListener("click", closeOnBackdrop);
          connectionDialog.element.removeEventListener("pointerdown", closeSwitcherOutside);
          connectionDialog.element.removeEventListener("focusin", closePickerOutside);
          connectionDialog.element.removeEventListener("keydown", closeSwitcherOnEscape, true);
          carousel.removeEventListener("click", onCarouselClick);
          connectionDialog.dispose();
          stopPickerReset();
          for (const dispose of lockIconDisposers) dispose();
        },
      },
    ],
  };
  return { status, node, commands: {
    openSpreadsheet,
    startupTables: () => store.dbConnectionStatus.get() ? currentCatalog()?.tables ?? null : null,
    hasTable: () => Boolean(activeDocument.get()),
    applyUpload: (name) => {
      const tab = activeDocument.peek();
      if (!tab) throw new Error("Open a table before applying an image.");
      return iconForTab(tab).apply(name);
    },
    forgetUpload: tableIcons.forget,
    mediaTarget: () => {
      const target = scope.get()?.target;
      return editReady.get() && store.dbConnectionStatus.get() && ["sqlite", "postgres", "mariadb"].includes(target?.engine) ? target : null;
    },
    reviewMedia: async (fields) => {
      requireEditReady();
      const tab = activeDocument.peek() || workspace.peek();
      const current = scope.peek();
      if (!current || tab.scope !== current || !store.dbConnectionStatus.peek() ||
          !["sqlite", "postgres", "mariadb"].includes(tab.target?.engine)) {
        throw new Error("Connect to a writable database before saving an image.");
      }
      if (tab.busy.peek() || tab.plan.peek()) throw new Error("Finish the active database operation before reviewing this image.");
      const request = { ...fields, target: tab.target };
      tab.busy.set(true);
      try {
        const plan = await actions.dbMediaPlan(request);
        if (scope.peek() !== current || (activeDocument.peek() || workspace.peek()) !== tab ||
            !store.dbConnectionStatus.peek()) throw new Error("The active database changed. Review the image again.");
        tab.plan.set({ type: "media", plan, request });
        tab.message.set(plan.plain_summary);
        openWriteInspector(tab);
      } finally {
        tab.busy.set(false);
      }
    },
    connected: () => Boolean(store.dbConnectionStatus.get()),
    activeConnection: () => {
      const current = scope.get();
      const name = store.dbConnectionStatus.get();
      if (!current || !name) return null;
      const engine = engines.find(({ value }) => value === current.target.engine)?.label || current.target.engine;
      return { name, database: databaseName(), endpoint: current.host ? `${engine} · ${current.host}` : engine };
    },
    connectionBusy,
    connectionMessage,
    hasTabs: () => Boolean(openTabs.get().length),
    hasActiveTab: () => currentTab() !== workspace.get(),
    openConnections,
    openConnectionProfile: () => {
      if (connectionBusy.peek()) return;
      const profile = mergedConnections().find(({ id }) => id === scope.peek()?.profileId);
      if (profile && form.id.peek() !== profile.id) populateForm(profile);
      connectionTab.set("general");
      openConnections();
    },
    openConnection: (engine) => {
      if (connectionBusy.peek()) return;
      connectionTab.set("general");
      if (engine) {
        populateForm(engine === "sqlite" ? { engine: "sqlite" } : {});
        connectionMessage.set("");
      }
      openConnections();
      doc.querySelector(engine === "sqlite" ? "#db-sqlite-path input" : "#db-conn-name input")?.focus({ preventScroll: true });
    },
    disconnect: () => runConnection(async () => {
      const current = scope.peek();
      if (current) await disconnectProfile({ id: current.profileId, name: databaseName() });
    }),
    newQuery: () => addSQLTab(),
    closeTab: () => {
      const tab = currentTab();
      if (tab.selectedTable) closeDocuments([tab]);
      else if (tab.queryNumber) closeSQLTab(tab);
    },
    closeAllTabs,
    showView,
    revealGridForTour() {
      const previousView = view.peek();
      const tab = columnsTab();
      const columnsWereOpen = tab.columnsOpen.peek();
      batch(() => {
        view.set("data");
        tab.columnsOpen.set(true);
      });
      return () => batch(() => {
        if (view.peek() === "data") view.set(previousView);
        if (!columnsWereOpen) tab.columnsOpen.set(false);
      });
    },
    openAdvancedExport,
    openTablePicker,
    toggleColumns,
    resetColumns: () => {
      stopColumnsAnimation?.();
      for (const tab of tableTabs()) {
        tab.columnsOpen.set(true);
        tab.hiddenColumns.set(new Set());
      }
    },
    inspectSchema: () => loadSchema(currentTab()),
    canRefreshRows,
    refreshRows,
    ensureSchema: () => !currentCatalog() && loadSchema(currentTab()),
    canSave,
    saveChanges,
    canRevert,
    revert,
    redo,
    openSnapshotGuard: () => openWriteInspector(currentTab()),
    editGrid: async (command) => {
      const tab = activeDocument.peek();
      if (!tab || view.peek() !== "data" || !tab.result.peek()) return false;
      if (command === "selectAll") {
        tab.selectGrid.set(true);
        focusSectionControl("#db-subpanel-data .desk-db-grid");
        return true;
      }
      const cell = tab.cell.peek();
      const clipboard = win?.navigator?.clipboard;
      try {
        if (!clipboard) throw new Error("System clipboard is unavailable.");
        if (command === "copy") {
          if (tab.selectGrid.peek()) await clipboard.writeText(tab.copyRows());
          else if (cell) await clipboard.writeText(String(cell.before ?? ""));
          return Boolean(cell || tab.selectGrid.peek());
        }
        if (!editReady.peek() || !cell?.editable || tab.selectGrid.peek() || tab.busy.peek() || tab.plan.peek() || tab.newRow.peek()) return false;
        const value = command === "paste" ? await clipboard.readText() : "";
        if (command === "cut") await clipboard.writeText(String(cell.before ?? ""));
        if (activeDocument.peek() !== tab || cell !== tab.cell.peek() || tab.busy.peek() || tab.plan.peek() || tab.newRow.peek()) return false;
        tab.replacement.set(value);
        openWriteInspector(tab);
        return true;
      } catch (error) {
        tab.message.set(error.message);
        return true;
      }
    },
    connectionProfiles: () => mergedConnections().map(({ id, has_db_password, has_ssh_password, has_bridge_bearer, ...profile }) => profile),
    importProfiles: async (profiles) => {
      const allowed = new Set(Object.keys(sanitizeConnectionForCache({ id: "profile" })));
      for (const key of ["id", "has_db_password", "has_ssh_password", "has_bridge_bearer"]) allowed.delete(key);
      const entries = profiles.map((profile) => {
        if (!profile || !engines.some(({ value }) => value === profile.engine)) throw new Error("Invalid connection engine.");
        return Object.fromEntries(Object.entries(profile).filter(([key, value]) =>
          allowed.has(key) && (key === "ssh_enabled" ? typeof value === "boolean" : typeof value === "string")));
      });
      let saved = 0;
      try {
        for (const profile of entries) {
          if (!await actions.saveDBConnection(profile)) throw new Error("The host could not save this profile.");
          saved++;
        }
        syncLocalCache(mergedConnections());
        return saved;
      } catch (error) {
        throw new Error(`${saved} of ${entries.length} profiles imported. ${error.message}`);
      }
    },
  } };
}
