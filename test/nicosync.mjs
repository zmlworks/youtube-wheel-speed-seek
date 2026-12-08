// Real-extension test on the live nicovideo.jp: the site's seek bar / end detection must follow wheel seeks.
// `node nicosync.mjs [fix|nofix]` (nofix = syncSeekBar disabled, to show the bug). Needs network; ad hosts are blocked
// so the pre-roll doesn't hold the player. Temporary add-on via Firefox RDP, strong mode preset for nicovideo.jp.
import { firefox } from "playwright";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { connectRdp } from "./rdp-addon.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const variant = process.argv[2] || "fix";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VIDEO = process.env.VIDEO || "https://www.nicovideo.jp/watch/sm9"; // 5:20, freely viewable
const R = {}; let ok = true;
const check = (n, c, info) => { R[n] = { pass: !!c, info }; if (!c) ok = false; };

function pack() {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "ytwc-nico-"));
  const src = path.resolve(here, "../src");
  for (const f of fs.readdirSync(src)) fs.cpSync(path.join(src, f), path.join(dest, f), { recursive: true });
  const m = JSON.parse(fs.readFileSync(path.join(dest, "manifest.json"), "utf8"));
  const match = ["*://*.nicovideo.jp/*"];
  m.content_scripts[0].matches.push(...match);
  m.content_scripts.push({ matches: match, js: ["main.js"], run_at: "document_start", all_frames: true, world: "MAIN" });
  m.host_permissions.push(...match);
  fs.writeFileSync(path.join(dest, "manifest.json"), JSON.stringify(m, null, 2));
  // strong mode for nicovideo.jp, seek 2 s forward / 3 s back (defaults), plus long steps for the end-of-video test
  fs.appendFileSync(path.join(dest, "background.js"), '\nbrowser.storage.local.set({ sites: [{ domain: "nicovideo.jp", strong: true }] });\n');
  if (variant === "nofix") {
    const c = path.join(dest, "content.js");
    fs.writeFileSync(c, fs.readFileSync(c, "utf8").replace("if (!IS_YT) syncSeekBar(v, t);", ""));
  }
  return dest;
}

const port = 6000 + Math.floor(Math.random() * 1000);
const browser = await firefox.launch({ headless: true, args: [`-start-debugger-server=${port}`], firefoxUserPrefs: {
  "devtools.debugger.remote-enabled": true, "devtools.debugger.prompt-connection": false, "devtools.chrome.enabled": true,
  "xpinstall.signatures.required": false, "media.autoplay.default": 0 } });
let remote;
for (let i = 0; i < 30 && !remote; i++) { try { remote = await connectRdp(port); } catch (e) { await sleep(150); } }
await remote.installTemporaryAddon(pack());
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: "ja-JP" });
await page.route(/imasdk|rubicon|pubmatic|doubleclick|googlesyndication|openx|yahoo\.co\.jp|adtrafficquality/, (r) => r.abort());
await page.addInitScript(() => { window.__ev = []; for (const n of ["ended", "pause"]) addEventListener(n, (e) => { if (e.target.tagName === "VIDEO") __ev.push(n + "@" + e.target.currentTime.toFixed(1)); }, true); });
await page.goto(VIDEO, { waitUntil: "domcontentloaded" });
await page.waitForSelector("video", { state: "attached", timeout: 30000 });
await sleep(9000);
await page.mouse.move(300, 250); await sleep(500);

// what the site shows: the fill of its seek bar (scaleX) and the shown current time
const S = () => page.evaluate(() => {
  const v = document.querySelector("video"), b = document.querySelector('[aria-label="video - currentTime"]');
  const fill = b ? parseFloat((b.style.transform.match(/scaleX\(([\d.]+)\)/) || [0, 0])[1]) * Number(b.getAttribute("aria-valuemax")) : -1;
  const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "playbackRate");
  return { video: +v.currentTime.toFixed(1), bar: +fill.toFixed(1), paused: v.paused, pageRate: v.playbackRate, ev: __ev.splice(0), dur: v.duration };
});
const wheel = async (btn, n, dy) => { await page.mouse.down({ button: btn }); await sleep(80); for (let i = 0; i < n; i++) { await page.mouse.wheel(0, dy); await sleep(90); } await page.mouse.up({ button: btn }); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

const s0 = await S(); await sleep(2500); const s1 = await S();
check("0 playing, bar follows normally", s1.video > s0.video + 1 && near(s1.bar, s1.video, 2), { s0, s1 });
await wheel("left", 5, -100); await sleep(1200); // +10 s
const a = await S();
check("1 forward +10s: bar follows", a.video > s1.video + 8 && near(a.bar, a.video, 2.5), a);
await wheel("left", 6, 100); await sleep(1200); // -18 s
const b = await S();
check("2 rewind -18s: video went back", b.video < a.video - 12, b);
check("2 rewind -18s: bar followed back", near(b.bar, b.video, 2.5), b);
await sleep(3000); const b2 = await S();
check("3 keeps following after rewind", b2.video > b.video + 1.5 && near(b2.bar, b2.video, 2.5) && b2.paused === false, b2);
// speed: right hold + wheel up x4 (+1x -> 2x); the page keeps seeing 1x, the real video runs faster
await wheel("right", 4, -100); await sleep(800);
const c = await S(); await sleep(4000); const c2 = await S();
check("4 speed: page still sees 1x", c2.pageRate === 1, c2);
check("4 speed: video ran ~2x", (c2.video - c.video) > 6, { c, c2 });
check("4 speed: bar follows at 2x", near(c2.bar, c2.video, 2.5), { c, c2 });
await wheel("left", 8, 100); await sleep(1000); // another rewind at 2x
const d = await S(); await sleep(3000); const d2 = await S();
check("5 rewind at 2x: bar follows", near(d.bar, d.video, 3) && near(d2.bar, d2.video, 3) && d2.video > d.video + 3, { d, d2 });
// near the end: jump there, seek forward, rewind a lot; the site must not end the video, and its bar must follow
await page.evaluate(() => { const v = document.querySelector("video"); v.currentTime = v.duration - 30; }); await sleep(1500);
await wheel("left", 5, -100); await sleep(800); // +10 s
await wheel("left", 15, 100); await sleep(1500); // -45 s
const e = await S(); await sleep(22000); const e2 = await S();
check("6 near the end: rewound video keeps playing, not ended, bar follows", !e2.ev.concat(e.ev).some((x) => x.startsWith("ended")) && e2.paused === false && near(e2.bar, e2.video, 3.5), { e, e2 });
console.log(JSON.stringify({ variant, ok, R }, null, 1));
await browser.close();
process.exit(ok ? 0 : 1);
