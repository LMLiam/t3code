// @ts-nocheck -- throwaway e2e proof
import { DatabaseSync } from "node:sqlite";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "vite-plus/test";

const T0 = Date.now();
const log = (...a: unknown[]) =>
  console.log(`E2E [+${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async <A>(what: string, read: () => A | undefined | Promise<A | undefined>, ms = 60_000): Promise<A> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await Promise.resolve().then(read).catch(() => undefined);
    if (v !== undefined && v !== false) return v as A;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${what}`);
};
const freePort = () => new Promise<number>((r) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
const BIN = path.resolve("src/bin.ts");
const cleanEnv = (extra: Record<string, string>) => {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(T3CODE_|VITEST|VITE_|NODE_OPTIONS|NODE_ENV|GITHUB_|ACTIONS_)/.test(k)) e[k] = v;
  return { ...e, T3CODE_TELEMETRY_ENABLED: "false", T3CODE_NO_BROWSER: "true", ...extra };
};
const cli = (home: string, args: string[], timeout = 90_000) => new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
  const c = spawn(process.execPath, [BIN, ...args, "--base-dir", home], { env: cleanEnv({}) });
  let out = "", err = "";
  c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d));
  const t = setTimeout(() => c.kill(), timeout);
  c.once("close", (code) => { clearTimeout(t); resolve({ code, out, err }); });
});
const startServer = async (home: string, cwd: string, port: number, extra: Record<string, string> = {}) => {
  const c = spawn(process.execPath, [BIN, "serve", "--host", "127.0.0.1", "--port", String(port), "--base-dir", home], { cwd, detached: true, env: cleanEnv({ T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD: "true", ...extra }) });
  const o = { text: "" };
  c.stdout.on("data", (d) => (o.text += d)); c.stderr.on("data", (d) => (o.text += d));
  await until("server to answer", async () => (await fetch(`http://127.0.0.1:${port}/.well-known/t3/environment`)).ok || undefined, 90_000)
    .catch((e) => { log("server output", o.text.slice(-3000)); throw e; });
  return { child: c, o };
};
const kill = (c: ChildProcess) => { if (c.pid && c.exitCode === null) { try { process.kill(-c.pid, "SIGKILL"); } catch { c.kill("SIGKILL"); } } };
type Call = { name: string; input: object };
const launch = (prompt: string, sessionID?: string): Call => ({ name: "subagent", input: { agent: "general", description: "Child", prompt, ...(sessionID ? { sessionID } : {}) } });
const question: Call = { name: "question", input: { questions: [{ header: "Color", question: "Pick a color", options: ["Red", "Blue"].map((label) => ({ label, description: label })) }] } };
const approval: Call = { name: "shell", input: { command: "echo made > made.txt", description: "Make a file" } };
const root0 = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-oc-"));
const installOpenCode = () => {
  const tgz = path.join(root0, "oc.tgz");
  spawnSync("curl", ["-fsSL", "-o", tgz, "https://registry.npmjs.org/@opencode/cli-darwin-arm64/-/cli-darwin-arm64-2.6.7.tgz"]);
  spawnSync("tar", ["-xzf", tgz, "-C", root0]);
  const exe = fs.readdirSync(root0, { recursive: true }).map(String).find((f) => /(^|\/)opencode2?$/i.test(f) && fs.statSync(path.join(root0, f)).isFile());
  if (!exe) throw new Error("no opencode: " + fs.readdirSync(root0, { recursive: true }).slice(0, 20).join(","));
  fs.chmodSync(path.join(root0, exe), 0o755); return path.join(root0, exe);
};
const externalCase = async (exe: string, name: string, mode: string, kind: "form" | "permission", ask: Call, nested: boolean) => {
  const L = (...a: unknown[]) => log(`<${name}>`, ...a);
  const dir = path.join(root0, name), home = path.join(dir, "home"), proj = path.join(dir, "proj");
  fs.mkdirSync(path.join(home, "userdata"), { recursive: true }); fs.mkdirSync(proj, { recursive: true });
  spawnSync("git", ["init", "-q"], { cwd: proj });
  const script = new Map<string, Call>([["PARENT_STARTS", launch("CHILD_ASKS")]]);
  if (nested) { script.set("CHILD_ASKS", launch("GRAND_WANTS")); script.set("GRAND_WANTS", ask); } else script.set("CHILD_ASKS", ask);
  const model = http.createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    let last: any; try { last = JSON.parse(body).messages.at(-1); } catch { res.end("{}"); return; }
    const text = last.role === "user" ? JSON.stringify(last.content) : "";
    const call = [...script].find(([p]) => text.includes(p))?.[1];
    const id = `call_${Math.random().toString(36).slice(2)}`;
    const delta = call ? { tool_calls: [{ index: 0, id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.input) } }] } : { content: "Done." };
    const send = (choice: object) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [choice] })}\n\n`);
    res.writeHead(200, { "content-type": "text/event-stream" });
    send({ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null });
    send({ index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" });
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => model.listen(0, "127.0.0.1", () => r()));
  const mp = (model.address() as net.AddressInfo).port;
  const ocHome = path.join(dir, "ochome"); fs.mkdirSync(ocHome);
  const env = cleanEnv({ HOME: ocHome, USERPROFILE: ocHome, XDG_CONFIG_HOME: path.join(ocHome, "config"), XDG_DATA_HOME: path.join(ocHome, "data"), XDG_STATE_HOME: path.join(ocHome, "state"), XDG_CACHE_HOME: path.join(ocHome, "cache"), OPENCODE_PASSWORD: "secret", OPENCODE_DISABLE_MODELS_FETCH: "1", OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_CONFIG_CONTENT: JSON.stringify({ providers: { probe: { name: "Probe", package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `http://127.0.0.1:${mp}/v1`, apiKey: "x" }, models: { scripted: { name: "Scripted" } } } } }) });
  const oc = spawn(exe, ["serve", "--hostname=127.0.0.1", "--port=0"], { cwd: proj, env });
  let ocOut = ""; oc.stdout.on("data", (d) => (ocOut += d)); oc.stderr.on("data", (d) => (ocOut += d));
  let server: ChildProcess | undefined;
  try {
    const url = await until("OpenCode to listen", () => ocOut.match(/listening on\s+(http\S+)/)?.[1]).catch((e) => { L("opencode output", ocOut.slice(-1500)); throw e; });
    const get = async (p: string) => { const a: any = await (await fetch(url + p, { headers: { authorization: `Basic ${btoa("opencode:secret")}` } })).json(); return a.data ?? a; };
    fs.writeFileSync(path.join(home, "userdata", "settings.json"), JSON.stringify({ defaultRuntimeMode: mode, providerInstances: { opencode: { driver: "opencode", enabled: true, config: { enabled: true, binaryPath: exe, serverUrl: url, serverPassword: "secret" } } } }));
    const port = await freePort();
    let s = await startServer(home, proj, port); server = s.child;
    L("server up, opencode at", url);
    const added = await cli(home, ["project", "add", proj]);
    L("project add", added.code, added.out.trim().slice(0, 200), added.err.trim().slice(-300));
    let threadId = "";
    for (let i = 0; i < 12 && !threadId; i++) {
      const r = await cli(home, ["thread", "start", "--provider", "opencode", "--model", "probe/scripted", "--json", proj, "PARENT_STARTS"]);
      try { threadId = JSON.parse(r.out).threadId; } catch { if (i % 4 === 3) L("start", r.code, r.out.slice(-600), r.err.slice(-900)); await sleep(2500); }
    }
    if (!threadId) { L("server tail", s.o.text.slice(-2500)); throw new Error("no thread"); }
    L("thread", threadId);
    const asking = await until("the subagent's open request", async () => {
      const active = Object.keys(await get("/api/session/active"));
      for (const id of active) { const open = await get(`/api/session/${id}/${kind}`); if (open.length > 0) return id; }
      return undefined;
    }, 90_000).catch(async (e) => { L("active", await get("/api/session/active"), "sessions", JSON.stringify(await get("/api/session")).slice(0, 1500), (await cli(home, ["thread", "show", "--json", threadId])).out.slice(0, 1500)); throw e; });
    const info = await get(`/api/session/${asking}`);
    const child = nested ? info.parentID : asking;
    L("asking", asking, "parent", info.parentID);
    const pick = (o: string) => { try { const j = JSON.parse(o); return { status: j.status ?? j.thread?.status, keys: Object.keys(j), last: JSON.stringify(j.messages?.at?.(-1) ?? j).slice(0, 350) }; } catch { return o.slice(0, 400); } };
    await until("the parent's turn to end", async () => !((info.parentID && !nested ? info.parentID : "x") in (await get("/api/session/active"))) || undefined, 30_000).catch((e) => L(String(e)));
    await sleep(3000);
    L("with the card open", pick((await cli(home, ["thread", "show", "--json", threadId])).out));
    const ids = [...new Set([child, asking])];
    const state = async () => { const active = await get("/api/session/active"); return Object.fromEntries(await Promise.all(ids.map(async (id, i) => [i === 0 ? "child" : "grandchild", { openRequests: (await get(`/api/session/${id}/${kind}`)).length, running: id in active, unread: (await get(`/api/session/${id}/inbox`)).length }]))); };
    L("STATE card-open", await state());
    kill(server); await sleep(1500);
    script.set("PARENT_FOLLOWS_UP", launch("FOLLOW_UP", child));
    s = await startServer(home, proj, port); server = s.child;
    L("server restarted; STATE before-follow-up", await state());
    const sent = await cli(home, ["thread", "send", "--wait", "--json", threadId, "PARENT_FOLLOWS_UP"], 80_000);
    L("follow-up exit", sent.code, pick(sent.out), sent.code ? sent.err.slice(-600) : "");
    await sleep(6000);
    L("STATE after-follow-up", await state());
    L("shell file made", fs.existsSync(path.join(proj, "made.txt")));
    const msgs = JSON.stringify(await get(`/api/session/${asking}/message`));
    L("asking session saw", msgs.match(/[^"]{0,120}(declined|dismissed)[^"]{0,160}/i)?.[0] ?? "no decline note");
    const warn = s.o.text.split("\n").filter((l) => /WARN|ERROR/.test(l)).slice(-6).map((l) => l.slice(0, 300));
    L("server warnings", warn);
    // The way back: a new subagent on the same thread still shows a card that stays answerable.
    script.set("PARENT_AGAIN", launch("SECOND_WANTS")); script.set("SECOND_WANTS", ask);
    await cli(home, ["thread", "send", "--json", threadId, "PARENT_AGAIN"]);
    const again = await until("a fresh card", async () => { for (const id of Object.keys(await get("/api/session/active"))) if (!ids.includes(id) && (await get(`/api/session/${id}/${kind}`)).length > 0) return id; return undefined; }, 40_000).catch((e) => String(e));
    await sleep(8000);
    L("NEIGHBOR fresh request still open after 8s", String(again).startsWith("Error") ? again : (await get(`/api/session/${again}/${kind}`)).length);
  } finally { if (server) kill(server); kill(oc); model.closeAllConnections(); model.close(); }
};

// Everything waits here, so one clock change serves all three threads.
const gate = (() => { let n = 0; let open; const ready = new Promise((r) => (open = r)); return { arrive: () => { if (++n === 3) open(); }, ready }; })();
const setClock = (hours) => { spawnSync("sudo", ["-n", "systemsetup", "-setusingnetworktime", "off"]); return spawnSync("sh", ["-c", `sudo -n date "$(date -v${hours > 0 ? "+" : ""}${hours}H +%m%d%H%M%Y.%S)"; date`], { encoding: "utf8" }); };
const M0 = performance.now(); const mlog = (...a) => log(`(${Math.round((performance.now() - M0) / 1000)}s real)`, ...a);
const managedCase = async (exe, name, mode, kind, ask, nested) => {
  const L = (...a) => mlog(`<${name}>`, ...a); let arrived = false; const arrive = () => { if (!arrived) { arrived = true; gate.arrive(); } };
  const dir = path.join(root0, name), home = path.join(dir, "home"), proj = path.join(dir, "proj");
  fs.mkdirSync(path.join(home, "userdata"), { recursive: true }); fs.mkdirSync(proj, { recursive: true }); spawnSync("git", ["init", "-q"], { cwd: proj });
  const script = new Map([["PARENT_STARTS", launch("CHILD_ASKS")]]);
  if (nested) { script.set("CHILD_ASKS", launch("GRAND_WANTS")); script.set("GRAND_WANTS", ask); } else script.set("CHILD_ASKS", ask);
  const model = http.createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c; let last; try { last = JSON.parse(body).messages.at(-1); } catch { res.end("{}"); return; }
    const text = last.role === "user" ? JSON.stringify(last.content) : "", call = [...script].find(([p]) => text.includes(p))?.[1], id = `call_${Math.random().toString(36).slice(2)}`;
    const delta = call ? { tool_calls: [{ index: 0, id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.input) } }] } : { content: "Done." };
    const send = (choice) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [choice] })}\n\n`);
    res.writeHead(200, { "content-type": "text/event-stream" }); send({ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }); send({ index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" }); res.end("data: [DONE]\n\n");
  });
  await new Promise((r) => model.listen(0, "127.0.0.1", () => r())); const mp = model.address().port;
  const ocHome = path.join(dir, "ochome"); fs.mkdirSync(ocHome); const pw = path.join(dir, "pw.txt"), own = path.join(dir, "bin"); fs.mkdirSync(own);
  // its own copy of the program, so its port can be found, started through a .cmd like npm's; the .cmd notes the password T3 made up
  const copy = path.join(own, `oc-${name}`), shim = path.join(own, "opencode"); fs.copyFileSync(exe, copy);
  fs.chmodSync(copy, 0o755); fs.writeFileSync(shim, `#!/bin/sh\n[ -n "$OPENCODE_PASSWORD" ] && printenv OPENCODE_PASSWORD > "${pw}"\nexec "${copy}" "$@"\n`, { mode: 0o755 });
  const env = { HOME: ocHome, USERPROFILE: ocHome, XDG_CONFIG_HOME: path.join(ocHome, "config"), XDG_DATA_HOME: path.join(ocHome, "data"), XDG_STATE_HOME: path.join(ocHome, "state"), XDG_CACHE_HOME: path.join(ocHome, "cache"), OPENCODE_DISABLE_MODELS_FETCH: "1", OPENCODE_DISABLE_AUTOUPDATE: "1", OPENCODE_CONFIG_CONTENT: JSON.stringify({ providers: { probe: { name: "Probe", package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `http://127.0.0.1:${mp}/v1`, apiKey: "x" }, models: { scripted: { name: "Scripted" } } } } }) };
  const ports = () => { const pids = spawnSync("pgrep", ["-f", `bin/oc-${name}`], { encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean); if (!pids.length) return []; return [...spawnSync("lsof", ["-nP", "-a", "-iTCP", "-sTCP:LISTEN", "-p", pids.join(","), "-Fn"], { encoding: "utf8" }).stdout.matchAll(/^n.*:(\d+)$/gm)].map((m) => m[1]); };
  let url; const get = async (p) => { const go = async (u) => { const r = await fetch(u + p, { headers: { authorization: `Basic ${btoa(`opencode:${fs.readFileSync(pw, "utf8").trim()}`)}` } }); if (!r.ok) throw new Error(`${p} ${r.status}`); const a = await r.json(); return a.data ?? a; }; if (url) { try { return await go(url); } catch { url = undefined; } } for (const x of ports()) { try { const v = await go(`http://127.0.0.1:${x}`); url = `http://127.0.0.1:${x}`; return v; } catch {} } throw new Error("no OpenCode server"); };
  const cards = (id) => { const d = new DatabaseSync(path.join(home, "userdata", "statev2.sqlite"), { readOnly: true }); try { return d.prepare("select r.kind, r.status, r.payload_json p from orchestration_v2_projection_runtime_requests r").all().map((r) => `${r.kind}:${r.status}`); } finally { d.close(); } };
  let server;
  try {
    fs.writeFileSync(path.join(home, "userdata", "settings.json"), JSON.stringify({ defaultRuntimeMode: mode, providerInstances: { opencode: { driver: "opencode", enabled: true, config: { enabled: true, binaryPath: shim } } } }));
    const s = await startServer(home, proj, await freePort(), env); server = s.child; await cli(home, ["project", "add", proj]);
    let threadId = ""; for (let i = 0; i < 16 && !threadId; i++) { const r = await cli(home, ["thread", "start", "--provider", "opencode", "--model", "probe/scripted", "--json", proj, "PARENT_STARTS"]); try { threadId = JSON.parse(r.out).threadId; } catch { if (i % 4 === 3) L("start", r.code, r.out.slice(-500), r.err.slice(-700)); await sleep(2500); } }
    if (!threadId) { L("server tail", s.o.text.slice(-2500)); throw new Error("no thread"); }
    const asking = await until("the subagent's open request", async () => { for (const id of Object.keys(await get("/api/session/active"))) if ((await get(`/api/session/${id}/${kind}`)).length > 0) return id; return undefined; }, 120_000);
    const info = await get(`/api/session/${asking}`), child = nested ? info.parentID : asking, ids = [...new Set([child, asking])]; L("T3 runs OpenCode at", url, "asking", asking);
    const state = async () => { const active = await get("/api/session/active"); return Object.fromEntries(await Promise.all(ids.map(async (id, i) => [i === 0 ? "child" : "grandchild", { openRequests: (await get(`/api/session/${id}/${kind}`)).length, running: id in active, unread: (await get(`/api/session/${id}/inbox`)).length }]))); };
    await until("the card", () => cards().some((c) => /pending|open/.test(c)) || undefined, 30_000).catch((e) => L(String(e))); L("CARD OPEN", cards(), await state());
    const waited = performance.now(); arrive(); await gate.ready; await jumped;
    const before = JSON.stringify(cards()); L("after the clock change", before);
    await until("the card to expire", () => { const c = cards(); return c.length > 0 && !c.some((x) => /pending|open/.test(x)) || undefined; }, 200_000); L("CARD EXPIRED", cards(), `${Math.round((performance.now() - waited) / 1000)} s after it opened`, await state().catch((e) => String(e)));
    script.set("PARENT_FOLLOWS_UP", launch("FOLLOW_UP", child));
    const sent = await cli(home, ["thread", "send", "--wait", "--json", threadId, "PARENT_FOLLOWS_UP"], 80_000); let st; try { st = JSON.parse(sent.out).status ?? JSON.parse(sent.out).thread?.status; } catch { st = sent.out.slice(0, 200); } L("follow-up exit", sent.code, st, sent.code ? sent.err.slice(-400) : "");
    await sleep(6000); L("STATE after-follow-up", await state());
    const msgs = JSON.stringify(await get(`/api/session/${asking}/message`)); L("the subagent was told", msgs.match(/[^"]{0,120}(declined|dismissed)[^"]{0,160}/i)?.[0] ?? "nothing"); L("shell file made", fs.existsSync(path.join(proj, "made.txt"))); L("server warnings", s.o.text.split("\n").filter((l) => /WARN|ERROR/.test(l)).slice(-5).map((l) => l.slice(0, 260)));
    script.set("PARENT_AGAIN", launch("SECOND_WANTS")); script.set("SECOND_WANTS", ask); await cli(home, ["thread", "send", "--json", threadId, "PARENT_AGAIN"]);
    const again = await until("a fresh card", async () => { for (const id of Object.keys(await get("/api/session/active"))) if (!ids.includes(id) && (await get(`/api/session/${id}/${kind}`)).length > 0) return id; return undefined; }, 60_000).catch((e) => String(e));
    await sleep(8000); L("NEIGHBOR new request 8 s later: open in OpenCode", String(again).startsWith("Error") ? again : (await get(`/api/session/${again}/${kind}`)).length, "cards", cards());
  } finally { arrive(); if (server) kill(server); spawnSync("pkill", ["-9", "-f", `bin/oc-${name}`]); model.closeAllConnections(); model.close(); }
};
// Unmodified timers: the first two minute idle check starts the four hour limit, then the Mac's clock moves on four hours.
const jumped = gate.ready.then(async () => { await sleep(150_000); const r = setClock(4); mlog("CLOCK +4 h", r.stdout.trim(), r.stderr.trim().slice(0, 200)); });

it("subagents left waiting (real OpenCode on macOS)", { timeout: 1_500_000 }, async () => {
  const exe = installOpenCode();
  log("os", spawnSync("sw_vers", ["-productVersion"]).stdout.toString().trim(), os.arch(), "opencode", spawnSync(exe, ["--version"]).stdout.toString().trim());
  let r;
  try { r = await Promise.allSettled([managedCase(exe, "question", "full-access", "form", question, false), managedCase(exe, "approval", "approval-required", "permission", approval, false), managedCase(exe, "nested", "full-access", "form", question, true)]); } finally { await Promise.race([jumped, sleep(200_000)]); const b = setClock(-4); mlog("CLOCK back", b.stdout.trim()); }
  r.push(...(await Promise.allSettled([externalCase(exe, "serverurl", "full-access", "form", question, false)])));
  for (const x of r) if (x.status === "rejected") log("CASE ERROR", String(x.reason?.stack ?? x.reason).slice(0, 900));
});
