/**
 * Steward play order (12-16) — Firestore emulator tests
 * ============================================================================
 * In each of a word card's three voice slots a steward may say which voice
 * plays first: afd_entries/{id}.voiceOrder = { word, context, say } (lists of
 * recording ids), stamped voiceOrderBy / voiceOrderAt. A display preference
 * only. Contributors (even the word's creator) and anonymous sessions can't
 * set it, it can't ride along with any other field, and the recordings
 * themselves are never touched.
 *
 *     firebase emulators:exec --only firestore "node --test test/voice-order.rules.test.mjs"
 * ============================================================================
 */
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc, serverTimestamp, setLogLevel } from "firebase/firestore";

setLogLevel("error");
let testEnv;

const entry = (db, id = "ent_sun") => doc(db, "afd_entries", id);
const asStew    = () => testEnv.authenticatedContext("uStew").firestore();
const asCreator = () => testEnv.authenticatedContext("uMaker").firestore();
const asOther   = () => testEnv.authenticatedContext("uOther").firestore();
const asAnon    = () => testEnv.authenticatedContext("uAnon", { firebase: { sign_in_provider: "anonymous" } }).firestore();
const order = (by, over = {}) => ({ voiceOrder: { word: ["w2", "w1"] }, voiceOrderBy: by, voiceOrderAt: serverTimestamp(), ...over });

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "afd-dev",
    firestore: { rules: readFileSync(new URL("../afd-firestore.rules", import.meta.url), "utf8") },
  });
});
after(async () => { await testEnv.cleanup(); });
beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "afd_admins", "uStew"), { at: 1 });
    await setDoc(entry(db), { gloss: "sun", seededAt: "2026-10-07" });
    await setDoc(entry(db, "ent_mine"), { gloss: "fish", source: "user", createdBy: "uMaker", createdAt: 1 });
    await setDoc(entry(db, "ent_gone"), { gloss: "rock", source: "user", createdBy: "uMaker", createdAt: 1, removedAt: 2 });
  });
});

describe("a steward sets the play order", () => {
  it("on a built-in word", async () => {
    await assertSucceeds(updateDoc(entry(asStew()), order("uStew")));
  });
  it("on a contributed word", async () => {
    await assertSucceeds(updateDoc(entry(asStew(), "ent_mine"), order("uStew")));
  });
  it("for all three slots at once", async () => {
    await assertSucceeds(updateDoc(entry(asStew()),
      order("uStew", { voiceOrder: { word: ["w1"], context: ["s2", "s1"], say: ["n1", "m1"] } })));
  });
  it("and changes it again", async () => {
    await assertSucceeds(updateDoc(entry(asStew()), order("uStew")));
    await assertSucceeds(updateDoc(entry(asStew()), order("uStew", { voiceOrder: { word: ["w1", "w2"] } })));
  });
});

describe("only a steward, only the order", () => {
  it("the word's creator can't", async () => {
    await assertFails(updateDoc(entry(asCreator(), "ent_mine"), order("uMaker")));
  });
  it("another contributor can't", async () => {
    await assertFails(updateDoc(entry(asOther()), order("uOther")));
  });
  it("an anonymous session can't", async () => {
    await assertFails(updateDoc(entry(asAnon()), order("uAnon")));
  });
  it("not stamped as someone else", async () => {
    await assertFails(updateDoc(entry(asStew()), order("uOther")));
  });
  it("not without the time stamp", async () => {
    await assertFails(updateDoc(entry(asStew()), { voiceOrder: { word: ["w1"] }, voiceOrderBy: "uStew" }));
  });
  it("no other slot name", async () => {
    await assertFails(updateDoc(entry(asStew()), order("uStew", { voiceOrder: { best: ["w1"] } })));
  });
  it("a slot is a list", async () => {
    await assertFails(updateDoc(entry(asStew()), order("uStew", { voiceOrder: { word: "w1" } })));
  });
  it("nothing else rides along", async () => {
    await assertFails(updateDoc(entry(asStew()), order("uStew", { gloss: "moon" })));
  });
  it("not on a removed word", async () => {
    await assertFails(updateDoc(entry(asStew(), "ent_gone"), order("uStew")));
  });
});
