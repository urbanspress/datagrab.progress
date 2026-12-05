package dbstudio

import (
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"groxy-desk/internal/security"
)

const (
	maxImageBytes   = 8 << 20
	maxGalleryBytes = 64 << 20
	maxGalleryFiles = 64
)

var imageTypes = map[string]string{
	".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif",
	".svg": "image/svg+xml", ".ico": "image/x-icon", ".webp": "image/webp",
}

type UploadedImage struct {
	Name   string `json:"name"`
	Size   int64  `json:"size"`
	Bytes  string `json:"byte_size"`
	SHA256 string `json:"sha256"`
	Path   string `json:"path"`
}

type UploadGallery struct {
	dir string
	mu  sync.Mutex
}

func NewUploadGallery(dir string) (*UploadGallery, error) {
	dir, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	resolved, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return nil, err
	}
	// Allow a redirected user-profile parent, but never an uploads link or junction.
	parent, err := filepath.EvalSymlinks(filepath.Dir(dir))
	if err != nil || !strings.EqualFold(resolved, filepath.Join(parent, filepath.Base(dir))) {
		return nil, security.NewError(security.CodeGrabE401, 403, "uploads folder must be a real directory", err)
	}
	return &UploadGallery{dir: resolved}, nil
}

var imageName = regexp.MustCompile(`^[\p{L}\p{N}][\p{L}\p{N}\p{M} _().-]*$`)
var windowsDevice = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$`)

func uploadImageType(name string) string {
	if len(name) > 180 || !imageName.MatchString(name) || strings.Contains(name, "..") ||
		windowsDevice.MatchString(strings.TrimSpace(strings.SplitN(name, ".", 2)[0])) {
		return ""
	}
	return imageTypes[strings.ToLower(filepath.Ext(name))]
}

func (g *UploadGallery) List() ([]UploadedImage, error) {
	return g.list(true)
}

func (g *UploadGallery) list(metadata bool) ([]UploadedImage, error) {
	entries, err := os.ReadDir(g.dir)
	if err != nil {
		return nil, err
	}
	result := make([]UploadedImage, 0)
	for _, entry := range entries {
		if uploadImageType(entry.Name()) == "" || !entry.Type().IsRegular() {
			continue
		}
		if info, err := entry.Info(); err == nil && info.Size() > 0 && info.Size() <= maxImageBytes {
			if metadata {
				data, _, err := g.Read(entry.Name())
				if err == nil {
					result = append(result, g.metadata(entry.Name(), data))
				}
			} else {
				result = append(result, UploadedImage{Name: entry.Name(), Size: info.Size()})
			}
		}
	}
	return result, nil
}

func (g *UploadGallery) metadata(name string, data []byte) UploadedImage {
	size := int64(len(data))
	return UploadedImage{Name: name, Size: size, Bytes: strconv.FormatInt(size, 10), SHA256: security.SHA256Hex(data), Path: filepath.Join(g.dir, name)}
}

func (g *UploadGallery) Read(name string) ([]byte, string, error) {
	mime := uploadImageType(name)
	if mime == "" {
		return nil, "", badUploadName()
	}
	root, err := os.OpenRoot(g.dir)
	if err != nil {
		return nil, "", err
	}
	defer root.Close()
	info, err := root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() {
		return nil, "", security.NewError(security.CodeDeskE101, 404, "image not found", nil)
	}
	file, err := root.Open(name)
	if err != nil {
		return nil, "", err
	}
	defer file.Close()
	data, err := boundedImage(file)
	if err == nil {
		err = validateImage(data, mime)
	}
	return data, mime, err
}

func (g *UploadGallery) Delete(ctx context.Context, name string) error {
	if uploadImageType(name) == "" {
		return badUploadName()
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	unlock, err := security.LockState(ctx, g.dir)
	if err != nil {
		return err
	}
	defer unlock()
	dest := filepath.Join(g.dir, name)
	info, err := os.Lstat(dest)
	if err != nil || !info.Mode().IsRegular() {
		return security.NewError(security.CodeDeskE101, 404, "image not found", nil)
	}
	return os.Remove(dest)
}

func (g *UploadGallery) Add(ctx context.Context, name string, source io.Reader) (UploadedImage, error) {
	mime := uploadImageType(name)
	if mime == "" {
		return UploadedImage{}, badUploadName()
	}
	data, err := boundedImage(source)
	if err != nil {
		return UploadedImage{}, err
	}
	if err := validateImage(data, mime); err != nil {
		return UploadedImage{}, err
	}
	return g.save(ctx, name, data)
}

func (g *UploadGallery) save(ctx context.Context, name string, data []byte) (UploadedImage, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	unlock, err := security.LockState(ctx, g.dir)
	if err != nil {
		return UploadedImage{}, err
	}
	defer unlock()
	files, err := g.list(false)
	if err != nil {
		return UploadedImage{}, err
	}
	size := int64(len(data))
	for _, file := range files {
		size += file.Size
	}
	if size > maxGalleryBytes || len(files) >= maxGalleryFiles {
		return UploadedImage{}, invalidImport("uploads gallery is full", nil)
	}
	if err := ctx.Err(); err != nil {
		return UploadedImage{}, err
	}
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	for i := 1; i <= maxGalleryFiles+1; i++ {
		dest := filepath.Join(g.dir, name)
		_, err := os.Lstat(dest)
		if errors.Is(err, os.ErrNotExist) {
			if err := security.WriteFileAtomic(dest, data, 0o600); err != nil {
				return UploadedImage{}, err
			}
			return g.metadata(name, data), nil
		}
		if err != nil {
			return UploadedImage{}, err
		}
		name = fmt.Sprintf("%s (%d)%s", base, i+1, ext)
		if uploadImageType(name) == "" {
			return UploadedImage{}, badUploadName()
		}
	}
	return UploadedImage{}, security.NewError(security.CodeDeskE409, 409, "image name is in use", nil)
}

func badUploadName() error {
	return security.NewError(security.CodeGrabE401, 422, "choose a local image name ending in JPG, JPEG, PNG, GIF, SVG, ICO, or WebP", nil)
}

func boundedImage(source io.Reader) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(source, maxImageBytes+1))
	if err != nil || len(data) == 0 || len(data) > maxImageBytes {
		return nil, invalidImport("choose an image up to 8 MB", err)
	}
	return data, nil
}

func validateImage(data []byte, mime string) error {
	if mime == "image/svg+xml" {
		return validateUploadSVG(data)
	}
	detected := http.DetectContentType(data)
	if detected == mime || (mime == "image/x-icon" && detected == "image/vnd.microsoft.icon") {
		return nil
	}
	return invalidImport("image contents do not match the file extension", nil)
}

const svgNamespace = "http://www.w3.org/2000/svg"

var localSVGReference = regexp.MustCompile(`^#[\w.:-]+$`)
var localSVGPaint = regexp.MustCompile(`(?i)^url\(\s*#[\w.:-]+\s*\)$`)

func validateUploadSVG(data []byte) error {
	decoder := xml.NewDecoder(bytes.NewReader(data))
	depth, sawRoot := 0, false
	invalid := invalidImport("choose a self-contained SVG image", nil)
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			if depth == 0 && sawRoot {
				return nil
			}
			return invalid
		}
		if err != nil {
			return invalid
		}
		switch item := token.(type) {
		case xml.Directive:
			return invalid
		case xml.ProcInst:
			if item.Target != "xml" || sawRoot {
				return invalid
			}
		case xml.StartElement:
			if item.Name.Space != svgNamespace || depth >= 64 ||
				(depth == 0 && (sawRoot || item.Name.Local != "svg")) {
				return invalid
			}
			switch item.Name.Local {
			case "svg", "g", "defs", "symbol", "use", "title", "desc", "path", "circle", "ellipse",
				"rect", "polygon", "polyline", "line", "text", "tspan", "linearGradient", "radialGradient",
				"stop", "pattern", "clipPath", "mask", "filter", "feGaussianBlur", "feOffset",
				"feColorMatrix", "feBlend", "feComposite", "feDropShadow", "feMerge", "feMergeNode", "feFlood":
			default:
				return invalid
			}
			for _, attr := range item.Attr {
				name := strings.ToLower(attr.Name.Local)
				value := strings.TrimSpace(attr.Value)
				lower := strings.ToLower(value)
				if strings.HasPrefix(name, "on") || name == "style" || name == "src" || name == "base" ||
					(name == "href" && !localSVGReference.MatchString(value)) || strings.Contains(value, "\\") ||
					strings.Contains(lower, "@import") || (strings.Contains(lower, "url(") && !localSVGPaint.MatchString(value)) {
					return invalid
				}
			}
			sawRoot = true
			depth++
		case xml.EndElement:
			depth--
		case xml.CharData:
			if depth == 0 && len(bytes.TrimSpace(item)) > 0 {
				return invalid
			}
		}
	}
}

func (g *UploadGallery) ImportURL(ctx context.Context, raw string) (UploadedImage, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if len(raw) > 4096 {
		return UploadedImage{}, invalidImport("image URL is too long", nil)
	}
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return UploadedImage{}, invalidImport("enter a public image URL", nil)
	}
	for range 5 {
		origin, err := security.PublicImageOrigin(u)
		if err != nil {
			return UploadedImage{}, err
		}
		base, _ := url.Parse(origin.Identity())
		u.Host, u.Fragment = base.Host, ""
		next, image, err := g.fetchURL(ctx, origin, u)
		if next == nil || err != nil {
			return image, err
		}
		if u.Scheme == "https" && next.Scheme != "https" {
			return UploadedImage{}, invalidImport("image redirect must retain HTTPS", nil)
		}
		u = next
	}
	return UploadedImage{}, invalidImport("image URL redirected too many times", nil)
}

func (g *UploadGallery) fetchURL(ctx context.Context, origin security.ServiceOrigin, u *url.URL) (*url.URL, UploadedImage, error) {
	transport := origin.Transport()
	defer transport.CloseIdleConnections()
	client := http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, UploadedImage{}, invalidImport("enter a public image URL", nil)
	}
	req.Header.Set("Accept", "image/jpeg,image/png,image/gif,image/svg+xml,image/x-icon,image/webp")
	resp, err := client.Do(req)
	if err != nil {
		return nil, UploadedImage{}, invalidImport("could not fetch an image from the public URL", nil)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 && resp.StatusCode < 400 {
		next, err := resp.Location()
		return next, UploadedImage{}, err
	}
	if resp.StatusCode != http.StatusOK || resp.ContentLength > maxImageBytes {
		return nil, UploadedImage{}, invalidImport("the URL must return an image up to 8 MB", nil)
	}
	data, err := boundedImage(resp.Body)
	if err != nil {
		return nil, UploadedImage{}, err
	}
	name := path.Base(u.Path)
	mime := uploadImageType(name)
	if mime == "" {
		switch http.DetectContentType(data) {
		case "image/jpeg":
			name = "imported-image.jpg"
		case "image/png":
			name = "imported-image.png"
		case "image/gif":
			name = "imported-image.gif"
		case "image/x-icon", "image/vnd.microsoft.icon":
			name = "imported-image.ico"
		case "image/webp":
			name = "imported-image.webp"
		default:
			name = "imported-image.svg"
		}
		mime = uploadImageType(name)
	}
	if err := validateImage(data, mime); err != nil {
		return nil, UploadedImage{}, err
	}
	image, err := g.save(ctx, name, data)
	return nil, image, err
}
