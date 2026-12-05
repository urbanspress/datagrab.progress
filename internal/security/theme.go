package security

import (
	"encoding/hex"
	"io/fs"
	"strings"

	groxydesk "groxy-desk"
)

var DefaultThemePalette, DefaultThemeMode, defaultThemeAccent, defaultThemeBackground = loadDefaultTheme()

// DefaultThemeColors returns the same colors used before the workbench loads.
func DefaultThemeColors() (accent, background string) {
	return defaultThemeAccent, defaultThemeBackground
}

func loadDefaultTheme() (palette, mode, accent, background string) {
	public, err := groxydesk.PublicFS()
	if err != nil {
		panic(err)
	}
	token, err := fs.ReadFile(public, "desk/install-theme.js")
	if err != nil {
		panic(err)
	}
	assignment, ok := strings.CutPrefix(strings.TrimSpace(string(token)), `globalThis.DEFAULT_INSTALL_THEME = "`)
	palette, closed := strings.CutSuffix(assignment, `";`)
	if !ok || !closed || palette == "" || strings.ContainsFunc(palette, func(r rune) bool {
		return r != '-' && (r < 'a' || r > 'z')
	}) {
		panic("invalid DEFAULT_INSTALL_THEME token")
	}
	css, err := fs.ReadFile(public, "desk/desk.css")
	if err != nil {
		panic(err)
	}
	_, rule, _ := strings.Cut(string(css), `[data-desk-theme="`+palette+`"]`)
	declarations, _, _ := strings.Cut(rule, "}")
	for _, declaration := range strings.Split(strings.TrimPrefix(strings.TrimSpace(declarations), "{"), ";") {
		name, value, _ := strings.Cut(strings.TrimSpace(declaration), ":")
		switch name {
		case "color-scheme":
			mode = strings.TrimSpace(value)
		case "--grex-accent":
			accent = strings.TrimSpace(value)
		case "--grex-base":
			background = strings.TrimSpace(value)
		}
	}
	if (mode != "light" && mode != "dark") || !ValidThemeAccent(accent) || !ValidThemeAccent(background) {
		panic("invalid default DataGrab palette " + palette)
	}
	return palette, mode, accent, background
}

// ValidThemeAccent reports whether the workbench supplied a six-digit RGB color.
func ValidThemeAccent(value string) bool {
	if len(value) != 7 || value[0] != '#' {
		return false
	}
	var rgb [3]byte
	_, err := hex.Decode(rgb[:], []byte(value[1:]))
	return err == nil
}
