package server

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"time"

	groxydesk "groxy-desk"
	"groxy-desk/internal/security"
)

func (s *Server) handleInstallOnboarding(w http.ResponseWriter, r *http.Request) {
	var action struct {
		Complete bool `json:"complete"`
	}
	if err := decodeJSONBody(r, &action); err != nil {
		s.writeError(w, err)
		return
	}
	claimed, err := s.updateInstallOnboarding(r.Context(), action.Complete)
	if err != nil {
		s.writeError(w, security.NewError(security.CodeDeskE101, 500, "failed to save installation walkthrough state", err))
		return
	}
	s.writeJSON(w, http.StatusOK, map[string]bool{"claimed": claimed})
}

func (s *Server) updateInstallOnboarding(ctx context.Context, complete bool) (bool, error) {
	if s.cfg.InstallStamp == "" {
		return false, nil
	}
	s.onboardingMu.Lock()
	defer s.onboardingMu.Unlock()
	dir := filepath.Join(s.stateDir, "onboarding-"+groxydesk.Version, security.SHA256Hex([]byte(s.cfg.InstallStamp)))
	done := filepath.Join(dir, "completed")
	if complete {
		if s.onboardingEnd == nil {
			return false, nil
		}
		if err := security.WriteFileAtomic(done, []byte(s.cfg.InstallStamp), 0o600); err != nil {
			return false, err
		}
		s.onboardingEnd()
		s.onboardingEnd = nil
		return false, nil
	}
	if s.onboardingEnd != nil {
		return true, nil
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return false, err
	}
	// Hold a separate lock for this install run until the tour ends or the app exits.
	// A later reinstall gets its own lock, even if an earlier window is still open.
	lockCtx, cancel := context.WithTimeout(ctx, 100*time.Millisecond)
	defer cancel()
	unlock, err := security.LockState(lockCtx, dir)
	if errors.Is(err, context.DeadlineExceeded) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if _, err := os.Stat(done); !errors.Is(err, os.ErrNotExist) {
		unlock()
		return false, err
	}
	s.onboardingEnd = unlock
	return true, nil
}
