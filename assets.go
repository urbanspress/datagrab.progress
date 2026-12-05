package groxydesk

import (
	"embed"
	"io/fs"
)

//go:embed views public/grex public/desk/*.js public/desk/*.png public/desk/*.svg public/desk/fonts public/desk/desk.css public/desk/THIRD-PARTY-NOTICES.txt README.md CHANGELOG.md
var embeddedAssets embed.FS

// HelpText returns a bundled DataGrab help document.
func HelpText(changelog bool) string {
	name := "README.md"
	if changelog {
		name = "CHANGELOG.md"
	}
	body, _ := embeddedAssets.ReadFile(name)
	return string(body)
}

// ViewsFS returns the embedded Pure Grex JS v1.0.0 view templates subtree.
func ViewsFS() (fs.FS, error) {
	return fs.Sub(embeddedAssets, "views")
}

// PublicFS returns the embedded Pure Grex JS v1.0.0 static assets subtree.
func PublicFS() (fs.FS, error) {
	return fs.Sub(embeddedAssets, "public")
}
