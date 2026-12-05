package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
	"unsafe"

	"groxy-desk/internal/deskexec"
	"groxy-desk/internal/deskicon"
	"groxy-desk/internal/security"
	"groxy-desk/internal/server"

	"github.com/wailsapp/go-webview2/pkg/edge"
	"golang.org/x/sys/windows"
)

func TestThemedWindowIconSizes(t *testing.T) {
	icons, ok := createThemedIcons("#88c0d0")
	if !ok {
		t.Fatal("could not create the themed Windows icons")
	}
	defer icons.destroy()
	for i, size := range deskicon.Sizes {
		data, err := deskicon.PNG(size, "#88c0d0")
		if err != nil {
			t.Fatal(err)
		}
		frame, err := png.Decode(bytes.NewReader(data))
		if err != nil || icons[i] == 0 || frame.Bounds().Dx() != size || frame.Bounds().Dy() != size {
			t.Fatalf("missing %dpx frame", size)
		}
		if pixel := color.NRGBAModel.Convert(frame.At(size/2, size/8)); pixel != (color.NRGBA{R: 0x88, G: 0xc0, B: 0xd0, A: 255}) {
			t.Fatalf("%dpx accent pixel: %#v", size, pixel)
		}
		if _, _, _, alpha := frame.At(0, 0).RGBA(); alpha != 0 {
			t.Fatalf("%dpx frame lost its transparent corners", size)
		}
	}
}

func fixtureWindowIcons() [2]uintptr {
	var icons [2]uintptr
	enum := user32.NewProc("EnumThreadWindows")
	class := user32.NewProc("GetClassNameW")
	callback := windows.NewCallback(func(hwnd, _ uintptr) uintptr {
		var name [64]uint16
		class.Call(hwnd, uintptr(unsafe.Pointer(&name[0])), uintptr(len(name)))
		if windows.UTF16ToString(name[:]) != "GroxyDeskWebView2Class" {
			return 1
		}
		icons = iconsForWindow(hwnd)
		return 0
	})
	enum.Call(uintptr(windows.GetCurrentThreadId()), callback, 0)
	return icons
}

func iconsForWindow(hwnd uintptr) [2]uintptr {
	const wmGetIcon = 0x007f
	small, _, _ := procSendMessageW.Call(hwnd, wmGetIcon, iconSmall, 0)
	large, _, _ := procSendMessageW.Call(hwnd, wmGetIcon, iconBig, 0)
	return [2]uintptr{small, large}
}

func fixtureIconHasAccent(icon uintptr, accent string) bool {
	if icon == 0 {
		return false
	}
	const side = 32
	var rgb [3]byte
	_, _ = hex.Decode(rgb[:], []byte(accent[1:]))
	dc, _, _ := gdi32.NewProc("CreateCompatibleDC").Call(0)
	if dc == 0 {
		return false
	}
	defer gdi32.NewProc("DeleteDC").Call(dc)
	info := [10]uint32{40, side, ^uint32(side - 1), 32<<16 | 1}
	var pixels *[side * side][4]byte
	bitmap, _, _ := gdi32.NewProc("CreateDIBSection").Call(dc, uintptr(unsafe.Pointer(&info)), 0,
		uintptr(unsafe.Pointer(&pixels)), 0, 0)
	if bitmap == 0 {
		return false
	}
	defer procDeleteObject.Call(bitmap)
	selectObject := gdi32.NewProc("SelectObject")
	previous, _, _ := selectObject.Call(dc, bitmap)
	defer selectObject.Call(dc, previous)
	const diNormal = 3
	if drawn, _, _ := user32.NewProc("DrawIconEx").Call(dc, 0, 0, icon, side, side, 0, 0, diNormal); drawn == 0 {
		return false
	}
	gdi32.NewProc("GdiFlush").Call()
	for _, pixel := range pixels {
		if pixel[2] == rgb[0] && pixel[1] == rgb[1] && pixel[0] == rgb[2] {
			return true
		}
	}
	return false
}

func TestNativeWebView2Isolation(t *testing.T) {
	if os.Getenv("GROXY_DESK_TEST_WEBVIEW2") != "1" {
		t.Skip("set GROXY_DESK_TEST_WEBVIEW2=1 on an interactive Windows desktop with WebView2")
	}
	const (
		bearer = "desk-native-fixture-bearer"
		csrf   = "desk-native-fixture-csrf"
	)
	if base := os.Getenv("GROXY_DESK_TEST_WORKBENCH"); base != "" {
		root := os.Getenv("GROXY_DESK_TEST_WEBVIEW_ROOT")
		session := server.SessionCredentials{URL: base, BearerToken: bearer, CSRFToken: csrf}
		report := func(event string) {
			res, err := (&http.Client{Timeout: 2 * time.Second}).Get(base + "/signal/" + event)
			if err == nil {
				_ = res.Body.Close()
			}
		}
		controllers := 0
		defaultAccent, _ := security.DefaultThemeColors()
		newController := func() *edge.Chromium {
			controllers++
			if controllers == 1 {
				icons := fixtureWindowIcons()
				if !fixtureIconHasAccent(icons[0], defaultAccent) || !fixtureIconHasAccent(icons[1], defaultAccent) {
					t.Fatalf("WM_CREATE did not set both %s window icons before WebView2 initialization", defaultAccent)
				}
			}
			pane := edge.NewChromium()
			pane.AdditionalBrowserArgs = []string{
				"--ignore-certificate-errors-spki-list=" + os.Getenv("GROXY_DESK_TEST_WEBVIEW_PIN"),
			}
			if controllers == 2 {
				pane.MessageCallback = func(string, *edge.ICoreWebView2, *edge.ICoreWebView2WebMessageReceivedEventArgs) {
					report("research-message-dispatched")
				}
				pane.NavigationCompletedCallback = func(view *edge.ICoreWebView2, _ *edge.ICoreWebView2NavigationCompletedEventArgs) {
					source, _ := view.GetSource()
					if !strings.HasPrefix(source, "https://localhost:") {
						return
					}
					settings, err := pane.GetSettings()
					if err != nil {
						report("research-settings-unavailable")
						return
					}
					defer settings.Release()
					messages, msgErr := settings.GetIsWebMessageEnabled()
					objects, objErr := settings.GetAreHostObjectsAllowed()
					if messages || objects || msgErr != nil || objErr != nil {
						report("research-settings-invalid")
						return
					}
					report("research-settings-verified")
				}
			}
			return pane
		}
		var startupIcons, spreadsheetIcons [2]uintptr
		var windowRequests int
		if err := launchWebViewWindowWithController(session, filepath.Join(root, "state"), root, false, newController, func() error {
			windowRequests++
			current := fixtureWindowIcons()
			if current[0] == 0 || current[1] == 0 {
				report("missing-native-window-icon")
				return nil
			}
			checkPair := func(icons [2]uintptr, expected string) bool {
				return fixtureIconHasAccent(icons[0], expected) && fixtureIconHasAccent(icons[1], expected)
			}
			detachedIcons := func() (icons [2]uintptr) {
				windowHandlers.Range(func(key, _ any) bool {
					candidate := iconsForWindow(key.(uintptr))
					if candidate != current {
						icons = candidate
						return false
					}
					return true
				})
				return icons
			}
			switch windowRequests {
			case 1:
				startupIcons = current
				report("new-window-requested")
			case 2:
				if current[0] != startupIcons[0] && current[1] != startupIcons[1] && checkPair(current, "#88c0d0") {
					report("live-native-icon-updated")
				} else {
					report("native-icon-did-not-update")
				}
			case 3:
				spreadsheetIcons = detachedIcons()
				if !checkPair(spreadsheetIcons, "#88c0d0") {
					report("detached-icon-did-not-inherit-theme")
				}
			case 4:
				deadline := time.Now().Add(2 * time.Second)
				for time.Now().Before(deadline) && checkPair(current, "#d98a4e") {
					next := detachedIcons()
					if next[0] != spreadsheetIcons[0] && next[1] != spreadsheetIcons[1] && checkPair(next, "#d98a4e") {
						report("live-detached-icon-updated")
						return nil
					}
					time.Sleep(15 * time.Millisecond)
				}
				report("detached-icon-did-not-update")
			}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		return
	}

	events := make(chan string, 32)
	var loaded, spreadsheetReady, spreadsheetThemeUpdated atomic.Bool
	send := func(event string) {
		select {
		case events <- event:
		default:
		}
	}
	tls := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.Host, "localhost:") || r.URL.Path == "/invalid-command" {
			send("blocked HTTPS request: " + r.Host + r.URL.Path + " (" + r.Header.Get("Sec-Fetch-Dest") + ")")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.Header.Get("Authorization") != "" || r.Header.Get("X-CSRF-Token") != "" {
			send("research received workbench credentials")
		}
		switch r.URL.Path {
		case "/":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			fmt.Fprint(w, `<!doctype html><meta charset="utf-8"><p id="selection">Research fixture</p>
<script>
const report = name => fetch('/signal/' + name);
try {
  window.chrome?.webview?.addEventListener('message', () => report('research-received-host-message'));
  window.chrome?.webview?.postMessage(JSON.stringify({type:'groxy-desk-ready'}));
} catch {}
const selection = document.createRange();
selection.selectNodeContents(document.getElementById('selection'));
window.getSelection().addRange(selection);
const blocked = location.href.replace('localhost', '127.0.0.1');
window.open(blocked + 'popup', '_blank');
const frame = document.createElement('iframe');
frame.src = blocked + 'research-frame';
document.body.append(frame);
const image = document.createElement('img');
image.addEventListener('error', () => report('research-loaded'), { once: true });
image.src = blocked + 'image';
document.body.append(image);
</script>`)
		case "/redirect":
			http.Redirect(w, r, "https://"+strings.Replace(r.Host, "localhost", "127.0.0.1", 1)+"/redirect-target", http.StatusFound)
			send("same-origin redirect requested")
		case "/signal/research-loaded":
			loaded.Store(true)
			send("research loaded")
		case "/signal/research-received-host-message":
			send(r.URL.Path)
		}
	}))
	defer tls.Close()
	research := strings.Replace(tls.URL, "127.0.0.1", "localhost", 1)
	blocked := tls.URL
	researchURL, blockedURL := jsTestString(research), jsTestString(blocked)
	workbench := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			if r.URL.RawQuery != "" {
				if r.URL.RawQuery != "detached=1&conn=fixture&db=library&table=books" {
					send("unexpected detached spreadsheet URL")
					return
				}
				fmt.Fprintf(w, `<!doctype html><meta charset="utf-8"><p>Spreadsheet fixture</p>
<script>
const post = payload => chrome.webview.postMessage(JSON.stringify(payload));
chrome.webview.addEventListener('message', async event => {
  const result = JSON.parse(event.data);
  if (result.type !== 'groxy-desk-session') return;
  const table = result.spreadsheet;
  if (result.bearer_token !== %s || result.csrf_token !== %s ||
      table?.conn !== 'fixture' || table?.db !== 'library' || table?.table !== 'books' ||
      table?.schema !== 'public' || table?.tunnel !== 'active-tunnel') return;
  await fetch('/signal/spreadsheet-session');
  while ((await fetch('/spreadsheet-theme-updated')).status !== 204) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  post({type:'win_redock_table'});
});
post({type:'groxy-desk-ready'});
</script>`, jsTestString(bearer), jsTestString(csrf))
				return
			}
			fmt.Fprintf(w, `<!doctype html><meta charset="utf-8"><p>Workbench fixture</p>
<script>
const report = name => fetch('/signal/' + name);
const post = payload => chrome.webview.postMessage(JSON.stringify(payload));
async function reportViewport(name, width, height) {
  const deadline = performance.now() + 3000;
  while (Math.abs(innerWidth - width) > 1 || Math.abs(innerHeight - height) > 1) {
    if (performance.now() > deadline) {
      await report(name + '-invalid-' + innerWidth + 'x' + innerHeight + '-expected-' + width + 'x' + height);
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  await report(name);
}
let receivedSession = false;
const fullscreenModes = [1, 2, 0, 1, 0, 1, 2, 0];
let fullscreenStep = 0;
chrome.webview.addEventListener('message', async event => {
  const result = JSON.parse(event.data);
  if (result.type === 'groxy-desk-session' && !receivedSession) {
    receivedSession = true;
    if (result.bearer_token !== %s || result.csrf_token !== %s) return;
    report('workbench-session');
    post({type:'win_toggle_fullscreen'});
  } else if (result.type === 'groxy-window-state' && fullscreenStep < fullscreenModes.length) {
    if (fullscreenStep === 0 && result.fullscreenMode === 0) return;
    const mode = fullscreenModes[fullscreenStep];
    if (result.fullscreenMode !== mode || result.fullscreen !== Boolean(mode) || !result.maximized ||
        result.fullscreenTransition !== (mode !== 2)) {
      await report('invalid-fullscreen-state-' + fullscreenStep + '-' + result.fullscreenMode);
      return;
    }
    fullscreenStep++;
    if (mode) await reportViewport(mode === 1 ? 'fullscreen-entered' : 'fullscreen-borderless', screen.width, screen.height);
    else await reportViewport(fullscreenStep === 3 ? 'fullscreen-restored' : 'fullscreen-escape-restored',
      screen.availWidth, screen.availHeight);
    if (fullscreenStep < fullscreenModes.length) {
      post({type:fullscreenStep === 4 || fullscreenStep === 7 ? 'win_exit_fullscreen' : 'win_toggle_fullscreen'});
      return;
    }
    post({type:'win_new_window'});
    post({type:'win_theme_accent', accent:'#88c0d0'});
    post({type:'win_new_window'});
    post({type:'win_undock_table', spreadsheet:{conn:'fixture',db:'library',table:'books',schema:'public',tunnel:'active-tunnel'}});
    while ((await fetch('/spreadsheet-ready')).status !== 204) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    post({type:'win_new_window'});
    post({type:'win_theme_accent', accent:'#d98a4e'});
    post({type:'win_new_window'});
  } else if (result.type === 'groxy-table-redocked' && result.spreadsheet?.table === 'books') {
    await report('spreadsheet-redocked');
    post({type:'groxy-help-documentation'});
  } else if (result.type === 'groxy-menu-text' && result.title === 'Documentation' && result.text.includes('DataGrab')) {
    report('bundled-documentation');
    post({type:'groxy-browser-open', url:%s, script:'window.deskFixtureUnexpected = true'});
    post({type:'groxy-browser-open', url:%s});
  } else if (result.type === 'groxy-browser-status' && result.message.includes('GRAB-E402')) {
    report('origin-rejected');
    post({type:'groxy-browser-open', url:%s});
  } else if (result.type === 'groxy-browser-selection' && result.text === 'Research fixture') {
    report('fixed-capture');
    post({type:'groxy-browser-open', url:%s + '/redirect'});
    const frame = document.createElement('iframe');
    frame.src = '/frame';
    document.body.append(frame);
    location.assign(%s + '/workbench-top');
  }
});
post({type:'groxy-desk-ready'});
const poll = setInterval(async () => {
  if ((await fetch('/capture-ready')).status !== 204) return;
  clearInterval(poll);
  post({type:'groxy-browser-capture'});
}, 250);
</script>`, jsTestString(bearer), jsTestString(csrf), jsTestString(research+"/invalid-command"), blockedURL, researchURL, researchURL, blockedURL)
		case "/capture-ready":
			// The browser fixture's origin and page must be established before
			// the workbench requests the fixed selection operation.
			if !loaded.Load() {
				w.WriteHeader(http.StatusTooEarly)
				return
			}
			w.WriteHeader(http.StatusNoContent)
		case "/frame":
			send("workbench child frame received a request")
		case "/signal/spreadsheet-session":
			spreadsheetReady.Store(true)
			send("spreadsheet-session")
			w.WriteHeader(http.StatusNoContent)
		case "/signal/live-detached-icon-updated":
			spreadsheetThemeUpdated.Store(true)
			send("live-detached-icon-updated")
			w.WriteHeader(http.StatusNoContent)
		case "/spreadsheet-ready", "/spreadsheet-theme-updated":
			if r.URL.Path == "/spreadsheet-ready" && spreadsheetReady.Load() ||
				r.URL.Path == "/spreadsheet-theme-updated" && spreadsheetThemeUpdated.Load() {
				w.WriteHeader(http.StatusNoContent)
			} else {
				w.WriteHeader(http.StatusTooEarly)
			}
		case "/favicon.ico":
			w.WriteHeader(http.StatusNoContent)
		default:
			send(strings.TrimPrefix(r.URL.Path, "/signal/"))
			w.WriteHeader(http.StatusNoContent)
		}
	}))
	defer workbench.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 35*time.Second)
	defer cancel()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	root, err := os.MkdirTemp("", "groxy-desk-webview-test-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		var err error
		for range 30 {
			if err = os.RemoveAll(root); err == nil {
				return
			}
			time.Sleep(200 * time.Millisecond)
		}
		t.Errorf("remove native test profiles: %v", err)
	})
	cmd := deskexec.CommandContext(ctx, exe, "-test.run=^TestNativeWebView2Isolation$", "-test.v")
	pin := sha256.Sum256(tls.Certificate().RawSubjectPublicKeyInfo)
	cmd.Env = append(os.Environ(),
		"GROXY_DESK_TEST_WORKBENCH="+workbench.URL,
		"GROXY_DESK_TEST_WEBVIEW_ROOT="+root,
		"GROXY_DESK_BROWSER_ORIGINS="+research,
		"GROXY_DESK_CMS_ORIGIN=",
		"GROXY_DESK_TEST_WEBVIEW_PIN="+base64.StdEncoding.EncodeToString(pin[:]),
		"WEBVIEW2_USER_DATA_FOLDER="+filepath.Join(root, "inherited-profile"),
	)
	finished := make(chan string, 1)
	go func() {
		out, err := cmd.CombinedOutput()
		finished <- fmt.Sprintf("%v\n%s", err, out)
	}()
	defer func() {
		cancel()
		if finished != nil {
			result := <-finished
			if t.Failed() {
				t.Log(result)
			}
		}
	}()
	seen := map[string]bool{}
	const requiredEvents = 16
	for len(seen) < requiredEvents {
		select {
		case event := <-events:
			switch event {
			case "workbench-session", "fullscreen-entered", "fullscreen-borderless", "fullscreen-restored", "fullscreen-escape-restored",
				"new-window-requested", "spreadsheet-session", "spreadsheet-redocked",
				"bundled-documentation", "origin-rejected", "research loaded", "fixed-capture", "same-origin redirect requested", "research-settings-verified",
				"live-native-icon-updated", "live-detached-icon-updated":
				seen[event] = true
			default:
				t.Fatalf("unexpected native event %q", event)
			}
		case result := <-finished:
			finished = nil
			t.Fatalf("launcher exited after %v: %s", seen, result)
		case <-ctx.Done():
			t.Fatalf("timed out waiting for native WebView2 events: %v", seen)
		}
	}

	for _, profile := range []string{"webview2-profile", "webview2-research-profile"} {
		if info, err := os.Stat(filepath.Join(root, "state", profile)); err != nil || !info.IsDir() {
			t.Fatalf("isolated WebView2 profile %s is missing: %v", profile, err)
		}
	}
	if _, err := os.Stat(filepath.Join(root, "inherited-profile")); !os.IsNotExist(err) {
		t.Fatalf("inherited WebView2 profile was not ignored: %v", err)
	}

	timer := time.NewTimer(time.Second)
	defer timer.Stop()
	for {
		select {
		case event := <-events:
			if event != "research-settings-verified" {
				t.Fatalf("unexpected native event after isolation checks: %q", event)
			}
		case <-timer.C:
			return
		}
	}
}

func jsTestString(text string) string {
	value, _ := json.Marshal(text)
	return string(value)
}
