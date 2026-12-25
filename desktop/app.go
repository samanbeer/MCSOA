package main

import (
	"context"
	"os"
	"strconv"
	"sync"

	"github.com/energye/systray"
	"github.com/samanbeer/mcsoa-desktop/internal/bootstrap"
	"github.com/samanbeer/mcsoa-desktop/internal/engine"
	"github.com/samanbeer/mcsoa-desktop/internal/paths"
	"github.com/samanbeer/mcsoa-desktop/internal/platform"
	"github.com/samanbeer/mcsoa-desktop/internal/updater"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// Injected via -ldflags at CI build time (must be strings for -X)
var (
	AppVersionCodeStr = "1"
	AppVersionName    = "0.1.0-beta"
)

func appVersionCode() int {
	n, err := strconv.Atoi(AppVersionCodeStr)
	if err != nil || n <= 0 {
		return 1
	}
	return n
}

type InitialState struct {
	Bootstrapped bool                  `json:"bootstrapped"`
	AppVersion   string                `json:"appVersion"`
	CoreVersion  string                `json:"coreVersion"`
	ConfigDir    string                `json:"configDir"`
	BinariesDir  string                `json:"binariesDir"`
	Settings     paths.ManagerSettings `json:"settings"`
	Status       engine.StatusSnapshot `json:"status"`
	Logs         []string              `json:"logs"`
}

type App struct {
	ctx        context.Context
	supervisor *engine.Supervisor
	quitting   bool
	mu         sync.Mutex
	iconBytes  []byte
}

func NewApp(iconBytes []byte) *App {
	app := &App{iconBytes: iconBytes}
	app.supervisor = engine.NewSupervisor(
		func(st engine.StatusSnapshot) {
			if app.ctx != nil {
				runtime.EventsEmit(app.ctx, "engine:status", st)
			}
		},
		func(line string) {
			if app.ctx != nil {
				runtime.EventsEmit(app.ctx, "engine:log", line)
			}
		},
	)
	return app
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	platform.CleanupOldExe()
	go a.initSystemTray()

	// If already bootstrapped, start MCSOA automatically & open dashboard in browser
	if bootstrap.IsBootstrapped() {
		go func() {
			settings := paths.LoadSettings()
			if err := a.supervisor.Start(settings); err == nil && settings.AutoOpenBrowser {
				platform.OpenBrowser(a.supervisor.Snapshot().DashboardURL)
			}
			a.checkUpdatesBackground()
		}()
	}
}

func (a *App) beforeClose(ctx context.Context) bool {
	a.mu.Lock()
	q := a.quitting
	a.mu.Unlock()
	if !q {
		// Hide to System Tray so Minecraft keeps running in background
		runtime.WindowHide(ctx)
		return true
	}
	return false
}

func (a *App) shutdown(ctx context.Context) {
	a.supervisor.Stop()
	systray.Quit()
}

func (a *App) initSystemTray() {
	systray.Run(func() {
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

// === Bound methods exposed to frontend ===

func (a *App) GetInitialState() InitialState {
	return InitialState{
		Bootstrapped: bootstrap.IsBootstrapped(),
		AppVersion:   AppVersionName,
		CoreVersion:  paths.ReadInstalledCoreVersion(),
		ConfigDir:    paths.ConfigDir(),
		BinariesDir:  paths.BinariesDir(),
		Settings:     paths.LoadSettings(),
		Status:       a.supervisor.Snapshot(),
		Logs:         a.supervisor.GetLogs(),
	}
}

func (a *App) RunFirstTimeSetup() error {
	err := bootstrap.RunFirstTimeSetup(func(upd bootstrap.StepUpdate) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "setup:progress", upd)
		}
	})
	if err != nil {
		return err
	}

	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, "setup:progress", bootstrap.StepUpdate{
			StepID:  "start",
			Status:  "active",
			Message: "Starting MCSOA Engine...",
			Percent: 96,
		})
	}

	settings := paths.LoadSettings()
	if err := a.supervisor.Start(settings); err != nil {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "setup:progress", bootstrap.StepUpdate{
				StepID:  "start",
				Status:  "error",
				Message: err.Error(),
				Percent: 96,
			})
		}
		return err
	}

	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, "setup:progress", bootstrap.StepUpdate{
			StepID:  "start",
			Status:  "done",
			Message: "MCSOA is online!",
			Percent: 100,
		})
	}

	if settings.AutoOpenBrowser {
		platform.OpenBrowser(a.supervisor.Snapshot().DashboardURL)
	}
	return nil
}

func (a *App) StartEngine() error {
	return a.supervisor.Start(paths.LoadSettings())
}

func (a *App) StopEngine() {
	a.supervisor.Stop()
}

func (a *App) OpenDashboard() {
	platform.OpenBrowser(a.supervisor.Snapshot().DashboardURL)
}

func (a *App) OpenConfigFolder() {
	_ = paths.EnsureDirs()
	platform.OpenFolder(paths.ConfigDir())
}

func (a *App) UpdateSettings(s paths.ManagerSettings) error {
	if s.Port <= 0 || s.Port > 65535 {
		s.Port = 3000
	}
	if err := paths.SaveSettings(s); err != nil {
		return err
	}
	if exe, err := os.Executable(); err == nil {
		_ = platform.SetAutoStart(s.StartWithOS, exe)
	}
	if a.supervisor.Snapshot().State == "running" {
		platform.SetPreventSleep(s.PreventSleep)
	}
	return nil
}

func (a *App) CheckForUpdates() (*updater.UpdateCheckResult, error) {
	settings := paths.LoadSettings()
	return updater.CheckForUpdates(appVersionCode(), settings.Port)
}

func (a *App) checkUpdatesBackground() {
	res, err := a.CheckForUpdates()
	if err != nil || res == nil {
		return
	}
	if (res.CoreUpdateAvailable || res.ExeUpdateAvailable) && a.ctx != nil {
		runtime.EventsEmit(a.ctx, "update:available", res)
	}
}

func (a *App) ApplyCoreUpdate(manifest updater.UpdateManifest) error {
	a.supervisor.Stop()
	err := updater.ApplyCoreUpdate(&manifest, func(pct int, msg string) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "update:progress", map[string]any{
				"percent": pct,
				"message": msg,
			})
		}
	})
	if err != nil {
		_ = a.supervisor.Start(paths.LoadSettings())
		return err
	}
	return a.supervisor.Start(paths.LoadSettings())
}

func (a *App) ApplyExeUpdate(manifest updater.UpdateManifest) error {
	a.supervisor.Stop()
	err := updater.ApplyExeSelfUpdate(&manifest, func(pct int, msg string) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "update:progress", map[string]any{
				"percent": pct,
				"message": msg,
			})
		}
	})
	if err != nil {
		_ = a.supervisor.Start(paths.LoadSettings())
		return err
	}
	a.QuitApp()
	return nil
}

func (a *App) QuitApp() {
	a.mu.Lock()
	a.quitting = true
	a.mu.Unlock()
	a.supervisor.Stop()
	systray.Quit()
	if a.ctx != nil {
		runtime.Quit(a.ctx)
	}
}
