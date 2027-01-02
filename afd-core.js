/* ============================================================================
   afd-core.js — the shared core for every AFD surface (dictionary / find / add)

   Loaded as a plain classic script BEFORE each page's own scripts, so it is
   available synchronously as window.AFDCore to both the classic recorder logic
   and the find.html module. This is step 1 of collapsing the app to one
   dictionary surface + two verbs (find, add): the pieces that were copy-pasted
   across pages now live here once.

   Bump the ?v= query on the <script src> when this file changes, so GitHub Pages
   serves the new copy instead of a cached one.
   ============================================================================ */
window.AFDCore = (function(){
  "use strict";

  /* ---- entry identity -------------------------------------------------------
     The canonical word-id → entryId mapping. MUST stay byte-for-byte in sync
     with seed-entries.mjs, which computes the same slug in Node and therefore
     can't read this browser global. If you change one, change both. */
  function entrySlug(id){
    return String(id)
      .normalize("NFKD").replace(/[\u0300-\u036f]/g,"")
      .toLowerCase().trim()
      .replace(/[^a-z0-9]+/g,"_")
      .replace(/^_+|_+$/g,"");
  }
  function entryIdFor(id){ return "ent_" + entrySlug(id); }

  /* A brand-new, contributor-created entry. Audio-first: no text is required, so
     the id can't be slugged from a gloss — we mint a random, collision-free id in
     the SAME "ent_" space as seeded words. The "u_" segment marks it as user-made
     at a glance in logs / Firestore; the authoritative provenance is the doc's
     source:"user" field. identicon(seed) keys off this id, so the entry has a
     stable visual identity the instant it exists, with no picture assigned. */
  function mintEntryId(){
    let rand;
    try{ rand = crypto.randomUUID().replace(/-/g,""); }
    catch(_){ rand = Date.now().toString(36) + Math.random().toString(36).slice(2); }
    return "ent_u_" + rand.slice(0,12);
  }

  /* ---- display tier ---------------------------------------------------------
     One setting shared by every surface, persisted under a single key so a
     speaker sets it once and the whole app obeys.
       sound  = picture + Hakli audio only (no text) — the non-reader view
       script = picture + Arabic text
       bridge = picture + Arabic + English (the two-script "bridge" view; was "auto") */
  const DISP_MODES = ["bridge", "sound", "script"];
  const DISP_KEY   = "afd_display_mode";
  function getDisplayMode(fallback){
    try{
      let m = localStorage.getItem(DISP_KEY);
      if(m === "auto") m = "bridge";               // migrate the renamed value (auto → bridge, 11-10)
      if(m && DISP_MODES.includes(m)) return m;
    }catch(_){}
    return DISP_MODES.includes(fallback) ? fallback : "bridge";
  }
  function setDisplayMode(m){
    if(!DISP_MODES.includes(m)) return;
    let was = null;
    try{ was = localStorage.getItem(DISP_KEY); localStorage.setItem(DISP_KEY, m); }catch(_){}
    if(was !== m) track("mode", m);              // usage counts (afd_events): which view people choose
  }

  /* ---- quiet = the lighter spoken mode — how much does the app say TO you? ---
     A separate axis from the display tier (tier = how words are SHOWN; quiet =
     how much the app NARRATES). Four kinds of sound, and quiet touches only one:
       content   — the Hakli recordings. Always plays.
       asked     — sound the person just asked for: a long-pressed button's
                   label, a tapped ▶ / "hear in English". Always plays — they
                   asked for it.
       narration — sound the app volunteers: spoken hints on arrival, guidance
                   between steps. The scaffolding a speaker outgrows. Plays
                   only in the sound view (11-10); quiet silences it there too.
       question  — also volunteered, but the person has to DECIDE something:
                   a permission, whose voice it is, which word, which language.
                   Plays in the sound view, quiet or not (2027-01-02, Marty: a
                   permission question is never muted for someone who can't read).
     Every volunteered interface sound must go through playUI(url, "narration")
     or playUI(url, "question") (or check mayPlayUI), never a bare Audio.
     Persisted shared, like the display mode. See ROADMAP "Mute / quiet mode". */
  const QUIET_KEY = "afd_quiet";
  const quietSubs = new Set();
  let uiNarration = null, uiNarrationKind = "";  // the volunteered clip playing now, if any, and its kind
  /* 11-10, from the field: a spoken step prompt still playing when someone
     pressed record ended up IN the recording. While any page is recording
     (setCapturing(true)), every interface sound stops at once and none can
     start — including one that was still loading when the press came. */
  const uiAudios = new Set();
  let capturing = false;
  /* ---- languages, named one way everywhere (11-10) ----------------------
     The dictionary's own language first, then Arabic, then English — the order
     of the voice-note question, Add's translation boxes and the card. A pill
     marks a TRANSLATION or a note's language; bold amber marks the Hakli word
     itself, so the pill for the dictionary's own language is amber-tinted and
     every other pill is a quiet neutral. Each pill names its language in that
     language (حَكلي · عربي · English), the same in every view. */
  function ownLang(){ const I = (typeof window !== "undefined" && window.AFDInstance) || {}; return (I.language && I.language.code) || "qhk"; }
  function langs(){ return [ownLang(), "ar", "en"]; }
  const PILL_CSS = `.lang-pill{display:inline-block;font:600 11px/1.5 "IBM Plex Sans Arabic","IBM Plex Sans",system-ui,sans-serif;
    padding:0 8px;border-radius:9px;background:rgba(31,58,52,.08);color:#3E6B57;white-space:nowrap;vertical-align:middle;
    letter-spacing:0;margin-inline:6px 0}
  .lang-pill[data-own]{background:rgba(198,135,63,.17);color:#8a5a22}
  @media (prefers-color-scheme:dark){.lang-pill{background:rgba(223,234,229,.1);color:#9cc4ae}.lang-pill[data-own]{background:rgba(224,176,98,.18);color:#e0b062}}`;
  // The Hakli tag is the Dhofari ḥ (the mode mark), not a letter in a system font.
  const HAKLI_MARK = `<svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true" style="width:1.25em;height:1.25em;vertical-align:-0.22em;display:inline-block"><path d="M 55.42,92.00 C 54.40,91.91 52.53,90.96 51.50,90.01 C 50.48,89.06 49.96,88.75 49.29,86.28 C 48.61,83.80 47.63,78.55 47.45,75.18 C 47.27,71.81 48.48,68.39 48.21,66.06 C 47.94,63.74 45.90,63.35 45.82,61.23 C 45.73,59.11 47.79,55.10 47.70,53.32 C 47.61,51.54 46.83,50.92 45.28,50.57 C 43.73,50.23 40.79,49.69 38.40,51.25 C 36.00,52.81 33.20,58.06 30.93,59.93 C 28.66,61.80 26.09,61.32 24.77,62.46 C 23.46,63.59 23.20,64.88 23.03,66.72 C 22.86,68.57 23.95,71.90 23.74,73.53 C 23.53,75.16 23.06,75.64 21.75,76.50 C 20.44,77.36 17.26,78.87 15.88,78.71 C 14.49,78.54 13.56,78.09 13.46,75.51 C 13.36,72.93 13.59,68.41 15.29,63.21 C 16.98,58.01 21.10,48.11 23.61,44.31 C 26.13,40.52 27.75,42.93 30.38,40.44 C 33.00,37.95 36.34,32.44 39.38,29.37 C 42.42,26.31 46.98,23.63 48.61,22.04 C 50.24,20.44 49.47,20.94 49.15,19.82 C 48.82,18.70 46.37,17.28 46.67,15.31 C 46.96,13.34 49.71,8.68 50.92,8.00 C 52.12,7.32 52.60,7.96 53.90,11.25 C 55.20,14.53 56.94,24.41 58.72,27.70 C 60.49,31.00 62.53,29.29 64.54,31.01 C 66.55,32.73 67.85,35.99 70.80,38.02 C 73.75,40.06 79.94,41.75 82.23,43.21 C 84.51,44.68 83.96,44.73 84.53,46.78 C 85.11,48.84 85.34,49.58 85.67,55.52 C 86.01,61.46 86.60,77.54 86.54,82.43 C 86.48,87.32 85.93,84.44 85.30,84.86 C 84.67,85.28 84.24,85.93 82.77,84.94 C 81.31,83.95 77.41,81.55 76.50,78.92 C 75.59,76.28 77.60,72.43 77.31,69.14 C 77.02,65.84 75.84,61.96 74.77,59.14 C 73.70,56.32 72.74,54.79 70.91,52.22 C 69.08,49.65 65.99,45.73 63.77,43.73 C 61.56,41.74 59.06,40.79 57.62,40.25 C 56.18,39.70 55.52,39.70 55.11,40.47 C 54.71,41.24 54.26,42.61 55.20,44.86 C 56.14,47.11 60.28,51.05 60.76,53.98 C 61.25,56.91 58.33,59.69 58.13,62.44 C 57.92,65.18 59.43,66.56 59.54,70.46 C 59.64,74.36 59.08,82.49 58.76,85.84 C 58.45,89.19 58.19,89.53 57.63,90.56 C 57.08,91.59 56.44,92.09 55.42,92.00 Z"/></svg>`;
  function langPill(code, opt){
    opt = opt || {};
    if(typeof document !== "undefined" && !document.getElementById("afd-pill-css")){
      const st = document.createElement("style"); st.id = "afd-pill-css"; st.textContent = PILL_CSS; (document.head || document.documentElement).appendChild(st);
    }
    const own = code === ownLang();
    const sym = !!opt.symbol;                 // compact symbol tags (ḥ · ع · En) vs spelled-out names
    const S = (k)=> STRINGS[k] || { en:k, ar:k };
    let body, title;
    if(own){
      title = S("lang.pill.own").en;
      body = sym ? HAKLI_MARK : escHtml(S("lang.pill.own").ar);
    } else if(code === "ar"){
      title = S("lang.pill.ar").en;
      body = escHtml(sym ? "ع" : S("lang.pill.ar").ar);
    } else if(code === "en"){
      title = S("lang.pill.en").ar;
      body = escHtml(sym ? "En" : S("lang.pill.en").en);
    } else if(code === "mul"){
      title = (STRINGS["note.lang.mul"]||{}).en || "A mix";
      body = escHtml(sym ? "ع+En" : (S("lang.pill.ar").ar + " + " + S("lang.pill.en").en));
    } else {
      title = String(code || "");
      body = escHtml(title);
    }
    const aria = sym && title ? ` aria-label="${escHtml(title)}"` : "";
    return `<span class="lang-pill${sym ? " lang-pill-sym" : ""}${opt.cls ? " " + opt.cls : ""}" data-lang="${escHtml(code)}"${own ? " data-own" : ""} dir="auto" title="${escHtml(title)}"${aria}>${body}</span>`;
  }

  function hushUI(){
    uiAudios.forEach(a => { try{ a.pause(); }catch(_){} });
    uiAudios.clear(); uiNarration = null;
  }
  function setCapturing(on){ capturing = !!on; if(capturing) hushUI(); }
  function isCapturing(){ return capturing; }
  function getQuiet(){
    try{ return localStorage.getItem(QUIET_KEY) === "1"; }catch(_){ return false; }
  }
  function setQuiet(on){
    on = !!on;
    try{ localStorage.setItem(QUIET_KEY, on ? "1" : "0"); }catch(_){}
    track("quiet", on ? "on" : "off");
    if(on && uiNarration && uiNarrationKind === "narration"){ try{ uiNarration.pause(); }catch(_){} uiNarration = null; }  // hush mid-sentence
    quietSubs.forEach(fn => { try{ fn(on); }catch(_){} });
  }
  function onQuietChange(fn){ quietSubs.add(fn); return () => quietSubs.delete(fn); }
  /* 11-10, from the field: narration is for the people who can't read the
     screen, so it plays only in the SOUND view (the wordless tier, and every
     page's default). In Arabic or Arabic · English the words are on screen, and
     a spoken Hakli hint on arrival surprised readers. A tapped 🔈 / ▶ is ASKED
     for, and plays in every view. Quiet silences narration, never a question. */
  function mayPlayUI(kind){
    if(kind !== "narration" && kind !== "question") return true;
    return getDisplayMode("sound") === "sound" && (kind === "question" || !getQuiet());
  }
  // Play an interface sound; returns the Audio element, or null if quiet held it back.
  function playUI(url, kind){
    kind = kind || "narration";
    if(!url || !mayPlayUI(kind) || capturing) return null;
    const a = new Audio(url);
    uiAudios.add(a);
    const gone = () => uiAudios.delete(a);
    a.addEventListener("ended", gone); a.addEventListener("pause", gone);
    if(kind === "narration" || kind === "question"){
      if(uiNarration){ try{ uiNarration.pause(); }catch(_){} }
      uiNarration = a; uiNarrationKind = kind;
      a.addEventListener("ended", () => { if(uiNarration === a) uiNarration = null; });
    }
    a.play().catch(()=>{});                      // autoplay may be blocked; that's fine
    return a;
  }
  /* playUISeq(urls, kind) — a few short clips one after another, as one prompt.
     Same rules as playUI for each. Anything that stops a clip (a recording
     starting, another prompt) ends the run; stop() does too. */
  function playUISeq(urls, kind){
    let i = 0, now = null, stopped = false;
    const next = () => {
      if(stopped || i >= urls.length) return;
      const a = now = playUI(urls[i++], kind);
      if(!a) return;
      a.addEventListener("ended", next);
      a.addEventListener("error", next);          // one clip that won't load doesn't silence the rest
    };
    next();
    return { stop(){ stopped = true; try{ now && now.pause(); }catch(_){} } };
  }
  // Another tab flipped it → follow along.
  try{ window.addEventListener("storage", e => {
    if(e.key === QUIET_KEY) quietSubs.forEach(fn => { try{ fn(getQuiet()); }catch(_){} });
  }); }catch(_){}

  /* attachQuietToggle(btn) — long-press the display-tier button to toggle quiet
     (fewer spoken prompts). Marty's design: the gesture lives on the tier control (wordless, no new
     button), and a small one-wave speaker bubble rides on that circle while quiet is on —
     on every tier, so a quiet app never looks like a talking one. A plain tap
     still cycles the tier; the click that follows a long-press is swallowed.
     Feedback: the bubble, a short buzz where supported, and (when the tier shows
     text) a one-line toast. Keyboard: Shift+Enter / Shift+Space toggles. */
  const QUIET_HOLD_MS = 550;
  function injectQuietCSS(){
    if(document.getElementById("afdQuietCSS")) return;
    const st = document.createElement("style"); st.id = "afdQuietCSS";
    st.textContent =
      '[data-quiet-btn]{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;touch-action:manipulation}'+
      '[data-quiet-btn][data-quiet="1"]::before{content:"";position:absolute;top:-3px;inset-inline-end:-3px;'+
        'width:17px;height:17px;border-radius:50%;background:#1F3A34 no-repeat center/11px 11px;'+
        'background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%23EAF1ED%27 stroke-width=%272.4%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27%3E%3Cpath d=%27M11 5 6 9H3v6h3l5 4z%27/%3E%3Cpath d=%27M15.5 9.5a3.5 3.5 0 0 1 0 5%27/%3E%3C/svg%3E");'+
        'box-shadow:0 0 0 2px #FBFCFB;pointer-events:none;animation:afdQuietPop .18s ease-out}'+
      '@keyframes afdQuietPop{from{transform:scale(.4);opacity:0}to{transform:scale(1);opacity:1}}'+
      '@media (prefers-reduced-motion:reduce){[data-quiet-btn][data-quiet="1"]::before{animation:none}}'+
      '.afd-quiet-toast{position:fixed;left:50%;bottom:calc(22px + env(safe-area-inset-bottom));transform:translateX(-50%);'+
        'background:#1F3A34;color:#EAF1ED;padding:9px 16px;border-radius:20px;font:500 14px/1.3 system-ui,sans-serif;'+
        'z-index:9999;max-width:calc(100vw - 32px);text-align:center;pointer-events:none;opacity:0;transition:opacity .2s}'+
      '.afd-quiet-toast.show{opacity:1}'+
      '.afd-quiet-toast small{display:block;opacity:.75;font-size:12px;margin-top:2px}';
    document.head.appendChild(st);
  }
  /* ---- waiting dots (10-15) -----------------------------------------------
     The resin bouncing dots, on every page: dotsHTML() for any wait on the
     network — a save, an upload, a sign-in, a list or card loading — so a wait
     is visible to someone who can't read "Saving…". Inline by default (beside
     or instead of a status line); dotsHTML(true) is the larger, centred block. */
  function injectDotsCSS(){
    if(document.getElementById("afdDotsCSS")) return;
    const st = document.createElement("style"); st.id = "afdDotsCSS";
    st.textContent =
      '.afd-dots{display:inline-flex;gap:4px;align-items:center;vertical-align:middle;color:#C6873F;margin-inline:6px}'+
      '.afd-dots span{width:6px;height:6px;border-radius:50%;background:currentColor;animation:afdDots 1s ease-in-out infinite}'+
      '.afd-dots span:nth-child(2){animation-delay:.15s}.afd-dots span:nth-child(3){animation-delay:.3s}'+
      '.afd-dots.big{display:flex;justify-content:center;gap:9px;padding:28px 0;margin:0}'+
      '.afd-dots.big span{width:11px;height:11px}'+
      '@keyframes afdDots{0%,100%{opacity:.35;transform:translateY(0)}50%{opacity:1;transform:translateY(-5px)}}'+
      '@media (prefers-reduced-motion:reduce){.afd-dots span{animation:none;opacity:.8}}';
    (document.head || document.documentElement).appendChild(st);
  }
  function dotsHTML(big){
    injectDotsCSS();
    return '<span class="afd-dots'+(big?' big':'')+'" role="status" aria-label="…"><span></span><span></span><span></span></span>';
  }

  /* A short haptic confirmation for people who aren't looking at the screen —
     the start and stop of a recording. No-op where the device can't vibrate,
     and skipped when the person has asked for reduced motion (someone sensitive
     to motion may not want buzzes either). The pattern is milliseconds, as
     navigator.vibrate() takes it. */
  function buzz(pattern){
    try{
      if(!navigator.vibrate) return;
      if(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      navigator.vibrate(pattern);
    }catch(_){}
  }

  function quietToast(on){
    const mode = getDisplayMode("bridge");
    if(mode === "sound") return;                 // wordless tier: the bubble says it
    let el = document.querySelector(".afd-quiet-toast");
    if(!el){ el = document.createElement("div"); el.className = "afd-quiet-toast";
      el.setAttribute("role","status"); el.setAttribute("aria-live","polite"); document.body.appendChild(el); }
    el.innerHTML = tHTML(on ? "hdr.quiet.on" : "hdr.quiet.off", mode);
    el.classList.add("show");
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("show"), 2200);
  }
  function attachQuietToggle(btn){
    if(!btn || btn._afdQuiet) return; btn._afdQuiet = true;
    injectQuietCSS();
    btn.setAttribute("data-quiet-btn", "");
    if(getComputedStyle(btn).position === "static") btn.style.position = "relative";
    const baseTitle = btn.getAttribute("title") || "";
    const paint = on => {
      btn.setAttribute("data-quiet", on ? "1" : "0");
      btn.setAttribute("title", baseTitle + (on ? " · fewer spoken prompts (long-press for all)" : " · long-press for fewer spoken prompts"));
    };
    paint(getQuiet());
    onQuietChange(paint);
    const flip = () => {
      const on = !getQuiet(); setQuiet(on);
      try{ navigator.vibrate && navigator.vibrate(on ? [18,40,18] : 30); }catch(_){}
      quietToast(on);
    };
    let timer = null, fired = false;
    const cancel = () => { clearTimeout(timer); timer = null; };
    btn.addEventListener("pointerdown", e => {
      if(e.button && e.button !== 0) return;
      fired = false; cancel();
      timer = setTimeout(() => { timer = null; fired = true; flip(); }, QUIET_HOLD_MS);
    });
    ["pointerup","pointercancel","pointerleave"].forEach(ev => btn.addEventListener(ev, cancel));
    btn.addEventListener("contextmenu", e => e.preventDefault());   // mobile long-press menu
    // Capture phase: at the target, capture listeners run first, so this can
    // swallow the click before the page's own tier-cycling handler sees it.
    btn.addEventListener("click", e => {
      if(fired){ fired = false; e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
    btn.addEventListener("keydown", e => {
      if(e.shiftKey && (e.key === "Enter" || e.key === " ")){ e.preventDefault(); e.stopImmediatePropagation(); flip(); }
    }, true);
  }

  /* ---- microphone capture — the single recording protocol -------------------
     Processing is OFF so the corpus and the speak-to-find query are captured in
     the SAME acoustic space. This is the one place the mic opens; routing both
     surfaces through it is what makes the old find/corpus processing mismatch
     impossible to reintroduce. */
  const MIC_CONSTRAINTS = { audio: {
    echoCancellation: false,   // smears fricatives
    noiseSuppression: false,   // eats quiet consonants
    autoGainControl:  false,   // distorts relative amplitude
    sampleRate: 48000,
    channelCount: 1
  }};

  // Open a stream and report what the device actually gave us.
  // Returns { stream, track, settings, bluetooth, sampleRate, ok }.
  async function openStream(){
    const stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    const track  = stream.getAudioTracks()[0];
    const settings = (track && track.getSettings) ? track.getSettings() : {};
    const label = ((track && track.label) || "").toLowerCase();
    // Bluetooth hands-free profile runs at 8-16 kHz and is invisible to the user.
    const bluetooth = /bluetooth|headset|airpod|hands-free|hfp|sco/.test(label);
    const sampleRate = settings.sampleRate || 0;
    return { stream, track, settings, bluetooth, sampleRate, ok: sampleRate >= 44100 && !bluetooth };
  }

  /* ---- i18n chrome strings -------------------------------------------------
     One keyed table drives every non-gloss UI string. t(key, mode) returns:
       auto   → English
       script → Arabic (falls back to English if a string is missing)
       sound  → the icon if one is defined, else Arabic (Marty's call: fall back
                to Arabic text until a good wordless icon exists)
     Keys use the dotted convention of the spoken-prompt list so the two can be
     reconciled into a single inventory later.

     ⚠ ARABIC NEEDS A NATIVE/DHOFARI REVIEW. These are reasonable MSA defaults so
     the mechanism works end to end; treat the wording as a draft, not authority.

     ⚠ ADD NEW STRINGS AT THE END. The prompts tool numbers its review list by
     position here (A11.1, A11.2, …), so a string inserted mid-list renumbers
     every line after it. test/browser/prompt-numbers.json snapshots the numbers;
     check that its diff only adds lines. */
  const STRINGS = {
    "slot.word":            { en:"THE WORD",           ar:"الكلمة", icon:"🔊" },
    "slot.sentence":        { en:"USED IN A SENTENCE", ar:"مثال في جملة", icon:"💬" },
    // the word's meaning in the contact languages, written on the card (11-11; ar provisional, review)
    "slot.translation":     { en:"TRANSLATION",        ar:"الترجمة", icon:"🔤" },
    "card.cancel":          { en:"Cancel",             ar:"إلغاء" },
    "group.word":           { en:"word",               ar:"كلمة" },
    "group.sentence":       { en:"sentence",           ar:"جملة" },
    "slot.none":            { en:"none yet",           ar:"لا شيء بعد" },
    "slot.add.sentence":    { en:"Add a sentence",     ar:"أضف جملة", icon:"💬" },
    "voice.takeback":       { en:"Withdraw",           ar:"اسحب" },
    "voice.shareagain":     { en:"Restore",            ar:"استرجع" },
    "roster.erased":        { en:"Erased",             ar:"محذوف" },
    "roster.restore.confirm": { en:"Make {spk}'s recordings public again?", ar:"إعادة نشر تسجيلات {spk}؟" },
    // Sharing status on the recording screen: will these takes be heard by others?
    "share.public":   { en:"Public · other people can listen to these takes", ar:"عام · يمكن للآخرين الاستماع إلى هذه التسجيلات", icon:"\u{1F50A}" },
    "share.private":  { en:"Private · only you can hear these takes — tap to change", ar:"خاص · أنت فقط تسمع هذه التسجيلات — اضغط للتغيير", icon:"\u{1F512}" },
    "share.closed":   { en:"Not shared · tap to share this speaker's takes", ar:"غير منشور · اضغط لنشر تسجيلات هذا المتحدّث", icon:"\u{1F512}" },
    "share.erased":   { en:"Not shared · this speaker's recordings were erased", ar:"غير منشور · حُذفت تسجيلات هذا المتحدّث", icon:"\u{1F512}" },
    "share.confirm":  { en:"Share {spk}'s recordings now? Other people will be able to listen to them in the app.", ar:"نشر تسجيلات {spk} الآن؟ سيتمكّن الآخرون من الاستماع إليها في التطبيق." },
    "voice.erase":          { en:"Erase",              ar:"احذف" },
    "voice.erase.confirm":  { en:"Erase for good?",    ar:"حذف نهائي؟" },
    "result.here":          { en:"Here it is",         ar:"ها هو" },
    "result.pick":          { en:"Did you mean…",      ar:"هل تقصد…" },
    "result.sayityourself": { en:"Say it yourself",    ar:"سجّل صوتك" },
    "hdr.display":          { en:"Display",  ar:"العرض" },
    "hdr.signin":           { en:"Sign in",  ar:"دخول" },
    "hdr.account":          { en:"Account",  ar:"حسابي" },
    "hdr.find":             { en:"Find",     ar:"ابحث" },
    "card.novoice":         { en:"No voice yet — be the first to say it", ar:"لا صوت بعد — كن أوّل من يقولها" },
    "entry.addnew":         { en:"Add it to the dictionary", ar:"أضِفها إلى القاموس" },
    "entry.notthese":       { en:"None of these — add a new word", ar:"غير موجودة؟ أضف كلمة جديدة" },
    "action.hear.word":     { en:"Hear the word in English",       ar:"استمع بالإنجليزية" },
    "action.hear.others":   { en:"Hear how others said it in Hakli", ar:"استمع بالحكلية" },
    "record.hold":          { en:"Hold to record",     ar:"اضغط باستمرار للتسجيل" },
    "record.holding":       { en:"Release when finished", ar:"أفلت عند الانتهاء" },
    "record.skip":          { en:"Speaker doesn't know this word", ar:"المتحدّث لا يعرف هذه الكلمة" },
    "review.howsound":      { en:"How did it sound?",   ar:"كيف كان الصوت؟" },
    "review.redo":          { en:"Record again",        ar:"سجّل مرّة أخرى" },
    "review.keep":          { en:"Keep it",             ar:"احتفظ به" },
    "nav.next":             { en:"Next word",           ar:"الكلمة التالية" },
    "nav.prev":             { en:"Previous word",       ar:"الكلمة السابقة" },
    "listen.instruction":   { en:"Hear how other speakers say this word.", ar:"استمع إلى المتحدّثين الآخرين يقولون هذه الكلمة." },
    "compare.title":        { en:"How others said it",  ar:"كيف قالها الآخرون" },
    "compare.looking":      { en:"Looking…",            ar:"جارٍ البحث…" },
    "speaker.switch":       { en:"Switch speaker",      ar:"بدّل المتحدّث" },
    "session.title":        { en:"THIS SESSION",        ar:"هذه الجلسة" },
    "session.upload":       { en:"Upload to the dictionary",  ar:"ارفع إلى القاموس" },
    "session.export":       { en:"Export everything (.zip)",  ar:"صدّر كل شيء (‎.zip‎)" },
    "session.more":         { en:"More", ar:"المزيد" },
    // recorder steps 1–2 — sign-in, profile, speaker, permission, microphone (recorder.html data-str)
    "setup.step": { en:"STEP 1 / 3 · SPEAKER", ar:"الخطوة ١ / ٣ · المتحدِّث" },
    "setup.title": { en:"Hakli Word Recorder", ar:"مُسجِّل كلمات الحَكلي" },
    "setup.signin.title": { en:"Sign in to record", ar:"سجِّل الدخول للتسجيل" },
    "setup.signin.note": { en:"Anyone can listen. Signing in is only needed to add a recording, so each word can be credited.", ar:"يمكن لأيِّ أحدٍ أن يستمع. تسجيل الدخول مطلوبٌ فقط لإضافة تسجيل، حتى يُنسَب كلُّ صوتٍ إلى صاحبه." },
    "setup.google": { en:"Continue with Google", ar:"متابعة عبر Google" },
    "setup.oremail": { en:"or use an email address", ar:"أو استخدم بريدًا إلكترونيًّا" },
    "setup.email": { en:"Email", ar:"البريد الإلكتروني" },
    "setup.password": { en:"Password", ar:"كلمة المرور" },
    "setup.signup": { en:"Create account", ar:"أنشئ حسابًا" },
    "setup.signin": { en:"Sign in", ar:"سجِّل الدخول" },
    "setup.signedin": { en:"Signed in", ar:"تمّ تسجيل الدخول" },
    "setup.listenonly": { en:"Just listen — no account, no microphone", ar:"الاستماع فقط — دون حساب أو ميكروفون" },
    "profile.title": { en:"How you appear", ar:"كيف تظهر" },
    "profile.note": { en:"By default you appear as a nature avatar, no name. You may choose to appear by name — on your own voices only.", ar:"افتراضيًّا تظهر برمزٍ من الطبيعة دون اسم. يمكنك اختيار الظهور باسمك على تسجيلاتك أنت فقط." },
    "profile.obscure": { en:"Obscure — a nature avatar, no name", ar:"مستتر — رمزٌ من الطبيعة، دون اسم" },
    "profile.known": { en:"Known — my name shows on my own voices", ar:"معروف — يظهر اسمي على تسجيلاتي أنا" },
    "profile.name": { en:"Display name", ar:"الاسم كما يظهر" },
    "profile.picture": { en:"Picture (optional)", ar:"صورة (اختياري)" },
    "profile.picture.note": { en:"Your own picture only — don't upload photos of other people.", ar:"صورتك أنت فقط — لا تَرفع صور أشخاصٍ آخرين." },
    "profile.save": { en:"Save how I appear", ar:"حفظ الظهور" },
    "speaker.title": { en:"About the speaker", ar:"عن المتحدِّث" },
    "speaker.about.self": { en:"These details describe your own voice.", ar:"هذه التفاصيل تصف صوتك." },
    "speaker.agent": { en:"I'm recording someone else's voice (I'm not the speaker)", ar:"أُسجِّل صوت شخصٍ آخر (لستُ المتحدِّث)" },
    "speaker.code": { en:"Speaker code", ar:"رمز المتحدِّث" },
    "speaker.town": { en:"Town", ar:"البلدة" },
    "speaker.tribe": { en:"Tribe", ar:"القبيلة" },
    "speaker.age": { en:"Age band", ar:"الفئة العُمرية" },
    "speaker.gender": { en:"Gender", ar:"الجنس" },
    "speaker.nodialect": { en:"No dialect field by design — locality is recorded, variety derived later.", ar:"لا حقلَ للهجة عن قصد — تُسجَّل البلدة وتُشتَقّ اللهجة لاحقًا." },
    "consent.title": { en:"Permission", ar:"الإذن" },
    "consent.separate": { en:"Each permission is separate. The speaker may agree to some and not others.", ar:"كلُّ إذنٍ منفصل. قد يوافق المتحدِّث على بعضها دون بعض." },
    "consent.archive": { en:"Keep these recordings in a language archive", ar:"حفظ هذه التسجيلات في أرشيفٍ لغوي" },
    "consent.ml": { en:"Use these recordings to teach a computer to understand Hakli", ar:"استخدام هذه التسجيلات لتعليم الحاسوب فهم الحَكلي" },
    "consent.play": { en:"Let other people listen to these recordings in the app", ar:"السماح للآخرين بالاستماع إلى هذه التسجيلات في التطبيق" },
    "consent.attr": { en:"How should the speaker be credited?", ar:"كيف يُنسَب التسجيل إلى المتحدِّث؟" },
    "consent.record": { en:"Record the speaker's spoken consent", ar:"سجّل موافقة المتحدِّث المنطوقة" },
    "mic.step": { en:"STEP 2 / 3 · MICROPHONE", ar:"الخطوة ٢ / ٣ · الميكروفون" },
    "mic.title": { en:"Check the microphone", ar:"افحص الميكروفون" },
    "mic.note": { en:"This confirms your phone is capturing enough detail. Recordings below 44,100 Hz can't be used.", ar:"يؤكّد هذا أنّ هاتفك يلتقط تفاصيل كافية. لا يمكن استخدام تسجيلات دون ٤٤٬١٠٠ هرتز." },
    "mic.start": { en:"Turn on the microphone", ar:"شغِّل الميكروفون" },
    "mic.torecord": { en:"Start recording words", ar:"ابدأ تسجيل الكلمات" },
    "mic.retry": { en:"Check again", ar:"افحص مرّة أخرى" },
    "mic.listenonly": { en:"No microphone? Listen to other speakers instead", ar:"لا ميكروفون؟ استمع إلى متحدّثين آخرين بدلًا من ذلك" },
    "speaker.title.agent": { en:"About the person you are recording", ar:"عن الشخص الذي تُسجِّله" },
    "speaker.about.agent": { en:"These details describe the speaker, not you. Town is what the dialect is derived from.", ar:"هذه التفاصيل تصف المتحدِّث، لا أنت. ومن البلدة تُشتَقّ اللهجة." },
    "speaker.recordfor": { en:"Record for this speaker", ar:"سجِّل لهذا المتحدِّث" },
    "mic.err.title": { en:"The microphone didn't open", ar:"لم يُفتَح الميكروفون" },
    "mic.err.body": { en:"Allow microphone access in your browser, then check again.", ar:"اسمح للمتصفّح باستخدام الميكروفون، ثم افحص مرّة أخرى." },
    "mic.ok.title": { en:"Good to record", ar:"جاهز للتسجيل" },
    "mic.ok.body": { en:"This microphone is capturing enough detail.", ar:"هذا الميكروفون يلتقط تفاصيل كافية." },
    "mic.bt.title": { en:"Disconnect the headset", ar:"افصل السمّاعة" },
    "mic.bt.body": { en:"Bluetooth headsets record at telephone quality. Turn Bluetooth off and use the phone's own microphone, then check again.", ar:"سمّاعات البلوتوث تسجّل بجودة الهاتف العادي. أطفئ البلوتوث واستخدم ميكروفون الهاتف نفسه، ثم افحص مرّة أخرى." },
    "mic.level.btn":         { en:"Test the level — say a word", ar:"اختبر مستوى الصوت — قل كلمة" },
    "mic.level.listening":   { en:"Listening… say a word twice", ar:"أستمع… قل كلمة مرّتين" },
    "mic.level.ok.title":    { en:"The level is good", ar:"مستوى الصوت جيّد" },
    "mic.level.ok.body":     { en:"Your voice comes through clearly, without distortion.", ar:"صوتك واضح دون تشويش." },
    "mic.level.loud.title":  { en:"Too loud — the sound distorts", ar:"الصوت مرتفع جدًّا ويتشوّه" },
    "mic.level.loud.body":   { en:"On a computer, lower the input volume (Settings → Sound → Input). On a phone, hold it a little further away.", ar:"على الحاسوب: اخفض مستوى الإدخال (الإعدادات ← الصوت ← الإدخال). على الهاتف: أبعده قليلًا." },
    "mic.level.quiet.title": { en:"Too quiet", ar:"الصوت منخفض جدًّا" },
    "mic.level.quiet.body":  { en:"Move closer to the microphone, or raise the input volume.", ar:"اقترب من الميكروفون أو ارفع مستوى الإدخال." },
    "mic.level.noisy.title": { en:"A lot of background noise", ar:"ضجيج كثير في الخلفية" },
    "mic.level.noisy.body":  { en:"Try a quieter spot, or lower the input volume if it is set high.", ar:"جرّب مكانًا أهدأ، أو اخفض مستوى الإدخال إن كان مرتفعًا." },
    "mic.low.title": { en:"Not enough detail", ar:"التفاصيل غير كافية" },
    "mic.low.body": { en:"This microphone is capturing at {sr} Hz. Recordings need 44,100 Hz or more.", ar:"هذا الميكروفون يلتقط بتردّد {srAr} هرتز. تحتاج التسجيلات إلى ٤٤٬١٠٠ هرتز أو أكثر." },
    // recorder step 1 — restore banner, form placeholders and options (recorder.html data-str)
    "form.town.eg": { en:"Mirbat", ar:"مرباط" },
    "form.tribe.eg": { en:"self-identified", ar:"كما يُعرِّف المتحدِّث نفسه" },
    "form.age.20s": { en:"20s", ar:"العشرينات" },
    "form.age.30s": { en:"30s", ar:"الثلاثينات" },
    "form.age.40s": { en:"40s", ar:"الأربعينات" },
    "form.age.50s": { en:"50s", ar:"الخمسينات" },
    "form.age.60s": { en:"60s", ar:"الستينات" },
    "form.age.70s": { en:"70s", ar:"السبعينات" },
    "form.age.80s": { en:"80s+", ar:"الثمانينات فأكثر" },
    "form.gender.optional": { en:"optional —", ar:"— اختياري" },
    "form.gender.f": { en:"Female", ar:"أنثى" },
    "form.gender.m": { en:"Male", ar:"ذكر" },
    "form.attr.pseudonymous": { en:"By a code name only", ar:"بالاسم الرمزي فقط" },
    "form.attr.named": { en:"By name", ar:"بالاسم" },
    "form.attr.anonymous": { en:"Not at all", ar:"دون نسبة" },
    "town.salalah": { en:"Salalah", ar:"صلالة" },
    "town.mirbat": { en:"Mirbat", ar:"مرباط" },
    "town.taqah": { en:"Taqah", ar:"طاقة" },
    "town.sadah": { en:"Sadah", ar:"سدح" },
    "town.rakhyut": { en:"Rakhyut", ar:"رخيوت" },
    "town.dhalkut": { en:"Dhalkut", ar:"ضلكوت" },
    "restore.count": { en:"Recordings already on this phone: {n}", ar:"التسجيلات المحفوظة على هذا الهاتف: {n}" },
    "restore.hint": { en:"Carry on where you left off, or export them from the bottom of the recording screen.", ar:"تابِع من حيث توقّفت، أو صدِّرها من أسفل شاشة التسجيل." },
    "session.clear":        { en:"Clear this device",   ar:"امسح هذا الجهاز" },
    "session.savednote":    { en:"Recordings are saved on this phone first, then uploaded. Nothing is lost if you go offline — upload again when you have signal.", ar:"تُحفَظ التسجيلات على هذا الهاتف أولًا ثم تُرفَع. لا يضيع شيء إن انقطع الاتصال — أعد الرفع عند توفّر الشبكة." },
    "session.about":        { en:"Part of the Audio First Dictionary. Recordings are saved on this phone and uploaded when you're signed in.", ar:"جزء من قاموس الصوت أولًا. تُحفَظ التسجيلات على هذا الهاتف وتُرفَع عند تسجيل الدخول." },
    "session.norecordings": { en:"No recordings kept yet.", ar:"لا تسجيلات محفوظة بعد." },
    "session.otheracct":    { en:"({n} on this device belong to another account.)", ar:"({n} على هذا الجهاز تخصّ حسابًا آخر.)" },
    "session.summary":      { en:"{n} kept · {up} uploaded.", ar:"{n} محفوظ · {up} مرفوع." },
    "session.othermore":    { en:"{n} more belong to another account on this device.", ar:"و{n} أخرى تخصّ حسابًا آخر على هذا الجهاز." },
    "session.signinupload": { en:"Sign in first to upload.", ar:"سجّل الدخول أولًا للرفع." },
    "clip.skipped":         { en:"skipped", ar:"مُتخطّى" },
    "clip.play":            { en:"Play", ar:"شغّل" },
    "clip.uploaded":        { en:"UPLOADED", ar:"مرفوع" },
    "clip.onphone":         { en:"ON PHONE", ar:"على الهاتف" },
    "clip.mine":            { en:"YOURS", ar:"لك" },
    "sync.busy":            { en:"Already uploading — one moment.", ar:"الرفع جارٍ — لحظة من فضلك." },
    "sync.none":            { en:"Everything is already uploaded.", ar:"كل التسجيلات مرفوعة." },
    "sync.progress":        { en:"Uploading {i} of {n}…", ar:"جارٍ رفع {i} من {n}…" },
    "sync.result":          { en:"{ok} of {n} uploaded.", ar:"رُفع {ok} من {n}." },
    "sync.rest":            { en:"The rest are still saved on this phone.", ar:"البقية محفوظة على هذا الهاتف." },
    "sync.orphan":          { en:"{n} older take(s) belong to a speaker who isn't in the form now. Put that speaker's code back in the form to upload them.", ar:"{n} من التسجيلات الأقدم تخصّ متحدّثًا غير موجود في النموذج الآن. أعد رمز ذلك المتحدّث إلى النموذج لرفعها." },
    "save.failed":          { en:"Could not save to this device:", ar:"تعذّر الحفظ على هذا الجهاز:" },
    "list.end":             { en:"That's the whole list. Download the session data before closing.", ar:"انتهت القائمة. نزّل بيانات الجلسة قبل الإغلاق." },
    "export.none":          { en:"Nothing recorded yet for this account.", ar:"لا تسجيلات بعد لهذا الحساب." },
    "export.packaging":     { en:"Packaging…", ar:"جارٍ التجهيز…" },
    "export.failed":        { en:"Export failed:", ar:"فشل التصدير:" },
    "clear.confirm":        { en:"Delete all {n} recording(s) from this device?", ar:"حذف كل التسجيلات ({n}) من هذا الجهاز؟" },
    "clear.unsent":         { en:"{n} of them have NOT been uploaded yet and exist only on this phone.", ar:"{n} منها لم تُرفَع بعد وموجودة على هذا الهاتف فقط." },
    "clear.warn":           { en:"Export first if you have not already — this cannot be undone.", ar:"صدّرها أولًا إن لم تفعل — لا يمكن التراجع عن هذا." },
    "auth.continue":        { en:"Continue", ar:"متابعة" },
    "auth.signinfirst":     { en:"Sign in first", ar:"سجّل الدخول أولًا" },
    "speaker.withdraw":     { en:"Withdraw this speaker's recordings", ar:"اسحب تسجيلات هذا المتحدّث" },
    "speaker.withdrawing":  { en:"Withdrawing…", ar:"جارٍ السحب…" },
    "speaker.signin":       { en:"Sign in first to manage recordings.", ar:"سجّل الدخول أولًا لإدارة التسجيلات." },
    "speaker.entid":        { en:"Enter the speaker id you want to withdraw.", ar:"أدخِل معرّف المتحدّث الذي تريد سحبه." },
    "speaker.withdraw.confirm": { en:"Withdraw ALL of {spk}'s recordings from public listening? Only {spk} is affected — every other speaker is untouched. This is recoverable: the recordings can be restored.", ar:"هل تسحب كل تسجيلات {spk} من الاستماع العام؟ لن يتأثر سوى {spk} — يبقى كل متحدّث آخر كما هو. وهذا قابل للاسترجاع: يمكن استعادة التسجيلات." },
    "speaker.withdraw.done": { en:"Withdrew {n} from {spk}. Individual takes can be restored from the dictionary.", ar:"تم سحب {n} من تسجيلات {spk}. يمكن استعادة كل تسجيل من القاموس." },
    "speaker.withdraw.none": { en:"No public recordings found for {spk}.", ar:"لا توجد تسجيلات عامة لـ {spk}." },
    "speaker.withdraw.err":  { en:"Couldn't withdraw just now — please try again.", ar:"تعذّر السحب الآن — يرجى المحاولة مجددًا." },
    // -- spoken-withdrawal capture (agent acting for a speaker) --------------
    // The steward can't silently pull a speaker's voice; the speaker themselves
    // must say, in Hakli, that they want it removed. That utterance is the proof.
    "withdraw.proof.title":  { en:"{spk} asks to withdraw", ar:"يطلب {spk} السحب" },
    "withdraw.proof.ask":    { en:"Hand the phone to the speaker. Ask them to say, in their own words, that they want their voice removed.", ar:"سلّم الهاتف إلى المتحدّث. اطلب منه أن يقول بكلماته أنه يريد إزالة صوته." },
    "withdraw.proof.hold":   { en:"Hold to record their words", ar:"اضغط باستمرار لتسجيل كلماته" },
    "withdraw.proof.again":  { en:"Record again", ar:"سجّل مرّة أخرى" },
    "withdraw.proof.play":   { en:"Listen back", ar:"استمع" },
    "withdraw.proof.confirm":{ en:"That's what they said — withdraw", ar:"هذا ما قاله — اسحب" },
    "withdraw.proof.erase":  { en:"Erase permanently instead", ar:"احذف نهائيًا بدلاً من ذلك" },
    "withdraw.proof.erase.confirm":{ en:"Tap again to erase for good", ar:"اضغط مرّة أخرى للحذف نهائيًا" },
    "withdraw.proof.cancel": { en:"Cancel", ar:"إلغاء" },
    "withdraw.proof.saving": { en:"Saving their words…", ar:"جارٍ حفظ كلماته…" },
    "withdraw.proof.err":    { en:"Couldn't save that recording — please try again.", ar:"تعذّر حفظ التسجيل — يرجى المحاولة مجددًا." },
    "withdraw.proof.mic":    { en:"Microphone permission is needed to record the withdrawal.", ar:"إذن الميكروفون مطلوب لتسجيل السحب." },
    "grant.proof.title":     { en:"Record {spk}'s consent", ar:"سجّل موافقة {spk}" },
    "grant.proof.ask":       { en:"Hand the phone to the speaker. Ask them to say, in their own words, that they agree to their voice being recorded and kept.", ar:"سلّم الهاتف إلى المتحدّث. اطلب منه أن يقول بكلماته أنه يوافق على تسجيل صوته وحفظه." },
    "grant.proof.hold":      { en:"Hold to record their words", ar:"اضغط باستمرار لتسجيل كلماته" },
    "grant.proof.again":     { en:"Record again", ar:"سجّل مرّة أخرى" },
    "grant.proof.play":      { en:"Listen back", ar:"استمع" },
    "grant.proof.confirm":   { en:"That's their consent — save it", ar:"هذه موافقته — احفظها" },
    "grant.proof.cancel":    { en:"Cancel", ar:"إلغاء" },
    "grant.proof.saving":    { en:"Saving their consent…", ar:"جارٍ حفظ الموافقة…" },
    "grant.proof.err":       { en:"Couldn't save that recording — please try again.", ar:"تعذّر حفظ التسجيل — يرجى المحاولة مجددًا." },
    "grant.proof.mic":       { en:"Microphone permission is needed to record the consent.", ar:"إذن الميكروفون مطلوب لتسجيل الموافقة." },
    "grant.proof.saved":     { en:"Spoken consent recorded", ar:"تم تسجيل الموافقة المنطوقة" },
    "grant.signin":          { en:"Sign in first, then record the spoken consent.", ar:"سجّل الدخول أولاً، ثم سجّل الموافقة المنطوقة." },
    "speaker.erase.done":    { en:"Erased {n} of {spk}'s recordings for good. This cannot be undone.", ar:"تم حذف {n} من تسجيلات {spk} نهائيًا. لا يمكن التراجع عن ذلك." },
    "speaker.erase.none":    { en:"No recordings found for {spk} to erase.", ar:"لا توجد تسجيلات لحذفها لـ {spk}." },
    "qc.good":              { en:"Sounds good",         ar:"الصوت جيّد" },
    "qc.retry":             { en:"Let\u2019s try that again", ar:"لنجرّب مرّة أخرى" },
    "qc.saytwice":          { en:"One time is enough — say it again for a stronger record", ar:"مرّة واحدة تكفي — قُلها مرّة أخرى لتسجيلٍ أقوى" },
    "qc.reps.heard":        { en:"Repetitions heard",   ar:"التكرارات المسموعة" },
    "qc.reps.match":        { en:"Repetitions match",   ar:"تطابق التكرارات" },
    "qc.segments":          { en:"Speech segments",     ar:"مقاطع الكلام" },
    "status.ready":         { en:"ready",               ar:"جاهز" },
    "status.listening":     { en:"listening",           ar:"يستمع" },
    "status.checking":      { en:"checking",            ar:"يتحقّق" },
    "status.recorded":      { en:"recorded",            ar:"تم التسجيل" },
    "clip.yours":           { en:"Your recording",      ar:"تسجيلك" },
    "clip.speaker":         { en:"Speaker",             ar:"متحدّث" },
    "clip.none":            { en:"No one else has recorded this word yet. Yours is the first — check back as more speakers contribute.", ar:"لا أحد غيرك سجّل هذه الكلمة بعد. أنت الأول — عُد لاحقًا مع مساهمة متحدّثين آخرين." },
    "unit.reps":            { en:"reps",                ar:"تكرار" },
    "account.edit":         { en:"Edit how you appear", ar:"تعديل كيف تظهر" },
    "account.signout":      { en:"Sign out",            ar:"تسجيل الخروج" },
    "account.signout.confirm": { en:"Sign out? You can sign back in anytime.", ar:"تسجيل الخروج؟ يمكنك الدخول مجددًا في أي وقت." },
    // Quiet mode toast (long-press the display button). Added at the very END so
    // the prompts tool's section.item numbers don't shift (lands last in §11).
    "hdr.quiet.on":         { en:"Fewer spoken prompts — in the sound view, the app speaks only when there is something to decide. Words still play.", ar:"إرشاد صوتيّ أقلّ — في وضع الصوت، لا يتكلّم التطبيق إلا حين يكون عليك أن تقرّر. الكلمات تُسمَع كما هي." },
    "hdr.quiet.off":        { en:"All spoken prompts are on", ar:"كلّ الإرشاد الصوتيّ مُفعَّل" },
    // "Add a word" (add.html) — say it, show it, share it. Added at the END so the
    // prompts tool's section.item numbers don't shift.
    "add.title":            { en:"Add a word",          ar:"أضِف كلمة" },
    "add.step.say":         { en:"Say it",              ar:"قُلها" },
    "add.step.show":        { en:"Show it",             ar:"أَرِها" },
    "add.step.share":       { en:"Add it",              ar:"أضِفها" },
    "add.say.hint":         { en:"Hold the button and say your word twice, with a short pause between.", ar:"اضغط باستمرار على الزر وقل كلمتك مرّتين، مع وقفة قصيرة بينهما." },
    "add.say.short":        { en:"Keep holding while you speak", ar:"استمرّ بالضغط وأنت تتكلّم" },
    "add.say.again":        { en:"Say it again",        ar:"قُلها مرّة أخرى" },
    "add.next":             { en:"Next",                ar:"التالي" },
    "add.back":             { en:"Back",                ar:"رجوع" },
    "add.show.hint":        { en:"Help people know what your word means. Choose any — or skip.", ar:"ساعد الناس على معرفة معنى كلمتك. اختر ما تشاء — أو تخطَّ." },
    "add.show.photo":       { en:"Take a photo",        ar:"التقط صورة" },
    "add.show.photo.note":  { en:"Photos of things and places — not of people.", ar:"صوِّر الأشياء والأماكن — لا الأشخاص." },
    "add.show.emoji":       { en:"Choose a picture",    ar:"اختر رسمًا" },
    "add.show.emoji.type":  { en:"Or type any emoji",   ar:"أو اكتب أيّ رمز تعبيري" },
    "add.show.say":         { en:"Say something",       ar:"قل شيئًا" },
    "add.show.say.hint":    { en:"Hold and say anything about the word — in any language.", ar:"اضغط باستمرار وقل أيّ شيء عن الكلمة — بأيّ لغة." },
    "add.show.write":       { en:"Write a translation", ar:"اكتب ترجمة" },
    "add.show.remove":      { en:"Remove",              ar:"إزالة" },
    "add.skip":             { en:"Skip",                ar:"تخطَّ" },
    "add.share.hint":       { en:"Your word goes into the Hakli dictionary.", ar:"تُضاف كلمتك إلى قاموس الحَكلي." },
    "add.share.who":        { en:"This is your own voice. Recording someone else? Use the full recorder.", ar:"هذا صوتك أنت. تسجّل صوت شخصٍ آخر؟ استخدم المسجّل الكامل." },
    "add.share.signin":     { en:"Sign in once, so your word is yours — you can hide it any time.", ar:"سجّل الدخول مرّة واحدة لتبقى كلمتك لك — يمكنك إخفاؤها في أيّ وقت." },
    "add.share.go":         { en:"Add my word to the dictionary", ar:"أضِف كلمتي إلى القاموس" },
    "add.share.saving":     { en:"Adding…",             ar:"جارٍ الإضافة…" },
    "add.share.err":        { en:"Couldn't add it just now. Your word is safe on this phone — try again when you have signal.", ar:"تعذّرت الإضافة الآن. كلمتك محفوظة على هذا الهاتف — حاول مجددًا عند توفّر الشبكة." },
    "add.done.title":       { en:"Thank you!",          ar:"شكرًا لك!" },
    "add.done.public":      { en:"Your word is in the dictionary.", ar:"كلمتك الآن في القاموس." },
    "add.done.private":     { en:"Your word is in the dictionary. Only you can hear your voice until you let others listen.", ar:"كلمتك الآن في القاموس. أنت وحدك تسمع صوتك حتى تسمح للآخرين بالاستماع." },
    "add.done.another":     { en:"Add another word",    ar:"أضِف كلمة أخرى" },
    "add.done.see":         { en:"See it in the dictionary", ar:"شاهِدها في القاموس" },
    "add.done.invite":      { en:"Invite a friend",     ar:"ادعُ صديقًا" },
    "add.invite.text":      { en:"Let's strengthen Hakli together — add a word in your own voice:", ar:"لِنُقوِّ الحَكلي معًا — أضِف كلمةً بصوتك:" },
    "add.draft":            { en:"You have a word waiting to be shared.", ar:"لديك كلمة تنتظر المشاركة." },
    "add.draft.discard":    { en:"Start a new word instead", ar:"ابدأ كلمة جديدة بدلًا منها" },
    "add.say.silent":       { en:"We couldn't hear you — try again, a little closer to the phone.", ar:"لم نسمعك — حاول مجددًا واقترب قليلًا من الهاتف." },
    "add.say.loud":         { en:"Too loud — the sound broke up. Try again a little further away.", ar:"الصوت مرتفع جدًّا وتشوّه. حاول مجددًا وابتعد قليلًا." },
    "add.auth.phone":       { en:"or use your phone number — we'll text you a code", ar:"أو استخدم رقم هاتفك — نرسل لك رمزًا برسالة" },
    "add.auth.phone.send":  { en:"Text me a code", ar:"أرسل لي رمزًا" },
    "add.auth.code":        { en:"Type the 6-digit code from the text message", ar:"اكتب الرمز المكوّن من ٦ أرقام من الرسالة" },
    "add.auth.code.go":     { en:"Sign in", ar:"دخول" },
    "add.auth.phone.bad":   { en:"Check the number — start with + and the country code, e.g. +968.", ar:"تحقّق من الرقم — ابدأ بـ + ورمز الدولة، مثل +968." },
    "add.auth.code.bad":    { en:"That code didn't work — check it, or send a new one.", ar:"لم ينجح الرمز — تحقّق منه أو اطلب رمزًا جديدًا." },
    "add.auth.region":      { en:"Texts can't be sent to that country yet — please use Google or email instead.", ar:"لا يمكن إرسال الرسائل إلى هذا البلد بعد — استخدم Google أو البريد الإلكتروني بدلًا من ذلك." },
    "add.auth.toomany":     { en:"Too many tries — please wait a little and try again.", ar:"محاولات كثيرة — انتظر قليلًا ثم حاول مجددًا." },
    "add.auth.link":        { en:"Email me a sign-in link (no password)", ar:"أرسل لي رابط الدخول بالبريد (بلا كلمة مرور)" },
    "add.auth.link.sent":   { en:"Check your email and open the link on this phone. If it opens in another browser, come back here afterwards — your word is saved in this one.", ar:"افتح بريدك واضغط الرابط على هذا الهاتف. إن فُتح في متصفّح آخر فارجع إلى هنا بعدها — كلمتك محفوظة في هذا المتصفّح." },
    "add.auth.link.email":  { en:"Which email did you send the link to?", ar:"إلى أيّ بريد أُرسل الرابط؟" },
    "add.share.browser":    { en:"Google sign-in didn't open? Use your phone number instead, or open this page in Chrome or Safari (tap ⋮ or the share icon, then “Open in browser”).", ar:"لم يُفتَح الدخول عبر Google؟ استخدم رقم هاتفك بدلًا منه، أو افتح هذه الصفحة في Chrome أو Safari (اضغط ⋮ أو أيقونة المشاركة ثم «فتح في المتصفّح»)." },
    "add.acct.out":         { en:"Not signed in yet — you'll sign in at the end, when you share your word.", ar:"لم تسجّل الدخول بعد — ستسجّل الدخول في النهاية عند مشاركة كلمتك." },
    "add.acct.signout":     { en:"Sign out?", ar:"تسجيل الخروج؟" },
    "add.share.as":         { en:"Signed in as", ar:"مسجَّل الدخول باسم" },
    "add.share.notyou":     { en:"Not you?", ar:"لست أنت؟" },
    "add.share.hidden":     { en:"Your voice is hidden right now (you withdrew it earlier). Ticking this shares your recordings again.", ar:"صوتك مخفيّ الآن (سحبته سابقًا). اختيار هذا يعيد نشر تسجيلاتك." },
    "add.share.reopen":     { en:"Your voice was hidden earlier. Let people hear all your recordings again?", ar:"أخفيتَ صوتك سابقًا. هل تسمح للناس بسماع كل تسجيلاتك مجددًا؟" },
    "add.share.failed":     { en:"Couldn't add it. Your word is safe on this phone. If it keeps happening, send a screenshot of this to whoever sent you the link.", ar:"تعذّرت الإضافة. كلمتك محفوظة على هذا الهاتف. إن تكرّر ذلك، أرسل لقطة شاشة لهذه الرسالة إلى من أرسل لك الرابط." },
    // Under an open dictionary card: tags + "remove my word" (afd-card.js wordTools)
    "card.tags":            { en:"Tags", ar:"وسوم" },
    "card.tags.hint":       { en:"Labels such as a dialect, Mehri, or loanword — separate with commas.", ar:"وسوم مثل اللهجة أو المهري أو كلمة دخيلة — افصل بينها بفواصل." },
    "card.tags.save":       { en:"Save tags", ar:"احفظ الوسوم" },
    "card.remove":          { en:"Remove my word", ar:"احذف كلمتي" },
    "card.remove.confirm":  { en:"Remove this word? Your voices on it are erased for good, and the word leaves the dictionary.", ar:"حذف هذه الكلمة؟ تُمحى تسجيلاتك عليها نهائيًّا، وتخرج الكلمة من القاموس." },
    "card.remove.others":   { en:"Other people have recorded this word too, so it can't be removed from here. A tag can say what it is.", ar:"سجّل آخرون هذه الكلمة أيضًا، فلا يمكن حذفها من هنا. يمكن لوسمٍ أن يوضّح ما هي." },
    "card.removed":         { en:"Word removed.", ar:"حُذفت الكلمة." },
    "card.removed.gone":    { en:"This word was removed.", ar:"حُذفت هذه الكلمة." },
    "card.share":           { en:"Send to a friend", ar:"أرسِلها لصديق" },
    "card.share.link":      { en:"🔗 Now send the link too", ar:"🔗 والآن أرسل الرابط أيضًا" },
    "card.share.heard":     { en:"Listen to “{w}” in Hakli — and say it your way:", ar:"استمع إلى «{w}» بالحكلي — وقلها بطريقتك:" },
    "card.share.heard0":    { en:"Listen to this word in Hakli — and say it your way:", ar:"استمع إلى هذه الكلمة بالحكلي — وقلها بطريقتك:" },
    "card.share.unheard":   { en:"Nobody has said “{w}” in Hakli yet — be the first:", ar:"لم يقل أحدٌ «{w}» بالحكلي بعد — كن أوّل من يقولها:" },
    "needs.ask":            { en:"Ask someone for these words", ar:"اطلب هذه الكلمات من أحد" },
    "needs.ask.text":       { en:"Nobody has said these words in Hakli yet — can you say one?", ar:"لم يقل أحدٌ هذه الكلمات بالحكلي بعد — هل تقول واحدة منها؟" },
    "card.fb.others1":      { en:"Someone else has said this word too", ar:"قالها شخصٌ آخر أيضًا" },
    "card.fb.othersN":      { en:"{n} other people have said this word too", ar:"قالها {n} أشخاص آخرين أيضًا" },
    "card.fb.first":        { en:"You were the first to say this word — share it so others say it too", ar:"كنت أوّل من قالها — شاركها ليقولها غيرك" },
    "card.fb.new":          { en:"New voices since you last looked", ar:"أصوات جديدة منذ آخر مرة" },
    "import.btn":           { en:"Load a voice note instead", ar:"أو حمّل رسالة صوتية" },
    "import.loaded":        { en:"Voice note loaded — listen, then keep it", ar:"حُمّلت الرسالة الصوتية — استمع ثم احفظها" },
    "import.fail":          { en:"Couldn't read that file. In WhatsApp, share the voice note to this phone's Files, then load it from there.", ar:"تعذّرت قراءة الملف. في واتساب شارك الرسالة الصوتية إلى «الملفات» في هذا الهاتف ثم حمّلها من هناك." },
    "card.failed":          { en:"Couldn't do that just now — please try again.", ar:"تعذّر ذلك الآن — يرجى المحاولة مجددًا." },
    // the word slot's own "+ add" (added 10-14, kept last so review numbers hold)
    "slot.add.word":        { en:"Add a recording",    ar:"أضف تسجيلًا", icon:"🔊" },
    // edit a word's text and emoji (word tools; added 10-14)
    "card.edit":            { en:"Edit word",          ar:"عدّل الكلمة" },
    "card.edit.en":         { en:"English",            ar:"الإنجليزية" },
    "card.edit.ar":         { en:"Arabic",             ar:"العربية" },
    "card.edit.pic":        { en:"Emoji",              ar:"رمز تعبيري" },
    "card.edit.photo":      { en:"This word has a photo, which shows instead of the emoji.", ar:"لهذه الكلمة صورة، وهي تظهر بدل الرمز التعبيري." },
    "card.edit.save":       { en:"Save",               ar:"احفظ" },
    // Speak-to-find (index.html) — what a slow or failed search says. One line per
    // KIND of failure, so the person (and a screenshot) can tell them apart.
    // Added at the END so the prompts tool's section.item numbers don't shift.
    "find.waking":          { en:"Still looking — the first search can take a minute", ar:"ما زلت أبحث — قد يستغرق أوّل بحث دقيقة" },
    "find.retrying":        { en:"Trying once more…", ar:"أحاول مرة أخرى…" },
    "find.err.offline":     { en:"No internet connection — try again when you're online", ar:"لا يوجد اتصال بالإنترنت — حاول عند توفّر الاتصال" },
    "find.err.network":     { en:"Couldn't reach the matcher — check your connection and try again", ar:"تعذّر الوصول إلى البحث — تحقّق من الاتصال وحاول مرة أخرى" },
    "find.err.timeout":     { en:"The matcher took too long to answer — try again", ar:"تأخّر البحث في الردّ — حاول مرة أخرى" },
    "find.err.server":      { en:"The matcher is having trouble — try again in a minute", ar:"في البحث مشكلة — حاول بعد دقيقة" },
    "find.err.audio":       { en:"Couldn't make out that recording — hold and speak again", ar:"لم أتمكّن من سماع التسجيل — اضغط وتكلّم مرة أخرى" },
    "find.err.toolong":     { en:"That was too long — say just the word", ar:"التسجيل طويل — قل الكلمة فقط" },
    "find.missing":         { en:"That word isn't in the dictionary", ar:"هذه الكلمة ليست في القاموس" },
    // The dictionary page's own words (index.html). They were written into the
    // page itself, so the prompts tool could not list them for speaker review;
    // the wording is unchanged, only where it lives. Added at the END.
    "find.idle":            { en:"Hold and speak", ar:"تكلّم" },
    "find.listening":       { en:"Listening…", ar:"أستمع…" },
    "find.finding":         { en:"Finding…", ar:"أبحث…" },
    "find.short":           { en:"Hold a little longer, then speak", ar:"تكلّم أطول قليلاً" },
    "find.mic":             { en:"Let the app use the microphone", ar:"اسمح باستخدام الميكروفون" },
    "find.none":            { en:"Not in the dictionary yet", ar:"ليست في القاموس بعد — أضِفها" },
    "view.all":             { en:"All words", ar:"كل الكلمات" },
    "view.needs":           { en:"Needs a voice", ar:"يحتاج صوتًا" },
    "view.newest":          { en:"Newest", ar:"الأحدث" },
    "view.record":          { en:"Record a word", ar:"سجِّل كلمة" },
    "mast.find":            { en:"speak to find", ar:"قُل لتجد" },
    "mast.dictionary":      { en:"dictionary", ar:"القاموس" },
    // 404.html — the page for an address that doesn't exist
    "notfound.title":       { en:"This page isn't here", ar:"هذه الصفحة غير موجودة" },
    "notfound.open":        { en:"Open the dictionary", ar:"ادخل القاموس" },
    // Recorder step 3 — the lines that were written into recorder.html, so the
    // prompts tool could not list them. Wording unchanged. In the three
    // instructions, *stars* mark the one emphasised word (shown bold); drop
    // them and the line simply has no bold. Added at the END.
    "record.instr.word":       { en:"Say the Hakli word *once* — then, if you can, again.", ar:"قل الكلمة الحكلية *مرّة* — ثم، إن استطعت، مرّة أخرى." },
    "record.instr.context":    { en:"Say a short *sentence* using this word — one time.", ar:"قل *جملة* قصيرة تستخدم هذه الكلمة — مرّة واحدة." },
    "record.instr.definition": { en:"Say what this word *means*, in Hakli — one time.", ar:"قل ما *تعنيه* هذه الكلمة، بالحكلية — مرّة واحدة." },
    "record.progress.word":      { en:"WORD {i} OF {n}", ar:"الكلمة {i} من {n}" },
    "record.progress.listening": { en:"LISTENING", ar:"استماع" },
    // View menu: the jump to add.html. A "word card" (بطاقة كلمة) is a word's
    // card — one card, many voices — so "Add a word card" (a NEW card) reads apart
    // from "Record a word" (a voice on a card that exists) right below it.
    // Arabic is an MSA draft.
    "view.add":             { en:"Add a word card", ar:"أضِف بطاقة كلمة" },
    // welcome.html — the introduction you hand out. Its numbered lines are the
    // spoken intro.tour.* prompts (prompts tool section 1); pull-suggestions.mjs
    // copies an approved edit of those into welcome.html too. These are the
    // page's other words. The arrows on the enter buttons are added in code.
    "welcome.hint.none":    { en:"This introduction will be narrated in Hakli once its people record it — until then, here is the text in Arabic.", ar:"ستُروى هذه المقدمة بالحَكلي حين يسجّلها أهلها — وحتى ذلك الحين، إليك النصّ بالعربية." },
    "welcome.hint.some":    { en:"Press play to hear each line in Hakli.", ar:"اضغط زرّ التشغيل لتسمع كل سطرٍ بالحَكلي." },
    "welcome.listen":       { en:"Listen", ar:"استمع" },
    "welcome.stop":         { en:"Stop", ar:"إيقاف" },
    "welcome.demo":         { en:"See how it works", ar:"شاهد كيف يعمل" },
    "welcome.enter":        { en:"Enter the dictionary", ar:"ادخل القاموس" },
    // hakli-welcome-walkthrough.html — the captions under the animated phone, in
    // scene order. (The words INSIDE the phone are the app's own strings, so they
    // change with the app.) Keep them short: one or two lines under the phone.
    "wt.find.1":            { en:"To find a word, hold the green circle and speak.", ar:"للعثور على كلمة، اضغط الدائرة الخضراء وتكلّم." },
    "wt.find.2":            { en:"Hold it, and say the word.", ar:"اضغط، وانطق الكلمة." },
    "wt.find.3":            { en:"Lift your finger — Hakli listens and finds it.", ar:"ارفع إصبعك — يستمع الحَكلي ويجدها." },
    "wt.find.4":            { en:"The word you said, ready to hear.", ar:"الكلمة التي قلتها، جاهزةٌ لتُسمَع." },
    "wt.record.1":          { en:"To add your voice, hold the amber button.", ar:"لتضيف صوتك، اضغط الزرّ الكهرماني." },
    "wt.record.2":          { en:"Say the word twice.", ar:"انطق الكلمة مرّتين." },
    "wt.review.1":          { en:"Hear it back — keep it, or record again.", ar:"استمع إليه — احفظه، أو أعد." },
    "wt.review.2":          { en:"Clear? Keep it.", ar:"واضح؟ احفظه." },
    "wt.review.3":          { en:"Keep it — your voice joins the word.", ar:"احفظه — فينضمّ صوتك إلى الكلمة." },
    "wt.kept":              { en:"Kept.", ar:"حُفِظ." },
    "wt.sentence.1":        { en:"You can also say it inside a sentence.", ar:"ويمكنك أن تنطقها داخل جملة." },
    "wt.sentence.tap":      { en:"Tap “Add a sentence” on the word’s card.", ar:"انقر «أضف جملة» على بطاقة الكلمة." },
    "wt.sentence.say":      { en:"Say a sentence using the word.", ar:"انطق جملةً تستعمل فيها الكلمة." },
    "wt.hearkeep":          { en:"Hear it — keep it.", ar:"استمع — احفظه." },
    "wt.sentence.kept":     { en:"Sentence kept.", ar:"حُفِظت الجملة." },
    "wt.say.1":             { en:"And say something about it — in any language.", ar:"وأن تقول شيئًا عنها — بأيّ لغة." },
    "wt.say.tap":           { en:"Tap “Say something” on the card.", ar:"انقر «قل شيئًا» على البطاقة." },
    "wt.say.say":           { en:"Say something about the word.", ar:"قل شيئًا عن الكلمة." },
    "wt.say.kept":          { en:"Kept.", ar:"حُفِظ." },
    "wt.add.1":             { en:"Not in the dictionary yet? Add it, in your own voice.", ar:"ليست في القاموس بعد؟ أضِفها بصوتك." },
    "wt.add.tap":           { en:"Tap + beside the green circle.", ar:"انقر + بجانب الدائرة الخضراء." },
    "wt.add.say":           { en:"Say your new word twice.", ar:"قُل كلمتك الجديدة مرّتين." },
    "wt.add.show":          { en:"Show what it means — a photo, a picture, or say it.", ar:"أَرِ معناها — بصورة، أو رسم، أو قُلها." },
    "wt.add.share":         { en:"Add it — the word stays yours.", ar:"أضِفها — وتبقى الكلمة لك." },
    "wt.add.done":          { en:"A new word card, in your voice.", ar:"بطاقة كلمة جديدة، بصوتك." },
    "wt.close":             { en:"Find it. Hear it. Add your voice.", ar:"ابحث عنها. اسمعها. أضِف صوتك." },   // 10-15 welcome v2 (was "That is how you add your voice to Hakli.")
    "wt.find.hear":         { en:"Tap ▶ to hear how people say it.", ar:"انقر ▶ لتسمع كيف يقولها الناس." },
    "wt.card.say":          { en:"Tap “+ Add a recording” on the card.", ar:"انقر «+ أضف تسجيلًا» على البطاقة." },   // (10-16) was "Say it yourself", a button the card no longer has
    // the how-to page (howto.html, 10-15): one job per clip
    "wt.howto.title":       { en:"How to use it", ar:"كيف تستعمله" },
    "wt.howto.lead":        { en:"Short clips, one job each. Tap one to watch it.", ar:"مقاطع قصيرة، لكلّ عملٍ مقطع. انقر واحدًا لتشاهده." },
    "wt.howto.find":        { en:"Find a word", ar:"ابحث عن كلمة" },
    "wt.howto.hear":        { en:"Hear the voices", ar:"اسمع الأصوات" },
    "wt.howto.record":      { en:"Add your voice", ar:"أضِف صوتك" },
    "wt.howto.sentence":    { en:"Say it in a sentence", ar:"قُلها في جملة" },
    "wt.howto.say":         { en:"Say something", ar:"قل شيئًا" },
    "wt.howto.add":         { en:"Add a new word", ar:"أضِف كلمة جديدة" },
    "wt.howto.link":        { en:"More short how-to clips", ar:"مقاطع قصيرة: كيف تستعمله" },
    "wt.howto.voiced":      { en:"In Hakli", ar:"بالحَكلي" },

    // Moved in from page code (piece 4 audit, Oct 2026): text that used to be
    // written in English inside index / add / recorder / afd-card, so it showed
    // in English even in the Arabic and sound modes. Arabic is provisional, as
    // everywhere here: flagged for Dhofari review on the prompts tool's list.
    // recorder — the coaching line after a take
    "qc.fail.lowrate":      { en:"This device recorded at too low a quality — try another mic", ar:"سجّل هذا الجهاز بجودةٍ منخفضة جدًّا — جرّب ميكروفونًا آخر" },
    "qc.fail.short.word":   { en:"That was very short — hold and say it twice", ar:"كان التسجيل قصيرًا جدًّا — اضغط باستمرار وقل الكلمة مرّتين" },
    "qc.fail.short":        { en:"That was very short — hold a little longer", ar:"كان التسجيل قصيرًا جدًّا — اضغط مدّةً أطول قليلًا" },
    "qc.fail.loud":         { en:"A bit too loud — hold the phone a little further away", ar:"الصوت مرتفعٌ قليلًا — أبعِد الهاتف قليلًا" },
    "qc.fail.quiet":        { en:"Mostly quiet — speak a little louder, closer to the mic", ar:"التسجيل هادئٌ في معظمه — تكلّم بصوتٍ أعلى قليلًا وأقرب إلى الميكروفون" },
    "qc.note.long":         { en:"A little long — fine to keep", ar:"طويلٌ قليلًا — لا بأس بحفظه" },
    "qc.note.extra":        { en:"Heard more than twice — extra speech was detected", ar:"سُمِع أكثر من مرّتين — رُصِد كلامٌ إضافي" },
    "qc.note.differ":       { en:"The two takes differ a little — fine to keep", ar:"المرّتان مختلفتان قليلًا — لا بأس بحفظه" },
    // dictionary list
    "list.allvoiced":       { en:"Every word here has a voice — nothing needs recording.", ar:"كل الكلمات هنا لها صوت." },
    "list.empty":           { en:"No words yet.", ar:"لا كلمات بعد." },
    "list.back":            { en:"Back to the list — {w}", ar:"العودة إلى القائمة — {w}" },
    // account button (dictionary, recorder)
    "acct.signedin.as":     { en:"Signed in as {who} — account menu", ar:"مسجَّل الدخول باسم {who} — قائمة الحساب" },
    "acct.menu":            { en:"Account menu", ar:"قائمة الحساب" },
    "acct.signin.manage":   { en:"Sign in to manage your voice", ar:"سجّل الدخول لإدارة صوتك" },
    // a voice on a word card (screen-reader labels and the failure banner)
    "voice.play":           { en:"Play this voice", ar:"شغّل هذا الصوت" },
    "voice.play.name":      { en:"Play {name}", ar:"شغّل صوت {name}" },
    "voice.withdraw.label": { en:"Withdraw your voice", ar:"اسحب صوتك" },
    "voice.restore.label":  { en:"Restore your voice", ar:"استرجع صوتك" },
    "voice.erase.label":    { en:"Erase this recording", ar:"احذف هذا التسجيل" },
    "voice.change.failed":  { en:"Couldn't change that just now — try again", ar:"تعذّر التغيير الآن — حاول مجددًا" },
    // a voice its owner shares for the first time (card voice row; added 10-14, kept last so review numbers hold)
    "voice.share":          { en:"Let others listen",  ar:"اسمح للآخرين بالاستماع" },
    "voice.private":        { en:"Only you can hear this", ar:"أنت فقط تسمع هذا" },
    "voice.share.label":    { en:"Let other people listen to your voice", ar:"اسمح للآخرين بالاستماع إلى صوتك" },
    // sign-in errors (recorder, add a word)
    "auth.err.domain":      { en:"This web address isn't authorised in Firebase yet. Add it under Authentication → Settings → Authorized domains.", ar:"هذا العنوان غير مُصرَّح به في Firebase بعد. أضِفه من Authentication ← Settings ← Authorized domains." },
    "auth.err.method":      { en:"That sign-in method isn't enabled for this project.", ar:"طريقة الدخول هذه غير مفعّلة لهذا المشروع." },
    "auth.err.badpass":     { en:"Email or password not recognised.", ar:"البريد الإلكتروني أو كلمة المرور غير صحيحة." },
    "auth.err.exists":      { en:"That email already has an account — sign in instead.", ar:"لهذا البريد حسابٌ من قبل — سجّل الدخول بدلًا من ذلك." },
    "auth.err.weak":        { en:"Password needs at least 6 characters.", ar:"يجب أن تتكوّن كلمة المرور من ٦ أحرف على الأقل." },
    "auth.err.popup":       { en:"The sign-in popup was blocked. Allow popups and try again.", ar:"حُجِبت نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة وحاول مجددًا." },
    "auth.err.other":       { en:"Sign-in failed.", ar:"تعذّر تسجيل الدخول." },
    // "How you appear" (recorder step 1)
    "profile.err.image":    { en:"Couldn't read that image — try another.", ar:"تعذّرت قراءة هذه الصورة — جرّب صورة أخرى." },
    "profile.err.name":     { en:"Add a name, or choose Obscure.", ar:"أضِف اسمًا، أو اختر «مستتر»." },
    "profile.saving":       { en:"Saving…", ar:"جارٍ الحفظ…" },
    "profile.saved.known":  { en:"Saved — you appear by name on your own voices.", ar:"تمّ الحفظ — يظهر اسمك على تسجيلاتك أنت." },
    "profile.saved.obscure":{ en:"Saved — you appear as a nature avatar.", ar:"تمّ الحفظ — تظهر برمزٍ من الطبيعة." },
    "profile.err.save":     { en:"Couldn't save — check your connection and try again.", ar:"تعذّر الحفظ — تحقّق من الاتصال وحاول مجددًا." },

    // The display switch names the mode you're in (its caption on the
    // dictionary, add and recorder pages). Short: it sits under a 40px icon.
    "disp.bridge":            { en:"Arabic · English", ar:"عربي · EN" },
    "disp.script":          { en:"Arabic",           ar:"عربي" },
    "disp.sound":           { en:"Sound",            ar:"صوت" },
    "disp.nudge":           { en:"Want to read it? Tap here", ar:"تريد أن تقرأها؟ اضغط هنا" },

    // Steward tool pages (steward.html, prompts/admin.html), via afd-tools.js.
    // *x* is bold, `x` is code. Commands and file names stay as they are.
    "tools.mode.both":      { en:"Arabic · English", ar:"عربي · English" },
    "tools.mode.ar":        { en:"Arabic", ar:"عربي" },
    "tools.switch.toar":    { en:"Show Arabic only", ar:"اعرض العربية فقط" },
    "tools.switch.toboth":  { en:"Show Arabic and English", ar:"اعرض العربية والإنجليزية" },
    "tools.nav.dictionary": { en:"Dictionary", ar:"القاموس" },
    "tools.nav.words":      { en:"Contributed words", ar:"الكلمات المُضافة" },
    "tools.nav.windows":    { en:"Prompt windows", ar:"نوافذ التسجيل" },
    "tools.nav.prompts":    { en:"Voice prompts", ar:"الإرشادات الصوتية" },
    "tools.signout":        { en:"sign out", ar:"خروج" },
    "tools.signedin":       { en:"signed in", ar:"مسجَّل الدخول" },
    "tools.signin.title":   { en:"Steward sign-in", ar:"دخول المشرف" },
    "tools.signin.hint":    { en:"Sign in with the steward account.", ar:"سجّل الدخول بحساب المشرف." },
    "tools.email":          { en:"email", ar:"البريد الإلكتروني" },
    "tools.password":       { en:"password", ar:"كلمة المرور" },
    "tools.signin":         { en:"Sign in", ar:"دخول" },
    "tools.signingin":      { en:"signing in…", ar:"جارٍ تسجيل الدخول…" },
    "tools.signin.failed":  { en:"Couldn't sign in ({code})", ar:"تعذّر تسجيل الدخول ({code})" },
    "tools.ownbrowser":     { en:"Use a separate browser for the steward pages (Firefox, or a second Chrome profile). Signing in here replaces your dictionary sign-in in this browser, so words you add afterwards would be credited to the steward.", ar:"استخدم متصفّحًا منفصلًا لصفحات المشرف (فايرفوكس، أو ملفًّا شخصيًّا ثانيًا في كروم). تسجيل الدخول هنا يحلّ محلّ دخولك إلى القاموس في هذا المتصفّح، فتُنسَب الكلمات التي تضيفها بعده إلى المشرف." },
    "tools.notsteward.dict":{ en:"You're signed in with your dictionary account{phone}, not the steward account. Sign in below with the steward email and password.", ar:"أنت مسجَّل الدخول بحساب القاموس{phone}، لا بحساب المشرف. سجّل الدخول أدناه ببريد المشرف وكلمة مروره." },
    "tools.notsteward.email":{ en:"This account isn't listed as the steward. If it should be, on the laptop: `node scripts/grant-steward.mjs {email}`", ar:"هذا الحساب غير مُدرَج مشرفًا. إن كان ينبغي ذلك، فعلى الحاسوب: `node scripts/grant-steward.mjs {email}`" },
    "tools.notallowed":     { en:"Not allowed — this account isn't listed as the steward. On the laptop: `node scripts/grant-steward.mjs <this email>`", ar:"غير مسموح — هذا الحساب غير مُدرَج مشرفًا. على الحاسوب: `node scripts/grant-steward.mjs <this email>`" },
    "tools.refresh":        { en:"refresh", ar:"تحديث" },
    "tools.loading":        { en:"loading…", ar:"جارٍ التحميل…" },
    "tools.saving":         { en:"saving…", ar:"جارٍ الحفظ…" },
    "tools.saved":          { en:"Saved.", ar:"تمّ الحفظ." },
    "tools.err.save":       { en:"Couldn't save ({code})", ar:"تعذّر الحفظ ({code})" },
    "tools.err.load":       { en:"Couldn't load ({code}).", ar:"تعذّر التحميل ({code})." },
    // steward.html — contributed words
    "stw.lead":             { en:"Words people add from the “add a word” page. Look, listen, and take down what shouldn't be there. *Built-in* holds the starter words: hide one that has no word in Hakli.", ar:"كلماتٌ يضيفها الناس من صفحة «أضِف كلمة». انظر واستمع، وأزِل ما لا ينبغي أن يكون هنا. في *المبدئية* كلمات القائمة الأولى: أخفِ منها ما ليس له كلمة بالحَكلي." },
    "stw.tab.review":       { en:"To review", ar:"للمراجعة" },
    "stw.tab.hidden":       { en:"Hidden", ar:"مخفيّة" },
    "stw.tab.all":          { en:"All", ar:"الكل" },
    "stw.tab.builtin":      { en:"Built-in", ar:"المبدئية" },
    "stw.empty.review":     { en:"Nothing new to review.", ar:"لا جديد للمراجعة." },
    "stw.empty.hidden":     { en:"No hidden words.", ar:"لا كلمات مخفيّة." },
    "stw.empty.all":        { en:"No contributed words yet.", ar:"لا كلمات مُضافة بعد." },
    "stw.empty.builtin":    { en:"No built-in words.", ar:"لا كلمات مبدئية." },
    "stw.nomeaning":        { en:"(no meaning written)", ar:"(لم يُكتَب معنى)" },
    "stw.badge.removed":    { en:"removed by its creator", ar:"أزالها مُنشئها" },
    "stw.badge.hidden":     { en:"hidden", ar:"مخفيّة" },
    "stw.badge.new":        { en:"new", ar:"جديدة" },
    "stw.badge.reviewed":   { en:"reviewed", ar:"رُوجِعت" },
    "stw.added":            { en:"added", ar:"أُضيفت" },
    "stw.seeded":           { en:"seeded (from the wordlist)", ar:"كلمة مبدئية (من القائمة)" },
    "stw.by":               { en:"by", ar:"بواسطة" },
    "stw.open":             { en:"open", ar:"افتح" },
    "stw.voices":           { en:"▶ Voices", ar:"▶ الأصوات" },
    "stw.voices.none":      { en:"no public voices", ar:"لا أصوات عامّة" },
    "stw.voice.word":       { en:"word", ar:"الكلمة" },
    "stw.voice.context":    { en:"sentence", ar:"جملة" },
    "stw.voice.definition": { en:"meaning", ar:"المعنى" },
    "stw.err.play":         { en:"Couldn't play ({code})", ar:"تعذّر التشغيل ({code})" },
    "stw.err.voices":       { en:"Couldn't load voices ({code})", ar:"تعذّر تحميل الأصوات ({code})" },
    "stw.act.fine":         { en:"Looks fine", ar:"تبدو سليمة" },
    "stw.act.show":         { en:"Show again", ar:"أظهِرها مجددًا" },
    "stw.act.hide":         { en:"Hide word", ar:"أخفِ الكلمة" },
    "stw.act.photo":        { en:"Take down photo", ar:"أزِل الصورة" },
    "stw.act.emoji":        { en:"Remove emoji", ar:"أزِل الرمز التعبيري" },
    "stw.confirm.hide":     { en:"Hide this word from the dictionary, search and shared links? You can show it again later.", ar:"إخفاء هذه الكلمة من القاموس والبحث والروابط المُشارَكة؟ يمكنك إظهارها مجددًا لاحقًا." },
    "stw.confirm.photo":    { en:"Delete this photo for good? The word keeps its emoji (if any) or gets its pattern face.", ar:"حذف هذه الصورة نهائيًا؟ تحتفظ الكلمة برمزها التعبيري (إن وُجد) أو تأخذ وجهها الزخرفي." },
    "stw.note":             { en:"*Hide* takes a word out of the dictionary, search and shared links for everyone, and can be undone with *Show again*. *Take down photo* deletes the picture for good. Neither touches anyone's voice: withdrawing a voice stays the speaker's own choice. A word whose creator removed it is purged by the daily sweep once its voices are gone.", ar:"*الإخفاء* يُخرج الكلمة من القاموس والبحث والروابط المُشارَكة للجميع، ويمكن التراجع عنه بـ*أظهِرها مجددًا*. *أزِل الصورة* تحذف الصورة نهائيًا. لا يمسّ أيٌّ منهما صوتَ أحد: سحب الصوت يبقى قرار المتحدّث وحده. الكلمة التي أزالها مُنشئها تُحذَف في الكنس اليومي بعد زوال أصواتها." },
    // steward inbox (#6 join/refile + ledger, #7 help messages)
    "stw.tab.inbox":        { en:"Inbox", ar:"الوارد" },
    "stw.inbox.lead":       { en:"Join duplicate cards, move a voice to the right card, and pick up messages people left for help.", ar:"ادمج البطاقات المكرّرة، وانقل الصوت إلى بطاقته الصحيحة، واستلم الرسائل التي تركها الناس طلبًا للمساعدة." },
    "stw.inbox.msgs":       { en:"Messages", ar:"الرسائل" },
    "stw.inbox.msgs.none":  { en:"No messages waiting.", ar:"لا رسائل منتظرة." },
    "stw.inbox.msg.play":   { en:"▶ Listen", ar:"▶ استمع" },
    "stw.inbox.msg.resolve":{ en:"Mark handled", ar:"عُولجت" },
    "stw.inbox.msg.done":   { en:"handled", ar:"عولجت" },
    "stw.inbox.msg.when":   { en:"left", ar:"تُركت" },
    "stw.join.title":       { en:"Join two cards", ar:"ادمج بطاقتين" },
    "stw.join.lead":        { en:"When two cards are the same word. Voices move to the card you keep; the other stops showing. Nothing is deleted, and it can be undone.", ar:"عندما تكون بطاقتان للكلمة نفسها. تنتقل الأصوات إلى البطاقة التي تُبقيها، وتتوقّف الأخرى عن الظهور. لا يُحذَف شيء، ويمكن التراجع." },
    "stw.join.from":        { en:"Card to merge away (its id)", ar:"البطاقة التي تُدمَج (مُعرِّفها)" },
    "stw.join.to":          { en:"Card to keep (its id)", ar:"البطاقة التي تبقى (مُعرِّفها)" },
    "stw.join.idph":        { en:"ent_…", ar:"ent_…" },
    "stw.join.look":        { en:"Look up", ar:"ابحث" },
    "stw.join.do":          { en:"Join into the card above", ar:"ادمج في البطاقة أعلاه" },
    "stw.join.voicesn":     { en:"{n} voice(s)", ar:"{n} صوت" },
    "stw.join.same":        { en:"Pick two different cards.", ar:"اختر بطاقتين مختلفتين." },
    "stw.join.badid":       { en:"Couldn't find that card.", ar:"تعذّر العثور على تلك البطاقة." },
    "stw.join.confirm":     { en:"Join “{from}” into “{to}”? Every voice moves to “{to}” and “{from}” stops showing. You can undo this.", ar:"دمج «{from}» في «{to}»؟ تنتقل كل الأصوات إلى «{to}» وتتوقّف «{from}» عن الظهور. يمكنك التراجع." },
    "stw.join.working":     { en:"Joining — moving {n} voice(s)…", ar:"جارٍ الدمج — نقل {n} صوت…" },
    "stw.join.done":        { en:"Joined. {n} voice(s) moved.", ar:"تمّ الدمج. نُقل {n} صوت." },
    "stw.join.undo":        { en:"Undo join", ar:"تراجع عن الدمج" },
    "stw.refile.action":    { en:"Move to another card", ar:"انقل إلى بطاقة أخرى" },
    "stw.refile.to":        { en:"Move this voice to card (its id):", ar:"انقل هذا الصوت إلى بطاقة (مُعرِّفها):" },
    "stw.refile.do":        { en:"Move", ar:"انقل" },
    "stw.refile.confirm":   { en:"Move this one voice to “{to}”? It keeps its speaker and consent, and leaves this card.", ar:"نقل هذا الصوت إلى «{to}»؟ يحتفظ بمتحدّثه وإذنه، ويغادر هذه البطاقة." },
    "stw.refile.done":      { en:"Moved.", ar:"نُقل." },
    "stw.ledger.show":      { en:"History", ar:"السجلّ" },
    "stw.ledger.none":      { en:"Nothing recorded yet.", ar:"لا شيء مُسجَّل بعد." },
    "stw.ledger.join":      { en:"joined from {from}", ar:"دُمجت من {from}" },
    "stw.ledger.refilein":  { en:"voice moved in from {from}", ar:"نُقل صوت من {from}" },
    "stw.ledger.refileout": { en:"voice moved to {to}", ar:"نُقل صوت إلى {to}" },
    "stw.ledger.unjoin":    { en:"join undone", ar:"أُلغي الدمج" },
    // steward citation-form flag (D-C). Arabic is MSA draft — flag for Dhofari review.
    "stw.cite.mark":        { en:"Mark citation form", ar:"ضع علامة: الصيغة المفردة" },
    "stw.cite.on":          { en:"Citation form", ar:"الصيغة المفردة" },
    "stw.cite.title":       { en:"A clean citation (isolation) form. Several voices on a card can be marked — it isn't a single “canonical” pick.", ar:"صيغة استشهاد (منفردة) نقيّة. يمكن وضع العلامة على عدّة أصوات في البطاقة — ليست اختيارًا واحدًا «معتمدًا»." },
    "stw.ledger.markcite":  { en:"marked a citation form", ar:"وُضعت علامة صيغة الاستشهاد" },
    "stw.ledger.uncite":    { en:"citation-form mark removed", ar:"أُزيلت علامة صيغة الاستشهاد" },
    // prompts/admin.html — prompt windows
    "win.lead":             { en:"Open or close the recording and Arabic-edit windows. Both close themselves when the time runs out — you don't have to come back.", ar:"افتح نافذتَي التسجيل وتعديل العربية أو أغلِقهما. تُغلَق كلتاهما من تلقاء نفسها حين ينتهي الوقت — لا حاجة للعودة." },
    "win.recording":        { en:"Recording", ar:"التسجيل" },
    "win.suggestions":      { en:"Arabic edits", ar:"تعديلات العربية" },
    "win.queue":            { en:"Edit suggestions", ar:"اقتراحات التعديل" },
    "win.open.30d":         { en:"Open 30 days", ar:"افتح ٣٠ يومًا" },
    "win.open.7d":          { en:"Open 7 days", ar:"افتح ٧ أيام" },
    "win.open.8h":          { en:"Open 24 hours", ar:"افتح ٢٤ ساعة" },   // key name historical (was 8 h) — kept so review numbers hold
    "win.open.2h":          { en:"Open 2 hours", ar:"افتح ساعتين" },
    "win.close":            { en:"Close now", ar:"أغلِق الآن" },
    "win.state.open":       { en:"*OPEN* {left} left · until {until}", ar:"*مفتوحة* — بقي {left} · حتى {until}" },
    "win.state.closed":     { en:"*CLOSED*", ar:"*مُغلَقة*" },
    "win.state.unknown":    { en:"*?* couldn't read state", ar:"*؟* تعذّرت قراءة الحالة" },
    "win.left.days":        { en:"{n} days", ar:"{n} يومًا" },
    "win.left.hm":          { en:"{h} h {m} min", ar:"{h} س {m} د" },
    "win.left.m":           { en:"{m} min", ar:"{m} د" },
    "win.opened.recording": { en:"Recording opened.", ar:"فُتِحت نافذة التسجيل." },
    "win.closed.recording": { en:"Recording closed.", ar:"أُغلِقت نافذة التسجيل." },
    "win.opened.suggestions":{ en:"Arabic edits opened.", ar:"فُتِحت نافذة تعديلات العربية." },
    "win.closed.suggestions":{ en:"Arabic edits closed.", ar:"أُغلِقت نافذة تعديلات العربية." },
    "win.queue.empty":      { en:"No suggestions yet.", ar:"لا اقتراحات بعد." },
    "win.queue.was":        { en:"was: {text}", ar:"كان: {text}" },
    "win.queue.notallowed": { en:"Not allowed — this account isn't listed as the steward (`scripts/grant-steward.mjs`).", ar:"غير مسموح — هذا الحساب غير مُدرَج مشرفًا (`scripts/grant-steward.mjs`)." },
    "win.queue.hint":       { en:"Proposals only — read them here. To apply the ones you want, run `node scripts/pull-suggestions.mjs` in `~/afd`: it asks apply / remove / skip for each and writes approved wording into the right file for you (spoken prompts → `prompts/index.html`; on-screen `screen:` keys → `afd-core.js`). Then `git diff` and *publish*. Nothing on this page changes the app by itself. Guide: prompts-and-suggestions-guide.md in the project files.", ar:"هذه اقتراحات فقط — اقرأها هنا. لتطبيق ما تريد منها، شغّل `node scripts/pull-suggestions.mjs` في `~/afd`: يسأل عن كلٍّ منها (تطبيق / حذف / تخطٍّ) ويكتب الصياغة المعتمَدة في الملف الصحيح (الإرشادات المنطوقة ← `prompts/index.html`؛ مفاتيح الشاشة `screen:` ← `afd-core.js`). ثم `git diff` و*النشر*. لا شيء في هذه الصفحة يغيّر التطبيق بنفسه. الدليل: prompts-and-suggestions-guide.md في ملفات المشروع." },
    "win.note":             { en:"Recording is closed unless it's open here. Arabic edits are proposals only — nothing a speaker types goes live until it's committed to the source. Neither window can freeze already-recorded audio; that's a separate one-time lock.", ar:"التسجيل مُغلَق ما لم يُفتَح هنا. تعديلات العربية اقتراحاتٌ فقط — لا يظهر شيءٌ يكتبه المتحدّث حتى يُعتمَد في المصدر. لا تستطيع أيٌّ من النافذتين تجميد الصوت المسجَّل من قبل؛ فذلك قفلٌ منفصل لمرّة واحدة." },

    // steward.html — Coverage tab (appended last so prompt numbers stay stable)
    "stw.tab.coverage":     { en:"Coverage", ar:"التغطية" },
    "stw.cov.list":         { en:"Word list", ar:"قائمة الكلمات" },
    "stw.cov.summary":      { en:"*{n} of {total}* concepts on this list have a word card.", ar:"*{n} من {total}* من مفاهيم هذه القائمة لها بطاقة كلمة." },
    "stw.cov.missing":      { en:"Not covered yet", ar:"لم تُغطَّ بعد" },
    "stw.cov.covered":      { en:"Covered", ar:"مُغطّاة" },
    "stw.cov.none":         { en:"Every concept on this list has a word card.", ar:"لكلّ مفهوم في هذه القائمة بطاقة كلمة." },
    "stw.cov.note":         { en:"Concepts from a standard comparison list that no word card links to yet — a guide to what to ask for next. Concept names are Concepticon's (English). Links are made with `node scripts/apply-concepts.mjs`; hidden and removed words don't count.", ar:"مفاهيم من قائمة مقارنة معيارية لا ترتبط بها أيّ بطاقة كلمة بعد — دليلٌ لما يُطلَب تسجيله لاحقًا. أسماء المفاهيم من Concepticon (بالإنجليزية). تُنشأ الروابط بـ`node scripts/apply-concepts.mjs`؛ ولا تُحتسَب الكلمات المخفيّة أو المُزالة." },
    // the emoji picker in Edit word (added 10-14, kept last so review numbers hold)
    "ep.suggested":         { en:"For this word",      ar:"لهذه الكلمة" },
    "ep.needed":            { en:"Not in the dictionary yet", ar:"ليست في القاموس بعد" },
    "ep.custom":            { en:"Dhofar",             ar:"ظفار" },
    "ep.none":              { en:"No emoji",           ar:"بلا رمز" },
    "ep.other":             { en:"or type one",        ar:"أو اكتب رمزًا" },
    // the recorder's "let other people listen" box applies to what's already uploaded too (added 10-16, kept last so review numbers hold)
    "share.confirm.self":   { en:"Also let other people listen to the recordings you've already uploaded?", ar:"هل تسمح أيضًا للآخرين بالاستماع إلى التسجيلات التي رفعتها من قبل؟" },
    "share.hide.self":      { en:"Also hide the recordings you've already uploaded? Nobody else will hear them until you tick this again.", ar:"هل تُخفي أيضًا التسجيلات التي رفعتها من قبل؟ لن يسمعها أحدٌ غيرك حتى تختار هذا مجددًا." },
    // Help (help.html, and "Help" in the dictionary menu and the account menus; added 10-16, kept last so review numbers hold)
    "help.menu":            { en:"Help", ar:"مساعدة" },
    "help.title":           { en:"Help", ar:"مساعدة" },
    "help.lead":            { en:"Short clips that show each step, and answers to what people ask most.", ar:"مقاطع قصيرة تُريك كلّ خطوة، وإجابات عن أكثر ما يسأل عنه الناس." },
    "help.clips":           { en:"How to…", ar:"كيف…" },
    "help.tour":            { en:"Watch the whole welcome tour", ar:"شاهد جولة الترحيب كاملة" },
    "help.voice.title":     { en:"Who can hear my voice?", ar:"من يسمع صوتي؟" },
    "help.voice.q1":        { en:"Who hears my recordings?", ar:"من يسمع تسجيلاتي؟" },
    "help.voice.a1":        { en:"Everyone who uses the dictionary, while “Let other people listen” is ticked — it is, unless you untick it. You can change it any time on step 1 of the recorder, for everything you've recorded.", ar:"كلّ من يستعمل القاموس، ما دام «السماح للآخرين بالاستماع» مختارًا — وهو كذلك ما لم تُلغِه. يمكنك تغييره متى شئت في الخطوة ١ من المسجّل، لكلّ ما سجّلته." },
    "help.voice.q2":        { en:"A voice says “Only you can hear this”", ar:"يظهر تحت صوتٍ «أنت فقط تسمع هذا»" },
    "help.voice.a2":        { en:"That recording is private. Tap “Let others listen” under it to share it.", ar:"هذا التسجيل خاص. انقر «اسمح للآخرين بالاستماع» تحته لتشاركه." },
    "help.voice.q3":        { en:"How do I take a recording back?", ar:"كيف أسحب تسجيلًا؟" },
    "help.voice.a3":        { en:"Open the word and tap “Withdraw” under your voice: nobody else hears it, and “Restore” brings it back. “Erase” removes it for good.", ar:"افتح الكلمة وانقر «اسحب» تحت صوتك: لن يسمعه أحدٌ غيرك، و«استرجع» يُعيده. أمّا «احذف» فيُزيله نهائيًا." },
    "help.voice.q4":        { en:"Will people see my name?", ar:"هل سيرى الناس اسمي؟" },
    "help.voice.a4":        { en:"Only if you choose. Your voice shows a nature picture, with no name. To show your name and photo on your own voices, use “Edit how you appear” in your account menu.", ar:"فقط إن اخترت ذلك. يظهر صوتك برمزٍ من الطبيعة دون اسم. لإظهار اسمك وصورتك على تسجيلاتك أنت، استعمل «تعديل كيف تظهر» في قائمة حسابك." },
    "help.contact.title":   { en:"Ask a person", ar:"اسأل شخصًا" },
    "help.contact.lead":    { en:"Stuck? Message {name} on WhatsApp — they speak Hakli.", ar:"هل تحتاج مساعدة؟ راسل {name} على واتساب — يتكلّم الحَكلي." },
    "help.contact.btn":     { en:"Message on WhatsApp", ar:"راسل على واتساب" },
    "help.contact.msg":     { en:"Hello, I need help with the Hakli dictionary.", ar:"مرحبًا، أحتاج مساعدة في قاموس الحَكلي." },
    // "Leave a voice message" help channel (#7): a channel, not a person. The
    // 🔈 confirmation plays the spoken help.msg.saved clip once it is recorded.
    "help.ask.title":       { en:"Ask for help", ar:"اطلب المساعدة" },
    "help.ask.lead":        { en:"Stuck? Leave a short message in your own voice — someone who speaks Hakli will listen.", ar:"هل تعثّرت؟ اترك رسالة قصيرة بصوتك — سيستمع إليها من يتكلّم الحَكلي." },
    "help.ask.say":         { en:"Hold and say your message", ar:"اضغط مطوّلًا وقُل رسالتك" },
    "help.ask.stop":        { en:"Stop", ar:"أوقِف" },
    "help.ask.again":       { en:"Record again", ar:"سجّل مجددًا" },
    "help.ask.done":        { en:"Recorded ({s}s)", ar:"سُجِّلت ({s} ث)" },
    "help.ask.nomic":       { en:"No microphone — you can write your message instead.", ar:"لا ميكروفون — يمكنك كتابة رسالتك بدلًا من ذلك." },
    "help.ask.text":        { en:"Or write your message", ar:"أو اكتب رسالتك" },
    "help.ask.send":        { en:"Send", ar:"أرسِل" },
    "help.ask.need":        { en:"Record or write a message first.", ar:"سجّل رسالة أو اكتبها أولًا." },
    "help.ask.saved":       { en:"Your question was saved — someone will listen.", ar:"حُفِظ سؤالك — سيستمع إليه أحدهم." },
    "help.ask.err":         { en:"Couldn't send — please try again.", ar:"تعذّر الإرسال — حاول مرة أخرى." },

    // speaker origin visibility (recorder permission card; dictionary voices)
    "consent.origin":       { en:"Show my town to everyone who hears my voice", ar:"إظهار بلدتي لكلّ من يسمع صوتي" },
    "consent.origin.note":  { en:"Only the town — never the tribe, age or gender. Off unless the speaker chooses it.", ar:"البلدة فقط — لا القبيلة ولا العمر ولا الجنس. لا تُعرَض إلا إذا اختار المتحدّث ذلك." },

    // archiving needs the speaker's spoken consent (recorder permission card)
    "grant.archive.hint":   { en:"Keeping recordings in an archive needs the speaker's spoken consent — record it below before you continue.", ar:"حفظ التسجيلات في أرشيف يحتاج موافقة المتحدّث المنطوقة — سجّلها أدناه قبل المتابعة." },
    "grant.needed":         { en:"Record the speaker's spoken consent first — or untick the archive box.", ar:"سجّل موافقة المتحدّث المنطوقة أولًا — أو ألغِ تحديد خانة الأرشيف." },
    // Spellings: the word itself written in letters, any number per card, each
    // by whoever wrote it (afd-card.js spellingSection; add.html "show it").
    // Added at the END so the prompts tool's section.item numbers don't shift.
    "card.spell.label":     { en:"Written in Hakli",   ar:"مكتوبةً بالحَكلي" },
    "card.spell.add":       { en:"Write it in Hakli",  ar:"اكتبها بالحَكلي" },
    "card.spell.edit":      { en:"Change my spelling", ar:"عدّل كتابتي" },
    "card.spell.hint":      { en:"Write how the word sounds, in Arabic letters, your own way. There's no single right spelling.", ar:"اكتب الكلمة كما تُنطَق، بحروفٍ عربيّة وعلى طريقتك. لا توجد كتابةٌ واحدةٌ صحيحة." },
    "card.spell.save":      { en:"Save",               ar:"احفظ" },
    "card.spell.remove":    { en:"Remove my spelling", ar:"احذف كتابتي" },
    "card.spell.by":        { en:"written by {name}",  ar:"كتبها {name}" },
    "card.spell.mine":      { en:"your spelling",      ar:"كتابتك" },
    "card.spell.hide":      { en:"Hide",               ar:"أخفِ" },
    "card.spell.show":      { en:"Show again",         ar:"أظهِرها مجددًا" },
    "card.spell.hidden":    { en:"hidden",             ar:"مخفيّة" },
    "add.show.spell":       { en:"Write it in Hakli",  ar:"اكتبها بالحَكلي" },
    // Typed search (index.html): the ⌨ beside the mic opens a box that narrows
    // the list as you type, matching spellings, Arabic and English. Added at the
    // END so the prompts tool's section.item numbers don't shift.
    "find.type":            { en:"Type a word",        ar:"اكتب كلمة" },
    "find.type.cap":        { en:"Type",               ar:"اكتب" },
    "find.type.ph":         { en:"In Hakli, Arabic or English", ar:"بالحَكلي أو العربية أو الإنجليزية" },
    "find.type.close":      { en:"Close",              ar:"إغلاق" },
    "find.type.count":      { en:"Matches: {n}",       ar:"المطابقات: {n}" },
    "find.type.none":       { en:"No word matches — add it?", ar:"لا كلمة مطابقة — هل تضيفها؟" },
    // 10-16: the in-page question (AFDCore.ask) and the shared sign-in (afd-signin.js).
    // Added at the END so the review list's numbers don't move. The add.reopen.*
    // lines are consent wording: give them to the strongest reviewer (A5's).
    "add.reopen.sub":       { en:"Yes covers every recording you have made — not only this word. You can hide them again any time.", ar:"«نعم» تشمل كلّ تسجيلاتك — لا هذه الكلمة فقط. ويمكنك إخفاؤها مجددًا في أي وقت." },
    "add.reopen.yes":       { en:"Let people hear",    ar:"دع الناس يسمعون" },
    "add.reopen.no":        { en:"Keep hidden",        ar:"أبقِها مخفيّة" },
    "auth.close":           { en:"Close",              ar:"إغلاق" },
    "add.hear":             { en:"Hear it",            ar:"استمع" },
    // Google's required notice when the reCAPTCHA badge is hidden (afd-signin.js).
    // {privacy} and {terms} become links: keep both, as they are.
    "auth.recaptcha":       { en:"Protected by reCAPTCHA. Google's {privacy} and {terms} apply.", ar:"محميّ بخدمة reCAPTCHA، وتنطبق {privacy} و{terms} من Google." },
    // 10-16 (cont.): the last confirm() boxes on the speaker pages, moved to ask()
    "card.keep":            { en:"Keep the word",      ar:"أبقِ الكلمة" },
    "card.offline":         { en:"No signal — the voices on this word will play when you're back online.", ar:"لا توجد شبكة — ستُسمَع الأصوات على هذه الكلمة عند عودة الاتصال." },
    "account.stay":         { en:"Stay signed in",     ar:"ابقَ مسجَّل الدخول" },
    // 10-17: the recorder's questions, now in the page (AFDCore.ask)
    "ask.newonly":          { en:"Only from now on",   ar:"من الآن فقط" },
    "ask.hideall":          { en:"Hide them too",      ar:"أخفِها أيضًا" },
    "clear.yes":            { en:"Delete from this phone", ar:"احذفها من هذا الهاتف" },
    "clear.no":             { en:"Keep them",          ar:"أبقِها" },
    // 10-17: Add keeps words on the phone while there's no signal
    "add.queue.keep":       { en:"Keep it on this phone — share it when there's signal", ar:"احفظها على هذا الهاتف — تُشارَك عند توفّر الشبكة" },
    "add.queue.saved":      { en:"Saved on this phone. It will be shared on its own when there's signal — you can add another word now.", ar:"حُفظت على هذا الهاتف، وستُشارَك تلقائيًا عند توفّر الشبكة. يمكنك إضافة كلمة أخرى الآن." },
    "add.queue.n":          { en:"Words waiting on this phone: {n}. They'll be shared when there's signal.", ar:"كلمات تنتظر على هذا الهاتف: {n}. ستُشارَك عند توفّر الشبكة." },
    "add.queue.signin":     { en:"Words waiting on this phone: {n}. Sign in to share them.", ar:"كلمات تنتظر على هذا الهاتف: {n}. سجّل الدخول لمشاركتها." },
    "add.queue.sent":       { en:"Shared now: {n} word(s) you kept on this phone.", ar:"شُورِكت الآن: {n} من الكلمات التي حفظتها على هذا الهاتف." },
    // 10-17: is this word already in the dictionary? (Add, before Share)
    "add.dup.title":        { en:"Is it one of these?", ar:"هل هي إحدى هذه الكلمات؟" },
    "add.dup.sub":          { en:"Your word sounds like one already in the dictionary. If it's the same word, your voice joins it there.", ar:"كلمتك تشبه كلمةً موجودة في القاموس. إن كانت الكلمة نفسها، يُضاف صوتك إليها هناك." },
    "add.dup.this":         { en:"This word",          ar:"هذه الكلمة" },
    "add.dup.new":          { en:"No — it's a new word", ar:"لا — إنها كلمة جديدة" },
    "add.dup.done":         { en:"Your voice is on that word now.", ar:"صوتك الآن على تلك الكلمة." },
    // 10-17: Help's counter (afd_stats/public, kept by the watch function) and what the app counts
    "help.count.title":     { en:"The dictionary so far", ar:"القاموس حتى الآن" },
    "help.count.words":     { en:"words",              ar:"كلمة" },
    "help.count.voices":    { en:"voices",             ar:"صوت" },
    "help.count.speakers":  { en:"speakers",           ar:"متحدّث" },
    "help.voice.q5":        { en:"Does the app keep track of me?", ar:"هل يتتبّعني التطبيق؟" },
    "help.voice.a5":        { en:"No. It counts taps and searches — how many words were found, how many voices were played — but never who made them. No name, no account, no phone number goes with the count.", ar:"لا. يَعُدّ النقرات وعمليات البحث — كم كلمةً وُجدت، وكم صوتًا سُمع — دون أن يعرف مَن قام بها. لا يُحفظ مع العدّ اسمٌ ولا حسابٌ ولا رقمُ هاتف." },
    // 10-17: the steward page's Stats tab (usage counts, the watch function's totals and alerts)
    "stw.tab.stats":        { en:"Stats", ar:"الإحصاءات" },
    "stw.st.totals":        { en:"In the dictionary now", ar:"في القاموس الآن" },
    "stw.st.words":         { en:"words with a voice", ar:"كلمة لها صوت" },
    "stw.st.voices":        { en:"voices", ar:"صوت" },
    "stw.st.speakers":      { en:"speakers", ar:"متحدّث" },
    "stw.st.ids":           { en:"Show speaker codes ({n} codes · {accts} accounts)", ar:"إظهار رموز المتحدّثين ({n} رمز · {accts} حساب)" },
    "stw.st.ids.note":      { en:"Each code is spk_<account>_… — codes that share an account prefix are one login (one person, or a steward recording several). Different prefixes are different accounts.", ar:"كلّ رمز بصيغة spk_<حساب>_… — الرموز التي تشترك في بادئة الحساب هي دخولٌ واحد (شخص واحد، أو راوٍ يسجّل عدّة أشخاص). البادئات المختلفة حساباتٌ مختلفة." },
    "stw.st.updated":       { en:"Recounted {when}.", ar:"أُعيد العدّ {when}." },
    "stw.st.nototals":      { en:"Not counted yet: the watch function fills this in once it's deployed.", ar:"لم يُعَدّ بعد: تملؤه دالّة المراقبة بعد نشرها." },
    "stw.st.use":           { en:"How it's used", ar:"كيف يُستعمل" },
    "stw.st.day":           { en:"24 h", ar:"٢٤ ساعة" },
    "stw.st.week":          { en:"7 days", ar:"٧ أيام" },
    "stw.st.r.visits":      { en:"Visits", ar:"زيارات" },
    "stw.st.r.sound":       { en:"… in sound view (no text)", ar:"… بعرض الصوت (بلا نصّ)" },
    "stw.st.r.searches":    { en:"Spoken searches", ar:"عمليات بحث صوتيّة" },
    "stw.st.r.found":       { en:"… found it", ar:"… وجدتها" },
    "stw.st.r.pick":        { en:"… “Is it one of these?”", ar:"… «هل هي إحدى هذه؟»" },
    "stw.st.r.none":        { en:"… no match", ar:"… لا تطابق" },
    "stw.st.r.failed":      { en:"… failed", ar:"… فشلت" },
    "stw.st.r.typed":       { en:"Typed searches", ar:"عمليات بحث مكتوبة" },
    "stw.st.r.plays":       { en:"Voices played", ar:"أصوات سُمعت" },
    "stw.st.r.kept":        { en:"Takes kept", ar:"تسجيلات محفوظة" },
    "stw.st.r.added":       { en:"Words added", ar:"كلمات أُضيفت" },
    "stw.st.r.links":       { en:"Came in on a shared link", ar:"وصلوا عبر رابطٍ مُشارَك" },
    "stw.st.r.signins":     { en:"Sign-ins", ar:"تسجيلات دخول" },
    "stw.st.days":          { en:"Day by day (30 days)", ar:"يومًا بيوم (٣٠ يومًا)" },
    "stw.st.days.none":     { en:"Daily totals start with the first morning digest.", ar:"تبدأ المجاميع اليوميّة مع أوّل ملخّصٍ صباحيّ." },
    "stw.st.errors":        { en:"What failed (24 h)", ar:"ما فشل (٢٤ ساعة)" },
    "stw.st.errors.none":   { en:"Nothing failed.", ar:"لم يفشل شيء." },
    "stw.st.watch":         { en:"Alerts", ar:"التنبيهات" },
    "stw.st.checked":       { en:"Last check {when}.", ar:"آخر فحص {when}." },
    "stw.st.alerts.none":   { en:"No alerts sent lately.", ar:"لم تُرسَل تنبيهات مؤخّرًا." },
    "stw.st.field.on":      { en:"Field week on until {date}: you get an email if nothing is used for 24 hours.", ar:"الأسبوع الميدانيّ مفعّل حتى {date}: تصلك رسالة إن لم يُستعمَل شيء ٢٤ ساعة." },
    "stw.st.field.off":     { en:"Field week off. Turn it on while speakers are recording, to hear if the app goes quiet.", ar:"الأسبوع الميدانيّ متوقّف. فعّله أثناء التسجيل لتعرف إن سكت التطبيق." },
    "stw.st.field.start":   { en:"Field week: 14 days", ar:"أسبوع ميدانيّ: ١٤ يومًا" },
    "stw.st.field.end":     { en:"End the field week", ar:"أنهِ الأسبوع الميدانيّ" },
    "stw.st.note":          { en:"Counts only: no names, accounts or words. Speakers are counted by speaker code, so several people recorded from one account count separately. Raw counts are kept 90 days; the daily totals stay.", ar:"أعدادٌ فقط: لا أسماء ولا حسابات ولا كلمات. يُعَدّ المتحدّثون برمز المتحدّث، فمن سُجّلوا من حسابٍ واحد يُعَدّون كلٌّ على حدة. تُحفظ الأعداد الخام ٩٠ يومًا، وتبقى المجاميع اليوميّة." },
    // the counter's nouns by number (10-19): 1 · 2 · 3–10 — Arabic needs all three;
    // 11 and up (and 0) take the forms above
    "help.count.words.one":    { en:"word",    ar:"كلمة" },
    "help.count.words.two":    { en:"words",   ar:"كلمتان" },
    "help.count.words.few":    { en:"words",   ar:"كلمات" },
    "help.count.voices.one":   { en:"voice",   ar:"صوت" },
    "help.count.voices.two":   { en:"voices",  ar:"صوتان" },
    "help.count.voices.few":   { en:"voices",  ar:"أصوات" },
    "help.count.speakers.one": { en:"speaker", ar:"متحدّث" },
    "help.count.speakers.two": { en:"speakers", ar:"متحدّثان" },
    "help.count.speakers.few": { en:"speakers", ar:"متحدّثين" },
    // 10-19: the Stats tab's search time
    "stw.st.r.median":      { en:"… median time", ar:"… الوقت الوسيط" },
    "stw.st.r.asleep":      { en:"… waited over 20 s (matcher asleep)", ar:"… انتظرت أكثر من ٢٠ ثانية (المطابِق نائم)" },
    // 10-19: a card shows a page of voices, newest first; this row fetches the next
    "card.more":            { en:"More voices",        ar:"أصوات أخرى" },
    // 10-19: voices kept on the phone (afd-voices.js)
    "card.offline.some":    { en:"No signal — only the voices you've heard before on this phone can play.", ar:"لا توجد شبكة — تُسمَع فقط الأصوات التي استمعتَ إليها من قبل على هذا الهاتف." },
    // 11-08: a steward's photo for a word (afd-card.js) — at the end of the card lines so review numbers A2.1–55 stay put
    "card.photo":           { en:"Photo",              ar:"صورة" },
    "card.photo.take":      { en:"Take or choose a photo", ar:"التقط صورة أو اخترها" },
    "card.photo.clear":     { en:"Remove photo",       ar:"أزل الصورة" },
    "card.photo.clear.ask": { en:"Remove this photo from the word? The emoji shows again.", ar:"إزالة هذه الصورة من الكلمة؟ يعود الرمز التعبيري للظهور." },
    "card.photo.keep":      { en:"Keep the photo",     ar:"أبقِ الصورة" },
    "card.photo.failed":    { en:"The photo couldn't be saved. Try again with signal.", ar:"تعذّر حفظ الصورة. حاول مرة أخرى عند توفّر الإشارة." },
    "help.saved.title":     { en:"Voices saved on this phone", ar:"أصوات محفوظة على هذا الهاتف" },
    "help.saved.lead":      { en:"Voices you've listened to are kept here, so they play again with no signal. Old ones go by themselves, and more go when the phone runs low on space.", ar:"تُحفَظ هنا الأصوات التي استمعتَ إليها لتُسمَع مجددًا دون شبكة. تُحذَف القديمة تلقائيًا، ويُحذَف المزيد عندما تقلّ مساحة الهاتف." },
    "help.saved.n":         { en:"Voices: {n} · {mb} MB", ar:"الأصوات: {n} · {mb} م.ب" },
    "help.saved.none":      { en:"None yet.", ar:"لا شيء بعد." },
    "help.saved.clear":     { en:"Remove them", ar:"احذفها" },
    "help.saved.cleared":   { en:"Removed. They'll be saved again as you listen.", ar:"حُذِفت. ستُحفَظ مجددًا كلما استمعت." },
    /* ---- reports, holds and steward notes (10-26) ---- */
    "flag.btn":             { en:"Report",             ar:"أبلِغ", icon:"\u2691" },
    "flag.btn.voice":       { en:"Report this voice",  ar:"أبلِغ عن هذا الصوت", icon:"\u2691" },
    "flag.btn.card":        { en:"Report this word",   ar:"أبلِغ عن هذه الكلمة", icon:"\u2691" },
    "flag.title.voice":     { en:"Is something wrong with this voice?", ar:"هل في هذا الصوت مشكلة؟" },
    "flag.title.card":      { en:"Is something wrong with this word?",  ar:"هل في هذه الكلمة مشكلة؟" },
    "flag.r.rude":          { en:"Rude or hurtful",    ar:"مسيء أو جارح", icon:"\u{1F6AB}" },
    "flag.r.wrong":         { en:"Wrong word",         ar:"كلمة خاطئة", icon:"\u274C" },
    "flag.r.notme":         { en:"Not my voice, or no permission", ar:"ليس صوتي، أو بلا إذن", icon:"\u{1F645}" },
    "flag.r.other":         { en:"Something else",     ar:"شيء آخر", icon:"\u2753" },
    "flag.say":             { en:"Say why (if you like)", ar:"قل السبب (إن شئت)", icon:"\u{1F3A4}" },
    "flag.say.stop":        { en:"Stop",               ar:"توقّف", icon:"\u23F9" },
    "flag.say.again":       { en:"Say it again",       ar:"قلها مرّةً أخرى", icon:"\u{1F501}" },
    "flag.say.nomic":       { en:"The microphone isn't available — you can still send.", ar:"الميكروفون غير متاح — يمكنك الإرسال رغم ذلك." },
    "flag.send":            { en:"Send",               ar:"أرسِل", icon:"\u2714" },
    "flag.cancel":          { en:"Cancel",             ar:"إلغاء", icon:"\u2716" },
    "flag.note":            { en:"A steward will listen. Until then, it's kept out of sight.", ar:"سيستمع إليه أحد المشرفين، وإلى ذلك الحين يُخفى عن الأنظار." },
    "flag.note.queued":     { en:"A steward will listen to it.", ar:"سيستمع إليه أحد المشرفين." },
    "flag.sent":            { en:"Thank you — a steward will look at it.", ar:"شكرًا — سينظر فيه أحد المشرفين." },
    "flag.already":         { en:"You've already reported this.", ar:"لقد أبلغتَ عن هذا من قبل." },
    "flag.signin":          { en:"Sign in to report something.", ar:"سجّل الدخول لتبلغ عن شيء." },
    "flag.failed":          { en:"Couldn't send that — please try again.", ar:"تعذّر الإرسال — يرجى المحاولة مجددًا." },
    "voice.held":           { en:"A steward is looking at this voice — for now only you can hear it", ar:"يراجع أحد المشرفين هذا الصوت — أنت وحدك تسمعه الآن", icon:"\u23F3" },
    "voice.modhidden":      { en:"A steward has hidden this voice", ar:"أخفى أحد المشرفين هذا الصوت", icon:"\u{1F6AB}" },
    "notice.title":         { en:"A note from a steward", ar:"رسالة من أحد المشرفين" },
    "notice.about":         { en:"About this word", ar:"بخصوص هذه الكلمة" },
    "notice.voice":         { en:"About your voice on this word", ar:"بخصوص صوتك على هذه الكلمة" },
    "notice.hear":          { en:"Listen to the note", ar:"استمع إلى الرسالة", icon:"\u{1F50A}" },
    "notice.ok":            { en:"OK",                 ar:"حسنًا", icon:"\u2714" },
    "stw.tab.flags":        { en:"Reports",            ar:"البلاغات" },
    "stw.flags.lead":       { en:"Voices and words people reported. Only a “no permission” report hides something until you decide; anything else stays up meanwhile. Withdrawal stays each speaker's own — you can't do that from here.", ar:"أصواتٌ وكلماتٌ أبلغ عنها الناس. بلاغ «بلا إذن» وحده يُخفي الشيء حتى تقرّر، وما عداه يبقى ظاهرًا. يبقى السحب حقًّا لكل متحدّث — لا يمكنك فعله من هنا." },
    "stw.flags.open":       { en:"Open",               ar:"مفتوحة" },
    "stw.flags.done":       { en:"Decided",            ar:"تقرّرت" },
    "stw.empty.flags":      { en:"No reports.",        ar:"لا بلاغات." },
    "stw.flag.voice":       { en:"voice",              ar:"صوت" },
    "stw.flag.card":        { en:"word card",          ar:"بطاقة كلمة" },
    "stw.flag.held":        { en:"held",               ar:"مُوقَف" },
    "stw.flag.cleared":     { en:"cleared",            ar:"سُمِح به" },
    "stw.flag.modhidden":   { en:"hidden by a steward", ar:"أخفاه مشرف" },
    "stw.flag.withdrawn":   { en:"withdrawn by its speaker", ar:"سحبه صاحبه" },
    "stw.flag.erased":      { en:"erased by its speaker", ar:"محاه صاحبه" },
    "stw.flag.gone":        { en:"no longer there",    ar:"لم يعد موجودًا" },
    "stw.flag.by":          { en:"reported by",        ar:"أبلغ عنه" },
    "stw.flag.recby":       { en:"recorded by",        ar:"سجّله" },
    "stw.flag.reason":      { en:"▶ their reason",     ar:"▶ سببهم" },
    "stw.flag.play":        { en:"▶ the voice",        ar:"▶ الصوت" },
    "stw.act.approve":      { en:"Looks fine — show it", ar:"لا بأس — أظهِره" },
    "stw.act.keephidden":   { en:"Keep it hidden",     ar:"أبقِه مخفيًّا" },
    "stw.act.showagain":    { en:"Show again",         ar:"أظهِره مجددًا" },
    "stw.act.notify":       { en:"Send a note to whoever recorded it", ar:"أرسل رسالة إلى من سجّله" },
    "stw.confirm.keephidden": { en:"Keep this hidden? You can show it again later.", ar:"إبقاؤه مخفيًّا؟ يمكنك إظهاره لاحقًا." },
    "stw.notify.reason":    { en:"Why",                ar:"السبب" },
    "stw.notify.say":       { en:"🎤 Record a note",    ar:"🎤 سجّل رسالة" },
    "stw.notify.stop":      { en:"⏹ Stop",             ar:"⏹ توقّف" },
    "stw.notify.again":     { en:"🔁 Record again",     ar:"🔁 سجّل مجددًا" },
    "stw.notify.text":      { en:"Short written note (optional)", ar:"رسالة مكتوبة قصيرة (اختياري)" },
    "stw.notify.send":      { en:"Send note",          ar:"أرسِل الرسالة" },
    "stw.notify.sent":      { en:"Note sent ✓",        ar:"أُرسلت الرسالة ✓" },
    "stw.notify.need":      { en:"Record a note or write one first.", ar:"سجّل رسالة أو اكتبها أولًا." },
    "stw.notify.hint":      { en:"They'll see it the next time they open the dictionary, in case it wasn't deliberate.", ar:"سيرونها في المرة القادمة التي يفتحون فيها القاموس، في حال لم يكن ذلك مقصودًا." },
    "stw.err.nomic":        { en:"The microphone isn't available here.", ar:"الميكروفون غير متاح هنا." },
    "flag.say.done":        { en:"✓ Recorded ({s}s) — it will be sent with the report", ar:"✓ سُجِّل ({s} ث) — سيُرسَل مع البلاغ" },
    "stw.notify.done":      { en:"✓ Recorded ({s}s)", ar:"✓ سُجِّل ({s} ث)" },
    "flag.say.empty":       { en:"No sound came through — try again.", ar:"لم يصل أي صوت — حاول مجددًا." },
    // Voice notes (11-09, from the field): a fourth slot on every card for
    // talking ABOUT the word — how it's used, a story, "my father" — in any
    // language. Each note says which language it is in. Appended here so the
    // prompts tool's numbers don't move.
    "slot.notes":           { en:"voice notes",        ar:"ملاحظات صوتية", icon:"🗒" },
    "slot.add.note":        { en:"Add a voice note",   ar:"أضف ملاحظة صوتية", icon:"🗒" },
    "record.instr.note":    { en:"Say anything about this word — how it's used, a story, another form. *Any language.*", ar:"قل أيّ شيء عن هذه الكلمة — كيف تُستعمل، أو قصّة، أو صيغة أخرى. *بأيّ لغة.*" },
    "note.lang.ask":        { en:"Which language did you speak?", ar:"بأيّ لغة تكلّمت؟" },
    "note.lang.pick":       { en:"This one",           ar:"هذه" },
    "note.lang.own":        { en:"Hakli",              ar:"الحَكلي" },
    "note.lang.ar":         { en:"Arabic",             ar:"العربية" },
    "note.lang.en":         { en:"English",            ar:"الإنجليزية" },
    "note.lang.mul":        { en:"A mix",              ar:"خليط" },
    "stw.voice.note":       { en:"voice note",         ar:"ملاحظة صوتية" },
    // 11-10, from the field: Add offered Arabic and Hakli but not English. One
    // "Write a translation" tile opens Arabic first (focused) with English
    // under it; the Hakli spelling keeps its own tile — it's the word itself.
    "add.show.write.en":    { en:"In English (if you like)", ar:"بالإنجليزية (إن شئت)" },
    "add.show.write.ar":    { en:"In Arabic", ar:"بالعربية" },
    // 11-10: one way of naming languages everywhere (see langPill). Each pill
    // names its language in that language: حَكلي · عربي · English.
    "lang.pill.own":        { en:"Hakli",   ar:"حَكلي" },
    "lang.pill.ar":         { en:"Arabic",  ar:"عربي" },
    "lang.pill.en":         { en:"English", ar:"إنجليزي" },
    "add.show.optional":    { en:"if you like", ar:"إن شئت" },
    // 11-10: leaving Add on purpose — throw the word away (asks first)
    "add.discard":          { en:"Throw this word away", ar:"تخلّص من هذه الكلمة" },
    "add.discard.ask":      { en:"Throw this word away? Your recording of it will be deleted from this phone.", ar:"هل تتخلّص من هذه الكلمة؟ سيُحذف تسجيلك لها من هذا الهاتف." },
    "add.discard.yes":      { en:"Throw it away", ar:"تخلّص منها" },
    "add.discard.no":       { en:"Keep it",       ar:"أبقِها" },
    "add.leave":            { en:"Back to the dictionary", ar:"العودة إلى القاموس" },
    // 11-10: the person who uploaded a voice note can fix its language — tap
    // its pill. Asked with the same four choices as on Keep.
    "note.lang.change":     { en:"Change the language", ar:"غيّر اللغة" },
    // 11-15: a note recorded before the language was asked has none; its uploader
    // taps this to add one (same four choices). Arabic provisional — Dhofari review.
    "note.lang.set":        { en:"Set the language", ar:"حدِّد اللغة" },
    "note.lang.fail":       { en:"Couldn't change it — try again with signal.", ar:"تعذّر التغيير — حاول مجددًا عند توفّر الشبكة." },
    // 11-10: meaning + voice notes merged into ONE "say something" slot (three slots).
    // A definition is a kind of thing said about the word; the per-note language
    // question does the sorting. New takes record as notes; old definitions still show.
    "slot.say":             { en:"SAY SOMETHING ABOUT THIS WORD", ar:"قل شيئًا عن هذه الكلمة", icon:"🗒" },
    "slot.add.say":         { en:"Say something",      ar:"قل شيئًا", icon:"🗒" },

    // ===== record-first (11-11): recorder step-1 reflow. Arabic is MSA draft —
    // flag for Dhofari review (the consent lines especially). Added at the END so
    // the prompt-number snapshot only gains lines. =====
    "who.title":            { en:"Who's speaking?",    ar:"من المتحدِّث؟" },
    "who.note":             { en:"Record now. Sign-in and the speaker's details are asked after your first kept word.", ar:"سجّل الآن. يُطلب تسجيل الدخول وتفاصيل المتحدِّث بعد أوّل كلمة تحتفظ بها." },
    "who.start":            { en:"Start recording",    ar:"ابدأ التسجيل" },
    "cg.title":             { en:"Keep this voice?",   ar:"أتحتفظ بهذا الصوت؟" },
    "cg.ask":               { en:"To keep it, the speaker gives permission and says their consent aloud. Nothing is kept or shared until then.", ar:"للاحتفاظ به، يمنح المتحدِّث الإذن ويقول موافقته بصوته. لا يُحفَظ شيء ولا يُشارَك حتى ذلك الحين." },
    "cg.agent":             { en:"You just recorded someone else's voice. Ask them before keeping it.", ar:"سجّلت صوت شخصٍ آخر للتوّ. استأذنه قبل الاحتفاظ به." },
    "cg.keep":              { en:"Keep it",            ar:"احتفظ به" },
    "cg.decline":           { en:"Discard",            ar:"تجاهل" },
    "cg.needsignin":        { en:"Sign in above to keep this voice.", ar:"سجّل الدخول أعلاه للاحتفاظ بهذا الصوت." },
    "cg.needspoken":        { en:"Record the speaker's spoken consent to keep it.", ar:"سجّل موافقة المتحدِّث المنطوقة للاحتفاظ به." },
    "fs.title":             { en:"Save your voice",    ar:"احفظ صوتك" },
    "fs.ask":               { en:"Sign in so your voices upload and are credited, and add where you're from. You can do this later.", ar:"سجّل الدخول لترفع أصواتك وتُنسَب إليك، وأضف من أين أنت. يمكنك فعل ذلك لاحقًا." },
    "fs.later":             { en:"Later",              ar:"لاحقًا" },

    // ===== mic-denied recovery (11-11): clearer, per-reason guidance when the
    // microphone can't open, instead of one generic error. Arabic is MSA draft —
    // Dhofari review. Added at the END so the prompt-number snapshot only gains
    // lines. =====
    "mic.blocked.title":    { en:"The microphone is blocked", ar:"الميكروفون محجوب" },
    "mic.blocked.body":     { en:"Tap “Check again” — your phone may ask once more. If it stays blocked, allow the microphone for this site in your browser or phone settings, then tap “Check again”.", ar:"اضغط «افحص مرّة أخرى» — قد يسألك هاتفك مرّة أخرى. إن ظلّ محجوبًا، اسمح باستخدام الميكروفون لهذا الموقع من إعدادات المتصفّح أو الهاتف، ثم اضغط «افحص مرّة أخرى»." },
    "mic.nomic.title":      { en:"No microphone found", ar:"لم يُعثَر على ميكروفون" },
    "mic.nomic.body":       { en:"This device has no microphone we can use. You can still listen to other speakers.", ar:"لا يوجد ميكروفون يمكن استخدامه على هذا الجهاز. لا يزال بإمكانك الاستماع إلى متحدّثين آخرين." },
    "mic.busy.title":       { en:"Another app is using the microphone", ar:"تطبيق آخر يستخدم الميكروفون" },
    "mic.busy.body":        { en:"Close the other app — a call, or a voice recorder — then tap “Check again”.", ar:"أغلِق التطبيق الآخر — مكالمة أو مسجّل صوت — ثم اضغط «افحص مرّة أخرى»." },
    "mic.inapp.title":      { en:"Open in Safari or Chrome", ar:"افتحه في Safari أو Chrome" },
    "mic.inapp.body":       { en:"This in-app browser can't use the microphone. Open hakli.app in Safari or Chrome (tap ⋮ or the share icon, then “Open in browser”), then come back.", ar:"متصفّح التطبيق هذا لا يمكنه استخدام الميكروفون. افتح hakli.app في Safari أو Chrome (اضغط ⋮ أو أيقونة المشاركة ثم «فتح في المتصفّح»)، ثم عُد." },
    // consent-gate "more" disclosure summary (11-12; MSA draft → Dhofari review)
    "consent.more":         { en:"More: naming & visibility", ar:"المزيد: النسبة والظهور" },
    // About page menu label (about.html, and in the account menu). Placed LAST on
    // purpose so it lands at the end of the review tab's "Other" group and never
    // renumbers existing on-screen lines. ar PROVISIONAL — pending Dhofari review.
    "about.menu":           { en:"About", ar:"حول" },
    // Welcome page menu label (welcome.html — the narrated intro tour). Placed last like
    // about.menu so it never renumbers the review tab. ar PROVISIONAL — pending review.
    "welcome.menu":         { en:"Welcome", ar:"الترحيب" },
    // prompts/admin.html — "which take plays" picker (#1 Ship 2). Placed last so
    // it never renumbers the review tab. ar PROVISIONAL — pending Dhofari review.
    "win.take.title":       { en:"Which take plays", ar:"أيّ تسجيل يُشغَّل" },
    "win.take.hint":        { en:"Lines with more than one recorded take. Pick the one the app plays — the others are kept, nothing is deleted.", ar:"الأسطر التي لها أكثر من تسجيل. اختر ما يُشغِّله التطبيق — وتبقى البقية محفوظة، لا يُحذف شيء." },
    "win.take.empty":       { en:"No line has more than one take yet.", ar:"لا يوجد سطر له أكثر من تسجيل بعد." },
    "win.take.plays":       { en:"plays", ar:"يُشغَّل" },
    "win.take.makeplay":    { en:"Play this one", ar:"شغِّل هذا" },
    "win.take.listen":      { en:"Listen", ar:"استمع" },
    "win.take.event":       { en:"take added", ar:"أُضيف تسجيل" },
    "win.take.saved":       { en:"Saved — this take now plays.", ar:"حُفِظ — يُشغَّل هذا التسجيل الآن." },
    "win.take.count":       { en:"{n} takes", ar:"{n} تسجيلات" },
    "win.take.err":         { en:"Couldn't load takes ({code}).", ar:"تعذّر تحميل التسجيلات ({code})." },
    // steward promote-candidate-to-spelling (D-B) — appended at the end so the
    // review line numbers above don't shift. Arabic is MSA draft, flag for review.
    "stw.cand.label":          { en:"Candidate spelling", ar:"صيغة مقترحة" },
    "stw.cand.promote":        { en:"Make this the word", ar:"اجعلها الكلمة" },
    "stw.cand.dismiss":        { en:"Dismiss", ar:"تجاهل" },
    "stw.ledger.promotespell": { en:"candidate made the word", ar:"اعتُمدت الصيغة المقترحة كلمةً" },
    "stw.ledger.dismisscand":  { en:"candidate dismissed", ar:"أُزيلت الصيغة المقترحة" },
    // steward page polish (12-15): a title and a short lead for each tab, and the
    // Warm link. Appended last so review numbers don't shift; stw.lead stays in the
    // list (now split in two below). ar PROVISIONAL — pending review.
    "stw.lead.words":          { en:"Words people add from the “add a word” page. Look, listen, and take down what shouldn't be there.", ar:"كلماتٌ يضيفها الناس من صفحة «أضِف كلمة». انظر واستمع، وأزِل ما لا ينبغي أن يكون هنا." },
    "stw.lead.builtin":        { en:"The starter words from the wordlist. They never wait for review: hide one that has no word in Hakli.", ar:"كلمات القائمة الأولى. لا تنتظر المراجعة: أخفِ منها ما ليس له كلمة بالحَكلي." },
    "stw.title.builtin":       { en:"Built-in words", ar:"الكلمات المبدئية" },
    "stw.title.hidden":        { en:"Hidden words", ar:"الكلمات المخفيّة" },
    "tools.nav.warm":          { en:"Warm", ar:"التسخين" },
    // steward "What needs doing" (12-15): live counts that tap through to the work.
    // Appended last so review numbers don't shift. ar PROVISIONAL — pending review.
    "stw.todo.title":          { en:"What needs doing", ar:"ما يجب عمله" },
    "stw.todo.ar":             { en:"Words missing Arabic", ar:"كلمات بلا معنى عربي" },
    "stw.todo.spell":          { en:"Hakli spellings to confirm", ar:"كتابات حَكلية تنتظر التأكيد" },
    "stw.todo.voice":          { en:"Words with no voice yet", ar:"كلمات بلا صوت بعد" },
    "stw.todo.flags":          { en:"Reports to check", ar:"بلاغات تنتظر المراجعة" },
    "stw.todo.review":         { en:"New words to look at", ar:"كلمات جديدة للمراجعة" },
    "stw.todo.done":           { en:"Nothing left here. Well done!", ar:"لم يبقَ شيء هنا. أحسنتم!" },
    "stw.todo.lead.ar":        { en:"Open a word and add its Arabic meaning. It leaves this list once it has one.", ar:"افتح الكلمة وأضِف معناها بالعربية. تخرج من هذه القائمة حين يُضاف المعنى." },
    "stw.todo.lead.spell":     { en:"A spelling was suggested for these words. Make it the word, or dismiss it.", ar:"اقتُرحت كتابة لهذه الكلمات. اجعلها الكلمة أو تجاهلها." },
    "stw.todo.lead.voice":     { en:"Nobody has recorded these words yet. Open one to record it.", ar:"لم يسجّل أحد هذه الكلمات بعد. افتح كلمة لتسجّلها." },
    // a report on a built-in word that is already hidden (12-15). Appended last; ar PROVISIONAL.
    "stw.act.closekeep":       { en:"Close report (stays hidden)", ar:"أغلِق البلاغ (تبقى مخفيّة)" },
    // steward play order (12-16): which voice plays first in each slot of a card.
    // Appended last so review numbers don't shift. ar PROVISIONAL — pending review.
    "stw.order.title":         { en:"Play order", ar:"ترتيب التشغيل" },
    "stw.order.lead":          { en:"The voice at the top plays first on the card. This only changes the order: every voice stays.", ar:"الصوت في الأعلى يُشغَّل أولًا في البطاقة. هذا يغيّر الترتيب فقط: تبقى كل الأصوات." },
    "stw.order.up":            { en:"Move up", ar:"حرّك للأعلى" },
    "stw.order.down":          { en:"Move down", ar:"حرّك للأسفل" },
    "stw.order.saved":         { en:"Order saved. The top voice plays first.", ar:"حُفِظ الترتيب. الصوت في الأعلى يُشغَّل أولًا." },
    "stw.ledger.reorder":      { en:"play order changed", ar:"تغيّر ترتيب التشغيل" },
    // a refused play-order save (12-16), said beside the arrows. Appended last; ar PROVISIONAL.
    "stw.order.refused":       { en:"Not saved: the server refused it, so the order is back as it was. If this was just published, the database rules may still need deploying.", ar:"لم يُحفَظ: رفضه الخادم، فعاد الترتيب كما كان. إن كان هذا جديدًا فقد تحتاج قواعد قاعدة البيانات إلى النشر." },
    // warm.html (12-30): its words used to be written in the page itself, half of them
    // English only. Appended last so review numbers don't shift. ar PROVISIONAL.
    "warm.title":              { en:"Warm the matcher", ar:"تسخين البحث الصوتي" },
    "warm.lead":               { en:"Keep speak-to-find instant for a while. It goes back to sleep on its own, so you can close this page.", ar:"أبقِ البحث الصوتي جاهزًا لفترة. ينام بعدها من تلقاء نفسه، فيمكنك إغلاق هذه الصفحة." },
    "warm.on":                 { en:"Warm", ar:"جاهز" },
    "warm.off":                { en:"Asleep", ar:"نائم" },
    "warm.left":               { en:"sleeps in {t}", ar:"ينام بعد {t}" },
    "warm.cooling":            { en:"going to sleep…", ar:"ينام الآن…" },
    "warm.30m":                { en:"30 min", ar:"٣٠ دقيقة" },
    "warm.1h":                 { en:"1 hour", ar:"ساعة" },
    "warm.2h":                 { en:"2 hours", ar:"ساعتان" },
    "warm.sleep":              { en:"Sleep now", ar:"أوقفه الآن" },
    // the voice prompts page (12-30): it spoke English first, and much of it only
    // English. Appended last; ar PROVISIONAL.
    "ptool.offline":           { en:"no signal — saving on this phone", ar:"لا توجد شبكة — يُحفَظ على هذا الهاتف" },
    "ptool.start":             { en:"Start here: {n} of {m} recorded", ar:"ابدأ هنا: سُجّل {n} من {m}" },
    "ptool.count":             { en:"{n} of {m} recorded", ar:"سُجّل {n} من {m}" },
    "ptool.suggested":         { en:"You've suggested {n} of {m} lines", ar:"اقترحتَ تعديل {n} من {m}" },
    "ptool.week":              { en:"This week: {n} lines recorded by {p} people — thank you", ar:"هذا الأسبوع: سُجّل {n} (المشاركون: {p}) — شكرًا" },
    "ptool.closed":            { en:"Recording is closed right now. What you recorded is safe.", ar:"التسجيل مُغلَق الآن. ما سجّلته محفوظ." },
    "ptool.quiet":             { en:"Take your time — a quiet room helps.", ar:"خُذ وقتك — المكان الهادئ أفضل." },
    "ptool.record":            { en:"Record", ar:"سجّل" },
    "ptool.recording":         { en:"Recording", ar:"يسجّل" },
    "ptool.tapstop":           { en:"Tap to stop", ar:"انقر للإيقاف" },
    "ptool.pending":           { en:"kept here — it goes when there's signal", ar:"محفوظ هنا — يُرسَل حين تعود الشبكة" },
    "ptool.drop":              { en:"Drop this take before it's sent? Nothing already sent is removed.", ar:"هل تحذف هذا التسجيل قبل إرساله؟ لا يُحذَف شيء ممّا أُرسِل." },
    "ptool.noplay":            { en:"Couldn't play that recording.", ar:"تعذّر تشغيل هذا التسجيل." },
    "ptool.prev":              { en:"Back", ar:"السابق" },
    "ptool.next":              { en:"Next", ar:"التالي" },
    "ptool.nextopen":          { en:"Go to the next one not recorded", ar:"إلى التالي غير المسجَّل" },
    "ptool.alldone":           { en:"Everything is recorded. Thank you!", ar:"سُجّل كلّ شيء. شكرًا!" },
    "ptool.kept":              { en:"Recordings are kept on this phone first, then sent on their own. You can close this and come back.", ar:"تُحفَظ التسجيلات على هذا الهاتف أولًا ثم تُرسَل من تلقاء نفسها. يمكنك إغلاق الصفحة والعودة لاحقًا." },
    "ptool.later":             { en:"Not used in the app yet. Record the first two sections first.", ar:"لا يستعملها التطبيق بعد. سجّل القسمين الأوّلين أولًا." },
    "ptool.sug.note":          { en:"Note (if you like)", ar:"ملاحظة (إن شئت)" },
    "ptool.sug.empty":         { en:"Write your wording first.", ar:"اكتب صياغتك أولًا." },
    "ptool.sug.same":          { en:"That's the same as it is now.", ar:"هذا هو النصّ الحالي نفسه." },
    "ptool.sug.sent":          { en:"Suggestion sent", ar:"أُرسِل الاقتراح" },
    /* Send one voice (12-30, afd-card.js sendVoiceBtn). Arabic PROVISIONAL, for review. */
    "send.voice":              { en:"Send this voice", ar:"أرسِل هذا الصوت" },
    "send.voice.ask":          { en:"Have you asked the speaker?", ar:"هل استأذنت صاحب الصوت؟" },
    "send.voice.sub":          { en:"Send it only to someone they'd be glad to be heard by. If they take their voice back, the link stops playing it.", ar:"أرسِله فقط لمن يرضى صاحب الصوت أن يسمعه. وإن سحب صوته، فلن يعود الرابط يشغّله." },
    "send.voice.yes":          { en:"Yes, send it", ar:"نعم، أرسِله" },
    "send.voice.no":           { en:"Not now", ar:"ليس الآن" },
    "send.voice.msg":          { en:"A voice for you from the Hakli dictionary — “{w}”:", ar:"صوتٌ لك من قاموس الحَكلي — «{w}»:" },
    "send.voice.msg0":         { en:"A voice for you from the Hakli dictionary:", ar:"صوتٌ لك من قاموس الحَكلي:" },
    "send.voice.got":          { en:"This voice was sent to you", ar:"أُرسِل إليك هذا الصوت", icon:"\u{1F48C}" },
    "send.voice.gone":         { en:"This voice isn't available any more.", ar:"لم يعد هذا الصوت متاحًا." },
    // reports that don't hide anything (2027-01-02); Arabic is a draft
    "stw.flag.up":             { en:"still public", ar:"ما زال ظاهرًا للجميع" },
    // how-to clip 7, record an elder (2027-01-02): the captions, and the tile's name.
    // Permission wording: for the strongest reviewer. Arabic is a draft.
    "wt.elder.ask":            { en:"Ask them first. The voice is theirs.", ar:"استأذِن أولًا. فالصوت صوته." },
    "wt.elder.no":             { en:"If they say no, don't record.", ar:"إن قال لا، فلا تسجّل." },
    "wt.elder.ok":             { en:"If they say yes, take out the phone.", ar:"إن قال نعم، فأخرِج الهاتف." },
    "wt.elder.who":            { en:"Say that it is someone else's voice.", ar:"ضع علامة: الصوت لشخصٍ آخر." },
    "wt.elder.hold":           { en:"You hold the button. They speak.", ar:"أنت تضغط الزرّ، وهو يتكلّم." },
    "wt.elder.keep":           { en:"Good? Tap “Keep it”.", ar:"جيّد؟ انقر «احفظه»." },
    "wt.elder.yes":            { en:"Now the app needs their yes.", ar:"الآن يحتاج التطبيق إلى موافقته." },
    "wt.elder.say":            { en:"They say it aloud, in their own words.", ar:"يقولها بصوته، وبكلماته هو." },
    "wt.elder.saved":          { en:"Their yes is saved. Keep the word.", ar:"حُفِظت موافقته. احتفظ بالكلمة." },
    "wt.elder.hear":           { en:"Listen to it together.", ar:"استمِعا إليه معًا." },
    "wt.howto.elder":          { en:"Record an elder", ar:"سجّل صوت كبير السنّ" },
    // what a recorded sentence means (2027-01-02, afd-card.js meaningBlock). Arabic is a draft.
    "mean.add":                { en:"Write what it means", ar:"اكتب معنى الجملة" },
    "mean.edit":               { en:"Change the meaning", ar:"عدّل المعنى" },
    "mean.words":              { en:"Word by word (if you like)", ar:"كلمة بكلمة (إن شئت)" },
    "mean.words.hint":         { en:"Arabic or English, in the order you hear the Hakli. If one Hakli word needs several words, put commas between the Hakli words (my father, came) or join them (my-father came).", ar:"بالعربية أو الإنجليزية، بترتيب الكلمات كما تسمعها بالحَكلية. إذا احتاجت الكلمة الحَكلية إلى أكثر من كلمة، فضع فاصلة بين الكلمات الحَكلية (مطر غزير، نزل) أو صِل كلماتها بشَرطة (مطر-غزير نزل)." },
    "mean.offline":            { en:"No signal. Keep this open and save when it's back.", ar:"لا توجد شبكة. أبقِ الصفحة مفتوحة واحفظ حين تعود." },
    "stw.todo.mean":           { en:"Sentences with no meaning", ar:"جُمل بلا معنى مكتوب" },
    // the Translate sentences list (afd-translate.js). Arabic is a draft.
    "trans.title":             { en:"Translate sentences", ar:"ترجمة الجُمل" },
    "trans.lead":              { en:"Listen, write what the sentence means in Arabic, then save. The next one plays by itself. Stop whenever you like and carry on later.", ar:"استمِع، واكتب معنى الجملة بالعربية، ثم احفظ. تُشغَّل الجملة التالية من تلقاء نفسها. توقّف متى شئت وأكمِل لاحقًا." },
    "trans.count":             { en:"{n} of {m} translated", ar:"تُرجِم {n} من {m}" },
    "trans.f.todo":            { en:"Not translated", ar:"لم تُترجَم" },
    "trans.f.words":           { en:"No word by word", ar:"بلا «كلمة بكلمة»" },
    "trans.f.all":             { en:"All", ar:"الكل" },
    "trans.listen":            { en:"Listen", ar:"استمع" },
    "trans.slow":              { en:"Slowly", ar:"ببطء" },
    "trans.next":              { en:"Save and next", ar:"احفظ ثم التالية" },
    "trans.en":                { en:"English (if you like)", ar:"بالإنجليزية (إن شئت)" },
    "trans.end":               { en:"That was the last one in this list. Thank you!", ar:"كانت هذه آخر جملة في هذه القائمة. شكرًا!" },
    "trans.helper":            { en:"A helper doesn't need to be a steward. Send them this page:", ar:"لا يحتاج المساعد إلى أن يكون مشرفًا. أرسِل إليه هذه الصفحة:" },
    "trans.signin":            { en:"Sign in to translate. What you write is saved under your account.", ar:"سجّل الدخول لتترجم. يُحفَظ ما تكتبه باسم حسابك." },
    "stw.tab.translate":       { en:"Translate", ar:"ترجمة" },
    "trans.need":              { en:"Word by word is saved. Now write what the whole sentence means, so it counts as translated.", ar:"حُفِظت الكلمات. اكتب الآن معنى الجملة كاملة لتُحسَب مترجمة." },
  };
  /* Lines no page shows any more. They stay in the list, because the prompts
     tool numbers its lines by position and helpers work from those numbers, but
     the tool leaves them out: nobody should be asked to review words that are
     never seen. (12-30; test/strings.unit.test.mjs checks none is in use.) */
  const RETIRED = ["card.share.link", "group.word", "group.sentence", "hdr.display", "setup.email", "setup.password",
    "speaker.title", "speaker.about.self", "speaker.title.agent", "speaker.about.agent",
    "speaker.withdrawing", "speaker.withdraw.confirm", "speaker.withdraw.err",
    "auth.continue", "auth.signinfirst", "add.acct.signout", "wt.review.2", "wt.kept",
    "stw.lead", "stw.join.undo", "grant.needed", "slot.notes"];
  function t(key, mode){
    const s = STRINGS[key];
    if(!s) return key;                       // missing key shows itself → easy to spot
    if(mode === "sound"  && s.icon) return s.icon;
    if(mode === "script" || mode === "sound") return s.ar || s.en;
    return s.en;                             // auto
  }

  /* tf(key, mode, vars) — t() with {name} placeholders filled in. */
  function tf(key, mode, vars){
    return String(t(key, mode)).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars) ? String(vars[k]) : m);
  }

  /* authErrorKey(e) — the STRINGS key for a Firebase sign-in error, shared by
     every page that signs people in. null = say nothing (they closed the popup). */
  function authErrorKey(e){
    const c = (e && e.code) || "";
    if(c.includes("popup-closed") || c.includes("cancelled-popup")) return null;
    if(c.includes("unauthorized-domain"))   return "auth.err.domain";
    if(c.includes("operation-not-allowed")) return "auth.err.method";
    if(c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found")) return "auth.err.badpass";
    if(c.includes("email-already-in-use"))  return "auth.err.exists";
    if(c.includes("weak-password"))         return "auth.err.weak";
    if(c.includes("popup-blocked"))         return "auth.err.popup";
    return "auth.err.other";
  }

  /* tHTML(key, mode) — the HTML sibling of t(), for chrome that renders bilingually.
     Its whole reason to exist: in `auto` the label is Arabic-primary with a small
     English subtitle beneath it — the large Arabic is for the speaker in Oman, the
     small English line is for Marty and bilingual helpers. It emits the SAME markup
     the static onboarding/auth chrome already uses
        <span class="bi-ar" dir="rtl">…</span><small class="sub">…</small>
     so dynamically-painted chrome (record button, review card, next/skip, …) looks
     identical to the hand-written screens. `script` = Arabic only; `sound` = the
     icon if one is defined, else Arabic (same fallback as t(), Marty's call).
     Output lands in innerHTML, so every interpolated value is escaped. */
  function escHtml(x){
    return String(x).replace(/[&<>"]/g, c =>
      ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
  }
  // English inside an Arabic (right-to-left) page: <bdi dir="ltr"> keeps its full
  // stops and question marks at its own end, and leaves the line's alignment alone.
  function enHTML(t){ return `<bdi dir="ltr">${escHtml(t)}</bdi>`; }
  function tHTML(key, mode){
    const s = STRINGS[key];
    if(!s) return escHtml(key);                       // missing key shows itself
    if(mode === "sound" && s.icon) return s.icon;
    if(mode === "sound")
      return s.ar ? `<span class="bi-ar" dir="rtl">${escHtml(s.ar)}</span>` : escHtml(s.en);
    if(mode === "script")
      return `<span class="bi-ar" dir="rtl">${escHtml(s.ar || s.en)}</span>`;
    // auto → Arabic primary + English subtitle
    if(!s.ar) return escHtml(s.en);                   // no Arabic yet → English alone
    let html = `<span class="bi-ar" dir="rtl">${escHtml(s.ar)}</span>`;
    if(s.en && s.en !== s.ar) html += `<small class="sub">${enHTML(s.en)}</small>`;
    return html;
  }

  /* ---- word pictures: drawn, or one-colour emoji (12-13) ---------------------
     A word's picture is an emoji (afd-words.js pic:, a contributor's or a
     steward's pick). Left to the phone, emoji come out as glossy colour cartoons,
     and Hakli men found them childish — not Hakli at a "high level". So:
       1. a word whose emoji has a DRAWING below shows that: one line style made
          for Dhofar (jebel, khareef, frankincense, the dallah), people by dress
          and never by face;
       2. any other emoji is drawn in one colour, from fonts/afd-pictures.woff2
          (Noto Emoji cut down by scripts/build-pic-font.py), in the colour of
          the box it sits in.
     Keyed by the emoji itself, so every card with that emoji — seeded, added,
     edited — gets the drawing, and nothing stored changes. A drawing for a new
     emoji is one more line here. Both inherit currentColor. */
  const MAN = '<path d="M15 17c0-8 18-8 18 0-3-2-15-2-18 0z"/><path d="M17 17c0 8 14 8 14 0"/><path d="M9 43c0-10 6-15 15-15s15 5 15 15"/>';
  const WOMAN = '<path d="M24 8c-6 0-9 5-9 10 0 5-2 9-5 13-2 4-2 9-2 12h32c0-3 0-8-2-12-3-4-5-8-5-13 0-5-3-10-9-10z"/><path d="M18 22c2 4 10 4 12 0" opacity=".55"/>';
  const BOY = '<g transform="translate(6 11) scale(.75)"><path d="M17 17c0-6 14-6 14 0z"/><path d="M17 17c0 8 14 8 14 0"/><path d="M9 43c0-10 6-15 15-15s15 5 15 15"/></g>';
  const CANE = '<path d="M43 27v16M43 27c0-2.5-3-2.5-3 0"/>';
  const GIRL = '<g transform="translate(6 11) scale(.75)">' + WOMAN + '</g>';
  const swatch = (c)=> '<rect x="8" y="8" width="32" height="32" rx="7" fill="' + c + '"/>';
  const PIC_DRAWINGS = {
    "☀": '<circle cx="24" cy="24" r="7"/><circle cx="24" cy="24" r="11" stroke-dasharray="2 3.2"/><path d="M24 5v4M24 39v4M5 24h4M39 24h4M10.6 10.6l2.8 2.8M34.6 34.6l2.8 2.8M37.4 10.6l-2.8 2.8M13.4 34.6l-2.8 2.8"/>',
    "🌕": '<path d="M29 8a16 16 0 1 0 12 25A13 13 0 0 1 29 8z"/><path d="M36 13l.8 1.8 1.8.8-1.8.8-.8 1.8-.8-1.8-1.8-.8 1.8-.8z" opacity=".7"/>',
    "⛰": '<path d="M4 37l11-17 6 8 8-13 15 22"/><path d="M9 31h9M27 32h12M14 34h8" opacity=".55"/><path d="M8 13c3-3 7-3 10 0 2-2 5-2 7 0" opacity=".7"/><path d="M4 40h40"/>',
    "🐪": '<path d="M8 38V28c0-5 3-8 7-8 2-6 9-7 11-2 1.5 3 3.5 4 5.5 4l1.5-8c.5-3 3.5-4 6-3l2.5 1.6-2.6 1.4h-2l-1 10.5c-.4 2.6-2.6 4-4.6 4.2V38M13 29v9M27.5 29.5V38M8 28c-2 1-2.6 3-2.4 5"/><path d="M4 41h40" opacity=".5"/>',
    "🌰": '<path d="M24 42c0-7-1-11-5-15M24 33c2-4 6-6 10-8M19 27c-3-1-6-4-7-7M19 27c0-4 1-7 1-11M34 25c1-4 3-6 5-8"/><circle cx="11" cy="18" r="2.6"/><circle cx="20" cy="13" r="2.6"/><circle cx="39" cy="15" r="2.6"/><circle cx="35" cy="22" r="2.2"/><path d="M15 42h18" opacity=".55"/><path d="M27 35.5c0 1.8-1.2 3-2 3s-2-1.2-2-3c0-1.2 2-4 2-4s2 2.8 2 4z" fill="currentColor" stroke="none"/>',
    "🫖": '<path d="M16 40h16l-2-8c3-4 3-10-1-13H19c-4 3-4 9-1 13z"/><path d="M20 19l1-5h6l1 5M21 14c0-3 6-3 6 0M24 11V8M22.5 8h3"/><path d="M17 25c-5-1-8-5-9-10l3 1M31 22c6 0 6 10 0 11"/><path d="M13 43h22" opacity=".55"/>',
    "☕": '<path d="M15 22h18c0 10-4 14-9 14s-9-4-9-14z"/><path d="M16.5 26h15" opacity=".6"/><path d="M19 39h10"/><path d="M21 18c-1-3 2-4 1-7M27 18c-1-3 2-4 1-7" opacity=".7"/>',
    "💧": '<path d="M24 7s-10 12-10 20a10 10 0 0 0 20 0c0-8-10-20-10-20z"/><path d="M20 29a4 4 0 0 0 4 4" opacity=".6"/><path d="M5 43c4-2 8-2 12 0s8 2 12 0 8-2 12 0" opacity=".55"/>',
    "🌦": '<path d="M13 25a6 6 0 0 1 3-11.5 8.5 8.5 0 0 1 16-1.5 6 6 0 0 1 3 13z"/><path d="M17 30l-2 5M25 30l-2 5M33 30l-2 5M21 37l-2 5M29 37l-2 5"/>',
    "🕳": '<path d="M4 40c4-15 12-25 22-25s16 11 18 25"/><path d="M16 40c0-9 4-13 8-13s8 4 8 13"/><path d="M4 40h40"/><path d="M34 22l3 2M12 28l3-1" opacity=".55"/>',
    "🏞": '<path d="M4 10l6 9-2 10 4 11M44 10l-6 8 2 10-4 12"/><path d="M23 12c-4 6 6 10 1 17-3 4 2 8 0 13" opacity=".8"/><path d="M27 15c-2 3 2 5 0 8" opacity=".45"/>',
    "🌴": '<path d="M24 43c-1-8 0-16 1-23"/><path d="M23 38h3M23.3 33h3M23.6 28h3M24 24h2.6" opacity=".6"/><path d="M25 20c-5-6-12-6-16-2M25 20c-3-8-9-11-13-11M25 20c3-8 9-10 13-8M25 20c6-5 13-4 16 1M25 20c0-6 1-10 3-13"/><circle cx="21.5" cy="23.5" r="1.4"/><circle cx="19.5" cy="26" r="1.4"/><path d="M14 43h20" opacity=".55"/>',
    "🐐": '<path d="M10 22c4-2 16-2 22-1l3-5c.5-3 2.5-4.5 5-4l2 3-2 2-2 5c0 4-2 6-5 6H14c-3 0-5-2-4-6z"/><path d="M14 28v10M18 28v10M29 28v10M33 28v10"/><path d="M38 12c0-4-4-6-7-5M41 17l1 4M10 22l-3-3"/><path d="M5 41h38" opacity=".5"/>',
    "⛵": '<path d="M6 32h36l-4 6H11z"/><path d="M22 32V10M12 16l28-8"/><path d="M14 15.5l24-6.9c-2 9.4-5 16.4-14 21.4z" opacity=".85"/><path d="M4 43c4-2 8-2 12 0s8 2 12 0 8-2 12 0" opacity=".55"/>',
    "🏠": '<path d="M10 42V20h28v22"/><path d="M10 20v-4h4v4M17 20v-4h4v4M24 20v-4h4v4M31 20v-4h4v4M35 20v-4h3v4"/><path d="M21 42v-9c0-3 6-3 6 0v9M14 26h4v4h-4zM30 26h4v4h-4z"/><path d="M5 42h38" opacity=".55"/>',
    "👨": MAN, "👳": MAN, "👳‍♂": MAN,
    "👩": WOMAN, "🧕": WOMAN,
    "👦": BOY, "🧒": BOY,
    "👧": GIRL,
    "👴": MAN + CANE, "👵": WOMAN + CANE,
    // 2 Jan 2027: the rest of the words on live cards
    "🏜": '<path d="M3 30c7-1 12-9 20-12 5 3 7 9 22 10"/><path d="M23 18c-6 5 3 7-3 12-4 3-10 5-17 6"/><path d="M3 40c12 0 18-7 27-7 6 0 9 3 15 4"/><path d="M29 26c3 1 6 2 9 2M8 31c3-1 5-2 7-4M22 38c4-2 8-2 12 0M28 41c4-1 8-1 12 0" opacity=".55"/><circle cx="37" cy="12" r="3.5" opacity=".7"/>',
    "☁": '<path d="M13 37a7 7 0 0 1 0-14 10.5 10.5 0 0 1 20-2A8 8 0 0 1 35 37z"/><path d="M19 28a5 5 0 0 1 5-4" opacity=".55"/><path d="M24 12a6 6 0 0 1 11-1 5.5 5.5 0 0 1 6 9" opacity=".7"/>',
    "🪨": '<path d="M4 40l3-11 8-5 9 4 4 12z"/><path d="M24 28l6-5 9 3 5 14H28"/><path d="M15 24l4-10 9-3 6 5 1 8"/><path d="M15 24l2 8 7-4M17 32l-3 8M30 23l3 9-2 8M19 14l6 5 9-3M25 19l-1 9" opacity=".5"/>',
    "💨": '<path d="M15 43h18l-2.5-5h-13zM17.5 38L13 29h22l-4.5 9"/><path d="M18 33.5h12" opacity=".55"/><path d="M24 25c-9-6 7-9 0-16-1.5-1.5-1.5-3 0-5"/><path d="M16 25c-8-5 2-8-3-13-2-2-1-4 1-5M32 25c8-5-2-8 3-13 2-2 1-4-1-5" opacity=".7"/>',
    "🐂": '<path d="M11 39C8 22 17 9 39 7 27 13 23 24 25 39c-4 3-10 3-14 0z"/><path d="M10.6 32c4 3 10 3 14 0M11.5 25.5c4 3.5 9 4 14 1.5M14.5 19c3 3.5 7 5 12 3M19.5 13.5c2 3 5 4.5 9 4" opacity=".6"/>',
    "🦴": '<g transform="rotate(-45 24 24)"><path d="M12 21h24a5 5 0 1 1 6 3 5 5 0 1 1-6 3H12a5 5 0 1 1-6-3 5 5 0 1 1 6-3z"/><path d="M16 24h11" opacity=".5"/></g>',
    "🌳": '<path d="M21 42c1-5 1-9 0-13M27 42c-1-4-1-8 1-13M21 30c-2-2-4-3-6-4M28 29c2-1 4-2 6-4M24 33v-7"/><path d="M5 22c0-4 3-5 6-5 1-5 7-8 13-8s12 3 13 8c3 0 6 1 6 5-3 4-8 4-11 2-4 2-12 2-16 0-3 2-8 2-11-2z"/><path d="M15 17c2-2 4-3 6-3M28 18c2-1 4-1 5 0" opacity=".55"/><path d="M12 42h24" opacity=".55"/>',
    "🌽": '<path d="M17 24c-1-9 2-18 7-18s8 9 7 18"/><path d="M24 42c-10-3-14-12-12-22 6 4 11 11 12 22zM24 42c10-3 14-12 12-22-6 4-11 11-12 22z"/><path d="M18 14h12M17 19h14M17.5 24h13M21 8v19M27 8v19" opacity=".55"/><path d="M24 42v3"/>',
    "🫘": '<path d="M4 12c3 18 18 29 39 26-2-3-6-4-9-7C26 29 15 24 4 12z"/><path d="M4 12c6 2 10 4 15 8 6 4 10 7 15 11" /><circle cx="14" cy="23.5" r="1.8" fill="currentColor"/><circle cx="20" cy="28.5" r="1.8" fill="currentColor"/><circle cx="27" cy="32.5" r="1.8" fill="currentColor"/><path d="M27 12c2-5 9-6 12-3s2 9-2 10c-3 .7-3-2-5-2.5s-6-.5-5-4.5z"/><path d="M33 13.5c1-1.5 2.5-1.5 3.5-.5" opacity=".7"/>',
    "🌾": '<path d="M24 29C21 21 16 14 10 9M24 29C22 20 20 13 17 6M24 29V5M24 29c2-9 4-16 7-23M24 29c3-8 8-15 14-20"/><path d="M24 31c-2 5-5 9-8 12M24 31c-1 5-2 9-3 12M24 31c1 5 2 9 3 12M24 31c2 5 5 9 8 12"/><path d="M19 28c3 2 7 2 10 0M19 32c3 2 7 2 10 0M19 28v4M29 28v4"/><path d="M10 9l0 4M10 9l4 0M17 6l-1 4M17 6l3 3M24 5l-2 4M24 5l2 4M31 6l-3 3M31 6l1 4M38 9h-4M38 9v4" opacity=".6"/>',
    "🥛": '<path d="M14 8h20l-3 33H17z"/><path d="M14.9 17c3-2 6 2 9.1 0s6-2 9.1 0L31 41H17z" fill="currentColor" fill-opacity=".8" stroke="none"/><path d="M12 44h24" opacity=".55"/>',
    "🥚": '<path d="M24 11c5 0 8 8 8 13a8 8 0 0 1-16 0c0-5 3-13 8-13z"/><path d="M16.5 27A7 7 0 0 1 8 22c0-4 3-9 7-9 1.5 0 2.5.6 3.5 1.6M31.5 27A7 7 0 0 0 40 22c0-4-3-9-7-9-1.5 0-2.5.6-3.5 1.6"/><path d="M5 30c3 8 10 11 19 11s16-3 19-11"/><path d="M5 30c6 4 12 5 19 5s13-1 19-5M12 37l6-3M22 40l7-5M32 39l6-5" opacity=".6"/>',
    "🛏": '<path d="M8 13c9 3 23 3 32 0 2 0 3 1 2 3-2 5-2 11 0 16 1 2 0 3-2 3-9-3-23-3-32 0-2 0-3-1-2-3 2-5 2-11 0-16-1-2 0-3 2-3z"/><path d="M15 15v18M33 15v18" opacity=".6"/><path d="M24 18l5 6-5 6-5-6z" opacity=".6"/><path d="M6 13l-3-3M42 13l3-3M6 35l-3 3M42 35l3 3"/>',
    "🪞": '<ellipse cx="24" cy="18" rx="12" ry="13"/><ellipse cx="24" cy="18" rx="8.5" ry="9.5" opacity=".6"/><path d="M22 31l-1 10c0 3 6 3 6 0l-1-10"/><path d="M20 19l5-6M22 23l6-7" opacity=".7"/>',
    "🥋": '<path d="M29 18H6c-2 0-3 1-3 3v6c0 2 1 3 3 3h23"/><rect x="26" y="14" width="13" height="20" rx="3"/><path d="M39 18h3l3 6-3 6h-3M26 24h9"/><path d="M8 24h.1M13.5 24h.1M19 24h.1" stroke-width="2.6"/><path d="M6 21h20M6 27h20" opacity=".4"/>',
    "📖": '<path d="M24 14c-5-4-12-5-19-4v26c7-1 14 0 19 4 5-4 12-5 19-4V10c-7-1-14 0-19 4zM24 14v26"/><path d="M10 17c3 0 6 .5 9 2M10 23c3 0 6 .5 9 2M10 29c3 0 6 .5 9 2M38 17c-3 0-6 .5-9 2M38 23c-3 0-6 .5-9 2M38 29c-3 0-6 .5-9 2" opacity=".55"/>',
    "📷": '<rect x="6" y="8" width="36" height="32" rx="2"/><path d="M10 12h28v21H10z" opacity=".7"/><path d="M10 30l8-10 5 6 5-8 10 13"/><circle cx="32.5" cy="17" r="2"/>',
    "💊": '<g transform="rotate(-40 20 20)"><rect x="6" y="13.5" width="28" height="13" rx="6.5"/><path d="M20 13.5h7.5a6.5 6.5 0 0 1 0 13H20z" fill="currentColor" fill-opacity=".35"/></g><circle cx="33" cy="34" r="7"/><path d="M28.5 37l9-6" opacity=".7"/>',
    "🏫": '<path d="M5 41V24h38v17M15 24v-8h18v8M15 41V24M33 24v17"/><path d="M24 16V5M24 5h8l-2 2.5 2 2.5h-8"/><path d="M21 41v-8h6v8M9 29h2v4H9zM37 29h2v4h-2zM19 20h2M27 20h2M19 28h2M27 28h2"/><path d="M3 41h42" opacity=".55"/>',
    "🌊": '<path d="M4 30c7 0 9-17 21-17 7 0 11 5 10 9-1 3-6 3-6 0-5 2-4 8 2 8h13"/><path d="M12 25c3-4 6-7 11-8" opacity=".55"/><path d="M4 36c4-2 8-2 12 0s8 2 12 0 8-2 16 0M4 42c4-2 8-2 12 0s8 2 12 0 8-2 16 0" opacity=".6"/>',
    "🌗": '<circle cx="24" cy="24" r="16"/><path d="M24 8a16 16 0 0 0 0 32z" fill="currentColor" fill-opacity=".85"/><path d="M31 18h.1M34 26h.1M29 31h.1" opacity=".6"/>',
    // things Dhofar keeps meeting, offered in the picker
    "🌫": '<path d="M5 25l10-14 6 7 7-11 15 18"/><path d="M4 30h22M31 30h13M9 36h9M23 36h19M5 42h27M37 42h6" opacity=".75"/>',
    "🔥": '<path d="M24 5c2 7 11 11 11 20 0 6-5 9-11 9s-11-3-11-9c0-5 3-7 4-11 2 1 3 3 3 5 3-3 5-8 4-14z"/><path d="M24 34c-4 0-5-3-5-5 0-3 3-4 5-8 2 4 5 5 5 8 0 2-1 5-5 5z" opacity=".7"/><path d="M8 42l32-5M8 37l32 5"/>',
    "⭐": '<path d="M24 5l5.2 12.8L43 19l-10.5 9 3.3 13.5L24 34l-11.8 7.5L15.5 28 5 19l13.8-1.2z"/>',
    "⛺": '<path d="M3 34L14 17l10-6 10 6 11 17"/><path d="M14 17c4 2 6 1 10-6 4 7 6 8 10 6M14 17v23M34 17v23M24 11v29"/><path d="M8 40h32" opacity=".55"/><path d="M17 26h4M17 31h4M27 26h4M27 31h4" opacity=".55"/><path d="M3 34v3M45 34v3"/>',
    "🕌": '<path d="M6 42V27h26v15"/><path d="M10 27c0-8 5-10 9-14 4 4 9 6 9 14M19 13V9"/><path d="M35 42V16h7v26M34 16h9M36 16c0-4 2-5 2.5-8 .5 3 2.5 4 2.5 8M38.5 8V5"/><path d="M15 42v-7c0-2 2-3 4-5 2 2 4 3 4 5v7"/><path d="M35 23h7M9 32h2M27 32h2" opacity=".6"/><path d="M3 42h42" opacity=".55"/>',
    "🏺": '<path d="M18 7h12M19.5 7c0 4 1 5-1 7C12 17 9 22 9 28c0 7 5 13 9 14h12c4-1 9-7 9-14 0-6-3-11-9.5-14-2-2-1-3-1-7"/><path d="M10 23h28M9.5 31h29" opacity=".6"/><path d="M12 27l3-3 3 3 3-3 3 3 3-3 3 3 3-3 3 3" opacity=".6"/>',
    "🪔": '<path d="M5 27h27c4 0 7-2 10-5 1 9-5 15-13 15H18C11 37 6 33 5 27z"/><path d="M5 27c5-3 20-3 27 0" opacity=".7"/><path d="M17 37l-2 5h17l-2-5"/><path d="M41 19c-4-3-1-6 0-10 3 4 4 7 0 10z"/>',
    "🗡": '<path d="M17 5h14l-3 5 1 7H19l1-7z"/><path d="M14 17h20l-1 6H15z"/><path d="M16 23c0 9 1 19 14 20 6 .5 11-2 12-7-6 3-10-2-10-13"/><path d="M17 29h15.5M20 36l14-3" opacity=".6"/><path d="M24 7v7" opacity=".6"/>',
    "🪵": '<circle cx="13" cy="34" r="6"/><circle cx="26" cy="34" r="6"/><circle cx="19.5" cy="23" r="6"/><path d="M19.5 17l14-7c5-1 8 5 5 9l-7 9.5M13 28l1-.5M30 29l10-8c4 0 6 5 3 9L30 38.5"/><path d="M13 34h.1M26 34h.1M19.5 23h.1" stroke-width="3"/><path d="M27 18l7-4" opacity=".55"/>',
    "🍯": '<path d="M14 13h20v4c4 2 5 5 5 9v10c0 4-2 6-6 6H15c-4 0-6-2-6-6V26c0-4 1-7 5-9z"/><path d="M12 7h24v6H12z"/><path d="M24 23l5 3v6l-5 3-5-3v-6z"/><path d="M19 26l-5-2M29 26l5-2M24 35v4M19 32l-5 2M29 32l5 2" opacity=".55"/>',
    "🫓": '<path d="M5 23c0-7 9-11 20-11s18 5 18 12-9 11-20 11S5 30 5 23z"/><path d="M13 21l3-1M21 17l4 .5M31 19l3 1M19 26l4 1M29 26l3-1M25 22h2M14 27l2 1" opacity=".65"/><path d="M8 32c4 5 10 7 17 7 8 0 14-3 17-8" opacity=".55"/>',
    "🍚": '<path d="M5 25h38c0 9-6 15-13 16H18C11 40 5 34 5 25z"/><path d="M9 25c1-7 7-12 15-12s14 5 15 12"/><path d="M17 20l2-1M23 17l2 1M29 21l2-1M23 22h2" opacity=".7"/><path d="M8 31h32" opacity=".5"/>',
    "🌿": '<path d="M24 43c0-12 1-22 8-35"/><path d="M25 32c-8 1-13-3-14-10 7 0 13 3 14 10zM26 25c7 1 12-2 14-8-7-1-13 2-14 8zM28 17c-6 0-9-4-9-10 6 1 9 4 9 10zM24 39c6 1 11-1 13-7-6-1-11 2-13 7z"/>',
    // body parts
    "✋": '<path d="M14 27V13.5a2.5 2.5 0 0 1 5 0V23M19 23V9a2.5 2.5 0 0 1 5 0v13M24 22V7.5a2.5 2.5 0 0 1 5 0V23M29 23V11.5a2.5 2.5 0 0 1 5 0V30c0 8-4 13-10.5 13-5 0-8-2-10.5-7L8 27.5c-1.5-3 2-5 4-2.5l2 3"/><path d="M19 34c2-4 6-6 10-6" opacity=".5"/>',
    "👁": '<path d="M4 26c6-9 13-12 20-12s14 3 20 12c-6 7-13 10-20 10S10 33 4 26z"/><circle cx="24" cy="25" r="7"/><circle cx="24" cy="25" r="2.6" fill="currentColor"/><path d="M7 15C16 7 32 7 41 15" opacity=".7"/>',
    "👃": '<path d="M27 4c0 11-5 17-12 25-3 4-1 9 5 8 2 5 8 6 12 2"/><path d="M29 28c6-1 9 5 6 10" opacity=".8"/><path d="M20 37c1-3 4-4 6.5-3" opacity=".6"/>',
    "👂": '<path d="M14 21c0-9 5-14 11-14s11 5 11 12c0 8-7 10-8 16-1 5-4 7-7 7-4 0-6-3-6-6"/><path d="M19 21c0-5 3-9 6-9s6 3 6 7c0 5-6 6-7 11" opacity=".75"/><path d="M19 21c3-1 5 1 4 4" opacity=".75"/>',
    "🦷": '<path d="M14 8c4-2 6 1.5 10 1.5S30 6 34 8c6 3 5 11 3 16-2 6-2 17-6 17-3.5 0-3-11-7-11s-3.5 11-7 11c-4 0-4-11-6-17-2-5-3-13 3-16z"/><path d="M14 14c1-2 2-2.5 4-2.5" opacity=".6"/>',
    // colours: the one place a picture needs its own colour. The one-colour
    // font draws these squares as hatching, so red and blue were just stripes.
    "⬜": swatch("#F7F3EA"),
    "⬛": swatch("#14110F"),
    "🟥": swatch("#B3342C"),
    "🟩": swatch("#4E9A51"),
    "🟦": swatch("#2F6DB5"),
    "🟨": swatch("#E9BE3A"),
    "🟫": swatch("#7A4A2A"),
    "🟧": swatch("#DB7C2C"),
    "🟪": swatch("#7C4F9E"),
    "🩶": swatch("#9A9A96")
  };
  // same picture, other emoji for it
  PIC_DRAWINGS["🌙"] = PIC_DRAWINGS["🌕"]; PIC_DRAWINGS["🏔"] = PIC_DRAWINGS["⛰"];
  PIC_DRAWINGS["🐫"] = PIC_DRAWINGS["🐪"]; PIC_DRAWINGS["🌧"] = PIC_DRAWINGS["🌦"];
  const picKey = (p)=> String(p || "").replace(/️/g, "").trim();
  function picDrawing(pic){ return Object.prototype.hasOwnProperty.call(PIC_DRAWINGS, picKey(pic)) ? PIC_DRAWINGS[picKey(pic)] : ""; }
  const drawSVG = (d)=> '<svg class="afd-draw" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  // Built-in words no emoji fits, drawn by word id (afd-words.js). Used where the
  // identicon would show, so an emoji or photo a steward picks still wins. The
  // head is faint and the part itself solid. Cheek and jaw wait until a speaker
  // confirms what the Hakli words cover.
  const WORD_DRAWINGS = {
    head: '<path d="M30 44v-7c5-3 9-8 9-16C39 11 32 5 24 5S11 10 11 17c0 3-1 5-3 8-1 1.5 0 2.5 2 2.5v2.5c-.7.8-.4 1.8.4 2.5 0 4.5 1.6 6.5 5.6 6.500h3v5"/><path d="M27 20c3-1.5 5 1 3.5 3.5-1 1.5-1.5 2.5-3 2.5" opacity=".6"/>',
    hair: '<path d="M30 44v-7c5-3 9-8 9-16C39 11 32 5 24 5S11 10 11 17c0 3-1 5-3 8-1 1.5 0 2.5 2 2.5v2.5c-.7.8-.4 1.8.4 2.5 0 4.5 1.6 6.5 5.6 6.500h3v5" opacity=".5"/><path d="M12 12.5C13.5 8 18 5 24 5c8 0 15 6 15 16 0 5-1.5 9-4.5 12-2.5-2-3.5-5-3.5-9 0-2-1-4-4-4 .5-2 .5-3 0-5-5 1-11 .5-15-2.500z" fill="currentColor" fill-opacity=".85" stroke="none"/>',
    forehead: '<path d="M30 44v-7c5-3 9-8 9-16C39 11 32 5 24 5S11 10 11 17c0 3-1 5-3 8-1 1.5 0 2.5 2 2.5v2.5c-.7.8-.4 1.8.4 2.5 0 4.5 1.6 6.5 5.6 6.500h3v5" opacity=".5"/><path d="M27 20c3-1.5 5 1 3.5 3.5-1 1.5-1.5 2.5-3 2.5" opacity=".5"/><path d="M20 6C14 7.5 11 12 11 17c0 1.5-.3 2.7-.8 4C16 20.5 20 17.5 20.7 13c.4-2.7 0-5-.7-7z" fill="currentColor" fill-opacity=".85" stroke="none"/>',
    eyelid: '<path d="M4 27C10 17 17 14 24 14s14 3 20 13c-5-5-12-7-20-7S9 22 4 27z" fill="currentColor" fill-opacity=".85"/><path d="M4 27c6 6 13 9 20 9s14-3 20-9" opacity=".55"/><path d="M18.5 20.500a7 7 0 1 0 11 0" opacity=".55"/>',
    eyelash: '<path d="M5 20c6 7 12 10 19 10s13-3 19-10"/><path d="M8 24l-4 5M14 28l-3 6M21 30l-1.5 7M28 30l1.5 7M34 28l3 6M40 24l4 5" stroke-width="2.6"/><path d="M8 13c9-5 23-5 32 0" opacity=".45"/>',
    beard: '<path d="M29.5 31c6-3 9.5-6 9.5-10C39 11 32 5 24 5S11 10 11 17c0 3-1 5-3 8-1 1.5 0 2.5 2 2.500v2.5" opacity=".5"/><path d="M27 20c3-1.5 5 1 3.5 3.5-1 1.5-1.5 2.5-3 2.5" opacity=".5"/><path d="M26 17c.5 6-2 10-6.5 10.5-3.5.4-6-.3-9 1.5 2 1.5 5 1 7 2-2 1.5-4.5 1.5-7.2 1.5-.3 4 .2 8 1.7 12.500l2.5-2 2 3 2.5-3 2.5 1.5 1.5-3.5 3 0 .5-4c3-4 4-9 3-14-.3-2.5-1.5-4.5-3.5-6z" fill="currentColor" fill-opacity=".85" stroke-width="1"/>',
    chin: '<path d="M30 44v-7c5-3 9-8 9-16C39 11 32 5 24 5S11 10 11 17c0 3-1 5-3 8-1 1.5 0 2.5 2 2.5v2.5c-.7.8-.4 1.8.4 2.5 0 4.5 1.6 6.5 5.6 6.500h3v5" opacity=".5"/><path d="M27 20c3-1.5 5 1 3.5 3.5-1 1.5-1.5 2.5-3 2.5" opacity=".5"/><path d="M10.4 32.500c0 4.5 1.6 6.5 5.6 6.5 2.5 0 3.5-2 2.5-4s-4.6-3.2-8.1-2.500z" fill="currentColor" fill-opacity=".85" stroke="none"/>',
    dimple: '<path d="M6 7c0 20 5 35 18 35S42 27 42 7" opacity=".5"/><path d="M15 23c4 7 14 7 18 0" /><path d="M21 34c2 1 4 1 6 0" opacity=".5"/><path d="M11.5 18.500c-1.8 2-1.8 5 0 7M36.5 18.500c1.8 2 1.8 5 0 7" stroke-width="3.6"/><path d="M21.5 15c1 1.5 4 1.5 5 0" opacity=".5"/>'
  };
  function wordPicture(entryId){
    const id = String(entryId || "").replace(/^ent_/, "");
    return Object.prototype.hasOwnProperty.call(WORD_DRAWINGS, id) ? drawSVG(WORD_DRAWINGS[id]) : "";
  }
  // The HTML for a word's picture: its drawing, else the emoji in one colour.
  function picHTML(pic){
    if(!pic) return "";
    const d = picDrawing(pic);
    return d ? drawSVG(d)
             : '<span class="afd-pic">' + escHtml(picKey(pic)) + '</span>';   // without U+FE0F, which forces the colour font
  }
  // The font and the two classes, once, on every page that loads this file. The
  // font sits beside this script and shares its ?v= stamp (cache-first offline).
  (function picStyle(){
    try{
      const me = document.currentScript && document.currentScript.src;
      const base = me ? new URL(".", me) : new URL(".", document.baseURI);
      const v = me ? (new URL(me).searchParams.get("v") || "") : "";
      const url = new URL("fonts/afd-pictures.woff2" + (v ? "?v=" + v : ""), base).href;
      const st = document.createElement("style"); st.id = "afd-pic-style";
      st.textContent =
        '@font-face{font-family:"AFD Pictures";src:url("' + url + '") format("woff2");font-display:block}' +
        '.afd-pic{font-family:"AFD Pictures",sans-serif;font-variant-emoji:text;line-height:1;font-weight:400}' +
        'svg.afd-draw{width:76% !important;height:76% !important;display:block;margin:auto}';
      (document.head || document.documentElement).appendChild(st);
    }catch(_){}
  })();

  /* ---- identicon — a stable, unique, abstract mark for an entry -------------
     Deterministic from the entryId: the same entry always gets the same "face"
     no matter who records it or how many times. This is the DEFAULT thumbnail so
     a brand-new recorded word has a visual identity with no human assigning a
     picture — essential for words with no emoji, and for any unwritten language.
     (Speaker identity uses the separate fauna avatars; this is WORD identity.)
     Left-right symmetric 5×5 blocks, one colour from a muted khareef palette. */
  const IDENTICON_PAL = ["#3E6B57","#2F5D63","#6B4A7A","#8B3A52","#9A5B33","#47568A","#6E7A3E","#A05A3C"];
  function identicon(seed){
    const s = String(seed || "");
    const own = wordPicture(s); if(own) return own;   // a built-in word with its own drawing
    let h = 2166136261 >>> 0;                       // FNV-1a
    for(let i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    const fg = IDENTICON_PAL[(h >>> 28) % IDENTICON_PAL.length];
    let cells = "";
    for(let r=0;r<5;r++){
      for(let c=0;c<3;c++){
        if(!((h >> (r*3 + c)) & 1)) continue;
        cells += `<rect x="${c}" y="${r}" width="1" height="1"/>`;
        if(c < 2) cells += `<rect x="${4-c}" y="${r}" width="1" height="1"/>`;   // mirror
      }
    }
    return `<svg viewBox="0 0 5 5" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" `+
           `shape-rendering="crispEdges" style="background:#EFEAE3"><g fill="${fg}">${cells}</g></svg>`;
  }

  /* ---- in-page steps in the browser history ---------------------------------
     Steps inside one page (recorder 1 → 2 → 3, add say → show → share, search
     results over the list) were not in the browser history, so the phone's Back
     button left the page — from search results it left the app. Installed as an
     app there is no other back button. A page declares its steps here:

       const steps = AFDCore.stepHistory(step => …show that step…);
         // step is null for the page's first screen
       steps.push("show")   after the page itself moved FORWARD to a step
       steps.back(n)        after an in-page back control already moved the
                            screen back over n steps (keeps history in line)

     Back / Forward then call the handler. A step pushed before a reload belongs
     to a page that no longer exists (no microphone, no draft), so it is ignored
     rather than half-restored; steps.adopt() lets a page that CAN restore one
     claim it.

     A link that only changes the #hash is NOT a step, but the browser reports it
     the same way (a popstate with no state). The handler is not called for
     those — b1010b took one for "Back to the first screen", which threw the
     recorder to step 1 whenever "Add a sentence / Add a meaning" was tapped. */
  function stepHistory(onShow){
    const token = Math.random().toString(36).slice(2);
    let path = [], skip = 0, lastHash = location.hash;
    const mine = (s)=> !!(s && s.afdStep && s.afdT === token);
    window.addEventListener("popstate", (e)=>{
      const s = e.state, hashMoved = location.hash !== lastHash;
      lastHash = location.hash;
      if(s && s.afdStep && !mine(s)){ if(skip) skip--; return; }   // from before a reload — not ours
      path = mine(s) ? s.afdPath.slice() : [];
      if(skip){ skip--; return; }                                   // our own back(): the screen already moved
      if(!s && hashMoved) return;                                   // only the #hash changed — the page's hashchange handles it
      try{ onShow(mine(s) ? s.afdStep : null); }catch(err){ console.warn("[AFD] step", err); }
    });
    return {
      push(step, url){
        path.push(step);
        try{ history.pushState({ afdStep:step, afdT:token, afdPath:path.slice() }, "", url || undefined); }
        catch(_){ path.pop(); }
        lastHash = location.hash;
      },
      // The page changed the address itself (history.replaceState): note the
      // hash, so the next Back isn't mistaken for a hash-only move, or the reverse.
      sync(){ lastHash = location.hash; },
      back(n){
        n = Math.min(n == null ? 1 : n, path.length);
        if(n > 0){ skip++; path = path.slice(0, path.length - n); history.go(-n); }
      },
      // Claim the step this page was loaded on (after a reload, or coming Back
      // from another page) — only for a step the page can rebuild by itself.
      adopt(){
        const s = history.state;
        if(!(s && s.afdStep) || mine(s)) return null;
        path = [s.afdStep];
        try{ history.replaceState({ afdStep:s.afdStep, afdT:token, afdPath:path.slice() }, ""); }catch(_){ path = []; return null; }
        return s.afdStep;
      },
      depth(){ return path.length; },
      path(){ return path.slice(); },
      top(){ return path.length ? path[path.length-1] : null; }
    };
  }

  /* ---- spellings: the word itself, written in letters --------------------
     A word card can carry any number of spellings of the documented language,
     each by whoever wrote it, none of them canonical — the same footing as
     voices. Which script they are written in is the instance's business
     (AFDInstance.spelling); this code only handles text.

     spellingText(s) — what is stored: Unicode NFC, trimmed, inner whitespace
       collapsed, invisible joiners and tatweel dropped. The writer's letters
       and marks are otherwise kept exactly as written.
     spellingKey(s)  — what search compares: spellingText with the variation
       writers don't hear as a difference folded away — vowel marks, the alef
       family (أ إ آ ٱ → ا), ى/ی → ي, ک → ك, ة → ه, ؤ → و, ئ → ي, and a lone hamza
       ء. Letters that carry a real sound (ڛ, ڽ and the like) are left alone.
       Stored on each spelling at write time, so a search never recomputes it;
       change the folding and the stored keys need a backfill.
     spellingLang()  — the BCP 47 tag stamped on every spelling: the
       instance's language code plus its spelling script ("qhk-Arab"). */
  function spellingText(s){
    return String(s == null ? "" : s).normalize("NFC")
      .replace(/[​-‍⁠﻿ـ]/g, "")
      .replace(/\s+/g, " ").trim();
  }
  function spellingKey(s){
    return spellingText(s)
      .replace(/[ؐ-ًؚ-ٰٟۖ-ۭ]/g, "")
      .replace(/[آأإٱ]/g, "ا")
      .replace(/[ىی]/g, "ي")
      .replace(/ک/g, "ك")
      .replace(/ة/g, "ه")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/ء/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ").trim();
  }
  function spellingLang(){
    const I = window.AFDInstance || {};
    const code = (I.language && I.language.code) || "und";
    const script = I.spelling && I.spelling.script;
    return script ? code + "-" + script : code;
  }
  function spellingDir(){
    const I = window.AFDInstance || {};
    return (I.spelling && I.spelling.dir) || "auto";
  }

  /* ---- field error log (10-16) ------------------------------------------------
     A failure on a phone in Dhofar was invisible unless someone sent a
     screenshot. report() records the few failures that matter (a search, a
     share, an upload) plus uncaught page errors, in afd_client_errors —
     create-only for everyone, readable only by stewards, deleted by TTL after
     30 days (scripts/client-errors.mjs lists them).
     What a record holds is deliberately thin: page, build, where, the error's
     code and a trimmed message (playback tokens and email addresses stripped),
     online or not, and the phone's OS family. No user agent, no uid, no words.
     Each page hands over its Firestore writer with errorSink(); anything
     reported before then waits. At most 8 records per page load, one per
     where+code, so a loop can't flood it. Never throws. */
  const BUILD = (function(){
    try{ const m = /[?&]v=([\w-]+)/.exec((document.currentScript && document.currentScript.src) || ""); return m ? m[1] : ""; }
    catch(_){ return ""; }
  })();
  const _errSeen = new Set(), _errWait = [];
  let _errSent = 0, _errSink = null;
  function _errClean(s){
    return String(s == null ? "" : s)
      .replace(/([?&]token=)[^&\s"']+/gi, "$1…")
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>")
      .slice(0, 300);
  }
  function _errSend(rec){ try{ Promise.resolve(_errSink(rec)).catch(()=>{}); }catch(_){} }
  function errorSink(fn){
    _errSink = typeof fn === "function" ? fn : null;
    if(_errSink) while(_errWait.length) _errSend(_errWait.shift());
  }
  function report(where, err){
    try{
      const code = String((err && (err.code || err.kind || err.name)) || "error").slice(0, 80);
      const key = where + "|" + code;
      if(_errSeen.has(key) || _errSent >= 8) return;
      _errSeen.add(key); _errSent++;
      const ua = navigator.userAgent || "";
      const rec = {
        page: (location.pathname.replace(/\/+$/, "/index.html").split("/").pop() || "index.html").slice(0, 40),
        where: String(where || "?").slice(0, 60),
        code,
        msg: _errClean(err && err.message ? err.message : (typeof err === "string" ? err : "")),
        build: BUILD.slice(0, 16),
        online: navigator.onLine !== false,
        os: /iPhone|iPad|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : "other"
      };
      if(_errSink) _errSend(rec); else if(_errWait.length < 8) _errWait.push(rec);
    }catch(_){}
  }
  /* ---- usage counts (10-17) ---------------------------------------------------
     track(ev, v, extra) records that something happened — a search and how it
     came out, a voice played, a take kept — in afd_events, so the steward page
     and the daily digest can say how the dictionary is being used. It is the
     error log's twin and just as thin: what happened, on which page, in which
     display mode, with which build, online or not, the phone's OS family.
     NO uid, no session or device id, no words, no audio: it counts taps and
     searches, never who made them (Help says so: A11.139–140).
       ev     what   ("search", "play", "rec", "add", "help", "open", "signin"…)
       v      how it went / which one ("here", "pick", "none", "word", "keep"…)
       extra  { x: a second short label, n: a number (ms, a count) }
     Create-only for everyone, read by stewards, deleted by TTL after 90 days;
     the nightly digest keeps a per-day total for good (afd_stats/day_…).
     At most 60 per page load, so a loop can't flood it. Never throws. */
  const _evWait = [];
  let _evSent = 0, _evSink = null, _evViewed = false;
  function _evPage(){
    return (location.pathname.replace(/\/+$/, "/index.html").split("/").pop() || "index.html").slice(0, 40);
  }
  function _evSend(rec){ try{ Promise.resolve(_evSink(rec)).catch(()=>{}); }catch(_){} }
  function eventSink(fn){
    _evSink = typeof fn === "function" ? fn : null;
    if(!_evSink) return;
    if(!_evViewed){                                // one "view" per page load: the display mode and quiet as found
      _evViewed = true;
      let m = null; try{ m = localStorage.getItem(DISP_KEY); }catch(_){}
      _evWait.unshift(_evRec("view", DISP_MODES.includes(m) ? m : "unset", { x: getQuiet() ? "quiet" : "" }));
    }
    while(_evWait.length) _evSend(_evWait.shift());
  }
  function _evRec(ev, v, extra){
    const ua = navigator.userAgent || "";
    const rec = {
      ev: String(ev || "?").slice(0, 24),
      page: _evPage(),
      build: BUILD.slice(0, 16),
      online: navigator.onLine !== false,
      os: /iPhone|iPad|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : "other"
    };
    if(v != null && v !== "") rec.v = String(v).slice(0, 24);
    const x = extra && extra.x;
    if(x != null && x !== "") rec.x = String(x).slice(0, 24);
    const n = extra && Number(extra.n);
    if(extra && extra.n != null && isFinite(n)) rec.n = Math.max(0, Math.min(1e7, Math.round(n)));
    let m = null; try{ m = localStorage.getItem(DISP_KEY); }catch(_){}
    if(DISP_MODES.includes(m)) rec.mode = m;
    return rec;
  }
  function track(ev, v, extra){
    try{
      if(_evSent >= 60) return;
      _evSent++;
      const rec = _evRec(ev, v, extra);
      if(_evSink) _evSend(rec); else if(_evWait.length < 20) _evWait.push(rec);
    }catch(_){}
  }

  // Uncaught errors from the app's own files, and promises nobody caught.
  try{
    window.addEventListener("error", (e)=>{
      if(!e || !e.filename || e.filename.indexOf(location.origin) !== 0) return;   // extensions, other sites
      report("uncaught", e.error || { name:"Error", message: e.message });
    });
    window.addEventListener("unhandledrejection", (e)=>{ report("unhandled", e && e.reason); });
  }catch(_){}

  /* ---- ask(): a yes/no question in the page, not the browser's box (10-16) --------
     confirm() shows "hakli.app says", OK / Cancel in the phone's own language,
     no picture and no voice — and some in-app browsers don't show it at all.
     For a non-reader that's a coin toss, and the first question moved here is
     a consent one (re-opening a withdrawn voice on Add).
       ask({ mode, titleKey, subKey, yesKey, noKey, face, audio, yesIcon, noIcon })
         → Promise<true | false>   (closing it — ✕, Escape, a tap outside — is false)
     mode     the page's display mode: auto = Arabic + small English, else Arabic
     face     HTML for the picture at the top (the speaker's avatar, the word…)
     audio    a URL (or a Promise of one) for the spoken question; it plays on
              open in the sound view, quiet or not (it's a question), and 🔈 replays it
     danger   the yes button in red (an act that can't be undone, e.g. erasing)
     noKey    leave it out for a notice with one button (yesKey), e.g. "Close"
     vars     fills {spk}, {n}… in the keys; subKey may be an array (one line each)
     choices  [{ value, face, label, play }] — a short list to pick from (10-17):
              each row its picture, its name (HTML), a ▶ (play: () => Promise<url>)
              and a pickKey button. Picking resolves with that row's value;
              noKey / ✕ / Escape resolve false.
     yesIcon / noIcon: open · closed · trash · signout · keep · none
     The YES button is never the default focus, so a stray Enter answers no. */
  const ASK_CSS = `
.afd-ask{position:fixed;inset:0;z-index:90;display:flex;align-items:flex-end;justify-content:center;
  background:rgba(23,36,31,.55);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px)}
.afd-ask .ask-panel{position:relative;width:100%;max-width:460px;box-sizing:border-box;max-height:92vh;overflow:auto;
  background:var(--cloud,#fff);color:var(--ink,#17241F);border-radius:22px 22px 0 0;padding:22px 18px 20px;
  box-shadow:0 -10px 40px rgba(0,0,0,.18);text-align:center}
@media (min-width:600px){.afd-ask{align-items:center}.afd-ask .ask-panel{border-radius:22px}}
.afd-ask .ask-face{width:84px;height:84px;margin:4px auto 12px;border-radius:50%;overflow:hidden;
  display:flex;align-items:center;justify-content:center;font-size:44px}
.afd-ask .ask-face img{width:100%;height:100%;display:block;object-fit:cover}
.afd-ask .ask-face svg{width:62%;height:62%;display:block}
.afd-ask h2{margin:0;font-size:20px;line-height:1.45}
.afd-ask .ask-sub{margin:8px 0 0;font-size:15px;line-height:1.45;color:var(--ink-soft,#5B6E66)}
.afd-ask .sub{display:block;font-size:12px;font-weight:400;opacity:.72;margin-top:2px}
.afd-ask .ask-line{display:block}.afd-ask .ask-line+.ask-line{margin-top:10px}
.afd-ask .ask-choices{display:flex;flex-direction:column;gap:10px;margin-top:16px;text-align:start}
.afd-ask .ask-choice{display:flex;align-items:center;gap:10px;padding:8px;border-radius:16px;background:var(--fog,#EAF0EE)}
.afd-ask .ask-cface{flex:0 0 auto;width:52px;height:52px;border-radius:12px;overflow:hidden;display:flex;align-items:center;justify-content:center;font-size:30px;background:var(--cloud,#fff)}
.afd-ask .ask-cface img,.afd-ask .ask-cface svg{width:100%;height:100%;object-fit:cover;display:block}
.afd-ask .ask-ctext{flex:1;min-width:0;font-size:16px;line-height:1.35;word-break:break-word;text-align:right}
.afd-ask .ask-cplay{flex:0 0 auto;width:44px;height:44px;border-radius:50%;border:0;background:var(--resin,#C6873F);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center}
.afd-ask .ask-cplay svg{width:18px;height:18px}
.afd-ask .ask-cpick{flex:0 0 auto;min-height:44px;padding:6px 12px;border-radius:14px;border:0;background:var(--mountain,#1F3A34);color:#fff;font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.afd-ask .ask-cpick .sub{color:inherit;opacity:.85}
.afd-ask .ask-btns{display:flex;flex-direction:column;gap:10px;margin-top:20px}
.afd-ask .ask-btn{display:flex;align-items:center;justify-content:center;gap:12px;width:100%;min-height:64px;
  padding:12px 16px;border-radius:18px;border:0;font:inherit;font-size:17px;font-weight:600;cursor:pointer;
  -webkit-tap-highlight-color:transparent;touch-action:manipulation}
.afd-ask .ask-btn svg{width:28px;height:28px;flex:0 0 auto}
.afd-ask .ask-yes{background:var(--mountain,#1F3A34);color:#fff}
.afd-ask .ask-btn .sub{color:inherit;opacity:.85}   /* the page's own grey .sub vanished on a dark button */
.afd-ask .ask-yes.ask-danger{background:var(--danger,var(--alert,#9E4433))}
.afd-ask .ask-no{background:var(--cloud,#fff);color:var(--mountain,#1F3A34);box-shadow:inset 0 0 0 1.5px var(--mountain,#1F3A34)}
.afd-ask .ask-hear{position:absolute;top:10px;inset-inline-start:10px;width:44px;height:44px;border-radius:50%;border:0;
  background:transparent;color:var(--mountain,#1F3A34);cursor:pointer}
.afd-ask .ask-hear svg{width:24px;height:24px}
.afd-ask .ask-x{position:absolute;top:10px;inset-inline-end:10px;width:44px;height:44px;border-radius:50%;border:0;
  background:transparent;color:var(--ink-soft,#5B6E66);font-size:22px;cursor:pointer}`;
  const ASK_ICONS = {
    hear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
    open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M17 8.5a4 4 0 0 1 0 6M19.5 6a7.5 7.5 0 0 1 0 11"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    signout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>',
    keep: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    none: '',
    closed: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'
  };
  // A STRINGS key (or several, one line each), with {name} placeholders filled
  // from vars; or a ready {en, ar} pair. Arabic first; English beneath in auto.
  function fillVars(t, vars){ return String(t).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars) ? String(vars[k]) : m); }
  function askHTML(key, mode, vars){
    if(Array.isArray(key)) return key.filter(Boolean).map(k => `<span class="ask-line">${askHTML(k, mode, vars)}</span>`).join("");
    const s = (key && typeof key === "object") ? key : STRINGS[key]; if(!s) return escHtml(key);
    const ar = fillVars(s.ar || s.en, vars), en = s.en ? fillVars(s.en, vars) : "";
    let h = `<span dir="rtl">${escHtml(ar)}</span>`;
    if(mode === "bridge" && en && en !== ar) h += `<small class="sub">${enHTML(en)}</small>`;
    return h;
  }
  function ask(o){
    o = o || {};
    const mode = o.mode || getDisplayMode("bridge");
    if(!document.getElementById("afd-ask-css")){
      const st = document.createElement("style"); st.id = "afd-ask-css"; st.textContent = ASK_CSS;
      document.head.appendChild(st);
    }
    return new Promise((resolve)=>{
      const prevFocus = document.activeElement;
      const w = document.createElement("div");
      w.className = "afd-ask"; w.setAttribute("role", "alertdialog"); w.setAttribute("aria-modal", "true");
      w.innerHTML = `<div class="ask-panel">
        <button class="ask-hear" type="button" hidden aria-label="${escHtml(t("add.hear", "bridge"))}">${ASK_ICONS.hear}</button>
        <button class="ask-x" type="button" aria-label="${escHtml(t("auth.close", "bridge"))}">✕</button>
        ${o.face ? `<div class="ask-face">${o.face}</div>` : ""}
        <h2 id="afdAskTitle">${askHTML(o.titleKey, mode, o.vars)}</h2>
        ${o.subKey ? `<p class="ask-sub">${askHTML(o.subKey, mode, o.vars)}</p>` : ""}
        ${o.choices ? `<div class="ask-choices">${o.choices.map((c, i) => `<div class="ask-choice">
            <div class="ask-cface">${c.face || ""}</div><div class="ask-ctext">${c.label || ""}</div>
            ${c.play ? `<button class="ask-cplay" type="button" data-i="${i}" aria-label="${escHtml(t("add.hear","bridge"))}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></button>` : ""}
            <button class="ask-cpick" type="button" data-i="${i}">${askHTML(o.pickKey || "add.dup.this", mode)}</button></div>`).join("")}</div>` : ""}
        <div class="ask-btns">
          ${o.yesKey ? `<button class="ask-btn ask-yes${o.danger ? " ask-danger" : ""}" type="button">${ASK_ICONS[o.yesIcon || "open"] || ""}<span>${askHTML(o.yesKey, mode)}</span></button>` : ""}
          ${o.noKey ? `<button class="ask-btn ask-no" type="button">${ASK_ICONS[o.noIcon || "closed"] || ""}<span>${askHTML(o.noKey, mode)}</span></button>` : ""}
        </div></div>`;
      w.setAttribute("aria-labelledby", "afdAskTitle");
      let done = false, _askAudio = null;
      const end = (v)=>{
        if(done) return; done = true;
        document.removeEventListener("keydown", onKey, true);
        try{ if(_askAudio){ _askAudio.pause(); } }catch(_){}
        w.remove();
        try{ prevFocus && prevFocus.focus && prevFocus.focus(); }catch(_){}
        resolve(o.choices ? (v === undefined ? false : v) : v === true);
      };
      const onKey = (e)=>{ if(e.key === "Escape"){ e.stopPropagation(); end(false); } };
      document.addEventListener("keydown", onKey, true);
      w.addEventListener("click", (e)=>{ if(e.target === w) end(false); });
      if(o.yesKey) w.querySelector(".ask-yes").onclick = ()=> end(true);
      if(o.choices){
        w.querySelectorAll(".ask-cpick").forEach(b => { b.onclick = ()=> end(o.choices[+b.dataset.i].value); });
        w.querySelectorAll(".ask-cplay").forEach(b => { b.onclick = async ()=>{
          try{ const url = await o.choices[+b.dataset.i].play(); if(url){ try{ _askAudio && _askAudio.pause(); }catch(_){} _askAudio = playUI(url, "asked"); } }catch(_){}
        }; });
      }
      if(o.noKey) w.querySelector(".ask-no").onclick = ()=> end(false);
      w.querySelector(".ask-x").onclick   = ()=> end(false);
      document.body.appendChild(w);
      (w.querySelector(".ask-no") || w.querySelector(".ask-x")).focus();   // a stray Enter answers no
      Promise.resolve(o.audio).then((url)=>{
        if(!url || done) return;
        const hear = w.querySelector(".ask-hear");
        hear.hidden = false;
        hear.onclick = ()=>{ _askAudio = playUI(url, "asked") || _askAudio; };
        _askAudio = playUI(url, "question");
      }).catch(()=>{});
    });
  }

  /* ---- notice(): a message in the page, not alert() (10-17) ---------------------
     For results and errors that need no answer: "3 of 4 uploaded", "couldn't
     read that file". A bar at the foot of the screen, Arabic first (English
     beneath in auto), that leaves on its own after a few seconds — errors stay
     until tapped. Never blocks: the page carries on under it.
       notice(keyOrKeys, { mode, vars, kind:"info"|"ok"|"err", detail, ms })
       notice({ text:"already translated" }, …)   for text a caller has built
     detail: a short technical line (an error code), shown small and left-to-right.
     A new notice replaces the one showing. Returns nothing; never throws. */
  const NOTICE_CSS = `
.afd-notice{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);
  z-index:95;width:calc(100% - 32px);max-width:460px;box-sizing:border-box;display:flex;align-items:flex-start;gap:12px;
  padding:14px 14px 14px 16px;border-radius:16px;background:var(--mountain,#1F3A34);color:#fff;
  box-shadow:0 10px 30px rgba(0,0,0,.22);font-size:15px;line-height:1.45;animation:afdNoticeIn .18s ease-out}
.afd-notice.err{background:var(--danger,var(--alert,#9E4433))}
.afd-notice.ok{background:var(--monsoon,#2F6B4F)}
.afd-notice .n-body{flex:1;min-width:0;text-align:right}   /* Arabic-first: its line, and the English under it, on the right */
.afd-notice .n-line{display:block}.afd-notice .n-line+.n-line{margin-top:6px}
.afd-notice .sub{display:block;font-size:12px;opacity:.85;margin-top:1px;color:inherit}
.afd-notice .n-detail{display:block;direction:ltr;text-align:left;font-family:ui-monospace,monospace;font-size:11px;opacity:.75;margin-top:6px;word-break:break-word}
.afd-notice .n-x{flex:0 0 auto;width:36px;height:36px;margin:-6px -6px -6px 0;border:0;border-radius:50%;background:transparent;color:inherit;font-size:18px;cursor:pointer}
@keyframes afdNoticeIn{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}`;
  let _noticeTimer = null;
  function notice(key, o){
    try{
      o = o || {};
      const mode = o.mode || getDisplayMode("bridge"), kind = o.kind || "info";
      if(!document.getElementById("afd-notice-css")){
        const st = document.createElement("style"); st.id = "afd-notice-css"; st.textContent = NOTICE_CSS;
        document.head.appendChild(st);
      }
      const old = document.querySelector(".afd-notice"); if(old) old.remove();
      clearTimeout(_noticeTimer);
      const keys = Array.isArray(key) ? key : [key];
      const body = keys.filter(Boolean).map(k => `<span class="n-line">${
        (k && typeof k === "object" && "text" in k) ? escHtml(k.text) : askHTML(k, mode, o.vars)}</span>`).join("")
        + (o.detail ? `<span class="n-detail">${escHtml(String(o.detail).slice(0, 200))}</span>` : "");
      const n = document.createElement("div");
      n.className = "afd-notice " + kind;
      n.setAttribute("role", kind === "err" ? "alert" : "status");
      n.innerHTML = `<div class="n-body">${body}</div><button class="n-x" type="button" aria-label="${escHtml(t("auth.close","bridge"))}">✕</button>`;
      const close = ()=>{ clearTimeout(_noticeTimer); n.remove(); };
      n.querySelector(".n-x").onclick = close;
      document.body.appendChild(n);
      const ms = o.ms != null ? o.ms : (kind === "err" ? 0 : 6000);
      if(ms > 0) _noticeTimer = setTimeout(close, ms);
    }catch(_){}
  }

  /* The spoken "which language?" question for a voice note — four big choices,
     each with ▶ for its recorded name, the question itself spoken if recorded.
     Shared by the recorder (ask on Keep), the card (change a note's language),
     and Add (ask on keep). Returns the chosen code, or null when dismissed —
     each caller decides what a dismissal means. 11-10 */
  async function askNoteLang(o){
    const mode = o.mode, promptUrl = o.promptUrl || (()=> Promise.resolve(null));
    const own = ownLang();
    const face = (x)=> x.indexOf('<svg') === 0 ? '<span style="display:inline-flex;font-size:22px;line-height:1;vertical-align:middle">'+x+'</span>' : '<span dir="ltr" style="font:700 '+(x.length > 2 ? 15 : 22)+'px/1 system-ui,sans-serif">'+x+'</span>';
    const opts = [[own, "note.lang.own", HAKLI_MARK], ["ar", "note.lang.ar", "ع"], ["en", "note.lang.en", "En"], ["mul", "note.lang.mul", "ع+En"]];
    const urls = await Promise.race([Promise.all(opts.map(p => promptUrl(p[1]))), new Promise(r => setTimeout(()=> r([]), 1500))]);
    return ask({
      mode, titleKey: "note.lang.ask", pickKey: "note.lang.pick", audio: promptUrl("note.lang.ask"),
      choices: opts.map(([code, key, f], i)=>({ value: code, face: face(f), label: tHTML(key, mode === "sound" ? "script" : mode),
        ...(urls[i] ? { play: ()=> Promise.resolve(urls[i]) } : {}) }))
    });
  }

  /* ---- a chosen image → a square JPEG --------------------------------------
     squareJpeg(): the old centre-crop, shared here so add / card / recorder
     stop carrying three copies of it. Re-encoding through a canvas also strips
     the camera's EXIF (GPS included) — these pictures are public.
     pickSquare(): same output, but the person frames the square first — drag to
     move, pinch / slider / wheel to zoom — so a screenshot or an off-centre
     photo isn't blindly cut through the middle. Resolves a JPEG Blob, or null
     if they back out. Falls back to the centre crop wherever it can't run. */
  function squareJpeg(file, size){
    return new Promise((res, rej)=>{
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = ()=>{
        const s = Math.min(img.width, img.height), c = document.createElement("canvas");
        c.width = c.height = size;
        c.getContext("2d").drawImage(img, (img.width-s)/2, (img.height-s)/2, s, s, 0, 0, size, size);
        URL.revokeObjectURL(url);
        c.toBlob(b=> b ? res(b) : rej(new Error("encode failed")), "image/jpeg", 0.85);
      };
      img.onerror = ()=>{ URL.revokeObjectURL(url); rej(new Error("bad image")); };
      img.src = url;
    });
  }

  function injectCropCSS(){
    if(document.getElementById("afdCropCSS")) return;
    const st = document.createElement("style"); st.id = "afdCropCSS";
    st.textContent =
      '.afd-crop{position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:rgba(14,20,18,.92);padding:20px;-webkit-user-select:none;user-select:none;touch-action:none}'+
      '.afd-crop__stage{position:relative;border-radius:14px;overflow:hidden;box-shadow:0 0 0 2px rgba(255,255,255,.92)}'+
      '.afd-crop__stage canvas{display:block;touch-action:none;cursor:grab}'+
      '.afd-crop__stage canvas:active{cursor:grabbing}'+
      '.afd-crop__zoom{width:min(86vw,420px);max-width:90vw;accent-color:#C6873F}'+
      '.afd-crop__bar{display:flex;gap:44px;align-items:center;justify-content:center}'+
      '.afd-crop__btn{width:64px;height:64px;border-radius:50%;border:none;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3)}'+
      '.afd-crop__btn--ok{background:#2E6B57;color:#fff}'+
      '.afd-crop__btn--no{background:#f3efe8;color:#3a3a3a}'+
      '.afd-crop__btn svg{width:30px;height:30px}';
    (document.head || document.documentElement).appendChild(st);
  }

  // A File → a drawable source. createImageBitmap honours EXIF orientation;
  // <img> is the fallback. Returns { src, w, h, done() }.
  function loadDrawable(file){
    if(window.createImageBitmap){
      return createImageBitmap(file, { imageOrientation:"from-image" })
        .then(bm => ({ src:bm, w:bm.width, h:bm.height, done(){ try{ bm.close(); }catch(_){} } }))
        .catch(()=> loadViaImg(file));
    }
    return loadViaImg(file);
  }
  function loadViaImg(file){
    return new Promise((res, rej)=>{
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = ()=> res({ src:img, w:img.naturalWidth, h:img.naturalHeight, done(){ URL.revokeObjectURL(url); } });
      img.onerror = ()=>{ URL.revokeObjectURL(url); rej(new Error("bad image")); };
      img.src = url;
    });
  }

  function pickSquare(file, size){
    if(typeof document === "undefined" || !document.body) return squareJpeg(file, size);
    return loadDrawable(file).then(d => new Promise((resolve, reject)=>{
      if(!(d.w > 0 && d.h > 0)){ try{ d.done(); }catch(_){} squareJpeg(file, size).then(resolve, reject); return; }
      injectCropCSS();
      const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      const F = Math.round(Math.max(200, Math.min(window.innerWidth*0.86, window.innerHeight*0.60, 420)));
      const cover = Math.max(F/d.w, F/d.h);          // smallest scale that still fills the square
      const maxScale = cover * 5;
      let scale = cover, ox = (F - d.w*scale)/2, oy = (F - d.h*scale)/2;

      const ov = document.createElement("div"); ov.className = "afd-crop";
      ov.setAttribute("role","dialog"); ov.setAttribute("aria-modal","true"); ov.setAttribute("aria-label","Frame the picture");
      const stage = document.createElement("div"); stage.className = "afd-crop__stage";
      stage.style.width = stage.style.height = F + "px";
      const cv = document.createElement("canvas"); cv.width = Math.round(F*dpr); cv.height = Math.round(F*dpr);
      cv.style.width = cv.style.height = F + "px"; stage.appendChild(cv);
      const zoom = document.createElement("input"); zoom.type = "range"; zoom.className = "afd-crop__zoom";
      zoom.min = "1"; zoom.max = "5"; zoom.step = "0.01"; zoom.value = "1"; zoom.setAttribute("aria-label","Zoom");
      const bar = document.createElement("div"); bar.className = "afd-crop__bar";
      const no = document.createElement("button"); no.type = "button"; no.className = "afd-crop__btn afd-crop__btn--no"; no.setAttribute("aria-label","Cancel");
      no.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      const ok = document.createElement("button"); ok.type = "button"; ok.className = "afd-crop__btn afd-crop__btn--ok"; ok.setAttribute("aria-label","Use this picture");
      ok.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 6"/></svg>';
      bar.appendChild(no); bar.appendChild(ok);
      ov.appendChild(stage); ov.appendChild(zoom); ov.appendChild(bar);
      document.body.appendChild(ov);

      const ctx = cv.getContext("2d");
      function clamp(){
        const w = d.w*scale, h = d.h*scale;
        ox = w <= F ? (F-w)/2 : Math.min(0, Math.max(F-w, ox));
        oy = h <= F ? (F-h)/2 : Math.min(0, Math.max(F-h, oy));
      }
      function render(){
        clamp();
        ctx.setTransform(1,0,0,1,0,0); ctx.clearRect(0,0,cv.width,cv.height);
        ctx.setTransform(scale*dpr,0,0,scale*dpr, ox*dpr, oy*dpr);
        ctx.drawImage(d.src, 0, 0);
        ctx.setTransform(1,0,0,1,0,0);
      }
      function setScale(ns, cx, cy){
        ns = Math.max(cover, Math.min(maxScale, ns));
        const k = ns/scale; ox = cx - (cx-ox)*k; oy = cy - (cy-oy)*k; scale = ns;
        zoom.value = String(1 + (scale-cover)/(maxScale-cover)*4);
        render();
      }
      render();

      const pts = new Map(); let pinchD = 0;
      cv.addEventListener("pointerdown", e=>{ cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, {x:e.clientX,y:e.clientY}); });
      cv.addEventListener("pointermove", e=>{
        if(!pts.has(e.pointerId)) return;
        const prev = pts.get(e.pointerId); pts.set(e.pointerId, {x:e.clientX,y:e.clientY});
        if(pts.size === 1){ ox += e.clientX-prev.x; oy += e.clientY-prev.y; render(); return; }
        if(pts.size === 2){
          const a = [...pts.values()], dist = Math.hypot(a[0].x-a[1].x, a[0].y-a[1].y), r = stage.getBoundingClientRect();
          if(pinchD) setScale(scale * dist/pinchD, (a[0].x+a[1].x)/2 - r.left, (a[0].y+a[1].y)/2 - r.top);
          pinchD = dist;
        }
      });
      function drop(e){ pts.delete(e.pointerId); if(pts.size < 2) pinchD = 0; }
      cv.addEventListener("pointerup", drop); cv.addEventListener("pointercancel", drop);
      cv.addEventListener("wheel", e=>{ e.preventDefault(); const r = stage.getBoundingClientRect(); setScale(scale * (e.deltaY<0?1.1:1/1.1), e.clientX-r.left, e.clientY-r.top); }, {passive:false});
      zoom.addEventListener("input", ()=> setScale(cover + (parseFloat(zoom.value)-1)/4*(maxScale-cover), F/2, F/2));

      function close(){ try{ document.body.removeChild(ov); }catch(_){} document.removeEventListener("keydown", onKey); }
      function onKey(e){ if(e.key === "Escape"){ e.preventDefault(); cancel(); } }
      function cancel(){ close(); try{ d.done(); }catch(_){} resolve(null); }
      function confirmPick(){
        const out = document.createElement("canvas"); out.width = out.height = size;
        const srcSide = F/scale, sx = -ox/scale, sy = -oy/scale;
        out.getContext("2d").drawImage(d.src, sx, sy, srcSide, srcSide, 0, 0, size, size);
        close(); try{ d.done(); }catch(_){}        // draw is done; the source can go
        out.toBlob(b => b ? resolve(b) : reject(new Error("encode failed")), "image/jpeg", 0.85);
      }
      no.addEventListener("click", cancel);
      ok.addEventListener("click", confirmPick);
      ov.addEventListener("pointerdown", e=>{ if(e.target === ov) cancel(); });
      document.addEventListener("keydown", onKey);
    })).catch(()=> squareJpeg(file, size));
  }

  // Shared page footer: the live build stamp (read off this page's own afd-core.js
  // ?v= so it can't disagree with what's loaded) and a copyright line that links to
  // the About page. Pages call AFDCore.renderFooter() once the DOM is ready.
  function buildStampValue(){
    try{ const el = document.querySelector('script[src*="afd-core.js"]');
      return (el && new URL(el.src).searchParams.get("v")) || ""; }catch(_){ return ""; }
  }
  function renderFooter(id){
    const el = document.getElementById(id || "buildStamp"); if(!el) return;
    const v = buildStampValue(), yr = new Date().getFullYear();
    el.innerHTML = (v ? '<span class="bs-build" aria-hidden="true">build ' + v + ' · </span>' : '')
      + '© ' + yr + ' <a href="about.html" style="color:inherit;text-decoration:underline;text-underline-offset:2px">Azeeb</a>';
    el.removeAttribute("aria-hidden");   // the © / Azeeb link is meaningful content; only the build span stays hidden
  }

  /* A collapsible provenance panel, shared by the steward word-card ledger (#6,
     steward.html) and the prompt-take picker (#1 Ship 2, prompts/admin.html).
     Wires a toggle button to a mount: the first open shows the waiting dots and
     then whatever `opts.load()` resolves to (an HTML string — the rows, or an
     empty-state line); a second click collapses it. `opts.onError(err)` supplies
     the failure line, since each page words its own errors. */
  /* Play order (12-16): a steward may say which voice plays first in each of a
     card's three slots (entry.voiceOrder = { word, context, say }: lists of
     recording ids). A display preference only: listed voices come first, in
     that order; every other voice follows in the order it already had. Never
     drops a voice. `idOf` reads a voice's recording id. */
  const VOICE_SLOT = { word:"word", context:"context", definition:"say", note:"say" };
  function voiceSlot(type){ return VOICE_SLOT[type || "word"] || "word"; }
  function byVoiceOrder(list, ids, idOf){
    if(!Array.isArray(ids) || !ids.length || !Array.isArray(list)) return list;
    const at = new Map(); ids.forEach((id, i) => { if(!at.has(id)) at.set(id, i); });
    return list.map((x, i) => ({ x, i, k: at.has(idOf(x)) ? at.get(idOf(x)) : Infinity }))
               .sort((a, b) => (a.k - b.k) || (a.i - b.i)).map(o => o.x);
  }

  function ledgerPanel(btn, mount, opts){
    const o = opts || {};
    btn.addEventListener("click", async () => {
      if(mount.innerHTML){ mount.innerHTML = ""; return; }   // collapse
      mount.innerHTML = dotsHTML();
      btn.disabled = true;
      try{ mount.innerHTML = await o.load(); }
      catch(e){ mount.innerHTML = o.onError ? o.onError(e)
                  : ('<div class="meta">' + escHtml(String((e && e.message) || e)) + '</div>'); }
      finally{ btn.disabled = false; }
    });
  }

  return {
    ask, notice, askNoteLang,
    errorSink, report, eventSink, track,
    spellingText, spellingKey, spellingLang, spellingDir,
    entrySlug, entryIdFor, mintEntryId,
    DISP_MODES, DISP_KEY, getDisplayMode, setDisplayMode,
    QUIET_KEY, getQuiet, setQuiet, onQuietChange, mayPlayUI, playUI, playUISeq, attachQuietToggle,
    hushUI, setCapturing, isCapturing, langs, langPill, ownLang,
    MIC_CONSTRAINTS, openStream,
    STRINGS, RETIRED, t, tf, tHTML, authErrorKey,
    identicon, picHTML, picDrawing, wordPicture, stepHistory, dotsHTML, escHtml, buzz, squareJpeg, pickSquare,
    ledgerPanel, renderFooter, voiceSlot, byVoiceOrder
  };
})();
