// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts"; import * as M from "./e2eMore.ts";
const L = K.LABEL;
it("Stop while the agent starts, then Resume", async () => {
  D.os(); const [exe] = await Promise.all([K.claudeExe(), Promise.resolve().then(() => D.build(L))]);
  const root = K.tmp("stop"), shop = K.repo(P.join(root, "shop")), slow = P.join(root, "slow"), calls = P.join(root, "calls"), px = P.join(root, "claude-px.mjs"); FS.writeFileSync(calls, "");
  FS.writeFileSync(P.join(shop, ".git", "hooks", "post-checkout"), '#!/bin/sh\n[ "$3" = 1 ] && [ -f .git ] && sleep 9\nexit 0\n', { mode: 0o755 });
  // Real claude.exe; while the "slow" file exists, a session in a worktree starts 14 s late.
  FS.writeFileSync(px, `#!${process.execPath}\nimport {spawn} from "node:child_process";import fs from "node:fs";const a=process.argv.slice(2),wt=process.cwd().toLowerCase()!==${JSON.stringify(shop.toLowerCase())}&&fs.existsSync(".git")&&a.includes("stream-json"),late=wt&&fs.existsSync(${JSON.stringify(slow)});fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify({t:Date.now(),wt,late,cwd:process.cwd()})+"\\n");setTimeout(()=>{const c=spawn(${JSON.stringify(exe)},a,{stdio:"inherit"});c.on("exit",x=>process.exit(x??1))},late?14000:0);\n`, { mode: 0o755 });
  const spawns = () => FS.readFileSync(calls, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const api = await K.api(); const a = await D.launch(root, { providerInstances: K.claudeSettings(px) }, api.env(root)); const { page } = a;
  const threads = () => M.db(a.home)("select distinct thread_id id from orchestration_v2_projection_runs").map((r) => r.id);
  const state = (id) => W.recs(a.home, "runs", id).sort((x, y) => x.ordinal - y.ordinal).map((r) => `${r.ordinal}:${r.status}${r.steerWhenReadyRunId ? "(steer waiting)" : ""}`).join(" ");
  const intents = (id) => W.recs(a.home, "turn_items", id).filter((i) => i.type === "user_message").map((i) => `${i.text.slice(0, 30)} [${i.status}/${i.inputIntent}]`);
  try {
    K.must(a.home, ["project", "add", shop]); await a.onboarded(); await a.go("#/"); await K.size(a); await sleep(1500);
    for (const name of ["stop1", "stop2"]) await K.part(page, name, async () => {
      FS.writeFileSync(slow, "1"); const n0 = api.reqs.length, s0 = spawns().length, before = new Set(threads());
      await page.getByRole("button", { name: /^New thread/ }).first().click(); await sleep(1500);
      const m = page.locator('button[role="combobox"]').filter({ hasText: "Current checkout" }).filter({ visible: true }).first(); if (await m.count()) { await m.click(); await sleep(500); await page.getByRole("option", { name: /New worktree/ }).first().click(); await sleep(500); await page.keyboard.press("Escape"); }
      await K.say(page, "Fix the login form"); await sleep(2500); await K.say(page, "also check the signup form"); await sleep(600);
      const id = await K.until(() => threads().find((t) => !before.has(t)), 10_000, "thread"); out(`${L} ${name} during setup: ${state(id)}`);
      await K.until(() => spawns().slice(s0).some((s) => s.late), 60_000, "slow agent start"); await sleep(2500);
      out(`${L} ${name} agent starting: ${state(id)}; requests ${api.reqs.length - n0}`); await K.shot(page, `${name}-starting`);
      await page.getByRole("button", { name: "Stop generation" }).filter({ visible: true }).last().click(); await sleep(5000);
      out(`${L} ${name} after Stop: ${state(id)}; ${JSON.stringify(intents(id))}; screen ${await K.tail(page, 330)}`); await K.shot(page, `${name}-stopped`);
      FS.rmSync(slow); await sleep(9000); out(`${L} ${name} before Resume: ${state(id)}; requests ${api.reqs.length - n0}; buttons ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.offsetParent).map((b) => b.getAttribute("aria-label") || b.innerText.trim()).filter((t) => /resume|continue|send|steer|queue/i.test(t))))}`);
      await page.getByRole("button", { name: /^Resume/ }).filter({ visible: true }).last().click(); await sleep(16_000);
      for (const [i, r] of api.reqs.slice(n0).entries()) out(`${L} ${name} request ${i + 1}: ${JSON.stringify(r.said.slice(0, 260))}`);
      out(`${L} ${name} times the steer reached the model as a new message: ${api.reqs.slice(n0).filter((r) => r.said.includes("signup form")).length}`);
      out(`${L} ${name} end: ${state(id)}; ${JSON.stringify(intents(id))}; screen ${await K.tail(page, 400)}`); await K.shot(page, `${name}-resumed`);
    });
  } finally { await a.close(); api.close(); }
}, 900_000);
