package services

import (
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

// ProxyService provides system proxy detection and configuration.
// Replaces Electron's preload APIs: getProxyConfig, reDetectProxy, setProxy, clearProxy
type ProxyService struct {
	config ProxyConfig
}

// ProxyConfig represents the detected proxy configuration
type ProxyConfig struct {
	HTTP     string `json:"http"`
	HTTPS    string `json:"https"`
	Detected bool   `json:"detected"`
}

func NewProxyService() *ProxyService {
	svc := &ProxyService{}
	// Auto-detect proxy on startup
	svc.DetectProxy()
	log.Println("[ProxyService] Initialized")
	return svc
}

// GetProxyConfig returns the current proxy configuration
func (p *ProxyService) GetProxyConfig() ProxyConfig {
	return p.config
}

// DetectProxy detects system proxy settings
func (p *ProxyService) DetectProxy() ProxyConfig {
	log.Println("[ProxyService] Starting proxy detection...")

	// 1. Check environment variables first
	httpProxy := os.Getenv("HTTP_PROXY")
	if httpProxy == "" {
		httpProxy = os.Getenv("http_proxy")
	}
	httpsProxy := os.Getenv("HTTPS_PROXY")
	if httpsProxy == "" {
		httpsProxy = os.Getenv("https_proxy")
	}

	if httpProxy != "" || httpsProxy != "" {
		p.config = ProxyConfig{
			HTTP:     httpProxy,
			HTTPS:    httpsProxy,
			Detected: true,
		}
		log.Printf("[ProxyService] Detected env proxy: HTTP=%s, HTTPS=%s", httpProxy, httpsProxy)
		return p.config
	}

	// 2. Platform-specific detection
	switch runtime.GOOS {
	case "darwin":
		p.detectMacOSProxy()
	case "windows":
		p.detectWindowsProxy()
	case "linux":
		p.detectLinuxProxy()
	}

	// 3. If no system proxy, try common VPN/proxy tool ports
	if !p.config.Detected {
		p.detectCommonProxyPorts()
	}

	if p.config.Detected {
		log.Printf("[ProxyService] Proxy detected: HTTP=%s, HTTPS=%s", p.config.HTTP, p.config.HTTPS)
	} else {
		log.Println("[ProxyService] No proxy detected")
	}

	return p.config
}

// SetProxy manually sets the proxy configuration
func (p *ProxyService) SetProxy(httpProxy string, httpsProxy string) ProxyConfig {
	p.config = ProxyConfig{
		HTTP:     httpProxy,
		HTTPS:    httpsProxy,
		Detected: true,
	}
	log.Printf("[ProxyService] Proxy manually set: HTTP=%s, HTTPS=%s", httpProxy, httpsProxy)
	return p.config
}

// ClearProxy clears the proxy configuration
func (p *ProxyService) ClearProxy() ProxyConfig {
	p.config = ProxyConfig{}
	log.Println("[ProxyService] Proxy cleared")
	return p.config
}

func (p *ProxyService) detectMacOSProxy() {
	cmd := exec.Command("scutil", "--proxy")
	output, err := cmd.Output()
	if err != nil {
		log.Printf("[ProxyService] macOS proxy detection failed: %v", err)
		return
	}

	lines := strings.Split(string(output), "\n")
	var httpHost, httpsHost, httpPort string

	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "HTTPProxy :") {
			httpHost = strings.TrimSpace(strings.TrimPrefix(trimmed, "HTTPProxy :"))
		} else if strings.HasPrefix(trimmed, "HTTPSProxy :") {
			httpsHost = strings.TrimSpace(strings.TrimPrefix(trimmed, "HTTPSProxy :"))
		} else if strings.HasPrefix(trimmed, "HTTPPort :") {
			httpPort = strings.TrimSpace(strings.TrimPrefix(trimmed, "HTTPPort :"))
		}
	}

	if httpHost != "" && httpPort != "" {
		p.config.HTTP = fmt.Sprintf("http://%s:%s", httpHost, httpPort)
		if httpsHost != "" {
			p.config.HTTPS = fmt.Sprintf("http://%s:%s", httpsHost, httpPort)
		} else {
			p.config.HTTPS = p.config.HTTP
		}
		p.config.Detected = true
	}
}

func (p *ProxyService) detectWindowsProxy() {
	cmd := exec.Command("powershell", "-Command",
		`Get-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings" | Select-Object ProxyEnable, ProxyServer | ConvertTo-Json`)
	output, err := cmd.Output()
	if err != nil {
		log.Printf("[ProxyService] Windows proxy detection failed: %v", err)
		return
	}

	outStr := string(output)
	if strings.Contains(outStr, `"ProxyEnable": 1`) || strings.Contains(outStr, `"ProxyEnable":1`) {
		// Extract proxy server
		for _, line := range strings.Split(outStr, "\n") {
			if strings.Contains(line, "ProxyServer") {
				parts := strings.SplitN(line, ":", 2)
				if len(parts) == 2 {
					server := strings.Trim(strings.TrimSpace(parts[1]), `",`)
					proxyURL := fmt.Sprintf("http://%s", server)
					p.config.HTTP = proxyURL
					p.config.HTTPS = proxyURL
					p.config.Detected = true
				}
			}
		}
	}
}

func (p *ProxyService) detectLinuxProxy() {
	// On Linux, proxy is typically set via environment variables
	// which we already checked. Try gsettings as fallback.
	cmd := exec.Command("gsettings", "get", "org.gnome.system.proxy", "mode")
	output, err := cmd.Output()
	if err != nil {
		return
	}

	mode := strings.TrimSpace(strings.Trim(string(output), "'"))
	if mode == "manual" {
		if hostOut, err := exec.Command("gsettings", "get", "org.gnome.system.proxy.http", "host").Output(); err == nil {
			if portOut, err := exec.Command("gsettings", "get", "org.gnome.system.proxy.http", "port").Output(); err == nil {
				host := strings.Trim(strings.TrimSpace(string(hostOut)), "'")
				port := strings.TrimSpace(string(portOut))
				if host != "" && port != "" {
					p.config.HTTP = fmt.Sprintf("http://%s:%s", host, port)
					p.config.HTTPS = p.config.HTTP
					p.config.Detected = true
				}
			}
		}
	}
}

func (p *ProxyService) detectCommonProxyPorts() {
	// Common VPN/proxy tool default ports
	commonPorts := []struct {
		name string
		port int
	}{
		{"Clash", 7890},
		{"V2Ray", 10809},
		{"Shadowsocks", 1080},
		{"Surge", 6152},
	}

	for _, proxy := range commonPorts {
		addr := fmt.Sprintf("127.0.0.1:%d", proxy.port)
		conn, err := net.DialTimeout("tcp", addr, 500*time.Millisecond)
		if err == nil {
			conn.Close()

			// Verify it's actually an HTTP proxy by sending a request
			proxyURL := fmt.Sprintf("http://127.0.0.1:%d", proxy.port)
			client := &http.Client{Timeout: 2 * time.Second}
			if resp, err := client.Get(proxyURL); err == nil {
				resp.Body.Close()
				p.config.HTTP = proxyURL
				p.config.HTTPS = proxyURL
				p.config.Detected = true
				log.Printf("[ProxyService] Detected %s proxy at %s", proxy.name, proxyURL)
				return
			}

			// Even if HTTP test fails, port is open — likely a proxy
			p.config.HTTP = proxyURL
			p.config.HTTPS = proxyURL
			p.config.Detected = true
			log.Printf("[ProxyService] Found open port for %s at %s", proxy.name, proxyURL)
			return
		}
	}
}
