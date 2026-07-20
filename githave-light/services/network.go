package services

import (
	"fmt"
	"log"
	"net"
	"sync"
	"time"
)

// NetworkService provides network speed monitoring to the frontend.
// Replaces Electron's preload APIs: getNetworkSpeed, startNetworkMonitor,
// stopNetworkMonitor, onNetworkSpeedUpdate
type NetworkService struct {
	mu        sync.Mutex
	running   bool
	stopCh    chan struct{}
	speedData NetworkSpeedData
}

// NetworkSpeedData represents a network speed measurement
type NetworkSpeedData struct {
	DownloadSpeed float64 `json:"downloadSpeed"` // bytes per second
	UploadSpeed   float64 `json:"uploadSpeed"`   // bytes per second
	Latency       int64   `json:"latency"`       // milliseconds
	Connected     bool    `json:"connected"`
	Timestamp     int64   `json:"timestamp"`
}

func NewNetworkService() *NetworkService {
	log.Println("[NetworkService] Initialized")
	return &NetworkService{}
}

// GetNetworkSpeed performs a quick network connectivity and latency check
func (n *NetworkService) GetNetworkSpeed() NetworkSpeedData {
	n.mu.Lock()
	defer n.mu.Unlock()

	data := NetworkSpeedData{
		Timestamp: time.Now().UnixMilli(),
	}

	// Ping DNS servers for latency
	start := time.Now()
	conn, err := net.DialTimeout("tcp", "8.8.8.8:53", 3*time.Second)
	if err != nil {
		data.Connected = false
		log.Printf("[NetworkService] Connectivity check failed: %v", err)
		return data
	}
	conn.Close()

	data.Latency = time.Since(start).Milliseconds()
	data.Connected = true

	n.speedData = data
	return data
}

// StartMonitor starts periodic network monitoring
func (n *NetworkService) StartMonitor(intervalMs int) error {
	n.mu.Lock()
	defer n.mu.Unlock()

	if n.running {
		return fmt.Errorf("monitor already running")
	}

	if intervalMs < 1000 {
		intervalMs = 3000 // Default 3s interval
	}

	n.running = true
	n.stopCh = make(chan struct{})

	go func() {
		ticker := time.NewTicker(time.Duration(intervalMs) * time.Millisecond)
		defer ticker.Stop()

		for {
			select {
			case <-n.stopCh:
				log.Println("[NetworkService] Monitor stopped")
				return
			case <-ticker.C:
				data := NetworkSpeedData{
					Timestamp: time.Now().UnixMilli(),
				}

				start := time.Now()
				conn, err := net.DialTimeout("tcp", "8.8.8.8:53", 3*time.Second)
				if err != nil {
					data.Connected = false
				} else {
					conn.Close()
					data.Latency = time.Since(start).Milliseconds()
					data.Connected = true
				}

				n.mu.Lock()
				n.speedData = data
				n.mu.Unlock()
			}
		}
	}()

	log.Printf("[NetworkService] Monitor started (interval: %dms)", intervalMs)
	return nil
}

// StopMonitor stops the network monitor
func (n *NetworkService) StopMonitor() {
	n.mu.Lock()
	defer n.mu.Unlock()

	if n.running {
		close(n.stopCh)
		n.running = false
		log.Println("[NetworkService] Monitor stopping...")
	}
}

// GetLastSpeed returns the latest speed measurement
func (n *NetworkService) GetLastSpeed() NetworkSpeedData {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.speedData
}

// IsMonitorRunning returns whether the monitor is active
func (n *NetworkService) IsMonitorRunning() bool {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.running
}
