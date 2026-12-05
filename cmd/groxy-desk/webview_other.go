//go:build !windows

package main

import (
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"groxy-desk/internal/server"
)

func prepareDesktopProfile(string) (string, error)    { return "", nil }
func spawnDesktopWindow([]string) error               { return fmt.Errorf("new desktop windows require Windows") }
func browseDesktopFolder() (string, error)            { return "", fmt.Errorf("enter a folder path manually") }
func browseDesktopSSHKey() (string, error)            { return "", fmt.Errorf("enter the SSH key path manually") }
func refreshInstalledShellIcons(_, _, _ string) error { return nil }

func launchWebViewWindow(sess server.SessionCredentials, _, _ string, _ bool, _ func() error) error {
	fmt.Printf("DataGrab loopback host active at %s (native WebView2 window requires Windows; headless daemon running)\n", sess.URL)
	sigCh := make(chan os.Signal, 2)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	<-sigCh
	return nil
}
