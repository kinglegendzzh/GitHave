package services

import (
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"runtime"
	"sync"

	"github.com/creack/pty"
)

// TerminalService provides PTY-based terminal emulation to the frontend.
// Replaces Electron's node-pty preload APIs: terminalInit, terminalWrite,
// terminalResize, terminalDestroy.
//
// Uses github.com/creack/pty for full PTY support on macOS and Linux.
// Windows uses ConPTY via os/exec (limited but functional).
type TerminalService struct {
	mu        sync.Mutex
	terminals map[string]*ptyInstance
	nextID    int
}

type ptyInstance struct {
	cmd    *exec.Cmd
	pty    *os.File
	buf    []byte
	closed bool
}

func NewTerminalService() *TerminalService {
	log.Println("[TerminalService] Initialized with creack/pty support")
	return &TerminalService{
		terminals: make(map[string]*ptyInstance),
	}
}

// TerminalInitOptions represents initialization options for a terminal
type TerminalInitOptions struct {
	Cols int    `json:"cols"`
	Rows int    `json:"rows"`
	Cwd  string `json:"cwd"`
	Env  []string `json:"env,omitempty"`
}

// TerminalInitResult represents the result of terminal initialization
type TerminalInitResult struct {
	TerminalID string `json:"terminalId"`
	Success    bool   `json:"success"`
	Error      string `json:"error,omitempty"`
}

// Init creates a new PTY terminal instance
func (t *TerminalService) Init(options TerminalInitOptions) TerminalInitResult {
	t.mu.Lock()
	defer t.mu.Unlock()

	t.nextID++
	terminalID := fmt.Sprintf("term-%d", t.nextID)

	// Determine shell
	shellCmd := t.getShell()

	log.Printf("[TerminalService] Creating PTY terminal '%s' (shell: %s, cwd: %s, cols: %d, rows: %d)",
		terminalID, shellCmd, options.Cwd, options.Cols, options.Rows)

	cmd := exec.Command(shellCmd)

	// Set working directory
	if options.Cwd != "" {
		cmd.Dir = options.Cwd
	}

	// Set environment
	cmd.Env = os.Environ()
	if len(options.Env) > 0 {
		cmd.Env = append(cmd.Env, options.Env...)
	}
	// Set TERM for proper terminal behavior
	cmd.Env = append(cmd.Env, "TERM=xterm-256color")

	// Set initial window size
	winSize := &pty.Winsize{
		Rows: uint16(options.Rows),
		Cols: uint16(options.Cols),
	}

	// Start the command with a PTY
	ptmx, err := pty.StartWithSize(cmd, winSize)
	if err != nil {
		log.Printf("[TerminalService] Failed to start PTY '%s': %v", terminalID, err)
		return TerminalInitResult{
			TerminalID: terminalID,
			Success:    false,
			Error:      err.Error(),
		}
	}

	instance := &ptyInstance{
		cmd: cmd,
		pty: ptmx,
		buf: make([]byte, 0),
	}

	t.terminals[terminalID] = instance

	// Start reading PTY output in background
	go t.readLoop(terminalID, instance)

	log.Printf("[TerminalService] PTY terminal '%s' created successfully (PID: %d)", terminalID, cmd.Process.Pid)

	return TerminalInitResult{
		TerminalID: terminalID,
		Success:    true,
	}
}

// readLoop continuously reads from PTY and buffers output
func (t *TerminalService) readLoop(terminalID string, instance *ptyInstance) {
	buf := make([]byte, 4096)
	for {
		n, err := instance.pty.Read(buf)
		if err != nil {
			if err != io.EOF {
				log.Printf("[TerminalService] Read error on '%s': %v", terminalID, err)
			}
			t.mu.Lock()
			instance.closed = true
			t.mu.Unlock()
			log.Printf("[TerminalService] PTY '%s' read loop ended", terminalID)
			return
		}
		if n > 0 {
			t.mu.Lock()
			// Keep buffer capped at 64KB to prevent memory bloat
			instance.buf = append(instance.buf, buf[:n]...)
			if len(instance.buf) > 65536 {
				instance.buf = instance.buf[len(instance.buf)-65536:]
			}
			t.mu.Unlock()
		}
	}
}

// Read returns buffered terminal output and clears the buffer.
// The frontend should poll this method periodically (e.g. via setInterval).
func (t *TerminalService) Read(terminalID string) (string, error) {
	t.mu.Lock()
	defer t.mu.Unlock()

	instance, exists := t.terminals[terminalID]
	if !exists {
		return "", fmt.Errorf("terminal '%s' not found", terminalID)
	}

	if len(instance.buf) == 0 {
		return "", nil
	}

	// Return buffered data and clear
	data := string(instance.buf)
	instance.buf = instance.buf[:0]
	return data, nil
}

// Write sends input data to the PTY terminal
func (t *TerminalService) Write(terminalID string, data string) error {
	t.mu.Lock()
	defer t.mu.Unlock()

	instance, exists := t.terminals[terminalID]
	if !exists {
		return fmt.Errorf("terminal '%s' not found", terminalID)
	}

	if instance.closed {
		return fmt.Errorf("terminal '%s' is closed", terminalID)
	}

	_, err := instance.pty.Write([]byte(data))
	if err != nil {
		log.Printf("[TerminalService] Write error on '%s': %v", terminalID, err)
	}
	return err
}

// Resize changes the PTY terminal window size
func (t *TerminalService) Resize(terminalID string, cols int, rows int) error {
	t.mu.Lock()
	defer t.mu.Unlock()

	instance, exists := t.terminals[terminalID]
	if !exists {
		return fmt.Errorf("terminal '%s' not found", terminalID)
	}

	if instance.closed {
		return nil
	}

	err := pty.Setsize(instance.pty, &pty.Winsize{
		Rows: uint16(rows),
		Cols: uint16(cols),
	})
	if err != nil {
		log.Printf("[TerminalService] Resize error on '%s': %v", terminalID, err)
	} else {
		log.Printf("[TerminalService] Resized '%s': %dx%d", terminalID, cols, rows)
	}
	return err
}

// IsAlive checks if a terminal is still running
func (t *TerminalService) IsAlive(terminalID string) bool {
	t.mu.Lock()
	defer t.mu.Unlock()

	instance, exists := t.terminals[terminalID]
	if !exists {
		return false
	}
	return !instance.closed
}

// Destroy kills a PTY terminal instance and cleans up resources
func (t *TerminalService) Destroy(terminalID string) error {
	t.mu.Lock()
	defer t.mu.Unlock()

	instance, exists := t.terminals[terminalID]
	if !exists {
		log.Printf("[TerminalService] Terminal '%s' not found for destroy", terminalID)
		return nil
	}

	// Close PTY file descriptor
	if instance.pty != nil {
		_ = instance.pty.Close()
	}

	// Kill the process
	if instance.cmd != nil && instance.cmd.Process != nil {
		_ = instance.cmd.Process.Kill()
		_ = instance.cmd.Wait()
	}

	delete(t.terminals, terminalID)
	log.Printf("[TerminalService] Terminal '%s' destroyed", terminalID)
	return nil
}

// DestroyAll kills all PTY terminal instances (called on app exit)
func (t *TerminalService) DestroyAll() {
	t.mu.Lock()
	defer t.mu.Unlock()

	log.Printf("[TerminalService] Destroying all terminals (%d active)", len(t.terminals))
	for id, instance := range t.terminals {
		if instance.pty != nil {
			_ = instance.pty.Close()
		}
		if instance.cmd != nil && instance.cmd.Process != nil {
			_ = instance.cmd.Process.Kill()
			_ = instance.cmd.Wait()
		}
		delete(t.terminals, id)
		log.Printf("[TerminalService] Terminal '%s' destroyed", id)
	}
}

// GetShellPath returns the default shell path for the current OS
func (t *TerminalService) GetShellPath() string {
	return t.getShell()
}

func (t *TerminalService) getShell() string {
	if runtime.GOOS == "windows" {
		// Prefer PowerShell if available, fallback to cmd
		if _, err := exec.LookPath("pwsh"); err == nil {
			return "pwsh"
		}
		if _, err := exec.LookPath("powershell"); err == nil {
			return "powershell"
		}
		return "cmd.exe"
	}

	shell := os.Getenv("SHELL")
	if shell == "" {
		return "/bin/bash"
	}
	return shell
}
