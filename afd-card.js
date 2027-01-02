/* afd-card.js — the shared entry card + its audio/waveform/identity primitives.
   Single source of truth for how a dictionary entry is displayed and played,
   used by find.html (browse / search / deep-link) and the recorder.
   SDK-agnostic: the host injects db, storage, live getters for the signed-in
   user and display mode, the recorder URL, and a banner() via initCard().
   AFDCore is read from the global (afd-core.js must load before this module). */
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, collectionGroup, query, where, limit, orderBy, startAfter, getDocs, serverTimestamp, deleteField }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { ref, getDownloadURL, uploadBytes }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
// voices already heard, kept on the phone for playing without signal (10-19)
import { savedUrl, remember, forgetGone } from "./afd-voices.js?v=b0102i";
// reporting a voice or a word (10-26)
import { reportSheet } from "./afd-flag.js?v=b0102i";

let CFG = { db:null, store:null, recorderUrl:"index.html",
            mode:()=>"bridge", user:()=>null, banner:()=>{} };
export function initCard(cfg){ CFG = Object.assign(CFG, cfg); }

let audioEl = new Audio();


const _envCache = new Map();


const FAUNA = {
  camel:'<path d="M4 17c1-4 2-4 3-6 1 3 4 3 6 3l2-3 1 3c2 0 3 1 3 3v2h-2v-1h-2v1h-2v-1H9v1H6v-1c-1 0-2-.5-2-2z"/>',
  ibex:'<path d="M8 6c-2-3-5-3-5-3 3 1 3 3 4 4-2 1-3 3-3 6 0 3 2 5 5 5s5-2 5-5c0-3-1-5-3-6 1-1 1-3 4-4 0 0-3 0-5 3z"/>',
  bird:'<path d="M4 14c3 0 6-2 8-6 1 3 3 4 6 4-1 2-3 4-7 4-3 0-6-1-7-2z"/>',
  fish:'<path d="M3 12c3-4 8-5 12-3 1-1 3-2 5-2-1 2-1 3 0 5-2 0-4-1-5-2-4 2-9 1-12-3z" transform="translate(0,2)"/>',
  gecko:'<path d="M12 3c-2 0-3 2-3 4 0 1 .5 2 1 3-2 1-4 3-4 6 0 2 2 4 4 4l1-2-1-2c-1 0-2-1-2-2 0-2 3-3 4-3s4 1 4 3c0 1-1 2-2 2l-1 2 1 2c2 0 4-2 4-4 0-3-2-5-4-6 .5-1 1-2 1-3 0-2-1-4-3-4z"/>',
  frog:'<path d="M5 9c0-2 1-3 2-3 0 1 0 2 1 2h8c1 0 1-1 1-2 1 0 2 1 2 3 0 1-1 2-2 2 1 1 2 3 2 5H5c0-2 1-4 2-5-1 0-2-1-2-2z"/>'
};


const FAUNA_KEYS = Object.keys(FAUNA);


function hashInt(s){ let h=2166136261>>>0; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619); } return h>>>0; }

function escapeHtml(s){ return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
// A word's photo in its box (10-16). Lazy: the list has a box per word, and
// without it opening the dictionary downloads every photo, down the page too.
// Escaped even though the rules pin the URL: it lands in innerHTML.
function thumbImg(url){ return `<img src="${escapeHtml(url)}" alt="" loading="lazy" decoding="async">`; }
// The picture a card shows: a photo set on the word (a contributor's, or a
// steward's — 11-08) wins; else a picture that ships with the app for a seeded
// word (afd-words.js img:, e.g. the fig, which has no emoji of its own).
function faceImage(mt){ return (mt && (mt.image || mt.defaultImage)) || ""; }
// Photo framing + square JPEG (EXIF-stripped) live in AFDCore.pickSquare.

function downsampleEnv(frames, n){
  n=n||48; if(!frames||!frames.length) return [];
  const mx=Math.max.apply(null,frames)||1e-9, out=[];
  if(frames.length<=n){ for(const f of frames) out.push(+(f/mx).toFixed(2)); return out; }
  const bin=frames.length/n;
  for(let i=0;i<n;i++){ let pk=0; const s=Math.floor(i*bin),e=Math.floor((i+1)*bin);
    for(let j=s;j<e;j++) if(frames[j]>pk) pk=frames[j]; out.push(+(pk/mx).toFixed(2)); }
  return out;
}

function boxBars(env, n){
  n=n||26; const src=env||[], step=src.length? src.length/n : 0; let bars="";
  for(let i=0;i<n;i++){
    const v = src.length ? src[Math.min(src.length-1, Math.floor(i*step))] : 0;
    const h=Math.max(9, v*100), slot=100/n, w=(slot*0.62).toFixed(2),
          x=(i*slot + slot*0.19).toFixed(2), y=((100-h)/2).toFixed(2);
    bars+=`<rect x="${x}" y="${y}" width="${w}" height="${h.toFixed(2)}"/>`;
  }
  return bars;
}

function domainColor(seed){ const h=hashInt(String(seed)); return `hsl(${h%360} 34% 34%)`; }

function faunaAvatar(seed){
  const h = hashInt(String(seed));
  const hue = h % 360;
  const key = FAUNA_KEYS[h % FAUNA_KEYS.length];
  const bg = `hsl(${hue} 42% 46%)`;
  return { bg, svg:`<svg viewBox="0 0 24 24" fill="rgba(255,255,255,.92)" aria-hidden="true">${FAUNA[key]}</svg>` };
}

function paintBox(thumbEl, env){
  if(!thumbEl) return;
  if(env && env.length){
    thumbEl.innerHTML =
      `<svg class="thumb-wave" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${boxBars(env)}</svg>`;
  }else{
    thumbEl.textContent = thumbEl.getAttribute("data-letter") || "•";
  }
}

async function envelopeFor(rec){
  if(rec && rec.envelope && rec.envelope.length) return rec.envelope;
  if(!rec || !rec.url) return null;
  if(_envCache.has(rec.url)) return _envCache.get(rec.url);
  try{
    const ab = await (await fetch(rec.url)).arrayBuffer();
    const ac = new (window.AudioContext||window.webkitAudioContext)();
    const buf = await ac.decodeAudioData(ab); ac.close();
    const ch=buf.getChannelData(0), fr=Math.floor(buf.sampleRate*0.02), frames=[];
    for(let i=0;i<ch.length;i+=fr){ let e=0,n=0;
      for(let j=i;j<Math.min(i+fr,ch.length);j++){ e+=ch[j]*ch[j]; n++; }
      frames.push(Math.sqrt(e/Math.max(n,1))); }
    const env=downsampleEnv(frames,48); _envCache.set(rec.url, env); return env;
  }catch(_){ return null; }
}

let _wordById=null;
function localWord(entryId){
  if(!_wordById){
    _wordById=new Map();
    try{ (window.AFDWords||[]).forEach(w=>_wordById.set(AFDCore.entryIdFor(w.id), w)); }catch(_){}
  }
  return _wordById.get(entryId) || null;
}

async function applyBox(thumbEl, mode, recs){
  if(!thumbEl) return;
  const d = thumbEl.dataset;
  const asText = t => { if(t) thumbEl.innerHTML = AFDCore.picHTML(t); else thumbEl.textContent = d.letter || "•"; };
  const asWave = async () => paintBox(thumbEl, recs && recs[0] ? await envelopeFor(recs[0]) : null);
  const asIcon = () => { thumbEl.innerHTML = AFDCore.identicon(d.entry || d.script || d.letter); };
  // Sound tier (10-15): the box keeps the word's PICTURE, as in the other tiers.
  // It used to swap to a voice's shape once the card opened — so the same word
  // looked different by tier and by open/closed, and a word with no voice of
  // its own borrowed the shape of a sentence. The picture is the non-reader's
  // anchor; the voices' shapes stay in their own rows below.
  if(mode==="sound"){
    if(d.img){ thumbEl.innerHTML = thumbImg(d.img); return; }
    return d.pic ? asText(d.pic) : asIcon();
  }
  // Script tier: the Arabic word already sits beside the box, so the box keeps
  // the PICTURE (the constant visual anchor across all tiers). With no picture,
  // the identicon, as in the other tiers (10-14: the script word used to stand
  // in here, overflowing on long words and repeating the text beside it).
  if(mode==="script"){
    if(d.img){ thumbEl.innerHTML = thumbImg(d.img); return; }
    return d.pic ? asText(d.pic) : asIcon();
  }
  // auto
  if(d.img){ thumbEl.innerHTML = thumbImg(d.img); return; }
  if(d.pic){ return asText(d.pic); }
  return asIcon();
}

/* Waiting, made visible (10-14): three bouncing dots in place of the play
   triangle while a voice is on its way, and under an opening card while its
   voices load. Only after a short beat, so a fast answer never flickers. */
const DOTS = '<span class="ldots" aria-hidden="true"><span></span><span></span><span></span></span>';
function busyBtn(btn){
  if(!btn) return ()=>{};
  let on=false; const t=setTimeout(()=>{ on=true; btn.classList.add("loading"); btn.setAttribute("aria-busy","true"); }, 250);
  const safety=setTimeout(()=>done(), 15000);
  function done(){ clearTimeout(t); clearTimeout(safety); if(on){ btn.classList.remove("loading"); btn.removeAttribute("aria-busy"); } }
  return done;
}
// what: which kind of voice, for the usage counts ("word", "context", "definition",
// or "card" for the card's own ▶). Counted once it actually sounds; never which word.
// online voice links → which recording they are, so a voice that plays can be
// kept on the phone (afd-voices.js) to play again without signal
const _urlRec = new Map();   // url -> { id, entry }
function playInto(btn, url, done, what){
  try{ audioEl.pause(); }catch(_){}
  done = done || busyBtn(btn);
  audioEl = new Audio(url);
  audioEl.addEventListener("playing", ()=>{ const m = _urlRec.get(url); if(m) remember(m.id, m.entry, url); }, { once:true });
  ["playing","error","abort"].forEach(ev=> audioEl.addEventListener(ev, done, { once:true }));
  audioEl.addEventListener("playing", ()=>{ try{ AFDCore.track("play", what || "card"); }catch(_){} }, { once:true });
  audioEl.play().catch(done);
}

// Briefly memoised: the dictionary asks for the same word's counts several
// times in one render (which words to list, the card header, the views), and
// each ask is a Firestore query. 15 s keeps one render to one read per word
// while a new or withdrawn voice still shows on the next look.
const _countsCache = new Map();   // entryId -> { at, p }
// A word card whose doc carries `voices` (kept by the afd-voice-counts function,
// 10-15) needs no query at all: the list primes the cache from the one read of
// afd_entries. Primed counts hold for the same 15 s as a fetched answer.
function primeCounts(entryId, voices){
  if(!voices || typeof voices !== "object") return false;
  const c = { word: +voices.word || 0, context: +voices.context || 0, definition: +voices.definition || 0, note: +voices.note || 0 };
  _countsCache.set(entryId, { at: Date.now(), p: Promise.resolve(c) });
  return true;
}
function entryCounts(entryId){
  const hit = _countsCache.get(entryId);
  if(hit && Date.now() - hit.at < 15000) return hit.p;
  const p = loadCounts(entryId);
  _countsCache.set(entryId, { at: Date.now(), p });
  return p;
}
async function loadCounts(entryId){
  const c={word:0,context:0,definition:0,note:0};
  try{
    const snap=await getDocs(query(collection(CFG.db,"afd_entries",entryId,"recordings"),
                                   where("allowPlayback","==",true), limit(50)));
    snap.forEach(d=>{ const v=d.data(); const t=v.type||v.phase||"word"; if(t in c) c[t]++; });
  }catch(_){}
  return c;
}

// ---- contributor identity ------------------------------------------------
// A steward who chose "known" shows their name + (optional) photo on their OWN
// voices. Obscure stewards, and any voice recorded by proxy (viaAgent), keep
// the deterministic fauna avatar — a known steward never reveals the elders
// they recorded. Names need sign-in; photos are public. Cached per owner.
const _stewardCache = new Map();   // (in|out)|uid -> Promise<{ known, displayName, avatarUrl } | null>
function stewardProfile(uid){
  if(!uid || !CFG.db) return Promise.resolve(null);
  // Cache the in-flight lookup, not just the answer, so voices loading in
  // parallel share one read per contributor.
  // Keyed by sign-in state too: a card painted before sign-in resolves must not
  // pin the signed-out answer (photo only, no name) for the rest of the visit.
  const key = (CFG.user() ? "in|" : "out|") + uid;
  if(!_stewardCache.has(key)) _stewardCache.set(key, (async ()=>{
    let prof = null;
    // Signed out (or on an anonymous key) the profile — and so the name — is
    // refused (2026-12-15), but a known steward's photo is public (12-16: Marty
    // wants visitors to see faces, not names). Only known stewards keep a photo
    // file (switching to obscure deletes it), so its presence is the answer.
    if(!CFG.user()){
      try{ prof = { known:true, displayName:"", avatarUrl: await getDownloadURL(ref(CFG.store,"afd_avatars/"+uid+"/avatar")) }; }
      catch(_){ prof = null; }
      return prof;
    }
    try{
      const sn = await getDoc(doc(CFG.db,"afd_stewards",uid));
      if(sn.exists()){
        const d = sn.data() || {};
        if(d.visibility === "known"){
          prof = { known:true, displayName:String(d.displayName||"").slice(0,80), avatarUrl:null };
          // Only reach for the picture when the profile says one exists — otherwise
          // getDownloadURL 404s in the console even though we catch the rejection.
          if(d.hasAvatar===true){ try{ prof.avatarUrl = await getDownloadURL(ref(CFG.store,"afd_avatars/"+uid+"/avatar")); }catch(_){} }
        }
      }
    }catch(_){}
    return prof;
  })());
  return _stewardCache.get(key);
}
// ---- speaker's town (opt-in public, tier 3 of origin visibility) ----------
// Shown under a voice only when its speaker chose it (grant.publicOrigin); the
// rules refuse the read otherwise, which we take as "no town". One read per
// speaker, cached. The town is stored as entered (English); its label comes
// from the instance's speaker form when it's one of the suggested towns.
const _townCache = new Map();      // speakerId -> Promise<string|null>
function publicTown(speakerId){
  if(!speakerId || !CFG.db) return Promise.resolve(null);
  if(!_townCache.has(speakerId)) _townCache.set(speakerId, (async ()=>{
    try{
      const sn = await getDoc(doc(CFG.db,"afd_speakers",speakerId,"public","origin"));
      return sn.exists() ? (String((sn.data()||{}).town||"").trim() || null) : null;
    }catch(_){ return null; }
  })());
  return _townCache.get(speakerId);
}
function townLabel(town, mode){
  const f = ((window.AFDInstance && window.AFDInstance.speaker && window.AFDInstance.speaker.fields) || [])
              .find(x => x.slot === "origin.town");
  const o = f && (f.options || []).find(x => x.value === town && x.label);
  return o ? AFDCore.t(o.label, mode) : town;
}
// the caption under a voice's avatar: a known contributor's name, the town, or both
function avCaption(rec){
  return [rec.displayName, rec.town ? townLabel(rec.town, CFG.mode()) : ""].filter(Boolean);
}
/* A voice note's language (11-09), as a short tag beside the voice: notes are
   the one place a take may be in any language, so each says which. The
   dictionary's own language reads "Hakli"; "mul" is a mix. No tag in sound view,
   which has no text. A note recorded before the language was asked has none yet:
   its own uploader sees a "set the language" pill, everyone else sees nothing. */
function noteLangTag(rec){                  // the same pill as everywhere a language is named (11-10)
  if(rec.type !== "note" || CFG.mode() === "sound") return "";
  const editable = noteLangEditable(rec);
  if(!rec.lang){
    // A note recorded before the language was asked (11-15) has none yet. Its
    // own uploader gets a dashed "set the language" pill to add one; to everyone
    // else it stays silent, exactly as an unlabelled note did before.
    if(!editable) return "";
    const tip = escapeHtml(AFDCore.t("note.lang.set", CFG.mode()));
    return AFDCore.langPill("", { symbol:true, cls:"note-lang note-lang-edit note-lang-empty" })
             .replace('<span class="lang-pill', `<span role="button" tabindex="0" aria-label="${tip}" data-tip="${tip}" class="lang-pill`)
             .replace(/ title="[^"]*"/, ` title="${tip}"`)
             .replace(/>[^<]*<\/span>$/, `>${tip} \u25BE</span>`);
  }
  const pill = AFDCore.langPill(rec.lang, { symbol:true, cls:"note-lang" + (editable ? " note-lang-edit" : "") });
  if(!editable) return pill;
  // your own note: the pill is a button that changes the language (11-10)
  const tip = escapeHtml(AFDCore.t("note.lang.change", CFG.mode()));
  return pill.replace('<span class="lang-pill', `<span role="button" tabindex="0" aria-label="${tip}" data-tip="${tip}" class="lang-pill`)
             .replace(/ title="[^"]*"/, ` title="${tip}"`).replace(/<\/span>$/, ' \u25BE</span>');
}
/* Changing a voice note's language (11-10). Only the account that uploaded the
   note (rules: uid, type note, only `lang` moves) — the speaker, or whoever
   recorded on an elder's behalf — in case the wrong choice was picked on Keep.
   Same four choices as the recorder's question; closing it changes nothing. */
function noteLangEditable(rec){
  return rec.type === "note" && rec.mine && rec.consent !== "deleted" && !!CFG.db;
}
const _cardPrompts = {};
function cardPromptUrl(key){               // a spoken app prompt, once recorded (prompts tool)
  if(!(key in _cardPrompts)) _cardPrompts[key] = (async ()=>{
    const sn = await getDoc(doc(CFG.db, "afd_ui_prompts", key));
    const x = sn.exists() ? (sn.data() || {}) : {};
    if(x.status !== "recorded") return null;
    return await getDownloadURL(ref(CFG.store, x.storagePath || ("afd_ui/" + key + ".webm")));
  })().catch(()=>null);
  return _cardPrompts[key];
}
async function changeNoteLang(rec, pillEl){
  const m = CFG.mode();
  // the spoken four-choice question is shared in afd-core (recorder + Add use it too)
  const v = await AFDCore.askNoteLang({ mode: m, promptUrl: cardPromptUrl });
  if(!v || v === rec.lang) return;           // closed, or the same language: nothing to do
  try{
    await updateDoc(doc(CFG.db, "afd_entries", rec.entryId, "recordings", rec.recordingId), { lang: v });
  }catch(e){
    await AFDCore.ask({ mode: m, titleKey: "note.lang.fail", yesKey: "notice.ok" });
    return;
  }
  rec.lang = v;
  const tmp = document.createElement("span"); tmp.innerHTML = noteLangTag(rec);
  const fresh = tmp.firstElementChild;
  if(fresh && pillEl && pillEl.parentNode){ pillEl.replaceWith(fresh); wireNoteLang(fresh.parentNode, rec); }
}
function wireNoteLang(host, rec){
  if(!host) return;
  host.querySelectorAll(".note-lang-edit").forEach(p => {
    if(p.dataset.wired) return; p.dataset.wired = "1";
    const go = (e)=>{ e.preventDefault(); e.stopPropagation(); changeNoteLang(rec, p); };
    p.addEventListener("click", go);
    p.addEventListener("keydown", (e)=>{ if(e.key === "Enter" || e.key === " ") go(e); });
  });
}

function photoAvatar(bg, url){
  return { bg, svg:`<img src="${url}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block;border-radius:inherit">` };
}
function monogramAvatar(bg, name){
  const initials = String(name||"").trim().split(/\s+/).slice(0,2).map(w=>w[0]||"").join("").toUpperCase() || "\u2022";
  return { bg, svg:`<svg viewBox="0 0 24 24" aria-hidden="true"><text x="12" y="12" text-anchor="middle" dominant-baseline="central" font-family="system-ui,sans-serif" font-weight="600" font-size="10" fill="rgba(255,255,255,.95)">${escapeHtml(initials)}</text></svg>` };
}

// The face this account's own voice wears on a card, as HTML (10-16): a known
// steward's photo or name monogram, else the fauna avatar for uid|speaker —
// the same seed listPlayable uses, so a question about "your voice" (AFDCore.ask
// on Add) shows the avatar people actually see on that voice.
async function voiceFace(uid, speakerId){
  let av = faunaAvatar(uid ? (uid+"|"+(speakerId||"")) : (speakerId||"?"));
  try{
    const p = uid ? await stewardProfile(uid) : null;
    if(p && p.known) av = p.avatarUrl ? photoAvatar(av.bg, p.avatarUrl) : monogramAvatar(av.bg, p.displayName);
  }catch(_){}
  return `<div style="width:100%;height:100%;background:${av.bg};display:flex;align-items:center;justify-content:center">${av.svg}</div>`;
}

// Words whose voices couldn't be fetched for lack of signal (10-17). Offline, the
// recordings may come from the local cache but their audio links can't, so a word
// with voices looked like "no voice yet". The card says "no signal" instead.
const _offlineMiss = new Set();
const isNetErr = (e)=> navigator.onLine === false
  || /unavailable|network|retry-limit|offline|failed to fetch/i.test(String((e && (e.code || e.message)) || ""));
function voicesOffline(entryId){ return _offlineMiss.has(entryId); }

// A card shows public voices a page at a time, newest first (10-19). Before, it
// took 12 in no particular order, so on a word passed around a family group the
// newest voices — the ones people came to hear — might never show. One extra doc
// is asked for to learn whether there's another page; the card then offers
// "More voices". Needs the (allowPlayback, uploadedAt desc) index
// (firestore.indexes.json); until it's built, Firestore refuses the ordered
// query and the card falls back to the old unordered 12, with no "more".
const VOICE_PAGE = 12;
let _ordered = true;                 // false once the index proved missing (this page load)
async function publicVoices(recsCol, after){
  if(_ordered){
    try{
      const cons = [where("allowPlayback","==",true), orderBy("uploadedAt","desc")];
      if(after) cons.push(startAfter(after));
      cons.push(limit(VOICE_PAGE + 1));
      const snap = await getDocs(query(recsCol, ...cons));
      const docs = snap.docs.slice(0, VOICE_PAGE);
      return { docs, next: snap.docs.length > VOICE_PAGE ? docs[docs.length-1] : null };
    }catch(e){
      if(!/failed-precondition|requires an index/i.test(String((e && (e.code || e.message)) || ""))) throw e;
      _ordered = false;
      console.warn("[AFD] voices: the newest-first index isn't built yet — showing 12 unordered", e);
    }
  }
  if(after) return { docs: [], next: null };
  const snap = await getDocs(query(recsCol, where("allowPlayback","==",true), limit(VOICE_PAGE)));
  return { docs: snap.docs, next: null };
}

// listPlayable(entryId)            → the first page: public voices, newest first,
//                                     then the signed-in viewer's own (incl. withdrawn)
// listPlayable(entryId, { after }) → the next page of public voices only
// listPlayable(entryId, { ids })   → just those voices (the steward's play order)
// Either way the array carries .next: the cursor for "More voices", or null.
async function listPlayable(entryId, opts){
  const after = (opts && opts.after) || null;
  // Everything here runs in parallel: the two queries, then one audio link per
  // voice, then the contributor profiles. One at a time, a word with a few
  // voices took several seconds to open — each link is a network round-trip,
  // and under the consent-gated Storage rules each also costs a Firestore read.
  if(!after) _offlineMiss.delete(entryId);
  const recsCol=collection(CFG.db,"afd_entries",entryId,"recordings");
  let docs=[], next=null;
  // { ids }: just these voices, by id — the ones a steward put first in the play
  // order (12-16) that the newest-first page didn't reach. One read each; a voice
  // this viewer may not hear (withdrawn, hidden) is refused by the rules and skipped.
  const ids = (opts && Array.isArray(opts.ids)) ? opts.ids : null;
  if(ids){
    const got = await Promise.all(ids.map(id => getDoc(doc(recsCol, id))
      .catch(e => { if(isNetErr(e)) _offlineMiss.add(entryId); return null; })));   // no signal is not "gone"
    docs = got.filter(d => d && d.exists() && (d.data().allowPlayback === true
                                               || (CFG.user() && d.data().uid === CFG.user().uid)));
  }
  else try{
    const [pub, mine] = await Promise.all([
      publicVoices(recsCol, after),
      // the signed-in viewer's own voices for this word — including withdrawn ones,
      // so they can restore. Dev + deployed rules both let an author read their own.
      // First page only: a later page is more of everyone else's.
      // Its failure must never cost the public list: a refused "mine" query (an
      // anonymous key, 12-16) used to empty the whole card.
      (CFG.user() && !CFG.user().isAnonymous && !after)
        ? getDocs(query(recsCol, where("uid","==",CFG.user().uid), limit(12)))
            .catch(e => { if(isNetErr(e)) throw e; console.warn("[AFD] voices: own takes", e); return { docs: [] }; })
        : Promise.resolve({ docs: [] })
    ]);
    next = pub.next;
    const seen=new Set();
    for(const d of [...pub.docs, ...mine.docs]){ if(!seen.has(d.id)){ seen.add(d.id); docs.push(d); } }
  }catch(e){ if(isNetErr(e)) _offlineMiss.add(entryId); }
  const rows = await Promise.all(docs.map(async d=>{
    const v=d.data(); if(!v.storagePath) return null;
    if(v.consent==="deleted") return null;   // erased: awaiting server purge, shown to no one — not even its owner
    let url, saved=false;
    try{ url=await getDownloadURL(ref(CFG.store,v.storagePath)); _urlRec.set(url, { id:d.id, entry:entryId }); }
    catch(e){
      if(!isNetErr(e)) return null;
      // no signal: a voice heard before is still on the phone (afd-voices.js)
      url = await savedUrl(d.id);
      if(!url){ _offlineMiss.add(entryId); return null; }
      saved = true;
    }
    return { url, recordingId:d.id, entryId, uid:v.uid,
             cameFrom: (v.refiledFrom && v.refiledFrom.recordingId) || null,   // its id before a steward moved it here
             speakerId:v.speakerId||null, viaAgent: v.viaAgent===true,
             type: v.type || v.phase || "word",
             meaning: v.meaning || null,   // what a sentence means (meaningBlock)
             phase: v.phase || null,
             lang: v.lang || null,     // shown on voice notes, which may be in any language
             // What the viewer can act on is whether others can HEAR it. A take
             // labelled public but uploaded hidden (its speaker card was withdrawn)
             // must offer Restore, not Withdraw — Restore reopens the card.
             consent: (v.consent && v.consent!=="public") ? v.consent : (v.allowPlayback ? "public" : "withdrawn"),
             // Hidden but never withdrawn: uploaded private (the "let other people
             // listen" box was unticked, or the speaker card was closed). Its owner
             // is told plainly that only they can hear it, and offered Share — not
             // "Restore", which reads as undoing something they never did.
             neverShared: v.consent==="public" && v.allowPlayback!==true && !v.heldAt && !v.modHiddenAt,
             // moderation (10-26), apart from consent: reported and waiting for
             // a steward, hidden by one, or cleared (later reports don't hold it)
             held: !!v.heldAt, modHidden: !!v.modHiddenAt, modCleared: !!v.modClearedAt,
             mine: !!(CFG.user() && v.uid===CFG.user().uid),
             envelope:(Array.isArray(v.envelope)&&v.envelope.length)?v.envelope:null,
             avatar: faunaAvatar(v.uid ? (v.uid+"|"+(v.speakerId||"")) : (v.speakerId||d.id)) };
  }));
  const out = rows.filter(Boolean);           // public first (newest first), then the viewer's own
  out.next = next;
  // With signal: a voice kept on the phone that's no longer in this word's
  // public list (withdrawn, erased) — and isn't the viewer's own — goes.
  if(!after && !ids && !_offlineMiss.has(entryId) && docs.length === out.length)
    forgetGone(entryId, out.map(r => r.recordingId), !next);
  // Overlay contributor identity: a "known" steward's own (non-proxied) voices
  // get their photo, or a name monogram if they set no picture. Cache dedupes
  // repeated owners, so this is at most one read per distinct contributor.
  // Towns and contributor profiles are independent, so they're fetched in the
  // same round (10-16) — one network wait fewer each time a card opens.
  await Promise.all(out.map(async rec=>{
    const [town, p] = await Promise.all([
      publicTown(rec.speakerId),
      (rec.viaAgent || !rec.uid) ? null : stewardProfile(rec.uid)   // proxied voices stay pseudonymous
    ]);
    rec.town = town;
    if(p && p.known){
      rec.displayName = p.displayName;
      rec.avatar = p.avatarUrl ? photoAvatar(rec.avatar.bg, p.avatarUrl)
                               : monogramAvatar(rec.avatar.bg, p.displayName);
    }
  }));
  return out;
}

function playVoiceInto(rec, thumbEl, playBtn, setUrl){
  setUrl(rec.url);
  if(thumbEl && thumbEl.querySelector(".thumb-wave")) envelopeFor(rec).then(env=> paintBox(thumbEl, env));
  playInto(playBtn, rec.url, null, rec.type || rec.phase || "word");
}

/* Withdraw (or restore) every recording made by ONE speaker — the (uid,
   speakerId) pair, since a single steward account may record several speakers.
   Scoped tight: it never touches another speaker's takes, and never an already-
   erased one. Recoverable — "withdrawn" only hides from public listening; the
   bytes stay until a separate Erase. Index-free: two equality filters per entry
   subcollection ride Firestore's auto single-field indexes, so there's nothing
   extra to configure. */
async function withdrawSpeaker(uid, speakerId, state, withdrawal){
  // "deleted" is honoured only when passed explicitly (agent-erase); any other
  // non-public value safe-defaults to "withdrawn" so a bulk erase can never
  // happen by accident. Both hidden states need the spoken proof for an agent.
  state = (state==="public" || state==="deleted") ? state : "withdrawn";
  if(!uid || !speakerId) return 0;
  // One spoken act of withdrawal authorises the whole bulk: the SAME proof is
  // stamped on every affected take. The Firestore rule (withdrawalArtifactOK)
  // demands withdrawal.audioPath for an agent's withdrawal; a restore to public
  // needs none, and never over-writes the historical proof already on a take.
  const proof = (state!=="public" && withdrawal && typeof withdrawal.audioPath==="string")
    ? withdrawal : null;
  const patch = proof
    ? { consent: state, allowPlayback: false, withdrawal: proof }
    : { consent: state, allowPlayback: state==="public" };
  const entryIds = new Set((window.AFDWords||[]).map(w=>AFDCore.entryIdFor(w.id)));
  try{
    const snap = await getDocs(query(collection(CFG.db,"afd_entries"), where("source","==","user")));
    snap.docs.forEach(d=>entryIds.add(d.id));
  }catch(e){ console.warn("[AFD] withdrawSpeaker: user entries", e); }
  // Keep the (speakerId-keyed) speaker card's bulk state in step with its takes,
  // so the roster can read one field instead of scanning every recording.
  // ORDER MATTERS, and is opposite for the two directions: the rules let a take
  // become playable only while its card is public, so a restore flips the card
  // FIRST; a withdrawal hides the takes first and the card last, so a failure
  // part-way never leaves a public card over hidden-but-claimed-public takes.
  const setCard = async () => {
    try{ await updateDoc(doc(CFG.db,"afd_speakers",speakerId), { consent: state }); }
    catch(e){ /* no card yet (nothing uploaded) — harmless */ }
  };
  if(state==="public") await setCard();
  let n=0;
  for(const eid of entryIds){
    try{
      const rs = await getDocs(query(collection(CFG.db,"afd_entries",eid,"recordings"),
                    where("uid","==",uid), where("speakerId","==",speakerId)));
      for(const r of rs.docs){
        if((r.data()||{}).consent === "deleted") continue;   // never touch an erased take
        await updateDoc(r.ref, patch);
        n++;
      }
    }catch(e){ console.warn("[AFD] withdrawSpeaker", eid, e); }
  }
  if(state!=="public") await setCard();
  console.log("[AFD] withdrawSpeaker", speakerId, "\u2192", state, "count", n, proof?"(with proof)":"");
  return n;
}

/* ---- word tools: tags, and "remove my word" ------------------------------
   Under the open card, for the people the rules allow (afd-firestore.rules,
   afd_entries update):
     • Tags — free labels ("Mehri", "eastern dialect", "loanword"…): the word's
       creator, or a steward on any word. Labels, not a verdict: a tagged word
       stays in the dictionary.
     • Remove my word — the creator of a contributed word, while every voice on
       it is theirs. Erases their voices (the same Erase as a single voice) and
       marks the word removed, so it leaves the dictionary at once; the daily
       purge deletes it, and its photo, once the audio is gone. If anyone else
       has recorded it, it isn't one person's to remove. */
const _stewardMe = new Map();     // uid -> Promise<bool>
function amSteward(){
  const u = CFG.user(); if(!u || !CFG.db) return Promise.resolve(false);
  if(!_stewardMe.has(u.uid)) _stewardMe.set(u.uid,
    getDoc(doc(CFG.db,"afd_admins",u.uid)).then(sn=>sn.exists()).catch(()=>false));
  return _stewardMe.get(u.uid);
}
function parseTags(str){
  const out=[];
  for(const raw of String(str||"").split(/[,\u060C;]/)){
    const t=raw.trim().replace(/\s+/g," ").slice(0,40);
    if(t && !out.some(x=>x.toLowerCase()===t.toLowerCase())) out.push(t);
  }
  return out.slice(0,6);
}
/* ---- emoji picker for Edit word (10-14) ----------------------------------
   Built on data/concept-emoji.json: one suggested emoji per concept on the
   comparison lists (Leipzig-Jakarta first), grouped by Concepticon's semantic
   fields, plus the dictionary's own Dhofar group. On top: this word's own
   suggestion — from its linked concept, else by matching its English to a
   concept — and a "not in the dictionary yet" row: list concepts no word card
   covers, a nudge for what to collect next. The text box stays for anything
   else; picking only fills it. */
let _emojiData = null;
function emojiData(){
  return _emojiData || (_emojiData = fetch(new URL("data/concept-emoji.json", document.baseURI))
    .then(r => r.ok ? r.json() : null).catch(() => null));
}
const normGloss = (g) => String(g||"").toLowerCase().replace(/\(.*?\)/g," ").replace(/[^a-z ]+/g," ").replace(/\s+/g," ").trim();
function glossKeys(g){                         // "STONE OR ROCK" → ["stone","rock"]; "rocks" also tries "rock"
  const out = new Set();
  for(const part of normGloss(g).split(/ or /)){ const p = part.trim(); if(p){ out.add(p); if(p.endsWith("s")) out.add(p.slice(0,-1)); } }
  return out;
}
function conceptsFor(data, meta){
  const ids = new Set((meta.concepts||[]).map(c => String(c).replace(/^concepticon:/,"")).filter(id => data.concepts[id]));
  if(!ids.size){
    const mine = glossKeys(meta.gloss || (meta.glosses && meta.glosses.en) || "");
    for(const [id, c] of Object.entries(data.concepts)) for(const k of glossKeys(c.gloss)) if(mine.has(k)) ids.add(id);
  }
  return [...ids];
}
async function stillNeeded(data){
  // list concepts (lead list) that no word card links to or names in English
  const covered = new Set(), names = new Set();
  const take = (d)=>{ (d.concepts||[]).forEach(c => covered.add(String(c).replace(/^concepticon:/,"")));
                      glossKeys(d.gloss || (d.glosses && d.glosses.en) || "").forEach(k => names.add(k)); };
  (window.AFDWords||[]).forEach(w => take({ gloss:w.en }));
  try{ (await getDocs(collection(CFG.db,"afd_entries"))).forEach(sn => { const d=sn.data()||{}; if(!d.removedAt && !d.hiddenAt && !d.heldAt) take(d); }); }catch(_){}
  return Object.entries(data.concepts).filter(([id, c]) => c.lj && c.emoji && !covered.has(id)
    && ![...glossKeys(c.gloss)].some(k => names.has(k)));
}
function emojiPicker(host, entryId, meta, m){
  const ar = m !== "bridge";
  host.innerHTML =
    `<div class="ep-now"><span class="ep-cur" aria-live="polite"></span>`+
    `<input type="text" data-f="pic" maxlength="32" autocomplete="off" aria-label="${escapeHtml(AFDCore.t("card.edit.pic", m))}" placeholder="${escapeHtml(AFDCore.t("ep.other", m))}">`+
    `<button type="button" class="ep-none">${AFDCore.tHTML("ep.none", m)}</button></div>`+
    `<div class="ep-sug" hidden></div><div class="ep-tabs" role="tablist"></div><div class="ep-grid"></div>`;
  const inp = host.querySelector("input"), cur = host.querySelector(".ep-cur");
  const sug = host.querySelector(".ep-sug"), tabs = host.querySelector(".ep-tabs"), grid = host.querySelector(".ep-grid");
  const show = ()=>{ if(inp.value) cur.innerHTML = AFDCore.picHTML(inp.value); else cur.textContent = "—"; host.querySelectorAll(".ep-e").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.e === inp.value))); };
  const set = (e)=>{ inp.value = e; show(); };
  inp.addEventListener("input", show);
  host.querySelector(".ep-none").onclick = ()=> set("");
  const btn = (e, title)=>`<button type="button" class="ep-e" data-e="${escapeHtml(e)}" title="${escapeHtml(title||"")}" aria-label="${escapeHtml(title||e)}">${AFDCore.picHTML(e)}</button>`;
  host.addEventListener("click", (ev)=>{ const b = ev.target.closest(".ep-e"); if(b) set(b.dataset.e); });
  const fieldName = (data, f)=> ar ? ((data.fields[f]||{}).ar || f) : f;
  let built = false;
  async function open(){
    if(built) return; built = true;
    const data = await emojiData(); if(!data){ grid.innerHTML = ""; return; }
    // this word's own suggestion(s)
    const mineIds = conceptsFor(data, meta).filter(id => data.concepts[id].emoji);
    if(mineIds.length){
      sug.hidden = false;
      sug.innerHTML = `<span class="ep-lab">${AFDCore.tHTML("ep.suggested", m)}</span>` +
        [...new Set(mineIds.map(id => data.concepts[id].emoji))].map(e => btn(e, mineIds.find(id => data.concepts[id].emoji===e) && data.concepts[mineIds.find(id => data.concepts[id].emoji===e)].gloss.toLowerCase())).join("");
    }
    // groups: still needed · Dhofar · each field that has a picture
    const groups = [];
    const needed = await stillNeeded(data);
    if(needed.length) groups.push({ key:"needed", label:AFDCore.tHTML("ep.needed", m), items: needed.map(([id,c]) => [c.emoji, c.gloss.toLowerCase()]) });
    if((data.custom||[]).length) groups.push({ key:"custom", label:AFDCore.tHTML("ep.custom", m), items: data.custom.map(c => [c.emoji, c.label]) });
    // fields in the order the lead list first meets them (data.fields keeps it),
    // concepts in list order — object keys alone would sort by Concepticon ID
    const byField = new Map(Object.keys(data.fields||{}).map(f => [f, []]));
    for(const id of (data.order || Object.keys(data.concepts))){ const c = data.concepts[id]; if(!c || !c.emoji) continue;
      if(!byField.has(c.field)) byField.set(c.field, []); byField.get(c.field).push([c.emoji, c.gloss.toLowerCase()]); }
    for(const [f, items] of byField) if(items.length) groups.push({ key:f, label:escapeHtml(fieldName(data, f)), items });
    tabs.innerHTML = groups.map((g,i) => `<button type="button" class="ep-tab" role="tab" data-i="${i}" aria-selected="${i===0}">${g.label}</button>`).join("");
    const paint = (i)=>{
      const seen = new Set();
      grid.innerHTML = groups[i].items.filter(([e]) => !seen.has(e) && seen.add(e)).map(([e,t]) => btn(e,t)).join("");
      tabs.querySelectorAll(".ep-tab").forEach(t => { const on = +t.dataset.i === i; t.setAttribute("aria-selected", String(on));
        if(on && t.scrollIntoView) try{ t.scrollIntoView({ inline:"nearest", block:"nearest" }); }catch(_){} });
      show();
    };
    tabs.addEventListener("click", (ev)=>{ const t = ev.target.closest(".ep-tab"); if(t) paint(+t.dataset.i); });
    if(groups.length) paint(0);
  }
  return { set, open };
}

async function wordTools(entryId, meta, recs, cardEl, detail, paintTags, paintFace){
  const u = CFG.user(); if(!u) return;
  const creator = meta.source==="user" && meta.createdBy===u.uid;
  const steward = await amSteward();
  const canTag = creator || steward;
  if(!creator && !canTag) return;
  const m = CFG.mode();
  const box=document.createElement("div"); box.className="word-tools";
  detail.appendChild(box);

  if(canTag){
    const tb=document.createElement("button"); tb.type="button"; tb.className="wt-btn";
    tb.innerHTML="\u{1F3F7}\uFE0F "+AFDCore.tHTML("card.tags", m);
    const ed=document.createElement("div"); ed.className="wt-tags"; ed.hidden=true;
    ed.innerHTML=`<input type="text" maxlength="260" autocomplete="off"><p class="wt-note">${AFDCore.tHTML("card.tags.hint", m)}</p>`+
      `<button type="button" class="wt-btn wt-save">${AFDCore.tHTML("card.tags.save", m)}</button>`;
    const inp=ed.querySelector("input"); inp.value=(meta.tags||[]).join(", ");
    tb.onclick=()=>{ ed.hidden=!ed.hidden; if(!ed.hidden) inp.focus(); };
    ed.querySelector(".wt-save").onclick=async ()=>{
      const tags=parseTags(inp.value);
      try{
        await updateDoc(doc(CFG.db,"afd_entries",entryId), { tags });
        meta.tags=tags; paintTags(tags); inp.value=tags.join(", "); ed.hidden=true;
      }catch(e){ console.warn("[AFD] tags", e); CFG.banner(AFDCore.t("card.failed", m)); }
    };
    box.appendChild(tb); box.appendChild(ed);

    /* Edit the word's face — English, Arabic, emoji (10-14). Same people as
       tags: a steward on any word, the creator on their own (the rules check
       the same, plus editedAt/editedBy). A photo, if the word has one, still
       shows in place of the emoji. */
    const eb=document.createElement("button"); eb.type="button"; eb.className="wt-btn";
    eb.innerHTML="\u270F\uFE0F "+AFDCore.tHTML("card.edit", m);
    const fe=document.createElement("div"); fe.className="wt-tags wt-edit"; fe.hidden=true;
    const fld=(key, f, dir, max)=>`<label class="wt-field"><span>${AFDCore.tHTML(key, m)}</span>`+
      `<input type="text" data-f="${f}" dir="${dir}" maxlength="${max}" autocomplete="off"></label>`;
    fe.innerHTML=fld("card.edit.en","en","ltr",80)+fld("card.edit.ar","ar","rtl",80)+
      `<div class="wt-field ep-host"><span>${AFDCore.tHTML("card.edit.pic", m)}</span><div class="ep"></div></div>`+
      (meta.image ? `<p class="wt-note">${AFDCore.tHTML("card.edit.photo", m)}</p>` : "")+
      (steward ? `<div class="wt-field wt-photo"><span>${AFDCore.tHTML("card.photo", m)}</span>`+
        `<div class="wt-photo-btns"><button type="button" class="wt-btn wt-photo-take">\u{1F4F7} ${AFDCore.tHTML("card.photo.take", m)}</button>`+
        `<button type="button" class="wt-btn wt-photo-clear"${meta.image?"":" hidden"}>${AFDCore.tHTML("card.photo.clear", m)}</button></div>`+
        `<input type="file" accept="image/*" hidden></div>` : "")+
      `<button type="button" class="wt-btn wt-save">${AFDCore.tHTML("card.edit.save", m)}</button>`;
    const inF=(f)=>fe.querySelector(`[data-f="${f}"]`);
    const picker=emojiPicker(fe.querySelector(".ep"), entryId, meta, m);
    const fill=()=>{ inF("en").value=meta.gloss||""; inF("ar").value=meta.glossAr||""; picker.set(meta.pic||""); };
    eb.onclick=()=>{ fe.hidden=!fe.hidden; if(!fe.hidden){ fill(); picker.open(); inF("en").focus(); } };
    fe.querySelector(".wt-save").onclick=async ()=>{
      const en=inF("en").value.trim().replace(/\s+/g," ").slice(0,80);
      const ar=inF("ar").value.trim().replace(/\s+/g," ").slice(0,80);
      const pic=inF("pic").value.trim().slice(0,32);
      const glosses={}; if(en) glosses.en=en; if(ar) glosses.ar=ar;
      const sv=fe.querySelector(".wt-save"); sv.disabled=true;
      try{
        await updateDoc(doc(CFG.db,"afd_entries",entryId), {
          gloss:en, glossAr:ar,
          glosses: Object.keys(glosses).length ? glosses : deleteField(),
          pic: pic || deleteField(),
          editedAt: serverTimestamp(), editedBy: u.uid });
        meta.gloss=en; meta.glossAr=ar; meta.glosses=glosses; if(pic) meta.pic=pic; else delete meta.pic;
        if(typeof paintFace==="function") paintFace(meta);
        fe.hidden=true;
      }catch(e){ console.warn("[AFD] edit word", e); CFG.banner(AFDCore.t("card.failed", m)); }
      finally{ sv.disabled=false; }
    };
    /* A steward's photo for any word (11-08), seeded ones included. A new
       name per photo (…~{ms}.jpg): the rules keep pictures write-once, so a
       replaced photo's bytes stay in Storage. "Remove photo" clears the field
       only; the card falls back to its emoji / built-in picture. */
    if(steward){
      const pin=fe.querySelector(".wt-photo input"), take=fe.querySelector(".wt-photo-take"),
            clr=fe.querySelector(".wt-photo-clear");
      take.onclick=()=>pin.click();
      pin.onchange=async ()=>{
        const f=pin.files && pin.files[0]; pin.value=""; if(!f) return;
        take.disabled=clr.disabled=true; take.classList.add("busy");
        try{
          const blob=await AFDCore.pickSquare(f, 512);
          if(!blob) return;                                   // backed out (finally re-enables the buttons)
          const path=`afd_pics/${u.uid}/${entryId}~${Date.now()}.jpg`;
          await uploadBytes(ref(CFG.store, path), blob, { contentType:"image/jpeg", cacheControl:"private, max-age=31536000, immutable" });
          const url="https://firebasestorage.googleapis.com/v0/b/afd-dev.firebasestorage.app/o/"+encodeURIComponent(path)+"?alt=media";
          await updateDoc(doc(CFG.db,"afd_entries",entryId), { image:url, imageBy:u.uid, imageAt:serverTimestamp() });
          meta.image=url; clr.hidden=false;
          if(typeof paintFace==="function") paintFace(meta);
        }catch(e){ console.warn("[AFD] word photo", e); CFG.banner(AFDCore.t("card.photo.failed", m)); }
        finally{ take.disabled=clr.disabled=false; take.classList.remove("busy"); }
      };
      clr.onclick=async ()=>{
        if(!(await AFDCore.ask({ mode:m, face: thumbImg(meta.image), titleKey:"card.photo.clear.ask",
              yesKey:"card.photo.clear", noKey:"card.photo.keep", noIcon:"keep" }))) return;
        clr.disabled=true;
        try{
          await updateDoc(doc(CFG.db,"afd_entries",entryId), { image:deleteField(), imageBy:u.uid, imageAt:serverTimestamp() });
          delete meta.image; clr.hidden=true;
          if(typeof paintFace==="function") paintFace(meta);
        }catch(e){ console.warn("[AFD] clear photo", e); CFG.banner(AFDCore.t("card.failed", m)); }
        finally{ clr.disabled=false; }
      };
    }
    box.appendChild(eb); box.appendChild(fe);
  }

  if(creator){
    const others = recs.some(r=>!r.mine);
    const proxied = recs.some(r=>r.mine && r.viaAgent);   // recorded FOR someone else: theirs to withdraw, not ours
    const rb=document.createElement("button"); rb.type="button"; rb.className="wt-btn wt-remove";
    rb.innerHTML=AFDCore.tHTML("card.remove", m);
    box.appendChild(rb);
    if(others || proxied){
      rb.disabled=true;
      const n=document.createElement("p"); n.className="wt-note";
      n.innerHTML=AFDCore.tHTML("card.remove.others", m);
      box.appendChild(n);
      return;
    }
    rb.onclick=async ()=>{
      const gone=()=>{ cardEl.remove(); CFG.banner(AFDCore.t("card.removed", m)); };
      // Removed already (e.g. from another device while this page sat open)?
      // Then there's nothing left to do — say so, rather than fail on the
      // rules' "only once".
      try{ const sn=await getDoc(doc(CFG.db,"afd_entries",entryId));
           if(!sn.exists() || (sn.data()||{}).removedAt){ gone(); return; } }catch(_){}
      // asked in the page (AFDCore.ask), with the word's own picture; red, because
      // the voices on it are erased for good
      const face = cardEl.querySelector(".thumb") ? cardEl.querySelector(".thumb").innerHTML : "";
      if(!(await AFDCore.ask({ mode:m, face, danger:true, titleKey:"card.remove.confirm",
            yesKey:"card.remove", yesIcon:"trash", noKey:"card.keep", noIcon:"keep" }))) return;
      rb.disabled=true;
      try{
        // all of MY takes on it, hidden ones included (the list above only has what loaded)
        const mine = await getDocs(query(collection(CFG.db,"afd_entries",entryId,"recordings"),
                                         where("uid","==",u.uid)));
        for(const r of mine.docs){
          if((r.data()||{}).consent==="deleted") continue;
          await updateDoc(r.ref, { consent:"deleted", allowPlayback:false });
        }
        await updateDoc(doc(CFG.db,"afd_entries",entryId), { removedAt: serverTimestamp() });
        gone();
      }catch(e){
        console.warn("[AFD] remove word", e);
        rb.disabled=false;
        CFG.banner(AFDCore.t("card.failed", m));
      }
    };
  }
}

async function setConsent(rec, state){
  try{
    // The rules only let a take become playable while its speaker card is
    // public. Restoring one take of a withdrawn speaker is the steward choosing
    // to share again, so reopen the card first — the same act as the roster's
    // "share again", just started from a single voice. (A card whose speaker
    // never ticked public playback also reads "withdrawn".)
    if(state==="public" && rec.speakerId && CFG.user()){
      try{
        const sref=doc(CFG.db,"afd_speakers",rec.speakerId), sn=await getDoc(sref);
        const card=sn.exists() ? (sn.data()||{}) : null;
        if(card && card.consent!=="public" && card.stewardUid===CFG.user().uid)
          await updateDoc(sref, { consent:"public" });
      }catch(e){ console.warn("[AFD] reopen speaker card", e); }
    }
    await updateDoc(doc(CFG.db,"afd_entries",rec.entryId,"recordings",rec.recordingId),
      { consent: state, allowPlayback: state==="public" });
    rec.consent = state; return true;
  }catch(e){ console.warn("[AFD] consent change failed", e); CFG.banner(AFDCore.t("voice.change.failed", CFG.mode())); return false; }
}

// "Play <name>" for a known contributor, else "Play this voice" (screen readers)
function playLabel(rec){
  return rec.displayName ? AFDCore.tf("voice.play.name", CFG.mode(), { name: rec.displayName })
                         : AFDCore.t("voice.play", CFG.mode());
}
// A label or button in the card's style: Arabic first with small English in the
// bilingual mode, like every other page (12-30; it used to be English first),
// else the display mode's own text (as AFDCore.t gives it).
function biPair(s){ return '<span class="ar">'+escapeHtml(s.ar)+'</span> <span class="en"><bdi dir="ltr">'+escapeHtml(s.en)+'</bdi></span>'; }
function biLabel(key){
  const m=CFG.mode(), s=(AFDCore.STRINGS||{})[key];
  if(m==="bridge" && s && s.ar) return biPair(s);
  return escapeHtml(AFDCore.t(key, m));
}

function voiceAvatarBtn(rec, thumbEl, playBtn, setUrl){
  const b=document.createElement("button");
  b.className="av"; b.style.background=rec.avatar.bg;
  b.setAttribute("aria-label", playLabel(rec));
  if(rec.displayName) b.title=rec.displayName;
  b.innerHTML=rec.avatar.svg;
  b.addEventListener("click",()=>{ b.setAttribute("aria-pressed","true");
    playVoiceInto(rec, thumbEl, playBtn, setUrl); });
  const cap = avCaption(rec), tag = noteLangTag(rec);
  if(tag){                                   // a voice note: its language under the face
    const wrap=document.createElement("span"); wrap.className="av-wrap";
    wrap.appendChild(b);
    cap.forEach((t,i)=>{ const nm=document.createElement("span"); nm.className = i===0 && rec.displayName ? "av-name" : "av-name av-town"; nm.textContent=t; wrap.appendChild(nm); });
    wrap.insertAdjacentHTML("beforeend", tag);
    wireNoteLang(wrap, rec);
    return wrap;
  }
  if(cap.length){                            // a "known" contributor's name and/or the speaker's town
    const wrap=document.createElement("span"); wrap.className="av-wrap";
    wrap.appendChild(b);
    cap.forEach((t,i)=>{ const nm=document.createElement("span"); nm.className = i===0 && rec.displayName ? "av-name" : "av-name av-town"; nm.textContent=t; wrap.appendChild(nm); });
    return wrap;
  }
  return b;
}

/* Report a voice (10-26) — on anyone else's voice. A "no permission"
   report holds it at once (it leaves public listening, and the row goes away
   here too) until a steward decides; any other reason only queues. Signed out, the sheet says to sign in. */
function flagFace(rec){ return `<span style="display:grid;place-items:center;width:100%;height:100%;background:${rec.avatar.bg}">${rec.avatar.svg}</span>`; }
function flagBtn(rec, gone){
  const b=document.createElement("button");
  b.type="button"; b.className="vr-flag";
  b.textContent="\u2691";
  b.title=AFDCore.t("flag.btn.voice", CFG.mode()==="sound" ? "bridge" : CFG.mode());
  b.setAttribute("aria-label", b.title);
  b.addEventListener("click", async (e)=>{
    e.stopPropagation();
    const r = await reportSheet({ db:CFG.db, store:CFG.store, user:CFG.user, mode:CFG.mode(),
      kind:"voice", entryId:rec.entryId, recordingId:rec.recordingId, face:flagFace(rec),
      holdable: rec.consent!=="deleted" && !rec.held && !rec.modHidden && !rec.modCleared });
    if(r==="held" && typeof gone==="function") gone();
  });
  return b;
}

/* A voice's short code for a link. A recording's own id spells out its speaker's
   code and the time it was made, and a link stays in people's chats, so the link
   carries this instead (12-30). The card finds the voice by coding the ones it
   lists. 53 bits (cyrb53), base 36. */
function voiceCode(id){
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for(let i=0;i<id.length;i++){ const c=id.charCodeAt(i); a=Math.imul(a^c, 2654435761); b=Math.imul(b^c, 1597334677); }
  a = Math.imul(a^(a>>>16), 2246822507) ^ Math.imul(b^(b>>>13), 3266489909);
  b = Math.imul(b^(b>>>16), 2246822507) ^ Math.imul(a^(a>>>13), 3266489909);
  return (4294967296 * (2097151 & b) + (a>>>0)).toString(36);
}

/* Send ONE voice (12-30): a grandchild sending a cousin their grandparent's own
   take, not just the word's first voice. It goes as a link to that voice
   (index.html#ent_…/code, see voiceCode), never as a file: a link plays only while the
   speaker still shares the voice, a file in someone's chat can't be taken back.
   The message names the word, never the speaker. Someone else's voice (or one
   recorded for someone else) first asks whether the speaker has been asked. */
function sendVoiceBtn(rec){
  const b=document.createElement("button");
  b.type="button"; b.className="vr-send";
  b.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/></svg>';
  b.title=AFDCore.t("send.voice", CFG.mode()==="sound" ? "bridge" : CFG.mode());
  b.setAttribute("aria-label", b.title);
  b.addEventListener("click", async (e)=>{
    e.stopPropagation();
    const mode = CFG.mode();
    if(!rec.mine || rec.viaAgent){
      const go = await AFDCore.ask({ mode, face:flagFace(rec), titleKey:"send.voice.ask", subKey:"send.voice.sub",
                                     yesKey:"send.voice.yes", yesIcon:"keep", noKey:"send.voice.no", noIcon:"none" });
      if(!go) return;
    }
    await sendLink(rec.entryId, rec.recordingId, rec.word || {}, w => w ? "send.voice.msg" : "send.voice.msg0", mode);
  });
  return b;
}

/* ---- what a recorded sentence means (2027-01-02) ---------------------------
   Hakli itself is not written down here (Arabic letters miss about six of its
   sounds). Instead a sentence carries its equivalent in Arabic and/or English,
   and, if someone likes, a word-by-word line: what each Hakli word means, in the
   order it is heard. It is a label on the recording, so it is read, hidden and
   erased with it:
     meaning: { ar:{text,by,at}, en:{text,by,at}, words:{list,lang,by,at} }
   Each part has its own writer. Anyone signed in may fill an empty part; a part
   already written is changed only by its writer, by whoever uploaded the sentence,
   or by a steward (rules: meaningOK). Nothing shows in the sound view. */
const SM_MAX = 300, SM_WORDS = 40;
const isSentence = rec => rec.type === "context" || (!rec.type && rec.phase === "context");
function smWords(s){                       // commas part the words; with none, spaces do
  s = String(s || "");
  const sep = /[,\u060C;\u061B\n|]/;
  return (sep.test(s) ? s.split(new RegExp(sep.source, "g")) : s.split(/\s+/))
    .map(x => x.trim().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean).slice(0, SM_WORDS);
}
const smLang = list => /[\u0600-\u06FF]/.test(list.join("")) ? "ar" : "en";
function smChips(list){
  const l = smLang(list);
  return `<span class="sm-words" dir="${l === "ar" ? "rtl" : "ltr"}" lang="${l}">` +
         list.map(w => `<span class="sm-w">${escapeHtml(w)}</span>`).join("") + `</span>`;
}
// opts.bulk (afd-translate.js): the form stays open, Arabic then word by word in
// plain sight, English folded; onSaved(rec) after a write, next(wrote) after Save.
function meaningBlock(rec, opts){
  opts = opts || {};
  const m = CFG.mode();
  const box = document.createElement("div"); box.className = "sm";
  if(m === "sound" || !isSentence(rec) || !CFG.db){ box.hidden = true; return box; }
  let steward = false;
  const u = CFG.user(), me = u && !u.isAnonymous ? u.uid : null;
  const part = k => (rec.meaning && rec.meaning[k]) || null;
  const canWrite = k => !!me && (!part(k) || part(k).by === me || rec.uid === me || steward);
  const KEYS = ["ar", "en", "words"];

  function paint(){
    const ar = part("ar"), en = part("en"), w = part("words");
    const list = w && Array.isArray(w.list) ? w.list : [];
    let html = "";
    if(ar) html += `<p class="sm-ar" dir="rtl" lang="ar">${escapeHtml(ar.text)}</p>`;
    if(en && m === "bridge") html += `<p class="sm-en" dir="ltr" lang="en">${escapeHtml(en.text)}</p>`;
    if(list.length && (m === "bridge" || smLang(list) === "ar")) html += smChips(list);
    box.innerHTML = html;
    if(KEYS.some(canWrite)){
      const any = !!html;              // something to read here (Arabic-only view hides the English)
      const b = document.createElement("button"); b.type = "button"; b.className = "sm-open" + (any ? " has" : "");
      b.innerHTML = `<span aria-hidden="true">${any ? "\u270E" : "+"}</span> ${biLabel(any ? "mean.edit" : "mean.add")}`;
      b.addEventListener("click", e => { e.stopPropagation(); edit(true); });
      box.appendChild(b);
    }
    box.hidden = !box.childNodes.length;
  }

  function edit(focus){
    const w = part("words");
    const list = w && Array.isArray(w.list) ? w.list : [];
    const field = (k, dir) => `<label class="sm-field"><span>${AFDCore.tHTML("card.edit." + k, m)}</span>` +
      `<textarea rows="2" maxlength="${SM_MAX}" data-k="${k}" dir="${dir}" lang="${k}"${canWrite(k) ? "" : " readonly"}></textarea></label>`;
    const fold = (key, open, body) => `<details class="sm-more"${open ? " open" : ""}><summary>${AFDCore.tHTML(key, m)}</summary>${body}</details>`;
    const words = `<p class="sm-hint">${AFDCore.tHTML("mean.words.hint", m)}</p>` +
      `<textarea rows="2" maxlength="600" data-k="words" dir="auto" aria-label="${escapeHtml(AFDCore.t("mean.words", m))}"${canWrite("words") ? "" : " readonly"}></textarea>` +
      `<div class="sm-prev" aria-live="polite"></div>`;
    box.hidden = false;
    box.innerHTML = `<div class="sm-edit">` + field("ar", "rtl") +
      (opts.bulk ? fold("mean.words", true, words) + fold("trans.en", !!part("en"), field("en", "ltr"))
                 : field("en", "ltr") + fold("mean.words", list.length, words)) +
      `<div class="sm-btns"><button type="button" class="sm-save">${AFDCore.tHTML(opts.bulk ? "trans.next" : "card.edit.save", m)}</button>` +
      (opts.bulk ? "" : `<button type="button" class="sm-cancel">${AFDCore.tHTML("card.cancel", m)}</button>`) +
      `</div><p class="sm-msg" role="status"></p></div>`;
    const f = k => box.querySelector(`[data-k="${k}"]`);
    f("ar").value = (part("ar") || {}).text || "";
    f("en").value = (part("en") || {}).text || "";
    f("words").value = list.join(smLang(list) === "ar" ? "\u060C " : ", ");
    const prev = () => { const l = smWords(f("words").value); box.querySelector(".sm-prev").innerHTML = l.length ? smChips(l) : ""; };
    f("words").addEventListener("input", prev); prev();
    box.querySelector(".sm-edit").addEventListener("click", e => e.stopPropagation());
    const cancel = box.querySelector(".sm-cancel"); if(cancel) cancel.addEventListener("click", paint);
    box.querySelector(".sm-save").addEventListener("click", () => save(f));
    if(opts.bulk) box.querySelector(".sm-edit").addEventListener("keydown", e => {
      if(e.key === "Enter" && (e.ctrlKey || e.metaKey)){ e.preventDefault(); save(f); } });
    const was = KEYS.map(k => f(k).value).join("\n");
    box.dirty = () => !!box.querySelector(".sm-edit") && KEYS.map(k => f(k).value).join("\n") !== was;
    if(focus) f("ar").focus();
  }

  async function save(f){
    const msg = box.querySelector(".sm-msg"), btn = box.querySelector(".sm-save");
    const patch = {}, next = { ...(rec.meaning || {}) };
    const stamp = o => ({ ...o, by: me, at: serverTimestamp() });
    for(const k of KEYS){
      if(!canWrite(k)) continue;
      const old = part(k);
      let val = null, same;
      if(k === "words"){
        const list = smWords(f(k).value);
        if(list.length) val = { list, lang: smLang(list) };
        same = JSON.stringify(list) === JSON.stringify((old && old.list) || []);
      }else{
        const text = f(k).value.trim().replace(/\s+/g, " ").slice(0, SM_MAX);
        if(text) val = { text };
        same = text === ((old && old.text) || "");
      }
      if(same) continue;
      // one part at a time: what someone else wrote meanwhile is never sent back over
      patch["meaning." + k] = val ? stamp(val) : deleteField();
      if(val) next[k] = { ...val, by: me }; else delete next[k];
    }
    if(!Object.keys(patch).length){ if(opts.bulk) opts.next(); else paint(); return; }
    // offline, the write would wait unseen and the button hang: keep the words in the form
    if(navigator.onLine === false){ msg.innerHTML = AFDCore.tHTML("mean.offline", m); return; }
    btn.disabled = true; msg.textContent = "";
    try{
      await updateDoc(doc(CFG.db, "afd_entries", rec.entryId, "recordings", rec.recordingId), patch);
      rec.meaning = next;
      if(!opts.bulk){ paint(); return; }
      edit(false);                          // as saved, and no longer "unsaved"
      opts.onSaved(rec); opts.next(true);
    }catch(e){
      console.warn("[AFD] meaning", e);
      msg.innerHTML = AFDCore.tHTML("card.failed", m); btn.disabled = false;
    }
  }

  if(opts.bulk && me) edit(false); else paint();
  // a steward may also change what others wrote; known a moment later
  if(me) amSteward().then(s => { if(!s) return; steward = true;
    if(box.querySelector(".sm-edit")) box.querySelectorAll("[readonly]").forEach(x => x.removeAttribute("readonly"));
    else paint(); });
  return box;
}

function buildVoiceRow(rec, thumbEl, playBtn, setUrl, onErased){
  const row=document.createElement("div");
  row.className="voice-row"; row.setAttribute("aria-pressed","false");
  const play=document.createElement("button");
  play.className="vr-play"; play.setAttribute("aria-label", playLabel(rec));
  if(rec.displayName) play.title=rec.displayName;
  const vrWave = (rec.envelope && rec.envelope.length)
    ? `<span class="vr-wave"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${boxBars(rec.envelope, 40)}</svg></span>`
    : `<span class="vr-wave"></span>`;
  const avSm=`<span class="av-sm" style="background:${rec.avatar.bg}">${rec.avatar.svg}</span>`;
  const cap = avCaption(rec);
  const avBlock = cap.length
    ? `<span class="av-wrap">${avSm}${cap.map((t,i)=>`<span class="av-name${i===0 && rec.displayName ? "" : " av-town"}">${escapeHtml(t)}</span>`).join("")}</span>`
    : avSm;
  play.innerHTML=avBlock+
    noteLangTag(rec)+
    vrWave+
    `<svg class="pl" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
  play.addEventListener("click",()=>{
    const parent=row.parentElement;
    if(parent) parent.querySelectorAll(".voice-row").forEach(x=>x.setAttribute("aria-pressed","false"));
    row.setAttribute("aria-pressed","true");
    playVoiceInto(rec, thumbEl, playBtn, setUrl);
  });
  wireNoteLang(play, rec);                   // your own note: its pill changes the language
  row.appendChild(play);

  const send = sendVoiceBtn(rec);              // only while other people can hear it
  if(!rec.mine) row.appendChild(send);
  if(!rec.mine) row.appendChild(flagBtn(rec, ()=>{
    if(typeof onErased==="function") onErased();
    row.style.transition="opacity .25s ease"; row.style.opacity="0";
    setTimeout(()=>row.remove(), 250);
  }));

  if(rec.mine && rec.consent!=="deleted"){
    const controls=document.createElement("div");
    controls.className="vr-controls";

    /* Withdraw / Restore — the consent lever, AFTER the recording is saved and
       public. "My brother won't let me publish that" → hide it from the shared
       pool, kept safe and restorable. Reversible, so no confirm.
       (Try again — the quality redo — is not here; it lives at recording time in
       the recorder's review card as "Record again", before anything is saved.) */
    const ctl=document.createElement("button");
    ctl.className="voice-ctl";
    // Who can hear this take, said in words, only while the answer is "just you".
    const status=document.createElement("span");
    status.className="vr-status";
    const paint=()=>{
      send.hidden = rec.consent!=="public" || rec.held || rec.modHidden;
      // Held or hidden by a steward (10-26): say so, and don't offer Share —
      // the rules won't let it play until a steward decides. Erase stays.
      if(rec.held || rec.modHidden){
        row.classList.add("withdrawn"); ctl.hidden = true; status.hidden = false;
        const k = rec.held ? "voice.held" : "voice.modhidden";
        status.textContent = (AFDCore.STRINGS[k].icon || "") + " " + AFDCore.t(k, CFG.mode());
        return;
      }
      const withdrawn = rec.consent==="withdrawn";
      const fresh = withdrawn && rec.neverShared===true;     // private from the start
      row.classList.toggle("withdrawn", withdrawn);
      ctl.classList.toggle("restore", withdrawn);
      status.hidden = !withdrawn;
      status.textContent = withdrawn ? "\u{1F512} " + AFDCore.t("voice.private", CFG.mode()) : "";
      ctl.textContent = !withdrawn ? AFDCore.t("voice.takeback", CFG.mode())
                      : fresh ? AFDCore.t("voice.share", CFG.mode())
                      : AFDCore.t("voice.shareagain", CFG.mode());
      ctl.setAttribute("aria-label", AFDCore.t(!withdrawn ? "voice.withdraw.label"
                      : fresh ? "voice.share.label" : "voice.restore.label", CFG.mode()));
    };
    paint();
    ctl.addEventListener("click", async ()=>{
      ctl.disabled=true;
      const ok=await setConsent(rec, rec.consent==="public" ? "withdrawn" : "public");
      ctl.disabled=false;
      if(ok){ if(rec.consent==="public") rec.neverShared=false; paint(); }
    });
    controls.appendChild(send);
    controls.appendChild(ctl);

    /* Erase — right to erasure. There is NO client hard-delete: Firestore and
       Storage both deny it by rule. The atom is destroyed server-side by a purge
       Function that acts on consent=="deleted"; the client's job is only to set
       that state (same write path as Withdraw — a self-speaker needs no artifact).
       Two-tap to arm so a stray touch can't trigger it; irreversible once set,
       so no undo lever is offered. */
    const erase=document.createElement("button");
    erase.className="voice-ctl erase";
    erase.textContent=AFDCore.t("voice.erase", CFG.mode());
    erase.setAttribute("aria-label", AFDCore.t("voice.erase.label", CFG.mode()));
    let armed=false, armTimer=null;
    const disarm=()=>{ armed=false; erase.classList.remove("armed"); erase.textContent=AFDCore.t("voice.erase", CFG.mode());
      erase.setAttribute("aria-label", AFDCore.t("voice.erase.label", CFG.mode()));
      if(armTimer){ clearTimeout(armTimer); armTimer=null; } };
    erase.addEventListener("click", async ()=>{
      if(!armed){
        armed=true; erase.classList.add("armed"); erase.textContent=AFDCore.t("voice.erase.confirm", CFG.mode());
        erase.setAttribute("aria-label", AFDCore.t("withdraw.proof.erase.confirm", CFG.mode()));
        armTimer=setTimeout(disarm, 4000);
        return;
      }
      if(armTimer){ clearTimeout(armTimer); armTimer=null; }
      erase.disabled=true;
      const ok=await setConsent(rec,"deleted");
      if(ok){
        if(typeof onErased==="function") onErased();   // drop the voices count by one
        row.style.transition="opacity .25s ease"; row.style.opacity="0";
        setTimeout(()=>row.remove(), 250);
      } else { erase.disabled=false; disarm(); }
    });
    controls.appendChild(erase);

    row.appendChild(controls);
    row.appendChild(status);                 // own line under the voice, never squeezing the play button
  }
  if(isSentence(rec) && rec.consent!=="deleted") row.appendChild(meaningBlock(rec));
  return row;
}

function buildVoices(container, recs, thumbEl, playBtn, setUrl){
  container.innerHTML="";
  if(!recs.length) return;

  // reveal the slot's "none yet" once the last take in this slot is erased
  const showEmpty = ()=>{ const e=container.closest(".slot")?.querySelector(".slot-empty"); if(e) e.removeAttribute("hidden"); };

  if(recs.length===1 && !recs[0].mine){
    // one voice, someone else's: the avatar, with Report beside it (10-26)
    const solo=document.createElement("div"); solo.className="solo-voice";
    solo.appendChild(voiceAvatarBtn(recs[0], thumbEl, playBtn, setUrl));
    solo.appendChild(sendVoiceBtn(recs[0]));
    const mean = isSentence(recs[0]) ? meaningBlock(recs[0]) : null;
    solo.appendChild(flagBtn(recs[0], ()=>{ solo.remove(); if(mean) mean.remove(); showEmpty(); }));
    container.appendChild(solo); if(mean) container.appendChild(mean); return;
  }
  if(recs.length===1){                       // a single voice, but it's yours → show the row to manage it
    const solo=document.createElement("div"); solo.className="voices-list";
    solo.appendChild(buildVoiceRow(recs[0], thumbEl, playBtn, setUrl, showEmpty));
    container.appendChild(solo); return;
  }

  const live = recs.slice();                 // mutable working copy → chip stays truthful after erases
  const chip=document.createElement("button");
  chip.className="voices-chip"; chip.setAttribute("aria-expanded","false");
  chip.innerHTML=`<span class="peeks"></span><span class="count"></span>`+
    `<svg class="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;
  const peeksEl=chip.querySelector(".peeks"), countEl=chip.querySelector(".count");

  const list=document.createElement("div");
  list.className="voices-list hidden";

  const paintChip = ()=>{
    countEl.textContent = live.length;
    chip.setAttribute("aria-label", live.length+" voices");
    // peeks follow the live set, so erasing one of the first three refreshes the faces
    peeksEl.innerHTML = live.slice(0,3).map(r=>`<span class="peek" style="background:${r.avatar.bg}">${r.avatar.svg}</span>`).join("");
  };
  const eraseRec = (rec)=>{
    const i=live.indexOf(rec); if(i>=0) live.splice(i,1);
    if(live.length===0){ chip.remove(); list.remove(); showEmpty(); return; }
    paintChip();
  };

  recs.forEach(rec=> list.appendChild(buildVoiceRow(rec, thumbEl, playBtn, setUrl, ()=>eraseRec(rec))));
  paintChip();

  chip.addEventListener("click",()=>{
    const open = list.classList.toggle("hidden")===false;
    chip.setAttribute("aria-expanded", String(open));
    chip.classList.toggle("open", open);
  });

  container.appendChild(chip);
  container.appendChild(list);
}

/* ---- spellings: the word written in letters (10-15) ----------------------
   afd_entries/{entryId}/spellings/{writerUid}: any number per card, one per
   writer, each attributed, none canonical (no ranking, no "approved"). The
   instance says which script (AFDInstance.spelling); with no such block the
   whole feature stays out of sight. Never shown in sound mode: that tier is
   for people who don't read.
   The dictionary list primes every card's spellings with ONE collection-group
   read (primeAllSpellings); a card shown anywhere else reads its own. */
const _spellCache = new Map();          // entryId -> Promise<Array<spelling>>
let _allSpellsP = null, _allSpellsAt = 0;
function spellingsOn(){ return !!(window.AFDInstance && window.AFDInstance.spelling); }
function spellRow(sn){
  const d = sn.data() || {};
  return { by: d.by || sn.id, text: String(d.text || ""), lang: d.lang || "",
           at: d.at && d.at.toMillis ? d.at.toMillis() : 0, hidden: !!d.hiddenAt };
}
// oldest first: an order, not a ranking — the first writer isn't "right"
const byWritten = (a, b) => (a.at || Infinity) - (b.at || Infinity);
function primeAllSpellings(){
  if(!spellingsOn() || !CFG.db) return Promise.resolve(null);
  // a list redrawn within a minute (a display-mode change, Home) reuses the read
  if(!_allSpellsP || Date.now() - _allSpellsAt > 60000){
    _allSpellsAt = Date.now(); _spellCache.clear();
    _allSpellsP = getDocs(collectionGroup(CFG.db, "spellings")).then(snap => {
      const by = new Map();
      for(const s of snap.docs){
        const e = s.ref.parent && s.ref.parent.parent; if(!e) continue;
        if(!by.has(e.id)) by.set(e.id, []);
        by.get(e.id).push(spellRow(s));
      }
      for(const l of by.values()) l.sort(byWritten);
      return by;
    }).catch(e => { console.warn("[AFD] spellings", e); return null; });
  }
  return _allSpellsP;
}
function spellingsFor(entryId){
  if(!spellingsOn() || !CFG.db) return Promise.resolve([]);
  if(!_spellCache.has(entryId)) _spellCache.set(entryId, (async () => {
    if(_allSpellsP){ const all = await _allSpellsP; if(all) return all.get(entryId) || []; }
    try{
      const snap = await getDocs(collection(CFG.db, "afd_entries", entryId, "spellings"));
      return snap.docs.map(spellRow).sort(byWritten);
    }catch(e){ console.warn("[AFD] spellings", e); return []; }
  })());
  return _spellCache.get(entryId);
}
// The card header's headword: the spellings people wrote, distinct ones only,
// two at most then "+n". Empty when there are none (or in sound mode).
function paintHeadSpelling(gc, list){
  if(!gc) return;
  let sp = gc.querySelector(".spell");
  const shown = [...new Set((list || []).filter(x => !x.hidden).map(x => x.text))];
  gc.classList.toggle("has-spell", shown.length > 0 && CFG.mode() !== "sound");
  if(!shown.length || CFG.mode() === "sound"){ if(sp) sp.remove(); return; }
  if(!sp){
    sp = document.createElement("span"); sp.className = "spell";
    sp.setAttribute("dir", AFDCore.spellingDir()); sp.setAttribute("lang", AFDCore.spellingLang());
  }
  sp.textContent = shown.slice(0, 2).join(" · ") + (shown.length > 2 ? "  +" + (shown.length - 2) : "");
  gc.prepend(sp);
}
function spellingSection(entryId, gc){
  const m = CFG.mode();
  const sec = document.createElement("div");
  sec.className = "slot slot-spell";
  if(!spellingsOn() || m === "sound"){ sec.hidden = true; return sec; }
  const L = (AFDCore.STRINGS || {})["card.spell.label"] || { en:"", ar:"" };
  sec.innerHTML =
    `<div class="slot-head"><span class="slot-label">${m==="bridge" ? biPair(L) : '<span class="ar solo">'+escapeHtml(L.ar)+'</span>'}</span>` +
    `<span class="slot-empty" hidden>${biLabel("slot.none")}</span></div>` +
    `<div class="spell-list"></div><div class="spell-tools"></div>`;
  const listEl = sec.querySelector(".spell-list"), toolsEl = sec.querySelector(".spell-tools"),
        emptyEl = sec.querySelector(".slot-empty");
  const dir = AFDCore.spellingDir(), lang = AFDCore.spellingLang();

  async function paint(){
    const list = await spellingsFor(entryId);
    const u = CFG.user(), me = u && !u.isAnonymous ? u.uid : null;
    const steward = me ? await amSteward() : false;
    // others see what isn't hidden; a writer always sees their own; a steward sees all
    const visible = list.filter(x => !x.hidden || x.by === me || steward);
    listEl.innerHTML = "";
    for(const x of visible){
      const row = document.createElement("div"); row.className = "spell-row" + (x.hidden ? " is-hidden" : "");
      const w = document.createElement("span"); w.className = "spell-text";
      w.setAttribute("dir", dir); w.setAttribute("lang", x.lang || lang); w.textContent = x.text;
      const cap = document.createElement("span"); cap.className = "spell-by";
      row.appendChild(w); row.appendChild(cap);
      if(x.by === me) cap.textContent = AFDCore.t("card.spell.mine", m);
      else stewardProfile(x.by).then(p => { if(p && p.known && p.displayName) cap.textContent = AFDCore.tf("card.spell.by", m, { name: p.displayName }); });
      if(x.hidden){ const h = document.createElement("span"); h.className = "spell-flag"; h.textContent = AFDCore.t("card.spell.hidden", m); row.appendChild(h); }
      if(steward){
        const b = document.createElement("button"); b.type = "button"; b.className = "wt-btn spell-hide";
        b.textContent = AFDCore.t(x.hidden ? "card.spell.show" : "card.spell.hide", m);
        b.onclick = async (e) => {
          e.stopPropagation(); b.disabled = true;
          try{
            await updateDoc(doc(CFG.db, "afd_entries", entryId, "spellings", x.by),
                            { hiddenAt: x.hidden ? deleteField() : serverTimestamp() });
            x.hidden = !x.hidden; paint(); paintHeadSpelling(gc, list);
          }catch(err){ console.warn("[AFD] hide spelling", err); CFG.banner(AFDCore.t("card.failed", m)); b.disabled = false; }
        };
        row.appendChild(b);
      }
      listEl.appendChild(row);
    }
    emptyEl.hidden = visible.length > 0 || !me;
    // nothing written and nobody signed in to write it: no section at all
    sec.hidden = !visible.length && !me;
    paintTools(list, me);
  }

  function paintTools(list, me){
    toolsEl.innerHTML = "";
    if(!me) return;
    const mine = list.find(x => x.by === me);
    const open = document.createElement("button"); open.type = "button"; open.className = "wt-btn";
    open.innerHTML = "✍️ " + AFDCore.tHTML(mine ? "card.spell.edit" : "card.spell.add", m);
    const ed = document.createElement("div"); ed.className = "wt-tags spell-edit"; ed.hidden = true;
    ed.innerHTML =
      `<input type="text" maxlength="60" autocomplete="off" spellcheck="false" dir="${escapeHtml(dir)}" lang="${escapeHtml(lang)}">` +
      `<p class="wt-note">${AFDCore.tHTML("card.spell.hint", m)}</p>` +
      `<div class="spell-btns"><button type="button" class="wt-btn wt-save">${AFDCore.tHTML("card.spell.save", m)}</button>` +
      (mine ? `<button type="button" class="wt-btn wt-remove">${AFDCore.tHTML("card.spell.remove", m)}</button>` : "") + `</div>`;
    const inp = ed.querySelector("input");
    open.onclick = (e) => { e.stopPropagation(); ed.hidden = !ed.hidden; if(!ed.hidden){ inp.value = mine ? mine.text : ""; inp.focus(); } };
    ed.querySelector(".wt-save").onclick = async (e) => {
      e.stopPropagation();
      const text = AFDCore.spellingText(inp.value).slice(0, 60);
      if(!text) return;
      const sv = e.currentTarget; sv.disabled = true;
      const data = { text, searchKey: AFDCore.spellingKey(text).slice(0, 60), lang: AFDCore.spellingLang() };
      const ref_ = doc(CFG.db, "afd_entries", entryId, "spellings", me);
      try{
        // an edit only touches the words (a steward's "hidden" stays put);
        // a first spelling creates the doc, attributed to its writer
        if(mine) await updateDoc(ref_, { ...data, at: serverTimestamp() });
        else     await setDoc(ref_, { ...data, by: me, at: serverTimestamp() });
        if(mine) Object.assign(mine, data);
        else list.push({ by: me, text, lang: data.lang, at: Date.now(), hidden: false });
        paint(); paintHeadSpelling(gc, list);
      }catch(err){ console.warn("[AFD] save spelling", err); CFG.banner(AFDCore.t("card.failed", m)); sv.disabled = false; }
    };
    const rm = ed.querySelector(".wt-remove");
    if(rm) rm.onclick = async (e) => {
      e.stopPropagation(); rm.disabled = true;
      try{
        await deleteDoc(doc(CFG.db, "afd_entries", entryId, "spellings", me));
        const i = list.indexOf(mine); if(i >= 0) list.splice(i, 1);
        paint(); paintHeadSpelling(gc, list);
      }catch(err){ console.warn("[AFD] remove spelling", err); CFG.banner(AFDCore.t("card.failed", m)); rm.disabled = false; }
    };
    toolsEl.appendChild(open); toolsEl.appendChild(ed);
  }

  paint();
  return sec;
}

/* ---- translation: the word's meaning in Arabic and English, written on the
   card (11-11) ---------------------------------------------------------------
   Its own editable slot, so a translation is added right here rather than hidden
   under "Edit word". Arabic first and larger — most Hakli speakers read Arabic,
   not English. The gloss lives on the entry doc (gloss / glossAr), which only the
   word's creator or a steward may write (afd-firestore faceEditOK), so everyone
   else just reads the translations here and in the header. Kept apart from the
   Hakli spelling above, which is the word itself, not a translation. */
async function translationSection(entryId, meta, paintFace){
  const m = CFG.mode();
  const sec = document.createElement("div");
  sec.className = "slot slot-tr";
  if(m === "sound"){ sec.hidden = true; return sec; }     // non-readers: no written translations
  const u = CFG.user();
  // Who may write the translation (11-13, decision "b"): FILL an empty gloss — any
  // signed-in (non-anon) contributor, on a contributed or seeded word alike, so a
  // word added without its Arabic isn't stuck on the one person who made the card.
  // EDIT an existing one — the card's creator, a steward, or whoever last wrote the
  // gloss (so the person who filled it can fix their own typo); anyone else's gloss
  // is never silently overwritten. Firestore rules enforce the same split
  // (translationWriteOK / faceEditOK).
  const canEditExisting = !!u && ((meta.source==="user" && meta.createdBy===u.uid)
                                  || meta.editedBy===u.uid || await amSteward());
  const canFillEmpty = !!u && !u.isAnonymous;
  const L = AFDCore.STRINGS["slot.translation"] || { en:"TRANSLATION", ar:"الترجمة" };
  const labelHtml = m==="bridge" ? biPair(L)
                                 : '<span class="ar solo">'+escapeHtml(L.ar)+'</span>';
  sec.innerHTML = `<div class="slot-head"><span class="slot-label">${labelHtml}</span></div><div class="tr-body"></div>`;
  const body = sec.querySelector(".tr-body");
  const plus = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>`;

  function paint(){
    const has = !!(meta.glossAr || meta.gloss);
    // An existing translation is the creator's/steward's/filler's to edit; an empty
    // one is open to any signed-in contributor to fill (decision "b").
    const canWrite = has ? canEditExisting : (canEditExisting || canFillEmpty);
    body.innerHTML = "";
    if(canWrite){
      // The add/edit affordance. No read-only reprint of the gloss: the card header
      // already carries it (bold Hakli + grey Arabic/English), so echoing it here
      // just doubled it on screen (11-13). The form opens prefilled when one exists.
      sec.hidden = false;
      const btn=document.createElement("button"); btn.type="button"; btn.className="slot-add tr-open";
      btn.innerHTML = plus + " " + "<span>" + biLabel("add.show.write") + "</span>";
      btn.addEventListener("click", openEditor);
      body.appendChild(btn);
    }else if(!has){
      // Nobody signed in to write it and nothing written yet: a quiet "none".
      sec.hidden = false;
      const none=document.createElement("span"); none.className="slot-empty"; none.innerHTML=biLabel("slot.none");
      body.appendChild(none);
    }else{
      // A translation exists and this viewer can't edit it → drop the whole slot so
      // it isn't a labelled section repeating what the header already shows.
      sec.hidden = true;
    }
  }

  function openEditor(){
    body.innerHTML = "";
    const form=document.createElement("div"); form.className="tr-edit";
    const field=(f, dir)=>`<label class="wt-field"><span>${AFDCore.tHTML(f==="ar"?"card.edit.ar":"card.edit.en", m)}</span>`+
      `<input type="text" data-f="${f}" dir="${dir}" maxlength="80" autocomplete="off"></label>`;
    form.innerHTML = field("ar","rtl") + field("en","ltr") +   // Arabic first
      `<div class="tr-btns"><button type="button" class="wt-btn wt-save tr-save">${AFDCore.tHTML("card.edit.save", m)}</button>`+
      `<button type="button" class="wt-btn tr-cancel">${AFDCore.tHTML("card.cancel", m)}</button></div>`;
    const inF=(f)=> form.querySelector(`[data-f="${f}"]`);
    inF("ar").value = meta.glossAr || ""; inF("en").value = meta.gloss || "";
    body.appendChild(form); inF("ar").focus();
    form.querySelector(".tr-cancel").addEventListener("click", paint);
    form.querySelector(".tr-save").addEventListener("click", async ()=>{
      const ar=inF("ar").value.trim().replace(/\s+/g," ").slice(0,80);
      const en=inF("en").value.trim().replace(/\s+/g," ").slice(0,80);
      const glosses={}; if(en) glosses.en=en; if(ar) glosses.ar=ar;
      const sv=form.querySelector(".tr-save"); sv.disabled=true;
      try{
        await updateDoc(doc(CFG.db,"afd_entries",entryId), {
          gloss:en, glossAr:ar,
          glosses: Object.keys(glosses).length ? glosses : deleteField(),
          editedAt: serverTimestamp(), editedBy: u.uid });
        meta.gloss=en; meta.glossAr=ar; meta.glosses=glosses; meta.editedBy=u.uid;
        if(typeof paintFace==="function") paintFace(meta);
        paint();
      }catch(e){ console.warn("[AFD] translation", e); CFG.banner(AFDCore.t("card.failed", m)); sv.disabled=false; }
    });
  }

  paint();
  return sec;
}

function slotSection(labelKey, type, entryId, recs, thumbEl, playBtn, setUrl){
  const L=(AFDCore.STRINGS||{})[labelKey] || { en:labelKey, ar:labelKey };
  const labelAr=L.ar;
  const s=document.createElement("div");
  s.className="slot slot-"+type;
  const has = recs && recs.length;
  // Every slot carries its own "+ add" right under it (10-14: the word's own used
  // to be only the "Say it yourself" button at the foot of the card, which people
  // didn't find). The word goes to the recorder on that word (#entryId — the
  // recorder's default tab is Word); sentence/meaning add the type to the hash.
  const addKey = { word:"slot.add.word", context:"slot.add.sentence", note:"slot.add.note", say:"slot.add.say" }[type] || "slot.add.say";
  // the combined "say something" slot records as a note (the surviving bucket)
  const hashType = type === "say" ? "note" : type;
  const addHash = encodeURIComponent(entryId) + (type==="word" ? "" : "|" + hashType);
  const addLink =
    `<a class="slot-add" href="${CFG.recorderUrl}#${addHash}">` +
    `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg> <span>${biLabel(addKey)}</span></a>`;
  // sound view (non-readers): the slot wears its icon (🔊 💬 📖 🗒), not Arabic text
  const m = CFG.mode();
  const labelHtml = (m === "sound" && L.icon)
      ? '<span class="slot-ic" aria-hidden="true">' + escapeHtml(L.icon) + '</span>'
      : m === "bridge" ? biPair(L)
                     : '<span class="ar solo">' + escapeHtml(labelAr) + '</span>';
  s.innerHTML =
    `<div class="slot-head"><span class="slot-label">${labelHtml}</span>` +
    // no signal: an empty slot may not be empty, so don't say "none yet"
    `<span class="slot-empty"${(has || voicesOffline(entryId))?" hidden":""}>${biLabel("slot.none")}</span></div>` +
    `<div class="slot-body"></div>` + addLink;
  if(has) buildVoices(s.querySelector(".slot-body"), recs, thumbEl, playBtn, setUrl);
  return s;
}

/* ---- share a word (to recruit speakers) ----------------------------------
   A word is already a link (index.html#ent_…), and so is one voice on it
   (#ent_…/code), so sharing is just a message around the link: the
   phone's share sheet where there is one (WhatsApp, SMS…), else straight to
   WhatsApp. The words of the message follow the reader's tier: auto sends
   Arabic then English, script and sound send Arabic. A word nobody can hear yet
   asks for a first voice instead. (The link preview is the site's own og image:
   static hosting never sees the #ent_ part, so it can't be per-word.)
   Always a link, never the audio itself (12-30): a file in someone's chat plays
   on after the speaker takes their voice back, and people agree to be heard in
   the app. */
async function sendLink(entryId, voice, meta, keyFor, mode){
  const url = new URL("index.html#" + encodeURIComponent(entryId) + (voice ? "/" + voiceCode(voice) : ""), location.href).href;
  const line = (lang) => {
    const w = lang === "ar" ? (meta.glossAr || meta.gloss) : (meta.gloss || meta.glossAr);
    return AFDCore.STRINGS[keyFor(w)][lang].split("{w}").join(w || "");
  };
  const text = (meta.pic ? meta.pic + " " : "") + (mode === "bridge" ? line("ar") + "\n" + line("en") : line("ar"));
  try{ if(navigator.share){ await navigator.share({ text, url }); return; } }
  catch(e){ if(e && e.name === "AbortError") return; }
  window.open("https://wa.me/?text=" + encodeURIComponent(text + "\n" + url), "_blank", "noopener");
}
// voice: the recording to open on top, if one is meant (add.html: the take just made)
function shareEntry(entryId, meta, heard, mode, voice){
  return sendLink(entryId, voice, meta, w => !w ? "card.share.heard0" : heard ? "card.share.heard" : "card.share.unheard", mode);
}

/* ---- "your voice mattered" — in-app, nothing tracked --------------------------
   On a word the viewer has a voice on, a quiet line at the top of the open card:
   how many OTHER people (distinct speakers) have said it too, or — on their own
   word that nobody else has said yet — a nudge to share it. Then the count of
   public voices is remembered on THIS phone (localStorage, nowhere else), so the
   collapsed card can show "+n" when more voices arrive. Uses only what the
   card already loaded; no listen counting, no messages sent. */
function seenCount(entryId){
  try{ const v = localStorage.getItem("afd.seen." + entryId); return v == null ? null : +v; }catch(_){ return null; }
}
function feedback(entryId, meta, recs, detail, hc){
  const mine = recs.filter(r => r.mine);
  // Opening the card is "seen", even when this phone no longer has a voice of
  // its own on it (signed in as someone else, a voice withdrawn or moved by a
  // join…): otherwise the "+n" it remembered could never clear (11-08, Dhofar).
  if(!mine.length){ if(seenCount(entryId) != null) rememberSeen(entryId, hc); return; }
  const others = new Set(recs.filter(r => !r.mine && r.consent==="public")
                             .map(r => (r.uid||"") + "|" + (r.speakerId||"")));
  const creator = meta.source==="user" && CFG.user() && meta.createdBy===CFG.user().uid;
  const m = CFG.mode();
  // in the reader's tier, like the rest of the card (tHTML: auto = Arabic over English)
  let html = null;
  if(others.size === 1) html = AFDCore.tHTML("card.fb.others1", m);
  else if(others.size > 1){
    const x = AFDCore.STRINGS["card.fb.othersN"], n = String(others.size);
    const ar = `<span class="bi-ar" dir="rtl">${escapeHtml(x.ar.split("{n}").join(n))}</span>`;
    html = m==="bridge" ? ar + `<small class="sub"><bdi dir="ltr">${escapeHtml(x.en.split("{n}").join(n))}</bdi></small>` : ar;
  }
  else if(creator && mine.some(r => r.consent==="public")) html = AFDCore.tHTML("card.fb.first", m);
  if(html){
    const n=document.createElement("div"); n.className="fb-note"; n.setAttribute("role","status");
    n.innerHTML = html;
    detail.insertBefore(n, detail.firstChild);
  }
  rememberSeen(entryId, hc);
}
function rememberSeen(entryId, hc){
  entryCounts(entryId).then(c => {
    try{ localStorage.setItem("afd.seen." + entryId, String(c.word + c.context + c.definition + c.note)); }catch(_){}
    hc && hc.querySelector(".fb-new")?.remove();
  });
}

async function entryCard(res, lead){
  const el = document.createElement("div");
  el.className = "card" + (lead ? " lead open" : "");
  // A lead card opens at once, so start fetching its voices now, alongside the
  // entry doc, instead of after it.
  let playable = lead ? listPlayable(res.entryId) : null;

  // entry metadata (public). Fall back gracefully if absent.
  let meta={}, known=null;      // known: true/false once Firestore has answered; null if it couldn't
  // The list hands over the doc it already read (res.meta, 10-15) — one read of
  // afd_entries for every card instead of one getDoc each.
  if(res.meta){ known=true; meta={ ...res.meta }; }
  else{ try{ const sn = await getDoc(doc(CFG.db,"afd_entries",res.entryId)); known=sn.exists(); if(known) meta=sn.data(); }catch(_){} }
  primeCounts(res.entryId, meta.voices);
  // No signal (or a slow one) → the entry doc can't load, and every card used to
  // collapse into an anonymous identicon. The 40 seeded words ship with the app
  // (afd-words.js), so fill picture / gloss / domain from there. Firestore still
  // wins whenever it answered.
  if(!meta.pic || !meta.gloss){
    const w = localWord(res.entryId);
    if(w) meta = { ...meta, pic: meta.pic || w.pic, gloss: meta.gloss || w.en,
                   glossAr: meta.glossAr || w.ar, domain: meta.domain || w.dom };
  }
  { const w = localWord(res.entryId); if(w && w.img) meta.defaultImage = w.img; }
  const glossEn = meta.gloss || res.gloss || "";
  const glossAr = meta.glossAr || meta.ar || "";
  const tile = domainColor(meta.domain || res.entryId);
  const letterFallback = glossEn ? glossEn.trim()[0].toUpperCase() : "\u2022";
  const scriptLabel = glossAr || meta.ref || "";

  const thumbHtml =
    `<div class="thumb" style="--tile:${tile}" data-img="${escapeHtml(faceImage(meta))}" ` +
    `data-pic="${escapeHtml(meta.pic||"")}" data-script="${escapeHtml(scriptLabel)}" ` +
    `data-letter="${escapeHtml(letterFallback)}" data-entry="${escapeHtml(res.entryId)}"></div>`;
  let glossHtml;
  if(CFG.mode()==="sound"){
    glossHtml = `<div class="gloss" aria-hidden="true"></div>`;
  }else if(CFG.mode()==="script"){
    const ar = glossAr || meta.ref || "";
    glossHtml = `<div class="gloss">${ar?`<span class="glossar solo">${escapeHtml(ar)}</span>`:""}</div>`;
  }else{
    // no language pills in the header (11-11): dark English + light-grey Arabic
    // already tell the two translations apart, and bold amber is only ever Hakli
    glossHtml = `<div class="gloss">${escapeHtml(glossEn)}${glossAr?`<span class="glossar">${escapeHtml(glossAr)}</span>`:""}</div>`;
  }
  const playHtml  = `<button class="play" aria-label="Play pronunciation"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>${DOTS}</button>`;
  const chevHtml  = lead ? "" : `<span class="card-chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>`;

  el.innerHTML =
    `<div class="head">${thumbHtml}${glossHtml}${playHtml}${chevHtml}</div>` +
    `<div class="detail"></div>`;

  const playBtn = el.querySelector(".play");
  const thumbEl = el.querySelector(".thumb");
  const detail  = el.querySelector(".detail");

  // A word with no voice yet shows an "add your voice" mic in place of the ▶, so
  // the first tap records on that word instead of hitting a dead end that only
  // shakes. Set once the counts confirm it's empty (not merely offline). 11-10
  let addVoiceHref = null;
  function makeAddVoice(){
    addVoiceHref = CFG.recorderUrl + "#" + encodeURIComponent(res.entryId);
    playBtn.classList.add("addvoice");
    playBtn.setAttribute("aria-label", AFDCore.t("slot.add.word", CFG.mode()));
    playBtn.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M8 21h8"/></svg>`;
  }

  // Collapsed header shows the entry's IDENTITY (emoji / identicon / script word).
  // The sound-shape (waveform, in sound tier) is painted when the detail loads.
  // A contributor's photo (add.html "show it") outranks the emoji.
  if(faceImage(meta)) thumbEl.innerHTML = thumbImg(faceImage(meta));
  else if(meta.pic) thumbEl.innerHTML = AFDCore.picHTML(meta.pic);   // picture first in every tier (drawn, or one-colour emoji: 12-13)
  // No picture → the identicon, in every tier (10-14: the Arabic-only tier used to
  // put the word itself here, which overflowed on long words and repeated the
  // text right beside it — and made the same card look different by tier).
  else thumbEl.innerHTML = AFDCore.identicon(res.entryId);
  // compact voice counts on the collapsed header (wordless icons, tier-safe)
  const gc=el.querySelector(".gloss");
  const tagsEl=document.createElement("div"); tagsEl.className="tags";
  const paintTags=(ts)=>{ tagsEl.innerHTML=(CFG.mode()==="sound"?[]:(ts||[])).map(t=>`<span class="tag">${escapeHtml(t)}</span>`).join(""); };
  paintTags(meta.tags);
  if(gc) gc.appendChild(tagsEl);
  // the word as people wrote it, ahead of the translations (filled in when the
  // spellings arrive; the list primes them all at once)
  if(gc && spellingsOn() && CFG.mode()!=="sound")
    spellingsFor(res.entryId).then(l => paintHeadSpelling(gc, l));
  // Repaint the picture and the text after an in-place edit (word tools), the
  // same way the header was first drawn; tags and voice counts stay put.
  const paintFace=(mt)=>{
    if(faceImage(mt)) thumbEl.innerHTML = thumbImg(faceImage(mt));
    else if(mt.pic) thumbEl.innerHTML = AFDCore.picHTML(mt.pic);
    else thumbEl.innerHTML = AFDCore.identicon(res.entryId);
    thumbEl.dataset.pic = mt.pic || "";
    thumbEl.dataset.img = faceImage(mt);
    if(!gc || CFG.mode()==="sound") return;
    [...gc.childNodes].forEach(n=>{ if(n.nodeType===3 || (n.classList && (n.classList.contains("glossar") || n.classList.contains("gl-pill")))) n.remove(); });
    const ar = mt.glossAr || mt.ref || "";
    const arSpan = (cls)=> Object.assign(document.createElement("span"), { className:cls, textContent:ar });
    const parts = CFG.mode()==="script"
      ? (ar ? [arSpan("glossar solo")] : [])
      : [document.createTextNode(mt.gloss||""), ...(mt.glossAr ? [arSpan("glossar")] : [])];
    gc.prepend(...parts);
    const sp = gc.querySelector(".spell"); if(sp) gc.prepend(sp);   // the spelling stays the headword
  };
  let hc=null;
  if(gc){ hc=document.createElement("div"); hc.className="head-counts"; gc.appendChild(hc); }
  entryCounts(res.entryId).then(c=>{
    const say = c.definition + c.note, total = c.word + c.context + say;
    if(total === 0 && !voicesOffline(res.entryId)) makeAddVoice();
    if(hc){
      // the count row — hide zeros, enlarge what remains (🔊 word · 💬 sentence · 🗒 say)
      hc.innerHTML = [ c.word ? `<span>\u{1F50A} ${c.word}</span>` : "",
                       c.context ? `<span>\u{1F4AC} ${c.context}</span>` : "",
                       say ? `<span>\u{1F5D2} ${say}</span>` : "" ].join("");
      // voices added since this phone last opened the word → a small "+n"
      const was = seenCount(res.entryId), now = total;
      if(was != null && now > was){
        const nb=document.createElement("span"); nb.className="fb-new";
        nb.textContent="+"+(now-was)+" \u{1F50A}"; nb.title=AFDCore.t("card.fb.new", CFG.mode());
        nb.setAttribute("aria-label", nb.title); hc.appendChild(nb);
      }
    }
  });

  let currentUrl=null, firstPlayable=null, detailP=null;
  let playSent=null, sentHeard=null;       // a voice this card was opened for (res.voice)
  const setUrl = (u)=>{ currentUrl = u; };

  // Detail (voices, slots, playback) is EXPENSIVE — listPlayable resolves a Storage
  // URL per recording — so it loads lazily, only when the card opens. This is what
  // lets the dictionary render 40 cards without hundreds of Storage calls up front.
  // Every caller shares the ONE load: a play tap that lands while the open-tap's
  // load is still in flight must wait for it, not read "no voice yet" from a
  // half-loaded card (seen on a slow phone: the note, then the voice under it).
  function loadDetail(){ return detailP || (detailP = buildDetail()); }
  async function buildDetail(){
    let dots=null;
    const dotsT=setTimeout(()=>{ dots=document.createElement("div"); dots.className="ldots-row"; dots.setAttribute("role","status");
      dots.setAttribute("aria-label", AFDCore.t("tools.loading", CFG.mode())); dots.innerHTML=DOTS; detail.prepend(dots); }, 250);
    let recs;
    // Play order (12-16): a steward may have put voices first in a slot. Any of
    // those the newest-first page didn't reach are fetched by id, so the voice
    // meant to play first is on the card even when it is an older one.
    const order = (meta.voiceOrder && typeof meta.voiceOrder === "object") ? meta.voiceOrder : {};
    const ordered = (list, slot) => AFDCore.byVoiceOrder(list, order[slot], r => r.recordingId);
    try{
      recs = await (playable || listPlayable(res.entryId));
      const have = new Set(recs.map(r => r.recordingId));
      const miss = [...new Set([].concat(order.word || [], order.context || [], order.say || []))]
                     .filter(id => typeof id === "string" && !have.has(id)).slice(0, 12);
      if(miss.length){
        const extra = await listPlayable(res.entryId, { ids: miss });
        const next = recs.next; recs = recs.concat(extra); recs.next = next;
      }
    }
    finally{ clearTimeout(dotsT); if(dots) dots.remove(); }
    recs.forEach(r => { r.word = meta; });                  // what a sent voice's message says
    const wordRecs    = ordered(recs.filter(r => (r.type||"word")==="word"), "word");
    const contextRecs = ordered(recs.filter(r => r.type==="context"), "context");
    // meaning + voice notes are one slot now (three slots, 11-10): a definition is
    // a kind of thing said about the word. Old definitions still show here.
    const sayRecs     = ordered(recs.filter(r => r.type==="definition" || r.type==="note"), "say");
    firstPlayable = (wordRecs[0]||recs[0])?.url || null;
    if(currentUrl==null) currentUrl = firstPlayable;
    applyBox(thumbEl, CFG.mode(), wordRecs.length?wordRecs:recs);   // now paint the sound-shape in sound tier
    feedback(res.entryId, meta, recs, detail, hc);
    // Opened from a link to one voice (sendVoiceBtn): that voice sits at the top
    // with one big Listen button, in place of the card's own ▶. Taken back since,
    // hidden or erased: say it isn't available any more (not why, and not whose),
    // over the rest of the word.
    if(res.voice){
      const isIt = r => [r.recordingId, r.cameFrom].some(id => id && (voiceCode(id)===res.voice || id===res.voice));
      let sent = recs.find(isIt);
      for(let at = recs.next; !sent && at; ){              // an older voice: look through the later pages
        const page = await listPlayable(res.entryId, { after: at });
        sent = page.find(isIt); at = page.next;
      }
      if(sent){
        const box=document.createElement("div"); box.className="sent-voice";
        box.innerHTML=`<p class="sent-lab">${biLabel("send.voice.got")}</p>`+
          `<button type="button" class="sent-play"><svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>`+
          `${CFG.mode()==="sound" ? "" : `<span>${biLabel("welcome.listen")}</span>`}</button>`;
        const listen = box.querySelector(".sent-play");
        listen.setAttribute("aria-label", playLabel(sent));
        const play = ()=>{ playInto(listen, sent.url, null, sent.type); return audioEl; };
        listen.addEventListener("click", play);
        box.addEventListener("click", ()=>{ listen.classList.remove("waiting"); if(sentHeard) sentHeard(); });
        sent.word = meta;
        box.appendChild(buildVoiceRow(sent, thumbEl, listen, setUrl, ()=>box.remove()));
        detail.appendChild(box);
        el.classList.add("has-sent");
        currentUrl = firstPlayable = sent.url;
        // Try to play it on opening. A phone usually refuses sound on a page
        // nobody has touched yet; then the button pulses until it is tapped.
        playSent = (heard)=>{
          sentHeard = heard; listen.classList.add("waiting");
          play().addEventListener("playing", ()=>{ listen.classList.remove("waiting"); heard(); }, { once:true });
        };
      }else if(!voicesOffline(res.entryId)){
        const gone=document.createElement("div"); gone.className="novoice sent-gone"; gone.setAttribute("role","status");
        gone.innerHTML=`<span>${AFDCore.tHTML("send.voice.gone", CFG.mode())}</span>`;
        detail.appendChild(gone);
      }
    }
    // no signal: say so above the slots, so empty slots don't read as "nobody said it"
    if(voicesOffline(res.entryId)){
      const off=document.createElement("div"); off.className="novoice offline"; off.setAttribute("role","status");
      off.innerHTML=`<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 8.8a15 15 0 0 1 4.2-2.6M9.5 5.2A15 15 0 0 1 22 8.8M5 12.5a10 10 0 0 1 3-1.9M13 10.3a10 10 0 0 1 6 2.2M8.5 16.4a5 5 0 0 1 7 0"/><path d="M12 20h.01"/><path d="m2 2 20 20"/></svg>`+
        `<span>${AFDCore.tHTML(recs.length ? "card.offline.some" : "card.offline", CFG.mode())}</span>`;
      detail.appendChild(off);
    }
    let wordSlot = slotSection("slot.word","word",res.entryId, wordRecs, thumbEl, playBtn, setUrl);
    let ctxSlot  = slotSection("slot.sentence","context",res.entryId, contextRecs, null, playBtn, ()=>{});
    let saySlot  = slotSection("slot.say","say",res.entryId, sayRecs, null, playBtn, ()=>{});
    // Audio-first order (11-13): the three spoken slots lead — word · sentence ·
    // say-something — then the written translation add/edit, and the Hakli spelling
    // list last. The bold Hakli headword is painted into the card header separately
    // (paintHeadSpelling at card build), so it still shows up top wherever the
    // spelling list sits in the body.
    detail.appendChild(wordSlot);
    detail.appendChild(ctxSlot);
    detail.appendChild(saySlot);
    detail.appendChild(await translationSection(res.entryId, meta, paintFace));
    detail.appendChild(spellingSection(res.entryId, gc));
    // More voices (10-19): the card holds a page of public voices, newest first.
    // When there are more, one row under the slots fetches the next page and the
    // slots are redrawn with every voice so far; a slot whose list was open stays
    // open. The "+n" is how many more the word's own count says there are.
    if(recs.next){
      const more=document.createElement("button");
      more.type="button"; more.className="sayit more-voices";
      const allRecs = recs.slice(); let cursor = recs.next;
      const paintMore = async ()=>{
        const c = await entryCounts(res.entryId);
        const left = (c.word + c.context + c.definition) - allRecs.filter(r => r.consent==="public").length;
        more.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 12h4M21 10v4"/></svg>` +
          (CFG.mode()==="sound" ? "" : `<span>${biLabel("card.more")}</span>`) +
          (left > 0 ? `<span class="more-n">+${left}</span>` : "");
        more.setAttribute("aria-label", AFDCore.t("card.more", CFG.mode()) + (left > 0 ? " +" + left : ""));
      };
      paintMore();
      more.addEventListener("click", async (e)=>{
        e.stopPropagation(); if(more.disabled) return;
        more.disabled = true; const done = busyBtn(more);
        let page = [];
        try{ page = await listPlayable(res.entryId, { after: cursor }); }
        finally{ done(); more.disabled = false; }
        try{ AFDCore.track("voices", "more", { n: page.length }); }catch(_){}   // not "play": it would count as a voice played
        const have = new Set(allRecs.map(r => r.recordingId));
        page.forEach(r => { r.word = meta; });
        for(const r of page) if(!have.has(r.recordingId)) allRecs.push(r);
        cursor = page.next;
        const wasOpen = (sl)=> !!sl.querySelector(".voices-chip.open");
        const redraw = (old, key, type, list, th, set)=>{
          const fresh = slotSection(key, type, res.entryId, list, th, playBtn, set);
          if(wasOpen(old)){ const ch = fresh.querySelector(".voices-chip"); if(ch) ch.click(); }
          old.replaceWith(fresh); return fresh;
        };
        wordSlot = redraw(wordSlot, "slot.word", "word", ordered(allRecs.filter(r => (r.type||"word")==="word"), "word"), thumbEl, setUrl);
        ctxSlot  = redraw(ctxSlot, "slot.sentence", "context", ordered(allRecs.filter(r => r.type==="context"), "context"), null, ()=>{});
        saySlot  = redraw(saySlot, "slot.say", "say", ordered(allRecs.filter(r => r.type==="definition" || r.type==="note"), "say"), null, ()=>{});
        if(cursor) paintMore(); else more.remove();
      });
      detail.appendChild(more);
    }
    // (10-14) No separate "Say it yourself" button any more: the word slot's own
    // "+ Add a recording" above does the same thing, right where the voice goes.
    // Share — any word, any reader: a heard word invites "say it your way",
    // an unheard one asks for the first voice.
    const share=document.createElement("button");
    share.type="button"; share.className="sayit shareit";
    share.innerHTML=`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>
    ${biLabel("card.share")}`;
    share.addEventListener("click", (e)=>{ e.stopPropagation(); shareEntry(res.entryId, meta, recs.some(r => r.consent==="public"), CFG.mode()); });
    detail.appendChild(share);
    // Report this word (10-26) — anyone but its creator. A contributed word
    // reported as "no permission" is held out of the dictionary until a steward
    // decides; any other reason, and any report on a seeded word, only queues (the steward still hears about it).
    const me = CFG.user();
    if(!(me && meta.source==="user" && meta.createdBy===me.uid)){
      const rp=document.createElement("button");
      rp.type="button"; rp.className="sayit reportit";
      rp.innerHTML = CFG.mode()==="sound" ? "\u2691" : "\u2691 "+biLabel("flag.btn.card");
      rp.setAttribute("aria-label", AFDCore.t("flag.btn.card", CFG.mode()==="sound" ? "bridge" : CFG.mode()));
      rp.addEventListener("click", async (e)=>{
        e.stopPropagation();
        const u = CFG.user();
        const r = await reportSheet({ db:CFG.db, store:CFG.store, user:CFG.user, mode:CFG.mode(),
          kind:"card", entryId:res.entryId, face:thumbEl.innerHTML,
          holdable: meta.source==="user" && !(u && meta.createdBy===u.uid)
                    && !meta.heldAt && !meta.hiddenAt && !meta.removedAt && !meta.modClearedAt });
        if(r==="held"){ meta.heldAt = Date.now(); el.style.transition="opacity .25s ease"; el.style.opacity="0"; setTimeout(()=>el.remove(), 250); }
      });
      detail.appendChild(rp);
    }
    wordTools(res.entryId, meta, recs, el, detail, paintTags, paintFace);
    return firstPlayable;
  }

  // A word with no voice used to swallow the tap silently, which reads as
  // "broken". Instead: open the card, say (in the reader's tier) that nobody has
  // recorded it yet, and draw the eye to the word's "+ Add a recording" — the
  // one thing to do. The note sits just above THE WORD, so the add is under it.
  function noVoice(){
    el.classList.add("open");
    const say = detail.querySelector(".slot-word .slot-add");
    const wordSlot = detail.querySelector(".slot-word");
    let n = detail.querySelector(".novoice");
    if(!n){
      n = document.createElement("div"); n.className = "novoice"; n.setAttribute("role","status");
      n.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg>` +
                    `<span>${AFDCore.tHTML(voicesOffline(res.entryId) ? "card.offline" : "card.novoice", CFG.mode())}</span>`;
      if(wordSlot) detail.insertBefore(n, wordSlot); else detail.appendChild(n);
    }
    try{ AFDCore.track("play", "novoice", { x: voicesOffline(res.entryId) ? "offline" : "" }); }catch(_){}
    playBtn.classList.remove("afd-novoice-shake"); void playBtn.offsetWidth; playBtn.classList.add("afd-novoice-shake");
    if(say){ say.classList.remove("afd-novoice-pulse"); void say.offsetWidth; say.classList.add("afd-novoice-pulse"); }
    try{ n.scrollIntoView({ block:"nearest", behavior:"smooth" }); }catch(_){}
  }
  playBtn.addEventListener("click", (e)=>{ e.stopPropagation();
    if(addVoiceHref){ location.href = addVoiceHref; return; }   // voiceless word → add your voice
    if(currentUrl){ playInto(playBtn, currentUrl); return; }
    const done = busyBtn(playBtn);             // dots from the tap, through the load, until it sounds
    loadDetail().then(()=>{ if(currentUrl) playInto(playBtn, currentUrl, done); else { done(); noVoice(); } }, done);
  });
  el.querySelector(".head").addEventListener("click", (e)=>{
    if(e.target.closest(".play")) return;
    const opening = !el.classList.contains("open");
    el.classList.toggle("open", opening);
    if(opening) loadDetail().then(()=>{ if(currentUrl) playInto(playBtn, currentUrl); });
  });

  // Open without playing — used to put back cards that were open before the
  // view mode changed (index.html reskinView), so a language switch doesn't
  // fold the word you were reading.
  el._afdOpen = ()=>{ el.classList.add("open"); return loadDetail(); };

  if(lead) await loadDetail();          // lead opens on render → load now (keeps autoplay + firstPlayable)
  // removed by its creator, hidden by a steward (steward.html) or held after a
  // report (10-26): either way it
  // stays out of the dictionary, search and old links
  // missing: Firestore answered "no such entry" and it isn't a seeded word either —
  // a mistyped or cut-off link. (No answer at all, e.g. offline, is NOT missing.)
  // (10-26) held after a report: out of sight too, until a steward decides
  // joined into another card by a steward (#6): out of sight like a removed one,
  // and movedTo points at the survivor so a deep link can follow the pointer.
  return { el, playBtn, removed: !!(meta.removedAt || meta.hiddenAt || meta.heldAt || meta.mergedInto),
           movedTo: meta.mergedInto || null, playSent,
           missing: known===false && !localWord(res.entryId), get firstPlayable(){ return firstPlayable; } };
}

export { meaningBlock, voicesOffline, voiceFace, primeCounts, primeAllSpellings, spellingsFor, entryCard, shareEntry, slotSection, playVoiceInto, setConsent, withdrawSpeaker, voiceAvatarBtn, buildVoiceRow, buildVoices, entryCounts, listPlayable, envelopeFor, downsampleEnv, boxBars, paintBox, applyBox, faunaAvatar, domainColor, playInto, hashInt, escapeHtml };
