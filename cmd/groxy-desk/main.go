package main

import (
	"context"
	"encoding/hex"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	groxydesk "groxy-desk"
	"groxy-desk/internal/server"
)

const desktopListenAddr = "127.0.0.1:0"

func main() {
	addr := flag.String("addr", desktopListenAddr, "Loopback-only HTTP listen address (port 0 selects a free port)")
	workspaceDir := flag.String("workspace", ".", "Workspace root directory to confine file and Grisp operations")
	stateDir := flag.String("state-dir", "", "Shared host directory for snapshots and preferences outside workspace")
	grabBin := flag.String("grab-bin", "", "Optional explicit path to GRAB v1.1.0 binary")
	grabmanBin := flag.String("grabman-bin", "", "Optional explicit path to grabman v1.0.0 binary")
	ollamaURL := flag.String("ollama-url", "", "Optional loopback Ollama HTTP URL (fails closed DESK-E503 if unreachable)")
	smokeTest := flag.Bool("smoke-test", false, "Verify desktop launcher startup, embedded assets, and clean teardown without opening a GUI window")
	debug := flag.Bool("debug", false, "Enable WebView2 developer tools for local diagnostics")
	flag.Parse()

	if err := runDesktop(*addr, *workspaceDir, *stateDir, *grabBin, *grabmanBin, *ollamaURL, *smokeTest, *debug); err != nil {
		fmt.Fprintf(os.Stderr, "groxy-desk error: %v\n", err)
		os.Exit(1)
	}
}

func runDesktop(addr, workspaceDir, stateDir, grabBin, grabmanBin, ollamaURL string, smokeTest, debug bool) error {
	viewsFS, err := groxydesk.ViewsFS()
	if err != nil {
		return err
	}
	publicFS, err := groxydesk.PublicFS()
	if err != nil {
		return err
	}

	cacheRoot, err := os.UserCacheDir()
	if err != nil {
		return fmt.Errorf("resolve desktop cache: %w", err)
	}
	desktopRoot := filepath.Join(cacheRoot, "groxy-desk")
	cleanState := strings.TrimSpace(stateDir)
	if cleanState == "" {
		cleanState = filepath.Join(desktopRoot, "host-state")
	}
	cleanState, err = filepath.Abs(cleanState)
	if err != nil {
		return err
	}

	cfg := server.Config{
		ListenAddr:    addr,
		Desktop:       !smokeTest,
		WorkspaceRoot: workspaceDir,
		StateDir:      cleanState,
		GrabBin:       grabBin,
		GrabmanBin:    grabmanBin,
		OllamaURL:     ollamaURL,
		ViewsFS:       viewsFS,
		PublicFS:      publicFS,
	}
	var installDir string
	if !smokeTest {
		cfg.UploadsDir = filepath.Join(desktopRoot, "uploads")
		cfg.BrowseFolder = browseDesktopFolder
		cfg.BrowseSSHKey = browseDesktopSSHKey
		if executable, err := os.Executable(); err == nil {
			installDir = filepath.Dir(executable)
			cfg.InstallStamp = readInstallStamp(installDir)
		}
	}
	srv, err := server.New(cfg)
	if err != nil {
		return err
	}
	if err := srv.Start(); err != nil {
		return err
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}()

	sess := srv.Session()
	if smokeTest {
		client := &http.Client{Timeout: 5 * time.Second}
		for _, ep := range []string{"/_health", "/_ready", "/", "/public/grex/grex.js", "/public/desk/workbench.js"} {
			resp, reqErr := client.Get(sess.URL + ep)
			if reqErr != nil {
				return fmt.Errorf("smoke check %s failed: %w", ep, reqErr)
			}
			_ = resp.Body.Close()
			if resp.StatusCode != http.StatusOK {
				return fmt.Errorf("smoke check %s returned HTTP %d", ep, resp.StatusCode)
			}
		}
		fmt.Printf("groxy-desk smoke-test ok bind=%s\n", srv.Addr())
		return nil
	}

	profileDir, err := prepareDesktopProfile(desktopRoot)
	if err != nil {
		return err
	}
	if err := refreshInstalledShellIcons(installDir, desktopRoot, cfg.InstallStamp); err != nil {
		log.Printf("refresh DataGrab shortcut icons: %v", err)
	}
	newWindow := func() error {
		args := []string{"--addr=" + desktopListenAddr, "--workspace=" + workspaceDir, "--state-dir=" + cleanState,
			"--grab-bin=" + grabBin, "--grabman-bin=" + grabmanBin, "--ollama-url=" + ollamaURL}
		if debug {
			args = append(args, "--debug")
		}
		return spawnDesktopWindow(args)
	}
	return launchWebViewWindow(sess, profileDir, workspaceDir, debug, newWindow)
}

func readInstallStamp(installDir string) string {
	raw, err := os.ReadFile(filepath.Join(installDir, "install_stamp.txt"))
	if err != nil {
		return ""
	}
	stamp := strings.ToLower(strings.TrimSpace(string(raw)))
	if len(stamp) != 32 {
		return ""
	}
	if _, err := hex.DecodeString(stamp); err != nil {
		return ""
	}
	return stamp
}
