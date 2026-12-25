//go:build !windows

package main

// On macOS, Wails integrates natively with the Dock & AppKit menu bar;
// avoiding a second NSApplication loop prevents Cocoa thread conflicts.
func (a *App) startSystemTray() {}

func (a *App) stopSystemTray() {}
