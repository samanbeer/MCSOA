package paths

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
)

type ManagerSettings struct {
	AutoOpenBrowser     bool   `json:"autoOpenBrowser"`
	StartWithOS         bool   `json:"startWithOS"`
	PreventSleep        bool   `json:"preventSleep"`
	Port                int    `json:"port"`
	BetaUpdates         bool   `json:"betaUpdates"`
	SkippedCoreVersion  string `json:"skippedCoreVersion,omitempty"`
	SkippedAppCode      int    `json:"skippedAppCode,omitempty"`
}

func DefaultSettings() ManagerSettings {
	return ManagerSettings{
		AutoOpenBrowser: true,
		StartWithOS:     false,
		PreventSleep:    true,
		Port:            3000,
	}
}

func BaseDir() string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return "MCSOA"
	}
	if runtime.GOOS == "darwin" {
		return filepath.Join(home, "Library", "Application Support", "MCSOA")
	}
	return filepath.Join(home, "MCSOA")
}

func ConfigDir() string {
	return filepath.Join(BaseDir(), "config")
}

func BinariesDir() string {
	return filepath.Join(BaseDir(), "binaries")
}

func BunDir() string {
	return filepath.Join(BinariesDir(), "bun")
}

func BunExePath() string {
	if runtime.GOOS == "windows" {
		return filepath.Join(BunDir(), "bun.exe")
	}
	return filepath.Join(BunDir(), "bun")
}

func CoreDir() string {
	return filepath.Join(BinariesDir(), "core")
}

func CoreEntryPath() string {
	return filepath.Join(CoreDir(), "backend", "dist", "index.js")
}

func CoreVersionFile() string {
	return filepath.Join(CoreDir(), "version.json")
}

func SettingsFile() string {
	return filepath.Join(ConfigDir(), "manager-settings.json")
}

func EnsureDirs() error {
	for _, dir := range []string{BaseDir(), ConfigDir(), BinariesDir(), BunDir(), CoreDir()} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
	}
	return nil
}

func LoadSettings() ManagerSettings {
	def := DefaultSettings()
	raw, err := os.ReadFile(SettingsFile())
	if err != nil {
		return def
	}
	var s ManagerSettings
	if err := json.Unmarshal(raw, &s); err != nil {
		return def
	}
	if s.Port <= 0 || s.Port > 65535 {
		s.Port = 3000
	}
	return s
}

func SaveSettings(s ManagerSettings) error {
	if err := os.MkdirAll(ConfigDir(), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	tmp := SettingsFile() + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, SettingsFile())
}

func ReadInstalledCoreVersion() string {
	raw, err := os.ReadFile(CoreVersionFile())
	if err != nil {
		return "none"
	}
	var obj struct {
		CoreVersion string `json:"coreVersion"`
	}
	if err := json.Unmarshal(raw, &obj); err != nil || obj.CoreVersion == "" {
		return "none"
	}
	return obj.CoreVersion
}
