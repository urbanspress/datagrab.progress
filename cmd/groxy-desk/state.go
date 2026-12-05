package main

import (
	"bytes"
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"

	"groxy-desk/internal/security"
)

func migrateDesktopState(root, hostState string) error {
	legacy := filepath.Join(root, "desktop-state")
	entries, err := os.ReadDir(legacy)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := os.MkdirAll(hostState, 0o700); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	unlock, err := security.LockState(ctx, hostState)
	if err != nil {
		return err
	}
	defer unlock()
	marker := filepath.Join(hostState, ".desktop-state-migrated")
	if _, err := os.Stat(marker); err == nil {
		return nil
	}

	// Existing daemon data takes precedence. Encrypted stores can be copied
	// only when they will use the same master key in their new location.
	hostKey, hostErr := os.ReadFile(filepath.Join(hostState, "desk-master.key"))
	legacyKey, legacyErr := os.ReadFile(filepath.Join(legacy, "desk-master.key"))
	keysMatch := errors.Is(hostErr, fs.ErrNotExist) ||
		(hostErr == nil && legacyErr == nil && bytes.Equal(bytes.TrimSpace(hostKey), bytes.TrimSpace(legacyKey)))

	for _, entry := range entries {
		name := entry.Name()
		switch name {
		case "desk-master.key", "db-connections.json", "fleet-nodes.json", "namecheap-vault.json":
			if !keysMatch {
				continue
			}
		case "prefs.json", "startup.json", "snapshots", "radar-drafts":
		default:
			if !strings.HasPrefix(name, "studio-slot-") || !strings.HasSuffix(name, ".json") {
				continue
			}
		}
		if err := fs.WalkDir(os.DirFS(legacy), name, func(rel string, entry fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			dest := filepath.Join(hostState, filepath.FromSlash(rel))
			if entry.IsDir() {
				return os.MkdirAll(dest, 0o700)
			}
			if !entry.Type().IsRegular() {
				return nil
			}
			if _, err := os.Lstat(dest); !errors.Is(err, fs.ErrNotExist) {
				return err
			}
			content, err := os.ReadFile(filepath.Join(legacy, filepath.FromSlash(rel)))
			if err != nil {
				return err
			}
			return security.WriteFileAtomic(dest, content, 0o600)
		}); err != nil {
			return err
		}
	}
	return security.WriteFileAtomic(marker, nil, 0o600)
}
