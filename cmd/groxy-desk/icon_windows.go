package main

import (
	"runtime"
	"unsafe"

	"groxy-desk/internal/deskicon"
)

var procCreateIconFromResourceEx = user32.NewProc("CreateIconFromResourceEx")

type themedIcons [len(deskicon.Sizes)]uintptr

func createThemedIcons(accent string) (icons themedIcons, ok bool) {
	for i, size := range deskicon.Sizes {
		data, err := deskicon.PNG(size, accent)
		if err != nil {
			icons.destroy()
			return themedIcons{}, false
		}
		icon, _, _ := procCreateIconFromResourceEx.Call(uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)),
			1, 0x00030000, uintptr(size), uintptr(size), 0)
		runtime.KeepAlive(data)
		if icon == 0 {
			icons.destroy()
			return themedIcons{}, false
		}
		icons[i] = icon
	}
	return icons, true
}

func (icons themedIcons) destroy() {
	for _, icon := range icons {
		if icon != 0 {
			procDestroyIcon.Call(icon)
		}
	}
}

func (icons themedIcons) closest(metric uintptr) uintptr {
	size, _, _ := procGetSystemMetrics.Call(metric)
	for i, candidate := range deskicon.Sizes {
		if uintptr(candidate) >= size {
			return icons[i]
		}
	}
	return icons[len(icons)-1]
}
