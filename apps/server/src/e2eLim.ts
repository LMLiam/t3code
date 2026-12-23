// @ts-nocheck -- throwaway e2e proof, runs without the right to make symlinks
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
const L = D.LABEL, root = process.argv[2], bin = P.join(root, "npm");
const dev = (v) => { const r = CP.spawnSync("reg", ["add", "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AppModelUnlock", "/v", "AllowDevelopmentWithoutDevLicense", "/t", "REG_DWORD", "/d", String(v), "/f"], { encoding: "utf8" }); out(`${L} developer mode ${v}: ${r.status}`); };
const tryLink = (type) => { const t = P.join(root, `probe-${type}`), l = `${t}-link`; if (type === "file") FS.writeFileSync(t, "x"); else FS.mkdirSync(t, { recursive: true }); try { FS.symlinkSync(t, l, type === "file" ? "file" : "dir"); FS.rmSync(l); return "allowed"; } catch (e) { return e.code; } };
const home = (name, files) => { const h = P.join(root, name); FS.mkdirSync(P.join(h, "sessions"), { recursive: true }); FS.mkdirSync(P.join(h, "skills", "hello"), { recursive: true }); FS.writeFileSync(P.join(h, "skills", "hello", "SKILL.md"), "---\nname: hello\ndescription: says hello\n---\nSay hello.\n"); for (const [n, t] of Object.entries(files)) FS.writeFileSync(P.join(h, n), t); return h; };
const list = (d) => (FS.existsSync(d) ? FS.readdirSync(d).map((n) => { const p = P.join(d, n), s = FS.lstatSync(p); if (!s.isSymbolicLink()) return `${n}=own`; const q = CP.spawnSync("fsutil", ["reparsepoint", "query", p], { encoding: "utf8" }).stdout; return `${n}=${/Mount Point/i.test(q) ? "junction" : "symlink"}`; }).join(" ") : "missing");
const run = async (name, shared, shadow, after) => {
  const r = P.join(root, `run-${name}`); FS.mkdirSync(r, { recursive: true });
  const settings = { providerInstances: { codex: { driver: "codex", displayName: "Codex", enabled: false, config: { homePath: shared } }, codex_work: { driver: "codex", displayName: "Codex Work", enabled: true, config: { homePath: shared, shadowHomePath: shadow } } } };
  const a = await D.launch(r, settings, D.pathWith(bin)), { page } = a;
  await D.part(page, name, async () => { await a.onboarded(); await sleep(6000); await a.go("#/settings/providers?instanceId=codex_work"); await sleep(9000); const t = await D.text(page); const i = t.search(/Windows refused|shadow home|Codex Work/i); out(`${L} ${name} settings page: ${t.slice(Math.max(0, i - 60), i + 700)}`); out(`${L} ${name} names Developer Mode ${/Developer Mode/.test(t)}; generic symlink error ${/operation 'symlink' failed/.test(t)}`); await D.shot(page, name); out(`${L} ${name} shadow home: ${list(shadow)}`); await after?.(a, page); });
  await a.close(); await sleep(2000);
};
dev(0); out(`${L} symlink to a file ${tryLink("file")}, to a folder ${tryLink("dir")}`);
const files = home("shared files", { "config.toml": 'model = "gpt-5.5"\n', "history.jsonl": "" }), s1 = P.join(root, "shadow files"); await run("files-dev-off", files, s1);
const dirs = home("shared folders", {}), s2 = P.join(root, "shadow folders");
const share = async () => { const p = P.join(s2, "sessions", "from-shadow.txt"); try { FS.writeFileSync(p, "hi"); out(`${L} a file written through the shadow home is in the shared one: ${FS.existsSync(P.join(dirs, "sessions", "from-shadow.txt"))}; skill seen through it ${FS.existsSync(P.join(s2, "skills", "hello", "SKILL.md"))}`); } catch (e) { out(`${L} sharing: ${e.code}`); } };
await run("folders-dev-off", dirs, s2, share); await run("folders-again", dirs, s2, share);
dev(1); out(`${L} symlink to a file ${tryLink("file")}`); await run("files-dev-on", files, s1, async () => { try { FS.appendFileSync(P.join(s1, "history.jsonl"), "one\n"); out(`${L} history shared through the link: ${JSON.stringify(FS.readFileSync(P.join(files, "history.jsonl"), "utf8"))}, config link target ${FS.readlinkSync(P.join(s1, "config.toml")) === P.join(files, "config.toml")}`); } catch (e) { out(`${L} history: ${e.code}`); } });
await run("folders-dev-on", dirs, s2, share); out(`${L} shared folders still whole: ${FS.readdirSync(P.join(dirs, "sessions")).join(" ")}`); process.exit(0);
