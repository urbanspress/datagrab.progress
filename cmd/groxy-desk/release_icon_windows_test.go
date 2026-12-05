package main

import (
	"bytes"
	"debug/pe"
	"encoding/binary"
	"encoding/hex"
	"image"
	"image/color"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	groxydesk "groxy-desk"
	"groxy-desk/internal/deskicon"
	"groxy-desk/internal/security"

	"golang.org/x/sys/windows"
)

func TestReleaseIconMatchesDefaultPalette(t *testing.T) {
	root := filepath.Join("..", "..")
	launcher := os.Getenv("DATAGRAB_TEST_RELEASE_EXE")
	if launcher == "" {
		launcher = filepath.Join(t.TempDir(), "datagrab.exe")
		build := exec.Command("go", "build", "-o", launcher, ".")
		build.Env = append(os.Environ(), "CGO_ENABLED=0")
		if output, err := build.CombinedOutput(); err != nil {
			t.Fatalf("compile %s launcher: %v\n%s", groxydesk.Version, err, output)
		}
	}
	read := func(path string) []byte {
		t.Helper()
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	ico := read(filepath.Join(root, "assets", "datagrab.ico"))
	accent, _ := security.DefaultThemeColors()
	generated, err := deskicon.ICO(accent)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(ico, generated) {
		t.Fatal("installer ICO differs from the current default palette rasterization")
	}
	if !bytes.Equal(ico, read(filepath.Join(root, "assets", "groxy-desk.ico"))) {
		t.Fatal("the installer and legacy icon filenames contain different images")
	}
	object, err := pe.Open("resource_windows_amd64.syso")
	if err != nil {
		t.Fatal(err)
	}
	defer object.Close()
	section := object.Section(".rsrc")
	if section == nil {
		t.Fatal("COFF object has no Windows resource section")
	}
	objectResources, err := section.Data()
	if err != nil {
		t.Fatal(err)
	}
	module, err := windows.LoadLibraryEx(launcher, 0, windows.LOAD_LIBRARY_AS_DATAFILE)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.FreeLibrary(module)
	resource := func(kind, id uint16) []byte {
		t.Helper()
		info, err := windows.FindResource(module, windows.ResourceID(id), windows.ResourceID(kind))
		if err != nil {
			t.Fatal(err)
		}
		raw, err := windows.LoadResourceData(module, info)
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}

	sizes := deskicon.Sizes
	group := resource(14, deskIconID) // RT_GROUP_ICON
	if !bytes.Contains(objectResources, group) {
		t.Fatal("launcher icon group is missing from the COFF resource section")
	}
	if len(group) != 6+14*len(sizes) || len(ico) < 6+16*len(sizes) ||
		binary.LittleEndian.Uint16(group[4:]) != uint16(len(sizes)) || !bytes.Equal(ico[:6], group[:6]) {
		t.Fatal("invalid Windows icon group or ICO directory")
	}
	rgb, err := hex.DecodeString(accent[1:])
	if err != nil || len(rgb) != 3 {
		t.Fatalf("invalid %s accent %q", security.DefaultThemePalette, accent)
	}
	want := color.NRGBA{R: rgb[0], G: rgb[1], B: rgb[2], A: 255}
	frames := make(map[int][]byte, len(sizes))
	for i, size := range sizes {
		entry := ico[6+i*16:][:16]
		length, offset := int(binary.LittleEndian.Uint32(entry[8:])), int(binary.LittleEndian.Uint32(entry[12:]))
		if offset < 6+16*len(sizes) || length <= 0 || offset > len(ico) || length > len(ico)-offset {
			t.Fatal("invalid ICO frame offset or length")
		}
		if iconDimension(entry[0]) != size || iconDimension(entry[1]) != size {
			t.Fatalf("ICO is missing its %dpx square frame", size)
		}
		frames[size] = ico[offset : offset+length]
	}
	for i := range sizes {
		entry := group[6+i*14:][:14]
		size := iconDimension(entry[0])
		raw := resource(3, binary.LittleEndian.Uint16(entry[12:])) // RT_ICON
		if !bytes.Equal(raw, frames[size]) || !bytes.Contains(objectResources, raw) {
			t.Fatalf("%dpx frame differs between the launcher, COFF resource, and ICO", size)
		}
		delete(frames, size)
		frame, err := png.Decode(bytes.NewReader(raw))
		if err != nil || frame.Bounds() != image.Rect(0, 0, size, size) {
			t.Fatalf("invalid %dpx PNG frame: %v", size, err)
		}
		matched := false
		for y := range size {
			for x := range size {
				matched = matched || color.NRGBAModel.Convert(frame.At(x, y)) == want
			}
		}
		if !matched {
			t.Fatalf("%dpx frame lacks the opaque %s accent %s", size, security.DefaultThemePalette, accent)
		}
	}
	if len(frames) != 0 {
		t.Fatal("ICO has frames missing from the launcher")
	}
}

func iconDimension(value byte) int {
	if value == 0 {
		return 256
	}
	return int(value)
}
