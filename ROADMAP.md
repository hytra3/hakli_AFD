# AFD — Roadmap & TODO

The running list of what's shipped, what's next, and the context behind each item,
so nothing lives only in chat scrollback. Grouped by kind, roughly in priority order
within each group.

---

## ✅ Shipped (recent)

- **Burst-count robustness — one rep is a valid take, not a failed one (11-15)** —
  decision #5 (`claude/decisions-resolved-2026-11-12.md`): the second rep is
  encouraged, never required. The 11-11 change already made Keep non-blocking in the
  UI (`bursts<2` is an amber nudge on a still-green verdict). This closes the last
  place the two-rep requirement still lived: the `qc.passed` flag a take carries into
  storage. It was computed as `sampleRate≥44100 && bursts≥2 && !clipped` for a word,
  so a valid single or **miscounted** rep was durably stamped `passed:false`. The
  burst counter is a fragile energy-VAD estimate — two reps said close together merge
  into one, a breath or a long rep splits one into two — so gating a durable flag on
  the exact count was the defect. `passed` now means a **usable** recording (rate,
  level, speech present), the same test for every slot, independent of rep count; the
  take files as valid on its line. The two-rep judgement stays available and un-gated
  in `qc.bursts`/`qc.burstBalance` — the signal `scripts/find-misfiled.mjs` reads and
  that future rep-calibration uses — and the steward refile op (#6) remains the manual
  backstop for an actual misfile. Client-only (`recorder.html`, `add.html` qc block);
  no rules change (the recording rules allowlist `qc` but don't validate its inner
  fields); the server VAD already accepts one rep (`test_functions.py`, 11-11). No
  reader consumes `passed` today, so no runtime behaviour changes — this corrects what
  the durable record says about a one-rep take.
  Also flipped the QC verdict copy so a single rep reads as *accepted*, not warned:
  in Add the one-rep verdict is now a green "ok" carrying the "one time is enough —
  say it again for a stronger record" nudge, so Continue is the primary action and
  Record-again is offered, not pushed; in the recorder the "Repetitions heard" row
  now passes on one **or** two reps (only no reps / a miscounted >2 stay an amber
  nudge). The prompt for two and the nudge wording are unchanged — the ask stays.

- **A view-mode switch keeps the open word open (11-01)** — from Marty in Dhofar:
  switching Arabic · English ↔ Arabic with a word open folded it, because the list
  is redrawn in the new mode. `reskinView` now notes which cards were open, redraws,
  reopens them without playing (`el._afdOpen`, set in `entryCard`), and scrolls so
  the first one sits where it was (within a few pixels: the cards above settle a
  moment later). A card still waiting in a later batch is put on the page first.
  Search results keep their old behaviour otherwise (the lead autoplays as before).
  Test: `reskin-open.browser.mjs`.

- **Help page (10-16)** — `help.html`: the six how-to clips (tiles → `howto.html#<id>`),
  the welcome tour, "Who can hear my voice?" (four questions: who hears, "Only you can
  hear this", Withdraw / Restore / Erase, whether your name shows), and "Ask a person"
  on WhatsApp. Reached from the dictionary's ☰ menu (everyone, below a divider) and
  from "Help" in the account menu (index and recorder). **"Ask a person" is hidden**
  until a local Hakli speaker agrees to help: set it in `afd-instance.js`,
  `help: { contact: { name:{ ar, en }, whatsapp:"968…" } }` (digits, with country code);
  the button opens WhatsApp with a ready message. Strings `help.*` at the end of review
  group A11 (A11.115–132). Test: `help.browser.mjs`.
- **Recorder: a new word starts on the Word tab; the share box applies to what's
  uploaded (10-16)** — from the first Dhofar speaker. Her word for "sun" was filed as a
  MEANING (`scripts/word-voices.mjs sun`: a 3.6 s, 2-burst "meaning"): the recorder
  kept the last word's tab, so the next word opened on Meaning. `renderPrompt` now
  resets to Word when the word changes; a link naming a slot (`#ent_x|context`) still
  holds that slot for that word. And "Let other people listen" on step 1 is now the
  speaker's switch for everything they've recorded: ticking asks "also let others
  listen to the recordings you've already uploaded?" and shares them all (the card
  first; erased ones never return); unticking asks to hide them all (a self-speaker
  needs no proof; for someone else's voice it opens the spoken-withdrawal flow).
  Cancel keeps the box for new takes only. Also: a known contributor's name wraps to
  two lines instead of "Fatma Almash…". Tests: `word-tab`, `share-switch`.
  `scripts/word-voices.mjs` — every recording on one word, any state, with slot,
  length and speech bursts.
  `scripts/refile-take.mjs <recordingId> word [--apply]` — the steward's correction
  for a take on the wrong tab: changes only its slot (type/phase), stamps
  refiledFrom/At/By; look-only without --apply. Phones can't (the rules fix a slot at
  upload). Ask the speaker first.
  `scripts/find-misfiled.mjs --email <addr> [--apply] [--skip id,id]` — the same
  correction for all of one speaker's takes at once: flags sentence/meaning takes that
  are 2 bursts, ≤ 4.5 s, on a word they have no word take for; look-only without
  --apply. A guess from the audio's shape — listen first.

- **Two fixes from the first Dhofar speaker (10-16)** — "Edit how you appear" in the
  dictionary's account menu (`recorder.html#profile`) now stays on step 1 at the "How
  you appear" card; for a returning speaker the recorder's fast path used to skip to
  step 3 with the card hidden behind it. And a contributor's own photo now fills its
  avatar circle: a `<button>`'s default padding let the avatar colour show as a ring
  around the picture. Test: `profile-avatar.browser.mjs`.

- **Word arrows in the recorder (10-15)** — ← → beside the word counter in
  recording mode, to step past a word without recording it and without the
  "speaker doesn't know this word" mark a skip saves. Off mid-take and while a
  take waits for Keep / Record again; hidden on steps 1–2 and in listening mode
  (which has its own Previous / Next row). Arrows follow the existing
  "Next word →" convention. Test: recorder.browser.mjs.

- **Resin dots on every wait (10-15)** — `AFDCore.dotsHTML()` (inline) /
  `dotsHTML(true)` (centred block), one look on every page, so a wait is visible
  to someone who can't read "Saving…". Now on: a spoken search (matcher, then
  until the first card is drawn — the lead card shows as soon as it's built);
  opening a word by link; the recorder's word card (first load, and over the
  faded old card on Next word); consent / withdrawal proof saves, profile save,
  upload progress; add.html "checking" after a take, "Sharing…", and every
  sign-in button (phone, code, email, sign-up, email link); the steward list and
  its voices; the prompts tool while it signs in and loads; the admin queue.
  Left as is: quick single writes on a card (tags, spelling, consent) and the
  welcome page (text works first, audio arrives). Tests: search scenario L,
  `test/browser/waits.browser.mjs`.

- **Typed search: ⌨ beside the mic (10-15; option A of three, chosen 10-15)** —
  the round ⌨ "اكتب" mirrors the + on the mic's other side, over the whole list
  only (the back control owns that spot over a word or results) and never in
  sound mode. It opens a box in the hint's place; each keystroke narrows the list
  already loaded (nothing leaves the phone), matching any spelling, the Arabic or
  the English, all folded by `AFDCore.spellingKey`. "Matches: n" under the box;
  nothing found links to Add a word. ×, Escape, Home, the mic or leaving the list
  close it; a display-mode change keeps it (sound mode closes it). The mic stays
  the way in. Rejected: a filter box atop the list (scrolls away, reads as the
  primary way in) and a view-menu item (readers wouldn't find it).
  Strings `find.type*` are A1.25–A1.30. Test: `test/browser/typed.browser.mjs`.
- **Sound mode keeps the word's picture in the box (10-15)** — an open card used
  to swap its picture for a voice's waveform (and, with no word voice, borrowed a
  sentence's), so a word looked different by tier and open/closed. The picture is
  the constant anchor now; voice shapes stay in their rows.

- **Spellings: the word written in Arabic letters (10-15; decided 10-15, don't
  relitigate)** — asked for by a user. Each word card can carry the Hakli word
  spelled in Arabic letters, beside the Arabic and English translations.
  Decisions: **per card, not per voice** (a literate helper can spell a word for
  an elder who doesn't write); **any number per card, each attributed, none
  canonical** — there is no standard orthography, so no ranking and no
  "approved" flag, the same footing as voices; **a mutable label**, not a
  recording (its writer may change or remove it; a steward may hide it, never
  edit it); **optional** everywhere; **tagged `qhk-Arab`** (instance code +
  script, from `AFDInstance.spelling`), kept apart from the Arabic gloss (`ar`).
  Stored at `afd_entries/{id}/spellings/{writerUid}` — one per writer, the doc id
  is the writer, so attribution can't be forged and a retry can't double up.
  The card shows the spellings as the **headword** (first, larger, heavier), the
  translations under them; never shown in sound mode. **Bold always means Hakli
  (11-08, decided in Dhofar):** the spelling is bold amber (`--resin`, header and
  open card), and in script mode the Arabic translation is ALWAYS the small grey
  line — with or without a spelling. Before, a card with no spelling put its
  Arabic translation in the big spot, so the big Arabic-script word was Hakli on
  some cards and Arabic on others (Marty, sun vs half moon). Options A colour-only
  and B a خكلي tag were rendered and passed over. An open
  card lists every spelling (oldest first — an order, not a ranking), with
  "written by" for known contributors, "Write it in Hakli" / "Change my
  spelling" for a signed-in person, and Hide / Show again for a steward.
  add.html has a fifth "show it" tile, **Write it in Hakli**. The list reads all
  spellings in ONE collection-group query (`primeAllSpellings`). Each spelling
  stores a **`searchKey`** (`AFDCore.spellingKey`: harakat, tatweel, the alef
  family, ى/ي, ة/ه, ؤ/و, ئ/ي, lone hamza folded; sound-bearing letters like ڛ
  kept) for **forgiving typed search** (built: see ⌨ above). Speak-to-find stays the spine;
  spellings never drive sort order. Export: the community backup keeps every
  spelling (writer, hidden ones); an archive deposit carries visible ones without
  writer uids. **Deploy rules first** (`firebase deploy --only firestore:rules`),
  then publish. Tests: `test/spellings.rules.test.mjs` (emulator),
  `test/spellings.unit.test.mjs`, `test/browser/spelling.browser.mjs`.

- **The dictionary opens in 2 requests, not 92 (10-15)** — `renderBrowse` reads every
  word card in ONE `getDocs(afd_entries)` and hands each card its doc (`entryCard`
  takes `res.meta`), and each card's 🔊💬📖 counts come from the card's own `voices`
  field (`primeCounts`) instead of a recordings query per word. `voices` is kept by a
  new Cloud Function, **`afd-voice-counts`** (`voice_counts/main.py`): it fires on any
  write under `afd_entries/{id}/recordings/{rid}` and RECOUNTS that word
  (allowPlayback only) — upload, withdraw, restore, erase, purge — so it can't drift.
  Server-only field (clients can't write it; no rule change). A word without
  `voices` still counts itself, so the app works before the deploy (48 requests
  then). Deploy: `bash scripts/deploy-voice-counts.sh`, then once
  `node scripts/backfill-voice-counts.mjs`. Tests: `VoiceCounts` in
  `test/test_functions.py`.
- **Arabic-edits window: 24 hours (was 8)** — speakers in Dhofar and the steward in
  Utah are 10 hours apart. Key `win.open.8h` kept (review numbers).

- **Emoji picker in Edit word (10-14)** — built on `data/concept-emoji.json`: one emoji
  per concept on the comparison lists (240 concepts, 169 picturable; 68 of the 100 on
  Leipzig-Jakarta), grouped by Concepticon's semantic fields in the order the
  Leipzig-Jakarta list meets them. On top, "For this word" (from the word's linked
  concept, else its English matched to a concept). First tab: "Not in the dictionary
  yet" — list concepts no word card covers (a nudge for what to collect next). Second:
  **Dhofar**, the dictionary's own group (`custom` in the same file — camel, date palm,
  khareef mist, dhow, frankincense, khanjar…; add freely). The text box stays for
  anything else. Concepts that can't be pictured (I, this, not, who) map to null and
  keep the identicon. Field tab names have Arabic in the data file, so the review list
  isn't touched by them.

- **Waiting dots + one fallback picture (10-14)** — the list's bouncing dots now also
  show under a card while it opens and on a play button while its voice loads (after a
  250 ms beat, so fast answers don't flicker). A word with no emoji or photo shows the
  identicon in every tier — the Arabic-only tier used to put the word itself in the
  box, which overflowed on long words. Test: `loading.browser.mjs` (harness gained
  `__FS_DELAY` to simulate a slow connection).

- **More of the list on a phone (10-14)** — on a 412px-wide phone, whole words on
  screen while scrolling went from 4 to 7.
  - The mic panel folds into one slim row (small mic, hint beside it, the + still there)
    once the list scrolls, and opens again at the top (`body.compact`, set on scroll,
    with a short lock so it can't flicker).
  - The "3 / 47 with a voice" meter moved into the panel's foot (`body.browsing`); folded,
    it's a thin line.
  - The "Add a word" tile atop the list is gone — the panel's + does the same and stays
    on screen.
  - List cards are tighter: 52px picture, 44px play, Arabic beside the English, ~72px a
    card (was ~92). The best-match card keeps its size. Test: `layout.browser.mjs`.

- **Word card: "+ Add a recording" + Edit word (10-14)** — punch list items 2 and 3.
  - THE WORD now has its own "+ Add a recording" under it, like sentence and meaning
    (it goes to the recorder on that word). The big "Say it yourself" button below the
    slots is gone (a duplicate); a word with no voice now nudges "+ Add a recording".
  - The sticky hold-and-speak panel is rounded at the bottom (card radius) and its side
    buttons sit in from the edges.
  - **Edit word** (✏️, beside Tags): English, Arabic and emoji. A steward on any word,
    seeded ones included; a contributor on their own word. Writes `gloss`, `glossAr`,
    `glosses`, `pic` + `editedAt`/`editedBy`; rules allow only those fields
    (`faceEditOK`). `seed-entries.mjs` now leaves an edited word's text and emoji alone.
    Photos aren't edited here yet (a steward can still take one down). **Deploy the
    Firestore rules before publishing**, or saving an edit fails. Tests: 8 new cases in
    `test/entries.rules.test.mjs` (emulator), `test/browser/edit-word.browser.mjs`,
    `test/browser/card-add.browser.mjs`.

- **Private voices say so (10-14)** — first real speaker session: takes uploaded with
  "Let other people listen" unticked were invisible to everyone else, and their owner
  saw only a greyed row with "Restore" (wrong word for something never shared). Now an
  owner's hidden take says **"Only you can hear this"** on its own line; a take that was
  private from the start offers **"Let others listen"**, one withdrawn after sharing
  still offers Restore. Same consent write as before (`setConsent`), no rule change.
  Test: `test/browser/private-voice.browser.mjs`.
  - `scripts/find-hidden-voices.mjs` — read-only admin list of every take others can't
    hear, newest first, with the reason (never-shared / card-closed / withdrawn) and a
    link to the word. `--days N`, `--speaker spk_…`, `--who` (contributor emails).
    The steward page still can't see private takes — by design in the rules.
  - **"Let other people listen" now starts ticked** on add.html and in the recorder
    (incl. "switch speaker"). Archive deposit and ML training stay opt-in. A returning
    speaker's saved choice still wins. Steward page stays blind to private takes (decided).
  - **Recorder session list hides "skipped" rows** — "Speaker doesn't know this word" taps
    stay saved and still go in the export; they just no longer bury the real takes.

- **"Add a word" — say it, show it, share it (10-07)** — `add.html`, the page the
  WhatsApp link opens. The 45 seed words are examples; the community adds the rest.
  One word at a time: hold to say it (twice), optionally show it (photo / emoji /
  spoken meaning / Arabic), then the three permissions and **one sign-in at the
  end**, once there's something worth keeping. Everything is a draft on the phone
  (IndexedDB) until then, so a sign-in detour or a closed tab loses nothing, and
  sharing resumes where it stopped. Always the person's own voice (viaAgent false);
  proxies, speaker details and spoken consent stay in the full recorder.
  - The index "add a word" tile and "none of these" now go here (they used to mint
    an empty identicon entry up front, behind a Google sign-in).
  - Upload code moved to `afd-upload.js`, shared by both pages, so they can't drift.
  - Rules: an entry may carry `pic` (emoji) and `image` (only the creator's own
    `afd_pics/{uid}/{entryId}.jpg` public URL). Photos: public read, owner
    write-once JPEG ≤ 2 MB, steward-only delete. **Deploy firestore + storage
    rules before linking people to it**, or sharing a word with a picture fails.
  - Open: in-app browsers (WhatsApp on some phones) may refuse Google sign-in — the
    page then shows "open in Chrome/Safari", and email sign-in still works. Test on
    a real Android + iPhone from a WhatsApp message. If it bites, next step is
    email-link (passwordless) sign-in.
  - **Remove my word + tags (10-07).** Under an open card, the creator of a contributed
    word can remove it while every voice on it is theirs (erases their voices, sets
    `removedAt`; hidden at once, purged later). Free-text **tags** (a dialect, "Mehri",
    "loanword"…) can be set by the word's creator or by a steward on any word — labels,
    not a verdict: tagged words stay in the dictionary. Tags show in the text tiers only.
    An account may now read its OWN `afd_admins` doc so the app can show steward controls.
  - Next, if wanted: a dictionary filter by tag. ("Flag this word" for anyone + a steward
    queue: built 10-26 — see *Reports, holds and steward notes* below.)
  - **✅ Steward review view (10-07) — `steward.html`.** Not linked from the app (like
    `prompts/admin.html`); the steward signs in with the steward account. Lists
    contributed words newest first under *To review / Hidden / All*, with picture,
    meanings, tags, creator (uid prefix), a link to open it, and its public voices to
    play. Actions, each one narrow write the rules allow a steward on a contributed
    word only: **Looks fine** (`reviewedAt`), **Hide word / Show again** (`hiddenAt` —
    reversible; the dictionary, search and old links treat it like a removed word),
    **Take down photo** (clears `image`, then deletes `afd_pics/{createdBy}/{id}.jpg`)
    and **Remove emoji** (clears `pic`). Acting on a word also marks it reviewed. No
    voice is touched — withdrawing stays the speaker's. Tests: 15 new cases in
    `test/entries.rules.test.mjs`. **Deploy the Firestore rules before using it.**
    Erasing every voice on a contributed word still lets the daily purge reap it (and
    its photo) after 24h. (Reports feeding a steward queue: built 10-26, below.)

- **Contributed words list once they can be heard (10-07).** In the dictionary, a
  word added by a contributor shows to everyone else only once it has at least one
  public voice (word, sentence or meaning); its creator always sees it, to share or
  remove it. Seeded words always show. Stops blank leftovers of the old "add a word"
  tile, and words whose only voice is private, appearing as empty tiles. Direct
  links still open the word. `entryCounts` is memoised for 15 s so this adds no
  read. Also: `find.html` is back as a forwarder to `index.html` (old links 404'd).

- **Lowering the contribution bar (10-07)** — five pieces:
  1. *Share the voice itself* (replaced by a link, see "Send one voice", 2026-12-30). "Share this word" attaches the first public voice as a
     small WAV (re-encoded on the phone; iPhones can't play .webm), so it plays inside
     WhatsApp; add.html's done screen shares the person's own take. Prepared when the
     card opens (Safari only shares in direct answer to a tap). Needs `cors.json`
     applied to the bucket (now lists https://hakli.app); falls back to the link.
  2. *Phone-number and email-link sign-in* on add.html, beside Google and email +
     password. The phone code is typed on the page, so it works inside WhatsApp's own
     browser. Email link: the draft lives in the browser it was made in, so the note
     says to come back there if the email app opens the link elsewhere.
  3. *Import a WhatsApp voice note* (recorder, "recording someone else" only): decoded
     on the phone to 16 kHz mono WAV, reviewed like a live take, kept with
     `source:"voicenote"`. Rules accept a sub-44.1 kHz take only with that flag and
     `viaAgent`; `.wav` paths are allowed (purge, revoke, audit, backfill updated).
     Research can filter `source == "voicenote"`.
  4. *Ask someone for these words* — the "Needs a voice" view shares five unvoiced
     words at random, each with its link.
  5. *Your voice mattered* — on a word you've said, the open card says how many other
     people said it too (or, on your own word nobody else has said, nudges a share);
     a collapsed card shows "+n 🔊" for voices added since you last opened it on this
     phone (localStorage only; nothing tracked or sent).

- **Shared core** — `afd-core.js` (entry identity, display tiers, the one mic-capture
  protocol) and `afd-words.js` (the 40-entry wordlist). Both `index.html` and
  `find.html` load them; `seed-entries.mjs` reads the wordlist from `afd-words.js`.
- **Dictionary surface** — `dictionary.html`: scrolling list of every entry, live
  per-type counts from Firestore, display-tier aware. Card opens the entry in find;
  chips deep-link to the recorder to add.
- **Entry drill-down** — `find.html#ent_xxx` renders a chosen entry's full card
  (voices, sentence/meaning slots, playback) with no search.
- **Consent loop, end to end** — Withdraw/Restore (reversible hide), Erase (two-tap →
  `consent:"deleted"`), and the scheduled **purge** Cloud Function that actually
  deletes the bytes 24h after erasure. Daily Cloud Scheduler tick.
- **Recorder** — returning-speaker fast path (skip setup when signed in + speaker
  saved), wordless "sound" tier (English hidden, icon buttons, dot cue), find icon
  back to the dictionary, type-aware "how others said it", visible build stamp.
- **Field-readiness pass (09-22)** — for sessions with patchy or no signal:
  - *Per-take consent snapshot.* Each kept take now stores its speaker (code, agent
    flag, consent) on the device. A take that uploads later uploads under **its own**
    speaker's consent, not whoever is in the form at retry time (previously a
    deferred upload in a multi-speaker session took the *current* speaker's
    `publicPlayback` — a consent leak). Older takes without a snapshot upload only
    if the form still names their speaker; otherwise they stay on the phone.
  - *Withdrawal wins over new takes.* `uploadClip` reads the speaker card first: a
    withdrawn/erased card is never flipped back to public by a new or late take (it
    arrives hidden; restore stays the roster's deliberate "share again"). A card
    owned by another account refuses the upload. `masked` is set only on card create.
  - *Retry-safe uploads.* Storage is write-once and recording docs can't be re-set,
    so a half-finished upload (bytes up, then signal lost) used to fail every retry
    forever. Now a refused write checks whether the earlier attempt landed.
  - *Quiet auto-retry* on sign-in and on the browser's `online` event (the old
    comment promised this; the code only logged). Stops at the first failure.
  - `navigator.storage.persist()` so waiting takes aren't evicted on low storage.
  - Export manifest gains a `speakers` map (per-take snapshots); Clear warns how many
    takes were never uploaded.
  - *Offline app shell* — `sw.js`, network-first for pages (never stale online),
    cache-first only for `?v=`-stamped files and the versioned Firebase SDK; data
    requests pass through untouched. `?nosw` unregisters on a phone; kill switch
    documented at the top of `sw.js`.
  - *Anonymous ≠ signed in on the recorder (09-22 phone test).* The prompts tool
    signs in anonymously on the same origin; that session carried into the recorder,
    passed its sign-in gate, and every upload was silently refused (`notAnon`). The
    recorder now mirrors index's `isRealUser()`. Anonymous uids seen on the device
    are remembered, and takes kept under one are claimed by the next real account
    (each take keeps its own speaker/consent snapshot; only the uploader changes).
    Quiet retries now back off 3s → 9s → … 2 min instead of one try per `online`
    event, also fire when the app returns to the foreground, and wait for IndexedDB
    to load (auth could resolve first and find nothing pending).
  - *Record button pinned* (`position:sticky` bottom) on the recording step — on a
    phone the dictionary card pushed "Hold to record" ~2 screens down. It settles
    into its own place once scrolled to, so it never covers the session card.
  - `sync-stamp.sh` now stamps **every** page (`*.html`, `prompts/*.html`) and the
    manifest icons, and warns if any stale `?v=` survives. The walkthrough iframe is
    stamped too.
- **First-visit pass (09-22)** — walked the app as a new Dhofari user; five fixes:
  1. *Pictures, not blanks.* Offline (no Firestore) every card fell back to an
     identicon because picture/gloss came only from the entry doc; `entryCard` now
     fills them from the bundled wordlist (`afd-words.js`). And in the sound tier a
     word with no voice showed its picture until opened, then the English initial
     ("S") — it now keeps the picture (the non-reader anchor).
  2. *Silent play → invitation.* Play on a voiceless word opens the card with
     "لا صوت بعد — كن أوّل من يقولها" (tier-aware), shakes the button once and
     pulses "Say it yourself". Classes are `afd-novoice-*` (a first cut named one
     `.empty` and collided with index's page-level `.empty` card style).
  3. *No letter-spacing on Arabic.* Tracked mono labels split joined letters (step
     label, "جاهز" on the meter). Arabic now sits in `.bi-ar` with tracking off; the
     meter label drops tracking whenever it holds Arabic. Step-3 label is now
     "الكلمة ١ من ٤٠" (+ English line in auto only).
  4. *Welcome: a way in above the fold* — a lighter "ادخل القاموس" under the toggle;
     the full button still closes the page.
  5. *Labels.* Arabic captions under the round header icons (العرض · دخول/حسابي ·
     ابحث); dictionary title shows in every tier; session badges read "ar · EN" in
     auto; upload/export/clear pop-ups are Arabic (+ English line in auto); take
     names show the Arabic word; summary is one language per line (mixed-direction
     single lines reorder under bidi). All new Arabic is provisional MSA — flag
     for Dhofari review with the rest.
  - Also: recorder's home glyph had no colour (showed as link blue / visited
    purple); the recorder's embedded card defaulted to "auto" while the recorder
    itself defaults to "sound" — both now "sound".
- **Reset tooling** — `scripts/reset-corpus.mjs` (dry-run default) clears test
  recordings + audio while keeping entry shells, wordlist, UI audio, and legacy.

---

## Tier 2 — parked, revisit later (10-15)

From the first speaker session (October punch list). Not urgent; picked up when
something makes them matter.

- **"Speaker doesn't know this word" sits just under Record** — easy to hit by mistake
  (the first session left a run of skips on sun/moon/mountain). Wait to see whether
  other speakers hit it too; if they do, move it further down or ask "are you sure?".
  Skips no longer show in the session list (10-14), so they cost nothing visible.
- **✅ Replace a word's photo (11-08)** — Edit word → 📷 *Photo* (stewards only), on
  any word, seeded ones included; *Remove photo* asks first and falls back to the
  emoji. Asked for in Dhofar: there's no fig emoji (the fig had an olive 🫒) and figs
  were out of season. Each photo is a new write-once file,
  `afd_pics/{stewardUid}/{entryId}~{ms}.jpg`, so a replaced photo's bytes are kept,
  never overwritten. Entry rule `stewardPhotoOK`: only the steward's own file for that
  entry, stamped `imageBy`/`imageAt`, not on a removed word.
  **Built-in pictures**: a seeded word may ship a picture in `afd-words.js` (`img:`,
  `img/words/…`, 512px square, EXIF stripped), shown until the word has a photo of its
  own — the fig, from Marty's photo of wild figs (Dhofar, Nov 2026).
  Tests: `test/browser/word-photo.browser.mjs` (11, passing); rules in
  `test/entries.rules.test.mjs` (76/76 passing in the emulator, 11-08). Not done: steward.html *Take down photo* still deletes
  the contributor's path, not a steward's replacement, and the daily purge doesn't
  reap steward photos of a removed word.
- **Local names for the Dhofar emoji group** — `custom` in `data/concept-emoji.json`
  is labelled in English (frankincense, khanjar…). Add *luban* and the Arabic / Hakli
  names when Marty sends them; data-only, no code.

## Security follow-ups

- **✅ Steward-only controls (2026-09-26).** `notAnon()` meant *any* Google sign-in —
  i.e. every contributor — could open/close the recording + suggestion windows,
  publish a prompt outside the recording window, and read the suggestion queue.
  Now `isSteward()` = a real account listed in `afd_admins/{uid}`, a collection
  closed to all clients and written only by `scripts/grant-steward.mjs` (Admin SDK).
  `afd_ui_config` writes are also shape-locked to `{ openUntil: timestamp }`.
  Tests: `test/ui-steward.rules.test.mjs`. **Deploy order: grant first, then rules.**
- **✅ Recording-create provenance (10-05, commits 95bed74 + 03a30f3; verified 10-07).**
  The recording create rule used to check who you are and which speaker, but not
  *what the doc points at*. All four gaps are closed:
  1. *`storagePath`* must be `afd/{uid}/{recordingId}.webm|m4a` — this account's own
     copy of THIS recording (`storagePathOK()`). The purge Function also refuses to
     delete any other path, and Storage read rules require the doc's `storagePath` to
     name the very file, so metadata can't borrow another take's public doc.
  2. *Embed trigger* reads the recording doc first: it must exist, its `uid` must match
     the upload folder and its `storagePath` must name the upload — else refused and
     logged. It never creates the doc; a doc not written yet raises for redelivery
     (deploy with `--retry`).
  3. *`entryId` / `recordingId`* must equal the doc path, and creates are held to a
     field allowlist, so server fields (`embedding`, `reps`, …) can't be planted.
  4. *First-take window* — decided: **enforce the prefix**. A brand-new speaker code
     must be `spk_<uid6>_…` (`ownSpeakerCode()`), checked on both the recording and the
     card create, so the create order in `uploadClip` (bytes → doc → card → private)
     and its idempotent retries stay unchanged. Existing (legacy) codes are unaffected.
  Tests: `test/consent.rules.test.mjs` (paths, ids, speaker codes) and
  `test/test_functions.py` (purge + trigger refusals). All 163 rules tests + 35 Python
  tests pass. **Before deploying storage rules run `scripts/audit-recording-paths.mjs`**
  so older takes don't go silent (see DEPLOY.md).
  *Running the rules tests in a proxied sandbox:* the Storage emulator's cross-service
  `firestore.get()` silently fails behind an HTTPS proxy (every Storage allow that
  reads Firestore is denied — 4 false failures). Unset `HTTPS_PROXY`/`https_proxy`
  (and `JAVA_TOOL_OPTIONS` if it's set) for the `firebase emulators:exec` run.

- **Firebase App Check — built 10-19, monitor mode.** Marty registered the web app
  with Fraud Defense (the new name for reCAPTCHA Enterprise; "reCAPTCHA Classic" is
  deprecated); key in afd-instance.js `appCheckKey`. Every page starts it
  (afd-appcheck.js, dynamic import so offline pages still open); Firestore and
  Storage attach tokens themselves; search and Add's duplicate check send
  `X-Firebase-AppCheck` to the matcher, which tallies ok/missing/bad (`GET /appcheck`,
  "appcheck …" log lines) and refuses only with `APPCHECK_ENFORCE=1`. Next: watch the
  counts for a week of real use, then enforce service by service (DEPLOY.md).
  Original plan, for the record: Today anyone
  can call Firestore, Storage and the public `/search` with the page's (public)
  Firebase config. Rules still apply, so nothing a signed-in user couldn't do — but
  a script can run up costs (`/search` runs the model; audio re-reads) or spam
  within the rules. App Check adds "is this request from the real hakli.app?" via
  reCAPTCHA Enterprise, invisible to users.
  Plan: (1) Marty — register the web app for App Check, create the reCAPTCHA
  Enterprise key, list the domains (hakli.app, www, hytra3.github.io, localhost
  for dev). (2) Code — initialise App Check on every page; the embed service
  verifies the token on `/search`. (3) **Monitor mode** first: watch the
  verified/unverified counts in the console for a few days of real use (incl.
  field phones on older cached pages). (4) Only then **enforce**, service by
  service. Check reCAPTCHA Enterprise pricing/free tier first; very old phones or
  blocked Google domains may fail the check.
  *Update 10-16:* this is the guard the improvement review calls the "contributed-word
  flood" — any Google account can add unlimited words and photos, and the new field
  error log (`afd_client_errors`) is writable by anyone by design. App Check covers
  both. Phone sign-in already loads Google's reCAPTCHA on these pages
  (afd-signin.js), so it would not be a new script on people's phones. (Carried over from PR #5, closed without merging.)

## Matcher warm-up (2026-09-26)

- **✅ `scripts/set-warm.sh on|off|status`.** The repo disagreed with itself:
  `deploy-service.sh` pinned `--min-instances=1` (always on, 2 CPU / 8 GiB, billed
  idle) while `index.html` described min-instances=0 plus a page-open warm-up ping.
  Now scaling is a deliberate switch, flipped without a rebuild: **off** (default,
  free idle; the finder's `prewarmMatcher` hides most cold starts) and **on** for
  field weeks (no cold start at all). `deploy-service.sh` no longer sets it, so a
  redeploy keeps the last choice. Check Billing after a day of "on" before leaving it.

- **✅ Steward "warm from my phone", timed (2026-11-27).** `set-warm.sh` needs a
  laptop and gcloud, and nothing turns it back off — so a demo that follows a quiet
  spell still hits a cold start, and a forgotten "on" bills an idle 8 GiB box. New
  steward-only page `warm.html` (not linked from the app; steward sign-in + an
  `afd_admins/{uid}` gate, like `steward.html`) with **30 min / 1 h / 2 h** and
  **Sleep now**, plus a live countdown. It calls `afd-warm`, a gen2 HTTP function
  (`warm/main.py`) that verifies the steward's Firebase ID token and sets
  `afd-embed`'s `min-instances` via the Run Admin API — so the browser never touches
  Cloud Run or Firestore directly. The timer (`off_at`) lives in
  `afd_ui_config/warm`; a second entry point `afd-warm-reconcile` (Pub/Sub topic
  `afd-warm-tick`, Cloud Scheduler every 10 min) drops it back to `min-instances=0`
  once the timer passes — so a forgotten warm cools itself down (≤10 min overshoot).
  `WARM_MAX_MINUTES=240` caps any single request. The model loads at **container
  startup** (`app.py` `@app.on_event("startup")`), so a warmed instance has no slow
  first search — warming genuinely removes the cold start. **One-time setup:**
  `bash scripts/deploy-warm.sh --setup` grants the compute SA `run.admin` on
  `afd-embed` + `serviceAccountUser` on itself, creates the topic + Scheduler job,
  then deploys both functions. `warmUrl` added to `afd-instance.js`. No Firestore
  rules change (the functions use admin credentials; the page reads status only
  through `afd-warm`). Supersedes the parked laptop-bound `warm-demo.sh` idea.

## Quick wins + guardrails (2026-10-16)

From the improvement review (project doc `claude/improvement-review-2026-10-16.md`).

- **✅ Word photos lazy-load** in the list (`thumbImg`, afd-card.js) — opening the
  dictionary no longer downloads every photo down the page. Their URLs are now
  escaped too (they land in innerHTML).
- **✅ Opening a card: towns and contributor profiles fetched together** — one
  network wait fewer per open.
- **✅ New takes and photos carry `Cache-Control: private, max-age=1y, immutable`.**
  Write-once, so the phone keeps them. *Private*, not public, on purpose: no shared
  cache holds a withdrawn voice or a photo a steward took down.
- **✅ Offline page list** (sw.js) gains help, howto and the walkthrough.
- **✅ Kept copies are one version** (2027-01-02, sw.js): a phone opened a recorder from
  November beside that day's shared code. After a publish, the first page opened with
  signal now refreshes every kept page and its files, and the old set goes only when the
  new one is whole. Checked in `offline-shell.browser.mjs`.
- **✅ Matcher ceiling: 3 instances** (`deploy-service.sh`, `set-warm.sh`). /search is
  public; without a cap Cloud Run's default allows dozens of 8 GiB copies.
- **✅ Field error log** (`afd_client_errors`, `AFDCore.report`). Failed search /
  share / upload and uncaught page errors, thin by design (no uid, no UA, no
  words), create-only for anyone, steward-read, 30-day TTL. Read with
  `scripts/client-errors.mjs`. Anyone may write — most searchers never sign in —
  so the rule holds the shape and sizes; the client caps 8 per page load.
- **Still open:** contributed-word flood (App Check or a per-account cap) — wait
  until links go beyond hand-sharing.

## Consent question + one sign-in everywhere (2026-10-16)

- **✅ Re-opening a withdrawn voice on Add is asked in the page** (`AFDCore.ask`), not
  with `confirm()`. The browser box was text only, OK / Cancel in the phone's own
  language, and some in-app browsers never show it. Now: the speaker's own voice
  avatar (`voiceFace`, the face their voices wear), the question in Arabic (+ English
  in auto), a line saying yes covers *every* recording, two large labelled buttons,
  and the spoken question (`add.reopen`, R2.10) once recorded. "Keep hidden" has the
  focus; closing it (✕, Escape, a tap outside) is no — a withdrawal reverses only on
  a clear yes. Consent model unchanged (per speaker, `withdrawSpeaker`).
  `AFDCore.ask` is generic: the recorder's alerts and the remaining `confirm()`s
  (sign out, remove my word) can move to it next.
- **✅ One sign-in on every page** (`afd-signin.js`): Google, a texted code (typed in
  the page — works inside WhatsApp's own browser), email + password, and an email
  link. Was Add only; the recorder had Google + email, the dictionary's account
  button a Google popup. The dictionary now opens it in a sheet. Phone accounts show
  their number in the recorder.
- New on-screen lines at the END of their sections (no renumbering): A3.57–60
  (`add.reopen.*`, `add.hear`) and A4.33 (`auth.close`). A3.57–59 are consent wording.
- **✅ The reCAPTCHA badge is hidden** (it floated over "Just listen"); Google's required
  notice sits under the phone box instead (`auth.recaptcha`, A4.34).
- **✅ The last `confirm()` / `alert()` boxes outside the recorder use `AFDCore.ask`:**
  Remove my word (red, with the word's picture; A2.52 "Keep the word"), and signing
  out on the dictionary and on Add (A4.35 "Stay signed in"). `ask` gained `danger`,
  a one-button notice (no `noKey`), and trash / sign-out / keep icons.
- **✅ The dictionary's account menu stacks each label** — Arabic, with its English small
  beneath and aligned under it. The two had run together ("تسجيل الخروجSign out").
- **Still to do:** the recorder's ~21 `alert()` / `confirm()` calls — mostly upload and
  sync results, which want in-page messages rather than questions. Steward pages keep
  theirs (readers only).

## Usage counts, alerts and the morning digest (2026-10-17)

Decided 10-17: **no Google Analytics or any outside tracker** — it would put Google's
cookies on an app whose promise is "your voice stays yours", cost prepaid data, and it
can't see what matters here (did a search find the word?). Instead the error log's twin.

- **✅ `AFDCore.track(ev, v, {x, n})` → `afd_events`.** Create-only, same thin shape as
  `afd_client_errors`: what happened, a short label or two, a number, page, display
  mode, build, online, OS family. **No uid, no session or device id, no words** — the
  rule refuses any other field. Stewards read; TTL 90 days; ≤ 60 per page load.
  Counted: one `view` per page (display mode + quiet as found), `mode` / `quiet`
  changes, `search` (here / pick / none / err.<kind>, n = ms), `typed` (hits / none, on
  close), `play` (word / context / definition / card / novoice — when it sounds),
  `open|link` (arrived on a shared word), `rec` (keep with slot and .proxy/.note, redo,
  skip, upload with minutes waited, listen, switch), `add` (show, share, done,
  dup.asked/join/new, parked, flushed), `signin` (google / phone / email / signup /
  link), `help` (open, clip.<id>, tour, faq.<n>, ask). Help's taps count *then*
  navigate (250 ms), so a write isn't dropped with the page.
- **✅ `watch/` — one scheduled function, three jobs** (`scripts/deploy-watch.sh`):
  *check* every 30 min emails on the same failure 5×/hour (sign-in 3×), searches
  failing (≥ 3 and ≥ half), or **24 h of silence during a field week**
  (`afd_ui_config/watch.openUntil`, set from Stats or `stats.mjs --field 14`); each
  alert waits 6 h (silence 24 h) before repeating. *digest* at 07:00 Utah: the last
  24 h in plain numbers, totals and how they moved, what failed; writes
  `afd_stats/day_<date>` (kept for good — the raw events expire). *public*:
  `afd_stats/public` = words with a voice · public voices · distinct speakers,
  recounted every 3 h, readable by anyone. Mail is SMTP (Gmail app password in Secret
  Manager `afd-mail-password`); without it, everything is logged instead.
- **✅ Cloud Monitoring** (`scripts/setup-alerts.sh`, once): the watcher failing
  (log alert on `AFD_WATCH_FAILED`), matcher 5xx (reads Cloud Run's counts — **no uptime
  ping on the matcher**: it would keep 8 GiB awake and fail on every cold start),
  hakli.app uptime, and a monthly billing budget (C1's budget alert).
- **✅ Steward page → Stats** (`steward.html#stats`): totals, a 24 h / 7 day table
  (visits and share in sound view, searches by outcome, typed, plays, takes, words
  added, link arrivals, sign-ins), three day-by-day bar charts from the daily totals,
  what failed, recent alerts, the field-week switch. `scripts/stats.mjs` for digging.
- **✅ Help shows "The dictionary so far"** (words · voices · speakers; hidden until
  there are totals) and a fifth question, *Does the app keep track of me?* — it counts
  taps and searches, never who. Strings A11.135–140 (Help), A11.141–175 (Stats tab).
- **✅ Polish (10-19):** Help's counter uses Arabic-Indic digits in Arabic (١٧ · ٣٢) and the
  noun Arabic needs for each number (1 · 2 dual · 3–10 plural · 0 and 11+ singular; English
  1 / other; A11.176–184). The digest reads "1 search / 1 speaker", its subject carries the
  Utah date ("Daily, Mon 19 Oct: …"), and it says how many searches **waited over 20 s**
  (matcher asleep) — the number to watch when deciding on `set-warm.sh`; the Stats tab
  shows that and the median search time (A11.185–186). Speakers are counted by **speaker
  code**, not account (several people recorded from one account count separately) — the
  digest and Stats note say so. Steward and prompts pages tell Chrome not to translate them.

## Field-ready: no signal, no browser boxes (2026-10-17)

- **✅ The dictionary without signal.** `index.html` keeps what it has read on the phone
  (Firestore persistent local cache, multi-tab), so the list opens from the last visit
  offline. **Dictionary only, on purpose:** the recorder and Add read speaker details
  (town, tribe…) that must not stay in a shared phone's storage after sign-out.
  An opened word whose voices can't be fetched now says *No signal — the voices will
  play when you're back online* (A2.53) instead of "no voice yet", and its slots stop
  saying "none yet". Field-error records written offline are kept and sent later.
  *Verify on a phone:* open hakli.app online, then airplane mode, then reload.
- **✅ The recorder has no `alert()` / `confirm()` left.** `AFDCore.notice()` (new): a bar
  at the foot of the screen, Arabic first, that leaves after a few seconds (errors stay
  until tapped). Upload/sync results, sign-in reminders, import/save/export errors and
  withdrawal results use it. Questions use `AFDCore.ask` (now with `{placeholders}` and
  several lines): share/hide all takes ("Only from now on", A11.133–134), restore a
  speaker, share a speaker, and **clear this phone** (red; "Keep them", A8.26–27).
- **✅ Add keeps words while there's no signal.** Share with no signal parks the word in
  this browser's storage ("Saved on this phone…", A3.61–65) and lets them add another;
  parked words go on their own on load, when signal returns, when the page comes back
  into view, or after a sign-in — retrying 3 s → 9 s → … 2 min. Signed out, the
  "words waiting" note opens the sign-in. A word refused for another reason is logged
  and skipped, so it can't block the rest. A word sent in the background never asks
  the re-open question: a withdrawn voice stays hidden (only a clear yes reverses it).
  Storage upload retries capped at 2 min on Add (the default was a 10-minute spinner).
- **✅ "Is it one of these?" — duplicate word cards on Add (decided 10-17: support, never
  block).** When a word take is kept, it goes to the matcher in the background while
  they pick a picture. At Share, if a card is as close as the dictionary's own "Here it
  is" (≤ 0.15), they're asked — each candidate with its picture, name and a ▶ — and
  **This word** puts their voice (and meaning, and Hakli spelling) on that card instead
  of making a second; **No — it's a new word** carries on. A sleeping matcher is never
  waited for (1.5 s grace, then skipped). Second net, only if they typed: the Arabic
  gloss or Hakli spelling, folded with `spellingKey`. Not asked for words sent from the
  offline queue. Picture/emoji/Arabic gloss aren't carried to the joined card (only a
  card's maker sets those). Strings R2.11 (spoken), A3.66–70.
- **✅ Steward join for existing duplicates** — `scripts/join-words.mjs` (logic in
  `scripts/lib/join.mjs`, unit-tested in `test/join.unit.test.mjs`). Moves every voice
  of a contributed card onto the card it duplicates: records rewritten under the kept
  word with `joinedFrom`, the audio's Storage label (`entryId`, which the Storage rule
  reads for consent) pointed at it, consent/owner/speaker untouched, search vectors
  carried. The extra card is hidden and stamped `joinedInto` — never deleted, and the
  **purge now skips joined cards** (redeploy it before the first join). The kept card
  keeps its picture: emoji and photo count as one picture, taken only if it has
  neither; names likewise. Hakli spellings copied (a writer's own on the kept card
  wins). Built-in words are only ever kept. `--undo` puts everything back. Look-only
  without `--apply`; safe to re-run after an interruption.

## Popular words: newest voices first (2026-10-19)

- **✅ A card shows its public voices a page at a time, newest first.** Before, it took
  12 in no order (no `orderBy`), so on a word passed around a family group the newest
  voices might never appear while the header count said more. Now: `allowPlayback ==
  true`, `orderBy uploadedAt desc`, 12 + 1 to learn whether there's another page. When
  there is, a **More voices** row (A2.54, with "+n" from the word's own counts) sits under
  the slots, above Share; each tap brings the next 12 into their slots, and a slot whose
  list was open stays open. The viewer's own voices (incl. withdrawn) still come with the
  first page. Counted as `voices|more`, not `play`, so "Voices played" stays honest.
- **Index:** `firestore.indexes.json` (recordings: `allowPlayback` ↑, `uploadedAt` ↓),
  now in `firebase.json`. Deploy once: `firebase deploy --only firestore:indexes`
  (it builds in a few minutes). Until it's built, Firestore refuses the ordered query and
  the card falls back to the old unordered 12 with no "More voices" — nothing breaks.
- Every take has `uploadedAt` (set since the first Firestore commit, 08-14, and carried
  by `join-words`), so none should drop out of the ordered list. To confirm before
  deploying the index: `node scripts/check-uploaded-at.mjs` (read-only; `--fix` fills
  any missing one from `recordedAt`).
- Test: `test/browser/more-voices.browser.mjs` (30 voices: first page, two more pages,
  open list kept open, no-index fallback, few voices → no row). The test Firestore stub
  now does `orderBy` / `startAfter`, and `__FS_NOINDEX` plays the missing index.

## Voices kept on the phone · the list in batches (2026-10-19)

- **✅ Voices already heard play again without signal** (`afd-voices.js`). A voice that
  plays is saved in Cache Storage (`afd-voices-v1`, keyed `/__voice/<recordingId>`; a
  small index in localStorage). Offline, when a voice's link can't be fetched, the card
  plays the saved copy; the note says *only the voices you've heard before can play*
  (A2.55). **Limits:** 300 voices / 30 MB, nothing unplayed for 60 days; **phone low on
  space** (the browser's estimate: < 300 MB left for the site, or > 90 % used) → only the
  last 40 kept. **Help → "Voices saved on this phone"** shows the count and size and
  has *Remove them* (A11.187–192). **Consent:** saved only while playable; opening a
  word with signal drops any saved voice no longer in its public list (unless it's the
  viewer's own). `sw.js` leaves `afd-voices-v1` alone; `sync-stamp.sh` now also stamps
  module imports in `afd-*.js`.
- **✅ The word list in batches.** Past 150 words, cards go on the page 60 at a time as
  the list scrolls (IntersectionObserver, 1200 px ahead). Cards are still all made up
  front, so the views, the coverage meter and typed search see every word; typing puts
  the rest on the page first.
- **(Already done 10-19, #72):** newest voices first, "More voices" past 12.

## Matcher resilience (2026-10-10)

What prompted it: a search on the phone sat on "Finding…" and then showed
"Couldn't reach the matcher — try again", with nothing to say why. The Cloud Run
log for that window showed **every request answered 200** and none at all at the
time of the error — so the service and the data were fine, and the failure was
between the phone and the service.

- **Measured: a cold matcher takes 60–80 s**, not "several seconds" (≈40 s
  container boot + 30–40 s model load). And the page-open warm-up is a head
  start, not a guarantee: a second cold instance started for the real search
  45 s after the first had finished warming (the log doesn't say why).
- **✅ The page names the failure** (`index.html` `runSearch`). One line per kind,
  with a small code under it that a screenshot carries: `offline`, `network`
  (no answer — a dropped connection and a service that died before replying look
  the same to a browser), `timeout`, `http NNN` for a matcher error, plus "couldn't
  make out that recording" (400) and "too long" (413). Strings are `find.*` in
  afd-core STRINGS — **Arabic is an MSA draft, needs Dhofari review** like the rest.
- **✅ One automatic retry** for network / timeout / matcher errors (not for
  offline, 400 or 413). First try waits up to 120 s so it can ride out a cold
  start; the retry gets 60 s. After ~6 s of waiting the hint changes to "Still
  looking — the first search can take a minute", so nobody gives up or lets the
  screen sleep (which drops the request).
- **✅ Pressing the mic again abandons the search in flight**, and a failed search
  puts the list back instead of leaving a blank page.
- **✅ The service survives a failed corpus reload** (`embed_service/app.py`
  `ensure_fresh`). Since 10-05 a search re-reads the corpus from Firestore when
  its copy is over `CORPUS_MAX_AGE_S` (5 min) old, and a failed read failed the
  search. Now it answers from the last good copy and asks Firestore again after
  `CORPUS_RETRY_S` (30 s). **Bounded on purpose:** the reload is what carries a
  withdrawal into search, so a copy older than `CORPUS_STALE_OK_S` (30 min) is
  refused with a 503 rather than trusted. During a Firestore outage a withdrawn
  voice's entry can therefore keep matching for up to 30 min (its audio still
  can't be played — the card reads Firestore directly). Lower `CORPUS_STALE_OK_S`
  to tighten that; 0 restores fail-closed.
- **✅ The screen stays awake during a search** (`navigator.wakeLock`, index.html
  `holdScreenAwake`) — the most direct guard against the dropped-request case.
  Held only while a search is in flight; released when it ends, is superseded or
  cancelled, or the page is hidden (and re-taken on return). Browsers without a
  wake lock, or that refuse it (battery saver), behave as before.
- **Not done — warm instance.** `set-warm.sh on` removes the wait entirely; left
  off until there is data coming in.

## Wayfinding pass (2026-10-10)

Every page walked at phone width in a real browser (Firebase stubbed, matcher
mocked), looking for dead ends, stale state and links that go nowhere.

**✅ Fixed — plain defects**
- **A hold that found nothing left a blank page.** Holding the mic hides the
  list; a too-short hold, a refused microphone or a quick tap never put it back,
  and Home did nothing there (it thought it was already home). Every such exit
  now restores the list.
- **"All words" left the last view behind.** Coming back from a linked word or
  from search results kept "Here it is" above the full list and kept `#ent_…`
  in the address — so a reload (or re-sharing the page) snapped back to that
  word, and tapping the same link again did nothing. One `showAll()` now clears
  both; the list button, Home and the view menu all use it.
- **Home didn't leave a filtered view.** From "Needs a voice" or "Newest" it only
  scrolled up. Home now always means All words, and cancels a search in flight.
- **A link to a word that doesn't exist showed a blank card** saying "Here it is"
  with a "Say it yourself" button (which, in the recorder, lands on word 1). It
  now says "That word isn't in the dictionary" over the whole list. Only when
  Firestore *answered* no — offline, the link still opens as before.
- **Recorder: "Just listen" was a one-way door.** After trying it, Continue → mic
  check → "Start recording words" dropped back into listening, with no record
  button, until a reload. Continue now leaves listen mode.

**✅ Built — the choices that were left open (second pass, same day)**
- **The phone's Back button follows the steps.** `AFDCore.stepHistory` puts
  in-page steps into the browser history: recorder 3 → 2 → 1, add share → show →
  say, and search results over the list. Rules, so they aren't relitigated:
  - *Forward by the person pushes a step; the page's own back controls take the
    steps off again* — so there is never a dead Back press.
  - *The page moving by itself is not a step* (returning-speaker fast path, a
    resumed draft): Back from there still leaves, as it should.
  - *"Done" on add.html takes all its steps off*: Back from the thank-you leaves
    rather than reopening a word that is already shared.
  - *Two searches in a row are one step.* Results are kept for the tab
    (sessionStorage), so Back from the recorder — a fresh page load — shows them
    again without a new search, and without autoplaying again.
  - *Steps from before a reload are ignored* (no microphone, no draft behind
    them), except search results, which the page can rebuild.
  - *A link that only changes the #hash is not a step.* The browser reports it
    like a Back press (popstate, no state), and b1010b took it for one: tapping
    "Add a sentence" / "Add a meaning" in the recorder threw you to step 1.
    Fixed the same afternoon — the helper ignores hash-only moves, and the
    recorder takes its slot links in place (address replaced, not pushed), so
    choosing a slot adds nothing to the history.
- **Recorder step 2 has the breadcrumb too** (chevron + tap → step 1).
- **The recorder shows the word you came for**, as a chip under the header on
  all three steps: picture + name (no words in the sound tier), and tapping it
  returns to that word in the dictionary. Home and Find still mean the whole list.
- **The "all words" control is a labelled pill**: back chevron, list glyph and
  the name of the list it returns to ("Needs a voice" if that is the view) —
  icons only in the sound tier.
- **Masthead.** A word opened from a link is titled "dictionary"; the header
  switches to "speak to find" the moment a hold starts and stays through
  "Finding…", and returns to what is on screen if the hold comes to nothing.
- **The tile atop the list says "Add a word"** (`add.title`); "Add it to the
  dictionary" stays on the no-match screen, where "it" means something.
- **`404.html`** — GitHub Pages serves it for any address that doesn't exist;
  links are absolute so it works at any depth. Arabic is an MSA draft.
- **Ways out:** the two intro pages end with "ادخل القاموس" (hidden in print);
  the prompts tool has the home glyph; the two steward pages link to the
  dictionary, each other and the prompts tool.
- Small: add.html's account caption follows sign-in ("دخول" / "حسابي"); its
  "Invite" fallback opens WhatsApp in a new tab like every other share.

**From the first evening on a phone (10-10, build after b1010c)**
- **The steward page names the account, never its id.** Sign-in is shared by
  every page of hakli.app, so opening `steward.html` on a phone already signed
  in to the dictionary by phone number found that account, which has no email,
  and printed its raw account id beside "sign out". It now shows the email, else
  the phone number, else "signed in"; and the "not the steward" message says
  which case this is (a dictionary account: sign in below with the steward
  email; an unlisted email: the grant command with that address filled in).
  `prompts/admin.html` shows the number too. Worth knowing: signing in as the
  steward **replaces** the dictionary sign-in on that phone until you sign out.
- **The back control moved into the mic's zone.** As a pill above the card it
  scrolled away with the page (and slid under the mic). It now sits beside the
  small mic, which stays put: chevron + list glyph, the list's Arabic name
  beneath like the header's round buttons, English in the title. Shown only
  over a word or results; tapping it also abandons a search in flight.
- **Hints follow the display mode.** A hint was drawn once and kept: switch
  modes during "Still looking…" and the English stayed in the Arabic-only
  modes. The hint now remembers what it says and is redrawn on a mode change.
  Changing the mode while a hold or search has the screen no longer puts the
  list back under "Finding…"; what is underneath is redrawn when it ends.
- **Phone sign-ins show a phone mark in the account circle**, not the number's
  first character — a "+" in a dark circle read as an add button.
- **"Add a word" is always within reach — but is not a second home (decision).**
  Asked: should `add.html` become a main page beside the dictionary? No: the
  people this is for don't read, a second home needs a switcher and a new
  "where am I", and add already works as a landing page for anyone arriving
  from a WhatsApp invitation. What was weak was reach — the "Add a word" tile
  scrolls away with the list, and the view menu's only add-like item opened the
  full recorder. So: a dashed amber **+** beside the mic (the back control's
  mirror, in the zone that stays put), and **Add a word card** in the view menu
  above **Record a word**. The button atop the list stays.
  **Vocabulary (decided 10-10): a "word card" — بطاقة كلمة — is a word's card
  in the dictionary: one card, many voices.** "Tile" was the word that first
  made the idea click, but "card" is what the Arabic says (بطاقة; there is no
  natural "tile"), and what the app already calls it (`card.*` strings, "Screen ·
  Dictionary card"), so there is one name in English, Arabic and code. Hence the
  menu: "Add a word card" makes a NEW card; "Record a word" puts a voice on a
  card that exists. (`view.add`; its Arabic, "أضِف بطاقة كلمة", is an MSA draft.
  The + caption, the list button and the add page itself still say "Add a word"
  / "أضِف كلمة".) The two pages, in one line: *add* makes a
  NEW word and is always your own voice; the *recorder* adds a voice — yours or
  someone else's — to a word that already exists.

**Still open**
- **One steward account, and it takes over the browser (10-10; decided 10-12).**
  Signing in on a steward page replaces the dictionary sign-in in that browser,
  so anything added afterwards is credited to the steward account until you
  sign out. Keep the steward list short. **Decision: the steward lives in its
  own browser** (Firefox, or a second Chrome profile) — sign-in is per browser,
  so the two never meet; said on both steward sign-in cards and in DEPLOY.
  Considered and not built: a visible steward mark in the dictionary (confusing
  when presenting — the audience wouldn't see it; and you should present from
  an ordinary account anyway, or the demo's recordings are credited to the
  steward). **Later, only if a mix-up actually happens:** a save-time check —
  when a steward account taps save on the add page or the recorder, ask "Save
  as the steward account?" before anything is credited.
- **Back does not close the recorder's overlays** (withdraw / spoken-consent
  proof): it goes to the previous step underneath. They have their own Cancel.
- **Not tried on a real phone** — Android's Back gesture in the installed app,
  and iOS swipe-back, are the cases this was built for; verified only in desktop
  Chromium at phone size with Firebase stubbed.

**Arabic for review (10-10).** Everything written or surfaced today is in the
prompts tool, as a new last section — *Screen · Dictionary page (speak to find,
lists, page not found)* — so every earlier section and item keeps its number:
- the search messages added today (`find.*`, moved out of the tail of "Other",
  where they had sat for an hour);
- the dictionary page's own words, which were written into `index.html` and so
  were never listed: the mic hints (`find.idle / listening / finding / short /
  mic / none`), the view names (`view.*`) and the two header titles (`mast.*`).
  Wording unchanged — only where it lives. One visible change: the no-match card
  showed English in every tier; the Arabic-only tiers now get Arabic only;
- the 404 page (`notfound.*`), which reads its words from the table when it
  loads, so a corrected string reaches it.
New screens go at the end of `SCREEN_GROUPS` with `late:true`.
**Recorder, third pass (10-10).** The Word / Sentence / Meaning tabs had been
hidden since the card's slots took over choosing the type (2c); their markup,
styles and click handler are now removed. The recorder's last unlisted lines —
the three "say it twice / a sentence / what it means" instructions and the
"Listening · Word N of M" readout — moved into the table (`record.instr.*`,
`record.progress.*`) and appear at the end of *Screen · Recording*; the speaker
chip's gender words reuse `form.gender.*`. In the instructions, `*stars*` mark
the one emphasised word (shown bold); a reviewer who drops them just loses the
bold.
**Still outside the list:** the printable intros (`hakli-intro.html`,
`hakli-intro-ar.html`), which carry their own text. (The welcome page and the
walkthrough moved into the list on 10-12 — see below.)
**Welcome animation redrawn (10-12; was "still open" from 10-10).**
`hakli-welcome-walkthrough.html` no longer draws the كلمة / جملة / معنى tabs.
The recorder scenes show the word card as the live recorder does: picture and
name, then its three slots (الكلمة · مثال في جملة · المعنى) with "لا شيء بعد"
and the dashed **أضف جملة** / **أضف معنى** under the empty ones. Scene 3's
finger taps أضف جملة, scene 4's taps أضف معنى; the chosen slot is ringed in
amber (as `#entryCardHost[data-rectype]` does), and each kept take appears in
its slot as a new amber voice, so by the end the card has a word, a sentence
and a meaning. Two new captions name the tap ("Tap “Add a sentence” on the
word's card" / "Tap “Add a meaning” on the card"); the instructions are now
the `record.instr.*` Arabic. Narration clips, cue keys and every timing are
unchanged, so `welcome.html` needs nothing. Small fix while there: after Keep,
the record button went back to its idle label instead of freezing on
"يُسجّل… 2.4s".
**Welcome page and walkthrough, second pass (10-12).**
- **The welcome page's glyph opens the dictionary**, as the glyph does on every
  other page. Only the glyph; the الحَكلي wordmark stays something to look at.
- **Scene 1 caught up with the dictionary:** beside the small mic, the back
  control (كل الكلمات) on the right and the dashed amber **+** (أضِف كلمة) on
  the left, as on `index.html` since b1010d.
- **Scene 5, new: adding a word that isn't there.** `intro.tour.new` promises
  "you can be the first to say it", and nothing showed how. The finger taps the
  **+**, and the add page runs say it (hold) → show it (picks a picture, 🐐) →
  share it → 🎉. New spoken clip **`howto.add`** (prompts tool 2.6) plays on
  that scene; the narration set is now 5 intro + 6 howto = 11 clips. Loop
  37.8 s → 48.8 s; scenes 1–4 unchanged. The share step leaves out the
  permission ticks and sign-in, which a trainer should show live (they are the
  first thing a new speaker meets).
- **All their words are in the prompts tool**, as a new last section, *Screen ·
  Welcome page & walkthrough captions* (22): `welcome.*` (the page's hint,
  listen/stop, "see how it works", "enter the dictionary") and `wt.*` (the
  captions, in scene order). Inside the phone the walkthrough now uses the
  app's own strings (`find.*`, `record.*`, `slot.*`, `review.*`, `add.*`), so
  the phone always says what the app says — e.g. "Keep it" was احفظه in the
  animation and احتفظ به in the app; now it is the app's.
- **The welcome page's numbered lines stay the spoken `intro.tour.*` items**
  (section 1), not new on-screen keys, so each line is reviewed once.
  `pull-suggestions.mjs` copies an applied edit of one onto welcome.html's
  matching `k:"…"` line (and says so). For that, `CLOSE` is on one line now.
- (Superseded the same day by the prompts-tool rework below, which renumbered on purpose.)

**Prompts tool reworked: two tabs, "start here", progress (10-12).** Nothing had
been recorded yet, so the numbers were refreshed once, on purpose.
- **Two tabs, two jobs:** 🎙️ *Record in Hakli* (spoken lines, numbered R1.1 …)
  and ✍️ *Review the Arabic* (on-screen text, A1.1 …). Two number series, so
  adding to one tab never renumbers the other. Prev / Next stay in the tab.
- **R1 · Start here — the welcome page:** its 11 clips, in the order they are
  heard. Progress reads "Start here: 3 of 11"; the section links to the welcome
  page; when all 11 are in, a banner says the welcome page speaks Hakli and the
  helper moves on. Why: a first session should end with a result they can hear.
- **R2 · Heard in the app now:** the add page's prompts, plus **`find_hint`** —
  the home page has always tried to play it, but it was never in the list, so
  nobody could record it (new wording, an MSA draft).
- **R3–R10 · for later:** the 55 spoken lines no page plays yet, marked so.
- **Retired:** `intro.welcome`, `intro.longpress`, `intro.hold_to_speak`,
  `intro.find` — no page used them, and they were the first four lines a
  helper met.
- **Links to a part:** `prompts/#R1`, `#A5`, `#review` … open that tab/section,
  so each helper can be sent just their share. The section chips only scroll.
- **"This week: N lines recorded by M people":** each new take now saves `by`
  (the phone's anonymous id), so M counts phones, near enough people. No rules
  change: the prompt-doc write rule doesn't restrict fields.
- **Tab notes:** record — "say it the way you'd say it to a friend; there is no
  wrong way"; review — "nothing changes until Marty approves it".
- Browser tests: the list test reads both tabs; new P7–P9 (start here, retired
  lines, tabs hold the right kinds) and S1–S7 (landing, progress, this-week
  count, `by` on upload, links, tab switch, the finished banner).
- Not built: two helpers on the same line overwrite each other (one take per
  key, as before) — "Go to next unrecorded" skips taken lines, but a helper can
  still tap a recorded one and record again.

## Browser tests (2026-10-10)

The pages had no automated check at all — only the rules and the Python
services did — and b1010b shipped a recorder regression (slot links dropping to
step 1) that a hand-run check found an hour later. The checks written through
the day now live in `test/browser/` and run on every pull request.

- **What they are.** 92 checks in five files (`search`, `navigation`, `back`,
  `recorder`, `extras`), each opening the real pages in headless Chromium at
  phone size. Firebase is four small in-memory stand-ins, the matcher is
  answered by the test (a result, an error, a dropped connection, silence), the
  microphone is Chromium's fake device, and all other traffic is blocked.
- **They fail when they should.** Run against b1010b the recorder file fails;
  against b1007r the navigation file passes 4 of 16.
- **One retry per file**, named when it was needed — a late headless browser
  should not fail a pull request, but a check that only passes sometimes should
  be seen.
- **The review list's numbers are pinned** (`prompt-numbers.json`): a number
  speakers have been given can never come to mean another line. Adding lines
  needs a deliberate refresh (see DEPLOY).
- **What they are not:** a real phone, the installed app, iOS, real audio, the
  real matcher, or how anything looks. Timings in them are waits, so a much
  slower machine could need longer ones.

## Polish / small fixes

- **✅ Lead-card "closest match" marker** — in the wordless sound/script tiers nothing
  shows *which* result is the top acoustic match, and an expanded mid-list card can
  read as if it were singled out as "best." Add a subtle, unlabeled cue on the lead
  card only (a faint ring or amber dot), and make sure only the lead auto-expands.
  No visible ranking or number — a felt order, not a stated one.
- **✅ Sound-mode chips → icons (dictionary)** — the dictionary's `word / sentence /
  meaning` chips show English text even in the wordless "sound" tier. Should be
  icon-only there, like the recorder's audio buttons.
- **✅ Recorder "reps" wording** — word-gated everywhere; session row now localized. — already type-gated in most places; sweep
  once more to be sure sentence/meaning never show a rep count anywhere.
- **✅ Favicon on `prompts/`** and any other stray pages (main three are done).
- **✅ Soundwave on find** — per-take envelope sparkline on voice rows (amber while playing). — the recorder draws a real amplitude sparkline
  after capture; find shows waveform *tiles* but not the per-take envelope. The
  `envelope` array is already stored on each recording and returned by
  `listPlayable`, so render it as a sparkline on find's voice rows / tiles to match
  the recorder's treatment. Mostly a rendering reuse.
- **✅ Mobile "Couldn't create the entry"** *(fixed 09-08, commit 6c12fac)* — root
  cause was a client gate out of step with the rules, not a network flake. The phone
  held an **anonymous** session (enough to read, so search/display worked), but
  `startNewEntry` gated on `if(!currentUser)` — an anonymous user is a user, so it
  skipped the Google sign-in and called `setDoc`, which `afd_entries` create denies
  via `notAnon()` (`sign_in_provider != 'anonymous'`). The account checkmark used the
  same weak check, so it falsely showed "signed in" and hid the problem. Fix: added
  `isRealUser()` (present AND not anonymous, mirroring `notAnon()`); create now forces
  Google sign-in for anon users, re-checks the live user after the popup, and nudges
  "sign in with Google to add a word" instead of failing into permission-denied; the
  account indicator + button now reflect a *real* account. Verified on the phone.
  *Watch:* if `signInWithPopup` ever misbehaves on a mobile browser, the fallback is
  `signInWithRedirect` on mobile (deeper mobile-auth item, not yet needed). If anon
  contribution is ever wanted, that's a rules change with consent implications.
- **Confidence wording is action-dependent (by design — not a bug)** — spoken *search*
  hedges: `render()` picks "Here it is / ها هو" only when `confident` (distance ≤
  `AUTOPLAY_MAX` AND margin ≥ `MARGIN_MIN`), else "Did you mean… / هل تقصد…".
  *Opening* an entry (dictionary tap / `#ent_xxx` deep link) always says "Here it is"
  because the user chose it — distance 0, nothing to hedge. The 09-08 mobile
  screenshot showing "Here it is" at 0.2033 was an opened entry (or a stale build),
  not the search path misfiring. So there is no wording code to change; the only lever
  on search wording is `AUTOPLAY_MAX`, and that's the threshold-calibration work
  blocked on recording more words. Leave the copy as-is until the corpus can set the
  threshold from real cross-session distances.

## Features designed, not yet built

- **Rep-splitting** *(this is the "two-soundwave tile")* — the word tile shows the
  full say-it-twice envelope with a dead gap. Design settled 09-05; **service + find
  shipped and verified on live Hakli audio 09-08**. The 2-rep clip stays ONE
  immutable atom in Storage; only the embedding and rendering change.

  *Why (so the decisions don't get relitigated):* mean pooling averages MMS frames
  **within one utterance**; silence frames carry a consistent "silence" vector, so a
  whole-atom pool is ~(word + word + pause)/3 and pause length becomes a confound.
  Pooling is order-invariant, so once silence is out, word+word ≈ word — repetition
  buys almost nothing for the match itself. Its value is QC (do the two reps agree?),
  threshold calibration (fresh intra-clip pairs), and redundancy (one rep clipped, the
  other survives). Silence trimming is the fix; "use rep 2" is not.

  1. ✅ **`embed_service/app.py`** — VAD/energy split (`find_reps`), mean-pool
     *each rep over its own frames*, L2-normalise. `/embed` returns
     `{ embedding, vectors, n_reps, rep_distance, rep_offsets }`; `embedding` =
     pool over ALL voiced frames (single-vector view / compat). Firestore forbids
     nested arrays, so the doc stores `reps: [{start,end,vector}, …]` + `nReps` +
     `repDistance` (not `vectors`/`repOffsets`). Trigger writes those; corpus
     loader reads them (nearest-rep per entry) with a legacy `embedding` fallback.
     Synthetic-clip VAD tests pass; `n_reps=2` confirmed on real audio.
  2. **Recorder: two-rep elicitation + soft QC gate** — *(now the active build —
     see below)*. Prompt asks for exactly two reps. `nReps ≠ 2` *or* `repDistance`
     over threshold → one confirm screen, never a refusal. Speaker confirms → atom
     saved, flag left on the doc. VAD will misfire on real speech (lost glottal
     onsets, short pauses merging reps, stop closures splitting a word), so the flag
     doubles as misfire telemetry. Spoken prompt `review.reps.unsure` is **written
     and deployed** (73→74 prompts) — still needs Dhofari review + recording. Wording
     must never imply the speaker got it wrong.
  3. ✅ **Find: single utterance, nearest-rep match** — query vs. every rep vector,
     nearest rep per entry. Contribute-from-find routes into the recorder; query
     audio is never reused as an atom. Verified end-to-end on desktop + mobile 09-08.
  4. **Threshold calibration** *(open — needs many more atoms)* — derive the
     acceptance band from real intra-clip rep pairs. **First live data points:**
     intra-clip `repDistance` **0.0632** (two reps, one voice, one session — tighter
     than expected, as predicted); cross-session find query landed **0.2033** from
     the stored reps of the same word (inside the old 0.14–0.25 self-repeat band).
     Track the VAD misfire rate on Hakli to tune the split threshold too.

  **Match-decision thresholds** (`index.html`: `AUTOPLAY_MAX 0.15`, `MAYBE_MAX 0.25`,
  `MARGIN_MIN 0.03`) are first estimates off a near-empty corpus. The 09-08 query at
  0.2033 correctly showed as "maybe" (past `AUTOPLAY_MAX`) — *reasonable behaviour,
  not a bug*, but with a one-entry corpus the margin is ∞ so only the absolute gate
  fires, which isn't convincing yet. Do NOT retune on single data points; let
  `repDistance` values accumulate across many atoms first, then set `AUTOPLAY_MAX`
  from the observed cross-session distribution.
- **Word silhouette (manner-class strip)** *(the "phonetic rhythm line")* — a
  horizontal strip, one block per segment, left→right in time, encoding the *shape*
  of the sound rather than its spelling. **shape** = manner class (block = stop,
  wavy = fricative, rounded = nasal, open circle = vowel); **width** = duration;
  **raised block** = stress; **colour** reinforces manner, never replaces it.

  *Why manner, not phones or spectrograms (so it doesn't get relitigated):* IPA is a
  new alphabet; spectrograms are speaker-variable and differ between the stored take
  and the user's own query; **manner class is the most robustly recognised dimension**
  — the matching study got exact phone identity wrong constantly but "that was a
  fricative" is far more recoverable. The glyph is therefore built on the sturdy part
  of the signal and degrades gracefully. Same derive-from-audio machinery as the
  Allosaurus ordering candidate below.

  **Rule: store the manner sequence as data, render the strip at display time.** When
  the recogniser improves after fine-tuning, every silhouette updates automatically —
  no stale PNGs. Computed **per recording** (per immutable atom, in the same
  upload/embed pass that writes `reps`), *not* at add-to-dictionary time (a new label
  has no audio to derive from). The card shows **one entry-level strip** = a *view*
  over those per-recording sequences (cleanest take, or consensus across speakers),
  getting better as atoms arrive. Two other homes where per-utterance strips earn
  their keep as separate strips: the **QC/confirm screen** (does what I just recorded
  match the entry?) and **find results** (query strip on top, candidates below — a
  discrimination task, not recall, since the user already said the word).
- **Navigable context sentence (word-level tap-to-entry)** — make the *USED IN A
  SENTENCE* take a navigable object: segment it into word-units rendered as silhouette
  chunks; tapping a chunk isolates that word and follows a hyperlink to its dictionary
  entry. Turns a running context sentence into a browsable map of the flat corpus.

  *The mechanism is disambiguation by context.* The acoustic matcher returns a fuzzy
  candidate set — {bounced, ran, slept} — and the visible frame "the ball ___" kills
  the implausible ones instantly. Same family as the syllable-count trick, but a much
  richer discriminator because it carries selectional meaning. **Crucially: for a big
  language a language model does the "not slept" step; Hakli has no n-gram / selectional
  model and can't cheaply get one, so the *human reading the card* does it — and that's
  correct, not a compromise.** Same division of labour as everywhere else: machine
  carries the acoustics, human carries the semantics. Showing the sentence hands
  disambiguation to the only party who can currently do it.

  **Two hard parts — both argue for capturing links at *contribute* time, not
  reconstructing them later:**
  1. *Segmentation.* A context sentence is connected speech — words coarticulate, no
     clean silences for per-rep VAD to split on (this is exactly why the old
     phrase-length tawq.in corpus matched so poorly). So don't auto-segment; let the
     *add-a-sentence / say-it-yourself* flow capture word boundaries (or the words
     individually) from someone who knows where they are.
  2. *Domain mismatch on the link.* Even once "bounced" is cut out, it's
     connected-speech "bounced" (reduced, coarticulated) matched against a
     *citation-form* entry — the August failure mode. So automatic word→entry
     resolution inside a sentence is noisier than the isolated-word find already
     calibrated; prefer contributor tap-and-tag.

  **Phasing** — *build the framework early, but it won't be "useful" until significant
  data.* v1: contributor tags just the **single word being used** in the sentence at
  record time (captures the boundary *and* the entry link for free). Later: tagging the
  *other* entries in the sentence. Later still — the honest place the machine could earn
  back the "not slept" step: as the corpus grows, accumulate **real Hakli word
  co-occurrence** into a corpus-derived collocation prior (the language's own data, not
  borrowed English intuitions about balls and bouncing), upgrading human-side
  disambiguation into machine-assisted. Not for v1.
- **Distinct Sentence / Meaning icons** — speech-bubble (sentence) and open-book
  (meaning), used consistently across recorder, find, and dictionary.
- **Agent-mediated Withdraw / Erase** — needs the spoken-withdrawal audio artifact so
  it satisfies the Firestore rule for takes recorded via an agent (self-recorded
  takes already work).
- **Speaker-profile screen** — custom avatar upload + masking choice + spoken consent;
  requires image support in `afd-storage.rules`. Deferred.
- **Profile / user card with avatar** — a viewable contributor card: default
  (nature/wildlife combinatorial) avatar, changeable to a chosen/uploaded one. Pairs
  with the speaker-profile screen above (that's the *setup*; this is the *card* others
  and the contributor see). Keep masking/consent front-and-centre.
- **✅ Share a word (10-07)** — "Share this word" under "Say it yourself" on every open
  card (any word, any reader), and on `add.html`'s done screen once the new word is
  public. Opens the phone's share sheet (else WhatsApp) with the word's link and a
  message in the reader's tier: a heard word says "listen — and say it your way", an
  unheard one asks for the first voice. Link preview is the site's og image — static
  hosting never sees `#ent_…`, so a per-word preview would need a server.
- **Bulk withdraw** at word/speaker level, and a **proxy/speaker roster** (one device,
  many speakers) — the roster also makes speaker-level bulk actions possible.
- **Immediate purge** (optional) — a Firestore-onUpdate trigger variant if the daily
  sweep's latency ever feels too slow. Current scheduled sweep is the safe default.

## Ordering / legibility (design decision, not yet built)

- **Dictionary order** — currently plain wordlist order. Decide a *felt, unlabeled*
  order (no visible metric — visible rankings would wrongly signal whose words
  "matter"). Candidate signals: coverage-need (thinnest entries first, to channel
  effort to gaps), completeness (all three groups filled), freshness, or distinct-
  speaker diversity. Leaning coverage-need or completeness. Search stays acoustic.
- Pairs with the lead-card marker above — both are "make the order legible without
  labeling it."
- **Allosaurus phonetic order (candidate approach)** — Allosaurus is a universal
  (language-independent) phone recognizer; run it over each entry's recordings and
  it yields an IPA-ish phone string with no orthography required. Sorting entries by
  that phone sequence gives a *phonetic* order — the unwritten-language equivalent of
  alphabetical: stable, neutral, and, crucially, it ranks **sounds, not people**, so
  it sidesteps the "whose words matter" problem that engagement metrics carry. Fits
  the audio-first ethos (order emerges from the audio itself) and doubles as a
  browsing spine an elder can learn by ear. Open questions: which phone gets the sort
  key when voices differ (pick the lead/nearest recording, consistent with the
  matching policy), how to collapse phones into a coarse sort order that feels natural
  rather than IPA-pedantic, and whether it's the primary order or a tiebreaker under
  coverage-need. Note: we already ran Allosaurus on the legacy corpus during the
  matching study, so the toolchain is known.

## Architecture / consolidation

- **✅ Entry-card unified / find IS the dictionary** — `entryCard` is now lazy (cheap
  header, detail on expand); `find.html` lists every entry as a collapsed card that
  expands in place, carries voice counts collapsed, and has a back-to-all control.
  One card renderer, reached by speaking or scrolling. `dictionary.html` retired into
  a redirect to `find.html`.
- **Front door + naming (remaining)** — `find.html` is now the main surface and the
  recorder (`index.html`) is the "add" module, but the *filenames* still say
  otherwise (index = recorder). Completing the vision means renaming so the landing
  page is `index` and the recorder becomes e.g. `add`/`record` — a routing/rename
  move (deep-links use `index.html#ent` for add, so do it deliberately). Not urgent.

## Housekeeping / refactor notes

- **✅ Cache-bust drift fixed + made drift-proof (08-25)** — the audit found pages at
  `BUILD=b0825a` still loading `afd-core.js?v=b0822b`, with index/find disagreeing on
  the `afd-words` version (b0821a vs b0822b) — they could run different cached
  wordlists. All `?v=` unified to b0825a, and a new `scripts/sync-stamp.sh` now
  propagates the canonical BUILD (read from `find.html`) to every `?v=` and to
  `index.html`'s BUILD; `publish-site.sh` runs it automatically. Workflow unchanged
  (bump BUILD in find.html, publish). Trade: shared files re-fetch every publish even
  if unchanged — tiny files, and "always fresh" is the right call.
- **`entrySlug` lives twice on purpose** — `afd-core.js` (browser) and
  `seed-entries.mjs` (Node, can't read the browser global). They MUST stay
  byte-identical: a drift silently orphans recordings under mismatched entryIds.
  Worth a tiny test that both produce the same id for every wordlist entry.
- **`prompts/` recorder is intentionally independent** — it records UI narration
  (`afd_ui/`) with mic processing ON, which is correct for playback. Do NOT migrate
  it to the corpus's processing-off protocol.
- **✅ `.gitignore` added + cruft untracked (08-25)** — the audit found last session's
  `.gitignore` was never pushed, so `node_modules/` (~5,600 files), both `.bak` files,
  and three debug logs were all tracked (a clone pulled ~15k files). `.gitignore` is
  back, and the one-time untrack command was verified (removes from index, keeps files
  on disk). Since `publish-site.sh` uses `git add -A`, the `.gitignore` now stops any
  of it creeping back. **Manual step (run once in local repo):**
  `git rm -r --cached node_modules && git rm --cached index.html.bak find.html.bak firestore-debug.log test/firebase-debug.log test/firestore-debug.log`,
  then commit alongside the `.gitignore`.

## Multi-language / adding a new language

**Principle: shared codebase, isolated data.** Almost nothing in the hard parts is
Hakli-specific — the consent model, immutable-atom data model, record/find/dictionary
loop, purge, and audio-first UX are all language-agnostic. Expansion is isolation +
configuration, not a rewrite.

- **One Firebase project per language** (not one project with role-gated access).
  Each corpus is a distinct community's cultural property — its own consent,
  governance, archival deposit, funders. Data isolation is non-negotiable here, and
  per-project ownership means a community can take their corpus and walk if they ever
  want to. Same call already made for AFD-vs-tawq.in; it scales.
- **Same code, deployed against different configs.** Fix a bug once, every language
  benefits; no fork drift. "New language" should become "new cartridge."

**Concrete refactors this implies (none built yet):**
- **Per-language config file** — pull the last Hakli-specific bits out of the code:
  `firebaseConfig` (currently inline in each HTML), the wordlist (already isolated in
  `afd-words.js`), and the **bridge script** setting.
- **Bridge script becomes config, not a hardcode** — today Arabic gloss + the
  auto/sound/script tiers assume a script exists. For another language the bridge
  might be Spanish, Swahili, Tok Pisin… or nothing. Config should say whether a
  bridge exists and what it is; when none, the tier toggle collapses to
  picture-and-sound only. The "sound" tier already runs with zero text, so a fully
  unwritten language is just "sound tier as the only tier" — the architecture is
  already there.
- **Opaque entry ids** — `entryIdFor` currently slugs an English id. With no written
  form, use stable opaque ids (`ent_0001`) with the *picture* + a *reference audio*
  as the human-facing identity. Entries are already mutable labels over immutable
  audio atoms, so an opaque id is fine.
- **Audio-promptable wordlist** — for a truly unwritten language the recorder prompt
  can't be text. Emoji pictographs carry a lot but not the whole lexicon (kinship,
  abstractions, local flora/fauna). Deeper move: the *prompt itself becomes a
  recording* — a trusted speaker records "the word for X," and that audio is the
  prompt. Largely already built as the `prompts/` + `afd_ui` spoken-interface pattern;
  generalize it so the whole app is promptable by audio, not text.
- **Archive gloss stays optional metadata** — even an unwritten language usually needs
  a written anchor in a contact language for the ELAR/PARADISEC deposit and for
  researchers. Keep it as metadata never surfaced in the non-reader UI. "Unwritten in
  the app" and "has a catalogue gloss for the archive" don't conflict.

**Non-technical (matters more than the code):** each new language is a new
*relationship* — community, consent framework, authoritative speakers, governance
over what's canonical, and IP that belongs to them. The consent-as-living-control
model is the right foundation but must be re-grounded per community, not assumed to
transfer. The years of fieldwork behind Hakli are the part that doesn't copy-paste.

## i18n chrome + spoken prompts (reconcile into one inventory)

The display tier switches the *word gloss* but NOT the *chrome* — in script mode you
get the Arabic word wrapped in English scaffolding ("Hold to record", "THE WORD",
"Say it yourself", "Withdraw/Erase", "Speaker doesn't know this word", tab labels,
session controls, find's slot labels). Don't fix these piecemeal — half-localized
chrome reads worse than all-English. Do it as one pass, in this order:

1. **Build the i18n mechanism in `afd-core`** — a keyed string table `{ en, ar, … }`
   the display tier reads, so chrome renders in the tier's language (Arabic in
   script; icon/wordless where possible in sound; English in auto). The *mechanism*
   is shared code; the *strings* are per-language config (ties into Multi-language
   above).
2. **That table IS the canonical current chrome inventory** — every user-facing
   string, keyed.
3. **Reconcile with the existing prompt list** (`prompts/index.html` — spoken-Hakli
   narration for `afd_ui/`). It already uses dotted keys (`voice.takeback`,
   `record.hold`, `consent.truth.*`…), so it's nearly the same artifact. But it has
   drifted: it's ahead in places (`voice.bulk.*`, `voice.mask` — not built) and
   behind in others — **missing keys for what shipped**: Erase / "Erase for good?"
   (only takeback/shareagain exist), the dictionary browse, the tier toggle
   ("change how words are shown"), the find-loop nav. Merge to the union, prune to
   what actually exists.
4. **Regenerate the Hakli prompt list from the reconciled keys**, so friends record
   narration for exactly what the app now shows — nothing stale, nothing missing —
   and wire the sound tier to prefer those recorded prompts where present.

5. **Mute / quiet mode (bake into the prompt-audio system).** Distinguish INTERFACE
   audio (spoken prompts, cue chimes, English TTS, auto-play — scaffolding, noise
   once the pattern is learned) from CONTENT audio (the Hakli recordings — always
   wanted). A "mute" toggle silences interface audio only; content playback ignores
   it. It's a SEPARATE axis from the display tier (display = how words are shown;
   mute = whether the app speaks to you), so it's its own small speaker/mute control,
   not a fourth tier. Every interface sound must check the flag from day one. Optional
   later: narration that auto-fades after a speaker completes the pattern a few times.
   Persist the setting shared (afd-core), like the display mode.
   UI (Marty): long-press the sound/Hakli mode on the display toggle to arm
   mute; show a small mute bubble attached to the soundwave (sound-tier) circle
   when it's active — discoverable, wordless, and tied to the tier it belongs to.

   **Built (2026-09-25).** `afd-core.js`: `getQuiet / setQuiet / onQuietChange`
   (persisted under `afd_quiet`, synced across tabs), `mayPlayUI(kind)`,
   `playUI(url, kind)`, and `attachQuietToggle(btn)`, wired to the display
   button on the finder (`#skin`) and the recorder (`#dispSkin`).
   - **Refinement: three kinds of sound, and quiet touches one.** *Content* (Hakli
     recordings) always plays. *Asked* (a long-pressed label, a tapped ▶ or "hear
     in English") always plays, because the person just asked for it. *Narration* (sound
     the app volunteers: arrival hints, between-step guidance) is what quiet
     silences. This is also the rule for the seven spoken/on-screen duplicate
     keys: the six LABELS should match their on-screen text (heard only on
     demand); `result.pick` is NARRATION and is meant to differ from its heading.
   - **Rule for new code:** any sound the app volunteers goes through
     `AFDCore.playUI(url, "narration")`, never a bare `new Audio().play()`.
     Turning quiet on mid-clip stops the clip.
   - **Gesture:** long-press (550 ms) the display button toggles; a plain tap
     still cycles the tier (the click after a long-press is swallowed). Keyboard:
     Shift+Enter / Shift+Space. The mute bubble shows on **every** tier, not
     only sound, because it's a separate axis: a quiet app should never look
     like a talking one. Feedback: bubble + short buzz + a one-line toast
     (`hdr.quiet.on/off`) when the tier shows text; bubble only in sound.
   - Today the only volunteered narration is the finder's `find_hint`, so the
     flag is in place before narration spreads. Auto-fade after N completions is
     still an optional later step.
   - **Now a lighter mode, not silence (2027-01-02, Marty).** The long-press used to
     hold back everything volunteered, permission questions included. A new kind,
     `"question"`, is for a prompt where the person has to decide: the recorder's
     `rec.who`, `rec.consent`, `rec.consent.agent`; Add's `add.share`, `add.reopen`,
     `add.dup`; and `note.lang.ask`. Questions play in the sound view whether quiet is on
     or off. Quiet still holds back `"narration"`: `find_hint`, `add.say`, `add.show`,
     `add.done`, `rec.finish`, `about.welcome`. The bubble is a one-wave speaker now.
   - **The permission step speaks (2027-01-02, Marty).** The gate at the first keep plays
     `consent.truth.world` → `.permanent` → `.revocable` (recorded 9 Nov), after
     `rec.consent` / `rec.consent.agent` once those are recorded. The sheet with the hold
     button plays `consent.give`. Clips in a row go through `AFDCore.playUISeq`.

Net: one keyed inventory drives (a) English chrome, (b) Arabic chrome, (c) the
spoken-Hakli prompts, and (d) the next language's chrome — all from the same source.

**Step toward it (09-22): every Arabic line is now suggestible.** The prompts tool
loads `afd-core.js` and lists all on-screen STRINGS (120) after the 69 spoken
prompts, as a suggest-only section (no recording, not in the progress count).
Their suggestion keys are prefixed `screen:` so an on-screen "record.hold" never
collides with the spoken "record.hold"; `pull-suggestions.mjs` routes `screen:`
approvals into `afd-core.js`, the rest into `prompts/index.html`, and warns if a
suggestion drops a `{spk}`/`{n}` placeholder. Header captions moved into STRINGS
(`hdr.*`). **Open decision (for Dhofari speakers):** 7 keys exist in both lists
with different Arabic — record.hold, record.holding, result.pick,
result.sayityourself, review.keep, review.redo, voice.shareagain. Per key: keep
spoken and on-screen wording separate, or make them one line. *(09-22, later)* Suggesting made findable: the list shows each item's Arabic
(✍️ marks ones suggested from this phone); a closed window now says so on the card
instead of hiding the button; on-screen items open the suggestion box prefilled;
the window state re-reads when the tab returns. Fixed: `.suggestbody` overrode
`.hidden`, so the box was always open and EMPTY on spoken prompts. Admin queue
note now points to `pull-suggestions.mjs`.

## Welcome onboarding — narrated walkthrough (decision; built, pending deploy)

**Split of labour: the animation carries the "how"; the intro text carries the "why".**
The animated walkthrough (`hakli-welcome-walkthrough.html`) demonstrates the mechanics —
find, record (×2), review/keep, sentence, meaning — so the intro lines that used to
restate those same mechanics (`intro.tour.min1/min2/min3/more`) were dropped as
redundant. The intro is trimmed to the spine the animation *cannot* convey — purpose and
trust: `what → new → yours → (waits) → why`. Rationale recorded so it isn't relitigated:
a silent-looping animation shows the steps better than words for a non-reader, but it
cannot say *why this matters* or *your voice stays yours* — that is the text's job.

- **Single shared listen button** drives one narrated arc: openers (`what`, `new`) play
  while the animation is held at its first frame → the animation runs once, posting a
  per-scene cue so the parent plays the matching `howto.*` clip as each scene lands →
  closers (`yours`, `waits`, `why`) play as it finishes → silent looping resumes. One
  `<audio>` element in the parent, so the intro and scene narrations never collide.
- **`howto.types` retired** — the animation has no "choose word / sentence / meaning"
  screen (the sentence and meaning scenes tap the card's "Add a sentence" / "Add a
  meaning" — tabs until 10-12), so that clip had no playback surface. Narration set
  is now 5 intro + 5 howto = 10 clips: `intro.tour.{what,new,yours,waits,why}` and
  `howto.{find,record,review,sentence,meaning}` (+ `howto.add` on 10-12: 11 clips).
- Scene beats are 8–9 s and clips ~3–5 s, so cues never overlap; a late clip is simply
  cut off by the next scene, which matches the visuals. The standalone (non-embedded)
  walkthrough still loops silently — narration only runs when embedded in `welcome.html`.
- `waits` kept for now (fieldwork connectivity reassurance); one-line drop if trimmed.
  *(10-15: dropped from the welcome — see Welcome v2 below.)*
- Copy (Arabic + English) is draft — **not yet reviewed by local speakers.**

**Welcome v2 — the front door, cut to one idea (10-15, before any R1 take).**
Teaching is layered: (1) the welcome, one idea; (2) how-to segments, one job each;
(3) help at the point of need (the long-press narration, R3–R10); (4) the reference
card for stewards; plus a helper kit for the relative holding the phone. The welcome
is layer 1 only — *find it, hear it, add your voice* — in three scenes, ~35 s:
- **Find & hear** — the finger now taps ▶ and a voice plays. The old cut never showed
  hearing, the heart of the app. New clip `howto.hear`, caption `wt.find.hear`.
- **Add your voice** — the finger taps «سجّل صوتك» on the result first (new caption
  `wt.card.say`); the old cut jumped straight into the recorder.
- **A new word** — unchanged. `wt.close` reworded: "Find it. Hear it. Add your voice."
- **Sentence and meaning left the front door** (second-visit skills). They are how-to
  segments: `hakli-welcome-walkthrough.html?scene=sentence` (also `find`, `hear`,
  `record`, `meaning`, `add`, or a comma list), looping, no close caption.
- **R1 is 8 clips** (was 11): what · find · hear · record · review · add · yours · why.
  `howto.sentence`/`howto.meaning` → R11 "How-to segments"; `intro.tour.waits` → R10
  (for the moment an upload waits for signal); `intro.tour.new` retired (`howto.add`
  says it). Renumbered on purpose; nothing had been recorded.
- The phone's mic row matches #51: ⌨ on the right and + on the left over the list;
  over a result the back control takes the ⌨'s place.
- The timeline now runs every step passed since the last frame, in order (a slow
  frame or a background tab used to skip a step and leave the screen half-set).
- Still to build: a typed-search beat in `?scene=find`. *(2027-01-02: "record for someone else"
  is built, see "Record an elder" at the end, with the helper sheet. "Take your voice back" was
  declined 2026-12-30.)*
- **Result card redrawn (10-19):** the walkthrough's result is now the word's own card,
  as the dictionary draws it since the 10-14/10-16 card changes — picture, name, the big
  amber play, the word's voices as faces with "+ Add a recording" under them, then the
  sentence and meaning slots; the hint over it says «ها هو». The finger taps that play
  (hear) and that "+ Add a recording" (add your voice). Not drawn, on purpose: the
  first-time speaker step in the recorder (sign-in, how you appear, about the speaker)
  — that is the "record for someone else" segment still to build.
- **The how-to page (`howto.html`, 10-15):** the six segments as tiles; tap one to
  watch it (narrated once in Hakli when its `howto.*` clip is recorded — R1 and R11 —
  then looping). Each has its own link (`howto.html#hear`) for WhatsApp. Words are
  `wt.howto.*` (end of A10). Linked from the foot of `welcome.html`, not from the app.

## Speaker origin visibility — hidden by default, dialect-scoped, opt-in public (built 2026-10-13)

**Built (2026-10-13), as decided below plus these choices:**
- **Readers** are a Firebase custom claim, `dialectReader` (scripts/grant-reader.mjs, Admin SDK;
  `--list` / `--revoke`). They READ `/private` — town, tribe, age band and gender, all of it,
  for variety analysis — and never write. The claim counts for nothing on an anonymous sign-in.
- **Opt-in public is the TOWN ONLY**, in its own doc `afd_speakers/{id}/public/origin`
  `{town}`, so tribe, age and gender can never come along. It is readable only while the card
  is `public` AND `grant.publicOrigin` is true — turning it off, or withdrawing, hides it at
  once even before the doc is taken down. Only the speaker's steward writes it, only then.
- **The speaker chooses it**: a fourth permission on the recorder's permission card ("Show my
  town to everyone who hears my voice"), off by default, saved as `grant.publicOrigin`
  (consent version `cv_2026_10`). Spoken line `consent.truth.town` added to the consent prompts.
- The dictionary shows the town under that speaker's voices (afd-card.js `publicTown`),
  in the display mode's words when it is one of the suggested towns.
- **Archive deposits** carry reader-level origin, marked restricted access (export `archive` profile).


**The point of collecting town/tribe is dialect derivation, not public display** — so
origin/tribe/pseudonym should reach the people doing linguistic work, not the open
public. Three tiers, decided:

1. **Steward-only (default).** The managing steward always sees the origin they entered.
   This is the current design intent — origin lives in the steward-only
   `afd_speakers/{speakerId}/private/{doc}` subdoc.
2. **Qualified readers (the dialect-work tier).** A limited set of authorised users may
   read origin across speakers for variety analysis. This needs a role mechanism that
   does NOT exist yet: `isManager()` is per-recording consent authority (creator or that
   speaker's steward), not a global research role. Options — (a) Firebase **custom auth
   claims** set by an admin: cheap in rules (token-carried, no extra read) but needs an
   admin process to grant; (b) an **allowlist doc / members collection** checked in
   rules: self-serve to manage but costs a `get()` per read. Leaning custom claims.
3. **Fully public — opt-in per speaker.** Only if the speaker/steward elects it, via a
   `showOriginPublic` flag on the subdoc, enforced in its read rule
   (`allow read: if steward || qualifiedReader || resource.data.showOriginPublic == true`).

**Live gap — RESOLVED (2026-09-15).** Previously the app wrote `origin`/`ageBand`/`gender`
into the *world-readable* public `afd_speakers` doc, contradicting the rules' own comment
that identifying fields belong in the private subdoc. Closed: the `{uid}` → `{speakerId}`
re-key shipped, and the recorder now writes only non-identifying fields to the public card
(`stewardUid`, `consent`, `grant`, `viaAgent`, `masked`). Town/tribe **and** `ageBand`/
`gender` now live in the steward-only `afd_speakers/{speakerId}/private/profile` subdoc,
guarded by a read+write rule that matches the parent doc's `stewardUid`. Decision (2026-09-15):
age and gender follow origin into private rather than staying on the public card — they're
speaker-identifying in a small community, and the public card never displayed them anyway.
"Hidden by default" is delivered; the qualified-reader tier and opt-in-public promotion
below remain forward design for if/when a speaker elects wider visibility.

## Consent edge cases — decided 09-22 (don't relitigate)

- **New take for an ERASED speaker → uploads hidden, bytes kept.** Not refused, not
  purged. Consistent with "withdrawal ≠ deletion; bytes survive." The rules enforce
  it: while a card is `withdrawn`/`deleted`, a recording can only be created with
  `allowPlayback:false` (test: "speaker card is honoured").
- **Bulk "share again" (roster restore) also re-exposes takes that were withdrawn one
  at a time.** Accepted as-is — restore is the steward's deliberate act. Revisit only
  if a speaker is surprised by it in the field.
- **`welcome.html` is not linked from inside the app — on purpose.** It's the
  outward-facing page you hand out (WhatsApp, flyers); OG image/title already set.
  Entry to the app is `index.html`.
- **Rules tests run one file at a time** (`--test-concurrency=1`, now the `npm test`
  default). All files share the `afd-dev` emulator project and wipe data per test;
  run in parallel they erase each other's seeds (false "Null value" / "no ruleset"
  failures). Run: `firebase emulators:exec --only firestore,storage "cd test && npm test"`.

## External (non-AFD)

- **Scott's `tawq.in` `server.js`** — the expired-token string-mismatch auth bypass
  (`"Expired Token"` vs `"Expired"`). Fix written; still needs sending to Scott.

## Search vectors kept apart from the voices (2026-10-19)

- The embed trigger writes `afd_vectors/{recordingId}` (server-only; rules deny every phone) and leaves the recording with small fields: `repSpans`, `nReps`, `repDistance`, model/layer.
- The matcher loads `afd_vectors` and joins by recording id; whether a take is searchable still comes from the recording doc (consent, playback, hidden). Takes not yet moved still work from the old place.
- Purge deletes the vectors with the take. Export reads `repSpans`.
- One-time move: `scripts/move-vectors.mjs` (look only / `--apply`), after the matcher deploy. Steps in DEPLOY.md.
- Why: a word with 10 voices was ~100 KB of numbers no phone uses — the biggest cost for people on prepaid data.

## Reports, holds and steward notes (2026-10-26) — decided, built; deployed

Limiting voices and word cards from people with bad intent. **Decided (don't relitigate):**
trust by default, hold after a report; **one report is enough** (no counting, no votes —
flat hierarchy, and it can't be rallied against a rival family); a steward decides;
**moderation is not consent** — withdrawal stays the speaker's own act.

**Narrowed 2027-01-02 (Marty's choice):** only a 🙅 *not my voice / no permission* report
hides a voice or word before a steward looks. 🚫 rude, ❌ wrong word and ❓ something else
queue, and the thing stays up, so one mistaken or ill-meant report can't silence a speaker.
Still no counting. Because most reports no longer hide anything, `afd-watch` emails about
new ones at its next check (every 30 minutes) and the morning digest says how many wait.
Closing a report that held nothing doesn't stamp `modClearedAt`, so a later
no-permission report can still hide that voice. Known limit: a false no-permission report
still hides a voice until a steward clears it (after that, no report can hide it again).

- **Report** (`afd-flag.js`): a quiet ⚑ beside anyone else's voice, and "Report this
  word" under Share on any card but your own. Four pictograms (🚫 rude or hurtful ·
  ❌ wrong word · 🙅 not my voice / no permission · ❓ something else), plus the reason
  **spoken**, optionally. One report per person per thing: `afd_flags/{entryId}~{recordingId|card}~{uid}`.
- **Hold** (no-permission reports only): the report and the hold go in **one batch**; the rules allow the hold only
  when that report exists with that reason (`getAfter`). A held voice gets `heldAt` and
  `allowPlayback:false`, so it leaves listening, search and the counts, and afd-revoke
  rotates any link already handed out — no new server code. A held contributed word gets
  `heldAt` and leaves the dictionary like a hidden one. Seeded words can be reported but
  not held. Not your own voice or word (you withdraw or remove those yourself).
- **The speaker while held**: sees "a steward is looking at this voice"; can still
  withdraw or erase; can't make it playable (rules: no `allowPlayback:true` while
  `heldAt`/`modHiddenAt`).
- **Steward** (`steward.html` → *Reports*, `#reports`): grouped per thing, every report
  with its pictogram, who, when, and the spoken reason; play the held voice (stewards
  may now read any take, Firestore + Storage). **Looks fine — show it** releases the hold
  and stamps `modClearedAt` (later reports still queue but no longer hold — stops
  re-hold harassment); it plays again only if its speaker's own consent says so.
  **Keep it hidden** → `modHiddenAt` (voice) / `hiddenAt` (word), with **Show again**.
  Every decision stamps `modBy`; the reports get `resolvedAt / resolution / resolvedBy`.
- **Note to the contributor** (`afd_notices`): reason pictogram + spoken note and/or a
  short text, to whoever recorded the voice (for a proxied elder, the agent who
  relays it) or added the word. Shown on their next sign-in in the dictionary; OK marks
  it seen. In case it wasn't deliberate.
- Tests: `test/moderation.rules.test.mjs` (37/37 passing in the emulator, 11-08),
- **Not built (next, if wanted):** suspending an account (block its new uploads and hide
  its voices in one go — needs a collection-group index on `recordings.uid`); reporting
  a written spelling (stewards can already hide one); a rate limit on reports per
  account per day if holds get abused.


## Voice notes (2026-11-09) — from the field; built

Hakeem (Dhofar, 11-09) wanted to skip the meaning ("everybody knows *father*") but
explain *my father*. **Decided:** a fourth slot on every card, **🗒 voice notes**, for
talking *about* the word — use, a story, another form — in **any language**.

- **The one exception to one-language-per-instance.** A note's language is asked once,
  right after Keep, in the page (`AFDCore.ask`): the instance language · Arabic ·
  English · a mix (`mul`), each ▶ playing its recorded name (R2.12–16). Closing the
  question = the instance language. Stored as the recording's `lang` (rules already
  allowed it). Word, sentence and meaning takes are still never asked.
- **Never a search match.** The embed trigger writes only the checksum for `type:"note"`;
  the matcher's `searchable()` skips notes too. *Needs `bash scripts/deploy-trigger.sh`*
  (and `deploy-service.sh` when convenient) — until then a note is embedded like any take.
- Up to 60 s (other slots: 12 s). Same consent, playback and report rules as any voice.
  Not in the card's 🔊 💬 📖 counts.
- **Deferred:** "other forms" (*my father* as its own findable form) — Marty wants to
  understand the construction first (likely a possessive said fast enough to sound fused).

## After the first prompts session (2026-11-10) — from the field
- **Narration plays only in the sound view.** Spoken hints the app volunteers (`find_hint`,
  Add's steps, a question sheet's spoken question) surprised readers in the Arabic view.
  `AFDCore.mayPlayUI("narration")` is now true only in the sound view (every page's
  default) and not quiet. A tapped 🔈 / ▶ ("asked") still plays in every view.
- **Prompts tool record button = the rest of the app.** Hold and speak, let go to stop;
  a quick tap starts it and the next tap stops it. The button and a line under it
  (English + Arabic) always say what stops it, with a pulsing ring while live.
- **Meaning takes → voice notes:** `scripts/meanings-to-notes.mjs` lists meaning takes and
  moves the named ones (`id:lang`) into notes, dropping their search vectors. Also sets
  a note's language. `--undo` puts one back.
- **`scripts/session-check.mjs`** (read-only): after a session — prompts recorded vs the
  R1/R2 lines the app plays, voices by slot (public, searchable), things to fix, phone errors.

## Languages named one way; a way out of Add (2026-11-10)
- **Pills mark translations and a note's language; bold amber marks Hakli.** `AFDCore.langPill(code)`
  names each language in itself (حَكلي · عربي · English), the same in every view; the
  instance language's pill is amber-tinted (echoing the bold Hakli word), every other pill
  neutral. Used on voice notes, Add's translation boxes, and the open card's English and
  Arabic (hidden on closed cards, so the list stays clean). Order everywhere: Hakli · Arabic · English.
- **Add: leaving on purpose.** "Back to the dictionary" on the first step (the word waits,
  as with the glyph); "Throw this word away" on every step once there's something to lose,
  asking in red with Keep as the safe answer. Leaving any other way never deletes a word.

## A voice note's language can be corrected by whoever uploaded it (2026-11-10)
- **Tap your own note's pill.** On a voice note you uploaded (as the speaker, or recording on an
  elder's behalf), the language pill is a button (outlined, with ▾). It asks the same question as
  Keep (Hakli · Arabic · English · a mix, ▶ for each recorded name); picking one saves it at once,
  closing it changes nothing. Other people's pills stay plain text. Not in the sound view, which
  shows no pills; a steward can still use `scripts/meanings-to-notes.mjs <id>:<lang> --apply`.
- **Rules:** a fourth recording-update branch: the uploader (`uid`), on a note (`type` or `phase`
  = note), not erased, may change `lang` and nothing else, to a language code. Word, sentence and
  meaning takes stay frozen. Tests: `test/note-lang.rules.test.mjs`; browser scenario in
  `voice-notes.browser.mjs`. **Deploy the Firestore rules with the site.**
- Notes are never search matches, so a change needs no re-indexing.


## Mode marks: one letter per display mode (2026-11-22)
- The wordless display toggle (`#skin` on the finder and Add, `#dispSkin` on the recorder) now
  shows a single letter per mode, each the initial consonant of *ḥakli* in its own script:
  **sound** (Hakli) = the Dhofari **ḥ** from the HGR decipherment — replacing the headphones icon
  that Hakli readers found unmeaningful; **script** (Arabic) = **ح** (ḥāʾ, Amiri); **bridge**
  (Arabic · English) = **H** (Spectral).
- Icons are inline SVG outlines filled with `currentColor`, so they follow the theme. `SKIN_ICON`
  (index.html, add.html) and `DISP_ICON` (recorder.html) are kept identical. The favicon and the
  brand mark are unchanged.


## Steward citation-form flag (2026-11-23)
- **The recorder never asks "is this a headword?"** That is a metalinguistic call a non-reader
  would misapply — the same reasoning that keeps recording language to one instance-wide default
  rather than a per-take toggle. The word · sentence · say-something slot already carries it: a take
  in the **word** slot is the citation form. Any citation-vs-connected-speech judgment (the
  *indoh / in doh* register difference) is a steward call made after the fact, not a question put to
  the speaker.
- **The control.** In `steward.html`, each voice in a card's word slot gets a reversible
  `☆ citation form` / `★ citation form` toggle beside its ▶ and move (→) buttons. It is **not
  canonical**: several takes on a card may be marked (unlike the prompt-take `canonicalTakeId`
  picker), and marking changes nothing a viewer sees — the card keeps its flat, undated set of
  voices. Marking writes a steward-only provenance-ledger event (`markcite` / `uncite`), beside the
  existing join/refile events.
- **Data.** A mutable `register: 'citation'` label on the recording doc — immutable recordings,
  mutable labels. Only ever set by a steward via the update rule; never written at create, and not
  mirrored by a refile (a moved take is re-judged on its new card).
- **Rules:** a steward-only recording-update branch — on a word take (`type` or `phase` = word),
  only `register` may move, and only to `'citation'` or absent. No consent, playback, slot, matching
  or viewer effect; a held/hidden take is untouched. Tests: `test/citation.rules.test.mjs`.
  **Deploy the Firestore rules with the site.**
- **Inert for v1 (deferred):** the flag does not surface to viewers (no "how's it said on its own?"
  play-first) and does not feed the matcher or dictionary ordering. It accumulates as steward QC
  and is the natural sort-key candidate for the later Allosaurus phonetic ordering; surfacing and
  ordering are separate decisions taken once there's data.


## A card with no Hakli spelling yet — leave the header light (2026-11-23)
- **Decision: no change — the current light display stays.** When a card has no Hakli spelling, the
  header carries no bold word: the card leads on its picture + voice, and the gloss stays the small
  grey line (Arabic in script mode; dark English + grey Arabic in bridge mode, since the bridge
  language is meant to stay readable). The `bold amber = Hakli only` invariant already holds — amber
  weight-700 is only ever a `.spell`, and with no spelling nothing is bold. This is already how
  `afd-card.js` renders; no code change.
- **Why not darken the Arabic.** We looked at making the lone Arabic gloss dark (ink) or a dark 22px
  headword so the card wouldn't look empty. Rejected: a dark Arabic word reads as *"the word is
  Arabic,"* which undercuts the Hakli-first intent (the pull toward it is print-dictionary habit); a
  larger dark variant also has to shrink **and** grey out when a real spelling arrives, a jarring
  reflow after the card spent its empty life implying Arabic was the headword. The faint grey is a
  feature, not a gap: it signals the card is unfinished — still lacking its Hakli — which is true.
- **Constraint handed to the seeding work (D-A / seed glosses).** The spellings model is deliberately
  flat — every spelling equal, **no ranking, no `approved` flag** (`afd-firestore.rules` spellings
  block; `afd-card.js` header) — and anything written into `afd_entries/{id}/spellings` renders as
  the bold headword at once. So a seed's **scanned Arabic-letter candidate spelling must never be
  written into `spellings`.** Hold it as a review-only field on the entry doc (e.g.
  `spellingCandidate`) until a contributor or steward writes a real spelling; it becomes the bold
  word only then. This keeps "spellings are equal, no approved flag" intact while honouring "never
  auto-promote the scan." Applies when seeding is built — not now.


## Seed and contributed words are the same thing (2026-11-23)
- **Decision (D-A, option A): git owns a seed's wording; otherwise a seed is just a card.** The
  seed/added barrier is artificial — a dictionary wants some starting words, but once a card exists
  nothing should treat it as a separate class. (Motivating case: a seed can be *wrong* — "barber"
  has no Hakli word — so a steward must be able to hide it like any card.) The scanned wordlist in
  `afd-words.js` + `seed-entries.mjs` stays the source of truth for a seed's **initial** gloss /
  translations / emoji; everything else about the card is uniform.
- **Already uniform (no change needed).** Seeds and contributed cards share one `afd_entries` shape
  and one render path, so a voiceless seed and a voiceless contributed card look identical (thumbnail
  + "add your voice"). Wording edits already work on seeds: `faceEditOK` / `translationWriteOK` are
  not contributed-gated, and `seed-entries.mjs` skips any field of a word that carries `editedAt` — so
  an in-app edit to a seed's gloss/emoji sticks and the next seed run won't clobber it. Tags, voices,
  spellings, the citation flag (D-C), join/refile and the provenance ledger all already treat a seed
  like any card.
- **The one real gap, now closed: steward moderation.** Hide / hold-release / "looks fine" / photo
  takedown were gated on `isContributed()` (`source == 'user'`), so a steward couldn't hide or clear
  a seed. Dropped `isContributed()` from those steward branches in `afd-firestore.rules`, so steward
  moderation applies to any entry. A seed with no `createdBy`/`createdAt` now reads "seeded (from the
  wordlist)" in the steward row instead of a blank "added … by ?".
- **Deliberately NOT changed: public auto-hold.** A public flag may *report* a seed (it surfaces to a
  steward) but still can't *auto-hold* one — `isContributed()` stays on that branch on purpose, so a
  single community flag can't hide a curated word. Only a steward hides a seed. (Test:
  `moderation.rules.test.mjs` — "a seeded word can be reported but not held" + the new D-A steward
  cases.)
- **Carries forward (from D-B):** a seed's scanned Arabic-letter *candidate* spelling must never be
  written into `afd_entries/{id}/spellings` (flat, unranked — anything there renders as the bold
  headword); hold it as a review-only field until a real spelling is written. Applies when the
  ~150–180-gloss seeding is built.
- **Files:** `afd-firestore.rules` (steward moderation branches seed-inclusive), `steward.html`
  ("seeded" row label), `afd-core.js` (`stw.seeded` string — Arabic MSA draft, flag for review),
  `test/moderation.rules.test.mjs`. **Deploy the Firestore rules with the site.**
- **2026-12-15: "barber" taken out of the seed list.** Hakli has no native word for it. Removed
  from `afd-words.js` and from `data/concepts.json` (its link and `local:hakli/barber`, the only
  local concept). Checked first: `afd_entries/ent_barber` had 0 public voices and no spellings.
  `seed-entries.mjs` never deletes, so the Firestore card stays; hide it (`hiddenAt`) to keep it
  out of search.
- **2026-12-15: stewards can hide a built-in word from `steward.html`** (Marty chose this over
  dropping the built-in/contributed split). Two gaps closed: the steward page listed only
  `source == "user"` words, so there was no button for a seed; and the browse list in `index.html`
  built seed cards from `afd-words.js` without checking `hiddenAt`, so a hidden seed stayed listed.
  Now: a **Built-in** tab (seeds A–Z, Hide / Show again, no review queue); `index.html` drops a
  seed that is hidden, removed or joined; the recorder's walk skips one. **Kept on purpose:** a
  hidden seed stays in `afd-words.js`, because `withdrawSpeaker` (afd-card.js) finds takes on
  seed-list words plus contributed words, so taking a word out of the list could strand a private
  take there. Prefer hiding to deleting from the list; delete only after
  `node scripts/word-voices.mjs <word>` shows no takes at all. Why not drop the distinction: the
  list in the file is what the recorder walks and what withdrawal scans, so moving it into
  Firestore is days of work on the consent path for no visible gain. Test:
  `test/browser/builtin-hide.browser.mjs`.


## Seeding pipeline: the glossing sheet feeds the wordlist (2026-11-23)
- **The glossing Google Sheet is an authoring surface, not a live source.** One tab per notebook
  page; Hannan (Fatma's sister) fills the Arabic gloss, Fatma confirms the Hakli. git owns the
  wording: `scripts/sheet_to_words.py` bakes a *confirmed* tab's rows into `afd-words.js`, which is
  committed, and `seed-entries.mjs` then writes them to Firestore. The app and recorder never read
  the Sheet, so they stay offline-safe in the field — consistent with the private-build posture.
- **Pipeline:** Sheet → download as .xlsx → `python scripts/sheet_to_words.py <file> --tab "<tab>"
  [--apply]` → `afd-words.js` → `node scripts/seed-entries.mjs`. Dry-run by default; run `--apply`
  only on a tab Fatma/Hannan have confirmed. Idempotent — it skips ids already in `afd-words.js`, so
  an in-app edit is never clobbered (the `editedAt` guard in `seed-entries.mjs` covers the Firestore
  side). Emoji are still assigned separately by the existing concepts pass (`apply-concepts.mjs`).
- **Provenance (decision): git is the owner; the Sheet is upstream.** Each sheet-derived word carries
  a batch-level `src` (e.g. `nb:body-parts`) that `seed-entries.mjs` writes as `seedSource` on the
  card — steward-visible, never public, and distinct from the original hand-authored words (which
  have no `src`). **No individual names on cards:** Fatma's and Hannan's names stay in the Sheet and
  our notes, per the attributable-to-the-project posture.
- **D-B honoured:** Fatma's written Hakli imports as `spellingCandidate` (+ `spellingCandidatePl`) —
  a review-only field, never written into `spellings` and never the bold word on its own. A steward
  promotes it later (promote-to-spelling control still to build). The `editedAt` guard also strips
  the candidate on re-seed, so a promotion or clear sticks.
- **Two doors, same card (D-A):** a word can enter as a seed (this pipeline) or be recorded fresh in
  the app — both are the same card. So English can be deferred: Fatma records Hakli-first and the
  gloss fills in later, without blocking.
- **Files:** `scripts/sheet_to_words.py` (new, Python + openpyxl — an author-time tool, not shipped
  to the app), `scripts/seed-entries.mjs` (writes `spellingCandidate`/`seedSource`; edit-guard now
  covers the candidate), `ROADMAP.md`. The steward control to promote a `spellingCandidate` is built
  — see below.


## Promote a candidate spelling (2026-11-24)
- **Closes the loop on seeding.** Seeding writes a review-only `spellingCandidate` onto a card
  (Fatma's written Hakli); this adds the steward control to act on it. On a card with a candidate,
  the steward sees it and gets two actions: **Make this the word** (promote) or **Dismiss**.
- **Promote is project-attributed, never personal.** It writes the real spelling under a reserved
  `seed` writer (`by:'seed'`), not the steward's uid — so a promoted spelling credits the project,
  not the steward. This matters because the steward is herself an Omani collaborator; her name must
  stay off the data (the card only ever shows a *known steward's* display name as a spelling's
  author, and `seed` isn't one, so it shows the word with no name). Both actions clear the
  `spellingCandidate` from the entry and write a ledger event (`promotespell` / `dismisscand`).
- **A promoted spelling is otherwise ordinary** — it lands in the `spellings` subcollection, flat and
  unranked like any other, and becomes the bold word via the normal path. A steward can remove the
  seed spelling again; the usual steward *hide* also applies.
- **Rules:** a steward-only create branch for a `writer == 'seed'` spelling (`by` must be `'seed'`), a
  steward-only delete of the `seed` spelling, and an entry-update branch letting a steward clear only
  the candidate fields (can't piggyback another change). Regular users' own spellings are unchanged.
- **Files:** `afd-firestore.rules`, `steward.html` (candidate display + promote/dismiss + two ledger
  rows), `afd-core.js` (`stw.cand.*` / `stw.ledger.promotespell|dismisscand` — appended at the end of
  the table so review numbers don't shift; Arabic MSA draft, flag for review),
  `test/spelling-candidate.rules.test.mjs`, `test/browser/prompt-numbers.json` (refreshed).
  **Deploy the Firestore rules with the site.**

## One look and one sign-in for the steward pages; Arabic first everywhere (2026-12-30)
- **The steward pages share their parts.** `steward.html`, `prompts/admin.html` and `warm.html` each
  carried their own copy of the colours, menu, sign-in form and steward check, and had drifted. They
  now use `afd-tools.css` (look), `AFDTools.mountHead` / `mountSignin` (the same five menu items, in the
  same order, with the current page marked) and `afd-steward.js` (sign-in plus the `afd_admins/{uid}`
  check). A change to any of these goes in the shared file, never back into a page.
- **`prompts/admin.html` checks for a steward before it shows the panel.** It used to show it to any
  named account; the rules refused the writes, so this was confusing rather than unsafe.
- **`prompts/index.html` keeps the account you are signed in with.** It used to sign in anonymously on
  every visit, which replaced a contributor's or steward's session on the whole site. It now does so
  only when nobody is signed in.
- **Bilingual mode is Arabic first on every page.** The finder's hint and the word card's labels were
  the last places with English on top. The *word's own gloss* is not a label: it stays as decided under
  "A card with no Hakli spelling yet".
- **Retired lines keep their number.** `AFDCore.RETIRED` names lines no page shows any more. They stay
  in `STRINGS` so review numbers never shift, but the prompts page no longer asks anyone to review
  them. A test fails if a page starts using one again: take it out of `RETIRED` then.
- The Arabic for `warm.*` and `ptool.*` is a draft and needs review. No rules change.

## English inside the Arabic page (2026-12-30)
- An English line set in a right-to-left page drew its full stop or question mark at the wrong end. The
  shared builders (`tHTML`, `askHTML`, the card's pairs, the find hint) now wrap English in
  `<bdi dir="ltr">`, which leaves the line's alignment alone. New bilingual markup should do the same;
  `strayMarks()` in test/browser/lib.mjs finds any that don't.
- The recorder's two hand-over sheets (withdraw, spoken consent) showed only English in the bilingual
  display. The speaker reads them on someone else's phone, so they lead with Arabic now.

## Send one voice (2026-12-30)
- **Every voice other people can hear has its own "send this voice".** It answers the likeliest first
  use: a grandchild sending a cousin their grandparent's own take, not just the word's first voice.
- **It goes as a link, never a file.** `index.html#ent_…/code` opens the word with that voice on
  top. A link plays only while the speaker shares the voice; a file in a chat can't be taken back.
- **The link gives nothing away.** The message names the word, never the speaker. If the voice was
  withdrawn, held, hidden or erased, the page says only that it isn't available any more.
- **Asking first.** Sending someone else's voice, or one recorded for someone else, asks "Have you
  asked the speaker?" each time. Your own voice goes straight to the share sheet.
- **It plays on opening**, and when the phone refuses sound before a first tap (most do), one large
  Listen button pulses until it's tapped. It stands in for the card's own ▶, so there is one to find.
- **The link carries a short code, not the recording's id** (`voiceCode`): the id spells out the
  speaker's code and the time of recording, and a link stays in people's chats.
- A link still finds its voice after two cards are joined (`refiledFrom`). It does not follow a voice
  moved on its own to another card: the old card says it isn't available.
- **"Send to a friend" sends a link too** (card and add.html's done screen). It used to attach the
  first public voice as an audio file (10-07). That kept playing after a withdrawal, and the consent
  wording is about listening "in the app". The WhatsApp audio encoder went with it, and opening a card
  no longer downloads a voice just in case. The done screen's link opens on the take just made.
- `send.voice.*` Arabic is a draft for review. No rules or index change.

## Record an elder: how-to clip 7, and whose consent it is (2027-01-02)
- **The clip** is `howto.html#elder` (`?scene=elder`), for a younger relative recording someone who may
  not read. Their yes is shown twice on purpose: face to face before the phone is out ("if they say no,
  don't record"), then aloud in the app before anything is kept. It ends with both listening together.
  Captions `wt.elder.*`; spoken lines `howto.elder` and `howto.elder.yes` at the end of the how-to section.
- **"Someone else's voice" now means a new speaker code.** Consent is filed per speaker code, and ticking
  the box used to leave the code alone. On a phone whose owner had already consented, an elder's voice was
  kept and uploaded on the *owner's* consent, with no question asked. Ticking now gives the new person a
  code of their own, so the permission sheet always opens; unticking returns to the owner's code.
- **"Switch speaker" ticks the box too**, and a reload on an elder's code keeps it ticked. Before, the
  phone's owner could record on under the elder's code.
- **New codes are never counted up** (`_01` → `_02`): that could land on someone recorded earlier, whose
  consent would then cover the new person. `freshSpeakerCode()` uses the time instead.
- The same elder recorded again after the box was unticked is asked again and gets a second code. That
  is the safe side: the app can't know it is the same person.
- The printed helper sheet lives in the project's files, not here. Arabic is a draft for review.

## What a sentence means (2027-01-02)
- **Hakli sentences are not spelled out.** Arabic letters miss about six Hakli sounds and English letters
  are worse, so a sentence recording carries its *equivalent* in Arabic and/or English instead. Cutting
  the audio into words was turned down too: cumbersome, and it distracts from getting the words. Later, if at all.
- **Word by word is optional**, folded under the two meanings: what each Hakli word means, in the order it
  is heard, parted by commas (or by spaces when there are none).
- **It is a label on the recording** (`meaning: { ar, en, words }`), not a second collection: it is hidden,
  moved and erased with the voice, and every export already carries it. Each part names its writer. Anyone
  signed in fills an empty part; a written part changes only by its writer, the uploader or a steward.
- **It never stands in the way of recording.** The recorder asks nothing; the form is on the card.
- **Translating in bulk** (`afd-translate.js`): every public sentence in one list, play or play slowly, Arabic
  then word by word, "Save and next" plays the next. It is a tab on the steward page and a page of its own,
  `translate.html`, for a translator. That page needs only an ordinary sign-in: making a translator a
  steward would also let them hide words, move voices, hear withdrawn and reported ones and read help messages.
- **`sentences.jsonl`** in both export packages pairs each sentence with its meaning and with recordings of
  the card's own word said alone, and marks which voices may be given to a speech model (`mlTraining`).
- Deploy order: `firebase deploy --only firestore:rules` first, then publish. Before the rules are out,
  saving a meaning says it couldn't. `mean.*`, `trans.*` and `stw.todo.mean` Arabic is a draft for review.
