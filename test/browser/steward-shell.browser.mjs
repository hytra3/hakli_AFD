// The steward pages share one head, one sign-in and one look (12-30): the same
// five-item menu everywhere, the same rule about who gets in, both languages.
// And the prompts page never replaces the account someone is signed in with.
import { ROOT, serve, launch, newPage, ok, scenario, finish } from "./lib.mjs";

const srv = await serve(ROOT);
const browser = await launch();
const NAMED = { uid:"uStew", isAnonymous:false, email:"steward@example.com", providerData:[{ providerId:"password" }] };
const ADMIN = { "afd_admins/uStew": { note:"steward" } };
const bridge = ()=>{ try{ localStorage.setItem("afd_display_mode","bridge"); }catch(_){ } if(globalThis.__USER) globalThis.__USER.getIdToken = async()=>"t"; };
const awake = ()=>({ status:200, body:{ min_instances:1, now:Date.now(), off_at:Date.now()+18e5 } });
const open = async (path, o={})=>{
  const t = await newPage(browser, srv.url, { fs:ADMIN, user:NAMED, init:bridge, matcher:awake, ...o });
  await t.page.goto(srv.url + path); await t.page.waitForTimeout(1200); return t; };
const PAGES = [["/steward.html","steward.html"], ["/prompts/admin.html","admin.html"], ["/warm.html","warm.html"]];
const visible = (page, sel)=> page.evaluate(s=>{ const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; }, sel);

await scenario("the same menu on every steward page, with this page marked", async ()=>{
  const seen = [];
  for(const [path, file] of PAGES){
    const { page, state, ctx } = await open(path);
    const m = await page.evaluate(()=>({ hrefs:[...document.querySelectorAll(".menu a")].map(a=>new URL(a.href).pathname),
      text: document.querySelector(".menu").innerText, cur:[...document.querySelectorAll(".menu [aria-current=page]")].map(a=>new URL(a.href).pathname) }));
    seen.push(JSON.stringify(m.hrefs));
    ok(path + ": five items, this one current", m.hrefs.length === 5 && m.cur.length === 1 && m.cur[0].endsWith(file), JSON.stringify(m));
    ok(path + ": Arabic with English", /القاموس/.test(m.text) && /Dictionary/.test(m.text));
    ok(path + ": a steward gets the panel, not the sign-in", await visible(page, "#panel") && !(await visible(page, "#signin")));
    ok(path + ": no page errors", !state.errors.length, state.errors.join(" | "));
    await ctx.close();
  }
  ok("same items, same order, on all three", new Set(seen).size === 1, seen.join(" "));
});

await scenario("signed in, but not a steward: told so, and no panel", async ()=>{
  for(const [path] of PAGES){
    const { page, ctx } = await open(path, { fs:{} });
    const msg = await page.innerText("#authmsg");
    ok(path + ": sign-in card with the reason", await visible(page, "#signin") && !(await visible(page, "#panel")) && /steward@example\.com/.test(msg), msg);
    await ctx.close();
  }
});

await scenario("the warm page speaks Arabic, and says when it sleeps", async ()=>{
  const { page } = await open("/warm.html");
  const both = await page.innerText("#panel");
  ok("both languages: warm, with a countdown", /جاهز/.test(both) && /Warm/.test(both) && /\d+:\d\d/.test(both), both);
  await page.click(".t-switch"); await page.waitForTimeout(300);
  const ar = await page.innerText("#panel");
  ok("Arabic only after the switch", /جاهز/.test(ar) && !/[A-Za-z]{3}/.test(ar), ar);
});

await scenario("the prompts page keeps the account you are signed in with", async ()=>{
  const a = await open("/prompts/index.html", { init:()=>{} });
  ok("a signed-in steward stays signed in", (await a.page.evaluate(()=> globalThis.__currentUid())) === "uStew");
  const b = await open("/prompts/index.html", { user:undefined, init:()=>{} });
  ok("nobody signed in: a nameless session, as before", (await b.page.evaluate(()=> globalThis.__currentUid())) === "uAnon");
  ok("both can record", await visible(a.page, "#recbtn") && await visible(b.page, "#recbtn"));
});

await browser.close(); srv.close();
finish();
