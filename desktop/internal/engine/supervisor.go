package engine

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"sync"
	"time"

	"github.com/samanbeer/mcsoa-desktop/internal/paths"
	"github.com/samanbeer/mcsoa-desktop/internal/platform"
)

const MaxLogLines = 150

type StatusSnapshot struct {
	State        string `json:"state"` // stopped | starting | running | stopping | error
	Message      string `json:"message"`
	DashboardURL string `json:"dashboardUrl"`
	LanURL       string `json:"lanUrl"`
	CoreVersion  string `json:"coreVersion"`
}

type Supervisor struct {
	mu           sync.Mutex
	cmd          *exec.Cmd
	state        string
	message      string
	port         int
	logs         []string
	onStatus     func(StatusSnapshot)
	onLog        func(string)
	stoppingFlag bool
}

func NewSupervisor(onStatus func(StatusSnapshot), onLog func(string)) *Supervisor {
	return &Supervisor{
		state:    "stopped",
		message:  "Stopped",
		port:     3000,
		logs:     make([]string, 0, MaxLogLines),
		onStatus: onStatus,
		onLog:    onLog,
	}
}

func (s *Supervisor) appendLog(line string) {
	s.mu.Lock()
	if len(s.logs) >= MaxLogLines {
		s.logs = append(s.logs[1:], line)
	} else {
		s.logs = append(s.logs, line)
	}
	cb := s.onLog
	s.mu.Unlock()
	if cb != nil {
		cb(line)
	}
}

func (s *Supervisor) GetLogs() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]string, len(s.logs))
	copy(out, s.logs)
	return out
}

func (s *Supervisor) Snapshot() StatusSnapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	lan := DetectLanIP()
	return StatusSnapshot{
		State:        s.state,
		Message:      s.message,
		DashboardURL: fmt.Sprintf("http://localhost:%d/server", s.port),
		LanURL:       fmt.Sprintf("http://%s:%d/server", lan, s.port),
		CoreVersion:  paths.ReadInstalledCoreVersion(),
	}
}

func (s *Supervisor) setState(state, message string) {
	s.mu.Lock()
	s.state = state
	s.message = message
	cb := s.onStatus
	s.mu.Unlock()
	if cb != nil {
		cb(s.Snapshot())
	}
}

func (s *Supervisor) Start(settings paths.ManagerSettings) error {
	s.mu.Lock()
	if s.state == "running" || s.state == "starting" {
		s.mu.Unlock()
		return nil
	}
	s.port = settings.Port
	if s.port <= 0 {
		s.port = 3000
	}
	s.stoppingFlag = false
	s.mu.Unlock()

	s.setState("starting", "Starting MCSOA Engine...")
	s.appendLog(fmt.Sprintf("[MCSOA] Starting engine on port %d...", s.port))

	// If already healthy on port (e.g. lingering instance), verify its Core version before attaching.
	// If a stale backend is still running after a Core OTA update, shut it down so the new Core starts cleanly.
	if health, ok := s.fetchHealthInfo(s.port); ok {
		installed := paths.ReadInstalledCoreVersion()
		if !health.Stale && (installed == "" || installed == "none" || health.Version == installed) {
			s.appendLog(fmt.Sprintf("[MCSOA] Connected to running MCSOA Engine (%s).", health.Version))
			if settings.PreventSleep {
				platform.SetPreventSleep(true)
			}
			s.setState("running", "Online")
			return nil
		}
		s.appendLog(fmt.Sprintf("[MCSOA] Stale engine detected (running=%s, installed=%s) — restarting...", health.Version, installed))
		s.shutDownBackend(s.port)
	}

	bunPath := paths.BunExePath()
	entryPath := paths.CoreEntryPath()
	if _, err := os.Stat(bunPath); err != nil {
		s.setState("error", "Bun runtime missing")
		return err
	}
	if _, err := os.Stat(entryPath); err != nil {
		s.setState("error", "MCSOA Core missing")
		return err
	}

	cmd := exec.Command(bunPath, entryPath)
	cmd.Dir = paths.CoreDir()
	cmd.Env = append(
		os.Environ(),
		fmt.Sprintf("PORT=%d", s.port),
		"HOST=0.0.0.0",
		"NODE_ENV=production",
		"MC_DATA_DIR="+paths.ConfigDir(),
	)
	platform.HideWindow(cmd)

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		s.setState("error", err.Error())
		return err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		s.setState("error", err.Error())
		return err
	}

	if err := cmd.Start(); err != nil {
		s.appendLog("[ERROR] Failed to launch Bun: " + err.Error())
		s.setState("error", "Failed to start engine")
		return err
	}

	s.mu.Lock()
	s.cmd = cmd
	s.mu.Unlock()

	go s.streamPipe(stdout)
	go s.streamPipe(stderr)

	go func() {
		waitErr := cmd.Wait()
		s.mu.Lock()
		wasStopping := s.stoppingFlag
		if s.cmd == cmd {
			s.cmd = nil
		}
		s.mu.Unlock()
		platform.SetPreventSleep(false)

		if !wasStopping {
			if waitErr != nil {
				s.appendLog("[MCSOA] Engine exited: " + waitErr.Error())
				s.setState("error", "Engine stopped unexpectedly")
			} else {
				s.setState("stopped", "Stopped")
			}
		}
	}()

	// Poll health up to 25 seconds
	for i := 0; i < 50; i++ {
		if s.probeHealth(s.port) {
			if settings.PreventSleep {
				platform.SetPreventSleep(true)
			}
			s.setState("running", "Online")
			return nil
		}
		s.mu.Lock()
		st := s.state
		s.mu.Unlock()
		if st == "error" || st == "stopped" || st == "stopping" {
			return fmt.Errorf("engine failed during startup")
		}
		time.Sleep(500 * time.Millisecond)
	}

	s.appendLog("[ERROR] Timed out waiting for MCSOA web server.")
	s.setState("error", "Startup timed out")
	return fmt.Errorf("startup timed out")
}

func (s *Supervisor) Stop() {
	s.mu.Lock()
	if s.state == "stopped" || s.state == "stopping" {
		s.mu.Unlock()
		return
	}
	s.stoppingFlag = true
	port := s.port
	cmd := s.cmd
	s.mu.Unlock()

	s.setState("stopping", "Saving Minecraft worlds & stopping...")
	s.appendLog("[MCSOA] Saving worlds and stopping Minecraft servers...")
	// Also stops an adopted backend, where cmd == nil
	s.shutDownBackend(port)

	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
	platform.SetPreventSleep(false)
	s.appendLog("[MCSOA] Engine stopped.")
	s.setState("stopped", "Stopped")
}

func (s *Supervisor) streamPipe(r io.Reader) {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 64*1024), 512*1024)
	for scanner.Scan() {
		line := scanner.Text()
		if line != "" {
			s.appendLog(line)
		}
	}
}

type healthInfo struct {
	Version        string `json:"version"`
	Stale          bool   `json:"stale"`
	RunningServers int    `json:"runningServers"`
}

func (s *Supervisor) fetchHealthInfo(port int) (healthInfo, bool) {
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/api/health", port))
	if err != nil {
		return healthInfo{}, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return healthInfo{}, false
	}
	var info healthInfo
	if err := json.NewDecoder(resp.Body).Decode(&info); err != nil {
		return healthInfo{Version: "unknown"}, true
	}
	return info, true
}

func (s *Supervisor) requestBackendShutdown(port int) {
	client := &http.Client{Timeout: 1500 * time.Millisecond}
	req, err := http.NewRequest("POST", fmt.Sprintf("http://127.0.0.1:%d/api/internal/shutdown", port), nil)
	if err != nil {
		return
	}
	if resp, err := client.Do(req); err == nil {
		resp.Body.Close()
	}
}

func (s *Supervisor) probeHealth(port int) bool {
	client := &http.Client{Timeout: 800 * time.Millisecond}
	resp, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/api/health", port))
	if err != nil {
		return false
	}
	resp.Body.Close()
	return resp.StatusCode == 200
}

// shutDownBackend asks the backend to save and stop all Minecraft servers and to exit, and waits
// for it. The backend ends a server that hangs after about 45 s itself, so killing it earlier could
// only lose a world. It works with the dashboard login enabled.
func (s *Supervisor) shutDownBackend(port int) {
	s.requestBackendShutdown(port)
	start := time.Now()
	idleSince := start
	misses := 0
	for time.Since(idleSince) < 4*time.Second && time.Since(start) < 60*time.Second {
		time.Sleep(250 * time.Millisecond)
		health, up := s.fetchHealthInfo(port)
		if !up {
			// A busy computer may miss one answer while it saves the world
			if misses++; misses >= 3 {
				return
			}
			continue
		}
		misses = 0
		if health.RunningServers > 0 {
			idleSince = time.Now()
		}
	}
	s.appendLog("[MCSOA] The engine did not exit in time.")
}

func DetectLanIP() string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return "127.0.0.1"
	}
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, addr := range addrs {
			ipNet, ok := addr.(*net.IPNet)
			if !ok {
				continue
			}
			ip4 := ipNet.IP.To4()
			if ip4 != nil && !ip4.IsLoopback() && ip4.IsPrivate() {
				return ip4.String()
			}
		}
	}
	return "127.0.0.1"
}
