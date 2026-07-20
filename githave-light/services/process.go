package services

import (
	"fmt"
	"log"
	"os"
	"os/exec"
	"runtime"
	"sync"
	"syscall"
)

// ProcessService manages external Go binary processes (app, bot, fm, fm_http).
// Replaces Electron's preload APIs: startApp, stopApp, startBot, stopBot,
// startFmHttp, stopFmHttp, checkAppHealth, checkBotHealth, checkFmHttpHealth
type ProcessService struct {
	mu        sync.Mutex
	processes map[string]*exec.Cmd
}

func NewProcessService() *ProcessService {
	log.Println("[ProcessService] Initialized")
	return &ProcessService{
		processes: make(map[string]*exec.Cmd),
	}
}

// ProcessStatus represents the status of a managed process
type ProcessStatus struct {
	Name    string `json:"name"`
	Running bool   `json:"running"`
	PID     int    `json:"pid"`
}

// StartProcess starts a named process with the given binary path and arguments
func (p *ProcessService) StartProcess(name string, binaryPath string, args []string) error {
	p.mu.Lock()
	defer p.mu.Unlock()

	// Check if process is already running
	if cmd, exists := p.processes[name]; exists && cmd.Process != nil {
		if err := cmd.Process.Signal(syscall.Signal(0)); err == nil {
			log.Printf("[ProcessService] Process '%s' is already running (PID: %d)", name, cmd.Process.Pid)
			return fmt.Errorf("process '%s' is already running", name)
		}
	}

	// Verify binary exists
	if _, err := os.Stat(binaryPath); os.IsNotExist(err) {
		log.Printf("[ProcessService] Binary not found: %s", binaryPath)
		return fmt.Errorf("binary not found: %s", binaryPath)
	}

	cmd := exec.Command(binaryPath, args...)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr

	if err := cmd.Start(); err != nil {
		log.Printf("[ProcessService] Failed to start process '%s': %v", name, err)
		return err
	}

	p.processes[name] = cmd
	log.Printf("[ProcessService] Started process '%s' (PID: %d, binary: %s)", name, cmd.Process.Pid, binaryPath)

	// Monitor process exit in background
	go func() {
		err := cmd.Wait()
		p.mu.Lock()
		delete(p.processes, name)
		p.mu.Unlock()
		if err != nil {
			log.Printf("[ProcessService] Process '%s' exited with error: %v", name, err)
		} else {
			log.Printf("[ProcessService] Process '%s' exited normally", name)
		}
	}()

	return nil
}

// StopProcess stops a named process gracefully
func (p *ProcessService) StopProcess(name string) error {
	p.mu.Lock()
	defer p.mu.Unlock()

	cmd, exists := p.processes[name]
	if !exists {
		log.Printf("[ProcessService] Process '%s' is not running", name)
		return nil
	}

	if cmd.Process == nil {
		delete(p.processes, name)
		return nil
	}

	log.Printf("[ProcessService] Stopping process '%s' (PID: %d)", name, cmd.Process.Pid)

	// Send SIGTERM first (graceful shutdown)
	if runtime.GOOS == "windows" {
		if err := cmd.Process.Kill(); err != nil {
			log.Printf("[ProcessService] Failed to kill process '%s': %v", name, err)
			return err
		}
	} else {
		if err := cmd.Process.Signal(syscall.SIGTERM); err != nil {
			log.Printf("[ProcessService] Failed to send SIGTERM to process '%s', trying SIGKILL: %v", name, err)
			if err := cmd.Process.Kill(); err != nil {
				return err
			}
		}
	}

	delete(p.processes, name)
	log.Printf("[ProcessService] Process '%s' stopped", name)
	return nil
}

// GetProcessStatus returns the status of a named process
func (p *ProcessService) GetProcessStatus(name string) ProcessStatus {
	p.mu.Lock()
	defer p.mu.Unlock()

	cmd, exists := p.processes[name]
	if !exists || cmd.Process == nil {
		return ProcessStatus{Name: name, Running: false, PID: 0}
	}

	// Check if process is still alive
	if err := cmd.Process.Signal(syscall.Signal(0)); err != nil {
		return ProcessStatus{Name: name, Running: false, PID: 0}
	}

	return ProcessStatus{Name: name, Running: true, PID: cmd.Process.Pid}
}

// StopAll stops all managed processes (called on app exit)
func (p *ProcessService) StopAll() {
	p.mu.Lock()
	defer p.mu.Unlock()

	log.Printf("[ProcessService] Stopping all processes (%d running)", len(p.processes))
	for name, cmd := range p.processes {
		if cmd.Process != nil {
			log.Printf("[ProcessService] Stopping process '%s' (PID: %d)", name, cmd.Process.Pid)
			_ = cmd.Process.Kill()
		}
	}
	p.processes = make(map[string]*exec.Cmd)
	log.Println("[ProcessService] All processes stopped")
}

// ExecuteCommand runs a shell command and returns its output
func (p *ProcessService) ExecuteCommand(command string) (string, error) {
	log.Printf("[ProcessService] Executing command: %s", command)

	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.Command("cmd", "/c", command)
	} else {
		cmd = exec.Command("sh", "-c", command)
	}

	output, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("[ProcessService] Command failed: %v, output: %s", err, string(output))
		return string(output), err
	}

	return string(output), nil
}
