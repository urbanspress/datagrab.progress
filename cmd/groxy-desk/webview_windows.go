//go:build windows

package main

import (
	"groxy-desk/internal/deskenv"

	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	groxydesk "groxy-desk"
	"groxy-desk/internal/deskicon"
	"groxy-desk/internal/security"
	"groxy-desk/internal/server"
	"groxy-desk/internal/workspace"

	"github.com/wailsapp/go-webview2/pkg/edge"
	"golang.org/x/sys/windows"
)

var (
	user32                = windows.NewLazySystemDLL("user32.dll")
	gdi32                 = windows.NewLazySystemDLL("gdi32.dll")
	dwmapi                = windows.NewLazySystemDLL("dwmapi.dll")
	procDwmSetWindowAttr  = dwmapi.NewProc("DwmSetWindowAttribute")
	procCreateSolidBrush  = gdi32.NewProc("CreateSolidBrush")
	procDeleteObject      = gdi32.NewProc("DeleteObject")
	procSetClassLongPtrW  = user32.NewProc("SetClassLongPtrW")
	kernel32              = windows.NewLazySystemDLL("kernel32.dll")
	ole32                 = windows.NewLazySystemDLL("ole32.dll")
	procGetModuleHandleW  = kernel32.NewProc("GetModuleHandleW")
	procRegisterClassExW  = user32.NewProc("RegisterClassExW")
	procUnregisterClassW  = user32.NewProc("UnregisterClassW")
	procCreateWindowExW   = user32.NewProc("CreateWindowExW")
	procDestroyWindow     = user32.NewProc("DestroyWindow")
	procDefWindowProcW    = user32.NewProc("DefWindowProcW")
	procShowWindow        = user32.NewProc("ShowWindow")
	procUpdateWindow      = user32.NewProc("UpdateWindow")
	procIsIconic          = user32.NewProc("IsIconic")
	procSetForeground     = user32.NewProc("SetForegroundWindow")
	procGetMessageW       = user32.NewProc("GetMessageW")
	procTranslateMessage  = user32.NewProc("TranslateMessage")
	procDispatchMessageW  = user32.NewProc("DispatchMessageW")
	procPostQuitMessage   = user32.NewProc("PostQuitMessage")
	procLoadCursorW       = user32.NewProc("LoadCursorW")
	procLoadImageW        = user32.NewProc("LoadImageW")
	procDestroyIcon       = user32.NewProc("DestroyIcon")
	procGetSystemMetrics  = user32.NewProc("GetSystemMetrics")
	procSendMessageW      = user32.NewProc("SendMessageW")
	procCoInitializeEx    = ole32.NewProc("CoInitializeEx")
	procCoUninitialize    = ole32.NewProc("CoUninitialize")
	procSetAppUserModelID = windows.NewLazySystemDLL("shell32.dll").NewProc("SetCurrentProcessExplicitAppUserModelID")
)

const (
	csHRedraw           = 0x0002
	csVRedraw           = 0x0001
	wsVisible           = 0x10000000
	wsCaption           = 0x00c00000
	cwUseDefault        = ^uintptr(0x7fffffff)
	swShowNormal        = 1
	swShowMaximized     = 3
	wmCreate            = 0x0001
	wmDestroy           = 0x0002
	wmSize              = 0x0005
	idcArrow            = 32512
	coinitApt           = 0x2
	deskIconID          = deskicon.ResourceID
	imageIcon           = 1
	wmSetIcon           = 0x0080
	iconSmall           = 0
	iconBig             = 1
	smCXIcon            = 11
	smCYIcon            = 12
	smCXSmIcon          = 49
	smCYSmIcon          = 50
	wmSpreadsheetClosed = 0x8001 // WM_APP + 1
	wmSpreadsheetTheme  = 0x8002 // WM_APP + 2
)

var (
	webViewProfileLock sync.Mutex
	windowHandlers     sync.Map // HWND -> handler on that window's UI thread
	windowStartupIcons sync.Map // thread ID -> icons for synchronous CreateWindowExW
	desktopWndProc     = syscall.NewCallback(func(hwnd uintptr, msg uint32, wParam, lParam uintptr) uintptr {
		if msg == wmCreate {
			if icons, ok := windowStartupIcons.LoadAndDelete(windows.GetCurrentThreadId()); ok {
				icons.(windowIconPair).apply(hwnd)
			}
		}
		if handler, ok := windowHandlers.Load(hwnd); ok {
			return handler.(func(uintptr, uint32, uintptr, uintptr) uintptr)(hwnd, msg, wParam, lParam)
		}
		result, _, _ := procDefWindowProcW.Call(hwnd, uintptr(msg), wParam, lParam)
		return result
	})
)

type windowIconPair struct{ small, large uintptr }

func (icons windowIconPair) apply(hwnd uintptr) {
	if icons.small != 0 {
		procSendMessageW.Call(hwnd, wmSetIcon, iconSmall, icons.small)
	}
	if icons.large != 0 {
		procSendMessageW.Call(hwnd, wmSetIcon, iconBig, icons.large)
	}
}

type detachedPane struct {
	spreadsheetWindow
	id     uintptr
	redock bool
	theme  *spreadsheetIconTheme
}

// Each spreadsheet window owns its icon handles on its own UI thread.
// The owner tracks which windows need to recreate their handles.
type spreadsheetIconTheme struct {
	sync.Mutex
	accent  string
	windows map[uintptr]struct{}
}

func (theme *spreadsheetIconTheme) update(accent string) {
	theme.Lock()
	defer theme.Unlock()
	theme.accent = accent
	for hwnd := range theme.windows {
		procPostMessageW.Call(hwnd, wmSpreadsheetTheme, 0, 0)
	}
}

type wndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type point struct {
	x int32
	y int32
}

type winMsg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      point
}

func loadDeskIcon(instance, widthMetric, heightMetric uintptr) uintptr {
	width, _, _ := procGetSystemMetrics.Call(widthMetric)
	height, _, _ := procGetSystemMetrics.Call(heightMetric)
	// Load each size separately. The shared cache can return the first size loaded.
	icon, _, _ := procLoadImageW.Call(instance, deskIconID, imageIcon, width, height, 0)
	return icon
}

var desktopProfilePrefix = "desktop-state-" + groxydesk.Version + "-"

func processExited(pid uint32) bool {
	handle, err := windows.OpenProcess(windows.SYNCHRONIZE, false, pid)
	if err != nil {
		// Access denied is not evidence that the process has exited.
		return errors.Is(err, windows.ERROR_INVALID_PARAMETER)
	}
	defer windows.CloseHandle(handle)
	status, err := windows.WaitForSingleObject(handle, 0)
	return err == nil && status == windows.WAIT_OBJECT_0
}

func prepareDesktopProfile(root string) (string, error) {
	root, err := filepath.Abs(root)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(root, 0o700); err != nil {
		return "", err
	}
	root, err = filepath.EvalSymlinks(root)
	if err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	unlock, err := security.LockState(ctx, root)
	if err != nil {
		return "", err
	}
	defer unlock()
	entries, err := os.ReadDir(root)
	if err != nil {
		return "", err
	}
	for _, entry := range entries {
		suffix, matches := strings.CutPrefix(entry.Name(), desktopProfilePrefix)
		pid, parseErr := strconv.ParseUint(suffix, 10, 32)
		if !matches || !entry.IsDir() || parseErr != nil || pid == 0 || strconv.FormatUint(pid, 10) != suffix {
			continue
		}
		if processExited(uint32(pid)) {
			path := filepath.Join(root, entry.Name())
			if resolved, err := filepath.EvalSymlinks(path); err == nil && strings.EqualFold(resolved, path) {
				_ = os.RemoveAll(path)
			}
		}
	}
	profile := filepath.Join(root, desktopProfilePrefix+strconv.Itoa(os.Getpid()))
	if err := os.Mkdir(profile, 0o700); err != nil {
		return "", fmt.Errorf("create isolated desktop profile: %w", err)
	}
	return profile, nil
}

func spawnDesktopWindow(args []string) error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(executable, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{
		CreationFlags: windows.DETACHED_PROCESS | windows.CREATE_NEW_PROCESS_GROUP,
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	_ = cmd.Process.Release()
	return nil
}

func launchWebViewWindow(sess server.SessionCredentials, profileDir, workspaceDir string, debug bool, newWindow func() error) error {
	appID, err := windows.UTF16PtrFromString(deskicon.AppUserModelID(groxydesk.Version))
	if err != nil {
		return err
	}
	result, _, _ := procSetAppUserModelID.Call(uintptr(unsafe.Pointer(appID)))
	runtime.KeepAlive(appID)
	if int32(result) < 0 {
		return fmt.Errorf("set DataGrab taskbar identity: HRESULT %#x", uint32(result))
	}
	return launchWebViewWindowWithController(sess, profileDir, workspaceDir, debug, edge.NewChromium, newWindow)
}

func launchWebViewWindowWithController(sess server.SessionCredentials, profileDir, workspaceDir string, debug bool, newController func() *edge.Chromium, newWindow func() error) error {
	return launchDesktopPane(sess, profileDir, workspaceDir, debug, newController, newWindow, nil)
}

func launchDesktopPane(sess server.SessionCredentials, profileDir, workspaceDir string, debug bool, newController func() *edge.Chromium, newWindow func() error, detached *detachedPane) error {
	files, err := workspace.NewManager(workspaceDir, "", "", nil)
	if err != nil {
		return err
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	const perMonitorAwareV2 = ^uintptr(3) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
	if previous, _, _ := procSetThreadDpiAwarenessContext.Call(perMonitorAwareV2); previous != 0 {
		defer procSetThreadDpiAwarenessContext.Call(previous)
	}

	_, _, _ = procCoInitializeEx.Call(0, coinitApt)
	defer func() {
		_, _, _ = procCoUninitialize.Call()
	}()

	class := "GroxyDeskWebView2Class"
	if detached != nil {
		class += "Spreadsheet" + strconv.FormatUint(uint64(detached.id), 10)
	}
	className, err := windows.UTF16PtrFromString(class)
	if err != nil {
		return err
	}
	titleText := "DataGrab " + groxydesk.Version
	startURL := sess.URL + "/"
	style, show, winWidth, winHeight := uintptr(workbenchStyle), uintptr(swShowMaximized), uintptr(1360), uintptr(860)
	allowsNavigation := func(raw string) bool { return trustedWorkbenchSource(raw, sess.URL) }
	if detached != nil {
		titleText += " — " + detached.Table
		startURL = detached.address(sess.URL)
		allowsNavigation = func(raw string) bool { return raw == startURL }
		style, show, winWidth, winHeight = wsCaption|wsThickFrame|wsSysMenu|wsMinimizeBox|wsMaximizeBox|wsClipChildren, swShowNormal, 1080, 740
	}
	title, err := windows.UTF16PtrFromString(titleText)
	if err != nil {
		return err
	}

	hInst, _, _ := procGetModuleHandleW.Call(0)
	hCursor, _, _ := procLoadCursorW.Call(0, uintptr(idcArrow))
	smallIcon := loadDeskIcon(hInst, smCXSmIcon, smCYSmIcon)
	if smallIcon != 0 {
		defer procDestroyIcon.Call(smallIcon)
	}
	largeIcon := loadDeskIcon(hInst, smCXIcon, smCYIcon)
	if largeIcon != 0 {
		defer procDestroyIcon.Call(largeIcon)
	}
	var windowIcons themedIcons
	defer func() { windowIcons.destroy() }()
	var windowAccent string

	var chromium, research *edge.Chromium
	var researchPane uintptr
	var windowStateChanged func()
	var spreadsheetClosed func(uintptr, uintptr)
	var applyWindowAccent func(string)
	var fullscreenPlacement *fullscreenState
	const (
		fullscreenNormal = iota
		fullscreenWithTitlebar
		fullscreenBorderless
	)
	fullscreenMode := fullscreenNormal
	var fullscreenTransition bool
	var windowBackground [3]byte
	var hwnd uintptr
	const dwmImmersiveDarkMode = 20
	const dwmBorderColor = 34
	const dwmCaptionColor = 35
	const dwmColorNone = 0xfffffffe
	setDWMAttribute := func(attribute uintptr, value uint32) {
		procDwmSetWindowAttr.Call(hwnd, attribute, uintptr(unsafe.Pointer(&value)), unsafe.Sizeof(value))
	}
	colorRef := func(rgb [3]byte) uint32 { return uint32(rgb[0]) | uint32(rgb[1])<<8 | uint32(rgb[2])<<16 }
	paintWindowFrame := func(rgb [3]byte) {
		brightness := 299*uint32(rgb[0]) + 587*uint32(rgb[1]) + 114*uint32(rgb[2])
		var dark uint32
		if brightness < 128000 {
			dark = 1
		}
		setDWMAttribute(dwmImmersiveDarkMode, dark)
		setDWMAttribute(dwmCaptionColor, colorRef(rgb))
		if fullscreenPlacement == nil {
			setDWMAttribute(dwmBorderColor, colorRef(rgb))
		}
	}
	setWindowBackground := func(background string) {
		if !security.ValidThemeAccent(background) {
			return
		}
		var rgb [3]byte
		_, _ = hex.Decode(rgb[:], []byte(background[1:]))
		if rgb == windowBackground {
			return
		}
		if brush, _, _ := procCreateSolidBrush.Call(uintptr(colorRef(rgb))); brush != 0 {
			const backgroundIndex = ^uintptr(9) // GCLP_HBRBACKGROUND (-10)
			if prior, _, _ := procSetClassLongPtrW.Call(hwnd, backgroundIndex, brush); prior != 0 {
				procDeleteObject.Call(prior)
			} else {
				procDeleteObject.Call(brush)
			}
		}
		windowBackground = rgb
		paintWindowFrame(rgb)
		if chromium != nil {
			chromium.SetBackgroundColour(rgb[0], rgb[1], rgb[2], 255)
		}
	}
	startupAccent, defaultBackground := security.DefaultThemeColors()
	if security.ValidThemeAccent(sess.ThemeAccent) {
		startupAccent = sess.ThemeAccent
	}
	spreadsheetTheme := &spreadsheetIconTheme{accent: startupAccent, windows: make(map[uintptr]struct{})}
	shownIcons := windowIconPair{small: smallIcon, large: largeIcon}
	if icons, ok := createThemedIcons(startupAccent); ok {
		windowIcons, windowAccent = icons, startupAccent
		shownIcons = windowIconPair{icons.closest(smCXSmIcon), icons.closest(smCXIcon)}
	}
	background := sess.ThemeBackground
	if !security.ValidThemeAccent(background) {
		background = defaultBackground
	}
	_, _ = hex.Decode(windowBackground[:], []byte(background[1:]))
	width := 45
	zoom := 1.0
	activeOrigin := ""
	var browserSession uint64
	var brandPreview struct {
		page, organization string
	}
	selectionHandler := &browserSelectionHandler{vtable: &browserSelectionVtable}
	defer runtime.KeepAlive(selectionHandler)
	resize := func(hwnd uintptr) {
		percent := 0
		if activeOrigin != "" {
			percent = width
		}
		if chromium != nil {
			chromium.Resize()
		}
		if research != nil {
			resizeResearchPane(hwnd, researchPane, percent, zoom)
			research.Resize()
		}
	}
	wndProc := func(hwnd uintptr, msg uint32, wParam, lParam uintptr) uintptr {
		switch msg {
		case wmGetMinMaxInfo:
			info := *(**windowMinMaxInfo)(unsafe.Pointer(&lParam))
			if detached == nil {
				if fullscreenPlacement == nil {
					setWorkbenchMaxBounds(hwnd, info)
				}
				return 0
			}
		case wmSize:
			if wParam != 1 && !fullscreenTransition { // SIZE_MINIMIZED
				resize(hwnd)
			}
			if windowStateChanged != nil {
				windowStateChanged()
			}
		case wmDPIChanged:
			applyWindowDPIChange(hwnd, lParam)
			if !fullscreenTransition {
				resize(hwnd)
			}
			return 0
		case wmNCHitTest:
			// The thick frame supplies DPI-aware edge and corner hit tests.
			// WebView2 supplies HTCAPTION for its CSS drag regions.
			result, _, _ := procDefWindowProcW.Call(hwnd, uintptr(msg), wParam, lParam)
			return result
		case wmNCRButtonUp:
			if detached == nil && wParam == htCaption {
				showWindowSystemMenu(hwnd, lParam)
				return 0
			}
		case wmSpreadsheetClosed:
			if spreadsheetClosed != nil {
				spreadsheetClosed(wParam, lParam)
			}
			return 0
		case wmSpreadsheetTheme:
			if detached != nil && applyWindowAccent != nil {
				detached.theme.Lock()
				accent := detached.theme.accent
				detached.theme.Unlock()
				applyWindowAccent(accent)
			}
			return 0
		case wmDestroy:
			_, _, _ = procPostQuitMessage.Call(0)
			return 0
		}
		ret, _, _ := procDefWindowProcW.Call(hwnd, uintptr(msg), wParam, lParam)
		return ret
	}

	brush, _, brushErr := procCreateSolidBrush.Call(uintptr(colorRef(windowBackground)))
	if brush == 0 {
		return fmt.Errorf("create theme background brush: %w", brushErr)
	}
	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		style:         csHRedraw | csVRedraw,
		lpfnWndProc:   desktopWndProc,
		hInstance:     hInst,
		hIcon:         largeIcon,
		hIconSm:       smallIcon,
		hCursor:       hCursor,
		hbrBackground: brush,
		lpszClassName: className,
	}
	if atom, _, callErr := procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc))); atom == 0 {
		procDeleteObject.Call(brush)
		return callErr
	} else {
		defer func() {
			procUnregisterClassW.Call(uintptr(unsafe.Pointer(className)), hInst)
		}()
	}

	var callErr error
	thread := windows.GetCurrentThreadId()
	windowStartupIcons.Store(thread, shownIcons)
	hwnd, _, callErr = procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(title)),
		style,
		cwUseDefault,
		cwUseDefault,
		winWidth,
		winHeight,
		0,
		0,
		hInst,
		0,
	)
	windowStartupIcons.Delete(thread)
	if hwnd == 0 {
		return callErr
	}
	windowHandlers.Store(hwnd, wndProc)
	defer windowHandlers.Delete(hwnd)
	if detached == nil {
		folderPickerOwner.Store(hwnd)
		defer folderPickerOwner.Store(0)
	}
	defer procDestroyWindow.Call(hwnd)
	paintWindowFrame(windowBackground)

	applyWindowAccent = func(accent string) {
		if accent == windowAccent {
			return
		}
		next, ok := createThemedIcons(accent)
		if !ok {
			return
		}
		shownIcons = windowIconPair{next.closest(smCXSmIcon), next.closest(smCXIcon)}
		shownIcons.apply(hwnd)
		windowIcons.destroy()
		windowIcons, windowAccent = next, accent
	}
	if detached != nil {
		detached.theme.Lock()
		detached.theme.windows[hwnd] = struct{}{}
		accent := detached.theme.accent
		detached.theme.Unlock()
		defer func() {
			detached.theme.Lock()
			delete(detached.theme.windows, hwnd)
			detached.theme.Unlock()
		}()
		applyWindowAccent(accent)
	}
	openPane := func(parent uintptr, profile string, debug bool, args ...string) (*edge.Chromium, error) {
		webViewProfileLock.Lock()
		defer webViewProfileLock.Unlock()
		pane := newController()
		pane.Debug = debug
		pane.DataPath = filepath.Join(profileDir, profile)
		pane.AdditionalBrowserArgs = append(pane.AdditionalBrowserArgs, args...)
		// An inherited WebView2 override could attach to another version's profile.
		const userDataFolder = "WEBVIEW2_USER_DATA_FOLDER"
		previous, hadOverride := os.LookupEnv(userDataFolder)
		if err := os.Setenv(userDataFolder, pane.DataPath); err != nil {
			return nil, fmt.Errorf("set isolated WebView2 user-data folder: %w", err)
		}
		defer func() {
			if hadOverride {
				_ = os.Setenv(userDataFolder, previous)
			} else {
				_ = os.Unsetenv(userDataFolder)
			}
		}()
		var embedErr error
		pane.SetErrorCallback(func(err error) {
			embedErr = err
			log.Printf("WebView2 initialization: %v", err)
		})
		if !pane.Embed(parent) || embedErr != nil {
			if embedErr != nil {
				return nil, embedErr
			}
			return nil, errors.New("failed to embed WebView2 controller")
		}
		return pane, nil
	}
	profile := "webview2-profile"
	if detached != nil {
		// WebView2 controllers on different UI threads require separate profiles.
		profile = "webview2-spreadsheet-" + strconv.FormatUint(uint64(detached.id), 10)
	}
	chromium, err = openPane(hwnd, profile, debug)
	if err != nil {
		return err
	}
	chromium.SetBackgroundColour(windowBackground[0], windowBackground[1], windowBackground[2], 255)
	if detached != nil {
		defer func() {
			chromium.ShuttingDown()
			controller := chromium.GetController()
			const closeController = 24 // ICoreWebView2Controller vtable
			vtable := *(**[26]uintptr)(unsafe.Pointer(controller))
			_, _, _ = syscall.SyscallN(vtable[closeController], uintptr(unsafe.Pointer(controller)))
			controller.Release()
			env := unsafe.Pointer(chromium.Environment())
			const release = 2 // IUnknown vtable
			envVtable := *(**[3]uintptr)(env)
			_, _, _ = syscall.SyscallN(envVtable[release], uintptr(env))
		}()
	}
	releaseWorkbench, err := isolateBrowser(chromium, allowsNavigation,
		func(raw string) bool { return trustedWorkbenchResource(raw, sess.URL) }, false, nil)
	if err != nil {
		return err
	}
	defer releaseWorkbench()
	settings, err := chromium.GetSettings()
	if err != nil {
		return err
	}
	if err := settings.PutAreBrowserAcceleratorKeysEnabled(false); err != nil {
		settings.Release()
		return fmt.Errorf("enable DataGrab menu shortcuts: %w", err)
	}
	err = settings.PutIsZoomControlEnabled(false)
	settings.Release()
	if err != nil {
		return fmt.Errorf("use DataGrab workbench zoom controls: %w", err)
	}
	origins := parseBrowserOrigins(deskenv.Get("BROWSER_ORIGINS"), deskenv.Get("CMS_ORIGIN"))
	var proxy *researchProxy
	if detached == nil && len(origins) > 0 {
		researchPane, err = childPane(hwnd, hInst)
		if err != nil {
			return err
		}
		proxy, err = startResearchProxy()
		if err != nil {
			return err
		}
		defer proxy.close()
		// Keep even loopback URLs behind the proxy and disable alternate
		// transports or TLS connection coalescing across origins.
		research, err = openPane(researchPane, "webview2-research-profile", false,
			"--proxy-server=http://"+proxy.addr, "--proxy-bypass-list=<-loopback>",
			"--disable-quic", "--disable-http2", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp")
		if err != nil {
			return err
		}
		research.SetGlobalPermission(edge.CoreWebView2PermissionStateDeny)
		allowsResearch := func(raw string) bool {
			return activeOrigin != "" && origins.match(raw) == activeOrigin
		}
		releaseResearch, err := isolateBrowser(research, allowsResearch, allowsResearch, true, func() {
			browserSession++
			brandPreview.page, brandPreview.organization = "", ""
		})
		if err != nil {
			return err
		}
		defer releaseResearch()
		_ = research.Hide()
		controller := chromium.GetController()
		const addZoomFactorChanged = 9 // ICoreWebView2Controller vtable
		updateZoom := func(_ unsafe.Pointer) uintptr {
			if factor, err := controller.GetZoomFactor(); err == nil && factor > 0 {
				zoom = factor
				resize(hwnd)
			}
			return 0
		}
		removeZoomHandler, err := subscribeWebViewEvent(unsafe.Pointer(controller), addZoomFactorChanged, updateZoom)
		if err != nil {
			return fmt.Errorf("track WebView2 workbench zoom: %w", err)
		}
		defer removeZoomHandler()
		updateZoom(nil)
	}
	notify := func(sender *edge.ICoreWebView2, payload any) {
		raw, err := json.Marshal(payload)
		if err == nil {
			_ = sender.PostWebMessageAsString(string(raw))
		}
	}
	openSpreadsheets := make(map[uintptr]spreadsheetWindow)
	var nextSpreadsheet uintptr
	spreadsheetClosed = func(id, result uintptr) {
		spreadsheet, ok := openSpreadsheets[id]
		if !ok {
			return
		}
		delete(openSpreadsheets, id)
		if result == 0 {
			return
		}
		view, err := chromium.GetController().GetCoreWebView2()
		if err != nil {
			return
		}
		defer view.Release()
		if source, err := view.GetSource(); err != nil || !allowsNavigation(source) {
			return
		}
		if result == 1 {
			if minimized, _, _ := procIsIconic.Call(hwnd); minimized != 0 {
				procShowWindow.Call(hwnd, swRestore)
			}
			procSetForeground.Call(hwnd)
			notify(view, map[string]any{"type": "groxy-table-redocked", "spreadsheet": spreadsheet})
		} else {
			notify(view, map[string]string{"type": "groxy-window-open-error", "message": "DataGrab could not open the detached spreadsheet."})
		}
	}
	sendWindowState := func(sender *edge.ICoreWebView2, transition bool) {
		var bottomInset float64
		if fullscreenPlacement != nil && transition {
			if bounds, ok := windowMonitorBounds(hwnd); ok {
				if dpi, _, _ := procGetDpiForWindow.Call(hwnd); dpi != 0 {
					bottomInset = float64(bounds.monitor.bottom-bounds.work.bottom) * 96 / float64(dpi)
				}
			}
		}
		notify(sender, map[string]any{"type": "groxy-window-state",
			"maximized": windowMaximized(hwnd) || fullscreenPlacement != nil, "fullscreen": fullscreenPlacement != nil,
			"fullscreenMode": fullscreenMode, "fullscreenTransition": transition, "fullscreenBottomInset": bottomInset})
	}
	lastMaximized := windowMaximized(hwnd)
	windowStateChanged = func() {
		maximized := windowMaximized(hwnd)
		if fullscreenTransition || maximized == lastMaximized {
			return
		}
		lastMaximized = maximized
		view, err := chromium.GetController().GetCoreWebView2()
		if err == nil {
			defer view.Release()
			if source, err := view.GetSource(); err == nil && allowsNavigation(source) {
				sendWindowState(view, false)
			}
		}
	}
	setWorkbenchFullscreen := func(sender *edge.ICoreWebView2, mode int) {
		if mode == fullscreenMode {
			return
		}
		resizeWindow := mode == fullscreenNormal || fullscreenMode == fullscreenNormal
		fullscreenMode = mode
		if !resizeWindow {
			sendWindowState(sender, false)
			return
		}
		fullscreenTransition = true
		const dwmTransitionsDisabled = 3
		setDWMAttribute(dwmTransitionsDisabled, 1)
		setDWMAttribute(dwmBorderColor, dwmColorNone)
		toggleFullscreen(hwnd, &fullscreenPlacement)
		resize(hwnd)
		paintWindowFrame(windowBackground)
		setDWMAttribute(dwmTransitionsDisabled, 0)
		fullscreenTransition = false
		lastMaximized = windowMaximized(hwnd)
		sendWindowState(sender, true)
	}
	sendBrowserStatus := func(sender *edge.ICoreWebView2, message string) {
		notify(sender, map[string]any{"type": "groxy-browser-status", "origin": activeOrigin, "message": message, "width": width})
	}
	setBrowserState := func(sender *edge.ICoreWebView2, origin, message string) {
		browserSession++
		brandPreview.page, brandPreview.organization = "", ""
		activeOrigin = origin
		if proxy != nil {
			proxy.setOrigin(origin)
		}
		resize(hwnd)
		sendBrowserStatus(sender, message)
	}

	chromium.MessageCallback = func(raw string, sender *edge.ICoreWebView2, args *edge.ICoreWebView2WebMessageReceivedEventArgs) {
		// WebMessageReceived on ICoreWebView2 is the top-level handler. Match both
		// the message's document and the controller's current source.
		if sender == nil || args == nil {
			return
		}
		source, err := args.GetSource()
		current, currentErr := sender.GetSource()
		if err != nil || currentErr != nil || !allowsNavigation(source) || !allowsNavigation(current) {
			return
		}
		cmd, ok := decodePaneCommand(raw)
		if !ok {
			return
		}
		if cmd.Type == "open_google_export" {
			url := windows.StringToUTF16Ptr(cmd.URL)
			if err := windows.ShellExecute(windows.Handle(hwnd), nil, url, nil, nil, swShowNormal); err != nil {
				notify(sender, map[string]string{"type": "groxy-google-export-error", "message": "The table was copied. Windows could not open the default browser."})
			}
			return
		}
		if detached != nil {
			switch cmd.Type {
			case "groxy-desk-ready":
				notify(sender, map[string]any{"type": "groxy-desk-session", "url": sess.URL, "bearer_token": sess.BearerToken,
					"csrf_token": sess.CSRFToken, "spreadsheet": detached.spreadsheetWindow})
			case "win_redock_table":
				detached.redock = true
				postWindowCommand(hwnd, scClose)
			}
			return
		}
		switch cmd.Type {
		case "groxy-desk-ready":
			notify(sender, map[string]string{"type": "groxy-desk-session", "url": sess.URL, "bearer_token": sess.BearerToken, "csrf_token": sess.CSRFToken})
			sendWindowState(sender, false)
			sendBrowserStatus(sender, "")
		case "win_minimize":
			postWindowCommand(hwnd, scMinimize)
		case "win_toggle_maximize":
			if fullscreenMode != fullscreenNormal {
				setWorkbenchFullscreen(sender, fullscreenNormal)
				return
			}
			command := uintptr(scMaximize)
			if windowMaximized(hwnd) {
				command = scRestore
			}
			postWindowCommand(hwnd, command)
		case "win_close":
			postWindowCommand(hwnd, scClose)
		case "win_new_window":
			if err := newWindow(); err != nil {
				notify(sender, map[string]string{"type": "groxy-window-open-error", "message": "DataGrab could not open a new window."})
			}
		case "win_theme_accent":
			previousAccent := windowAccent
			applyWindowAccent(cmd.Accent)
			if windowAccent != previousAccent {
				spreadsheetTheme.update(windowAccent)
			}
			setWindowBackground(cmd.Background)
		case "win_undock_table":
			nextSpreadsheet++
			id := nextSpreadsheet
			openSpreadsheets[id] = *cmd.Spreadsheet
			paneSession := sess
			paneSession.ThemeAccent = windowAccent
			paneSession.ThemeBackground = fmt.Sprintf("#%02x%02x%02x", windowBackground[0], windowBackground[1], windowBackground[2])
			go func() {
				pane := detachedPane{spreadsheetWindow: *cmd.Spreadsheet, id: id, theme: spreadsheetTheme}
				var result uintptr
				if err := launchDesktopPane(paneSession, profileDir, workspaceDir, debug, edge.NewChromium, nil, &pane); err != nil {
					result = 2
				} else if pane.redock {
					result = 1
				}
				procPostMessageW.Call(hwnd, wmSpreadsheetClosed, id, result)
			}()
		case "win_toggle_fullscreen":
			nextMode := fullscreenMode + 1
			if nextMode > fullscreenBorderless {
				nextMode = fullscreenNormal
			}
			setWorkbenchFullscreen(sender, nextMode)
		case "win_exit_fullscreen":
			setWorkbenchFullscreen(sender, fullscreenNormal)
		case "win_dev_tools":
			_ = sender.OpenDevToolsWindow()
		case "win_zoom_in", "win_zoom_out", "win_zoom_reset":
			controller := chromium.GetController()
			factor, err := controller.GetZoomFactor()
			if err != nil {
				return
			}
			switch cmd.Type {
			case "win_zoom_in":
				factor = math.Min(2, factor+0.1)
			case "win_zoom_out":
				factor = math.Max(0.5, factor-0.1)
			case "win_zoom_reset":
				factor = 1
			}
			_ = controller.PutZoomFactor(factor)
		case "groxy-help-documentation", "groxy-help-changelog":
			changelog := cmd.Type == "groxy-help-changelog"
			title := "Documentation"
			if changelog {
				title = "Changelog / Release Notes"
			}
			notify(sender, map[string]string{"type": "groxy-menu-text", "title": title, "text": groxydesk.HelpText(changelog)})
		case "groxy-browser-inspect":
			address := "No allowlisted page is open."
			if research != nil && activeOrigin != "" {
				view, err := research.GetController().GetCoreWebView2()
				if err == nil {
					defer view.Release()
					if page, err := view.GetSource(); err == nil && origins.match(page) == activeOrigin {
						address = page
					}
				}
			}
			notify(sender, map[string]string{"type": "groxy-menu-text", "title": "Inspect Active URL", "text": address})
		case "groxy-browser-open":
			origin := origins.match(cmd.URL)
			if origin == "" || research == nil {
				sendBrowserStatus(sender, "GRAB-E402: This browser origin is outside the configured HTTPS allowlist.")
				return
			}
			setBrowserState(sender, origin, "")
			_ = research.Show()
			research.Navigate(cmd.URL)
		case "groxy-browser-close":
			if research != nil {
				_ = research.Hide()
			}
			setBrowserState(sender, "", "")
		case "groxy-browser-resize":
			width = cmd.Width
			resize(hwnd)
			sendBrowserStatus(sender, "")
		case "groxy-browser-capture", "groxy-browser-brand-preview", "groxy-browser-brand-prefill":
			if research == nil || activeOrigin == "" || selectionHandler.complete != nil {
				return
			}
			view, err := research.GetController().GetCoreWebView2()
			if err != nil {
				return
			}
			defer view.Release()
			page, err := view.GetSource()
			origin := activeOrigin
			if err != nil || origins.match(page) != origin {
				return
			}
			operation := readBrowserSelection
			switch cmd.Type {
			case "groxy-browser-brand-preview":
				brandPreview.page, brandPreview.organization = "", ""
				file, readErr := files.ReadFile(brandDNAPath)
				organization, parseErr := brandOrganization(file.Content)
				if readErr != nil || parseErr != nil {
					notify(sender, map[string]string{"type": "groxy-browser-brand", "message": "Set a business name in the Grex AI Brand DNA wizard before using prefill."})
					return
				}
				brandPreview.page, brandPreview.organization = page, organization
				notify(sender, map[string]string{"type": "groxy-browser-brand", "origin": origin, "organization": organization})
				return
			case "groxy-browser-brand-prefill":
				preview := brandPreview
				brandPreview.page, brandPreview.organization = "", ""
				if preview.page != page || preview.organization == "" {
					notify(sender, map[string]string{"type": "groxy-browser-brand", "message": "The page changed. Review the business name again before filling."})
					return
				}
				operation = prefillBrandOrganization(page, preview.organization)
			}
			session := browserSession
			selectionHandler.complete = func(text string) {
				if session != browserSession {
					return
				}
				currentView, err := research.GetController().GetCoreWebView2()
				if err != nil {
					return
				}
				defer currentView.Release()
				if current, err := currentView.GetSource(); err != nil || current != page {
					return
				}
				workbenchView, err := chromium.GetController().GetCoreWebView2()
				if err != nil {
					return
				}
				defer workbenchView.Release()
				if current, err := workbenchView.GetSource(); err != nil || !trustedWorkbenchSource(current, sess.URL) {
					return
				}
				if cmd.Type == "groxy-browser-brand-prefill" {
					message := "No single empty organization field was available."
					if text == "filled" {
						message = "Business name filled. Review the form in the browser before submitting."
					}
					notify(workbenchView, map[string]string{"type": "groxy-browser-brand", "message": message})
					return
				}
				notify(workbenchView, map[string]string{"type": "groxy-browser-selection", "origin": origin, "text": text})
			}
			if err := runFixedBrowserOperation(view, operation, selectionHandler); err != nil {
				selectionHandler.complete = nil
				notify(sender, map[string]string{"type": "groxy-browser-status", "origin": origin, "message": "Could not complete the requested browser action."})
			}
		}
	}

	_, _, _ = procShowWindow.Call(hwnd, show)
	if detached == nil && !windowMaximized(hwnd) {
		// A shortcut's startup settings can override the first ShowWindow call.
		_, _, _ = procShowWindow.Call(hwnd, swShowMaximized)
	}
	shownIcons.apply(hwnd)
	_, _, _ = procUpdateWindow.Call(hwnd)
	_ = chromium.Show()
	resize(hwnd)
	chromium.Navigate(startURL)

	var m winMsg
	for {
		ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(ret) <= 0 {
			break
		}
		_, _, _ = procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		_, _, _ = procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
	return nil
}
