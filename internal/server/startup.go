package server

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"

	"groxy-desk/internal/security"
)

type startupPreferences struct {
	Workspace string  `json:"workspace"`
	Specific  string  `json:"specific"`
	Last      string  `json:"last"`
	Table     *string `json:"table"`
}

func validWorkspace(workspace string) bool {
	switch workspace {
	case "database", "code", "browser", "grex", "fleet":
		return true
	}
	return false
}

func (s *Server) readStartupPreferences() startupPreferences {
	raw, _ := os.ReadFile(filepath.Join(s.stateDir, "startup.json"))
	var saved startupPreferences
	if json.Unmarshal(raw, &saved) != nil {
		saved = startupPreferences{}
	}
	if saved.Workspace != "last" && !validWorkspace(saved.Workspace) {
		saved.Workspace = "database"
	}
	if !validWorkspace(saved.Specific) {
		saved.Specific = "database"
	}
	if !validWorkspace(saved.Last) {
		saved.Last = ""
	}
	return saved
}

func (s *Server) handleSetStartup(w http.ResponseWriter, r *http.Request) {
	var patch struct {
		Workspace *string         `json:"workspace"`
		Specific  *string         `json:"specific"`
		Last      *string         `json:"last"`
		Table     json.RawMessage `json:"table"`
	}
	if err := decodeJSONBody(r, &patch); err != nil {
		s.writeError(w, err)
		return
	}
	if (patch.Workspace != nil && *patch.Workspace != "last" && !validWorkspace(*patch.Workspace)) ||
		(patch.Specific != nil && !validWorkspace(*patch.Specific)) ||
		(patch.Last != nil && !validWorkspace(*patch.Last)) {
		s.writeError(w, security.NewError(security.CodeDeskE101, 400, "invalid startup workspace preference", nil))
		return
	}
	// authCSRF holds the shared state lock across this read and write.
	saved := s.readStartupPreferences()
	if patch.Workspace != nil {
		saved.Workspace = *patch.Workspace
	}
	if patch.Specific != nil {
		saved.Specific = *patch.Specific
	}
	if patch.Last != nil {
		saved.Last = *patch.Last
	}
	if patch.Table != nil {
		var table *string
		if err := json.Unmarshal(patch.Table, &table); err != nil || (table != nil && len(*table) > 1024) {
			s.writeError(w, security.NewError(security.CodeDeskE101, 400, "invalid startup table preference", err))
			return
		}
		saved.Table = table
	}
	raw, _ := json.Marshal(saved)
	if err := security.WriteFileAtomic(filepath.Join(s.stateDir, "startup.json"), raw, 0o600); err != nil {
		s.writeError(w, security.NewError(security.CodeDeskE101, 500, "failed to save startup preferences", err))
		return
	}
	s.writeJSON(w, http.StatusOK, saved)
}
