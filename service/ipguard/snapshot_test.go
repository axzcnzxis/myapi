package ipguard

import (
	"net"
	"testing"

	"github.com/axzcnzxis/myapi/common"
	"github.com/axzcnzxis/myapi/model"
)

func mustRule(t *testing.T, id int64, kind string, cidr string, expiresAt int64) *rule {
	t.Helper()
	parsed, ok := parseRule(&model.IPGuardRule{Id: id, Kind: kind, Cidr: cidr, ExpiresAt: expiresAt})
	if !ok {
		t.Fatalf("failed to parse rule %s", cidr)
	}
	return parsed
}

func TestMatchRulesLongestPrefix(t *testing.T) {
	now := common.GetTimestamp()
	wide := mustRule(t, 1, model.IPGuardKindBlacklist, "10.0.0.0/8", 0)
	narrow := mustRule(t, 2, model.IPGuardKindBlacklist, "10.1.2.0/24", 0)
	host := mustRule(t, 3, model.IPGuardKindBlacklist, "10.1.2.3", 0)
	snapshot := &Snapshot{blacklist: []*rule{wide, narrow, host}}

	cases := []struct {
		ip     string
		wantID int64
		wantOK bool
	}{
		{ip: "10.9.9.9", wantID: 1, wantOK: true},
		{ip: "10.1.2.200", wantID: 2, wantOK: true},
		{ip: "10.1.2.3", wantID: 3, wantOK: true},
		{ip: "11.0.0.1", wantOK: false},
	}
	for _, tc := range cases {
		id, ok := snapshot.BlacklistMatch(net.ParseIP(tc.ip), now)
		if ok != tc.wantOK || id != tc.wantID {
			t.Fatalf("match %s = (%d, %v), want (%d, %v)", tc.ip, id, ok, tc.wantID, tc.wantOK)
		}
	}
}

func TestMatchRulesSkipsExpired(t *testing.T) {
	now := common.GetTimestamp()
	expired := mustRule(t, 1, model.IPGuardKindBlacklist, "198.51.100.7", now-1)
	snapshot := &Snapshot{blacklist: []*rule{expired}}
	if id, ok := snapshot.BlacklistMatch(net.ParseIP("198.51.100.7"), now); ok {
		t.Fatalf("expired rule should not match, got id=%d", id)
	}
}

func TestWhitelistAndBlacklistAreSeparated(t *testing.T) {
	now := common.GetTimestamp()
	snapshot := buildSnapshot(DefaultSettings(), []*model.IPGuardRule{
		{Id: 1, Kind: model.IPGuardKindWhitelist, Cidr: "203.0.113.0/24"},
		{Id: 2, Kind: model.IPGuardKindBlacklist, Cidr: "203.0.113.0/24"},
	}, now)

	if id, ok := snapshot.WhitelistMatch(net.ParseIP("203.0.113.5"), now); !ok || id != 1 {
		t.Fatalf("whitelist match = (%d, %v), want (1, true)", id, ok)
	}
	if id, ok := snapshot.BlacklistMatch(net.ParseIP("203.0.113.5"), now); !ok || id != 2 {
		t.Fatalf("blacklist match = (%d, %v), want (2, true)", id, ok)
	}
	if _, ok := snapshot.BlacklistMatch(net.ParseIP("198.51.100.5"), now); ok {
		t.Fatal("unrelated ip should not match")
	}
}

func TestLoadSettingsClamp(t *testing.T) {
	common.OptionMapRWMutex.Lock()
	backup := make(map[string]string, len(common.OptionMap))
	for key, value := range common.OptionMap {
		backup[key] = value
	}
	if common.OptionMap == nil {
		common.OptionMap = make(map[string]string)
	}
	common.OptionMap[model.IPGuardOptionEnabled] = "false"
	common.OptionMap[model.IPGuardOptionMode] = "weird"
	common.OptionMap[model.IPGuardOptionHoldSeconds] = "9999"
	common.OptionMap[model.IPGuardOptionMaxFailedAttempts] = "0"
	common.OptionMap[model.IPGuardOptionFailureWindowSeconds] = "1"
	common.OptionMapRWMutex.Unlock()

	t.Cleanup(func() {
		common.OptionMapRWMutex.Lock()
		common.OptionMap = backup
		common.OptionMapRWMutex.Unlock()
	})

	settings := LoadSettings()
	if settings.Enabled {
		t.Fatal("expected enabled=false from option map")
	}
	if settings.Mode != model.IPGuardDefaultMode {
		t.Fatalf("invalid mode should fall back to default, got %q", settings.Mode)
	}
	if settings.HoldSeconds != 600 {
		t.Fatalf("hold seconds should clamp to 600, got %d", settings.HoldSeconds)
	}
	if settings.MaxFailedAttempts != 1 {
		t.Fatalf("max failed attempts should clamp to 1, got %d", settings.MaxFailedAttempts)
	}
	if settings.FailureWindowSeconds != 60 {
		t.Fatalf("failure window should clamp to 60, got %d", settings.FailureWindowSeconds)
	}
}

func TestPrivilegedIPWindow(t *testing.T) {
	if IsPrivilegedIP("198.51.100.9") {
		t.Fatal("unknown ip must not be privileged")
	}
	RememberPrivilegedIP("198.51.100.9")
	if !IsPrivilegedIP("198.51.100.9") {
		t.Fatal("remembered ip should be privileged")
	}
	if IsPrivilegedIP("198.51.100.10") {
		t.Fatal("other ip must not be privileged")
	}
}

func TestParseRuleRejectsInvalid(t *testing.T) {
	if _, ok := parseRule(&model.IPGuardRule{Id: 1, Kind: "other", Cidr: "10.0.0.1"}); ok {
		t.Fatal("unknown kind must be rejected")
	}
	if _, ok := parseRule(&model.IPGuardRule{Id: 2, Kind: model.IPGuardKindBlacklist, Cidr: "bad"}); ok {
		t.Fatal("invalid cidr must be rejected")
	}
}
