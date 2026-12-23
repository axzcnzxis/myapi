package controller

import (
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"slices"
	"strings"

	"github.com/axzcnzxis/myapi/common"
	"github.com/axzcnzxis/myapi/service"

	"github.com/gin-gonic/gin"
)

const playgroundFileURLPrefix = "/api/playground/files/"

func UploadPlaygroundFile(c *gin.Context) {
	userID := c.GetInt("id")
	kind := strings.TrimSpace(c.PostForm("kind"))
	if !service.IsPlaygroundAttachmentKind(kind) {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "invalid attachment kind"})
		return
	}
	item := service.GetPlaygroundMenuConfig().Items[kind]
	if !item.Enabled {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "message": "this attachment action is disabled"})
		return
	}

	header, err := c.FormFile("file")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "file is required"})
		return
	}
	maxBytes := int64(item.MaxSizeMB) * 1024 * 1024
	if header.Size > maxBytes {
		c.JSON(http.StatusRequestEntityTooLarge, gin.H{
			"success": false,
			"message": fmt.Sprintf("file exceeds the %dMB limit", item.MaxSizeMB),
		})
		return
	}
	file, err := header.Open()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "unable to read uploaded file"})
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxBytes+1))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "unable to read uploaded file"})
		return
	}
	if int64(len(data)) > maxBytes {
		c.JSON(http.StatusRequestEntityTooLarge, gin.H{
			"success": false,
			"message": fmt.Sprintf("file exceeds the %dMB limit", item.MaxSizeMB),
		})
		return
	}

	mimeType, ok := service.DetectPlaygroundFileMIME(data, header.Filename)
	if !ok || !slices.Contains(item.Accept, mimeType) {
		c.JSON(http.StatusUnsupportedMediaType, gin.H{"success": false, "message": "file type is not allowed"})
		return
	}
	meta, err := service.SavePlaygroundFile(userID, kind, header.Filename, mimeType, data)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": "failed to save uploaded file"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data": gin.H{
			"id":   meta.ID,
			"kind": meta.Kind,
			"name": meta.Name,
			"mime": meta.Mime,
			"size": meta.Size,
			"url":  playgroundFileURLPrefix + meta.ID,
		},
	})
}

func GetPlaygroundFile(c *gin.Context) {
	userID := c.GetInt("id")
	meta, data, err := service.GetPlaygroundFile(userID, c.Param("id"))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			c.JSON(http.StatusNotFound, gin.H{"success": false, "message": "file not found"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": "failed to read file"})
		return
	}
	disposition := "inline"
	if !strings.HasPrefix(meta.Mime, "image/") {
		disposition = "attachment"
	}
	value := mime.FormatMediaType(disposition, map[string]string{"filename": meta.Name})
	if value == "" {
		value = disposition
	}
	c.Header("Content-Disposition", value)
	c.Header("Cache-Control", "private, max-age=3600")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Data(http.StatusOK, meta.Mime, data)
}

func materializePlaygroundAttachments(c *gin.Context) error {
	storage, err := common.GetBodyStorage(c)
	if err != nil {
		return fmt.Errorf("read request body: %w", err)
	}
	body, err := storage.Bytes()
	if err != nil {
		return fmt.Errorf("read request body: %w", err)
	}
	if len(body) == 0 {
		return nil
	}
	var payload map[string]any
	if err := common.Unmarshal(body, &payload); err != nil {
		return nil
	}
	messages, ok := payload["messages"].([]any)
	if !ok {
		return nil
	}
	userID := c.GetInt("id")
	menu := service.GetPlaygroundMenuConfig()
	changed := false
	for _, rawMessage := range messages {
		message, ok := rawMessage.(map[string]any)
		if !ok {
			continue
		}
		content, ok := message["content"].([]any)
		if !ok {
			continue
		}
		// Limits are enforced per message: historical messages are resent on
		// every turn and must not consume the current message's quota.
		counts := make(map[string]int)
		for _, rawPart := range content {
			part, ok := rawPart.(map[string]any)
			if !ok {
				continue
			}
			partChanged, err := materializePlaygroundContentPart(part, userID, menu, counts)
			if err != nil {
				return err
			}
			if partChanged {
				changed = true
			}
		}
	}
	if !changed {
		return nil
	}
	encoded, err := common.Marshal(payload)
	if err != nil {
		return fmt.Errorf("encode request body: %w", err)
	}
	newStorage, err := common.CreateBodyStorage(encoded)
	if err != nil {
		return fmt.Errorf("encode request body: %w", err)
	}
	_ = storage.Close()
	c.Set(common.KeyBodyStorage, newStorage)
	c.Request.Body = io.NopCloser(newStorage)
	c.Request.ContentLength = int64(len(encoded))
	return nil
}

func materializePlaygroundContentPart(part map[string]any, userID int, menu service.PlaygroundMenuConfig, counts map[string]int) (bool, error) {
	switch part["type"] {
	case "image_url":
		imageURL, ok := part["image_url"].(map[string]any)
		if !ok {
			return false, nil
		}
		url, ok := imageURL["url"].(string)
		if !ok || !strings.HasPrefix(url, playgroundFileURLPrefix) {
			return false, nil
		}
		id := strings.TrimPrefix(url, playgroundFileURLPrefix)
		meta, data, err := loadPlaygroundAttachment(userID, id, menu, counts)
		if err != nil {
			return false, err
		}
		if !strings.HasPrefix(meta.Mime, "image/") {
			return false, fmt.Errorf("attachment %s is not an image", id)
		}
		imageURL["url"] = service.PlaygroundFileDataURL(meta, data)
		return true, nil
	case "file":
		file, ok := part["file"].(map[string]any)
		if !ok {
			return false, nil
		}
		fileID, ok := file["file_id"].(string)
		if !ok || fileID == "" {
			return false, nil
		}
		meta, data, err := service.GetPlaygroundFile(userID, fileID)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) && !looksLikePlaygroundFileID(fileID) {
				return false, nil
			}
			return false, fmt.Errorf("attachment %s is unavailable", fileID)
		}
		if err := checkPlaygroundAttachment(meta, menu, counts); err != nil {
			return false, err
		}
		file["file_data"] = service.PlaygroundFileDataURL(meta, data)
		file["filename"] = meta.Name
		delete(file, "file_id")
		return true, nil
	default:
		return false, nil
	}
}

func loadPlaygroundAttachment(userID int, id string, menu service.PlaygroundMenuConfig, counts map[string]int) (*service.PlaygroundFileMeta, []byte, error) {
	meta, data, err := service.GetPlaygroundFile(userID, id)
	if err != nil {
		return nil, nil, fmt.Errorf("attachment %s is unavailable", id)
	}
	if err := checkPlaygroundAttachment(meta, menu, counts); err != nil {
		return nil, nil, err
	}
	return meta, data, nil
}

func checkPlaygroundAttachment(meta *service.PlaygroundFileMeta, menu service.PlaygroundMenuConfig, counts map[string]int) error {
	item, ok := menu.Items[meta.Kind]
	if !ok || !service.IsPlaygroundAttachmentKind(meta.Kind) {
		return fmt.Errorf("attachment %s has an invalid kind", meta.ID)
	}
	if !item.Enabled {
		return fmt.Errorf("attachment action %s is disabled", meta.Kind)
	}
	counts[meta.Kind]++
	if counts[meta.Kind] > item.MaxFiles {
		return fmt.Errorf("too many attachments for %s (max %d)", meta.Kind, item.MaxFiles)
	}
	return nil
}

func looksLikePlaygroundFileID(value string) bool {
	if len(value) != 32 {
		return false
	}
	for _, char := range value {
		if (char < '0' || char > '9') && (char < 'a' || char > 'f') {
			return false
		}
	}
	return true
}
