/* ============================================================================
   afd-tools.js — Arabic / Arabic + English for the steward's tool pages
   (steward.html, prompts/admin.html, warm.html), plus the two pieces they all
   show: the top menu (mountHead) and the steward sign-in card (mountSignin).
   Their look is afd-tools.css; signing in itself is afd-steward.js.

   Their text lives in AFDCore.STRINGS like the rest of the app, so it is on the
   prompts tool's review list and is translated in one place. These pages are
   text-heavy forms, not the wordless dictionary, so they have two states:
     • Arabic + English — the shared display mode "bridge"
     • Arabic only      — "script" (and "sound", which has no meaning here)
   The switch writes the same setting the dictionary uses, so a person who
   reads Arabic sees Arabic everywhere. Arabic only also turns the page
   right-to-left.

   Markup:  <span data-t="key"></span>           painted with the current mode
            <input data-t-ph="key">              placeholder
   Script:  AFDTools.text(key, vars)  → plain text (textContent, confirm())
            AFDTools.html(key, vars)  → markup (innerHTML)
   In strings, *x* is bold and `x` is code.

   Load after afd-core.js. Bump the ?v= on every page when this file changes.
   ============================================================================ */
window.AFDTools = (function(){
  const C = window.AFDCore;
  const S = () => (C && C.STRINGS) || {};
  let mode = (C && C.getDisplayMode("bridge")) === "bridge" ? "bridge" : "script";
  const listeners = [];

  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
  // A value may be { ar, en } when it differs by language (a duration, say).
  const fill = (t, vars, lang) => String(t).replace(/\{(\w+)\}/g, (m, k) => {
    if(!vars || !(k in vars)) return m;
    const v = vars[k];
    if(v && typeof v === "object") return String(v[lang] != null ? v[lang] : v.en);
    // numbers in Arabic text use Arabic digits, as in the rest of the app
    if(typeof v === "number" && lang === "ar") return v.toLocaleString("ar-EG");
    return String(v);
  });
  const fmt = (t) => esc(t).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*([^*]+)\*/g, "<b>$1</b>");
  const plain = (t) => String(t).replace(/`([^`]+)`/g, "$1").replace(/\*([^*]+)\*/g, "$1");
  function pair(key, vars){
    const s = S()[key];
    if(!s) return { ar: key, en: key };
    return { ar: fill(s.ar || s.en, vars, "ar"), en: fill(s.en, vars, "en") };
  }

  // plain text: "Arabic · English", or Arabic alone
  function text(key, vars){
    const p = pair(key, vars);
    return mode === "bridge" ? plain(p.ar) + " · " + plain(p.en) : plain(p.ar);
  }
  // markup: an Arabic line and an English line (CSS lays them out), or Arabic alone
  function html(key, vars){
    const p = pair(key, vars);
    const ar = '<span class="t-ar" dir="rtl" lang="ar">' + fmt(p.ar) + '</span>';
    return mode === "bridge" ? ar + '<span class="t-en" lang="en">' + fmt(p.en) + '</span>' : ar;
  }

  // A date and time, short, in the page's language (Arabic digits in Arabic only,
  // so it doesn't flip about inside a right-to-left line). whenPair: for {vars}.
  const dt = (ms, loc) => new Date(ms).toLocaleString(loc, { dateStyle:"medium", timeStyle:"short" });
  const when = (ms) => dt(ms, mode === "bridge" ? undefined : "ar-EG");
  const whenPair = (ms) => ({ ar: dt(ms, "ar-EG"), en: dt(ms) });

  function paint(root){
    const r = root || document;
    r.querySelectorAll("[data-t]").forEach(el => { el.innerHTML = html(el.getAttribute("data-t")); });
    r.querySelectorAll("[data-t-ph]").forEach(el => { el.placeholder = text(el.getAttribute("data-t-ph")); });
    if(!root){
      document.documentElement.lang = mode === "bridge" ? "en" : "ar";
      document.documentElement.dir  = mode === "bridge" ? "ltr" : "rtl";
      document.querySelectorAll(".t-switch").forEach(paintSwitch);
    }
  }

  // The switch shows both modes, the one you are in marked (.seg.on); tapping it
  // changes to the other. (12-15: it used to name only the current mode, so in
  // Arabic only it was a bare "عربي" that didn't say what it would do.)
  function paintSwitch(b){
    // each mode's own name, as its readers write it (STRINGS, so it is translated with the rest)
    const seg = (key, m) => { const n = S()[key] || {};
      return '<span class="seg' + (mode === m ? ' on' : '') + '" lang="ar">' + esc(n.ar || n.en || m) + '</span>'; };
    b.innerHTML = seg("tools.mode.ar", "script") + seg("tools.mode.both", "bridge");
    const other = mode === "bridge" ? "tools.switch.toar" : "tools.switch.toboth";
    b.title = text(other); b.setAttribute("aria-label", text(other));
  }
  function setMode(m){
    mode = m === "bridge" ? "bridge" : "script";
    if(C) C.setDisplayMode(mode);
    paint();
    listeners.forEach(fn => { try{ fn(mode); }catch(e){ console.warn("[AFDTools]", e); } });
  }
  function mountSwitch(b){
    b.classList.add("t-switch"); b.type = "button";
    b.addEventListener("click", () => setMode(mode === "bridge" ? "script" : "bridge"));
    paintSwitch(b);
  }

  /* ---- the top row, the same on every steward page (12-30) ------------------
     Always the same five, in the same order and place, with the one you are on
     marked. Each page used to write its own menu, leaving itself out, so every
     item moved when you changed page. `root` is "" or "../" (prompts/). */
  const PAGES = [
    { id:"dictionary", href:"index.html",         ic:"\u{1F4D6}",       key:"tools.nav.dictionary" },
    { id:"words",      href:"steward.html",       ic:"\u{1F5C2}\uFE0F", key:"tools.nav.words" },
    { id:"windows",    href:"prompts/admin.html", ic:"\u{1F5D3}\uFE0F", key:"tools.nav.windows" },
    { id:"prompts",    href:"prompts/index.html", ic:"\u{1F5E3}\uFE0F", key:"tools.nav.prompts" },
    { id:"warm",       href:"warm.html",          ic:"\u{1F525}",       key:"tools.nav.warm" },
  ];
  function mountHead(el, current, root){
    el.className = "navrow";
    el.innerHTML = '<button></button><nav class="menu" aria-label="menu">' + PAGES.map(p =>
      '<a href="' + (root || "") + p.href + '"' + (p.id === current ? ' aria-current="page"' : '') + '>' +
      '<span class="ic" aria-hidden="true">' + p.ic + '</span><span data-t="' + p.key + '"></span></a>').join("") + '</nav>';
    mountSwitch(el.querySelector("button"));
    paint(el);
  }
  // The steward sign-in card. Hidden until afd-steward.js knows it is needed.
  function mountSignin(el){
    el.className = "card hidden";
    el.innerHTML =
      '<h2 data-t="tools.signin.title"></h2>' +
      '<div class="msg" id="authmsg" role="status" data-t="tools.signin.hint"></div>' +
      '<input id="email" type="email" data-t-ph="tools.email" autocomplete="username" />' +
      '<input id="pass" type="password" data-t-ph="tools.password" autocomplete="current-password" />' +
      '<div class="btnrow" style="margin-top:12px"><button class="btn primary" id="dosignin" data-t="tools.signin"></button></div>' +
      '<div class="tip" id="ownBrowser" data-t="tools.ownbrowser"></div>';
    paint(el);
  }

  return {
    get mode(){ return mode; },
    text, html, pair, when, whenPair, paint, setMode, mountSwitch, mountHead, mountSignin,
    onChange(fn){ listeners.push(fn); }
  };
})();
