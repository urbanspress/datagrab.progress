//go:build windows

package main

import (
	"fmt"
	"runtime"
	"sync/atomic"
	"unsafe"

	"golang.org/x/sys/windows"
)

var folderPickerOwner atomic.Uintptr
var folderPickerBusy atomic.Bool

// browseDesktopSSHKey uses the Windows Open dialog without reading the chosen file.
func browseDesktopSSHKey() (string, error) {
	owner := folderPickerOwner.Load()
	if owner == 0 {
		return "", fmt.Errorf("enter the SSH key path manually")
	}
	if !folderPickerBusy.CompareAndSwap(false, true) {
		return "", fmt.Errorf("a Windows file or folder picker is already open")
	}
	defer folderPickerBusy.Store(false)

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	// OPENFILENAMEW requires NUL-separated labels and patterns plus a final NUL.
	filter := append([]uint16(nil), windows.StringToUTF16("SSH keys (*.pem; *.ppk; id_*)")...)
	for _, value := range []string{"*.pem;*.ppk;id_*", "All files (*.*)", "*.*", ""} {
		filter = append(filter, windows.StringToUTF16(value)...)
	}
	path := make([]uint16, 32768)
	title, _ := windows.UTF16PtrFromString("Choose a private SSH key")
	type openFileName struct {
		size                   uint32
		owner, instance        uintptr
		filter, customFilter   *uint16
		maxCustom, filterIndex uint32
		file                   *uint16
		maxFile                uint32
		fileTitle              *uint16
		maxTitle               uint32
		initialDir, title      *uint16
		flags                  uint32
		fileOffset, extOffset  uint16
		defaultExt             *uint16
		custom, hook, template uintptr
		reserved               uintptr
		reservedFlags, flagsEx uint32
	}
	// OFN_EXPLORER | OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_DONTADDTORECENT.
	info := openFileName{size: uint32(unsafe.Sizeof(openFileName{})), owner: owner, filter: &filter[0],
		filterIndex: 1, file: &path[0], maxFile: uint32(len(path)), title: title, flags: 0x02081808}
	dialog := windows.NewLazySystemDLL("comdlg32.dll")
	ok, _, _ := dialog.NewProc("GetOpenFileNameW").Call(uintptr(unsafe.Pointer(&info)))
	runtime.KeepAlive(info)
	if ok != 0 {
		return windows.UTF16ToString(path), nil
	}
	if code, _, _ := dialog.NewProc("CommDlgExtendedError").Call(); code != 0 {
		return "", fmt.Errorf("could not open the Windows SSH key picker (0x%x)", code)
	}
	return "", nil
}

func browseDesktopFolder() (string, error) {
	owner := folderPickerOwner.Load()
	if owner == 0 {
		return "", fmt.Errorf("enter a folder path manually")
	}
	if !folderPickerBusy.CompareAndSwap(false, true) {
		return "", fmt.Errorf("the folder picker is already open")
	}
	defer folderPickerBusy.Store(false)

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	ole := windows.NewLazySystemDLL("ole32.dll")
	result, _, _ := ole.NewProc("OleInitialize").Call(0)
	if int32(result) < 0 {
		return "", fmt.Errorf("could not open the Windows folder picker")
	}
	defer ole.NewProc("OleUninitialize").Call()

	// BROWSEINFOW with BIF_RETURNONLYFSDIRS | BIF_USENEWUI.
	var display, path [windows.MAX_PATH]uint16
	title, _ := windows.UTF16PtrFromString("Choose a DataGrab workspace folder")
	info := struct {
		owner, root uintptr
		display     *uint16
		title       *uint16
		flags       uint32
		callback    uintptr
		param       uintptr
		image       int32
	}{owner: owner, display: &display[0], title: title, flags: 0x51}
	shell := windows.NewLazySystemDLL("shell32.dll")
	id, _, _ := shell.NewProc("SHBrowseForFolderW").Call(uintptr(unsafe.Pointer(&info)))
	runtime.KeepAlive(info)
	if id == 0 {
		return "", nil
	}
	defer ole.NewProc("CoTaskMemFree").Call(id)
	ok, _, _ := shell.NewProc("SHGetPathFromIDListW").Call(id, uintptr(unsafe.Pointer(&path[0])))
	if ok == 0 {
		return "", fmt.Errorf("choose a local filesystem folder")
	}
	return windows.UTF16ToString(path[:]), nil
}
