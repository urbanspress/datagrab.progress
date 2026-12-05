/**
 * Pure Grex JS v1.0.0 Main IDE Workbench Entrypoint for DataGrab.
 * Zero wrapper elements, zero raw DOM writes, zero unsafe script calls, sole Grex AI identity.
 */
import { ForEach, Modal, batch, effect, renderNode, signal } from "../grex/grex.js";
import { createDeskApiClient } from "./api-client.js";
import { createAuthorPanelNode } from "./author-panel.js";
import { createDBStudioPanelNode } from "./db-studio-panel.js";
import { mountDeskTooltips } from "./desk-tooltips.js";
import { datagrabBadge, deskControlIcon, deskIcon, deskRailWatermark } from "./desk-icons.js";
import { createDeskMenus } from "./desk-menus.js";
import { createRadarPanelNode } from "./radar-panel.js";
import { createDNSPanelNode } from "./dns-panel.js";
import { createFleetPanelNode } from "./fleet-panel.js";
import { createGroxySidebarNode } from "./groxy-agent.js";
import { createOnboardingTour } from "./onboarding-tour.js";
import { createScorecardPanelNode } from "./scorecard-panel.js";
import { createSettingsPanel, DEFAULT_STARTUP_WORKSPACE, readDeskSettings, readStartupTable, resetDeskSettings, saveSetting, SPECIFIC_WORKSPACES,
  STARTUP_CATEGORY, STARTUP_ZOOM_PRESETS } from "./settings-panel.js";
import {
  buildAllowedPreviewOrigins,
  createStudioPanelNode,
  createStudioPreviewBridge,
  renderPreviewTree,
} from "./studio-panel.js";
import { createSupervisorPanelNode } from "./supervisor-panel.js";
import { DEFAULT_DESK_THEME, DESK_THEMES, applyDeskTheme, deskThemeFavorite, deskThemeSwatch, normalizeThemeMode, preferredDeskTheme, previewDeskTheme,
  resetDeskTheme, resolveDeskPalette, resolveInitialTheme } from "./theme.js";
import { createWorkspacePanelNode } from "./workspace-panel.js";

export const DESK_BUILD_DATE = "2026-12-02";
const STUDIO_MODES = ["database", "browser", "code"];
const STUDIO_SET = new Set(STUDIO_MODES);
const STUDIO_STORAGE_KEY = "groxy_desk_active_studio";
const STARTUP_SPLASH_MS = 4200;
const QUICK_THEME_IDS = Object.keys(DESK_THEMES).slice(0, 21);
const WORKSPACE_TARGETS = { grex: "#desk-preview-surface", fleet: "#desk-fleet-panel" };
const isWorkspace = (name) => Object.hasOwn(SPECIFIC_WORKSPACES, name);
const ZOOM_STORAGE_KEY = "datagrab.zoom.last";
const ZOOM_POLICY_KEY = "datagrab.zoom.policy";
const FIXED_ZOOM_KEY = "datagrab.zoom.fixed";
const LEGACY_ZOOM_KEY = "groxy_desk_ui_zoom";
const ZOOM_STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];
const ZOOM_PRESETS = [50, 75, 100, 125, 150, 175, 200];
const ZOOM_MIN = ZOOM_STEPS[0];
const ZOOM_MAX = ZOOM_STEPS.at(-1);
const ZOOM_DEFAULT = 100;

export function parseStudioHash(rawHash) {
  const m = /^#studio=(database|browser|code)$/.exec(String(rawHash || "").trim());
  return m ? m[1] : "";
}

function resolveInitialWorkspace(options, win, startupWorkspace, lastWorkspace) {
  if (options && STUDIO_SET.has(options.initialStudio)) {
    return options.initialStudio;
  }
  if (isWorkspace(startupWorkspace)) return startupWorkspace;
  try {
    const saved = win?.sessionStorage?.getItem(STUDIO_STORAGE_KEY);
    if (isWorkspace(saved)) return saved;
    const last = win?.localStorage?.getItem(STUDIO_STORAGE_KEY);
    if (isWorkspace(last)) return last;
  } catch {
    // Ignore storage failures in restricted contexts.
  }
  return isWorkspace(lastWorkspace) ? lastWorkspace : DEFAULT_STARTUP_WORKSPACE;
}

const DEFAULT_STYLE_PACKS = [
  { id: "emerald-editorial", label: "Emerald Editorial" },
  { id: "obsidian-tech", label: "Obsidian Developer Studio" },
  { id: "warm-commerce", label: "Warm Precision Commerce" },
  { id: "swiss-minimal", label: "Swiss Grid Minimal" },
  { id: "local-service-trust", label: "Local Service Trust" },
  { id: "creative-studio-bold", label: "Creative Studio Bold" },
  { id: "creator-academy", label: "Creator Academy" },
  { id: "wellness-organic", label: "Wellness Organic" },
];

const DEFAULT_BLUEPRINTS = [
  { id: "full_landing_page", label: "Full Landing Page" },
  { id: "hero_section", label: "Hero Section" },
  { id: "pricing_grid", label: "Pricing Grid (GrabDecimal)" },
  { id: "faq_accordion", label: "FAQ Accordion" },
  { id: "foreach_showcase", label: "ForEach Content Showcase" },
];

export function mountGroxyDeskWorkbench(rootEl, options = {}) {
  const doc = options.document || globalThis.document;
  const win = options.window || globalThis.window;
  const version = doc.documentElement.getAttribute("data-desk-version") || "local";
  const onboardingSeenKey = `datagrab.onboarding.v${version}.done`;
  const webview = win?.chrome?.webview;
  const detached = new URLSearchParams(win?.location?.search).get("detached") === "1";
  const nativeWindow = signal(false);
  const maximized = signal(false);
  const nativeFullscreen = signal(0);
  const documentFullscreen = signal(0);
  const fullscreenMode = () => nativeFullscreen.get() || documentFullscreen.get();
  const fullscreenIcons = [
    deskControlIcon(doc, "fullscreenExpand"),
    deskIcon(doc, "fullscreenTitlebar", "desk-icon-fullscreen-windowed", "20px"),
    deskIcon(doc, "fullscreenBorderless", "desk-icon-fullscreen-borderless", "20px"),
  ];
  const settingsCategory = signal(STARTUP_CATEGORY);
  const themePickerOpen = signal(false);
  const layoutRedo = [];
  if (!rootEl) {
    throw new Error("mountGroxyDeskWorkbench requires a root DOM element.");
  }

  const zoomPercent = signal(ZOOM_DEFAULT);
  const zoomMenuOpen = signal(false);
  let zoomDirty = false;
  let zoomSync = Promise.resolve();
  const readLocal = (key) => {
    try { return win?.localStorage?.getItem(key); } catch { return null; }
  };
  const saveLocal = (key, value) => {
    try { win?.localStorage?.setItem(key, String(value)); } catch { /* The desktop host can still persist it. */ }
  };
  let hostDesktop = {};
  try {
    hostDesktop = JSON.parse(doc.documentElement.getAttribute("data-desk-preferences") || "{}") || {};
  } catch {
    // Static workbench previews may have no desktop preferences.
  }
  const zoomPolicy = signal((readLocal(ZOOM_POLICY_KEY) ?? hostDesktop.zoom_policy) === "fixed" ? "fixed" : "remember");
  const fixedZoom = signal([Number(readLocal(FIXED_ZOOM_KEY)), hostDesktop.fixed_zoom]
    .find((zoom) => STARTUP_ZOOM_PRESETS.includes(zoom)) ?? ZOOM_DEFAULT);
  const validZoom = (zoom) => Number.isInteger(zoom) && zoom >= ZOOM_MIN && zoom <= ZOOM_MAX;
  const lastZoom = [readLocal(ZOOM_STORAGE_KEY), readLocal(LEGACY_ZOOM_KEY), doc.documentElement.getAttribute("data-desk-zoom")]
    .map(Number).find(validZoom) ?? ZOOM_DEFAULT;

  function persistLastZoom() {
    if (!zoomDirty || !webview || !apiClient.hasSession() || !apiClient.setZoom) return;
    zoomDirty = false;
    const percent = zoomPercent.peek();
    zoomSync = zoomSync.then(() => apiClient.setZoom(percent)).catch(() => {});
  }

  function setZoom(value, persist = true) {
    const percent = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(value)));
    doc.documentElement.style.setProperty("--desk-ui-zoom", String(percent / 100));
    zoomPercent.set(percent);
    if (persist) {
      saveLocal(ZOOM_STORAGE_KEY, percent);
      zoomDirty = true;
      persistLastZoom();
    }
  }

  function stepZoom(direction) {
    const current = zoomPercent.peek();
    const next = direction > 0 ? ZOOM_STEPS.find((percent) => percent > current) :
      ZOOM_STEPS.findLast((percent) => percent < current);
    if (next !== undefined) setZoom(next);
  }

  function zoomFromWheel(event) {
    if (!event.deltaY) return;
    event.preventDefault();
    stepZoom(-Math.sign(event.deltaY));
  }
  saveLocal(ZOOM_STORAGE_KEY, lastZoom);
  saveLocal(ZOOM_POLICY_KEY, zoomPolicy.peek());
  saveLocal(FIXED_ZOOM_KEY, fixedZoom.peek());
  setZoom(zoomPolicy.peek() === "fixed" ? fixedZoom.peek() : lastZoom, false);

  const apiClient =
    options.apiClient ||
    createDeskApiClient({
      baseUrl: options.baseUrl || "",
      bearerToken: options.session ? options.session.bearer_token : "",
      csrfToken: options.session ? options.session.csrf_token : "",
      fetchImpl: options.fetchImpl,
    });

  const preferences = readDeskSettings(win);
  const exportFolder = signal(readLocal("datagrab.folders.exports") ?? hostDesktop.export_folder ?? "");
  const importFolder = signal(readLocal("datagrab.folders.imports") ?? hostDesktop.import_folder ?? "");
  const setDesktopPreference = async (patch) => {
    if (apiClient.hasSession() && apiClient.setDesktopPreferences) return apiClient.setDesktopPreferences(patch);
    return patch;
  };
  const changeZoomPolicy = (policy, preset = fixedZoom.peek()) => {
    zoomPolicy.set(policy);
    fixedZoom.set(preset);
    saveLocal(ZOOM_POLICY_KEY, policy);
    saveLocal(FIXED_ZOOM_KEY, preset);
    return setDesktopPreference({ zoom_policy: policy, fixed_zoom: preset });
  };
  const setTransferFolder = async (kind, path) => {
    const key = kind === "exports" ? "export_folder" : "import_folder";
    const updated = await setDesktopPreference({ [key]: path.trim() });
    (kind === "exports" ? exportFolder : importFolder).set(updated[key]);
    saveLocal(`datagrab.folders.${kind}`, updated[key]);
  };
  const hostPreference = (key) => doc.documentElement.getAttribute(`data-desk-${key}-workspace`);
  const startupWorkspace = [preferences.startupWorkspace, hostPreference("startup")]
    .find((name) => name === "last" || isWorkspace(name)) || DEFAULT_STARTUP_WORKSPACE;
  const specificStartupWorkspace = [startupWorkspace, preferences.specificStartupWorkspace, hostPreference("specific")]
    .find(isWorkspace) || DEFAULT_STARTUP_WORKSPACE;
  const initialWorkspace = resolveInitialWorkspace(options, win, startupWorkspace, hostPreference("last"));
  let startupSync = Promise.resolve();
  let tunnelListRevision = 0;
  const persistStartup = (patch) => {
    if (webview && apiClient.hasSession() && apiClient.setStartup) {
      startupSync = startupSync.then(() => apiClient.setStartup(patch)).catch(() => {});
    }
  };
  let themeRevision = 0;
  let themeSync = Promise.resolve();
  let favoriteThemeSync = Promise.resolve();
  let previewedTheme = null;
  const favoriteThemes = hostDesktop.favorite_themes ?? preferences.favoriteThemes;
  const store = {
    themeMode: signal(resolveDeskPalette(doc.documentElement.getAttribute("data-desk-theme")) || resolveInitialTheme(doc, win)),
    favoriteThemes: signal(Array.isArray(favoriteThemes)
      ? favoriteThemes.filter((id) => Object.hasOwn(DESK_THEMES, id)) : []),
    activeStudio: signal(WORKSPACE_TARGETS[initialWorkspace] ? "code" : initialWorkspace),
    settingsActive: signal(false),
    startupWorkspace: signal(startupWorkspace),
    specificStartupWorkspace: signal(specificStartupWorkspace),
    startupTable: signal(readStartupTable(win, doc.documentElement.getAttribute("data-desk-startup-table"))),
    zoomPolicy,
    fixedZoom,
    exportFolder,
    importFolder,
    dbColumnsByDefault: signal(preferences["desk-default-columns-pane"] !== false),
    dbSQLWrap: signal(preferences["desk-wrap-sql"] !== false),
    sessionReady: signal(apiClient.hasSession()),
    treeEntries: signal(options.initialEntries || []),
    activePath: signal(options.initialActivePath || "src/desk.grab"),
    activeSHA256: signal(""),
    activeSizeBytes: signal("0"),
    activeFileContent: signal(
      options.initialFileContent || "Select any workspace file to inspect cleanly."
    ),
    checkDiagnostics: signal("Click Run grab check to validate syntax & formatting."),
    workers: signal(options.initialWorkers || []),
    activeLogsText: signal("Select a worker and click View Logs."),
    snapshots: signal(options.initialSnapshots || []),
    groxyResponse: signal(options.initialGroxyResponse || null),
    workbenchMode: signal(options.initialMode || "split"),
    previewViewport: signal("base"),
    stylePacks: signal(DEFAULT_STYLE_PACKS),
    blueprints: signal(DEFAULT_BLUEPRINTS),
    selectedStylePack: signal("emerald-editorial"),
    selectedBlueprint: signal("full_landing_page"),
    synthesizedLayout: signal(null),
    undoStack: signal([]),
    scorecardReport: signal(null),
    boostProposal: signal(null),
    mcpTools: signal([]),
    mcpLastOutput: signal("Unified grab mcp, GrabLab CMS, and Grex Builder outputs appear here."),
    fleetNodes: signal([]),
    fleetDeployPlan: signal(null),
    dbConnections: signal([]),
    dbTunnels: signal([]),
    dbDrawerOpen: signal(false),
    dbConnectionStatus: signal(""),
    codeSidebarCollapsed: signal(false),
    browserStatus: signal({ origin: "", message: "" }),
    browserSelection: signal(null),
    browserBrand: signal(null),
    groxyPrompt: signal(""),
    dnsPlan: signal(null),
    httpsPlan: signal(null),
    authorPlan: signal(null),
    ollamaStatus: signal(null),
  };

  function setActiveStudio(nextStudio, persist = true, workspace = nextStudio) {
    if (!STUDIO_SET.has(nextStudio)) {
      return false;
    }
    closeThemePicker();
    batch(() => {
      store.activeStudio.set(nextStudio);
      store.settingsActive.set(false);
    });
    if (persist) {
      persistStartup({ last: workspace });
      try {
        win?.sessionStorage?.setItem(STUDIO_STORAGE_KEY, workspace);
        win?.localStorage?.setItem(STUDIO_STORAGE_KEY, workspace);
      } catch {
        // Ignore storage failures in restricted contexts.
      }
      if (win && win.location) {
        try {
          const targetHash = `#studio=${nextStudio}`;
          if (win.location.hash !== targetHash) {
            win.location.hash = targetHash;
          }
        } catch {
          // Ignore location hash failures in restricted contexts.
        }
      }
    }
    return true;
  }

  async function refreshTree(dir = ".") {
    if (!apiClient.hasSession()) return [];
    const data = await apiClient.workspaceTree(dir);
    const list = Array.isArray(data.entries) ? data.entries : [];
    store.treeEntries.set(list);
    return list;
  }

  async function openFile(relPath) {
    store.activePath.set(relPath);
    if (!apiClient.hasSession()) return null;
    const fc = await apiClient.workspaceRead(relPath);
    store.activePath.set(fc.path);
    store.activeSHA256.set(fc.sha256 || "");
    store.activeSizeBytes.set(fc.size_bytes || "0");
    store.activeFileContent.set(fc.content || "");
    return fc;
  }

  async function runActiveFileCheck() {
    const active = String(store.activePath.peek() || "");
    const grabFile = active.endsWith(".grab") ? active : "src/desk.grab";
    const tmplFile = active.endsWith(".grab.html") ? active : "";
    store.checkDiagnostics.set("Running grab check & canonical format parity...");
    const res = await apiClient.workspaceCheck(grabFile, tmplFile);
    store.checkDiagnostics.set(
      `${res.diagnostics || "Completed."} (grab_check_ok=${res.grab_check_ok}, format_clean=${res.format_clean})`
    );
    return res;
  }

  async function refreshWorkers() {
    if (!apiClient.hasSession()) return [];
    const data = await apiClient.listWorkers();
    const list = Array.isArray(data.workers) ? data.workers : [];
    store.workers.set(list);
    return list;
  }

  async function refreshSnapshots() {
    if (!apiClient.hasSession()) return [];
    const data = await apiClient.groxySnapshots();
    const list = Array.isArray(data.snapshots) ? data.snapshots : [];
    store.snapshots.set(list);
    return list;
  }

  async function hydrateTheme() {
    const revision = themeRevision;
    try {
      const pref = await apiClient.getTheme();
      if (pref?.theme && revision === themeRevision) {
        const id = resolveDeskPalette(pref.palette) || resolveInitialTheme(doc, win, pref.theme);
        if (!previewedTheme) {
          applyDeskTheme(id, doc, null, win);
          syncNativeTheme(id);
        }
        store.themeMode.set(id);
      }
    } catch {
      // Preserve SSR initial theme if preference read fails.
    }
  }

  async function hydrateWorkspace() {
    if (!apiClient.hasSession()) return;
    store.sessionReady.set(true);
    await hydrateTheme();
    await Promise.all([
      refreshTree(".").catch(() => []),
      refreshWorkers().catch(() => []),
      refreshSnapshots().catch(() => []),
      actions.loadMcpTools().catch(() => []),
      actions.loadStudioCatalog().catch(() => null),
      actions.loadFleetNodes().catch(() => []),
      actions.loadDBConnections().catch(() => []),
      actions.loadDBTunnels().catch(() => []),
      actions.authorOllamaStatus().catch(() => null),
    ]);
  }

  const actions = {
    refreshTree,
    openFile,
    grabmanInitPlan: (payload) => apiClient.grabmanInitPlan(payload),
    grabmanInit: (payload) => apiClient.grabmanInit(payload),
    grabmanDoctor: (dir) => apiClient.grabmanDoctor(dir, false),
    grabmanSolveVerify: (dir) => apiClient.grabmanSolveVerify(dir),
    refreshWorkers,
    startWorker: async (payload) => {
      const snap = await apiClient.startWorker(payload);
      await refreshWorkers();
      return snap;
    },
    reloadWorker: async (id) => {
      const snap = await apiClient.reloadWorker(id);
      await refreshWorkers();
      return snap;
    },
    stopWorker: async (id) => {
      const snap = await apiClient.stopWorker(id);
      await refreshWorkers();
      return snap;
    },
    loadWorkerLogs: async (id) => {
      const data = await apiClient.workerLogs(id);
      const lines = Array.isArray(data.logs)
        ? data.logs.map((l) => `[${l.seq} ${l.stream}] ${l.line}`).join("\n")
        : "";
      store.activeLogsText.set(lines || `No buffered log lines for ${id}.`);
    },
    askGroxy: async (payload) => {
      const resp = await apiClient.groxyAsk(payload);
      store.groxyResponse.set(resp);
      await refreshSnapshots().catch(() => []);
      return resp;
    },
    applyGroxyMutation: async (payload) => {
      const res = await apiClient.groxyApply(payload);
      await Promise.all([
        openFile(res.target_path).catch(() => null),
        refreshTree(".").catch(() => []),
        refreshSnapshots().catch(() => []),
      ]);
      return res;
    },
    restoreSnapshot: async (snapshotId) => {
      const res = await apiClient.groxyRestore(snapshotId);
      await Promise.all([
        openFile(res.target_path).catch(() => null),
        refreshTree(".").catch(() => []),
        refreshSnapshots().catch(() => []),
      ]);
      return res;
    },
    loadMcpTools: async () => {
      if (typeof apiClient.mcpTools !== "function" || !apiClient.hasSession()) return [];
      const data = await apiClient.mcpTools();
      const list = Array.isArray(data.tools) ? data.tools : [];
      store.mcpTools.set(list);
      return list;
    },
    callMcpTool: async (payload) => {
      const res = await apiClient.mcpCall(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    loadStudioCatalog: async (studioUrl = "") => {
      if (typeof apiClient.studioDesignSystem !== "function" || !apiClient.hasSession()) return null;
      const cat = await apiClient.studioDesignSystem(studioUrl);
      if (Array.isArray(cat.style_packs) && cat.style_packs.length > 0) {
        store.stylePacks.set(cat.style_packs);
      }
      if (Array.isArray(cat.blueprints) && cat.blueprints.length > 0) {
        store.blueprints.set(cat.blueprints);
      }
      return cat;
    },
    synthesizeStudio: async (payload) => {
      const res = await apiClient.studioSynthesize(payload);
      if (res && res.grex_layout) {
        store.synthesizedLayout.set(res.grex_layout);
      }
      if (res && res.scorecard) {
        store.scorecardReport.set(res.scorecard);
      }
      return res;
    },
    applyStudioLayout: async (payload) => {
      const res = await apiClient.studioLayoutApply(payload);
      if (res && res.command && res.command.type === "applyAiLayout") {
        layoutRedo.length = 0;
        const cur = store.undoStack.peek() || [];
        store.undoStack.set([...cur, res.command]);
      }
      await refreshSnapshots().catch(() => []);
      return res;
    },
    undoStudioLayout: () => {
      const stack = store.undoStack.peek() || [];
      if (stack.length === 0) return false;
      const top = stack[stack.length - 1];
      store.undoStack.set(stack.slice(0, -1));
      if (top && Object.prototype.hasOwnProperty.call(top, "before")) {
        const before = top.before || null;
        layoutRedo.push({ command: top, before, after: store.synthesizedLayout.peek() });
        store.synthesizedLayout.set(before);
      }
      return true;
    },
    runV2Audit: async (payload) => {
      const rep = await apiClient.groxyAudit(payload);
      store.scorecardReport.set(rep);
      return rep;
    },
    proposeBoost: async (payload) => {
      const res = await apiClient.groxyBoost(payload);
      store.boostProposal.set(res);
      if (res && res.proposal && res.proposal.before_report) {
        store.scorecardReport.set(res.proposal.before_report);
      }
      await refreshSnapshots().catch(() => []);
      return res;
    },
    approveBoost: async (payload) => {
      const res = await apiClient.groxyBoostApprove(payload);
      const boost = store.boostProposal.peek();
      if (boost && boost.proposal) {
        if (boost.proposal.after_report) {
          store.scorecardReport.set(boost.proposal.after_report);
        }
        if (boost.proposal.proposed_layout) {
          store.synthesizedLayout.set(boost.proposal.proposed_layout);
        }
      }
      if (res && res.target_path && !String(res.target_path).includes(":")) {
        await openFile(res.target_path).catch(() => null);
      }
      await refreshSnapshots().catch(() => []);
      return res;
    },
    loadFleetNodes: async () => {
      if (typeof apiClient.fleetNodes !== "function" || !apiClient.hasSession()) return [];
      const data = await apiClient.fleetNodes();
      const list = Array.isArray(data.nodes) ? data.nodes : [];
      store.fleetNodes.set(list);
      return list;
    },
    fleetVerifyNode: async (payload) => {
      const res = await apiClient.fleetVerifyNode(payload);
      await actions.loadFleetNodes().catch(() => []);
      return res;
    },
    fleetValidateDNA: (payload) => apiClient.fleetValidateDNA(payload),
    fleetDeployPlan: async (payload) => {
      const res = await apiClient.fleetDeployPlan(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    fleetDeployApply: async (payload) => {
      const res = await apiClient.fleetDeployApply(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    fleetRestoreSnapshot: async (payload) => {
      const res = await apiClient.fleetRestoreSnapshot(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    loadDBConnections: async () => {
      if (typeof apiClient.dbConnectionsList !== "function" || !apiClient.hasSession()) return [];
      const data = await apiClient.dbConnectionsList();
      const list = Array.isArray(data.connections) ? data.connections : [];
      store.dbConnections.set(list);
      return list;
    },
    saveDBConnection: async (payload) => {
      if (typeof apiClient.dbConnectionSave !== "function" || !apiClient.hasSession()) return null;
      const data = await apiClient.dbConnectionSave(payload);
      if (Array.isArray(data.connections)) {
        store.dbConnections.set(data.connections);
      } else {
        await actions.loadDBConnections().catch(() => []);
      }
      return data.connection || null;
    },
    connectDBConnection: async (payload) => {
      const data = await apiClient.dbConnectionConnect(payload);
      if (Array.isArray(data.connections)) store.dbConnections.set(data.connections);
      await actions.loadDBTunnels().catch(() => []);
      return data;
    },
    deleteDBConnection: async (id) => {
      if (typeof apiClient.dbConnectionDelete !== "function" || !apiClient.hasSession()) return null;
      const data = await apiClient.dbConnectionDelete(id);
      if (Array.isArray(data.connections)) {
        store.dbConnections.set(data.connections);
      } else {
        await actions.loadDBConnections().catch(() => []);
      }
      return data;
    },
    loadDBTunnels: async () => {
      if (typeof apiClient.dbTunnels !== "function" || !apiClient.hasSession()) return;
      const revision = ++tunnelListRevision;
      const data = await apiClient.dbTunnels();
      if (revision !== tunnelListRevision || !Array.isArray(data.tunnels)) return;
      store.dbTunnels.set(data.tunnels);
      return data.tunnels;
    },
    dbTunnelOpen: async (payload) => {
      const res = await apiClient.dbTunnelOpen(payload);
      await actions.loadDBTunnels().catch(() => []);
      return res;
    },
    dbTunnelClose: async (payload) => {
      const res = await apiClient.dbTunnelClose(payload);
      await actions.loadDBTunnels().catch(() => []);
      return res;
    },
    dbSchema: (target) => apiClient.dbSchema(target),
    dbRows: (payload, signal) => apiClient.dbRows(payload, signal),
    dbQuery: (payload, signal) => apiClient.dbQuery(payload, signal),
    dbCompare: (payload) => apiClient.dbCompare(payload),
    dbExportPage: (payload) => apiClient.dbExportPage(payload),
    dbExportDiagram: (payload) => apiClient.dbExportDiagram(payload),
    saveDesktopExport: (name, body) => apiClient.saveDesktopExport(name, body),
    gallery: webview && apiClient.getTableUpload && {
      ready: store.sessionReady.get,
      getTableUpload: apiClient.getTableUpload,
      setTableUpload: apiClient.setTableUpload,
      loadUpload: apiClient.loadUpload,
    },
    dbImportPlan: (payload) => apiClient.dbImportPlan(payload),
    dbImportApply: (payload) => apiClient.dbImportApply(payload),
    dbRestorePlan: (payload) => apiClient.dbRestorePlan(payload),
    dbRestore: (payload) => apiClient.dbRestoreSnapshot(payload),
    dbMutatePlan: async (payload) => {
      const res = await apiClient.dbMutatePlan(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    dbMutateApply: async (payload) => {
      const res = await apiClient.dbMutateApply(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    dbMediaPlan: (payload) => apiClient.dbMediaPlan(payload),
    dbMediaApply: async (payload) => {
      const res = await apiClient.dbMediaApply(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    dnsVaultSave: (payload) => apiClient.dnsVaultSave(payload),
    dnsPlan: async (payload) => {
      const res = await apiClient.dnsPlan(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    dnsApply: async (payload) => {
      const res = await apiClient.dnsApply(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    httpsPreflight: async (payload) => {
      const res = await apiClient.httpsPreflight(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    httpsApply: async (payload) => {
      const res = await apiClient.httpsApply(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    authorInitPlan: async (payload) => {
      const res = await apiClient.authorInitPlan(payload);
      await refreshSnapshots().catch(() => []);
      return res;
    },
    authorInitApply: async (payload) => {
      const res = await apiClient.authorInitApply(payload);
      await Promise.all([refreshTree(".").catch(() => []), refreshSnapshots().catch(() => [])]);
      return res;
    },
    authorOllamaStatus: async (url = "") => {
      if (typeof apiClient.authorOllamaStatus !== "function" || !apiClient.hasSession()) return null;
      const st = await apiClient.authorOllamaStatus(url);
      store.ollamaStatus.set(st);
      return st;
    },
    authorOllamaStart: async (payload = {}) => {
      const res = await apiClient.authorOllamaStart(payload);
      await actions.authorOllamaStatus().catch(() => null);
      return res;
    },
  };

  function syncNativeTheme(id) {
    const tokens = DESK_THEMES[id].tokens;
    const colors = { accent: tokens["--grex-accent"], background: tokens["--grex-bg"] };
    sendNative("win_theme_accent", colors);
    return colors;
  }

  const selectTheme = (id) => {
    const revision = ++themeRevision;
    previewedTheme = null;
    applyDeskTheme(id, doc, null, win, true);
    store.themeMode.set(id);
    const colors = syncNativeTheme(id);
    if (apiClient.hasSession() && typeof apiClient.setTheme === "function") {
      themeSync = themeSync.then(() => {
        if (revision === themeRevision) return apiClient.setTheme(normalizeThemeMode(id), webview ? { palette: id, ...colors } : undefined);
      }).catch(() => {});
    }
    return themeSync;
  };

  const toggleTheme = () => selectTheme(preferredDeskTheme(normalizeThemeMode(store.themeMode.peek()) === "dark" ? "light" : "dark", win));

  function previewTheme(id) {
    if (previewedTheme === id) return;
    previewedTheme = id;
    previewDeskTheme(id, doc);
    syncNativeTheme(id);
  }

  function restoreCommittedTheme() {
    if (!previewedTheme) return;
    previewedTheme = null;
    const id = store.themeMode.peek();
    previewDeskTheme(id, doc);
    syncNativeTheme(id);
  }

  const focusSelector = (selector) => {
    if (doc && typeof doc.querySelector === "function") {
      const el = doc.querySelector(selector);
      if (el && typeof el.focus === "function") {
        el.focus();
      }
    }
  };

  const openDatabaseDrawer = () => {
    setActiveStudio("database");
    db.openConnections();
  };

  const openSettings = (category) => {
    closeThemePicker();
    aboutOpen.set(false);
    if (category) settingsCategory.set(category);
    store.settingsActive.set(true);
    focusSelector(category ? "#desk-settings-categories [aria-current]" : "#desk-rail-settings-btn");
  };

  const returnToDatabase = (selector = "#desk-panel-database") => {
    batch(() => {
      setActiveStudio("database");
      db.showView("data");
    });
    focusSelector(selector);
  };
  const closeSettings = () => returnToDatabase();
  const toggleSettings = () => store.settingsActive.peek() ? closeSettings() : openSettings();

  const searchSchema = () => {
    setActiveStudio("database");
    db.openTablePicker();
  };
  const sendNative = (type, fields) => {
    if (nativeWindow.peek()) webview.postMessage(JSON.stringify({ type, ...fields }));
  };
  const syncFullscreen = () => {
    const active = Boolean(doc.fullscreenElement);
    if (active === Boolean(documentFullscreen.peek())) return;
    documentFullscreen.set(active ? 1 : 0);
    const screen = win?.screen;
    settleFullscreen(active, screen ? screen.height - screen.availHeight - Math.max(0, (screen.availTop || 0) - (screen.top || 0)) : 0);
  };
  const canUseDocumentFullscreen = () => doc.fullscreenEnabled !== false &&
    typeof doc.documentElement.requestFullscreen === "function";
  const canToggleFullscreen = () => nativeWindow.get() || canUseDocumentFullscreen();
  let fullscreenAnimation;
  function settleFullscreen(entering, bottomInset = 0) {
    closeThemePicker();
    fullscreenAnimation?.cancel();
    fullscreenAnimation = null;
    if (win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      return;
    }
    const inset = Number.isFinite(bottomInset) ? bottomInset / (rendered.element.currentCSSZoom || 1) : 0;
    if (entering && inset <= 0) return;
    fullscreenAnimation = rendered.element.animate?.(entering ? [
      { clipPath: `inset(0 0 ${inset}px 0)` },
      { clipPath: "inset(0)" },
    ] : [
      { transform: "scale(0.99)" },
      { transform: "scale(1)" },
    ], { duration: 220, easing: "cubic-bezier(.16, 1, .3, 1)" });
  }

  const exitFullscreen = async () => {
    try {
      if (doc.fullscreenElement) await doc.exitFullscreen();
      else if (nativeWindow.peek()) sendNative("win_exit_fullscreen");
    } catch {
      // The document can leave fullscreen before the requested exit runs.
    } finally {
      syncFullscreen();
    }
  };
  const toggleFullscreen = async () => {
    try {
      if (nativeWindow.peek()) sendNative("win_toggle_fullscreen");
      else if (documentFullscreen.peek() === 2) await exitFullscreen();
      else if (doc.fullscreenElement) documentFullscreen.set(2);
      else if (canUseDocumentFullscreen()) await doc.documentElement.requestFullscreen();
    } catch {
      // The browser can deny a document fullscreen request.
    } finally {
      syncFullscreen();
    }
  };

  const zoomItems = () => [...doc.querySelectorAll("#desk-zoom-preset-menu button")];
  const closeZoomMenu = (restoreFocus = false) => {
    zoomMenuOpen.set(false);
    if (restoreFocus) focusSelector("#desk-zoom-reset-btn");
  };
  const openZoomMenu = (last = false) => {
    zoomMenuOpen.set(true);
    const items = zoomItems();
    (last ? items.at(-1) : items[0])?.focus();
  };
  const zoomOption = (percent) => ({
    tag: "button",
    attrs: { type: "button", class: "desk-menu-command", role: "menuitemradio", tabindex: "-1",
      "aria-checked": () => String(zoomPercent.get() === percent) },
    children: [
      { tag: "span", text: percent === 100 ? "100% (Actual size)" : `${percent}%` },
      { tag: "span", attrs: { "aria-hidden": "true" }, text: () => zoomPercent.get() === percent ? "✓" : "" },
    ],
    on: { click: () => {
      closeZoomMenu(true);
      return setZoom(percent);
    } },
  });
  const zoomMenu = {
    tag: "section",
    attrs: { id: "desk-zoom-preset-menu", class: "desk-menu-popup", role: "menu", "aria-labelledby": "desk-zoom-reset-btn",
      hidden: () => !zoomMenuOpen.get() },
    on: { keydown: (event) => {
      const { key } = event;
      if (key === "Tab") closeZoomMenu(true);
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
      event.preventDefault();
      const items = zoomItems();
      const index = items.indexOf(doc.activeElement);
      if (key === "Home") items[0]?.focus();
      else if (key === "End") items.at(-1)?.focus();
      else items[(index + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } },
    children: ZOOM_PRESETS.map(zoomOption),
  };

  const windowButton = (id, command, label, restored = false) => ({
    type: "Button",
    id,
    className: "desk-window-button",
    attrs: { id, "data-tooltip": label, "aria-label": label, "data-restored": restored, hidden: () => !nativeWindow.get() },
    props: {
      type: "button",
      onClick: () => command === "win_toggle_maximize" && nativeFullscreen.peek() ? exitFullscreen() : sendNative(command),
    },
  });

  const railAction = (id, label, icon, click, attrs = {}) => ({
    tag: "button",
    attrs: { id, type: "button", class: "desk-rail-btn", "aria-label": label, "data-tooltip": label, ...attrs },
    on: { click },
    children: [icon],
  });

  function closeThemePicker(restoreFocus = false) {
    if (!themePickerOpen.peek()) return;
    themePickerOpen.set(false);
    restoreCommittedTheme();
    if (restoreFocus) doc.getElementById("desk-rail-theme-btn")?.focus({ preventScroll: true });
  }

  function toggleThemePicker() {
    if (themePickerOpen.peek()) return closeThemePicker(true);
    if (store.activeStudio.peek() !== "database" || store.settingsActive.peek()) setActiveStudio("database");
    aboutOpen.set(false);
    themePickerOpen.set(true);
    doc.getElementById("desk-db-theme-picker")?.focus({ preventScroll: true });
  }

  const persistThemeFavorites = (next, patch) => {
    store.favoriteThemes.set(next);
    saveSetting(win, "favoriteThemes", next);
    favoriteThemeSync = favoriteThemeSync.then(() => setDesktopPreference(patch)).catch(() => {});
    return favoriteThemeSync;
  };
  const themeFavorite = (id, label, inMenu) => deskThemeFavorite(doc, label,
    () => store.favoriteThemes.get().includes(id), () => {
      const current = store.favoriteThemes.peek();
      const favorite = !current.includes(id);
      const next = favorite ? [...current, id] : current.filter((palette) => palette !== id);
      return persistThemeFavorites(next, { theme_favorite: { palette: id, favorite } });
    }, inMenu);
  const favoriteChoices = () => QUICK_THEME_IDS.filter((id) => store.favoriteThemes.get().includes(id));
  const quickThemeChoices = () => {
    const active = store.themeMode.get();
    return [active, ...favoriteChoices().filter((id) => id !== active)];
  };
  const themePicker = {
    type: "Section",
    attrs: { id: "desk-db-theme-picker", class: "desk-db-theme-picker", role: "group", tabindex: "-1",
      "aria-label": "Quick Theme Picker", hidden: () => !themePickerOpen.get() },
    on: { pointerleave: restoreCommittedTheme, mouseleave: restoreCommittedTheme },
    children: [
      ForEach({ items: quickThemeChoices, key: (id) => id, parent: { tag: "section", attrs: { class: "desk-db-theme-choices" } },
        render: (entry) => {
          const id = entry.peek();
          const { label } = DESK_THEMES[id];
          return {
            tag: "button",
            attrs: { type: "button", class: "desk-rail-theme-choice", "aria-label": label, "data-tooltip": label,
              "aria-pressed": () => String(store.themeMode.get() === id) },
            on: {
              pointerenter: (event) => { if (event.pointerType !== "touch") previewTheme(id); },
              mouseenter: () => previewTheme(id), focus: () => previewTheme(id),
              click: () => { const saved = selectTheme(id); closeThemePicker(true); return saved; },
            },
            children: [deskThemeSwatch(doc, id, "24")],
          };
        },
      }, { document: doc }),
      { tag: "button", attrs: { type: "button", class: "grex-button desk-theme-empty", hidden: () => favoriteChoices().length > 0 },
        text: "Choose favorite themes", on: { click: () => openSettings("Themes") } },
    ],
  };

  const studioHeading = (title, id) => ({
    type: "Heading",
    attrs: { id },
    className: "desk-tabpanel-heading",
    props: { level: 2, text: title },
  });

  const studioIsVisible = (id) => store.activeStudio.get() === id && !store.settingsActive.get();
  const studioTabpanel = (id, title, children) => ({
    type: "Section",
    tag: "section",
    id: `desk-panel-${id}`,
    attrs: {
      id: `desk-panel-${id}`,
      role: "region",
      ...(id === "database" ? { "aria-label": title } : { "aria-labelledby": `desk-heading-${id}` }),
      tabindex: "0",
      hidden: () => !studioIsVisible(id),
      "aria-hidden": () => studioIsVisible(id) ? "false" : "true",
    },
    className: "desk-tabpanel",
    children: [
      id === "database"
        ? { type: "Heading", className: "desk-sr-only", props: { level: 2, text: title } }
        : studioHeading(title, `desk-heading-${id}`),
      ...children,
    ],
  });

  const database = createDBStudioPanelNode(store, actions, doc, win, {
    detached,
    themePicker: detached ? null : themePicker,
    themePickerOpen: themePickerOpen.get,
    canUndock: nativeWindow.get,
    openGoogleExport: webview ? (url) => webview.postMessage(JSON.stringify({ type: "open_google_export", url })) : null,
    browseSSHKey: webview && apiClient.browseSSHKey ? apiClient.browseSSHKey : null,
    undock: (spreadsheet) => webview.postMessage(JSON.stringify({ type: "win_undock_table", spreadsheet })),
    openGroxySetup: () => {
      store.dbDrawerOpen.set(false);
      store.groxyPrompt.set("Help me set up a read-only database connection in DataGrab. Explain which General and pinned SSH Tunnel settings I need, without asking for passwords or private keys.");
      setActiveStudio("code");
      focusSelector("#groxy-prompt-input textarea");
    },
  });
  const db = database.commands;
  if (detached) {
    store.activeStudio.set("database");
    const heading = signal("Spreadsheet");
    const message = signal("Loading spreadsheet…");
    const pane = renderNode({
      type: "Section", tag: "main",
      attrs: { class: "desk-root desk-detached-spreadsheet", "aria-labelledby": "desk-detached-title" },
      children: [{
        tag: "header", attrs: { class: "desk-detached-header" },
        children: [
          { tag: "h1", attrs: { id: "desk-detached-title" }, text: heading.get },
          { tag: "button", attrs: { id: "db-redock-table-btn", type: "button", class: "grex-button",
            disabled: () => !store.sessionReady.get() },
            text: "Re-dock",
            on: { click: () => webview.postMessage(JSON.stringify({ type: "win_redock_table" })) } },
        ],
      }, { tag: "p", attrs: { role: "status", class: "desk-detached-status", hidden: () => !message.get() },
        text: message.get }, database.node],
    }, { document: doc });
    rootEl.replaceChildren(pane.element);
    applyDeskTheme(store.themeMode.peek(), doc, null, win);
    let ready = false;
    const onSession = async (event) => {
      const msg = parseNativeMessage(event);
      if (msg?.type === "groxy-google-export-error") {
        message.set(msg.message);
        return;
      }
      if (ready || msg?.type !== "groxy-desk-session" || !msg.spreadsheet) return;
      ready = true;
      apiClient.setSession({ baseUrl: msg.url, bearerToken: msg.bearer_token, csrfToken: msg.csrf_token });
      store.sessionReady.set(apiClient.hasSession());
      if (store.sessionReady.peek()) void hydrateTheme();
      heading.set(msg.spreadsheet.table);
      try {
        await db.openSpreadsheet(msg.spreadsheet);
        message.set("");
      } catch (error) {
        message.set(error.message);
      }
    };
    if (typeof webview?.postMessage === "function") {
      webview.addEventListener("message", onSession);
      webview.postMessage(JSON.stringify({ type: "groxy-desk-ready" }));
    } else {
      message.set("Open this spreadsheet from the DataGrab desktop app.");
    }
    return {
      store, apiClient, element: pane.element,
      dispose() {
        webview?.removeEventListener("message", onSession);
        pane.dispose();
      },
    };
  }
  const inDatabase = (run) => () => {
    setActiveStudio("database");
    return run();
  };
  const toggleColumns = (animate = false) => {
    setActiveStudio("database");
    db.showView("data");
    return db.toggleColumns(animate);
  };
  const settingsGear = deskIcon(doc, "settings", "desk-rail-icon desk-rail-icon-settings", "34");
  const openDBView = (view, selector) => inDatabase(() => {
    db.showView(view);
    if (selector) focusSelector(selector);
  });
  const dialogOpen = signal(false);
  const aboutOpen = signal(false);
  const dialogPage = signal("");
  const dialogTitle = signal("");
  const dialogText = signal("");
  const dialogBusy = signal(false);
  const commandFilter = signal("");
  const openAbout = () => {
    aboutOpen.set(true);
    menus.selectAction("About");
    focusSelector("#desk-about-close-btn");
  };
  const closeAbout = () => {
    aboutOpen.set(false);
    returnToDatabase();
  };
  const showDialog = (page, title, message = "") => {
    batch(() => {
      dialogPage.set(page);
      dialogTitle.set(title);
      dialogText.set(message);
      dialogOpen.set(true);
    });
  };
  const helpDocument = (title, command) => () => {
    showDialog("text", title, "Loadingâ€¦");
    sendNative(command);
  };
  const exportConnections = () => {
    const json = JSON.stringify(db.connectionProfiles(), null, 2);
    const url = win.URL.createObjectURL(new win.Blob([json], { type: "application/json" }));
    const link = doc.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "datagrab-connections.json");
    link.click();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
  };
  const importConnections = async () => {
    const file = doc.querySelector("#desk-import-connections-file")?.files?.[0];
    if (!file || file.size > 1024 * 1024) {
      dialogText.set("Choose a DataGrab connection JSON file of up to 1 MB.");
      return;
    }
    dialogBusy.set(true);
    try {
      const profiles = JSON.parse(await file.text());
      if (!Array.isArray(profiles) || profiles.length > 200) throw new Error("Choose a DataGrab export of up to 200 profiles.");
      const count = await db.importProfiles(profiles);
      dialogText.set(`Imported ${count} connection profiles. Add any required credentials in Manage Connections.`);
    } catch (error) {
      dialogText.set(error instanceof SyntaxError ? "The selected file is not valid JSON." : error.message);
    } finally {
      dialogBusy.set(false);
    }
  };
  const resetLayout = () => {
    resetDeskSettings(win);
    resetDeskTheme(win);
    selectTheme(DEFAULT_DESK_THEME);
    persistThemeFavorites([], { reset_theme_favorites: true });
    batch(() => {
      settingsCategory.set(STARTUP_CATEGORY);
      store.startupWorkspace.set(DEFAULT_STARTUP_WORKSPACE);
      store.specificStartupWorkspace.set(DEFAULT_STARTUP_WORKSPACE);
      store.startupTable.set(null);
      store.dbColumnsByDefault.set(true);
      store.dbSQLWrap.set(true);
      store.codeSidebarCollapsed.set(false);
      store.workbenchMode.set("split");
      store.previewViewport.set("base");
      dialogOpen.set(false);
    });
    db.resetColumns();
    changeZoomPolicy("remember", ZOOM_DEFAULT).catch(() => {});
    setZoom(ZOOM_DEFAULT);
    persistStartup({ workspace: DEFAULT_STARTUP_WORKSPACE, specific: DEFAULT_STARTUP_WORKSPACE, table: null });
  };
  const textControl = (target) => target?.matches?.("textarea, input:is([type=text], [type=search], [type=url], [type=password], :not([type])), [contenteditable=true]");
  const edit = (command) => async (target) => {
    if (textControl(target) || command === "copy" && String(win?.getSelection?.() || "")) {
      if (textControl(target)) target.focus();
      if (command === "paste") {
        try {
          const value = await win.navigator.clipboard.readText();
          if (doc.activeElement === target) doc.execCommand("insertText", false, value);
        } catch {
          showDialog("text", "Paste", "Use Ctrl+V to paste from the system clipboard.");
        }
      } else {
        doc.execCommand?.(command);
      }
      return;
    }
    const activeDatabase = studioIsVisible("database");
    if (command === "undo") {
      if (activeDatabase && db.canRevert()) db.revert();
      else actions.undoStudioLayout();
    } else if (command === "redo") {
      if (activeDatabase && db.redo()) return;
      const latest = layoutRedo.at(-1);
      if (latest && latest.before === store.synthesizedLayout.peek()) {
        layoutRedo.pop();
        store.undoStack.set([...store.undoStack.peek(), latest.command]);
        store.synthesizedLayout.set(latest.after);
      }
    } else if (activeDatabase && await db.editGrid(command)) {
      return;
    } else if (command === "selectAll") {
      doc.execCommand?.("selectAll");
    }
  };
  const command = (label, run, shortcut, id, disabled) => ({ label, run, shortcut, id, disabled });
  const aboutCommand = {
    ...command("About DataGrab", openAbout),
    attrs: { "aria-haspopup": "dialog", "aria-controls": "desk-about-dialog" },
  };
  const closeTab = command("Close Tab", () => store.settingsActive.peek() ? closeSettings() : db.closeTab(),
    "Ctrl+W", "desk-menu-close-tab", () => !store.settingsActive.get() && !(studioIsVisible("database") && db.hasActiveTab()));
  const closeAll = command("Close All Tabs", () => {
    if (store.settingsActive.peek()) closeSettings();
    db.closeAllTabs();
  }, null, "desk-menu-close-all", () => !store.settingsActive.get() && !db.hasTabs());
  const keyEdit = {
    undo: command("Undo / Revert Edits", edit("undo"), "Ctrl+Z"),
    redo: command("Redo", edit("redo")),
    cut: command("Cut", edit("cut"), "Ctrl+X"),
    copy: command("Copy Cell / Selection", edit("copy"), "Ctrl+C"),
    paste: command("Paste", edit("paste"), "Ctrl+V"),
    selectAll: command("Select All", edit("selectAll"), "Ctrl+A"),
  };
  const nativeCommand = (label, type, shortcut) => command(label, () => sendNative(type), shortcut, undefined, () => !nativeWindow.get());
  const openDiagram = inDatabase(() => {
    db.showView("er");
    focusSelector("#db-subtab-er");
    return db.ensureSchema();
  });
  function openWorkspace(workspace, persist = true) {
    const selector = WORKSPACE_TARGETS[workspace];
    setActiveStudio(selector ? "code" : workspace, persist, workspace);
    if (workspace === "grex") store.workbenchMode.set("split");
    const section = selector && doc.querySelector(selector);
    if (section) {
      const accordion = section.closest?.("details");
      if (accordion) accordion.open = true;
      section.setAttribute("tabindex", "-1");
      section.focus();
    }
  }
  const installOnboarding = webview && hostDesktop.install_onboarding === true;
  let installWalkthroughActive = false;
  let startupReady = false;
  const onboarding = createOnboardingTour(doc, win, () => {
    const previousStudio = store.activeStudio.peek();
    const settingsWereOpen = store.settingsActive.peek();
    setActiveStudio("database", false);
    const restoreGrid = db.revealGridForTour();
    return () => {
      restoreGrid();
      if (store.activeStudio.peek() !== "database" || store.settingsActive.peek()) return;
      batch(() => {
        setActiveStudio(previousStudio, false);
        store.settingsActive.set(settingsWereOpen);
      });
    };
  }, () => {
    if (!installWalkthroughActive) return;
    installWalkthroughActive = false;
    apiClient.updateInstallOnboarding(true).catch(() => {});
  });
  let onboardingSeen = hostDesktop.onboarding_seen === true || readLocal(onboardingSeenKey) === "true";
  let onboardingClaim;
  let onboardingDisposed = false;

  function rememberOnboarding() {
    onboardingSeen = true;
    saveLocal(onboardingSeenKey, true);
  }

  function syncOnboarding() {
    if (onboardingClaim || !apiClient.hasSession() || onboardingDisposed) return;
    if (installOnboarding) {
      if (!startupReady) return;
      onboardingClaim = apiClient.updateInstallOnboarding(false).then(({ claimed }) => {
        if (!claimed || onboardingDisposed) return;
        installWalkthroughActive = true;
        onboarding.start();
      }).catch(() => { onboardingClaim = null; });
      return;
    }
    if (hostDesktop.onboarding_seen === true || !apiClient.setDesktopPreferences) return;
    onboardingClaim = apiClient.setDesktopPreferences({ onboarding_seen: true }).then((saved) => {
      const shouldStart = saved.onboarding_claimed === true && !onboardingSeen && !onboardingDisposed;
      rememberOnboarding();
      if (shouldStart) onboarding.start();
    }).catch(() => { onboardingClaim = null; });
  }

  function replayOnboarding() {
    if (!installOnboarding) {
      rememberOnboarding();
      if (webview) syncOnboarding();
    }
    onboarding.start();
  }

  const menuGroups = {
    File: [
      nativeCommand("New Window", "win_new_window", "Ctrl+Shift+N"),
      { ...command("New Connection...", inDatabase(() => db.openConnection("new")), null, "db-new-conn-btn"),
        attrs: { "aria-haspopup": "dialog", "aria-controls": "desk-db-conn-drawer" } },
      command("SQLite Database...", inDatabase(() => db.openConnection("sqlite"))),
      command("New Query", inDatabase(db.newQuery), "Ctrl+T"),
      command("New ER Diagram", openDiagram),
      command("Save Changes", inDatabase(db.saveChanges), "Ctrl+S", undefined, () => !db.canSave()),
      command("Export Data...", inDatabase(db.openAdvancedExport), "Ctrl+E"),
      closeTab, closeAll, nativeCommand("Exit", "win_close"),
    ],
    Edit: [
      ...Object.values(keyEdit),
    ],
    View: [
      command("Reload", () => win.location.reload(), "Ctrl+R"),
      nativeCommand("Toggle Dev Tools", "win_dev_tools", "F12"),
      command("Toggle Full Screen", toggleFullscreen, "F11", undefined, () => !canToggleFullscreen()),
      nativeCommand("Minimize", "win_minimize"),
      command("Toggle Left Sidebar", () => {
        const studio = store.activeStudio.peek();
        if (studio === "browser" || studio === "database") return;
        setActiveStudio(studio);
        store.codeSidebarCollapsed.set(!store.codeSidebarCollapsed.peek());
      }, "Ctrl+B", undefined, () => ["browser", "database"].includes(store.activeStudio.get())),
      command("Toggle Columns Pane", () => {
        const open = toggleColumns();
        focusSelector(open ? '#desk-db-columns-pane input[type="checkbox"]' : "#db-toggle-structure-btn");
      }, null, undefined, () => !db.hasTable()),
      command("Change Theme...", () => menus.show("Theme")),
      { ...closeTab, id: "desk-view-close-tab" }, { ...closeAll, id: "desk-view-close-all" },
      command("Close Tabs With Current DB", inDatabase(db.closeAllTabs), null, undefined, () => !db.connected() || !db.hasTabs()),
      // All open database tabs belong to the one active connection.
      command("Close Tabs But Current DB", undefined, null, undefined, () => true),
      command("Zoom In", () => stepZoom(1), "Ctrl+="),
      command("Zoom Out", () => stepZoom(-1), "Ctrl+-"),
      command("Reset Zoom", () => setZoom(ZOOM_DEFAULT), "Ctrl+0"),
    ],
    Database: [
      command("Manage Connections...", () => store.dbDrawerOpen.peek() ? store.dbDrawerOpen.set(false) : openDatabaseDrawer()),
      command("Refresh / Inspect Schema", inDatabase(db.inspectSchema)),
      command("Refresh Table Rows", inDatabase(db.refreshRows), null, undefined, () => !db.canRefreshRows()),
      command("Data Grid View", inDatabase(() => {
        db.showView("data");
        focusSelector(db.hasTable() ? "#db-toggle-structure-btn" : "#db-add-table-tab-btn");
      })),
      command("Table Structure View", openDBView("structure", "#db-toggle-structure-btn"), null, undefined, () => !db.hasTable()),
      command("SQL Generator View", openDBView("sql", "#db-ro-sql textarea")),
      command("ER Diagram View", openDiagram),
      command("Snapshot & Rollback Guard", inDatabase(db.openSnapshotGuard)),
      command("Disconnect", inDatabase(db.disconnect), null, undefined, () => !db.connected()),
    ],
    Browser: [
      command("Browser & Bestseller Radar", () => openWorkspace("browser"), null, "desk-tab-browser"),
      command("Origin Allowlist Policy", () => showDialog("text", "Origin Allowlist Policy",
        "The research browser accepts configured HTTPS origins only. Navigation and requests stay on the active origin. Configure GREX_DESK_BROWSER_ORIGINS or GREX_DESK_CMS_ORIGIN before launching DataGrab.")),
      command("Inspect Active URL", helpDocument("Inspect Active URL", "groxy-browser-inspect"),
        null, undefined, () => !store.browserStatus.get().origin),
    ],
    Tools: [
      command("Database Search", searchSchema, "Ctrl+P", "desk-action-search"),
      command("Command Palette", () => {
        commandFilter.set("");
        showDialog("palette", "Command Palette");
      }, "F1", "desk-command-search"),
      command("SQL Generator", openDBView("sql", "#db-ro-sql textarea")),
      command("Import Data...", openDBView("export", "#db-import-path input")),
      command("Code Studio", () => openWorkspace("code"), null, "desk-tab-code"),
      command("Grex Visual Builder", () => openWorkspace("grex"), null, "desk-tab-grex"),
      command("Server & Fleet", () => openWorkspace("fleet"), null, "desk-tab-fleet"),
      command("Export Connections", exportConnections, null, undefined, () => !db.connectionProfiles().length || !win?.URL?.createObjectURL),
      command("Import Connections", () => showDialog("import", "Import Connections",
        "Choose a DataGrab connection export. Imported profiles are added as new connections."), null, undefined, () => !store.sessionReady.get()),
      command("Reset Layout & Settings", () => showDialog("reset", "Reset Layout & Settings",
        "Restore the default theme, startup workspace, pane visibility, SQL wrapping and zoom?")),
    ],
    Help: [
      command("Guided Walkthrough", replayOnboarding, null, "desk-help-walkthrough"),
      command("Documentation", helpDocument("Documentation", "groxy-help-documentation"), null, undefined, () => !nativeWindow.get()),
      command("Keyboard Shortcuts", () => openSettings("Keyboard Shortcuts"), null, "desk-action-shortcuts"),
      command("Changelog / Release Notes", helpDocument("Changelog / Release Notes", "groxy-help-changelog"),
        null, undefined, () => !nativeWindow.get()),
      aboutCommand,
    ],
  };
  const commands = [...new Map(Object.values(menuGroups).flat().map((entry) => [entry.label, entry])).values()];
  const shortcuts = new Map(commands.filter((entry) => entry.shortcut).map((entry) => [entry.shortcut.toLowerCase(), entry]));
  const { File, Edit, View, Browser, Tools, Help } = menuGroups;
  const menus = createDeskMenus(doc, win, {
    File, Edit, View, Browser, Tools,
    Theme: {
      closeOnLeave: true,
      onClose: restoreCommittedTheme,
      commands: Object.entries(DESK_THEMES).map(([id, { label }]) => ({
        label,
        icon: deskThemeSwatch(doc, id),
        favorite: themeFavorite(id, label, true),
        run: () => selectTheme(id),
        checked: () => store.themeMode.get() === id,
        preview: () => previewTheme(id),
      })),
    },
    About: {
      attrs: aboutCommand.attrs,
      pressed: () => aboutOpen.get(),
      run: () => aboutOpen.peek() ? closeAbout() : openAbout(),
    },
    Help,
  });
  const menuDialog = Modal({
    id: "desk-menu-dialog",
    className: "desk-menu-dialog",
    attrs: { "aria-labelledby": "desk-menu-dialog-title" },
    props: { open: dialogOpen },
    children: [
      { tag: "h2", attrs: { id: "desk-menu-dialog-title" }, text: dialogTitle },
      { tag: "p", attrs: { class: "desk-menu-dialog-text", hidden: () => !dialogText.get(), "aria-live": "polite" }, text: dialogText },
      { type: "Section", attrs: { hidden: () => dialogPage.get() !== "palette" }, children: [
        { tag: "input", attrs: { type: "search", "aria-label": "Filter commands", value: commandFilter },
          on: { input: ({ target }) => commandFilter.set(target.value) } },
        ForEach({
          items: () => commands.filter((entry) => entry.label !== "Command Palette" &&
            entry.label.toLowerCase().includes(commandFilter.get().trim().toLowerCase())),
          key: (entry) => entry.label,
          parent: { tag: "section", attrs: { class: "desk-command-results", "aria-label": "Matching commands" } },
          render: (entry) => ({
            type: "Button", props: { text: entry.peek().label, disabled: entry.peek().disabled,
              onClick: () => {
                dialogOpen.set(false);
                return menus.invoke(entry.peek());
              } },
          }),
        }, { document: doc }),
      ] },
      { type: "Section", attrs: { hidden: () => dialogPage.get() !== "import" }, children: [
        { tag: "input", attrs: { id: "desk-import-connections-file", type: "file", accept: ".json,application/json",
          "aria-label": "DataGrab connection JSON file", disabled: dialogBusy } },
        { type: "Button", props: { text: "Import Profiles", onClick: importConnections, disabled: dialogBusy } },
      ] },
      { type: "Button", attrs: { hidden: () => dialogPage.get() !== "reset" }, className: "desk-btn-primary",
        props: { text: "Reset Settings", onClick: resetLayout } },
      { type: "Button", props: { text: "Close", onClick: () => dialogOpen.set(false) } },
    ],
  }, { document: doc });

  const aboutDetails = [
    ["Version", version],
    ["Build date", DESK_BUILD_DATE],
    ["License", "Plotific Press / GRAB Ecosystem"],
    ["Engine", "Go + Native Win32 WebView2 + Pure Grex JS v1.0.0"],
    ["Database Engines", "PostgreSQL 18, MariaDB 11.8, MySQL 8, SQLite"],
    ["Lead Software Engineer", "Allen Miles"],
  ];
  const aboutCredits = [
    ["Architecture", "DataGrab and the GRAB Ecosystem"],
    ["Software engineering", "Go, Native Win32 and WebView2"],
    ["Database driver integration", "PostgreSQL, MariaDB, MySQL and SQLite"],
    ["Exact numeric values", "ADR-025c"],
    ["Database write approvals and snapshots", "GROXY-SAFE-001"],
    ["UI and UX design", "DataGrab Workbench"],
    ["Front-end runtime", "Pure Grex JS v1.0.0"],
  ];
  const creditsPaused = signal(false);
  const creditsAction = () => creditsPaused.get() ? "Resume credits" : "Pause credits";
  const creditsIcon = deskIcon(doc, "creditsPlayback");
  // Keep the title bar interactive while the dialog is open so About can toggle off.
  const aboutDialog = {
    tag: "dialog",
    attrs: { id: "desk-about-dialog", open: aboutOpen, "aria-labelledby": "desk-about-dialog-title" },
    children: [
      { tag: "header", attrs: { class: "desk-about-header" }, children: [
        { tag: "h2", attrs: { id: "desk-about-dialog-title", class: "grex-heading" }, text: "About DataGrab" },
      ] },
      { tag: "section", attrs: { class: "desk-about-body" }, children: [
        { tag: "section", attrs: { class: "desk-about-layout" }, children: [
          datagrabBadge(doc, "desk-about-emblem", 116),
          { tag: "ul", attrs: { class: "desk-about-details", role: "list" },
            children: aboutDetails.map(([label, value]) => ({ tag: "li",
              children: [{ tag: "strong", text: `${label}:` }, { tag: "span", text: value }],
            })) },
        ] },
        { tag: "section", attrs: { class: "desk-about-credits", "aria-label": "Software development credits",
          "data-paused": () => String(creditsPaused.get()) }, children: [
          { tag: "section", attrs: { class: "desk-about-credits-viewport" }, children: [
            { tag: "section", attrs: { class: "desk-about-credits-roll" }, children: [false, true].map((duplicate) => ({
              tag: "ul", attrs: { role: "list", "aria-hidden": duplicate ? "true" : null },
              children: aboutCredits.map(([label, value]) => ({ tag: "li",
                children: [{ tag: "strong", text: label }, { tag: "span", text: value }],
              })),
            })) },
          ] },
        ] },
      ] },
      { tag: "footer", attrs: { class: "desk-about-footer" }, children: [
        { tag: "button", attrs: { id: "desk-about-close-btn", type: "button", class: "grex-button desk-btn-primary" },
          text: "Close", on: { click: closeAbout } },
        { tag: "button", attrs: { id: "desk-about-motion-btn", type: "button", class: "grex-button desk-about-motion",
          "aria-label": creditsAction, "data-tooltip": creditsAction, "data-paused": () => String(creditsPaused.get()) },
          children: [creditsIcon],
          on: { click: () => creditsPaused.set(!creditsPaused.peek()) } },
      ] },
    ],
  };

  const snapshotsCard = {
    type: "Card",
    tag: "section",
    id: "desk-snapshots-card",
    attrs: { id: "desk-snapshots-card" },
    className: "desk-card",
    children: [
      {
        tag: "h3",
        attrs: { class: "desk-icon-heading" },
        children: [deskIcon(doc, "history"), { tag: "span", text: "Pre-Mutation Snapshots" }],
      },
      ForEach(
        {
          items: store.snapshots,
          key: (s) => s.snapshot_id,
          parent: {
            type: "Section",
            tag: "section",
            className: "desk-list",
            props: { label: "Recorded Safety Snapshots" },
          },
          empty: () => ({
            type: "Text",
            tag: "p",
            className: "desk-muted",
            props: { text: "No pre-mutation snapshots captured yet." },
          }),
          render: (snapSig) => {
            const snapId = snapSig.peek().snapshot_id;
            return {
              type: "Card",
              tag: "article",
              className: "desk-card",
              children: [
                {
                  type: "Text",
                  tag: "strong",
                  props: {
                    text: () => {
                      const s = snapSig.get();
                      return `${s.snapshot_id} -> ${s.target_path}`;
                    },
                  },
                },
                {
                  type: "Text",
                  tag: "span",
                  className: "desk-muted",
                  props: {
                    text: () => {
                      const s = snapSig.get();
                      return `Bytes: ${s.byte_length} | Restored: ${s.restored}`;
                    },
                  },
                },
                {
                  type: "Button",
                  props: {
                    type: "button",
                    text: "1-Click Rollback Snapshot",
                    onClick: () =>
                      actions
                        .restoreSnapshot(snapId)
                        .catch((e) =>
                          store.checkDiagnostics.set(e.message)
                        ),
                  },
                },
              ],
            };
          },
        },
        { document: doc }
      ),
    ],
  };

  const appTree = {
    type: "Section",
    tag: "section",
    className: "desk-root",
    attrs: { "data-fullscreen": () => fullscreenMode() ? "true" : null,
      "data-fullscreen-mode": () => String(fullscreenMode()) },
    props: { label: "DataGrab Workbench" },
    children: [
      {
        type: "Section",
        tag: "header",
        id: "desk-header",
        attrs: { id: "desk-header", role: "banner" },
        className: "desk-header desk-ide-header",
        on: menus.headerEvents,
        children: [
          {
            type: "Stack",
            tag: "section",
            className: "desk-header-left",
            children: [
              {
                type: "Stack",
                tag: "section",
                className: "desk-sr-only",
                children: [
                  {
                    type: "Heading",
                    props: { level: 1, text: "DataGrab" },
                  },
                ],
              },
              datagrabBadge(doc, "desk-about-emblem-header", 43, 30),
              { tag: "span", attrs: { class: "desk-version-badge" }, text: `v${version}` },
              menus.menubar,
            ],
          },
          ...menus.popups,
          { tag: "span", attrs: { class: "desk-title-drag", "aria-hidden": "true" } },
          {
            tag: "section",
            attrs: { hidden: true, "aria-hidden": "true" },
            children: [
              { tag: "button", attrs: { id: "desk-theme-toggle", type: "button", "aria-label": "Toggle light or dark theme" },
                on: { click: toggleTheme } },
            ],
          },
          {
            type: "Stack",
            tag: "section",
            className: "desk-header-actions",
            children: [
              {
                type: "Text",
                tag: "span",
                id: "desk-workspace-badge",
                attrs: { id: "desk-workspace-badge", hidden: true },
                className: "desk-badge desk-mono",
                props: {
                  text: () => `Workspace: ${store.activePath.get()}`,
                },
              },
              {
                tag: "span",
                attrs: {
                  id: "desk-host-status-badge",
                  class: "desk-badge",
                  hidden: true,
                },
                children: [
                  {
                    type: "Text",
                    tag: "span",
                    id: "desk-connection-badge",
                    attrs: { id: "desk-connection-badge" },
                    props: {
                      text: () =>
                        store.sessionReady.get()
                          ? "127.0.0.1:9490 Authenticated"
                          : "Waiting for Host Session",
                    },
                  },
                ],
              },
              {
                type: "Stack",
                tag: "section",
                attrs: { role: "group", "aria-label": "Window controls" },
                className: "desk-window-controls",
                children: [
                  {
                    tag: "section",
                    attrs: { id: "desk-header-zoom-wrapper", class: "zoom-wrapper", role: "group", "aria-label": "Zoom" },
                    children: [
                      { tag: "button", attrs: { id: "desk-zoom-out-btn", type: "button", "aria-label": "Zoom out",
                        "data-tooltip": "Zoom out (Ctrl+-)", "aria-keyshortcuts": "Control+-",
                        "aria-disabled": () => String(zoomPercent.get() === ZOOM_MIN) },
                        on: { click: () => stepZoom(-1) }, text: "-" },
                      { tag: "button", attrs: { id: "desk-zoom-reset-btn", type: "button",
                        "aria-label": () => `Zoom, ${zoomPercent.get()}%`, "data-tooltip": "Zoom",
                        "aria-haspopup": "menu", "aria-controls": "desk-zoom-preset-menu",
                        "aria-expanded": () => String(zoomMenuOpen.get()) },
                        on: { click: () => zoomMenuOpen.peek() ? closeZoomMenu(true) : openZoomMenu(),
                          keydown: (event) => {
                            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                            event.preventDefault();
                            openZoomMenu(event.key === "ArrowUp");
                          } },
                        children: [{ tag: "span", attrs: { id: "desk-header-zoom-value", "aria-live": "polite" },
                          text: () => `${zoomPercent.get()}%` }] },
                      { tag: "button", attrs: { id: "desk-zoom-in-btn", type: "button", "aria-label": "Zoom in",
                        "data-tooltip": "Zoom in (Ctrl+=)", "aria-keyshortcuts": "Control+=",
                        "aria-disabled": () => String(zoomPercent.get() === ZOOM_MAX) },
                        on: { click: () => stepZoom(1) }, text: "+" },
                      zoomMenu,
                    ],
                  },
                  {
                    tag: "button",
                    attrs: { id: "desk-header-fullscreen-btn", type: "button", class: "grex-button desk-header-fullscreen-btn",
                      "aria-label": () => ["Enter fullscreen with titlebar", "Enter borderless fullscreen", "Exit fullscreen"][fullscreenMode()],
                      "data-tooltip": () => ["Enter fullscreen with titlebar (F11)", "Enter borderless fullscreen (F11)", "Exit fullscreen (Esc)"][fullscreenMode()],
                      "aria-pressed": () => String(Boolean(fullscreenMode())), disabled: () => !canToggleFullscreen() },
                    on: { click: toggleFullscreen },
                    children: [fullscreenIcons[0]],
                  },
                  windowButton("desk-win-min", "win_minimize", "Minimize"),
                  windowButton("desk-win-max", "win_toggle_maximize",
                    () => maximized.get() ? "Restore" : "Maximize",
                    () => maximized.get() ? "true" : "false"),
                  windowButton("desk-win-close", "win_close", "Close"),
                ],
              },
            ],
          },
        ],
      },
      {
        type: "Section",
        tag: "section",
        className: "desk-stage-locked",
        attrs: { inert: aboutOpen },
        props: { label: "Locked IDE Workbench Stage" },
        children: [
          {
            type: "Stack",
            tag: "nav",
            id: "desk-activity-rail",
            attrs: { id: "desk-activity-rail", "aria-label": "Activity Rail" },
            className: "desk-activity-rail",
            children: [
              railAction("desk-rail-settings-btn", "Settings", settingsGear, toggleSettings, {
                "aria-controls": "desk-settings-panel", "aria-expanded": () => String(store.settingsActive.get()),
              }),
              railAction("desk-rail-uploads-btn", "Uploads & Media Library",
                deskIcon(doc, "uploads", "desk-rail-icon", "30"), () => openSettings("Uploads"), {
                  "aria-controls": "desk-settings-panel",
                }),
              railAction("desk-rail-theme-btn", "Quick Theme Picker", deskThemeSwatch(doc, null, "26"), toggleThemePicker, {
                "aria-controls": "desk-db-theme-picker", "aria-expanded": () => String(themePickerOpen.get()),
              }),
              deskRailWatermark(doc),
              railAction("desk-rail-user-btn", "Account & Connection Profile",
                deskIcon(doc, "user", "desk-rail-icon desk-rail-icon-user", "26", "currentColor", "0 0 512 512"),
                inDatabase(db.openConnectionProfile), {
                  "aria-haspopup": "dialog", "aria-controls": "desk-db-conn-drawer",
                  "aria-expanded": () => String(store.dbDrawerOpen.get()),
                }),
            ],
          },
          {
            type: "Section",
            tag: "main",
            id: "desk-workspace-stage",
            attrs: { id: "desk-workspace-stage" },
            className: "desk-main",
            props: { label: "DataGrab Studio Workspace" },
            children: [
              createSettingsPanel(store, {
                openDatabaseDrawer, closeSettings, selectTheme, themeFavorite, category: settingsCategory,
                persistStartup,
                startupTables: db.startupTables,
                changeZoomPolicy, setTransferFolder, apiClient,
                canApplyUpload: db.hasTable,
                applyUpload: db.applyUpload,
                forgetUpload: db.forgetUpload,
                mediaTarget: db.mediaTarget,
                reviewMedia: async (request) => {
                  await db.reviewMedia(request);
                  returnToDatabase("#db-mutate-apply-btn");
                },
                activeConnection: db.activeConnection, disconnect: db.disconnect,
                connectionBusy: db.connectionBusy, connectionMessage: db.connectionMessage,
                shortcuts: [...shortcuts.values()].map(({ shortcut, label }) => [shortcut, label]),
              }, doc, win),
              studioTabpanel("database", "Database Studio", [database.node]),
              studioTabpanel("browser", "Browser & Radar", [
                createRadarPanelNode(store, apiClient, doc),
              ]),
              studioTabpanel("code", "Code & Grex Studio", [
                {
                  type: "Section",
                  tag: "section",
                  className: "desk-workspace-grid",
                  attrs: {
                    id: "desk-code-panel",
                    hidden: () => !studioIsVisible("code"),
                    "data-sidebar-collapsed": () =>
                      store.codeSidebarCollapsed.get() ? "true" : "false",
                  },
                  props: { label: "Three-Pane Code and Grex Studio" },
                  children: [
                    {
                      type: "Section",
                      tag: "section",
                      className: "desk-code-left-rail",
                      attrs: {
                        "data-collapsed": () =>
                          store.codeSidebarCollapsed.get() ? "true" : "false",
                      },
                      props: { label: "Workspace Explorer, grabman, Grisp and Step 5 Tools" },
                      children: [
                        createWorkspacePanelNode(store, actions, doc),
                        {
                          type: "Accordion",
                          className: "desk-collapsible-group",
                          props: {
                            label: "Supervisor and Step 5 Tools",
                            items: [
                              {
                                id: "grisp-supervisor",
                                summary: "Local Grisp Multi-Worker Supervisor",
                                open: true,
                                content: createSupervisorPanelNode(store, actions, doc),
                              },
                              {
                                id: "step5-fleet",
                                summary: "Step 5 Fleet & Grabtaculous Bridge",
                                open: false,
                                content: createFleetPanelNode(store, actions, doc),
                              },
                              {
                                id: "step5-dns",
                                summary: "Namecheap DNS Vault & Auto-HTTPS Wizard",
                                open: false,
                                content: createDNSPanelNode(store, actions, doc),
                              },
                              {
                                id: "step5-author",
                                summary: "1-Click Local Author Mode & Open-Weights Runtime",
                                open: false,
                                content: createAuthorPanelNode(store, actions, doc),
                              },
                            ],
                          },
                        },
                      ],
                    },
                    {
                      type: "Section",
                      tag: "section",
                      id: "desk-main-stage",
                      attrs: { id: "desk-main-stage" },
                      className: "desk-panel",
                      props: { label: "Editor and Grex Preview Canvas" },
                      children: [
                        {
                          type: "Heading",
                          props: { level: 2, text: "Code Workbench & Grex Preview" },
                        },
                        {
                          type: "Card",
                          tag: "section",
                          id: "desk-editor-card",
                          attrs: { id: "desk-editor-card" },
                          className: "desk-card",
                          children: [
                            {
                              type: "Heading",
                              props: { level: 3, text: "Active File Preview" },
                            },
                            {
                              type: "Text",
                              tag: "p",
                              id: "desk-active-file-meta",
                              attrs: { id: "desk-active-file-meta" },
                              className: "desk-muted",
                              props: {
                                text: () =>
                                  `${store.activePath.get()} (${store.activeSizeBytes.get()} B)`,
                              },
                            },
                            {
                              type: "Stack",
                              tag: "section",
                              className: "desk-badge-row",
                              children: [
                                {
                                  type: "Button",
                                  id: "desk-run-grab-check-btn",
                                  attrs: { id: "desk-run-grab-check-btn" },
                                  className: "desk-btn-primary",
                                  props: {
                                    type: "button",
                                    text: "Run grab check & format",
                                    onClick: () =>
                                      runActiveFileCheck().catch((e) =>
                                        store.checkDiagnostics.set(e.message)
                                      ),
                                  },
                                },
                              ],
                            },
                            {
                              type: "Text",
                              tag: "code",
                              id: "desk-editor-code",
                              attrs: { id: "desk-editor-code" },
                              className: "desk-code-block",
                              props: { text: store.activeFileContent },
                            },
                            {
                              type: "Text",
                              tag: "p",
                              id: "desk-check-diagnostics",
                              attrs: { id: "desk-check-diagnostics" },
                              className: "desk-muted",
                              props: { text: store.checkDiagnostics },
                            },
                          ],
                        },
                        createStudioPanelNode(store, actions, doc),
                      ],
                    },
                    {
                      type: "Section",
                      tag: "section",
                      className: "desk-code-right-rail",
                      props: { label: "Unified Grex AI Co-Pilot, 22-Rule Scorecard and Safety Snapshots" },
                      children: [
                        createGroxySidebarNode(store, actions),
                        createScorecardPanelNode(store, actions, doc),
                        snapshotsCard,
                      ],
                    },
                  ],
                },
              ]),
            ],
          },
        ],
      },
      {
        type: "Section",
        tag: "footer",
        id: "desk-status-bar",
        attrs: {
          id: "desk-status-bar",
          "aria-label": "IDE Status Bar",
          "data-connected": () => String(Boolean(store.dbConnectionStatus.get())),
        },
        className: "desk-footer desk-ide-statusbar",
        children: [database.status],
      },
      menuDialog,
      aboutDialog,
      onboarding.spotlight,
      onboarding.node,
      {
        tag: "aside",
        attrs: { id: "desk-startup-splash", role: "status", "aria-label": "Loading DataGrab" },
        tokens: { "--grex-splash-duration": `${STARTUP_SPLASH_MS}ms` },
        children: [
          { tag: "section", attrs: { class: "desk-splash-hero", "aria-hidden": "true" }, children: [
            datagrabBadge(doc, "desk-splash-emblem", 116),
            { tag: "h2", text: "DATAGRAB" },
          ] },
          { tag: "section", attrs: { class: "desk-splash-bubbles", "aria-hidden": "true" },
            children: Array.from({ length: 9 }, () => ({ tag: "span" })) },
          { tag: "section", attrs: { class: "desk-splash-readout" }, children: [
            { tag: "span", attrs: { class: "desk-splash-version" }, text: `v${version}` },
            deskIcon(doc, "splashDots"),
          ] },
        ],
      },
    ],
  };

  const rendered = renderNode(appTree, { document: doc });
  while (rootEl.firstChild) {
    rootEl.removeChild(rootEl.firstChild);
  }
  rootEl.appendChild(rendered.element);
  const fullscreenButton = rendered.element.querySelector("#desk-header-fullscreen-btn");
  const windowControls = fullscreenButton.parentNode;
  const minimizeButton = rendered.element.querySelector("#desk-win-min");
  const stopFullscreenControl = effect(() => {
    const mode = fullscreenMode();
    const focused = doc.activeElement === fullscreenButton;
    if (mode === 2) rendered.element.appendChild(fullscreenButton);
    else if (fullscreenButton.parentNode !== windowControls) windowControls.insertBefore(fullscreenButton, minimizeButton);
    if (fullscreenButton.firstChild !== fullscreenIcons[mode]) fullscreenButton.replaceChildren(fullscreenIcons[mode]);
    if (focused && doc.activeElement !== fullscreenButton) fullscreenButton.focus({ preventScroll: true });
  });
  const stopTooltips = mountDeskTooltips(rendered.element, doc, win);
  if (WORKSPACE_TARGETS[initialWorkspace]) openWorkspace(initialWorkspace, false);
  const splash = rendered.element.querySelector("#desk-startup-splash");
  const splashTimer = setTimeout(() => {
    splash.parentNode?.removeChild(splash);
    startupReady = true;
    if (installOnboarding) syncOnboarding();
  }, win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? 300 : STARTUP_SPLASH_MS);
  splashTimer.unref?.();

  const previewHostEl =
    rendered.element && typeof rendered.element.querySelector === "function"
      ? rendered.element.querySelector("#desk-preview-surface")
      : null;
  const stopPreviewEffect = effect(() => {
    const layoutNode = store.synthesizedLayout.get();
    if (previewHostEl && layoutNode) {
      renderPreviewTree(previewHostEl, layoutNode, doc);
    }
  });

  let previewBridge = null;
  try {
    previewBridge = createStudioPreviewBridge({
      allowedOrigins: buildAllowedPreviewOrigins(options.baseUrl || "", store.workers.peek()),
      targetWindow: win,
      root: doc,
      signals: {
        activeFileContent: store.activeFileContent,
        previewViewport: store.previewViewport,
        checkDiagnostics: store.checkDiagnostics,
      },
    });
    previewBridge.start();
  } catch {
    previewBridge = null;
  }

  const onFullscreenEscape = (event) => {
    if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing && fullscreenMode()) {
      event.preventDefault();
      event.stopPropagation?.();
      void exitFullscreen();
    }
  };
  const onScreenEscape = (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    if (themePickerOpen.peek()) {
      event.preventDefault();
      event.stopPropagation?.();
      closeThemePicker(true);
      return;
    }
    if (zoomMenuOpen.peek()) {
      event.preventDefault();
      event.stopPropagation?.();
      closeZoomMenu(true);
      return;
    }
    if (event.target?.closest?.("#desk-onboarding-tour") ||
        store.dbDrawerOpen.peek() || dialogOpen.peek() ||
        (!aboutOpen.peek() && !store.settingsActive.peek())) return;
    event.preventDefault();
    event.stopPropagation?.();
    if (aboutOpen.peek()) closeAbout();
    else closeSettings();
  };
  const onPopupOutside = (event) => {
    if (zoomMenuOpen.peek() && !event.target?.closest?.("#desk-zoom-reset-btn, #desk-zoom-preset-menu")) closeZoomMenu();
    if (themePickerOpen.peek() && !event.target?.closest?.("#desk-rail-theme-btn, #desk-db-theme-picker")) closeThemePicker();
  };
  const dismissThemePicker = () => closeThemePicker();
  doc.addEventListener("pointerdown", onPopupOutside);
  doc.addEventListener("focusin", onPopupOutside);
  win?.addEventListener?.("resize", dismissThemePicker);
  win?.addEventListener?.("blur", dismissThemePicker);
  onboarding.mount(rendered.element);
  if (!installOnboarding) {
    if (onboardingSeen) rememberOnboarding();
    if (webview) syncOnboarding();
    else if (!onboardingSeen) replayOnboarding();
  }
  const stopOnboardingLayout = effect(() => {
    zoomPercent.get();
    store.activeStudio.get();
    store.settingsActive.get();
    onboarding.position();
  });
  doc.addEventListener("keydown", onFullscreenEscape, true);
  const stopMenus = menus.listen();
  doc.addEventListener("keydown", onScreenEscape, true);
  const onShortcut = (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey) return;
    const key = String(event.key || "").toLowerCase();
    const control = event.ctrlKey || event.metaKey;
    if (control && ["=", "+", "-", "0"].includes(key)) {
      event.preventDefault();
      if (key === "0") setZoom(ZOOM_DEFAULT);
      else stepZoom(key === "-" ? -1 : 1);
      return;
    }
    if (store.dbDrawerOpen.peek() || dialogOpen.peek() || aboutOpen.peek()) return;
    if (control && !event.shiftKey && key === ",") {
      event.preventDefault();
      toggleSettings();
      return;
    }
    const entry = shortcuts.get(`${control ? "ctrl+" : ""}${event.shiftKey ? "shift+" : ""}${key}`);
    if (!entry || entry.disabled?.()) return;
    if (Object.values(keyEdit).includes(entry) &&
        (textControl(event.target) || !["z", "a"].includes(key) && !studioIsVisible("database") ||
          key === "c" && String(win?.getSelection?.() || ""))) return;
    event.preventDefault();
    if (event.repeat && (key === "f11" || key === "n")) return;
    menus.invoke(entry, event.target);
  };
  const onControlWheel = (event) => {
    if (event.ctrlKey) zoomFromWheel(event);
  };
  doc.addEventListener("keydown", onShortcut);
  doc.addEventListener("wheel", onControlWheel, { capture: true, passive: false });
  doc.addEventListener("fullscreenchange", syncFullscreen);
  syncFullscreen();

  let onHashChange = null;
  let stopZoomStorage = () => {};
  if (win && typeof win.addEventListener === "function") {
    onHashChange = () => {
      const fromHash = win.location ? parseStudioHash(win.location.hash) : "";
      if (fromHash && fromHash !== store.activeStudio.peek()) {
        setActiveStudio(fromHash, true);
      }
    };
    win.addEventListener("hashchange", onHashChange);
    const onZoomStorage = (event) => {
      if (event.key !== ZOOM_STORAGE_KEY) return;
      const value = Number(event.newValue ?? ZOOM_DEFAULT);
      if (validZoom(value)) setZoom(value, false);
    };
    win.addEventListener("storage", onZoomStorage);
    stopZoomStorage = () => win.removeEventListener("storage", onZoomStorage);
  }

  applyDeskTheme(store.themeMode.peek(), doc, null, win);

  let onWebViewMsg = null;
  if (webview && typeof webview.addEventListener === "function") {
    onWebViewMsg = (event) => {
      const msg = parseNativeMessage(event);
      if (msg?.type === "groxy-google-export-error") {
        showDialog("text", "Export", msg.message);
      } else if (msg?.type === "groxy-browser-status") {
        if (msg.origin !== store.browserStatus.peek().origin) {
          store.browserSelection.set(null);
          store.browserBrand.set(null);
        }
        store.browserStatus.set({ origin: msg.origin, message: msg.message });
        const validWidth = Number.isInteger(msg.width) && msg.width >= 30 && msg.width <= 65;
        if (!msg.origin || validWidth) {
          rendered.element.style?.setProperty("--desk-research-width", msg.origin ? `${msg.width}%` : "0%");
        }
      } else if (msg?.type === "groxy-browser-selection" &&
          msg.origin === store.browserStatus.peek().origin && typeof msg.text === "string") {
        store.browserSelection.set({ text: msg.text.slice(0, 4000), origin: msg.origin });
      } else if (msg?.type === "groxy-browser-brand") {
        store.browserBrand.set(msg);
      } else if (msg?.type === "groxy-window-state" && typeof msg.maximized === "boolean") {
        maximized.set(msg.maximized);
        nativeFullscreen.set([1, 2].includes(msg.fullscreenMode) ? msg.fullscreenMode : 0);
        if (!nativeWindow.peek()) {
          nativeWindow.set(typeof webview.postMessage === "function");
          syncNativeTheme(previewedTheme || store.themeMode.peek());
        }
        if (msg.fullscreenTransition === true) settleFullscreen(msg.fullscreen === true, msg.fullscreenBottomInset);
      } else if (msg?.type === "groxy-window-open-error") {
        dialogTitle.set("New Window");
        dialogText.set(msg.message || "DataGrab could not open a new window.");
        dialogOpen.set(true);
      } else if (msg?.type === "groxy-table-redocked" && msg.spreadsheet) {
        store.settingsActive.set(false);
        setActiveStudio("database");
        db.openSpreadsheet(msg.spreadsheet).then(() => focusSelector("#db-undock-table-btn")).catch((error) => {
          dialogTitle.set("Re-dock Spreadsheet");
          dialogText.set(error.message);
          dialogOpen.set(true);
        });
      } else if (msg?.type === "groxy-menu-text" && dialogOpen.peek() &&
          msg.title === dialogTitle.peek() && typeof msg.text === "string") {
        dialogText.set(msg.text);
      } else if (msg?.type === "groxy-desk-session") {
        apiClient.setSession({
          baseUrl: msg.url || "",
          bearerToken: msg.bearer_token || "",
          csrfToken: msg.csrf_token || "",
        });
        syncOnboarding();
        hydrateWorkspace();
        persistLastZoom();
      }
    };
    webview.addEventListener("message", onWebViewMsg);
    if (typeof webview.postMessage === "function") {
      webview.postMessage(JSON.stringify({ type: "groxy-desk-ready" }));
    }
  } else if (apiClient.hasSession() && options.autoHydrate !== false) {
    hydrateWorkspace();
  }

  return {
    store,
    actions,
    apiClient,
    previewBridge,
    hydrateWorkspace,
    setActiveStudio,
    toggleTheme,
    element: rendered.element,
    dispose() {
      onboardingDisposed = true;
      clearTimeout(splashTimer);
      splash.parentNode?.removeChild(splash);
      stopOnboardingLayout();
      onboarding.dispose();
      stopPreviewEffect();
      if (previewBridge) {
        previewBridge.dispose();
      }
      stopMenus();
      doc.removeEventListener("pointerdown", onPopupOutside);
      doc.removeEventListener("focusin", onPopupOutside);
      win?.removeEventListener?.("resize", dismissThemePicker);
      win?.removeEventListener?.("blur", dismissThemePicker);
      stopZoomStorage();
      stopTooltips();
      stopFullscreenControl();
      fullscreenAnimation?.cancel();
      doc.removeEventListener("keydown", onShortcut);
      doc.removeEventListener("keydown", onFullscreenEscape, true);
      doc.removeEventListener("wheel", onControlWheel, true);
      doc.removeEventListener("fullscreenchange", syncFullscreen);
      doc.removeEventListener("keydown", onScreenEscape, true);
      if (win && onHashChange && typeof win.removeEventListener === "function") {
        win.removeEventListener("hashchange", onHashChange);
      }
      if (
        webview &&
        onWebViewMsg &&
        typeof webview.removeEventListener === "function"
      ) {
        webview.removeEventListener("message", onWebViewMsg);
      }
      rendered.dispose();
    },
  };
}

function parseNativeMessage(event) {
  try {
    return typeof event?.data === "string" ? JSON.parse(event.data) : event?.data;
  } catch {
    return null;
  }
}

if (
  typeof globalThis.document !== "undefined" &&
  !globalThis.__GROXY_DESK_NO_AUTO_MOUNT__
) {
  const boot = () => {
    const root = globalThis.document.getElementById("desk-root");
    if (root) {
      mountGroxyDeskWorkbench(root);
    }
  };
  if (globalThis.document.readyState === "loading") {
    globalThis.document.addEventListener("DOMContentLoaded", boot, {
      once: true,
    });
  } else {
    boot();
  }
}
