package server

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"groxy-desk/internal/security"
)

type desktopPreferences struct {
	ZoomPolicy     string   `json:"zoom_policy"`
	FixedZoom      int      `json:"fixed_zoom"`
	ExportFolder   string   `json:"export_folder"`
	ImportFolder   string   `json:"import_folder"`
	OnboardingSeen bool     `json:"onboarding_seen"`
	FavoriteThemes []string `json:"favorite_themes"`
}

func (s *Server) readDesktopPreferences() desktopPreferences {
	saved := desktopPreferences{ZoomPolicy: "remember", FixedZoom: defaultZoom}
	if raw, err := os.ReadFile(filepath.Join(s.stateDir, "desktop-preferences.json")); err == nil {
		_ = json.Unmarshal(raw, &saved)
	}
	if !validFixedZoom(saved.FixedZoom) {
		saved.FixedZoom = defaultZoom
	}
	if saved.ZoomPolicy != "fixed" {
		saved.ZoomPolicy = "remember"
	}
	if saved.FavoriteThemes == nil {
		saved.FavoriteThemes = []string{}
	}
	return saved
}

func validFixedZoom(zoom int) bool {
	switch zoom {
	case 75, 90, 100, 110, 125, 150:
		return true
	}
	return false
}

func (s *Server) validateDesktopFolder(value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	absolute, _, err := security.ConfineWorkspaceDir(s.workspaceMgr.Root(), value)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(absolute)
	if err != nil || !info.IsDir() {
		return "", security.NewError(security.CodeDeskE101, 422, "choose an existing workspace folder", err)
	}
	return absolute, nil
}

func (s *Server) handleSetDesktopPreferences(w http.ResponseWriter, r *http.Request) {
	var patch struct {
		ZoomPolicy     *string `json:"zoom_policy"`
		FixedZoom      *int    `json:"fixed_zoom"`
		ExportFolder   *string `json:"export_folder"`
		ImportFolder   *string `json:"import_folder"`
		OnboardingSeen bool    `json:"onboarding_seen"`
		ThemeFavorite  *struct {
			Palette  string `json:"palette"`
			Favorite bool   `json:"favorite"`
		} `json:"theme_favorite"`
		ResetThemeFavorites bool `json:"reset_theme_favorites"`
	}
	if err := decodeJSONBody(r, &patch); err != nil {
		s.writeError(w, err)
		return
	}
	saved := s.readDesktopPreferences()
	if patch.ZoomPolicy != nil {
		if *patch.ZoomPolicy != "remember" && *patch.ZoomPolicy != "fixed" {
			s.writeError(w, security.NewError(security.CodeDeskE101, 400, "invalid startup zoom policy", nil))
			return
		}
		saved.ZoomPolicy = *patch.ZoomPolicy
	}
	if patch.FixedZoom != nil {
		if !validFixedZoom(*patch.FixedZoom) {
			s.writeError(w, security.NewError(security.CodeDeskE101, 400, "invalid startup zoom preset", nil))
			return
		}
		saved.FixedZoom = *patch.FixedZoom
	}
	for _, folder := range []struct{ input, current *string }{
		{patch.ExportFolder, &saved.ExportFolder}, {patch.ImportFolder, &saved.ImportFolder},
	} {
		if folder.input != nil {
			value, err := s.validateDesktopFolder(*folder.input)
			if err != nil {
				s.writeError(w, err)
				return
			}
			*folder.current = value
		}
	}
	if patch.ResetThemeFavorites {
		saved.FavoriteThemes = []string{}
	}
	if patch.ThemeFavorite != nil {
		favorite := patch.ThemeFavorite
		if !validThemePaletteID(favorite.Palette) {
			s.writeError(w, security.NewError(security.CodeDeskE101, 400, "invalid favorite theme palette", nil))
			return
		}
		index := slices.Index(saved.FavoriteThemes, favorite.Palette)
		switch {
		case favorite.Favorite && index < 0:
			if len(saved.FavoriteThemes) >= 28 {
				s.writeError(w, security.NewError(security.CodeDeskE101, 400, "too many favorite themes", nil))
				return
			}
			saved.FavoriteThemes = append(saved.FavoriteThemes, favorite.Palette)
		case !favorite.Favorite && index >= 0:
			saved.FavoriteThemes = slices.Delete(saved.FavoriteThemes, index, index+1)
		}
	}
	// The shared state lock covers this read and write so only one window claims the walkthrough.
	claimedOnboarding := patch.OnboardingSeen && !saved.OnboardingSeen
	saved.OnboardingSeen = saved.OnboardingSeen || patch.OnboardingSeen
	raw, _ := json.Marshal(saved)
	if err := security.WriteFileAtomic(filepath.Join(s.stateDir, "desktop-preferences.json"), raw, 0o600); err != nil {
		s.writeError(w, security.NewError(security.CodeDeskE101, 500, "failed to save desktop preferences", err))
		return
	}
	s.writeJSON(w, http.StatusOK, struct {
		desktopPreferences
		OnboardingClaimed bool `json:"onboarding_claimed,omitempty"`
	}{saved, claimedOnboarding})
}

func (s *Server) handleBrowseFolder(w http.ResponseWriter, r *http.Request) {
	if s.cfg.BrowseFolder == nil {
		s.writeError(w, security.NewError(security.CodeDeskE101, 501, "native folder picker is unavailable", nil))
		return
	}
	folder, err := s.cfg.BrowseFolder()
	if err != nil {
		s.writeError(w, security.NewError(security.CodeDeskE101, 422, err.Error(), nil))
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]string{"folder": folder})
}

func (s *Server) handleBrowseSSHKey(w http.ResponseWriter, r *http.Request) {
	if s.cfg.BrowseSSHKey == nil {
		s.writeError(w, security.NewError(security.CodeDeskE101, 501, "native SSH key picker is unavailable", nil))
		return
	}
	path, err := s.cfg.BrowseSSHKey()
	if err != nil {
		s.writeError(w, security.NewError(security.CodeDeskE101, 422, err.Error(), nil))
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]string{"path": path})
}

func (s *Server) handleSaveDesktopExport(w http.ResponseWriter, r *http.Request) {
	path, err := s.dbStudio.SaveDesktopExport(r.Context(), s.readDesktopPreferences().ExportFolder,
		r.URL.Query().Get("name"), r.Body)
	if err != nil {
		s.writeError(w, err)
		return
	}
	s.writeJSON(w, http.StatusCreated, map[string]string{"path": path})
}
