package middleware

import (
	"bytes"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strings"

	"github.com/axzcnzxis/myapi/common"
	"github.com/axzcnzxis/myapi/model"
	"github.com/axzcnzxis/myapi/service/ipguard"

	"github.com/gin-gonic/gin"
)

// ipGuardFailureBodyLimit 限制登录失败判定的响应体缓存大小，登录响应远小于该值。
const ipGuardFailureBodyLimit = 4096

// IPGuard 是全站 IP 拦截中间件，必须注册在 router.SetRouter 之前，
// 这样 SPA 首页、静态资源（走 NoRoute）与 /api、/v1 都会经过它。
//
// 判定顺序：未启用 → 放行；无法解析 IP 或回环地址 → 放行；白名单 → 放行；
// 黑名单 → 劫持连接且不返回任何内容（挂起或 RST）。
func IPGuard() gin.HandlerFunc {
	return func(c *gin.Context) {
		snapshot := ipguard.Current()
		settings := snapshot.Settings()
		if !settings.Enabled {
			c.Next()
			return
		}

		clientIP := strings.TrimSpace(c.ClientIP())
		ip := net.ParseIP(clientIP)
		if ip == nil || ip.IsLoopback() {
			c.Next()
			return
		}

		now := common.GetTimestamp()
		if _, ok := snapshot.WhitelistMatch(ip, now); ok {
			c.Next()
			return
		}
		ruleID, blocked := snapshot.BlacklistMatch(ip, now)
		if !blocked {
			c.Next()
			// 认证中间件在 c.Next() 内写入 role，这里才能判断是否为管理员来源。
			if c.GetInt("role") >= common.RoleAdminUser {
				ipguard.RememberPrivilegedIP(clientIP)
			}
			return
		}

		ipguard.RecordHit(ruleID)
		ipguard.BlockRequest(c, clientIP, ruleID, settings)
	}
}

// IPGuardFailureCount 统计登录类接口的失败次数，超过阈值时自动封禁来源 IP。
// 只挂在登录/2FA/passkey 等接口上；白名单与回环地址不计数。
func IPGuardFailureCount() gin.HandlerFunc {
	return func(c *gin.Context) {
		snapshot := ipguard.Current()
		settings := snapshot.Settings()
		if !settings.Enabled || !settings.AutoBanEnabled {
			c.Next()
			return
		}

		clientIP := strings.TrimSpace(c.ClientIP())
		ip := net.ParseIP(clientIP)
		if ip == nil || ip.IsLoopback() {
			c.Next()
			return
		}
		now := common.GetTimestamp()
		if _, ok := snapshot.WhitelistMatch(ip, now); ok {
			c.Next()
			return
		}

		writer := &auditResponseWriter{
			ResponseWriter: c.Writer,
			body:           bytes.NewBuffer(nil),
			maxSize:        ipGuardFailureBodyLimit,
		}
		c.Writer = writer
		c.Next()

		// 只统计认证失败：登录类接口失败统一返回 HTTP 200 + success:false。
		// 429（限流）与 5xx（服务异常）不是认证失败，避免与限流重复惩罚。
		if writer.Status() != http.StatusOK || auditResponseSuccess(writer.Status(), writer.body.Bytes()) {
			return
		}
		if !ipguard.RegisterFailure(clientIP, settings.MaxFailedAttempts, settings.FailureWindowSeconds) {
			return
		}
		if err := ipguard.BanAuto(clientIP, "auto:login_failures"); err != nil {
			if errors.Is(err, ipguard.ErrPrivilegedIP) {
				return
			}
			common.SysError(fmt.Sprintf("ip guard: failed to auto-ban %s: %v", clientIP, err))
			return
		}
		recordIPGuardAutoBan(c, clientIP)
	}
}

// recordIPGuardAutoBan 为自动封禁留审计记录，便于事后追溯封禁来源。
func recordIPGuardAutoBan(c *gin.Context, clientIP string) {
	model.RecordAuditLog(c, model.AuditLog{
		UserId:    c.GetInt("id"),
		Username:  c.GetString("username"),
		ActorRole: c.GetInt("role"),
		Category:  model.AuditCategorySecurity,
		Action:    "ip_guard.auto_ban",
		Success:   false,
		Content:   fmt.Sprintf("IP %s auto-banned after repeated login failures", clientIP),
		Other: model.AuditOther{
			Op: &model.AuditOperation{
				Action: "ip_guard.auto_ban",
				Params: model.AuditFields{"ip": clientIP},
			},
		},
	})
}
