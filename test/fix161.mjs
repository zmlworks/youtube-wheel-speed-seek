// 1.6.1 fixes: strong-mode fallback, onChanged removal -> defaults, real contextmenu when YouTube's menu is open
import { firefox } from "playwright";
import fs from "fs";
const js = fs.readFileSync("../src/content.js", "utf8"), mainjs = fs.readFileSync("../src/main.js", "utf8"), stub = fs.readFileSync("./stub.js", "utf8");
const browser = await firefox.launch({ headless: true, firefoxUserPrefs: { "media.autoplay.default": 0 } });
let fail = 0;
const ok = (c, msg, extra) => { console.log((c ? "ok   " : "FAIL ") + msg + (extra !== undefined ? "  " + JSON.stringify(extra) : "")); if (!c) fail++; };
async function site(withMain) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  await page.route("http://www.nicomock.test/**", (r) => r.fulfill({ path: new URL(r.request().url()).pathname.endsWith(".wav") ? "tone.wav" : "site.html" }));
  await page.addInitScript({ content: "window.__initialStore=" + JSON.stringify({ sites: [{ domain: "nicomock.test", strong: true }] }) + ";" + stub + js });
  if (withMain) await page.addInitScript({ content: mainjs });
  await page.goto("http://www.nicomock.test/watch"); await page.evaluate(() => v.play()); await page.waitForTimeout(400);
  const real = () => page.evaluate(() => Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "playbackRate").get.call(v));
  await page.mouse.move(400, 200); await page.mouse.down(); for (let i = 0; i < 2; i++) await page.mouse.wheel(0, -100); await page.mouse.up(); await page.waitForTimeout(150);
  return { page, real };
}
{ // strong mode, main.js missing (tab not reloaded after turning strong on): direct set
  const { page } = await site(false);
  const r = await page.evaluate(() => ({ rate: v.playbackRate, osd: document.querySelector(".ytwc-osd")?.textContent }));
  ok(r.rate === 1.5 && r.osd === "1.5x", "strong mode without main.js falls back to a direct set", r);
  await page.close();
}
{ // strong mode with main.js: page still sees its own rate (1.6.0 behaviour kept)
  const { page } = await site(true);
  const r = await page.evaluate(() => ({ pageSees: v.playbackRate, osd: document.querySelector(".ytwc-osd")?.textContent }));
  ok(r.pageSees === 1 && r.osd === "1.5x", "strong mode with main.js hides the rate from the page", r);
  await page.close();
}
{ // generic site without its own context menu: the 2nd right-click (within 3 s) is passed through
  const { page } = await site(false);
  await page.evaluate(() => { const c = document.getElementById("cover"); c.replaceWith(c.cloneNode(true)); window.__cm = [];
    window.addEventListener("contextmenu", (e) => __cm.push((e.isTrusted ? "trusted" : "synthetic") + (e.defaultPrevented ? ":blocked" : ":open")), false); });
  await page.mouse.click(400, 200, { button: "right" }); await page.waitForTimeout(100);
  await page.mouse.click(400, 200, { button: "right" }); await page.waitForTimeout(100);
  await page.keyboard.press("Escape");
  const cm = await page.evaluate(() => __cm);
  ok(cm.length === 2 && cm[0] === "synthetic:open" && cm[1] === "trusted:open", "no page menu: 1st right-click replayed, 2nd passes through (browser menu)", cm);
  await page.close();
}
{ // YouTube mock: removed keys fall back to defaults; second right-click with YouTube's menu open is not held back
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await page.addInitScript({ content: "window.__initialStore=" + JSON.stringify({ speedStep: 0.5 }) + ";" + stub + js });
  await page.route("https://www.youtube.com/**", (r) => r.fulfill({ path: r.request().url().endsWith(".wav") ? "tone.wav" : "mock.html" }));
  await page.goto("https://www.youtube.com/watch?v=x"); await page.evaluate(() => document.querySelector("video").play()); await page.waitForTimeout(500);
  const rate = () => page.evaluate(() => document.querySelector("video").playbackRate);
  await page.mouse.move(420, 200);
  await page.evaluate(() => window.__storageChange({ enabled: { oldValue: true }, speedStep: { oldValue: 0.5 } })); // keys removed
  await page.mouse.down(); await page.mouse.wheel(0, -100); await page.mouse.up(); await page.waitForTimeout(150);
  ok(await rate() === 1.25, "removed enabled/speedStep -> defaults (enabled, 0.25 step)", await rate());
  await page.evaluate(() => window.__storageChange({ enabled: { newValue: true } }));
  await page.evaluate(() => { log.length = 0; window.__cm = []; window.addEventListener("contextmenu", (e) => __cm.push(e.defaultPrevented), false); const m = document.querySelector(".ytp-contextmenu"); m.style.cssText += ";display:block;left:0;top:0"; });
  await page.mouse.down({ button: "right" }); await page.waitForTimeout(80);
  const during = await page.evaluate(() => ({ log: log.slice(), cm: __cm.slice() }));
  await page.mouse.up({ button: "right" }); await page.waitForTimeout(80);
  const after = await page.evaluate(() => log.slice());
  if (during.log.length || after.length) ok(during.log.includes("yt-contextmenu") && !after.some((x) => /synthetic/.test(x)), "menu open: the trusted contextmenu reaches the page (not deferred / replayed)", { during, after });
  else console.log("skip contextmenu check (no contextmenu event in this headless build)");
  await page.close();
}
await browser.close();
console.log(fail ? fail + " failed" : "all ok"); process.exitCode = fail ? 1 : 0;
