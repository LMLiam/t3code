// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
const L = D.LABEL;
it("Pi sign-in and the Kiro installer in the Windows desktop app", async () => {
  D.os(); const root = D.tmp("sign"), pre = P.join(root, "npm"), prof = P.join(root, "pi profile"); FS.mkdirSync(prof); FS.mkdirSync(pre);
  D.sh("npm", ["install", "-g", "--ignore-scripts", "--no-audit", "--no-fund", "--prefix", `"${pre}"`, "@earendil-works/pi-coding-agent@1.11.0"], { shell: true, env: D.cleanEnv() });
  out(`${L} pi ${CP.spawnSync("pi.cmd", ["--version"], { shell: true, encoding: "utf8", env: D.cleanEnv(D.pathWith(pre)) }).stdout.trim()} at ${FS.readdirSync(pre).join(" ")}`);
  const authFile = P.join(prof, "auth.json"), on = (driver, displayName, environment = []) => ({ driver, displayName, enabled: true, environment, config: {} });
  const settings = { providerInstances: { pi: on("pi", "Pi", [{ name: "PI_CODING_AGENT_DIR", value: prof, sensitive: false }]), kiro: on("kiro", "Kiro"), fx: on("fx", "fx"), muse: on("muse", "Muse Code") } };
  D.build(L); const a = await D.launch(root, settings, D.pathWith(pre)), { page } = a;
  await a.app.evaluate(({ shell }) => { globalThis.opened = []; shell.openExternal = async (u) => { globalThis.opened.push(u); }; });
  const opened = async () => (await a.app.evaluate(() => globalThis.opened.splice(0))).map((u) => { const x = new URL(u); return `${x.host}${x.pathname} [${[...x.searchParams.keys()].join(",")}]`; });
  const btn = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
  const panel = async (id) => { await a.go(`#/settings/providers?instanceId=${id}`); await sleep(5000); };
  const say = async (n, near) => { const t = await D.text(page), i = Math.max(0, t.search(near)); out(`${L} ${n}: ${t.slice(i, i + 600)}`); await D.shot(page, n); };
  const pick = async (m) => { await page.getByLabel("Sign-in method").click(); await sleep(600); await page.getByRole("option", { name: m, exact: true }).click(); await sleep(600); };
  const start = async () => { const b = page.getByRole("button", { name: /^(Sign in|Retry sign-in|Change account)$/ }).filter({ visible: true }); await b.first().click(); };
  try {
    await a.onboarded(); await sleep(6000);
    await D.part(page, "pi", async () => {
      await panel("pi"); await say("pi-settings", /Account/); if (!(await page.getByLabel("Sign-in method").count())) { out(`${L} PI has no sign-in here`); return; }
      for (const m of ["ChatGPT plan (Codex)", "GitHub Copilot"]) {
        await pick(m); const t = Date.now(); await start(); const got = await D.until(async () => (await btn("Open browser").count()) || (await page.getByText(/sign-in failed|did not finish|in the terminal below/i).count()), 90_000); await sleep(1500);
        out(`${L} PI ${m}: sign-in page offered ${!!(await btn("Open browser").count())} after ${Date.now() - t} ms (${!!got})`); await say(`pi-${m.split(" ")[0]}`, /Account/);
        if (await btn("Open browser").count()) { await btn("Open browser").click(); await sleep(1500); out(`${L} PI ${m} opens ${JSON.stringify(await opened())}`); }
        const c = page.getByRole("button", { name: "Cancel sign-in" }); if (await c.count()) { await c.click(); await sleep(3500); } const left = CP.spawnSync("powershell", ["-NoProfile", "-Command", "(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'auth.+login' -and $_.Name -ne 'powershell.exe' } | Measure-Object).Count"], { encoding: "utf8" }).stdout.trim();
        out(`${L} PI ${m} after Cancel: retry offered ${await btn("Retry sign-in").count()}, login processes left ${left}, saved login ${FS.existsSync(authFile) ? FS.readFileSync(authFile, "utf8").length : "no file"}`);
      }
    });
    await D.part(page, "pi-bad-code", async () => { if (!(await page.getByLabel("Sign-in method").count())) return; await pick("ChatGPT plan (Codex)"); await start(); await btn("Open browser").waitFor({ timeout: 90_000 }); const f = page.getByRole("textbox").filter({ visible: true }).last(); await f.fill("http://localhost:1455/auth/callback?code=bad&state=stale"); await btn("Continue").click(); await sleep(15_000); await say("pi-bad-callback", /Account/); const c = page.getByRole("button", { name: "Cancel sign-in" }); if (await c.count()) await c.click(); await sleep(2500); });
    await D.part(page, "pi-out", async () => {
      FS.writeFileSync(authFile, JSON.stringify({ "openai-codex": { type: "oauth", access: "made-up", refresh: "made-up", expires: Date.now() + 864e5, accountId: "made-up" }, anthropic: { type: "api_key", key: "made-up-key" } }, null, 2));
      const c = CP.spawnSync("pi.cmd", ["auth", "check", "--provider", "openai-codex", "--json", "--no-refresh"], { shell: true, encoding: "utf8", env: D.cleanEnv({ ...D.pathWith(pre), PI_CODING_AGENT_DIR: prof }) }); out(`${L} PI own check of a made-up saved login: ${(c.stdout + c.stderr).trim().slice(0, 250)}`);
      const r = page.getByRole("button", { name: /refresh/i }).filter({ visible: true }); if (await r.count()) await r.first().click(); await sleep(9000); await panel("pi"); await say("pi-signed-in", /Account/); if (!(await btn("Sign out").count())) { out(`${L} PI no Sign out button`); return; }
      page.once("dialog", (d) => d.accept()); await a.app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }); }); await btn("Sign out").click(); await sleep(1500); const ok = page.getByRole("alertdialog").getByRole("button").last(); if (await ok.count()) await ok.click(); await sleep(12_000);
      out(`${L} PI after Sign out, saved entries: ${JSON.stringify(Object.entries(JSON.parse(FS.readFileSync(authFile, "utf8"))).map(([k, v]) => `${k}:${v.type}`))}`); await say("pi-signed-out", /Account/);
    });
    await D.part(page, "others", async () => { for (const id of ["fx", "muse"]) { await panel(id); await say(id, /Runtime|Account/); } });
    await D.part(page, "kiro", async () => {
      await panel("kiro"); await say("kiro-before", /Runtime|Account/); const b = btn("Install Kiro", false); if (!(await b.count())) { out(`${L} KIRO no Install button`); return; } const t = Date.now(), msi = "C:\\Program Files\\Kiro-Cli"; await b.first().click(); await sleep(4000); await D.shot(page, "kiro-installing");
      await D.until(async () => (await btn("Install Kiro", false).count()) === 0 && (await btn("Cancel installation").count()) === 0, 300_000); await sleep(8000); out(`${L} KIRO ${Math.round((Date.now() - t) / 1000)} s, folder ${FS.existsSync(msi) ? FS.readdirSync(msi).slice(0, 8).join(" ") : "missing"}, version ${CP.spawnSync(P.join(msi, "kiro-cli.exe"), ["--version"], { encoding: "utf8" }).stdout?.trim()}`); await say("kiro-after", /Runtime|Account/);
      if (await btn("Sign in").count()) { await btn("Sign in").first().click(); await D.until(async () => (await btn("Open browser").count()) || (await page.getByText(/failed|terminal below/i).count()), 60_000); await sleep(1500); await say("kiro-sign-in", /Runtime|Account/); const c = page.getByRole("button", { name: "Cancel sign-in" }); if (await c.count()) await c.click(); await sleep(2500); out(`${L} KIRO after Cancel: retry offered ${await btn("Retry sign-in").count()}`); }
    });
  } finally { await a.close(); }
}, 1_500_000);
