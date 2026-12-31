package updater

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/samanbeer/mcsoa-desktop/internal/paths"
	"github.com/samanbeer/mcsoa-desktop/internal/platform"
)

const (
	ManifestURL     = "https://github.com/samanbeer/MCSOA/releases/download/core-latest/update-manifest.json"
	BetaManifestURL = "https://github.com/samanbeer/MCSOA/releases/download/core-beta/update-manifest.json"
)

type UpdateManifest struct {
	CoreVersion        string            `json:"coreVersion"`
	CoreURL            string            `json:"coreUrl"`
	CoreSHA256         string            `json:"coreSha256"`
	CoreChangelog      string            `json:"coreChangelog"`
	WindowsVersionCode int               `json:"windowsVersionCode"`
	WindowsVersionName string            `json:"windowsVersionName"`
	WindowsURL         string            `json:"windowsUrl"`
	WindowsSHA256      string            `json:"windowsSha256"`
	WindowsChangelog   string            `json:"windowsChangelog"`
	MacOSVersionCode   int               `json:"macosVersionCode"`
	MacOSVersionName   string            `json:"macosVersionName"`
	MacOSURL           string            `json:"macosUrl"`
	MacOSSHA256        string            `json:"macosSha256"`
	MacOSChangelog     string            `json:"macosChangelog"`
	BunURLs            map[string]string `json:"bunUrls"`
	BunSHA256          map[string]string `json:"bunSha256"`
}

type UpdateCheckResult struct {
	Manifest            UpdateManifest `json:"manifest"`
	CoreUpdateAvailable bool           `json:"coreUpdateAvailable"`
	ExeUpdateAvailable  bool           `json:"exeUpdateAvailable"`
	RunningServers      int            `json:"runningServers"`
}

var httpClient = &http.Client{
	Timeout: 120 * time.Second,
}

// FetchManifest returns the stable manifest. Users of the beta channel get its Core on top.
func FetchManifest() (*UpdateManifest, error) {
	m, err := fetchManifestFrom(ManifestURL)
	if err != nil || !paths.LoadSettings().BetaUpdates {
		return m, err
	}
	// The beta manifest only describes the Core. Without one, stable updates keep working.
	if beta, err := fetchManifestFrom(BetaManifestURL); err == nil && beta.CoreURL != "" {
		m.CoreVersion = beta.CoreVersion
		m.CoreURL = beta.CoreURL
		m.CoreSHA256 = beta.CoreSHA256
		m.CoreChangelog = beta.CoreChangelog
	}
	return m, nil
}

func fetchManifestFrom(manifestURL string) (*UpdateManifest, error) {
	url := fmt.Sprintf("%s?t=%d", manifestURL, time.Now().Unix())
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "MCSOA-Desktop/0.1")
	req.Header.Set("Cache-Control", "no-cache, no-store")
	req.Header.Set("Pragma", "no-cache")

	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("manifest HTTP %d", resp.StatusCode)
	}
	var m UpdateManifest
	if err := json.NewDecoder(resp.Body).Decode(&m); err != nil {
		return nil, err
	}
	return &m, nil
}

func QueryRunningServers(port int) int {
	client := &http.Client{Timeout: 1500 * time.Millisecond}
	resp, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/api/health", port))
	if err != nil {
		return 0
	}
	defer resp.Body.Close()
	var h struct {
		RunningServers int `json:"runningServers"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&h); err != nil {
		return 0
	}
	return h.RunningServers
}

func CheckForUpdates(currentExeCode int, port int) (*UpdateCheckResult, error) {
	m, err := FetchManifest()
	if err != nil {
		return nil, err
	}
	installedCore := paths.ReadInstalledCoreVersion()
	coreAvail := m.CoreURL != "" && m.CoreVersion != "" && m.CoreVersion != "dev" && m.CoreVersion != installedCore
	exeAvail := false
	if runtime.GOOS == "darwin" {
		exeAvail = m.MacOSURL != "" && m.MacOSVersionCode > currentExeCode
	} else {
		exeAvail = m.WindowsURL != "" && m.WindowsVersionCode > currentExeCode
	}
	return &UpdateCheckResult{
		Manifest:            *m,
		CoreUpdateAvailable: coreAvail,
		ExeUpdateAvailable:  exeAvail,
		RunningServers:      QueryRunningServers(port),
	}, nil
}

func DownloadFile(url string, destPath string, onPercent func(int)) error {
	if err := os.MkdirAll(filepath.Dir(destPath), 0o755); err != nil {
		return err
	}
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "MCSOA-Desktop/0.1")

	resp, err := httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("download HTTP %d for %s", resp.StatusCode, url)
	}

	tmp := destPath + ".part"
	out, err := os.Create(tmp)
	if err != nil {
		return err
	}

	total := resp.ContentLength
	var downloaded int64
	lastPct := -1
	buf := make([]byte, 64*1024)

	for {
		n, readErr := resp.Body.Read(buf)
		if n > 0 {
			if _, wErr := out.Write(buf[:n]); wErr != nil {
				out.Close()
				os.Remove(tmp)
				return wErr
			}
			downloaded += int64(n)
			if total > 0 && onPercent != nil {
				pct := int((downloaded * 100) / total)
				if pct > 100 {
					pct = 100
				}
				if pct != lastPct {
					lastPct = pct
					onPercent(pct)
				}
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			out.Close()
			os.Remove(tmp)
			return readErr
		}
	}
	if err := out.Close(); err != nil {
		os.Remove(tmp)
		return err
	}
	_ = os.Remove(destPath)
	return os.Rename(tmp, destPath)
}

func SHA256File(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// VerifySHA256 checks a download. Nothing is executed or installed without a known checksum.
func VerifySHA256(path string, expected string, name string) error {
	if expected == "" {
		return fmt.Errorf("the update manifest has no checksum for %s", name)
	}
	actual, err := SHA256File(path)
	if err != nil {
		return err
	}
	if !strings.EqualFold(actual, expected) {
		return fmt.Errorf("%s SHA-256 checksum mismatch", name)
	}
	return nil
}

func ExtractTarGz(archivePath string, destDir string, skipTopDirs map[string]bool) error {
	f, err := os.Open(archivePath)
	if err != nil {
		return err
	}
	defer f.Close()

	gzr, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	defer gzr.Close()

	tr := tar.NewReader(gzr)
	cleanDest := filepath.Clean(destDir)

	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return err
		}

		rel := strings.TrimPrefix(filepath.ToSlash(hdr.Name), "./")
		rel = strings.TrimPrefix(rel, "/")
		if rel == "" {
			continue
		}

		top := strings.SplitN(rel, "/", 2)[0]
		if skipTopDirs[top] {
			continue
		}

		target := filepath.Join(cleanDest, filepath.FromSlash(rel))
		if !strings.HasPrefix(filepath.Clean(target), cleanDest) {
			continue
		}

		switch hdr.Typeflag {
		case tar.TypeDir:
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
		case tar.TypeReg, tar.TypeRegA:
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				return err
			}
			out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, os.FileMode(hdr.Mode)&0o777)
			if err != nil {
				return err
			}
			if _, err := io.Copy(out, tr); err != nil {
				out.Close()
				return err
			}
			out.Close()
		}
	}
	return nil
}

func ExtractSingleBinaryFromZip(zipPath string, targetBaseName string, destPath string) error {
	r, err := zip.OpenReader(zipPath)
	if err != nil {
		return err
	}
	defer r.Close()

	for _, f := range r.File {
		if f.FileInfo().IsDir() {
			continue
		}
		if strings.EqualFold(filepath.Base(f.Name), targetBaseName) {
			if err := os.MkdirAll(filepath.Dir(destPath), 0o755); err != nil {
				return err
			}
			rc, err := f.Open()
			if err != nil {
				return err
			}
			defer rc.Close()

			out, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
			if err != nil {
				return err
			}
			if _, err := io.Copy(out, rc); err != nil {
				out.Close()
				return err
			}
			return out.Close()
		}
	}
	return fmt.Errorf("binary %q not found inside %s", targetBaseName, zipPath)
}

func ApplyCoreUpdate(manifest *UpdateManifest, onProgress func(int, string)) error {
	tmpFile := filepath.Join(os.TempDir(), "mcsoa-core-update.tar.gz")
	defer os.Remove(tmpFile)

	onProgress(10, fmt.Sprintf("Downloading MCSOA Core %s...", manifest.CoreVersion))
	if err := DownloadFile(manifest.CoreURL, tmpFile, func(pct int) {
		onProgress(10+int(float64(pct)*0.60), fmt.Sprintf("Downloading MCSOA Core (%d%%)...", pct))
	}); err != nil {
		return err
	}

	onProgress(75, "Verifying SHA-256 checksum...")
	if err := VerifySHA256(tmpFile, manifest.CoreSHA256, "MCSOA Core"); err != nil {
		return err
	}

	onProgress(82, "Extracting Dashboard & Engine (preserving config)...")
	coreDir := paths.CoreDir()
	_ = os.RemoveAll(filepath.Join(coreDir, "frontend", "dist"))
	_ = os.RemoveAll(filepath.Join(coreDir, "backend", "dist"))

	if err := ExtractTarGz(tmpFile, coreDir, map[string]bool{"data": true}); err != nil {
		return err
	}

	onProgress(100, fmt.Sprintf("MCSOA Core %s ready!", manifest.CoreVersion))
	return nil
}

func ApplyExeSelfUpdate(manifest *UpdateManifest, onProgress func(int, string)) error {
	if runtime.GOOS == "darwin" {
		// On macOS, open the DMG download URL directly so Gatekeeper/Finder handles drag-to-Applications cleanly
		onProgress(100, "Opening macOS update download...")
		platform.OpenBrowser(manifest.MacOSURL)
		return nil
	}

	exePath, err := os.Executable()
	if err != nil {
		return err
	}
	newPath := exePath + ".new"
	oldPath := exePath + ".old"

	onProgress(5, fmt.Sprintf("Downloading MCSOA.exe v%s...", manifest.WindowsVersionName))
	if err := DownloadFile(manifest.WindowsURL, newPath, func(pct int) {
		onProgress(5+int(float64(pct)*0.82), fmt.Sprintf("Downloading MCSOA.exe (%d%%)...", pct))
	}); err != nil {
		return err
	}

	onProgress(90, "Verifying SHA-256 checksum...")
	if err := VerifySHA256(newPath, manifest.WindowsSHA256, "MCSOA.exe"); err != nil {
		_ = os.Remove(newPath)
		return err
	}

	onProgress(96, "Replacing MCSOA.exe and restarting...")
	_ = os.Remove(oldPath)
	if err := os.Rename(exePath, oldPath); err != nil {
		_ = os.Remove(newPath)
		return fmt.Errorf("could not swap running executable: %w", err)
	}
	if err := os.Rename(newPath, exePath); err != nil {
		_ = os.Rename(oldPath, exePath)
		return fmt.Errorf("could not move updated executable: %w", err)
	}

	// Launch the updated exe after a short delay so the old process exits cleanly
	// and releases its SingleInstanceLock + file lock before the new version starts.
	if err := platform.RelaunchDelayed(exePath); err != nil {
		return err
	}
	onProgress(100, "Restarting into updated MCSOA...")
	return nil
}
