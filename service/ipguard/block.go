package ipguard

import (
	"fmt"
	"io"
	"net"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/axzcnzxis/myapi/common"
	"github.com/gin-gonic/gin"
)

// activeBlocks 是当前挂起中的连接数，用于并发上限与降级。
var activeBlocks atomic.Int64

// ActiveBlocks 返回当前挂起中的连接数。
func ActiveBlocks() int64 {
	return activeBlocks.Load()
}

// BlockRequest 对命中黑名单的请求执行挂起或立即断开。
// 两种模式都不会向客户端返回任何响应字节：挂起模式由客户端/反向代理超时，
// 断开模式表现为连接被重置。
func BlockRequest(c *gin.Context, clientIP string, ruleID int64, settings Settings) {
	mode := settings.Mode
	if mode != ModeClose {
		mode = ModeBlackhole
	}
	// 超过并发上限时降级为立即断开，避免大量挂起连接耗尽文件描述符。
	if limit := settings.MaxConcurrentBlocks; limit > 0 && activeBlocks.Load() >= int64(limit) {
		mode = ModeClose
	}

	hijacker, ok := c.Writer.(http.Hijacker)
	if !ok {
		// HTTP/2 或包装过的 ResponseWriter 无法劫持：直接中止，不返回业务内容。
		common.SysLog(fmt.Sprintf("ip guard: hijack unsupported, aborting (ip=%s, rule=%d)", clientIP, ruleID))
		c.Abort()
		return
	}
	conn, reader, err := hijacker.Hijack()
	if err != nil {
		common.SysLog(fmt.Sprintf("ip guard: hijack failed (ip=%s, rule=%d): %v", clientIP, ruleID, err))
		c.Abort()
		return
	}
	c.Abort()

	if mode == ModeClose {
		closeConn(conn)
		common.SysLog(fmt.Sprintf("ip guard: blocked connection (ip=%s, rule=%d, mode=close)", clientIP, ruleID))
		return
	}

	hold := time.Duration(settings.HoldSeconds) * time.Second
	if hold <= 0 {
		hold = 120 * time.Second
	}
	activeBlocks.Add(1)
	defer activeBlocks.Add(-1)

	deadline := time.Now().Add(hold)
	_ = conn.SetReadDeadline(deadline)
	_ = conn.SetWriteDeadline(deadline)
	// 静默丢弃客户端后续数据，直到读超时或对端关闭。
	_, _ = io.Copy(io.Discard, reader)
	closeConn(conn)
	common.SysLog(fmt.Sprintf("ip guard: blocked connection (ip=%s, rule=%d, mode=blackhole, hold=%s)", clientIP, ruleID, hold))
}

// closeConn 以 RST 关闭连接，避免内核继续等待未读数据。
func closeConn(conn net.Conn) {
	if tcp, ok := conn.(*net.TCPConn); ok {
		_ = tcp.SetLinger(0)
	}
	_ = conn.Close()
}
