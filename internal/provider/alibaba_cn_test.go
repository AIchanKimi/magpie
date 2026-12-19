package provider

import (
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"
)

func TestAlibabaChinaPlans(t *testing.T) {
	p, err := FromPreset("alibaba-cn")
	if err != nil {
		t.Fatal(err)
	}
	if p.Chat != "https://dashscope.aliyuncs.com/compatible-mode/v1" || p.BillingKind() != BillingPAYG {
		t.Fatalf("default: %+v", p)
	}
	for _, pr := range Presets() {
		switch pr.ID {
		case "bailian-decision", "qwen-cn", "qwen-token-plan", "bailian-token-plan", "qwen-decision":
			t.Errorf("extra tile %s", pr.ID)
		}
	}
	p.Key = "payg"
	p.Keys = []KeyAccount{{Key: "plan", Plan: "token-plan"}, {Key: "qwen", Plan: "qwen-token-plan"}}
	b, q := p.WithKey(p.Keys[0]), p.WithKey(p.Keys[1])
	if b.Chat != bailianTokenPlanBase || b.Responses != b.Chat || b.Decide != b.Chat || AccessKeyVendor(b) != "alibaba" || !QianwenPlan(b) || TakesKeyAccessKey(b) {
		t.Fatalf("Bailian: %+v", b)
	}
	if !QianwenPlan(q) || AccessKeyVendor(q) != "" || q.Responses != q.Chat || q.Decide != q.Chat {
		t.Fatalf("Qwen: %+v", q)
	}
	if p.BillingKind() != BillingMixed || !slices.Contains(b.Catalogs(), "alibaba-token-plan-cn") || p.PlanServing("payg-only")(p.Keys[0]) || !p.PlanServing("qwen-audio-3.0-asr-flash")(p.Keys[0]) {
		t.Fatal("wrong billing, catalog or model list")
	}
	for _, id := range []string{"qwen-cn", "bailian-token-plan", "qwen-token-plan", "qwen-decision"} {
		old, err := FromPreset(id)
		if err != nil || old.ID != id || old.Preset != "alibaba-cn" {
			t.Fatalf("%s: %+v %v", id, old, err)
		}
		old.Preset = id
		saved := normalize(old)
		if saved.ID != id || saved.Preset != "alibaba-cn" || saved.Chat != old.Chat || saved.Decide != old.Decide {
			t.Fatalf("saved %s: %+v", id, saved)
		}
	}
}

func TestAlibabaSavedProtocolSupport(t *testing.T) {
	for _, tc := range []struct{ preset, chat, decide string }{
		{"qwen-cn", beijingDashScopeBase, ""},
		{"qwen-token-plan", qwenTokenPlanBase, qwenTokenPlanBase},
	} {
		p := normalize(Provider{Preset: tc.preset, Chat: tc.chat + "/", Key: "key"})
		if p.Responses != tc.chat || p.Decide != tc.decide {
			t.Errorf("%s: missing supported API", tc.preset)
		}
	}
	p := normalize(Provider{Preset: "alibaba-cn", Chat: qwenTokenPlanBase, Responses: "https://custom.example/v1", Decide: "https://decision.example/v1"})
	if p.Responses != "https://custom.example/v1" || p.Decide != "https://decision.example/v1" {
		t.Fatal("custom APIs overwritten")
	}
}

func TestAlibabaChinaPlanMirror(t *testing.T) {
	for _, id := range []string{"bailian-token-plan", "qwen-token-plan"} {
		p, err := FromPreset(id)
		if err != nil {
			t.Fatal(err)
		}
		p.Chat, p.Anthropic = "https://mirror.example/compatible-mode/v1", "https://mirror.example/apps/anthropic"
		p.Responses, p.Decide = "", ""
		p = normalize(p)
		if len(p.planModels(nil)) == 0 || len(p.PlanVideos()) == 0 || len(p.PlanSpeakers()) == 0 {
			t.Errorf("%s lost its model lists", id)
		}
		if TakesAlibabaAccessKey(p) || QianwenPlan(p) || p.Responses != "" || p.Decides() {
			t.Errorf("%s catalog selected a credential or an endpoint", id)
		}
	}
}

func TestAlibabaChinaWorkspace(t *testing.T) {
	for _, region := range []string{"cn-beijing", "cn-hongkong", "ap-southeast-1", "ap-northeast-1", "eu-central-1", "us-east-1"} {
		p, err := ParseImport("magpie://import?preset=alibaba-cn&region=" + region + "&workspace=ws-123")
		if err != nil {
			t.Fatal(err)
		}
		base := "https://ws-123." + region + ".maas.aliyuncs.com"
		if p.KeysURL != bailianConsole+"/"+region+"/model/settings/api-key" {
			t.Fatalf("wrong key page for %s: %s", region, p.KeysURL)
		}
		view := p.WithKey(KeyAccount{Key: "test", Plan: region + "@ws-123"})
		if view.Chat != p.Chat || view.Decide != p.Decide || view.Anthropic != p.Anthropic || view.Responses != p.Responses {
			t.Fatalf("%s key does not use its workspace", region)
		}
		if p.Chat != base+"/compatible-mode/v1" || p.Decide != p.Chat || p.Responses != p.Chat || p.Anthropic != base+"/apps/anthropic" {
			t.Fatalf("workspace: %+v", p)
		}
		if r := p.regionOf(Preset(p.Preset)); r == nil || r.ID != region {
			t.Fatalf("wrong region: %+v", r)
		}
		if b := p.WithKey(KeyAccount{Key: "plan", Plan: "token-plan"}); b.Chat != bailianTokenPlanBase || strings.Contains(b.Anthropic, "ws-123") {
			t.Fatalf("plan key at workspace: %+v", b)
		}
	}
	for _, bad := range []string{"evil.example%2F", "token-plan", "ws-1%40example.org", "ws-1%23bad"} {
		if _, err := ParseImport("magpie://import?preset=alibaba-cn&region=cn-beijing&workspace=" + bad); err == nil {
			t.Errorf("accepted workspace %s", bad)
		}
	}
}

func TestAlibabaChinaMixedKeys(t *testing.T) {
	keyPlanHome(t)
	p, err := FromPreset("alibaba-cn")
	if err != nil {
		t.Fatal(err)
	}
	p.Key = "payg"
	p.Keys = []KeyAccount{{Key: "plan", Plan: "token-plan"}, {Key: "qwen", Plan: "qwen-token-plan"}}
	if !QianwenLogin(p) || QianwenPlan(p) {
		t.Fatal("missed the separate Qwen sign-in")
	}
	if err := Save(p); err != nil {
		t.Fatal(err)
	}
	q, model, err := RouteDecider(p.ID + "/" + BailianDecision)
	if err != nil || q.Key != "plan" || q.Decide != bailianTokenPlanBase || model != BailianDecision {
		t.Fatalf("wrong decision key: %s %s %v", q.Key, q.Decide, err)
	}
	for _, id := range []string{"cn-beijing", "cn-hongkong", "qwen-decision"} {
		if err := SetKeyPlan(p.ID, keyID("plan"), id); err == nil {
			t.Errorf("key sent to %s without a provider there", id)
		}
	}
	if err := SetKeyPlan(p.ID, keyID("plan"), "dashscope-hk"); err != nil {
		t.Fatal(err)
	}
	if q, _, err := RouteDecider(p.ID + "/" + BailianDecision); err != nil || q.Key != "qwen" || q.Decide != qwenTokenPlanBase {
		t.Fatal("Qwen Token Plan did not take over decisions", err)
	}
	if err := SetKeyPlan(p.ID, keyID("qwen"), "dashscope"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := RouteDecider(p.ID + "/" + BailianDecision); err == nil {
		t.Fatal("decision without a key")
	}
}

func TestAlibabaDecisionFallbackStaysOnItsKeyHost(t *testing.T) {
	for _, original := range []string{"dashscope", "cn-beijing"} {
		p, err := FromPresetRegion("alibaba-cn", original)
		if err != nil {
			t.Fatal(err)
		}
		if original == "cn-beijing" {
			if err := p.SetWorkspace("llm-first"); err != nil {
				t.Fatal(err)
			}
		}
		p.Key, p.KeyPlan = "main", "token-plan"
		p.Keys = []KeyAccount{{Key: "legacy"}, {Key: "other", Plan: "qwen-maas"}, {Key: "hk", Plan: "dashscope-hk"}}
		view := p.decisionView()
		got := map[string]string{}
		for _, k := range view.KeysOn() {
			got[k.Key] = view.WithKey(k).Decide
		}
		if got["main"] != bailianTokenPlanBase || got["legacy"] != p.Decide || got["other"] != "https://maas.qianwenaiapi.com/compatible-mode/v1" {
			t.Fatalf("%s: wrong decision addresses %v", original, got)
		}
		if _, ok := got["hk"]; ok || p.Keys[0].Plan != "" {
			t.Fatal("included a shared endpoint or changed a saved key")
		}
	}
}

func TestAlibabaQwenMaaS(t *testing.T) {
	classifier, err := FromPreset("qwen-decision")
	if err != nil || !classifier.DecideOnly() || classifier.regionOf(Preset("alibaba-cn")).ID != "qwen-decision" {
		t.Fatal("lost the decision-only provider", err)
	}
	p, err := FromPreset("alibaba-cn")
	if err != nil {
		t.Fatal(err)
	}
	q := p.WithKey(KeyAccount{Key: "payg", Plan: "qwen-maas"})
	if q.Chat != classifier.Decide || q.Responses != q.Chat || q.Decide != q.Chat || q.Anthropic != "https://maas.qianwenaiapi.com/apps/anthropic" || q.AlibabaKeyPlan() != "qwen-maas" {
		t.Fatal("wrong MaaS endpoints")
	}
	if q.BillingKind() != BillingPAYG || QianwenPlan(q) || TakesAlibabaAccessKey(q) || len(q.planList()) != 0 {
		t.Fatal("MaaS inherited a subscription")
	}
}

func TestAlibabaChinaSharedSingapore(t *testing.T) {
	// Both sites use this host. A bare URL still imports as the original
	// international preset. An explicit China selection stays there.
	p, skip := imported("example", "fixture", endpoints{chat: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"}, nil)
	if skip != "" || p.Preset != "qwen" {
		t.Fatalf("changed existing Singapore import: %q %q", p.Preset, skip)
	}
	cn, err := FromPresetRegion("alibaba-cn", "dashscope-sg")
	if err != nil || cn.Chat != p.Chat || cn.Anthropic != p.Anthropic || cn.AlibabaKeyPlan() != "dashscope-sg" || cn.Decides() {
		t.Fatal("wrong shared Singapore endpoint", err)
	}
}

func TestAlibabaChinaImports(t *testing.T) {
	for id, host := range map[string]string{
		"dashscope": "dashscope.aliyuncs.com", "dashscope-hk": "cn-hongkong.dashscope.aliyuncs.com",
		"token-plan":      "token-plan.cn-beijing.maas.aliyuncs.com",
		"qwen-token-plan": "token-plan.maas.qianwenaiapi.com",
		"qwen-maas":       "maas.qianwenaiapi.com",
		"dashscope-us":    "dashscope-us.aliyuncs.com",
		"ap-southeast-1":  "llm-example.ap-southeast-1.maas.aliyuncs.com",
		"eu-central-1":    "llm-example.eu-central-1.maas.aliyuncs.com",
		"ap-northeast-1":  "llm-example.ap-northeast-1.maas.aliyuncs.com",
		"us-east-1":       "llm-example.us-east-1.maas.aliyuncs.com",
		"cn-beijing":      "llm-example.cn-beijing.maas.aliyuncs.com", "cn-hongkong": "llm-example.cn-hongkong.maas.aliyuncs.com",
	} {
		p, skip := imported("example", "fixture", endpoints{anthropic: "https://" + host + "/apps/anthropic"}, nil)
		if skip != "" || p.Preset != "alibaba-cn" || HostOf(p.Chat) != host {
			t.Errorf("%s: %s %s, %s", id, p.Preset, p.Chat, skip)
			continue
		}
		if r := p.regionOf(Preset(p.Preset)); r == nil || r.ID != id {
			t.Errorf("%s at wrong region %+v", host, r)
		}
		if (id == "token-plan") != TakesAlibabaAccessKey(p) {
			t.Errorf("wrong AccessKey scope for %s", id)
		}
		if strings.HasPrefix(host, "llm-example.") && (p.Decide != p.Chat || p.Responses != p.Chat) {
			t.Errorf("workspace APIs %s %s %s", p.Chat, p.Responses, p.Decide)
		}
	}
}

// The first request must already use the chosen host, before the key is
// visible to a concurrent gateway. A rejected batch leaves no partial save.
func TestAlibabaChinaAddOnPlan(t *testing.T) {
	keyPlanHome(t)
	p, err := FromPresetRegion("alibaba-cn", "cn-beijing")
	if err != nil {
		t.Fatal(err)
	}
	if err := p.SetWorkspace("llm-example"); err != nil {
		t.Fatal(err)
	}
	p.Key, p.ModelsURL = "payg", "https://mirror.example/list"
	if err := Save(p); err != nil {
		t.Fatal(err)
	}
	calls := 0
	old := http.DefaultClient.Transport
	t.Cleanup(func() { http.DefaultClient.Transport = old })
	http.DefaultClient.Transport = upstreamRT(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.URL.Host != "token-plan.cn-beijing.maas.aliyuncs.com" || r.Method != "GET" {
			t.Errorf("new key used at %s %s", r.Method, r.URL.Host)
		}
		key := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if key == "" {
			key = r.Header.Get("X-Api-Key")
		}
		if saved, err := Find(p.ID); err != nil || saved.HasKey(key) {
			t.Error("key was saved before validation")
		}
		status, body := 200, `{"data":[{"id":"qwen3.6-flash"}]}`
		if key == "bad" {
			status, body = 401, `{"error":{"message":"refused"}}`
		}
		return &http.Response{Request: r, StatusCode: status, Status: http.StatusText(status), Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	for _, plan := range []string{"unknown", "cn-hongkong", "qwen-decision"} {
		if err := AddKeyOnPlan(t.Context(), p.ID, "", "wrong", "", plan); err == nil || calls != 0 {
			t.Fatalf("invalid plan %s reached the vendor or was saved", plan)
		}
	}
	if err := AddKeyOnPlan(t.Context(), p.ID, "subscription", "new", Chat, "token-plan"); err != nil || calls == 0 {
		t.Fatalf("add: %v, %d requests", err, calls)
	}
	if _, _, err := AddKeysOnPlan(t.Context(), p.ID, []string{"two", "bad"}, Chat, "token-plan"); err == nil {
		t.Fatal("saved a refused batch")
	}
	saved, err := Find(p.ID)
	if err != nil || saved.Key != "payg" || len(saved.Keys) != 1 || saved.Keys[0].Plan != "token-plan" || saved.Keys[0].Name != "subscription" || saved.Keys[0].Protocol != Chat {
		t.Fatal("wrong keys after refusal")
	}
	if n, had, err := AddKeysOnPlan(t.Context(), p.ID, []string{"payg", "two", "three"}, Chat, "token-plan"); err != nil || n != 2 || had != 1 {
		t.Fatalf("batch: %d %d %v", n, had, err)
	}
	saved, err = Find(p.ID)
	if err != nil || saved.KeyPlan != "" || len(saved.Keys) != 3 || saved.Keys[1].Plan != "token-plan" || saved.Keys[2].Plan != "token-plan" {
		t.Fatal("wrong plans after batch")
	}
}

func TestAlibabaWorkspacePerKey(t *testing.T) {
	keyPlanHome(t)
	p, err := FromPresetRegion("alibaba-cn", "cn-beijing")
	if err != nil {
		t.Fatal(err)
	}
	if err := p.SetWorkspace("llm-one"); err != nil {
		t.Fatal(err)
	}
	p.Key, p.Off = "one", true
	if err := p.PrepareAlibabaKeys(t.Context(), []string{"one", "same", "same"}); err != nil {
		t.Fatal(err)
	}
	if p.KeyPlan != "cn-beijing@llm-one" || len(p.Keys) != 1 || p.Keys[0].Plan != p.KeyPlan {
		t.Fatal("first batch lost the workspace")
	}
	if err := Save(p); err != nil {
		t.Fatal(err)
	}
	for _, plan := range []string{"cn-beijing", "cn-beijing@", "cn-beijing@token-plan", "cn-hongkong@" + "bad.example", "cn-hongkong@trial", "dashscope@llm-1", "token-plan@llm-2", "cn-beijing@id@evil"} {
		if err := AddKeyOnPlan(t.Context(), p.ID, "", "invalid", "", plan); err == nil {
			t.Fatalf("accepted %s", plan)
		}
		if q := p.WithKey(KeyAccount{Plan: plan}); q.Chat != "" || q.Decide != "" || q.Responses != "" || q.Anthropic != "" {
			t.Fatalf("bad saved plan used the default for %s", plan)
		}
	}
	for key, plan := range map[string]string{"two": "cn-beijing@llm-two", "hk": "cn-hongkong@llm-hk", "shared": "dashscope", "sub": "token-plan"} {
		if err := AddKeyOnPlan(t.Context(), p.ID, "", key, "", plan); err != nil {
			t.Fatal(err)
		}
	}
	if err := UseKey(p.ID, keyID("two")); err != nil {
		t.Fatal(err)
	}
	if _, _, err := ReplaceKey(p.ID, keyID("two"), "replacement"); err != nil {
		t.Fatal(err)
	}
	if err := SetKeyPlanChecked(t.Context(), p.ID, keyID("same"), "cn-beijing@llm-three"); err != nil {
		t.Fatal(err)
	}
	copyOf, err := FromPreset("alibaba-cn")
	if err != nil {
		t.Fatal(err)
	}
	id, err := AddCopy(copyOf, p.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, pid := range []string{p.ID, id} {
		got, err := Find(pid)
		if err != nil {
			t.Fatal(err)
		}
		if got.KeyPlan != "cn-beijing@llm-two" || got.BillingKind() != BillingMixed {
			t.Fatalf("lost primary binding or billing: %s", got.KeyPlan)
		}
		want := map[string]string{"one": "llm-one.cn-beijing.maas.aliyuncs.com", "replacement": "llm-two.cn-beijing.maas.aliyuncs.com", "same": "llm-three.cn-beijing.maas.aliyuncs.com", "hk": "llm-hk.cn-hongkong.maas.aliyuncs.com", "shared": "dashscope.aliyuncs.com", "sub": "token-plan.cn-beijing.maas.aliyuncs.com"}
		for _, k := range got.KeysOn() {
			q := got.WithKey(k)
			if HostOf(q.Chat) != want[k.Key] || HostOf(q.Anthropic) != want[k.Key] || (k.Key != "shared" && (q.Decide != q.Chat || q.Responses != q.Chat)) || TakesAlibabaAccessKey(q) != (k.Key == "sub") {
				t.Fatalf("unexpected hosts for %s: %s, %s", k.Plan, q.Chat, q.Anthropic)
			}
			delete(want, k.Key)
		}
		if len(want) != 0 {
			t.Fatalf("missing %d keys", len(want))
		}
	}
}

func TestAlibabaCheckBeforeSave(t *testing.T) {
	keyPlanHome(t)
	p, err := FromPreset("alibaba-cn")
	if err != nil {
		t.Fatal(err)
	}
	p.Key = "first"
	old := http.DefaultClient.Transport
	t.Cleanup(func() { http.DefaultClient.Transport = old })
	var calls []string
	http.DefaultClient.Transport = upstreamRT(func(r *http.Request) (*http.Response, error) {
		calls = append(calls, r.URL.Host)
		return &http.Response{Request: r, StatusCode: 401, Status: "401 Unauthorized", Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(strings.NewReader(`{"error":{"message":"refused"}}`))}, nil
	})
	if err := p.PrepareAlibabaKeys(t.Context(), nil); err == nil || len(calls) == 0 || calls[0] != "dashscope.aliyuncs.com" {
		t.Fatalf("first key: %v %v", err, calls)
	}
	if err := Save(p); err != nil {
		t.Fatal(err)
	}
	calls = nil
	if err := SetKeyPlanChecked(t.Context(), p.ID, keyID(p.Key), "cn-beijing@llm-two"); err == nil || len(calls) == 0 {
		t.Fatalf("plan check: %v", err)
	}
	for _, host := range calls {
		if host != "llm-two.cn-beijing.maas.aliyuncs.com" {
			t.Fatalf("wrong verification host: %s", host)
		}
	}
	got, err := Find(p.ID)
	if err != nil || got.KeyPlan != "dashscope" {
		t.Fatal("a rejected plan replaced the binding")
	}
}

func TestAlibabaLegacyCopyAndEdit(t *testing.T) {
	keyPlanHome(t)
	p, err := FromPreset("qwen-cn")
	if err != nil {
		t.Fatal(err)
	}
	p.Key = "old"
	p.Keys = []KeyAccount{{Key: "another"}}
	if err := Save(p); err != nil {
		t.Fatal(err)
	}
	dst, err := FromPreset("bailian-token-plan")
	if err != nil {
		t.Fatal(err)
	}
	id, err := AddCopy(dst, p.ID)
	if err != nil {
		t.Fatal(err)
	}
	copy, err := Find(id)
	if err != nil {
		t.Fatal(err)
	}
	if copy.BillingKind() != BillingPAYG || len(copy.KeysOn()) != 2 {
		t.Fatal("copied keys took the destination billing")
	}
	for _, k := range copy.KeysOn() {
		if copy.WithKey(k).Chat != p.Chat {
			t.Fatal("a legacy key moved to the destination plan")
		}
	}
	if err := SetKeyPlan(p.ID, keyID(p.Key), "token-plan"); err != nil {
		t.Fatal(err)
	}
	src, err := Find(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if src.WithKey(src.first()).Chat != bailianTokenPlanBase || src.WithKey(src.Keys[0]).Chat != p.Chat || src.Keys[0].Plan != "" {
		t.Fatal("editing the first key moved another key")
	}
}

// Existing model routes may name all these providers at once. The new
// preset must not collapse their IDs or choose one provider's credentials.
func TestAlibabaLegacyProvidersTogether(t *testing.T) {
	keyPlanHome(t)
	isolate(t)
	var saved file
	for _, id := range []string{"qwen-cn", "bailian-token-plan", "qwen-token-plan", "qwen-decision", "bailian-decision"} {
		p, err := FromPreset(id)
		if err != nil {
			t.Fatal(err)
		}
		p.Preset, p.Key, p.Name = id, "fixture-"+id, "Saved "+id
		if id == "bailian-token-plan" {
			p.AccessKeyID, p.SecretAccessKey = "account", "fixture-secret"
		}
		saved.Providers = append(saved.Providers, p)
	}
	if err := store(saved); err != nil {
		t.Fatal(err)
	}
	for _, old := range saved.Providers {
		got, err := Find(old.ID)
		if err != nil || got.ID != old.ID || got.Name != old.Name || got.Key != old.Key || got.Chat != old.Chat || got.Decide != old.Decide || got.AccessKeyID != old.AccessKeyID || got.SecretAccessKey != old.SecretAccessKey {
			t.Errorf("%s lost its identity, credentials or endpoint", old.ID)
		}
	}
	if _, err := Find("alibaba-cn"); err == nil {
		t.Fatal("upgrade silently created a duplicate provider")
	}
}
