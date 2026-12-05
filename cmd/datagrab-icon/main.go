// datagrab-icon generates the canonical Windows installer and launcher artwork.
package main

import (
	"crypto/sha256"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"

	groxydesk "groxy-desk"
	"groxy-desk/internal/deskicon"
	"groxy-desk/internal/security"
)

func main() {
	output := flag.String("out", "", "Destination .ico file")
	version := flag.String("version", groxydesk.Version, "Version for the Windows taskbar identity")
	flag.Parse()
	if *output == "" {
		log.Fatal("-out is required")
	}
	accent, _ := security.DefaultThemeColors()
	ico, err := deskicon.ICO(accent)
	if err != nil {
		log.Fatal(err)
	}
	if err := os.WriteFile(*output, ico, 0o644); err != nil {
		log.Fatal(err)
	}
	digest := sha256.Sum256(ico)
	metadata := struct {
		DefaultInstallTheme string `json:"default_install_theme"`
		Accent              string `json:"accent"`
		AppUserModelID      string `json:"app_user_model_id"`
		ShortcutIconDigest  string `json:"shortcut_icon_digest"`
		ResourceID          int    `json:"resource_id"`
	}{
		DefaultInstallTheme: security.DefaultThemePalette,
		Accent:              accent,
		AppUserModelID:      deskicon.AppUserModelID(*version),
		ShortcutIconDigest:  fmt.Sprintf("%x", digest[:8]),
		ResourceID:          deskicon.ResourceID,
	}
	if err := json.NewEncoder(os.Stdout).Encode(metadata); err != nil {
		log.Fatal(err)
	}
}
