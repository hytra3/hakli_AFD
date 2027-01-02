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

await scenario("the steward's list of sentences with no meaning", async ()=>{
  const { page, ctx, state } = await newPage(browser, srv.url, { fs:FS, user:STEW, init:init("bridge"), width:412, height:1400 });
  await page.goto(srv.url + "/steward.html"); await page.waitForTimeout(1500);
  const n = () => page.locator('#todo [data-view="todo-mean"] .cnt').innerText();
  ok("counts the two without one", await n() === "2", await n());
  await page.click('#todo [data-view="todo-mean"]'); await page.waitForTimeout(300);
  ok("each is ready to type in", await page.locator(".card.mean .sm-save").count() === 2);
  if(SHOTS) await page.screenshot({ path: SHOTS + "/mean-5-steward.png", fullPage:true });
  await page.locator('.card.mean [data-k="en"]').first().fill("first"); await page.locator(".card.mean .sm-save").first().click(); await page.waitForTimeout(300);
  ok("saving one counts it off and leaves the other form alone", await n() === "1" && await page.locator(".card.mean").count() === 2 && await page.locator(".sm-save").count() === 1, await n());
  const k = await page.evaluate(()=> Object.entries(globalThis.__FS).filter(([k, v]) => /recordings/.test(k) && v.meaning && v.meaning.en && v.meaning.en.text === "first").length);
  ok("saved on the recording", k === 1);
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  await ctx.close();
});

await browser.close(); srv.close();
finish();
