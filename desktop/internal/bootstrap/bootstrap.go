package bootstrap

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"

	"github.com/samanbeer/mcsoa-desktop/internal/paths"
	"github.com/samanbeer/mcsoa-desktop/internal/updater"
)

const (
	fallbackBunWinX64    = "https://github.com/oven-sh/bun/releases/latest/download/bun-windows-x64.zip"
	fallbackBunMacArm64  = "https://github.com/oven-sh/bun/releases/latest/download/bun-darwin-aarch64.zip"
	fallbackBunMacX64    = "https://github.com/oven-sh/bun/releases/latest/download/bun-darwin-x64.zip"
)

type StepUpdate struct {
	StepID  string `json:"stepId"`
	Status  string `json:"status"` // pending | active | done | error
	Message string `json:"message"`
	Percent int    `json:"percent"`
}

func IsBootstrapped() bool {
	if _, err := os.Stat(paths.BunExePath()); err != nil {
		return false
	}
	if _, err := os.Stat(paths.CoreEntryPath()); err != nil {
		return false
	}
	return true
}

func RunFirstTimeSetup(emit func(StepUpdate)) error {
	// Step 1: Create folders
	emit(StepUpdate{StepID: "dirs", Status: "active", Message: "Creating MCSOA config & binaries folders...", Percent: 5})
	if err := paths.EnsureDirs(); err != nil {
		emit(StepUpdate{StepID: "dirs", Status: "error", Message: err.Error(), Percent: 5})
		return err
	}
	// Save default settings if not present
	if _, err := os.Stat(paths.SettingsFile()); err != nil {
		_ = paths.SaveSettings(paths.DefaultSettings())
	}
	emit(StepUpdate{StepID: "dirs", Status: "done", Message: "Folders ready", Percent: 12})

	// Fetch manifest
	manifest, err := updater.FetchManifest()
	if err != nil {
		emit(StepUpdate{StepID: "bun", Status: "error", Message: "Failed to reach GitHub: " + err.Error(), Percent: 15})
		return err
	}

	// Step 2: Download Bun runtime
	if _, err := os.Stat(paths.BunExePath()); err != nil {
		bunKey := "windows-x64"
		if runtime.GOOS == "darwin" {
			if runtime.GOARCH == "arm64" {
				bunKey = "darwin-arm64"
			} else {
				bunKey = "darwin-x64"
			}
		}
		bunURL := manifest.BunURLs[bunKey]
		if bunURL == "" {
			switch bunKey {
			case "darwin-arm64":
				bunURL = fallbackBunMacArm64
			case "darwin-x64":
				bunURL = fallbackBunMacX64
			default:
				bunURL = fallbackBunWinX64
			}
		}

		emit(StepUpdate{StepID: "bun", Status: "active", Message: "Downloading Bun runtime...", Percent: 15})
		tmpZip := filepath.Join(os.TempDir(), "mcsoa-bun.zip")
		defer os.Remove(tmpZip)

		if err := updater.DownloadFile(bunURL, tmpZip, func(pct int) {
			emit(StepUpdate{
				StepID:  "bun",
				Status:  "active",
				Message: fmt.Sprintf("Downloading Bun runtime (%d%%)...", pct),
				Percent: 15 + int(float64(pct)*0.30),
			})
		}); err != nil {
			emit(StepUpdate{StepID: "bun", Status: "error", Message: err.Error(), Percent: 20})
			return err
		}

		emit(StepUpdate{StepID: "bun", Status: "active", Message: "Extracting Bun binary...", Percent: 48})
		binName := filepath.Base(paths.BunExePath())
		if err := updater.ExtractSingleBinaryFromZip(tmpZip, binName, paths.BunExePath()); err != nil {
			emit(StepUpdate{StepID: "bun", Status: "error", Message: err.Error(), Percent: 48})
			return err
		}
	}
	emit(StepUpdate{StepID: "bun", Status: "done", Message: "Bun runtime installed", Percent: 52})

	// Step 3: Download & extract prebuilt MCSOA Core (Dashboard & Engine)
	emit(StepUpdate{StepID: "core", Status: "active", Message: "Downloading MCSOA Dashboard & Engine...", Percent: 55})
	if err := updater.ApplyCoreUpdate(manifest, func(pct int, msg string) {
		emit(StepUpdate{
			StepID:  "core",
			Status:  "active",
			Message: msg,
			Percent: 55 + int(float64(pct)*0.38),
		})
	}); err != nil {
		emit(StepUpdate{StepID: "core", Status: "error", Message: err.Error(), Percent: 60})
		return err
	}
	emit(StepUpdate{StepID: "core", Status: "done", Message: "Dashboard & Engine ready", Percent: 95})

	return nil
}
