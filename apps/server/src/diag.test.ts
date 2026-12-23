// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import * as Module from "node:module"; import * as Util from "node:util"; import { it } from "vite-plus/test"; import * as Effect from "effect/Effect"; import { resolveSpawnCommand } from "@t3tools/shared/shell";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
const L = D.LABEL, pty = Module.createRequire(import.meta.url)("node-pty");
const tail = (s, n = 700) => Util.stripVTControlCharacters(s).replace(/\s+/g, " ").trim().slice(-n);
it("why Pi sign-in and the Kiro installer stop on Windows", async () => {
  D.os(); const root = D.tmp("diag"), prof = P.join(root, "pi profile"); FS.mkdirSync(prof);
  const run = (name, file, args, env, ms) => new Promise((res) => { let s = "", done = false; const t = Date.now(), p = pty.spawn(file, args, { cwd: root, cols: 200, rows: 40, env, name: "xterm-256color" }); const end = (c) => { if (done) return; done = true; out(`${L} ${name}: ${c === null ? `still running after ${ms} ms` : `exit ${c} after ${Date.now() - t} ms`}; shows an https page ${/https:\/\//.test(Util.stripVTControlCharacters(s))}; ends "${tail(s).replace(/https:\/\/\S+/g, (u) => u.split("?")[0])}"`); if (c === null) { try { p.kill(); } catch {} } setTimeout(res, 800); }; p.onData((d) => (s += d)); p.onExit(({ exitCode }) => setTimeout(() => end(exitCode), 300)); setTimeout(() => end(null), ms); });
  const piPart = async () => { for (const [n, pre] of [["plain folder", P.join(root, "npm")], ["folder with a space", P.join(root, "npm global")]]) {
    FS.mkdirSync(pre); D.sh("npm", ["install", "-g", "--ignore-scripts", "--no-audit", "--no-fund", "--prefix", `"${pre}"`, "@earendil-works/pi-coding-agent@1.11.0"], { shell: true, env: D.cleanEnv() });
    const env = D.cleanEnv({ ...D.pathWith(pre), PI_CODING_AGENT_DIR: prof }), spawn = await Effect.runPromise(resolveSpawnCommand("pi", ["auth", "login", "github-copilot"], { env })), cmd = env.ComSpec ?? "cmd.exe";
    out(`${L} PI ${n}: shell ${spawn.shell}, command ${spawn.command}`);
    await run(`PI ${n}, as cliLogin.ts passes it (array)`, cmd, ["/d", "/s", "/c", `"${spawn.command}"`], env, 15_000);
    await run(`PI ${n}, same command as one string`, cmd, `/d /s /c "${spawn.command}"`, env, 15_000);
  } };
  const kiroPart = async () => {
    const env = D.cleanEnv(), k = CP.spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm 'https://cli.kiro.dev/install.ps1' | iex"], { env, stdio: ["ignore", "pipe", "pipe"] }); let s = ""; k.stdout.on("data", (d) => (s += d)); k.stderr.on("data", (d) => (s += d)); const code = await new Promise((r) => k.on("exit", r)); out(`${L} KIRO own installer outside T3: exit ${code}: ${tail(s, 900)}`);
    const msi = P.join(root, "kiro.msi"); await D.get("https://prod.download.cli.kiro.dev/stable/latest/kiro-cli-x86_64-pc-windows-msvc.msi", msi); const log = P.join(root, "msi.log"); const r = CP.spawnSync("msiexec", ["/i", msi, "/quiet", "/norestart", "/l*v", log], { timeout: 120_000 }); const t = FS.existsSync(log) ? FS.readFileSync(log, "utf16le") : ""; out(`${L} KIRO msi alone: exit ${r.status}; ${t.split(/\r?\n/).filter((l) => /error \d|Return value 3|LaunchCondition|requires|Windows 1|not supported/i.test(l)).slice(0, 14).join(" || ").slice(0, 1800)}`); out(`${L} admin ${CP.spawnSync("net", ["session"]).status === 0}, folder ${FS.existsSync("C:\\Program Files\\Kiro-Cli")}`);
  };
  await Promise.all([piPart(), kiroPart()]);
}, 400_000);
