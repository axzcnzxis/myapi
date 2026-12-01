package ipguard

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/axzcnzxis/myapi/common"
)

// 失败计数键前缀，与限流器的键空间隔离。
const failureKeyPrefix = "ipguard:fail"

// Redis 侧固定窗口计数：INCR 后补齐 TTL，返回窗口内失败次数。
// 计数与过期在同一脚本内完成，避免 INCR 与 EXPIRE 之间进程退出导致键永不过期。
const redisFailureScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
`

var (
	failureLimiter     common.InMemoryRateLimiter
	failureLimiterOnce sync.Once
)

func failureKey(ip string) string {
	return fmt.Sprintf("%s:%s:login", failureKeyPrefix, ip)
}

// RegisterFailure 记录一次登录类失败，返回窗口内失败次数是否已超过阈值。
// Redis 可用时使用固定窗口计数，否则退回进程内滑动窗口。
func RegisterFailure(ip string, maxAttempts int, windowSeconds int64) bool {
	if ip == "" || maxAttempts <= 0 || windowSeconds <= 0 {
		return false
	}
	key := failureKey(ip)
	if common.RedisEnabled && common.RDB != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		count, err := common.RDB.Eval(ctx, redisFailureScript, []string{key}, windowSeconds).Int64()
		cancel()
		if err == nil {
			return count > int64(maxAttempts)
		}
		common.SysError("ip guard: redis failure counter unavailable, falling back to memory: " + err.Error())
	}
	failureLimiterOnce.Do(func() {
		failureLimiter.Init(common.RateLimitKeyExpirationDuration)
	})
	return !failureLimiter.Request(key, maxAttempts, windowSeconds)
}
