// 2027-01-02: holding the view button switches to FEWER spoken prompts, not silence.
// In the sound view, how-to hints stop and the questions a person has to decide
// (whose voice, permission, sharing, "is it one of these?") still speak.
import { ROOT, serve, launch, newPage, ok, scenario, finish, shot } from "./lib.mjs";

const srv = await serve(ROOT);
const browser = await launch();
const ME = { uid:"uFew1", isAnonymous:false, displayName:"Salim", email:"s@example.org", providerData:[{ providerId:"phone" }] };
const KEYS = ["find_hint","add.say","add.show","add.share","add.done","add.dup","rec.who","rec.consent","rec.consent.agent","rec.finish"];
const FS = { "afd_entries/ent_water":{ gloss:"water", glossAr:"ماء", pic:"💧" }, "afd_entries/ent_camel":{ gloss:"camel", glossAr:"جمل", pic:"🐪" } };
KEYS.forEach(k => FS["afd_ui_prompts/"+k] = { status:"recorded", storagePath:"afd_ui/"+k+".webm" });
// Every clip resolves to a URL carrying its key, and Audio only notes what was played.
const init = (quiet, view="sound")=> `(()=>{ try{ localStorage.setItem("afd_display_mode","${view}"); ${quiet===null ? "" : `localStorage.setItem("afd_quiet","${quiet?1:0}");`} }catch(_){}
  globalThis.__URLS = Object.fromEntries(${JSON.stringify(KEYS)}.map(k => ["afd_ui/"+k+".webm", "/clip/"+k]));
  globalThis.__said = []; const A = window.Audio;
  window.Audio = function(u){ const a = new A(); if(/^\\/clip\\//.test(u||"")){ a.play = ()=>{ __said.push(u.slice(6)); return Promise.resolve(); }; } else if(u) a.src = u; return a; }; })()`;
const said = (page)=> page.evaluate(()=> __said.slice());
const press = async (page, sel, ms)=>{ const o = { pointerId:1, pointerType:"touch", isPrimary:true, bubbles:true };
  await page.dispatchEvent(sel, "pointerdown", o); await page.waitForTimeout(ms); await page.dispatchEvent(sel, "pointerup", o); };
const near = ()=> ({ status:200, body:{ results:[{ entryId:"ent_water", gloss:"water", distance:0.08 }], corpus_n:5 } });
const same = (a, b)=> JSON.stringify(a) === JSON.stringify(b);

await scenario("home: the hint speaks; holding the view button stops it and it stays stopped", async ()=>{
  const { page, state } = await newPage(browser, srv.url, { fs:FS, init:init(null) });
  await page.goto(srv.url + "/index.html"); await page.waitForTimeout(900);
  ok("sound view: the home hint speaks", same(await said(page), ["find_hint"]), JSON.stringify(await said(page)));
  await press(page, "#skin", 700);
  ok("holding the view button turns on fewer prompts", (await page.getAttribute("#skin", "data-quiet")) === "1" && await page.evaluate(()=> localStorage.getItem("afd_quiet")==="1"));
  await shot(page, "fewer-prompts-home");
  await page.reload(); await page.waitForTimeout(900);
  ok("next visit: no home hint", same(await said(page), []), JSON.stringify(await said(page)));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
});

for(const quiet of [false, true]) await scenario(`Add, ${quiet ? "fewer" : "all"} prompts`, async ()=>{
  const { page, state } = await newPage(browser, srv.url, { fs:FS, user:ME, init:init(quiet), matcher:near });
  await page.goto(srv.url + "/add.html"); await page.waitForTimeout(1000);
  await press(page, "#sayBtn", 1500); await page.waitForTimeout(1300);
  await page.click("#sayNext"); await page.waitForTimeout(400);
  await page.click("#showNext"); await page.waitForTimeout(500);
  await page.click("#shareBtn"); await page.waitForSelector(".afd-ask", { timeout:10000 }); await page.waitForTimeout(300);
  await page.click(".ask-no"); await page.waitForFunction(()=> !document.getElementById("done").hidden, null, { timeout:10000 }); await page.waitForTimeout(300);
  const want = quiet ? ["add.share","add.dup"] : ["add.say","add.show","add.share","add.dup","add.done"];
  ok(`${quiet ? "fewer" : "all"} prompts: ${want.join(", ")}`, same(await said(page), want), JSON.stringify(await said(page)));
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
});

for(const [agent, view, want] of [[false,"sound",["rec.who","rec.consent"]], [true,"sound",["rec.who","rec.consent.agent"]], [false,"bridge",[]]])
await scenario(`recorder, fewer prompts, ${view} view${agent ? ", someone else's voice" : ""}`, async ()=>{
  const { page, state } = await newPage(browser, srv.url, { fs:FS, init:init(true, view) });
  await page.goto(srv.url + "/recorder.html#ent_camel"); await page.waitForTimeout(1400);
  if(agent) await page.check("#agentMode");
  await page.click("#toMic"); await page.waitForSelector("#miccheck:not(.hidden)", { timeout:8000 });
  if(await page.isVisible("#startMic").catch(()=>false)){ await page.click("#startMic"); await page.waitForSelector("#toRecord:not(.hidden)", { state:"visible", timeout:10000 }); }
  await page.click("#toRecord"); await page.waitForSelector("#recorder:not(.hidden)", { timeout:8000 }); await page.waitForTimeout(700);
  await press(page, "#recBtn", 1300); await page.waitForSelector("#reviewCard:not(.hidden)", { timeout:8000 });
  await page.click("#keepBtn"); await page.waitForTimeout(600);
  ok(want.length ? `speaks ${want.join(", ")}` : "the words are on screen, so nothing speaks by itself", same(await said(page), want), JSON.stringify(await said(page)));
  ok("the 🔈 is there to hear the permission question again", await page.isVisible("#cgSay"));
  if(want.length){
    await page.evaluate(()=> openFinishStep()); await page.waitForTimeout(300);
    ok("the skippable sign-in step doesn't speak", same(await said(page), want), JSON.stringify(await said(page)));
  }
  ok("no page errors", !state.errors.length, state.errors.join(" | "));
});

await browser.close(); srv.close();
finish();
