package services

import (
	"encoding/base64"
	"io"
	"log"
	"os"
	"path/filepath"
	"sort"
)

// FileService provides file system operations to the frontend.
// Replaces Electron's preload APIs: readFile, readDirectory, saveFile, createDirectory, etc.
type FileService struct{}

func NewFileService() *FileService {
	log.Println("[FileService] Initialized")
	return &FileService{}
}

// FileInfo represents file metadata returned to the frontend
type FileInfo struct {
	Name        string `json:"name"`
	Path        string `json:"path"`
	IsDirectory bool   `json:"isDirectory"`
	Size        int64  `json:"size"`
}

// ReadDirectory reads a directory and returns its contents
func (f *FileService) ReadDirectory(dirPath string) ([]FileInfo, error) {
	entries, err := os.ReadDir(dirPath)
	if err != nil {
		log.Printf("[FileService] ReadDirectory error: %v, path: %s", err, dirPath)
		return nil, err
	}

	var result []FileInfo
	for _, entry := range entries {
		info, err := entry.Info()
		if err != nil {
			continue
		}
		result = append(result, FileInfo{
			Name:        entry.Name(),
			Path:        filepath.Join(dirPath, entry.Name()),
			IsDirectory: entry.IsDir(),
			Size:        info.Size(),
		})
	}

	// Sort: directories first, then files
	sort.Slice(result, func(i, j int) bool {
		if result[i].IsDirectory != result[j].IsDirectory {
			return result[i].IsDirectory
		}
		return result[i].Name < result[j].Name
	})

	return result, nil
}

// ReadFile reads a text file and returns its content as string
func (f *FileService) ReadFile(filePath string) (string, error) {
	data, err := os.ReadFile(filePath)
	if err != nil {
		log.Printf("[FileService] ReadFile error: %v, path: %s", err, filePath)
		return "", err
	}
	return string(data), nil
}

// ReadFileBinary reads a binary file and returns base64 encoded content
func (f *FileService) ReadFileBinary(filePath string) (string, error) {
	data, err := os.ReadFile(filePath)
	if err != nil {
		log.Printf("[FileService] ReadFileBinary error: %v, path: %s", err, filePath)
		return "", err
	}
	return base64.StdEncoding.EncodeToString(data), nil
}

// SaveFile writes content to a file
func (f *FileService) SaveFile(filePath string, data string) error {
	dir := filepath.Dir(filePath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		log.Printf("[FileService] SaveFile mkdir error: %v, path: %s", err, dir)
		return err
	}

	err := os.WriteFile(filePath, []byte(data), 0644)
	if err != nil {
		log.Printf("[FileService] SaveFile write error: %v, path: %s", err, filePath)
	}
	return err
}

// CreateDirectory creates a directory with all parent directories
func (f *FileService) CreateDirectory(dirPath string) error {
	err := os.MkdirAll(dirPath, 0755)
	if err != nil {
		log.Printf("[FileService] CreateDirectory error: %v, path: %s", err, dirPath)
	}
	return err
}

// DeleteFile deletes a file or empty directory
func (f *FileService) DeleteFile(filePath string) error {
	err := os.RemoveAll(filePath)
	if err != nil {
		log.Printf("[FileService] DeleteFile error: %v, path: %s", err, filePath)
	}
	return err
}

// CopyFile copies a file from source to destination
func (f *FileService) CopyFile(sourcePath, targetPath string) error {
	src, err := os.Open(sourcePath)
	if err != nil {
		log.Printf("[FileService] CopyFile open error: %v, source: %s", err, sourcePath)
		return err
	}
	defer src.Close()

	dir := filepath.Dir(targetPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}

	dst, err := os.Create(targetPath)
	if err != nil {
		log.Printf("[FileService] CopyFile create error: %v, target: %s", err, targetPath)
		return err
	}
	defer dst.Close()

	_, err = io.Copy(dst, src)
	return err
}

// MoveFile moves a file from source to destination
func (f *FileService) MoveFile(sourcePath, targetPath string) error {
	dir := filepath.Dir(targetPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}

	err := os.Rename(sourcePath, targetPath)
	if err != nil {
		log.Printf("[FileService] MoveFile error: %v, source: %s -> target: %s", err, sourcePath, targetPath)
	}
	return err
}

// GetFileStats returns file metadata
func (f *FileService) GetFileStats(filePath string) (*FileInfo, error) {
	info, err := os.Stat(filePath)
	if err != nil {
		log.Printf("[FileService] GetFileStats error: %v, path: %s", err, filePath)
		return nil, err
	}
	return &FileInfo{
		Name:        info.Name(),
		Path:        filePath,
		IsDirectory: info.IsDir(),
		Size:        info.Size(),
	}, nil
}
