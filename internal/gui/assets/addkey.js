// Loaded only after Add another key. The single and paste-many forms
// share the editor's draft so a redraw preserves the chosen plan.
export function addKeyBox(at, p, adding, china) {
  if (adding.bulk) {
    // many keys at once (361 on Discord): pasted one a line, or separated
    // by commas or spaces; those the provider has are passed over
    const box = el("div", "acc adding bulk");
    const keys = el("textarea", "bulk-keys");
    keys.value = adding.key || "";
    keys.rows = 5;
    keys.spellcheck = false;
    keys.placeholder = t("Paste the keys, one a line or separated by commas");
    const count = el("span", "hint bulk-count");
    const add = el("button", "text primary", t("Add"));
    const counted = () => {
      const n = splitKeys(keys.value).length;
      count.textContent = n ? t(n === 1 ? "1 key" : "{n} keys", { n }) : "";
      add.disabled = !n || !!china && !adding.plan;
    };
    keys.oninput = () => { adding.key = keys.value; counted(); };
    counted();
    const go = async () => {
      if (add.disabled || add.classList.contains("busy")) return;
      saving(add, t("Adding…"));
      try {
        providers = await api("keys/import", { id: p.id, key: keys.value, protocol: adding.protocol || "", plan: adding.plan });
      } catch (e) {
        doneSaving(add);
        if (!editorError(e.message, "err")) statusErr(e);
        return;
      }
      const { added = 0, had = 0 } = providers;
      addingKey = null;
      renderProviders();
      state = await api("state").catch(() => state);
      renderAgents();
      saidMoved(had ? t("{n} keys added, {m} already there", { n: added, m: had }) : t("{n} keys added — each takes over when the ones before it run out", { n: added }));
    };
    add.onclick = go;
    keys.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) go(); else if (e.key === "Escape") { addingKey = null; renderProviders(); } };
    const one = el("button", "link", t("Add one key"));
    one.onclick = () => { addingKey = { ...adding, name: "", key: "", bulk: false }; renderProviders(); };
    const x = el("button", "text", t("Cancel"));
    x.onclick = () => { addingKey = null; renderProviders(); };
    const proto = protoPicker(p, adding.protocol || "", (v) => { adding.protocol = v; });
    const bar = el("div", "kb");
    bar.append(one);
    if (proto) bar.append(proto);
    bar.append(count, el("span", "grow"), x, add);
    box.append(keys, bar);
    if (china) chinaAdd(china, adding, box, add, keys, proto);
    at.replaceWith(box);
    queueMicrotask(() => keys.focus(NO_SCROLL));
  } else {
    const box = el("div", "acc adding");
    // the key is what's needed; a name is only for telling keys apart
    const name = input(adding.name, t("Name (optional), e.g. Team"));
    name.oninput = () => { adding.name = name.value; };
    // a provider asked with a key of its own when the user has none (Zen's
    // public, #1795) adds that one when nothing is pasted, and says so
    const key = input(adding.key, p.anonKey ? t("paste an API key, or leave empty for {key}: free models only", { key: p.anonKey }) : t("paste an API key"), "password");
    if (p.anonKey) key.title = key.placeholder;
    key.oninput = () => { adding.key = key.value; };
    // several keys pasted into the one field: the box takes them all
    key.onpaste = (e) => {
      const text = e.clipboardData?.getData("text") || "";
      if (splitKeys(text).length < 2) return;
      e.preventDefault();
      addingKey = { ...adding, name: "", key: text, bulk: true };
      renderProviders();
    };
    const add = el("button", "text primary", t("Add"));
    // checking a key with its provider can take seconds: the button says
    // so with a spinner, not only a fade
    const go = async () => {
      if (add.disabled || add.classList.contains("busy")) return;
      saving(add, t("Adding…"));
      const id = await keyFingerprint(key.value.trim() || p.anonKey || "");
      if (await accountAction("keys/add", { id: p.id, name: name.value, key: key.value, protocol: adding.protocol || "", plan: adding.plan }, t("Key added — it takes over when the ones before it run out"))) {
        addingKey = null; justAdded = id; renderProviders(); setTimeout(() => { justAdded = ""; }, 2000);
      } else doneSaving(add);
    };
    add.onclick = go;
    for (const i of [name, key]) i.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") go(); else if (e.key === "Escape") { addingKey = null; renderProviders(); } };
    const x = el("button", "text", t("Cancel"));
    x.onclick = () => { addingKey = null; renderProviders(); };
    const fields = el("div", "kf"), keyWrap = el("div", "kw");
    keyWrap.append(key, keyEye(key));
    fields.append(name, keyWrap);
    const proto = protoPicker(p, adding.protocol || "", (v) => { adding.protocol = v; });
    const bar = el("div", "kb");
    if (p.keysUrl) { const g = el("button", "link get-key", t("Get a key ↗")); g.onclick = () => api("open", { url: p.keysUrl }); bar.append(g); }
    const many = el("button", "link", t("Paste several"));
    many.title = t("Add many keys at once, one a line or separated by commas");
    many.onclick = () => { addingKey = { ...adding, name: "", key: "", bulk: true }; renderProviders(); };
    bar.append(many);
    if (proto) bar.append(proto);
    bar.append(el("span", "grow"), x, add);
    box.append(fields, bar);
    if (china) chinaAdd(china, adding, box, add, key, proto);
    at.replaceWith(box);
    queueMicrotask(() => key.focus());
  }
}

function chinaAdd(pr, adding, box, add, key, proto) {
  add.disabled = true;
  import("./alibabacn.js").then(({ addChinaKey }) => addChinaKey(pr, adding, box, add, key, proto), statusErr);
}
