// Run with Node's test runner and Playwright on the module path; see README.md.
// yckonnnn on X: Volcengine's pay as you go and its Agent Plan, a key of
// each in one provider. Each key row of a vendor whose plans take keys of
// their own (keyPlans) has a plan chip saying which plan it is for; a
// click opens the app's own menu of the plans, and a pick saves it
// (keys/plan), the provider's own plan as none. A key alone on the
// provider's plan, and a provider whose keys are on one plan, have no
// chip. A click scrolls nothing, nothing runs off a 420px window. In
// every language, Chromium and WebKit.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { test } = require("node:test");
const { chromium, webkit } = require("playwright");
const { recordNavigationErrors } = require("./reader.cjs");

const assets = path.resolve(__dirname, "../assets");
const ark = "https://ark.cn-beijing.volces.com";
const preset = {
  id: "volcengine", name: "Volcengine Ark", icon: "volcengine-color", kind: "vendor", keyPlans: true, regionLabel: "Plan",
  chat: ark + "/api/coding/v3", responses: ark + "/api/coding/v3", anthropic: ark + "/api/coding",
  regions: [
    { id: "coding", name: "Coding Plan", chat: ark + "/api/coding/v3", responses: ark + "/api/coding/v3", anthropic: ark + "/api/coding" },
    { id: "agent", name: "Agent Plan", chat: ark + "/api/plan/v3", responses: ark + "/api/plan/v3", anthropic: ark + "/api/plan" },
    { id: "api", name: "Pay as you go", chat: ark + "/api/v3", responses: ark + "/api/v3" },
  ],
};
const volc = (keys) => ({
  id: "volc", name: "Volc", preset: "volcengine", icon: "volcengine-color", chat: ark + "/api/coding/v3", responses: ark + "/api/coding/v3", anthropic: ark + "/api/coding", catalog: "",
  models: [{ id: "kimi-k3", name: "", on: true }], agents: [], fallback: [], headers: {}, routing: "",
  key: { set: true, masked: "sk-…one" }, balanceToken: { takes: false, set: false }, proxy: "",
  keyList: keys,
});
const relay = {
  id: "relay", name: "Relay", icon: "generic", chat: "https://relay.example.com/v1", responses: "", anthropic: "", catalog: "",
  models: [{ id: "gpt-5.5", name: "", on: true }], agents: [], fallback: [], headers: {}, routing: "",
  key: { set: true, masked: "sk-…r1" }, balanceToken: { takes: false, set: false }, proxy: "",
  keyList: [{ id: "rrrrrrrrr1", name: "r1", masked: "sk-…r1", on: true, active: true, plan: "api" }, { id: "rrrrrrrrr2", name: "r2", masked: "sk-…r2", on: true }],
};

const china = {
  id: "alibaba-cn", name: "Bailian · Qwen", icon: "bailian-color", kind: "vendor", keyPlans: true,
  chat: "https://dashscope.aliyuncs.com/compatible-mode/v1", regions: [
    { id: "dashscope", name: "Pay as you go · Beijing", chat: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
    { id: "cn-beijing", name: "Workspace · Beijing", chat: "https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1" },
    { id: "token-plan", name: "Token Plan · Beijing", chat: "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1", responses: "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1", anthropic: "https://token-plan.cn-beijing.maas.aliyuncs.com/apps/anthropic", decide: "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1" },
    { id: "dashscope-hk", name: "Pay as you go · Hong Kong", chat: "https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1" },
    { id: "cn-hongkong", name: "Workspace · Hong Kong", chat: "https://{WorkspaceId}.cn-hongkong.maas.aliyuncs.com/compatible-mode/v1" },
    { id: "dashscope-sg", name: "Pay as you go · Singapore", chat: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1" },
    { id: "dashscope-us", name: "Pay as you go · Virginia", chat: "https://dashscope-us.aliyuncs.com/compatible-mode/v1" },
    ...["ap-southeast-1", "us-east-1", "eu-central-1", "ap-northeast-1"].map((id) => ({ id, chat: "https://{WorkspaceId}." + id + ".maas.aliyuncs.com/compatible-mode/v1" })),
    { id: "qwen-maas", name: "Pay as you go · Qwen", chat: "https://maas.qianwenaiapi.com/compatible-mode/v1", anthropic: "https://maas.qianwenaiapi.com/apps/anthropic" },
    { id: "qwen-token-plan", name: "Qwen Token Plan", chat: "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1", responses: "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1", anthropic: "https://token-plan.maas.qianwenaiapi.com/apps/anthropic", decide: "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1" },
  ],
};

function serve(lang, st) {
  return async (request) => {
    const url = new URL(request.request().url());
    const json = (data) => request.fulfill({ json: data });
    const list = () => ({ providers: [volc(st.keys), relay, { ...volc(st.keys), preset: china.id, id: china.id, qianwenPlan: { signedIn: false }, name: "Alibaba Cloud (China)", host: "dashscope.aliyuncs.com", chat: st.chinaChat || china.chat, responses: "", anthropic: "" }], presets: [preset, china], excluded: [], gateway: { running: true, window: true } });
    if (url.pathname === "/boot.js") return request.fulfill({ contentType: "text/javascript", body: `window.bootPrefs = {lang:"${lang}",theme:"light",web:true};` });
    if (url.pathname === "/wails/runtime.js") return request.fulfill({ contentType: "text/javascript", body: "export const Window = {};" });
    if (url.pathname === "/api/state") return json({ agents: [{ id: "codex", name: "Codex", path: "/test/config.toml", fields: [] }], profiles: [], settings: { lang, theme: "light" } });
    if (url.pathname === "/api/providers") return json(list());
    if (["/api/keys/add", "/api/keys/import"].includes(url.pathname)) {
      st.posts.push({ path: url.pathname, ...request.request().postDataJSON() });
      return json({ ...list(), added: 2 });
    }
    if (url.pathname === "/api/keys/plan") {
      const body = request.request().postDataJSON();
      st.posts.push(body);
      st.keys = st.keys.map((k) => (k.id === body.ref ? { ...k, plan: body.plan || undefined } : k));
      return json(list());
    }
    if (url.pathname === "/api/gateway/trace") {
      if (url.searchParams.get("wait")) return new Promise(() => {});
      return json({ mine: true, now: new Date().toISOString(), seq: 0, totals: { requests: 0 }, routes: [] });
    }
    if (url.pathname === "/api/gateway/history") return json({ cut: false, days: [], routes: [] });
    if (url.pathname === "/api/groups") return json({ groups: [] });
    if (url.pathname === "/api/plugins") return json({ plugins: [] });
    if (url.pathname.startsWith("/api/")) return json({});
    const file = path.join(assets, url.pathname === "/" ? "index.html" : url.pathname);
    const contentType = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" }[path.extname(file)];
    await request.fulfill({ body: await fs.readFile(file).catch(() => ""), contentType });
  };
}

async function open(t, engine, lang, width, keys) {
  const browser = await (engine === "webkit" ? webkit.launch() : chromium.launch({ channel: "chromium" }));
  t.after(() => browser.close());
  const page = await (await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce" })).newPage();
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(60000);
  const errors = [];
  // a goto in WebKit can cut off a fetch the page still has out (Settings'
  // backup and data folder reads), which it reports as an error
  recordNavigationErrors(page, engine, errors);
  const st = { keys, posts: [] };
  await page.route("**/*", serve(lang, st));
  await page.goto("http://magpie.test/?view=providers");
  const say = (key) => page.evaluate(([lang, key]) => (lang !== "en" && I18N[lang]?.[key]) || key, [lang, key]);
  return { page, errors, say, st };
}

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
const scrolled = (page) => page.evaluate(() => [window.scrollY, ...[...document.querySelectorAll("*")].filter((e) => e.scrollTop > 0).map((e) => `${e.className}:${e.scrollTop}`)].join(" "));
const three = () => [
  { id: "aaaaaaaaaa", name: "coding", masked: "sk-…one", on: true, active: true },
  { id: "bbbbbbbbbb", name: "payg", masked: "sk-…two", on: true, plan: "api" },
  { id: "cccccccccc", name: "agent", masked: "sk-…three", on: true, plan: "agent" },
];

for (const engine of (process.env.BROWSER ? [process.env.BROWSER] : ["chromium", "webkit"])) {
  for (const lang of ["en", "zh", "zh-TW", "ja", "de"]) {
    for (const width of [420, 1000]) {
      test(`${engine} ${lang} ${width}px: each key says its plan, and a pick saves it`, async (t) => {
        const { page, errors, say, st } = await open(t, engine, lang, width, three());
        await page.locator(".row.provider", { hasText: "Volc" }).first().click();
        const row = (id) => page.locator(`.editor .accts.keys .acc[data-account-id="${id}"]`);
        await row("aaaaaaaaaa").waitFor();
        const names = {};
        for (const r of preset.regions) names[r.id] = await say(r.name);
        for (const [id, plan] of [["aaaaaaaaaa", "coding"], ["bbbbbbbbbb", "api"], ["cccccccccc", "agent"]]) {
          // a key on the provider's own plan shows its chip, as Any protocol does
          await row(id).hover();
          const c = row(id).locator("button.proto").filter({ hasText: names[plan] });
          assert.equal(await c.count(), 1, `${id}: no chip saying ${names[plan]}`);
          assert.equal(await c.getAttribute("title"), await say("The plan this key is for: its requests go to that plan's endpoints, and it is asked only for that plan's models."));
          const box = await c.boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= width, `the chip runs off the window: ${JSON.stringify(box)}`);
        }
        // the coding key moved to the Agent Plan
        const c = row("aaaaaaaaaa").locator("button.proto").filter({ hasText: names.coding });
        await c.scrollIntoViewIfNeeded();
        await row("aaaaaaaaaa").hover();
        const sc = await scrolled(page);
        await c.click();
        const menu = page.locator(".proto-menu");
        await menu.waitFor();
        assert.equal((await menu.locator(".pm-head").textContent()).trim(), await say("Plan this key is for"));
        assert.equal(await menu.locator(".pm-item").count(), 3);
        assert.equal(await scrolled(page), sc, "a click scrolled");
        const mb = await menu.boundingBox();
        assert.ok(mb.x >= 0 && mb.x + mb.width <= width, `the menu runs off the window: ${JSON.stringify(mb)}`);
        await menu.locator(".pm-item", { hasText: names.agent }).click();
        await page.waitForFunction(() => !document.querySelector(".proto-menu"));
        await row("aaaaaaaaaa").locator("button.proto").filter({ hasText: names.agent }).waitFor();
        assert.deepEqual(st.posts, [{ id: "volc", ref: "aaaaaaaaaa", plan: "agent" }]);
        // the agent key back to the provider's own plan: saved as none
        await row("cccccccccc").locator("button.proto").filter({ hasText: names.agent }).click();
        await page.locator(".proto-menu .pm-item", { hasText: names.coding }).click();
        await row("cccccccccc").locator("button.proto:not(.set)").filter({ hasText: names.coding }).waitFor({ state: "attached" });
        assert.deepEqual(st.posts[1], { id: "volc", ref: "cccccccccc", plan: "" });
        assert.equal(await sideways(page), false, "the page scrolls sideways");
        assert.deepEqual(errors, []);
      });
    }
  }
  for (const bulk of [false, true]) {
    test(`${engine}: choose Alibaba plan before ${bulk ? "importing" : "adding"} keys`, async (t) => {
      const { page, errors, st, say } = await open(t, engine, "zh", 420, three().slice(0, 1));
      const provider = page.locator('.row.provider[data-id="alibaba-cn"]').first();
      await provider.waitFor();
      assert.match(await provider.textContent(), /百炼 · 千问/);
      await provider.click();
      await page.getByRole("button", { name: await say("Add another key") }).click();
      const box = page.locator(".acc.adding"), key = box.locator("input[type=password]");
      const add = box.locator(".kb button.primary");
      await key.fill("fixture");
      await key.press("Enter");
      assert.equal(await add.isDisabled(), true);
      assert.equal(await page.locator(".segs.regions").count(), 0);
      const urls = box.locator(".china-bases code");
      assert.equal(await box.locator("[data-seg=trial], [data-seg=qwen]").count(), 0);
      await box.locator("[data-seg=payg]").click();
      assert.equal(await urls.first().textContent(), china.chat);
      await box.locator(".workspace-id").fill("bad.example");
      assert.equal(await urls.count(), 0);
      assert.ok(await add.isDisabled());
      await box.locator(".workspace-id").fill("llm-example");
      assert.ok(await add.isEnabled());
      assert.equal(await urls.first().textContent(), "https://llm-example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1");
      await box.locator("[data-seg=hk]").click();
      assert.equal(await urls.first().textContent(), "https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1");
      for (const [code, region, shared] of [["sg", "ap-southeast-1", "dashscope-intl"], ["us", "us-east-1", "dashscope-us"], ["de", "eu-central-1"], ["jp", "ap-northeast-1"]]) {
        await box.locator("[data-seg=" + code + "]").click();
        const ws = box.locator(".workspace-id");
        assert.equal(await ws.inputValue(), "");
        assert.equal(await add.isDisabled(), !shared);
        if (shared) assert.equal(await urls.first().textContent(), "https://" + shared + ".aliyuncs.com/compatible-mode/v1");
        else assert.equal(await urls.count(), 0);
        await ws.fill("llm-test");
        assert.ok(await add.isEnabled());
        assert.equal(await urls.first().textContent(), "https://llm-test." + region + ".maas.aliyuncs.com/compatible-mode/v1");
      }
      await box.locator("[data-seg=qwen-maas]").click();
      assert.equal(await box.locator(".workspace-id").count(), 0);
      assert.deepEqual(await urls.allTextContents(), ["https://maas.qianwenaiapi.com/compatible-mode/v1", "https://maas.qianwenaiapi.com/apps/anthropic"]);
      assert.ok(await add.isEnabled());
      assert.equal(await box.locator("[data-seg=coding]").count(), 0);
      assert.equal(await box.locator("[data-seg=regional]").textContent(), "百炼");
      assert.equal(await box.locator("[data-seg=qwen-maas]").textContent(), "千问");
      await box.locator("[data-seg=token-plan]").click();
      assert.equal(await urls.first().textContent(), "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1");
      assert.deepEqual(await box.locator(".china-bases .pl").allTextContents(), ["OpenAI", "Responses", "Anthropic", "System One"]);
      assert.equal(await box.locator("[data-seg=bailian]").textContent(), "百炼");
      assert.equal(await box.locator("[data-seg=qwen-token-plan]").textContent(), "千问");
      await box.locator("[data-seg=qwen-token-plan]").click();
      const q = china.regions.at(-1);
      assert.deepEqual(await urls.allTextContents(), [q.chat, q.responses, q.anthropic, q.decide]);
      if (!bulk) await box.locator("[data-seg=bailian]").click();
      assert.equal(await box.locator(".workspace-id").count(), 0);
      assert.equal(await key.inputValue(), "fixture");
      if (bulk) {
        await box.getByRole("button", { name: await say("Paste several") }).click();
        await box.locator("textarea").fill("one,two");
      }
      await box.locator("[data-seg=token-plan].on").waitFor();
      assert.equal(await sideways(page), false);
      assert.deepEqual(st.posts, []);
      await add.click();
      await box.waitFor({ state: "detached" });
      assert.equal(st.posts.length, 1);
      assert.equal(st.posts[0].path, bulk ? "/api/keys/import" : "/api/keys/add");
      assert.equal(st.posts[0].key, bulk ? "one,two" : "fixture");
      assert.equal(st.posts[0].plan, bulk ? "qwen-token-plan" : "token-plan");
      assert.deepEqual(errors, []);
    });
  }

  for (const lang of ["en", "zh", "zh-TW", "ja", "de", "ko"]) {
    test(`${engine} ${lang}: edit one Alibaba workspace without changing its neighbor`, async (t) => {
      const keys = three().slice(0, 2);
      keys[0].plan = "cn-beijing@llm-one";
      keys[1].plan = "token-plan";
      const { page, errors, st } = await open(t, engine, lang, 420, keys);
      const row = page.locator('.row.provider[data-id="alibaba-cn"]').first();
      assert.doesNotMatch(await row.innerText(), /aliyuncs\.com/);
      await row.click();
      const badge = page.locator(".editor .acc button.proto", { hasText: "llm-one" });
      await page.locator(".editor .stepplan button.link").first().waitFor();
      assert.equal(await page.locator(".editor .china-account").count(), 0);
      await badge.waitFor();
      assert.equal(await badge.textContent(), "llm-one");
      assert.match(await badge.getAttribute("title"), /llm-one/);
      assert.equal(await page.locator(".editor .china-plan").last().textContent(), "Plan");
      const saved = page.locator(".editor .acc[data-account-id] > .china-bases code");
      assert.equal(await saved.count(), 0);
      await badge.click();
      const panel = page.locator(".china-edit"), ws = panel.locator(".workspace-id");
      assert.equal(await ws.inputValue(), "llm-one");
      assert.equal(await panel.locator(".china-bases code").first().textContent(), "https://llm-one.cn-beijing.maas.aliyuncs.com/compatible-mode/v1");
      await panel.locator("[data-seg=hk]").click();
      assert.equal(await ws.inputValue(), "");
      await ws.fill("llm-two");
      assert.equal(await panel.locator(".china-bases code").first().textContent(), "https://llm-two.cn-hongkong.maas.aliyuncs.com/compatible-mode/v1");
      assert.equal(await saved.count(), 0);
      assert.deepEqual(st.posts, []);
      assert.equal(await sideways(page), false);
      await panel.locator(".kb .primary").click();
      await panel.waitFor({ state: "detached" });
      assert.deepEqual(st.posts, [{ id: china.id, ref: keys[0].id, plan: "cn-hongkong@llm-two" }]);
      assert.equal(st.keys[1].plan, "token-plan");
      await page.locator(".editor .acc button.proto", { hasText: "llm-two" }).waitFor();
      assert.deepEqual(errors, []);
    });
  }

  test(`${engine}: legacy Beijing Token Plan is never a workspace`, async (t) => {
    const keys = three().slice(0, 1);
    const { page, errors, st } = await open(t, engine, "zh", 800, keys);
    st.chinaChat = china.regions[2].chat + "/";
    await page.reload();
    await page.locator('.row.provider[data-id="alibaba-cn"]').first().click();
    const plan = page.locator(".china-plan");
    assert.equal(await plan.textContent(), "Plan");
    assert.match(await plan.getAttribute("title"), /Token Plan/);
    await plan.click();
    const panel = page.locator(".china-edit");
    await panel.locator("[data-seg=token-plan].on").waitFor();
    assert.equal(await panel.locator(".workspace-id").count(), 0);
    assert.equal(await panel.locator(".china-bases code").first().textContent(), china.regions[2].chat);
    assert.deepEqual(st.posts, []);
    assert.deepEqual(errors, []);
  });

  test(`${engine}: keep the existing Qwen Token Plan host without a second plan choice`, async (t) => {
    const keys = three().slice(0, 1);
    keys[0].plan = "qwen-token-plan";
    const { page, errors, st } = await open(t, engine, "en", 900, keys);
    await page.locator('.row.provider[data-id="alibaba-cn"]').first().click();
    const plan = page.locator(".china-plan");
    assert.equal(await plan.textContent(), "Plan");
    assert.match(await plan.getAttribute("title"), /Token Plan/);
    await plan.click();
    const panel = page.locator(".china-edit");
    await panel.locator("[data-seg=token-plan].on").waitFor();
    assert.equal(await panel.locator(".china-bases code").first().textContent(), china.regions.at(-1).chat);
    assert.equal(await panel.locator("[data-seg=qwen-token-plan].on").count(), 1);
    await panel.locator("[data-seg=bailian]").click();
    assert.equal(await panel.locator(".china-bases code").first().textContent(), china.regions[2].chat);
    await panel.locator(".kb button:not(.primary)").click();
    assert.equal(st.keys[0].plan, "qwen-token-plan");
    assert.deepEqual(st.posts, []);
    assert.deepEqual(errors, []);
  });

  test(`${engine}: adding an Ark key still uses the provider default`, async (t) => {
    const { page, errors, st } = await open(t, engine, "en", 420, three());
    await page.locator(".row.provider", { hasText: "Volc" }).first().click();
    await page.getByRole("button", { name: "Add another key" }).click();
    const box = page.locator(".acc.adding");
    await box.locator("input[type=password]").fill("fixture");
    assert.equal(await box.locator(".china-fields").count(), 0);
    await box.locator(".kb .primary").click();
    await box.waitFor({ state: "detached" });
    assert.equal(st.posts.length, 1);
    assert.ok(!("plan" in st.posts[0]));
    assert.deepEqual(errors, []);
  });

  test(`${engine}: no chip for one key on the provider's plan, nor a preset of one plan`, async (t) => {
    const { page, errors } = await open(t, engine, "en", 420, [{ id: "aaaaaaaaaa", name: "coding", masked: "sk-…one", on: true, active: true }]);
    await page.locator(".row.provider", { hasText: "Volc" }).first().click();
    await page.locator(`.editor .accts.keys .acc[data-account-id="aaaaaaaaaa"]`).waitFor();
    assert.equal(await page.locator(".editor .accts.keys button.proto", { hasText: "Coding Plan" }).count(), 0);
    await page.goto("http://magpie.test/?view=providers");
    await page.locator(".row.provider", { hasText: "Relay" }).first().click();
    await page.locator(`.editor .accts.keys .acc[data-account-id="rrrrrrrrr1"]`).waitFor();
    assert.equal(await page.locator(".editor .accts.keys button.proto", { hasText: "Pay as you go" }).count(), 0);
    assert.deepEqual(errors, []);
  });
}
