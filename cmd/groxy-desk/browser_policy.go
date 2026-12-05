package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/url"
	"strings"
	"unicode"

	"groxy-desk/internal/security"
)

type paneCommand struct {
	Type        string             `json:"type"`
	URL         string             `json:"url,omitempty"`
	Width       int                `json:"width,omitempty"`
	Accent      string             `json:"accent,omitempty"`
	Background  string             `json:"background,omitempty"`
	Spreadsheet *spreadsheetWindow `json:"spreadsheet,omitempty"`
}

// A detached window uses the existing host session. Its address contains table
// identity only. The active tunnel and schema are passed through WebView2.
type spreadsheetWindow struct {
	Connection string `json:"conn"`
	Database   string `json:"db"`
	Table      string `json:"table"`
	Schema     string `json:"schema,omitempty"`
	Tunnel     string `json:"tunnel,omitempty"`
}

func (s spreadsheetWindow) valid() bool {
	for _, field := range []string{s.Connection, s.Database, s.Table, s.Schema, s.Tunnel} {
		if strings.ContainsFunc(field, unicode.IsControl) {
			return false
		}
	}
	return s.Connection != "" && s.Database != "" && s.Table != ""
}

func (s spreadsheetWindow) address(base string) string {
	query := url.Values{
		"conn": {s.Connection}, "db": {s.Database}, "table": {s.Table},
	}
	return base + "/?detached=1&" + query.Encode()
}

func trustedWorkbenchSource(raw, base string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Path != "/" || u.RawQuery != "" || u.User != nil {
		return false
	}
	origin, err := security.ExactOrigin(u)
	if err != nil || origin != base {
		return false
	}
	switch u.Fragment {
	case "", "studio=database", "studio=browser", "studio=code", "desk-workspace-stage":
		return true
	default:
		return false
	}
}

func trustedWorkbenchResource(raw, base string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	origin, err := security.ExactOrigin(u)
	return err == nil && origin == base
}

func decodePaneCommand(raw string) (paneCommand, bool) {
	if len(raw) > 4096 {
		return paneCommand{}, false
	}
	dec := json.NewDecoder(bytes.NewBufferString(raw))
	dec.DisallowUnknownFields()
	var cmd paneCommand
	if dec.Decode(&cmd) != nil || dec.Decode(new(any)) != io.EOF {
		return paneCommand{}, false
	}
	if cmd.Type == "win_theme_accent" {
		var fields map[string]json.RawMessage
		if !security.ValidThemeAccent(cmd.Accent) || json.Unmarshal([]byte(raw), &fields) != nil {
			return paneCommand{}, false
		}
		if fields["background"] != nil {
			return cmd, len(fields) == 3 && security.ValidThemeAccent(cmd.Background)
		}
		return cmd, len(fields) == 2
	}
	if cmd.Accent != "" || cmd.Background != "" {
		return paneCommand{}, false
	}
	if cmd.Type == "win_undock_table" {
		var fields map[string]json.RawMessage
		return cmd, cmd.Spreadsheet != nil && cmd.Spreadsheet.valid() &&
			json.Unmarshal([]byte(raw), &fields) == nil && len(fields) == 2
	}
	if cmd.Spreadsheet != nil {
		return paneCommand{}, false
	}
	switch cmd.Type {
	case "open_google_export":
		var fields map[string]json.RawMessage
		return cmd, json.Unmarshal([]byte(raw), &fields) == nil && len(fields) == 2 && validGoogleExportURL(cmd.URL)
	case "win_minimize", "win_toggle_maximize", "win_close", "win_new_window", "win_redock_table", "win_toggle_fullscreen", "win_exit_fullscreen",
		"win_dev_tools", "win_zoom_in", "win_zoom_out", "win_zoom_reset",
		"groxy-help-documentation", "groxy-help-changelog", "groxy-browser-inspect":
		// Menu and window actions have no arguments, including explicit zero values.
		var fields map[string]json.RawMessage
		return cmd, json.Unmarshal([]byte(raw), &fields) == nil && len(fields) == 1 && fields["type"] != nil
	case "groxy-desk-ready", "groxy-browser-close", "groxy-browser-capture", "groxy-browser-brand-preview", "groxy-browser-brand-prefill":
		return cmd, cmd.URL == "" && cmd.Width == 0
	case "groxy-browser-open":
		return cmd, cmd.URL != "" && cmd.Width == 0
	case "groxy-browser-resize":
		return cmd, cmd.URL == "" && cmd.Width >= 30 && cmd.Width <= 65
	}
	return paneCommand{}, false
}

func validGoogleExportURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host != "docs.google.com" || u.User != nil || u.Fragment != "" ||
		(u.EscapedPath() != "/document/create" && u.EscapedPath() != "/spreadsheets/create") {
		return false
	}
	values, err := url.ParseQuery(u.RawQuery)
	return err == nil && len(values) == 1 && len(values["title"]) == 1 && values.Get("title") != ""
}

type browserOrigins map[string]bool

func parseBrowserOrigins(raw ...string) browserOrigins {
	origins := make(browserOrigins)
	for _, group := range raw {
		for _, entry := range strings.Split(group, ",") {
			if origin, err := security.ParseServiceOrigin(strings.TrimSpace(entry), false); err == nil {
				origins[origin.Identity()] = true
			}
		}
	}
	return origins
}

func (origins browserOrigins) match(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" {
		return ""
	}
	origin, err := security.ExactOrigin(u)
	if err != nil || !origins[origin] {
		return ""
	}
	return origin
}
