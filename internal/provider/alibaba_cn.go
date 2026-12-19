package provider

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/yetone/magpie/internal/catalog"
)

const (
	bailianConsole = "https://bailian.console.aliyun.com"
	bailianKeys    = bailianConsole + "/cn-beijing/model/settings/api-key"
)

// See help.aliyun.com/zh/model-studio/base-url. A workspace serves
// Responses and System One too, all under the same workspace host.
func bailianWorkspaceAPI(region, name string) Region {
	return bailianAPI(region, region, name, WorkspaceID+"."+region+".maas.aliyuncs.com")
}

func bailianAPI(id, region, name, host string) Region {
	base := "https://" + host
	r := Region{ID: id, Name: name, Chat: base + "/compatible-mode/v1", Anthropic: base + "/apps/anthropic", Website: bailianConsole, KeysURL: bailianConsole + "/" + region + "/model/settings/api-key"}
	if strings.Contains(host, WorkspaceID) {
		r.Responses, r.Decide = r.Chat, r.Chat
	} else if r.Chat == beijingDashScopeBase {
		r.Responses = r.Chat
	}
	return r
}

// A workspace is one DNS label. Never let a pasted URL change the
// authority, or a reserved service name select a plan's host.
func validWorkspace(id string) bool {
	if id == "" || len(id) > 63 || id[0] == '-' || id[len(id)-1] == '-' || strings.EqualFold(id, "token-plan") || strings.EqualFold(id, "trial") {
		return false
	}
	for _, c := range id {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-') {
			return false
		}
	}
	return true
}

// SetWorkspace fills all the endpoints of the selected Bailian region.
func (p *Provider) SetWorkspace(id string) error {
	if !strings.Contains(p.Decide, WorkspaceID) {
		return errorf("workspace= fills in a Bailian workspace's host, and %s's decision API names none", p.Name)
	}
	if !validWorkspace(id) {
		return errorf("invalid Bailian workspace ID")
	}
	for _, v := range []*string{&p.Chat, &p.Responses, &p.Anthropic, &p.Decide} {
		*v = strings.ReplaceAll(*v, WorkspaceID, id)
	}
	return nil
}

func workspaceFrom(tmpl, base string) string {
	before, after, ok := strings.Cut(tmpl, WorkspaceID)
	if !ok {
		return ""
	}
	id, ok := strings.CutPrefix(strings.TrimRight(base, "/"), before)
	if !ok {
		return ""
	}
	id, ok = strings.CutSuffix(id, after)
	if !ok || !validWorkspace(id) {
		return ""
	}
	return id
}

// A path cannot distinguish the two Token Plans, DashScope and a
// workspace. Match the actual endpoint, including a workspace ID.
func (p Provider) alibabaRegion(pr *PresetDef) *Region {
	for i := range pr.Regions {
		r := &pr.Regions[i]
		// The old Qwen classifier and MaaS share a decision URL.
		if (r.Chat == "") != p.DecideOnly() {
			continue
		}
		for _, pair := range [][2]string{{p.Chat, r.Chat}, {p.Responses, r.Responses}, {p.Anthropic, r.Anthropic}, {p.Decide, r.Decide}} {
			if pair[0] == "" || pair[1] == "" {
				continue
			}
			if strings.EqualFold(strings.TrimRight(pair[0], "/"), pair[1]) || workspaceFrom(pair[1], pair[0]) != "" {
				return r
			}
		}
	}
	return nil
}

// An app may specify just one of the workspace's API bases. Fill its
// siblings only when all the supplied bases agree on the workspace.
func (r Region) atWorkspace(e endpoints) Region {
	for _, pair := range [][2]string{{r.Chat, e.chat}, {r.Responses, e.responses}, {r.Anthropic, e.anthropic}} {
		if id := workspaceFrom(pair[0], pair[1]); id != "" {
			return r.withWorkspace(id)
		}
	}
	return r
}

func (r Region) withWorkspace(id string) Region {
	for _, base := range []*string{&r.Chat, &r.Responses, &r.Anthropic, &r.Decide} {
		*base = strings.Replace(*base, WorkspaceID, id, 1)
	}
	return r
}

// System One signs with the selected provider's key. Choose a key at
// an endpoint that serves it, even when the first key is DashScope's.
func (p Provider) decisionView() Provider {
	if p.Preset != "alibaba-cn" || !p.plansMixed() {
		return p
	}
	var view Provider
	for _, k := range p.KeysOn() {
		q := p.WithKey(k)
		if !q.Decides() {
			continue
		}
		if !view.Decides() {
			view = q
			view.Keys = nil
			continue
		}
		// An unbound key follows the original provider. Never let it
		// inherit another key's decision host during a retry.
		if k.Plan == "" && view.Decide != p.Decide {
			k.Plan = p.AlibabaKeyPlan()
			if k.Plan == "" {
				continue
			}
		}
		view.Keys = append(view.Keys, k)
	}
	if view.Decides() {
		return view
	}
	p.Decide = ""
	return p
}

// checkAlibabaKey checks just the new key, without updating the saved
// provider's model list. Some plans don't implement the list API.
func (p Provider) checkAlibabaKey(ctx context.Context) error {
	if !p.ListAsks() {
		return nil
	}
	p.ID, p.Keys = "", nil
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	_, err := p.ListAll(ctx)
	var status *catalog.ListError
	if errors.As(err, &status) && (status.Status == http.StatusNotFound || status.Status == http.StatusMethodNotAllowed) {
		return nil
	}
	return err
}

// Alibaba keys keep an explicit Region even when it matches the provider.
// A workspace qualifies that Region as "cn-beijing@llm-…": it follows the
// key through promotion, backup and copying just like any other plan.
// Only the preset supplies URLs. Never interpret a suffix as a host.
func alibabaKeyRegion(pr *PresetDef, plan string) *Region {
	id, workspace, qualified := strings.Cut(plan, "@")
	for i := range pr.Regions {
		r := &pr.Regions[i]
		if r.ID != id || r.Chat == "" {
			continue
		}
		if !strings.Contains(r.Chat, WorkspaceID) {
			if qualified {
				return nil
			}
			return r
		}
		if !validWorkspace(workspace) {
			return nil
		}
		resolved := r.withWorkspace(workspace)
		return &resolved
	}
	return nil
}

// AlibabaKeyPlan identifies a preset endpoint, including a concrete
// workspace. A custom address has no preset plan to pin it to.
func (p Provider) AlibabaKeyPlan() string {
	if p.Preset != "alibaba-cn" || p.DecideOnly() {
		return ""
	}
	r := p.regionOf(Preset(p.Preset))
	if r == nil {
		return ""
	}
	if id := workspaceFrom(r.Chat, p.Chat); id != "" {
		return r.ID + "@" + id
	}
	if strings.EqualFold(strings.TrimRight(p.Chat, "/"), r.Chat) && !strings.Contains(p.Chat, WorkspaceID) {
		return r.ID
	}
	return ""
}

// PrepareAlibabaKeys checks the first key and any pasted alongside it
// before the editor creates the provider. Keep the batch in one Save.
func (p *Provider) PrepareAlibabaKeys(ctx context.Context, more []string) error {
	plan := p.AlibabaKeyPlan()
	if plan == "" || strings.TrimSpace(p.Key) == "" {
		return nil
	}
	p.Key, p.KeyPlan = strings.TrimSpace(p.Key), plan
	seen := map[string]bool{p.Key: true}
	for _, key := range more {
		if !seen[key] {
			p.Keys = append(p.Keys, KeyAccount{Key: key, Plan: plan, Protocol: p.KeyProtocol})
			seen[key] = true
		}
	}
	if !p.Off {
		for _, k := range p.KeysOn() {
			if err := p.WithKey(k).checkAlibabaKey(ctx); err != nil {
				return err
			}
		}
	}
	return nil
}
