package tui

import (
	"strings"
	"testing"
)

func TestAlibabaChinaPicker(t *testing.T) {
	home(t)
	for _, region := range []string{"cn-beijing", "token-plan", "qwen-token-plan", "qwen-maas", "dashscope-hk", "ap-northeast-1", "eu-central-1", "dashscope-sg", "dashscope-us"} {
		m := press(t, model{w: 160, h: 40}, "2", "a")
		m = press(t, typeIn(m, "alibaba-cn"), "enter")
		if m.mode != modePick {
			t.Fatal("no plan picker")
		}
		for _, item := range m.pk.items {
			if item.Value == "coding" || item.Value == "qwen-decision" || strings.HasPrefix(item.Value, "trial-") {
				t.Fatal("duplicate or trial plan")
			}
		}
		m = press(t, typeIn(m, region), "enter")
		if region == "cn-beijing" || region == "ap-northeast-1" || region == "eu-central-1" {
			if m.mode != modeAsk || m.ask.input.Placeholder != "Bailian workspace ID" {
				t.Fatal("no workspace prompt")
			}
			m = press(t, typeIn(m, "llm-example"), "enter")
		}
		if m.mode != modeAsk || m.ask.input.Placeholder != "the API key" {
			t.Fatalf("%s: no key prompt", region)
		}
		if region == "token-plan" && !strings.Contains(m.ask.hint, "bailian.console.aliyun.com") {
			t.Fatal("wrong key page")
		}
	}
}
