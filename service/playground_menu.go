package service

import (
	"slices"
	"strings"

	"github.com/axzcnzxis/myapi/common"
)

const (
	PlaygroundMenuUploadFile     = "uploadFile"
	PlaygroundMenuUploadPhoto    = "uploadPhoto"
	PlaygroundMenuTakeScreenshot = "takeScreenshot"
	PlaygroundMenuTakePhoto      = "takePhoto"
	PlaygroundMenuSearch         = "search"
	PlaygroundMenuParameters     = "parameters"
	PlaygroundMenuClearChat      = "clearChat"
	PlaygroundMenuModelSelector  = "modelSelector"
)

const (
	PlaygroundDefaultMaxSizeMB = 20
	PlaygroundDefaultMaxFiles  = 4
)

var playgroundAllowedMIMEs = []string{
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/gif",
	"application/pdf",
	"text/plain",
	"text/markdown",
	"text/csv",
	"application/json",
}

type PlaygroundMenuItemConfig struct {
	Enabled     bool     `json:"enabled"`
	Order       int      `json:"order"`
	Label       string   `json:"label"`
	Description string   `json:"description"`
	Accept      []string `json:"accept,omitempty"`
	MaxSizeMB   int      `json:"maxSizeMB,omitempty"`
	MaxFiles    int      `json:"maxFiles,omitempty"`
}

type PlaygroundMenuConfig struct {
	Items map[string]PlaygroundMenuItemConfig `json:"items"`
}

var playgroundMenuDefaults = map[string]PlaygroundMenuItemConfig{
	PlaygroundMenuUploadFile: {
		Enabled: true, Order: 1,
		Accept:    []string{"image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "text/plain", "text/markdown", "text/csv", "application/json"},
		MaxSizeMB: PlaygroundDefaultMaxSizeMB, MaxFiles: PlaygroundDefaultMaxFiles,
	},
	PlaygroundMenuUploadPhoto: {
		Enabled: true, Order: 2,
		Accept:    []string{"image/png", "image/jpeg", "image/webp", "image/gif"},
		MaxSizeMB: PlaygroundDefaultMaxSizeMB, MaxFiles: PlaygroundDefaultMaxFiles,
	},
	PlaygroundMenuTakeScreenshot: {
		Enabled: true, Order: 3,
		Accept:    []string{"image/png"},
		MaxSizeMB: PlaygroundDefaultMaxSizeMB, MaxFiles: PlaygroundDefaultMaxFiles,
	},
	PlaygroundMenuTakePhoto: {
		Enabled: true, Order: 4,
		Accept:    []string{"image/png", "image/jpeg", "image/webp"},
		MaxSizeMB: PlaygroundDefaultMaxSizeMB, MaxFiles: 1,
	},
	PlaygroundMenuSearch:        {Enabled: true, Order: 5},
	PlaygroundMenuParameters:    {Enabled: true, Order: 6},
	PlaygroundMenuClearChat:     {Enabled: true, Order: 7},
	PlaygroundMenuModelSelector: {Enabled: true, Order: 8},
}

func GetPlaygroundMenuConfig() PlaygroundMenuConfig {
	common.OptionMapRWMutex.RLock()
	raw := common.Interface2String(common.OptionMap["SidebarModulesAdmin"])
	common.OptionMapRWMutex.RUnlock()
	return ParsePlaygroundMenuConfig(raw)
}

func ParsePlaygroundMenuConfig(raw string) PlaygroundMenuConfig {
	config := PlaygroundMenuConfig{Items: clonePlaygroundMenuDefaults()}
	if strings.TrimSpace(raw) == "" {
		return config
	}

	var root map[string]any
	if err := common.UnmarshalJsonStr(raw, &root); err != nil {
		return config
	}
	chat, ok := root["chat"].(map[string]any)
	if !ok {
		return config
	}
	menu, ok := chat["playgroundMenu"].(map[string]any)
	if !ok {
		return config
	}
	items, ok := menu["items"].(map[string]any)
	if !ok {
		return config
	}

	for id, rawItem := range items {
		defaults, exists := playgroundMenuDefaults[id]
		if !exists {
			continue
		}
		itemRaw, ok := rawItem.(map[string]any)
		if !ok {
			continue
		}
		config.Items[id] = parsePlaygroundMenuItem(itemRaw, defaults)
	}
	return config
}

func IsPlaygroundAttachmentKind(kind string) bool {
	item, ok := playgroundMenuDefaults[kind]
	return ok && len(item.Accept) > 0
}

func clonePlaygroundMenuDefaults() map[string]PlaygroundMenuItemConfig {
	result := make(map[string]PlaygroundMenuItemConfig, len(playgroundMenuDefaults))
	for id, item := range playgroundMenuDefaults {
		item.Accept = slices.Clone(item.Accept)
		result[id] = item
	}
	return result
}

func parsePlaygroundMenuItem(raw map[string]any, defaults PlaygroundMenuItemConfig) PlaygroundMenuItemConfig {
	item := defaults
	item.Accept = slices.Clone(defaults.Accept)
	if value, ok := raw["enabled"].(bool); ok {
		item.Enabled = value
	}
	if value, ok := raw["order"]; ok {
		item.Order = max(0, intFromAny(value, defaults.Order))
	}
	if value, ok := raw["label"].(string); ok {
		item.Label = strings.TrimSpace(value)
	}
	if value, ok := raw["description"].(string); ok {
		item.Description = strings.TrimSpace(value)
	}
	if len(defaults.Accept) == 0 {
		return item
	}
	if rawAccept, ok := raw["accept"].([]any); ok {
		accept := make([]string, 0, len(rawAccept))
		for _, entry := range rawAccept {
			mime, ok := entry.(string)
			if !ok {
				continue
			}
			mime = strings.ToLower(strings.TrimSpace(mime))
			if slices.Contains(playgroundAllowedMIMEs, mime) && !slices.Contains(accept, mime) {
				accept = append(accept, mime)
			}
		}
		if len(accept) > 0 {
			item.Accept = accept
		}
	}
	item.MaxSizeMB = min(100, max(1, intFromAny(raw["maxSizeMB"], defaults.MaxSizeMB)))
	item.MaxFiles = min(10, max(1, intFromAny(raw["maxFiles"], defaults.MaxFiles)))
	return item
}

func intFromAny(value any, fallback int) int {
	switch typed := value.(type) {
	case float64:
		return int(typed)
	case int:
		return typed
	default:
		return fallback
	}
}
