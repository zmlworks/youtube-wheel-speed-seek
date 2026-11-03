import { firefox } from "playwright";
import fs from "fs";
import { execSync } from "child_process";
const stub = fs.readFileSync("./stub.js", "utf8");
const browser = await firefox.launch({ headless: true });
const files = [];
for (const lang of ["ja", "en"]) {
  const page = await browser.newPage({ viewport: { width: 300, height: 560 }, deviceScaleFactor: 2 });
  await page.addInitScript({ content: "window.__initialStore={uiLang:'" + lang + "'};" + stub +
    ";chrome.permissions={request:async()=>true,remove:async()=>true};chrome.tabs={query:async()=>[{id:7,url:'https://www.youtube.com/watch?v=x'}],sendMessage:async()=>({ok:true,rate:1})};" });
  await page.goto("file://" + process.cwd() + "/../src/popup.html"); await page.waitForTimeout(400);
  const h = await page.evaluate(() => { const r = document.getElementById("seekFwd").closest(".row"); const a = document.getElementById("seekBack").getBoundingClientRect(), b = document.getElementById("invertSeek").getBoundingClientRect(); return { rowH: r.getBoundingClientRect().height, sameLine: Math.abs(a.top + a.height/2 - b.top - b.height/2) < 4, overflow: r.scrollWidth > r.clientWidth, text: r.textContent }; });
  console.log(lang, JSON.stringify(h));
  const f = `/tmp/p-${lang}.png`; await page.screenshot({ path: f, fullPage: true }); files.push(f);
}
await browser.close();
