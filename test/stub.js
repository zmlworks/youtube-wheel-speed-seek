// Minimal chrome.* stub for the Playwright page tests (content.js runs in the page here).
// window.__initialStore = initial storage.local contents; window.__storageChange(changes) fires onChanged.
(() => {
  const data = Object.assign({}, window.__initialStore || {}), ls = [];
  const fire = (c) => ls.forEach((f) => f(c, "local"));
  window.__storageChange = (c) => { for (const k in c) { if (c[k].newValue === undefined) delete data[k]; else data[k] = c[k].newValue; } fire(c); };
  window.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = JSON.parse(JSON.stringify(data)); cb ? setTimeout(() => cb(r), 0) : 0; return Promise.resolve(r); },
        set: (o) => { const c = {}; for (const k in o) { c[k] = { oldValue: data[k], newValue: o[k] }; data[k] = o[k]; } fire(c); return Promise.resolve(); },
        onChanged: { addListener: (f) => ls.push((c) => f(c)) },
      },
      onChanged: { addListener: (f) => ls.push(f) },
    },
    runtime: { onMessage: { addListener: (f) => { window.__onMessage = f; } } },
    i18n: { getUILanguage: () => "ja" },
  };
})();
