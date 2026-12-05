// Package deskicon rasterizes the DataGrab emblem for the installer and native windows.
package deskicon

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"slices"
	"strings"
	"sync"

	groxydesk "groxy-desk"
	"groxy-desk/internal/security"
)

// ResourceID is IDI_ICON1 in the Windows launcher resources.
const ResourceID = 1

// Sizes lists the supported Windows icon widths in pixels.
var Sizes = [...]int{16, 24, 32, 48, 64, 256}

// AppUserModelID is shared by the launcher and installed shortcuts. An install
// with a different default palette gets a fresh Explorer grouping identity.
func AppUserModelID(version string) string {
	accent, _ := security.DefaultThemeColors()
	return "Urbanspress.DataGrab." + version + "." + security.DefaultThemePalette + "." + strings.ToLower(accent[1:])
}

type emblemMask struct {
	*image.NRGBA
	solidRed uint64
}

var emblemSource = sync.OnceValues(func() (emblemMask, error) {
	public, err := groxydesk.PublicFS()
	if err != nil {
		return emblemMask{}, err
	}
	f, err := public.Open("desk/datagrab-badge.png")
	if err != nil {
		return emblemMask{}, err
	}
	defer f.Close()
	decoded, err := png.Decode(f)
	if err != nil {
		return emblemMask{}, err
	}
	emblem := image.NewNRGBA(decoded.Bounds())
	draw.Draw(emblem, emblem.Bounds(), decoded, decoded.Bounds().Min, draw.Src)
	// The most common nonzero red among opaque pixels is the solid fill.
	// The black linework has zero red, and antialiased edges can overshoot.
	var reds [256]int
	for i := 0; i < len(emblem.Pix); i += 4 {
		if emblem.Pix[i+3] == 255 {
			reds[emblem.Pix[i]]++
		}
	}
	solidRed := 1
	for r := 2; r < len(reds); r++ {
		if reds[r] > reds[solidRed] {
			solidRed = r
		}
	}
	if reds[solidRed] == 0 {
		return emblemMask{}, errors.New("DataGrab badge has no opaque accent fill")
	}
	return emblemMask{emblem, uint64(solidRed)}, nil
})

// rasterize averages the supersampled emblem and recolors its accent coverage.
func (src emblemMask) rasterize(size int, rgb [3]byte) *image.NRGBA {
	frame := image.NewNRGBA(image.Rect(0, 0, size, size))
	bounds := src.Bounds()
	for y := range size {
		top, bottom := y*bounds.Dy()/size, (y+1)*bounds.Dy()/size
		for x := range size {
			left, right := x*bounds.Dx()/size, (x+1)*bounds.Dx()/size
			var red, opacity uint64
			for sy := top; sy < bottom; sy++ {
				pixel := sy*src.Stride + left*4
				for sx := left; sx < right; sx++ {
					a := uint64(src.Pix[pixel+3])
					red += uint64(src.Pix[pixel]) * a
					opacity += a
					pixel += 4
				}
			}
			if opacity == 0 {
				continue
			}
			coverage := min(red, opacity*src.solidRed)
			denominator := opacity * src.solidRed
			tint := func(channel byte) byte {
				return byte((coverage*uint64(channel) + denominator/2) / denominator)
			}
			samples := uint64((right - left) * (bottom - top))
			alpha := byte((opacity + samples/2) / samples)
			frame.SetNRGBA(x, y, color.NRGBA{R: tint(rgb[0]), G: tint(rgb[1]), B: tint(rgb[2]), A: alpha})
		}
	}
	return frame
}

// PNG renders one icon frame at a supported size.
func PNG(size int, accent string) ([]byte, error) {
	if !slices.Contains(Sizes[:], size) || !security.ValidThemeAccent(accent) {
		return nil, fmt.Errorf("invalid DataGrab icon size or accent: %dpx, %q", size, accent)
	}
	src, err := emblemSource()
	if err != nil {
		return nil, err
	}
	var rgb [3]byte
	_, _ = hex.Decode(rgb[:], []byte(accent[1:]))
	var raw bytes.Buffer
	if err := png.Encode(&raw, src.rasterize(size, rgb)); err != nil {
		return nil, err
	}
	return raw.Bytes(), nil
}

// ICO encodes all six PNG frames in a Windows icon directory.
func ICO(accent string) ([]byte, error) {
	const entrySize = 16
	raw := make([]byte, 6+entrySize*len(Sizes))
	binary.LittleEndian.PutUint16(raw[2:], 1)
	binary.LittleEndian.PutUint16(raw[4:], uint16(len(Sizes)))
	for i, size := range Sizes {
		frame, err := PNG(size, accent)
		if err != nil {
			return nil, err
		}
		entry := raw[6+i*entrySize:][:entrySize]
		entry[0], entry[1] = byte(size), byte(size) // 0 denotes 256px.
		binary.LittleEndian.PutUint16(entry[4:], 1)
		binary.LittleEndian.PutUint16(entry[6:], 32)
		binary.LittleEndian.PutUint32(entry[8:], uint32(len(frame)))
		binary.LittleEndian.PutUint32(entry[12:], uint32(len(raw)))
		raw = append(raw, frame...)
	}
	return raw, nil
}
