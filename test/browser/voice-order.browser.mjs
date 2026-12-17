// 12-16: a steward sets which voice plays first in each slot of a word card
// (afd_entries.voiceOrder). The card plays the steward's pick first, even an
// older voice beyond the first newest-first page, and the steward page moves a
// voice up or down with ▲ ▼. Order only: every voice is still there.
import { ROOT, serve, launch, newPage, ok, scenario, finish, SHOTS } from "./lib.mjs";

const srv = await serve(ROOT);
const browser = await launch();
const STEW = { uid:"uSteward", isAnonymous:false, displayName:null, email:"steward@example.org", providerData:[{ providerId:"password" }] };

// 14 public word voices on "sun", v01 oldest … v14 newest, plus two sentences.
// The card's first page is the 12 newest (v05…v14 and both sentences), so v01 isn't on it.
const T0 = Date.UTC(2026, 9, 1);
const URLS = {};
const recs = {};
const voice = (id, type, i) => {
  recs["afd_entries/ent_sun/recordings/" + id] = { recordingId:id, entryId:"ent_sun", uid:"u"+id, speakerId:"spk_"+id,
    type, viaAgent:false, consent:"public", allowPlayback:true, storagePath:`afd/u${id}/${id}.webm`, envelope:[],
    uploadedAt:{ __ts: T0 + i*60000 } };
  URLS[`afd/u${id}/${id}.webm`] = "/test/browser/fixtures/voice.wav?" + id;
};
for(let i = 1; i <= 14; i++) voice("v" + String(i).padStart(2, "0"), "word", i);
voice("s1", "context", 20); voice("s2", "context", 21);
const FS = (order) => ({
  "afd_admins/uSteward": { email:"steward@example.org" },
  "afd_entries/ent_sun": { gloss:"sun", glossAr:"الشمس", pic:"☀️", seededAt:"2026-10-07",
                           voices:{ word:14, context:2, definition:0 }, ...(order ? { voiceOrder: order } : {}) },
  ...recs,
});
const init = `try{ localStorage.setItem("afd_display_mode","bridge"); }catch(_){ }
  globalThis.__URLS = Object.fromEntries(Object.entries(${JSON.stringify(URLS)}).map(([k, v]) => [k, location.origin + v]));
  { const A = window.Audio; window.__played = [];
    window.Audio = function(u){ if(u) window.__played.push(String(u).split("?")[1]); return new A(u); }; }`;

await scenario("the card plays the steward's pick first, even an older voice", async ()=>{
  const { page, ctx, state } = await newPage(browser, srv.url, { fs:FS({ word:["v01"], context:["s1"] }), init });
  await page.goto(srv.url + "/index.html#ent_sun");
  await page.waitForSelector(".card.open .slot-word .voices-chip", { timeout:10000 }); await page.waitForTimeout(400);
  const n = await page.evaluate(()=> +document.querySelector(".slot-word .voices-chip .count").textContent);
  ok("the old voice the steward put first joins the card (10 newest words + v01)", n === 11, String(n));
  await page.evaluate(()=> { window.__played.length = 0; document.querySelector(".card.open .play").click(); });
  await page.waitForTimeout(500);
  const played = await page.evaluate(()=> window.__played.slice());
  ok("the card's play button plays the steward's pick", played[0] === "v01", JSON.stringify(played));
  await page.click(".slot-context .voices-chip");
  await page.evaluate(()=> { window.__played.length = 0; document.querySelector(".slot-context .voice-row .vr-play").click(); });
  await page.waitForTimeout(400);
  const ctxFirst = await page.evaluate(()=> window.__played[0]);
  ok("in the sentence slot, the steward's pick is on top (s1, though s2 is newer)", ctxFirst === "s1", String(ctxFirst));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  await ctx.close();
});

await scenario("with no play order, the card stays newest first", async ()=>{
  const { page, ctx, state } = await newPage(browser, srv.url, { fs:FS(null), init });
  await page.goto(srv.url + "/index.html#ent_sun");
  await page.waitForSelector(".card.open .slot-word .voices-chip", { timeout:10000 }); await page.waitForTimeout(400);
  await page.evaluate(()=> { window.__played.length = 0; document.querySelector(".card.open .play").click(); });
  await page.waitForTimeout(500);
  const played = await page.evaluate(()=> window.__played.slice());
  ok("plays the newest word voice", played[0] === "v14", JSON.stringify(played));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  await ctx.close();
});

await scenario("the steward moves a voice up, and it is saved as the play order", async ()=>{
  const { page, ctx, state } = await newPage(browser, srv.url, { fs:FS(null), user:STEW, init, width:412, height:1400 });
  await page.goto(srv.url + "/steward.html"); await page.waitForTimeout(1200);
  await page.click('#tabs .tab[data-tab="builtin"]'); await page.waitForTimeout(300);
  await page.click('#list .card.word [data-a="listen"]'); await page.waitForTimeout(600);
  const slots = await page.evaluate(()=> [...document.querySelectorAll(".vslot")].map(g => g.dataset.slot + ":" + g.querySelectorAll(".vwrap").length));
  ok("voices are grouped by slot (14 words, 2 sentences)", slots.join() === "word:14,context:2", slots.join());
  ok("the lead says it only changes the order", await page.evaluate(()=> /Play order/.test(document.querySelector(".vorder-lead").textContent)
       && /every voice stays/.test(document.querySelector(".vorder-lead").textContent)));
  const firstUp = await page.evaluate(()=> document.querySelector('.vslot[data-slot="word"] .vwrap .mvo').disabled);
  ok("the top voice can't move up", firstUp === true);
  // move the second sentence (s1, older) to the top
  await page.evaluate(()=> document.querySelectorAll('.vslot[data-slot="context"] .vwrap')[1].querySelector(".mvo").click());
  await page.waitForTimeout(500);
  const saved = await page.evaluate(()=> { const d = globalThis.__FS["afd_entries/ent_sun"]; return { o:d.voiceOrder, by:d.voiceOrderBy, at:!!d.voiceOrderAt }; });
  ok("saved: the sentence slot's order, stamped by the steward", JSON.stringify(saved.o) === JSON.stringify({ context:["s1","s2"] }) && saved.by === "uSteward" && saved.at, JSON.stringify(saved));
  const recsSame = await page.evaluate(()=> Object.keys(globalThis.__FS).filter(k => k.includes("/recordings/")).length);
  ok("every voice is still there", recsSame === 16, String(recsSame));
  const msg = await page.evaluate(()=> document.getElementById("msg").textContent);
  ok("says the order was saved", /Order saved/.test(msg), msg);
  const inline = await page.evaluate(()=> document.querySelector(".vorder-msg").textContent);
  ok("and says it right beside the arrows too", /Order saved/.test(inline), inline);
  // a refused save (rules not deployed, or not a steward) puts the order back and says so beside the arrows
  await page.evaluate(()=> { globalThis.__FS_DENY_UPDATE = true; });
  const before = await page.evaluate(()=> [...document.querySelectorAll('.vslot[data-slot="word"] .vwrap')].map(w => w.querySelector(".btn").title));
  await page.evaluate(()=> document.querySelectorAll('.vslot[data-slot="word"] .vwrap')[1].querySelector(".mvo").click());
  await page.waitForTimeout(400);
  const after = await page.evaluate(()=> ({ order:[...document.querySelectorAll('.vslot[data-slot="word"] .vwrap')].map(w => w.querySelector(".btn").title),
    msg: document.querySelector(".vorder-msg").textContent, bad: document.querySelector(".vorder-msg").classList.contains("bad") }));
  ok("a refused save puts the order back and says so beside the arrows",
     JSON.stringify(after.order) === JSON.stringify(before) && after.bad && /Not saved/.test(after.msg), JSON.stringify(after));
  await page.evaluate(()=> { globalThis.__FS_DENY_UPDATE = false; });
  const ledger = await page.evaluate(()=> Object.entries(globalThis.__FS).filter(([k]) => k.includes("/ledger/")).map(([, v]) => v.type));
  ok("a ledger line records it", ledger.includes("reorder"), JSON.stringify(ledger));
  if(SHOTS) await page.screenshot({ path: SHOTS + "/voice-order-steward.png", fullPage:true });
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  await ctx.close();
});

await browser.close(); srv.close();
finish();
