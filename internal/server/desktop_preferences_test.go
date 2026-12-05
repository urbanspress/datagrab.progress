package server

import (
	"database/sql"
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"groxy-desk/internal/security"
)

func TestDesktopThemePersistsWithoutChangingLegacyPreference(t *testing.T) {
	dir := t.TempDir()
	legacyPath := filepath.Join(dir, "preferences.json")
	legacy := []byte(`{"theme":"light"}`)
	if err := os.WriteFile(legacyPath, legacy, 0o600); err != nil {
		t.Fatal(err)
	}
	srv := Server{cfg: Config{Desktop: true}, stateDir: dir, prefsPath: legacyPath}
	if theme := srv.readThemePreference(); theme.Palette != "obsidian-teal" || theme.Accent != "#00d4b3" || theme.Background != "#090d10" {
		t.Fatalf("fresh desktop palette: %+v", theme)
	}
	write := func(body string, want int) {
		t.Helper()
		w := httptest.NewRecorder()
		srv.handleSetTheme(w, httptest.NewRequest(http.MethodPost, "/api/preferences/theme", strings.NewReader(body)))
		if w.Code != want {
			t.Fatalf("theme status = %d, want %d: %s", w.Code, want, w.Body)
		}
	}
	write(`{"theme":"dark","palette":"nord","accent":"#88c0d0"}`, http.StatusOK)
	write(`{"theme":"dark","palette":"nord","accent":"url(a)"}`, http.StatusBadRequest)
	reopened := Server{cfg: Config{Desktop: true}, stateDir: dir, prefsPath: legacyPath}
	if theme := reopened.readThemePreference(); theme.Palette != "nord" || theme.Accent != "#88c0d0" {
		t.Fatalf("saved desktop palette: %+v", theme)
	}
	write(`{"theme":"light"}`, http.StatusOK)
	if theme := reopened.readThemePreference(); theme.Palette != "light-plus" || theme.Accent != "#0058a8" {
		t.Fatalf("updated desktop palette: %+v", theme)
	}
	stale := `{"theme":"dark","palette":"obsidian-teal","accent":"#d98a4e","background":"#17120f"}`
	if err := os.WriteFile(filepath.Join(dir, "desktop-theme.json"), []byte(stale), 0o600); err != nil {
		t.Fatal(err)
	}
	if theme := reopened.readThemePreference(); theme != defaultThemePreference() {
		t.Fatalf("stale default desktop palette: %+v", theme)
	}
	write(stale, http.StatusOK)
	if raw, err := os.ReadFile(filepath.Join(dir, "desktop-theme.json")); err != nil || !strings.Contains(string(raw), "#00d4b3") {
		t.Fatalf("saved default desktop palette: %s, %v", raw, err)
	}
	if raw, err := os.ReadFile(legacyPath); err != nil || string(raw) != string(legacy) {
		t.Fatalf("legacy theme was changed: %q, %v", raw, err)
	}
}

func TestDesktopTransferFoldersAndZoomPreset(t *testing.T) {
	srv, workspace, _ := setupTestServer(t)
	session := srv.Session()
	endpoint := session.URL + "/api/preferences/desktop"
	exportDir := filepath.Join(workspace, "exports")
	if err := os.Mkdir(exportDir, 0o700); err != nil {
		t.Fatal(err)
	}
	update := func(body map[string]any, status int) map[string]any {
		t.Helper()
		res, parsed, raw := doAPIReq(t, "POST", endpoint, session.BearerToken, session.CSRFToken, body)
		if res.StatusCode != status {
			t.Fatalf("desktop preferences returned %d: %s", res.StatusCode, raw)
		}
		return parsed
	}
	update(map[string]any{"zoom_policy": "fixed", "fixed_zoom": 125, "export_folder": "exports"}, 200)
	first := update(map[string]any{"onboarding_seen": true}, 200)
	if first["onboarding_claimed"] != true || first["onboarding_seen"] != true {
		t.Fatalf("first window did not claim onboarding: %v", first)
	}
	otherHost := Server{stateDir: srv.stateDir}
	if !otherHost.readDesktopPreferences().OnboardingSeen {
		t.Fatal("new host did not see the saved onboarding preference")
	}
	second := update(map[string]any{"onboarding_seen": true}, 200)
	if second["onboarding_claimed"] != nil || second["onboarding_seen"] != true {
		t.Fatalf("another window could claim completed onboarding: %v", second)
	}
	update(map[string]any{"fixed_zoom": 124}, 400)
	update(map[string]any{"import_folder": t.TempDir()}, 403)
	saved := update(map[string]any{"import_folder": "", "zoom_policy": "remember", "onboarding_seen": false}, 200)
	if saved["export_folder"] != exportDir || saved["import_folder"] != "" || saved["fixed_zoom"] != float64(125) || saved["onboarding_seen"] != true {
		t.Fatalf("updating one preference overwrote another: %v", saved)
	}
	req, err := http.NewRequest("POST", session.URL+"/api/desk/export?name=rows.csv", strings.NewReader("id\n9007199254740993\n"))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+session.BearerToken)
	req.Header.Set("X-CSRF-Token", session.CSRFToken)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusCreated {
		body, _ := io.ReadAll(res.Body)
		t.Fatalf("export returned %d: %s", res.StatusCode, body)
	}
	if data, err := os.ReadFile(filepath.Join(exportDir, "rows.csv")); err != nil || string(data) != "id\n9007199254740993\n" {
		t.Fatalf("export in configured folder: %q, %v", data, err)
	}
}

func TestDesktopFavoriteThemesPersistAcrossHosts(t *testing.T) {
	dir := t.TempDir()
	first := Server{stateDir: dir}
	second := Server{stateDir: dir}
	update := func(srv *Server, body string, status int) {
		t.Helper()
		w := httptest.NewRecorder()
		srv.handleSetDesktopPreferences(w, httptest.NewRequest(http.MethodPost, "/api/preferences/desktop", strings.NewReader(body)))
		if w.Code != status {
			t.Fatalf("desktop preferences returned %d: %s", w.Code, w.Body)
		}
	}
	update(&first, `{"fixed_zoom":125,"theme_favorite":{"palette":"nord","favorite":true}}`, http.StatusOK)
	update(&second, `{"theme_favorite":{"palette":"dracula","favorite":true}}`, http.StatusOK)
	update(&second, `{"theme_favorite":{"palette":"dracula","favorite":true}}`, http.StatusOK)
	update(&second, `{"theme_favorite":{"palette":"../invalid","favorite":true}}`, http.StatusBadRequest)
	if got := first.readDesktopPreferences(); !slices.Equal(got.FavoriteThemes, []string{"nord", "dracula"}) || got.FixedZoom != 125 {
		t.Fatalf("saved preferences: %+v", got)
	}
	update(&first, `{"theme_favorite":{"palette":"nord","favorite":false}}`, http.StatusOK)
	if got := second.readDesktopPreferences().FavoriteThemes; !slices.Equal(got, []string{"dracula"}) {
		t.Fatalf("saved favorites after removal: %v", got)
	}
	update(&second, `{"reset_theme_favorites":true}`, http.StatusOK)
	if got := first.readDesktopPreferences(); len(got.FavoriteThemes) != 0 || got.FixedZoom != 125 {
		t.Fatalf("saved preferences after reset: %+v", got)
	}
}

func TestMediaLibraryApprovedSQLiteSave(t *testing.T) {
	srv, workspace, _ := setupTestServer(t)
	session := srv.Session()
	db, err := sql.Open("sqlite", filepath.Join(workspace, "gallery.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec("CREATE TABLE existing (id INTEGER PRIMARY KEY)"); err != nil {
		t.Fatal(err)
	}
	png, err := base64.StdEncoding.DecodeString("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aUioAAAAASUVORK5CYII=")
	if err != nil {
		t.Fatal(err)
	}
	image, err := srv.uploads.Add(t.Context(), "stamp.png", strings.NewReader(string(png)))
	if err != nil || image.SHA256 != security.SHA256Hex(png) || image.Bytes != "68" || !filepath.IsAbs(image.Path) {
		t.Fatalf("upload metadata = %+v, %v", image, err)
	}
	endpoint := session.URL + "/api/desk/uploads/media/"
	body := map[string]any{
		"target": map[string]string{"engine": "sqlite", "sqlite_path": "gallery.db"},
		"name":   image.Name, "sha256": image.SHA256, "alt_text": "O'Brien's stamp",
	}
	request := func(route, csrf string, status int) map[string]any {
		t.Helper()
		res, payload, raw := doAPIReq(t, http.MethodPost, endpoint+route, session.BearerToken, csrf, body)
		if res.StatusCode != status {
			t.Fatalf("%s returned %d: %s", route, res.StatusCode, raw)
		}
		return payload
	}
	request("plan", "missing", 403)
	plan := request("plan", session.CSRFToken, 200)
	if !strings.Contains(plan["plain_summary"].(string), "Create and insert into main.media") {
		t.Fatalf("unexpected approval summary: %v", plan)
	}
	var tables int
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_schema WHERE name='media'`).Scan(&tables); err != nil || tables != 0 {
		t.Fatalf("planning changed schema: %d, %v", tables, err)
	}
	body["approval_token"] = plan["approval_token"]
	body["sha256"] = strings.Repeat("0", 64)
	request("apply", session.CSRFToken, 409)
	body["sha256"] = image.SHA256
	body["caption"] = "A changed description"
	request("apply", session.CSRFToken, 403)
	delete(body, "caption")
	plan = request("plan", session.CSRFToken, 200)
	body["approval_token"] = plan["approval_token"]
	request("apply", session.CSRFToken, 200)
	request("apply", session.CSRFToken, 403)
	var name, path, sha, alt string
	var size, id int64
	if err := db.QueryRow(`SELECT id,filename,storage_path,sha256_hex,alt_text,byte_size FROM media`).Scan(&id, &name, &path, &sha, &alt, &size); err != nil ||
		id != 1 || name != image.Name || path != image.Path || sha != image.SHA256 || alt != body["alt_text"] || size != int64(len(png)) {
		t.Fatalf("media row: %d %q %q %q %q %d, %v", id, name, path, sha, alt, size, err)
	}
	if _, err := db.Exec(`DROP TABLE media; CREATE TABLE media (filename TEXT, path TEXT, mandatory TEXT NOT NULL)`); err != nil {
		t.Fatal(err)
	}
	request("plan", session.CSRFToken, 422)
}

func TestDesktopUploadGallery(t *testing.T) {
	srv, _, _ := setupTestServer(t)
	session := srv.Session()
	endpoint := session.URL + "/api/desk/uploads"
	const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M0 0h16v16z"/></svg>`
	request := func(method, path, body string, authorized bool, status int) string {
		t.Helper()
		req, err := http.NewRequest(method, endpoint+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		if authorized {
			req.Header.Set("Authorization", "Bearer "+session.BearerToken)
			req.Header.Set("X-CSRF-Token", session.CSRFToken)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != status {
			t.Fatalf("%s %s returned %d: %s", method, path, res.StatusCode, raw)
		}
		return string(raw)
	}
	request("GET", "", "", false, 403)
	request("POST", "?name="+url.QueryEscape("../icon.svg"), icon, true, 422)
	request("POST", "?name=active.svg", `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>`, true, 422)
	request("POST", "/import-url", `{"url":"http://127.0.0.1/image.png"}`, true, 403)
	request("POST", "?name=icon.svg", icon, true, 201)
	if raw := request("POST", "?name=icon.svg", icon, true, 201); !strings.Contains(raw, `"icon (2).svg"`) {
		t.Fatal(raw)
	}
	if raw := request("GET", "", "", true, 200); !strings.Contains(raw, `"icon.svg"`) {
		t.Fatal(raw)
	}
	if raw := request("GET", "/icon.svg", "", true, 200); raw != icon {
		t.Fatalf("thumbnail bytes differ: %q", raw)
	}
	request("POST", "/table-icon", `{"key":"datagrab_table_icon:books","name":"icon.svg"}`, true, 200)
	request("DELETE", "/icon.svg", "", true, 204)
	request("GET", "/icon.svg", "", true, 404)
	if raw := request("GET", "/table-icon?key=datagrab_table_icon:books", "", true, 200); !strings.Contains(raw, `"name":""`) {
		t.Fatalf("removed image is still assigned: %s", raw)
	}
}
