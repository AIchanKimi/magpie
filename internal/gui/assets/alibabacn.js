// The two Token Plan endpoints serve the same inference protocols.
// An explicit choice keeps the selected host and its allowance reader.
function chinaFields(box, pr, initial, change, { first = false, protocol = () => "" } = {}) {
  const [id, workspace = ""] = (initial || "").split("@");
  let tokenPlan = id === "qwen-token-plan" ? id : "token-plan";
  const byID = (v) => pr.regions.find((r) => r.id === v);
  // Each workspace has a regional address. Only four have a shared one.
  const places = [
    ["bj", t("Beijing"), "cn-beijing", "dashscope"],
    ["hk", t("Hong Kong"), "cn-hongkong", "dashscope-hk"],
    ["sg", t("Singapore"), "ap-southeast-1", "dashscope-sg"],
    ["us", t("Virginia"), "us-east-1", "dashscope-us"],
    ["de", t("Frankfurt"), "eu-central-1"],
    ["jp", t("Tokyo"), "ap-northeast-1"],
  ].filter(([, , region]) => byID(region));
  const current = places.find(([, , region, shared]) => id === region || id === shared);
  let place = current || places[0];
  let maas = id === "qwen-maas";
  let bill = current || maas ? "payg" : id === tokenPlan ? "token-plan" : id;
  const ws = input(workspace);
  ws.classList.add("workspace-id");
  const preview = el("div", "china-preview");
  const selected = () => {
    const regional = bill === "payg" && !maas;
    const label = regional ? ws.value.trim() : "";
    let region = bill;
    if (bill === "token-plan") region = tokenPlan;
    if (bill === "payg") region = "qwen-maas";
    if (regional) region = label || !place[3] ? place[2] : place[3];
    const r = byID(region);
    const valid = label ? workspaceLabel(label) : !regional || !!place[3];
    ws.setAttribute("aria-invalid", String(!valid));
    const bases = {};
    for (const [api] of PROTOS) bases[api] = (r?.[api] || "").replace(WORKSPACE, valid ? label : WORKSPACE);
    return { r, bases, plan: r && valid ? r.id + (label ? "@" + label : "") : "" };
  };
  const show = () => {
    const { bases, plan } = selected();
    preview.replaceChildren();
    if (!plan) return;
    const proto = protocol();
    if (proto) for (const [api] of PROTOS) if (api !== proto && api !== "decide") delete bases[api];
    preview.append(chinaBases(bases, first));
  };
  const select = () => {
    const { r, plan, bases } = selected();
    change(r, plan, bases);
    show();
  };
  ws.oninput = select;
  const draw = () => {
    const row = (name, choices, v, pick) => {
      const seg = segs(choices, v, (next) => {
        if (next === v) return;
        pick(next);
        ws.value = "";
        draw();
        select();
      });
      box.append(...field(name, seg));
    };
    box.replaceChildren();
    const choices = [["payg", t("Pay as you go")], ["token-plan", "Token Plan"]];
    if (first && id === "qwen-decision") choices.push(["qwen-decision", "Qwen · " + t("Decision model only")]);
    row(t("Billing"), choices, bill, (v) => { bill = v; });
    if (bill === "token-plan" && byID("qwen-token-plan")) {
      row(t("Endpoint"), [["bailian", t("Bailian")], ["qwen-token-plan", t("Qwen")]], tokenPlan === "token-plan" ? "bailian" : tokenPlan,
        (v) => { tokenPlan = v === "bailian" ? "token-plan" : v; });
    }
    if (bill === "payg" && byID("qwen-maas")) {
      row(t("Endpoint"), [["regional", t("Bailian")], ["qwen-maas", t("Qwen")]], maas ? "qwen-maas" : "regional", (v) => { maas = v === "qwen-maas"; });
    }
    if (bill === "payg" && !maas) {
      if (places.length > 1) row(t("Region"), places, place[0], (v) => { place = places.find(([code]) => code === v); });
      ws.required = !place[3];
      ws.placeholder = ws.required ? t("Workspace ID required") : t("Optional · leave blank for the shared endpoint");
      box.append(...field(t("Workspace ID"), ws));
    }
    box.append(preview);
  };
  draw();
  show();
  return show;
}

// Changing a saved key is an explicit save, never a side effect of
// selecting another key or browsing the plans.
export function editChinaKey(button, p, k, pr, current) {
  const row = button.closest(".acc");
  if (row.nextElementSibling?.classList.contains("china-edit")) {
    row.nextElementSibling.remove();
    return;
  }
  const panel = el("div", "acc adding china china-edit");
  const box = el("div", "china-fields"), bar = el("div", "kb");
  const cancel = el("button", "text", t("Cancel")), save = el("button", "text primary", t("Verify and save"));
  let plan = current;
  save.disabled = true;
  chinaFields(box, pr, current, (r, value) => {
    plan = value;
    save.disabled = !plan || plan === current;
  }, { protocol: () => k.protocol });
  cancel.onclick = () => panel.remove();
  save.onclick = async () => {
    panel.inert = true;
    saving(save, t("Saving…"));
    if (!await accountAction("keys/plan", { id: p.id, ref: k.id, plan })) {
      panel.inert = false;
      doneSaving(save);
    }
  };
  bar.append(el("span", "grow"), cancel, save);
  panel.append(box, bar);
  row.after(panel);
}

const workspaceLabel = (id) => /^(?!trial$|token-plan$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(id);

export function firstChinaKey(box, pr, d, region, refresh) {
  const workspace = workspaceOf(region?.chat, d.chat);
  const current = d.chat === undefined && !d.decide ? "" : (region?.id || "dashscope") + (workspace ? "@" + workspace : "");
  chinaFields(box, pr, current, (r, plan, bases) => {
    if (!r) return;
    Object.assign(d, bases);
    d.keysUrl = r.keysUrl || "";
    const site = box.closest(".editor")?.querySelector(".ehead .link.site");
    if (site && (r.website || pr.website)) {
      site.dataset.url = r.website || pr.website;
      site.textContent = hostOf(site.dataset.url) + " ↗";
    }
    refresh(r, plan);
  }, { first: true });
}

// Reuse the normal one-key and paste-many forms. Only this preset asks
// for a plan up front. A partial selection never posts keys/plan.
export function addChinaKey(pr, d, box, add, key, proto) {
  const fields = el("div", "china-fields");
  box.classList.add("china");
  box.prepend(fields);
  const bar = box.querySelector(".kb");
  const get = bar.querySelector(".get-key");
  const update = () => { add.disabled = !d.plan || !key.value.trim() || d.bulk && !splitKeys(key.value).length; };
  key.addEventListener("input", update);
  add.textContent = t("Verify and save");
  const choose = (r, plan) => {
    if (d.plan?.split("@")[0] !== r?.id) d.protocol = "";
    d.plan = plan;
    proto?.remove();
    proto = r && protoPicker(r, d.protocol, (v) => { d.protocol = v; show(); });
    if (proto) bar.querySelector(".grow").before(proto);
    if (get && !d.bulk) {
      get.hidden = !r?.keysUrl;
      get.onclick = () => api("open", { url: r.keysUrl });
    }
    update();
  };
  const show = chinaFields(fields, pr, d.plan, choose, { protocol: () => d.protocol });
  choose(pr.regions.find((r) => r.id === d.plan?.split("@")[0]), d.plan);
}

// Each protocol gets its own label and (on creation) test result,
// including those that share the same OpenAI-compatible Base URL.
function chinaBases(bases, test) {
  const urls = renderEndpoints(test ? { id: "" } : null, bases);
  urls.classList.add("china-bases");
  urls.setAttribute("aria-label", t("Base URL"));
  return urls;
}
