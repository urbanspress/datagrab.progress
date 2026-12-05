package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"time"
	"unsafe"

	groxydesk "groxy-desk"
	"groxy-desk/internal/security"

	"golang.org/x/sys/windows"
)

var procSHChangeNotify = windows.NewLazySystemDLL("shell32.dll").NewProc("SHChangeNotify")

func refreshInstalledShellIcons(installDir, cacheDir, stamp string) error {
	return refreshInstallShellOnce(cacheDir, stamp, func() {
		const shcneAssocChanged = 0x08000000
		const shcnfIDList = 0x0000
		procSHChangeNotify.Call(shcneAssocChanged, shcnfIDList, 0, 0)
		notifyShellIconPath(filepath.Join(installDir, "datagrab.exe"))
		shortcut := "DataGrab " + groxydesk.Version + ".lnk"
		for _, folder := range []*windows.KNOWNFOLDERID{
			windows.FOLDERID_Programs, windows.FOLDERID_CommonPrograms,
			windows.FOLDERID_Desktop, windows.FOLDERID_PublicDesktop,
		} {
			if path, err := windows.KnownFolderPath(folder, windows.KF_FLAG_DEFAULT); err == nil {
				link := filepath.Join(path, shortcut)
				// Setup already writes icon index 0. Refresh the link's timestamp
				// where permitted, and notify Explorer even for read-only links.
				_ = os.Chtimes(link, time.Time{}, time.Now())
				notifyShellIconPath(link)
			}
		}
	})
}

func refreshInstallShellOnce(cacheDir, stamp string, notify func()) error {
	if stamp == "" {
		return nil
	}
	dir := filepath.Join(cacheDir, "shell-icons-"+groxydesk.Version)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	unlock, err := security.LockState(ctx, dir)
	if err != nil {
		return err
	}
	defer unlock()
	marker := filepath.Join(dir, security.SHA256Hex([]byte(stamp)))
	if _, err := os.Stat(marker); !errors.Is(err, os.ErrNotExist) {
		return err
	}
	notify()
	return security.WriteFileAtomic(marker, nil, 0o600)
}

func notifyShellIconPath(path string) {
	const shcneUpdateItem = 0x00002000
	const shcnfPathW = 0x0005
	if _, err := os.Stat(path); err != nil {
		return
	}
	item, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return
	}
	procSHChangeNotify.Call(shcneUpdateItem, shcnfPathW, uintptr(unsafe.Pointer(item)), 0)
	runtime.KeepAlive(item)
}
