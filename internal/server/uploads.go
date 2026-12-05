package server

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"groxy-desk/internal/dbstudio"
	"groxy-desk/internal/security"
)

func (s *Server) registerUploadRoutes(mux *http.ServeMux) {
	if s.uploads == nil {
		return
	}
	mux.Handle("GET /api/desk/uploads/table-icon", s.authCSRF(http.HandlerFunc(s.handleGetTableUpload)))
	mux.Handle("POST /api/desk/uploads/table-icon", s.authCSRF(http.HandlerFunc(s.handleSetTableUpload)))
	mux.Handle("POST /api/desk/uploads/media/plan", contextJSONAction(s, http.StatusOK, func(ctx context.Context, req dbstudio.MediaSaveRequest) (map[string]any, error) {
		return s.dbStudio.SaveMedia(ctx, s.uploads, req, false)
	}))
	mux.Handle("POST /api/desk/uploads/media/apply", contextJSONAction(s, http.StatusOK, func(ctx context.Context, req dbstudio.MediaSaveRequest) (map[string]any, error) {
		return s.dbStudio.SaveMedia(ctx, s.uploads, req, true)
	}))
	mux.Handle("GET /api/desk/uploads", s.authCSRF(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		images, err := s.uploads.List()
		if err != nil {
			s.writeError(w, err)
			return
		}
		s.writeJSON(w, http.StatusOK, images)
	})))
	mux.Handle("POST /api/desk/uploads", s.authCSRF(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		image, err := s.uploads.Add(r.Context(), r.URL.Query().Get("name"), r.Body)
		if err != nil {
			s.writeError(w, err)
			return
		}
		s.writeJSON(w, http.StatusCreated, image)
	})))
	mux.Handle("POST /api/desk/uploads/import-url", s.authCSRF(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			URL string `json:"url"`
		}
		if err := decodeJSONBody(r, &input); err != nil {
			s.writeError(w, err)
			return
		}
		image, err := s.uploads.ImportURL(r.Context(), input.URL)
		if err != nil {
			s.writeError(w, err)
			return
		}
		s.writeJSON(w, http.StatusCreated, image)
	})))
	mux.Handle("GET /api/desk/uploads/{name}", s.authCSRF(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		data, mime, err := s.uploads.Read(r.PathValue("name"))
		if err != nil {
			s.writeError(w, err)
			return
		}
		w.Header().Set("Content-Type", mime)
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
		_, _ = w.Write(data)
	})))
	mux.Handle("DELETE /api/desk/uploads/{name}", s.authCSRF(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := r.PathValue("name")
		if err := s.uploads.Delete(r.Context(), name); err != nil {
			s.writeError(w, err)
			return
		}
		icons := s.tableUploads()
		removed := false
		for key, image := range icons {
			if strings.EqualFold(image, name) {
				delete(icons, key)
				removed = true
			}
		}
		if removed {
			if err := s.saveTableUploads(icons); err != nil {
				s.writeError(w, err)
				return
			}
		}
		w.WriteHeader(http.StatusNoContent)
	})))
}

func (s *Server) tableUploads() map[string]string {
	icons := make(map[string]string)
	if raw, err := os.ReadFile(filepath.Join(s.stateDir, "table-uploads.json")); err == nil {
		_ = json.Unmarshal(raw, &icons)
	}
	if icons == nil {
		return make(map[string]string)
	}
	return icons
}

func (s *Server) handleGetTableUpload(w http.ResponseWriter, r *http.Request) {
	name := s.tableUploads()[r.URL.Query().Get("key")]
	s.writeJSON(w, http.StatusOK, map[string]string{"name": name})
}

func (s *Server) saveTableUploads(icons map[string]string) error {
	raw, _ := json.Marshal(icons)
	return security.WriteFileAtomic(filepath.Join(s.stateDir, "table-uploads.json"), raw, 0o600)
}

func (s *Server) handleSetTableUpload(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Key  string `json:"key"`
		Name string `json:"name"`
	}
	if err := decodeJSONBody(r, &input); err != nil {
		s.writeError(w, err)
		return
	}
	if !strings.HasPrefix(input.Key, "datagrab_table_icon:") || len(input.Key) > 2048 {
		s.writeError(w, security.NewError(security.CodeDeskE101, 400, "invalid table icon preference", nil))
		return
	}
	icons := s.tableUploads()
	if input.Name == "" {
		delete(icons, input.Key)
	} else {
		if len(icons) >= 2048 && icons[input.Key] == "" {
			s.writeError(w, security.NewError(security.CodeDeskE101, 409, "table icon preferences are full", nil))
			return
		}
		if _, _, err := s.uploads.Read(input.Name); err != nil {
			s.writeError(w, err)
			return
		}
		icons[input.Key] = input.Name
	}
	if err := s.saveTableUploads(icons); err != nil {
		s.writeError(w, err)
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]string{"name": input.Name})
}
