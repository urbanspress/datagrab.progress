package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"testing"
)

func TestPrepareDesktopProfileIsolation(t *testing.T) {
	root := t.TempDir()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	child := exec.Command(exe, "-test.run=^$")
	if err := child.Run(); err != nil {
		t.Fatal(err)
	}
	pid := strconv.Itoa(child.Process.Pid)
	stale := desktopProfilePrefix + pid
	legacy := []string{"desktop-state", "desktop-state-" + pid, "desktop-state-1.6.0-" + pid,
		"desktop-state-1.6.1-" + pid, "desktop-state-1.6.2-" + pid, "desktop-state-1.6.3-" + pid, "desktop-state-1.6.4-" + pid, "host-state"}
	for _, name := range append(legacy, stale) {
		if err := os.Mkdir(filepath.Join(root, name), 0o700); err != nil {
			t.Fatal(err)
		}
	}

	profile, err := prepareDesktopProfile(root)
	if err != nil {
		t.Fatal(err)
	}
	if want := desktopProfilePrefix + strconv.Itoa(os.Getpid()); filepath.Base(profile) != want {
		t.Fatalf("profile path = %s, want %s", profile, want)
	}
	if _, err := os.Stat(filepath.Join(root, stale)); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("exited PID profile still exists: %v", err)
	}
	for _, name := range legacy {
		if _, err := os.Stat(filepath.Join(root, name)); err != nil {
			t.Fatalf("existing %s directory changed: %v", name, err)
		}
	}
	marker := filepath.Join(profile, "active")
	if err := os.WriteFile(marker, []byte("live"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := prepareDesktopProfile(root); !errors.Is(err, os.ErrExist) {
		t.Fatalf("expected active PID profile to stay in use, got %v", err)
	}
	if _, err := os.Stat(marker); err != nil {
		t.Fatalf("active PID profile changed: %v", err)
	}
}
