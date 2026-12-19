package provider

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"math"
	"strings"
)

// QianwenLogin is used by both the editor and its sign-in routes. A
// Beijing Token Plan with an AccessKey still uses it, even when a PAYG
// key beside it needs the platform sign-in for its balance.
func QianwenLogin(p Provider) bool {
	if p.Preset == "alibaba-cn" && p.Key != "" {
		for _, k := range p.KeysOn() {
			q := p.atKeyPlan(k.Plan)
			if q.qianwenPAYG() || QianwenPlan(q) && !QianwenByAccessKey(q) {
				return true
			}
		}
		return false
	}
	return p.qianwenPAYG() || QianwenPlan(p) && !QianwenByAccessKey(p)
}

func (p Provider) qianwenPAYG() bool {
	if p.Preset != "alibaba-cn" || p.Account != nil || p.BalanceURL != "" || QianwenPlan(p) {
		return false
	}
	return p.AlibabaKeyPlan() != ""
}

// Cache the balance by the signed-in account. Changing the login on the
// same inference key must not bring back the previous account's balance.
func (p Provider) qianwenBillingSession() (qianwenSession, bool) {
	if p.qianwenPAYG() {
		if _, entry, ok := qianwenSessionOf(p); ok {
			return qianwenSignIn(entry)
		}
	}
	return qianwenSession{}, false
}

func (s qianwenSession) balanceTag() string {
	return keyTag("qianwen-balance", cmp.Or(s.User, s.Access))
}

// qianwenBalance follows qianwen billing balance summary (1.15.0).
// Both calls take the platform session, never an inference key or the
// console token for Token Plan usage. No billing identity is persisted.
func qianwenBalance(ctx context.Context, s qianwenSession) (string, error) {
	call := func(product, action string, params map[string]string) (json.RawMessage, error) {
		b, _ := json.Marshal(map[string]any{"product": product, "action": action, "region": qianwenRegion, "params": params})
		code, raw, err := qianwenPost(ctx, "https://"+qianwenAPIHost+"/data/v2/api.json", "application/json", b, s.Access)
		if err != nil {
			return nil, err
		}
		var r struct {
			Code            string
			SuccessResponse *bool
			Data            json.RawMessage
		}
		if code == 401 {
			return nil, errQianwenSession
		}
		if code != 200 || json.Unmarshal(raw, &r) != nil || r.Code != "200" || r.SuccessResponse != nil && !*r.SuccessResponse {
			return nil, errors.New("Qwen balance query failed")
		}
		return r.Data, nil
	}
	raw, err := call("ea-service", "LoadHumanInfo", map[string]string{})
	if err != nil {
		return "", err
	}
	var who struct {
		Success bool
		Data    struct{ SellerInfoDto struct{ Nbid any } }
	}
	// A billing ID can be a string or a number. Never round it through float64.
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if dec.Decode(&who) != nil || !who.Success {
		return "", errors.New("Qwen did not return a billing account")
	}
	id, _ := who.Data.SellerInfoDto.Nbid.(string)
	if n, ok := who.Data.SellerInfoDto.Nbid.(json.Number); ok {
		id = n.String()
	}
	if strings.TrimSpace(id) == "" || id == "0" {
		return "", errors.New("Qwen did not return a billing account")
	}
	raw, err = call("BssOpenAPI-V3", "GetBillingAccountAvailableAmount", map[string]string{"Nbid": id})
	if err != nil {
		return "", err
	}
	var r struct {
		Success         *bool
		Failed          bool
		Code            any
		AvailableAmount any
		Currency        string
	}
	if json.Unmarshal(raw, &r) != nil || r.Failed || r.Success != nil && !*r.Success {
		return "", errors.New("Qwen balance query failed")
	}
	switch r.Code {
	case nil, "Success", "SUCCESS", "OK", "200", float64(200):
	default:
		return "", errors.New("Qwen balance query failed")
	}
	if text, ok := r.AvailableAmount.(string); ok {
		r.AvailableAmount = strings.ReplaceAll(text, ",", "")
	}
	v, ok := number(r.AvailableAmount)
	if !ok || math.IsNaN(v) || math.IsInf(v, 0) || r.Currency == "" {
		return "", errors.New("Qwen did not return an available balance")
	}
	return money(currencySign(r.Currency), v), nil
}
