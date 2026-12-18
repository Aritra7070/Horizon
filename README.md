# HORIZON '26 — Student Pass & Organizer Check-in Desk

A single-page campus event app on the **Firebase Spark (free) plan** with no billing account and no Cloud Functions:

- **Students** sign in with Google, fill a one-time registration form (name, roll number, branch, email) and get a live **digital pass** with a QR code.
- **Organizers** (only the emails on the allow-list) sign in on the same page and get a live **check-in desk**: attendance stats, search by name / roll number / email, filter & sort, one-tap check-in with undo, camera QR scanning (plus manual lookup), CSV export and desk settings.
- Returning students land straight on their pass — one pass per Google account and one account per roll number, enforced by Firestore security rules.

Everything is static hosting + client-side code + Firestore, so it fits comfortably inside the free Spark plan.

## Live deployment

| | |
| --- | --- |
| **App URL** | **https://horizon26-pass.web.app/** |
| **Firebase project** | `horizon26-pass` (Spark / free plan, hosting site `horizon26-pass`) |
| **Firestore** | `(default)` database in `asia-south1`, rules from [`firestore.rules`](firestore.rules) deployed |
| **Auth** | Google provider enabled; authorized domains `horizon26-pass.web.app`, `horizon26-pass.firebaseapp.com`, `localhost` |
| **Organizer account** | Seeded organizer Google account in `config/organizers` (add up to 8 organizers under **Desk settings → Organizers**) |
| **Event config** | Seeded in `config/event`: HORIZON '26 · 20–21 Dec 2026 · Main Auditorium · North Campus · registration open |

The live project is already seeded, so the organizer just signs in at https://horizon26-pass.web.app/ with the seeded organizer Google account and lands straight on the check-in desk — no `?setup=1` step is needed. The claim flow below is only for bootstrapping a brand-new Firebase project. Production env values live in `.env` (git-ignored); the emulator values live in `.env.emulator`.

---

## 1. Quick start (local emulators)

Prerequisites: **Node 20+**, **Firebase CLI** (`npm i -g firebase-tools`), **Java 11+** (Firestore emulator) and Google Chrome (for the optional E2E scripts).

```powershell
npm install

# Terminal 1 — Auth (9099), Firestore (8080) and Hosting (5000) emulators
npm run emulators

# Terminal 2 — build against the emulators and serve the built app
npm run build:emulator
# then open http://127.0.0.1:5000
```

The emulators serve the last `dist/` build that was written by `npm run build:emulator`. Re-run it after changing source files, or use `npm run dev:emulator` (`http://127.0.0.1:5173`) for a fast Vite dev server wired to the same emulators.

The emulator project is `demo-horizon` (any project ID starting with `demo-` works offline) and its config lives in `.env.emulator`.

### Try the full flow locally

1. Open `http://127.0.0.1:5000/`, click **Get your pass with Google**. In the Auth emulator popup choose **Add new account**, enter any email / display name and sign in.
2. First run only: you land on a locked **First-time setup** screen. Click **Unlock setup**, then **Claim organizer access**. This creates `config/organizers` (with your email) and the default `config/event` document and opens the organizer desk.
3. Open a second browser profile / private window, sign in with another emulator account, register as a student and land on the live digital pass.
4. Back on the desk, search for the student, click **Mark checked in** — the student's pass flips to **Checked in** instantly, no reload. Try **Scan a pass** with the camera or type a roll number / pass ID manually.
5. **Desk settings** (sliders icon in the header) edits the event details, adds/removes organizers and closes/reopens registration. Changes are live for everyone.

> The popup shows "Add new account" for every new email; the emulator keeps all accounts you create until it is restarted.

---

## 2. Roles & flow

| Role | How they are recognised | What they see on the same URL |
| --- | --- | --- |
| Visitor | Not signed in | Landing page + **Sign in with Google** |
| New student | Signed in, no `registrations/{uid}` doc | One-time registration form (or "Registration is closed" card) |
| Registered student | Signed in, `registrations/{uid}` exists | Digital pass + live entry status, calendar download, print/PDF, invite link |
| Organizer | Signed in and email listed in `config/organizers` | Check-in desk (never the registration form) |
| First-run organizer | `config/organizers` does not exist yet, URL has `?setup=1` | Claim screen — creates the allow-list with **their own** email |

### Registration data

`registrations/{uid}` — doc ID is the Firebase Auth UID, so one pass per Google account:

```ts
{
  name: string;          // 2–80 chars
  rollNumber: string;    // normalised uppercase, 3–20 chars [A-Z0-9_-]
  branch: string;        // 2–80 chars
  email: string;         // must equal the signed-in Google account email
  photoURL: string | null;
  status: 'registered' | 'checkedIn';
  createdAt: Timestamp;  // server timestamp
  checkedInAt: Timestamp | null;
  checkedInBy: string | null; // organizer email
}
```

The human-readable **Pass ID** (`HZ26-XXX-XXX`) is derived client-side from the UID (`passIdFor(uid)`), never stored. It is printed on the pass, embedded in the QR payload and used by the scanner.

`rollNumbers/{ROLL}` — uniqueness index (`{ uid, createdAt }`) written in the **same transaction** as the registration. A duplicate roll number fails atomically, so two students can never share a roll number even under a race.

### Digital pass & QR

- QR payload: `HZ26:<ROLL>:<PASS-ID>` (e.g. `HZ26:22CS1042:HZ26-ABC-XYZ`), rendered locally with `qrcode`.
- The scanner accepts the QR payload, the `|` separator form, a bare Pass ID (`HZ26-ABC-XYZ`) or a bare roll number. When a roll number and pass ID are both present they must match.
- Camera scanning uses `getUserMedia` + `jsqr`. Browsers only allow camera access on `https://` or `localhost`; if the camera is unavailable or denied, the manual lookup still works.
- Print / PDF: `@media print` in `src/styles/student.css` hides everything except the pass card.

### Organizer desk

- Live stats (registered / checked in / pending / turnout ring), guest list table, **Recent arrivals** feed and **By branch** breakdown — all driven by one `onSnapshot` listener.
- Search across name, roll number and email; filter tabs (All / Registered / Checked in); sort by newest, recent check-in or name; `/` focuses search.
- **Scan a pass** modal: live camera preview with QR decoding, manual lookup, duplicate-scan protection, check-in / undo, auto-close after a successful check-in.
- **Export CSV** (UTF-8 with BOM, Excel friendly) and **Copy invite link**.
- **Desk settings** modal:
  - *Event details*: name, tagline, venue, start/end, registration open/closed. Saved to `config/event` and pushed live to every open page.
  - *Organizers*: add/remove up to 8 co-organizers. The list is re-fetched on open, and removing your own access closes the desk for you.

---

## 3. Data model & security rules

| Path | Read | Write |
| --- | --- | --- |
| `config/event` | Public | Organizers only; all fields validated (`updatedAt` must be server time) |
| `config/organizers` | Any signed-in user | **Create once** when the doc is absent: own email only, `createdBy` = UID, server time. Updates: organizers only, 1–8 emails, `emails` + `updatedAt` only. Delete: never |
| `registrations/{uid}` | Owner or organizer (`list` = organizer) | Create: signed-in, verified email, self only, exact allowed keys, valid values, registration open, roll index written atomically (`getAfter`). Update: organizers only, attendance fields only (`status`, `checkedInAt`, `checkedInBy`) with matching email/server time. Delete: never |
| `rollNumbers/{roll}` | Any signed-in user (`list` = organizer) | Create only, atomically with the matching registration (`getAfter`); update/delete: never |
| Everything else | Denied | Denied |

Additional guarantees:

- `signedIn()` requires `request.auth.token.email_verified == true`, and emails are compared lowercase.
- Owners cannot edit their own registration or check themselves in.
- The organizer allow-list can only be bootstrapped while `config/organizers` does not exist, so a second claim (even with `?setup=1`) is rejected. After that, only existing organizers can edit the list.

The rules live in [`firestore.rules`](firestore.rules) and are covered by the test suite in [`tests/rules.test.ts`](tests/rules.test.ts).

---

## 4. Project structure

```
src/
  main.ts                 App boot, auth listener, view routing (landing / register / pass / organizer / setup)
  config.ts               Default event (HORIZON '26, 20–21 Dec 2026, IST), branches, storage keys
  firebase.ts             Firebase init + emulator wiring (VITE_USE_EMULATORS)
  types.ts                Shared types
  lib/
    format.ts             Dates/timezones, pass IDs, CSV, ICS calendar, escaping, validation helpers
    qr.ts                 QR payload encode/parse + QR data-URL generation
    icons.ts, ui.ts       Inline SVG icon set, modals, toasts, clipboard helpers
  services/
    auth.ts               Google sign-in (popup with redirect fallback), sign-out, error messages
    events.ts             Event config subscription/save, organizer allow-list, claimOrganizer()
    registrations.ts      Atomic registration transaction, live subscriptions, attendance updates, CSV
  views/
    landing.ts            Marketing / info page (live event details, countdown, FAQ, sign-in)
    register.ts           One-time form with inline validation + live closed/open state
    pass.ts               Digital pass, live status card, actions (calendar, print, copy, invite)
    organizer.ts          Check-in desk: stats, table, filters, search, export, settings trigger
    organizer-scanner.ts  Camera QR scanner + manual lookup modal
    organizer-settings.ts Event details + organizer team modal
    fallback.ts           Splash, setup/claim screen, error views
    chrome.ts             Shared header/footer for student views
  styles/
    base.css              Fonts, tokens, reset, buttons, toasts, modals
    landing.css           Landing page
    student.css           Register + pass (+ print styles)
    organizer.css         Dark desk UI, scanner, settings
    styles.css            Entry file importing the four partials
public/
  fonts/                  6 self-hosted woff2 files (Bricolage Grotesque, DM Sans, Instrument Serif, DM Mono)
  favicon.svg, manifest.webmanifest
firestore.rules           Security rules
firestore.indexes.json    (No composite indexes required)
firebase.json             Hosting rewrites, headers/CSP, emulator ports, rules path
tests/
  unit/                   Vitest unit tests (format helpers, QR payloads, ICS, CSV)
  rules.test.ts           Firestore rules tests against the emulator
scripts/
  e2e.mjs                 100-check Playwright E2E (desktop + mobile screenshots)
  e2e-camera.mjs          Camera QR scan E2E using Chrome's fake camera + generated Y4M video
  shots-landing.mjs       Landing page scroll-through audit + screenshots
```

---

## 5. Tests

```powershell
# 1. Unit tests (no emulator needed) — 21 tests
npm test

# 2. Firestore security rules (Firestore emulator must be running on 8080) — 18 tests
npm run test:rules

# 3. End-to-end (Auth + Firestore + Hosting emulators freshly started, Chrome installed)
npm run build:emulator
node scripts/e2e.mjs           # 100 checks; screenshots land in e2e-shots/
node scripts/e2e-camera.mjs    # 9 checks; feeds a generated QR video to Chrome as a fake camera

# 4. Landing page audit (reveals, overflow, fonts, screenshots)
node scripts/shots-landing.mjs
```

Notes:

- `e2e.mjs` assumes a **clean** emulator: it claims the organizer desk, registers 4 students, checks everyone in, edits event settings, adds/removes a co-organizer and captures desktop + 390 px mobile screenshots. Restart the emulators to reset state between full runs.
- `e2e-camera.mjs` reads `e2e-shots/e2e-state.json` written by `e2e.mjs` (it scans the 4th student who is still pending after `e2e.mjs`). Run them back to back.
- Set `CHROME_PATH` if Chrome is not at `C:\Program Files\Google\Chrome\Application\chrome.exe`.
- `npm run test:rules` clears the Firestore emulator data between test cases; restart the emulators before running `e2e.mjs` afterwards.

---

## 6. Deploy to Firebase (Spark / free plan)

You need a Google account and a Firebase project on the **Spark plan** (the default when you create a project — do **not** upgrade to Blaze). Estimated cost: ₹0.

### Step 1 — Sign in to the Firebase CLI

```powershell
firebase login
```

Complete the browser sign-in in the terminal where you run this.

### Step 2 — Create the project and select it

Either create the project in the [Firebase console](https://console.firebase.google.com/) or:

```powershell
firebase projects:create horizon26-pass --display-name "HORIZON 26 Pass"
firebase use horizon26-pass
```

This updates `.firebaserc` to point at your real project ID.

### Step 3 — Enable the two products (console, one-time)

In the Firebase console for your project:

1. **Build → Authentication → Get started → Sign-in method → Google → Enable** (pick a project support email and save). Google sign-in is free and does not require Blaze.
2. **Build → Firestore Database → Create database** → choose **Production mode** → pick a region close to campus (e.g. `asia-south1` Mumbai). No composite indexes are needed.
3. **Project settings (gear) → General → Your apps → Web (`</>`)** → register an app (nickname "HORIZON 26 Web", hosting not required here) and copy the `firebaseConfig` values.

> Hosting is enabled automatically the first time you deploy in Step 5. The default free domains (`<project>.web.app`, `<project>.firebaseapp.com`) are already authorised for Google sign-in — no extra "Authorized domains" step is needed unless you add a custom domain.

### Step 4 — Write the environment file

Copy `.env.example` to `.env.local` (or `.env`) and fill in the values from the web app config:

```env
VITE_FIREBASE_API_KEY=AIza...
VITE_FIREBASE_AUTH_DOMAIN=<project-id>.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=<project-id>
VITE_FIREBASE_STORAGE_BUCKET=<project-id>.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890
VITE_FIREBASE_APP_ID=1:1234567890:web:abcdef123456
VITE_USE_EMULATORS=false
```

`.env` / `.env.local` are git-ignored; the Firebase web config is not a secret, but keep it out of the repo anyway.

### Step 5 — Build and deploy

```powershell
npm run deploy
```

This runs `tsc --noEmit`, builds the production bundle and deploys **Hosting** (with CSP/security headers, SPA rewrite and long-lived asset caching) plus **Firestore rules**.

Your app is live at `https://<project-id>.web.app/`.

### Step 6 — Seed the event & claim the organizer desk

> **Already done for `horizon26-pass`:** both config documents were seeded directly (`config/organizers` → seeded organizer email, `config/event` → HORIZON '26 defaults). Just open https://horizon26-pass.web.app/ and sign in with that Google account to open the desk. Use the steps below only for a new project where you have not seeded the config.

1. Open `https://<project-id>.web.app/?setup=1` on your computer.
2. Click **Get your pass with Google** and choose the Google account that should be the **first organizer**.
3. Click **Claim organizer access**. This writes:
   - `config/organizers`: `{ emails: ["you@example.com"], createdAt, createdBy: <uid> }`
   - `config/event`: the default `HORIZON '26` event (20–21 Dec 2026, 10:00–22:00 IST, Main Auditorium · North Campus, registration open).
4. The check-in desk opens immediately. Use **Desk settings** (sliders icon) to:
   - update the event name, tagline, venue, start/end times or close registration,
   - add co-organizers by Google email (up to 8).
5. Share the plain URL `https://<project-id>.web.app/` with students and other organizers. Students never need `?setup=1`.

Once `config/organizers` exists, `?setup=1` does nothing for anyone else — the security rules reject any further bootstrap attempts. To recover, an existing organizer can edit the list from **Desk settings → Organizers**; if the only organizer loses access, edit the `config/organizers` document directly in the Firestore console.

### Who sees what

- **Anyone** can open the landing page and read the public event config.
- **Students** sign in → register once → get their pass; returning students go straight to the pass.
- **Organizer emails** on the allow-list go straight to the desk after Google sign-in (the app checks `config/organizers` and the rules enforce organizer-only access to the guest list).
- Changing the event in Desk settings updates every open page live; closing registration shows a friendly "Registration is closed" card to new students while existing students keep their passes.

---

## 7. Spark plan notes

- No Cloud Functions, no Cloud Storage, no billing account: QR generation/scanning, CSV and `.ics` exports all happen in the browser, and only Firestore + Auth + Hosting are used.
- Spark quotas are far above a campus event: Firestore 50k reads / 20k writes / 20k deletes per day, 1 GiB storage; Auth is free for Google sign-in; Hosting gives 10 GB storage and 360 MB/day transfer.
- The organizer desk keeps one live listener on the `registrations` collection; for a few hundred to a few thousand attendees this stays well inside the free quota. Closing idle desk tabs saves reads.
- Fonts are self-hosted (no external font CDN) and all assets are served from Firebase Hosting.

---

## 8. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `auth/unauthorized-domain` | Open the app via `https://<project>.web.app` (already authorised) or add your custom domain under Authentication → Settings → Authorized domains. |
| `auth/operation-not-allowed` | Enable the Google provider under Authentication → Sign-in method. |
| "This site isn't configured yet" screen | `.env` is missing values or you deployed a `.env` with `VITE_USE_EMULATORS=true`. Fill in `.env`, re-run `npm run deploy`. |
| "Could not load event configuration" / permission denied on first load | Firestore rules were not deployed — run `firebase deploy --only firestore:rules` (part of `npm run deploy`). Also confirm the Firestore database was created in Step 3. |
| Camera doesn't start | Browsers require HTTPS or `localhost`; check the site permission. Manual roll-number / Pass ID lookup always works. |
| `firebase login` says non-interactive mode | Run it in your own terminal window, or set `FIREBASE_TOKEN` from `firebase login:ci`. |
| Emulator ports already in use | Stop other emulator runs (`firebase emulators:export` first if you want to keep data) and retry `npm run emulators`. |
| `?setup=1` shows "Already set up" or the claim button fails | The allow-list already exists. Sign in with an existing organizer account or edit `config/organizers` in the console. |

---

## 9. Submission notes (Google Form)

Suggested answers for the submission form:

- **Live demo link:** `https://<project-id>.web.app/` (add `?setup=1` only for your own first-time organizer claim — share the plain URL with students).
- **What it does:** Single-page campus event pass + check-in desk. Google sign-in, one-time registration, live digital pass with QR code, organizer-only live check-in dashboard with search, camera scanner, CSV export and event settings.
- **How to test as organizer:** sign in with an organizer email → the same page switches to the check-in desk. To test the student flow, use another Google account in a private window → register once → digital pass appears; mark that student checked in from the desk and watch the pass update live.
- **Stack:** Vite + TypeScript, Firebase Auth (Google), Firestore (security rules), Firebase Hosting — **Spark (free) plan, no billing account, no Cloud Functions**.
- **Source / repo:** add your repository link if you push the folder to GitHub.
