package main

import (
	"embed"
	_ "embed"
	"log"
	"runtime"

	"github.com/kinglegendzzh/githave-light/services"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// Wails uses Go's `embed` package to embed the frontend files into the binary.
// Any files in the frontend/dist folder will be embedded into the binary and
// made available to the frontend.

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	log.Println("[GitHave Light] Starting application...")

	// Create application with all service bindings
	app := application.New(application.Options{
		Name:        "GitHave Light",
		Description: "GitHave - Lightweight AI Programming Assistant",
		Services: []application.Service{
			// System-level services
			application.NewService(services.NewSystemService()),
			// File operations
			application.NewService(services.NewFileService()),
			// Configuration management
			application.NewService(services.NewConfigService()),
			// Process management (Go backend services)
			application.NewService(services.NewProcessService()),
			// Git operations
			application.NewService(services.NewGitService()),
			// Terminal emulation (PTY)
			application.NewService(services.NewTerminalService()),
			// Proxy detection
			application.NewService(services.NewProxyService()),
			// Window/shell operations
			application.NewService(services.NewWindowService()),
			// Network monitoring
			application.NewService(services.NewNetworkService()),
			// Archive (zip/tar.gz) operations
			application.NewService(services.NewArchiveService()),
			// Utility methods
			application.NewService(services.NewUtilService()),
			// Go backend binary lifecycle manager (app/bot/fm_http)
			application.NewService(services.NewGoServiceManager()),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: false,
		},
	})

	// Create the main window
	mainWindow := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:  "GitHave Light",
		Width:  1440,
		Height: 900,
		Mac: application.MacWindow{
			InvisibleTitleBarHeight: 50,
			Backdrop:                application.MacBackdropTranslucent,
			TitleBar:                application.MacTitleBarHiddenInset,
		},
		BackgroundColour: application.NewRGB(27, 38, 54),
		URL:              "/",
	})

	// Set minimum window size
	mainWindow.SetMinSize(1024, 680)

	log.Printf("[GitHave Light] Platform: %s/%s", runtime.GOOS, runtime.GOARCH)
	log.Println("[GitHave Light] Main window created, starting event loop...")

	// Run the application
	if err := app.Run(); err != nil {
		log.Fatal("[GitHave Light] Application error: ", err)
	}

	log.Println("[GitHave Light] Application exited gracefully")
}
