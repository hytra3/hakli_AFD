# Audio First Dictionary — how to run it

Open this folder in VS Code. Everything is a **Task**, so you never have to
remember commands:

> **Terminal → Run Task…**  (or `Ctrl+Shift+P` → "Run Task")

Then pick one:

| Task | When to use it |
|------|----------------|
| **AFD: Publish site to GitHub** | After editing `find.html` or `index.html`. Commits + pushes; the live site updates in ~1 min. It asks for a short "what changed" message. |
| **AFD: Deploy embed service** | After editing `embed_service/app.py`. Rebuilds the matcher on Cloud Run (slow — bakes in the model). |
| **AFD: Deploy trigger** | After editing `embed_trigger/main.py`. Redeploys the auto-embed function. |
| **AFD: Deploy revoke** | After editing `revoke/main.py`. Redeploys the function that kills old playback links when a take is withdrawn. |
| **AFD: Deploy purge** | After editing `purge/main.py`. Redeploys the nightly clean-up (erased voices, then removed or empty contributed words and their photos). Keeps its settings and prints them, so you can see whether it really deletes (`PURGE_DRY_RUN=0`). |
| **AFD: Deploy voice counts** | After editing `voice_counts/main.py`. Keeps each word's public-voice counts on the word, so the dictionary lists every word in one read. **First deploy only:** then run `node scripts/backfill-voice-counts.mjs` once. |
| **AFD: Deploy watch** | After editing `watch/main.py`. Redeploys the alerts / morning digest / Help counter function and its two schedules. First time: see *Usage counts, alerts, the morning digest* below. |
| **AFD: Health check the service** | Any time, to confirm the matcher is alive. |
| **AFD: Reindex search cache** | Rarely needed — search reloads itself every 5 minutes. Use it to pick up new recordings immediately. First time only: `bash scripts/reindex.sh --setup` gives the service its admin token. |

After publishing, **hard-refresh** the page in the browser: `Ctrl+Shift+R`
(the plain refresh keeps the old cached copy).

---

## The pieces, and where they live

- **The site** — GitHub Pages at **hakli.app**, updated by the **Publish** task
  (`scripts/publish-site.sh`, which also bumps the build stamp shown at the foot
  of each page):
  - **Sign-in is the same on every page** (`afd-signin.js`, since 10-16): Google,
    a texted code typed in the page (works inside WhatsApp's own browser), email +
    password, or an email link. The dictionary opens it in a sheet from the account
    button; Add asks only at the end; the recorder at step 1. Phone numbers listed
    under Authentication → Sign-in method → Phone → *numbers for testing* never get
    a real text — they sign in with the fixed code set there.
  - `index.html` — the dictionary: browse every word, speak to find, open a word.
  - `add.html` — "add a word": a NEW word, in your own voice — say it, show it,
    share it (the page WhatsApp invitations open). Sign-in only at the end.
    Reached from the **+** beside the mic, "Add a word card" in the view menu,
    the button atop the list and the no-match card.
  - `recorder.html` — the full recorder: a voice (yours or someone else's) on a
    word that ALREADY exists, or a session through the word list — speaker
    details, spoken consent, recording for someone else, importing a WhatsApp
    voice note. Reached from "Say it yourself" / "Add a sentence" / "Add a
    meaning" on a card, and "Record a word" in the view menu.
  - `welcome.html` — the outward-facing intro to hand out; not linked in-app.
  - `hakli-intro.html`, `hakli-intro-ar.html` — the printable introduction
    (bilingual / Arabic only); not linked in-app, ends with a link in.
  - `find.html`, `dictionary.html` — old names; they just forward to `index.html`.
  - `404.html` — what GitHub Pages shows for an address that doesn't exist;
    points back into the app.
- **Steward pages** — not linked from the app; open them directly and sign in
  with the steward account (email + password):
  - `hakli.app/steward.html` — review words people add: *To review / Hidden /
    All*; listen; **Looks fine**, **Hide word / Show again**, **Take down
    photo**, **Remove emoji**. Never touches anyone's voice.
  - `hakli.app/prompts/admin.html` — open/close the UI-prompt recording and
    Arabic-edit windows, and read the edit suggestions.
  - `hakli.app/prompts/index.html` — the tool speakers use to record the
    spoken prompts and suggest Arabic wording (open while a window is open).
  - Who counts as a steward: `node scripts/grant-steward.mjs <email>` (add),
    `--revoke <email>`, `--list`. Rules check `afd_admins/{uid}`, which only that
    script can write.
  - **Keep the steward in its own browser** (Firefox, or a second Chrome
    profile). Sign-in is kept per browser, and signing in on a steward page
    replaces the dictionary sign-in in that browser: anything you add or record
    afterwards is credited to the steward account until you sign out. Present
    and contribute from your ordinary account in your main browser.
- **Embed/match service** (`embed_service/`) — the matcher, on Cloud Run.
  Updated by the **Deploy embed service** task.
- **Auto-embed trigger** (`embed_trigger/`) — a Cloud Function that vectorises
  every new recording. Updated by the **Deploy trigger** task.
- **Link revoker** (`revoke/`) — a Cloud Function that rotates a take's
  download token the moment it's withdrawn or erased, so links people already
  have stop working. Updated by the **Deploy revoke** task.
- **Embedding backfill** — if a take uploaded its audio but its phone stayed
  offline more than a day before saving the take, it never got an embedding
  (speak-to-find can't match it). `node scripts/backfill-embeddings.mjs` lists
  them; `--apply` re-runs the embed trigger for each.
- **Tests** run on every pull request (GitHub → the PR's "Checks"): the
  Firestore/Storage rules in the emulators, the Python services, and the
  **browser tests** — the real pages opened in headless Chromium at phone size
  and walked like a person would (hold the mic, press Back, tap a slot), with
  Firebase and the matcher replaced by stand-ins so nothing live is touched.
  - **Nothing to install or run on the laptop** — GitHub runs them on every pull
    request, and that is the check that counts.
  - Running them locally is optional, and **does not work on the laptop as it
    is**: the pinned browser driver (playwright-core 1.56.0) has no Chromium for
    Ubuntu 26.04 ("Playwright does not support chromium on ubuntu26.04-x64").
    To make it work, move the pin in `test/package.json` to a driver that
    supports the laptop's Ubuntu. Where it is supported:
    `cd test && npm install && npx playwright-core install chromium` once, then
    `npm run test:browser` (about four minutes); one file:
    `node browser/run.mjs recorder`; screenshots: `AFD_SHOTS=/tmp/shots npm run test:browser`.
  - They check behaviour, not appearance, and not a real phone: the installed
    app, iOS and a real microphone still need a hand test.
  - **After adding on-screen strings on purpose**, refresh the review list's
    number record: `AFD_UPDATE_NUMBERS=1 node browser/run.mjs extras`, and commit
    `test/browser/prompt-numbers.json`. The test fails if any existing number
    comes to mean a different line.
- **Storage rules** (`afd-storage.rules`) — corpus audio is playable only
  while its recording is public. Before deploying them, run
  `node scripts/audit-recording-paths.mjs` (add `--fix` to repair missing
  metadata) so no older take goes silent.
- **Firestore indexes** (`firestore.indexes.json`) — the word card lists voices
  newest first, which needs one composite index (recordings: `allowPlayback`,
  `uploadedAt` desc). After editing the file: `firebase deploy --only firestore:indexes`.
  Until an index is built, the card quietly falls back to 12 voices in no order.
  The file also keeps the two TTL settings (`afd_client_errors` and `afd_events`
  `expireAt`): without them, an index deploy offers to delete them — answer **No**.
  First time: `node scripts/check-uploaded-at.mjs` should report 0 takes without
  `uploadedAt` (an ordered query leaves those out).
- **Bucket CORS** (`cors.json`) — which sites may download audio bytes (keeping
  heard voices for offline and drawing sound shapes need it; plain playback doesn't). After editing it:
  `gsutil cors set cors.json gs://afd-dev.firebasestorage.app`
- **Sign-in methods** (Firebase console → Authentication → Sign-in method) — Google,
  Email/Password **with "Email link (passwordless sign-in)" on**, and **Phone**. Phone
  needs the Blaze plan and Settings → SMS region policy allowing Oman (+968) and any
  other countries speakers live in. `hakli.app` must be under Authorized domains.
- **Field error log** (`afd_client_errors`) — the pages record a failed search,
  a failed share on Add, a failed upload in the recorder, and uncaught page errors
  (page, build, where, error code, trimmed message, online, OS family — no uid, no
  words). Read it with `node scripts/client-errors.mjs` (`--days 1`, `--where search`,
  `--clear`). **Once only**, so records delete themselves 30 days on:
  `gcloud firestore fields ttls update expireAt --collection-group=afd_client_errors --enable-ttl --project=afd-dev`
  Needs the rules deployed first (`firebase deploy --only firestore:rules`);
  until then the pages' writes are simply refused, which is harmless.
- **Usage counts, alerts, the morning digest** (10-17; ROADMAP "Usage counts…") —
  the pages count what happens in `afd_events` (no uid, no words; rules deploy first:
  `firebase deploy --only firestore:rules`). One function, `afd-watch`, emails alerts
  every 30 min and a digest at 07:00 Utah, and keeps Help's counter:
  1. Mail, once: a Gmail app password into Secret Manager —
     `printf '%s' '<app password>' | gcloud secrets create afd-mail-password --data-file=- --project=afd-dev`
  2. `MAIL_USER=<sending gmail> MAIL_TO=marty@heaton.biz bash scripts/deploy-watch.sh`
     (later runs: no variables). It also turns on the 90-day TTL for `afd_events`
     and makes the two Cloud Scheduler jobs.
  3. Fill the counter and see a digest now:
     `gcloud pubsub topics publish afd-watch-tick --message=public --project=afd-dev`
     then `--message=digest`.
  4. Once: `ALERT_EMAIL=marty@heaton.biz BILLING_ACCOUNT=<id> bash scripts/setup-alerts.sh`
     (watcher failed · matcher 5xx · site down · $50/month budget).
  Read: steward page → **Stats**, or `node scripts/stats.mjs` (`--days 1`, `--ev search`,
  `--daily`). Field week: the Stats tab's switch or `node scripts/stats.mjs --field 14`
  (`--field off`) — while it's on, 24 h with nothing used sends an email.
- **Joining two cards that are the same word** (e.g. "water" twice) —
  `node scripts/join-words.mjs water` lists them with ids; `… <extra> <keep>` shows
  the plan; `--apply` moves the extra card's voices onto the kept one (consent
  untouched) and hides the extra card; `--undo <extra> --apply` puts it back.
  **Redeploy the purge first** (`bash scripts/deploy-purge.sh`), once: it must know
  to leave joined cards alone, or it would reap the hidden, now-empty card.
- **Matcher ceiling** — `afd-embed` is capped at 3 instances (`--max-instances`
  in `deploy-service.sh` and both modes of `set-warm.sh`; `set-warm.sh status`
  shows it). The /search endpoint is public, so the cap is what keeps a flood of
  requests from starting dozens of 8 GiB copies. Raise `MAX` in `set-warm.sh` if
  searches ever queue. Worth a budget alert on afd-dev too (Billing → Budgets).

## Key facts (baked into the scripts — you don't need to type these)

- Google project: **afd-dev** (every deploy pins this, so it can never touch tawq.in)
- Service region: **europe-west1**  ·  Storage bucket: **afd-dev.firebasestorage.app** (US-EAST1)
- Service URL: `https://afd-embed-454829954488.europe-west1.run.app`
- Model: MMS-300m, layer 12, mean-pooled, L2-normalised

## One gotcha worth remembering

`/healthz` returns a 404 even though the service is fine — that path is reserved
by the platform and never reaches the app. The real liveness checks are `/docs`
(returns 200) and `POST /search` (returns a JSON error for bad audio). The
Health-check task uses those, not `/healthz`.
`GET /about` (added 10-19) does reach the app: model, layer, and `vectors: "apart"`
once the matcher reads the vectors kept apart.

## Moving the search vectors off the recordings (one time, 10-19)

Each take's search vectors used to sit on its recording doc, so every phone that
opened a word downloaded them (several KB per voice). They now live in
`afd_vectors/{recordingId}`, which no phone can read. Order matters:

1. `bash scripts/deploy-service.sh` — the matcher reads both places.
2. `bash scripts/deploy-trigger.sh` — new takes keep their vectors apart.
3. `firebase deploy --only firestore:rules` — `afd_vectors` closed to phones.
4. `node scripts/move-vectors.mjs` (look only), then `--apply`. It asks the
   matcher's `/about` first and stops if step 1 hasn't happened. Safe to re-run.

Search keeps working at every step. Purge deletes a take's vectors with it.

---

## Reports, holds and steward notes (10-26)

Rules first, then the site — a page that writes a report before the rules know
about `afd_flags` just gets "couldn't send".

1. Run the new rules tests (needs the emulators). One file at a time — the
   files share one emulator and each clears it, so in parallel they wipe each
   other's data — and with Storage too, which the entries tests use:
   `firebase emulators:exec --only firestore,storage "cd test && node --test --test-concurrency=1 moderation.rules.test.mjs consent.rules.test.mjs entries.rules.test.mjs"`
2. `firebase deploy --only firestore:rules`
3. `firebase deploy --only storage` — stewards may hear held voices; report and
   note audio folders.
4. `bash scripts/deploy-watch.sh` — the daily counts leave held words out.
5. Publish the site.

Steward page: hakli.app/steward.html#reports.

**Only "no permission" reports hide (2027-01-02).** From ~/afd, after `git pull`:
`firebase deploy --only firestore:rules`, then `bash scripts/deploy-watch.sh` (emails about
new reports). The order against the site doesn't matter: a page and rules that
disagree still file the report, just without the hold.

---

## App Check — watching, then enforcing (10-19)

App Check asks Google, invisibly, "is this request from the real hakli.app?" The
key is registered (Firebase → App Check → Apps → recorder: Fraud Defense). Pages
send tokens from the publish that adds afd-appcheck.js; the matcher counts them
from the next `bash scripts/deploy-service.sh`.

**Watching (now — nothing is blocked):**
- Firebase console → App Check → **APIs** tab: Firestore and Storage show
  verified vs unverified requests.
- The matcher: `curl -s https://afd-embed-454829954488.europe-west1.run.app/appcheck`
  (counts since that instance started), or Cloud Run logs, filter `appcheck`.

Old cached pages and the odd phone that can't reach Google will show as
unverified for a while. Wait until unverified is a trickle — about a week of
real use, including phones in Oman.

**Enforcing (later, one at a time, each undoable):**
1. Matcher: `gcloud run services update afd-embed --region europe-west1 --project afd-dev --update-env-vars APPCHECK_ENFORCE=1`
   (undo: `APPCHECK_ENFORCE=0`).
2. Firebase console → App Check → APIs → Cloud Firestore → **Enforce**.
3. Same for Cloud Storage. (Unenforce is the same button.)

Don't enforce before the counts say so: an enforced service refuses every phone
without a token, including ones still running an old cached page.

---

## Making a backup (a "cairn")

A quick way to snapshot the whole project into one dated file you can stash in
Google Drive. Open a terminal and run:

```bash
cd ~
tar --exclude='afd/node_modules' -czf "afd-$(date +%Y%m%d-%H%M).tar.gz" afd
```

That drops a file like `afd-20260829-1349.tar.gz` in your home folder
(`/home/m-heaton/`), right next to the `afd` folder. It keeps `.git` (so the
full history travels with the snapshot) and skips `node_modules` (regenerable
from `package.json`).

To park it in Drive: drag that `.tar.gz` onto **drive.google.com**, or drop it
in your synced Drive folder. One file, syncs cleanly.

Notes:
- This snapshots your **local** working copy — including anything not yet
  committed or pushed. That's usually what you want for a checkpoint.
- To un-tar it later: `tar -xzf afd-YYYYMMDD-HHMM.tar.gz`
- Want a plain browsable folder copy instead of a tarball?
  `cp -a ~/afd ~/afd-snapshot-$(date +%Y%m%d)`

---

## Open notes (things to pick up next)

1. **One query returns two utterances.** Playback plays both reps of the
   "say it twice" protocol. Decide whether the find screen should trim to a
   single clean token for listeners while keeping both in the archive.

2. **Silhouette barely visible.** Two issues under one word: (a) on *find*, the
   stacked voice-count strips are too faint to read; (b) on the *recorder*, the
   live waveform in the silhouette well doesn't animate while recording — likely
   the meter isn't wired to the canvas. The recorder one is probably a real bug.

3. **Row avatar is the English first letter, not a personal profile.** The
   *square* row tiles are word-entry thumbnails (falling back to the gloss's
   first letter — no picture yet). The *round fauna* token in the lead card is
   the speaker identity, derived automatically from speaker ID (pseudonymous by
   design, nothing to choose). Decide whether to add an optional speaker-chosen
   profile, or keep the frictionless auto one.

4. **Calibrate the confidence thresholds** (`AUTOPLAY_MAX`, `MAYBE_MAX` in
   `find.html`) once there's real cross-speaker data. Tip: tap the "Hakli"
   wordmark three times to reveal the raw distance readout for tuning.

5. **Build the merge/editor surface** for duplicates — once the corpus is dense
   enough that words start colliding.

6. **Seed vocabulary from the legacy corpus** (private reference only).
