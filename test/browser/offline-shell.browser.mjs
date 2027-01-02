// 2027-01-02: a phone opened a six-week-old recorder beside that day's shared code.
// The offline copies (sw.js) must always be one published version, all of it.
// A small server of its own plays GitHub Pages: after a publish every ?v= URL,
// old or new, gives the new file. down = no signal; slow = pages stall.
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import { ROOT, launch, ok, scenario, finish } from "./lib.mjs";

let ver = "b0001a", down = false, slow = false, broken = "";
const TYPES = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".svg":"image/svg+xml", ".webmanifest":"application/manifest+json" };
const srv = http.createServer((q, r) => {
  if(down) return q.socket.destroy();
  let p = new URL(q.url, "http://x").pathname; if(p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p);
  if(p === broken || !f.startsWith(ROOT) || !fs.existsSync(f)){ r.writeHead(p === broken ? 503 : 404); return r.end(); }
  let b = fs.readFileSync(f);
  if(/\.(html|js|css)$/.test(p) && p !== "/sw.js") b = b.toString().replace(/\?v=b\w+/g, "?v=" + ver).replace(/(const BUILD *= *)"[^"]+"/, `$1"${ver}"`);
  if(p === "/afd-core.js") b += `\nwindow.__core = "${ver}";`;
  const send = () => { r.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream", "cache-control":"no-store" }); r.end(b); };
  slow && p.endsWith(".html") ? setTimeout(send, 6000) : send();
});
await new Promise(res => srv.listen(0, "127.0.0.1", res));
const url = "http://127.0.0.1:" + srv.address().port;
const browser = await launch();
const ctx = await browser.newContext();
await ctx.route(u => u.hostname !== "127.0.0.1", r => r.abort());
const page = await ctx.newPage();
const go = async p => { await page.goto(url + p, { waitUntil:"load" }).catch(() => {}); return seen(); };
const seen = () => page.evaluate(() => ({ page: (document.documentElement.outerHTML.match(/\?v=(b\w+)/) || [])[1], core: window.__core })).catch(e => ({ err: String(e) }));
const cached = () => page.evaluate(async () => { const c = await caches.open("afd-shell-v1"); const v = {};
  for(const k of await c.keys()){ const s = new URL(k.url).searchParams.get("v"); if(s) v[s] = (v[s] || 0) + 1; } return v; });
// wait until only `want` is kept (the copies are made in the background)
const settle = async want => { for(let i = 0; i < 40; i++){ const v = await cached();
  const whole = await page.evaluate(async () => { const m = await (await caches.open("afd-shell-v1")).match("/__shell-stamp"); return m && m.text(); });
  if(whole === want && Object.keys(v).join() === want) return true; await page.waitForTimeout(150); } return false; };
const same = (s, v) => s.page === v && s.core === v;

await scenario("the kept copies are one version", async () => {
  await go("/index.html"); await page.evaluate(() => navigator.serviceWorker.ready); ok("the first visit keeps a whole set", await settle("b0001a"), JSON.stringify(await cached()));
  down = true;
  ok("a recorder never opened before works without signal", same(await go("/recorder.html"), "b0001a"), JSON.stringify(await seen()));
  down = false; ver = "b0002a";
  await go("/index.html");                       // only the dictionary is opened after a publish
  ok("a publish: every kept file moves to the new version", await settle("b0002a"), JSON.stringify(await cached()));
  down = true;
  ok("then the recorder, without signal, is the new one and whole", same(await go("/recorder.html"), "b0002a"), JSON.stringify(await seen()));
  down = false; slow = true;
  ok("and on a stalled signal too", same(await go("/recorder.html"), "b0002a"), JSON.stringify(await seen()));
  slow = false;
});

await scenario("a publish that only half arrives keeps the old version whole", async () => {
  ver = "b0003a"; broken = "/afd-upload.js";
  await go("/index.html"); await page.waitForTimeout(1500);
  down = true;
  ok("the old recorder still opens with its own code", same(await go("/recorder.html"), "b0002a"), JSON.stringify(await seen()));
  down = false; broken = "";
  await go("/index.html");
  ok("the next visit finishes it", await settle("b0003a"), JSON.stringify(await cached()));
});

await browser.close(); srv.close();
finish();
