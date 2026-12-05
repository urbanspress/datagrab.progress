// These tests cover precedence for renamed settings. Removing them leaves empty overrides unchecked.
package deskenv

import "testing"

func TestLegacyAndOverride(t *testing.T) {
	t.Setenv("GROXY_DESK_TEST_ALIAS_PROBE", "legacy")
	if got := Get("TEST_ALIAS_PROBE"); got != "legacy" {
		t.Fatal(got)
	}
	t.Setenv("GREX_DESK_TEST_ALIAS_PROBE", "current")
	if got := Get("TEST_ALIAS_PROBE"); got != "current" {
		t.Fatal(got)
	}
	t.Setenv("GREX_DESK_TEST_ALIAS_PROBE", "")
	if got := Get("TEST_ALIAS_PROBE"); got != "" {
		t.Fatal(got)
	}
}
