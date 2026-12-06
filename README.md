# AMA FarmTech Offline

**Ama Farms Ltd — offline farm records for Android.**
Phase 1: foundation and offline engine · Phase 2: crop production · Phase 3: farm operations and crop monitoring · Phase 3.1: simplified daily farm activities · **Version 1.4.0: Dashboard V2 and navigation redesign**.

An installable web app (PWA) that keeps your farm records **and photographs on your phone**, works with **no internet** after the first load, and moves records between phones with **password-encrypted backup files**. No account, no subscription, no cloud database. GitHub Pages only hosts the app's files.

> **Never upload farm records, backup files (`.amabackup`) or photographs to GitHub.**
> The GitHub repository must contain only the app files listed below. Your records stay on your phone and in backup files you keep yourself (Google Drive, email to yourself, another phone).

---

## 1. What the app contains

Version 1.4.0 changes **how you move around** and **what Home shows**. It does not change your data: no record, photograph or backup is converted, and the database is exactly the same as in 1.3.0.

**Bottom bar: six buttons, always the same**

| Button | Opens |
|---|---|
| **Home** | The dashboard (section 2) |
| **My Farm** | Farms and fields |
| **Crops** | Crop catalogue, varieties, production cycles, planting, calendar |
| **Harvests** | *Not available yet* (a later phase). Shows expected harvest dates from your cycles, nothing else |
| **Finance** | *Not available yet* (a later phase) |
| **Sales** | *Not available yet* (a later phase) |

**Menu button (top right of every screen) → More.** Nine items, in this order:

| # | Item | What it does |
|---|---|---|
| 1 | **Tasks & Activities** | Today, Upcoming, Pending, Overdue, add, complete, repeat, history, activity lists (section 6). Shows a red **overdue** count. |
| 2 | **Records & History** | Search and filter every record, and "Browse by type" shortcuts. |
| 3 | **Backup & Restore** | Encrypted backup file, preview, merge or replace, backup history and status. |
| 4 | **Settings** | Defaults, check for a new version, install help, erase all data. |
| 5 | **Storage Management** | Phone storage used and left, whether Chrome protects it, what is stored, safe-keeping advice. |
| 6 | **Archived Records** | Archived fields, crops, varieties, records and finished production cycles. Nothing is ever deleted by archiving. |
| 7 | **Activity Templates** | The activity list of each crop, your own activity types, how repeating works. |
| 8 | **Reports** | Farm activity and crop production summaries for This week / month / quarter / year / All time. On screen only. |
| 9 | **About AMA FarmTech** | Version, what the app is, how your data is protected. |

The menu button turns into an **X** while More is open (tap it again, or **Close**, to go back where you were). A **red number** on the button is the count of overdue activities; it disappears when nothing is overdue.

Not in the app (later phases): inventory, finance, harvest records, sales, notifications and reminders.

---

## 2. The Home dashboard

Home is a summary that **links** to everything. It never stores anything; every number is worked out from the records already on the phone, each time you open it, and it refreshes after every change. Six sections, in this order. **Every section is a tap target.**

| # | Section | What it shows | Where it leads |
|---|---|---|---|
| A | **My Farm** | Farm name and location (or "N farms" with the main farm, up to 3 shown), number of farms, number of fields, total land in acres and hectares. | My Farm |
| B | **Crops & production** | Active production cycles, crops being cultivated, cycles being harvested. Up to 4 active cycles: crop and variety, field, status, **growth stage** (only if you recorded one, with the date seen), planted or planned planting date, expected harvest date. A red note appears when a crop health check needs follow-up, an amber one when crops use more area than their field has. | Each cycle opens its own page; the card opens Crops |
| C | **Tasks & activities** | Four tiles: **Today · Upcoming · Pending · Overdue** (red when above zero), a red "N overdue activities" bar, the **next 4 activities** (overdue first, then today, then upcoming) and **+ Add activity**. | Each tile opens that list; each activity opens its page |
| D | **Financial overview** | *Not available yet.* No figure. | Finance |
| E | **Harvest overview** | *Not available yet.* It lists the **expected harvest dates you typed on your cycles**, labelled as plans, with no quantity. | Harvests / the cycle |
| F | **Sales overview** | *Not available yet.* No figure. | Sales |

**What each number means (so you can check it yourself)**

* **Farms** — every registered farm. Farms cannot be archived in this app, so none are left out.
* **Fields and land** — fields that are not archived. An archived field is not counted and Home says "1 archived field not counted".
* **Active production cycles** — cycles that are not archived and not completed or cancelled. **Crops cultivated** counts crops whose cycle is already in preparation, nursery, planted, growing or harvesting; a cycle that is only *planned* does not count.
* **Growth stage** — shown only from a growth observation you recorded; if there is none, no stage is shown (the app never guesses one).
* **Today / Upcoming / Overdue** — open activities (pending or in progress) due today, later, or before today. **Pending** = every open activity, overdue ones included. A **completed** activity is never overdue and never pending; a **cancelled** activity is never pending. Dates use the farm time zone (Africa/Kampala).
* **Finance, Harvest, Sales** — these modules do not exist yet, so no income, expense, profit, harvest quantity or sale is shown, and none is estimated. Costs you typed on activities, irrigation, fertiliser or seed records stay on those records; **they are not added up as expenses**. When Finance arrives, its result will be called *net operating result* (recorded income minus recorded expenses) and will never be called audited profit.

**Backup and storage information** is no longer on Home. It lives in **More → Backup & Restore** (last backup, what is saved, protection) and **More → Storage Management**. The More menu shows an amber **Back up now** tag on Backup & Restore when a backup is due. Nothing was removed: the same backup and storage tools are there.

**Periods (for the later modules).** Finance, Harvest and Sales will use one period choice: *This week* (Monday to Sunday), *This month* (the default), *This quarter*, *This year*, *All time*, with amounts in UGX. The choice appears on Home only once one of those modules exists (a selector with nothing to change would be decoration). **Reports** already uses the same periods for farm activity.

---

## 3. Architecture

```
 Phone (Chrome)
 ┌──────────────────────────────────────────────────────────────────────────────────┐
 │ index.html ─ loads ─► db.js ► crops.js ► ops.js ► backup.js ► app.js             │
 │                       ► crops-ui.js ► ops-ui.js ► daily-ui.js ► dashboard-ui.js  │
 │                                                                                  │
 │ db.js            validation, exact unit maths, IndexedDB, transactions,          │
 │                  numbered migrations (v1 Phase 1, v2 Phase 2, v3 Phase 3,        │
 │                  v4 Phase 3.1) - unchanged in 1.4.0                              │
 │ crops.js / ops.js / backup.js   rules and backup - unchanged in 1.4.0            │
 │ app.js           shell, routing, bottom bar and menu button, Records, Backup,    │
 │                  Settings                                                        │
 │ crops-ui.js, ops-ui.js, daily-ui.js   Crops, detailed records, Tasks & Activities│
 │ dashboard-ui.js  NEW  Home, More menu, Storage, Archived, Templates, Reports,    │
 │                  About, Harvests / Finance / Sales pages, overdue badge,         │
 │                  plug-in point for future modules                                │
 │                                                                                  │
 │ IndexedDB   ◄── all records and photographs live here (on the phone)             │
 │ Cache       ◄── app files only (HTML, CSS, JS, icons)                            │
 │ service-worker.js  serves the app files from the cache (offline)                 │
 └──────────────────────────────────────────────────────────────────────────────────┘
        ▲ app files only (one-way, when online)
 GitHub Pages  (public, static hosting — never receives records or photos)
```

**How 1.4.0 was added without disturbing Phases 1–3.1**

* **A refinement, not a rebuild.** One new file (`dashboard-ui.js`) plus edits to eight existing files. No libraries, no CDN, no web fonts, no outside connections.
* **No database change.** Version 4 with 22 stores, the same as 1.3.0. No migration runs, no record is read or rewritten by the update. If you roll back, nothing is lost.
* **Backup format 2 unchanged.** A 1.3.0 backup opens in 1.4.0, and a 1.4.0 backup opens in 1.3.0.
* **Everything derived.** Home, the overdue badge and Reports are calculated from the stored records each time. Nothing is cached or stored, so they cannot go stale.
* **Safe by construction.** Each Home section is built separately; if one fails, the rest still show, with a short message. If `dashboard-ui.js` itself is missing, a plain "could not be loaded" page with a Reload button appears instead of a blank screen.
* **Ready for later phases.** A future Finance, Harvest or Sales module registers itself with `AMA.dashboard.registerModule('finance', { homeCard, view, reportCard })`, and gets the selected period and its exact dates. Until then the honest "not available yet" screens are shown. See section 13.
* **Records never pass through the service worker.** It caches only the app's own 17 files.

### Files (17 app files; Settings shows "All 17 app files are stored")

```
ama-farmtech-offline/
├── index.html              page shell, header menu button, bottom bar (6 items), security policy
├── styles.css              forest-green mobile design
├── app.js                  shell, routing, Records, Backup, Settings, shared building blocks
├── db.js                   database, validation, units, migrations (v4)
├── crops.js                crop rules (Phase 2)
├── crops-ui.js             Crops screens (Phase 2)
├── ops.js                  operations and scheduled-activity rules and data
├── ops-ui.js               detailed farm records screens and forms
├── daily-ui.js             Tasks & Activities screens
├── dashboard-ui.js         NEW  Home dashboard, More menu and its screens
├── backup.js               encrypted backup and restore (format 2)
├── service-worker.js       offline app files + safe updates
├── manifest.webmanifest    installation details
├── README.md               this guide (not counted as an app file)
└── icons/
    ├── icon.svg
    ├── icon-192.png
    ├── icon-512.png
    └── icon-maskable-512.png
```

### Database (IndexedDB `ama-farmtech-offline`, version 4, 22 stores) — unchanged

Phase 1 stores (`farms`, `fields`, `settings`, `activities`, `backups`), Phase 2 stores (`crops`, `varieties`, `cycles`, `batches`, `plantings`), Phase 3 stores (`workers`, `activityTypes`, `operations`, `irrigations`, `inspections`, `fertilisers`, `protections`, `growth`, `stages`, `photos`), `tasks` (scheduled activities) and `activityLists`. Every record has a UUID `id`, `createdAt`, `updatedAt`. Every save, edit and delete runs in **one transaction** together with its activity-log entry.

### Backup file format (`.amabackup`) — unchanged

| Bytes | Content |
|---|---|
| 0–7 | `AMAFTBAK` |
| 8–9 | format version (**2**), flags |
| 10–13 | PBKDF2 iteration count (600,000) |
| 14–29 | random salt (new for every backup) |
| 30–41 | random IV (new for every backup) |
| 42–end | AES-256-GCM encrypted data + 16-byte tag |

Decrypted content: 4-byte length, the records as JSON (including a list of photographs with their position and size), then the photograph bytes. A restore that would leave a record pointing at something missing, or a picture that is not really a JPEG/PNG/WebP, is blocked and nothing is imported. Maximum backup file: 250 MB.

---

## 4. Phase 2 — the Crops module (unchanged)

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

## 5. Phase 3 — Detailed farm records (still there)

Open it from **More → Records & History → Browse by type**, or from a **cycle page**. Four tabs: **Overview · Activities · History · Setup** (the *Activities* tab opens the Tasks & Activities screen of section 6). Here you record **work that was done** with every detail, and monitoring:

* **Activities (work done)**: 21 standard types plus your own; date, times, person, labour hours, materials, cost, area, notes, photographs.
* **Irrigation** records of watering that actually happened (last date and average gap; the app never makes a watering schedule).
* **Crop inspections** (condition, severity, what you saw, follow-up). The app does not diagnose; High or Critical severity and due follow-ups show as health alerts.
* **Fertiliser records** and the **crop protection register**: product, amounts, and the pre-harvest interval **you type from the label**; the earliest harvest date is a simple sum shown in a separate "CALCULATED BY THE APP" box. The app never supplies rates or intervals.
* **Growth observations** with stages that you define per crop, **photographs**, **workers** and your own activity types.

The scheduled "tasks" of Phase 3 are now your **activities** (section 6, **More → Tasks & Activities**). Deleting or archiving a production cycle keeps its history: scheduled activities, activity records, irrigation, inspection, fertiliser and protection records stay and are shown as no longer linked to a cycle.

---

## 6. Phase 3.1 — Tasks & Activities (the simple everyday screen)

Open it from **More → Tasks & Activities**, from the **Tasks & activities** section on Home, or with the big **+ Add activity** button on Home. (Until 1.3.0 this screen was called *Daily activities*.)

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

**History** (Tasks & Activities → *History*): a simple chronological list of every activity with crop, field, scheduled date, completion date and status. Filters: crop, field, status, from–to dates. The detailed Phase 3 history is still under *Records → Farm operations history*.

**Home** shows Today, Upcoming, Pending and Overdue (red) for these same activities, plus the next four. The Tasks & Activities screen itself also shows **Done today**. All numbers come only from your saved records; with none, it says so.

### Try an example
1. Home → **+ Add activity** → cycle *Tomato – Ansal F1*, activity *Watering*, date today, Repeat *Every day* → **Save activity**.
2. Menu button → **Tasks & Activities**, tap **Mark completed** on it; it moves to tomorrow and "Done today" becomes 1. Tap **Undo** to put it back.
3. Add *Weeding* with yesterday's date: it appears in red under Overdue. Tap **Reschedule** and choose a new day.
4. Open the cycle's list, rename *Weeding* to *Hand weeding*, tap **Save list**, then **Use this list for future Tomato cycles**.

---

## 7. Updating your phone to version 1.4.0

Your farms, fields, crops, cycles, activities, photographs and backups are **not touched**: the update changes only the app's screens. **Before you start, make a backup** (menu button → **Backup & Restore** → Create encrypted backup) and check the file is in Downloads.

### A. Put the new files on GitHub (from your phone)

1. Download `ama-farmtech-offline.zip` from this chat. In **Files → Downloads**, tap it → **Extract**.
2. In Chrome open **your repository on GitHub** (`AMA-HealthTech/ama-farm-tech-offline`, or whatever yours is called). If a menu is missing, use Chrome's ⋮ → **Desktop site**.
3. Tap **Add file → Upload files**.

**If your phone is on version 1.3.0** (Settings shows v1.3.0), choose these **9 files** from the extracted folder:

| New (add) | Replaced (same name, uploading replaces the old one) |
|---|---|
| `dashboard-ui.js` | `app.js` |
| | `crops-ui.js` |
| | `daily-ui.js` |
| | `db.js` |
| | `index.html` |
| | `ops-ui.js` |
| | `service-worker.js` |
| | `styles.css` |

**If you are not sure which version you have, or you are still on 1.2.0:** upload **all 14 files** that sit at the top level of the extracted folder (everything except the `icons` folder): `index.html styles.css app.js db.js crops.js crops-ui.js ops.js ops-ui.js daily-ui.js dashboard-ui.js backup.js manifest.webmanifest service-worker.js README.md`. Files that did not change are simply replaced by identical copies, so this is always safe. (From 1.2.0 the changed files are the 9 above plus `backup.js`, `crops.js` and `ops.js`, and `daily-ui.js` is new as well.)

Also upload `README.md` if you want the new guide (it replaces the old one). **Do not touch** `manifest.webmanifest` or the `icons` folder: they did not change.

4. Wait until all files show as uploaded, then tap **Commit changes**.
5. Wait 1–3 minutes. In the repository tap **Actions** and wait for the latest "pages build and deployment" to show a green tick.
6. Check the top level of the repository now lists these 17 app files (plus README): `app.js backup.js crops-ui.js crops.js daily-ui.js dashboard-ui.js db.js icons/ index.html manifest.webmanifest ops-ui.js ops.js README.md service-worker.js styles.css`.

> **Never upload a `.amabackup` file, photos or exported records to this repository.**

### B. Update the installed app on your phone

1. Open the installed app **with internet on**.
2. Go to **Settings** and tap **Check for a new version**. (On 1.3.0, Settings is in the bottom bar. On 1.4.0 it is under the **menu button at the top right → Settings**.)
3. A banner says **"A new version is ready"**. Tap **Update now**. The app reloads.
4. You should now see **six buttons** at the bottom (Home, My Farm, Crops, Harvests, Finance, Sales) and a **menu button** at the top right. Open menu → **About AMA FarmTech** (or look under the app name at the top) to see **v1.4.0**. Your farms, fields, crops, cycles and earlier records should look exactly as before.
5. Open menu → **Settings**. Wait until it says **"All 17 app files are stored on this phone"**.
6. If the banner does not appear: swipe the app away in recent apps, open it again with internet, wait 10 seconds and repeat step 2. If it still does not, check that all files were uploaded (step A6).

The app never changes its files while you are typing: it only switches when you tap **Update now**.

---

## 8. First-time install (new phone, nothing installed yet)

Use **Chrome** and a free GitHub account.

1. Create a **public** repository named exactly `ama-farmtech-offline`. Leave "Add a README" unticked.
2. **Uploading an existing file** → choose these **14 files** from the extracted folder: `index.html`, `styles.css`, `app.js`, `db.js`, `crops.js`, `crops-ui.js`, `ops.js`, `ops-ui.js`, `daily-ui.js`, `dashboard-ui.js`, `backup.js`, `manifest.webmanifest`, `service-worker.js`, `README.md` → **Commit changes**.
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
6. Open it in Chrome, wait for it to load, open menu → **Settings** in the app: it should say **All 17 app files are stored on this phone**. Then Chrome's ⋮ → **Install app**.

---

## 9. Backups and moving to another phone

**Make a backup:** Menu button → **Backup & Restore** → Create encrypted backup. Choose a password (8+ characters; four easy words is strong), repeat it, tick the box, tap the button. Chrome saves `AMA-FarmTech-backup-YYYYMMDD-HHMM.amabackup` in **Downloads**. Check it is there, and copy it somewhere outside the phone. The backup holds everything: farms, fields, crops, cycles, all scheduled activities (with repeat settings and completion history), activity lists, detailed farm records, **all photographs** and the activity log.

> **The password cannot be recovered.** Lose it and nobody can open the backup.

**Photographs make backups bigger.** A photo is typically a few hundred KB after shrinking, so a few hundred photos can reach 100 MB or more. The app refuses to create a file over 250 MB and tells you.

**Restore:** Install the app, copy the file over, **Backup & Restore → Restore from backup**, choose the file, enter the password, **Open backup**. Read the preview (it counts every kind of record, including activity lists and photographs). Choose **Merge** (adds what is missing, deletes nothing; if the same record differs the phone's copy is kept) or **Replace everything** (lists exactly what will be deleted; needs a safety backup first and you must type `REPLACE`).

---

## 10. Testing

### Run by me — automated, in headless Chrome on a Linux server

These ran against a local web server that behaves like GitHub Pages (app in a sub-folder, file caching, HTTPS with a test certificate for the app tests, plain HTTP for the update tests), in a phone-sized window (393 × 851, and 320, 360, 412 and landscape 740 × 360 for layout). Records were entered through the app's own screens and forms. **They did not run on a real phone, a real camera or real GitHub Pages.** All results below are for the final 1.4.0 files.

| What | Result |
|---|---|
| **Phase 1 re-run** (units, offline engine, farm/field forms, backup, migration chain, update flow, layouts, settings, 1,000-field scale) — 122 checks | Passed (122/122) |
| **Phase 2 re-run** (crops, varieties, cycles, statistics, allocation, close/reopen and offline, backup/restore, upgrade from the genuine v1.0.0, layout, shrinking a field) — 137 checks | Passed (137/137) |
| **Phase 3 re-run** (detailed records, figures against independently known data, filters and search, encrypted backup and restore incl. hostile and damaged files, upgrade from the genuine v1.1.0, layout) — 211 checks | Passed (211/211) |
| **Phase 3.1 re-run** — Tasks & Activities (add, lists, repeats, overdue, history) and the real update from the genuine v1.2.0 with data, now to 1.4.0 — 122 checks | Passed (122/122) |
| **NEW 1.4.0 — navigation and Home** (52 checks): six-button bar (names, icons, ≥ 44 px targets, nothing clipped at 320/360/393/412 px, active highlight); menu button position and size; More opens and closes both ways and returns you to where you were; all nine items in order and each destination opens; Tasks only in More; overdue badge (hidden at 0, count, red, screen-reader text, falls when an activity is completed or cancelled, returns when reopened); Home figures for farms, fields, land, cycles, crops, dates, growth stage and task tiles **compared with numbers worked out separately from the stored records**; next-activities order; every one of Home's 19 links opens a real screen; archived fields and cycles not counted; cancelled/completed activities not pending/overdue; no invented crop stages; no finance or harvest figures and costs never totalled; Finance, Harvests, Sales pages; week/month/quarter/year ranges (incl. leap year and New Year); a future module can plug in and leaves nothing behind; Storage, Archived, Templates, Reports (against independent counts), About, Records, Backup, Settings; layout of 14 screens at four widths; offline with the server stopped; no outside web request; no JavaScript error | Passed (52/52) |
| **NEW 1.4.0 — real update, offline, backup** (30 checks): the genuine v1.3.0 release with real data (farm, fields, crops, cycles, repeating activity, records, 7 photographs) → upload only the 8 changed files and the 1 new file → the old app keeps running until "Update now" → every record and photograph byte-identical, database still version 4 with the same 22 stores, no migration entry; new Home, badge and menu on the old data; Tasks figures identical before and after; use, close and reopen; encrypted backup read by independent code; restore into a clean phone (identical, same Home); a v1.3.0 backup restores and the old v1.3.0 app can read a 1.4.0 backup; **server stopped**: all nine menu screens, the three module pages, adding an activity and making a backup all work; a later 1.4.0 → 1.4.1 update keeps everything | Passed (30/30) |

Total: **674 automated checks, all passed** on the final files.

Problems found and fixed while testing 1.4.0: on 320–360 px phones the new menu button squeezed the app name so it was cut off (the Online/Offline word now shrinks to a small dot on narrow screens; offline shows a hollow amber ring); the "Tasks & activities" link on Home was 38 px high instead of 44 px; a few older tests expected the previous Home and bottom bar and were updated (their checks were kept, not weakened).

### Still needs your phone (not tested by me)
1. **Updating your real, installed app** through GitHub (section 7), including the "A new version is ready" banner and the new bottom bar appearing.
2. **How the new bottom bar and menu feel under your thumb**: six buttons on your screen size, the menu button and its red number, scrolling Home with real data, sunlight.
3. **Real photographs**: taking pictures with the Android camera and picking from the gallery; large phone photos.
4. **Real Airplane mode**, closing and reopening the app.
5. **Large data**: months of activities, a few hundred photos, a 100–250 MB backup on a phone with limited memory.
6. **Moving a backup between two real phones.**
7. Real GitHub Pages timing and caching on your account.

### Your phone checklist
- [ ] Made a backup before updating; the file is in Downloads.
- [ ] Uploaded the files (section 7A) and the GitHub Actions run has a green tick.
- [ ] Opened the app with internet, **Settings → Check for a new version → Update now**.
- [ ] Six buttons at the bottom: Home, My Farm, Crops, Harvests, Finance, Sales. Menu button at the top right.
- [ ] Menu → **Settings** says "All 17 app files are stored on this phone".
- [ ] Home: My Farm shows the right number of farms, fields and land; Crops & production lists your cycles; Tasks & activities shows Today / Upcoming / Pending / Overdue that match your activities.
- [ ] The red number on the menu button equals the Overdue tile. Complete or cancel an overdue activity: the number drops.
- [ ] Finance, Harvest and Sales say **Not available yet** and show no money or quantities.
- [ ] Menu opens all nine items; **Close** (or the X) returns you to the screen you were on.
- [ ] Old records, photographs and activities are all still there.
- [ ] Airplane mode on; closed the app completely; reopened: everything is there, including the menu screens.
- [ ] Airplane mode off; made a backup; checked the file.

---

## 11. Known limitations

* **Chrome can delete the data.** Clearing Chrome's site data, uninstalling Chrome, resetting or losing the phone deletes the records and photos. Only backups kept outside the phone protect you.
* **Records and photographs on the phone are not encrypted by the app.** Only backup files are. Use a screen lock.
* **Lost backup password = lost backup.** There is no reset.
* **No notifications, no reminders.** Overdue activities show only inside the app when you open it (a red number on the menu button, red tile and list). The app does not tell you when to water, spray or fertilise, and the activity lists are suggestions, not a farming schedule.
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
* **Costs are records only.** Costs you type on activities, irrigation, fertiliser or seed records are stored on those records and are never added up as expenses.
* **Backup reminders are no longer on Home.** By your design, Home carries no backup or storage information. The only reminder now is a small amber **Back up now** tag on *Backup & Restore* inside the menu when a backup is due. You may want a gentler reminder later.
* **Finance, Harvests and Sales are placeholders.** They show honest "not available yet" screens. The only harvest information is the *expected harvest dates* you type on a production cycle; they are plans, not harvest records. The period choice (week / month / quarter / year / all time) appears on Home only when one of these modules exists.
* **Reports are on screen only.** There is no printing, PDF or sharing yet. Finance, harvest and sales reports say "not available yet".
* **Farms cannot be archived** (so every farm counts as active). Fields, crops, varieties, cycles and records can be archived.
* **Saved schedule templates do not exist yet.** *Activity Templates* shows the per-crop activity lists and your own activity types; a repeating pattern is chosen each time you add an activity.
* **"Crops cultivated" counts only crops already in preparation, nursery or the ground.** A cycle that is only planned is an active cycle but not yet "cultivated".
* **Growth stage on Home** appears only when you have recorded a growth observation. The app never works out a stage from dates.
* **Incognito tabs and very old browsers are not supported.**
* **A public repository** is required for free GitHub Pages. It contains only code.
* The first load needs internet. Updates need internet. Everything else does not.

## 12. Troubleshooting

| Problem | What to do |
|---|---|
| Update banner never appears | Close the app from recent apps, reopen with internet, wait 10 seconds, Settings → Check for a new version. Confirm all the files were committed (section 7A) and the Actions run has a green tick. |
| Settings says "Only N of 17 app files are stored" | A file is missing on GitHub (usually the new `dashboard-ui.js`). Upload it, wait, then Check for a new version. |
| Home still looks like before / bottom bar has Records, Backup, Settings | You are still on 1.3.0 or earlier. Update (section 7B). |
| Home says "The dashboard could not be loaded" | `dashboard-ui.js` is missing or misnamed on GitHub (file names are case-sensitive). Upload it, wait, tap **Reload**. Your records are safe. |
| Where did Tasks, Records, Backup and Settings go? | Tap the **menu button at the top right**. They are items 1–4 of the More menu. |
| The Tasks & Activities screen is blank or says "could not start" | A file is missing or misnamed. File names are case-sensitive. |
| An activity I completed by mistake | Tap **Undo** on the bar at the bottom straight away, or open the activity and tap **Undo completion**. |
| "This file could not be read as a photograph" | The picture may be HEIC (Chrome cannot open it) or over 40 MB. Set the camera to JPEG and take it again. |
| Cannot delete a farm, field or crop | Records use it. Archive it instead, or delete those records first. |
| Backup cannot be opened | Check the password (capitals, spaces). If it keeps failing the file is damaged: copy it again from where you stored it. A message saying it was made by a newer version means this phone's app must be updated first. |
| GitHub shows 404 | Pages not enabled or not finished (Settings → Pages). Wait 3 minutes. |

## 13. For later phases

* New data type: add a store in a **new** migration function in `db.js` (never edit an old one), raise `SCHEMA_VERSION`, add the store to the lists in `backup.js` (`STORES`, and `RELATIONS` if it points at other records).
* New record kind in operations: add one entry to `ENT` in `ops.js`; the form, validation, history and backup checks follow from it.
* New screens: call `AMA.ui.addRoutes(...)` as `crops-ui.js`, `ops-ui.js`, `daily-ui.js` and `dashboard-ui.js` do, and add the file to `APP_SHELL` in `service-worker.js`.
* Raise the app version in `service-worker.js` (`VERSION`) and `db.js` (`AMA.APP_VERSION`) with every release.
* **A new module for Finance, Harvests or Sales:** keep its records in its own store (new migration, as above) and call `AMA.dashboard.registerModule('finance' | 'harvests' | 'sales', { homeCard(ctx), view(ctx), reportCard(ctx) })` once, after `dashboard-ui.js` has loaded. Each function receives `ctx = { period, range: { from, to }, today, settings }` and returns a DOM node (or a promise of one). `AMA.dashboard.PERIODS` and `AMA.dashboard.periodRange(key, today)` give the period list and exact dates (weeks run Monday to Sunday). Registering turns on the period selector on Home and replaces that module's "not available yet" card, page and report card. Nothing else needs to change. Keep the wording honest: an amount is a *recorded* amount; the result is a *net operating result*, never "audited profit".
* Phase 4 has not been started.

---

*AMA FarmTech Offline 1.4.0 · Ama Farms Ltd · Dashboard V2 and navigation redesign*
