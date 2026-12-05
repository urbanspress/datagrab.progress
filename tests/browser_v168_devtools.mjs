// Run with node tests/browser_v168_devtools.mjs [Windows package directory].
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pruneVerifyScratchDirs } from "./helpers/dist-cleanup.js";

const packageDir = resolve(process.argv[2] || "dist/v1.6.8-devtools");
const temp = await mkdtemp(resolve("dist/browser-v168-devtools-"));
const workspace = join(temp, "workspace");
const state = join(temp, "state");
const sessionPath = join(temp, "session.json");
const profile = join(temp, "chrome");
await mkdir(workspace);
await mkdir(state);
await writeFile(join(state, "desktop-preferences.json"), '{"onboarding_seen":true}');
execFileSync("python", ["-c", `
import sqlite3, sys
with sqlite3.connect(sys.argv[1]) as db:
    db.execute("CREATE TABLE authors (id INTEGER PRIMARY KEY)")
    db.execute("CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT)")
    db.executemany("INSERT INTO books VALUES (?, ?)", [(9007199254740993 + i, "Book") for i in range(7)])
`, join(workspace, "library.db")]);

const host = spawn(join(packageDir, "datagrabd-windows-amd64.exe"), [
  "--addr", "127.0.0.1:0", "--workspace", workspace, "--state-dir", state, "--session-file", sessionPath,
], { stdio: "ignore", windowsHide: true });
let chrome;
let socket;
let passed = false;
try {
  const session = await until("isolated DataGrab session", async () => {
    try { return JSON.parse(await readFile(sessionPath, "utf8")); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  });
  const saved = await fetch(new URL("/api/db/connections", session.url), {
    method: "POST",
    headers: { Authorization: `Bearer ${session.bearer_token}`, "X-CSRF-Token": session.csrf_token,
      "Content-Type": "application/json" },
    body: JSON.stringify({ name: "suallen", engine: "sqlite", sqlite_path: "library.db" }),
  });
  assert.ok(saved.ok, await saved.text());

  chrome = spawn(process.env.DATAGRAB_TEST_CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", [
    "--headless", "--no-first-run", "--disable-background-networking", "--remote-debugging-port=0",
    `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: "ignore", windowsHide: true });
  const port = await until("Chrome debugger port", async () => {
    try { return (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]; }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  });
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(pages.find((page) => page.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  const pending = new Map();
  let id = 0;
  socket.addEventListener("message", ({ data }) => {
    const response = JSON.parse(data);
    const waiter = pending.get(response.id);
    if (!waiter) return;
    pending.delete(response.id);
    if (response.error) waiter.reject(new Error(response.error.message));
    else waiter.resolve(response.result);
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const render = async (fn, ...args) => {
    const result = await call("Runtime.evaluate", {
      expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true,
    });
    if (result.exceptionDetails) throw new Error(result.result.description);
    return result.result.value;
  };
  const style = (selector, ...properties) => render((selector, properties) => {
    const css = getComputedStyle(document.querySelector(selector));
    return properties.map((prop) => css[prop]);
  }, selector, properties);
  const click = (selector) => render((selector) => document.querySelector(selector).click(), selector);
  const point = (selector) => render((selector) => {
    const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  }, selector);
  const mouse = (type, coords, params = {}) => call("Input.dispatchMouseEvent", { type, ...coords, ...params });
  await call("Page.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, mobile: false, deviceScaleFactor: 1 });
  await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: `{
    const setter = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
    window.innerHTMLWriteCount = 0;
    Object.defineProperty(Element.prototype, "innerHTML", { ...setter, set(value) {
      window.innerHTMLWriteCount++;
      return setter.set.call(this, value);
    } });
    window.__GROXY_DESK_NO_AUTO_MOUNT__ = true;
  }` });
  await call("Page.navigate", { url: session.url });
  await until("workbench document", () => render(() => document.readyState === "complete" && Boolean(document.querySelector("#desk-root"))));
  assert.equal(await render(() => window.innerHTMLWriteCount), 0);
  await render(async (session) => {
    const { mountGroxyDeskWorkbench } = await import("/public/desk/workbench.js");
    const workbench = mountGroxyDeskWorkbench(document.querySelector("#desk-root"), {
      session, initialStudio: "database", autoHydrate: false,
    });
    await workbench.actions.loadDBConnections();
  }, session);
  await until("workbench startup", () => render(() => document.querySelector("#desk-rail-user-btn")
    && !document.querySelector("#desk-startup-splash")));
  await click("#desk-rail-user-btn");
  await until("connection drawer", () => render(() => document.querySelector("#desk-db-conn-dialog").open));

  const accent = "rgb(0, 212, 179)";
  const accentText = "rgb(9, 13, 16)";
  const transparent = "rgba(0, 0, 0, 0)";
  const password = "#db-password-input";
  const eye = 'button[aria-controls="db-password-input"]';
  const eyeState = () => render((password, eye) => {
    const input = document.querySelector(password);
    const icon = document.querySelector(eye).querySelector("svg");
    const slash = icon.querySelector("line");
    return [input.type, slash && ["x1", "y1", "x2", "y2"].map((attr) => slash.getAttribute(attr)),
      Boolean(icon.querySelector("circle")), getComputedStyle(icon.querySelector("path")).stroke];
  }, password, eye);
  assert.deepEqual(await eyeState(), ["password", ["3", "3", "21", "21"], false, "rgb(170, 191, 197)"]);
  await click(eye);
  assert.deepEqual(await eyeState(), ["text", null, true, accent]);
  await render((selector) => document.querySelector(selector).focus(), password);
  assert.deepEqual(await style(password, "borderTopStyle", "outlineStyle", "boxShadow", "backgroundColor"),
    ["none", "none", "none", transparent]);
  assert.deepEqual(await style(".desk-conn-password-box", "borderTopStyle", "borderTopWidth"), ["solid", "1px"]);
  await click(eye);
  assert.equal((await eyeState())[0], "password");
  const connect = '.desk-conn-connect-cta[aria-label="Connect to suallen"]';
  await until("saved suallen connection", () => render((selector) => {
    const button = document.querySelector(selector);
    return button && !button.disabled;
  }, connect));
  await click(connect);
  await until("connected footer", () => render(() => document.querySelector("#desk-status-db").dataset.connected === "true"));
  await click("#db-conn-close-btn");
  await until("closed connection drawer", () => render(() => !document.querySelector("#desk-db-conn-dialog").open));
  assert.deepEqual(await render(() => {
    const footer = document.querySelector("#desk-status-bar");
    const connection = footer.querySelector("#desk-status-db");
    const icon = connection.querySelector("svg.desk-footer-conn-icon");
    return [connection.textContent, [...footer.querySelectorAll("button")].map(({ id }) => id),
      icon.querySelector("circle").getAttribute("r"), icon.querySelector("path").getAttribute("d"), getComputedStyle(icon).color];
  }), ["Connected: suallen", ["desk-status-db", "desk-status-database"], "10", "m7.5 12 3 3 6-6", accent]);

  const toolbar = ".desk-db-subtabs";
  assert.deepEqual(await style(toolbar, "backgroundColor", "height", "zIndex", "overflowX", "overflowY"),
    ["rgb(0, 0, 0)", "60px", "99999999", "auto", "hidden"]);
  assert.deepEqual(await style("svg.grex-icon.desk-rail-icon-settings", "width", "height"), ["32px", "32px"]);
  assert.equal(await render(() => {
    const toolbar = document.querySelector(".desk-db-subtabs").getBoundingClientRect();
    const center = document.querySelector(".desk-db-center").getBoundingClientRect();
    return center.top - toolbar.bottom;
  }), 2);

  const collapse = "#desk-rail-collapse-btn";
  const pill = () => render((selector) => {
    const button = document.querySelector(selector);
    const css = getComputedStyle(button);
    const grip = getComputedStyle(button, "::after");
    return [button.getAttribute("aria-expanded"), button.querySelectorAll("svg").length, css.width,
      css.paddingInlineStart, css.paddingInlineEnd, css.fontSize, css.borderLeftStyle, css.borderTopRightRadius,
      css.borderBottomRightRadius, css.backgroundColor, css.borderRightColor, grip.width, grip.height, grip.backgroundColor];
  }, collapse);
  const pillAppearance = [0, "15px", "6px", "6px", "18px", "none", "3px", "3px", accent, "rgba(88, 166, 255, 0.19)", "2px"];
  assert.deepEqual(await pill(), ["true", ...pillAppearance, "14px", accentText]);
  await click(collapse);
  assert.deepEqual(await pill(), ["false", ...pillAppearance, "8px", accentText]);
  await click(collapse);

  await until("initial authors tab", () => render(() => document.querySelector(".desk-db-table-tab")?.textContent === "authors"));
  await click("#db-add-table-tab-btn");
  const tableOption = await render(() => {
    const button = [...document.querySelectorAll("#desk-db-table-picker .desk-tree-item")]
      .find((button) => button.dataset.tooltip.split(".").at(-1) === "books");
    const { x, y, width, height } = button.getBoundingClientRect();
    const point = { x: x + width / 2, y: y + height / 2 };
    const hit = document.elementFromPoint(point.x, point.y);
    return { point, hit: hit?.closest(".desk-tree-item") === button, target: hit?.outerHTML.slice(0, 250) };
  });
  assert.ok(tableOption.hit, `Table picker option is obstructed at ${JSON.stringify(tableOption.point)} by ${tableOption.target}`);
  await mouse("mousePressed", tableOption.point, { button: "left", buttons: 1, clickCount: 1 });
  await mouse("mouseReleased", tableOption.point, { button: "left", buttons: 0, clickCount: 1 });
  const rowStatus = "span.statusbar-submitted-rows-dynamic-span";
  await until("loaded books", () => render((sel) => document.querySelector(sel).textContent === "LOADED 7 SUBMITTED ROWS", rowStatus));
  const [transform, weight, spacing, color, margin] = await style(rowStatus, "textTransform", "fontWeight", "letterSpacing", "color", "marginLeft");
  assert.deepEqual([transform, weight, color, margin], ["uppercase", "700", "rgb(54, 229, 203)", "26px"]);
  assert.ok(Math.abs(parseFloat(spacing) - parseFloat((await style(rowStatus, "fontSize"))[0]) * .2) < .001);
  assert.deepEqual(await render(async (selector) => {
    const { DESK_THEMES, previewDeskTheme } = await import("/public/desk/theme.js");
    const { computeContrastRatio } = await import("/public/grex/grex.js");
    const status = document.querySelector(selector);
    const toolbar = status.closest(".desk-db-subtabs");
    const studio = toolbar.closest(".desk-db-studio-root");
    const textTargets = [status, ...toolbar.querySelectorAll("#desk-db-view-tabs button, #db-subtab-export")];
    const initial = document.documentElement.dataset.deskTheme;
    const sample = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const sampleColor = (...layers) => {
      sample.clearRect(0, 0, 1, 1);
      for (const color of layers) {
        sample.fillStyle = color;
        sample.fillRect(0, 0, 1, 1);
      }
      return "#" + [...sample.getImageData(0, 0, 1, 1).data.slice(0, 3)]
        .map((channel) => channel.toString(16).padStart(2, "0")).join("");
    };
    try {
      return Object.keys(DESK_THEMES).flatMap((theme) => {
        previewDeskTheme(theme, document);
        const background = sampleColor(getComputedStyle(studio).backgroundColor, getComputedStyle(toolbar).backgroundColor);
        return textTargets.flatMap((target) => {
          const css = getComputedStyle(target);
          const foreground = sampleColor(css.color);
          const ratio = computeContrastRatio(foreground, sampleColor(background, css.backgroundColor));
          return ratio < 4.5 ? [{ theme, target: target.id || "row status", foreground, background, ratio }] : [];
        });
      });
    } finally {
      previewDeskTheme(initial, document);
    }
  }, rowStatus), [], "The rendered toolbar text meets WCAG AA across the palettes");

  const viewButtons = ["db-toggle-structure-btn", "db-subtab-sql", "db-subtab-er", "db-subtab-export"];
  assert.deepEqual(await render((ids) => {
    const toolbar = document.querySelector(".desk-db-subtabs");
    const visible = [...toolbar.querySelectorAll("button")].filter((button) => button.getClientRects().length);
    return [visible.slice(1).map(({ id }) => id), ids.map((id) => {
      const [label, icon] = document.getElementById(id).children;
      return [label.textContent, icon.localName, icon.getBoundingClientRect().left >= label.getBoundingClientRect().right];
    })];
  }, viewButtons), [[...viewButtons, "db-new-row-btn", "db-undo-btn", "db-undock-table-btn", "db-redo-btn", "db-refresh-btn"],
    ["Structure", "SQL", "Diagram", "Export"].map((label) => [label, "svg", true])]);
  await click("#db-subtab-export");
  const exportItem = '#desk-db-export-menu [role="menuitem"]';
  assert.equal(await render((selector, { x, y }) => document.elementFromPoint(x, y)?.closest(selector) != null,
    exportItem, await point(exportItem)), true);
  await click("#db-subtab-export");
  for (const id of viewButtons.slice(0, 3)) {
    const selector = `#${id}`;
    await click(selector);
    await mouse("mouseMoved", await point(selector));
    assert.deepEqual(await style(`${selector}[aria-selected="true"]`, "backgroundColor", "color", "borderRadius", "textDecorationLine"),
      [accent, accentText, "6px", "none"]);
    await click(selector);
    await mouse("mouseMoved", { x: 5, y: 5 });
    assert.match((await style(`${selector}[aria-selected="false"]`, "backgroundColor"))[0], /^rgba\(\d+, \d+, \d+, 0\)$/);
    assert.equal(await render(() => document.querySelector("#db-subpanel-data").hidden), false);
  }

  await click("#desk-rail-theme-btn");
  const swatchButton = '.desk-db-theme-picker .desk-rail-theme-choice[aria-pressed="true"]';
  const verifySwatch = async (selector) => {
    for (const target of [selector, `${selector} .desk-theme-swatch`]) {
      assert.deepEqual(await style(target, "borderStyle", "outlineStyle", "boxShadow", "backgroundColor"),
        ["none", "none", "none", transparent]);
    }
  };
  await verifySwatch(swatchButton);
  const swatchPoint = await point(swatchButton);
  await mouse("mouseMoved", swatchPoint);
  await verifySwatch(`${swatchButton}:hover`);
  await mouse("mousePressed", swatchPoint, { button: "left", buttons: 1, clickCount: 1 });
  await verifySwatch(`${swatchButton}:active`);
  await mouse("mouseReleased", swatchPoint, { button: "left", buttons: 0, clickCount: 1 });
  await click("#desk-rail-theme-btn");
  await render((selector) => document.querySelector(selector).setAttribute("aria-selected", "true"), swatchButton);
  await verifySwatch(`${swatchButton}[aria-selected="true"]`);
  await click("#desk-rail-theme-btn");

  const [first, neighbor] = [".desk-db-document:nth-child(1)", ".desk-db-document:nth-child(2)"];
  const origin = await point(first);
  const midpoint = await point(neighbor);
  assert.equal(await render(({ x, y }, selector) => document.elementFromPoint(x, y)?.closest(selector) != null, origin, first), true);
  await mouse("mousePressed", origin, { button: "left", buttons: 1, clickCount: 1 });
  await mouse("mouseMoved", { x: midpoint.x - 3, y: origin.y }, { button: "left", buttons: 1 });
  assert.equal(await render(() => document.querySelector(".desk-db-open-tabs").hasAttribute("data-reordering")), true);
  assert.deepEqual(await style(neighbor, "transform"), ["none"]);
  const destination = { x: midpoint.x + 3, y: origin.y };
  await mouse("mouseMoved", destination, { button: "left", buttons: 1 });
  assert.deepEqual(await style(neighbor, "transitionProperty", "transitionDuration", "transitionTimingFunction"),
    ["transform", "0.15s", "cubic-bezier(0.2, 0.8, 0.2, 1)"]);
  await until("neighbor shift before drop", () => render((first, neighbor) => {
    const dragged = document.querySelector(first);
    const next = document.querySelector(neighbor);
    return dragged.hasAttribute("data-dragging") && new DOMMatrix(getComputedStyle(next).transform).m41 < 0;
  }, first, neighbor));
  await until("reordered tabs have no overlap before drop", () => render((first, neighbor) => {
    const dragged = document.querySelector(first);
    const next = document.querySelector(neighbor);
    const pressed = dragged.querySelector("button").textContent === "authors";
    return pressed && next.getBoundingClientRect().right <= dragged.getBoundingClientRect().left + .1;
  }, first, neighbor));
  await mouse("mouseReleased", destination, { button: "left", buttons: 0, clickCount: 1 });
  assert.deepEqual(await render(() => [...document.querySelectorAll(".desk-db-table-tab")].map((tab) => tab.textContent)),
    ["books", "authors"]);
  assert.deepEqual(await render(() => [document.querySelectorAll("div").length, window.innerHTMLWriteCount]), [0, 0]);
  console.log("DataGrab 1.6.8 rendered DOM and pre-drop drag checks passed.");
  passed = true;
} finally {
  socket?.close();
  chrome?.kill();
  host.kill();
  await rm(temp, { recursive: true, force: true }).catch(() => {});
  if (passed) {
    await pruneVerifyScratchDirs(resolve("dist"));
  }
}

async function until(description, check) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(20);
  }
  throw new Error(`Timed out waiting for ${description}`);
}
