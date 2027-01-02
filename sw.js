/*  Hakli AFD — offline app shell (service worker)
 *  ------------------------------------------------------------------
 *  WHY: in the field (Khor Kharfot, the jebel) there is often no signal. The
 *  recorder already keeps every take in IndexedDB and uploads when it can — but
 *  without this file the PAGE itself won't open offline, so none of that helps.
 *  This makes the pages open from the phone once they've been visited online.
 *
 *  POLICY — chosen so it can never serve stale code to someone WITH signal:
 *   • Pages (navigations): NETWORK-FIRST. Online → always the live page (and the
 *     cached copy is refreshed). Only when the network fails or stalls past
 *     NAV_TIMEOUT_MS does the last cached copy open instead.
 *   • Same-origin files with a ?v= stamp: cache-first. The stamp changes every
 *     publish (sync-stamp.sh), so a stamped URL's bytes never change — safe to
 *     reuse.
 *   • ONE VERSION (2027-01-02): when a page arrives from a new publish, every kept
 *     page and the files it names are fetched again in the background
 *     (refreshShell). Older files go only once the whole new set is in. Before
 *     this, opening the dictionary threw away the files an older kept recorder
 *     needed: it then opened with the wrong code, or offline with none.
 *   • Other same-origin files (icons, images): network-first, cache fallback.
 *   • Firebase SDK (www.gstatic.com/firebasejs/<version>/…) and Google Fonts:
 *     cache-first — versioned, immutable URLs.
 *   • EVERYTHING ELSE passes straight through, untouched: Firestore, Storage
 *     audio, Auth, the afd-embed matcher, any non-GET request. Data is never
 *     cached here; this file only holds the app's own code and chrome.
 *
 *  KILL SWITCH: if this ever misbehaves, replace the body of this file with
 *      self.addEventListener("install",()=>self.skipWaiting());
 *      self.addEventListener("activate",e=>e.waitUntil((async()=>{
 *        for(const k of await caches.keys()) await caches.delete(k);
 *        await self.registration.unregister(); })()));
 *  and publish. Browsers re-check sw.js on every visit (it is never served from
 *  the HTTP cache for update checks), so phones pick the kill switch up on their
 *  next online visit.
 */
const CACHE = "afd-shell-v1";
const NAV_TIMEOUT_MS = 4000;
// Opened once at install so a phone that visited any page can open these offline.
// help.html may not be published yet: each file is fetched on its own, so a
// missing one is skipped, not fatal.
const CORE = ["./", "index.html", "recorder.html", "add.html", "welcome.html",
              "help.html", "about.html", "howto.html", "hakli-welcome-walkthrough.html",
              "img/azeeb-coin.png",
              "manifest.webmanifest", "favicon.svg"];

self.addEventListener("install", (e) => {
  // Best-effort: whatever can't be fetched now is tried again on the next visit.
  e.waitUntil(refreshShell().catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    // afd-voices-v1 holds voices kept for playing without signal (afd-voices.js) —
    // the page manages it (limits, low-space, Help's "Remove"); never cleared here
    for (const k of await caches.keys()) if (k !== CACHE && k !== "afd-voices-v1") await caches.delete(k);
    await self.clients.claim();
  })());
});

function isImmutableExternal(url) {
  return (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/"))
      || url.hostname === "fonts.gstatic.com"
      || url.hostname === "fonts.googleapis.com";
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || req.headers.has("range")) return;   // pass through
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  if (req.mode === "navigate" && sameOrigin) { e.respondWith(navigate(e)); return; }
  if (sameOrigin && url.searchParams.has("v")) { e.respondWith(cacheFirst(req)); return; }
  if (sameOrigin && !url.pathname.endsWith("sw.js")) { e.respondWith(networkFirst(req)); return; }
  if (isImmutableExternal(url)) { e.respondWith(cacheFirst(req)); return; }
  // anything else: not ours — let the browser handle it normally
});

async function navigate(e) {
  const req = e.request;
  const c = await caches.open(CACHE);
  // cache:"no-cache" = always ask the server (a cheap 304 when nothing changed).
  // A plain fetch() honours the HTTP cache, and GitHub Pages lets a page be
  // reused for 10 minutes — so just after a publish one page could load the new
  // build while another still showed the old one.
  let fresh = null;
  const net = fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then(async (r) => {
    if (r && r.ok) fresh = r.clone();
    return r;
  });
  // kept after we answer, with the files it names; then the other pages follow
  e.waitUntil(net.then(async () => {
    if (!fresh) return;
    const html = await fresh.clone().text(), stamp = stampOf(html);
    await keepFiles(c, html, req.url, new Set());
    await c.put(stripQuery(req.url), fresh);                       // one copy per page, ignoring ?query/#hash
    const kept = await c.match(markURL());
    if (stamp && !(kept && await kept.text() === stamp)) await refreshShell();
  }).catch(() => {}));
  const timeout = new Promise((res) => setTimeout(() => res(null), NAV_TIMEOUT_MS));
  try {
    const r = await Promise.race([net, timeout]);
    if (r) return r;
  } catch (_) { /* offline — fall through to cache */ }
  const cached = await c.match(stripQuery(req.url))
              || await c.match(new URL("./", self.registration.scope).href);
  if (cached) return cached;
  return net;                                                      // nothing cached: wait on the network after all
}

async function cacheFirst(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r && (r.ok || r.type === "opaque")) {
    await c.put(req, r.clone());
  }
  return r;
}

async function networkFirst(req) {
  const c = await caches.open(CACHE);
  try {
    const r = await fetch(req);
    if (r && r.ok) await c.put(req, r.clone());
    return r;
  } catch (err) {
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

/* ---- one version of everything kept ------------------------------------- */
const STAMPED = /["'(]([\w.\/-]+\?v=(b\w+))["')]/g;                // "afd-core.js?v=b0102i"
const stampOf = (text) => (text.match(/\?v=(b\w+)/) || [])[1] || "";
const markURL = () => new URL("__shell-stamp", self.registration.scope).href;   // which version is kept whole

let refreshing = null;
function refreshShell() { return refreshing || (refreshing = refreshAll().finally(() => { refreshing = null; })); }

async function refreshAll() {
  const c = await caches.open(CACHE), scope = self.registration.scope;
  const first = await fetch(scope, { cache: "no-cache" });
  if (!first.ok) throw new Error("shell " + first.status);
  const stamp = stampOf(await first.text());
  // the core pages, and any other page this phone has opened
  const pages = new Set(CORE.map((u) => new URL(u, scope).href));
  for (const k of await c.keys()) if (/(\/|\.html)$/.test(new URL(k.url).pathname) && k.url.startsWith(scope)) pages.add(stripQuery(k.url));
  const seen = new Set();
  const done = await Promise.all([...pages].map((u) => keepPage(c, u, stamp, seen).catch(() => false)));
  if (!stamp || done.includes(false)) return;                      // not whole yet: the older files stay
  for (const k of await c.keys()) {
    const v = new URL(k.url).searchParams.get("v");
    if (v && k.url.startsWith(scope) && v !== stamp) await c.delete(k);
  }
  await c.put(markURL(), new Response(stamp));
}

// A page is kept only after every file it names, so a kept page always opens.
async function keepPage(c, href, stamp, seen) {
  const r = await fetch(href, { cache: "no-cache", credentials: "same-origin" });
  if (r.status === 404) return true;                               // not published (or no longer)
  if (!r.ok) return false;
  if (/\.html$|\/$/.test(new URL(href).pathname)) {
    const html = await r.clone().text(), v = stampOf(html);
    if (v && v !== stamp) return false;                            // a publish is still arriving
    await keepFiles(c, html, href, seen);
  }
  await c.put(href, r);
  return true;
}

// The ?v= files a page or script names, and the ones those name in turn.
async function keepFiles(c, text, base, seen) {
  const urls = [...text.matchAll(STAMPED)].map((m) => new URL(m[1], base).href);
  await Promise.all([...new Set(urls)].map(async (u) => {
    if (!u.startsWith(self.registration.scope)) return;
    let r = await c.match(u);
    if (!r) {
      r = await fetch(u);
      if (r.status === 404) return;
      if (!r.ok) throw new Error(u + " " + r.status);
      await c.put(u, r.clone());
    }
    if (seen.has(u)) return;
    seen.add(u);
    if (/\.js$/.test(new URL(u).pathname)) await keepFiles(c, await r.text(), u, seen);
  }));
}

function stripQuery(href) { const u = new URL(href); u.search = ""; u.hash = ""; return u.href; }
