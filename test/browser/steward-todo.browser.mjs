// 12-15: "What needs doing" on the steward page — live counts that tap through
// to the words, and tick themselves off when a count reaches zero.
import { ROOT, serve, launch, newPage, ok, scenario, finish } from "./lib.mjs";

const srv = await serve(ROOT);
const browser = await launch();
const STEW = { uid:"uSteward", isAnonymous:false, displayName:null, email:"steward@example.org", providerData:[{ providerId:"password" }] };
const V1 = { word:1, context:0, definition:0 };
const FS = {
  "afd_admins/uSteward": { email:"steward@example.org" },
  "afd_entries/ent_sun":  { gloss:"sun",  glossAr:"الشمس", pic:"☀️", seededAt:"2026-10-07", voices:V1 },
  "afd_entries/ent_moon": { gloss:"moon", pic:"🌕", seededAt:"2026-10-07", voices:V1 },                    // no Arabic
  "afd_entries/ent_head": { gloss:"head", glossAr:"رأس", seededAt:"2026-10-07", spellingCandidate:"ريش" },  // spelling + no voice
  "afd_entries/ent_hid":  { gloss:"barber", seededAt:"2026-10-07", hiddenAt:{ __ts: 2 } },                   // hidden: never counts
};
const counts = page => page.evaluate(()=> Object.fromEntries([...document.querySelectorAll("#todo .todo-item")]
  .map(b => [b.dataset.view, b.classList.contains("done") ? 0 : +b.querySelector(".cnt").textContent])));

for(const mode of ["bridge", "script"]){
  await scenario("what needs doing (" + mode + ")", async ()=>{
    const init = new Function(`try{ localStorage.setItem("afd_display_mode","${mode}"); }catch(_){}`);
    const { page, ctx, state } = await newPage(browser, srv.url, { fs:FS, user:STEW, init, width:412, height:1000 });
    await page.goto(srv.url + "/steward.html"); await page.waitForTimeout(1200);
    if(mode === "bridge"){
      const c = await counts(page);
      ok("counts: 1 missing Arabic, 1 spelling, 1 with no voice, no reports, nothing new — hidden words never count",
         c["todo-ar"] === 1 && c["todo-spell"] === 1 && c["todo-voice"] === 1 && c.flags === 0 && c.review === 0, JSON.stringify(c));
    }
    ok("Arabic first: the heading is in Arabic" + (mode === "script" ? " only" : ""),
       await page.evaluate(m => { const h = document.getElementById("todoTitle");
         return /ما يجب عمله/.test(h.textContent) && (m === "bridge") === /What needs doing/.test(h.textContent); }, mode));
    await page.click('#todo [data-view="todo-ar"]'); await page.waitForTimeout(300);
    const r = await page.evaluate(()=>({ rows:[...document.querySelectorAll("#list .card.word .gloss")].map(g => g.textContent),
      title: document.getElementById("title").textContent, on: document.querySelector("#todo .todo-item.on")?.dataset.view,
      tabOn: !!document.querySelector("#tabs .tab.on") }));
    ok("tapping it lists just those words, under its own heading", r.rows.length === 1 && /^moon/.test(r.rows[0]) && r.on === "todo-ar" && !r.tabOn
       && (mode === "bridge" ? /Words missing Arabic/.test(r.title) : /بلا معنى عربي/.test(r.title)), JSON.stringify(r));
    if(mode === "bridge"){
      // the spelling: confirm it from the list, and the item ticks itself off
      await page.click('#todo [data-view="todo-spell"]'); await page.waitForTimeout(300);
      page.on("dialog", d => d.accept().catch(()=>{}));
      await page.evaluate(()=> [...document.querySelectorAll("#list .card.word .actions .btn")].find(b => /Make this the word/.test(b.textContent)).click());
      await page.waitForTimeout(600);
      const after = await counts(page);
      const empty = await page.evaluate(()=> document.querySelector("#list .empty")?.textContent || "");
      ok("confirming the spelling ticks the item off and the list says it's done", after["todo-spell"] === 0 && /Nothing left here/.test(empty), JSON.stringify([after, empty]));
    }
    ok("no page errors", !state.errors.length, state.errors.join(" | "));
    await ctx.close();
  });
}

await browser.close(); srv.close();
finish();
