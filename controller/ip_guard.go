package controller

import (
	"net"
	"strconv"
	"strings"

	"github.com/axzcnzxis/myapi/common"
	"github.com/axzcnzxis/myapi/i18n"
	"github.com/axzcnzxis/myapi/model"
	"github.com/axzcnzxis/myapi/service/ipguard"

	"github.com/gin-gonic/gin"
)

// ipGuardBatchDeleteLimit 限制单次批量删除的规则数量。
const ipGuardBatchDeleteLimit = 200

type ipGuardRuleRequest struct {
	Kind      string `json:"kind"`
	Cidr      string `json:"cidr"`
	Reason    string `json:"reason"`
	ExpiresAt int64  `json:"expires_at"`
	Force     bool   `json:"force"`
}

type ipGuardBatchDeleteRequest struct {
	Ids []int64 `json:"ids"`
}

type ipGuardSettingsRequest struct {
	Enabled              *bool   `json:"enabled"`
	Mode                 *string `json:"mode"`
	HoldSeconds          *int    `json:"hold_seconds"`
	MaxConcurrentBlocks  *int    `json:"max_concurrent_blocks"`
	AutoBanEnabled       *bool   `json:"auto_ban_enabled"`
	MaxFailedAttempts    *int    `json:"max_failed_attempts"`
	FailureWindowSeconds *int64  `json:"failure_window_seconds"`
	AutoBanSeconds       *int64  `json:"auto_ban_seconds"`
}

type ipGuardStatsResponse struct {
	model.IPGuardStats
	ActiveBlocks int64 `json:"active_blocks"`
}

// GetIPGuardRules 分页返回规则列表，可按 kind 与关键字（cidr/reason）过滤。
func GetIPGuardRules(c *gin.Context) {
	kind := strings.TrimSpace(c.Query("kind"))
	if kind != "" && !model.ValidIPGuardKind(kind) {
		common.ApiErrorI18n(c, i18n.MsgIPGuardInvalidKind)
		return
	}
	pageInfo := common.GetPageQuery(c)
	rules, total, err := model.ListIPGuardRules(kind, strings.TrimSpace(c.Query("keyword")), pageInfo.GetStartIdx(), pageInfo.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(rules)
	common.ApiSuccess(c, pageInfo)
}

// AddIPGuardRule 新增白名单/黑名单规则。对会封禁当前管理 IP 的黑名单规则要求 force=true。
func AddIPGuardRule(c *gin.Context) {
	req := ipGuardRuleRequest{}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	req.Kind = strings.ToLower(strings.TrimSpace(req.Kind))
	if req.Kind == "" {
		req.Kind = model.IPGuardKindBlacklist
	}
	if !model.ValidIPGuardKind(req.Kind) {
		common.ApiErrorI18n(c, i18n.MsgIPGuardInvalidKind)
		return
	}
	cidr, err := model.NormalizeIPGuardCidr(req.Cidr)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgIPGuardInvalidCidr)
		return
	}
	req.Reason = strings.TrimSpace(req.Reason)
	if len([]rune(req.Reason)) > 255 {
		common.ApiErrorI18n(c, i18n.MsgIPGuardReasonTooLong)
		return
	}
	if req.ExpiresAt < 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if req.ExpiresAt > 0 && req.ExpiresAt <= common.GetTimestamp() {
		common.ApiErrorI18n(c, i18n.MsgIPGuardExpiresInPast)
		return
	}
	existing, err := model.FindIPGuardRule(req.Kind, cidr)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if existing != nil {
		common.ApiErrorI18n(c, i18n.MsgIPGuardRuleExists)
		return
	}
	// 自锁保护：避免管理员把当前管理 IP 拉黑后失去后台入口。
	if req.Kind == model.IPGuardKindBlacklist && !req.Force && ipGuardRuleCoversIP(cidr, c.ClientIP()) {
		common.ApiErrorI18n(c, i18n.MsgIPGuardSelfLock)
		return
	}

	rule := &model.IPGuardRule{
		Kind:      req.Kind,
		Cidr:      cidr,
		Source:    model.IPGuardSourceManual,
		Reason:    req.Reason,
		CreatedBy: c.GetInt("id"),
		ExpiresAt: req.ExpiresAt,
	}
	if err := model.CreateIPGuardRule(rule); err != nil {
		common.ApiError(c, err)
		return
	}
	ipguard.Reload()
	common.ApiSuccess(c, rule)
}

// DeleteIPGuardRule 删除单条规则。
func DeleteIPGuardRule(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidId)
		return
	}
	if err := model.DeleteIPGuardRule(id); err != nil {
		common.ApiError(c, err)
		return
	}
	ipguard.Reload()
	common.ApiSuccess(c, nil)
}

// BatchDeleteIPGuardRules 批量删除规则，单次上限 200 条。
func BatchDeleteIPGuardRules(c *gin.Context) {
	req := ipGuardBatchDeleteRequest{}
	if err := c.ShouldBindJSON(&req); err != nil || len(req.Ids) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if len(req.Ids) > ipGuardBatchDeleteLimit {
		common.ApiErrorI18n(c, i18n.MsgBatchTooMany, map[string]any{"Max": ipGuardBatchDeleteLimit})
		return
	}
	deleted, err := model.DeleteIPGuardRulesByIds(req.Ids)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	ipguard.Reload()
	common.ApiSuccess(c, gin.H{"deleted": deleted})
}

// PromoteIPGuardRule 把黑名单规则转为白名单并清除过期时间，用于一键放行误封 IP。
func PromoteIPGuardRule(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidId)
		return
	}
	if _, err := model.GetIPGuardRuleById(id); err != nil {
		common.ApiErrorI18n(c, i18n.MsgIPGuardRuleNotFound)
		return
	}
	if err := model.PromoteIPGuardRuleToWhitelist(id); err != nil {
		common.ApiError(c, err)
		return
	}
	ipguard.Reload()
	rule, err := model.GetIPGuardRuleById(id)
	if err != nil {
		common.ApiSuccess(c, nil)
		return
	}
	common.ApiSuccess(c, rule)
}

// GetIPGuardSettings 返回当前生效的 IP 管理配置（已做默认值回退与区间钳制）。
func GetIPGuardSettings(c *gin.Context) {
	common.ApiSuccess(c, ipguard.LoadSettings())
}

// UpdateIPGuardSettings 更新 IP 管理配置，逐项校验后热更新并立即重建快照。
func UpdateIPGuardSettings(c *gin.Context) {
	req := ipGuardSettingsRequest{}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}

	values := make(map[string]string)
	if req.Enabled != nil {
		values[model.IPGuardOptionEnabled] = strconv.FormatBool(*req.Enabled)
	}
	if req.Mode != nil {
		mode := strings.ToLower(strings.TrimSpace(*req.Mode))
		if mode != ipguard.ModeBlackhole && mode != ipguard.ModeClose {
			common.ApiErrorI18n(c, i18n.MsgIPGuardInvalidValue)
			return
		}
		values[model.IPGuardOptionMode] = mode
	}
	if req.HoldSeconds != nil {
		if *req.HoldSeconds < 10 || *req.HoldSeconds > 600 {
			common.ApiErrorI18n(c, i18n.MsgIPGuardInvalidValue)
			return
		}
		values[model.IPGuardOptionHoldSeconds] = strconv.Itoa(*req.HoldSeconds)
	}
	if req.MaxConcurrentBlocks != nil {
		if *req.MaxConcurrentBlocks < 1 || *req.MaxConcurrentBlocks > 4096 {
			common.ApiErrorI18n(c, i18n.MsgIPGuardInvalidValue)
			return
		}
		values[model.IPGuardOptionMaxConcurrentBlocks] = strconv.Itoa(*req.MaxConcurrentBlocks)
	}
	if req.AutoBanEnabled != nil {
		values[model.IPGuardOptionAutoBanEnabled] = strconv.FormatBool(*req.AutoBanEnabled)
	}
	if req.MaxFailedAttempts != nil {
		if *req.MaxFailedAttempts < 1 || *req.MaxFailedAttempts > 100 {
			common.ApiErrorI18n(c, i18n.MsgIPGuardInvalidValue)
			return
		}
		values[model.IPGuardOptionMaxFailedAttempts] = strconv.Itoa(*req.MaxFailedAttempts)
	}
	if req.FailureWindowSeconds != nil {
		if *req.FailureWindowSeconds < 60 || *req.FailureWindowSeconds > 86400 {
			common.ApiErrorI18n(c, i18n.MsgIPGuardInvalidValue)
			return
		}
		values[model.IPGuardOptionFailureWindowSeconds] = strconv.FormatInt(*req.FailureWindowSeconds, 10)
	}
	if req.AutoBanSeconds != nil {
		if *req.AutoBanSeconds < 60 || *req.AutoBanSeconds > 2592000 {
			common.ApiErrorI18n(c, i18n.MsgIPGuardInvalidValue)
			return
		}
		values[model.IPGuardOptionAutoBanSeconds] = strconv.FormatInt(*req.AutoBanSeconds, 10)
	}
	if len(values) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}

	if err := model.UpdateOptionsBulk(values); err != nil {
		common.ApiError(c, err)
		return
	}
	ipguard.Reload()
	common.ApiSuccess(c, ipguard.LoadSettings())
}

// GetIPGuardSelf 返回当前请求 IP 的命中状态，供管理员自检（防止误配后无法登录）。
func GetIPGuardSelf(c *gin.Context) {
	snapshot := ipguard.Current()
	now := common.GetTimestamp()
	clientIP := strings.TrimSpace(c.ClientIP())
	result := gin.H{
		"client_ip":   clientIP,
		"enabled":     snapshot.Settings().Enabled,
		"loopback":    false,
		"whitelisted": false,
		"blacklisted": false,
	}
	if ip := net.ParseIP(clientIP); ip != nil {
		result["loopback"] = ip.IsLoopback()
		if ruleID, ok := snapshot.WhitelistMatch(ip, now); ok {
			result["whitelisted"] = true
			result["whitelist_rule_id"] = ruleID
		}
		if ruleID, ok := snapshot.BlacklistMatch(ip, now); ok {
			result["blacklisted"] = true
			result["blacklist_rule_id"] = ruleID
		}
	}
	common.ApiSuccess(c, result)
}

// GetIPGuardStats 返回规则数量与当前挂起连接数。
func GetIPGuardStats(c *gin.Context) {
	stats, err := model.CountIPGuardRules()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, ipGuardStatsResponse{
		IPGuardStats: *stats,
		ActiveBlocks: ipguard.ActiveBlocks(),
	})
}

// ipGuardRuleCoversIP 判断规则是否覆盖给定 IP（单 IP 精确匹配或网段包含）。
func ipGuardRuleCoversIP(cidr string, ipStr string) bool {
	ip := net.ParseIP(strings.TrimSpace(ipStr))
	if ip == nil {
		return false
	}
	if strings.Contains(cidr, "/") {
		_, network, err := net.ParseCIDR(cidr)
		if err != nil {
			return false
		}
		return network.Contains(ip)
	}
	target := net.ParseIP(cidr)
	return target != nil && target.Equal(ip)
}
