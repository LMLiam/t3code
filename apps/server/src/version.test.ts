// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = D.LABEL, head = L.startsWith("head");
const pb = () => CP.spawnSync("pbpaste", { encoding: "utf8" }).stdout, setPb = (t) => CP.spawnSync("pbcopy", { input: t });
const run = (c, a, t = 15_000) => { const r = CP.spawnSync(c, a, { encoding: "utf8", timeout: t }); return `${r.stdout ?? ""}${r.stderr ?? ""}`.trim(); };
const browsers = () => run("sh", ["-c", "ps -axo comm | grep -E 'MacOS/(Safari|Google Chrome|firefox|Microsoft Edge)$' | sort -u"]).split("\n").map((x) => x.split("/").at(-1)).filter(Boolean);
const tabs = () => run("osascript", ["-e", 'tell application "Safari" to get URL of every tab of every window']).slice(0, 400);
const visit = async (label, version, linked) => {
  const env = { ...process.env, APP_VERSION: version }; delete env.VITEST; delete env.NODE_ENV; const t = Date.now(); D.sh("vp", ["run", "build:desktop:bundle"], { shell: true, env }); out(`${L} <${label}> built ${version} in ${Math.round((Date.now() - t) / 1000)} s`);
  const a = await D.launch(D.tmp(label), null), { app, page } = a;
  try {
    await a.onboarded(); await K.size(a, 1200, 800);
    // records each address and still hands it to macOS
    await app.evaluate(({ shell }) => { const real = shell.openExternal.bind(shell); globalThis.__opened = []; shell.openExternal = (u, o) => { globalThis.__opened.push(u); return real(u, o); }; });
    const opened = () => app.evaluate(() => globalThis.__opened.splice(0));
    await a.go("#/settings/about"); const row = page.locator("code", { hasText: version }).first(); await row.waitFor({ timeout: 30_000 }); await sleep(1200);
    out(`${L} <${label}> row ${await row.evaluate((e) => e.outerHTML.replace(/class="[^"]*"/g, "").replace(/<svg.*?<\/svg>/g, "<svg/>").slice(0, 700))}`); await D.shot(page, `${label}-about`);
    const act = async (how, f) => { setPb("before"); await f(); await sleep(6000); out(`${L} <${label}> ${how}: handed to macOS ${JSON.stringify(await opened())} browsers running ${JSON.stringify(browsers())} app windows ${app.windows().length} pasteboard ${JSON.stringify(pb())}`); };
    const target = linked ? row.locator("a") : row.locator("button").first(); out(`${L} <${label}> name ${await target.getAttribute("aria-label")}`);
    if (linked) { await target.hover(); await sleep(900); await D.shot(page, `${label}-hover`); }
    await act("click", () => target.click()); if (linked) out(`${L} <${label}> Safari tabs: ${tabs()}`);
    if (linked) await act("middle click", () => target.click({ button: "middle" })); await act("Enter", async () => { await target.focus(); await page.keyboard.press("Enter"); });
    if (linked) { const copy = row.locator("button").first(); setPb("before"); await copy.click(); await sleep(400); out(`${L} <${label}> copy button: ${await copy.getAttribute("aria-label")} pasteboard ${JSON.stringify(pb())}`); await D.shot(page, `${label}-copied`); await sleep(3000); out(`${L} <${label}> copy button later: ${await copy.getAttribute("aria-label")} opened ${JSON.stringify(await opened())}`); }
  } catch (e) { out(`${L} <${label}> ERROR ${String(e.stack ?? e).slice(0, 900)}`); await D.shot(page, `${label}-error`).catch(() => {}); } finally { await a.close(); }
};
it("the version in Settings on macOS", async () => {
  D.os(); D.sh("vp", ["run", "--filter", "@t3tools/desktop", "ensure:electron"], { shell: true });
  await visit("nightly", "0.1.18-nightly.20261222.6640", head); if (head) { await visit("preview", "0.1.18-preview.20261222.6624", false); await visit("unversioned", "0.0.0", false); }
}, 1_500_000);
