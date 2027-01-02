/* ============================================================================
   afd-steward.js — signing in to the steward's pages (12-30)
   steward.html · prompts/admin.html · warm.html

   One way in for all three: the sign-in card (AFDTools.mountSignin) until a
   steward is signed in, then the page's panel. An account is a steward when its
   own afd_admins/{uid} doc exists — the same check afd-firestore.rules makes;
   this only decides what to SHOW, the rules decide what is allowed.

     import { stewardPage } from "./afd-steward.js?v=…";
     const { app, auth, db, code, say } = stewardPage({ onReady(user){ … } });

   The page needs: #who #signout #signin #panel (and AFDTools loaded).
   ============================================================================ */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { startAppCheck } from "./afd-appcheck.js?v=b0102c";

const $ = id => document.getElementById(id);
const T = (k, v) => window.AFDTools.text(k, v);

export const code = e => (e && (e.code || e.message)) || "error";

// What to print for the signed-in account. Sign-in is shared by every page of
// the site, so a steward page can find the phone or Google account someone used
// in the dictionary. Never the account id: it means nothing to a reader.
const whoLabel = u => u.email || u.phoneNumber || u.displayName || T("tools.signedin");

// A message line that is redrawn when the language switch changes.
const said = {};
export function say(id, key, vars){ said[id] = key ? [key, vars] : null; $(id).textContent = key ? T(key, vars) : ""; }

// Why this account can't use the page, said for the account that is signed in.
function notSteward(u){
  if(!u.email) say("authmsg", "tools.notsteward.dict", { phone: u.phoneNumber ? " (" + u.phoneNumber + ")" : "" });
  else say("authmsg", "tools.notsteward.email", { email: u.email });
}

export function stewardPage({ onReady }){
  const app = initializeApp(window.AFDInstance.firebase);   // afd-instance.js
  startAppCheck(app);              // App Check (10-19)
  const auth = getAuth(app), db = getFirestore(app);
  const show = steward => { $("signin").classList.toggle("hidden", steward); $("panel").classList.toggle("hidden", !steward); };

  $("dosignin").onclick = async ()=>{
    say("authmsg", "tools.signingin");
    try{ await signInWithEmailAndPassword(auth, $("email").value.trim(), $("pass").value); }
    catch(e){ say("authmsg", "tools.signin.failed", { code: code(e) }); }
  };
  $("pass").addEventListener("keydown", e=>{ if(e.key === "Enter") $("dosignin").click(); });
  $("signout").onclick = e=>{ e.preventDefault(); signOut(auth); };

  onAuthStateChanged(auth, async user=>{
    const named = user && !user.isAnonymous;
    $("who").textContent = named ? whoLabel(user) : "";
    $("signout").classList.toggle("hidden", !named);
    if(!named){ show(false); return; }
    let steward = false;
    try{ steward = (await getDoc(doc(db, "afd_admins", user.uid))).exists(); }catch(_){}
    if(auth.currentUser !== user) return;      // signed out, or changed, meanwhile
    show(steward);
    if(steward){ say("authmsg", "tools.signin.hint"); onReady(user); }
    else notSteward(user);
  });

  window.AFDTools.onChange(()=>{
    for(const id in said) if(said[id] && $(id)) $(id).textContent = T(said[id][0], said[id][1]);
    const u = auth.currentUser;
    if(u && !u.isAnonymous) $("who").textContent = whoLabel(u);
  });
  return { app, auth, db };
}
