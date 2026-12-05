// Set the saved palette before loading the workbench stylesheet.
try {
  const root = document.documentElement;
  let saved;
  try { saved = window.localStorage.getItem("groxy_desk_theme"); } catch { /* storage can be unavailable */ }
  const defaultTheme = globalThis.DEFAULT_INSTALL_THEME;
  const themesByMode = {
    light: ["light-plus", "teal-light", "light", "solarized-light", "latte-espresso",
      "crimson", "burlywood", "coral", "goldenrod", "grey", "sandybrown"],
    dark: ["obsidian-teal", "oled-black", "dark-plus", "github-dark", "halloween-midnight", "royal-purple", "mocha-umber",
      "tokyo-night", "catppuccin-mocha", "nord", "one-dark-pro",
      "aqua", "carmine-crimson", "darkorange", "gold", "springgreen", "hotpink"],
  };
  const darkTheme = themesByMode.dark.includes(defaultTheme) ? defaultTheme : "dark-plus";
  const modeFor = (theme) => Object.keys(themesByMode).find((mode) => themesByMode[mode].includes(theme));
  const serverTheme = root.getAttribute("data-desk-theme");
  const fallbackMode = root.getAttribute("data-grex-theme");
  const theme = [serverTheme, saved, fallbackMode === "light" ? "light-plus" : null, defaultTheme]
    .map((id) => id === "dark" ? darkTheme : id).find(modeFor);
  if (theme) {
    root.setAttribute("data-desk-theme", theme);
    root.setAttribute("data-grex-theme", modeFor(theme));
  }
} catch {
  // The server-rendered light or dark preference is the fallback.
}
