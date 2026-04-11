package services

import (
	"log"
	"os"
	"path/filepath"
	"runtime"
)

// SystemService provides system-level operations to the frontend.
// Replaces Electron's preload APIs: homeDir, tmpdir, platform, getUserDataPath, etc.
type SystemService struct{}

func NewSystemService() *SystemService {
	log.Println("[SystemService] Initialized")
	return &SystemService{}
}

// GetPlatform returns the current OS platform (darwin, windows, linux)
func (s *SystemService) GetPlatform() string {
	return runtime.GOOS
}

// GetArch returns the current architecture (amd64, arm64, etc.)
func (s *SystemService) GetArch() string {
	return runtime.GOARCH
}

// GetHomeDir returns the user's home directory
func (s *SystemService) GetHomeDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		log.Printf("[SystemService] GetHomeDir error: %v", err)
		return ""
	}
	return home
}

// GetTmpDir returns the system temporary directory
func (s *SystemService) GetTmpDir() string {
	return os.TempDir()
}

// GetUserDataPath returns the application data directory
func (s *SystemService) GetUserDataPath() string {
	home, err := os.UserHomeDir()
	if err != nil {
		log.Printf("[SystemService] GetUserDataPath error: %v", err)
		return ""
	}

	switch runtime.GOOS {
	case "darwin":
		return filepath.Join(home, "Library", "Application Support", "GitHave")
	case "windows":
		appData := os.Getenv("APPDATA")
		if appData != "" {
			return filepath.Join(appData, "GitHave")
		}
		return filepath.Join(home, "AppData", "Roaming", "GitHave")
	default: // linux
		return filepath.Join(home, ".config", "githave")
	}
}

// GetDocumentsPath returns the user's Documents directory
func (s *SystemService) GetDocumentsPath() string {
	home, err := os.UserHomeDir()
	if err != nil {
		log.Printf("[SystemService] GetDocumentsPath error: %v", err)
		return ""
	}
	return filepath.Join(home, "Documents")
}

// GetExecutablePath returns the path of the current executable
func (s *SystemService) GetExecutablePath() string {
	exec, err := os.Executable()
	if err != nil {
		log.Printf("[SystemService] GetExecutablePath error: %v", err)
		return ""
	}
	return exec
}

// GetResourcePath returns resource path relative to the executable
func (s *SystemService) GetResourcePath(relativePath string) string {
	exec, err := os.Executable()
	if err != nil {
		log.Printf("[SystemService] GetResourcePath error: %v", err)
		return ""
	}
	return filepath.Join(filepath.Dir(exec), "resources", relativePath)
}

// CheckPathExists checks whether a file or directory exists
func (s *SystemService) CheckPathExists(targetPath string) bool {
	_, err := os.Stat(targetPath)
	return err == nil
}
