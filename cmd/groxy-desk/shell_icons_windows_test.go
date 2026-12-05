package main

import (
	"sync"
	"sync/atomic"
	"testing"
)

func TestRefreshInstallShellOnce(t *testing.T) {
	root := t.TempDir()
	var refreshes atomic.Int32
	notify := func() { refreshes.Add(1) }
	if err := refreshInstallShellOnce(root, "", notify); err != nil {
		t.Fatal(err)
	}
	if refreshes.Load() != 0 {
		t.Fatal("portable launch refreshed the installed shortcuts")
	}
	var launch sync.WaitGroup
	for range 2 {
		launch.Go(func() {
			if err := refreshInstallShellOnce(root, "first-install", notify); err != nil {
				t.Error(err)
			}
		})
	}
	launch.Wait()
	if refreshes.Load() != 1 {
		t.Fatalf("concurrent launches refreshed the same install %d times", refreshes.Load())
	}
	if err := refreshInstallShellOnce(root, "reinstalled", notify); err != nil {
		t.Fatal(err)
	}
	if refreshes.Load() != 2 {
		t.Fatal("first launch after reinstall did not refresh the shortcuts")
	}
}
