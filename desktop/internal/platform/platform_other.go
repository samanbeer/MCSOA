//go:build !windows && !darwin

package platform

import "os/exec"

func HideWindow(cmd *exec.Cmd) {}

func SetPreventSleep(enabled bool) {}

func SetAutoStart(enabled bool, exePath string) error {
	return nil
}

func OpenBrowser(url string) {
	_ = exec.Command("xdg-open", url).Start()
}

func OpenFolder(path string) {
	_ = exec.Command("xdg-open", path).Start()
}

func RelaunchDelayed(exePath string) error {
	return exec.Command(exePath).Start()
}

func CleanupOldExe() {}
