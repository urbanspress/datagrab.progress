/**
 * Authenticated loopback API client for DataGrab v1.1.0.
 * Keeps bearer and CSRF credentials strictly in memory (never localStorage or URL query strings).
 */
export function createDeskApiClient(options = {}) {
  const state = {
    baseUrl: normalizeBaseUrl(options.baseUrl || ""),
    bearerToken: String(options.bearerToken || ""),
    csrfToken: String(options.csrfToken || ""),
  };
  const fetchFn = options.fetchImpl || globalThis.fetch;

  function normalizeBaseUrl(raw) {
    return String(raw || "").replace(/\/+$/, "");
  }

  function setSession(next = {}) {
    if (next.baseUrl !== undefined) {
      state.baseUrl = normalizeBaseUrl(next.baseUrl);
    }
    if (next.bearerToken !== undefined) {
      state.bearerToken = String(next.bearerToken || "");
    }
    if (next.csrfToken !== undefined) {
      state.csrfToken = String(next.csrfToken || "");
    }
  }

  function hasSession() {
    return Boolean(state.bearerToken && state.csrfToken);
  }

  function authHeaders() {
    if (!hasSession()) throw new Error("Authenticated DataGrab session is not yet initialized.");
    return { Authorization: `Bearer ${state.bearerToken}`, "X-CSRF-Token": state.csrfToken };
  }

  function responseJSON(text, status) {
    let parsed = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }
    if (status < 200 || status >= 300) {
      const code = parsed?.error?.code || `HTTP-${status}`;
      const msg = parsed?.error?.message || `Request failed (${status})`;
      const err = new Error(`[${code}] ${msg}`);
      err.status = status;
      err.code = code;
      err.payload = parsed;
      throw err;
    }
    return parsed;
  }

  async function request(method, path, body = undefined, requiresAuth = true, signal, options = {}) {
    if (typeof fetchFn !== "function") {
      throw new Error("Fetch API is unavailable in this environment.");
    }
    const headers = requiresAuth ? authHeaders() : {};
    let payloadBody;
    if (body !== undefined) {
      headers["Content-Type"] = options.raw ? "application/octet-stream" : "application/json";
      payloadBody = options.raw ? body : JSON.stringify(body);
    }
    const url = `${state.baseUrl}${path}`;
    const res = await fetchFn(url, {
      method,
      headers,
      body: payloadBody,
      signal,
    });
    return options.blob && res.ok ? res.blob() : responseJSON(await res.text(), res.status);
  }

  function uploadImage(file, onProgress, onCancel) {
    const path = `/api/desk/uploads?name=${encodeURIComponent(file.name)}`;
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open("POST", `${state.baseUrl}${path}`);
      request.timeout = 45_000;
      for (const [name, value] of Object.entries(authHeaders())) request.setRequestHeader(name, value);
      request.setRequestHeader("Content-Type", "application/octet-stream");
      request.upload.addEventListener("progress", ({ loaded, total }) => {
        if (total > 0) onProgress(Math.min(99, Math.floor(loaded / total * 100)));
      });
      request.addEventListener("load", () => {
        try { resolve(responseJSON(request.responseText, request.status)); } catch (error) { reject(error); }
      });
      for (const event of ["error", "timeout"]) {
        request.addEventListener(event, () => reject(new Error("Could not upload the image.")));
      }
      request.addEventListener("abort", () => reject(new Error("Upload canceled.")));
      onCancel(() => request.abort());
      request.send(file);
    });
  }

  const uploadPath = (name) => `/api/desk/uploads/${encodeURIComponent(name)}`;
  return {
    setSession,
    hasSession,
    health: () => request("GET", "/_health", undefined, false),
    ready: () => request("GET", "/_ready", undefined, false),
    getTheme: () => request("GET", "/api/preferences/theme"),
    setTheme: (theme, desktopPalette) => request("POST", "/api/preferences/theme", { theme, ...desktopPalette }),
    getZoom: () => request("GET", "/api/preferences/zoom"),
    setZoom: (zoom) => request("POST", "/api/preferences/zoom", { zoom }),
    setStartup: (preferences) => request("POST", "/api/preferences/startup", preferences),
    setDesktopPreferences: (preferences) => request("POST", "/api/preferences/desktop", preferences),
    updateInstallOnboarding: (complete) => request("POST", "/api/preferences/onboarding", { complete }),
    browseFolder: () => request("POST", "/api/desk/browse-folder"),
    browseSSHKey: () => request("POST", "/api/desk/browse-ssh-key"),
    saveDesktopExport: (name, body) =>
      request("POST", `/api/desk/export?name=${encodeURIComponent(name)}`, body, true, undefined, { raw: true }),
    listUploads: () => request("GET", "/api/desk/uploads"),
    uploadImage,
    importUpload: (url, signal) => request("POST", "/api/desk/uploads/import-url", { url }, true, signal),
    deleteUpload: (name) => request("DELETE", uploadPath(name)),
    loadUpload: (name, signal) => request("GET", uploadPath(name), undefined, true, signal, { blob: true }),
    getTableUpload: (key) => request("GET", `/api/desk/uploads/table-icon?key=${encodeURIComponent(key)}`),
    setTableUpload: (key, name) => request("POST", "/api/desk/uploads/table-icon", { key, name }),
    workspaceTree: (dir = ".") =>
      request("GET", `/api/workspace/tree?dir=${encodeURIComponent(dir)}`),
    workspaceRead: (path) =>
      request("GET", `/api/workspace/read?path=${encodeURIComponent(path)}`),
    workspaceCheck: (grabFile, templateFile = "") =>
      request("POST", "/api/workspace/check", {
        grab_file: grabFile,
        template_file: templateFile,
      }),
    grabmanInitPlan: (payload) =>
      request("POST", "/api/grabman/init/plan", payload),
    grabmanInit: (payload) =>
      request("POST", "/api/grabman/init", payload),
    grabmanDoctor: (targetDir = ".", strict = false) =>
      request("POST", "/api/grabman/doctor", {
        target_dir: targetDir,
        strict: Boolean(strict),
      }),
    grabmanSolveVerify: (targetDir = ".") =>
      request("POST", "/api/grabman/solve-verify", { target_dir: targetDir }),
    listWorkers: () => request("GET", "/api/grisp/workers"),
    startWorker: (payload) =>
      request("POST", "/api/grisp/workers/start", payload),
    reloadWorker: (id) =>
      request("POST", "/api/grisp/workers/reload", { id }),
    stopWorker: (id) =>
      request("POST", "/api/grisp/workers/stop", { id }),
    workerLogs: (id) =>
      request("GET", `/api/grisp/workers/logs?id=${encodeURIComponent(id)}`),
    groxyAsk: (payload) => request("POST", "/api/groxy/ask", payload),
    groxyApply: (payload) =>
      request("POST", "/api/groxy/approvals/apply", payload),
    groxySnapshots: () => request("GET", "/api/groxy/snapshots"),
    groxyRestore: (snapshotId) =>
      request("POST", "/api/groxy/snapshots/restore", {
        snapshot_id: snapshotId,
      }),
    mcpTools: () => request("GET", "/api/mcp/tools"),
    mcpCall: (payload) => request("POST", "/api/mcp/call", payload),
    studioDesignSystem: (studioUrl = "") =>
      request(
        "GET",
        studioUrl
          ? `/api/studio/design-system?studio_url=${encodeURIComponent(studioUrl)}`
          : "/api/studio/design-system"
      ),
    studioSynthesize: (payload) =>
      request("POST", "/api/studio/synthesize", payload),
    studioLayoutApply: (payload) =>
      request("POST", "/api/studio/layout/apply", payload),
    groxyAudit: (payload) => request("POST", "/api/groxy/audit", payload),
    groxyBoost: (payload) => request("POST", "/api/groxy/boost", payload),
    groxyBoostApprove: (payload) =>
      request("POST", "/api/groxy/boost/approve", payload),
    // v0.3.0 Step 5 Fleet, DB Studio, Namecheap DNS/HTTPS & Author Mode endpoints
    fleetNodes: () => request("GET", "/api/fleet/nodes"),
    fleetVerifyNode: (payload) =>
      request("POST", "/api/fleet/nodes/verify", payload),
    fleetValidateDNA: (payload) =>
      request("POST", "/api/fleet/dna/validate", payload),
    fleetDeployPlan: (payload) =>
      request("POST", "/api/fleet/deploy/plan", payload),
    fleetDeployApply: (payload) =>
      request("POST", "/api/fleet/deploy/apply", payload),
    fleetRestoreSnapshot: (payload) =>
      request("POST", "/api/fleet/snapshots/restore", payload),
    dbConnectionsList: () => request("GET", "/api/db/connections"),
    dbConnectionSave: (payload) =>
      request("POST", "/api/db/connections", payload),
    dbConnectionConnect: (payload) =>
      request("POST", "/api/db/connections/connect", payload),
    dbConnectionDelete: (id) =>
      request("DELETE", `/api/db/connections?id=${encodeURIComponent(id)}`),
    dbTunnels: () => request("GET", "/api/db/tunnels", undefined, true, AbortSignal.timeout(5000)),
    dbTunnelOpen: (payload) =>
      request("POST", "/api/db/tunnels/open", payload),
    dbTunnelClose: (payload) =>
      request("POST", "/api/db/tunnels/close", payload),
    dbSchema: (target) => request("POST", "/api/db/schema", target),
    dbRows: (payload, signal) => request("POST", "/api/db/rows", payload, true, signal),
    dbQuery: (payload, signal) => request("POST", "/api/db/query", payload, true, signal),
    dbCompare: (payload) => request("POST", "/api/db/schema/compare", payload),
    dbExportPage: (payload) => request("POST", "/api/db/export/page", payload),
    dbExportDiagram: (payload) => request("POST", "/api/db/export/diagram", payload),
    dbImportPlan: (payload) => request("POST", "/api/db/import/plan", payload),
    dbImportApply: (payload) => request("POST", "/api/db/import/apply", payload),
    dbMutatePlan: (payload) => request("POST", "/api/db/mutate/plan", payload),
    dbMutateApply: (payload) => request("POST", "/api/db/mutate/apply", payload),
    dbMediaPlan: (payload) => request("POST", "/api/desk/uploads/media/plan", payload),
    dbMediaApply: (payload) => request("POST", "/api/desk/uploads/media/apply", payload),
    dbRestorePlan: (payload) => request("POST", "/api/db/snapshots/restore/plan", payload),
    radarCapabilities: () => request("GET", "/api/radar/capabilities"),
    radarResearch: (payload) => request("POST", "/api/radar/research", payload),
    radarReceipt: (payload) => request("POST", "/api/radar/receipt", payload),
    radarPlanDraft: (payload) => request("POST", "/api/radar/draft/plan", payload),
    radarCreateDraft: (payload) => request("POST", "/api/radar/draft/apply", payload),
    dbRestoreSnapshot: (payload) =>
      request("POST", "/api/db/snapshots/restore", payload),
    dnsVaultStatus: () => request("GET", "/api/dns/vault"),
    dnsVaultSave: (payload) => request("POST", "/api/dns/vault/save", payload),
    dnsPlan: (payload) => request("POST", "/api/dns/plan", payload),
    dnsApply: (payload) => request("POST", "/api/dns/apply", payload),
    httpsPreflight: (payload) =>
      request("POST", "/api/dns/https/preflight", payload),
    httpsApply: (payload) => request("POST", "/api/dns/https/apply", payload),
    dnsRestoreSnapshot: (payload) =>
      request("POST", "/api/dns/snapshots/restore", payload),
    authorInitPlan: (payload) =>
      request("POST", "/api/author/init/plan", payload),
    authorInitApply: (payload) =>
      request("POST", "/api/author/init/apply", payload),
    authorOllamaStatus: (url = "") =>
      request(
        "GET",
        url
          ? `/api/author/ollama/status?url=${encodeURIComponent(url)}`
          : "/api/author/ollama/status"
      ),
    authorOllamaStart: (payload = {}) =>
      request("POST", "/api/author/ollama/start", payload),
  };
}
