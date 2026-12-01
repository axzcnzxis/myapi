package ipguard

import (
	"errors"
	"strings"
	"sync"
	"time"
)

// ErrPrivilegedIP 表示来源 IP 在保护窗口内被管理员使用过，自动封禁被跳过。
// 调用方应把它当作「按策略跳过」而非错误处理。
var ErrPrivilegedIP = errors.New("ip guard: privileged ip skipped")

// privilegedIPTTL 是管理员 IP 的保护窗口：最近该时长内以管理员身份访问过的 IP
// 不会被失败次数自动封禁，避免管理员与攻击者共用出口 IP 时把自己锁在门外。
const privilegedIPTTL = 30 * time.Minute

var (
	privilegedMutex sync.Mutex
	privilegedIPs   = make(map[string]int64)
)

// RememberPrivilegedIP 记录最近一次以管理员身份成功访问的来源 IP。
func RememberPrivilegedIP(ip string) {
	ip = strings.TrimSpace(ip)
	if ip == "" {
		return
	}
	expiresAt := time.Now().Add(privilegedIPTTL).Unix()
	privilegedMutex.Lock()
	privilegedIPs[ip] = expiresAt
	privilegedMutex.Unlock()
}

// IsPrivilegedIP 判断该 IP 是否仍在管理员保护窗口内。
func IsPrivilegedIP(ip string) bool {
	ip = strings.TrimSpace(ip)
	if ip == "" {
		return false
	}
	now := time.Now().Unix()
	privilegedMutex.Lock()
	defer privilegedMutex.Unlock()
	expiresAt, ok := privilegedIPs[ip]
	if !ok {
		return false
	}
	if expiresAt <= now {
		delete(privilegedIPs, ip)
		return false
	}
	return true
}

// prunePrivilegedIPs 清理过期的管理员 IP 记录，随规则同步周期一起执行。
func prunePrivilegedIPs() {
	now := time.Now().Unix()
	privilegedMutex.Lock()
	defer privilegedMutex.Unlock()
	for ip, expiresAt := range privilegedIPs {
		if expiresAt <= now {
			delete(privilegedIPs, ip)
		}
	}
}
