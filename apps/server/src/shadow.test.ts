// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, put } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import { PS } from "./e2ePriv.ps1.mjs";
it("Codex shadow homes on Windows without the right to make symlinks", async () => {
  D.os(); const root = D.tmp("codex"), pre = P.join(root, "npm"); FS.mkdirSync(pre);
  D.sh("npm", ["install", "-g", "--no-audit", "--no-fund", "--prefix", `"${pre}"`, "@openai/codex"], { shell: true, env: D.cleanEnv() }); out(`${D.LABEL} ${CP.spawnSync("codex.cmd", ["--version"], { shell: true, encoding: "utf8", env: D.cleanEnv(D.pathWith(pre)) }).stdout.trim()}`);
  D.build(D.LABEL); const f = P.join(root, "priv.ps1"); FS.writeFileSync(f, PS);
  const code = await new Promise((res) => { const c = CP.spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", f, process.execPath, P.join(import.meta.dirname, "e2eLim.ts"), root], { env: D.cleanEnv(), stdio: ["ignore", "pipe", "pipe"] }); c.stdout.on("data", (d) => put(d)); c.stderr.on("data", (d) => put(d)); c.on("exit", res); }); out(`${D.LABEL} limited part exit ${code}`);
}, 1_500_000);
