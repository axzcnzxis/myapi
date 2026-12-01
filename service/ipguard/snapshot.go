package ipguard

import (
	"net"
	"strconv"
	"strings"

	"github.com/axzcnzxis/myapi/common"
	"github.com/axzcnzxis/myapi/model"
)

// 拦截动作。
const (
	// ModeBlackhole 劫持连接后不写任何字节，直到客户端或代理超时。
	// 经 nginx 反代时由 proxy_read_timeout 先到期，客户端表现为 504 超时。
	ModeBlackhole = "blackhole"
	// ModeClose 立即以 RST 断开连接。
	ModeClose = "close"
)

// Settings 是 IP 管理运行期配置，由 options 表热更新。
type Settings struct {
	Enabled              bool   `json:"enabled"`
	Mode                 string `json:"mode"`
	HoldSeconds          int    `json:"hold_seconds"`
	MaxConcurrentBlocks  int    `json:"max_concurrent_blocks"`
	AutoBanEnabled       bool   `json:"auto_ban_enabled"`
	MaxFailedAttempts    int    `json:"max_failed_attempts"`
	FailureWindowSeconds int64  `json:"failure_window_seconds"`
	AutoBanSeconds       int64  `json:"auto_ban_seconds"`
}

// DefaultSettings 返回内置默认值，与 model 中的默认常量保持一致。
func DefaultSettings() Settings {
	return Settings{
		Enabled:              model.IPGuardDefaultEnabled,
		Mode:                 model.IPGuardDefaultMode,
		HoldSeconds:          model.IPGuardDefaultHoldSeconds,
		MaxConcurrentBlocks:  model.IPGuardDefaultMaxConcurrentBlocks,
		AutoBanEnabled:       model.IPGuardDefaultAutoBanEnabled,
		MaxFailedAttempts:    model.IPGuardDefaultMaxFailedAttempts,
		FailureWindowSeconds: int64(model.IPGuardDefaultFailureWindowSeconds),
		AutoBanSeconds:       int64(model.IPGuardDefaultAutoBanSeconds),
	}
}

// LoadSettings 从 OptionMap 读取配置并做区间钳制，非法值回退默认值。
func LoadSettings() Settings {
	settings := DefaultSettings()

	common.OptionMapRWMutex.RLock()
	defer common.OptionMapRWMutex.RUnlock()

	if raw, ok := common.OptionMap[model.IPGuardOptionEnabled]; ok {
		settings.Enabled = parseBoolOption(raw, settings.Enabled)
	}
	if raw, ok := common.OptionMap[model.IPGuardOptionMode]; ok {
		if mode := strings.ToLower(strings.TrimSpace(raw)); mode == ModeBlackhole || mode == ModeClose {
			settings.Mode = mode
		}
	}
	settings.HoldSeconds = clampIntOption(common.OptionMap[model.IPGuardOptionHoldSeconds], settings.HoldSeconds, 10, 600)
	settings.MaxConcurrentBlocks = clampIntOption(common.OptionMap[model.IPGuardOptionMaxConcurrentBlocks], settings.MaxConcurrentBlocks, 1, 4096)
	if raw, ok := common.OptionMap[model.IPGuardOptionAutoBanEnabled]; ok {
		settings.AutoBanEnabled = parseBoolOption(raw, settings.AutoBanEnabled)
	}
	settings.MaxFailedAttempts = clampIntOption(common.OptionMap[model.IPGuardOptionMaxFailedAttempts], settings.MaxFailedAttempts, 1, 100)
	settings.FailureWindowSeconds = int64(clampIntOption(common.OptionMap[model.IPGuardOptionFailureWindowSeconds], int(settings.FailureWindowSeconds), 60, 86400))
	settings.AutoBanSeconds = int64(clampIntOption(common.OptionMap[model.IPGuardOptionAutoBanSeconds], int(settings.AutoBanSeconds), 60, 2592000))
	return settings
}

func parseBoolOption(raw string, fallback bool) bool {
	value, err := strconv.ParseBool(strings.TrimSpace(raw))
	if err != nil {
		return fallback
	}
	return value
}

func clampIntOption(raw string, fallback int, min int, max int) int {
	value, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil {
		return fallback
	}
	if value < min {
		return min
	}
	if value > max {
		return max
	}
	return value
}

// rule 是快照中的一条已解析规则。
type rule struct {
	id        int64
	kind      string
	source    string
	network   *net.IPNet
	prefixLen int
	expiresAt int64
}

func (r *rule) active(now int64) bool {
	return r.expiresAt == 0 || r.expiresAt > now
}

// Snapshot 是规则与配置的只读快照，每个请求零锁读取。
type Snapshot struct {
	settings  Settings
	whitelist []*rule
	blacklist []*rule
	loadedAt  int64
}

func (s *Snapshot) Settings() Settings {
	return s.settings
}

// WhitelistMatch 返回命中白名单的规则 ID。白名单优先级高于黑名单。
func (s *Snapshot) WhitelistMatch(ip net.IP, now int64) (int64, bool) {
	return matchRules(s.whitelist, ip, now)
}

// BlacklistMatch 返回命中黑名单（未过期）的规则 ID。
func (s *Snapshot) BlacklistMatch(ip net.IP, now int64) (int64, bool) {
	return matchRules(s.blacklist, ip, now)
}

// matchRules 取最长前缀命中的规则，保证 /32 单 IP 规则优先于大网段。
func matchRules(rules []*rule, ip net.IP, now int64) (int64, bool) {
	if ip == nil {
		return 0, false
	}
	bestPrefix := -1
	var bestID int64
	for _, item := range rules {
		if item == nil || !item.active(now) || !item.network.Contains(ip) {
			continue
		}
		if item.prefixLen > bestPrefix {
			bestPrefix = item.prefixLen
			bestID = item.id
		}
	}
	if bestPrefix < 0 {
		return 0, false
	}
	return bestID, true
}

func buildSnapshot(settings Settings, rows []*model.IPGuardRule, now int64) *Snapshot {
	snapshot := &Snapshot{settings: settings, loadedAt: now}
	for _, row := range rows {
		parsed, ok := parseRule(row)
		if !ok || !parsed.active(now) {
			continue
		}
		switch parsed.kind {
		case model.IPGuardKindWhitelist:
			snapshot.whitelist = append(snapshot.whitelist, parsed)
		case model.IPGuardKindBlacklist:
			snapshot.blacklist = append(snapshot.blacklist, parsed)
		}
	}
	return snapshot
}

// emptySnapshot 在规则尚未加载（数据库不可用等）时使用，默认不拦截。
func emptySnapshot() *Snapshot {
	settings := DefaultSettings()
	settings.Enabled = false
	return &Snapshot{settings: settings}
}

func parseRule(row *model.IPGuardRule) (*rule, bool) {
	if row == nil || !model.ValidIPGuardKind(row.Kind) {
		return nil, false
	}
	value := strings.TrimSpace(row.Cidr)
	if value == "" {
		return nil, false
	}

	var network *net.IPNet
	if strings.Contains(value, "/") {
		_, parsed, err := net.ParseCIDR(value)
		if err != nil {
			return nil, false
		}
		network = parsed
	} else {
		ip := net.ParseIP(value)
		if ip == nil {
			return nil, false
		}
		bits := 128
		if ip4 := ip.To4(); ip4 != nil {
			ip = ip4
			bits = 32
		}
		network = &net.IPNet{IP: ip, Mask: net.CIDRMask(bits, bits)}
	}

	ones, _ := network.Mask.Size()
	return &rule{
		id:        row.Id,
		kind:      row.Kind,
		source:    row.Source,
		network:   network,
		prefixLen: ones,
		expiresAt: row.ExpiresAt,
	}, true
}
