package provider

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestQianwenMixedBalance(t *testing.T) {
	qianwenHome(t)
	ForgetBalances()
	t.Cleanup(ForgetBalances)
	p, _ := FromPreset("alibaba-cn")
	p.Key = "dash"
	p.Keys = []KeyAccount{{Key: "space", Plan: "cn-beijing@ws-fixture"}, {Key: "plan", Plan: "token-plan"}, {Key: "other", Plan: "qwen-token-plan"}}
	if err := Save(p); err != nil {
		t.Fatal(err)
	}
	if !QianwenLogin(p) || len(KeyBalances(t.Context())) != 0 {
		t.Fatal("an unsigned PAYG key should offer a sign-in and show no automatic balance")
	}
	saveQianwenSession(t, p.ID, qianwenSession{User: "one", Access: "signed"})
	saveQianwenSession(t, qianwenKeyEntry(p.ID, keyID("space")), qianwenSession{User: "one", Access: "other-session"})
	ForgetBalances()
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		var m struct {
			Product, Action, Region string
			Params                  map[string]string
		}
		if r.Header.Get("X-Host") != qianwenAPIHost || r.URL.Path != "/data/v2/api.json" || r.Header.Get("Authorization") != "Bearer signed" || json.NewDecoder(r.Body).Decode(&m) != nil || m.Region != "cn-beijing" {
			t.Error("wrong host, login or body")
		}
		switch m.Action {
		case "LoadHumanInfo":
			if m.Product != "ea-service" || len(m.Params) != 0 {
				t.Error("identity parameters")
			}
			fmt.Fprint(w, `{"code":"200","data":{"Success":true,"Data":{"SellerInfoDto":{"Nbid":123}}}}`)
		case "GetBillingAccountAvailableAmount":
			if m.Product != "BssOpenAPI-V3" || m.Params["Nbid"] != "123" {
				t.Error("wrong billing account")
			}
			fmt.Fprint(w, `{"code":"200","data":{"AvailableAmount":"1,234.50","Currency":"CNY","TotalCashAmount":"5.00"}}`)
		default:
			t.Error("unexpected call")
		}
	}))
	defer srv.Close()
	old := http.DefaultClient.Transport
	http.DefaultClient.Transport = rewrite{srv}
	defer func() { http.DefaultClient.Transport = old }()
	cs := KeyBalances(t.Context())
	if len(cs) != 1 || cs[0].Balance != "¥1234.50" || calls.Load() != 2 {
		t.Fatalf("cards %+v, calls %d", cs, calls.Load())
	}
	if err := SignOutQianwen(p.ID); err != nil {
		t.Fatal(err)
	}
	if err := SignOutQianwen(qianwenKeyEntry(p.ID, keyID("space"))); err != nil {
		t.Fatal(err)
	}
	if len(KeyBalances(t.Context())) != 0 {
		t.Error("signed out balance retained")
	}
}

func TestQianwenBalanceScopes(t *testing.T) {
	qianwenHome(t)
	p, _ := FromPreset("alibaba-cn")
	p.Key, p.KeyPlan = "plan", "token-plan"
	p.Keys = []KeyAccount{{Key: "second", Plan: "qwen-token-plan"}, {Key: "payg", Plan: "qwen-maas"}}
	saveQianwenSession(t, p.ID, qianwenSession{User: "one", Access: "first"})
	saveQianwenSession(t, qianwenKeyEntry(p.ID, keyID("payg")), qianwenSession{User: "two", Access: "second"})
	if a := qianwenAccounts(p, false); len(a) != 1 || a[0].p.Key != "plan" || a[0].name == "" {
		t.Fatalf("plan accounts = %d", len(a))
	}
	if a := qianwenAccounts(p, true); len(a) != 1 || a[0].p.Key != "payg" || a[0].name == "" || a[0].account == p.ID {
		t.Fatal("balance used the wrong sign-in")
	}
	p.BalanceURL = "https://example.org/custom"
	if len(qianwenAccounts(p, true)) != 0 {
		t.Error("replaced custom query")
	}
	p.AccessKeyID, p.SecretAccessKey = "ak", "secret"
	if a := qianwenAccounts(p, false); len(a) != 1 || a[0].p.Key != "second" {
		t.Error("Bailian AccessKey should not override a Qwen key")
	}
	for _, id := range []string{"alibaba-token-plan", "qwen", "qwencloud", "qwencloud-token-plan", "bailian-decision", "qwen-decision"} {
		x, _ := FromPreset(id)
		x.Key = "other"
		if QianwenLogin(x) {
			t.Errorf("offered login on %s", id)
		}
	}
}

func TestQianwenBalanceDenied(t *testing.T) {
	qianwenHome(t)
	p, _ := FromPreset("alibaba-cn")
	p.Key = "inference"
	saveQianwenSession(t, p.ID, qianwenSession{User: "one", Access: "signed"})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"code":"403","message":"sensitive","data":{"AvailableAmount":"0","Currency":"CNY"}}`)
	}))
	defer srv.Close()
	old := http.DefaultClient.Transport
	http.DefaultClient.Transport = rewrite{srv}
	defer func() { http.DefaultClient.Transport = old }()
	if amount, ok, err := Balance(t.Context(), p); !ok || err == nil || amount != "" || strings.Contains(err.Error(), "sensitive") || !QianwenSignedIn(p.ID) {
		t.Fatal("denial must not expose a response, report zero or sign out")
	}
}

func TestQianwenBothTokenPlanHosts(t *testing.T) {
	qianwenHome(t)
	f := newFakeQianwen(t)
	f.mints["login"] = "console"
	f.usage["console"] = qianwenUsageReply(0.4)
	p, _ := FromPreset("alibaba-cn")
	p.Key = "payg"
	p.Keys = []KeyAccount{{Key: "plan", Plan: "token-plan"}, {Key: "second", Plan: "qwen-token-plan"}}
	if err := Save(p); err != nil {
		t.Fatal(err)
	}
	saveQianwenSession(t, p.ID, qianwenSession{User: "same", Access: "login"})
	got := qianwenPlanQuotas(t.Context())
	if len(got) != 1 || len(got[0].Windows) != 1 || got[0].Windows[0].Used != 40 || f.reads != 1 {
		t.Fatalf("mixed provider plan cards: %+v", got)
	}
}
