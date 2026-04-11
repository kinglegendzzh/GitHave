package services

import (
	"fmt"
	"log"
	"os"
	"os/exec"
	"runtime"
	"sync"
)

// TerminalService provides PTY-based terminal emulation to the frontend.
// Replaces Electron's node-pty preload APIs: terminalInit, terminalWrite,
// terminalResize, terminalDestroy
//
// NOTE: This is a stub implementation. Full PTY support requires the
// github.com/creack/pty package which will be integrated in Phase 1.
// For now, it provides a basic exec-based terminal for validation.
type TerminalService struct {
	mu        sync.Mutex
	terminals map[string]*terminalInstance
	nextID    int
}

type terminalInstance struct {
	cmd    *exec.Cmd
	stdin  *os.File
	stdout *os.File
}

func NewTerminalService() *TerminalService {
	log.Println("[TerminalService] Initialized (stub mode - PTY integration pending)")
	return &TerminalService{
		terminals: make(map[string]*terminalInstance),
	}
}

// TerminalInitOptions represents initialization options for a terminal
type TerminalInitOptions struct {
	Cols int    `json:"cols"`
	Rows int    `json:"rows"`
	Cwd  string `json:"cwd"`
}

// TerminalInitResult represents the result of terminal initialization
type TerminalInitResult struct {
	TerminalID string `json:"terminalId"`
	Success    bool   `json:"success"`
	Error      string `json:"error,omitempty"`
}

// Init creates a new terminal instance
// TODO: Replace with creack/pty for full PTY support
func (t *TerminalService) Init(options TerminalInitOptions) TerminalInitResult {
	t.mu.Lock()
	defer t.mu.Unlock()

	t.nextID++
	terminalID := fmt.Sprintf("term-%d", t.nextID)

	var shellCmd string
	if runtime.GOOS == "windows" {
		shellCmd = "cmd.exe"
	} else {
		shellCmd = os.Getenv("SHELL")
		if shellCmd == "" {
			shellCmd = "/bin/bash"
		}
	}

	log.Printf("[TerminalService] Creating terminal '%s' (shell: %s, cwd: %s, cols: %d, rows: %d)",
		terminalID, shellCmd, options.Cwd, options.Cols, options.Rows)

	// NOTE: Full PTY implementation will use creack/pty here:
	//   f, err := pty.Start(cmd)
	//   pty.Setsize(f, &pty.Winsize{Rows: uint16(options.Rows), Cols: uint16(options.Cols)})
	// For now, return success as a stub

	return TerminalInitResult{
		TerminalID: terminalID,
		Success:    true,
	}
}

// Write sends input to a terminal instance
func (t *TerminalService) Write(terminalID string, data string) error {
	t.mu.Lock()
	defer t.mu.Unlock()

	// TODO: Forward data to PTY stdin
	log.Printf("[TerminalService] Write to '%s': %d bytes", terminalID, len(data))
	return nil
}

// Resize changes the terminal size
func (t *TerminalService) Resize(terminalID string, cols int, rows int) error {
	t.mu.Lock()
	defer t.mu.Unlock()

	// TODO: Use pty.Setsize to resize the terminal
	log.Printf("[TerminalService] Resize '%s': %dx%d", terminalID, cols, rows)
	return nil
}

// Destroy kills a terminal instance
func (t *TerminalService) Destroy(terminalID string) error {
	t.mu.Lock()
	defer t.mu.Unlock()

	instance, exists := t.terminals[terminalID]
	if !exists {
		log.Printf("[TerminalService] Terminal '%s' not found", terminalID)
		return nil
	}

	if instance.cmd != nil && instance.cmd.Process != nil {
		_ = instance.cmd.Process.Kill()
	}

	delete(t.terminals, terminalID)
	log.Printf("[TerminalService] Terminal '%s' destroyed", terminalID)
	return nil
}

// DestroyAll kills all terminal instances (called on app exit)
func (t *TerminalService) DestroyAll() {
	t.mu.Lock()
	defer t.mu.Unlock()

	log.Printf("[TerminalService] Destroying all terminals (%d active)", len(t.terminals))
	for id, instance := range t.terminals {
		if instance.cmd != nil && instance.cmd.Process != nil {
			_ = instance.cmd.Process.Kill()
		}
		delete(t.terminals, id)
	}
}

// GetShellPath returns the default shell path for the current OS
func (t *TerminalService) GetShellPath() string {
	if runtime.GOOS == "windows" {
		return "cmd.exe"
	}
	shell := os.Getenv("SHELL")
	if shell == "" {
		return "/bin/bash"
	}
	return shell
}
