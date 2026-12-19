// v1.6.4: speed button + middle click toggles: at 1x -> middleRate, otherwise -> 1x
import { firefox } from "playwright";
import fs from "fs";
const stub = fs.readFileSync("./stub.js", "utf8");
const js = fs.readFileSync("../src/content.js", "utf8"), mainjs = fs.readFileSync("../src/main.js", "utf8");
const browser = await firefox.launch({ headless: true, firefoxUserPrefs: { "media.autoplay.default": 0 } });
let pass = 0, fail = 0;
const check = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : fail++; console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ` got=${JSON.stringify(got)} want=${JSON.stringify(want)}`)); };
async function open(url, store, strong) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.route(/www\.(youtube\.com|nicomock\.test)/, (r) => { const u = r.request().url();
    r.fulfill({ path: u.includes(".wav") ? "tone.wav" : u.includes("youtube") ? "mock.html" : "site.html" }); });
  await page.addInitScript({ content: "window.__initialStore=" + JSON.stringify(store) + ";" + stub + js });
  if (strong) await page.addInitScript({ content: mainjs });
  await page.goto(url);
  await page.evaluate(() => document.querySelector("video").play()); await page.waitForTimeout(400);
  await page.mouse.move(420, 200);
  return page;
}
const YT = "https://www.youtube.com/watch?v=x", NI = "http://www.nicomock.test/watch";
const rate = (p) => p.evaluate(() => document.querySelector("video").playbackRate);
const osd = (p) => p.evaluate(() => document.querySelector(".ytwc-osd")?.textContent);
const setR = (p, r) => p.evaluate((r) => { document.querySelector("video").playbackRate = r; }, r);
async function mid(p, hold = "right") {
  await p.mouse.down({ button: hold }); await p.mouse.down({ button: "middle" }); await p.mouse.up({ button: "middle" });
  await p.mouse.up({ button: hold }); await p.waitForTimeout(120);
}
// YouTube, default settings
let p = await open(YT, {});
await mid(p); check("yt default: 1x -> 2x", [await rate(p), await osd(p)], [2, "2x"]);
await mid(p); check("yt default: 2x -> 1x", [await rate(p), await osd(p)], [1, "1x"]);
await mid(p); check("yt default: 1x -> 2x again", await rate(p), 2);
for (const r of [1.5, 0.75, 3, 1.01]) { await setR(p, r); await mid(p); check(`yt: ${r}x -> 1x`, await rate(p), 1); await setR(p, 1); }
await setR(p, 1.0001); await mid(p); check("yt: 1.0001x counts as 1x -> 2x", await rate(p), 2);
await setR(p, 0.9999); await mid(p); check("yt: 0.9999x counts as 1x -> 2x", await rate(p), 2);
await setR(p, 1.0049); await mid(p); check("yt: 1.0049x counts as 1x -> 2x", await rate(p), 2);
await p.close();
// custom middleRate
for (const [mr, want] of [[1.5, 1.5], [3, 3], [0.5, 0.5], [1, 1]]) {
  p = await open(YT, { middleRate: mr });
  await mid(p); check(`yt middleRate=${mr}: 1x -> ${want}x`, [await rate(p), await osd(p)], [want, want + "x"]);
  await p.close();
}
p = await open(YT, { middleRate: 1.5 });
await mid(p); await mid(p); check("yt middleRate=1.5: 1.5x -> 1x", await rate(p), 1);
await p.close();
// invalid stored value falls back to 2
p = await open(YT, { middleRate: "abc" }); await mid(p); check("yt middleRate invalid -> 2x", await rate(p), 2); await p.close();
// setting changed at runtime
p = await open(YT, {});
await p.evaluate(() => __storageChange({ middleRate: { newValue: 2.5 } })); await mid(p); check("yt runtime change middleRate=2.5", await rate(p), 2.5);
await p.close();
// middleReset off: nothing happens
p = await open(YT, { middleReset: false }); await mid(p); check("yt middleReset off: stays 1x", await rate(p), 1); await p.close();
// swap: left button is the speed button
p = await open(YT, { swapButtons: true });
await mid(p, "left"); check("swap: left+middle at 1x -> 2x", [await rate(p), await osd(p)], [2, "2x"]);
await mid(p, "left"); check("swap: left+middle at 2x -> 1x", await rate(p), 1);
await setR(p, 1.5); await mid(p, "right"); check("swap: right+middle does not change speed", await rate(p), 1.5);
await p.close();
p = await open(YT, {});
await setR(p, 1.5); await mid(p, "left"); check("no swap: left+middle does not change speed", await rate(p), 1.5);
// menu not shown after right+middle
await setR(p, 1); await mid(p, "right");
check("yt: no context menu after right+middle", await p.evaluate(() => getComputedStyle(document.querySelector(".ytp-contextmenu")).display === "block"), false);
await p.close();
// A-B repeat on: toggle still works
p = await open(YT, { abOn: true }); await mid(p); check("yt A-B on: 1x -> 2x", await rate(p), 2); await mid(p); check("yt A-B on: 2x -> 1x", await rate(p), 1); await p.close();
// generic site, normal and strong mode
for (const strong of [false, true]) {
  p = await open(NI, { sites: [{ domain: "nicomock.test", strong }] }, strong);
  const tag = strong ? "strong" : "generic";
  const real = () => strong ? osd(p).then((t) => parseFloat(t)) : rate(p);
  await mid(p); check(`${tag}: 1x -> 2x`, [await real(), await osd(p)], [2, "2x"]);
  if (strong) { check("strong: page still sees 1x while overridden", await p.evaluate(() => v.playbackRate), 1);
    const a = await p.evaluate(() => v.currentTime); await p.waitForTimeout(1000); const b = await p.evaluate(() => v.currentTime);
    check("strong: media advances ~2x", Math.abs(b - a - 2) < 0.3, true); }
  await mid(p); check(`${tag}: 2x -> 1x`, [await real(), await osd(p)], [1, "1x"]);
  await setR(p, 1.5); await mid(p); check(`${tag}: 1.5x -> 1x`, await real(), 1);
  await p.close();
}
// ---- popup ----
async function popup(store, lang = "ja") {
  const page = await browser.newPage({ viewport: { width: 320, height: 800 }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.addInitScript({ content: "window.__initialStore=" + JSON.stringify(Object.assign({ uiLang: lang }, store)) + ";" + stub +
    `;{const st=chrome.storage.local,g=st.get,s=st.set;window.__store={};g(null,(d)=>Object.assign(__store,d));st.set=(o)=>{Object.assign(__store,o);return s(o)};}chrome.permissions={request:async()=>true,remove:async()=>true};chrome.tabs={query:async()=>[{id:7,url:'https://www.youtube.com/watch/v=x'}],sendMessage:async()=>({ok:true,rate:1})};` });
  await page.goto("file://" + process.cwd() + "/../src/popup.html"); await page.waitForTimeout(300);
  return page;
}
const store = (p) => p.evaluate(() => JSON.parse(JSON.stringify(__store)));
const typ = async (p, v) => { await p.fill("#middleRate", v); await p.press("#middleRate", "Enter"); await p.waitForTimeout(60); return [await p.inputValue("#middleRate"), (await store(p)).middleRate]; };
let q = await popup({});
check("popup fresh: shows default 2", await q.inputValue("#middleRate"), "2");
check("popup fresh ja label", await q.evaluate(() => document.getElementById("middleRate").parentElement.textContent.replace(/\s+/g, " ").trim()), "1倍速のときは倍速にする");
check("popup fresh: below middleReset, indented", await q.evaluate(() => { const a = document.getElementById("middleReset").getBoundingClientRect(), r = document.getElementById("middleRate").closest(".row"); return r.getBoundingClientRect().top > a.bottom && r.classList.contains("sub") && r.scrollWidth <= r.clientWidth; }), true);
check("popup: 1.5 saved", await typ(q, "1.5"), ["1.5", 1.5]);
check("popup: comma 1,75 -> 1.75", await typ(q, "1,75"), ["1.75", 1.75]);
check("popup: 1 allowed", await typ(q, "1"), ["1", 1]);
check("popup: 0.1 allowed", await typ(q, "0.1"), ["0.1", 0.1]);
check("popup: 16 allowed", await typ(q, "16"), ["16", 16]);
check("popup: 3 decimals rounded", await typ(q, "1.256"), ["1.26", 1.26]);
for (const bad of ["0", "20", "abc", ""]) check(`popup: invalid '${bad}' keeps saved`, await typ(q, bad), ["1.26", 1.26]);
await q.close();
q = await popup({}, "en");
check("popup en label", await q.evaluate(() => document.getElementById("middleRate").parentElement.textContent.replace(/\s+/g, " ").trim()), "If already 1x, switch tox");
await q.close();
// existing user with saved settings, no middleRate: default shown, saved values untouched, nothing written
q = await popup({ speedStep: 0.5, swapButtons: true, seekFwd: 5, middleReset: true, presets: [1, 1.5, 2] });
check("popup existing user: default 2 shown", await q.inputValue("#middleRate"), "2");
check("popup existing user: saved settings preserved", await store(q), { uiLang: "ja", speedStep: 0.5, swapButtons: true, seekFwd: 5, middleReset: true, presets: [1, 1.5, 2] });
check("popup existing user: step shown", await q.inputValue("#speedStep"), "0.5");
await q.close();
q = await popup({ middleRate: 1.75 });
check("popup: saved middleRate shown", await q.inputValue("#middleRate"), "1.75");
await q.close();
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
