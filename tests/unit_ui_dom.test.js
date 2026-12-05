import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

globalThis.__GROXY_DESK_NO_AUTO_MOUNT__ = true;

import {
  auditAccessibility,
  auditDom,
  computeContrastRatio,
  isExactGrabWireString,
  renderNode,
  signal,
} from "../public/grex/grex.js";
import { DEFAULT_DESK_THEME, DESK_THEMES, resolveInitialTheme, verifyPaletteContrast } from "../public/desk/theme.js";
import { DESK_ICON_KEYS, DESK_ICON_REGISTRY } from "../public/desk/desk-icons.js";
import { createUploadsPanel } from "../public/desk/uploads-panel.js";
import { mountGroxyDeskWorkbench } from "../public/desk/workbench.js";
import { createDomShim } from "./helpers/dom-shim.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const ALLOWED_SEMANTIC_TAGS = new Set([
  "section",
  "header",
  "footer",
  "main",
  "aside",
  "article",
  "nav",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "output",
  "progress",
  "h6",
  "p",
  "span",
  "small",
  "strong",
  "em",
  "blockquote",
  "time",
  "pre",
  "code",
  "a",
  "button",
  "img",
  "svg",
  "text",
  "tspan",
  "g",
  "path",
  "defs",
  "mask",
  "circle",
  "rect",
  "line",
  "polyline",
  "polygon",
  "form",
  "fieldset",
  "legend",
  "hr",
  "kbd",
  "label",
  "input",
  "datalist",
  "textarea",
  "select",
  "option",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "caption",
  "dialog",
  "details",
  "summary",
]);

function sha256File(filePath) {
  const bytes = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(bytes).digest("hex").toUpperCase();
}

test("Vendored Grex JS v1.0.0 runtime and element catalog match C:\\Development\\grex-js.progress byte-for-byte", () => {
  const localGrexJs = path.join(repoRoot, "public", "grex", "grex.js");
  const localElementsJson = path.join(repoRoot, "public", "grex", "grex.elements.json");

  assert.equal(
    sha256File(localGrexJs),
    "C1E28D74A7ECF19182E225644FA244AA8600658DD1FF8895C133BFC64976B6D6"
  );
  assert.equal(
    sha256File(localElementsJson),
    "C54C4BCF15EC8FEA2DEC4EF41975BA85A4B555DD400604E59C78883A8BBDEBC9"
  );

  const upstreamGrexJs = "C:\\Development\\grex-js.progress\\dist\\grex-js-v1.0.0.js";
  const upstreamElementsJson = "C:\\Development\\grex-js.progress\\grex.elements.json";
  if (fs.existsSync(upstreamGrexJs)) {
    assert.equal(sha256File(localGrexJs), sha256File(upstreamGrexJs));
  }
  if (fs.existsSync(upstreamElementsJson)) {
    assert.equal(sha256File(localElementsJson), sha256File(upstreamElementsJson));
  }
});

test("Static view and all public/desk modules forbid <div>, innerHTML, eval, and unsafe URLs", () => {
  const targetFiles = [
    path.join(repoRoot, "views", "workbench.grab.html"),
    path.join(repoRoot, "public", "desk", "desk.css"),
    path.join(repoRoot, "public", "desk", "desk-icons.js"),
    path.join(repoRoot, "public", "desk", "desk-menus.js"),
    path.join(repoRoot, "public", "desk", "desk-tooltips.js"),
    path.join(repoRoot, "public", "desk", "theme.js"),
    path.join(repoRoot, "public", "desk", "theme-start.js"),
    path.join(repoRoot, "public", "desk", "settings-panel.js"),
    path.join(repoRoot, "public", "desk", "uploads-panel.js"),
    path.join(repoRoot, "public", "desk", "api-client.js"),
    path.join(repoRoot, "public", "desk", "workspace-panel.js"),
    path.join(repoRoot, "public", "desk", "supervisor-panel.js"),
    path.join(repoRoot, "public", "desk", "groxy-agent.js"),
    path.join(repoRoot, "public", "desk", "studio-panel.js"),
    path.join(repoRoot, "public", "desk", "scorecard-panel.js"),
    path.join(repoRoot, "public", "desk", "fleet-panel.js"),
    path.join(repoRoot, "public", "desk", "db-diagram.js"),
    path.join(repoRoot, "public", "desk", "db-sql-editor.js"),
    path.join(repoRoot, "public", "desk", "db-studio-panel.js"),
    path.join(repoRoot, "public", "desk", "db-tab-drag.js"),
    path.join(repoRoot, "public", "desk", "db-table-icons.js"),
    path.join(repoRoot, "public", "desk", "db-table-sql.js"),
    path.join(repoRoot, "public", "desk", "db-icon-lottie.js"),
    path.join(repoRoot, "public", "desk", "onboarding-tour.js"),
    path.join(repoRoot, "public", "desk", "radar-panel.js"),
    path.join(repoRoot, "public", "desk", "dns-panel.js"),
    path.join(repoRoot, "public", "desk", "author-panel.js"),
    path.join(repoRoot, "public", "desk", "workbench.js"),
  ];

  for (const file of targetFiles) {
    const content = fs.readFileSync(file, "utf8");
    const rel = path.relative(repoRoot, file);
    assert.equal(/<div\b/i.test(content), false, `${rel} contains forbidden <div`);
    assert.equal(/\binnerHTML\b/i.test(content), false, `${rel} mentions forbidden innerHTML`);
    assert.equal(/\bouterHTML\b/i.test(content), false, `${rel} mentions forbidden outerHTML`);
    assert.equal(/insertAdjacentHTML/i.test(content), false, `${rel} mentions forbidden insertAdjacentHTML`);
    assert.equal(/\beval\s*\(/i.test(content), false, `${rel} contains forbidden eval()`);
    assert.equal(/new\s+Function\s*\(/i.test(content), false, `${rel} contains forbidden new Function()`);
    assert.equal(/\bon(?:click|load|error|mouseover)\s*=/i.test(content), false, `${rel} contains inline event attr`);
    assert.equal(/\b(?:javascript|vbscript|data:text\/html):/i.test(content), false, `${rel} contains unsafe URL scheme`);
  }
});

test("All 28 themes match their startup palettes and pass WCAG AA for text and controls", () => {
  const css = fs.readFileSync(path.join(repoRoot, "public", "desk", "desk.css"), "utf8");
  const startup = ["install-theme.js", "theme-start.js"]
    .map((file) => fs.readFileSync(path.join(repoRoot, "public", "desk", file), "utf8")).join("\n");
  assert.equal(Object.keys(DESK_THEMES).length, 28);
  assert.match(css, /svg\.desk-brand-badge\.desk-about-emblem-header,\s*svg\.desk-brand-badge\.desk-about-emblem\s*\{\s*width: 43px;\s*height: 30px;/);
  assert.match(css, /^:root,\s*\[data-desk-theme="light-plus"\]/);
  for (const [id, { mode, tokens }] of Object.entries(DESK_THEMES)) {
    const rule = css.match(new RegExp(`\\[data-desk-theme="${id}"\\]\\s*\\{([^}]+)\\}`));
    assert.ok(rule, `Missing CSS palette for ${id}`);
    const declared = Object.fromEntries([...rule[1].matchAll(/(--grex-[\w-]+):\s*(#[0-9a-f]+);/gi)]
      .map(([, token, value]) => [token, value]));
    for (const [token, value] of Object.entries(declared)) assert.equal(value, tokens[token], `${id}.${token}`);
    assert.equal(Object.keys(declared).length, Object.keys(tokens).length - 4);
    assert.ok(rule[1].includes(`color-scheme: ${mode};`));

    const { document } = createDomShim(mode === "light" ? "dark" : "light");
    const window = { localStorage: { getItem: () => id } };
    runInNewContext(startup, { window, document });
    assert.equal(document.documentElement.getAttribute("data-desk-theme"), id);
    assert.equal(document.documentElement.getAttribute("data-grex-theme"), mode);
    assert.equal(resolveInitialTheme(document, window), id);
    const brandInk = ["light-plus", "light", "latte-espresso", "crimson"].includes(id) ? tokens["--grex-accent-text"] : "#000000";
    assert.ok(computeContrastRatio(brandInk, tokens["--grex-accent"]) >= 4.5, `${id}: brand mark`);
    for (const [foreground, background] of [
      ["--grex-accent-text", "--grex-accent"],
      ["--grex-accent-foreground", "--grex-surface"],
      ["--grex-base", "--grex-accent-foreground"],
      ["--grex-text-muted", "--grex-surface"],
    ]) {
      assert.ok(computeContrastRatio(tokens[foreground], tokens[background]) >= 4.5, `${id}: ${foreground} on ${background}`);
    }
  }
  const freshDocument = createDomShim("dark").document;
  freshDocument.documentElement.removeAttribute("data-grex-theme");
  const freshWindow = { localStorage: { getItem: () => null } };
  runInNewContext(startup, { window: freshWindow, document: freshDocument });
  assert.equal(freshDocument.documentElement.getAttribute("data-desk-theme"), "obsidian-teal");
  assert.equal(resolveInitialTheme(freshDocument, freshWindow), "obsidian-teal");
  assert.equal(DEFAULT_DESK_THEME, "obsidian-teal");
  assert.equal(resolveInitialTheme(freshDocument, { localStorage: { getItem: () => "dark" } }), "obsidian-teal");
  assert.equal(resolveInitialTheme(createDomShim("light").document), "light-plus");
  assert.equal(resolveInitialTheme(createDomShim("dark").document), DEFAULT_DESK_THEME);
  assert.match(css, /\.desk-conn-connect-cta::before\s*\{[^}]*background-color: var\(--grex-accent\)/);
  const report = verifyPaletteContrast();
  assert.deepEqual(new Set(report.results.map(({ mode }) => mode)), new Set(Object.keys(DESK_THEMES)));
  for (const r of report.results) {
    assert.equal(
      r.passAA,
      true,
      `Contrast failed for ${r.mode}.${r.pair}: ${r.ratio.toFixed(2)}:1`
    );
  }
  assert.equal(report.ok, true);
  const textPairs = report.results.filter(({ minRatio }) => minRatio === 4.5).map(({ mode, pair, fg, bg }) => ({
    type: "Text", id: `${mode}.${pair}`, styles: { color: fg, backgroundColor: bg },
  }));
  assert.deepEqual(auditAccessibility(textPairs).issues, []);
});

test("Media Library refreshes on reopening and supports preview, copy, review, upload, apply and delete", async () => {
  const { document } = createDomShim("light");
  const calls = [];
  const image = (name) => ({ name, size: 2048 });
  const settingsActive = signal(true);
  const digest = "e".repeat(64);
  let saved = { ...image("saved.png"), byte_size: "2048", path: "C:\\Gallery\\saved.png", sha256: digest };
  const panel = createUploadsPanel({ settingsActive, sessionReady: signal(true) }, {
    apiClient: {
      listUploads: async () => [saved, image("local.svg")],
      loadUpload: async (name) => name,
      uploadImage: async (file, progress) => { progress(68); return file; },
      deleteUpload: async (name) => { calls.push(["remove", name]); },
    },
    canApplyUpload: () => true,
    mediaTarget: () => ({ engine: "sqlite" }),
    reviewMedia: async (fields) => { calls.push(["review", fields]); },
    applyUpload: async (name) => { calls.push(["apply", name]); },
  }, signal("Uploads"), document, {
    URL: { createObjectURL: (name) => `blob:${name}`, revokeObjectURL: () => {} },
    navigator: { clipboard: { writeText: async (path) => { calls.push(["copy", path]); } } },
  });
  const rendered = renderNode(panel.node, { document });
  const root = rendered.element;
  document.body.appendChild(root);
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  await settle();
  assert.equal(root.querySelector("h3").textContent, "Media Library");
  assert.doesNotMatch(root.textContent, /Database save options|PostgreSQL maintenance/);
  assert.equal(root.querySelector(".desk-upload-thumb img").getAttribute("src"), "blob:saved.png");
  assert.equal(root.querySelector("progress").getAttribute("aria-label"), "saved.png upload progress");
  assert.equal(root.querySelector(".desk-upload-size").textContent, "2048 B");
  assert.equal(root.querySelector(".desk-upload-hash").textContent, `SHA-256 ${digest}`);
  await root.querySelector(".desk-upload-copy").click();
  await root.querySelector(".desk-upload-save").click();
  assert.equal(root.querySelectorAll(".desk-upload-save")[1].hasAttribute("disabled"), true);
  settingsActive.set(false);
  saved = { ...saved, sha256: "b".repeat(64), byte_size: "2049" };
  settingsActive.set(true);
  await settle();
  assert.equal(root.querySelector(".desk-upload-size").textContent, "2049 B");
  assert.equal(root.querySelector(".desk-upload-hash").textContent, `SHA-256 ${saved.sha256}`);
  const chooser = root.querySelector('input[type="file"]');
  assert.equal(chooser.hasAttribute("multiple"), true);
  chooser.files = [image("new.svg")];
  await chooser.dispatchEvent({ type: "change", target: chooser });
  await settle();
  const newItem = root.querySelectorAll(".desk-upload-item").find((item) => item.textContent.includes("new.svg"));
  assert.equal(newItem.querySelector(".desk-upload-status").textContent, "Completed");
  await newItem.querySelector(".desk-upload-apply").click();
  await newItem.querySelector(".desk-upload-remove").click();
  assert.deepEqual(calls, [
    ["copy", saved.path],
    ["review", { name: "saved.png", sha256: digest, alt_text: "", is_decorative: false, caption: "" }],
    ["apply", "new.svg"], ["remove", "new.svg"],
  ]);
  assert.equal(root.querySelectorAll(".desk-upload-item").length, 2);
  assert.equal(root.querySelectorAll("div").length, 0);
  assert.deepEqual(auditDom(root).issues, []);
  rendered.dispose();
  panel.dispose();
});

test("Mounted Pure Grex JS workbench satisfies zero-<div>, zero-innerHTML, WCAG DOM audit, ADR-025c, and zero model-dropdowns", async () => {
  const shim = createDomShim("light");
  const root = shim.document.createElement("section");
  root.setAttribute("id", "desk-root");
  shim.document.body.appendChild(root);

  let savedTheme = "light";
  const mockApi = {
    hasSession: () => true,
    setSession: () => {},
    getTheme: async () => ({ theme: savedTheme }),
    setTheme: async (next) => {
      savedTheme = next;
      return { ok: true, theme: next };
    },
    workspaceTree: async () => ({
      entries: [
        { name: "desk.grab", path: "src/desk.grab", is_dir: false, size_bytes: "312" },
        { name: "workbench.grab.html", path: "views/workbench.grab.html", is_dir: false, size_bytes: "942" },
      ],
    }),
    workspaceRead: async (p) => ({
      path: p,
      content: "route \"GET\" \"/_health\"",
      sha256: "abc123",
      size_bytes: "24",
    }),
    workspaceCheck: async () => ({
      ok: true,
      grab_check_ok: true,
      format_clean: true,
      diagnostics: "grab check clean",
    }),
    grabmanInitPlan: async () => ({ approval_token: "tok-init", target_dir: "demo" }),
    grabmanInit: async () => ({ ok: true, plain_summary: "Initialized demo" }),
    grabmanDoctor: async () => ({ ok: true, exit_code: "0", plain_summary: "Doctor clean" }),
    grabmanSolveVerify: async () => ({ ok: true, exit_code: "0", plain_summary: "Lockfile intact" }),
    listWorkers: async () => ({
      workers: [
        {
          id: "worker-1",
          url: "http://127.0.0.1:8765",
          port: "8765",
          pid: "9007199254740993",
          status: "running",
          health_status: "200",
          ready_status: "200",
          reload_count: "2",
          log_count: "4",
        },
      ],
    }),
    groxySnapshots: async () => ({
      snapshots: [
        {
          snapshot_id: "snap-0123456789abcdef0123456789abcdef",
          target_path: "views/workbench.grab.html",
          before_sha256: "deadbeef",
          byte_length: "9007199254740995",
          restored: false,
        },
      ],
    }),
    groxyAsk: async ({ prompt }) => {
      if (prompt.includes("Fix")) {
        return {
          agent: "groxy-ai",
          agent_name: "Grex AI",
          model_switching_allowed: false,
          reasoning_mode: "deep",
          summary: "Deep plan prepared with snapshot.",
          approval_required: true,
          approval_token: "groxy-appr-123",
          target_path: "views/workbench.grab.html",
          proposed_content: "<section><p>Fixed</p></section>",
          snapshot: { snapshot_id: "snap-0123456789abcdef0123456789abcdef" },
        };
      }
      return {
        agent: "groxy-ai",
        agent_name: "Grex AI",
        model_switching_allowed: false,
        reasoning_mode: "fast",
        summary: "Audit passed cleanly.",
        approval_required: false,
        audit: {
          score: "100",
          grade: "A",
          publish_safe: true,
          div_count: "0",
        },
      };
    },
    groxyApply: async (payload) => {
      mockApiCalls.appliedToken = payload.approval_token;
      return {
        ok: true,
        target_path: "views/workbench.grab.html",
        snapshot_id: "snap-0123456789abcdef0123456789abcdef",
      };
    },
    groxyRestore: async (snapshotId) => {
      mockApiCalls.restoredSnapshot = snapshotId;
      return {
        ok: true,
        target_path: "views/workbench.grab.html",
        snapshot_id: snapshotId,
      };
    },
  };
  const mockApiCalls = { appliedToken: "", restoredSnapshot: "" };

  const mounted = mountGroxyDeskWorkbench(root, {
    document: shim.document,
    apiClient: mockApi,
    autoHydrate: false,
  });

  await mounted.hydrateWorkspace();

  // 1. Strict Zero-<div> and Zero-innerHTML checks
  const allElements = root.querySelectorAll("*");
  const divCount = allElements.filter((el) => el.localName === "div").length;
  assert.equal(divCount, 0, "Rendered workbench DOM must have divCount === 0");
  assert.equal(shim.innerHTMLWriteCount, 0, "innerHTMLWriteCount must be 0");

  // Every rendered tag must belong cleanly to Pure Grex JS semantic elements
  for (const el of allElements) {
    assert.equal(
      ALLOWED_SEMANTIC_TAGS.has(el.localName) || (el.localName === "title" && el.parentNode?.localName === "svg"),
      true,
      `Disallowed HTML tag <${el.localName}> rendered in Grex workbench`
    );
  }

  // 2. Full Grex auditDom WCAG AA & heading hierarchy verification
  const domAudit = auditDom(root);
  assert.equal(domAudit.ok, true, `auditDom failed: ${JSON.stringify(domAudit.issues)}`);
  assert.equal(domAudit.issues.length, 0, `Unexpected DOM warnings: ${JSON.stringify(domAudit.issues)}`);

  // 3. Strict Unified Grex AI invariant: zero <select> model-switching dropdowns inside Grex AI sidebar
  const groxySidebar = root.querySelector("#desk-groxy-sidebar");
  assert.ok(groxySidebar, "Grex AI sidebar missing");
  assert.equal(
    groxySidebar.querySelectorAll("select").length,
    0,
    "Grex AI sidebar must contain ZERO model-switching <select> dropdowns"
  );
  assert.equal(
    /select\s+model|gpt-|claude-|gemini-/i.test(groxySidebar.textContent),
    false,
    "Grex AI sidebar must not advertise external model-switching pickers"
  );
  const authorPanel = root.querySelector("#desk-author-panel");
  assert.ok(authorPanel, "Author Mode panel missing");
  assert.equal(
    authorPanel.querySelectorAll("select").length,
    0,
    "Author Mode / Ollama panel must contain ZERO model-switching <select> dropdowns"
  );

  // 4. ADR-025c base-10 numeric wire string preservation (no float truncation on >2^53 IDs)
  const workerSection = root.querySelector("#desk-grisp-supervisor");
  assert.ok(workerSection.textContent.includes("8765"));
  assert.ok(workerSection.textContent.includes("9007199254740993"));
  assert.equal(isExactGrabWireString("9007199254740993"), true);
  assert.equal(
    root.querySelector("#desk-snapshots-card").textContent.includes("9007199254740995"),
    true
  );

  // 5. Light <-> Dark toggle works without errors or innerHTML writes
  const themeBtn = root.querySelector("#desk-theme-toggle");
  assert.equal(shim.document.documentElement.getAttribute("data-grex-theme"), "light");
  await themeBtn.click();
  assert.equal(shim.document.documentElement.getAttribute("data-grex-theme"), "dark");
  assert.equal(savedTheme, "dark");

  // 6. Fast & Deep Grex AI UI interactions
  await root.querySelector("#desk-groxy-audit-btn").click();
  assert.ok(root.querySelector("#desk-groxy-mode-badge").textContent.includes("fast"));
  assert.ok(root.querySelector("#desk-groxy-audit-summary").textContent.includes("Score 100/100"));

  const promptInput = root.querySelector("#groxy-prompt-input");
  const textarea = promptInput.localName === "textarea" ? promptInput : promptInput.querySelector("textarea");
  textarea.value = "Fix wrapper divs";
  await textarea.dispatchEvent({ type: "input", target: textarea });
  await root.querySelector("#desk-groxy-form").dispatchEvent({ type: "submit" });

  assert.ok(root.querySelector("#desk-groxy-mode-badge").textContent.includes("deep"));
  assert.equal(root.querySelector("#desk-groxy-approve-btn").getAttribute("disabled"), null);

  await root.querySelector("#desk-groxy-approve-btn").click();
  assert.equal(mockApiCalls.appliedToken, "groxy-appr-123");
  await root.querySelector("#desk-groxy-rollback-btn").click();
  assert.equal(mockApiCalls.restoredSnapshot, "snap-0123456789abcdef0123456789abcdef");

  mounted.dispose();
  assert.equal(shim.innerHTMLWriteCount, 0);
});

test("All UI icons are registered and instantiated exclusively from public/desk/desk-icons.js", () => {
  const requiredKeys = [
    "structureBrick", "sql", "diagram", "export", "undo", "undock", "redo", "refreshThin",
    "search", "sortAsc", "sortDesc", "chevronDown", "chevronUp",
    "fullscreenExpand", "fullscreenTitlebar", "fullscreenBorderless",
    "power", "bot", "plus", "minus", "trash", "switchProfile",
    "eyeOff", "eyeOpen",
    "settings", "uploads", "user", "brandWatermark",
  ];
  for (const key of requiredKeys) {
    assert.ok(DESK_ICON_KEYS.includes(key), `Missing icon registry key: ${key}`);
    assert.ok(DESK_ICON_REGISTRY[key], `Missing icon spec for: ${key}`);
  }
  const deskDir = path.join(repoRoot, "public", "desk");
  for (const entry of fs.readdirSync(deskDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".js") || entry.name === "desk-icons.js") continue;
    const content = fs.readFileSync(path.join(deskDir, entry.name), "utf8");
    assert.equal(/\bIcon\s*\(/.test(content), false, `public/desk/${entry.name} must not call Grex Icon() directly; use desk-icons.js`);
    assert.equal(/<svg\b/i.test(content), false, `public/desk/${entry.name} must not embed inline <svg> markup`);
  }
  const html = fs.readFileSync(path.join(repoRoot, "views", "workbench.grab.html"), "utf8");
  assert.equal(/<svg\b/i.test(html), false, "views/workbench.grab.html must not embed inline <svg> markup");
});
