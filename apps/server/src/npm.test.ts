// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test"; import * as Effect from "effect/Effect"; import { isExecutableOnPath } from "@t3tools/source-control-core/server/discovery";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
const L = D.LABEL, ps = (c) => CP.spawnSync("powershell", ["-NoProfile", "-Command", c], { encoding: "utf8" });
const get = (s) => ps(`[Environment]::GetEnvironmentVariable('Path','${s}')`).stdout.trim(), set = (s, v) => ps(`[Environment]::SetEnvironmentVariable('Path','${v}','${s}')`);
it("winget lookup and Start free without npm", async () => {
  D.os(); const root = D.tmp("npm"), NPM = ["npm.cmd", "npm.exe", "npm"], split = (s) => s.split(";").filter(Boolean), has = (d) => NPM.some((n) => FS.existsSync(P.join(d, n))), strip = (s) => split(s).filter((d) => !has(d)).join(";");
  for (const n of ["winget", "git", "npm"]) out(`${L} LOOKUP ${n}: Windows finds it ${CP.spawnSync("where", [n]).status === 0}, the server's own lookup finds it ${await Effect.runPromise(isExecutableOnPath(n))}`);
  const w = CP.spawnSync("winget", ["show", "--id", "Git.Git", "-e", "--source", "winget", "--accept-source-agreements"], { encoding: "utf8", timeout: 60_000 }); out(`${L} winget itself knows Git.Git: exit ${w.status} ${(w.stdout ?? "").match(/Found[^\r\n]*/)?.[0] ?? (w.stdout ?? "").replace(/\s+/g, " ").slice(-200)}`);
  D.build(L); const env = process.env.PATH ?? process.env.Path, m = get("Machine"), u = get("User"), dirs = split(env).filter(has); set("Machine", strip(m)); set("User", strip(u));
  const a = await D.launch(root, null, { PATH: strip(env) }), { page } = a, btn = (name) => page.getByRole("button", { name }).filter({ visible: true });
  const say = async (n) => { out(`${L} ${n}: ${(await D.text(page)).slice(0, 760)}`); await D.shot(page, n); };
  try { await D.part(page, "npm", async () => {
    await a.go("#/welcome"); await sleep(4000); const s = btn("Skip for now"); if (await s.count()) await s.first().click(); await sleep(9000); await say("npm-missing"); out(`${L} Start free enabled ${await btn("Start free").first().isEnabled()}`);
    const t = Date.now(); await btn("Start free").first().click(); const end = await D.until(async () => (await btn("Try again").count()) || !/welcome/.test(await page.evaluate(() => location.hash)), 60_000); await sleep(1500); out(`${L} Start free without npm ended ${!!end} after ${Date.now() - t} ms`); await say("npm-missing-clicked");
    set("Machine", [strip(m), ...dirs].join(";")); await page.evaluate(() => window.dispatchEvent(new Event("focus"))); await sleep(6000); await say("npm-back"); const again = btn(/^(Try again|Start free)$/); if (await again.count()) { await again.first().click(); const ok = await D.until(async () => !/welcome/.test(await page.evaluate(() => location.hash)), 90_000); await sleep(2500); out(`${L} after npm is there the first thread opens ${!!ok}`); await say("npm-thread"); }
  }); } finally { await a.close(); set("Machine", m); set("User", u); }
}, 600_000);
