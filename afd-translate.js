/* ============================================================================
   afd-translate.js — the Translate sentences list (2027-01-02)
   steward.html (a tab) · translate.html (a page of its own, for a helper)

   Every public sentence, one under another: play it, play it slowly, write what
   it means in Arabic, and word by word if possible; "Save and next" (or Ctrl+Enter)
   moves to the next sentence and plays it. The form is the card's own
   (meaningBlock in afd-card.js), so the rules are the same: an empty part is open
   to anyone signed in, a written one to its writer, the uploader or a steward.
   It reads only what the dictionary shows everybody, so no special account is needed.

     initCard({ db, store, mode, user })        // first, from afd-card.js
     const t = mountTranslate(el, { db, store, onCount });
     await t.load(words)    words: [{ id, d }] (read here when left out)
     t.left()               sentences still without a meaning (null until read)
     t.dirty()              something typed and not saved
   Needs AFDTools. Styles: .tr-* in afd-tools.css, .sm-* in afd-card.css.
   ============================================================================ */
import { collection, query, where, getDocs } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { ref, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import { meaningBlock } from "./afd-card.js?v=b0102j";

const Tl = window.AFDTools, H = (k, v) => Tl.html(k, v), T = (k, v) => Tl.text(k, v), esc = window.AFDCore.escHtml;
const has = r => !!(r.meaning && (r.meaning.ar || r.meaning.en));
const hasWords = r => !!(r.meaning && r.meaning.words);
const SHOW = { todo: r => !has(r), words: r => !hasWords(r), all: () => true };

export function mountTranslate(el, { db, store, onCount = () => {} }){
  let items = null, filter = "todo", rows = [], failed = false;    // items: [{ w, r }]; rows: what is on the page
  let player = null, turn = 0;

  async function load(words){
    if(dirty()) return;                          // never over something half written
    if(!items) el.innerHTML = window.AFDCore.dotsHTML(true);
    failed = false;
    try{
      if(!words) words = (await getDocs(collection(db, "afd_entries"))).docs.map(s => ({ id: s.id, d: s.data() || {} }));
      const live = words.filter(({ d }) => !d.hiddenAt && !d.heldAt && !d.removedAt && !d.mergedInto && (d.voices || {}).context > 0);
      const lists = await Promise.all(live.map(async w => {
        const snap = await getDocs(query(collection(db, "afd_entries", w.id, "recordings"), where("allowPlayback", "==", true)));
        return snap.docs.map(s => ({ ...s.data(), recordingId: s.id, entryId: w.id }))
          .filter(r => (r.type || r.phase) === "context" && r.storagePath)
          .map(r => ({ w, r: { ...r, type: "context" } }));
      }));
      if(dirty()) return;
      items = lists.flat();
    }catch(e){
      console.warn("[AFD] translate", e);
      if(!items) failed = (e && (e.code || e.message)) || "error";
    }
    paint(); onCount();
  }

  const left = () => items ? items.filter(x => !has(x.r)).length : null;
  const dirty = () => rows.some(x => x.form.dirty && x.form.dirty());

  async function play(x, rate){
    const mine = ++turn;
    rows.forEach(y => y.el.classList.toggle("now", y === x));
    try{
      if(player) player.pause();
      if(!x.url) x.url = await getDownloadURL(ref(store, x.r.storagePath));
      if(mine !== turn) return;                  // another sentence was asked for meanwhile
      player = new Audio(x.url); player.playbackRate = rate;
      await player.play();
      x.msg.textContent = "";
    }catch(e){ if(mine === turn && !(e && e.name === "AbortError")) x.msg.textContent = T("stw.err.play", { code: (e && (e.code || e.name)) || "error" }); }
  }

  function count(){
    const c = el.querySelector(".tr-count");
    if(c) c.innerHTML = H("trans.count", { n: items.length - left(), m: items.length });
  }

  // The list is drawn on load and when a filter is tapped. After a save only the
  // sentence just done leaves, if this filter no longer wants it ("All" keeps it);
  // the next one takes its place.
  function paint(){
    if(failed){ rows = []; el.innerHTML = `<div class="empty">${H("tools.err.load", { code: failed })}</div>`; return; }
    if(!items) return;
    el.innerHTML = `<div class="tr-bar"><div class="tr-count" role="status"></div><div class="tr-filters">` +
      Object.keys(SHOW).map(k => `<button type="button" class="btn" data-f="${k}" aria-pressed="${k === filter}">${H("trans.f." + k)}</button>`).join("") +
      `</div></div><div class="tr-list"></div><div class="tr-end empty" role="status"></div>`;
    count();
    el.querySelectorAll("[data-f]").forEach(b => b.onclick = () => {
      if(dirty()){ rows.find(x => x.form.dirty && x.form.dirty()).el.scrollIntoView({ block: "center" }); return; }
      filter = b.dataset.f; paint();
    });
    const list = el.querySelector(".tr-list"), end = el.querySelector(".tr-end");
    rows = items.filter(x => SHOW[filter](x.r)).map(x => row(x));
    rows.forEach(x => list.appendChild(x.el));
    if(!rows.length) end.innerHTML = H("stw.todo.done");
  }

  function row({ w, r }){
    const d = w.d, x = { r, el: document.createElement("div") };
    const face = d.image ? `<img src="${esc(d.image)}" alt="" loading="lazy">` : d.pic ? window.AFDCore.picHTML(d.pic) : window.AFDCore.wordPicture(w.id) || "";
    x.el.className = "card tr-row";
    x.el.innerHTML = `<div class="tr-head"><span class="tr-pic" aria-hidden="true">${face}</span>` +
      `<span class="tr-word">${d.glossAr ? `<span dir="rtl" lang="ar">${esc(d.glossAr)}</span>` : ""}${d.gloss && Tl.mode === "bridge" ? `<small lang="en">${esc(d.gloss)}</small>` : ""}</span>` +
      `<span class="tr-ok" aria-hidden="true"${has(r) ? "" : " hidden"}>✓</span>` +
      `<button type="button" class="btn primary tr-play">${H("trans.listen")}</button>` +
      `<button type="button" class="btn tr-slow">${H("trans.slow")}</button></div><div class="msg tr-msg" role="status"></div>`;
    x.msg = x.el.querySelector(".tr-msg");
    x.el.querySelector(".tr-play").onclick = () => play(x, 1);
    x.el.querySelector(".tr-slow").onclick = () => play(x, .7);
    x.form = meaningBlock(r, { bulk: true,
      onSaved: () => { x.el.querySelector(".tr-ok").hidden = !has(r); count(); onCount(); },
      next: saved => {
        x.msg.textContent = "";
        // words alone are kept, but the sentence still has no meaning: say so and wait
        // (Save again with nothing new moves on)
        if(saved && !has(r) && hasWords(r)){
          x.msg.innerHTML = H("trans.need");
          const ar = x.el.querySelector('[data-k="ar"]'); if(ar) ar.focus();
          return;
        }
        const n = rows[rows.indexOf(x) + 1];
        if(!SHOW[filter](r)){ x.el.remove(); rows = rows.filter(y => y !== x); }
        if(!n){ rows.forEach(y => y.el.classList.remove("now")); el.querySelector(".tr-end").innerHTML = H("trans.end"); return; }
        n.el.scrollIntoView({ block: "start", behavior: "smooth" });
        const box = n.el.querySelector('[data-k="ar"]'); if(box) box.focus({ preventScroll: true });
        play(n, 1);
      } });
    x.el.insertBefore(x.form, x.msg);
    return x;
  }

  Tl.onChange(() => { if(!dirty()) paint(); });
  window.addEventListener("beforeunload", e => { if(dirty()){ e.preventDefault(); e.returnValue = ""; } });
  return { load, left, dirty };
}
