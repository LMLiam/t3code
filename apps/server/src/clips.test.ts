// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL;
it("single clips in the Windows desktop app", async () => {
  D.os(); const ff = await K.npmExe("https://registry.npmjs.org/@ffmpeg-installer/win32-x64/-/win32-x64-4.1.0.tgz", "ffmpeg.exe"); D.build(L);
  const root = K.tmp("clips"), shop = K.repo(P.join(root, "shop")); const clips = [["wide", 278, 68], ["portrait", 360, 640], ["thin", 320, 16], ["tiny", 16, 16], ["control", 640, 480]]; const file = ([n, w, h]) => P.join(root, `${n}-${w}x${h}.webm`);
  for (const c of clips) D.sh(ff, ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=${c[1]}x${c[2]}:rate=10:duration=3`, "-c:v", "libvpx", "-b:v", "500k", "-pix_fmt", "yuv420p", file(c)]); const img = P.join(root, "shot.png"); D.sh(ff, ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=300x120", "-frames:v", "1", img]);
  let a = await D.launch(root, { providerInstances: D.acp() }), page = a.page;
  const watch = () => page.evaluate(() => { const log = (window.__s = {}); const tick = () => { for (const b of document.querySelectorAll('button[aria-label^="Play "]')) { const r = b.getBoundingClientRect(); if (!r.width) continue; const k = b.getAttribute("aria-label"), s = `${Math.round(r.width)}x${Math.round(r.height)}`, l = (log[k] ??= []); if (l.at(-1) !== s) l.push(s); } requestAnimationFrame(tick); }; tick(); });
  const measure = () => page.evaluate(() => [...document.querySelectorAll('button[aria-label^="Play "]')].map((b) => { const v = b.parentElement.querySelector("video"), r = b.getBoundingClientRect(), c = v && getComputedStyle(v); return `${b.getAttribute("aria-label")}: frame ${Math.round(r.width)}x${Math.round(r.height)}, clip ${v?.videoWidth}x${v?.videoHeight}, ${c?.backgroundColor}, ${c?.objectFit}`; }));
  const send = async (files, text) => { await page.locator('form[data-chat-composer-form] input[type="file"]').first().setInputFiles(files); await sleep(1800); if (text) await K.say(page, text); else { await page.locator('[contenteditable="true"]').filter({ visible: true }).last().click(); await page.keyboard.press("Enter"); } await sleep(4500); };
  try {
    const id = await D.startThread(a.home, shop, "Look at the clips"); await a.onboarded(); await K.size(a); await a.go(`#/${a.environmentId}/${id}`); await sleep(2000);
    for (const c of clips) await K.part(page, c[0], async () => { await send([file(c)]); out(`${L} sent ${(await measure()).at(-1)}`); if (c[0] !== "control") await K.shot(page, c[0]); });
    await K.part(page, "caption", async () => { await send([file(clips[0])], "with a caption"); out(`${L} with caption ${(await measure()).at(-1)}`); });
    await K.part(page, "groups", async () => { await send([file(clips[0]), file(clips[1])]); out(`${L} two clips ${JSON.stringify((await measure()).slice(-2))}`); await send([file(clips[1]), img]); out(`${L} clip and image ${(await measure()).at(-1)}`); await K.shot(page, "groups"); });
    await K.part(page, "narrow", async () => { await K.size(a, 860, 800); await sleep(1500); out(`${L} at 860 px: ${JSON.stringify(await measure())}; page overflow ${await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)}`); await K.size(a); await sleep(1000); });
    out(`${L} stored sizes ${await page.evaluate(() => localStorage.getItem("t3code.messageVideoSizes")?.length ?? null)} characters`);
    await a.close(); await sleep(2500); a = await D.launch(root, null); page = a.page; await K.size(a); await watch(); await a.go(`#/${a.environmentId}/${id}`); await sleep(3500);
    await K.part(page, "restart", async () => { await page.mouse.move(800, 400); for (let i = 0; i < 24; i++) { await page.mouse.wheel(0, -250); await sleep(250); } out(`${L} after restart, sizes each frame took while scrolling up: ${JSON.stringify(await page.evaluate(() => window.__s))}`); await K.shot(page, "restart-top"); });
    await K.part(page, "play", async () => { await page.locator('button[aria-label="Play portrait-360x640.webm"]').first().scrollIntoViewIfNeeded(); await page.locator('button[aria-label="Play portrait-360x640.webm"]').first().click(); await sleep(2000); out(`${L} viewer: ${await page.evaluate(() => { const v = [...document.querySelectorAll('[role="dialog"] video')].at(-1); return v ? `${v.videoWidth}x${v.videoHeight} at ${v.currentTime.toFixed(1)} s, paused ${v.paused}` : "none"; })}`); await K.shot(page, "viewer"); await page.keyboard.press("Escape"); });
  } finally { await a.close(); }
}, 1_200_000);
