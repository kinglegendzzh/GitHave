package services

import (
	"bufio"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
)

// GoServiceManager manages the lifecycle of external Go binary services
// (app, bot, fm_http). Replaces Electron's child_process management with
// native Go process control including port management, health checks,
// and log streaming.
type GoServiceManager struct {
	mu       sync.Mutex
	services map[string]*goServiceInstance
}

// goServiceInstance represents a running Go binary service
type goServiceInstance struct {
	cmd      *exec.Cmd
	name     string
	port     int
	logBuf   []string
	logMu    sync.Mutex
	healthy  bool
	startedAt time.Time
}

// GoServiceConfig defines the configuration for each Go service
type GoServiceConfig struct {
	Name       string `json:"name"`
	Port       int    `json:"port"`
	BinaryName string `json:"binaryName"`
}

// GoServiceStatus represents the status of a managed Go service
type GoServiceStatus struct {
	Name      string `json:"name"`
	Running   bool   `json:"running"`
	Healthy   bool   `json:"healthy"`
	PID       int    `json:"pid"`
	Port      int    `json:"port"`
	Uptime    string `json:"uptime"`
	LogLines  int    `json:"logLines"`
}

// GoServiceStartResult represents the result of starting a service
type GoServiceStartResult struct {
	Success bool   `json:"success"`
	PID     int    `json:"pid"`
	Port    int    `json:"port"`
	Error   string `json:"error,omitempty"`
}

// Known service port assignments (matching Electron constants)
var serviceConfigs = map[string]GoServiceConfig{
	"app":     {Name: "app", Port: 19151, BinaryName: "app"},
	"bot":     {Name: "bot", Port: 19150, BinaryName: "bot"},
	"fm_http": {Name: "fm_http", Port: 5532, BinaryName: "fm_http"},
}

func NewGoServiceManager() *GoServiceManager {
	log.Println("[GoServiceManager] Initialized")
	return &GoServiceManager{
		services: make(map[string]*goServiceInstance),
	}
}

// GetServiceConfigs returns the configuration for all known services
func (g *GoServiceManager) GetServiceConfigs() map[string]GoServiceConfig {
	return serviceConfigs
}

// StartService starts a Go binary service with the given configuration
func (g *GoServiceManager) StartService(name string, configPath string) GoServiceStartResult {
	g.mu.Lock()
	defer g.mu.Unlock()

	config, exists := serviceConfigs[name]
	if !exists {
		return GoServiceStartResult{
			Success: false,
			Error:   fmt.Sprintf("unknown service: %s", name),
		}
	}

	// Check if already running
	if inst, ok := g.services[name]; ok {
		if inst.cmd != nil && inst.cmd.Process != nil {
			if err := inst.cmd.Process.Signal(syscall.Signal(0)); err == nil {
				log.Printf("[GoServiceManager] Service '%s' is already running (PID: %d)", name, inst.cmd.Process.Pid)
				return GoServiceStartResult{
					Success: true,
					PID:     inst.cmd.Process.Pid,
					Port:    config.Port,
				}
			}
		}
		// Previous instance is dead, clean up
		delete(g.services, name)
	}

	// Clear occupied port before starting
	if err := g.clearPort(config.Port); err != nil {
		log.Printf("[GoServiceManager] Warning: failed to clear port %d: %v", config.Port, err)
	}

	// Resolve binary path
	binaryPath := g.resolveBinaryPath(config.BinaryName)
	if binaryPath == "" {
		return GoServiceStartResult{
			Success: false,
			Error:   fmt.Sprintf("binary not found: %s", config.BinaryName),
		}
	}

	// Build command arguments
	var args []string
	switch name {
	case "app":
		dbPath := g.resolveDataPath("githave.db")
		args = []string{"-config", configPath, "-db", dbPath}
	case "bot":
		args = []string{"-config", configPath}
	case "fm_http":
		args = []string{"-config", configPath}
	}

	log.Printf("[GoServiceManager] Starting '%s': %s %s", name, binaryPath, strings.Join(args, " "))

	cmd := exec.Command(binaryPath, args...)
	cmd.Dir = filepath.Dir(binaryPath)

	// Set environment with proxy if detected
	cmd.Env = os.Environ()

	// Create pipes for stdout/stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return GoServiceStartResult{Success: false, Error: fmt.Sprintf("stdout pipe error: %v", err)}
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return GoServiceStartResult{Success: false, Error: fmt.Sprintf("stderr pipe error: %v", err)}
	}

	// Start the process
	if err := cmd.Start(); err != nil {
		log.Printf("[GoServiceManager] Failed to start '%s': %v", name, err)
		return GoServiceStartResult{
			Success: false,
			Error:   fmt.Sprintf("start error: %v", err),
		}
	}

	instance := &goServiceInstance{
		cmd:       cmd,
		name:      name,
		port:      config.Port,
		logBuf:    make([]string, 0, 100),
		startedAt: time.Now(),
	}

	g.services[name] = instance

	// Stream stdout/stderr to log buffer
	go g.streamLogs(instance, stdout, "stdout")
	go g.streamLogs(instance, stderr, "stderr")

	// Monitor process exit
	go func() {
		err := cmd.Wait()
		g.mu.Lock()
		if _, ok := g.services[name]; ok {
			delete(g.services, name)
		}
		g.mu.Unlock()
		if err != nil {
			log.Printf("[GoServiceManager] Service '%s' exited with error: %v", name, err)
		} else {
			log.Printf("[GoServiceManager] Service '%s' exited normally", name)
		}
	}()

	// Start health check polling
	go g.healthCheckLoop(name, config.Port)

	log.Printf("[GoServiceManager] Service '%s' started (PID: %d, port: %d)", name, cmd.Process.Pid, config.Port)

	return GoServiceStartResult{
		Success: true,
		PID:     cmd.Process.Pid,
		Port:    config.Port,
	}
}

// StopService stops a running Go service gracefully
func (g *GoServiceManager) StopService(name string) error {
	g.mu.Lock()
	defer g.mu.Unlock()

	inst, exists := g.services[name]
	if !exists {
		log.Printf("[GoServiceManager] Service '%s' is not running", name)
		return nil
	}

	if inst.cmd != nil && inst.cmd.Process != nil {
		log.Printf("[GoServiceManager] Stopping '%s' (PID: %d)", name, inst.cmd.Process.Pid)

		// Send SIGTERM first for graceful shutdown
		if runtime.GOOS != "windows" {
			_ = inst.cmd.Process.Signal(syscall.SIGTERM)
			// Wait up to 3 seconds for graceful exit
			done := make(chan error, 1)
			go func() { done <- inst.cmd.Wait() }()
			select {
			case <-done:
				// Process exited gracefully
			case <-time.After(3 * time.Second):
				// Force kill after timeout
				_ = inst.cmd.Process.Kill()
			}
		} else {
			_ = inst.cmd.Process.Kill()
		}
	}

	// Clean up port
	config, ok := serviceConfigs[name]
	if ok {
		_ = g.clearPort(config.Port)
	}

	delete(g.services, name)
	log.Printf("[GoServiceManager] Service '%s' stopped", name)
	return nil
}

// GetStatus returns the status of a specific service
func (g *GoServiceManager) GetStatus(name string) GoServiceStatus {
	g.mu.Lock()
	defer g.mu.Unlock()

	config, configExists := serviceConfigs[name]
	inst, running := g.services[name]

	status := GoServiceStatus{
		Name: name,
		Port: 0,
	}

	if configExists {
		status.Port = config.Port
	}

	if !running || inst.cmd == nil || inst.cmd.Process == nil {
		return status
	}

	// Check if process is still alive
	if err := inst.cmd.Process.Signal(syscall.Signal(0)); err != nil {
		return status
	}

	status.Running = true
	status.PID = inst.cmd.Process.Pid
	status.Healthy = inst.healthy
	status.Uptime = time.Since(inst.startedAt).Round(time.Second).String()

	inst.logMu.Lock()
	status.LogLines = len(inst.logBuf)
	inst.logMu.Unlock()

	return status
}

// GetAllStatus returns the status of all known services
func (g *GoServiceManager) GetAllStatus() []GoServiceStatus {
	var statuses []GoServiceStatus
	for name := range serviceConfigs {
		statuses = append(statuses, g.GetStatus(name))
	}
	return statuses
}

// GetLogs returns buffered log lines for a service and optionally clears them
func (g *GoServiceManager) GetLogs(name string, clearAfterRead bool) []string {
	g.mu.Lock()
	inst, exists := g.services[name]
	g.mu.Unlock()

	if !exists {
		return nil
	}

	inst.logMu.Lock()
	defer inst.logMu.Unlock()

	if len(inst.logBuf) == 0 {
		return nil
	}

	logs := make([]string, len(inst.logBuf))
	copy(logs, inst.logBuf)

	if clearAfterRead {
		inst.logBuf = inst.logBuf[:0]
	}

	return logs
}

// CheckHealth performs an HTTP health check on a service
func (g *GoServiceManager) CheckHealth(name string) bool {
	config, exists := serviceConfigs[name]
	if !exists {
		return false
	}

	url := fmt.Sprintf("http://127.0.0.1:%d/ping", config.Port)
	client := &http.Client{Timeout: 2 * time.Second}

	resp, err := client.Get(url)
	if err != nil {
		return false
	}
	defer resp.Body.Close()

	return resp.StatusCode >= 200 && resp.StatusCode < 400
}

// StopAll stops all running services (called on app exit)
func (g *GoServiceManager) StopAll() {
	g.mu.Lock()
	names := make([]string, 0, len(g.services))
	for name := range g.services {
		names = append(names, name)
	}
	g.mu.Unlock()

	log.Printf("[GoServiceManager] Stopping all services (%d running)", len(names))
	for _, name := range names {
		_ = g.StopService(name)
	}
}

// --- Internal helpers ---

// streamLogs reads from a pipe and appends to the service log buffer
func (g *GoServiceManager) streamLogs(inst *goServiceInstance, pipe io.ReadCloser, source string) {
	scanner := bufio.NewScanner(pipe)
	// Increase buffer size for large log lines
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	for scanner.Scan() {
		line := scanner.Text()

		inst.logMu.Lock()
		// Keep buffer capped at 500 lines
		if len(inst.logBuf) >= 500 {
			inst.logBuf = inst.logBuf[1:]
		}
		inst.logBuf = append(inst.logBuf, fmt.Sprintf("[%s] %s", source, line))
		inst.logMu.Unlock()
	}
}

// healthCheckLoop periodically checks service health
func (g *GoServiceManager) healthCheckLoop(name string, port int) {
	// Wait a bit for service to start
	time.Sleep(2 * time.Second)

	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()

	url := fmt.Sprintf("http://127.0.0.1:%d/ping", port)
	client := &http.Client{Timeout: 2 * time.Second}

	for range ticker.C {
		g.mu.Lock()
		inst, exists := g.services[name]
		g.mu.Unlock()

		if !exists {
			return // Service was stopped
		}

		resp, err := client.Get(url)
		healthy := false
		if err == nil {
			healthy = resp.StatusCode >= 200 && resp.StatusCode < 400
			resp.Body.Close()
		}

		g.mu.Lock()
		if inst2, ok := g.services[name]; ok {
			inst2.healthy = healthy
		}
		g.mu.Unlock()

		if !healthy && inst.healthy {
			log.Printf("[GoServiceManager] Service '%s' became unhealthy", name)
		}
	}
}

// clearPort kills any process occupying the given port
func (g *GoServiceManager) clearPort(port int) error {
	// Try to listen on the port to check if it's free
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err == nil {
		ln.Close()
		return nil // Port is free
	}

	log.Printf("[GoServiceManager] Port %d is occupied, attempting to clear...", port)

	// Platform-specific port cleanup
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin", "linux":
		// Use lsof to find PID and kill it
		cmd = exec.Command("sh", "-c", fmt.Sprintf("lsof -ti tcp:%d | xargs kill -9 2>/dev/null", port))
	case "windows":
		cmd = exec.Command("cmd", "/c", fmt.Sprintf("for /f \"tokens=5\" %%a in ('netstat -aon ^| findstr :%d') do taskkill /F /PID %%a", port))
	}

	if cmd != nil {
		output, err := cmd.CombinedOutput()
		if err != nil {
			log.Printf("[GoServiceManager] Port cleanup for %d result: %s (err: %v)", port, string(output), err)
		} else {
			log.Printf("[GoServiceManager] Port %d cleared", port)
		}
		// Wait for port to actually free up
		time.Sleep(500 * time.Millisecond)
	}

	return nil
}

// resolveBinaryPath finds the Go binary relative to the Wails executable
func (g *GoServiceManager) resolveBinaryPath(binaryName string) string {
	if runtime.GOOS == "windows" {
		binaryName += ".exe"
	}

	// Strategy 1: Same directory as the Wails executable
	execPath, err := os.Executable()
	if err == nil {
		candidate := filepath.Join(filepath.Dir(execPath), binaryName)
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}

		// Strategy 2: ../bin/ relative to executable (dev mode)
		candidate = filepath.Join(filepath.Dir(execPath), "..", "bin", binaryName)
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}

		// Strategy 3: Resources directory (macOS app bundle)
		candidate = filepath.Join(filepath.Dir(execPath), "..", "Resources", binaryName)
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
	}

	// Strategy 4: Look in the original githave bin directory (development)
	home, _ := os.UserHomeDir()
	devPaths := []string{
		filepath.Join(home, "Public", "openProject", "githave", "bin", binaryName),
	}
	for _, p := range devPaths {
		if _, err := os.Stat(p); err == nil {
			log.Printf("[GoServiceManager] Found binary at dev path: %s", p)
			return p
		}
	}

	log.Printf("[GoServiceManager] Binary not found: %s", binaryName)
	return ""
}

// resolveDataPath finds a data file (e.g., githave.db)
func (g *GoServiceManager) resolveDataPath(filename string) string {
	execPath, err := os.Executable()
	if err == nil {
		candidate := filepath.Join(filepath.Dir(execPath), filename)
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
	}

	// Dev fallback
	home, _ := os.UserHomeDir()
	devPath := filepath.Join(home, "Public", "openProject", "githave", "bin", filename)
	if _, err := os.Stat(devPath); err == nil {
		return devPath
	}

	// Return the base path anyway (will be created on first use)
	if execPath != "" {
		return filepath.Join(filepath.Dir(execPath), filename)
	}
	return filename
}
