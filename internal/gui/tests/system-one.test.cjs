// Run with Node's test runner and Playwright on the module path; see README.md.
// Bailian's decision model (#647): its editor picks a workspace's region or
// the Token Plan, asks for the workspace ID and fills the System One
// address in with it; Saving without one says so and sends nothing. A custom
// provider can be a System One API: Detect APIs posts its address as
// decide, and the Add sends it. English and Chinese; the API is faked.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { test } = require("node:test");
const { chromium, webkit } = require("playwright");

const assets = path.resolve(__dirname, "../assets");
const ws = (r) => `https://{WorkspaceId}.${r}.maas.aliyuncs.com/compatible-mode/v1`;
const plan = "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1";
const presets = [
  { id: "alibaba-cn", name: "Bailian · Qwen", note: "Alibaba Cloud · DashScope", icon: "bailian-color", kind: "vendor", chat: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    accessKey: true, accessKeyVendor: "alibaba", accessKeyRegions: ["token-plan"], keyPlans: true, regionLabel: "Plan", regions: [
      { id: "dashscope", name: "Pay as you go · Beijing", chat: "https://dashscope.aliyuncs.com/compatible-mode/v1", responses: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
      { id: "cn-beijing", name: "Workspace · Beijing", chat: ws("cn-beijing"), responses: ws("cn-beijing"), anthropic: ws("cn-beijing").replace("compatible-mode/v1", "apps/anthropic"), decide: ws("cn-beijing") },
      { id: "token-plan", name: "Token Plan · Beijing", chat: plan, responses: plan, decide: plan },
      { id: "qwen-token-plan", name: "Qwen Token Plan", chat: "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1" },
    ] },
  { id: "typesafe", name: "TypeSafe Jev", icon: "typesafe", kind: "vendor", decide: "https://api.typesafe.ai/v1", note: "routes groups · picks model and effort", added: false },
  { id: "bailian-decision", name: "Bailian Decision Model", icon: "qwen-color", kind: "vendor", decide: ws("cn-beijing"), note: "routes groups · picks model and effort", added: true,
    regionLabel: "Plan", regions: [
      { id: "cn-beijing", name: "Workspace · Beijing", decide: ws("cn-beijing") },
      { id: "ap-southeast-1", name: "Workspace · Singapore", decide: ws("ap-southeast-1") },
      { id: "token-plan", name: "Token Plan · Beijing", decide: "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1" },
    ] },
];

const providers = [
  { id: "legacy", name: "Old workspace", icon: "qwen-color", preset: "bailian-decision", decide: ws("cn-beijing").replace("{WorkspaceId}", "ws-old"), models: [], agents: [], key: { set: true, masked: "sk-…ab12" } },
  { id: "openrouter", name: "OpenRouter", icon: "openai", preset: "openrouter", models: [], agents: [], key: { set: true, masked: "sk-…ab12" } }];

function server(lang, posted) {
  return async (route) => {
    const url = new URL(route.request().url());
    const json = (data) => route.fulfill({ json: data });
    const all = { providers, presets, excluded: [], gateway: { running: true, window: true } };
    if (url.pathname === "/boot.js") return route.fulfill({ contentType: "text/javascript", body: `window.bootPrefs = {lang:"${lang}",theme:"light",web:false};` });
    if (url.pathname === "/wails/runtime.js") return route.fulfill({ contentType: "text/javascript", body: "export const Window = {};" });
    if (url.pathname === "/api/state") return json({ agents: [], profiles: [], settings: { lang, theme: "light" } });
    if (url.pathname === "/api/providers") return json(all);
    if (url.pathname.startsWith("/api/provider/")) {
      const body = route.request().postDataJSON();
      const action = url.pathname.slice("/api/provider/".length);
      posted.push({ action, body });
      if (action === "detect") return json({ results: [{ protocol: "decide", ok: true, status: 200, ms: 40, model: body.model, base: body.decide.replace(/\/systemone$/, "") }] });
      return json(all);
    }
    if (url.pathname === "/api/groups") return json({ groups: [], pools: [] });
    if (url.pathname.startsWith("/api/")) return json({});
    const file = path.join(assets, url.pathname === "/" ? "index.html" : url.pathname);
    const contentType = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" }[path.extname(file)];
    try { await route.fulfill({ body: await fs.readFile(file), contentType }); } catch { await route.fulfill({ status: 404, body: "" }); }
  };
}

const L = {
  en: { ws: "Workspace ID", ep: "System One endpoint", sg: "Workspace · Singapore", tp: "Token Plan · Beijing", add: "Add", needed: "Give the workspace ID your API key belongs to, or pick the Token Plan", custom: "Custom provider", detect: "Detect APIs", use: "Use these" },
  zh: { ws: "业务空间 ID", ep: "System One 端点", sg: "业务空间 · 新加坡", tp: "Token Plan · 北京", add: "添加", needed: "请填写 API Key 所属的业务空间 ID，或选择 Token Plan", custom: "自定义供应商", detect: "检测协议", use: null },
};

for (const engine of (process.env.BROWSER ? [process.env.BROWSER] : ["chromium", "webkit"])) {
  test(engine + ": Bailian's decision model and a custom System One", async (t) => {
    assert(["chromium", "webkit"].includes(engine), "BROWSER must be chromium or webkit");
    const browser = await (engine === "webkit" ? webkit.launch() : chromium.launch({ channel: "chromium" }));
    t.after(() => browser.close());
    for (const lang of ["en", "zh"]) {
      await t.test(lang, async () => {
        const w = L[lang];
        const posted = [];
        const saves = () => posted.filter((x) => x.action === "save").map((x) => x.body);
        const page = await (await browser.newContext({ viewport: { width: 900, height: 760 } })).newPage();
        page.setDefaultTimeout(5000);
        page.setDefaultNavigationTimeout(60000);
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.route("**/*", server(lang, posted));
        await page.goto("http://magpie.test/?view=providers");
        const sheet = page.locator("#addSheet");
        const brand = lang === "zh" ? "百炼 · 千问" : "Bailian · Qwen";
        let ed = page.locator(".editor:not(.new)");
        const open = async (name) => {
          await page.locator("#addProvider").click();
          await sheet.locator(".tile .n", { hasText: new RegExp("^" + name + "$") }).click();
          await ed.locator(".ehead b", { hasText: name }).waitFor();
        };

        // The old preset is still needed for editing, but must not have a tile.
        await page.locator("#addProvider").click();
        await sheet.locator(".tile .n", { hasText: brand }).waitFor();
        for (const term of ["Alibaba", "DashScope", "Bailian", "Qwen", "百炼", "千问", ""]) {
          await sheet.locator("input.find").fill(term);
          assert.equal(await sheet.locator(".tile .n", { hasText: brand }).count(), 1, term);
        }
        assert.equal(await sheet.locator(".tile .n", { hasText: "Bailian Decision" }).count(), 0);
        const editLegacy = async () => {
          await page.goto("http://magpie.test/?view=providers");
          await page.locator(".row.provider", { hasText: "Old workspace" }).click();
          await ed.locator("input.workspace-id").waitFor();
        };
        await editLegacy();
        let wsIn = ed.locator("input.workspace-id");
        assert.equal(await wsIn.inputValue(), "ws-old");
        assert.equal(await ed.locator("label", { hasText: new RegExp("^" + w.ws + "$") }).count(), 1);
        const epLabel = ed.locator("label", { hasText: new RegExp("^" + w.ep + "$") });
        assert.equal(await epLabel.count(), 1);
        const ep = ed.locator(".decide-url");
        await wsIn.fill("");
        assert.equal(await ep.inputValue(), ws("cn-beijing"));
        await ed.locator(":scope > .bar button.primary").click();
        assert.equal(await ed.locator(".editor-error").textContent(), w.needed);
        assert.equal(saves().length, 0);
        await wsIn.fill("ws-abc");
        assert.equal(await ep.inputValue(), "https://ws-abc.cn-beijing.maas.aliyuncs.com/compatible-mode/v1");
        await ed.locator(".segs.regions .opt", { hasText: w.sg }).click();
        assert.equal(await ep.inputValue(), "https://ws-abc.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1");
        await ed.locator(":scope > .bar button.primary").click();
        await ed.waitFor({ state: "detached" });
        assert.equal(saves().length, 1);
        assert.equal(saves()[0].preset, "bailian-decision");
        assert.equal(saves()[0].id, "legacy");
        assert.equal(saves()[0].decide, "https://ws-abc.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1");

        // the Token Plan has no workspace
        await editLegacy();
        await ed.locator(".segs.regions .opt", { hasText: w.tp }).click();
        assert.equal(await ed.locator("input.workspace-id").isVisible(), false);
        assert.equal(await ep.inputValue(), "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1");
        await ed.locator(":scope > .bar button.primary").click();
        await ed.waitFor({ state: "detached" });
        assert.equal(saves()[1].decide, "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1");

        ed = page.locator(".editor.new");
        wsIn = ed.locator("input.workspace-id");
        // Jev's preset keeps its own field and no workspace
        await open("TypeSafe Jev");
        assert.equal(await ed.locator("input.workspace-id").isVisible(), false);
        assert.equal(await ed.locator("label", { hasText: lang === "zh" ? /^Jev 端点$/ : /^Jev endpoint$/ }).count(), 1);

        // a custom System One: probed at its address, saved as decide
        await page.goto("http://magpie.test/?view=providers");
        await page.locator("#addProvider").click();
        await sheet.locator(".row-head .custom").click();
        await ed.waitFor();
        await ed.locator("input").first().fill("My Decider");
        await ed.locator(".segs .opt", { hasText: "System One" }).click();
        await ed.locator("input[type=url]").first().fill("https://decide.example.com/v1/systemone");
        await ed.locator("input[type=password]").first().fill("sk-1");
        await ed.locator("input.detect-model").fill("my-decider");
        await ed.locator(".detect button", { hasText: new RegExp("^" + w.detect + "$") }).click();
        await ed.locator(".detect-out .ep[data-api=decide] .res.ok").waitFor();
        const d = posted.find((x) => x.action === "detect").body;
        assert.equal(d.decide, "https://decide.example.com/v1/systemone");
        assert.equal(d.model, "my-decider");
        await ed.locator(".detect-acts button").first().click();
        assert.equal(await ed.locator("input[type=url]").first().inputValue(), "https://decide.example.com/v1");
        await ed.locator(".bar button.primary", { hasText: w.add }).click();
        await page.waitForFunction(() => !document.querySelector(".editor.new"));
        const c = saves()[2];
        assert.equal(c.name, "My Decider");
        assert.equal(c.decide, "https://decide.example.com/v1");
        assert.equal(c.chat, "");
        // The same workspace fills all four APIs. A plan on a different
        // host must not inherit the workspace, Responses or its AccessKey.
        await open(brand);
        const regions = ed.locator(".china-fields");
        const add = ed.locator(".bar button.primary");
        assert.equal(await add.isDisabled(), true);
        await regions.locator("[data-seg=payg]").click();
        assert.equal(await add.isEnabled(), true);
        await ed.locator("input[type=password]").first().fill("sk-test");
        await wsIn.fill("bad.example/");
        assert.equal(await add.isDisabled(), true);
        assert.equal(saves().length, 3);
        await wsIn.fill("llm-example");
        assert.equal(await regions.locator(".china-bases code").first().textContent(), ws("cn-beijing").replace("{WorkspaceId}", "llm-example"));
        await add.click();
        await page.waitForFunction(() => !document.querySelector(".editor.new"));
        const api = saves()[3];
        assert.equal(api.chat, ws("cn-beijing").replace("{WorkspaceId}", "llm-example"));
        assert.equal(api.responses, api.chat);
        assert.equal(api.decide, api.chat);
        assert.equal(api.anthropic, "https://llm-example.cn-beijing.maas.aliyuncs.com/apps/anthropic");
        await open(brand);
        await regions.locator("[data-seg=token-plan]").click();
        assert.equal(await page.evaluate(() => draft.decide), plan);
        assert.equal(await wsIn.isVisible(), false);
        await ed.locator(".volc-ak").evaluate((el) => { el.value = "test-id"; el.dispatchEvent(new Event("input")); });
        await regions.locator("[data-seg=qwen-token-plan]").click();
        assert.equal(await page.evaluate(() => draft.chat), "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1");
        assert.equal(await ed.locator(".volc-ak").isVisible(), false);
        await regions.locator("[data-seg=payg]").click();
        await ed.locator("input[type=password]").first().fill("sk-test");
        await add.click();
        await page.waitForFunction(() => !document.querySelector(".editor.new"));
        const other = saves()[4];
        assert.equal(other.chat, "https://dashscope.aliyuncs.com/compatible-mode/v1");
        assert.equal(other.responses, other.chat);
        assert.equal(other.decide, "");
        assert.equal(other.accessKeyID, undefined);
        assert.deepEqual(errors, []);
        await page.context().close();
      });
    }
  });
}
