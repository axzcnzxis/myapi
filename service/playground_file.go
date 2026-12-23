package service

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/axzcnzxis/myapi/common"
)

const playgroundFileRetention = 30 * 24 * time.Hour

var playgroundFileIDPattern = regexp.MustCompile(`^[0-9a-f]{32}$`)

type PlaygroundFileMeta struct {
	ID        string `json:"id"`
	UserID    int    `json:"user_id"`
	Kind      string `json:"kind"`
	Name      string `json:"name"`
	Mime      string `json:"mime"`
	Size      int64  `json:"size"`
	CreatedAt int64  `json:"created_at"`
}

func DetectPlaygroundFileMIME(data []byte, filename string) (string, bool) {
	if len(data) == 0 {
		return "", false
	}
	if mime := detectBinaryMIME(data); mime != "" {
		return mime, true
	}
	if !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
		return "", false
	}
	switch strings.ToLower(filepath.Ext(filename)) {
	case ".md", ".markdown":
		return "text/markdown", true
	case ".csv":
		return "text/csv", true
	case ".json":
		var parsed any
		if err := common.Unmarshal(data, &parsed); err != nil {
			return "", false
		}
		return "application/json", true
	case ".txt":
		return "text/plain", true
	default:
		return "", false
	}
}

func detectBinaryMIME(data []byte) string {
	if bytes.HasPrefix(data, []byte("%PDF-")) {
		return "application/pdf"
	}
	if len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP" {
		return "image/webp"
	}
	detected := http.DetectContentType(data)
	mime, _, _ := strings.Cut(detected, ";")
	switch mime {
	case "image/png", "image/jpeg", "image/gif":
		return mime
	default:
		return ""
	}
}

func SavePlaygroundFile(userID int, kind, originalName, mime string, data []byte) (*PlaygroundFileMeta, error) {
	dir := playgroundUserDir(userID)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, fmt.Errorf("create upload directory: %w", err)
	}
	id, err := generatePlaygroundFileID()
	if err != nil {
		return nil, err
	}
	meta := &PlaygroundFileMeta{
		ID:        id,
		UserID:    userID,
		Kind:      kind,
		Name:      sanitizePlaygroundFileName(originalName),
		Mime:      mime,
		Size:      int64(len(data)),
		CreatedAt: time.Now().Unix(),
	}
	if err := os.WriteFile(filepath.Join(dir, id), data, 0o600); err != nil {
		return nil, fmt.Errorf("write upload file: %w", err)
	}
	encoded, err := common.Marshal(meta)
	if err != nil {
		_ = os.Remove(filepath.Join(dir, id))
		return nil, fmt.Errorf("encode upload metadata: %w", err)
	}
	if err := os.WriteFile(filepath.Join(dir, id+".json"), encoded, 0o600); err != nil {
		_ = os.Remove(filepath.Join(dir, id))
		return nil, fmt.Errorf("write upload metadata: %w", err)
	}
	cleanupExpiredPlaygroundFiles(dir)
	return meta, nil
}

func GetPlaygroundFile(userID int, id string) (*PlaygroundFileMeta, []byte, error) {
	if !playgroundFileIDPattern.MatchString(id) {
		return nil, nil, os.ErrNotExist
	}
	dir := playgroundUserDir(userID)
	encoded, err := os.ReadFile(filepath.Join(dir, id+".json"))
	if err != nil {
		return nil, nil, err
	}
	var meta PlaygroundFileMeta
	if err := common.Unmarshal(encoded, &meta); err != nil {
		return nil, nil, fmt.Errorf("decode upload metadata: %w", err)
	}
	if meta.UserID != userID || meta.ID != id {
		return nil, nil, os.ErrNotExist
	}
	if meta.CreatedAt > 0 && time.Since(time.Unix(meta.CreatedAt, 0)) > playgroundFileRetention {
		return nil, nil, os.ErrNotExist
	}
	data, err := os.ReadFile(filepath.Join(dir, id))
	if err != nil {
		return nil, nil, err
	}
	return &meta, data, nil
}

func PlaygroundFileDataURL(meta *PlaygroundFileMeta, data []byte) string {
	return "data:" + meta.Mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}

func playgroundUserDir(userID int) string {
	return filepath.Join(*common.UploadDir, strconv.Itoa(userID))
}

func generatePlaygroundFileID() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate file id: %w", err)
	}
	return hex.EncodeToString(buf), nil
}

func sanitizePlaygroundFileName(name string) string {
	base := filepath.Base(strings.TrimSpace(name))
	if base == "" || base == "." || base == string(filepath.Separator) {
		return "file"
	}
	if len(base) > 200 {
		base = base[:200]
	}
	return base
}

func cleanupExpiredPlaygroundFiles(dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	cutoff := time.Now().Add(-playgroundFileRetention)
	for _, entry := range entries {
		if entry.IsDir() || strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		info, err := entry.Info()
		if err != nil || info.ModTime().After(cutoff) {
			continue
		}
		_ = os.Remove(filepath.Join(dir, entry.Name()))
		_ = os.Remove(filepath.Join(dir, entry.Name()+".json"))
	}
}
