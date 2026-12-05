import { Select, effect, renderNode, signal } from "../grex/grex.js";
import { SETTINGS_CATEGORY_ICON_KEYS, deskSettingsCategoryIcon } from "./desk-icons.js";
import { DESK_THEMES, deskThemeSwatch } from "./theme.js";
import { createUploadsPanel } from "./uploads-panel.js";

const SETTINGS_KEY = "groxy_desk_settings";
const STARTUP_TABLE_KEY = "datagrab.startup.table";
export const STARTUP_CATEGORY = "On startup";
export const DEFAULT_STARTUP_WORKSPACE = "database";
export const STARTUP_ZOOM_PRESETS = [75, 90, 100, 110, 125, 150];
const CATEGORIES = Object.keys(SETTINGS_CATEGORY_ICON_KEYS);

function themeCards(store, actions, settingRadio, doc) {
  return {
    tag: "section",
    attrs: { id: "desk-settings-theme", class: "desk-theme-cards", role: "group", "aria-label": "Color themes and favorites" },
    children: Object.entries(DESK_THEMES).map(([id, { label }]) => ({
      tag: "section",
      attrs: { class: "desk-theme-card" },
      children: [{ tag: "label", attrs: { class: "desk-theme-card-choice" }, children: [
        { tag: "span", attrs: { class: "desk-theme-preview", "data-desk-theme": id, "aria-hidden": "true" }, children: [
          { tag: "span", attrs: { class: "desk-theme-preview-rail" } },
          { tag: "span", attrs: { class: "desk-theme-preview-content" }, children: [
            { tag: "strong", text: "Data" },
            { tag: "span", attrs: { class: "desk-theme-preview-line" } },
            { tag: "span", attrs: { class: "desk-theme-preview-line" } },
          ] },
        ] },
        { tag: "span", attrs: { class: "desk-theme-label" }, children: [
          settingRadio("desk-color-theme", id, store.themeMode.get, actions.selectTheme),
          { tag: "span", text: label },
          deskThemeSwatch(doc, id),
        ] },
      ] }, actions.themeFavorite(id, label)],
    })),
  };
}
export const SPECIFIC_WORKSPACES = {
  [DEFAULT_STARTUP_WORKSPACE]: "Database Studio",
  code: "Code Studio",
  browser: "Browser & Radar",
  grex: "Grex Builder",
  fleet: "Server & Fleet",
};

export function readDeskSettings(win) {
  try {
    const settings = JSON.parse(win?.localStorage?.getItem(SETTINGS_KEY) || "{}");
    return settings && typeof settings === "object" ? settings : {};
  } catch {
    return {};
  }
}

export function resetDeskSettings(win) {
  try {
    win?.localStorage?.removeItem(SETTINGS_KEY);
    win?.localStorage?.removeItem(STARTUP_TABLE_KEY);
  } catch {
    // The current session can still reset its preferences.
  }
}

export function readStartupTable(win, hostPreference) {
  try {
    const saved = win?.localStorage?.getItem(STARTUP_TABLE_KEY);
    const table = JSON.parse(saved ?? hostPreference ?? "null");
    return typeof table === "string" ? table : null;
  } catch {
    return null;
  }
}

export function saveSetting(win, key, value) {
  try {
    win?.localStorage?.setItem(SETTINGS_KEY, JSON.stringify({ ...readDeskSettings(win), [key]: value }));
  } catch {
    // Settings remain available for this session if browser storage is restricted.
  }
}

export function createSettingsPanel(store, actions, doc, win) {
  const category = actions.category || signal(STARTUP_CATEGORY);
  const categoryIcon = (name) => deskSettingsCategoryIcon(doc, name);
  const checkSetting = (id, label, setting) => ({
    tag: "label",
    attrs: { class: "desk-setting-control" },
    children: [
      {
        tag: "input",
        attrs: { id, type: "checkbox", checked: setting },
        on: { change: ({ target }) => {
          setting.set(target.checked);
          saveSetting(win, id, target.checked);
        } },
      },
      { tag: "span", text: label },
    ],
  });

  const setStartupWorkspace = (workspace) => {
    store.startupWorkspace.set(workspace);
    saveSetting(win, "startupWorkspace", workspace);
    if (workspace === "last") {
      actions.persistStartup({ workspace });
    } else {
      store.specificStartupWorkspace.set(workspace);
      saveSetting(win, "specificStartupWorkspace", workspace);
      actions.persistStartup({ workspace, specific: workspace });
    }
  };
  const radioDisposers = [];
  const settingRadio = (group, value, selected, select) => {
    const radio = renderNode({
      tag: "input", attrs: { type: "radio", name: group, value },
      on: { change: ({ target }) => {
        if (target.checked) select(value);
      } },
    }, { document: doc });
    const stop = effect(() => {
      radio.element.checked = selected() === value;
    });
    radioDisposers.push(stop, radio.dispose);
    return radio.element;
  };
  const startupOption = (radio, text, controls) => {
    const label = { tag: "label", children: [radio, { tag: "span", text }] };
    return controls
      ? { tag: "section", attrs: { class: "desk-startup-option desk-startup-picker" }, children: [label, ...controls] }
      : { ...label, attrs: { class: "desk-startup-option" } };
  };
  const workspaceMode = () => store.startupWorkspace.get() === "last" ? "last" : "specific";
  const workspaceSelect = Select({
    attrs: { disabled: () => workspaceMode() === "last" },
    props: {
      bare: true, selectId: "desk-startup-workspace-select", label: "Specific startup workspace",
      value: store.specificStartupWorkspace,
      options: Object.entries(SPECIFIC_WORKSPACES).map(([value, label]) => ({ value, label })),
    },
    on: { change: ({ target }) => setStartupWorkspace(target.value) },
  }, { document: doc });
  const startupCard = {
    tag: "fieldset",
    attrs: { id: "desk-startup-workspace", class: "desk-settings-card desk-startup-card" },
    children: [
      { tag: "legend", attrs: { class: "desk-sr-only" }, text: "Startup workspace" },
      startupOption(settingRadio("desk-startup-mode", "last", workspaceMode, setStartupWorkspace),
        "Continue where you left off"),
      startupOption(settingRadio("desk-startup-mode", "specific", workspaceMode,
        () => setStartupWorkspace(store.specificStartupWorkspace.peek())),
        "Open a specific workspace:", [workspaceSelect.element]),
    ],
  };

  const setStartupTable = (table) => {
    store.startupTable.set(table);
    try {
      win?.localStorage?.setItem(STARTUP_TABLE_KEY, JSON.stringify(table));
    } catch {
      // The host and current workbench can still retain the preference.
    }
    actions.persistStartup({ table });
  };
  const tableMode = () => store.startupTable.get() === null ? "first" : "specific";
  const tableSelect = Select({
    attrs: { hidden: () => actions.startupTables() === null,
      disabled: () => tableMode() === "first" || !actions.startupTables()?.length },
    props: {
      bare: true, selectId: "desk-startup-table-select", label: "Specific startup table",
      value: store.startupTable,
      options: () => {
        const tables = actions.startupTables() || [];
        const saved = store.startupTable.get();
        return [
          { value: "", label: tables.length ? "Choose a table" : "No tables available", disabled: true },
          ...tables.map(({ name }) => ({ value: name, label: name })),
          ...(saved && !tables.some(({ name }) => name === saved)
            ? [{ value: saved, label: `${saved} (unavailable)`, disabled: true }] : []),
        ];
      },
    },
    on: { change: ({ target }) => setStartupTable(target.value) },
  }, { document: doc });
  const startupTableCard = {
    tag: "fieldset",
    attrs: { id: "desk-startup-table", class: "desk-settings-card desk-startup-card" },
    children: [
      { tag: "legend", text: "Default startup table" },
      startupOption(settingRadio("desk-startup-table-mode", "first", tableMode, () => setStartupTable(null)),
        "First table alphabetically (default)"),
      startupOption(settingRadio("desk-startup-table-mode", "specific", tableMode,
        () => setStartupTable(store.startupTable.peek() ?? "")), "Specific startup table:", [tableSelect.element, {
        tag: "input",
        attrs: {
          id: "desk-startup-table-name", class: "grex-input", type: "text", maxlength: "255", placeholder: "e.g. users",
          "aria-label": "Specific startup table name", value: () => store.startupTable.get() ?? "",
          hidden: () => actions.startupTables() !== null,
          disabled: () => tableMode() === "first" || actions.startupTables() !== null,
        },
        on: { change: ({ target }) => setStartupTable(target.value.trim()) },
      }]),
    ],
  };

  const connection = actions.activeConnection;
  const zoomStatus = signal("");
  const saveZoom = (policy, preset) => {
    zoomStatus.set("");
    return actions.changeZoomPolicy(policy, preset).catch((error) => zoomStatus.set(error.message));
  };
  const startupZoomSelect = Select({
    attrs: { disabled: () => store.zoomPolicy.get() !== "fixed" },
    props: {
      bare: true, selectId: "desk-startup-zoom-level", label: "Specific startup zoom",
      value: store.fixedZoom,
      options: STARTUP_ZOOM_PRESETS.map((value) => ({ value: String(value), label: `${value}%` })),
    },
    on: { change: ({ target }) => saveZoom("fixed", Number(target.value)) },
  }, { document: doc });
  const startupZoomCard = {
    tag: "fieldset",
    attrs: { id: "desk-startup-zoom", class: "desk-settings-card desk-startup-card" },
    children: [
      { tag: "legend", text: "Default zoom" },
      ...[["remember", "Remember last zoom level (default)"], ["fixed", "Always start at specific zoom:"]].map(([policy, label]) => ({
        tag: "label", attrs: { class: "desk-startup-option" }, children: [
          settingRadio("desk-zoom-policy", policy, store.zoomPolicy.get, saveZoom),
          { tag: "span", text: label },
        ],
      })),
      startupZoomSelect.element,
      { tag: "p", attrs: { role: "status", hidden: () => !zoomStatus.get() }, text: zoomStatus },
    ],
  };

  const folderCard = (kind, title, folder) => {
    const value = signal(folder.peek());
    const busy = signal(false);
    const notice = signal("");
    const save = async (next) => {
      try {
        await actions.setTransferFolder(kind, next);
        value.set(folder.peek());
        notice.set("");
      } catch (error) {
        notice.set(error.message);
      }
    };
    return {
      tag: "fieldset", attrs: { class: "desk-settings-card desk-folder-card" },
      children: [
        { tag: "legend", text: title },
        { tag: "p", attrs: { class: "desk-folder-path" }, text: () => folder.get() || "Workspace folder (default)" },
        { tag: "form", on: { submit: async (event) => {
          event.preventDefault();
          if (busy.peek()) return;
          busy.set(true);
          try { await save(value.peek()); } finally { busy.set(false); }
        } }, children: [
          { tag: "input", attrs: { type: "text", placeholder: "Enter a workspace folder path", "aria-label": title,
            value, disabled: busy }, on: { input: ({ target }) => value.set(target.value) } },
          { tag: "button", attrs: { type: "submit", class: "grex-button", disabled: busy }, text: "Save Path" },
          { tag: "button", attrs: { type: "button", class: "grex-button", disabled: busy }, text: "Browse...",
            on: { click: async () => {
              busy.set(true);
              try {
                const { folder } = await actions.apiClient.browseFolder();
                if (folder) {
                  value.set(folder);
                  await save(folder);
                }
              } catch {
                notice.set("Enter a workspace folder path and choose Save Path.");
              } finally { busy.set(false); }
            } } },
          { tag: "button", attrs: { type: "button", class: "grex-button", disabled: busy }, text: "Reset to Default",
            on: { click: async () => {
              busy.set(true);
              try { await save(""); } finally { busy.set(false); }
            } } },
        ] },
        { tag: "p", attrs: { role: "status", hidden: () => !notice.get() }, text: notice },
      ],
    };
  };
  const uploads = createUploadsPanel(store, actions, category, doc, win);

  const content = {
    [STARTUP_CATEGORY]: [startupCard, startupTableCard, startupZoomCard],
    Themes: [themeCards(store, actions, settingRadio, doc)],
    Connection: [
      { type: "Section", tag: "section", className: "desk-settings-card desk-settings-connection",
        attrs: { hidden: () => !connection() }, children: [
        { tag: "h4", text: () => connection() ? `Connected: ${connection().name}` : "" },
        { tag: "dl", children: [
          { tag: "dt", text: "Database" }, { tag: "dd", text: () => connection()?.database || "" },
          { tag: "dt", text: "Engine / host" }, { tag: "dd", text: () => connection()?.endpoint || "" },
          { tag: "dt", text: "Access" }, { tag: "dd", text: "Read-only by default. Writes require approval." },
        ] },
        { type: "Button", props: { text: "Disconnect", onClick: actions.disconnect, disabled: actions.connectionBusy } },
      ] },
      { tag: "p", attrs: { role: "status", hidden: () => !connection() || !actions.connectionMessage.get() }, text: actions.connectionMessage },
      { type: "Button", attrs: { id: "desk-settings-manage-connections" }, className: "desk-btn-primary",
        props: { text: "Manage Connections", onClick: actions.openDatabaseDrawer } },
    ],
    "Exports & Imports": [
      folderCard("exports", "Default Exports Folder", store.exportFolder),
      folderCard("imports", "Default Imports Folder", store.importFolder),
    ],
    Uploads: [uploads.node],
    "Data Grid": [checkSetting("desk-default-columns-pane", "Show Columns & Filters when opening tables", store.dbColumnsByDefault)],
    "SQL Editor": [checkSetting("desk-wrap-sql", "Wrap long lines in the SQL editor", store.dbSQLWrap)],
    "Keyboard & Safety": [{
      tag: "ul",
      attrs: { class: "desk-shortcuts-list" },
      children: [
        ["Ctrl+,", "Open Settings"],
        ["Escape", "Close Settings or the connection drawer, or cancel the active query or edit"],
        ...actions.shortcuts,
      ].map(([key, description]) => ({
        tag: "li",
        children: [{ tag: "code", text: key }, { tag: "span", text: description }],
      })),
    }],
  };

  const panel = renderNode({
    type: "Section",
    tag: "section",
    attrs: { id: "desk-settings-panel", class: "desk-tabpanel desk-settings", role: "region", "aria-labelledby": "desk-rail-settings-btn", hidden: () => !store.settingsActive.get() },
    children: [
      {
        type: "Section",
        tag: "header",
        className: "desk-settings-header",
        children: [
          { tag: "h2", attrs: { class: "desk-tabpanel-heading" }, text: "DataGrab Settings" },
          { type: "Button", attrs: { id: "desk-settings-close", "aria-label": "Close Settings" },
            props: { text: "×", onClick: actions.closeSettings } },
        ],
      },
      {
        type: "Section",
        tag: "section",
        className: "desk-settings-layout",
        children: [
          {
            type: "Stack",
            tag: "nav",
            attrs: { id: "desk-settings-categories", "aria-label": "Settings categories" },
            children: CATEGORIES.map((name, index) => ({
              tag: "button",
              attrs: { id: `desk-settings-category-${index}`, type: "button", class: "grex-button desk-button-icon",
                "aria-current": () => category.get() === name ? "page" : null },
              on: { click: () => category.set(name) },
              children: [
                categoryIcon(name),
                { tag: "span", text: name },
              ],
            })),
          },
          ...CATEGORIES.map((name) => ({
            type: "Section",
            tag: "section",
            className: "desk-settings-page",
            attrs: { hidden: () => category.get() !== name },
            children: [...(name === "Uploads" ? [] : [{ tag: "h3", text: name }]), ...content[name]],
          })),
        ],
      },
    ],
  }, { document: doc });
  return {
    element: panel.element,
    dispose() {
      panel.dispose();
      workspaceSelect.dispose();
      tableSelect.dispose();
      startupZoomSelect.dispose();
      uploads.dispose();
      for (const stop of radioDisposers) stop();
    },
  };
}
