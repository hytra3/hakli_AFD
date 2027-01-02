/**
 * What a sentence means (2027-01-02) — Firestore emulator tests
 *   firebase emulators:exec --only firestore "node --test test/sentence-meaning.rules.test.mjs"
 */
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc, deleteField, serverTimestamp, setLogLevel } from "firebase/firestore";

setLogLevel("error");
let testEnv;
const rec = (db, id, e = "ent_sun") => doc(db, "afd_entries", e, "recordings", id);
const base = (over = {}) => ({
  uid: "uOwner", speakerId: "spk_o", consent: "public", allowPlayback: true, entryId: "ent_sun", type: "context",
  phase: "context", gloss: "sun", storagePath: "afd/uOwner/x.webm", capture: { sampleRate: 48000 }, ...over });
const as = (uid) => testEnv.authenticatedContext(uid).firestore();
const asAnon = () => testEnv.authenticatedContext("uAnon", { firebase: { sign_in_provider: "anonymous" } }).firestore();
const t = (by, text = "طلعت الشمس") => ({ text, by, at: serverTimestamp() });
const w = (by, list = ["طلعت", "الشمس"]) => ({ list, lang: "ar", by, at: serverTimestamp() });

before(async () => { testEnv = await initializeTestEnvironment({ projectId: "afd-dev",
  firestore: { rules: readFileSync(new URL("../afd-firestore.rules", import.meta.url), "utf8") } }); });
after(async () => { await testEnv.cleanup(); });
beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "afd_admins", "uSteward"), { email: "s@example.org" });
    await setDoc(doc(db, "afd_speakers", "spk_o"), { stewardUid: "uOwner", viaAgent: false, consent: "public" });
    await setDoc(rec(db, "s1"), base());
    await setDoc(rec(db, "s_has"), base({ meaning: { ar: { text: "قديم", by: "uWriter", at: new Date(1) } } }));
    await setDoc(rec(db, "s_priv"), base({ allowPlayback: false }));
    await setDoc(rec(db, "s_del"), base({ consent: "deleted", allowPlayback: false }));
    await setDoc(rec(db, "w1"), base({ type: "word", phase: "word" }));
  });
});

describe("filling an empty meaning", () => {
  it("anyone signed in may write Arabic, English and word by word", async () => {
    await assertSucceeds(updateDoc(rec(as("uAny"), "s1"), { "meaning.ar": t("uAny"), "meaning.en": t("uAny", "the sun rose"), "meaning.words": w("uAny") }));
  });
  it("someone else may add the English beside an Arabic they didn't write", async () => {
    await assertSucceeds(updateDoc(rec(as("uAny"), "s_has"), { "meaning.en": t("uAny", "old") }));
  });
  it("not signed in, or the prompts tool's anonymous key: no", async () => {
    await assertFails(updateDoc(rec(testEnv.unauthenticatedContext().firestore(), "s1"), { "meaning.ar": t("x") }));
    await assertFails(updateDoc(rec(asAnon(), "s1"), { "meaning.ar": t("uAnon") }));
  });
  it("not in someone else's name, nor with a made-up time", async () => {
    await assertFails(updateDoc(rec(as("uAny"), "s1"), { "meaning.ar": t("uOther") }));
    await assertFails(updateDoc(rec(as("uAny"), "s1"), { "meaning.ar": { text: "x", by: "uAny", at: new Date(5) } }));
  });
});
describe("changing a written one", () => {
  it("its writer, the uploader and a steward may", async () => {
    for(const u of ["uWriter", "uOwner", "uSteward"]) await assertSucceeds(updateDoc(rec(as(u), "s_has"), { "meaning.ar": t(u) }));
  });
  it("…and may take it away", async () => {
    await assertSucceeds(updateDoc(rec(as("uSteward"), "s_has"), { "meaning.ar": deleteField() }));
  });
  it("anyone else may not change or remove it", async () => {
    await assertFails(updateDoc(rec(as("uAny"), "s_has"), { "meaning.ar": t("uAny") }));
    await assertFails(updateDoc(rec(as("uAny"), "s_has"), { "meaning.ar": deleteField() }));
    await assertFails(updateDoc(rec(as("uAny"), "s_has"), { meaning: { en: t("uAny", "x") } }));
  });
});
describe("only a meaning, only on a sentence", () => {
  it("nothing else moves with it", async () => {
    await assertFails(updateDoc(rec(as("uSteward"), "s1"), { "meaning.ar": t("uSteward"), gloss: "moon" }));
    await assertFails(updateDoc(rec(as("uAny"), "s1"), { "meaning.ar": t("uAny"), allowPlayback: false }));
  });
  it("not on a word, nor an erased sentence", async () => {
    await assertFails(updateDoc(rec(as("uOwner"), "w1"), { "meaning.ar": t("uOwner") }));
    await assertFails(updateDoc(rec(as("uOwner"), "s_del"), { "meaning.ar": t("uOwner") }));
  });
  it("a private sentence: its uploader only", async () => {
    await assertFails(updateDoc(rec(as("uAny"), "s_priv"), { "meaning.ar": t("uAny") }));
    await assertSucceeds(updateDoc(rec(as("uOwner"), "s_priv"), { "meaning.ar": t("uOwner") }));
  });
  it("shape and size are held", async () => {
    const db = as("uAny"), up = (p) => updateDoc(rec(db, "s1"), p);
    await assertFails(up({ "meaning.ar": t("uAny", "") }));
    await assertFails(up({ "meaning.ar": t("uAny", "x".repeat(301)) }));
    await assertFails(up({ "meaning.fr": t("uAny") }));
    await assertFails(up({ "meaning.ar": { ...t("uAny"), extra: 1 } }));
    await assertFails(up({ "meaning.words": w("uAny", []) }));
    await assertFails(up({ "meaning.words": w("uAny", Array(41).fill("x")) }));
    await assertFails(up({ "meaning.words": { ...w("uAny"), lang: "fr" } }));
    await assertFails(up({ meaning: "hello" }));
  });
});
describe("a steward moving a sentence to another card", () => {
  const copy = (over) => ({ uid: "uOwner", speakerId: "spk_o", consent: "public", allowPlayback: true, entryId: "ent_moon",
    recordingId: "c1", type: "context", gloss: "sun", storagePath: "afd/uOwner/x.webm",
    refiledFrom: { entryId: "ent_sun", recordingId: "s_has" }, refiledBy: "uSteward", refiledAt: serverTimestamp(), ...over });
  const m = { ar: { text: "قديم", by: "uWriter", at: new Date(1) } };
  it("its meaning goes along, unchanged", async () => {
    await assertSucceeds(setDoc(rec(as("uSteward"), "c1", "ent_moon"), copy({ meaning: m })));
  });
  it("it can't be dropped or rewritten on the way", async () => {
    await assertFails(setDoc(rec(as("uSteward"), "c1", "ent_moon"), copy({})));
    await assertFails(setDoc(rec(as("uSteward"), "c1", "ent_moon"), copy({ meaning: { ar: { ...m.ar, text: "x" } } })));
  });
});
