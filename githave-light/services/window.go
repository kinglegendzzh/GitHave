package services

import (
	"log"
	"os/exec"
	"runtime"
)

// WindowService provides window management operations to the frontend.
// Replaces Electron's preload APIs: openNewWindow, setZoomFactor,
// getZoomFactor, showItemInFolder, showMessageBox
type WindowService struct{}

func NewWindowService() *WindowService {
	log.Println("[WindowService] Initialized")
	return &WindowService{}
}

// OpenInBrowser opens a URL in the default system browser
func (w *WindowService) OpenInBrowser(url string) error {
	log.Printf("[WindowService] Opening URL in browser: %s", url)

	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", url)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	default: // linux
		cmd = exec.Command("xdg-open", url)
	}

	return cmd.Run()
}

// ShowItemInFolder opens the file manager and highlights the given path
func (w *WindowService) ShowItemInFolder(filePath string) error {
	log.Printf("[WindowService] Showing in folder: %s", filePath)

	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", "-R", filePath)
	case "windows":
		cmd = exec.Command("explorer", "/select,", filePath)
	default:
		cmd = exec.Command("xdg-open", filePath)
	}

	return cmd.Run()
}

// OpenDirectory opens a directory in the default file manager
func (w *WindowService) OpenDirectory(dirPath string) error {
	log.Printf("[WindowService] Opening directory: %s", dirPath)

	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", dirPath)
	case "windows":
		cmd = exec.Command("explorer", dirPath)
	default:
		cmd = exec.Command("xdg-open", dirPath)
	}

	return cmd.Run()
}

// GetSeparator returns the OS path separator
func (w *WindowService) GetSeparator() string {
	if runtime.GOOS == "windows" {
		return "\\"
	}
	return "/"
}

// NormalizePath normalizes a file path for the current OS
func (w *WindowService) NormalizePath(p string) string {
	// Use filepath.Clean equivalent
	if runtime.GOOS == "windows" {
		// Replace forward slashes with backslashes
		result := make([]byte, len(p))
		for i, c := range []byte(p) {
			if c == '/' {
				result[i] = '\\'
			} else {
				result[i] = c
			}
		}
		return string(result)
	}
	return p
}
