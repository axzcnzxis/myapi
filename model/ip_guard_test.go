package model

import "testing"

func TestNormalizeIPGuardCidr(t *testing.T) {
	cases := []struct {
		name    string
		input   string
		want    string
		wantErr bool
	}{
		{name: "single ipv4", input: " 203.0.113.7 ", want: "203.0.113.7"},
		{name: "ipv4 cidr normalized", input: "10.1.2.3/8", want: "10.0.0.0/8"},
		{name: "ipv4 host cidr", input: "192.0.2.9/32", want: "192.0.2.9/32"},
		{name: "ipv6 single", input: "2001:DB8::1", want: "2001:db8::1"},
		{name: "ipv6 cidr", input: "2001:db8::1/64", want: "2001:db8::/64"},
		{name: "empty", input: "   ", wantErr: true},
		{name: "garbage", input: "not-an-ip", wantErr: true},
		{name: "bad mask", input: "10.0.0.0/33", wantErr: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := NormalizeIPGuardCidr(tc.input)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("expected error for %q, got %q", tc.input, got)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error for %q: %v", tc.input, err)
			}
			if got != tc.want {
				t.Fatalf("NormalizeIPGuardCidr(%q) = %q, want %q", tc.input, got, tc.want)
			}
		})
	}
}

func TestValidIPGuardKind(t *testing.T) {
	if !ValidIPGuardKind(IPGuardKindWhitelist) || !ValidIPGuardKind(IPGuardKindBlacklist) {
		t.Fatal("expected whitelist and blacklist to be valid kinds")
	}
	for _, kind := range []string{"", "white", "blacklist ", "BLACKLIST"} {
		if ValidIPGuardKind(kind) {
			t.Fatalf("expected %q to be rejected", kind)
		}
	}
}
