// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts";
const L = K.LABEL;
it("pull request comment order in the Windows desktop app", async () => {
  D.os(); W.dropGitEnv(); const root = K.tmp("order"), proj = P.join(root, "acme");
  // The repo's own fake GitHub gives only #1 activity; the check needs it on #2 as well.
  const f = P.join(D.repo, "scripts/metrics/core/forge.ts"); let s = FS.readFileSync(f, "utf8"); const n = s.split("byNumber?.number !== 1").length - 1; s = s.replaceAll("byNumber?.number !== 1", "(byNumber?.number ?? 9) > 2").replace("pr.number === 1 ? detail : undefined", "pr.number <= 2 ? detail : undefined").replace("user: { login: OWNER } }", "user: actor }"); FS.writeFileSync(f, s); out(`${L} fake host reads patched ${n}`);
  const git = CP.spawnSync("where", ["git"], { encoding: "utf8" }).stdout.split(/\r?\n/)[0], ssl = P.join(P.dirname(P.dirname(git)), "usr", "bin"); const fake = CP.spawn(process.execPath, ["scripts/dev-fake-github.ts", proj], { cwd: D.repo, env: D.cleanEnv({ PATH: `${process.env.PATH ?? process.env.Path};${ssl};C:\\Program Files\\Git\\usr\\bin` }) }); let log = ""; fake.stdout.on("data", (d) => (log += d)); fake.stderr.on("data", (d) => (log += d));
  D.build(L); await K.until(() => FS.existsSync(`${proj}.env`), 90_000).then((x) => { if (!x) throw new Error(`fake host: ${log.slice(-2500)}`); }); await sleep(500);
  const env = Object.fromEntries([...FS.readFileSync(`${proj}.env`, "utf8").matchAll(/^export (\w+)='(.*)'$/gm)].map((m) => [m[1], m[2]]));
  let a = await D.launch(root, {}, env); let page = a.page;
  const open = async (n) => { await a.go("#/pull-requests"); await page.getByText(`Bench change ${n}`, { exact: true }).filter({ visible: true }).first().click(); await sleep(3500); };
  const tab = async (name) => { await page.getByRole("tab", { name: new RegExp(`^${name}`) }).filter({ visible: true }).first().click(); await sleep(1500); };
  const btn = () => page.getByRole("button", { name: /^Show (oldest|newest) comments first$|^(Newest|Oldest) first$|first$/ }).filter({ visible: true });
  const read = async (what) => { const label = (await btn().last().innerText()).trim(); const seen = await page.evaluate(() => { const t = document.body.innerText; return [...t.matchAll(/Comment (\d+): the helper|Bench commit (\d+):/g)].slice(0, 5).map((m) => (m[1] ? `comment ${m[1]}` : `commit ${m[2]}`)); }); out(`${L} ${what}: "${label}", first shown ${seen.join(", ")}`); return label; };
  try {
    K.must(a.home, ["project", "add", proj]); await a.onboarded(); await K.size(a, 1500, 950); await a.go("#/pull-requests"); await page.getByText("Bench change 1", { exact: true }).first().waitFor({ timeout: 60_000 }); await K.shot(page, "list");
    await K.part(page, "choose", async () => { await open(1); out(`${L} tabs ${JSON.stringify(await page.getByRole("tab").allInnerTexts())}`); await tab("Summary"); await read("#1 Summary at first"); await tab("Timeline"); await read("#1 Timeline at first"); await tab("Summary"); await btn().last().click(); await sleep(800); await read("#1 Summary after the click"); await tab("Timeline"); await read("#1 Timeline"); await K.shot(page, "pr1-timeline"); });
    await K.part(page, "second", async () => { await open(2); await tab("Summary"); await read("#2 Summary"); await tab("Timeline"); await read("#2 Timeline"); await K.shot(page, "pr2-timeline"); });
    await a.close(); await sleep(2500); a = await D.launch(root, null, env); page = a.page; await K.size(a, 1500, 950); await sleep(2000);
    await K.part(page, "restart", async () => { await a.go("#/pull-requests"); await page.getByText("Bench change 2", { exact: true }).first().waitFor({ timeout: 60_000 }); await open(2); await tab("Timeline"); await read("after restart, #2 Timeline"); await K.shot(page, "restart-timeline"); await tab("Summary"); await read("after restart, #2 Summary"); });
    await K.part(page, "back", async () => { await tab("Timeline"); if (/Oldest/.test(await btn().last().innerText())) await btn().last().click(); await sleep(800); await read("#2 Timeline, set to newest"); await open(1); await tab("Summary"); await read("#1 Summary after that"); await tab("Timeline"); await read("#1 Timeline after that"); });
  } finally { await a.close(); CP.spawnSync("taskkill", ["/pid", String(fake.pid), "/T", "/F"]); }
}, 1_200_000);
