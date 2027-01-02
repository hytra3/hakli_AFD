/*  Browser tests — the harness
 *  ------------------------------------------------------------------
 *  Opens the app's real pages in headless Chromium at phone size and walks
 *  them the way a person would: hold the mic, press Back, tap a slot.
 *
 *  Nothing here touches the live project:
 *    · the pages are served from this checkout over localhost;
 *    · Firebase (the four gstatic modules the pages import) is replaced by
 *      small in-memory stand-ins, seeded per test;
 *    · the matcher (the Cloud Run /search call) is answered by the test —
 *      a result, an error, a dropped connection, or no answer at all;
 *    · the microphone is Chromium's fake device;
 *    · every other outside request is blocked.
 *
 *  GitHub runs these on every pull request. To run them yourself (optional —
 *  needs an OS the pinned playwright-core has a Chromium for; Ubuntu 26.04 is
 *  not one as of 1.56.0):
 *         cd test && npm install && npx playwright-core install chromium
 *         npm run test:browser
 *  One file:           node browser/run.mjs search
 *  Keep screenshots:   AFD_SHOTS=/tmp/shots npm run test:browser
 *  Another Chromium:   AFD_CHROMIUM=/path/to/chrome npm run test:browser
 *  Another checkout:   AFD_ROOT=/path/to/older/build npm run test:browser
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

// the checkout under test: this repo, or another one (AFD_ROOT=/path — e.g. an older build, to see a check fail)
export const ROOT  = process.env.AFD_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SHOTS = process.env.AFD_SHOTS || null;

const MIME = { ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".svg":"image/svg+xml", ".png":"image/png", ".ico":"image/x-icon", ".webmanifest":"application/manifest+json", ".json":"application/json" };

export function serve(root, transform){
  return new Promise(res=>{
    const srv = http.createServer((req, rsp)=>{
      let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
      if(p.endsWith("/")) p += "index.html";
      const f = path.join(root, p);
      if(!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ rsp.writeHead(404); rsp.end("404"); return; }
      let body = fs.readFileSync(f);
      if(transform){ const t = transform(p, body); if(t!==undefined) body = t; }
      rsp.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream", "cache-control":"no-store" });
      rsp.end(body);
    });
    srv.listen(0, "127.0.0.1", ()=>res({ url:`http://127.0.0.1:${srv.address().port}`, close:()=>srv.close() }));
  });
}

const STUB = {
"firebase-app.js": `export function initializeApp(c){ return { options:c }; }`,
"firebase-app-check.js": `
const AC = (globalThis.__AC = globalThis.__AC || { inits:0 });
export class ReCaptchaEnterpriseProvider{ constructor(k){ this.k = k; } }
export function initializeAppCheck(app, o){ AC.inits++; AC.key = o.provider.k; return { app }; }
export async function getToken(){ return { token:"ac-test-token" }; }`,
"firebase-firestore.js": `
const FS = (globalThis.__FS = globalThis.__FS || {});
const LOG = (globalThis.__FSLOG = globalThis.__FSLOG || []);
let auto = 0;
function mk(a, p){ const base = (a && a.__p) ? a.__p.slice() : []; return base.concat(p.map(String)); }
export function getFirestore(){ return {}; }
export function initializeFirestore(app, opts){ globalThis.__FS_CACHE = !!(opts && opts.localCache); return {}; }
export function persistentLocalCache(o){ return { kind:"persistent", ...(o||{}) }; }
export function persistentMultipleTabManager(){ return { kind:"multi-tab" }; }
export function collection(a, ...p){ return { __p: mk(a,p), type:"collection" }; }
export function doc(a, ...p){ let pp = mk(a,p); if(pp.length % 2) pp.push("auto"+(++auto));
  const self = { __p:pp, id:pp[pp.length-1], path:pp.join("/"), type:"document" };
  Object.defineProperty(self, "parent", { get(){ const cp=pp.slice(0,-1); return { __p:cp, id:cp[cp.length-1],
    get parent(){ return cp.length>1 ? doc({}, ...cp.slice(0,-1)) : null; } }; } });
  return self; }
export function collectionGroup(a, id){ return { __p:[], __group:String(id), type:"collection" }; }
export function where(f,op,v){ return { k:"where", f, op, v }; }
export function limit(n){ return { k:"limit", n }; }
export function orderBy(f, dir){ return { k:"orderBy", f, dir: dir || "asc" }; }
export function startAfter(snap){ return { k:"startAfter", id: snap && snap.id }; }
export function query(c, ...cons){ return { __p:c.__p, __group:c.__group, cons }; }
function snap(ref){ const d = FS[ref.path]; return { id:ref.id, ref, exists:()=>d!==undefined, data:()=>d && JSON.parse(JSON.stringify(d), revive) }; }
function revive(k, v){ return (v && typeof v==="object" && "__ts" in v) ? { toMillis:()=>v.__ts, toDate:()=>new Date(v.__ts), seconds:Math.floor(v.__ts/1000) } : v; }
export async function getDoc(ref){ LOG.push("get "+ref.path); if(globalThis.__FS_FAIL){ const e=new Error("unavailable"); e.code="unavailable"; throw e; } return snap(ref); }
export async function getDocs(q){ const pre = q.__p.join("/") + "/"; LOG.push("list "+pre); if(globalThis.__FS_DELAY) await new Promise(r=>setTimeout(r, globalThis.__FS_DELAY)); if(globalThis.__FS_FAIL){ const e=new Error("unavailable"); e.code="unavailable"; throw e; }
  // a test can play "the rules refuse this query" (__FS_DENY(q) → true)
  if(globalThis.__FS_DENY && globalThis.__FS_DENY(q)){ const e=new Error("Missing or insufficient permissions."); e.code="permission-denied"; throw e; }
  let docs = (q.__group
    ? Object.keys(FS).filter(k=>{ const s=k.split("/"); return s.length%2===0 && s[s.length-2]===q.__group; })
    : Object.keys(FS).filter(k=>k.startsWith(pre) && !k.slice(pre.length).includes("/"))).map(k=>snap(doc({}, ...k.split("/"))));
  let lim = Infinity, after = null, ord = null;
  for(const c of (q.cons||[])){
    if(c.k==="limit") lim = c.n;
    if(c.k==="startAfter") after = c.id;
    if(c.k==="orderBy") ord = c;
    if(c.k==="where"){ docs = docs.filter(d=>{ const x=String(c.f).split(".").reduce((o,k)=> o==null ? undefined : o[k], d.data()||{});
      return c.op==="==" ? x===c.v : c.op==="in" ? c.v.includes(x) : c.op==="!=" ? x!==c.v : true; }); }
  }
  if(ord){
    // a test can play "the composite index isn't built yet" (__FS_NOINDEX)
    if(globalThis.__FS_NOINDEX){ const e=new Error("The query requires an index."); e.code="failed-precondition"; throw e; }
    const val = (d)=>{ const x=(d.data()||{})[ord.f]; return (x && typeof x.toMillis==="function") ? x.toMillis() : x; };
    docs = docs.filter(d=> val(d) !== undefined);          // Firestore leaves out docs without the field
    docs.sort((a,b)=>{ const x=val(a), y=val(b); const r = x<y ? -1 : x>y ? 1 : 0; return ord.dir==="desc" ? -r : r; });
  }
  if(after != null){ const i = docs.findIndex(d=>d.id===after); docs = i<0 ? [] : docs.slice(i+1); }
  docs = docs.slice(0, lim);
  return { docs, empty:!docs.length, size:docs.length, forEach:(f)=>docs.forEach(f) }; }
// arrayUnion(…elems) is a sentinel resolved at write time against the stored
// array (append, de-duped by value) — mirrors Firestore's FieldValue transform.
export function arrayUnion(...elems){ return { __arrayUnion: elems }; }
function resolveUnions(prev, data){ const out = {};
  for(const k in data){ const v = data[k];
    if(v && typeof v==="object" && Array.isArray(v.__arrayUnion)){
      const cur = (prev && Array.isArray(prev[k])) ? prev[k].slice() : [];
      for(const el of v.__arrayUnion) if(!cur.some(x=> JSON.stringify(x)===JSON.stringify(el))) cur.push(el);
      out[k] = cur;
    } else out[k] = v; }
  return out; }
export async function setDoc(ref, data, o){ LOG.push("set "+ref.path); const prev = FS[ref.path]; const d = resolveUnions(prev, data); FS[ref.path] = (o&&o.merge) ? Object.assign({}, prev, d) : d; }
export async function updateDoc(ref, data){ LOG.push("update "+ref.path); if(globalThis.__FS_DENY_UPDATE){ const e=new Error("Missing or insufficient permissions."); e.code="permission-denied"; throw e; } const prev = FS[ref.path]; const next = Object.assign({}, prev), flat = resolveUnions(prev, data);
  // "a.b": one key inside a map field, the rest of the map kept
  for(const k in flat){ const i = k.indexOf("."); if(i<0){ next[k] = flat[k]; continue; }
    const a = k.slice(0,i), b = k.slice(i+1); next[a] = Object.assign({}, next[a]); if(flat[k]===undefined) delete next[a][b]; else next[a][b] = flat[k]; }
  FS[ref.path] = next; }
export async function addDoc(col, data){ const r = doc(col); FS[r.path]=data; return r; }
export async function deleteDoc(ref){ delete FS[ref.path]; }
// a batch applies its writes in order on commit (reports: report + hold, afd-flag.js)
export function writeBatch(){ const ops=[]; return {
  set(r,d,o){ ops.push(()=>setDoc(r,d,o)); return this; }, update(r,d){ ops.push(()=>updateDoc(r,d)); return this; },
  delete(r){ ops.push(()=>deleteDoc(r)); return this; }, async commit(){ LOG.push("batch"); for(const f of ops) await f(); } }; }
export function serverTimestamp(){ return { __ts: Date.now() }; }
export function deleteField(){ return undefined; }
export class Timestamp{ constructor(ms){ this.ms=ms; } toMillis(){ return this.ms; } toDate(){ return new Date(this.ms); }
  static now(){ return new Timestamp(Date.now()); } static fromMillis(ms){ return new Timestamp(ms); } static fromDate(d){ return new Timestamp(+d); } }
`,
"firebase-storage.js": `
const URLS = (globalThis.__URLS = globalThis.__URLS || {});
export function getStorage(){ return {}; }
export function ref(s, p){ return { fullPath:p, name:String(p).split("/").pop() }; }
export async function getDownloadURL(r){ if(navigator.onLine===false){ const e=new Error("Max retry time for operation exceeded"); e.code="storage/retry-limit-exceeded"; throw e; } if(URLS[r.fullPath]) return URLS[r.fullPath]; const e=new Error("storage/object-not-found"); e.code="storage/object-not-found"; throw e; }
export async function uploadBytes(r, b, m){ if(globalThis.__UPLOAD_DELAY) await new Promise(x=>setTimeout(x, globalThis.__UPLOAD_DELAY));   // a real network takes a while
  URLS[r.fullPath] = "data:audio/wav;base64,"; return { ref:r, metadata:m||{} }; }
export async function getMetadata(r){ if(URLS[r.fullPath]) return { fullPath:r.fullPath, customMetadata:{} }; const e=new Error("storage/object-not-found"); e.code="storage/object-not-found"; throw e; }
export async function deleteObject(r){ delete URLS[r.fullPath]; }
`,
"firebase-auth.js": `
const subs = new Set(); const A = { currentUser: globalThis.__USER || null };
function emit(){ for(const f of subs) try{ f(A.currentUser); }catch(e){ console.error(e); } }
globalThis.__setUser = (u)=>{ A.currentUser = u; emit(); };
globalThis.__currentUid = ()=> (A.currentUser||{}).uid;
export function getAuth(){ return A; }
export function onAuthStateChanged(a, cb){ subs.add(cb); setTimeout(()=>cb(A.currentUser), 0); return ()=>subs.delete(cb); }
const FAKE = { uid:"uTest1", isAnonymous:false, displayName:"Test Steward", email:"test@example.com", phoneNumber:null };
export class GoogleAuthProvider{}
export class RecaptchaVerifier{ constructor(){ } render(){ return Promise.resolve(0); } clear(){} verify(){ return Promise.resolve("x"); } }
export async function signInWithPopup(){ A.currentUser = FAKE; emit(); return { user:FAKE }; }
export async function signInAnonymously(){ A.currentUser = { uid:"uAnon", isAnonymous:true }; emit(); return { user:A.currentUser }; }
export async function signInWithEmailAndPassword(){ A.currentUser = FAKE; emit(); return { user:FAKE }; }
export async function createUserWithEmailAndPassword(){ A.currentUser = FAKE; emit(); return { user:FAKE }; }
export async function signInWithPhoneNumber(){ return { confirm: async ()=>{ A.currentUser = FAKE; emit(); return { user:FAKE }; } }; }
export function isSignInWithEmailLink(){ return false; }
export async function sendSignInLinkToEmail(){}
export async function signInWithEmailLink(){ A.currentUser = FAKE; emit(); return { user:FAKE }; }
export async function signOut(){ A.currentUser = null; emit(); }
`,
};

// The microphone plays fixtures/mic.wav: a steady 440 Hz tone at half scale, so
// every take is heard and none clips. Chromium's own fake beep clips on some
// takes in newer builds, and the page then (rightly) says "too loud" and hides
// Next (11-08).
const MIC_WAV = fileURLToPath(new URL("./fixtures/mic.wav", import.meta.url));
export async function launch(){
  return chromium.launch({ executablePath: process.env.AFD_CHROMIUM || undefined,
    args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--no-sandbox",
          "--use-file-for-fake-audio-capture=" + MIC_WAV] });
}

const OPEN = new Set();   // browser contexts still open — closed when a scenario ends, however it ends

/* matcher: a function (callIndex, url) => {status, body, delay} | "abort" (connection drops) | "hang" (never answers) */
export async function newPage(browser, base, { matcher, fs:fsData, user, init, width=412, height=880 }={}){
  const ctx = await browser.newContext({ viewport:{ width, height }, deviceScaleFactor:1.5, hasTouch:true, isMobile:true,
    permissions:["microphone"], locale:"en-US", serviceWorkers:"block" });
  OPEN.add(ctx); ctx.on("close", ()=>OPEN.delete(ctx));
  const page = await ctx.newPage();
  const state = { calls:[], console:[], errors:[], external:[] };
  page.on("console", m=>state.console.push(`[${m.type()}] ${m.text()}`));
  page.on("pageerror", e=>state.errors.push(String(e && e.stack || e)));
  await ctx.addInitScript(({fsData, user})=>{
    globalThis.__FS = Object.assign({}, fsData||{}); if(user) globalThis.__USER = user;
    try{ if(!sessionStorage.getItem("__t")){ sessionStorage.setItem("__t","1"); } }catch(_){ }
  }, { fsData, user });
  if(init) await ctx.addInitScript(init);
  await ctx.route("**/*", async (route)=>{
    const u = new URL(route.request().url());
    if(u.origin === base) return route.continue();
    if(u.hostname === "www.gstatic.com" && u.pathname.includes("/firebasejs/")){
      const name = u.pathname.split("/").pop();
      if(STUB[name]) return route.fulfill({ status:200, contentType:"text/javascript", body:STUB[name], headers:{ "access-control-allow-origin":"*" } });
    }
    if(u.hostname.endsWith(".run.app")){
      if(route.request().method() === "OPTIONS")      // CORS preflight (the App Check header asks for one)
        return route.fulfill({ status:204, headers:{ "access-control-allow-origin":"*", "access-control-allow-headers":"*", "access-control-allow-methods":"POST, GET" } });
      const i = state.calls.length; state.calls.push({ url:u.pathname+u.search, t:Date.now(), appCheck: route.request().headers()["x-firebase-appcheck"] || null });
      const cors = { "access-control-allow-origin":"*", "access-control-allow-headers":"*" };
      let r = matcher ? await matcher(i, u) : { status:200, body:{ results:[], corpus_n:0 } };
      if(r === "abort") return route.abort("failed");
      if(r === "hang") return;                       // never answer
      if(r.delay) await new Promise(x=>setTimeout(x, r.delay));
      try{ return await route.fulfill({ status:r.status||200, contentType:"application/json", headers:cors, body:JSON.stringify(r.body ?? {}) }); }
      catch(_){ return; }                            // request was aborted meanwhile
    }
    if(u.hostname.startsWith("fonts.")) return route.fulfill({ status:200, contentType:"text/css", body:"" });
    state.external.push(u.href);
    return route.abort("blockedbyclient");
  });
  return { ctx, page, state };
}

/* English lines whose last mark (. ? ! …) is drawn at the wrong end: what happens
   to English set inside this right-to-left page without its own direction. */
export const strayMarks = (page, sel="body")=> page.evaluate((sel)=>{
  const out = [], root = document.querySelector(sel); if(!root) return ["no " + sel];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
  while((n = w.nextNode())){
    if(/^(SCRIPT|STYLE|TEMPLATE)$/.test(n.parentElement.tagName)) continue;
    const x = n.nodeValue, e = x.trimEnd().length;
    if(e < 3 || !/[.?!:)…”]/.test(x[e-1]) || !/[A-Za-z]/.test(x) || /[\u0600-\u06ff]/.test(x)) continue;
    const at = (i)=>{ const g = document.createRange(); g.setStart(n, i); g.setEnd(n, i+1); return g.getBoundingClientRect(); };
    const end = at(e-1), before = at(e-2);
    if(end.width && before.width && Math.abs(end.top-before.top) < 4 && end.left < before.left - .5) out.push(x.trim().slice(0, 80));
  }
  return out; }, sel);

export async function hold(page, sel="#mic", ms=900){
  await page.dispatchEvent(sel, "pointerdown", { pointerId:1, pointerType:"touch", isPrimary:true, bubbles:true });
  await page.waitForTimeout(ms);
  await page.dispatchEvent(sel, "pointerup", { pointerId:1, pointerType:"touch", isPrimary:true, bubbles:true });
}
export const hintText = (page)=> page.evaluate(()=> (document.getElementById("hint")||{}).innerText || "");

/* ---- results ---------------------------------------------------------------
   A test file is a plain script: a list of scenarios, each making one or more
   checks. A scenario that throws (a wait that never came true) counts as one
   failed check and the file carries on with the next. finish() prints the
   tally and sets the exit code; run.mjs runs the files and retries a failing
   file once, since a browser on a busy machine can be a moment late. */
const results = [];
export function ok(name, cond, extra=""){
  results.push({ name, pass: !!cond });
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && extra ? "  — " + String(extra).slice(0, 600) : ""));
}
export async function scenario(name, fn){
  try{ await fn(); }
  catch(e){ ok(name + " (did not finish)", false, String(e && e.message || e).split("\n")[0]); }
  finally{ for(const c of [...OPEN]) await c.close().catch(()=>{}); }
}
export function finish(){
  const bad = results.filter(r => !r.pass).length;
  console.log("\n" + (results.length - bad) + "/" + results.length + " passed");
  process.exitCode = bad ? 1 : 0;
  return bad;
}
export const shot = async (page, name, full=false)=>{ if(SHOTS){ fs.mkdirSync(SHOTS, { recursive:true }); await page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: full }); } };
