"use strict";
// Keeps dynamically registered content scripts in sync with the whitelist in storage.
const api = typeof browser !== "undefined" ? browser : chrome;
const PREFIX = "ytwc-";
const originsFor = (d) => ["*://" + d + "/*", "*://*." + d + "/*"];
const idOf = (kind, d) => PREFIX + kind + "-" + d;

async function sync() {
  const { sites = [] } = await api.storage.local.get("sites");
  const have = (await api.scripting.getRegisteredContentScripts()).map((s) => s.id).filter((id) => id.startsWith(PREFIX));
  if (have.length) await api.scripting.unregisterContentScripts({ ids: have });
  const regs = [];
  for (const s of sites) {
    if (!s || !s.domain || /(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(s.domain)) continue;
    const origins = originsFor(s.domain);
    if (!(await api.permissions.contains({ origins }))) continue;
    regs.push({ id: idOf("gen", s.domain), matches: origins, js: ["content.js"], runAt: "document_start", allFrames: true, persistAcrossSessions: true });
    if (s.strong) regs.push({ id: idOf("main", s.domain), matches: origins, js: ["main.js"], runAt: "document_start", allFrames: true, world: "MAIN", persistAcrossSessions: true });
  }
  for (const r of regs) {
    try { await api.scripting.registerContentScripts([r]); } catch (e) { console.warn("ytwc register failed", r.id, e); }
  }
  return regs.map((r) => r.id);
}
let chain = Promise.resolve();
const queue = () => (chain = chain.then(sync, sync));
api.storage.onChanged.addListener((c, area) => { if (area === "local" && c.sites) queue(); });
api.permissions.onRemoved && api.permissions.onRemoved.addListener(queue);
api.runtime.onStartup.addListener(queue);
// 1.6.2 settings migration (cfgVer 2): the default button mapping was swapped (left = seek, right = speed).
//  - swapButtons is reset to false: old "off" users get the new default; old "on" users already had
//    left = seek, which is now the default, so their behavior is unchanged.
//  - seekSec (one value) -> seekFwd / seekBack: a customized value (not the old default 5) is kept for
//    both directions; otherwise the new defaults +2 / -3 apply.
//  - A-B repeat: an explicitly saved abOn is kept; untouched (unsaved) users get the new default (off).
async function migrate() {
  const s = await api.storage.local.get(null);
  if (Number(s.cfgVer) >= 2) return;
  const upd = { cfgVer: 2, swapButtons: false };
  const old = Number(s.seekSec);
  if (s.seekSec !== undefined && isFinite(old) && old > 0 && old !== 5 && s.seekFwd === undefined) { upd.seekFwd = old; upd.seekBack = old; }
  await api.storage.local.set(upd);
  if (s.seekSec !== undefined) await api.storage.local.remove("seekSec");
}
api.runtime.onInstalled.addListener(() => { migrate().catch((e) => console.warn("ytwc migrate failed", e)); queue(); });
if (typeof module !== "undefined") module.exports = { sync };
