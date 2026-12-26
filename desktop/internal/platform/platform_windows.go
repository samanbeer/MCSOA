//go:build windows

package platform

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

const (
	esContinuous           = 0x80000000
	esSystemRequired       = 0x00000001
	createNoWindow         = 0x08000000
	createNewProcessGroup  = 0x00000200
	createBreakawayFromJob = 0x01000000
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

func RelaunchDelayed(exePath string) error {
	// Write a tiny self-deleting .cmd helper in %TEMP% so:
	// 1. Go's Windows argv quote-escaping never mangles `start "" "C:\...\MCSOA.exe"`
	// 2. It waits for our exact old PID to exit (releasing Wails SingleInstanceLock) before launching
	pid := os.Getpid()
	batPath := filepath.Join(os.TempDir(), fmt.Sprintf("mcsoa-relaunch-%d.cmd", pid))
	batContent := fmt.Sprintf(
		"@echo off\r\n"+
			"set /a tries=0\r\n"+
			":waitloop\r\n"+
			"tasklist /FI \"PID eq %d\" 2>nul | find /I \"%d\" >nul\r\n"+
			"if not errorlevel 1 (\r\n"+
			"  set /a tries+=1\r\n"+
			"  if %%tries%% LSS 30 (\r\n"+
			"    ping -n 2 127.0.0.1 >nul\r\n"+
			"    goto waitloop\r\n"+
			"  )\r\n"+
			")\r\n"+
			"ping -n 2 127.0.0.1 >nul\r\n"+
			"start \"\" \"%s\"\r\n"+
			"del /f /q \"%%~f0\" >nul 2>&1\r\n",
		pid, pid, exePath,
	)

	if err := os.WriteFile(batPath, []byte(batContent), 0o700); err != nil {
		return err
	}

	cmd := exec.Command("cmd.exe", "/C", batPath)
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: createNoWindow | createNewProcessGroup,
	}
	return cmd.Start()
}

func CleanupOldExe() {
	exe, err := os.Executable()
	if err != nil {
		return
	}
	go func() {
		// Retry for a few seconds until the previous process fully releases the .old file handle
		for i := 0; i < 8; i++ {
			errOld := os.Remove(exe + ".old")
			_ = os.Remove(exe + ".new")
			if errOld == nil || os.IsNotExist(errOld) {
				return
			}
			time.Sleep(1 * time.Second)
		}
	}()
}
