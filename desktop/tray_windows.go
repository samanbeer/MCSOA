//go:build windows

package main

import (
	"github.com/energye/systray"
	"github.com/samanbeer/mcsoa-desktop/internal/paths"
	"github.com/samanbeer/mcsoa-desktop/internal/platform"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

func (a *App) startSystemTray() {
	go systray.Run(func() {
		if len(a.iconBytes) > 0 {
			systray.SetIcon(a.iconBytes)
		}
		systray.SetTitle("MCSOA")
		systray.SetTooltip("MCSOA — Minecraft Server On Anything")

		mShow := systray.AddMenuItem("Show MCSOA Manager", "Open manager window")
		mDash := systray.AddMenuItem("Open Dashboard in Browser", "Open web panel")
		systray.AddSeparator()
		mStart := systray.AddMenuItem("Start MCSOA", "Start MCSOA engine")
		mStop := systray.AddMenuItem("Stop MCSOA", "Stop MCSOA engine")
		systray.AddSeparator()
		mQuit := systray.AddMenuItem("Quit & Save Worlds", "Stop servers and exit")

		mShow.Click(func() {
			if a.ctx != nil {
				runtime.WindowShow(a.ctx)
				runtime.WindowUnminimise(a.ctx)
			}
		})
		mDash.Click(func() {
			platform.OpenBrowser(a.supervisor.Snapshot().DashboardURL)
		})
		mStart.Click(func() {
			go func() { _ = a.supervisor.Start(paths.LoadSettings()) }()
		})
		mStop.Click(func() {
			go a.supervisor.Stop()
		})
		mQuit.Click(func() {
			a.QuitApp()
		})
		systray.SetOnClick(func(menu systray.IMenu) {
			if a.ctx != nil {
				runtime.WindowShow(a.ctx)
				runtime.WindowUnminimise(a.ctx)
			}
		})
	}, func() {})
}

func (a *App) stopSystemTray() {
	systray.Quit()
}
