package services

import (
	"fmt"
	"log"
	"os"
	"path/filepath"

	"gopkg.in/yaml.v3"
)

// ConfigService provides YAML config read/write operations to the frontend.
// Replaces Electron's preload APIs: readConfig, readFmConfig, writeConfig, sysConfig, fmConfig
type ConfigService struct{}

func NewConfigService() *ConfigService {
	log.Println("[ConfigService] Initialized")
	return &ConfigService{}
}

// ReadConfig reads a YAML config file and returns it as a map
func (c *ConfigService) ReadConfig(configPath string) (map[string]interface{}, error) {
	data, err := os.ReadFile(configPath)
	if err != nil {
		log.Printf("[ConfigService] ReadConfig error: %v, path: %s", err, configPath)
		return nil, err
	}

	var result map[string]interface{}
	if err := yaml.Unmarshal(data, &result); err != nil {
		log.Printf("[ConfigService] ReadConfig unmarshal error: %v, path: %s", err, configPath)
		return nil, err
	}

	log.Printf("[ConfigService] ReadConfig success: %s", configPath)
	return result, nil
}

// WriteConfig writes a map as YAML to a config file
func (c *ConfigService) WriteConfig(configPath string, data map[string]interface{}) error {
	yamlData, err := yaml.Marshal(data)
	if err != nil {
		log.Printf("[ConfigService] WriteConfig marshal error: %v", err)
		return err
	}

	dir := filepath.Dir(configPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		log.Printf("[ConfigService] WriteConfig mkdir error: %v", err)
		return err
	}

	if err := os.WriteFile(configPath, yamlData, 0644); err != nil {
		log.Printf("[ConfigService] WriteConfig write error: %v, path: %s", err, configPath)
		return err
	}

	log.Printf("[ConfigService] WriteConfig success: %s", configPath)
	return nil
}

// ReadConfigRaw reads a config file and returns raw string content
func (c *ConfigService) ReadConfigRaw(configPath string) (string, error) {
	data, err := os.ReadFile(configPath)
	if err != nil {
		log.Printf("[ConfigService] ReadConfigRaw error: %v, path: %s", err, configPath)
		return "", err
	}
	return string(data), nil
}

// WriteConfigRaw writes raw string content to a config file
func (c *ConfigService) WriteConfigRaw(configPath string, content string) error {
	dir := filepath.Dir(configPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	return os.WriteFile(configPath, []byte(content), 0644)
}

// GetConfigPath returns the default config file path based on the config type
func (c *ConfigService) GetConfigPath(configType string) (string, error) {
	exec, err := os.Executable()
	if err != nil {
		return "", fmt.Errorf("failed to get executable path: %w", err)
	}
	binDir := filepath.Dir(exec)

	switch configType {
	case "app":
		return filepath.Join(binDir, "config.yaml"), nil
	case "fm":
		return filepath.Join(binDir, "fm.yaml"), nil
	default:
		return "", fmt.Errorf("unknown config type: %s", configType)
	}
}
