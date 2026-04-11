package services

import (
	"bufio"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"unicode/utf8"
)

// UtilService provides miscellaneous utility methods.
// Replaces Electron's preload APIs: isText, checkPythonIPC, checkBrewInstalled,
// installPackage, getStaticFileList, stat, showMessageBox, etc.
type UtilService struct{}

func NewUtilService() *UtilService {
	log.Println("[UtilService] Initialized")
	return &UtilService{}
}

// IsTextFile checks whether a file appears to be text (not binary)
func (u *UtilService) IsTextFile(filePath string) bool {
	file, err := os.Open(filePath)
	if err != nil {
		log.Printf("[UtilService] IsTextFile error: %v", err)
		return false
	}
	defer file.Close()

	// Read first 8KB
	buf := make([]byte, 8192)
	n, err := file.Read(buf)
	if err != nil && n == 0 {
		return false
	}

	// Check if content is valid UTF-8 and has no null bytes
	sample := buf[:n]
	if !utf8.Valid(sample) {
		return false
	}
	for _, b := range sample {
		if b == 0 {
			return false
		}
	}

	return true
}

// CheckPython checks whether Python is installed and returns version info
func (u *UtilService) CheckPython() map[string]interface{} {
	result := map[string]interface{}{
		"installed": false,
		"version":   "",
		"path":      "",
	}

	// Try python3 first
	for _, cmd := range []string{"python3", "python"} {
		path, err := exec.LookPath(cmd)
		if err != nil {
			continue
		}

		out, err := exec.Command(cmd, "--version").CombinedOutput()
		if err == nil {
			result["installed"] = true
			result["version"] = strings.TrimSpace(string(out))
			result["path"] = path
			break
		}
	}

	return result
}

// CheckBrewInstalled checks whether Homebrew is installed (macOS only)
func (u *UtilService) CheckBrewInstalled() map[string]interface{} {
	result := map[string]interface{}{
		"installed": false,
		"version":   "",
	}

	if runtime.GOOS != "darwin" {
		return result
	}

	path, err := exec.LookPath("brew")
	if err != nil {
		return result
	}

	result["installed"] = true
	result["path"] = path

	if out, err := exec.Command("brew", "--version").Output(); err == nil {
		lines := strings.SplitN(string(out), "\n", 2)
		if len(lines) > 0 {
			result["version"] = strings.TrimSpace(lines[0])
		}
	}

	return result
}

// InstallPackage installs a package via the system package manager
func (u *UtilService) InstallPackage(packageName string) (string, error) {
	log.Printf("[UtilService] Installing package: %s", packageName)

	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("brew", "install", packageName)
	case "linux":
		// Detect package manager
		if _, err := exec.LookPath("apt-get"); err == nil {
			cmd = exec.Command("sudo", "apt-get", "install", "-y", packageName)
		} else if _, err := exec.LookPath("yum"); err == nil {
			cmd = exec.Command("sudo", "yum", "install", "-y", packageName)
		} else {
			return "", fmt.Errorf("no supported package manager found")
		}
	default:
		return "", fmt.Errorf("package installation not supported on %s", runtime.GOOS)
	}

	output, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("[UtilService] Install failed for '%s': %v", packageName, err)
		return string(output), err
	}

	log.Printf("[UtilService] Install succeeded for '%s'", packageName)
	return string(output), nil
}

// GetStaticFileList returns a list of files in a directory with optional subdirectory
func (u *UtilService) GetStaticFileList(dirPath string, subPath string, isDir bool) ([]map[string]interface{}, error) {
	fullPath := dirPath
	if subPath != "" {
		fullPath = dirPath + "/" + subPath
	}

	entries, err := os.ReadDir(fullPath)
	if err != nil {
		return nil, err
	}

	var result []map[string]interface{}
	for _, entry := range entries {
		if isDir && !entry.IsDir() {
			continue
		}
		if !isDir && entry.IsDir() {
			continue
		}

		info, _ := entry.Info()
		item := map[string]interface{}{
			"name":  entry.Name(),
			"isDir": entry.IsDir(),
		}
		if info != nil {
			item["size"] = info.Size()
			item["modTime"] = info.ModTime().UnixMilli()
		}
		result = append(result, item)
	}

	return result, nil
}

// CheckMemoryFlashStatus checks the status of a FlashMemory project
func (u *UtilService) CheckMemoryFlashStatus(localPath string) map[string]interface{} {
	result := map[string]interface{}{
		"exists":          false,
		"indexing":        false,
		"hasDb":           false,
		"hasFullIndex":    false,
		"moduleAnalyzing": false,
	}

	// Check if the project exists
	fmDir := localPath + "/.fm"
	if _, err := os.Stat(fmDir); err == nil {
		result["exists"] = true
	}

	// Check if database exists
	dbPath := fmDir + "/memory.db"
	if _, err := os.Stat(dbPath); err == nil {
		result["hasDb"] = true
	}

	// Check if full index exists
	indexPath := fmDir + "/full_index.json"
	if _, err := os.Stat(indexPath); err == nil {
		result["hasFullIndex"] = true
	}

	// Check if indexing is in progress (lock file)
	lockPath := fmDir + "/.lock"
	if _, err := os.Stat(lockPath); err == nil {
		result["indexing"] = true
	}

	return result
}

// ListOllamaModels lists installed Ollama models (moved from GitService for better organization)
func (u *UtilService) ListOllamaModels() ([]map[string]string, error) {
	cmd := exec.Command("ollama", "list")
	output, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("failed to list models: %w", err)
	}

	var models []map[string]string
	scanner := bufio.NewScanner(strings.NewReader(string(output)))
	firstLine := true
	for scanner.Scan() {
		line := scanner.Text()
		if firstLine {
			firstLine = false
			continue // Skip header line
		}
		fields := strings.Fields(line)
		if len(fields) >= 2 {
			models = append(models, map[string]string{
				"name": fields[0],
				"size": fields[1],
			})
		}
	}

	return models, nil
}

// CheckModelInstalled checks if a specific Ollama model is installed
func (u *UtilService) CheckModelInstalled(modelName string) bool {
	cmd := exec.Command("ollama", "list")
	output, err := cmd.Output()
	if err != nil {
		return false
	}

	return strings.Contains(string(output), modelName)
}

// RemoveModel removes an Ollama model
func (u *UtilService) RemoveModel(modelName string) error {
	log.Printf("[UtilService] Removing model: %s", modelName)
	cmd := exec.Command("ollama", "rm", modelName)
	output, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("[UtilService] Remove model failed: %v, output: %s", err, string(output))
		return err
	}
	return nil
}

// CheckURL verifies a URL is reachable
func (u *UtilService) CheckURL(url string) map[string]interface{} {
	result := map[string]interface{}{
		"reachable":  false,
		"statusCode": 0,
	}

	resp, err := http.Get(url)
	if err != nil {
		result["error"] = err.Error()
		return result
	}
	defer resp.Body.Close()

	result["reachable"] = resp.StatusCode >= 200 && resp.StatusCode < 400
	result["statusCode"] = resp.StatusCode
	return result
}
