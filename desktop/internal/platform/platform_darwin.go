//go:build darwin

package platform

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
)

var (
	sleepMu      sync.Mutex
	caffeinateCmd *exec.Cmd
)

func HideWindow(cmd *exec.Cmd) {}

func SetPreventSleep(enabled bool) {
	sleepMu.Lock()
	defer sleepMu.Unlock()

	if enabled {
		if caffeinateCmd != nil && caffeinateCmd.Process != nil {
			return
		}
		cmd := exec.Command("caffeinate", "-i", "-s")
		if err := cmd.Start(); err == nil {
			caffeinateCmd = cmd
		}
	} else {
		if caffeinateCmd != nil && caffeinateCmd.Process != nil {
			_ = caffeinateCmd.Process.Kill()
			_ = caffeinateCmd.Wait()
			caffeinateCmd = nil
		}
	}
}

func SetAutoStart(enabled bool, exePath string) error {
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	agentsDir := filepath.Join(home, "Library", "LaunchAgents")
	plistPath := filepath.Join(agentsDir, "com.samanbeer.mcsoa.plist")

	if !enabled {
		_ = os.Remove(plistPath)
		return nil
	}

	if err := os.MkdirAll(agentsDir, 0o755); err != nil {
		return err
	}

	plist := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.samanbeer.mcsoa</string>
  <key>ProgramArguments</key>
  <array>
    <string>%s</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
`, exePath)
	return os.WriteFile(plistPath, []byte(plist), 0o644)
}

func OpenBrowser(url string) {
	_ = exec.Command("open", url).Start()
}

func OpenFolder(path string) {
	_ = exec.Command("open", path).Start()
}

func RelaunchDelayed(exePath string) error {
	target := exePath
	if idx := strings.Index(exePath, ".app/"); idx != -1 {
		target = exePath[:idx+4]
		return exec.Command("sh", "-c", fmt.Sprintf(`sleep 2 && open -n "%s"`, target)).Start()
	}
	return exec.Command("sh", "-c", fmt.Sprintf(`sleep 2 && "%s" &`, target)).Start()
}

func CleanupOldExe() {}
