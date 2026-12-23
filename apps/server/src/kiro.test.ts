// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
const L = D.LABEL;
it("Kiro install from Settings on Windows", async () => {
  for (const k of Object.keys(process.env)) if (/^PSModulePath$/i.test(k)) delete process.env[k]; // left over from the runner's PowerShell 7 step
  D.os(); const root = D.tmp("kiro"); D.build(L); const settings = { providerInstances: { kiro: { driver: "kiro", displayName: "Kiro", enabled: true, config: {} } } };
  let a = await D.launch(root, settings), page = a.page; const btn = (name, exact = true) => page.getByRole("button", { name, exact }).filter({ visible: true });
  const panel = async () => { await a.go("#/settings/providers?instanceId=kiro"); await sleep(6000); }, say = async (n) => { const t = await D.text(page), i = Math.max(0, t.search(/Kiro (Status|v?\d)|Install and manage/)); out(`${L} ${n}: ${t.slice(i, i + 420)}`); await D.shot(page, n); };
  const where = () => { const r = CP.spawnSync("powershell", ["-NoProfile", "-Command", "Get-ChildItem 'C:\\Program Files','C:\\Program Files (x86)',$env:LOCALAPPDATA,$env:USERPROFILE\\.local -Filter kiro-cli*.exe -Recurse -Depth 4 -ErrorAction SilentlyContinue | ForEach-Object FullName; 'MACHINE ' + (([Environment]::GetEnvironmentVariable('Path','Machine') -split ';') -match 'kiro' -join ','); 'USER ' + (([Environment]::GetEnvironmentVariable('Path','User') -split ';') -match 'kiro' -join ',')"], { encoding: "utf8" }); return r.stdout.trim().replace(/\r?\n/g, " | "); };
  try {
    await a.onboarded(); await sleep(5000);
    await D.part(page, "kiro", async () => {
      await panel(); await say("kiro-before"); const t = Date.now(); await btn("Install Kiro").click(); await sleep(3000); await D.shot(page, "kiro-running");
      await D.until(async () => (await btn("Cancel installation").count()) === 0, 240_000); await sleep(6000); out(`${L} KIRO install ended after ${Math.round((Date.now() - t) / 1000)} s; files ${where()}`); await say("kiro-after");
      const exe = where().split(" | ").find((f) => /kiro-cli\.exe$/i.test(f)); if (exe) out(`${L} KIRO ${exe} --version: ${CP.spawnSync(exe, ["--version"], { encoding: "utf8" }).stdout?.trim()}`);
      const s = btn("Sign in"); if ((await s.count()) && (await s.first().isEnabled())) { await s.first().click(); await D.until(async () => (await btn("Open browser").count()) || (await page.getByText(/failed|terminal below/i).count()), 45_000); await sleep(1500); await say("kiro-sign-in"); const c = page.getByRole("button", { name: "Cancel sign-in" }); if (await c.count()) { await c.click(); await sleep(2500); } out(`${L} KIRO sign-in after Cancel: retry offered ${await btn("Retry sign-in").count()}`); } else out(`${L} KIRO Sign in not available`);
    });
    await a.close(); await sleep(1500); a = await D.launch(root, settings); page = a.page; await sleep(6000); await D.part(page, "again", async () => { await panel(); await say("kiro-after-restart"); });
  } finally { await a.close(); }
}, 700_000);
