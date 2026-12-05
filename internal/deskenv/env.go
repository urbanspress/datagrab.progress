// Package deskenv reads DataGrab settings under their current and legacy names.
// Removing it breaks compatibility for installations using GROXY_DESK settings.
package deskenv

import "os"

func Get(suffix string) string {
	if value, present := os.LookupEnv("GREX_DESK_" + suffix); present {
		return value
	}
	return os.Getenv("GROXY_DESK_" + suffix)
}
