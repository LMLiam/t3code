// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as OS from "node:os"; import * as P from "node:path"; import { it } from "vite-plus/test";
const L = FS.readFileSync(P.join(import.meta.dirname, "e2eLabel.txt"), "utf8").trim();
const out = (s) => FS.writeSync(1, `E2E ${L} ${s}\n`), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const APP = P.resolve(import.meta.dirname, ".."), PKG = P.join(APP, "package.json"), BIN = P.join(APP, "src/bin.ts"), NODE = process.execPath;
const HOME = OS.homedir(), ROOT = FS.realpathSync(FS.mkdtempSync(P.join(HOME, "e2e-"))), UID = process.getuid(), JOB = `gui/${UID}/com.t3tools.t3code.service`;
const env = { HOME, USER: OS.userInfo().username, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", T3CODE_TELEMETRY_ENABLED: "0", DO_NOT_TRACK: "1" };
const sh = (c, a, e = {}, t = 240000) => { const r = CP.spawnSync(c, a, { encoding: "utf8", env: { ...env, ...e }, timeout: t, cwd: ROOT, maxBuffer: 1e8 }); return { code: r.status, text: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim(), stdout: r.stdout ?? "" }; };
const one = (s, n = 420) => s.replace(/\s+/g, " ").slice(0, n);
const setVersion = (v) => FS.writeFileSync(PKG, FS.readFileSync(PKG, "utf8").replace(/"version": "[^"]+"/, `"version": "${v}"`));
const arch = process.arch === "arm64" ? "arm64" : "x64", plat = process.platform;
async function release(v) {
  const dir = P.join(ROOT, "releases", v); if (FS.existsSync(dir)) return P.join(dir, "t3");
  FS.mkdirSync(dir, { recursive: true }); const r = await fetch(`https://github.com/pingdotgg/t3code/releases/download/v${v}/t3-${v}-${plat}-${arch}.tar.gz`); if (!r.ok) throw new Error(`${v} ${r.status}`);
  FS.writeFileSync(P.join(dir, "a.tgz"), Buffer.from(await r.arrayBuffer())); sh("tar", ["-xzf", P.join(dir, "a.tgz"), "--strip-components=1", "-C", dir]); return P.join(dir, "t3");
}
// This branch's source as an installed runtime: exec keeps the pid, parent and ipc of the caller.
function stage(home, v) { setVersion(v); const d = P.join(home, "runtime/versions", v); FS.mkdirSync(d, { recursive: true }); FS.writeFileSync(P.join(d, "t3"), `#!/bin/sh\nexec '${NODE}' '${BIN}' "$@"\n`, { mode: 0o755 }); FS.writeFileSync(P.join(d, ".install-complete"), `${v}\n`); }
const rt = (home) => { try { return JSON.parse(FS.readFileSync(P.join(home, "userdata/server-runtime.json"), "utf8")); } catch { return null; } };
async function ready(home, notPid) { for (let i = 0; i < 160; i++) { const r = rt(home); if (r && r.pid !== notPid) try { try { process.kill(r.pid, 0); } catch (e) { if (e.code !== "EPERM") throw e; } if ((await fetch(`${r.origin}/.well-known/t3/environment`)).ok) return r; } catch {} await sleep(250); } throw new Error(`no server in ${home}: ${sh("sh", ["-c", `tail -c 500 '${home}'/hand.log '${home}'/userdata/logs/boot-service.log`]).text}`); }
async function update(home, cli, targetVersion, stageOnly) {
  const r = await ready(home); const tok = sh(cli, ["auth", "session", "issue", "--token-only", "--base-dir", home]).stdout.trim();
  const t = await (await fetch(`${r.origin}/api/auth/websocket-ticket`, { method: "POST", headers: { authorization: `Bearer ${tok}` } })).json();
  const ws = new WebSocket(`${r.origin.replace(/^http/, "ws")}/ws?orchestrationProtocol=2&wsTicket=${encodeURIComponent(t.ticket)}`);
  const payload = { targetVersion, targetDatabaseMigration: 999, ...(stageOnly ? { stageOnly: true } : {}) };
  const res = await new Promise((ok) => { const timer = setTimeout(() => ok("timeout"), 200000); ws.onopen = () => ws.send(JSON.stringify({ _tag: "Request", id: "1", tag: "server.updateServer", payload, headers: [] })); ws.onerror = () => ok("ws error"); ws.onclose = (e) => ok(`closed ${e.code} ${e.reason}`); ws.onmessage = (m) => { for (const x of [JSON.parse(String(m.data))].flat()) { if (x._tag === "Ping") ws.send(JSON.stringify({ _tag: "Pong" })); if (x._tag === "Exit") { clearTimeout(timer); ok(x.exit); } if (/Defect|Error/.test(x._tag)) ok(x); } }; });
  try { ws.close(); } catch {} const txt = JSON.stringify(res); return res?._tag === "Success" ? "ACCEPTED" : `REFUSED ${one(/"(?:reason|message)":"([^"]{20,})/.exec(txt)?.[1] ?? txt, 150)}`;
}
const ppid = (pid) => Number(sh("ps", ["-o", "ppid=", "-p", String(pid)]).text);
function look(pid) { out(`  ps   ${one(sh("ps", ["-ww", "-o", "command=", "-p", String(pid)]).text, 300)}`); if (plat === "darwin") { out(`  lsof ${one(sh("lsof", ["-a", "-p", String(pid), "-d", "txt", "-Fin"]).stdout, 500)}`); out(`  env PATH ${one(/ PATH=(.*?)(?= [A-Za-z_][A-Za-z0-9_]*=|$)/.exec(sh("ps", ["-E", "-ww", "-o", "command=", "-p", String(pid)]).text)?.[1] ?? "none", 400)}`); } }
const replace = (home, from) => { const d = P.join(home, "runtime/launcher"), s = P.join(d, `.staging-${Date.now()}`); FS.copyFileSync(from, s); FS.chmodSync(s, 0o755); FS.renameSync(s, P.join(d, "t3")); };
const guard = async (name, f) => { try { await f(); } catch (e) { out(`${name} ERROR ${one(String(e?.stack ?? e), 900)}`); } };
let hand = []; const spawnHand = (prog, args, e) => { const log = FS.openSync(e.LOG, "a"); const c = CP.spawn(prog, args, { env: { ...env, ...e }, cwd: ROOT, stdio: ["ignore", log, log], detached: true }); hand.push(c); return c; };
const stopHand = async () => { for (const c of hand) { if (c.exitCode === null) { const g = new Promise((r) => c.once("exit", r)); c.kill("SIGTERM"); await Promise.race([g, sleep(20000)]); if (c.exitCode === null) c.kill("SIGKILL"); } } hand = []; await sleep(500); };
const uninstall = async (cli, home) => { sh("launchctl", ["bootout", "--wait", JOB]); FS.rmSync(P.join(HOME, "Library/LaunchAgents/com.t3tools.t3code.service.plist"), { force: true }); await sleep(500); };

const rel = {}; const copyIn = (home, v) => { const d = P.join(home, "runtime/versions", v); FS.mkdirSync(P.dirname(d), { recursive: true }); FS.cpSync(P.dirname(rel[v]), d, { recursive: true, verbatimSymlinks: true }); FS.rmSync(P.join(d, "a.tgz"), { force: true }); FS.writeFileSync(P.join(d, ".install-complete"), `${v}\n`); return P.join(d, "t3"); };
const until = async (f, ms = 40000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (f()) return true; } catch {} await sleep(250); } return false; };
const state = (home) => JSON.parse(FS.readFileSync(P.join(home, "runtime/service-state.json"), "utf8"));
it("launcher identity", async () => {
  const S = "0.1.17", U = "0.1.17-nightly.20261217.6360", O = "0.1.16"; await Promise.all([S, U, O].map(async (v) => { rel[v] = await release(v); })); out(`${plat} ${OS.release()}`);
  // launchers started by hand from the fixed launcher file: [name, version, home spelled for the program, home spelled in PATH, version in PATH]
  const hands = [["hand plain", S, "real", "real", S], ["hand PATH through a home link", S, "real", "link", S], ["hand program through a home link", S, "link", "real", S], ["hand both through the link", S, "link", "link", S], ["hand UNSAFE PATH through a home link", U, "real", "link", U], ["hand UNSAFE plain", U, "real", "real", U], ["hand UNSAFE with a newer PATH (documented gap)", U, "real", "real", S]];
  let port = 4200;
  await Promise.all(hands.map(([name, v, prog, inPath, pv]) => guard(name, async () => {
    const home = P.join(ROOT, name.replace(/\W+/g, "-")), link = `${home}-link`; FS.mkdirSync(home); FS.symlinkSync(home, link); const cli = copyIn(home, v); FS.mkdirSync(P.join(home, "runtime/launcher")); FS.copyFileSync(cli, P.join(home, "runtime/launcher/t3")); FS.chmodSync(P.join(home, "runtime/launcher/t3"), 0o755);
    FS.writeFileSync(P.join(home, "runtime/service-state.json"), JSON.stringify({ protocol: 4, activeVersion: v })); const at = (x) => (x === "link" ? link : home);
    const c = spawnHand(P.join(at(prog), "runtime/launcher/t3"), ["__service-launcher", "--base-dir", at(prog)], { LOG: P.join(home, "hand.log"), T3CODE_PORT: String(++port), PATH: `${env.PATH}:${at(inPath)}/runtime/versions/${pv}` });
    const s = await ready(home); if (ppid(s.pid) !== c.pid) out(`${name}: unexpected parent`); stage(home, "0.1.18"); const a = await update(home, cli, "0.1.18", true); replace(home, rel[v === S ? U : S]); stage(home, "0.1.18"); const b = await update(home, cli, "0.1.18", true);
    let p = ""; if (v === S && pv === S && inPath === "link") { FS.rmSync(P.join(home, "runtime/versions", v), { recursive: true }); stage(home, "0.1.18"); p = ` | runtime pruned ${await update(home, rel[S], "0.1.18", true)}`; }
    out(`${name}: intact ${a.slice(0, 90)} | REPLACED ${b.slice(0, 90)}${p}`);
  }))); await stopHand();

  // a server that speaks to a launcher which is not in its process tree
  for (const v of [S, O]) await guard(`lost ${v}`, async () => {
    const home = P.join(ROOT, `lost-${v}`); FS.mkdirSync(home); const cli = copyIn(home, v); FS.writeFileSync(P.join(home, "runtime/service-state.json"), JSON.stringify({ protocol: 4, activeVersion: v }));
    const log = FS.openSync(P.join(home, "hand.log"), "a"); const c = CP.spawn(cli, ["serve"], { env: ({ ...env,  T3CODE_HOME: home, T3CODE_PORT: String(++port), T3_SERVICE_LAUNCHER_CONTEXT: JSON.stringify({ protocol: 4, childVersion: v }) }), cwd: ROOT, stdio: ["ignore", log, log, "ipc"] }); hand.push(c);
    await ready(home); stage(home, "0.1.18"); out(`server ${v} without a launcher above it: ${one(await update(home, cli, "0.1.18", true), 150)}`);
  });

  if (plat === "linux") for (const [kind, how] of [["inside its own pid namespace", 'exec unshare -rpf --mount-proc "$D/t3-real" "$@"'], ["behind a wrapper script", '"$D/t3-real" "$@"']]) for (const v of [S, O]) await guard(`${kind} ${v}`, async () => {
    const home = P.join(ROOT, `${kind} ${v}`.replace(/\W+/g, "-")); FS.mkdirSync(home); const cli = copyIn(home, v), D = P.dirname(cli); FS.renameSync(cli, P.join(D, "t3-real")); FS.writeFileSync(cli, `#!/bin/sh\nD='${D}'\nif [ "$1" = serve ]; then ${how}; else exec "$D/t3-real" "$@"; fi\n`, { mode: 0o755 });
    FS.writeFileSync(P.join(home, "runtime/service-state.json"), JSON.stringify({ protocol: 4, activeVersion: v })); spawnHand(P.join(D, "t3-real"), ["__service-launcher", "--base-dir", home], { LOG: P.join(home, "hand.log"), T3CODE_PORT: String(++port), PATH: env.PATH });
    await ready(home); stage(home, "0.1.18"); out(`real launcher ${v}, server ${kind}: ${one(await update(home, cli, "0.1.18", true), 150)}`);
  });
  await stopHand();
  await guard("orphan", async () => { const home = P.join(ROOT, "orphan"); FS.mkdirSync(home); const cli = copyIn(home, S); spawnHand(cli, ["serve", "--base-dir", home, "--no-browser", "--port", "4390"], { LOG: P.join(home, "hand.log") }); await ready(home); await stopHand(); stage(home, "0.1.18"); const log = P.join(home, "up.log");
    sh("/bin/sh", ["-c", `'${cli}' update 0.1.18 --yes --base-dir '${home}' > '${log}' 2>&1 &`], { T3_SERVICE_LAUNCHER_CONTEXT: JSON.stringify({ protocol: 4, childVersion: S }) }); await until(() => /Installed T3|Could not|rror/.test(FS.readFileSync(log, "utf8")), 90000); out(`local update whose shell has exited: ${one(FS.readFileSync(log, "utf8"), 260)}`); });
  await guard("local", async () => {
    const home = P.join(ROOT, "local"); FS.mkdirSync(home); const cli = copyIn(home, S); spawnHand(cli, ["serve", "--base-dir", home, "--no-browser", "--port", "4300"], { LOG: P.join(home, "hand.log") }); await ready(home); await stopHand(); stage(home, "0.1.18");
    const context = JSON.stringify({ protocol: 4, childVersion: S }), db = FS.readdirSync(P.join(home, "userdata")).find((f) => /^state.*\.sqlite$/.test(f));
    const pre = (e) => one(sh("/bin/sh", ["-c", `'${P.join(home, "runtime/versions/0.1.18/t3")}' __service-preflight --database-path '${P.join(home, "userdata", db)}' --launcher-protocol 4; :`], e).text, 130);
    out(`local: context, no thread ${pre({ T3_SERVICE_LAUNCHER_CONTEXT: context })}`); out(`local: context and thread ${pre({ T3_SERVICE_LAUNCHER_CONTEXT: context, T3CODE_THREAD_ID: "t" })}`);
    const r = sh("/bin/sh", ["-c", `'${cli}' update 0.1.18 --yes --base-dir '${home}'; echo exit $?`], { T3_SERVICE_LAUNCHER_CONTEXT: context }); out(`local: real 0.1.17 cli update ${/exit \d+/.exec(r.text)?.[0]} ${/Could not verify[^.]*|Installed T3 Code \S+/.exec(r.text)?.[0]}`);
  });
  if (plat !== "darwin") return;
  const plist = P.join(HOME, "Library/LaunchAgents/com.t3tools.t3code.service.plist");
  for (const [name, v, linked] of [["launchd normal", S, false], ["launchd PATH through a home link", S, true], ["launchd stable 0.1.16", O, false]]) { let cli; await guard(name, async () => {
    const home = P.join(ROOT, name.replace(/\W+/g, "-")), link = `${home}-link`; FS.mkdirSync(home); FS.symlinkSync(home, link); cli = copyIn(home, v); const r = sh(cli, ["service", "install", "--base-dir", home]); out(`${name}: install ${r.code}`);
    if (linked) { sh("launchctl", ["bootout", "--wait", JOB]); const p = sh("plutil", ["-extract", "EnvironmentVariables.PATH", "raw", plist]).text; sh("plutil", ["-replace", "EnvironmentVariables.PATH", "-string", p.replaceAll(home, link), plist]); out(`${name}: reload ${sh("launchctl", ["bootstrap", `gui/${UID}`, plist]).code}`); }
    const s = await ready(home), pid = ppid(s.pid); look(pid); stage(home, "0.1.18"); out(`${name}: FIRST remote update ${await update(home, cli, "0.1.18")}`); if (v === O) return;
    const done = await until(() => state(home).update?.status === "committed" && FS.readFileSync(P.join(home, "runtime/launcher/.install-complete"), "utf8").trim() === "0.1.18"); out(`${name}: committed ${done} active ${state(home).activeVersion}`); await ready(home, s.pid); look(pid);
    stage(home, "0.1.19"); out(`${name}: SECOND remote update ${await update(home, P.join(home, "runtime/versions/0.1.19/t3"), "0.1.19")}`); const d2 = await until(() => state(home).activeVersion === "0.1.19" && state(home).update?.status === "committed"); out(`${name}: committed ${d2} active ${state(home).activeVersion} same launcher ${ppid(rt(home).pid) === pid}`);
  }); await uninstall(cli); }
}, 900_000);
