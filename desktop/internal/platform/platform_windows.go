//go:build windows

package platform

import (
	"fmt"
	"os"
	"os/exec"
	"syscall"
)

const (
	esContinuous     = 0x80000000
	esSystemRequired = 0x00000001
	createNoWindow   = 0x08000000
)

var (
	kernel32                = syscall.NewLazyDLL("kernel32.dll")
	procSetThreadExecState  = kernel32.NewProc("SetThreadExecutionState")
)

func HideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: createNoWindow,
	}
}

func SetPreventSleep(enabled bool) {
	if enabled {
		_, _, _ = procSetThreadExecState.Call(uintptr(esContinuous | esSystemRequired))
	} else {
		_, _, _ = procSetThreadExecState.Call(uintptr(esContinuous))
	}
}

func SetAutoStart(enabled bool, exePath string) error {
	var cmd *exec.Cmd
	if enabled {
		cmd = exec.Command(
			"reg", "add",
			`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`,
			"/v", "MCSOA",
			"/t", "REG_SZ",
			"/d", fmt.Sprintf(`"%s"`, exePath),
			"/f",
		)
	} else {
		cmd = exec.Command(
			"reg", "delete",
			`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`,
			"/v", "MCSOA",
			"/f",
		)
	}
	HideWindow(cmd)
	out, err := cmd.CombinedOutput()
	if err != nil && enabled {
		return fmt.Errorf("autostart registry error: %v (%s)", err, string(out))
	}
	return nil
}

func OpenBrowser(url string) {
	cmd := exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	HideWindow(cmd)
	_ = cmd.Start()
}

func OpenFolder(path string) {
	cmd := exec.Command("explorer", path)
	_ = cmd.Start()
}

func CleanupOldExe() {
	exe, err := os.Executable()
	if err != nil {
		return
	}
	_ = os.Remove(exe + ".old")
	_ = os.Remove(exe + ".new")
}
