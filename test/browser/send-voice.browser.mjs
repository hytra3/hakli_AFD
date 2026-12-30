// Send one voice (12-30): any voice other people can hear has its own "send this
// voice"; it goes as a link to that voice, and the link opens the word with that
// voice on top. Withdrawn, hidden or erased since: the link plays nothing.
import { ROOT, serve, launch, newPage, ok, scenario, finish, SHOTS } from "./lib.mjs";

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
const urls = Object.fromEntries(["r1","r2","r3","n1"].map(i=>["afd/"+i+".webm", WAV + "#" + i]));
const init = new Function(`
  try{ if(!localStorage.getItem("afd_display_mode")) localStorage.setItem("afd_display_mode","bridge"); }catch(_){}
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
  if(SHOTS) await page.screenshot({ path:SHOTS + "/send-ask.png" });
  await page.click(".ask-no"); await page.waitForTimeout(150);
  ok("'Not now' sends nothing", (await shared(page)).length === 0);
  await page.locator(".slot-word .voice-row .vr-send").nth(1).click();
  await page.click(".ask-yes"); await page.waitForTimeout(300);
  const s = await shared(page);
  ok("the second voice's own link goes, not a file", s.length === 1 && s[0].files === 0 && s[0].url.endsWith("/index.html#ent_sun/r2"), JSON.stringify(s));
  ok("the message names the word, and nobody", /الشمس/.test(s[0].text) && /sun/.test(s[0].text) && !/spk_|u3/.test(s[0].text + s[0].url), JSON.stringify(s));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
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

await scenario("the link opens that voice, on top", async ()=>{
  const { page, state } = await open("#ent_sun/r2");
  const lab = await page.innerText(".sent-voice .sent-lab");
  ok("'This voice was sent to you', Arabic first", /^أُرسِل إليك هذا الصوت\s+This voice was sent to you$/.test(lab.trim()), lab);
  ok("above the word's own sections", await page.evaluate(()=> !!(document.querySelector(".sent-voice").compareDocumentPosition(document.querySelector(".slot-word")) & Node.DOCUMENT_POSITION_FOLLOWING)));
  await page.evaluate(()=>{ globalThis.__played = []; const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function(){ globalThis.__played.push(this.src); return p.call(this).catch(()=>{}); }; });
  await page.click(".card .play"); await page.waitForTimeout(300);
  const played = await page.evaluate(()=> globalThis.__played);
  ok("the big play button plays that voice", played.length > 0 && played[0].endsWith("#r2"), JSON.stringify(played.map(x=>x.slice(-4))));
  if(SHOTS) await page.screenshot({ path:SHOTS + "/send-open.png" });
  await page.click("#skin"); await page.waitForTimeout(900);
  ok("still there after changing the display", !!(await page.$(".sent-voice")));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
});

await scenario("taken back, hidden or erased since: nothing plays, and it says so kindly", async ()=>{
  for(const [name, x] of [["withdrawn", { consent:"withdrawn", allowPlayback:false }], ["held", { allowPlayback:false, heldAt:{ __ts:now } }], ["erased", { consent:"deleted", allowPlayback:false }]]){
    const { page, ctx } = await open("#ent_sun/r2", { fs:{ "afd_entries/ent_sun/recordings/r2": rec("r2", { uid:"u3", speakerId:"spk_u3_01", ...x }) } });
    const t = await page.innerText(".sent-gone");
    ok(name + ": not available, without saying why; the word is still there", /لم يعد هذا الصوت متاحًا/.test(t) && !/withdr|erase|hid|report/i.test(t) && !(await page.$(".sent-voice")) && !!(await page.$(".slot-word .solo-voice")), t);
    if(name === "withdrawn" && SHOTS) await page.screenshot({ path:SHOTS + "/send-gone.png" });
    await ctx.close();
  }
});

await scenario("an old link follows a voice onto the card its word was joined into", async ()=>{
  const { page } = await open("#ent_old/n0", { fs:{ "afd_entries/ent_old": { gloss:"sun", mergedInto:"ent_sun" },
    "afd_entries/ent_sun/recordings/n1": rec("n1", { refiledFrom:{ entryId:"ent_old", recordingId:"n0" }, uploadedAt:{ __ts:now-99e6 } }) } });
  ok("the voice is found under its new id", !!(await page.$(".sent-voice")) && page.url().endsWith("#ent_sun/n0"), page.url());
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
