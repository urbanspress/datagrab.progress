import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

globalThis.__GROXY_DESK_NO_AUTO_MOUNT__ = true;

import { auditDom, computeContrastRatio } from "../public/grex/grex.js";
import { DESK_ICON_KEYS } from "../public/desk/desk-icons.js";
import { DESK_THEMES, DESK_THEME_PALETTES } from "../public/desk/theme.js";
import { mountGroxyDeskWorkbench, parseStudioHash } from "../public/desk/workbench.js";
import { APP_VERSION, createDomShim, openMenuCommand, openPaletteCommand } from "./helpers/dom-shim.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const ONBOARDING_DONE_KEY = `datagrab.onboarding.v${APP_VERSION}.done`;
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function createWindowMock(initialHash = "", initialStored = "") {
  const storage = new Map();
  const local = new Map();
  if (initialStored) {
    storage.set("groxy_desk_active_studio", initialStored);
  }
  const listeners = new Map();
  return {
    location: { origin: "http://127.0.0.1:9490", hash: initialHash },
    sessionStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(String(k), String(v)),
    },
    localStorage: {
      getItem: (key) => local.get(key) ?? null,
      setItem: (key, value) => local.set(key, String(value)),
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (event) => {
      for (const fn of listeners.get(event.type) || []) fn(event);
    },
    storage,
  };
}

test("Windows title bar exposes only the native controls confirmed by the host", async () => {
  const { document } = createDomShim("light");
  const root = document.createElement("section");
  document.body.appendChild(root);
  const win = createWindowMock();
  const sent = [];
  let receive;
  win.chrome = { webview: {
    addEventListener: (type, listener) => {
      assert.equal(type, "message");
      receive = listener;
    },
    removeEventListener() {},
    postMessage: (message) => sent.push(JSON.parse(message)),
  } };
  const mounted = mountGroxyDeskWorkbench(root, {
    document,
    window: win,
    apiClient: { hasSession: () => false },
    autoHydrate: false,
  });
  const header = root.querySelector("#desk-header");
  const group = header.querySelector(".desk-window-controls");
  const minimize = group.querySelector("#desk-win-min");
  const maximize = group.querySelector("#desk-win-max");
  const close = group.querySelector("#desk-win-close");
  for (const button of [minimize, maximize, close]) assert.equal(button.localName, "button");
  assert.ok([minimize, maximize, close].every((button) => button.hasAttribute("hidden")));
  assert.equal(group.querySelector("#desk-header-zoom-wrapper").hasAttribute("hidden"), false);
  await close.click();
  assert.deepEqual(sent, [{ type: "groxy-desk-ready" }]);

  receive({ data: { type: "groxy-window-state", maximized: false } });
  await Promise.resolve();
  assert.ok([minimize, maximize, close].every((button) => !button.hasAttribute("hidden")));
  assert.equal(maximize.getAttribute("aria-label"), "Maximize");
  await minimize.click();
  await maximize.click();
  receive({ data: { type: "groxy-window-state", maximized: true } });
  await Promise.resolve();
  assert.equal(maximize.getAttribute("aria-label"), "Restore");
  await close.click();
  assert.deepEqual(sent.slice(1), [
    { type: "win_theme_accent", accent: "#0058a8", background: "#ffffff" },
    { type: "win_minimize" },
    { type: "win_toggle_maximize" },
    { type: "win_close" },
  ]);
  const zoomTrigger = header.querySelector("#desk-zoom-reset-btn");
  assert.equal(header.querySelector('#desk-zoom-preset-menu [role="menuitemcheckbox"]'), null);
  const fullscreen = group.querySelector("#desk-header-fullscreen-btn");
  const controls = [...group.children];
  assert.equal(controls[controls.indexOf(fullscreen) - 1].id, "desk-header-zoom-wrapper");
  assert.equal(controls[controls.indexOf(fullscreen) + 1], minimize);
  assert.equal(fullscreen.getAttribute("aria-pressed"), "false");
  const frame = fullscreen.querySelector("svg");
  assert.equal(frame.getAttribute("width"), "20px");
  assert.ok(frame.getAttribute("class").split(" ").includes("desk-icon-expand"));
  assert.equal(frame.getAttribute("viewBox"), "0 0 512 512");
  assert.equal(frame.querySelectorAll("path").length, 4);
  assert.equal(frame.querySelector("title").textContent, "ionicons-v5-k");
  assert.equal(frame.querySelector("path").style.getPropertyValue("stroke"), "currentColor");
  assert.equal(frame.querySelector("path").style.getPropertyValue("stroke-width"), "32px");
  await (await openMenuCommand(root, "file", "New Window")).click();
  assert.deepEqual(sent.at(-1), { type: "win_new_window" });
  await document.dispatchEvent({ type: "keydown", key: "N", ctrlKey: true, shiftKey: true, target: zoomTrigger });
  assert.deepEqual(sent.slice(-2), [{ type: "win_new_window" }, { type: "win_new_window" }]);
  const workbench = root.querySelector(".desk-root");
  const animations = [];
  let cancelled = 0;
  win.matchMedia = () => ({ matches: false });
  workbench.animate = (keyframes) => {
    animations.push(keyframes);
    return { cancel: () => { cancelled++; } };
  };
  await fullscreen.click();
  assert.equal(animations.length, 0);
  assert.deepEqual(sent.at(-1), { type: "win_toggle_fullscreen" });
  receive({ data: { type: "groxy-window-state", maximized: true, fullscreen: true, fullscreenMode: 1, fullscreenTransition: true, fullscreenBottomInset: 48 } });
  assert.equal(workbench.getAttribute("data-fullscreen"), "true");
  assert.deepEqual(animations, [[{ clipPath: "inset(0 0 48px 0)" }, { clipPath: "inset(0)" }]]);
  assert.equal(fullscreen.getAttribute("aria-pressed"), "true");
  const commandCount = sent.length;
  await document.dispatchEvent({ type: "keydown", key: "F11", repeat: true, target: zoomTrigger });
  assert.equal(sent.length, commandCount);
  await document.dispatchEvent({ type: "keydown", key: "F11", target: zoomTrigger });
  assert.deepEqual(sent.slice(commandCount), [{ type: "win_toggle_fullscreen" }]);
  receive({ data: { type: "groxy-window-state", maximized: true, fullscreen: true, fullscreenMode: 2 } });
  assert.equal(workbench.getAttribute("data-fullscreen-mode"), "2");
  assert.equal(fullscreen.parentNode === workbench, true);
  assert.equal(animations.length, 1);
  await fullscreen.click();
  assert.deepEqual(sent.at(-1), { type: "win_toggle_fullscreen" });
  receive({ data: { type: "groxy-window-state", maximized: true, fullscreen: false, fullscreenMode: 0, fullscreenTransition: true } });
  assert.deepEqual(animations, [animations[0], [{ transform: "scale(0.99)" }, { transform: "scale(1)" }]]);
  assert.equal(cancelled, 1);
  assert.equal(root.querySelector(".desk-root").hasAttribute("data-fullscreen"), false);
  assert.equal(fullscreen.getAttribute("aria-pressed"), "false");
  win.matchMedia = () => ({ matches: true });
  receive({ data: { type: "groxy-window-state", maximized: true, fullscreen: true, fullscreenMode: 1, fullscreenTransition: true, fullscreenBottomInset: 48 } });
  assert.equal(animations.length, 2);
  await document.dispatchEvent({ type: "keydown", key: "Escape", target: fullscreen });
  assert.deepEqual(sent.at(-1), { type: "win_exit_fullscreen" });
  mounted.dispose();
});

test("Title-bar hover switches popups without stealing focus from the workspace", async () => {
  const { document } = createDomShim("light");
  const root = document.createElement("section");
  document.body.appendChild(root);
  const mounted = mountGroxyDeskWorkbench(root, {
    document,
    window: createWindowMock(),
    apiClient: { hasSession: () => false },
    autoHydrate: false,
  });
  const header = root.querySelector("#desk-header");
  const settings = root.querySelector("#desk-rail-settings-btn");
  const settingsPanel = root.querySelector("#desk-settings-panel");
  const triggers = header.querySelectorAll('button[aria-haspopup="menu"]')
    .filter((trigger) => trigger.id !== "desk-zoom-reset-btn");
  const popup = (trigger) => root.querySelector(`#${trigger.getAttribute("aria-controls")}`);
  const openPopups = () => triggers.filter((trigger) => !popup(trigger).hasAttribute("hidden"));

  await settings.click();
  assert.equal(document.activeElement, settings);
  assert.equal(settings.getAttribute("aria-expanded"), "true");
  for (const [index, trigger] of triggers.entries()) {
    await trigger.dispatchEvent({ type: index % 2 === 0 ? "pointerenter" : "mouseenter" });
    assert.deepEqual(openPopups(), [trigger]);
    assert.deepEqual(triggers.filter((button) => button.getAttribute("aria-expanded") === "true"), [trigger]);
    assert.deepEqual(triggers.filter((button) => button.getAttribute("data-hovered") === "true"), [trigger]);
    assert.equal(document.activeElement.id, settings.id);
    assert.equal(settings.getAttribute("aria-expanded"), "true");
    assert.equal(settingsPanel.hasAttribute("hidden"), false);
  }

  const [file, edit] = triggers;
  await file.dispatchEvent({ type: "pointerenter", pointerType: "mouse" });
  const fileCommand = popup(file).firstChild;
  await file.dispatchEvent({ type: "pointerleave", relatedTarget: fileCommand });
  assert.deepEqual(openPopups(), [file]);
  await header.dispatchEvent({ type: "pointerleave", relatedTarget: root });
  assert.deepEqual(openPopups(), []);

  const workspaceButton = root.querySelector("#desk-rail-user-btn");
  workspaceButton.focus();
  await file.dispatchEvent({ type: "pointerenter", pointerType: "touch" });
  assert.deepEqual(openPopups(), []);
  await file.dispatchEvent({ type: "mouseenter" });
  assert.equal(document.activeElement, workspaceButton);
  const escape = () => document.dispatchEvent({ type: "keydown", key: "Escape", target: document.activeElement,
    preventDefault() { this.defaultPrevented = true; } });
  await escape();
  assert.deepEqual(openPopups(), []);
  assert.equal(document.activeElement, workspaceButton);

  await file.dispatchEvent({ type: "mouseleave" });
  await file.dispatchEvent({ type: "mouseenter" });
  fileCommand.focus();
  await escape();
  assert.deepEqual(openPopups(), []);
  assert.equal(document.activeElement, file);

  await file.dispatchEvent({ type: "mouseleave" });
  await file.dispatchEvent({ type: "mouseenter" });
  await file.click();
  assert.equal(document.activeElement, fileCommand);
  await popup(file).dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.deepEqual(openPopups(), [edit]);
  assert.equal(document.activeElement, popup(edit).firstChild);
  assert.equal(file.getAttribute("data-hovered"), null);
  await escape();
  assert.deepEqual(openPopups(), []);
  assert.equal(document.activeElement, edit);

  await settings.click();
  assert.equal(settings.getAttribute("aria-expanded"), "false");
  assert.equal(settingsPanel.hasAttribute("hidden"), true);

  const about = root.querySelector("#desk-menu-about");
  await about.dispatchEvent({ type: "pointerenter" });
  const aboutDialog = root.querySelector("#desk-about-dialog");
  assert.equal(root.querySelector("#desk-menu-about-popup"), null);
  assert.equal(about.getAttribute("aria-haspopup"), "dialog");
  assert.equal(about.getAttribute("aria-controls"), aboutDialog.id);
  assert.equal(aboutDialog.hasAttribute("open"), false);
  await about.click();
  assert.equal(aboutDialog.hasAttribute("open"), true);
  assert.equal(aboutDialog.querySelector(".desk-about-header button"), null);
  assert.match(aboutDialog.querySelector(".desk-about-details").textContent, new RegExp(`Version:\\s*${escapeRegExp(APP_VERSION)}`));
  assert.equal(aboutDialog.querySelector("svg.desk-about-emblem").getAttribute("width"), "116");
  assert.match(aboutDialog.querySelector(".desk-about-details").textContent, /Lead Software Engineer:Allen Miles/);
  const closeAbout = aboutDialog.querySelector("#desk-about-close-btn");
  assert.equal(document.activeElement, closeAbout);
  const motion = aboutDialog.querySelector("#desk-about-motion-btn");
  assert.equal(motion.textContent, "");
  assert.equal(motion.getAttribute("aria-label"), "Pause credits");
  const motionIcon = motion.querySelector("svg");
  assert.ok(DESK_ICON_KEYS.includes("creditsPlayback"));
  assert.equal(motionIcon.getAttribute("class"), "grex-icon desk-icon-credits-playback");
  assert.equal(motionIcon.getAttribute("viewBox"), "0 0 24 24");
  assert.equal(motionIcon.getAttribute("width"), "16");
  assert.equal(motionIcon.getAttribute("height"), "16");
  assert.equal(motionIcon.getAttribute("fill"), "currentColor");
  assert.deepEqual(motionIcon.querySelectorAll("rect").map((bar) => bar.getAttribute("rx")), ["1", "1"]);
  assert.equal(motionIcon.querySelectorAll("path").length, 1);
  await motion.click();
  assert.equal(motion.getAttribute("data-paused"), "true");
  assert.equal(motion.getAttribute("aria-label"), "Resume credits");
  assert.equal(motion.getAttribute("data-tooltip"), "Resume credits");
  await motion.click();
  assert.equal(motion.getAttribute("data-paused"), "false");
  assert.equal(motion.getAttribute("data-tooltip"), "Pause credits");
  assert.equal(about.getAttribute("aria-pressed"), "true");
  await file.dispatchEvent({ type: "mouseenter" });
  assert.equal(about.getAttribute("aria-pressed"), "false");
  assert.deepEqual(openPopups(), [file]);
  await closeAbout.click();
  assert.equal(aboutDialog.hasAttribute("open"), false);
  mounted.dispose();
});

test("Title bar zoom presets and the View fullscreen command are keyboard accessible", async () => {
  const { document } = createDomShim("light");
  const root = document.createElement("section");
  document.body.appendChild(root);
  const win = createWindowMock();
  win.localStorage.setItem(ONBOARDING_DONE_KEY, "true");
  document.documentElement.requestFullscreen = async () => {
    document.fullscreenElement = document.documentElement;
    await document.dispatchEvent({ type: "fullscreenchange" });
  };
  document.exitFullscreen = async () => {
    document.fullscreenElement = null;
    await document.dispatchEvent({ type: "fullscreenchange" });
  };
  const mount = () => mountGroxyDeskWorkbench(root, {
    document, window: win, apiClient: { hasSession: () => false }, autoHydrate: false,
  });
  const mounted = mount();
  const zoomControl = root.querySelector(".desk-window-controls #desk-header-zoom-wrapper");
  const headerReadout = zoomControl.querySelector("#desk-header-zoom-value");
  const headerItems = zoomControl.parentNode.children;
  assert.equal(headerItems[headerItems.indexOf(zoomControl) + 1].id, "desk-header-fullscreen-btn");
  assert.equal(zoomControl.localName, "section");
  const [minus, reset, plus] = zoomControl.querySelectorAll("button");
  assert.deepEqual([minus.id, reset.id, plus.id], ["desk-zoom-out-btn", "desk-zoom-reset-btn", "desk-zoom-in-btn"]);
  assert.deepEqual([minus.textContent, reset.textContent, plus.textContent], ["-", "100%", "+"]);
  assert.equal(root.querySelector("#desk-zoom-knob, #desk-zoom-percent"), null);
  const menu = zoomControl.querySelector("#desk-zoom-preset-menu");
  const presets = menu.querySelectorAll('[role="menuitemradio"]');
  assert.deepEqual(presets.map((button) => button.firstChild.textContent),
    ["50%", "75%", "100% (Actual size)", "125%", "150%", "175%", "200%"]);
  assert.equal(menu.querySelector('[role="separator"], [role="menuitemcheckbox"]'), null);
  assert.equal(reset.getAttribute("aria-haspopup"), "menu");
  await reset.click();
  assert.equal(reset.getAttribute("aria-expanded"), "true");
  assert.ok(document.activeElement === presets[0]);
  await menu.dispatchEvent({ type: "keydown", key: "End" });
  assert.equal(document.activeElement, presets.at(-1));
  await document.dispatchEvent({ type: "keydown", key: "Escape" });
  await root.querySelector("#desk-menu-view").click();
  await root.querySelectorAll('#desk-menu-view-popup [role="menuitem"]')
    .find((item) => item.textContent.includes("Toggle Full Screen")).click();
  assert.equal(document.fullscreenElement, document.documentElement);
  await document.dispatchEvent({ type: "keydown", key: "F11" });
  assert.equal(root.querySelector(".desk-root").getAttribute("data-fullscreen-mode"), "2");
  await document.dispatchEvent({ type: "keydown", key: "F11" });
  assert.equal(document.fullscreenElement, null);
  await document.dispatchEvent({ type: "keydown", key: "F11" });
  assert.equal(document.fullscreenElement, document.documentElement);
  await document.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(root.querySelector(".desk-root").hasAttribute("data-fullscreen"), false);
  await reset.dispatchEvent({ type: "keydown", key: "ArrowDown" });
  await document.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(reset.getAttribute("aria-expanded"), "false");
  assert.equal(document.activeElement, reset);
  await reset.click();
  await document.dispatchEvent({ type: "pointerdown", target: plus });
  assert.equal(menu.hasAttribute("hidden"), true);
  const style = document.documentElement.style;
  const checkZoom = (percent) => {
    assert.equal(headerReadout.textContent, `${percent}%`);
    assert.equal(style.getPropertyValue("--desk-ui-zoom"), String(percent / 100));
  };
  checkZoom(100);
  assert.equal(presets[2].getAttribute("aria-checked"), "true");
  for (const [index, percent] of [50, 75, 100, 125, 150, 175, 200].entries()) {
    await reset.click();
    await presets[index].click();
    checkZoom(percent);
    assert.equal(presets[index].getAttribute("aria-checked"), "true");
  }
  for (const step of [175, 150, 125, 110, 100, 90, 80, 75, 67, 50, 33, 25]) {
    await minus.click();
    checkZoom(step);
  }
  assert.equal(minus.getAttribute("aria-disabled"), "true");
  for (const step of [33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200]) {
    await plus.click();
    checkZoom(step);
  }
  await plus.click();
  checkZoom(200);
  assert.equal(plus.getAttribute("aria-disabled"), "true");
  const shortcut = (key, shiftKey = false) => document.dispatchEvent({ type: "keydown", key, ctrlKey: true, shiftKey });
  await shortcut("0");
  checkZoom(100);
  await shortcut("=");
  checkZoom(110);
  await shortcut("+", true);
  checkZoom(125);
  await shortcut("-");
  checkZoom(110);
  await shortcut("0");
  checkZoom(100);
  let intercepted = false;
  await document.dispatchEvent({ type: "wheel", ctrlKey: true, deltaY: 100, preventDefault: () => { intercepted = true; } });
  assert.equal(intercepted, true);
  checkZoom(90);
  assert.equal(win.localStorage.getItem("datagrab.zoom.last"), "90");
  win.localStorage.setItem("datagrab.zoom.last", "124");
  win.dispatchEvent({ type: "storage", key: "datagrab.zoom.last", newValue: "124" });
  checkZoom(124);
  await plus.click();
  checkZoom(125);
  mounted.dispose();
  const remounted = mount();
  assert.equal(root.querySelector("#desk-header-zoom-value").textContent, "125%");
  await root.querySelector("#desk-rail-settings-btn").click();
  const zoomSettings = root.querySelector("#desk-startup-zoom");
  const preset = zoomSettings.querySelector("select");
  assert.ok(preset, zoomSettings.children.map((child) => child.localName).join(", "));
  assert.deepEqual(preset.querySelectorAll("option").map((option) => option.textContent),
    ["75%", "90%", "100%", "110%", "125%", "150%"]);
  assert.equal(preset.hasAttribute("disabled"), true);
  const fixed = zoomSettings.querySelector('input[value="fixed"]');
  fixed.checked = true;
  await fixed.dispatchEvent({ type: "change", target: fixed });
  assert.equal(preset.hasAttribute("disabled"), false);
  preset.value = "150";
  await preset.dispatchEvent({ type: "change", target: preset });
  assert.equal(win.localStorage.getItem("datagrab.zoom.policy"), "fixed");
  assert.equal(win.localStorage.getItem("datagrab.zoom.last"), "125");
  remounted.dispose();
  const fixedMount = mount();
  assert.equal(root.querySelector("#desk-header-zoom-value").textContent, "150%");
  fixedMount.dispose();
});

test("Theme hover and keyboard focus preview all palettes, while clicks commit and closing restores", async () => {
  const { document } = createDomShim("light");
  const root = document.createElement("section");
  document.body.appendChild(root);
  const win = createWindowMock();
  const persisted = [];
  const mounted = mountGroxyDeskWorkbench(root, { document, window: win, autoHydrate: false,
    apiClient: { hasSession: () => true, setTheme: async (mode) => persisted.push(mode) } });
  const trigger = root.querySelector("#desk-menu-theme");
  const menu = root.querySelector("#desk-menu-theme-popup");
  const choices = menu.querySelectorAll('[role="menuitemradio"]');
  const lastTheme = "sandybrown";
  const displayed = () => document.documentElement.getAttribute("data-desk-theme");
  const activeTheme = () => win.localStorage.getItem("groxy_desk_theme");
  await trigger.dispatchEvent({ type: "pointerenter", pointerType: "mouse" });
  for (const [index, id] of Object.keys(DESK_THEMES).entries()) {
    const swatch = choices[index].querySelector(".desk-theme-swatch");
    assert.equal(swatch.getAttribute("viewBox"), "0 0 16 16");
    assert.deepEqual(swatch.children.map((half) => half.getAttribute("fill")),
      [DESK_THEMES[id].tokens["--grex-base"], DESK_THEMES[id].tokens["--grex-accent"]]);
    await choices[index].dispatchEvent({ type: index % 2 ? "pointerenter" : "mouseenter", pointerType: "mouse" });
    assert.equal(displayed(), id);
    assert.equal(activeTheme(), null);
    assert.equal(choices[0].getAttribute("aria-checked"), "true");
  }
  await menu.dispatchEvent({ type: "pointerleave", pointerType: "mouse", relatedTarget: root.querySelector("#desk-zoom-reset-btn") });
  assert.equal(menu.hasAttribute("hidden"), true);
  assert.equal(displayed(), "light-plus");
  assert.deepEqual(persisted, []);

  await trigger.dispatchEvent({ type: "keydown", key: "ArrowDown" });
  await menu.dispatchEvent({ type: "keydown", key: "End" });
  assert.equal(document.activeElement, choices.at(-1));
  assert.equal(displayed(), lastTheme);
  assert.equal(choices.at(-1).getAttribute("aria-checked"), "false");
  await document.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(menu.hasAttribute("hidden"), true);
  assert.equal(displayed(), "light-plus");
  assert.equal(document.activeElement, trigger);

  await trigger.click();
  await choices.at(-1).click();
  assert.equal(activeTheme(), lastTheme);
  assert.equal(displayed(), lastTheme);
  assert.equal(choices.at(-1).getAttribute("aria-checked"), "true");
  assert.match(choices.at(-1).textContent, /✓/);
  assert.deepEqual(persisted, ["light"]);
  await trigger.click();
  assert.equal(displayed(), "light-plus");
  const gingerbreadHeart = menu.querySelectorAll('.desk-theme-favorite')
    .find((heart) => heart.getAttribute("aria-label") === "Favorite Gingerbread");
  await menu.dispatchEvent({ type: "keydown", key: "ArrowDown" });
  assert.equal(document.activeElement.getAttribute("role"), "menuitemcheckbox");
  await gingerbreadHeart.click();
  assert.equal(gingerbreadHeart.getAttribute("aria-checked"), "true");
  assert.equal(activeTheme(), lastTheme);
  assert.equal(menu.hasAttribute("hidden"), false);
  win.dispatchEvent({ type: "blur" });
  assert.equal(displayed(), lastTheme);
  assert.equal(activeTheme(), lastTheme);
  const picker = root.querySelector("#desk-db-theme-picker");
  assert.deepEqual(picker.querySelectorAll(".desk-rail-theme-choice").map((button) => button.getAttribute("aria-label")),
    [DESK_THEMES[lastTheme].label, "Gingerbread"]);
  mounted.dispose();
});

test("The Settings gear and startup radio card open persisted workspace destinations", async () => {
  const { document } = createDomShim("light");
  const root = document.createElement("section");
  document.body.appendChild(root);
  const win = createWindowMock();
  win.localStorage.setItem(ONBOARDING_DONE_KEY, "true");
  const mount = () => mountGroxyDeskWorkbench(root, { document, window: win, autoHydrate: false,
    apiClient: { hasSession: () => false } });
  let mounted = mount();
  assert.equal(mounted.store.activeStudio.peek(), "database");
  const gear = root.querySelector("#desk-rail-settings-btn");
  assert.equal(gear.getAttribute("aria-label"), "Settings");
  assert.equal(gear.querySelector("svg").getAttribute("width"), "34");
  assert.equal(gear.querySelector("svg").getAttribute("class"), "grex-icon desk-rail-icon desk-rail-icon-settings");
  assert.equal(gear.querySelector("path").getAttribute("fill"), "currentColor");
  assert.equal(gear.querySelector("path").getAttribute("fill-rule"), "evenodd");
  const uploads = root.querySelector("#desk-rail-uploads-btn");
  assert.equal(uploads.getAttribute("aria-label"), "Uploads & Media Library");
  await uploads.click();
  assert.equal(root.querySelector('#desk-settings-categories [aria-current="page"]').textContent, "Uploads");
  await root.querySelector("#desk-settings-categories button").click();
  assert.equal(gear.getAttribute("aria-expanded"), "true");
  const startupCard = root.querySelector("#desk-startup-workspace");
  const radios = startupCard.querySelectorAll('input[type="radio"]');
  assert.deepEqual(radios.map((radio) => radio.getAttribute("value")), ["last", "specific"]);
  assert.deepEqual(radios.map((radio) => radio.checked), [false, true]);
  assert.deepEqual(startupCard.querySelectorAll("label").map((label) => label.textContent), [
    "Continue where you left off", "Open a specific workspace:",
  ]);
  const workspacePicker = startupCard.querySelector("select");
  assert.deepEqual(workspacePicker.querySelectorAll("option").map((option) => [option.value, option.textContent]), [
    ["database", "Database Studio"], ["code", "Code Studio"], ["browser", "Browser & Radar"],
    ["grex", "Grex Builder"], ["fleet", "Server & Fleet"],
  ]);
  assert.equal(workspacePicker.value, "database");
  const [last, specificWorkspace] = radios;
  const choose = async (input) => {
    input.checked = true;
    await input.dispatchEvent({ type: "change", target: input });
  };
  await choose(last);
  assert.equal(specificWorkspace.checked, false);
  assert.equal(workspacePicker.hasAttribute("disabled"), true);
  assert.equal(mounted.store.startupWorkspace.peek(), "last");
  await choose(specificWorkspace);
  assert.equal(last.checked, false);
  assert.equal(workspacePicker.hasAttribute("disabled"), false);
  workspacePicker.value = "fleet";
  await workspacePicker.dispatchEvent({ type: "change", target: workspacePicker });
  assert.equal(mounted.store.startupWorkspace.peek(), "fleet");
  await choose(last);
  await choose(specificWorkspace);
  assert.equal(workspacePicker.value, "fleet");
  const [firstTable, specificTable] = root.querySelectorAll('#desk-startup-table input[type="radio"]');
  const tableName = root.querySelector("#desk-startup-table-name");
  assert.equal(firstTable.checked, true);
  assert.equal(root.querySelector("#desk-startup-table-select").hasAttribute("hidden"), true);
  assert.equal(tableName.hasAttribute("hidden"), false);
  assert.equal(tableName.hasAttribute("disabled"), true);
  await choose(specificTable);
  assert.equal(tableName.hasAttribute("disabled"), false);
  tableName.value = "users";
  await tableName.dispatchEvent({ type: "change", target: tableName });
  assert.equal(win.localStorage.getItem("datagrab.startup.table"), '"users"');
  await gear.click();
  assert.equal(gear.getAttribute("aria-expanded"), "false");
  mounted.dispose();
  win.location.hash = "";
  mounted = mount();
  assert.equal(mounted.store.activeStudio.peek(), "code");
  assert.equal(mounted.store.startupTable.peek(), "users");
  assert.equal(document.activeElement.id, "desk-fleet-panel");
  assert.equal(root.querySelector("#desk-fleet-panel").closest("details").open, true);
  mounted.dispose();

  const hostWindow = createWindowMock();
  hostWindow.localStorage.setItem(ONBOARDING_DONE_KEY, "true");
  document.documentElement.setAttribute("data-desk-startup-workspace", "last");
  document.documentElement.setAttribute("data-desk-last-workspace", "grex");
  document.documentElement.setAttribute("data-desk-startup-table", '"content_types"');
  mounted = mountGroxyDeskWorkbench(root, { document, window: hostWindow, autoHydrate: false,
    apiClient: { hasSession: () => false } });
  assert.equal(mounted.store.activeStudio.peek(), "code");
  assert.equal(mounted.store.startupTable.peek(), "content_types");
  assert.equal(document.activeElement.id, "desk-preview-surface");
  mounted.dispose();
});

test("The first-run walkthrough advances through six spatially ordered features and can be replayed", async () => {
  const { document } = createDomShim("light");
  const root = document.createElement("section");
  document.body.appendChild(root);
  const win = createWindowMock("#studio=code");
  const done = () => win.localStorage.getItem(ONBOARDING_DONE_KEY);
  const mount = () => mountGroxyDeskWorkbench(root, { document, window: win, apiClient: { hasSession: () => false } });
  const mounted = mount();
  assert.equal(mounted.store.activeStudio.peek(), "database");
  assert.equal(root.querySelector("#desk-db-studio-panel").hasAttribute("hidden"), false);
  assert.equal(root.querySelector("#desk-code-panel").hasAttribute("hidden"), true);
  const tour = root.querySelector("#desk-onboarding-tour");
  const next = tour.querySelector("#desk-tour-next");
  const counter = tour.querySelector("#desk-tour-counter");
  assert.equal(tour.localName, "aside");
  assert.equal(tour.getAttribute("role"), "dialog");
  assert.equal(tour.getAttribute("aria-label"), "DataGrab Guided Tour");
  assert.equal(tour.hasAttribute("hidden"), false);
  assert.equal(document.activeElement, next);
  assert.equal(done(), "true");
  const titles = ["Activity Rail", "Columns and Tables", "Database Toolbar", "Data Grid", "Status Bar", "Window Controls"];
  for (const [index, title] of titles.entries()) {
    assert.equal(counter.textContent, `${index + 1} of ${titles.length}`);
    assert.equal(tour.querySelector("strong").textContent, title);
    if (index >= 1 && index <= 3) assert.equal(mounted.store.activeStudio.peek(), "database");
    assert.equal(win.location.hash, "#studio=code");
    await next.click();
  }
  assert.equal(tour.hasAttribute("hidden"), true);
  assert.equal(done(), "true");
  assert.equal(mounted.store.activeStudio.peek(), "database");
  mounted.dispose();

  const remounted = mount();
  const replayed = root.querySelector("#desk-onboarding-tour");
  assert.equal(replayed.hasAttribute("hidden"), true);
  await (await openMenuCommand(root, "help", "Guided Walkthrough")).click();
  assert.equal(replayed.hasAttribute("hidden"), false);
  assert.equal(replayed.querySelector("#desk-tour-counter").textContent, "1 of 6");
  await replayed.querySelector("#desk-tour-dismiss").click();
  assert.equal(replayed.hasAttribute("hidden"), true);
  assert.equal(document.activeElement.id, "desk-menu-help");
  remounted.dispose();

  win.localStorage.setItem("groxy_desk_settings", JSON.stringify({ startupWorkspace: "code" }));
  const explicitCode = mount();
  assert.equal(root.querySelector("#desk-code-panel").hasAttribute("hidden"), false);
  assert.equal(root.querySelector("#desk-db-studio-panel").hasAttribute("hidden"), true);
  explicitCode.dispose();
});

test("The native walkthrough records its first display before opening and stays hidden in a new profile", async () => {
  let sharedSeen = false;
  const openProfile = async () => {
    const { document } = createDomShim("light");
    const root = document.createElement("section");
    document.body.appendChild(root);
    const win = createWindowMock();
    let receive;
    win.chrome = { webview: {
      addEventListener: (_, handler) => { receive = handler; },
      removeEventListener() {},
      postMessage() {},
    } };
    const mounted = mountGroxyDeskWorkbench(root, { document, window: win, fetchImpl: async (url, options) => {
      if (url.endsWith("/api/preferences/desktop")) {
        assert.deepEqual(JSON.parse(options.body), { onboarding_seen: true });
        assert.equal(options.headers.Authorization, "Bearer desktop-test");
        assert.equal(options.headers["X-CSRF-Token"], "test-csrf");
        const claimed = !sharedSeen;
        sharedSeen = true;
        return new Response(JSON.stringify({ onboarding_seen: true, onboarding_claimed: claimed }));
      }
      return new Response("{}");
    } });
    const tour = root.querySelector("#desk-onboarding-tour");
    assert.equal(tour.hasAttribute("hidden"), true);
    assert.equal(win.localStorage.getItem(ONBOARDING_DONE_KEY), null);
    receive({ data: { type: "groxy-desk-session", bearer_token: "desktop-test", csrf_token: "test-csrf" } });
    await new Promise((resolve) => setImmediate(resolve));
    return { mounted, root, tour, win };
  };

  const first = await openProfile();
  assert.equal(sharedSeen, true);
  assert.equal(first.tour.hasAttribute("hidden"), false);
  assert.equal(first.win.localStorage.getItem(ONBOARDING_DONE_KEY), "true");
  first.mounted.dispose(); // Close the app while the first step is still visible.

  const reopened = await openProfile();
  assert.equal(reopened.tour.hasAttribute("hidden"), true);
  assert.equal(reopened.win.localStorage.getItem(ONBOARDING_DONE_KEY), "true");
  await (await openMenuCommand(reopened.root, "help", "Guided Walkthrough")).click();
  assert.equal(reopened.tour.hasAttribute("hidden"), false);
  await reopened.tour.querySelector("#desk-tour-dismiss").click();
  assert.equal(reopened.tour.hasAttribute("hidden"), true);
  reopened.mounted.dispose();
});

test("Installed desktop shows the startup splash and completes onboarding only after dismissal", async () => {
  const { document } = createDomShim("light");
  document.documentElement.setAttribute("data-desk-preferences", JSON.stringify({ install_onboarding: true, onboarding_seen: true }));
  const root = document.createElement("section");
  document.body.appendChild(root);
  const win = createWindowMock();
  let receive;
  win.chrome = { webview: {
    addEventListener: (_, handler) => { receive = handler; },
    removeEventListener() {},
    postMessage() {},
  } };
  const calls = [];
  const mounted = mountGroxyDeskWorkbench(root, { document, window: win, fetchImpl: async (url, options) => {
    if (!url.endsWith("/api/preferences/onboarding")) return new Response("{}");
    const { complete } = JSON.parse(options.body);
    calls.push(complete);
    assert.equal(options.headers.Authorization, "Bearer desktop-test");
    assert.equal(options.headers["X-CSRF-Token"], "test-csrf");
    return new Response(JSON.stringify({ claimed: !complete }));
  } });
  const splash = root.querySelector("#desk-startup-splash");
  const tour = root.querySelector("#desk-onboarding-tour");
  assert.equal(splash.localName, "aside");
  assert.equal(splash.getAttribute("role"), "status");
  assert.equal(splash.getAttribute("aria-label"), "Loading DataGrab");
  assert.equal(splash.querySelector(".desk-splash-hero h2").textContent, "DATAGRAB");
  assert.equal(splash.querySelector(".desk-splash-version").textContent, `v${APP_VERSION}`);
  assert.equal(splash.style.getPropertyValue("--grex-splash-duration"), "4200ms");
  const css = fs.readFileSync(path.join(repoRoot, "public", "desk", "desk.css"), "utf8");
  assert.match(css, /\.desk-splash-version\s*\{[^}]*color: var\(--grex-accent\);/);
  assert.match(css, /--desk-splash-hero-hold: 900ms;/);
  assert.match(css, /dgDotsEnter 180ms ease-out var\(--desk-splash-burst-end\) both/);
  assert.equal(splash.querySelectorAll(".desk-splash-bubbles span").length, 9);
  assert.equal(splash.querySelector(".desk-splash-dots").getAttribute("viewBox"), "0 0 84 20");
  assert.equal(splash.querySelectorAll(".desk-splash-dots circle").length, 4);
  receive({ data: { type: "groxy-desk-session", bearer_token: "desktop-test", csrf_token: "test-csrf" } });
  assert.equal(tour.hasAttribute("hidden"), true);
  assert.deepEqual(calls, []);
  await new Promise((resolve) => setTimeout(resolve, 1750));
  assert.equal(root.querySelector("#desk-startup-splash"), splash);
  assert.equal(tour.hasAttribute("hidden"), true);
  await new Promise((resolve) => setTimeout(resolve, 2550));
  assert.equal(root.querySelector("#desk-startup-splash"), null);
  assert.equal(tour.hasAttribute("hidden"), false);
  assert.deepEqual(calls, [false]);
  await tour.querySelector("#desk-tour-dismiss").click();
  assert.deepEqual(calls, [false, true]);
  mounted.dispose();
});

test("Native desktop font stacks work offline with zero CDN URLs or undefined --desk-border", () => {
  const css = fs.readFileSync(path.join(repoRoot, "public", "desk", "desk.css"), "utf8");
  assert.match(css, /font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, sans-serif;\s*font-size: 12px;/);
  assert.match(css, /font-family: Consolas, "Cascadia Code", "Courier New", monospace;\s*font-size: 12px;/);
  assert.doesNotMatch(css, /Urbanist|@font-face/);
  assert.equal(/https?:\/\//i.test(css), false, "desk.css must not reference external CDN URLs");
  assert.equal(css.includes("--desk-border"), false, "desk.css must use var(--grex-border), not --desk-border");
  assert.equal(/\.desk-tabpanel\[hidden\]\s*\{\s*display:\s*none;\s*\}/.test(css), true);
});

test("Studio navigation preserves allowlisted hash/session persistence and mounted panels", async () => {
  const shim = createDomShim("light");
  const root = shim.document.createElement("section");
  shim.document.body.appendChild(root);
  const win = createWindowMock("#studio=evil-injection", "admin");

  const mounted = mountGroxyDeskWorkbench(root, {
    document: shim.document,
    window: win,
    apiClient: { hasSession: () => false },
    autoHydrate: false,
  });

  // Invalid hash and invalid sessionStorage must fall back to Database Studio.
  assert.equal(parseStudioHash("#studio=evil"), "");
  assert.equal(parseStudioHash("#studio=database"), "database");
  assert.equal(mounted.store.activeStudio.peek(), "database");

  // Single <main id="desk-workspace-stage"> landmark, #desk-main-stage inside Tab 3 as <section>
  assert.equal(root.querySelectorAll("main").length, 1);
  assert.equal(root.querySelector("main").id, "desk-workspace-stage");
  const mainStage = root.querySelector("#desk-main-stage");
  assert.ok(mainStage);
  assert.equal(mainStage.localName, "section");

  // All 3 tabpanels stay mounted in DOM with correct hidden & aria-hidden states
  const tabBrowser = root.querySelector("#desk-tab-browser");
  const tabCode = root.querySelector("#desk-tab-code");
  const panelDb = root.querySelector("#desk-panel-database");
  const panelBrowser = root.querySelector("#desk-panel-browser");
  const panelCode = root.querySelector("#desk-panel-code");

  assert.equal(panelDb.hasAttribute("hidden"), false);
  assert.equal(panelDb.getAttribute("aria-hidden"), "false");
  assert.equal(panelBrowser.hasAttribute("hidden"), true);
  assert.equal(panelCode.hasAttribute("hidden"), true);
  assert.equal(panelCode.getAttribute("aria-hidden"), "true");

  // Each tabpanel opens with <h2> before <h3>
  for (const panel of [panelDb, panelBrowser, panelCode]) {
    const firstHeading = panel.querySelector("h2, h3, h4");
    assert.ok(firstHeading);
    assert.equal(firstHeading.localName, "h2");
  }

  // Click tab switching updates state, URL hash, and sessionStorage
  await (await openPaletteCommand(root, "Data Grid View")).click();
  assert.equal(mounted.store.activeStudio.peek(), "database");
  assert.equal(win.location.hash, "#studio=database");
  assert.equal(win.storage.get("groxy_desk_active_studio"), "database");
  assert.equal(panelDb.hasAttribute("hidden"), false);
  assert.equal(panelCode.hasAttribute("hidden"), true);

  await root.querySelector("#desk-menu-browser").click();
  await tabBrowser.click();
  assert.equal(mounted.store.activeStudio.peek(), "browser");
  assert.equal(panelBrowser.hasAttribute("hidden"), false);
  const toolsMenu = root.querySelector("#desk-menu-tools");
  await toolsMenu.click();
  await tabCode.click();
  assert.equal(mounted.store.activeStudio.peek(), "code");
  assert.equal(panelCode.hasAttribute("hidden"), false);
  await toolsMenu.click();
  await root.querySelector("#desk-tab-grex").click();
  assert.equal(mounted.store.workbenchMode.peek(), "split");
  assert.equal(win.location.hash, "#studio=code");
  await toolsMenu.click();
  await root.querySelector("#desk-tab-fleet").click();
  assert.equal(shim.document.activeElement.id, "desk-fleet-panel");

  // Reload persistence from sessionStorage when hash is empty
  mounted.dispose();
  const shim2 = createDomShim("dark");
  const root2 = shim2.document.createElement("section");
  shim2.document.body.appendChild(root2);
  const win2 = createWindowMock("", "browser");
  win2.localStorage.setItem("groxy_desk_settings", JSON.stringify({ startupWorkspace: "last" }));
  const mounted2 = mountGroxyDeskWorkbench(root2, {
    document: shim2.document,
    window: win2,
    apiClient: { hasSession: () => false },
    autoHydrate: false,
  });
  assert.equal(mounted2.store.activeStudio.peek(), "browser");
  assert.equal(root2.querySelector("#desk-panel-browser").hasAttribute("hidden"), false);

  // Light and Dark active-tab WCAG AA contrast check (>= 4.5:1)
  for (const mode of ["light", "obsidian-teal"]) {
    const p = DESK_THEME_PALETTES[mode];
    assert.ok(computeContrastRatio(p["--grex-accent-text"], p["--grex-accent"]) >= 4.5);
    assert.ok(computeContrastRatio(p["--grex-text"], p["--grex-surface"]) >= 4.5);
  }

  const domAudit = auditDom(root2);
  assert.equal(domAudit.ok, true, JSON.stringify(domAudit.issues));
  assert.equal(root2.querySelectorAll("*").filter((e) => e.localName === "div").length, 0);
  assert.equal(shim2.innerHTMLWriteCount, 0);
  mounted2.dispose();
});

test("Database Studio ER diagram and Tables dropdown satisfy zero heading skips", async () => {
  const shim = createDomShim("light");
  const root = shim.document.createElement("section");
  shim.document.body.appendChild(root);

  const mockApi = {
    hasSession: () => true,
    getTheme: async () => ({ theme: "light" }),
    workspaceTree: async () => ({ entries: [] }),
    listWorkers: async () => ({ workers: [] }),
    groxySnapshots: async () => ({ snapshots: [] }),
    mcpTools: async () => ({ tools: [] }),
    studioDesignSystem: async () => ({ style_packs: [], blueprints: [] }),
    fleetNodes: async () => ({ nodes: [] }),
    dbTunnels: async () => ({ tunnels: [] }),
    authorOllamaStatus: async () => ({ ok: true, running: false, loopback_url: "http://127.0.0.1:11434" }),
    dbSchema: async () => ({
      ok: true,
      engine: "sqlite",
      tables: [
        {
          schema: "main",
          name: "authors",
          columns: [{ name: "id", type: "INTEGER", primary_key: true, nullable: false }],
          foreign_keys: [],
          indexes: ["idx_authors_pk"],
        },
        {
          schema: "main",
          name: "books",
          columns: [
            { name: "id", type: "INTEGER", primary_key: true, nullable: false },
            { name: "author_id", type: "INTEGER", primary_key: false, nullable: false },
            { name: "price", type: "DECIMAL(10,2)", primary_key: false, nullable: false },
          ],
          foreign_keys: [{ column: "author_id", ref_schema: "main", ref_table: "authors", ref_column: "id" }],
          indexes: ["idx_books_author"],
        },
      ],
      views: [{ name: "priced_books" }],
      triggers: [{ name: "books_audit_trig" }],
    }),
  };

  const mounted = mountGroxyDeskWorkbench(root, {
    document: shim.document,
    window: createWindowMock("#studio=database"),
    apiClient: mockApi,
    autoHydrate: false,
  });
  await mounted.hydrateWorkspace();

  await (await openPaletteCommand(root, "Refresh / Inspect Schema")).click();
  await root.querySelector("#db-subtab-er").click();
  assert.match(root.querySelector("#db-subpanel-er").textContent, /main\.books/);
  await root.querySelector("#db-add-table-tab-btn").click();
  const picker = root.querySelector("#desk-db-table-picker");
  assert.equal(picker.hasAttribute("hidden"), false);
  assert.deepEqual(picker.querySelectorAll(".desk-tree-item").map((item) => item.textContent),
    ["main.authors", "main.books"]);
  assert.match(picker.textContent, /Views.*priced_books/);
  assert.match(picker.textContent, /Triggers.*books_audit_trig/);

  const domAudit = auditDom(root);
  assert.equal(domAudit.ok, true, `Expected zero heading skips or a11y issues, got: ${JSON.stringify(domAudit.issues)}`);
  assert.equal(root.querySelectorAll("*").filter((e) => e.localName === "div").length, 0);
  assert.equal(shim.innerHTMLWriteCount, 0);
  mounted.dispose();
});

test("High-density desktop shell, workbench controls, and database search", async () => {
  const css = fs.readFileSync(path.join(repoRoot, "public", "desk", "desk.css"), "utf8");
  for (const token of [
    "--desk-header-h: 32px",
    "--desk-statusbar-h: 24px",
    "--desk-rail-w: 56px",
    "--desk-sidebar-w: 240px",
    "--desk-inspector-w: 280px",
    "--desk-row-h: 36px",
    "--desk-action-h: 26px",
    "--grex-base: #090d10",
    "--grex-surface: #0e1419",
    "--grex-base: #f8fafc",
    "--grex-surface: #ffffff",
    "height: 100vh;",
    "max-height: 100vh;",
    "overflow: hidden;",
    "font-variant-numeric: tabular-nums;",
  ]) {
    assert.equal(css.includes(token), true, `desk.css missing v1.3.0 rule/token: ${token}`);
  }

  const shim = createDomShim("dark");
  const root = shim.document.createElement("section");
  root.setAttribute("id", "desk-root");
  shim.document.body.appendChild(root);

  const mockApi = {
    hasSession: () => true,
    getTheme: async () => ({ theme: "dark" }),
    setTheme: async (next) => ({ ok: true, theme: next }),
    workspaceTree: async () => ({ entries: [] }),
    listWorkers: async () => ({
      workers: [{ id: "w1", port: "8765", pid: "1234", status: "running", url: "http://127.0.0.1:8765" }],
    }),
    groxySnapshots: async () => ({
      snapshots: [{ snapshot_id: "snap-1", target_path: "src/desk.grab", byte_length: "312", restored: false }],
    }),
    mcpTools: async () => ({ tools: [] }),
    studioDesignSystem: async () => ({ style_packs: [], blueprints: [] }),
    fleetNodes: async () => ({ nodes: [] }),
    dbTunnels: async () => ({
      tunnels: [
        {
          tunnel_id: "tun-pg",
          engine: "postgres",
          local_bind_addr: "127.0.0.1:15432",
          pinned_fingerprint: "SHA256:verifiedPin123",
        },
      ],
    }),
    authorOllamaStatus: async () => ({ ok: true, running: false, loopback_url: "http://127.0.0.1:11434" }),
    dbSchema: async () => ({
      ok: true,
      engine: "sqlite",
      tables: [
        { schema: "main", name: "authors", columns: [{ name: "id", type: "INTEGER", primary_key: true }] },
        { schema: "main", name: "books", columns: [{ name: "id", type: "INTEGER", primary_key: true }] },
      ],
      views: [{ name: "priced_books" }],
      triggers: [{ name: "books_audit_trig" }],
    }),
  };

  const win = createWindowMock("#studio=code");
  const mounted = mountGroxyDeskWorkbench(root, {
    document: shim.document,
    window: win,
    apiClient: mockApi,
    autoHydrate: false,
  });
  await mounted.hydrateWorkspace();

  // Verify 100% of the 21 frozen v1.2.0 IDs + v1.3.0 additive shell IDs exist
  const requiredIds = [
    "desk-root",
    "desk-header",
    "desk-workspace-stage",
    "desk-theme-toggle",
    "desk-main-stage",
    "desk-tab-browser",
    "desk-tab-code",
    "desk-panel-database",
    "desk-panel-browser",
    "desk-panel-code",
    "desk-db-studio-panel",
    "desk-editor-card",
    "desk-active-file-meta",
    "desk-run-grab-check-btn",
    "desk-editor-code",
    "desk-check-diagnostics",
    "desk-preview-surface",
    "desk-snapshots-card",
    "desk-groxy-sidebar",
    "desk-author-panel",
    "desk-connection-badge",
    "desk-host-status-badge",
    "desk-command-search",
    "desk-activity-rail",
    "desk-tab-grex",
    "desk-tab-fleet",
    "desk-rail-settings-btn",
    "desk-action-shortcuts",
    "desk-db-table-picker",
    "desk-db-object-filter",
    "desk-db-center",
    "desk-db-inspector",
    "desk-status-bar",
    "desk-status-db",
  ];
  for (const id of requiredIds) {
    assert.ok(shim.document.querySelector(`#${id}`), `Missing required DOM ID #${id}`);
  }

  // Verify 32px Top Menu Bar & Command Search
  const menubar = root.querySelector(".desk-menubar");
  assert.deepEqual(menubar.children.map((trigger) => trigger.textContent),
    ["File", "Edit", "View", "Browser", "Tools", "Theme", "About", "Help"]);
  const menuTriggers = menubar.querySelectorAll('button[aria-haspopup="menu"]');
  assert.deepEqual(menuTriggers.map((trigger) => trigger.textContent), ["File", "Edit", "View", "Browser", "Tools", "Theme", "Help"]);
  for (const [index, trigger] of menuTriggers.entries()) {
    const popup = root.querySelector(`#${trigger.getAttribute("aria-controls")}`);
    assert.equal(popup.getAttribute("role"), "menu");
    assert.equal(popup.hasAttribute("hidden"), true);
    await trigger.click();
    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    assert.equal(popup.hasAttribute("hidden"), false);
    assert.ok(popup.querySelectorAll('button[role="menuitem"], button[role="menuitemradio"]').length >= 3);
    await trigger.click();
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(popup.hasAttribute("hidden"), true);
    await trigger.click();
    if (index % 2 === 0) {
      await shim.document.dispatchEvent({ type: "keydown", key: "Escape", target: shim.document.activeElement });
      assert.equal(shim.document.activeElement?.id, trigger.id);
    } else {
      await shim.document.dispatchEvent({ type: "pointerdown", target: root });
    }
    assert.equal(popup.hasAttribute("hidden"), true);
  }
  const brand = root.querySelector("#desk-header .desk-about-emblem-header");
  assert.equal(brand?.localName, "svg");
  assert.equal(brand.querySelector("circle").getAttribute("fill"), "var(--grex-accent)");
  assert.equal(brand.querySelectorAll('path[fill="var(--grex-accent)"]').length, 1);
  assert.equal(brand.getAttribute("width"), "43");
  assert.equal(brand.getAttribute("height"), "30");
  const headerChildren = menubar.parentNode.children;
  const [emblem, badge] = headerChildren.slice(headerChildren.indexOf(menubar) - 2, headerChildren.indexOf(menubar));
  assert.equal(emblem, brand);
  assert.equal(root.querySelector("#desk-heading-database"), null);
  assert.equal(badge.className, "desk-version-badge");
  assert.equal(badge.textContent, `v${APP_VERSION}`);
  assert.equal(root.querySelectorAll(".desk-workspace-option").length, 0);
  const settingsButton = root.querySelector("#desk-rail-settings-btn");
  const themeButton = root.querySelector("#desk-menu-theme");
  await root.querySelector("#desk-menu-tools").dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(shim.document.activeElement, themeButton);
  assert.ok(root.querySelector(".desk-title-drag"));
  assert.equal(root.querySelector("#desk-command-search").parentNode.hasAttribute("hidden"), true);
  assert.ok(root.querySelector("#desk-snapshots-card h3 svg"));

  const rail = root.querySelector("#desk-activity-rail");
  assert.ok(rail);
  assert.equal(rail.querySelectorAll("svg").length, 5);
  assert.equal(root.querySelector("#desk-tab-database"), null);
  assert.equal(root.querySelector("#desk-rail-connections-btn"), null);
  assert.deepEqual(rail.querySelectorAll("button").map((button) => button.id),
    ["desk-rail-settings-btn", "desk-rail-uploads-btn", "desk-rail-theme-btn", "desk-rail-user-btn"]);
  for (const [id, size] of [["settings", "34"], ["uploads", "30"], ["theme", "26"], ["user", "26"]]) {
    const icon = rail.querySelector(`#desk-rail-${id}-btn svg`);
    assert.equal(icon.getAttribute("width"), size);
    assert.equal(icon.getAttribute("height"), size);
  }
  const watermark = rail.querySelector('svg[aria-label="DATAGRAB"]');
  assert.equal(watermark.getAttribute("role"), "img");
  assert.equal(watermark.getAttribute("width"), "48");
  assert.equal(watermark.getAttribute("height"), "280");
  assert.equal(watermark.getAttribute("viewBox"), "0 0 48 280");
  assert.equal(watermark.querySelector("g").getAttribute("transform"), "translate(33, 266) rotate(-90)");
  assert.equal(watermark.querySelector("tspan"), null);
  assert.match(watermark.getAttribute("style"), /color: var\(--grex-accent\);.*height: 230px;/);
  assert.equal(watermark.textContent, "DATAGRAB");
  const profile = rail.querySelector("#desk-rail-user-btn");
  assert.deepEqual(rail.children.slice(-2), [watermark, profile]);
  const quickTheme = rail.querySelector("#desk-rail-theme-btn");
  const quickPicker = root.querySelector("#desk-db-theme-picker");
  const dbToolbar = root.querySelector("#desk-db-subtabs");
  assert.equal(quickPicker.parentNode, dbToolbar);
  const priorTheme = mounted.store.themeMode.peek();
  await quickTheme.click();
  assert.equal(quickTheme.getAttribute("aria-expanded"), "true");
  assert.equal(dbToolbar.getAttribute("data-theme-picker-open"), "true");
  assert.deepEqual(quickPicker.querySelectorAll(".desk-rail-theme-choice").map((choice) => choice.getAttribute("aria-label")),
    [DESK_THEMES[priorTheme].label]);
  await quickPicker.querySelector(".desk-theme-empty").click();
  const themeSettings = root.querySelector("#desk-settings-theme");
  for (const heart of themeSettings.querySelectorAll(".desk-theme-favorite")) await heart.click();
  const menuHeart = root.querySelectorAll('[role="menuitemcheckbox"]')
    .find((heart) => heart.getAttribute("aria-label") === "Favorite Gingerbread");
  assert.equal(menuHeart.getAttribute("aria-checked"), "true");
  await quickTheme.click();
  assert.equal(quickPicker.querySelectorAll(".desk-rail-theme-choice").length, 21);
  assert.equal(quickPicker.querySelector(".desk-db-theme-choices").children.length, 21);
  assert.equal(quickPicker.querySelector(".desk-rail-theme-choice").getAttribute("aria-label"), DESK_THEMES[priorTheme].label);
  assert.ok(quickPicker.querySelectorAll(".desk-rail-theme-choice").every((button) => button.getAttribute("aria-label") !== "Sandy Brown"));
  const gingerbread = quickPicker.querySelector('[aria-label="Gingerbread"]');
  await gingerbread.dispatchEvent({ type: "pointerenter", pointerType: "mouse" });
  assert.equal(shim.document.documentElement.getAttribute("data-desk-theme"), "mocha-umber");
  assert.equal(mounted.store.themeMode.peek(), priorTheme);
  await shim.document.dispatchEvent({ type: "pointerdown", target: rail });
  assert.equal(quickPicker.hasAttribute("hidden"), true);
  assert.equal(shim.document.documentElement.getAttribute("data-desk-theme"), priorTheme);
  await quickTheme.click();
  await gingerbread.click();
  assert.equal(mounted.store.themeMode.peek(), "mocha-umber");
  assert.equal(quickPicker.hasAttribute("hidden"), true);
  assert.equal(dbToolbar.hasAttribute("data-theme-picker-open"), false);
  assert.equal(shim.document.activeElement, quickTheme);
  await quickTheme.click();
  assert.equal(quickPicker.querySelector(".desk-rail-theme-choice").getAttribute("aria-label"), "Gingerbread");
  await quickPicker.querySelectorAll(".desk-rail-theme-choice")
    .find((button) => button.getAttribute("aria-label") === DESK_THEMES[priorTheme].label).click();
  assert.equal(profile.getAttribute("aria-label"), "Account & Connection Profile");
  assert.equal(profile.getAttribute("data-tooltip"), "Account & Connection Profile");
  assert.equal(profile.getAttribute("aria-controls"), "desk-db-conn-drawer");
  assert.equal(profile.querySelector("path").getAttribute("clip-rule"), "evenodd");
  profile.focus();
  await profile.click();
  const drawerDialog = root.querySelector("#desk-db-conn-dialog");
  assert.equal(drawerDialog.open, true);
  assert.equal(profile.getAttribute("aria-expanded"), "true");
  await drawerDialog.querySelector("#db-conn-close-btn").click();
  assert.equal(Boolean(drawerDialog.open), false);
  assert.equal(profile.getAttribute("aria-expanded"), "false");
  assert.equal(shim.document.activeElement, profile);
  const connections = root.querySelector("#desk-status-db");
  assert.equal(connections.getAttribute("aria-haspopup"), "dialog");
  assert.equal(connections.getAttribute("aria-controls"), "desk-db-conn-drawer");
  connections.focus();
  await connections.click();
  assert.equal(drawerDialog.open, true);
  await drawerDialog.querySelector("#db-conn-close-btn").click();
  assert.equal(shim.document.activeElement, connections);
  const collapse = root.querySelector(".desk-db-subtabs #desk-rail-collapse-btn");
  assert.equal(collapse.id, "desk-rail-collapse-btn");
  assert.equal(collapse.getAttribute("aria-label"), "Toggle Columns Sidebar");
  assert.equal(collapse.getAttribute("aria-controls"), "desk-db-columns-pane");
  assert.equal(collapse.querySelectorAll("svg").length, 0);
  assert.equal(collapse.getAttribute("aria-expanded"), "true");
  await collapse.click();
  assert.equal(collapse.getAttribute("aria-expanded"), "false");
  await collapse.click();
  assert.equal(collapse.getAttribute("aria-pressed"), "true");
  await root.querySelector("#desk-theme-toggle").click();
  assert.equal(mounted.store.themeMode.peek(), "light-plus");
  const settings = root.querySelector("#desk-settings-panel");
  const themeMenu = root.querySelector("#desk-menu-theme-popup");
  const themes = themeMenu.querySelectorAll('[role="menuitemradio"]');
  const labels = [
    "VS Code Light+", "DataGrab Teal Light", "Clean Light", "Solarized Light", "Latte Espresso (Brown Light)",
    "DataGrab Obsidian Teal", "Pure Black OLED", "VS Code Dark+", "Arctic Ice", "Halloween Midnight",
    "Dracula / Royal Purple", "Gingerbread",
    "Tokyo Night", "Catppuccin Mocha", "Nord", "One Dark Pro",
    "Aqua", "Crimson", "Burlywood", "Coral", "Carmine Crimson", "Dark Orange", "Gold", "Goldenrod",
    "Spring Green", "Grey", "Hot Pink", "Sandy Brown",
  ];
  assert.deepEqual(themes.map((item) => item.firstChild.textContent), labels);
  assert.equal(settings.hasAttribute("hidden"), true);
  assert.equal(themeMenu.hasAttribute("hidden"), true);
  const databasePanel = root.querySelector("#desk-panel-database");
  assert.equal(themes[0].getAttribute("aria-checked"), "true");
  assert.match(themes[0].textContent, /✓/);
  for (const id of Object.keys(DESK_THEMES)) {
    await themeButton.click();
    assert.equal(settings.hasAttribute("hidden"), true);
    assert.equal(themeMenu.hasAttribute("hidden"), false);
    const choice = themes.find((item) => item.firstChild.textContent === DESK_THEMES[id].label);
    await choice.click();
    assert.equal(mounted.store.themeMode.peek(), id);
    assert.equal(shim.document.documentElement.getAttribute("data-desk-theme"), id);
    assert.equal(shim.document.documentElement.getAttribute("data-grex-theme"), DESK_THEMES[id].mode);
    assert.equal(databasePanel.hasAttribute("hidden"), false);
    assert.equal(themeMenu.hasAttribute("hidden"), true);
    const checked = themes.filter((item) => item.getAttribute("aria-checked") === "true");
    assert.deepEqual(checked, [choice]);
    assert.match(choice.textContent, /✓/);
  }
  const railTheme = root.querySelector("#desk-theme-toggle");
  await railTheme.click();
  assert.equal(mounted.store.themeMode.peek(), "hotpink");
  await railTheme.click();
  assert.equal(mounted.store.themeMode.peek(), "sandybrown");
  await settingsButton.click();
  await settings.querySelectorAll("nav button").find((item) => item.textContent === "Themes").click();
  const themePicker = settings.querySelector("#desk-settings-theme");
  assert.equal(themePicker.parentNode.hasAttribute("hidden"), false);
  const cards = themePicker.querySelectorAll(".desk-theme-card");
  assert.deepEqual(cards.map((card) => card.querySelector(".desk-theme-label").textContent), labels);
  assert.equal(themePicker.querySelectorAll(".desk-theme-preview-rail").length, 28);
  assert.equal(themePicker.querySelectorAll(".desk-theme-preview-line").length, 56);
  const radios = themePicker.querySelectorAll('input[name="desk-color-theme"]');
  assert.deepEqual(radios.filter((radio) => radio.checked).map((radio) => radio.value), ["sandybrown"]);
  const mocha = radios.find((radio) => radio.value === "catppuccin-mocha");
  mocha.checked = true;
  await mocha.dispatchEvent({ type: "change" });
  assert.deepEqual(radios.filter((radio) => radio.checked), [mocha]);
  assert.equal(shim.document.documentElement.getAttribute("data-desk-theme"), "catppuccin-mocha");
  assert.equal(themes.find((item) => item.firstChild.textContent === "Catppuccin Mocha").getAttribute("aria-checked"), "true");
  await settings.querySelector("#desk-settings-close").click();
  for (const exitSettings of [
    () => settingsButton.click(),
    () => root.querySelector("#desk-settings-close").click(),
    () => shim.document.dispatchEvent({ type: "keydown", key: "Escape", target: settings }),
  ]) {
    await settingsButton.click();
    assert.equal(settingsButton.getAttribute("aria-expanded"), "true");
    assert.equal(settings.hasAttribute("hidden"), false);
    assert.equal(databasePanel.hasAttribute("hidden"), true);
    assert.deepEqual(settings.querySelectorAll("nav button").map((button) => button.textContent),
      ["On startup", "Themes", "Connection", "Exports & Imports", "Uploads", "Data Grid", "SQL Editor", "Keyboard & Safety"]);
    assert.equal(settings.querySelectorAll('nav button svg[width="15"][height="15"]').length, 8);
    await exitSettings();
    assert.equal(settings.hasAttribute("hidden"), true);
    assert.equal(databasePanel.hasAttribute("hidden"), false);
    assert.equal(root.querySelector("#db-subpanel-data").hasAttribute("hidden"), false);
    assert.equal(shim.document.activeElement, databasePanel);
  }

  // Verify the database status controls and the removed footer groups.
  assert.equal(root.querySelector('#desk-status-db [aria-live="polite"]').textContent, "Disconnected");
  assert.equal(root.querySelector("#desk-status-ssh"), null);
  assert.equal(root.querySelector("#desk-status-safety"), null);
  assert.equal(root.querySelector("#desk-status-grisp"), null);
  assert.equal(root.querySelector("#desk-status-adr025c"), null);
  assert.equal(root.querySelectorAll(".desk-statusbar-group").length, 0);

  const picker = root.querySelector("#desk-db-table-picker");
  const pickerButton = root.querySelector("#db-add-table-tab-btn");
  assert.equal(picker.hasAttribute("hidden"), true);
  await root.querySelector("#desk-menu-tools").click();
  await root.querySelector("#desk-action-search").click();
  assert.equal(mounted.store.activeStudio.peek(), "database");
  assert.equal(pickerButton.getAttribute("aria-expanded"), "true");
  assert.equal(shim.document.activeElement.id, "desk-db-object-filter");

  // Verify the New Table dropdown filters the catalog and restores focus on Escape.
  await (await openPaletteCommand(root, "Refresh / Inspect Schema")).click();
  if (picker.hasAttribute("hidden")) await pickerButton.click();
  const filterInput = root.querySelector("#desk-db-object-filter");
  filterInput.value = "authors";
  await filterInput.dispatchEvent({ type: "input", target: filterInput });
  assert.deepEqual(picker.querySelectorAll(".desk-tree-item").map((item) => item.textContent), ["main.authors"]);
  await picker.dispatchEvent({ type: "keydown", key: "Escape", stopPropagation() {} });
  assert.equal(picker.hasAttribute("hidden"), true);
  assert.equal(shim.document.activeElement, pickerButton);
  await pickerButton.click();
  await shim.document.dispatchEvent({ type: "pointerdown", target: root.querySelector("#db-subtab-sql") });
  assert.equal(picker.hasAttribute("hidden"), true);

  const domAudit = auditDom(root);
  assert.equal(domAudit.ok, true, JSON.stringify(domAudit.issues));
  assert.equal(root.querySelectorAll("*").filter((e) => e.localName === "div").length, 0);
  assert.equal(shim.innerHTMLWriteCount, 0);
  mounted.dispose();
});
