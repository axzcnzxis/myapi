package model

import (
	"fmt"
	"net"
	"strings"

	"github.com/axzcnzxis/myapi/common"

	"gorm.io/gorm"
)

// IP 管理（黑名单 / 白名单 / 失败次数自动封禁）。
//
// 设计要点：
//   - 规则以「单 IP 或 CIDR」为单位，白名单优先级高于黑名单；
//   - Kind 与 Cidr 组成唯一索引，保证同一网段不会重复入库；
//   - Source=auto 的记录带 ExpiresAt，到期由后台任务清理，手动记录 ExpiresAt=0 表示永久；
//   - 命中统计只做内存聚合后批量回写，避免每个被拦截请求都产生一次数据库写入。

const (
	IPGuardKindWhitelist = "whitelist"
	IPGuardKindBlacklist = "blacklist"

	IPGuardSourceManual = "manual"
	IPGuardSourceAuto   = "auto"
)

// IP 管理相关配置项（存于 options 表，随 OptionMap 热更新）。
const (
	IPGuardOptionEnabled              = "IPGuardEnabled"
	IPGuardOptionMode                 = "IPGuardMode"
	IPGuardOptionHoldSeconds          = "IPGuardHoldSeconds"
	IPGuardOptionMaxConcurrentBlocks  = "IPGuardMaxConcurrentBlocks"
	IPGuardOptionAutoBanEnabled       = "IPGuardAutoBanEnabled"
	IPGuardOptionMaxFailedAttempts    = "IPGuardMaxFailedAttempts"
	IPGuardOptionFailureWindowSeconds = "IPGuardFailureWindowSeconds"
	IPGuardOptionAutoBanSeconds       = "IPGuardAutoBanSeconds"
)

// IP 管理默认配置值。
const (
	IPGuardDefaultEnabled              = true
	IPGuardDefaultMode                 = "blackhole"
	IPGuardDefaultHoldSeconds          = 120
	IPGuardDefaultMaxConcurrentBlocks  = 256
	IPGuardDefaultAutoBanEnabled       = true
	IPGuardDefaultMaxFailedAttempts    = 10
	IPGuardDefaultFailureWindowSeconds = 600
	IPGuardDefaultAutoBanSeconds       = 3600
)

// IPGuardRule 一条 IP 规则。
type IPGuardRule struct {
	Id        int64  `json:"id" gorm:"primaryKey"`
	Kind      string `json:"kind" gorm:"type:varchar(16);not null;uniqueIndex:idx_ip_guard_kind_cidr,priority:1"`
	Cidr      string `json:"cidr" gorm:"type:varchar(64);not null;uniqueIndex:idx_ip_guard_kind_cidr,priority:2"`
	Source    string `json:"source" gorm:"type:varchar(16);not null;default:'manual'"`
	Reason    string `json:"reason" gorm:"type:varchar(255);not null;default:''"`
	CreatedBy int    `json:"created_by" gorm:"not null;default:0"`
	CreatedAt int64  `json:"created_at" gorm:"autoCreateTime"`
	UpdatedAt int64  `json:"updated_at" gorm:"autoUpdateTime"`
	ExpiresAt int64  `json:"expires_at" gorm:"not null;default:0;index"`
	HitCount  int64  `json:"hit_count" gorm:"not null;default:0"`
	LastHitAt int64  `json:"last_hit_at" gorm:"not null;default:0"`
}

func (IPGuardRule) TableName() string {
	return "ip_guard_rules"
}

// IPGuardStats 管理页顶部的统计数字。
type IPGuardStats struct {
	Whitelist       int64 `json:"whitelist"`
	BlacklistManual int64 `json:"blacklist_manual"`
	BlacklistAuto   int64 `json:"blacklist_auto"`
	ActiveBans      int64 `json:"active_bans"`
}

// NormalizeIPGuardCidr 校验并规范化单 IP 或 CIDR。
// 单 IP 统一输出 a.b.c.d / IPv6 标准形式，网段输出网络地址形式（如 10.0.0.0/8）。
func NormalizeIPGuardCidr(raw string) (string, error) {
	value := strings.TrimSpace(raw)
	if value == "" {
		return "", fmt.Errorf("empty ip or cidr")
	}
	if strings.Contains(value, "/") {
		_, network, err := net.ParseCIDR(value)
		if err != nil {
			return "", fmt.Errorf("invalid cidr %q", raw)
		}
		return network.String(), nil
	}
	ip := net.ParseIP(value)
	if ip == nil {
		return "", fmt.Errorf("invalid ip %q", raw)
	}
	return ip.String(), nil
}

// ValidIPGuardKind 仅允许白名单与黑名单两种类型。
func ValidIPGuardKind(kind string) bool {
	return kind == IPGuardKindWhitelist || kind == IPGuardKindBlacklist
}

func ListIPGuardRules(kind string, keyword string, offset int, limit int) ([]*IPGuardRule, int64, error) {
	query := DB.Model(&IPGuardRule{})
	if kind != "" {
		query = query.Where("kind = ?", kind)
	}
	if keyword != "" {
		like := "%" + keyword + "%"
		query = query.Where("cidr LIKE ? OR reason LIKE ?", like, like)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	rules := make([]*IPGuardRule, 0)
	if limit <= 0 {
		limit = 20
	}
	err := query.Order("kind asc").Order("id desc").Offset(offset).Limit(limit).Find(&rules).Error
	return rules, total, err
}

func GetIPGuardRuleById(id int64) (*IPGuardRule, error) {
	var rule IPGuardRule
	if err := DB.Where("id = ?", id).First(&rule).Error; err != nil {
		return nil, err
	}
	return &rule, nil
}

func FindIPGuardRule(kind string, cidr string) (*IPGuardRule, error) {
	var rule IPGuardRule
	err := DB.Where("kind = ? AND cidr = ?", kind, cidr).First(&rule).Error
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, nil
		}
		return nil, err
	}
	return &rule, nil
}

func CreateIPGuardRule(rule *IPGuardRule) error {
	if rule.Source == "" {
		rule.Source = IPGuardSourceManual
	}
	return DB.Create(rule).Error
}

func DeleteIPGuardRule(id int64) error {
	return DB.Where("id = ?", id).Delete(&IPGuardRule{}).Error
}

func DeleteIPGuardRulesByIds(ids []int64) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	result := DB.Where("id IN ?", ids).Delete(&IPGuardRule{})
	return result.RowsAffected, result.Error
}

// PromoteIPGuardRuleToWhitelist 把一条规则转为白名单并清除过期时间。
// 用于管理员把误封 IP 直接放行，避免「先删黑名单再加白名单」的两步操作。
func PromoteIPGuardRuleToWhitelist(id int64) error {
	result := DB.Model(&IPGuardRule{}).Where("id = ?", id).Updates(map[string]any{
		"kind":       IPGuardKindWhitelist,
		"source":     IPGuardSourceManual,
		"expires_at": 0,
	})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

// ListActiveIPGuardRules 返回当前生效的规则（永久或未过期），供快照加载。
func ListActiveIPGuardRules(now int64) ([]*IPGuardRule, error) {
	rules := make([]*IPGuardRule, 0)
	err := DB.Where("expires_at = 0 OR expires_at > ?", now).Order("id asc").Find(&rules).Error
	return rules, err
}

// CleanupExpiredIPGuardRules 删除已到期的自动封禁记录。
func CleanupExpiredIPGuardRules(now int64) (int64, error) {
	result := DB.Where("source = ? AND expires_at > 0 AND expires_at <= ?", IPGuardSourceAuto, now).
		Delete(&IPGuardRule{})
	return result.RowsAffected, result.Error
}

// UpsertAutoBan 写入或延长一条自动封禁。
// 幂等：同一网段已有黑名单记录时只延长过期时间，不会因并发失败。
func UpsertAutoBan(cidr string, expiresAt int64, reason string, now int64) error {
	rule, err := FindIPGuardRule(IPGuardKindBlacklist, cidr)
	if err != nil {
		return err
	}
	if rule != nil {
		// 手动永久封禁优先，自动封禁不得把它降级为可过期规则。
		if rule.Source == IPGuardSourceManual && rule.ExpiresAt == 0 {
			return nil
		}
		return DB.Model(&IPGuardRule{}).Where("id = ?", rule.Id).Updates(map[string]any{
			"expires_at": expiresAt,
			"reason":     reason,
			"source":     IPGuardSourceAuto,
			"updated_at": now,
		}).Error
	}
	return CreateIPGuardRule(&IPGuardRule{
		Kind:      IPGuardKindBlacklist,
		Cidr:      cidr,
		Source:    IPGuardSourceAuto,
		Reason:    reason,
		ExpiresAt: expiresAt,
		CreatedAt: now,
		UpdatedAt: now,
	})
}

// IPGuardHitStat 单个规则的命中聚合值。
type IPGuardHitStat struct {
	Count  int64
	LastAt int64
}

// AddIPGuardRuleHits 批量回写命中次数（三库通用表达式）。
func AddIPGuardRuleHits(hits map[int64]*IPGuardHitStat) error {
	for id, stat := range hits {
		if stat == nil || stat.Count <= 0 {
			continue
		}
		if err := DB.Model(&IPGuardRule{}).Where("id = ?", id).Updates(map[string]any{
			"hit_count":   gorm.Expr("hit_count + ?", stat.Count),
			"last_hit_at": stat.LastAt,
		}).Error; err != nil {
			return err
		}
	}
	return nil
}

func CountIPGuardRules() (*IPGuardStats, error) {
	now := common.GetTimestamp()
	stats := &IPGuardStats{}
	base := DB.Model(&IPGuardRule{})
	if err := base.Where("kind = ?", IPGuardKindWhitelist).Count(&stats.Whitelist).Error; err != nil {
		return nil, err
	}
	if err := DB.Model(&IPGuardRule{}).Where("kind = ? AND source = ?", IPGuardKindBlacklist, IPGuardSourceManual).Count(&stats.BlacklistManual).Error; err != nil {
		return nil, err
	}
	if err := DB.Model(&IPGuardRule{}).Where("kind = ? AND source = ?", IPGuardKindBlacklist, IPGuardSourceAuto).Count(&stats.BlacklistAuto).Error; err != nil {
		return nil, err
	}
	if err := DB.Model(&IPGuardRule{}).
		Where("kind = ? AND (expires_at = 0 OR expires_at > ?)", IPGuardKindBlacklist, now).
		Count(&stats.ActiveBans).Error; err != nil {
		return nil, err
	}
	return stats, nil
}
