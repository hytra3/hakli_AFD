// 2027-01-02: what a recorded sentence means — written on the card in Arabic and
// English, word by word if you like, and worked through in a list by a steward.
import { ROOT, serve, launch, newPage, ok, scenario, finish, SHOTS } from "./lib.mjs";

const srv = await serve(ROOT);
const browser = await launch();
const ANY  = { uid:"uAny", isAnonymous:false, displayName:null, email:"a@example.org", providerData:[{ providerId:"password" }] };
const STEW = { ...ANY, uid:"uSteward" };
const URLS = {}, FS = { "afd_admins/uSteward": { email:"steward@example.org" },
  "afd_entries/ent_sun":  { gloss:"sun",  glossAr:"الشمس", pic:"☀️", seededAt:"x", voices:{ word:1, context:1, definition:0 } },
  "afd_entries/ent_moon": { gloss:"moon", glossAr:"القمر", pic:"🌕", seededAt:"x", voices:{ word:0, context:2, definition:0 } } };
const rec = (e, id, type, i, over) => { const p = `afd/uO/${id}.webm`;
  FS[`afd_entries/${e}/recordings/${id}`] = { recordingId:id, entryId:e, uid:"uO", speakerId:"spk_o", type, viaAgent:false, consent:"public",
    allowPlayback:true, storagePath:p, envelope:[.2,.8,.5,.9,.3], uploadedAt:{ __ts: 1e12 + i }, ...over };
  URLS[p] = "/test/browser/fixtures/voice.wav?" + id; };
rec("ent_sun", "w1", "word", 1); rec("ent_sun", "s1", "context", 2);
rec("ent_moon", "m1", "context", 1); 
rec("ent_moon", "m2", "context", 2, { meaning:{ ar:{ text:"القمر فوق الجبل", by:"uW" }, en:{ text:"The moon is over the mountain", by:"uW" }, words:{ list:["القمر","فوق","الجبل"], lang:"ar", by:"uW" } } });
const init = (mode) => `try{ localStorage.setItem("afd_display_mode","${mode}"); }catch(_){ }
  globalThis.__URLS = Object.fromEntries(Object.entries(${JSON.stringify(URLS)}).map(([k, v]) => [k, location.origin + v]));`;
const open = async (o, entry = "ent_sun", mode = "bridge") => {
  const p = await newPage(browser, srv.url, { fs:FS, init:init(mode), ...o });
  await p.page.goto(srv.url + "/index.html#" + entry);
  await p.page.waitForSelector(".card.open .slot-context .slot-body > *", { timeout:10000 }); await p.page.waitForTimeout(300);
  return p;
};
const shot = (page, n, sel) => SHOTS && page.locator(sel).first().screenshot({ path: `${SHOTS}/mean-${n}.png` });
const stored = (page, id = "ent_sun/recordings/s1") => page.evaluate(k => JSON.parse(JSON.stringify(globalThis.__FS["afd_entries/" + k].meaning || null)), id);

await scenario("writing what a sentence means, on the card", async ()=>{
  const { page, ctx, state } = await open({ user:ANY, height:1700 });
  ok("only the sentence offers it, not the word", await page.locator(".sm-open:visible").count() === 1);
  await shot(page, "1-empty", ".slot-context");
  await page.click(".sm-open");
  await page.fill('.sm [data-k="ar"]', "طلعت الشمس من وراء الجبل");
  await page.fill('.sm [data-k="en"]', "The sun rose behind the mountain");
  await page.click(".sm-more summary");
  // the hint's own examples: commas and joined words each give two Hakli words
  for(const [typed, want] of [["my father, came", "my father|came"], ["my-father came", "my-father|came"], ["مطر غزير، نزل", "مطر غزير|نزل"], ["مطر-غزير نزل", "مطر-غزير|نزل"]]){
    await page.fill('.sm [data-k="words"]', typed);
    const got = (await page.locator(".sm-prev .sm-w").allTextContents()).join("|");
    ok("two words: " + typed, got === want && (await page.locator(".sm .sm-hint").allTextContents()).join(" ").includes(typed), got);
  }
  await page.fill('.sm [data-k="words"]', "طلعت، الشمس، من وراء، الجبل");
  const chips = await page.locator(".sm-prev .sm-w").allTextContents();
  ok("commas part the words, so one Hakli word can have two in Arabic", chips.join("|") === "طلعت|الشمس|من وراء|الجبل", chips.join("|"));
  await shot(page, "2-form", ".slot-context");
  await page.click(".sm-save"); await page.waitForTimeout(300);
  const m = await stored(page);
  ok("saved with its writer, Arabic, English and words", m && m.ar.text === "طلعت الشمس من وراء الجبل" && m.ar.by === "uAny" && m.en.by === "uAny"
     && m.words.list.length === 4 && m.words.lang === "ar", JSON.stringify(m));
  ok("and shown under the voice, Arabic first", /طلعت الشمس[\s\S]*The sun rose/.test(await page.locator(".slot-context .sm").innerText()));
  await shot(page, "3-done", ".slot-context");
  // a typo fixed: only that part is sent
  await page.click(".sm-open"); await page.fill('.sm [data-k="en"]', ""); await page.click(".sm-save"); await page.waitForTimeout(200);
  const m2 = await stored(page);
  ok("clearing one part removes it and leaves the rest", !m2.en && m2.ar.text === m.ar.text && m2.words.list.length === 4, JSON.stringify(m2));
  // refused: the words stay in the form
  await page.click(".sm-open"); await page.evaluate(()=>{ globalThis.__FS_DENY_UPDATE = true; });
  await page.fill('.sm [data-k="en"]', "sunrise"); await page.click(".sm-save"); await page.waitForTimeout(200);
  ok("a refused save says so and keeps what was typed", await page.inputValue('.sm [data-k="en"]') === "sunrise" && /Couldn/.test(await page.locator(".sm-msg").innerText()));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  await ctx.close();
});

await scenario("what someone else wrote", async ()=>{
  const { page, ctx, state } = await open({ user:ANY }, "ent_moon");
  await page.click(".slot-context .voices-chip"); await page.waitForTimeout(200);
  ok("three parts shown, nothing to change, and the empty one can be filled",
     await page.locator(".sm-ar").count() === 1 && await page.locator(".sm-w").count() === 3 && await page.locator(".sm-open").count() === 1);
  await shot(page, "4-two", ".slot-context");
  await ctx.close();
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
});

await scenario("signed out, Arabic only, and the sound view", async ()=>{
  const a = await open({}, "ent_moon"); await a.page.click(".slot-context .voices-chip");
  ok("signed out: the meaning reads, no button", await a.page.locator(".sm-en").count() === 1 && await a.page.locator(".sm-open").count() === 0);
  await a.ctx.close();
  const b = await open({}, "ent_moon", "script"); await b.page.click(".slot-context .voices-chip");
  ok("Arabic view: no English", await b.page.locator(".sm-ar").count() === 1 && await b.page.locator(".sm-en").count() === 0);
  await b.ctx.close();
  const c = await open({ user:ANY }, "ent_moon", "sound");
  ok("sound view: nothing written", await c.page.locator(".sm:visible").count() === 0);
  await c.ctx.close();
});

// The Translate sentences list: the same on the steward page and on translate.html.
const spy = `{ const A = window.Audio; window.__played = []; window.Audio = function(u){ const a = new A(u); if(u) window.__played.push([String(u).split("?")[1], a]); return a; }; }`;
const list = async (path, user, o = {}) => {
  const t = await newPage(browser, srv.url, { fs:FS, user, init:init(o.mode || "bridge") + spy, width:412, height:1500 });
  await t.page.goto(srv.url + path); await t.page.waitForTimeout(1300); return t; };
const card = (page, i) => page.locator(".tr-row").nth(i);

await scenario("a helper with an ordinary account translates down the list", async ()=>{
  const { page, ctx, state } = await list("/translate.html", ANY);
  ok("the sentences without a meaning, and how far along", await page.locator(".tr-row").count() === 2 && /1 of 3/.test(await page.locator(".tr-count").innerText()), await page.locator(".tr-count").innerText());
  ok("no steward tools on the page", await page.locator("#tabs, .menu, [data-a]").count() === 0);
  ok("word by word is in sight, English folded", await card(page, 0).locator('[data-k="words"]').isVisible() && !await card(page, 0).locator('[data-k="en"]').isVisible());
  await card(page, 0).locator(".tr-slow").click(); await page.waitForTimeout(200);
  ok("slowly plays slowly", await page.evaluate(()=> window.__played.at(-1)[1].playbackRate) < 1);
  if(SHOTS) await page.screenshot({ path: SHOTS + "/trans-page.png", fullPage:true });
  await card(page, 0).locator('[data-k="ar"]').fill("الأولى"); await card(page, 0).locator('[data-k="words"]').fill("واحد، اثنان");
  const before = await page.evaluate(()=> window.__played.length);
  await page.keyboard.press("Control+Enter"); await page.waitForTimeout(500);
  const r = await page.evaluate(()=> ({ n: window.__played.length, now: [...document.querySelectorAll(".tr-row")].findIndex(x => x.classList.contains("now")),
    focus: [...document.querySelectorAll(".tr-row")].findIndex(x => x.contains(document.activeElement)), rows: document.querySelectorAll(".tr-row").length,
    saved: Object.values(globalThis.__FS).filter(v => v.meaning && v.meaning.ar && v.meaning.ar.text === "الأولى" && v.meaning.ar.by === "uAny" && v.meaning.words.list.length === 2).length }));
  ok("save and next: saved, it leaves the list, the next one plays and is ready to type in", r.saved === 1 && r.n === before + 1 && r.now === 0 && r.focus === 0 && r.rows === 1, JSON.stringify(r));
  ok("the count follows", /2 of 3/.test(await page.locator(".tr-count").innerText()));
  // the words alone: kept, but it waits for the meaning and says why it isn't counted
  const plays = await page.evaluate(()=> window.__played.length);
  await card(page, 0).locator('[data-k="words"]').fill("ثلاثة"); await card(page, 0).locator(".sm-save").click(); await page.waitForTimeout(400);
  const w = await page.evaluate(()=> ({ kept: Object.values(globalThis.__FS).some(v => v.meaning && v.meaning.words && v.meaning.words.list.join() === "ثلاثة"),
    focus: document.activeElement.dataset.k, n: window.__played.length }));
  ok("word by word alone: saved, stays, asks for the meaning", w.kept && w.focus === "ar" && w.n === plays && /Word by word is saved/.test(await card(page, 0).locator(".tr-msg").innerText()) && /2 of 3/.test(await page.locator(".tr-count").innerText()), JSON.stringify(w));
  if(SHOTS) await page.screenshot({ path: SHOTS + "/trans-need.png" });
  // half written: a filter tap doesn't throw it away
  await card(page, 0).locator('[data-k="ar"]').fill("نصف"); await page.click('[data-f="all"]');
  ok("something half written isn't lost to a filter tap", await card(page, 0).locator('[data-k="ar"]').inputValue() === "نصف");
  await card(page, 0).locator(".sm-save").click(); await page.waitForTimeout(400);
  ok("the end says so", /last one/.test(await page.locator(".tr-end").innerText()));
  await page.click('[data-f="all"]'); await page.waitForTimeout(200);
  ok("All shows every sentence; someone else's words are read-only", await page.locator(".tr-row").count() === 3 && await page.locator(".tr-row textarea[readonly]").count() === 3);
  await page.click('[data-f="words"]'); await page.waitForTimeout(200);
  ok("No word by word: none left without", await page.locator(".tr-row").count() === 0);
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  await ctx.close();
});

await scenario("signed out, or on the anonymous key: the sign-in, not the list", async ()=>{
  for(const u of [undefined, { uid:"uAnon", isAnonymous:true }]){
    const { page, ctx, state } = await list("/translate.html", u);
    ok("asks to sign in", await page.locator("#googleBtn").isVisible() && await page.locator(".tr-row").count() === 0);
    if(!u){ await page.click("#googleBtn"); await page.waitForTimeout(900); ok("and opens the list after", await page.locator(".tr-row").count() === 2); }
    ok("no page errors", !state.errors.length, state.errors.join(" | "));
    await ctx.close();
  }
});

await scenario("the steward's tab", async ()=>{
  const { page, ctx, state } = await list("/steward.html", STEW);
  const n = () => page.locator('#todo [data-view="translate"] .cnt').innerText();
  ok("what needs doing counts them", await n() === "2", await n());
  await page.click('#tabs [data-tab="translate"]'); await page.waitForTimeout(300);
  if(SHOTS) await page.screenshot({ path: SHOTS + "/trans-steward.png", fullPage:true });
  // every tab's label and count fit inside its box, phone and laptop
  for(const width of [412, 1280]){
    await page.setViewportSize({ width, height:900 });
    const tight = await page.evaluate(()=>{ [7, null, 39, 3, 11, 60].forEach((n, i) => { const e = document.querySelectorAll("#tabs .tab")[i].querySelector(".n"); if(n && e) e.textContent = n; });
      return [...document.querySelectorAll("#tabs .tab")].filter(t => { const r = t.getBoundingClientRect();
        return [...t.querySelectorAll(".t-ar,.t-en,.n")].some(e => { const g = document.createRange(); g.selectNodeContents(e); const b = g.getBoundingClientRect();
          return b.width && (b.left < r.left + 3 || b.right > r.right - 3); }); }).map(t => t.dataset.tab); });
    ok("tab labels fit at " + width + "px", !tight.length, tight.join());
    if(width > 640) ok("the tabs stay on one row on a laptop", await page.evaluate(()=> new Set([...document.querySelectorAll("#tabs .tab")].map(t => Math.round(t.getBoundingClientRect().top))).size === 1));
    if(SHOTS) await page.locator("#tabs").screenshot({ path: `${SHOTS}/tabs-${width}.png` });
  }
  ok("the address to send a helper", /translate\.html/.test(await page.locator("#list .tip").innerText()));
  await card(page, 0).locator('[data-k="ar"]').fill("نصف");
  await page.click('#tabs [data-tab="all"]'); await page.click("#refresh"); await page.waitForTimeout(600); await page.click('#tabs [data-tab="translate"]');
  ok("changing tab and refreshing keep what was typed", await card(page, 0).locator('[data-k="ar"]').inputValue() === "نصف");
  await card(page, 0).locator(".sm-save").click(); await page.waitForTimeout(400);
  ok("saving one counts it off, on the tab too, and takes it off the list", await n() === "1" && await page.locator("#n-translate").innerText() === "1" && await page.locator(".tr-row").count() === 1, await n());
  await page.click('[data-f="all"]'); await page.waitForTimeout(300);
  ok("a steward may change what others wrote", await page.locator(".tr-row textarea[readonly]").count() === 0);
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  await ctx.close();
});

await browser.close(); srv.close();
finish();
