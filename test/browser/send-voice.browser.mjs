// Send one voice (12-30): any voice other people can hear has its own "send this
// voice"; it goes as a link to that voice, and the link opens the word with that
// voice on top. Withdrawn, hidden or erased since: the link plays nothing.
import fs from "node:fs";
import { ROOT, serve, launch, newPage, strayMarks, ok, scenario, finish, SHOTS } from "./lib.mjs";

// the page's own voiceCode(), so links here are made the way the app makes them
const voiceCode = new Function(/function voiceCode\(id\)\{[\s\S]*?\n\}/.exec(fs.readFileSync(ROOT + "/afd-card.js", "utf8"))[0] + "; return voiceCode;")();

const srv = await serve(ROOT);
const browser = await launch();
const now = Date.now();
const rec = (id, x)=>({ recordingId:id, entryId:"ent_sun", type:"word", uid:"u2", speakerId:"spk_u2_01", consent:"public", allowPlayback:true,
  storagePath:"afd/"+id+".webm", envelope:[.1,.5,.9,.4,.2], durationMs:900, uploadedAt:{ __ts:now-9e6 }, createdAt:{ __ts:now-9e6 }, ...x });
const WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
const base = ()=>({
  "afd_entries/ent_sun": { gloss:"sun", glossAr:"الشمس", pic:"☀️", voices:{ word:2, context:1 } },
  "afd_entries/ent_sun/recordings/r1": rec("r1", { uploadedAt:{ __ts:now-1e6 } }),
  "afd_entries/ent_sun/recordings/r2": rec("r2", { uid:"u3", speakerId:"spk_u3_01" }),
  "afd_entries/ent_sun/recordings/r3": rec("r3", { type:"context", uid:"uF", speakerId:"spk_uF_01" }),
});
const urls = Object.fromEntries(["r1","r2","r3","n1", ...Array.from({ length:30 }, (_, i)=>"m"+i)].map(i=>["afd/"+i+".webm", WAV + "#" + i]));
const init = new Function(`
  try{ if(!localStorage.getItem("afd_display_mode")) localStorage.setItem("afd_display_mode","bridge"); }catch(_){}
  globalThis.__played = [];
  { const real = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function(){ globalThis.__played.push(this.src.split("#").pop());
      if(globalThis.__noAutoplay) return Promise.reject(new DOMException("play() failed because the user didn't interact with the document first.", "NotAllowedError"));
      setTimeout(()=> this.dispatchEvent(new Event("playing")), 20); return Promise.resolve(); }; }
  globalThis.__URLS = ${JSON.stringify(urls)}; globalThis.__shared = [];
  Object.defineProperty(navigator, "share", { value: async (d)=>{ globalThis.__shared.push({ text:d.text, url:d.url, files:(d.files||[]).length }); }, configurable:true });`);
const FATMA = { uid:"uF", isAnonymous:false, displayName:"F", email:"f@example.org", providerData:[{ providerId:"password" }] };
const open = async (hash, o={})=>{
  const t = await newPage(browser, srv.url, { fs:{ ...base(), ...(o.fs||{}) }, init, user:o.user });
  if(o.before) await t.page.addInitScript(o.before);
  await t.page.goto(srv.url + "/index.html" + hash);
  await t.page.waitForSelector(".slot-word", { timeout:10000 }); await t.page.waitForTimeout(400); return t; };
const shared = (page)=> page.evaluate(()=> globalThis.__shared);

await scenario("pick a voice, be reminded to ask, send its link", async ()=>{
  const { page, state } = await open("#ent_sun");
  await page.click(".slot-word .voices-chip"); await page.waitForTimeout(200);
  const n = await page.$$eval(".slot-word .voice-row .vr-send", b=>b.length);
  ok("both word voices can be sent", n === 2, String(n));
  await page.locator(".slot-word .voice-row .vr-send").nth(1).click();
  await page.waitForSelector(".afd-ask");
  const q = await page.innerText(".afd-ask");
  ok("asks first: have you asked the speaker? Arabic, then English", /هل استأذنت/.test(q) && /Have you asked the speaker/.test(q), q);
  const stray = await strayMarks(page);
  ok("the English question mark and full stops sit at the end of the English", !stray.length, stray.join(" | "));
  if(SHOTS) await page.screenshot({ path:SHOTS + "/send-ask.png" });
  await page.click(".ask-no"); await page.waitForTimeout(150);
  ok("'Not now' sends nothing", (await shared(page)).length === 0);
  await page.locator(".slot-word .voice-row .vr-send").nth(1).click();
  await page.click(".ask-yes"); await page.waitForTimeout(300);
  const s = await shared(page);
  ok("the second voice's own link goes, not a file", s.length === 1 && s[0].files === 0 && s[0].url.endsWith("/index.html#ent_sun/" + voiceCode("r2")), JSON.stringify(s));
  ok("the message names the word, and nobody", /الشمس/.test(s[0].text) && /sun/.test(s[0].text) && !/spk_|u3/.test(s[0].text + s[0].url), JSON.stringify(s));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  const real = voiceCode("rec_sun_ab12CD_spk_ab12CD_01_1792000000000");
  ok("a real recording id becomes a short code: no speaker code, no time", /^[0-9a-z]{6,11}$/.test(real) && real !== voiceCode("rec_sun_ab12CD_spk_ab12CD_01_1792000000001"), real);
});

await scenario("your own voice goes without the question; a private one has no send", async ()=>{
  const { page } = await open("#ent_sun", { user:FATMA });
  await page.click(".slot-context .vr-send"); await page.waitForTimeout(300);
  ok("own voice: sent at once", (await shared(page)).length === 1 && !(await page.$(".afd-ask")), JSON.stringify(await shared(page)));
  const b = await open("#ent_sun", { user:FATMA, fs:{ "afd_entries/ent_sun/recordings/r3": rec("r3", { type:"context", uid:"uF", speakerId:"spk_uF_01", consent:"withdrawn", allowPlayback:false }) } });
  ok("withdrawn: no send button", !(await b.page.locator(".slot-context .vr-send").isVisible()));
  const c = await open("#ent_sun", { user:FATMA, fs:{ "afd_entries/ent_sun/recordings/r3": rec("r3", { type:"context", uid:"uF", speakerId:"spk_uF_01", viaAgent:true }) } });
  await c.page.click(".slot-context .vr-send"); await c.page.waitForTimeout(200);
  ok("recorded for someone else: asks first", !!(await c.page.$(".afd-ask")), JSON.stringify([await shared(c.page), await c.page.innerText(".slot-context")]));
});

const LINK = "#ent_sun/" + voiceCode("r2");
const btn = (page)=> page.evaluate(()=>{ const b = document.querySelector(".sent-play"); return b && { waiting:b.classList.contains("waiting"), text:b.innerText.replace(/\s+/g," ").trim(),
  h:b.getBoundingClientRect().height, cardPlay: document.querySelector(".card > .head .play").getClientRects().length }; });
await scenario("the link opens that voice, on top, and plays it", async ()=>{
  const { page, state } = await open(LINK);
  const lab = await page.innerText(".sent-voice .sent-lab");
  ok("'This voice was sent to you', Arabic first", /^أُرسِل إليك هذا الصوت\s+This voice was sent to you$/.test(lab.trim()), lab);
  ok("above the word's own sections", await page.evaluate(()=> !!(document.querySelector(".sent-voice").compareDocumentPosition(document.querySelector(".slot-word")) & Node.DOCUMENT_POSITION_FOLLOWING)));
  let played = await page.evaluate(()=> globalThis.__played), b = await btn(page);
  ok("it plays by itself, the voice that was sent", played.length > 0 && played.every(x => x === "r2") && !b.waiting, JSON.stringify([played, b]));
  await page.click("#skin"); await page.waitForTimeout(900);
  ok("changing the display keeps it there and doesn't play it again", !!(await page.$(".sent-voice")) && (await page.evaluate(()=> globalThis.__played.length)) === played.length);
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
});

await scenario("the phone refuses sound before a tap: one big Listen button", async ()=>{
  const { page, state } = await open(LINK, { before: ()=>{ globalThis.__noAutoplay = true; } });
  let b = await btn(page);
  ok("Listen waits, large, in Arabic and English, and is the only ▶ at the top", b.waiting && b.h >= 60 && b.text === "استمع Listen" && b.cardPlay === 0, JSON.stringify(b));
  if(SHOTS) await page.screenshot({ path:SHOTS + "/send-open.png" });
  await page.evaluate(()=>{ globalThis.__noAutoplay = false; globalThis.__played = []; });
  await page.click(".sent-play"); await page.waitForTimeout(200);
  b = await btn(page);
  ok("one tap plays it, and it stops asking", (await page.evaluate(()=> globalThis.__played.join())) === "r2" && !b.waiting, JSON.stringify(b));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
});

await scenario("a link sent before 12-30's short codes (the voice's own id) still opens it", async ()=>{
  const { page } = await open("#ent_sun/r2");
  ok("the voice is there and plays", !!(await page.$(".sent-voice")) && (await page.evaluate(()=> globalThis.__played.pop())) === "r2");
});

await scenario("signed in (the page redraws the card): still offered", async ()=>{
  const { page } = await open(LINK, { user:FATMA, before: ()=>{ globalThis.__noAutoplay = true; } });
  await page.waitForTimeout(800);
  ok("still waiting after the redraw", (await btn(page)).waiting);
});

await scenario("an older voice, past the first page, is still found", async ()=>{
  const many = Object.fromEntries(Array.from({ length:30 }, (_, i)=>["afd_entries/ent_sun/recordings/m"+i, rec("m"+i, { uid:"u"+i, speakerId:"spk_"+i, uploadedAt:{ __ts:now - 1e7 - i*1e5 } })]));
  const { page } = await open("#ent_sun/" + voiceCode("m29"), { fs:many });
  ok("the last of 32 voices opens and plays", !!(await page.$(".sent-voice")) && (await page.evaluate(()=> globalThis.__played.pop())) === "m29");
});

await scenario("taken back, hidden or erased since: nothing plays, and it says so kindly", async ()=>{
  for(const [name, x] of [["withdrawn", { consent:"withdrawn", allowPlayback:false }], ["held", { allowPlayback:false, heldAt:{ __ts:now } }], ["erased", { consent:"deleted", allowPlayback:false }]]){
    const { page, ctx } = await open(LINK, { fs:{ "afd_entries/ent_sun/recordings/r2": rec("r2", { uid:"u3", speakerId:"spk_u3_01", ...x }) } });
    const t = await page.innerText(".sent-gone");
    ok(name + ": not available, without saying why; the word is still there", /لم يعد هذا الصوت متاحًا/.test(t) && !/withdr|erase|hid|report/i.test(t) && !(await page.$(".sent-voice")) && !!(await page.$(".slot-word .solo-voice")), t);
    if(name === "withdrawn" && SHOTS) await page.screenshot({ path:SHOTS + "/send-gone.png" });
    await ctx.close();
  }
});

await scenario("an old link follows a voice onto the card its word was joined into", async ()=>{
  const { page } = await open("#ent_old/" + voiceCode("n0"), { fs:{ "afd_entries/ent_old": { gloss:"sun", mergedInto:"ent_sun" },
    "afd_entries/ent_sun/recordings/n1": rec("n1", { refiledFrom:{ entryId:"ent_old", recordingId:"n0" }, uploadedAt:{ __ts:now-99e6 } }) } });
  ok("the voice is found under its new id", !!(await page.$(".sent-voice")) && page.url().endsWith("#ent_sun/" + voiceCode("n0")), page.url());
});

await scenario("'Send to a friend' sends the word's link, never an audio file", async ()=>{
  const { page, state } = await open("#ent_sun", { before: ()=> Object.defineProperty(navigator, "canShare", { value: ()=>true, configurable:true }) });
  await page.click(".shareit"); await page.waitForTimeout(300);
  await page.click(".shareit"); await page.waitForTimeout(300);
  const s = await shared(page);
  ok("a phone that can share files still sends the link, each time", s.length === 2 && s.every(x => x.files === 0 && x.url.endsWith("#ent_sun")), JSON.stringify(s));
  ok("the button keeps its name", /^أرسِلها لصديق\s+Send to a friend$/.test((await page.innerText(".shareit")).trim()), await page.innerText(".shareit"));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
});

await scenario("a plain word link is as before", async ()=>{
  const { page } = await open("#ent_sun");
  ok("no sent voice, no message", !(await page.$(".sent-voice")) && !(await page.$(".sent-gone")));
});

await browser.close(); srv.close();
finish();
