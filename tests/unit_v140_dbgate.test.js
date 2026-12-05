import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

globalThis.__GROXY_DESK_NO_AUTO_MOUNT__ = true;

import { auditDom } from "../public/grex/grex.js";
import { DESK_ICON_KEYS, DESK_ICON_REGISTRY } from "../public/desk/desk-icons.js";
import { DESK_BUILD_DATE, mountGroxyDeskWorkbench } from "../public/desk/workbench.js";
import { APP_VERSION, createDomShim, openMenuCommand, openPaletteCommand } from "./helpers/dom-shim.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function installMockLocalStorage() {
  const map = new Map();
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(String(k)),
    clear: () => map.clear(),
  };
  return {
    map,
    restore: () => {
      globalThis.localStorage = prev;
    },
  };
}

function setControlValue(el, val) {
  const ctrl = ["input", "textarea"].includes(el.localName) ? el : el.querySelector("input, textarea");
  ctrl.value = val;
  return ctrl.dispatchEvent({ type: "input", target: ctrl });
}

function assertActiveConnectionIcon(lock, editReady, iconClass = "desk-inline-icon") {
  assert.equal(lock.localName, "span");
  assert.equal(lock.getAttribute("data-tooltip"), editReady ? "Edit-ready" : "Read-only");
  assert.equal(lock.hasAttribute("hidden"), false);
  const [svg] = lock.children;
  assert.equal(lock.children.length, 1);
  assert.equal(svg.localName, "svg");
  assert.equal(svg.getAttribute("class"), `grex-icon ${iconClass}`);
  assert.equal(svg.getAttribute("viewBox"), "0 0 32 32");
  assert.equal(svg.getAttribute("width"), "14");
  assert.equal(svg.getAttribute("height"), "14");
  assert.equal(svg.getAttribute("fill"), "currentColor");
  assert.equal(svg.getAttribute("aria-hidden"), "true");
  const [bounds, path] = svg.children;
  assert.equal(svg.children.length, 2);
  assert.equal(bounds.getAttribute("fill"), "none");
  assert.equal(path.localName, "path");
  const expected = DESK_ICON_REGISTRY[editReady ? "padlockUnlocked" : "padlockLocked"].paths[1].attrs.d;
  assert.equal(path.getAttribute("d"), expected);
  assert.equal(path.getAttribute("fill"), "currentColor");
}

test("Detached spreadsheet uses the active tunnel and sorts exact wire values", async () => {
  const { document } = createDomShim("dark");
  const root = document.createElement("section");
  document.body.appendChild(root);
  const spreadsheet = { conn: "profile-1", db: "library", table: "books", schema: "inventory", tunnel: "existing-tunnel" };
  const target = { connection_id: "profile-1", engine: "postgres", db_name: "library", db_user: "reader",
    schema_name: "inventory", tunnel_id: "existing-tunnel" };
  const columns = [{ name: "id", type: "bigint" }, { name: "amount", type: "numeric" },
    { name: "published", type: "timestamptz" }, { name: "code", type: "text" }];
  const rows = [
    { id: "9007199254740993", amount: "20.0000000000000000001", published: "2026-01-02T00:00:00.000000002Z", code: "2" },
    { id: "9007199254740992", amount: "20", published: "2026-01-02T02:00:00.000000001+02:00", code: "10" },
    { id: "8", amount: null, published: null, code: null },
    { id: "9", amount: "-7e+40", published: "2026-01-01T18:00:00-05:00", code: "02" },
  ];
  let receive;
  let results = { columns, rows };
  let pendingRefresh;
  const sent = [];
  const loaded = [];
  const webview = {
    addEventListener: (_, listener) => { receive = listener; },
    removeEventListener() {},
    postMessage: (raw) => sent.push(JSON.parse(raw)),
  };
  const apiClient = {
    hasSession: () => true,
    setSession: (session) => assert.equal(session.bearerToken, "fixture-bearer"),
    dbConnectionsList: async () => ({ connections: [{ id: "profile-1", engine: "postgres", db_name: "library",
      name: "Library", db_user: "reader", schema_name: "public" }] }),
    dbSchema: async (received) => {
      assert.deepEqual(received, target);
      return { tables: [{ name: "books", schema: "inventory", columns }] };
    },
    dbRows: async ({ target: received, table }) => {
      loaded.push(table);
      assert.deepEqual(received, target);
      assert.equal(table, "books");
      if (pendingRefresh) await pendingRefresh;
      return results;
    },
  };
  const mounted = mountGroxyDeskWorkbench(root, { document, apiClient, window: {
    location: { search: "?detached=1&conn=profile-1&db=library&table=books" }, chrome: { webview },
  } });
  try {
    assert.deepEqual(sent, [{ type: "groxy-desk-ready" }]);
    await receive({ data: JSON.stringify({ type: "groxy-desk-session", spreadsheet, bearer_token: "fixture-bearer" }) });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(root.querySelector("h1").textContent, "books");
    assert.equal(root.querySelector("#db-undock-table-btn"), null);
    const grid = root.querySelector(".desk-db-grid");
    assert.deepEqual(loaded, ["books"], root.textContent);
    assert.ok(grid, root.textContent);
    const [, id, amount, published, code] = grid.querySelectorAll(".desk-grid-header-row th");
    assert.equal(grid.querySelector(".desk-grid-header-row button"), null);
    const sortButtons = grid.querySelectorAll(".desk-col-filter-wrap .desk-col-sort-btn");
    for (const control of sortButtons) {
      assert.equal(control.parentNode.localName, "span");
      assert.equal(control.parentNode.children[0].getAttribute("type"), "search");
    }
    const visibleIds = () => root.querySelector(".desk-db-grid tbody").children.map((row) => row.children[1].textContent);
    const ascending = ["9", "9007199254740992", "9007199254740993", "8"];
    const descending = ["9007199254740993", "9007199254740992", "9", "8"];
    assert.equal(id.getAttribute("aria-sort"), "ascending");
    assert.equal(sortButtons[0].getAttribute("data-sort"), "desc");
    assert.deepEqual(visibleIds(), ["8", ...ascending.slice(0, 3)]);
    await sortButtons[0].click();
    assert.equal(id.getAttribute("aria-sort"), "ascending");
    assert.equal(sortButtons[0].getAttribute("data-sort"), "desc");
    await sortButtons[0].click();
    assert.equal(id.getAttribute("aria-sort"), "descending");
    assert.equal(sortButtons[0].getAttribute("data-sort"), "asc");
    assert.deepEqual(visibleIds(), [...ascending.slice(0, 3).reverse(), "8"]);
    for (const [index, header] of [amount, published, code].entries()) {
      const indicator = sortButtons[index + 1];
      assert.equal(indicator.getAttribute("data-sort"), "desc");
      assert.equal(indicator.hasAttribute("data-sort-active"), false);
      assert.ok(indicator.querySelector("path.desk-col-sort-up"));
      assert.ok(indicator.querySelector("path.desk-col-sort-down"));
      await header.click();
      assert.equal(header.getAttribute("aria-sort"), "ascending");
      assert.equal(indicator.getAttribute("data-sort"), "desc");
      assert.equal(indicator.hasAttribute("data-sort-active"), true);
      assert.deepEqual(visibleIds(), ascending);
      await indicator.click();
      assert.equal(header.getAttribute("aria-sort"), "descending");
      assert.equal(indicator.getAttribute("data-sort"), "asc");
      assert.deepEqual(visibleIds(), descending);
    }
    assert.equal(id.hasAttribute("aria-sort"), false);
    assert.equal(rows[0].amount, "20.0000000000000000001");
    await root.querySelector('.desk-db-column-option button[aria-label="code"]').click();
    results = {
      columns: [...columns, { name: "note", type: "text" }],
      rows: [...rows, { id: "10", amount: "0", published: null, code: "Zebra", note: "new row" }],
    };
    const refreshButton = root.querySelector("#db-refresh-btn");
    await refreshButton.click();
    assert.deepEqual(loaded, ["books", "books"]);
    assert.deepEqual(visibleIds(), ["10", ...descending]);
    const refreshedGrid = root.querySelector(".desk-db-grid");
    const [, , , , refreshedCode, note] = refreshedGrid.querySelectorAll(".desk-grid-header-row th");
    assert.equal(note.querySelector(".desk-col-name").textContent, "note");
    assert.equal(refreshedCode.getAttribute("aria-sort"), "descending");
    assert.equal(refreshedCode.hasAttribute("data-column-highlight"), true);
    let failRefresh;
    pendingRefresh = new Promise((_, reject) => { failRefresh = reject; });
    const reload = refreshButton.click();
    assert.equal(refreshButton.getAttribute("aria-busy"), "true");
    assert.equal(root.querySelector(".desk-db-grid"), refreshedGrid);
    failRefresh(new Error("Fixture refresh failure"));
    await reload;
    assert.equal(refreshButton.getAttribute("aria-busy"), "false");
    assert.equal(root.querySelector(".desk-db-grid"), refreshedGrid);
    assert.deepEqual(visibleIds(), ["10", ...descending]);
    assert.doesNotMatch(root.textContent, /Fixture refresh failure/);
    const css = (await import("node:fs")).readFileSync(new URL("../public/desk/desk.css", import.meta.url), "utf8");
    assert.match(css, /\[data-sort="asc"\] \.desk-col-sort-up,\s*\.desk-col-sort-btn\[data-sort="desc"\] \.desk-col-sort-down\s*\{\s*opacity: 1;/);
    assert.match(css, /\.desk-col-sort-btn\s*\{[^}]*position: absolute;[^}]*inset-inline-end: 1px;/);
    assert.match(css, /\.desk-col-filter\s*\{[^}]*padding-inline-end: calc\(var\(--desk-filter-sort-width\) \+ 3px\);/);
    const redock = root.querySelector("#db-redock-table-btn");
    assert.equal(redock.querySelector("svg"), null);
    assert.equal(redock.textContent, "Re-dock");
    await redock.click();
    assert.deepEqual(sent.at(-1), { type: "win_redock_table" });
  } finally {
    mounted.dispose();
  }
});

test("Connection drawer, table documents, and the guarded Database Studio", async () => {
  const storageHook = installMockLocalStorage();
  try {
    const shim = createDomShim("dark");
    const root = shim.document.createElement("section");
    root.setAttribute("id", "desk-root");
    shim.document.body.appendChild(root);

    let savedConnections = [];
    let tunnels = [];
    let blockRows;
    let blockQuery;
    let blockSchema;
    let booksTotal = "2";
    let emptySchema = false;
    let failSchema = false;
    let failTunnel = false;
    const calls = {
      tunnelOpen: [],
      tunnelClose: [],
      schema: [],
      saves: [],
      rows: [],
      queries: [],
      deletedIds: [],
      mediaPlans: [],
      mediaWrites: [],
    };
    const image = { name: "review.png", byte_size: "128", sha256: "e".repeat(64) };

    const mockApi = {
      hasSession: () => true,
      getTheme: async () => ({ theme: "dark" }),
      workspaceTree: async () => ({ entries: [] }),
      listWorkers: async () => ({ workers: [] }),
      groxySnapshots: async () => ({ snapshots: [] }),
      mcpTools: async () => ({ tools: [] }),
      studioDesignSystem: async () => ({ style_packs: [], blueprints: [] }),
      fleetNodes: async () => ({ nodes: [] }),
      authorOllamaStatus: async () => ({ ok: true, running: false }),
      listUploads: async () => [image],
      dbMediaPlan: async (request) => {
        calls.mediaPlans.push(request);
        return { approval_token: "approved-media", plain_summary: "Save review.png with a verified snapshot." };
      },
      dbMediaApply: async (request) => {
        calls.mediaWrites.push(request);
        return { snapshot_id: "media-snapshot", affected_rows: "1" };
      },
      dbTunnels: async () => ({ tunnels }),
      dbConnectionsList: async () => ({ ok: true, connections: savedConnections }),
      dbConnectionSave: async (payload) => {
        calls.saves.push(payload);
        const prior = savedConnections.find((connection) => connection.id === payload.id);
        if (payload.fields && prior) payload = { ...prior, ...payload };
        const view = {
          id: payload.id || "conn-pg-1",
          name: payload.name,
          engine: payload.engine,
          sqlite_path: payload.sqlite_path || "",
          db_host: payload.db_host || "127.0.0.1",
          db_port: payload.db_port || "",
          db_user: payload.db_user || "",
          db_name: payload.db_name || "",
          schema_name: payload.schema_name || "public",
          has_db_password: Boolean(payload.db_password || payload.has_db_password),
          db_password_masked: payload.db_password || payload.has_db_password ? "********" : "",
          has_bridge_bearer: Boolean(payload.bridge_bearer),
          ssh_enabled: Boolean(payload.ssh_enabled),
          ssh_host: payload.ssh_host || "",
          ssh_port: payload.ssh_port || "22",
          ssh_user: payload.ssh_user || "",
          ssh_private_key_path: payload.ssh_private_key_path || "",
          known_hosts_path: payload.known_hosts_path || "",
          pinned_fingerprint: payload.pinned_fingerprint || "",
          remote_db_port: payload.remote_db_port || "",
          has_ssh_password: Boolean(payload.ssh_password || payload.has_ssh_password),
        };
        savedConnections = [...savedConnections.filter((c) => c.id !== view.id), view];
        return { ok: true, connection: view, connections: savedConnections };
      },
      dbConnectionConnect: async (payload) => {
        const { tunnel } = payload.engine === "sqlite" ? {} : await mockApi.dbTunnelOpen(payload);
        try {
          const schema = await mockApi.dbSchema({ ...payload, tunnel_id: tunnel?.tunnel_id });
          const saved = await mockApi.dbConnectionSave(payload);
          return { ...saved, schema, tunnel };
        } catch (error) {
          if (tunnel) await mockApi.dbTunnelClose({ tunnel_id: tunnel.tunnel_id });
          throw error;
        }
      },
      dbConnectionDelete: async (id) => {
        calls.deletedIds.push(id);
        savedConnections = savedConnections.filter((c) => c.id !== id);
        return { ok: true, deleted: true, id, connections: savedConnections };
      },
      dbTunnelOpen: async (payload) => {
        calls.tunnelOpen.push(payload);
        if (failTunnel) throw new Error("Pinned SSH dial failed");
        const tunnel = {
            tunnel_id: "tun-" + calls.tunnelOpen.length,
            engine: payload.engine,
            ssh_host: payload.ssh_host,
            pinned_fingerprint: payload.pinned_fingerprint,
            local_bind_addr: "127.0.0.1:15432",
            remote_target: "127.0.0.1:5432",
        };
        tunnels = [...tunnels, tunnel];
        return { ok: true, tunnel };
      },
      dbTunnelClose: async (payload) => {
        calls.tunnelClose.push(payload);
        tunnels = tunnels.filter((tunnel) => tunnel.tunnel_id !== payload.tunnel_id);
        return { ok: true, closed: true };
      },
      dbSchema: async (target) => {
        calls.schema.push(target);
        if (blockSchema) await blockSchema;
        if (failSchema) throw new Error("Database unreachable");
        return {
          ok: true,
          engine: target.engine,
          tables: emptySchema ? [] : [
            { name: "Zebra", schema: target.schema_name || "main", columns: [{ name: "entry_id", type: "integer" }],
              foreign_keys: [{ column: "entry_id", ref_table: "books", ref_column: "id" }] },
            {
              schema: target.schema_name || "main",
              name: "books",
              row_count: "2",
              columns: [
                { name: "id", type: "bigint", primary_key: true, nullable: false },
                { name: "title", type: "varchar(128)", primary_key: false, nullable: false },
                { name: "price", type: "DECIMAL(10,2)", primary_key: false, nullable: false },
              ],
              foreign_keys: [],
              indexes: ["books_pkey"],
              primary_key: { name: "books_pkey", columns: ["id"] },
              unique_constraints: [{ name: "books_title_key", columns: ["title"] }],
            },
            { name: "authors", schema: target.schema_name || "main", columns: [] },
          ],
          views: [{ name: "active_books" }],
          triggers: [{ name: "books_updated_trig" }],
        };
      },
      dbRows: async (payload) => {
        calls.rows.push(payload);
        if (blockRows) await blockRows;
        return {
          ok: true,
          table: payload.table,
          page: "1",
          limit: payload.limit,
          ...(payload.preview ? {} : { total_pages: "1", total_rows: payload.table === "books" ? booksTotal : "1" }),
          columns: [
            { name: "id", type: "bigint" },
            { name: "title", type: "varchar(128)" },
            { name: "price", type: "DECIMAL(10,2)" },
          ],
          rows: payload.table === "authors" ? [{ id: "9007199254740993", title: "River James", price: null }] : [
            { id: "1", title: "Clockwork Harbor", price: "19.99" },
            { id: "2", title: "Lantern Foundry", price: "24.50" },
          ],
        };
      },
      dbQuery: async (payload, signal) => {
        calls.queries.push({ payload, signal });
        if (blockQuery) await blockQuery;
        return { columns: [{ name: "id" }], rows: [{ id: "9007199254740993" }], row_count: "1" };
      },
    };

    const downloads = [];
    const createElement = shim.document.createElement.bind(shim.document);
    shim.document.createElement = (name) => {
      const element = createElement(name);
      if (name === "a") {
        element.click = () => { downloads.at(-1).name = element.getAttribute("download"); };
      }
      return element;
    };
    const copied = [], openedEditors = [], richClipboard = [];
    const win = { localStorage: globalThis.localStorage, Blob, setTimeout() {},
      ClipboardItem: class { constructor(formats) { this.formats = formats; } },
      open(url) { openedEditors.push(url); },
      navigator: { clipboard: { writeText: async (value) => { copied.push(value); },
        write: async (items) => { richClipboard.push(...items); } } },
      URL: { createObjectURL(blob) { downloads.push({ blob }); return "blob:export"; } },
      IntersectionObserver: class { observe() {} disconnect() {} },
      matchMedia: (query) => ({ matches: query === "(prefers-reduced-motion: no-preference)" }) };
    const mounted = mountGroxyDeskWorkbench(root, {
      document: shim.document,
      window: win,
      apiClient: mockApi,
      initialStudio: "database",
      autoHydrate: false,
    });
    await mounted.hydrateWorkspace();

    const columnHeadings = () => root.querySelectorAll("#desk-db-columns-pane h5").map((heading) => heading.textContent);
    assert.deepEqual(columnHeadings(), ["NONE"]);

    // The Add Table dropdown and the connection drawer have separate controls.
    const picker = root.querySelector("#desk-db-table-picker");
    const pickerTable = (title) => picker.querySelectorAll(".desk-tree-item").find((button) => button.getAttribute("data-tooltip") === title);
    const pickerButton = root.querySelector("#db-add-table-tab-btn");
    assert.equal(root.querySelector(".desk-db-panel-header"), null);
    assert.equal(root.querySelector("#desk-panel-database").getAttribute("aria-label"), "Database Studio");
    const statusBar = root.querySelector("#desk-status-bar");
    assert.equal(root.querySelector("#desk-heading-database"), null);
    const activeTableTab = () => root.querySelector('#desk-db-open-tabs .desk-db-table-tab[aria-pressed="true"]');
    const [connectionPill] = statusBar.querySelectorAll(".desk-status-pill");
    const footerPower = connectionPill.querySelector("svg.desk-icon-power");
    const footerMode = connectionPill.querySelector('[role="img"]');
    assert.deepEqual(statusBar.querySelectorAll("button").map((button) => button.id), ["desk-status-db"]);
    assert.equal(statusBar.querySelector("#desk-db-column-picker-menu"), null);
    assert.equal(connectionPill.getAttribute("data-connected"), "false");
    assert.equal(statusBar.getAttribute("data-connected"), "false");
    assert.equal(footerMode.hasAttribute("hidden"), true);
    assert.deepEqual(footerPower.children.map((part) => part.localName), ["title", "path", "line"]);
    assert.equal(connectionPill.querySelector('[aria-live="polite"]').textContent, "Disconnected");
    assert.equal(pickerButton.textContent, "Add Table");
    const plus = pickerButton.querySelector("svg.svgrepo-plus");
    assert.equal(plus.getAttribute("viewBox"), "0 0 64 64");
    assert.equal(plus.getAttribute("width"), "24");
    assert.equal(plus.getAttribute("height"), "24");
    assert.deepEqual(plus.children.map((part) => part.localName), ["circle", "line", "line"]);
    assert.equal(pickerButton.getAttribute("aria-controls"), picker.id);
    assert.equal(picker.hasAttribute("hidden"), true);
    assert.equal(root.querySelector(".desk-db-schema-pane"), null);
    const dialog = root.querySelector("#desk-db-conn-dialog");
    assert.ok(dialog, "Missing <dialog id='desk-db-conn-dialog'>");
    const drawer = dialog.querySelector("#desk-db-conn-drawer");
    assert.equal(drawer.localName, "aside");
    const title = drawer.querySelector("#desk-db-conn-dialog-title");
    assert.equal(title.localName, "h3");
    assert.equal(title.parentNode.className, "grex-section desk-db-section-header");
    assert.equal(title.children.length, 1);
    assert.equal(title.textContent, "Database Connections");
    const closeConnections = drawer.querySelector("#db-conn-close-btn");
    assert.deepEqual(title.parentNode.children, [title]);
    assert.equal(closeConnections.textContent, "");
    assert.equal(closeConnections.getAttribute("aria-label"), "Close Database Connections");
    assert.equal(closeConnections.getAttribute("data-tooltip"), "Close Database Connections");
    assert.ok(closeConnections.querySelector("svg.desk-conn-close-icon path"));
    assert.equal(drawer.querySelector('p[role="status"]'), null);
    assert.equal(drawer.querySelector("output").hasAttribute("hidden"), true);
    assert.equal(drawer.querySelector("#db-conn-prev, #db-conn-next"), null);
    assert.ok(drawer.querySelectorAll("h4").every((heading) => heading.textContent !== "Saved Connections"));
    assert.ok(drawer.querySelectorAll("h4").every((heading) => heading.textContent !== "New Connection"));
    assert.deepEqual(drawer.querySelector(".desk-db-dialog-footer").children.filter(({ localName }) => localName === "button")
      .map((button) => button.querySelector("span")?.textContent ?? button.textContent),
      ["Connect", "Test", "Save", ""]);
    assert.ok(drawer.querySelector(".desk-conn-action-btn svg.desk-icon-bot path"));
    const powerLine = drawer.querySelector("#db-conn-connect-btn svg.desk-icon-power line");
    assert.equal(powerLine.style.getPropertyValue("stroke"), "currentColor");
    assert.equal(powerLine.style.getPropertyValue("stroke-width"), "55px");
    for (const [first, second] of [["db-server", "db-port"], ["db-user", "db-password"],
      ["db-ssh-host", "db-ssh-port"]]) {
      assert.equal(drawer.querySelector(`#${first}`).closest(".desk-conn-field-row"),
        drawer.querySelector(`#${second}`).closest(".desk-conn-field-row"));
    }
    assert.equal(Boolean(dialog.open), false);
    for (const pill of [connectionPill]) {
      assert.equal(pill.getAttribute("aria-controls"), drawer.id);
      assert.equal(pill.getAttribute("aria-haspopup"), "dialog");
      pill.focus();
      await pill.click();
      assert.equal(dialog.open, true);
      assert.equal(shim.document.activeElement.closest("#desk-db-conn-dialog"), dialog);
      const password = drawer.querySelector("#db-password-input");
      const showPassword = drawer.querySelector('button[aria-controls="db-password-input"]');
      const hiddenIcon = showPassword.querySelector("svg.desk-icon-eye-off");
      assert.ok(hiddenIcon);
      assert.ok(DESK_ICON_KEYS.includes("eyeOff"));
      assert.equal(showPassword.parentNode, password.closest(".desk-conn-input-box"));
      await showPassword.click();
      assert.equal(password.getAttribute("type"), "text");
      assert.equal(showPassword.getAttribute("aria-pressed"), "true");
      assert.equal(showPassword.querySelector("svg.desk-icon-eye-off"), null);
      assert.ok(showPassword.querySelector("svg.desk-icon-eye-open"));
      assert.ok(DESK_ICON_KEYS.includes("eyeOpen"));
      await drawer.querySelector("#db-conn-close-btn").click();
      assert.equal(password.getAttribute("type"), "password");
      assert.equal(showPassword.getAttribute("aria-pressed"), "false");
      assert.ok(showPassword.querySelector("svg.desk-icon-eye-off"));
      assert.equal(shim.document.activeElement, pill);
    }
    assert.equal(picker.querySelector("#db-ssh-host"), null);
    assert.equal(picker.querySelector("#db-password"), null);
    for (const preservedId of [
      "db-conn-name",
      "db-server",
      "db-port",
      "db-user",
      "db-password",
      "db-database",
      "db-schema",
      "db-sqlite-path",
      "db-bridge-bearer",
      "db-ssh-host",
      "db-ssh-port",
      "db-ssh-user",
      "db-ssh-key",
      "db-ssh-known-hosts",
      "db-ssh-pin",
      "db-ssh-target-port",
    ]) {
      assert.ok(dialog.querySelector(`#${preservedId}`), `Missing #${preservedId} inside #desk-db-conn-dialog`);
    }
    assert.equal(dialog.querySelector("#db-ssh-password, #db-tunnel-id"), null);

    // 2. Right inspector starts collapsed by default
    const inspector = () => root.querySelector("#desk-db-inspector");
    assert.equal(inspector().getAttribute("data-collapsed"), "true");
    assert.equal(inspector().getAttribute("aria-hidden"), "true");

    // 3. Open the drawer from File and save the profile without caching secrets.
    const newConnection = root.querySelector("#db-new-conn-btn");
    const fileMenu = root.querySelector("#desk-menu-file");
    const openConnections = async () => {
      await fileMenu.click();
      await newConnection.click();
    };
    assert.equal(newConnection.getAttribute("aria-haspopup"), "dialog");
    assert.equal(newConnection.getAttribute("aria-controls"), drawer.id);
    assert.ok(picker.querySelector(".desk-search-control #desk-db-object-filter"));
    const [searchLock, searchIcon] = picker.querySelector(".desk-db-search-mark").children;
    assert.equal(searchLock.hasAttribute("hidden"), true);
    assert.equal(searchIcon.hasAttribute("hidden"), false);
    await openConnections();
    assert.equal(dialog.open, true);
    assert.equal(shim.document.activeElement.getAttribute("name"), "db-conn-name");
    drawer.scrollTop = 120;
    await dialog.dispatchEvent({ type: "keydown", key: "Escape" });
    assert.equal(Boolean(dialog.open), false);
    assert.equal(shim.document.activeElement, fileMenu);
    await openConnections();
    assert.equal(drawer.scrollTop, 0);
    await dialog.dispatchEvent({ type: "click", target: dialog });
    assert.equal(Boolean(dialog.open), false);
    await openConnections();
    assert.equal(root.querySelector('#desk-status-db [aria-live="polite"]').textContent, "Disconnected");

    await setControlValue(dialog.querySelector("#db-conn-name"), "Prod Postgres");
    const enginePicker = dialog.querySelector("#engine-picker");
    const engineInput = dialog.querySelector("#engine-input");
    assert.equal(engineInput.hasAttribute("readonly"), true);
    await engineInput.click();
    assert.equal(enginePicker.getAttribute("aria-expanded"), "true");
    const postgres = dialog.querySelectorAll('#engine-options [role="option"]')
      .find((option) => option.textContent.startsWith("PostgreSQL"));
    await postgres.click();
    assert.equal(shim.document.activeElement, enginePicker);
    assert.equal(postgres.getAttribute("aria-selected"), "true");
    assert.equal(engineInput.value, "PostgreSQL over SSH");
    await setControlValue(dialog.querySelector("#db-server"), "127.0.0.1");
    await setControlValue(dialog.querySelector("#db-port"), "5432");
    await setControlValue(dialog.querySelector("#db-user"), "app_user");
    await setControlValue(dialog.querySelector("#db-password"), "secret-db-pass-123");
    await setControlValue(dialog.querySelector("#db-database"), "grablab");
    await setControlValue(dialog.querySelector("#db-ssh-host"), "203.0.113.10");
    await setControlValue(dialog.querySelector("#db-ssh-user"), "deploy");
    await setControlValue(dialog.querySelector("#db-ssh-pin"), "SHA256:testPinnedFingerprintValue123456");
    await setControlValue(dialog.querySelector("#db-ssh-target-port"), "5432");

    const save = dialog.querySelector("#db-conn-save-btn");
    assert.equal(save.textContent, "Save(10)");
    const initialSaveCount = calls.saves.length;
    assert.equal(dialog.querySelector('.desk-conn-input-box input[type="checkbox"]'), null);
    const bulkConfirm = dialog.querySelector("#db-conn-bulk-confirm");
    await save.click();
    assert.equal(shim.document.activeElement, bulkConfirm);
    assert.equal(bulkConfirm.parentNode.querySelector("span").textContent, "Confirm saving changes");
    assert.equal(calls.saves.length, initialSaveCount);
    bulkConfirm.checked = true;
    await bulkConfirm.dispatchEvent({ type: "change", target: bulkConfirm });
    assert.equal(save.textContent, "Save");
    assert.equal(save.hasAttribute("disabled"), true);
    assert.equal(calls.saves.length, initialSaveCount + 1);
    assert.equal(calls.saves.at(-1).name, "Prod Postgres");
    assert.equal(calls.saves.at(-1).ssh_host, "203.0.113.10");
    assert.equal(savedConnections.at(-1).engine, "postgres");
    const sshHost = dialog.querySelector("#db-ssh-host input");
    assert.equal(sshHost.hasAttribute("list"), false);
    sshHost.focus();
    await sshHost.click();
    assert.equal(dialog.querySelector("#db-ssh-host-picker").getAttribute("aria-expanded"), "true");
    assert.equal(shim.document.activeElement, sshHost);
    assert.deepEqual(dialog.querySelectorAll('#db-ssh-host-options [role="option"]').map((option) => option.textContent),
      ["203.0.113.10"]);
    await dialog.querySelector("#db-conn-close-btn").click();
    assert.equal(Boolean(dialog.open), false);

    const cachedRaw = storageHook.map.get("groxy_desk_db_connections") || "";
    assert.equal(cachedRaw.includes("Prod Postgres"), true);
    assert.equal(cachedRaw.includes("secret-db-pass-123"), false, "localStorage must NEVER store db_password");

    // 4. 1-click saved connection opens pinned SSH tunnel and loads schema tree
    await openConnections();
    const connBtn = root.querySelector("#desk-db-conn-carousel .desk-conn-connect-cta");
    assert.ok(connBtn, JSON.stringify(root.querySelectorAll("#desk-db-connections-list button")
      .map((el) => [el.textContent, el.className])));
    assert.equal(connBtn.querySelector("span").textContent, "Connect");
    assert.equal(drawer.querySelector(".desk-conn-engine"), null);
    let releaseSchema;
    blockSchema = new Promise((resolve) => { releaseSchema = resolve; });
    const connecting = connBtn.click();
    assert.equal(connBtn.querySelector("span").textContent, "Connecting...");
    assert.equal(connBtn.getAttribute("aria-busy"), "true");
    assert.match(connBtn.className, /\bis-connecting\b/);
    assert.ok(connBtn.hasAttribute("disabled"));
    await connBtn.click();
    releaseSchema();
    blockSchema = null;
    await new Promise(setImmediate);
    assert.match(connBtn.className, /\bis-connection-complete\b/,
      drawer.querySelector("output.desk-muted")?.textContent);
    assert.equal(dialog.open, true);
    await connecting;
    assert.equal(Boolean(dialog.open), false);
    assert.equal(connBtn.querySelector("span").textContent, "Connect");
    assert.equal(connBtn.getAttribute("aria-busy"), "false");
    assert.doesNotMatch(connBtn.className, /\bis-connecting\b/);
    assert.equal(calls.tunnelOpen.length, 1);
    assert.equal(calls.schema.length, 1);
    assert.equal(statusBar.getAttribute("data-connected"), "true");
    const activeAuthors = activeTableTab();
    await activeAuthors.click();
    assert.equal(picker.getAttribute("data-mode"), "replace");
    assert.equal(shim.document.activeElement.id, "desk-db-object-filter");
    await picker.dispatchEvent({ type: "keydown", key: "Escape", stopPropagation() {} });
    assert.equal(shim.document.activeElement, activeAuthors);
    assert.equal(root.querySelector('#desk-status-db [aria-live="polite"]').textContent, "Connected: Prod Postgres");
    assert.equal(connectionPill.getAttribute("data-connected"), "true");
    assert.equal(footerMode.getAttribute("aria-label"), "Read-only");
    assertActiveConnectionIcon(searchLock, false);
    assert.equal(root.querySelector("#db-new-row-btn").hasAttribute("disabled"), true);
    await openConnections();
    const connectionTabs = drawer.querySelectorAll('[role="tab"]');
    assert.deepEqual(connectionTabs.map((tab) => tab.textContent), ["General", "SSH Tunnel", "Extended Options"]);
    const editReady = drawer.querySelector("#db-conn-edit-ready");
    assert.equal(editReady.closest('[role="tabpanel"]').id, "desk-db-conn-tabs-panel-general");
    const editMode = editReady.closest(".desk-db-edit-mode");
    assert.equal(editMode.parentNode.children.at(-2).id, "db-database");
    assert.equal(editMode.parentNode.children.at(-1), editMode);
    assert.equal(editReady.closest('[role="tabpanel"]').hasAttribute("hidden"), false);
    for (const checked of [true, false, true]) {
      editReady.checked = checked;
      await editReady.dispatchEvent({ type: "change", target: editReady });
      assertActiveConnectionIcon(searchLock, checked);
      assert.equal(footerMode.getAttribute("aria-label"), checked ? "Edit-ready" : "Read-only");
    }
    await drawer.querySelector("#db-conn-close-btn").click();
    assert.deepEqual(picker.querySelectorAll(".desk-db-picker-name").map((name) => name.textContent), ["authors", "books", "Zebra"]);
    assert.equal(root.querySelector('#desk-db-open-tabs button[aria-pressed="true"]').textContent, "authors");
    assert.deepEqual(calls.rows.map(({ table }) => table), ["authors"]);
    assert.match(root.querySelector("#db-subpanel-data").textContent, /9007199254740993/);
    assert.equal(drawer.querySelector("output").hasAttribute("hidden"), true);
    await root.querySelectorAll("#desk-db-open-tabs button")
      .find((button) => button.getAttribute("aria-label") === "Close table authors").click();
    calls.rows.length = 0;

    assert.equal(picker.querySelector(".desk-db-connections-pane"), null);
    assertActiveConnectionIcon(searchLock, true);
    assert.equal(searchIcon.hasAttribute("hidden"), true);
    assert.equal(picker.querySelector(".desk-db-search-mark img"), null);
    assert.ok(drawer.querySelector(".desk-db-connections-pane"));
    assert.equal(statusBar.hasAttribute("hidden"), false);
    const toolbar = root.querySelector("#desk-db-subtabs");
    assert.equal(toolbar.localName, "section");
    assert.equal(toolbar.className, "grex-section desk-db-subtabs");
    assert.deepEqual(toolbar.children.filter((control) => !control.hasAttribute("hidden")).map((control) => control.id), [
      "desk-rail-collapse-btn", "desk-db-view-tabs", "db-subtab-export", "db-new-row-btn", "db-undo-btn", "db-undock-table-btn", "db-redo-btn", "db-refresh-btn",
    ]);
    assert.deepEqual(Array.from(pickerButton.children, (child) => child.localName), ["svg", "span"]);
    const viewTabs = root.querySelector("#desk-db-view-tabs");
    assert.equal(viewTabs.localName, "nav");
    assert.equal(viewTabs.className, "grex-stack desk-db-view-tabs");
    assert.equal(viewTabs.getAttribute("role"), "tablist");
    assert.equal(viewTabs.getAttribute("aria-label"), "Database Center Sub-Views");
    assert.equal(viewTabs.getAttribute("data-grex-id"), "desk-db-view-tabs");
    assert.deepEqual(Array.from(viewTabs.children, (tab) => [
      tab.id, tab.textContent, tab.getAttribute("aria-selected"), tab.getAttribute("aria-controls"),
    ]), [
      ["db-toggle-structure-btn", "Structure", "false", "db-subpanel-structure"],
      ["db-subtab-sql", "SQL", "false", "db-subpanel-sql"],
      ["db-subtab-er", "Diagram", "false", "db-subpanel-er"],
    ]);
    const tableViewToggle = root.querySelector("#db-toggle-structure-btn");
    assert.equal(tableViewToggle.getAttribute("aria-label"), "Table structure");
    assert.equal(tableViewToggle.hasAttribute("disabled"), true);
    for (const [id, label, iconClass, registryKey] of [
      ["db-toggle-structure-btn", "Structure", "desk-icon-structure-brick", "structureBrick"],
      ["db-subtab-sql", "SQL", "desk-icon-sql", "sql"],
      ["db-subtab-er", "Diagram", "desk-icon-diagram", "diagram"],
      ["db-subtab-export", "Export", "desk-icon-export", "export"],
    ]) {
      const tab = root.querySelector(`#${id}`);
      assert.deepEqual(Array.from(tab.children, (child) => child.localName), ["span", "svg"]);
      assert.equal(tab.children[0].textContent, label);
      assert.ok(DESK_ICON_KEYS.includes(registryKey));
      assert.ok(tab.children[1].getAttribute("class").split(" ").includes(iconClass));
      if (id === "db-toggle-structure-btn") {
        const bricks = tab.children[1].querySelectorAll("rect");
        assert.equal(bricks.length, 5);
        assert.ok(bricks.every((brick) => brick.getAttribute("fill") === "currentColor"));
        assert.equal(tab.children[1].querySelector("path"), null);
      } else {
        assert.ok(tab.children[1].querySelector("path"));
      }
    }
    const deskCss = fs.readFileSync(path.join(repoRoot, "public", "desk", "desk.css"), "utf8");
    const subtabSvgRule = deskCss.match(/\.desk-db-subtabs button svg\.grex-icon\s*\{([^}]+)\}/);
    assert.ok(subtabSvgRule, "Missing .desk-db-subtabs button svg.grex-icon rule");
    assert.match(subtabSvgRule[1], /width:\s*1[56]px;\s*height:\s*1[56]px;/);
    const statusSpanRule = deskCss.match(/span\.grex-text\.statusbar-submitted-rows-dynamic-span\s*\{([^}]+)\}/);
    assert.ok(statusSpanRule, "Missing span.grex-text.statusbar-submitted-rows-dynamic-span rule");
    assert.match(statusSpanRule[1], /margin-right:\s*24px;/);
    const refreshRows = await openPaletteCommand(root, "Refresh Table Rows");
    assert.equal(refreshRows.hasAttribute("disabled"), true);
    await root.querySelector('[data-grex-id="desk-menu-dialog"]').children.at(-1).click();
    assert.equal(root.querySelector("#desk-db-open-tabs").children.at(-1), pickerButton);

    // 5. Choosing a table from the header immediately opens its Data grid.
    await pickerButton.click();
    assert.equal(pickerButton.getAttribute("aria-expanded"), "true");
    assert.equal(shim.document.activeElement.id, "desk-db-object-filter");
    const tableBtn = pickerTable("books");
    assert.ok(tableBtn, "Expected clickable books table button");
    assert.equal(tableBtn.getAttribute("data-tooltip"), "books");
    let returnRows;
    blockRows = new Promise((resolve) => { returnRows = resolve; });
    const schemaReads = calls.schema.length;
    const started = performance.now();
    const opening = tableBtn.click();
    const openedIn = performance.now() - started;
    assert.equal(picker.hasAttribute("hidden"), true);
    assert.equal(pickerButton.getAttribute("aria-expanded"), "false");
    assert.equal(shim.document.activeElement, pickerButton);
    const optimisticGrid = root.querySelector("#db-subpanel-data .desk-grid-table");
    assert.ok(openedIn < 16, `Optimistic tab and headers took ${openedIn.toFixed(2)} ms`);
    assert.equal(root.querySelector(".desk-db-tab-viewport").hasAttribute("hidden"), false);
    assert.equal(root.querySelector("#desk-db-open-tabs .desk-db-table-tab").textContent, "books");
    assert.match(optimisticGrid.querySelector("thead").textContent, /varchar\(128\)/);
    assert.equal(optimisticGrid.querySelector("tbody").children.length, 0);
    const columnsPane = root.querySelector("#desk-db-columns-pane");
    assert.equal(columnsPane.localName, "aside");
    assert.equal(columnsPane.className, "grex-section");
    assert.deepEqual(Array.from(columnsPane.children, (child) => child.localName),
      ["h5", "section", "button", "input", "output"]);
    assert.deepEqual(columnHeadings(), ["BOOKS"]);
    const [, columnLists] = columnsPane.children;
    const visibility = columnLists.querySelector(".desk-db-column-list");
    assert.equal(visibility.getAttribute("aria-label"), "Column visibility");
    assert.equal(visibility.className, "grex-section desk-db-column-list");
    assert.equal(visibility.querySelectorAll(".desk-db-column-option").length, 3);
    assert.equal(visibility.querySelectorAll("[title], [data-tooltip]").length, 0);
    assert.ok(visibility.querySelectorAll('input[type="checkbox"]').every((item) => item.getAttribute("aria-label")));
    assert.equal(columnsPane.querySelector("#db-multi-filter"), null);
    assert.equal(columnsPane.querySelector("#db-column-search"), null);
    assert.equal(calls.schema.length, schemaReads);
    assert.equal(calls.rows[0].preview, true);
    assert.equal(calls.rows[0].page, "1");
    assert.equal(calls.rows[0].limit, "100");
    assert.equal(calls.rows[0].table, "books");
    assert.equal(calls.rows[0].target.schema_name, "public");
    returnRows();
    await opening;
    blockRows = null;
    assert.equal(calls.rows.length, 1);
    const rowStatus = root.querySelector(".desk-db-subtabs .statusbar-submitted-rows-dynamic-span");
    const toolbarChildren = Array.from(rowStatus.parentNode.children);
    assert.equal(toolbarChildren[toolbarChildren.indexOf(rowStatus) - 1].id, "desk-rail-collapse-btn");
    assert.equal(rowStatus.textContent, "LOADED 2 SUBMITTED ROWS");
    assert.equal(refreshRows.hasAttribute("aria-disabled"), false);
    const groupHeader = root.querySelector("#desk-db-group-header");
    assert.equal(groupHeader.localName, "header");
    const [lock, groupName, closeGroup] = groupHeader.children;
    assert.equal(groupHeader.children.length, 3);
    assertActiveConnectionIcon(lock, true);
    assert.equal(groupName.textContent, "grablab");
    assert.equal(closeGroup.id, "desk-db-close-group");
    assert.equal(closeGroup.textContent, "×");
    assert.deepEqual(groupHeader.querySelectorAll("button"), [closeGroup]);
    await groupHeader.click();
    assert.equal(picker.hasAttribute("hidden"), true);

    const activeBooks = root.querySelector('#desk-db-open-tabs button[aria-pressed="true"]');
    const iconHeading = columnsPane.querySelector("#db-table-icon-trigger");
    const iconPicker = columnsPane.querySelector("#db-table-icon-file-input");
    const resetIcon = columnsPane.querySelector("#db-table-icon-clear");
    assert.equal(iconHeading, columnsPane.children[0]);
    assert.equal(iconHeading.getAttribute("role"), "button");
    assert.equal(iconHeading.getAttribute("tabindex"), "0");
    assert.equal(iconPicker.getAttribute("type"), "file");
    assert.equal(iconPicker.hasAttribute("hidden"), true);
    let pickerOpens = 0;
    iconPicker.addEventListener("click", () => { pickerOpens++; });
    await iconHeading.click();
    await iconHeading.dispatchEvent({ type: "keydown", key: "Enter" });
    await iconHeading.dispatchEvent({ type: "keydown", key: " " });
    assert.equal(pickerOpens, 3);
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=";
    iconPicker.files = [new File([Buffer.from(png, "base64")], "book.png")];
    await iconPicker.dispatchEvent({ type: "change" });
    assert.equal(iconHeading.querySelector("img").getAttribute("src"), `data:image/png;base64,${png}`);
    assert.equal(activeBooks.querySelector("img").getAttribute("src"), iconHeading.querySelector("img").getAttribute("src"));
    assert.equal(resetIcon.hasAttribute("hidden"), false);
    const iconKey = `datagrab_table_icon:${JSON.stringify([savedConnections[0].id, "public", "books"])}`;
    assert.ok(storageHook.map.has(iconKey));
    iconPicker.files = [new File(["unsupported file"], "book.png")];
    await iconPicker.dispatchEvent({ type: "change" });
    assert.equal(iconHeading.querySelector("img").getAttribute("src"), `data:image/png;base64,${png}`);
    assert.equal(columnsPane.querySelector(".desk-db-table-icon-error").hasAttribute("hidden"), false);
    await resetIcon.click();
    assert.equal(shim.document.activeElement, iconHeading);
    assert.equal(storageHook.map.has(iconKey), false);
    assert.equal(activeBooks.querySelector("img"), null);
    assert.equal(activeBooks.getAttribute("aria-controls"), picker.id);
    await activeBooks.click();
    assert.equal(picker.getAttribute("data-mode"), "replace");
    assert.equal(activeBooks.getAttribute("aria-expanded"), "true");
    assert.equal(pickerButton.getAttribute("aria-expanded"), "false");
    await picker.dispatchEvent({ type: "keydown", key: "Escape", stopPropagation() {} });
    assert.equal(shim.document.activeElement, activeBooks);
    await activeBooks.click();
    await tableBtn.click();
    assert.equal(picker.hasAttribute("hidden"), true);
    assert.equal(activeBooks.getAttribute("aria-expanded"), "false");
    assert.equal(root.querySelector("#desk-db-duplicate-dialog").open, true);
    await root.querySelector("#db-duplicate-switch-btn").click();
    assert.equal(shim.document.activeElement.id, activeBooks.id);
    assert.equal(calls.rows.length, 1, "Switching to the existing table preserves its document");

    const dataSubpanel = root.querySelector("#db-subpanel-data");
    const structureSubpanel = root.querySelector("#db-subpanel-structure");
    const sqlSubpanel = root.querySelector("#db-subpanel-sql");
    const erSubpanel = root.querySelector("#db-subpanel-er");
    const exportSubpanel = root.querySelector("#db-subpanel-export");
    assert.equal(dataSubpanel.hasAttribute("hidden"), false);
    assert.equal(structureSubpanel.hasAttribute("hidden"), true);
    assert.equal(sqlSubpanel.hasAttribute("hidden"), true);
    assert.equal(erSubpanel.hasAttribute("hidden"), true);
    assert.equal(exportSubpanel.hasAttribute("hidden"), true);
    const exportTrigger = root.querySelector("#db-subtab-export");
    assert.deepEqual(exportTrigger.children.map((child) => child.localName), ["span", "svg"]);
    assert.equal(exportTrigger.textContent, "Export");
    assert.ok(exportTrigger.querySelector("path"));
    const exportMenu = root.querySelector("#desk-db-export-menu");
    const exportActions = exportMenu.querySelectorAll('[role="menuitem"]');
    assert.equal(root.querySelector("#db-share-btn"), null);
    assert.equal(exportTrigger.getAttribute("aria-haspopup"), "menu");
    assert.equal(exportTrigger.getAttribute("aria-expanded"), "false");
    assert.equal(exportMenu.getAttribute("role"), "menu");
    const exportCases = [
      ["JSON", "json", /"price": "24\.50"/],
      ["JSON lines/NDJSON", "ndjson", /^\{"id":"1"[^\n]*\}\n\{"id":"2"/],
      ["SQL", "sql", /INSERT INTO "public"\."books".*VALUES.*24\.50/],
      ["CSV file", "csv", /id,title,price\r\n1,Clockwork Harbor,19\.99/],
      ["CSV file (semicolon separated)", "csv", /id;title;price\r\n1;Clockwork Harbor;19\.99/],
      ["CSV file for MS Excel", "csv", /id,title,price\r\n1,Clockwork Harbor,19\.99/],
      ["TSV file (tab separated)", "tsv", /id\ttitle\tprice\r\n1\tClockwork Harbor\t19\.99/],
      ["MS Excel", "xls", /<Data ss:Type="String" xml:space="preserve">24\.50<\/Data>/],
      ["XML file", "xml", /<column name="price">24\.50<\/column>/],
    ];
    assert.deepEqual(exportActions.map((button) => button.textContent),
      ["Google Sheets", "Google Docs", ...exportCases.map(([label]) => label)]);
    await exportTrigger.click();
    assert.equal(shim.document.activeElement, exportActions[0]);
    assert.equal(exportTrigger.getAttribute("aria-expanded"), "true");
    await exportMenu.dispatchEvent({ type: "keydown", key: "Escape", preventDefault() {}, stopPropagation() {} });
    assert.equal(shim.document.activeElement, exportTrigger);
    assert.equal(exportMenu.hasAttribute("hidden"), true);
    await exportTrigger.click();
    await shim.document.dispatchEvent({ type: "pointerdown", target: toolbar });
    assert.equal(exportMenu.hasAttribute("hidden"), true);
    await exportTrigger.click();
    await exportActions[0].click();
    assert.match(copied.pop(), /id\ttitle\tprice\r\n1\tClockwork Harbor\t19\.99/);
    await exportTrigger.click();
    await exportActions[1].click();
    assert.match(await richClipboard[0].formats["text/html"].text(), /<table.*<td>Clockwork Harbor<\/td>/s);
    assert.deepEqual(openedEditors, ["https://docs.google.com/spreadsheets/create?title=books",
      "https://docs.google.com/document/create?title=books"]);
    for (const [index, [label, extension, content]] of exportCases.entries()) {
      await exportTrigger.click();
      await exportActions[index + 2].click();
      assert.equal(exportMenu.hasAttribute("hidden"), true);
      const { name, blob } = downloads.at(-1);
      assert.equal(name, `books.${extension}`);
      assert.match(await blob.text(), content, label);
      if (label === "CSV file for MS Excel") {
        assert.deepEqual([...new Uint8Array(await blob.arrayBuffer()).slice(0, 3)], [0xef, 0xbb, 0xbf]);
      }
    }

    const gridTable = dataSubpanel.querySelector(".desk-grid-table");
    assert.equal(gridTable, optimisticGrid);
    assert.ok(gridTable, "Expected .desk-grid-table inside #db-subpanel-data");
    assert.equal(gridTable.querySelectorAll("tbody td[title], tbody td[data-tooltip], tbody td [title], tbody td [data-tooltip]").length, 0);
    assert.equal(gridTable.textContent.includes("varchar(128)"), true);
    assert.equal(gridTable.textContent.includes("DECIMAL(10,2)"), true);
    assert.equal(gridTable.textContent.includes("Clockwork Harbor"), true);
    assert.equal(gridTable.textContent.includes("Lantern Foundry"), true);
    const undock = toolbar.querySelector("#db-undock-table-btn");
    assert.equal(toolbar.children.indexOf(undock), toolbar.children.indexOf(toolbar.querySelector("#db-undo-btn")) + 1);
    assert.equal(toolbar.children.indexOf(toolbar.querySelector("#db-redo-btn")), toolbar.children.indexOf(undock) + 1);
    assert.equal(undock.getAttribute("aria-label"), "Undock view");
    assert.equal(undock.querySelector("svg").getAttribute("class"), "grex-icon desk-inline-icon desk-icon-undock");
    assert.ok(DESK_ICON_KEYS.includes("undock"));

    const priceVisibility = columnsPane.querySelectorAll('input[type="checkbox"]')
      .find((input) => input.getAttribute("aria-label") === "Show column price");
    priceVisibility.checked = false;
    await priceVisibility.dispatchEvent({ type: "change", target: priceVisibility });
    const priceHeader = gridTable.querySelectorAll("th").find((cell) => cell.textContent.includes("DECIMAL(10,2)"));
    const priceCells = gridTable.querySelectorAll("td").filter((cell) => /^(19\.99|24\.50)$/.test(cell.textContent));
    assert.equal(priceHeader.hasAttribute("hidden"), true);
    assert.equal(priceCells.length, 2);
    assert.ok(priceCells.every((cell) => cell.hasAttribute("hidden")));
    priceVisibility.checked = true;
    await priceVisibility.dispatchEvent({ type: "change", target: priceVisibility });
    const priceLabel = columnsPane.querySelector('button[aria-label="price"]');

    const viewport = dataSubpanel.querySelector(".desk-db-grid");
    viewport.clientWidth = 300;
    viewport.getBoundingClientRect = () => ({ left: 0 });
    gridTable.querySelector(".desk-grid-gutter").offsetWidth = 28;
    priceHeader.getBoundingClientRect = () => ({ left: 400, right: 500 });
    const scrolls = [];
    viewport.scrollBy = (options) => scrolls.push(options);
    await priceLabel.click();
    assert.equal(priceLabel.getAttribute("aria-pressed"), "true");
    assert.equal(priceHeader.hasAttribute("hidden"), false);
    assert.ok(priceHeader.hasAttribute("data-column-highlight"));
    assert.deepEqual(gridTable.querySelectorAll("td[data-column-highlight]").map((cell) => cell.textContent).filter(Boolean),
      ["19.99", "24.50"]);
    assert.deepEqual(scrolls, [{ left: 372, behavior: "smooth" }]);
    await shim.document.dispatchEvent({ type: "click", target: gridTable });
    assert.equal(priceLabel.getAttribute("aria-pressed"), "false");
    assert.equal(gridTable.querySelectorAll("[data-column-highlight]").length, 0);

    for (const target of [columnsPane, priceVisibility, gridTable]) {
      await priceLabel.click();
      await shim.document.dispatchEvent({ type: "click", target: priceLabel.querySelector("span") });
      assert.equal(priceLabel.getAttribute("aria-pressed"), "true");
      assert.ok(priceHeader.hasAttribute("data-column-highlight"));
      const highlightedValues = gridTable.querySelectorAll("td[data-column-highlight]")
        .map((cell) => cell.textContent).filter(Boolean);
      assert.deepEqual(highlightedValues, ["19.99", "24.50"]);
      await shim.document.dispatchEvent({ type: "click", target });
      assert.equal(columnsPane.querySelectorAll('button[aria-pressed="true"]').length, 0);
      assert.equal(gridTable.querySelectorAll("[data-column-highlight]").length, 0);
    }

    const collapse = root.querySelector("#desk-rail-collapse-btn");
    assert.equal(collapse.getAttribute("aria-controls"), columnsPane.id);
    assert.equal(collapse.getAttribute("aria-expanded"), "true");
    assert.equal(collapse.getAttribute("aria-pressed"), "true");
    await collapse.click();
    assert.equal(columnsPane.hasAttribute("hidden"), true);
    assert.equal(columnsPane.hasAttribute("inert"), true);
    assert.equal(collapse.getAttribute("aria-expanded"), "false");
    assert.equal(collapse.getAttribute("aria-pressed"), "false");
    await collapse.click();
    assert.equal(columnsPane.hasAttribute("hidden"), false);
    assert.equal(columnsPane.hasAttribute("inert"), false);
    await (await openMenuCommand(root, "view", "Toggle Columns Pane")).click();
    assert.equal(collapse.getAttribute("aria-expanded"), "false");
    await (await openMenuCommand(root, "view", "Toggle Columns Pane")).click();
    assert.equal(columnsPane.hasAttribute("hidden"), false);
    assert.equal(collapse.getAttribute("aria-expanded"), "true");
    assert.equal(shim.document.activeElement, columnsPane.querySelector('input[type="checkbox"]'));
    assert.equal(columnsPane.hasAttribute("data-animating"), false);

    const undo = root.querySelector("#db-undo-btn");
    const redo = root.querySelector("#db-redo-btn");
    const refreshButton = root.querySelector("#db-refresh-btn");
    const newRow = root.querySelector("#db-new-row-btn");
    const historyStart = toolbar.children.indexOf(newRow);
    assert.deepEqual(toolbar.children.slice(historyStart, historyStart + 5), [newRow, undo, undock, redo, refreshButton]);
    assert.equal(refreshButton.getAttribute("aria-label"), "Refresh table data");
    assert.equal(refreshButton.getAttribute("data-tooltip"), "Refresh table data");
    const refreshIcon = refreshButton.querySelector("svg");
    assert.ok(DESK_ICON_KEYS.includes("refreshThin"));
    for (const [name, value] of Object.entries({ class: "grex-icon desk-icon-refresh-thin", viewBox: "0 0 24 24", width: "22", height: "22",
      fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) {
      assert.equal(refreshIcon.getAttribute(name), value);
    }
    for (const [button, label, shortcut, iconClass, registryKey] of [
      [undo, "Undo", "Ctrl+Z", "desk-icon-undo", "undo"],
      [redo, "Redo", "Ctrl+Y", "desk-icon-redo", "redo"],
    ]) {
      assert.equal(button.textContent, "");
      assert.equal(button.getAttribute("aria-label"), label);
      assert.equal(button.getAttribute("data-tooltip"), `${label} (${shortcut})`);
      assert.ok(DESK_ICON_KEYS.includes(registryKey));
      const icon = button.querySelector("svg");
      assert.equal(icon.getAttribute("class"), `grex-icon ${iconClass}`);
      assert.equal(icon.getAttribute("viewBox"), "0 0 24 24");
      assert.equal(icon.getAttribute("width"), "22");
      assert.equal(icon.getAttribute("height"), "22");
      assert.equal(icon.getAttribute("stroke-width"), "2.1");
      assert.equal(icon.querySelectorAll("path").length, 2);
    }
    assert.equal(undo.hasAttribute("disabled"), true);
    assert.equal(redo.hasAttribute("disabled"), true);
    await newRow.click();
    const newRowGroup = gridTable.querySelector(".desk-grid-new-row").parentNode;
    assert.equal(newRowGroup.hasAttribute("hidden"), false);
    assert.equal(undo.hasAttribute("disabled"), false);
    await undo.click();
    assert.equal(newRowGroup.hasAttribute("hidden"), true);
    assert.equal(redo.hasAttribute("disabled"), false);
    await redo.click();
    assert.equal(newRowGroup.hasAttribute("hidden"), false);
    assert.equal(redo.hasAttribute("disabled"), true);
    await undo.click();

    // 6. Per-column live filter input filters rows in real time
    const titleFilter = gridTable
      .querySelectorAll("input")
      .find((el) => el.getAttribute("aria-label") === "Filter column title");
    assert.ok(titleFilter, "Expected per-column live filter input for title");
    assert.equal(titleFilter.getAttribute("placeholder"), " ");
    await setControlValue(titleFilter, "Lantern");
    const tbodyText = gridTable.querySelector("tbody").textContent;
    assert.equal(tbodyText.includes("Lantern Foundry"), true);
    assert.equal(tbodyText.includes("Clockwork Harbor"), false);

    // Clear filter and click editable cell -> inspector slides open with exact ADR-025c value
    await setControlValue(titleFilter, "");
    const priceCellBtn = gridTable.querySelectorAll(".desk-grid-cell-btn").find((b) => b.textContent === "19.99");
    assert.ok(priceCellBtn, "Expected editable price cell button");
    await priceCellBtn.click();
    assert.equal(gridTable.querySelectorAll(".is-active-edit-row").length, 0);
    assert.equal(inspector().getAttribute("data-collapsed"), "false");
    assert.equal(root.querySelector("#desk-db-inspector-table").textContent, "table - books");
    assert.equal(root.querySelector("#desk-db-inspector-value").textContent, "column - price");
    assert.equal(root.querySelector(".desk-db-cell-preview").textContent, "current value - 19.99");
    assert.equal(root.querySelector("#db-cell-value input").value, "19.99");

    await root.querySelector("#db-inspector-close-btn").click();
    assert.equal(inspector().getAttribute("data-collapsed"), "true");
    assert.equal(gridTable.querySelectorAll(".is-active-edit-row").length, 0);

    // 7. Clicking Write SQL / Snapshot Guard opens inspector
    const saveChanges = await openMenuCommand(root, "file", "Save Changes");
    await saveChanges.click();
    assert.equal(root.querySelector("#desk-db-inspector").hasAttribute("hidden"), false);
    await root.querySelector("#db-inspector-close-btn").click();
    assert.equal(root.querySelector("#desk-db-inspector").hasAttribute("hidden"), true);
    const reviewEdit = inspector().querySelectorAll("button").find((button) => button.textContent === "Review cell change");
    assert.equal(reviewEdit.hasAttribute("disabled"), false);

    // 8. Structure and Data swap mounted panels without any database requests.
    const rail = root.querySelector("#desk-activity-rail");
    const subtabRequests = [calls.rows.length, calls.schema.length, calls.tunnelOpen.length];
    const diagramTab = root.querySelector("#db-subtab-er");
    await diagramTab.click();
    assert.equal(diagramTab.getAttribute("aria-selected"), "true");
    assert.equal(dataSubpanel.hasAttribute("hidden"), true);
    assert.equal(erSubpanel.hasAttribute("hidden"), false);
    assert.equal(erSubpanel.querySelector("#desk-er-title-1").textContent, "books");

    await diagramTab.click();
    assert.equal(dataSubpanel.hasAttribute("hidden"), false);
    assert.equal(diagramTab.getAttribute("aria-selected"), "false");
    assert.equal(tableViewToggle.textContent, "Structure");
    assert.ok(tableViewToggle.querySelector("svg"));
    assert.equal(tableViewToggle.getAttribute("aria-label"), "Table structure");
    assert.equal(dataSubpanel.querySelector("#db-page-num"), null);
    assert.equal(dataSubpanel.querySelector("#db-limit-num"), null);
    assert.equal(structureSubpanel.querySelector("details"), null);
    const primaryKey = structureSubpanel.querySelector('[aria-label="Primary Key"] table');
    await tableViewToggle.click();
    assert.equal(structureSubpanel.hasAttribute("hidden"), false);
    assert.equal(tableViewToggle.getAttribute("aria-selected"), "true");
    assert.equal(tableViewToggle.getAttribute("aria-controls"), "db-subpanel-structure");
    assert.match(structureSubpanel.textContent, /NameNullabilityData TypeDefault Value/);
    assert.match(structureSubpanel.textContent, /Primary Key.*books_pkey.*id/);
    assert.match(structureSubpanel.textContent, /Indexes/);
    assert.match(structureSubpanel.textContent, /Unique Constraints.*books_title_key.*title/);
    assert.match(structureSubpanel.textContent, /Dependencies/);
    await tableViewToggle.click();
    assert.equal(tableViewToggle.getAttribute("aria-selected"), "false");
    assert.equal(root.querySelector("#db-subpanel-data .desk-grid-table"), gridTable);
    await tableViewToggle.click();
    assert.equal(structureSubpanel.querySelector('[aria-label="Primary Key"] table'), primaryKey);
    const sqlTab = root.querySelector("#db-subtab-sql");
    await sqlTab.click();
    assert.equal(root.querySelector("#db-subpanel-sql").hasAttribute("hidden"), false);
    assert.equal(sqlTab.getAttribute("aria-selected"), "true");
    await sqlTab.click();
    assert.equal(sqlTab.getAttribute("aria-selected"), "false");
    assert.equal(dataSubpanel.hasAttribute("hidden"), false);
    await sqlTab.click();
    const queryButton = (number) => root.querySelector(`#db-document-query-${number}`);
    const editor = () => root.querySelector("#db-ro-sql textarea");
    const openDocuments = () => root.querySelectorAll("#desk-db-open-tabs .desk-db-document").length;
    const documentCount = openDocuments();
    assert.equal(queryButton(1), null);
    assert.equal(activeBooks.getAttribute("aria-pressed"), "true");
    assert.match(editor().value, /FROM "public"\."books"/);
    await setControlValue(editor(), `select "id", 'from', 9007199254740993 from "books"\nwhere "id" = 1`);
    const queryPanel = root.querySelector("#db-subpanel-sql");
    const sqlToolbar = queryPanel.querySelector(".desk-sql-toolbar");
    const findSQLButton = (name) => queryPanel.querySelectorAll(".desk-sql-toolbar button").find((button) => button.textContent === name);
    assert.deepEqual(sqlToolbar.querySelectorAll("button").map((button) => button.textContent),
      ["▶ Execute", "× Kill", "Format code", "CREATE TABLE", "SELECT", "INSERT", "UPDATE", "DELETE"]);
    const actionTabs = sqlToolbar.querySelectorAll('[role="tablist"] [role="tab"]');
    assert.equal(actionTabs.length, 5);
    assert.equal(findSQLButton("SELECT").getAttribute("aria-selected"), "true");
    await findSQLButton("Format code").click();
    assert.match(editor().value, /^SELECT "id", 'from', 9007199254740993\nFROM "books"\nWHERE "id" = 1$/);
    assert.deepEqual(queryPanel.querySelectorAll(".desk-sql-line").map((line) => line.getAttribute("data-line-number")),
      ["1", "2", "3"]);
    assert.deepEqual(queryPanel.querySelectorAll(".desk-sql-keyword").map((span) => span.textContent), ["SELECT", "FROM", "WHERE"]);
    assert.equal(queryPanel.querySelector(".desk-sql-number").textContent, "9007199254740993");
    assert.equal(queryPanel.querySelector(".desk-sql-identifier").textContent, '"id"');
    assert.equal(queryPanel.querySelector(".desk-sql-string").textContent, "'from'");

    await findSQLButton("▶ Execute").click();
    assert.equal(calls.queries[0].payload.unlimited_rows, undefined);
    assert.equal(calls.queries[0].payload.target.schema_name, "public");
    assert.equal(queryPanel.querySelector("tbody").textContent.includes("9007199254740993"), true);
    await exportTrigger.click();
    await exportActions.find((action) => action.textContent === "JSON lines/NDJSON").click();
    assert.equal(downloads.at(-1).name, "query_results.ndjson");
    assert.equal(await downloads.at(-1).blob.text(), '{"id":"9007199254740993"}\n');
    await shim.document.dispatchEvent({ type: "keydown", key: "e", ctrlKey: true, preventDefault() {} });
    assert.equal(root.querySelector("#db-subpanel-export").hasAttribute("hidden"), false);
    assert.equal(activeBooks.getAttribute("aria-pressed"), "true");
    await root.querySelector("#db-subtab-sql").click();
    assert.equal(queryPanel.hasAttribute("hidden"), false);
    const rowLimit = sqlToolbar.querySelector("select");
    rowLimit.value = "unlimited";
    await rowLimit.dispatchEvent({ type: "change", target: rowLimit });
    let releaseQuery;
    blockQuery = new Promise((resolve) => { releaseQuery = resolve; });
    const running = findSQLButton("▶ Execute").click();
    assert.equal(findSQLButton("× Kill").hasAttribute("disabled"), false);
    assert.equal(calls.queries[1].payload.unlimited_rows, true);
    await findSQLButton("× Kill").click();
    assert.equal(calls.queries[1].signal.aborted, true);
    releaseQuery();
    await running;
    blockQuery = null;
    assert.equal(root.querySelector("#desk-db-operation-output").textContent, "Query canceled.");

    await findSQLButton("SELECT").dispatchEvent({ type: "keydown", key: "ArrowRight" });
    assert.equal(shim.document.activeElement, findSQLButton("INSERT"));
    for (const [action, prefix] of [
      ["CREATE TABLE", "CREATE TABLE"], ["SELECT", "SELECT"], ["INSERT", "INSERT INTO"],
      ["UPDATE", "UPDATE"], ["DELETE", "DELETE FROM"],
    ]) {
      await findSQLButton(action).click();
      assert.ok(editor().value.startsWith(prefix));
      assert.match(editor().value, /"public"\."books"/);
      assert.deepEqual(actionTabs.filter((tab) => tab.getAttribute("aria-selected") === "true"), [findSQLButton(action)]);
      assert.equal(openDocuments(), documentCount);
    }
    assert.equal(queryButton(1), null);
    await root.querySelector("#db-query-btn").click();
    assert.equal(calls.queries.length, 2);
    assert.equal(root.querySelector("#db-mutate-sql textarea").value, editor().value);
    assert.equal(root.querySelector(".desk-sql-toolbar select").value, "unlimited");
    assert.equal(root.querySelector("#db-subpanel-sql tbody").textContent.includes("9007199254740993"), true);
    await sqlTab.click();
    assert.equal(root.querySelector("#db-subpanel-data .desk-grid-table"), gridTable);
    assert.equal(root.querySelector(".desk-db-subtabs"), toolbar);
    assert.deepEqual([calls.rows.length, calls.schema.length, calls.tunnelOpen.length], subtabRequests);
    await setControlValue(titleFilter, "Lantern");

    const aboutCommand = root.querySelector("#desk-menu-about");
    const about = root.querySelector("#desk-about-dialog");
    assert.equal(about.localName, "dialog");
    assert.equal(about.firstChild.localName, "header");
    assert.equal(about.children.at(-1).localName, "footer");
    const credits = about.querySelector(".desk-about-credits");
    assert.match(credits.textContent, /ADR-025c.*GROXY-SAFE-001.*Pure Grex JS v1\.0\.0/);
    assert.equal(credits.querySelectorAll('ul[aria-hidden="true"]').length, 1);
    for (const close of [
      () => aboutCommand.click(),
      () => shim.document.dispatchEvent({ type: "keydown", key: "Escape", target: about }),
      () => about.querySelector("#desk-about-close-btn").click(),
    ]) {
      aboutCommand.focus();
      await aboutCommand.click();
      assert.equal(about.hasAttribute("open"), true);
      assert.equal(aboutCommand.getAttribute("aria-pressed"), "true");
      const badge = about.querySelector("svg.desk-about-emblem");
      assert.equal(badge.querySelector("circle").getAttribute("fill"), "var(--grex-accent)");
      assert.equal(badge.getAttribute("width"), "116");
      assert.equal(badge.getAttribute("height"), "116");
      assert.match(
        about.textContent,
        new RegExp(
          `Version:\\s*${escapeRegExp(APP_VERSION)}.*${escapeRegExp(DESK_BUILD_DATE)}.*Plotific Press.*Native Win32 WebView2.*PostgreSQL 18.*MariaDB 11\\.8.*MySQL 8.*SQLite.*Allen Miles`,
        ),
      );
      await close();
      assert.equal(about.hasAttribute("open"), false);
      assert.equal(aboutCommand.getAttribute("aria-pressed"), "false");
      assert.equal(root.querySelector("#db-subpanel-data").hasAttribute("hidden"), false);
      assert.equal(shim.document.activeElement.id, "desk-panel-database");
    }

    // 9. The Database menu opens the grid, and the code sidebar still toggles via View.
    await (await openPaletteCommand(root, "Data Grid View")).click();
    assert.equal(picker.hasAttribute("hidden"), true);

    await root.querySelector("#desk-menu-tools").click();
    await root.querySelector("#desk-tab-code").click();
    const codeRail = root.querySelector(".desk-code-left-rail");
    assert.equal(codeRail.getAttribute("data-collapsed"), "false");
    const toggleSidebar = async () => {
      await root.querySelector("#desk-menu-view").click();
      await root.querySelector("#desk-menu-view-popup").querySelectorAll('button[role="menuitem"]')
        .find((button) => button.textContent.startsWith("Toggle Left Sidebar")).click();
    };
    await toggleSidebar();
    assert.equal(codeRail.getAttribute("data-collapsed"), "true");
    await toggleSidebar();
    assert.equal(codeRail.getAttribute("data-collapsed"), "false");
    await (await openPaletteCommand(root, "Data Grid View")).click();

    // A second document keeps its own results while a refresh is in flight for the first.
    await collapse.click();
    assert.equal(columnsPane.hasAttribute("hidden"), true);
    await pickerButton.click();
    const authorsBtn = pickerTable("authors");
    await authorsBtn.click();
    assert.ok(root.querySelector("#db-subpanel-data").textContent.includes("9007199254740993"));
    assert.equal(root.querySelector("#desk-db-columns-pane").hasAttribute("hidden"), false);
    assert.equal(collapse.getAttribute("aria-expanded"), "true");
    const openTabs = root.querySelector("#desk-db-open-tabs");
    const tabGroup = root.querySelector("#desk-db-tab-group");
    assert.equal(openTabs.parentNode, tabGroup);
    assert.equal(openTabs.children.at(-1), pickerButton);
    assert.equal(openTabs.localName, "nav");
    assert.equal(openTabs.className, "grex-stack desk-db-open-tabs");
    assert.equal(openTabs.getAttribute("aria-label"), "Open tables and queries");
    assert.equal(tabGroup.querySelector("#desk-db-group-header").getAttribute("aria-label"), "grablab");
    const documentButton = (name) => openTabs.querySelectorAll("button").find((button) => button.getAttribute("data-tooltip") === name) || null;
    for (const name of ["books", "authors"]) {
      const tab = documentButton(name);
      assert.equal(tab.textContent, name);
      assert.deepEqual(Array.from(tab.children, (child) => child.localName), ["span", "span"]);
      assert.equal(tab.children[1].textContent, name);
      assert.equal(tab.querySelector("svg.desk-db-table-icon").getAttribute("aria-hidden"), "true");
      const document = tab.parentNode;
      assert.equal(document.localName, "section");
      assert.equal(document.className, "grex-section desk-db-document");
      const [select, close] = document.children;
      assert.equal(document.children.length, 2);
      assert.equal(select, tab);
      assert.equal(close.className, "grex-button desk-db-document-close");
      assert.equal(close.getAttribute("aria-label"), `Close table ${name}`);
      assert.equal(close.textContent, "×");
    }
    assert.deepEqual(columnHeadings(), ["AUTHORS"]);
    const booksTab = documentButton("books");
    const authorsTab = documentButton("authors");
    const labels = () => openTabs.querySelectorAll(".desk-db-table-tab").map((item) => item.textContent);
    openTabs.getBoundingClientRect = () => ({ left: 0, right: 195 });
    openTabs.children.forEach((child, index) => {
      child.getBoundingClientRect = () => ({ left: 140 + (index - 2) * 90, right: 140 + (index - 1) * 90 });
    });
    win.getComputedStyle = () => ({ transform: "none" });
    // The real browser test checks animated bounds. The shim exposes fixed layout slots.
    booksTab.parentNode.getBoundingClientRect = () => ({ left: 0, right: 60 });
    authorsTab.parentNode.getBoundingClientRect = () => ({ left: 60, right: 140 });
    let capture;
    openTabs.setPointerCapture = (id) => { capture = id; };
    openTabs.releasePointerCapture = () => { capture = null; };
    openTabs.hasPointerCapture = (id) => id === capture;
    await openTabs.dispatchEvent({ type: "pointerdown", pointerId: 1, button: 0, clientX: 15, target: booksTab });
    await shim.document.dispatchEvent({ type: "pointermove", pointerId: 1, clientX: 18 });
    assert.equal(capture, undefined);
    await shim.document.dispatchEvent({ type: "pointermove", pointerId: 1, clientX: 84 });
    assert.equal(authorsTab.parentNode.style.transform, "");
    await shim.document.dispatchEvent({ type: "pointermove", pointerId: 1, clientX: 85 });
    assert.equal(authorsTab.parentNode.style.transform, "translateX(-60px)");
    assert.equal(booksTab.parentNode.style.transform, "translateX(70px)");
    assert.deepEqual(labels(), ["books", "authors"]);
    await shim.document.dispatchEvent({ type: "pointermove", pointerId: 1, clientX: 118 });
    assert.equal(capture, 1);
    assert.equal(authorsTab.parentNode.style.transform, "translateX(-60px)");
    assert.equal(booksTab.parentNode.hasAttribute("data-dragging"), true);
    await shim.document.dispatchEvent({ type: "pointerup", pointerId: 1, clientX: 118 });
    assert.deepEqual(labels(), ["authors", "books"]);
    assert.equal(authorsTab.getAttribute("aria-pressed"), "true");
    assert.equal(authorsTab.parentNode.style.transform, "");
    assert.equal(booksTab.parentNode.style.transform, "");
    assert.equal(capture, null);
    let swallowedClick = false;
    await openTabs.dispatchEvent({ type: "click", detail: 1, stopPropagation() { swallowedClick = true; } });
    assert.equal(swallowedClick, true);
    await openTabs.dispatchEvent({ type: "keydown", key: "ArrowLeft", altKey: true, shiftKey: true, target: booksTab });
    assert.deepEqual(labels(), ["books", "authors"]);
    assert.equal(shim.document.activeElement, booksTab);
    await openTabs.dispatchEvent({ type: "pointerdown", pointerId: 2, button: 0, clientX: 15, target: booksTab });
    await shim.document.dispatchEvent({ type: "pointermove", pointerId: 2, clientX: 118 });
    await shim.document.dispatchEvent({ type: "pointermove", pointerId: 2, clientX: 80 });
    assert.equal(authorsTab.parentNode.style.transform, "");
    await shim.document.dispatchEvent({ type: "pointercancel", pointerId: 2 });
    assert.deepEqual(labels(), ["books", "authors"]);
    assert.equal(openTabs.hasAttribute("data-reordering"), false);
    await openTabs.dispatchEvent({ type: "pointerdown", pointerId: 3, button: 0,
      clientX: 55, target: booksTab.parentNode.querySelector(".desk-db-document-close") });
    await shim.document.dispatchEvent({ type: "pointermove", pointerId: 3, clientX: 118 });
    assert.equal(capture, null);
    const documentRequests = [calls.rows.length, calls.schema.length, calls.tunnelOpen.length];
    await documentButton("books").click();
    assert.equal(columnsPane.hasAttribute("hidden"), true);
    assert.equal(collapse.getAttribute("aria-expanded"), "false");
    assert.equal(picker.hasAttribute("hidden"), true);
    assert.equal(pickerButton.getAttribute("aria-expanded"), "false");
    assert.equal(picker.querySelector('[aria-current="true"] .desk-db-picker-name').textContent, "books");
    assert.equal(root.querySelector("#db-subpanel-data .desk-grid-table"), gridTable);
    assert.match(gridTable.querySelector("tbody").textContent, /Lantern Foundry/);
    assert.doesNotMatch(gridTable.querySelector("tbody").textContent, /Clockwork Harbor/);
    assert.equal(titleFilter.value, "Lantern");
    assert.equal(root.querySelector("#desk-activity-rail"), rail);
    assert.equal(root.querySelector("#desk-db-conn-dialog"), dialog);
    assert.equal(root.querySelector("#db-cell-value input").value, "19.99");
    assert.deepEqual([calls.rows.length, calls.schema.length, calls.tunnelOpen.length], documentRequests);
    const statusBeforeRefresh = root.querySelector("#desk-db-operation-output").textContent;
    let releaseRows;
    booksTotal = "9007199254740993";
    blockRows = new Promise((resolve) => { releaseRows = resolve; });
    const refresh = (await openPaletteCommand(root, "Refresh Table Rows")).click();
    await pickerButton.click();
    assert.equal(pickerButton.getAttribute("aria-expanded"), "true");
    await documentButton("authors").click();
    assert.equal(root.querySelector("#desk-db-columns-pane").hasAttribute("hidden"), false);
    assert.equal(collapse.getAttribute("aria-expanded"), "true");
    assert.equal(picker.hasAttribute("hidden"), true);
    assert.equal(pickerButton.getAttribute("aria-expanded"), "false");
    releaseRows();
    await refresh;
    blockRows = null;
    assert.match(root.querySelector("#db-subpanel-data").textContent, /River James/);
    assert.doesNotMatch(root.querySelector("#db-subpanel-data").textContent, /Clockwork Harbor/);
    assert.deepEqual(columnHeadings(), ["AUTHORS"]);

    const authorsPane = root.querySelector("#desk-db-columns-pane");
    const fades = [];
    authorsPane.querySelector(".desk-db-column-list").animate =
      (frames, options) => fades.push({ frames, options });
    visibility.cloneNode = () => {
      const snapshot = shim.document.createElement("section");
      snapshot.animate = (frames, options) => {
        fades.push({ frames, options });
        return { finished: Promise.resolve() };
      };
      snapshot.remove = () => snapshot.parentNode.removeChild(snapshot);
      return snapshot;
    };
    await documentButton("books").click();
    await collapse.click();
    assert.equal(columnsPane.getAttribute("data-animating"), "true");
    await documentButton("authors").click();
    assert.equal(columnsPane.hasAttribute("data-animating"), false);
    assert.equal(authorsPane.hasAttribute("data-animating"), false);
    assert.equal(authorsPane.hasAttribute("hidden"), false);
    assert.deepEqual(fades.map(({ frames, options }) => [frames.map(({ opacity }) => opacity), options.duration]),
      [[[0, 1], 90], [[1, 0], 90]]);
    assert.equal(authorsPane.querySelector(".desk-db-column-list-outgoing"), null);
    await documentButton("books").click();
    assert.equal(columnsPane.hasAttribute("hidden"), false);
    assert.equal(columnsPane.hasAttribute("data-animating"), false);
    await collapse.click();
    await documentButton("authors").click();
    assert.equal(fades.length, 2, "Switching from a closed pane skips the list fade");

    const closeAuthors = Array.from(openTabs.querySelectorAll("button"))
      .find(button => button.getAttribute("aria-label") === "Close table authors");
    await closeAuthors.click();
    assert.equal(documentButton("books").getAttribute("aria-pressed"), "true");
    assert.equal(collapse.getAttribute("aria-expanded"), "false");
    await collapse.click();
    assert.deepEqual(columnHeadings(), ["BOOKS"]);
    assert.equal(root.querySelector("#desk-db-operation-output").textContent, statusBeforeRefresh);
    // The picker can inspect any table, including an unopened one, without switching the grid.
    await pickerButton.click();
    const booksPickerRow = pickerTable("books").parentNode;
    const zebraPickerRow = pickerTable("Zebra").parentNode;
    for (const row of picker.querySelectorAll(".desk-db-picker-row")) {
      assert.ok(row.querySelector(".desk-db-picker-chevron"));
      const icon = row.querySelector(".desk-db-picker-table-icon");
      assert.equal(icon.getAttribute("width"), "16");
      assert.equal(icon.getAttribute("height"), "16");
      assert.equal(row.querySelector(".desk-db-picker-count"), null);
    }
    const iconInput = root.querySelector("#db-table-icon-file-input");
    const uploadIcon = async (name, bytes) => {
      iconInput.files = [new File([bytes], name)];
      await iconInput.dispatchEvent({ type: "change", target: iconInput });
    };
    const iconSlots = [booksPickerRow, documentButton("books"), root.querySelector("#db-table-icon-trigger")];
    const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
    await uploadIcon("books.gif", gif);
    for (const slot of iconSlots) {
      assert.equal(slot.querySelector(".desk-db-custom-icon img").getAttribute("src"), `data:image/gif;base64,${gif.toString("base64")}`);
    }
    assert.ok(zebraPickerRow.querySelector(".desk-db-picker-table-icon"));
    const lottie = { w: 16, h: 16, ip: 0, op: 10, fr: 10,
      layers: [{ ty: 4, shapes: [
        { ty: "el", p: { k: [8, 8] }, s: { k: [8, 8] } },
        { ty: "fl", c: { k: [0, 1, 0] } },
      ] }],
    };
    await uploadIcon("books.json", JSON.stringify(lottie));
    for (const slot of iconSlots) {
      const image = slot.querySelector(".desk-db-lottie-icon");
      assert.equal(image.getAttribute("viewBox"), "0 0 16 16");
      assert.equal(image.querySelector("path").getAttribute("fill"), "rgb(0,255,0)");
    }
    await root.querySelector("#db-table-icon-clear").click();
    assert.ok(booksPickerRow.querySelector(".desk-db-picker-table-icon"));
    const booksChevron = booksPickerRow.querySelector(".desk-db-picker-chevron");
    const booksTree = booksPickerRow.parentNode.querySelector(".desk-db-picker-columns");
    assert.ok(booksTree);
    assert.equal(booksChevron.getAttribute("aria-controls"), booksTree.id);
    assert.equal(booksTree.hasAttribute("hidden"), true);
    await booksChevron.click();
    assert.equal(booksChevron.getAttribute("aria-expanded"), "true");
    assert.equal(booksTree.hasAttribute("hidden"), false);
    assert.equal(booksTree.querySelectorAll("small").length, 0);
    assert.equal(booksTree.querySelector(".desk-db-picker-key").parentNode.getAttribute("data-tooltip"), "Primary key");
    assert.equal(booksTree.querySelectorAll(".desk-db-picker-key").length, 1);
    await zebraPickerRow.querySelector(".desk-db-picker-chevron").click();
    assert.equal(zebraPickerRow.parentNode.querySelector(".desk-db-picker-key").parentNode.getAttribute("data-tooltip"), "Foreign key");
    assert.equal(picker.hasAttribute("hidden"), false);
    assert.equal(documentButton("books").getAttribute("aria-pressed"), "true");
    assert.equal(documentButton("Zebra"), null);
    await booksChevron.click();
    assert.equal(booksTree.hasAttribute("hidden"), true);

    const contextMenu = root.querySelector("#desk-db-table-context-menu");
    const contextItems = contextMenu.querySelectorAll('[role="menuitem"]');
    const zebraPickerButton = zebraPickerRow.querySelector(".desk-tree-item");
    assert.equal(contextMenu.getAttribute("role"), "menu");
    assert.deepEqual(contextMenu.children.map((item) => item.textContent || item.getAttribute("role")), [
      "Open data", "Open structure", "Show SQL", "separator", "SQL template", "Copy table name", "Show diagram", "separator", "Export",
    ]);
    const openZebraMenu = async () => {
      if (picker.hasAttribute("hidden")) await pickerButton.click();
      let prevented = false;
      await zebraPickerRow.dispatchEvent({ type: "contextmenu", target: zebraPickerButton, preventDefault() { prevented = true; } });
      assert.equal(prevented, true);
      assert.equal(contextMenu.hasAttribute("hidden"), false);
      assert.equal(contextMenu.getAttribute("aria-label"), "Actions for Zebra");
      assert.equal(shim.document.activeElement, contextItems[0]);
    };
    await openZebraMenu();
    await contextMenu.dispatchEvent({ type: "keydown", key: "End" });
    assert.equal(shim.document.activeElement, contextItems.at(-1));
    await contextMenu.dispatchEvent({ type: "keydown", key: "Escape", stopPropagation() {} });
    assert.equal(contextMenu.hasAttribute("hidden"), true);
    assert.equal(picker.hasAttribute("hidden"), false);
    assert.equal(shim.document.activeElement, zebraPickerButton);
    await zebraPickerRow.dispatchEvent({ type: "keydown", key: "F10", shiftKey: true, target: zebraPickerButton });
    assert.equal(contextMenu.hasAttribute("hidden"), false);
    await contextItems[4].click();
    assert.deepEqual(copied, ["Zebra"]);
    assert.equal(documentButton("books").getAttribute("aria-pressed"), "true");
    await openZebraMenu();
    await shim.document.dispatchEvent({ type: "pointerdown", target: statusBar });
    assert.equal(contextMenu.hasAttribute("hidden"), true);
    assert.equal(picker.hasAttribute("hidden"), true);

    const selectContextAction = async (name) => {
      await openZebraMenu();
      await contextItems.find((item) => item.textContent === name).click();
      assert.equal(contextMenu.hasAttribute("hidden"), true);
      assert.equal(picker.hasAttribute("hidden"), true);
    };
    await selectContextAction("Open structure");
    assert.equal(root.querySelector("#db-subpanel-structure").hasAttribute("hidden"), false);
    assert.match(root.querySelector("#db-subpanel-structure").textContent, /entry_id.*Foreign Key/);
    await selectContextAction("Open data");
    assert.equal(root.querySelector("#db-subpanel-data").hasAttribute("hidden"), false);
    assert.equal(calls.rows.at(-1).table, "Zebra");
    const queryCount = calls.queries.length;
    await selectContextAction("Show SQL");
    assert.match(editor().value, /^CREATE TABLE "public"\."Zebra"/);
    await selectContextAction("SQL template");
    assert.match(editor().value, /^SELECT "entry_id"\nFROM "public"\."Zebra"/);
    for (const command of ["INSERT", "UPDATE", "DELETE"]) {
      await root.querySelector(`#db-sql-action-${command.toLowerCase()}`).click();
      assert.match(editor().value, new RegExp(`^${command}.*"public"\\."Zebra"`));
    }
    assert.equal(calls.queries.length, queryCount);
    await selectContextAction("Show diagram");
    assert.equal(root.querySelector("#db-subpanel-er").hasAttribute("hidden"), false);
    assert.equal(shim.document.activeElement.querySelector("h5").textContent, "Zebra");
    await selectContextAction("Export");
    assert.equal(exportMenu.hasAttribute("hidden"), false);
    assert.equal(documentButton("Zebra").getAttribute("aria-pressed"), "true");
    await exportActions[0].click();
    assert.equal(exportMenu.hasAttribute("hidden"), true);
    assert.equal(root.querySelector("#db-subpanel-export").hasAttribute("hidden"), true);
    await openTabs.querySelectorAll("button").find((button) => button.getAttribute("aria-label") === "Close table Zebra").click();
    assert.equal(documentButton("books").getAttribute("aria-pressed"), "true");
    const refreshedFilter = root.querySelectorAll("#db-subpanel-data input")
      .find((el) => el.getAttribute("aria-label") === "Filter column title");
    assert.equal(refreshedFilter.value, "Lantern");
    await setControlValue(refreshedFilter, "");
    assert.match(root.querySelector("#db-subpanel-data .desk-grid-table tbody").textContent, /Clockwork Harbor/);

    const originalBooks = documentButton("books");
    await pickerButton.click();
    assert.equal(picker.getAttribute("data-mode"), "add");
    await tableBtn.click();
    assert.equal(root.querySelector("#desk-db-duplicate-dialog").open, true);
    assert.equal(documentButton("books (2)"), null);
    await root.querySelector("#db-duplicate-open-btn").click();
    assert.equal(documentButton("books"), originalBooks);
    assert.equal(originalBooks.getAttribute("aria-expanded"), null);
    assert.equal(documentButton("books (2)").getAttribute("aria-pressed"), "true");
    assert.equal(picker.hasAttribute("hidden"), true);
    await activeTableTab().click();
    assert.equal(picker.getAttribute("data-mode"), "replace");
    blockRows = new Promise((resolve) => { releaseRows = resolve; });
    const replacing = authorsBtn.click();
    assert.equal(picker.hasAttribute("hidden"), true);
    assert.deepEqual(openTabs.querySelectorAll(".desk-db-table-tab").map((tab) => tab.textContent), ["books", "authors"]);
    assert.equal(documentButton("books"), originalBooks);
    assert.equal(documentButton("authors").getAttribute("aria-pressed"), "true");
    assert.equal(documentButton("authors").getAttribute("aria-expanded"), "false");
    assert.equal(shim.document.activeElement, documentButton("authors"));
    releaseRows();
    await replacing;
    blockRows = null;
    await documentButton("authors").parentNode.querySelector(".desk-db-document-close").click();
    assert.equal(root.querySelector("#db-subpanel-data .desk-grid-table"), gridTable);

    // Draft edits and a failed reconnect leave the active document intact.
    await openConnections();
    assert.ok(drawer.querySelectorAll(".desk-conn-action-btn").every((button) => button.textContent !== "Edit"));
    const editingProfile = drawer.querySelector("#desk-conn-switcher-trigger");
    await editingProfile.click();
    await drawer.querySelector("#desk-conn-profile-popup input").click();
    assert.equal(dialog.querySelector("#db-conn-name input").value, "Prod Postgres");
    await setControlValue(dialog.querySelector("#db-conn-name"), "Prod Postgres Edited");
    await setControlValue(dialog.querySelector("#db-schema"), "archive");
    await setControlValue(dialog.querySelector("#db-password"), "new-db-password");
    await setControlValue(dialog.querySelector("#db-ssh-key"), "keys/updated-key");
    assert.match(root.querySelector("#db-subpanel-data").textContent, /Clockwork Harbor/);
    assert.equal(root.querySelector('#desk-status-db [aria-live="polite"]').textContent, "Connected: Prod Postgres");
    assert.equal(save.textContent, "Save(4)");
    await setControlValue(dialog.querySelector("#db-schema"), "another_schema");
    assert.equal(save.textContent, "Save(4)");
    assert.equal(save.hasAttribute("disabled"), false);
    await setControlValue(dialog.querySelector("#db-schema"), "archive");

    const testButton = dialog.querySelector("#db-conn-test-btn");
    await testButton.click();
    assert.equal(dialog.open, true);
    assert.match(drawer.textContent, /Connection test passed/);
    assert.equal(calls.schema.at(-1).db_password, "new-db-password");
    assert.equal(calls.tunnelClose.at(-1).tunnel_id, calls.schema.at(-1).tunnel_id);
    assert.equal(savedConnections[0].schema_name, "public");
    assert.equal(root.querySelector('#desk-status-db [aria-live="polite"]').textContent, "Connected: Prod Postgres");
    failSchema = true;
    await testButton.click();
    assert.match(drawer.textContent, /Database unreachable/);
    assert.equal(calls.tunnelClose.at(-1).tunnel_id, calls.schema.at(-1).tunnel_id);
    const formConnect = dialog.querySelector("#db-conn-connect-btn");
    const savesBeforeEdit = calls.saves.length;
    failTunnel = true;
    await formConnect.click();
    assert.match(drawer.textContent, /Pinned SSH dial failed/);
    assert.equal(calls.saves.length, savesBeforeEdit);
    assert.equal(calls.tunnelOpen.at(-1).ssh_password, undefined);
    failTunnel = false;
    await formConnect.click();
    assert.equal(formConnect.getAttribute("aria-busy"), "false");
    assert.equal(formConnect.querySelector("span").textContent, "Connect");
    assert.equal(formConnect.hasAttribute("disabled"), false);
    assert.equal(dialog.open, true);
    assert.match(drawer.textContent, /Database unreachable/);
    assert.ok(documentButton("books"), "A failed reconnect leaves existing documents available");
    assert.equal(savedConnections[0].schema_name, "public", "A failed reconnect leaves the saved profile intact");
    assert.equal(calls.saves.length, savesBeforeEdit);
    assert.equal(calls.schema.at(-1).db_password, "new-db-password", "The test connection uses the draft credential");
    failSchema = false;
    blockRows = new Promise((resolve) => { releaseRows = resolve; });
    await dialog.querySelector("#db-conn-close-btn").click();
    const previousConnectionRefresh = (await openPaletteCommand(root, "Refresh Table Rows")).click();
    await (await openPaletteCommand(root, "Manage Connections...")).click();
    await dialog.querySelector("#db-conn-connect-btn").click();
    releaseRows();
    await previousConnectionRefresh;
    blockRows = null;
    assert.equal(Boolean(dialog.open), false);
    assert.equal(calls.saves.length, savesBeforeEdit + 1);
    assert.equal(savedConnections[0].schema_name, "archive");
    assert.equal(tabGroup.parentNode.hasAttribute("hidden"), false);
    assert.deepEqual(openTabs.querySelectorAll(".desk-db-table-tab").map((tab) => tab.textContent), ["authors"]);
    assert.match(root.querySelector("#db-subpanel-data").textContent, /River James/);
    assert.doesNotMatch(root.querySelector("#db-subpanel-data").textContent, /Clockwork Harbor/);
    assert.equal(root.querySelector('#desk-status-db [aria-live="polite"]').textContent, "Connected: Prod Postgres Edited");
    assert.equal(drawer.querySelector("output").hasAttribute("hidden"), true);
    assert.equal(calls.rows.at(-1).table, "authors");
    assert.equal(calls.rows.at(-1).target.schema_name, "archive");
    assert.equal(calls.rows.at(-1).target.db_password, undefined, "Document requests use the encrypted profile credential");

    await root.querySelector("#desk-rail-settings-btn").click();
    const startupTables = root.querySelector("#desk-startup-table-select");
    const startupTableName = root.querySelector("#desk-startup-table-name");
    assert.equal(startupTables.hasAttribute("hidden"), false);
    assert.equal(startupTableName.hasAttribute("hidden"), true);
    assert.deepEqual(startupTables.querySelectorAll("option").map(({ value }) => value), ["", "authors", "books", "Zebra"]);
    const specificStartupTable = root.querySelector('#desk-startup-table input[value="specific"]');
    specificStartupTable.checked = true;
    await specificStartupTable.dispatchEvent({ type: "change", target: specificStartupTable });
    startupTables.value = "books";
    await startupTables.dispatchEvent({ type: "change", target: startupTables });
    assert.equal(globalThis.localStorage.getItem("datagrab.startup.table"), '"books"');
    await root.querySelector("#desk-settings-category-2").click();
    const connectionCard = root.querySelector(".desk-settings-connection");
    assert.equal(connectionCard.hasAttribute("hidden"), false);
    assert.match(connectionCard.textContent, /Connected: Prod Postgres Edited.*PostgreSQL over SSH.*Read-only by default/);
    assert.equal(root.querySelector("#desk-settings-manage-connections").textContent, "Manage Connections");
    await root.querySelector("#desk-rail-settings-btn").click();

    // Closing a pinned tunnel removes the active target and all its pending UI state.
    tunnels = [];
    await mounted.actions.loadDBTunnels();
    assert.equal(root.querySelector('#desk-status-db [aria-live="polite"]').textContent, "Disconnected");
    assert.equal(connectionCard.hasAttribute("hidden"), true);
    assert.deepEqual(openTabs.children, [pickerButton]);
    assert.equal(saveChanges.getAttribute("aria-disabled"), "true");
    assert.deepEqual(columnHeadings(), ["NONE"]);
    assert.equal(startupTables.hasAttribute("hidden"), true);
    assert.equal(startupTableName.hasAttribute("hidden"), false);
    assert.equal(startupTableName.value, "books");
    await openConnections();
    await connBtn.click();
    assert.equal(activeTableTab().textContent, "books");
    tunnels = [];
    await mounted.actions.loadDBTunnels();

    mounted.store.startupTable.set("missing_table");
    await openConnections();
    await connBtn.click();
    assert.equal(activeTableTab().textContent, "authors");
    tunnels = [];
    await mounted.actions.loadDBTunnels();

    emptySchema = true;
    const rowReads = calls.rows.length;
    await openConnections();
    await connBtn.click();
    assert.equal(root.querySelector('#desk-status-db [aria-live="polite"]').textContent, "Connected: Prod Postgres Edited");
    assert.deepEqual(openTabs.children, [pickerButton]);
    assert.equal(calls.rows.length, rowReads);

    await openConnections();
    const primary = savedConnections[0];
    savedConnections = [primary, { ...primary, id: "other-library", name: "Other Library" }];
    await mounted.actions.loadDBConnections();
    const switcher = drawer.querySelector("#desk-conn-switcher-trigger");
    const profilePopup = drawer.querySelector("#desk-conn-profile-popup");
    assert.equal(switcher.querySelector("svg"), null);
    assert.equal(switcher.getAttribute("aria-expanded"), "false");
    await switcher.click();
    assert.equal(switcher.getAttribute("aria-expanded"), "true");
    const radios = profilePopup.querySelectorAll('input[type="radio"]');
    assert.deepEqual(radios.map((radio) => radio.parentNode.textContent), [primary.name, "Other Library"]);
    assert.deepEqual(radios.map((radio) => radio.checked), [true, false]);
    await switcher.click();
    savedConnections = [primary];
    await mounted.actions.loadDBConnections();
    const deleteBtn = drawer.querySelectorAll(".desk-conn-action-btn").find((button) => button.textContent === "Delete");
    assert.equal(drawer.querySelector(".is-connected .desk-conn-current").textContent, "Current");
    await deleteBtn.click();
    const confirmation = deleteBtn.closest(".desk-db-conn-item").querySelector(".desk-conn-confirm-delete");
    assert.equal(confirmation.hasAttribute("hidden"), false);
    const checkbox = confirmation.querySelector('input[type="checkbox"]');
    const finalDelete = confirmation.querySelector(".desk-conn-delete-final");
    assert.match(confirmation.textContent, /Confirm deleting connection/);
    assert.equal(checkbox.checked, false);
    assert.equal(finalDelete.hasAttribute("disabled"), true);
    assert.deepEqual(calls.deletedIds, []);
    checkbox.checked = true;
    await checkbox.dispatchEvent({ type: "change" });
    assert.equal(finalDelete.hasAttribute("disabled"), false);
    await confirmation.querySelectorAll("button")[1].click();
    await deleteBtn.click();
    assert.equal(checkbox.checked, false);
    assert.equal(finalDelete.hasAttribute("disabled"), true);
    assert.deepEqual(calls.deletedIds, []);
    checkbox.checked = true;
    await checkbox.dispatchEvent({ type: "change" });
    const deleteID = savedConnections[0].id;
    await finalDelete.click();
    await new Promise(setImmediate);
    assert.deepEqual(calls.deletedIds, [deleteID]);

    emptySchema = false;
    await dialog.querySelector("#db-quick-sqlite-btn").click();
    const openBooks = documentButton("books");
    await openConnections();
    await dialog.querySelector("#db-quick-sqlite-btn").click();
    assert.equal(documentButton("books"), openBooks, "Refreshing a connection keeps its open table");
    await root.querySelector("#desk-rail-settings-btn").click();
    await root.querySelectorAll("#desk-settings-categories button").find(({ textContent }) => textContent === "Uploads").click();
    await new Promise(setImmediate);
    const mediaSave = root.querySelector(".desk-upload-save");
    assert.ok(mediaSave.hasAttribute("disabled"), "Media saves require Edit-ready mode");
    await root.querySelector("#desk-rail-user-btn").click();
    await connectionTabs[2].click();
    editReady.checked = true;
    await editReady.dispatchEvent({ type: "change", target: editReady });
    await dialog.querySelector("#db-conn-close-btn").click();
    await mediaSave.click();
    assert.equal(calls.mediaPlans.length, 1);
    const [review] = calls.mediaPlans;
    assert.equal(review.target.engine, "sqlite");
    assert.equal(review.target.sqlite_path, "data/app.db");
    assert.equal(review.sha256, image.sha256);
    assert.equal(calls.mediaWrites.length, 0);
    const readsBeforeSave = calls.rows.length;
    await inspector().querySelector("#db-mutate-apply-btn").click();
    assert.deepEqual(calls.mediaWrites, [{ ...review, approval_token: "approved-media" }]);
    assert.ok(calls.rows.length > readsBeforeSave, "Approved media saves refresh the active table");

    // 11. Pure Grex JS invariants hold 100%
    assert.equal(root.querySelectorAll("*").filter((e) => e.localName === "div").length, 0);
    assert.equal(shim.innerHTMLWriteCount, 0);
    const domAudit = auditDom(root);
    assert.equal(domAudit.ok, true, `auditDom failed: ${JSON.stringify(domAudit.issues)}`);
    assert.equal(domAudit.issues.length, 0, `Unexpected auditDom warnings: ${JSON.stringify(domAudit.issues)}`);

    mounted.dispose();
  } finally {
    storageHook.restore();
  }
});
