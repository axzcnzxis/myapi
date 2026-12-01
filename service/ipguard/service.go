package ipguard

import (
	"fmt"
	"sync"
	"sync/atomic"
	"time"

	"github.com/axzcnzxis/myapi/common"
	"github.com/axzcnzxis/myapi/model"
)

// syncInterval 是规则快照的全量刷新周期，用于多节点/外部改动的最终一致。
const syncInterval = 60 * time.Second

var (
	currentSnapshot atomic.Pointer[Snapshot]
	fallback        = emptySnapshot()
	initOnce        sync.Once

	hitMutex  sync.Mutex
	hitCounts = make(map[int64]*model.IPGuardHitStat)
)

// Init 加载规则快照并启动后台刷新任务。数据库与 OptionMap 就绪后调用。
func Init() {
	initOnce.Do(func() {
		Reload()
		go syncLoop()
	})
}

// Current 返回当前快照，未初始化时返回「未启用」的兜底快照（fail-open）。
func Current() *Snapshot {
	if snapshot := currentSnapshot.Load(); snapshot != nil {
		return snapshot
	}
	return fallback
}

// Reload 从数据库重建规则快照。数据库不可用时保留旧规则，但让新配置生效。
func Reload() {
	now := common.GetTimestamp()
	settings := LoadSettings()
	rows, err := model.ListActiveIPGuardRules(now)
	if err != nil {
		common.SysError("ip guard: failed to load rules: " + err.Error())
		if previous := currentSnapshot.Load(); previous != nil {
			updated := buildSnapshot(settings, nil, now)
			updated.whitelist = previous.whitelist
			updated.blacklist = previous.blacklist
			currentSnapshot.Store(updated)
		}
		return
	}
	currentSnapshot.Store(buildSnapshot(settings, rows, now))
}

func syncLoop() {
	ticker := time.NewTicker(syncInterval)
	defer ticker.Stop()
	for range ticker.C {
		now := common.GetTimestamp()
		if removed, err := model.CleanupExpiredIPGuardRules(now); err != nil {
			common.SysError("ip guard: failed to clean expired rules: " + err.Error())
		} else if removed > 0 {
			common.SysLog(fmt.Sprintf("ip guard: cleaned %d expired auto-ban rules", removed))
		}
		Reload()
		FlushHits()
		prunePrivilegedIPs()
	}
}

// RecordHit 在内存中累加命中次数，由后台批量回写，避免每请求写库。
func RecordHit(ruleID int64) {
	if ruleID <= 0 {
		return
	}
	hitMutex.Lock()
	stat, ok := hitCounts[ruleID]
	if !ok {
		stat = &model.IPGuardHitStat{}
		hitCounts[ruleID] = stat
	}
	stat.Count++
	stat.LastAt = common.GetTimestamp()
	hitMutex.Unlock()
}

// FlushHits 把内存中的命中统计批量写回数据库，失败时合并回内存等待下次重试。
func FlushHits() {
	hitMutex.Lock()
	if len(hitCounts) == 0 {
		hitMutex.Unlock()
		return
	}
	pending := hitCounts
	hitCounts = make(map[int64]*model.IPGuardHitStat)
	hitMutex.Unlock()

	if err := model.AddIPGuardRuleHits(pending); err != nil {
		common.SysError("ip guard: failed to flush hit stats: " + err.Error())
		hitMutex.Lock()
		for id, stat := range pending {
			if stat == nil {
				continue
			}
			if merged, ok := hitCounts[id]; ok {
				merged.Count += stat.Count
				if stat.LastAt > merged.LastAt {
					merged.LastAt = stat.LastAt
				}
				continue
			}
			hitCounts[id] = stat
		}
		hitMutex.Unlock()
	}
}

// BanAuto 对失败次数超阈值的 IP 写入（或延长）临时封禁并立即刷新快照。
// 已存在手动永久封禁时不做降级，避免把永久规则改成可过期规则。
func BanAuto(ip string, reason string) error {
	cidr, err := model.NormalizeIPGuardCidr(ip)
	if err != nil {
		return err
	}
	settings := Current().Settings()
	if !settings.Enabled || !settings.AutoBanEnabled {
		return nil
	}
	// 自锁保护：管理员最近使用过的 IP 不做自动封禁，否则共用出口 IP 时
	// 攻击者可以借失败次数把管理员一起锁死（手动黑名单仍可显式指定该 IP）。
	if IsPrivilegedIP(ip) {
		return ErrPrivilegedIP
	}
	now := common.GetTimestamp()
	expiresAt := now + settings.AutoBanSeconds

	if existing, err := model.FindIPGuardRule(model.IPGuardKindBlacklist, cidr); err == nil && existing != nil {
		if existing.Source == model.IPGuardSourceManual && existing.ExpiresAt == 0 {
			return nil
		}
		// 剩余封禁时间仍超过一半时跳过写库，避免连续失败反复更新。
		if existing.ExpiresAt-now > settings.AutoBanSeconds/2 {
			return nil
		}
	}

	if err := model.UpsertAutoBan(cidr, expiresAt, reason, now); err != nil {
		return err
	}
	Reload()
	return nil
}
