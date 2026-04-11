package services

import (
	"fmt"
	"log"
	"os/exec"
	"runtime"
	"strings"
)

// GitService provides Git operations to the frontend.
// Replaces Electron's preload APIs: gitCommand, checkGitIPC
type GitService struct{}

func NewGitService() *GitService {
	log.Println("[GitService] Initialized")
	return &GitService{}
}

// GitCommandResult represents the result of a git command execution
type GitCommandResult struct {
	Success bool   `json:"success"`
	Output  string `json:"output"`
	Error   string `json:"error"`
}

// CheckGitInstalled checks whether git is installed on the system
func (g *GitService) CheckGitInstalled() GitCommandResult {
	cmd := exec.Command("git", "--version")
	output, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("[GitService] Git not found: %v", err)
		return GitCommandResult{
			Success: false,
			Error:   "Git is not installed or not in PATH",
		}
	}

	version := strings.TrimSpace(string(output))
	log.Printf("[GitService] Git found: %s", version)
	return GitCommandResult{
		Success: true,
		Output:  version,
	}
}

// RunGitCommand executes a git command in the specified working directory
func (g *GitService) RunGitCommand(workDir string, args []string) GitCommandResult {
	if len(args) == 0 {
		return GitCommandResult{
			Success: false,
			Error:   "No git arguments provided",
		}
	}

	log.Printf("[GitService] Running: git %s (in %s)", strings.Join(args, " "), workDir)

	cmd := exec.Command("git", args...)
	cmd.Dir = workDir

	output, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("[GitService] Command failed: git %s, error: %v", strings.Join(args, " "), err)
		return GitCommandResult{
			Success: false,
			Output:  string(output),
			Error:   err.Error(),
		}
	}

	return GitCommandResult{
		Success: true,
		Output:  string(output),
	}
}

// CloneRepository clones a git repository
func (g *GitService) CloneRepository(url string, targetDir string, branch string) GitCommandResult {
	args := []string{"clone"}
	if branch != "" {
		args = append(args, "-b", branch)
	}
	args = append(args, url, targetDir)

	log.Printf("[GitService] Cloning: %s -> %s", url, targetDir)

	cmd := exec.Command("git", args...)
	output, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("[GitService] Clone failed: %v", err)
		return GitCommandResult{
			Success: false,
			Output:  string(output),
			Error:   err.Error(),
		}
	}

	return GitCommandResult{
		Success: true,
		Output:  string(output),
	}
}

// GetRepoInfo returns basic repository information
func (g *GitService) GetRepoInfo(repoPath string) map[string]string {
	info := make(map[string]string)

	// Current branch
	if out, err := exec.Command("git", "-C", repoPath, "branch", "--show-current").Output(); err == nil {
		info["branch"] = strings.TrimSpace(string(out))
	}

	// Remote URL
	if out, err := exec.Command("git", "-C", repoPath, "remote", "get-url", "origin").Output(); err == nil {
		info["remoteURL"] = strings.TrimSpace(string(out))
	}

	// Last commit hash
	if out, err := exec.Command("git", "-C", repoPath, "rev-parse", "HEAD").Output(); err == nil {
		info["commitHash"] = strings.TrimSpace(string(out))
	}

	// Last commit message
	if out, err := exec.Command("git", "-C", repoPath, "log", "-1", "--format=%s").Output(); err == nil {
		info["commitMessage"] = strings.TrimSpace(string(out))
	}

	return info
}

// CheckDependencies checks whether essential tools are installed (git, python, etc.)
func (g *GitService) CheckDependencies() map[string]bool {
	deps := map[string]bool{
		"git":    false,
		"python": false,
	}

	// Check git
	if _, err := exec.LookPath("git"); err == nil {
		deps["git"] = true
	}

	// Check python (python3 first, then python)
	if _, err := exec.LookPath("python3"); err == nil {
		deps["python"] = true
	} else if _, err := exec.LookPath("python"); err == nil {
		deps["python"] = true
	}

	// Check brew (macOS only)
	if runtime.GOOS == "darwin" {
		if _, err := exec.LookPath("brew"); err == nil {
			deps["brew"] = true
		} else {
			deps["brew"] = false
		}
	}

	// Check pandoc
	if _, err := exec.LookPath("pandoc"); err == nil {
		deps["pandoc"] = true
	} else {
		deps["pandoc"] = false
	}

	log.Printf("[GitService] Dependencies check: %v", deps)
	return deps
}

// CheckOllama checks whether Ollama is installed and running
func (g *GitService) CheckOllama() map[string]interface{} {
	result := map[string]interface{}{
		"installed": false,
		"running":   false,
		"version":   "",
	}

	// Check if ollama is installed
	ollamaPath, err := exec.LookPath("ollama")
	if err != nil {
		return result
	}
	result["installed"] = true
	log.Printf("[GitService] Ollama found at: %s", ollamaPath)

	// Check version
	if out, err := exec.Command("ollama", "--version").Output(); err == nil {
		result["version"] = strings.TrimSpace(string(out))
	}

	// Check if running by listing models
	cmd := exec.Command("ollama", "list")
	if err := cmd.Run(); err == nil {
		result["running"] = true
	}

	return result
}

// ListOllamaModels lists all installed Ollama models
func (g *GitService) ListOllamaModels() (string, error) {
	cmd := exec.Command("ollama", "list")
	output, err := cmd.CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("failed to list models: %w", err)
	}
	return string(output), nil
}
