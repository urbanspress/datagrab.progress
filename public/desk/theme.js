import { applyTokens, computeContrastRatio, createTheme } from "../grex/grex.js";
import { deskIcon, deskThemeSwatchIcon } from "./desk-icons.js";

const ACTIVE_THEME = "groxy_desk_theme";
const PREFERRED_THEME = "groxy_desk_preferred_";
import "./install-theme.js";

export const DEFAULT_DESK_THEME = globalThis.DEFAULT_INSTALL_THEME;

function palette(colors, dark = false) {
  return Object.fromEntries([
    ["accent-foreground", colors.accent],
    ["accent-solid", colors.accent],
    ["sql-keyword", dark ? "#aab0ff" : "#3f43a1"],
    ["sql-number", dark ? "#83bcff" : "#124f9a"],
    ...Object.entries(colors),
    ["bg", colors.base],
    ["surface-alt", colors["surface-hover"]],
    ["muted", colors["text-muted"]],
    ["code-bg", colors.base],
  ].map(([token, value]) => [`--grex-${token}`, value]));
}

export const DESK_THEMES = {
  "light-plus": { label: "VS Code Light+", mode: "light", tokens: palette({
    base: "#ffffff", surface: "#f3f3f3", "surface-hover": "#e8e8e8", "surface-active": "#dceafa",
    border: "#cccccc", "control-border": "#666666", text: "#1e1e1e", "text-muted": "#424850",
    accent: "#0058a8", "accent-hover": "#00437e", "accent-text": "#ffffff", "focus-ring": "#0058a8",
    success: "#166333", warning: "#843d0c", danger: "#a4262c",
  }) },
  "teal-light": { label: "DataGrab Teal Light", mode: "light", tokens: palette({
    base: "#f7fcfb", surface: "#ffffff", "surface-hover": "#eaf6f4", "surface-active": "#d9efeb",
    border: "#bdd8d3", "control-border": "#50716a", text: "#122621", "text-muted": "#3f5b55",
    accent: "#00d4b3", "accent-foreground": "#006655", "accent-solid": "#008f79",
    "accent-hover": "#00a78e", "accent-text": "#051713", "focus-ring": "#006655",
    success: "#066047", warning: "#803d0a", danger: "#a32332",
  }) },
  "light": { label: "Clean Light", mode: "light", tokens: palette({
    base: "#f8fafc", surface: "#ffffff", "surface-hover": "#f1f5f9", "surface-active": "#e2e8f0",
    border: "#cbd5e1", "control-border": "#64748b", text: "#0f172a", "text-muted": "#475569",
    accent: "#087356", "accent-hover": "#075b45", "accent-text": "#ffffff", "focus-ring": "#184dbb",
    success: "#066047", warning: "#863c08", danger: "#a32332",
  }) },
  "solarized-light": { label: "Solarized Light", mode: "light", tokens: palette({
    base: "#fdf6e3", surface: "#eee8d5", "surface-hover": "#e9e2cd", "surface-active": "#e1d9bf",
    border: "#cac2a9", "control-border": "#686b55", text: "#143740", "text-muted": "#435a61",
    accent: "#268bd2", "accent-foreground": "#07567d",
    "accent-hover": "#389cdd", "accent-text": "#041622", "focus-ring": "#07567d",
    success: "#28612b", warning: "#803d0a", danger: "#9d293c",
  }) },
  "latte-espresso": { label: "Latte Espresso (Brown Light)", mode: "light", tokens: palette({
    base: "#faf6f1", surface: "#fffcf8", "surface-hover": "#f3e9de", "surface-active": "#ebdccd",
    border: "#d8c3b1", "control-border": "#84695a", text: "#33241d", "text-muted": "#664d40",
    accent: "#7c4a2d", "accent-hover": "#663a24", "accent-text": "#fff9f2", "focus-ring": "#7c4a2d",
    success: "#316042", warning: "#804313", danger: "#9b3231",
  }) },
  "obsidian-teal": { label: "DataGrab Obsidian Teal", mode: "dark", tokens: palette({
    base: "#090d10", surface: "#0e1419", "surface-hover": "#172229", "surface-active": "#22313a",
    border: "#33434d", "control-border": "#8196a2", text: "#e7f2f4", "text-muted": "#aabfc5",
    accent: "#00d4b3", "accent-hover": "#36e5cb", "accent-text": "#090d10", "focus-ring": "#00d4b3",
    success: "#63e2ac", warning: "#ffd277", danger: "#ffa3a3",
  }, true) },
  "oled-black": { label: "Pure Black OLED", mode: "dark", tokens: palette({
    base: "#000000", surface: "#0a0a0a", "surface-hover": "#161616", "surface-active": "#242424",
    border: "#393939", "control-border": "#8f8f8f", text: "#f7f7f7", "text-muted": "#b9b9b9",
    accent: "#00d4b3", "accent-hover": "#36e5cb", "accent-text": "#000000", "focus-ring": "#00d4b3",
    success: "#77dfaa", warning: "#ffd277", danger: "#ffa3a3",
  }, true) },
  "dark-plus": { label: "VS Code Dark+", mode: "dark", tokens: palette({
    base: "#1e1e1e", surface: "#252526", "surface-hover": "#2d2d30", "surface-active": "#37373c",
    border: "#47474c", "control-border": "#909095", text: "#f0f0f0", "text-muted": "#c4c4c8",
    accent: "#3794ff", "accent-foreground": "#79b9ff", "accent-solid": "#007acc",
    "accent-hover": "#5aa9ff", "accent-text": "#010204", "focus-ring": "#a3cfff",
    success: "#8ad49b", warning: "#ffcf7d", danger: "#ffaaaa",
  }, true) },
  "github-dark": { label: "Arctic Ice", mode: "dark", tokens: palette({
    base: "#0d1117", surface: "#161b22", "surface-hover": "#21262d", "surface-active": "#30363d",
    border: "#3c444e", "control-border": "#8291a1", text: "#e6edf3", "text-muted": "#b0bbc8",
    accent: "#58a6ff", "accent-hover": "#84bdff", "accent-text": "#0d1117", "focus-ring": "#84bdff",
    success: "#76d891", warning: "#f2cc78", danger: "#ff9d97",
  }, true) },
  "halloween-midnight": { label: "Halloween Midnight", mode: "dark", tokens: palette({
    base: "#120e16", surface: "#1d1524", "surface-hover": "#2a1d32", "surface-active": "#382743",
    border: "#503b59", "control-border": "#a18aa9", text: "#fcf1f8", "text-muted": "#cdb6cf",
    accent: "#ff7518", "accent-hover": "#ff964e", "accent-text": "#1b100c", "focus-ring": "#a855f7",
    success: "#9cdb87", warning: "#ffd077", danger: "#ff9ca9", "sql-keyword": "#d2a0ff",
  }, true) },
  "royal-purple": { label: "Dracula / Royal Purple", mode: "dark", tokens: palette({
    base: "#191622", surface: "#282a36", "surface-hover": "#333545", "surface-active": "#3c3d50",
    border: "#53556c", "control-border": "#9496b0", text: "#f8f8f2", "text-muted": "#c3bfd8",
    accent: "#bd93f9", "accent-foreground": "#c8a4ff", "accent-hover": "#d1afff",
    "accent-text": "#191622", "focus-ring": "#bd93f9",
    success: "#50fa7b", warning: "#f1fa8c", danger: "#ff9ba4", "sql-keyword": "#ff79c6", "sql-number": "#c8a4ff",
  }, true) },
  "mocha-umber": { label: "Gingerbread", mode: "dark", tokens: palette({
    base: "#17120f", surface: "#211a16", "surface-hover": "#2d231d", "surface-active": "#3a2c24",
    border: "#534136", "control-border": "#a28a7a", text: "#fff3e8", "text-muted": "#d5baaa",
    accent: "#d98a4e", "accent-hover": "#f3a96f", "accent-text": "#17120f", "focus-ring": "#e8a573",
    success: "#a9d491", warning: "#f3cc87", danger: "#f8a198", "sql-keyword": "#e3b7ff", "sql-number": "#f0b685",
  }, true) },
  "tokyo-night": { label: "Tokyo Night", mode: "dark", tokens: palette({
    base: "#1a1b26", surface: "#202330", "surface-hover": "#24283b", "surface-active": "#292e42",
    border: "#414868", "control-border": "#7982a9", text: "#c0caf5", "text-muted": "#9aa5ce",
    accent: "#7aa2f7", "accent-hover": "#7dcfff", "accent-text": "#1a1b26", "focus-ring": "#7aa2f7",
    success: "#9ece6a", warning: "#e0af68", danger: "#f7768e", "sql-keyword": "#bb9af7", "sql-number": "#ff9e64",
  }, true) },
  "catppuccin-mocha": { label: "Catppuccin Mocha", mode: "dark", tokens: palette({
    base: "#1e1e2e", surface: "#181825", "surface-hover": "#313244", "surface-active": "#383a4c",
    border: "#45475a", "control-border": "#9399b2", text: "#cdd6f4", "text-muted": "#bac2de",
    accent: "#cba6f7", "accent-hover": "#89b4fa", "accent-text": "#1e1e2e", "focus-ring": "#89b4fa",
    success: "#a6e3a1", warning: "#f9e2af", danger: "#f38ba8", "sql-keyword": "#cba6f7", "sql-number": "#fab387",
  }, true) },
  nord: { label: "Nord", mode: "dark", tokens: palette({
    base: "#2e3440", surface: "#303744", "surface-hover": "#353c4a", "surface-active": "#3b4252",
    border: "#4c566a", "control-border": "#8f9fba", text: "#eceff4", "text-muted": "#d8dee9",
    accent: "#88c0d0", "accent-hover": "#8fbcbb", "accent-text": "#2e3440", "focus-ring": "#88c0d0",
    success: "#a3be8c", warning: "#ebcb8b", danger: "#f2a3a9", "sql-keyword": "#88c0d0", "sql-number": "#ebcb8b",
  }, true) },
  "one-dark-pro": { label: "One Dark Pro", mode: "dark", tokens: palette({
    base: "#282c34", surface: "#21252b", "surface-hover": "#2c313a", "surface-active": "#333842",
    border: "#3e4451", "control-border": "#828997", text: "#d7dae0", "text-muted": "#abb2bf",
    accent: "#61afef", "accent-hover": "#80c4ff", "accent-text": "#21252b", "focus-ring": "#61afef",
    success: "#98c379", warning: "#e5c07b", danger: "#f18b93", "sql-keyword": "#ca7de0", "sql-number": "#d19a66",
  }, true) },
  aqua: { label: "Aqua", mode: "dark", tokens: palette({
    base: "#07191d", surface: "#0c2328", "surface-hover": "#133037", "surface-active": "#1a3c45",
    border: "#31535b", "control-border": "#78a3ac", text: "#e6fbff", "text-muted": "#a9cdd4",
    accent: "#00ffff", "accent-hover": "#80ffff", "accent-text": "#07191d", "focus-ring": "#00ffff",
    success: "#87e8b1", warning: "#ffda8d", danger: "#ffaeb7", "sql-keyword": "#91e9ff",
  }, true) },
  crimson: { label: "Crimson", mode: "light", tokens: palette({
    base: "#fff8f9", surface: "#ffffff", "surface-hover": "#fbe9ed", "surface-active": "#f3dce2",
    border: "#debdc5", "control-border": "#88636d", text: "#32151c", "text-muted": "#654650",
    accent: "#dc143c", "accent-foreground": "#98102d", "accent-hover": "#b31033", "accent-text": "#ffffff",
    "focus-ring": "#a31232", success: "#215e41", warning: "#7b3b11", danger: "#8c1726",
  }) },
  burlywood: { label: "Burlywood", mode: "light", tokens: palette({
    base: "#fcf6eb", surface: "#fffaf2", "surface-hover": "#f5ead6", "surface-active": "#ebd9b9",
    border: "#d0b993", "control-border": "#7d6441", text: "#302414", "text-muted": "#5e4a31",
    accent: "#deb887", "accent-foreground": "#67441c", "accent-hover": "#e9c99e", "accent-text": "#302414",
    "focus-ring": "#845521", success: "#2f5b38", warning: "#733a0d", danger: "#882937",
  }) },
  coral: { label: "Coral", mode: "light", tokens: palette({
    base: "#fff7f3", surface: "#fffdfb", "surface-hover": "#fbeae3", "surface-active": "#f6dbd1",
    border: "#e4bbb0", "control-border": "#956454", text: "#371e17", "text-muted": "#65463b",
    accent: "#ff7f50", "accent-foreground": "#853921", "accent-hover": "#ff9f80", "accent-text": "#351a12",
    "focus-ring": "#9c4228", success: "#245d3a", warning: "#793b0e", danger: "#8e2338",
  }) },
  "carmine-crimson": { label: "Carmine Crimson", mode: "dark", tokens: palette({
    base: "#1e0d17", surface: "#2b1320", "surface-hover": "#381b2c", "surface-active": "#482338",
    border: "#654252", "control-border": "#ae8b9c", text: "#fff0f6", "text-muted": "#e0b7cb",
    accent: "#ff5c87", "accent-foreground": "#ff8ca9", "accent-hover": "#ff89a7", "accent-text": "#1e0d17",
    "focus-ring": "#ffa7be", success: "#a0df9f", warning: "#ffce91", danger: "#ff9aaf", "sql-keyword": "#e6b3ff",
  }, true) },
  darkorange: { label: "Dark Orange", mode: "dark", tokens: palette({
    base: "#19130e", surface: "#241a12", "surface-hover": "#302118", "surface-active": "#402b1c",
    border: "#614432", "control-border": "#ae9078", text: "#fff2e6", "text-muted": "#ddc2ad",
    accent: "#ff8c00", "accent-foreground": "#ffae55", "accent-hover": "#ffaa47", "accent-text": "#19130e",
    "focus-ring": "#ffbf7c", success: "#9cdb9b", warning: "#ffd37e", danger: "#ffab9d", "sql-number": "#f7ac74",
  }, true) },
  gold: { label: "Gold", mode: "dark", tokens: palette({
    base: "#18160b", surface: "#222012", "surface-hover": "#2d2917", "surface-active": "#3b341a",
    border: "#574f2c", "control-border": "#a79c67", text: "#fff8db", "text-muted": "#ded3a9",
    accent: "#ffd700", "accent-hover": "#ffe571", "accent-text": "#18160b", "focus-ring": "#ffdf43",
    success: "#a1e49a", warning: "#ffcf94", danger: "#ffaea2", "sql-keyword": "#ebe590",
  }, true) },
  goldenrod: { label: "Goldenrod", mode: "light", tokens: palette({
    base: "#fcf8eb", surface: "#fffdf6", "surface-hover": "#f7eed4", "surface-active": "#eee0b0",
    border: "#d4c18e", "control-border": "#826b36", text: "#30260e", "text-muted": "#60502a",
    accent: "#daa520", "accent-foreground": "#6b4e0e", "accent-hover": "#efbf44", "accent-text": "#30260e",
    "focus-ring": "#775716", success: "#2d5a36", warning: "#763e0d", danger: "#8b2634",
  }) },
  springgreen: { label: "Spring Green", mode: "dark", tokens: palette({
    base: "#0c1a12", surface: "#13241a", "surface-hover": "#1b3023", "surface-active": "#253c2e",
    border: "#3a5746", "control-border": "#81a58c", text: "#effcf1", "text-muted": "#b0d1b9",
    accent: "#00ff7f", "accent-hover": "#76ffa8", "accent-text": "#0c1a12", "focus-ring": "#65ffa0",
    success: "#90e5a1", warning: "#ffda8c", danger: "#ffa6ad", "sql-keyword": "#b9de8f",
  }, true) },
  grey: { label: "Grey", mode: "light", tokens: palette({
    base: "#f6f6f6", surface: "#fcfcfc", "surface-hover": "#ededed", "surface-active": "#e1e1e1",
    border: "#c6c6c6", "control-border": "#737373", text: "#212121", "text-muted": "#4d4d4d",
    accent: "#808080", "accent-foreground": "#4c4c4c", "accent-hover": "#969696", "accent-text": "#101010",
    "focus-ring": "#4c4c4c", success: "#205b39", warning: "#793d15", danger: "#912534",
  }) },
  hotpink: { label: "Hot Pink", mode: "dark", tokens: palette({
    base: "#1b1221", surface: "#26182e", "surface-hover": "#34203d", "surface-active": "#43294f",
    border: "#60426e", "control-border": "#a995b6", text: "#fcf1ff", "text-muted": "#dbc4e4",
    accent: "#ff69b4", "accent-foreground": "#ff91c8", "accent-hover": "#ff94cb", "accent-text": "#1b1221",
    "focus-ring": "#ffa2d1", success: "#a5ecb8", warning: "#ffda9a", danger: "#ffadb2", "sql-keyword": "#e3aaff",
  }, true) },
  sandybrown: { label: "Sandy Brown", mode: "light", tokens: palette({
    base: "#fdf6ef", surface: "#fffcf8", "surface-hover": "#faeadb", "surface-active": "#f2dcc6",
    border: "#dcb99a", "control-border": "#89684e", text: "#332318", "text-muted": "#624831",
    accent: "#f4a460", "accent-foreground": "#79451d", "accent-hover": "#ffc28a", "accent-text": "#332318",
    "focus-ring": "#875124", success: "#2e5b39", warning: "#78400d", danger: "#912739",
  }) },
};

export const DESK_THEME_PALETTES = Object.fromEntries(
  Object.entries(DESK_THEMES).map(([id, { tokens }]) => [id, tokens])
);

export function deskThemeSwatch(doc, id, size = "16") {
  return deskThemeSwatchIcon(doc, DESK_THEME_PALETTES[id], size);
}

export function deskThemeFavorite(doc, label, checked, toggle, inMenu = false) {
  return {
    tag: "button",
    attrs: { type: "button", class: "desk-theme-favorite", "aria-label": `Favorite ${label}`,
      ...(inMenu ? { role: "menuitemcheckbox", tabindex: "-1", "aria-checked": () => String(checked()) }
        : { "aria-pressed": () => String(checked()) }) },
    on: { click: toggle },
    children: [deskIcon(doc, "themeFavorite")],
  };
}

export const deskTheme = createTheme({
  tokens: DESK_THEME_PALETTES[DEFAULT_DESK_THEME],
  modes: { light: DESK_THEME_PALETTES[defaultThemeForMode("light")], dark: DESK_THEME_PALETTES[defaultThemeForMode("dark")] },
});

export function normalizeThemeMode(raw) {
  const id = resolveDeskPalette(String(raw || "").trim().toLowerCase());
  return id ? DESK_THEMES[id].mode : "light";
}

function storedTheme(key, win) {
  try {
    return resolveDeskPalette(win?.localStorage?.getItem(key));
  } catch {
    return null;
  }
}

export function preferredDeskTheme(mode, win) {
  const id = storedTheme(PREFERRED_THEME + mode, win);
  return id && DESK_THEMES[id].mode === mode ? id : defaultThemeForMode(mode);
}

function defaultThemeForMode(mode) {
  if (!mode || DESK_THEMES[DEFAULT_DESK_THEME].mode === mode) return DEFAULT_DESK_THEME;
  return mode === "light" ? "light-plus" : "dark-plus";
}

export function resolveInitialTheme(doc = globalThis.document, win = globalThis.window, fallback = doc?.documentElement?.getAttribute("data-grex-theme")) {
  return storedTheme(ACTIVE_THEME, win) || defaultThemeForMode(fallback);
}

export function resolveDeskPalette(id) {
  if (id === "dark") return defaultThemeForMode("dark");
  return Object.hasOwn(DESK_THEMES, id) ? id : null;
}

export function resetDeskTheme(win) {
  try {
    for (const key of [ACTIVE_THEME, PREFERRED_THEME + "light", PREFERRED_THEME + "dark"]) {
      win?.localStorage?.removeItem(key);
    }
  } catch {
    // The current session can still restore the default theme.
  }
}

export function previewDeskTheme(id, doc = globalThis.document) {
  id = resolveDeskPalette(id) || DEFAULT_DESK_THEME;
  const { mode, tokens } = DESK_THEMES[id];
  const root = doc?.documentElement;
  if (root) {
    root.setAttribute("data-desk-theme", id);
    root.setAttribute("data-grex-theme", mode);
    applyTokens(root, tokens);
  }
  return id;
}

export async function applyDeskTheme(id, doc = globalThis.document, apiClient = null, win = globalThis.window, persist = Boolean(apiClient)) {
  id = previewDeskTheme(id, doc);
  const { mode } = DESK_THEMES[id];
  if (persist) {
    try {
      win?.localStorage?.setItem(ACTIVE_THEME, id);
      win?.localStorage?.setItem(PREFERRED_THEME + mode, id);
    } catch {
      // The current window can still apply themes when storage is unavailable.
    }
  }
  if (apiClient?.hasSession() && typeof apiClient.setTheme === "function") {
    try {
      await apiClient.setTheme(mode);
    } catch {
      // Retain the local preference if the daemon is unavailable.
    }
  }
  return id;
}

export function verifyPaletteContrast() {
  const results = [];
  for (const [mode, tokens] of Object.entries(DESK_THEME_PALETTES)) {
    const record = (foreground, background, minRatio) => {
      const fg = tokens[`--grex-${foreground}`];
      const bg = tokens[`--grex-${background}`];
      const ratio = computeContrastRatio(fg, bg);
      results.push({ mode, pair: `${foreground} on ${background}`, fg, bg, ratio, minRatio, passAA: ratio >= minRatio });
    };

    for (const surface of ["base", "surface", "surface-hover", "surface-active", "code-bg"]) {
      for (const text of ["text", "text-muted", "accent-foreground", "success", "warning", "danger"]) record(text, surface, 4.5);
      for (const control of ["control-border", "focus-ring", "accent-foreground"]) record(control, surface, 3);
    }
    for (const text of ["sql-keyword", "sql-number"]) {
      record(text, "code-bg", 4.5);
      record(text, "surface-alt", 4.5);
    }
    record("sql-number", "surface", 4.5);
    record("sql-number", "surface-active", 4.5);
    record("accent-text", "accent", 4.5);
    record("accent-text", "accent-solid", 4.5);
    record("accent-text", "accent-hover", 4.5);
  }
  return { ok: results.every((result) => result.passAA), results };
}
