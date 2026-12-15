// 12-15: a built-in (seeded) word can be hidden like any card (D-A). The steward
// page lists the seeds under Built-in with Hide / Show again, and a hidden seed
// leaves the dictionary's browse list. Motivating case: "barber" has no Hakli word.
import { ROOT, serve, launch, newPage, ok, scenario, finish } from "./lib.mjs";

const srv = await serve(ROOT);
const browser = await launch();
const AUTO = ()=>{ try{ localStorage.setItem("afd_display_mode","bridge"); }catch(_){ } };
const STEW = { uid:"uSteward", isAnonymous:false, displayName:null, email:"steward@example.org", providerData:[{ providerId:"password" }] };
const FS = {
  "afd_admins/uSteward": { email:"steward@example.org" },
  "afd_entries/ent_sun":  { gloss:"sun",  glossAr:"الشمس", pic:"☀️", seededAt:"2026-10-07" },
  "afd_entries/ent_moon": { gloss:"moon", glossAr:"القمر", pic:"🌕", seededAt:"2026-10-07" },
  "afd_entries/ent_u_a":  { source:"user", createdBy:"uX", gloss:"valley", createdAt:{ __ts: 1 } },
};

await scenario("the steward hides a built-in word", async ()=>{
  const { page, ctx, state } = await newPage(browser, srv.url, { fs:FS, user:STEW, init:AUTO, width:640, height:1200 });
  page.on("dialog", d => d.accept().catch(()=>{}));
  await page.goto(srv.url + "/steward.html"); await page.waitForTimeout(1200);
  const counts = await page.evaluate(()=>({ review: document.getElementById("n-review").textContent,
    all: document.getElementById("n-all").textContent, builtin: document.getElementById("n-builtin").textContent }));
  ok("seeds don't wait for review and aren't under All; they have their own tab",
     counts.review === "1" && counts.all === "1" && counts.builtin === "2", JSON.stringify(counts));
  await page.click('.tab[data-tab="builtin"]'); await page.waitForTimeout(300);
  const rows = await page.evaluate(()=> [...document.querySelectorAll("#list .card.word")].map(c => ({
    gloss: c.querySelector(".gloss").textContent, acts: [...c.querySelectorAll(".actions .btn")].map(b => b.textContent),
    isNew: !!c.querySelector(".badge.new") })));
  ok("built-in words listed A–Z, with Hide and no 'Looks fine' or 'new'",
     rows.length === 2 && /^moon/.test(rows[0].gloss) && /^sun/.test(rows[1].gloss)
     && rows.every(r => r.acts.some(a => /Hide word/.test(a)) && !r.acts.some(a => /Looks fine/.test(a)) && !r.isNew), JSON.stringify(rows));
  await page.evaluate(()=> [...document.querySelectorAll("#list .card.word")].find(c => /^moon/.test(c.querySelector(".gloss").textContent))
    .querySelector(".actions .btn.danger").click());
  await page.waitForTimeout(500);
  const after = await page.evaluate(()=>({ moon: globalThis.__FS["afd_entries/ent_moon"], hidden: document.getElementById("n-hidden").textContent }));
  ok("Hide writes hiddenAt on the seed and it shows under Hidden, without reviewedAt",
     !!after.moon.hiddenAt && !after.moon.reviewedAt && after.hidden === "1", JSON.stringify(after));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  await ctx.close();
});

await scenario("a hidden built-in word leaves the dictionary list", async ()=>{
  const fs = { ...FS, "afd_entries/ent_moon": { ...FS["afd_entries/ent_moon"], hiddenAt:{ __ts: 2 } } };
  const { page, ctx, state } = await newPage(browser, srv.url, { fs, init:AUTO });
  await page.goto(srv.url + "/index.html");
  await page.waitForFunction(()=> document.querySelectorAll("#results > .card").length > 3, null, { timeout:15000 });
  await page.waitForTimeout(400);
  const r = await page.evaluate(()=>({ ids: [...document.querySelectorAll("#results [data-entry]")].map(e => e.dataset.entry),
    seeds: (window.AFDWords||[]).length }));
  ok("moon is gone, sun is still there", !r.ids.includes("ent_moon") && r.ids.includes("ent_sun"), JSON.stringify(r.ids.slice(0, 5)));
  ok("every other seed is still listed", r.ids.filter(id => id !== "ent_u_a").length === r.seeds - 1, JSON.stringify({ n: r.ids.length, seeds: r.seeds }));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  await ctx.close();
});

await scenario("the recorder's word-by-word walk skips a hidden built-in word", async ()=>{
  const fs = { ...FS, "afd_entries/ent_moon": { ...FS["afd_entries/ent_moon"], hiddenAt:{ __ts: 2 } } };
  const { page, ctx, state } = await newPage(browser, srv.url, { fs, init:AUTO });
  await page.goto(srv.url + "/recorder.html");
  await page.waitForFunction(()=> window.AFDHiddenSeeds && window.AFDHiddenSeeds.size > 0, null, { timeout:8000 });
  const r = await page.evaluate(()=>{ const ids = window.AFDWords.slice(0, 3).map(w => w.id);
    return { ids, fwd: stepFrom(0, 1), back: stepFrom(2, -1), last: stepFrom(window.AFDWords.length - 1, 1) }; });
  ok("sun → mountain and back, over the hidden moon", r.ids.join() === "sun,moon,mountain" && r.fwd === 2 && r.back === 0, JSON.stringify(r));
  ok("wrapping past the end still lands on sun", r.last === 0, JSON.stringify(r));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
  await ctx.close();
});

await browser.close(); srv.close();
finish();
