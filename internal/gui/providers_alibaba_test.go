package gui

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/yetone/magpie/internal/provider"
)

// Alibaba Cloud's two Token Plan presets at aliyuncs.com ask for the
// account's AccessKey (#2940); the Qwen AI platform's and Qwen Cloud's
// plans have no such read and ask for nothing.
func TestPresetAccessKeyAlibaba(t *testing.T) {
	if v, ids := presetAccessKey(*provider.Preset("alibaba-cn")); v != "alibaba" || !slices.Equal(ids, []string{"token-plan"}) {
		t.Errorf("China: %q %v", v, ids)
	}
	for id, want := range map[string]string{"alibaba-token-plan": "alibaba", "qwencloud-token-plan": "", "qwen": ""} {
		pr := provider.Preset(id)
		if pr == nil {
			t.Fatalf("no preset %s", id)
		}
		if v, ids := presetAccessKey(*pr); v != want || ids != nil {
			t.Errorf("%s: %q %v", id, v, ids)
		}
	}
}

func TestAlibabaTypedPlanSwitch(t *testing.T) {
	p, err := provider.FromPreset("bailian-token-plan")
	if err != nil {
		t.Fatal(err)
	}
	p.Key = "bailian"
	for _, id := range []string{"qwen-token-plan", "qwen-decision", "qwen-cn"} {
		in, err := provider.FromPreset(id)
		if err != nil {
			t.Fatal(err)
		}
		in.Key = "new"
		got := typed(p, in, nil, nil, nil)
		if got.Key != in.Key || got.Chat != in.Chat || got.Responses != in.Responses || got.Anthropic != in.Anthropic || got.Decide != in.Decide {
			t.Errorf("%s retains another plan's API: %s %s %s %s", id, got.Chat, got.Responses, got.Anthropic, got.Decide)
		}
	}
}

func TestAlibabaPlanWhenAddingKeys(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	t.Setenv("XDG_CACHE_HOME", t.TempDir())
	mux := http.NewServeMux()
	providerRoutes(mux, nil)
	p, err := provider.FromPreset("alibaba-cn")
	if err != nil {
		t.Fatal(err)
	}
	p.Key, p.Off = "payg", true
	if err := provider.Save(p); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		action, body string
		ok           bool
	}{
		{"add", `{"id":"alibaba-cn","key":"missing"}`, false},
		{"import", `{"id":"alibaba-cn","key":"one,two","plan":"unknown"}`, false},
		{"add", `{"id":"alibaba-cn","key":"new","plan":"token-plan"}`, true},
		{"import", `{"id":"alibaba-cn","key":"one,two","plan":"qwen-token-plan"}`, true},
	} {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest("POST", "/api/keys/"+c.action, strings.NewReader(c.body)))
		if (w.Code == 200) != c.ok {
			t.Fatalf("%s got %d, want success %v", c.action, w.Code, c.ok)
		}
	}
	got, err := provider.Find(p.ID)
	if err != nil || len(got.Keys) != 3 || got.Keys[0].Plan != "token-plan" || got.Keys[1].Plan != "qwen-token-plan" || got.Keys[2].Plan != "qwen-token-plan" {
		t.Fatal("plans were not saved with their keys")
	}
}
