package server

import (
	"runtime"
	"testing"
)

func TestInstallOnboardingTracksReinstallAndCompletionSeparately(t *testing.T) {
	stateDir := t.TempDir()
	open := func(stamp string) *Server {
		return &Server{cfg: Config{InstallStamp: stamp}, stateDir: stateDir}
	}
	update := func(s *Server, complete, wantClaim bool) {
		t.Helper()
		if claimed, err := s.updateInstallOnboarding(t.Context(), complete); err != nil || claimed != wantClaim {
			t.Fatalf("install %q, complete=%v: claim=%v, err=%v, want claim=%v", s.cfg.InstallStamp, complete, claimed, err, wantClaim)
		}
	}
	first := open("first-install")
	update(first, true, false) // A completion without a claim cannot suppress the tour.
	update(first, false, true)
	if runtime.GOOS == "windows" {
		update(open("first-install"), false, false)
	}
	// Simulate closing the launcher before completing the tour.
	first.onboardingEnd()
	first = open("first-install")
	update(first, false, true)

	reinstall := open("same-version-reinstall")
	update(reinstall, false, true)
	update(reinstall, true, false)
	update(first, true, false) // An earlier window can finish after the reinstalled one.
	update(open("same-version-reinstall"), false, false)
	update(open("first-install"), false, false)
}
