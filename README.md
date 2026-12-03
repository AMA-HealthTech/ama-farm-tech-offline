# AMA FarmTech Offline

**Ama Farms Ltd — offline farm records for Android.**
Phase 1: foundation and offline engine · Phase 2: crop production · Phase 3: farm operations and crop monitoring · **Phase 3.1: simplified daily farm activities** · Version 1.3.0.

An installable web app (PWA) that keeps your farm records **and photographs on your phone**, works with **no internet** after the first load, and moves records between phones with **password-encrypted backup files**. No account, no subscription, no cloud database. GitHub Pages only hosts the app's files.

> **Never upload farm records, backup files (`.amabackup`) or photographs to GitHub.**
> The GitHub repository must contain only the app files listed below. Your records stay on your phone and in backup files you keep yourself (Google Drive, email to yourself, another phone).

---

## 1. What the app contains

| Section | What it does |
|---|---|
| **Home** | Starts with the **Daily activities** card: what is due today, what is coming, what is **overdue (in red)** and what you finished today, each with a one-tap button, plus **+ Add activity**. Below it: main farm, farms, fields and records, crop summary, a "Detailed farm records" card (records this week, health alerts, last irrigation), recent activity, storage status, online/offline indicator, last backup date, backup reminder. Everything shown comes from the records on the phone. |
| **My Farm** | Farms and fields. Areas in acres, hectares or quarter-acres, converted exactly. |
| **Crops** | Crop catalogue, varieties, production cycles, planting batches and records, overview, calendar (Phase 2). Each cycle page shows its **open activities** and a link to its **activity list**. |
| **Daily activities** *(new in 1.3.0)* | The simple everyday screen: Today, Upcoming, Overdue, quick **Add activity**, one-tap **Mark completed**, repeating activities, a simple **history**, and editable **activity lists** per crop and cycle. See section 5. |
| **Detailed farm records** *(Phase 3)* | Work-done records, irrigation, crop inspections, fertiliser, crop protection, growth observations, photographs, workers, own activity types and growth stages. Open it from the Home card "Open detailed farm records", from a **cycle page**, or from **Records → Farm operations history**. See section 4. |
| **Records** | Search and filter farms, fields, the activity log, and the **unified farm operations history**. |
| **Backup** | Encrypted `.amabackup` file with preview, merge or replace, safety backup. Everything is included: scheduled activities with their repeat settings and completion history, activity lists and photographs. |
| **Settings** | Defaults, install instructions, storage, offline status, check for updates, erase all data. |

Not in the app (later phases): inventory, finance, sales, reports, notifications and reminders.

---

## 2. Architecture

```
 Phone (Chrome)
 ┌─────────────────────────────────────────────────────────────────────────────┐
 │ index.html ─ loads ─► db.js ► crops.js ► ops.js ► backup.js ► app.js        │
 │                                     ► crops-ui.js ► ops-ui.js ► daily-ui.js │
 │                                                                             │
 │ db.js        validation, exact unit maths, IndexedDB, transactions,         │
 │              numbered migrations (v1 Phase 1, v2 Phase 2, v3 Phase 3,       │
 │              v4 Phase 3.1)                                                  │
 │ crops.js     crop rules (Phase 2)                                           │
 │ ops.js       operations rules: one specification per record type,           │
 │              scheduled-activity states, repeating, activity lists, history, │
 │              photo compression and storage                                  │
 │ backup.js    encrypt / decrypt, restore plan, relationship checks,          │
 │              backup format 2 (photographs as raw bytes inside)              │
 │ app.js       Phase 1 screens, routing, install, update messages             │
 │ crops-ui.js  Crops screens                                                  │
 │ ops-ui.js    detailed farm records screens and forms                        │
 │ daily-ui.js  NEW  Daily activities: dashboard, quick add, history, lists    │
 │                                                                             │
 │ IndexedDB   ◄── all records and photographs live here (on the phone)        │
 │ Cache       ◄── app files only (HTML, CSS, JS, icons)                       │
 │ service-worker.js  serves the app files from the cache (offline)            │
 └─────────────────────────────────────────────────────────────────────────────┘
        ▲ app files only (one-way, when online)
 GitHub Pages  (public, static hosting — never receives records or photos)
```

**How Phase 3.1 was added without disturbing Phases 1–3**

* **A refinement, not a rebuild.** One new file (`daily-ui.js`) plus edits to nine existing files. No libraries, no CDN, no outside connections.
* **The Phase 3 "tasks" are the activities.** The same stored records (store `tasks`) now appear on the simple screens as scheduled activities, so everything you already entered is still there and nothing was converted or copied. Older records simply do not repeat.
* **Safe, additive migration.** Database version 3 → 4 only *creates* one new store (`activityLists`). It never reads, changes or deletes an existing record. If an upgrade fails it is cancelled and your records stay as they were.
* **Overdue is worked out each time** from the scheduled date and today's date (farm time zone, Africa/Kampala); it is never stored, so it can never be stale. Nothing is ever completed, moved or cancelled for you.
* **Repeating activities are one record that moves forward.** Completing one saves a separate "completed" record (your history) and moves the repeating record to its next date. There is never a pile of future copies.
* **Backup format 2 unchanged.** Same container, now also holding the activity lists and the repeat fields. A backup from 1.0.0, 1.1.0 or 1.2.0 still restores. The older 1.2.0 app refuses a 1.3.0 backup with a clear message.
* **Records never pass through the service worker.** It caches only the app's own 16 files.

### Files (16 app files; Settings shows "All 16 app files are stored")

```
ama-farmtech-offline/
├── index.html              page shell, bottom navigation (6 items), security policy
├── styles.css              forest-green mobile design
├── app.js                  Phase 1 screens, routing, shared building blocks
├── db.js                   database, validation, units, migrations (v4)
├── crops.js                crop rules (Phase 2)
├── crops-ui.js             Crops screens (Phase 2)
├── ops.js                  operations and scheduled-activity rules and data
├── ops-ui.js               detailed farm records screens and forms
├── daily-ui.js             NEW  Daily activities screens
├── backup.js               encrypted backup and restore (format 2)
├── service-worker.js       offline app files + safe updates
├── manifest.webmanifest    installation details
├── README.md               this guide
└── icons/
    ├── icon.svg
    ├── icon-192.png
    ├── icon-512.png
    └── icon-maskable-512.png
```

### Database (IndexedDB `ama-farmtech-offline`, version 4, 22 stores)

Phase 1 stores (`farms`, `fields`, `settings`, `activities`, `backups`), Phase 2 stores (`crops`, `varieties`, `cycles`, `batches`, `plantings`) and the Phase 3 stores are unchanged in meaning. Phase 3.1 adds one store and a few fields:

| Store | Holds |
|---|---|
| `tasks` | **scheduled activities**: activity name, scheduled date, status, links (farm, field, crop, cycle), priority, assignee, materials, estimated cost, notes, and the repeat settings (`repeat`, `repeatEvery`, `customDates`, `seriesId`, original scheduled date, number of reschedules, completion time) |
| `activityLists` | your activity lists: one per crop (template for future cycles) or per production cycle (names only) |
| `workers`, `activityTypes`, `operations`, `irrigations`, `inspections`, `fertilisers`, `protections`, `growth`, `stages`, `photos` | Phase 3 detailed records, unchanged |

Every record has a UUID `id`, `createdAt`, `updatedAt`. Every save, edit and delete runs in **one transaction** together with its activity-log entry.

### Backup file format (`.amabackup`)

| Bytes | Content |
|---|---|
| 0–7 | `AMAFTBAK` |
| 8–9 | format version (**2**), flags |
| 10–13 | PBKDF2 iteration count (600,000) |
| 14–29 | random salt (new for every backup) |
| 30–41 | random IV (new for every backup) |
| 42–end | AES-256-GCM encrypted data + 16-byte tag |

Decrypted content: 4-byte length, the records as JSON (including a list of photographs with their position and size), then the photograph bytes. A restore that would leave a record pointing at something missing (a completed activity whose repeating activity is not in the file, an activity list for a crop that is missing, a photograph without its record…) or a picture that is not really a JPEG/PNG/WebP is blocked, and nothing is imported. Maximum backup file: 250 MB.

---

## 3. Phase 2 — the Crops module (unchanged)

Open **Crops** in the bottom menu. It has four tabs: **Overview · Cycles · Catalogue · Calendar**.

**Crop catalogue.** A crop has a name, category, optional scientific name, description, usual planting method, optional typical growing days and notes. Crops can be added, edited, viewed and archived. Two crops cannot share a name (capitals ignored). Nothing is pre-loaded: you add your own crops.

**Varieties.** A variety belongs to a crop: name, supplier, seed type, packet size, quantity bought, purchase date, lot number, expiry date, seed cost, germination %, notes. Only the name is required.

**Production cycles.** One cycle = one crop (and optionally a variety) on one field in one season: name, season, farm, field, crop, variety, planting method, production system, water supply, planned and actual dates, area, target and actual plants, status, notes.

**Field area rule.** Several cycles may share a field **only if the area in use at the same time does not exceed the field**. The form shows "Fits in the field" with the percentage and warns before an over-allocation.

**Planting batches and records, Overview, Calendar, careful deleting** work as in Phase 2.

### Try the example scenario (Ama Farms, tomatoes)
Nothing about it is built into the app. Enter it yourself:
1. **My Farm** → add farm *Ama Farms* (Arua, West Nile) and a field, for example *Block A*, 2 acres.
2. **Crops → Catalogue → Add crop**: *Tomato*, Vegetables, usual method Transplanting.
3. Open Tomato → **Add variety**: *Ansal F1*, Hybrid.
4. **Crops → New cycle**: farm *Ama Farms*, field *Block A*, crop *Tomato*, variety *Ansal F1*, area *1.5 quarter-acres*, target plants *3500*. Save.

---

## 4. Phase 3 — Detailed farm records (still there)

Open it from **Home → Open detailed farm records** (or a cycle page). Four tabs: **Overview · Activities · History · Setup** (the *Activities* tab opens the Daily activities screen of section 5). Here you record **work that was done** with every detail, and monitoring:

* **Activities (work done)**: 21 standard types plus your own; date, times, person, labour hours, materials, cost, area, notes, photographs.
* **Irrigation** records of watering that actually happened (last date and average gap; the app never makes a watering schedule).
* **Crop inspections** (condition, severity, what you saw, follow-up). The app does not diagnose; High or Critical severity and due follow-ups show as health alerts.
* **Fertiliser records** and the **crop protection register**: product, amounts, and the pre-harvest interval **you type from the label**; the earliest harvest date is a simple sum shown in a separate "CALCULATED BY THE APP" box. The app never supplies rates or intervals.
* **Growth observations** with stages that you define per crop, **photographs**, **workers** and your own activity types.

The scheduled "tasks" of Phase 3 are now your **daily activities** (section 5). Deleting or archiving a production cycle keeps its history: scheduled activities, activity records, irrigation, inspection, fertiliser and protection records stay and are shown as no longer linked to a cycle.

---

## 5. Phase 3.1 — Daily activities (the simple everyday screen)

Open it from the big **+ Add activity** button on Home, or the **Daily activities** card. The same screen is at `#/activities`.

**Three clear sections**

| Section | What it shows |
|---|---|
| **Today's activities** | Everything scheduled for today that is not done. |
| **Upcoming activities** | Later ones, soonest first, with plain day words: *Tomorrow*, the weekday (*Wednesday*) for the next few days, then the full date (*5 December*). The first 12 are shown; "Show all" opens the rest. |
| **Overdue activities** | Anything whose scheduled date has passed and is not completed or cancelled. **Red** left edge, a red "Overdue · 3 days" badge with an alert icon, the red count at the top and a red bar "2 overdue activities". Overdue stays visible until you complete, reschedule or cancel it, however old it is. |

Each card shows the activity, the crop and variety, the production cycle, farm and field, a status and a large **Mark completed** button. Colours: **green** = completed, **neutral** = pending/today, **blue** = upcoming, **red** = overdue.

**Add an activity in three answers**

1. **Crop or production cycle** (or "General farm work (no crop)"). The farm, the field and the crop are filled in for you from the cycle and shown underneath.
2. **Activity**: choose from the list for that crop, or "Other" and type your own words.
3. **Scheduled date.**

Press **Save activity**. A **Repeat** choice sits under the date (default "Does not repeat"). Everything else is hidden under **Additional details (optional)**: notes, assigned person, priority, estimated cost, materials and photographs.

**Activity lists (starting suggestions, not a schedule)**

* Tomato: Watering, Weeding, Staking, Pruning, Fertiliser application, Pest inspection, Disease inspection, Spraying, Crop monitoring, Harvesting.
* Cabbage: Watering, Weeding, Fertiliser application, Pest inspection, Disease inspection, Crop monitoring, Harvesting.
* Maize: Planting, Weeding, Fertiliser application, Pest inspection, Crop monitoring, Harvesting.
* Any other crop starts with a short general list (Watering, Weeding, Fertiliser application, Pest inspection, Crop monitoring, Harvesting) and says that it may need different work. **Crops are never assumed to be alike**: change the list for your crop.
* **Change the activity list for this cycle** (below the activity choice, or on the cycle page) lets you rename, remove and add names. **Use this list for future [crop] cycles** saves it as the template that new cycles of that crop start from. **Go back to the starting list** resets it.

**One-tap completion.** *Mark completed* saves the completion date and time, takes it off the pending lists and keeps it in the history. A bar offers **Undo** for about 10 seconds; the activity page also has **Undo completion**.

**Repeating activities.** Choices: *Does not repeat · Every day · Every week · Every few days (you give the number) · On dates I choose*. A repeating activity shows **once**, as its next due date, with "Repeats: Every day". Completing it saves a completed record and moves it to the next date on its pattern. If you were late, it moves to the first date **after today** on its pattern and records **one** completion; missed dates are not turned into completed records and nothing completes by itself. "Stop repeating" cancels all future ones and keeps what is already done. Only the most recent completion of a repeating activity can be undone.

**Overdue activities** offer **Mark completed**, **Reschedule** (the original date is kept and shown as "moved from…") and **Cancel** (asks first; kept in the history as Cancelled).

**History** (Daily activities → *History*): a simple chronological list of every activity with crop, field, scheduled date, completion date and status. Filters: crop, field, status, from–to dates. The detailed Phase 3 history is still under *Records → Farm operations history*.

**Home** shows the same four counts (Today, Upcoming, Overdue in red, Done today) and the cards that need attention. They come only from your saved records; with none, it says so.

### Try an example
1. Home → **+ Add activity** → cycle *Tomato – Ansal F1*, activity *Watering*, date today, Repeat *Every day* → **Save activity**.
2. On Home, tap **Mark completed** on it; it moves to tomorrow and "Done today" becomes 1. Tap **Undo** to put it back.
3. Add *Weeding* with yesterday's date: it appears in red under Overdue. Tap **Reschedule** and choose a new day.
4. Open the cycle's list, rename *Weeding* to *Hand weeding*, tap **Save list**, then **Use this list for future Tomato cycles**.

---

## 6. Updating your phone to version 1.3.0

Your farms, fields, crops, cycles and all earlier records are not touched. **Before you start, make a backup** (Backup → Create encrypted backup) and check the file is in Downloads.

### A. Put the new files on GitHub (from your phone)
1. Download `ama-farmtech-offline.zip` from this chat. In **Files → Downloads**, tap it → **Extract**.
2. In Chrome open **your repository on GitHub** (`AMA-HealthTech/ama-farm-tech-offline`, or whatever yours is called). If a menu is missing, use Chrome's ⋮ → **Desktop site**.
3. Tap **Add file → Upload files**. Choose these **11 files** from the extracted folder (not the icons folder, not the manifest):

   | New (add) | Replaced (same name, uploading replaces the old one) |
   |---|---|
   | `daily-ui.js` | `app.js` |
   | | `backup.js` |
   | | `crops-ui.js` |
   | | `crops.js` |
   | | `db.js` |
   | | `index.html` |
   | | `ops-ui.js` |
   | | `ops.js` |
   | | `service-worker.js` |
   | | `styles.css` |

   Also upload `README.md` if you want the new guide (it replaces the old one). **Do not touch** `manifest.webmanifest` or the `icons` folder: they did not change.
4. Wait until all files show as uploaded, then tap **Commit changes**.
5. Wait 1–3 minutes. In the repository tap **Actions** and wait for the latest "pages build and deployment" to show a green tick.
6. Check the top level of the repository now lists 16 app files: `app.js backup.js crops-ui.js crops.js daily-ui.js db.js icons/ index.html manifest.webmanifest ops-ui.js ops.js README.md service-worker.js styles.css`.

> **Never upload a `.amabackup` file, photos or exported records to this repository.**

### B. Update the installed app on your phone
1. Open the installed app **with internet on**.
2. **Settings → Check for a new version**.
3. A banner says **"A new version is ready"**. Tap **Update now**. The app reloads. Settings should show **v1.3.0**, and Home should start with a **Daily activities** card. Your farms, fields, crops, cycles and earlier records should look exactly as before; your old tasks now appear as daily activities.
4. Open **Settings** again and wait until it says **"All 16 app files are stored on this phone"**.
5. If the banner does not appear: swipe the app away in recent apps, open it again with internet, wait 10 seconds and repeat step 2. If it still does not, check that all 11 files were uploaded (step A6).

The app never changes its files while you are typing: it only switches when you tap **Update now**.

---

## 7. First-time install (new phone, nothing installed yet)

Use **Chrome** and a free GitHub account.

1. Create a **public** repository named exactly `ama-farmtech-offline`. Leave "Add a README" unticked.
2. **Uploading an existing file** → choose these **13 files** from the extracted folder: `index.html`, `styles.css`, `app.js`, `db.js`, `crops.js`, `crops-ui.js`, `ops.js`, `ops-ui.js`, `daily-ui.js`, `backup.js`, `manifest.webmanifest`, `service-worker.js`, `README.md` → **Commit changes**.
3. GitHub's phone uploader cannot upload folders, so make the icons folder: **Add file → Create new file**, name `icons/icon.svg`, paste the icon text below, **Commit changes**.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="AMA FarmTech Offline">
  <rect width="512" height="512" rx="112" fill="#1e5c37"/>
  <path d="M120 388h272" stroke="#a9d3b4" stroke-width="22" stroke-linecap="round" fill="none"/>
  <path d="M256 388V232" stroke="#ffffff" stroke-width="26" stroke-linecap="round" fill="none"/>
  <path d="M256 250c0-62 38-100 112-100 0 70-40 100-112 100z" fill="#ffffff"/>
  <path d="M256 296c0-46-30-76-92-76 0 54 32 76 92 76z" fill="#d8efde"/>
</svg>
```

4. Open the new **icons** folder → **Add file → Upload files** → the three PNGs `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` → **Commit changes**.
5. **Settings → Pages → Deploy from a branch → main, / (root) → Save.** Wait 1–3 minutes. The address is `https://YOUR-USERNAME.github.io/ama-farmtech-offline/`.
6. Open it in Chrome, wait for it to load, open **Settings** in the app: it should say **All 16 app files are stored on this phone**. Then Chrome's ⋮ → **Install app**.

---

## 8. Backups and moving to another phone

**Make a backup:** Backup → Create encrypted backup. Choose a password (8+ characters; four easy words is strong), repeat it, tick the box, tap the button. Chrome saves `AMA-FarmTech-backup-YYYYMMDD-HHMM.amabackup` in **Downloads**. Check it is there, and copy it somewhere outside the phone. The backup holds everything: farms, fields, crops, cycles, all scheduled activities (with repeat settings and completion history), activity lists, detailed farm records, **all photographs** and the activity log.

> **The password cannot be recovered.** Lose it and nobody can open the backup.

**Photographs make backups bigger.** A photo is typically a few hundred KB after shrinking, so a few hundred photos can reach 100 MB or more. The app refuses to create a file over 250 MB and tells you.

**Restore:** Install the app, copy the file over, **Backup → Restore from backup**, choose the file, enter the password, **Open backup**. Read the preview (it counts every kind of record, including activity lists and photographs). Choose **Merge** (adds what is missing, deletes nothing; if the same record differs the phone's copy is kept) or **Replace everything** (lists exactly what will be deleted; needs a safety backup first and you must type `REPLACE`).

---

## 9. Testing

### Run by me — automated, in headless Chrome on a Linux server

These ran against a local web server that behaves like GitHub Pages (app in a sub-folder, file caching, HTTPS with a test certificate for the app tests, plain HTTP for the update tests), in a phone-sized window (393 × 851, other sizes for layout). Records were entered through the app's own screens and forms. **They did not run on a real phone, a real camera or real GitHub Pages.** All results below are for the final 1.3.0 files.

| What | Result |
|---|---|
| **Phase 1 re-run** (units, offline engine, farm/field forms, backup, migration chain, update flow, layouts, settings, 1,000-field scale) — 122 checks | Passed (122/122) |
| **Phase 2 re-run** (crops, varieties, cycles, statistics, allocation, close/reopen and offline, backup/restore, upgrade from the genuine v1.0.0, layout, shrinking a field) — 137 checks | Passed (137/137) |
| **Phase 3 re-run** (detailed records, Home and Overview figures against independently known data, filters and search, encrypted backup and restore incl. hostile and damaged files, upgrade from the genuine v1.1.0, layout at 320–412 px and landscape) — 211 checks | Passed (211/211) |
| **Phase 3.1 — daily activities** (91 checks): the 3-answer add form and its validation; cycle selection; farm and field filled in automatically; per-crop lists (tomato, cabbage, maize, general) and editing them, templates, reset; Today / Upcoming / Overdue sections with day labels and chronological order; red overdue badge, alert bar and count (checked as computed colours); 60-day-old overdue still shown; one-tap completion, Undo and Undo completion; daily, weekly, every-N-days and chosen-date repeats (one record that moves on, completions kept, late completion, undo rules, stop repeating, delete keeps history); reschedule and cancel of overdue with original date kept; history and its filters; Home counts; cycle page links | Passed (91/91) |
| **Phase 3.1 — real update, offline, backup** (31 checks): the genuine v1.2.0 release with real data (farm, fields, crops, cycles, tasks, activities, irrigation, inspection, fertiliser, protection, growth, 7 photographs) → upload only the changed and new files → "Update now" → every record and photograph byte-identical, database 3 → 4, old tasks show as activities with the right counts; new features used on that phone; close and reopen; encrypted backup read by independent code; restore into a clean phone (identical, repeating activity keeps repeating); a v1.2.0 backup still restores; the old v1.2.0 app refuses the new backup; **server stopped**: daily screens, add, complete, repeat, photograph and backup all work; a later 1.3.0 → 1.3.1 update keeps everything | Passed (31/31) |

Total: **592 automated checks, all passed** on the final files.

Problems found and fixed while testing 1.3.0: choosing "General farm work" wrongly asked for the farm again; the "Add another date" list of chosen dates showed placeholder text instead of date boxes; the history Filters panel closed itself when the last filter was cleared; "Change the activity list" was a link too small to tap (now a full button); "1 days ago" on the irrigation summary now reads "1 day ago"; several screens still said "task" where the app now says "activity".

### Still needs your phone (not tested by me)
1. **Updating your real, installed 1.2.0 app** through GitHub (section 6), including the "A new version is ready" banner.
2. **Real photographs** on activities: taking pictures with the Android camera and picking from the gallery; Chrome's handling of large phone photos.
3. **Real Airplane mode**, closing and reopening the app with the daily screens.
4. **How it feels in your thumb**: the size of the buttons, scrolling a long day list, the on-screen keyboard and the date picker, in sunlight.
5. **Large data**: months of activities, a few hundred photos, a 100–250 MB backup on a phone with limited memory.
6. **Moving a backup between two real phones.**
7. Real GitHub Pages timing and caching on your account.

### Your phone checklist
- [ ] Made a backup before updating; the file is in Downloads.
- [ ] Updated (section 6B). Settings shows v1.3.0 and "All 16 app files are stored".
- [ ] Farms, fields, crops, cycles and old records look exactly as before; old tasks show as daily activities.
- [ ] Home starts with the Daily activities card.
- [ ] Added an activity in three answers (cycle, activity, date).
- [ ] Added one with yesterday's date: it is red under Overdue. Rescheduled it.
- [ ] Tapped **Mark completed** and then **Undo**.
- [ ] Added a daily repeating activity and completed it: it moved to tomorrow.
- [ ] Added a photograph from the camera to an activity.
- [ ] Airplane mode on; closed the app completely; reopened: everything is there. Added and completed an activity in Airplane mode.
- [ ] Airplane mode off; made a backup; checked the file.
- [ ] (Optional) restored that backup on a second phone.

---

## 10. Known limitations

* **Chrome can delete the data.** Clearing Chrome's site data, uninstalling Chrome, resetting or losing the phone deletes the records and photos. Only backups kept outside the phone protect you.
* **Records and photographs on the phone are not encrypted by the app.** Only backup files are. Use a screen lock.
* **Lost backup password = lost backup.** There is no reset.
* **No notifications, no reminders.** Overdue activities show only inside the app when you open it, in red. The app does not tell you when to water, spray or fertilise, and the activity lists are suggestions, not a farming schedule.
* **Missed repeats are skipped, not recorded.** If a daily, weekly or every-N-days activity is not done for several days it shows once as overdue; completing it records one completion and moves on to the next date after today. The missed dates do not appear in the history.
* **Stopping a repeating activity** cancels all its future dates. **Only the most recent completion** of a repeating activity can be undone, and undo is not possible after it has been stopped.
* **Starter lists are only for tomato, cabbage and maize** (and a short general list for every other crop). Other crops may need different work; edit the list for your crop.
* **Old tasks do not repeat** and keep their old details; only activities you create or edit after updating can repeat.
* **Overdue and "today" use the farm time zone (Africa/Kampala)**, so a phone set to another time zone still agrees with the farm.
* **Backup size limit.** One backup file is at most 250 MB, because the phone encrypts the file in memory. It has not been tested on a real phone near that limit.
* **Photographs.** Maximum 8 per record, 40 MB per original picture, shrunk to 1280 px. Formats Chrome cannot decode (HEIC) are refused with a message.
* **No diagnosis, no recommendations.** Inspections, fertiliser and protection records hold only what you type; always follow the product label.
* **Chrome does not tell the app whether a download finished**, so "Last backup" means "a backup file was created". Check Downloads.
* **No live sync between phones.** Move records with backups.
* **Costs are records only.** There is no finance module yet.
* **Incognito tabs and very old browsers are not supported.**
* **A public repository** is required for free GitHub Pages. It contains only code.
* The first load needs internet. Updates need internet. Everything else does not.

## 11. Troubleshooting

| Problem | What to do |
|---|---|
| Update banner never appears | Close the app from recent apps, reopen with internet, wait 10 seconds, Settings → Check for a new version. Confirm all 11 files were committed (section 6A) and the Actions run has a green tick. |
| Settings says "Only N of 16 app files are stored" | A file is missing on GitHub (usually the new `daily-ui.js`). Upload it, wait, then Check for a new version. |
| Home has no "Daily activities" card | You are still on 1.2.0 or earlier. Update (section 6B). |
| The Daily activities screen is blank or says "could not start" | A file is missing or misnamed. File names are case-sensitive. |
| An activity I completed by mistake | Tap **Undo** on the bar at the bottom straight away, or open the activity and tap **Undo completion**. |
| "This file could not be read as a photograph" | The picture may be HEIC (Chrome cannot open it) or over 40 MB. Set the camera to JPEG and take it again. |
| Cannot delete a farm, field or crop | Records use it. Archive it instead, or delete those records first. |
| Backup cannot be opened | Check the password (capitals, spaces). If it keeps failing the file is damaged: copy it again from where you stored it. A message saying it was made by a newer version means this phone's app must be updated first. |
| GitHub shows 404 | Pages not enabled or not finished (Settings → Pages). Wait 3 minutes. |

## 12. For later phases

* New data type: add a store in a **new** migration function in `db.js` (never edit an old one), raise `SCHEMA_VERSION`, add the store to the lists in `backup.js` (`STORES`, and `RELATIONS` if it points at other records).
* New record kind in operations: add one entry to `ENT` in `ops.js`; the form, validation, history and backup checks follow from it.
* New screens: call `AMA.ui.addRoutes(...)` as `crops-ui.js`, `ops-ui.js` and `daily-ui.js` do, and add the file to `APP_SHELL` in `service-worker.js`.
* Raise the app version in `service-worker.js` (`VERSION`) and `db.js` (`AMA.APP_VERSION`) with every release.
* Phase 4 has not been started.

---

*AMA FarmTech Offline 1.3.0 · Ama Farms Ltd · Phase 3.1*
