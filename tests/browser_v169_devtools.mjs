// Run with node tests/browser_v169_devtools.mjs [Windows package directory].
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pruneVerifyScratchDirs } from "./helpers/dist-cleanup.js";

const packageDir = resolve(process.argv[2] || "dist/v1.6.9-devtools");
const temp = await mkdtemp(resolve("dist/browser-v169-devtools-"));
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
  const pending = new Map();
  let id = 0;
  async function connect(url) {
    socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    socket.addEventListener("message", ({ data }) => {
      const response = JSON.parse(data);
      const waiter = pending.get(response.id);
      if (!waiter) return;
      pending.delete(response.id);
      if (response.error) waiter.reject(new Error(response.error.message));
      else waiter.resolve(response.result);
    });
  }
  await connect(pages.find((target) => target.type === "page").webSocketDebuggerUrl);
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

  const checks = [];
  async function check(name, run) {
    try {
      await run();
      console.log(`PASS ${name}`);
    } catch (error) {
      checks.push(new Error(name, { cause: error }));
      console.error(`FAIL ${name}\n${error.stack}`);
    }
  }
  await check("both optional SSH inputs are absent", async () => {
    assert.deepEqual(await render(() => [...document.querySelectorAll("#desk-db-conn-drawer input")]
      .filter((input) => /ssh.*(?:passphrase|tunnel.?id)|tunnel.?id/i.test(
        [input.id, input.name, input.placeholder, input.getAttribute("aria-label"),
          ...[...input.labels].map((label) => label.textContent)].join(" "))).map((input) => input.id)), []);
  });
  await click('.desk-conn-connect-cta[aria-label="Connect to suallen"]');
  await until("connected footer", () => render(() => document.querySelector("#desk-status-db").dataset.connected === "true"));
  await click("#db-conn-close-btn");
  await until("closed connection drawer", () => render(() => !document.querySelector("#desk-db-conn-dialog").open));

  const options = async (name, trigger = "#db-add-table-tab-btn") => {
    await click(trigger);
    await render((name) => {
      const item = [...document.querySelectorAll("#desk-db-table-picker .desk-tree-item")]
        .find((button) => button.dataset.tooltip.split(".").at(-1) === name);
      if (!item) throw new Error(`Missing table option ${name}`);
      item.click();
    }, name);
  };
  const labels = () => render(() => [...document.querySelectorAll(".desk-db-table-tab > span:last-child")]
    .map((tab) => tab.textContent));
  if (!(await labels()).includes("authors")) await options("authors");
  await options("books");
  await until("loaded books", () => render(() => document.querySelector(".desk-grid-table tbody td")?.textContent === "9007199254740993"));

  const declarations = {
    ".desk-db-center": {
      "grid-column": "2", "grid-row": "3", display: "flex", "flex-direction": "column", gap: "0px",
      "min-width": "0px", height: "100%", "max-height": "calc(100% - 2px)", overflow: "hidden",
      "background-color": "var(--grex-base)", "border-radius": "0px", padding: "0px",
    },
    ".desk-db-view-tabs": { display: "flex", "align-items": "center", gap: "21px" },
    ".collapse-pane": {
      border: "1px solid rgba(88, 166, 255, 0.19)", "border-left": "none", background: "var(--grex-accent)",
      "padding-inline": "6px", display: "flex", height: "97%", "align-items": "center", "margin-left": "0px",
      "font-size": "18px", "border-top-right-radius": "3px", "border-bottom-right-radius": "3px",
    },
    ".desk-db-subtabs": {
      "--desk-db-toolbar-accent": "var(--grex-accent-foreground)", "--desk-db-toolbar-status": "var(--grex-accent-hover)",
      "grid-column": "2", "grid-row": "2", display: "flex", "align-items": "center", "background-color": "var(--grex-bg)",
      "border-top": "1px solid var(--grex-border)", "border-bottom": "1px solid var(--grex-border)",
      "overflow-x": "auto", "overflow-y": "hidden", height: "var(--desk-db-toolbar-height)",
      "z-index": "var(--desk-db-toolbar-layer)",
    },
    "svg.grex-icon.desk-rail-icon-settings": { width: "32px", height: "32px" },
    ".desk-db-subtabs button:not(.collapse-pane)": {
      flex: "0 0 auto", "white-space": "nowrap", "border-radius": "4px", height: "40px", "min-width": "44px",
      padding: "0px 12px", "justify-content": "center", "font-size": "12px", "letter-spacing": "0.1em",
    },
    ".desk-db-subtabs button svg.grex-icon": { flex: "0 0 auto", width: "15px", height: "15px" },
    ".desk-db-grid thead tr.desk-grid-filter-row th, .desk-grid-table thead tr.desk-grid-filter-row th":
      { position: "sticky", top: "var(--desk-row-h)", "z-index": "2", padding: "1px 4px" },
    ":is(.desk-db-theme-picker, .desk-theme-label, #desk-rail-theme-btn) .desk-theme-swatch:hover, .desk-theme-swatch-btn:hover":
      { "background-color": "var(--grex-surface-hover)" },
  };
  const rules = await render((declarations) => {
    const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
    return Object.entries(declarations).map(([selector, properties]) => {
      const candidates = rules.filter((rule) => rule.selectorText === selector);
      return [selector, Object.fromEntries(Object.keys(properties).map((key) =>
        [key, candidates.map((rule) => rule.style.getPropertyValue(key)).findLast(Boolean)]))];
    });
  }, declarations);
  for (const [selector, properties] of rules) {
    await check(`CSS ${selector}`, () => {
      if (selector === ".collapse-pane" && !properties.border) {
        // CSSOM omits the border shorthand because the left border is overridden.
        return render(() => {
          const css = getComputedStyle(document.querySelector(".collapse-pane"));
          return [css.borderTopWidth, css.borderTopStyle, css.borderTopColor, css.borderLeftStyle];
        }).then((border) => {
          assert.deepEqual(border, ["1px", "solid", "rgba(88, 166, 255, 0.19)", "none"]);
          assert.deepEqual({ ...properties, border: declarations[selector].border, "border-left": border[3] },
            declarations[selector]);
        });
      }
      assert.deepEqual(properties, declarations[selector]);
    });
  }
  await check("titlebar menu and center status removals", async () => {
    assert.deepEqual(await render(() => [...document.querySelectorAll(
      ".desk-db-center-status, #desk-menu-database, #desk-menu-connections, #desk-action-settings, #desk-menu-database-popup")]
      .map((node) => node.id || node.className)), []);
  });
  await check("exact connected footer structure", async () => {
    assert.deepEqual(await render(() => {
      const footer = document.querySelector("#desk-status-bar");
      const section = footer.firstElementChild;
      const button = section.firstElementChild;
      const [icon, mode, label] = button.children;
      const attrs = (node) => Object.fromEntries([...node.attributes].map(({ name, value }) => [name, value]));
      return [attrs(footer), attrs(section), attrs(button), [...button.children].map((node) => node.localName),
        attrs(icon), icon.querySelector("title").textContent, [...icon.querySelectorAll("path, line")].map((node) =>
          [node.style.fill, node.style.stroke, node.style.strokeLinecap, node.style.strokeLinejoin, node.style.strokeWidth]),
        attrs(mode), mode.childNodes.length, attrs(label), label.textContent, footer.children.length, section.children.length];
    }), [
      { id: "desk-status-bar", "aria-label": "IDE Status Bar", "data-connected": "true", "data-grex-id": "desk-status-bar", class: "grex-section desk-footer desk-ide-statusbar" },
      { "aria-label": "Database status", class: "grex-stack desk-db-status" },
      { id: "desk-status-db", type: "button", class: "grex-button desk-status-item desk-status-pill", "aria-haspopup": "dialog", "aria-controls": "desk-db-conn-drawer", "data-connected": "true" },
      ["svg", "span", "span"],
      { xmlns: "http://www.w3.org/2000/svg", class: "grex-icon desk-icon-power", width: "20px", height: "20px", viewBox: "0 0 512 512" },
      "ionicons-v5-p", Array(2).fill(["none", "var(--grex-accent)", "round", "round", "55px"]),
      { role: "img", "aria-label": "Read-only", "data-tooltip": "Read-only" }, 0,
      { "aria-live": "polite", "data-tooltip": "Connected: suallen" }, "Connected: suallen", 1, 1,
    ]);
  });
  await check("gutter headings and fetched row count", async () => {
    const head = ".desk-grid-header-row th.desk-grid-gutter";
    const count = ".desk-grid-filter-row th.desk-grid-gutter";
    assert.deepEqual(await render((head, count) => [head, count].map((selector) => {
      const cell = document.querySelector(selector);
      return [cell.textContent, cell.getAttribute("scope"), getComputedStyle(cell).color, getComputedStyle(cell).fontWeight];
    }), head, count), [["Submissions", "col", "rgb(170, 191, 197)", "700"], ["7", null, "rgb(0, 212, 179)", "700"]]);
    assert.equal(await render(() => document.querySelector(".desk-grid-table tbody td").textContent), "9007199254740993");
  });
  await check("1.6.9 subtabs polish: 5-brick Structure, row status gap, 15px subtab icons, thin Refresh", async () => {
    const result = await render(() => {
      const structure = document.querySelector("#db-toggle-structure-btn");
      const structureSvg = structure.querySelector("svg");
      const bricks = [...structureSvg.querySelectorAll("rect")];
      const status = document.querySelector("span.statusbar-submitted-rows-dynamic-span");
      const viewTabs = document.querySelector("#desk-db-view-tabs");
      const subtabSizes = ["#db-toggle-structure-btn", "#db-subtab-sql", "#db-subtab-er", "#db-subtab-export"].map((sel) => {
        const css = getComputedStyle(document.querySelector(`${sel} svg.grex-icon`));
        return [sel, css.width, css.height];
      });
      const refreshSvg = document.querySelector("#db-refresh-btn svg");
      return {
        structureChildren: [...structure.children].map((node) => node.localName),
        structureClass: structureSvg.getAttribute("class"),
        brickCount: bricks.length,
        brickFills: bricks.map((brick) => brick.getAttribute("fill")),
        structurePathCount: structureSvg.querySelectorAll("path").length,
        gapPx: viewTabs.getBoundingClientRect().left - status.getBoundingClientRect().right,
        statusMarginRight: getComputedStyle(status).marginRight,
        subtabSizes,
        refreshClass: refreshSvg.getAttribute("class"),
        refreshStrokeWidth: refreshSvg.getAttribute("stroke-width"),
      };
    });
    assert.deepEqual(result.structureChildren, ["span", "svg"]);
    assert.ok(result.structureClass.split(" ").includes("desk-icon-structure-brick"));
    assert.equal(result.brickCount, 5);
    assert.deepEqual(result.brickFills, Array(5).fill("currentColor"));
    assert.equal(result.structurePathCount, 0);
    assert.equal(result.statusMarginRight, "24px");
    assert.ok(result.gapPx >= 23, `Expected >= 23px gap after LOADED 7 SUBMITTED ROWS, got ${result.gapPx}`);
    for (const [sel, width, height] of result.subtabSizes) {
      assert.deepEqual([sel, width, height], [sel, "15px", "15px"]);
    }
    assert.ok(result.refreshClass.split(" ").includes("desk-icon-refresh-thin"));
    assert.equal(result.refreshStrokeWidth, "1.8");
  });
  await check("live left and right midpoint drag", async () => {
    await render(() => {
      window.lastDragPointer = null;
      document.addEventListener("pointermove", (event) => {
        window.lastDragPointer = [event.clientX, event.clientY, event.buttons, event.target.className];
      });
    });
    const documents = ".desk-db-document";
    for (const direction of [-1, 1]) {
      const moving = `${documents}:nth-child(${direction < 0 ? 2 : 1})`;
      const neighbor = `${documents}:nth-child(${direction < 0 ? 1 : 2})`;
      const origin = await point(moving);
      const midpoint = await point(neighbor);
      assert.equal(await render((selector, { x, y }) => document.elementFromPoint(x, y)?.closest(selector) != null,
        moving, origin), true);
      const [width, zoom] = await render((selector) => {
        const tab = document.querySelector(selector);
        return [tab.getBoundingClientRect().width, tab.currentCSSZoom || 1];
      }, moving);
      await mouse("mousePressed", origin, { button: "left", buttons: 1, clickCount: 1 });
      try {
        await mouse("mouseMoved", { x: midpoint.x - direction * 2, y: origin.y }, { button: "left", buttons: 1 });
        const beforeThreshold = await render((moving, neighbor) => [moving, neighbor].map((selector) => {
          const tab = document.querySelector(selector);
          return [tab.textContent, tab.hasAttribute("data-dragging"), tab.getBoundingClientRect().toJSON(), tab.style.transform];
        }), moving, neighbor);
        assert.equal(beforeThreshold[1][3], "", JSON.stringify({ direction, origin, midpoint, beforeThreshold }));
        // A frame before the threshold the tab must track the pointer.
        const dragShift = await render((sel) => new DOMMatrix(getComputedStyle(document.querySelector(sel)).transform).m41, moving);
        assert.ok(Math.abs(dragShift * zoom - (midpoint.x - direction * 2 - origin.x)) < 1.5, `dragged tab shift ${dragShift}`);
        await mouse("mouseMoved", { x: midpoint.x + direction * 2, y: origin.y }, { button: "left", buttons: 1 });
        assert.deepEqual(await style(neighbor, "transitionProperty", "transitionDuration", "transitionTimingFunction"),
          ["transform", "0.15s", "cubic-bezier(0.2, 0.8, 0.2, 1)"]);
        const [transform, pointer] = await render((sel) => [document.querySelector(sel).style.transform, window.lastDragPointer], neighbor);
        const inlineShift = new RegExp(/^translateX\(([-.0-9]+)px\)$/).exec(transform)?.[1];
        assert.ok(Math.abs(Number(inlineShift) * zoom + direction * width) < 1,
          JSON.stringify({ direction, origin, midpoint, width, zoom, transform, pointer }));
        assert.deepEqual(await labels(), direction < 0 ? ["authors", "books"] : ["books", "authors"]);
        await mouse("mouseMoved", { x: midpoint.x - direction * 2, y: origin.y }, { button: "left", buttons: 1 });
        assert.equal(await render((sel) => document.querySelector(sel).style.transform, neighbor), "");
        await mouse("mouseMoved", { x: midpoint.x + direction * 2, y: origin.y }, { button: "left", buttons: 1 });
      } finally {
        await mouse("mouseReleased", { x: midpoint.x + direction * 2, y: origin.y }, { button: "left", buttons: 0, clickCount: 1 });
      }
      assert.deepEqual(await labels(), direction < 0 ? ["books", "authors"] : ["authors", "books"]);
      await render(async () => {
        await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {})));
      });
    }
  });
  await check("duplicate table confirmation, cancel, switch and independent filters", async () => {
    const prompt = "#desk-db-duplicate-dialog";
    const actions = `${prompt} button`;
    const seed = await labels();
    await options("books");
    assert.deepEqual(await labels(), seed);
    assert.deepEqual(await render((selector) => {
      const dialog = document.querySelector(selector);
      assertDialog(dialog);
      function assertDialog(dialog) {
        if (!dialog?.open || dialog.localName !== "dialog") throw new Error("Duplicate dialog is not open");
      }
      return [dialog.querySelector("h2").textContent, [...dialog.querySelectorAll("button")].map((button) => button.textContent)];
    }, prompt), ['"books" is already open. Open a duplicate tab?', ["Switch to Existing", "Open Duplicate Tab"]]);
    await click(`${actions}:first-child`);
    assert.deepEqual(await labels(), seed);
    assert.equal(await render(() => document.activeElement.textContent), "books");
    await options("books", '.desk-db-table-tab[aria-pressed="true"]');
    assert.equal(await render((sel) => document.querySelector(sel).open, prompt), true);
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    assert.equal(await render((sel) => document.querySelector(sel).open, prompt), false);
    assert.deepEqual(await labels(), seed);
    await options("books");
    await click(`${actions}:last-child`);
    assert.deepEqual(await labels(), [...seed, "books (2)"]);
    await until("duplicate loaded", () => render(() => !document.querySelector("#db-refresh-btn").disabled));
    const filter = '.desk-grid-table:not([hidden]) input[aria-label="Filter column title"]';
    await render((sel) => {
      const input = [...document.querySelectorAll(sel)].find((field) => field.getClientRects().length);
      input.value = "Independent";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, filter);
    await render(() => [...document.querySelectorAll(".desk-db-table-tab")].find((button) => button.textContent === "books").click());
    assert.equal(await render((sel) => [...document.querySelectorAll(sel)].find((field) => field.getClientRects().length).value, filter), "");
    await render(() => [...document.querySelectorAll(".desk-db-table-tab")].find((button) => button.textContent === "books (2)").click());
    assert.equal(await render((sel) => [...document.querySelectorAll(sel)].find((field) => field.getClientRects().length).value, filter), "Independent");
  });
  await check("zero wrapper divs and HTML writes", async () => {
    assert.deepEqual(await render(() => [document.querySelectorAll("div").length, window.innerHTMLWriteCount]), [0, 0]);
  });
  await check("1.6.9 runtime version", async () => {
    assert.equal(await render(() => document.documentElement.dataset.deskVersion), "1.6.9");
  });
  await check("rendered three-state fullscreen and Escape", async () => {
    await render(() => {
      let fsTarget = null;
      Object.defineProperty(document, "fullscreenEnabled", { configurable: true, get: () => true });
      Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fsTarget });
      document.documentElement.requestFullscreen = async () => {
        fsTarget = document.documentElement;
        document.dispatchEvent(new Event("fullscreenchange"));
      };
      document.exitFullscreen = async () => {
        fsTarget = null;
        document.dispatchEvent(new Event("fullscreenchange"));
      };
    });
    const button = "#desk-header-fullscreen-btn";
    const state = () => render((selector) => {
      const trigger = document.querySelector(selector);
      return [getComputedStyle(document.querySelector("#desk-header")).display,
        trigger.querySelector("svg").getAttribute("class"), trigger.getClientRects().length,
        trigger.getAttribute("aria-pressed")];
    }, button);
    async function expect(value) {
      try {
        await until("fullscreen " + value[1], async () => JSON.stringify(await state()) === JSON.stringify(value));
      } catch {
        assert.deepEqual(await state(), value);
      }
    }
    const normal = ["grid", "grex-icon desk-icon-expand", 1, "false"];
    const windowed = ["grid", "grex-icon desk-icon-fullscreen-windowed", 1, "true"];
    const borderless = ["none", "grex-icon desk-icon-fullscreen-borderless", 1, "true"];
    async function activate() {
      const center = await point(button);
      assert.equal(await render((selector, { x, y }) => document.elementFromPoint(x, y)?.closest(selector)?.id,
        button, center), button.slice(1));
      await mouse("mousePressed", center, { button: "left", buttons: 1, clickCount: 1 });
      await mouse("mouseReleased", center, { button: "left", buttons: 0, clickCount: 1 });
    }
    async function escape() {
      await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    }
    assert.deepEqual(await state(), normal);
    await activate();
    await expect(windowed);
    await activate();
    await expect(borderless);
    await activate();
    await expect(normal);
    for (const mode of [windowed, borderless]) {
      await activate();
      await expect(windowed);
      if (mode === borderless) {
        await activate();
        await expect(borderless);
      }
      await escape();
      await expect(normal);
    }
  });
  socket.close();
  await check("native three-state fullscreen, window placement and Escape", async () => {
    execFileSync(join(packageDir, "datagrab-windows-amd64.exe"), ["--smoke-test"], {
      env: { ...process.env, LOCALAPPDATA: temp },
      stdio: "pipe",
    });
    execFileSync("go", ["test", "-count=1", "./cmd/groxy-desk", "-run", "^TestNativeWebView2Isolation$"], {
      env: { ...process.env, GROXY_DESK_TEST_WEBVIEW2: "1" },
      stdio: "pipe",
    });
  });
  if (checks.length) throw new AggregateError(checks, "DataGrab 1.6.9 rendered verification failed.");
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
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(20);
  }
  throw new Error(`Timed out waiting for ${description}`);
}
