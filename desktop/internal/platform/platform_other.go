//go:build !windows

package platform

import (
	"os/exec"
	"runtime"
)

func HideWindow(cmd *exec.Cmd) {}

func SetPreventSleep(enabled bool) {}

func SetAutoStart(enabled bool, exePath string) error {
	return nil
}

func OpenBrowser(url string) {
	if runtime.GOOS == "darwin" {
		_ = exec.Command("open", url).Start()
	} else {
		_ = exec.Command("xdg-open", url).Start()
	}
}

func OpenFolder(path string) {
	if runtime.GOOS == "darwin" {
		_ = exec.Command("open", path).Start()
	} else {
		_ = exec.Command("xdg-open", path).Start()
	}
}

func RelaunchDelayed(exePath string) error {
	return exec.Command(exePath).Start()
}

func CleanupOldExe() {}
