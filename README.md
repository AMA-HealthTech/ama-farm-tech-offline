# AMA FarmTech Offline

**Ama Farms Ltd — offline farm records for Android.**
Phase 1: foundation and offline engine · Phase 2: crop production · **Phase 3: farm operations and crop monitoring** · Version 1.2.0.

An installable web app (PWA) that keeps your farm records **and photographs on your phone**, works with **no internet** after the first load, and moves records between phones with **password-encrypted backup files**. No account, no subscription, no cloud database. GitHub Pages only hosts the app's files.

> **Never upload farm records, backup files (`.amabackup`) or photographs to GitHub.**
> The GitHub repository must contain only the app files listed below. Your records stay on your phone and in backup files you keep yourself (Google Drive, email to yourself, another phone).

---

## 1. What the app contains

| Section | What it does |
|---|---|
| **Home** | Main farm, farms, fields and records, crop summary, **a Farm operations card** (open and overdue tasks, health alerts, last irrigation), recent activity, storage status, online/offline indicator, last backup date, backup reminder. Everything shown comes from the records on the phone. |
| **My Farm** | Farms and fields. Areas in acres, hectares or quarter-acres, converted exactly. |
| **Crops** | Crop catalogue, varieties, production cycles, planting batches and records, overview, calendar (Phase 2). Each cycle page now has a section **"8. Farm operations and monitoring"**. |
| **Farm operations** *(new in Phase 3)* | Tasks, activities, irrigation, crop inspections, fertiliser, crop protection, growth observations, photographs, workers, own activity types and growth stages. Open it from the **Home** card "Open farm operations", from a **cycle page**, or from **Records → Farm operations history**. See section 4. |
| **Records** | Search and filter farms, fields, the activity log, and (new) the **unified farm operations history**. |
| **Backup** | Encrypted `.amabackup` file with preview, merge or replace, safety backup. Phase 3 records **and photographs** are included. |
| **Settings** | Defaults, install instructions, storage, offline status, check for updates, erase all data. |

Not in the app (later phases): inventory, finance, sales, reports, notifications and reminders.

---

## 2. Architecture

```
 Phone (Chrome)
 ┌─────────────────────────────────────────────────────────────────────────────┐
 │ index.html ─ loads ─► db.js ► crops.js ► ops.js ► backup.js ► app.js        │
 │                                               ► crops-ui.js ► ops-ui.js      │
 │                                                                             │
 │ db.js        validation, exact unit maths, IndexedDB, transactions,         │
 │              numbered migrations (v1 Phase 1, v2 Phase 2, v3 Phase 3)       │
 │ crops.js     crop rules (Phase 2)                                           │
 │ ops.js       NEW  operations rules: one specification per record type       │
 │              (validation + creation), task states, irrigation summary,      │
 │              protection dates, history, photo compression and storage       │
 │ backup.js    encrypt / decrypt, restore plan, relationship checks,          │
 │              backup format 2 (photographs as raw bytes inside)              │
 │ app.js       Phase 1 screens, routing, install, update messages             │
 │ crops-ui.js  Crops screens                                                  │
 │ ops-ui.js    NEW  every Farm operations screen and form                     │
 │                                                                             │
 │ IndexedDB   ◄── all records and photographs live here (on the phone)        │
 │ Cache       ◄── app files only (HTML, CSS, JS, icons)                       │
 │ service-worker.js  serves the app files from the cache (offline)            │
 └─────────────────────────────────────────────────────────────────────────────┘
        ▲ app files only (one-way, when online)
 GitHub Pages  (public, static hosting — never receives records or photos)
```

**How Phase 3 was added without disturbing Phases 1 and 2**

* **Extension, not rebuild.** Two new files (`ops.js`, `ops-ui.js`) plus small edits to eight existing files. No libraries, no CDN, no outside connections.
* **Safe, additive migration.** Database version 2 → 3 only *creates* eleven new stores (tasks, workers, activityTypes, operations, irrigations, inspections, fertilisers, protections, growth, stages, photos). It never reads, changes or deletes an existing record. If an upgrade fails it is cancelled and your records stay as they were.
* **One specification per record type.** The same rules check the form, the saved record and the restored record, so a backup cannot bring in something the form would refuse.
* **Links.** A record belongs to a farm (required) and optionally a field and a production cycle. Choosing a cycle fills in the field and crop for you.
* **Photographs.** Compressed on the phone (longest side 1280 px, JPEG), stored in IndexedDB, **never** a web address. Up to 8 per record. Shown only from the phone's own storage.
* **Backup format 2.** Same container as before (`AMAFTBAK`, PBKDF2 600,000 rounds, AES-256-GCM, header authenticated). Inside: the records as JSON, then the photographs as raw bytes (no size-inflating text encoding). Backups from versions 1.0.0 and 1.1.0 still restore. An older app refuses a newer backup with a clear message.
* **Overdue is worked out each time** from the due date and today's date; it is never stored, so it can never be stale.
* **Records never pass through the service worker.** It caches only the app's own 15 files.

### Files (15 app files; Settings shows "All 15 app files are stored")

```
ama-farmtech-offline/
├── index.html              page shell, bottom navigation (6 items), security policy
├── styles.css              forest-green mobile design
├── app.js                  Phase 1 screens, routing, shared building blocks
├── db.js                   database, validation, units, migrations (v3)
├── crops.js                crop rules (Phase 2)
├── crops-ui.js             Crops screens (Phase 2)
├── ops.js                  NEW  farm operations rules and data
├── ops-ui.js               NEW  farm operations screens and forms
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

### Database (IndexedDB `ama-farmtech-offline`, version 3, 21 stores)

Phase 1 stores (`farms`, `fields`, `settings`, `activities`, `backups`) and Phase 2 stores (`crops`, `varieties`, `cycles`, `batches`, `plantings`) are unchanged. Phase 3 adds:

| Store | Holds |
|---|---|
| `tasks` | to-dos: title, due date, priority (Low, Normal, High, Urgent), assignee (you or a worker), status, links |
| `workers` | people who do work for you (name, role, phone) |
| `activityTypes` | your own activity types (the 21 standard ones are built into the app) |
| `operations` | dated activities: type, date, start/end time, workers, hours of labour, materials, cost, area covered, links, notes |
| `irrigations` | actual watering records: date, start time, duration, method, water source, estimated water, fuel or electricity used, cost |
| `inspections` | condition, severity, what was seen, follow-up action and date |
| `fertilisers` | fertiliser/manure applications: product, category, quantity you applied, area treated, method, cost |
| `protections` | sprays and crop protection: product, active ingredient, amount used, label intervals typed by you |
| `growth` | growth observations: stage, date, plant measurements, notes |
| `stages` | growth stages you define per crop |
| `photos` | the compressed pictures (as binary data) with caption and link to one record |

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

Decrypted content: 4-byte length, the records as JSON (including a list of photographs with their position and size), then the photograph bytes. A restore that would leave a record pointing at something missing (an inspection without its farm, a photograph without its record, a field belonging to another farm…) or a picture that is not really a JPEG/PNG/WebP is blocked, and nothing is imported. Maximum backup file: 250 MB (about 230 MB of photographs; the app tells you if you go over).

---

## 3. Phase 2 — the Crops module (unchanged in Phase 3)

Open **Crops** in the bottom menu. It has four tabs: **Overview · Cycles · Catalogue · Calendar**.

**Crop catalogue.** A crop has a name, category (Vegetables, Cereals and grains, Legumes, Root and tuber crops, Fruits, Other crops), optional scientific name, description, usual planting method (transplanting, direct seeding, other), optional typical growing days and notes. Crops can be added, edited, viewed and archived. Two crops cannot share a name (capitals ignored). Nothing is pre-loaded: you add your own crops.

**Varieties.** A variety belongs to a crop: name, supplier, seed type (hybrid, open-pollinated, other), packet size, quantity bought, purchase date, lot number, expiry date, seed cost (with currency), germination %, notes. Only the name is required. One crop can have many varieties, and a variety can be used by many cycles.

**Production cycles.** One cycle = one crop (and optionally a variety) on one field in one season: name (suggested for you), season, farm, field, crop, variety, planting method, production system (open field, greenhouse, …), water supply, planned and actual planting dates, planned harvest start, expected harvest end, area (acres, hectares or quarter-acres), target and actual plants, status (Planned → Land preparation → Nursery → Planted → Growing → Harvesting → Completed, or Cancelled), notes. The cycle page has seven numbered sections: **1 Production overview · 2 Farm and field allocation · 3 Crop and variety · 4 Planting information · 5 Population and spacing · 6 Production timeline · 7 Notes and records.**

**Field area rule.** Several cycles may share a field **only if the area in use at the same time does not exceed the field**. While you type, the form shows "Fits in the field" with the percentage. A single cycle larger than its whole field is refused. If several cycles *at the same time* would together exceed the field, the app shows "This field would be over-allocated" and lets you go back or "Save anyway" (for real situations such as intercropping). Archived and cancelled cycles use no area; completed cycles only use the area during their dated window. Cycles with no dates count as overlapping everything not finished, so the check errs on the side of warning you.

**Planting batches and records.** A cycle can have several **batches** (for example nursery sowing on one date, transplanting in two lots). Each batch keeps **planned** numbers (seed, seedlings, plants) and **actual** numbers side by side, plus nursery details, row spacing, plant spacing and rows. **Planting records** are a dated log (what was done, how many, where, which batch). Records and "actual" dates cannot be in the future.

**Overview.** Active cycles, crops being cultivated, cultivated area, active fields, upcoming plantings (with overdue flagged), what is growing and being harvested, recently added records. Every number is computed from saved records. With no data you see an explanation and a button to start, never invented numbers. *Active* means Planned to Harvesting (not archived). *In progress* means Land preparation to Harvesting; cultivated area, crops being cultivated and active fields count only in-progress cycles.

**Calendar.** An agenda built only from the dates you saved (planting, harvest start, expected harvest end, nursery start, transplanting, and your planting records), grouped by month, with Upcoming/Past tabs, a crop filter and Overdue/Today flags. It is not a task manager and sends no notifications.

**Careful deleting.** Archive is the normal way to hide something. Delete is blocked while something depends on a record: a farm or field with cycles cannot be deleted; a crop used by cycles cannot be deleted; a variety used by a cycle cannot be deleted. Deleting a cycle also deletes its batches and records, shows exactly what will go, and asks you to type `DELETE`.

### Try the example scenario (Ama Farms, tomatoes)
Nothing about it is built into the app. Enter it yourself:
1. **My Farm** → add farm *Ama Farms* (Arua, West Nile) and a field, for example *Block A*, 2 acres.
2. **Crops → Catalogue → Add crop**: *Tomato*, Vegetables, usual method Transplanting.
3. Open Tomato → **Add variety**: *Ansal F1*, Hybrid.
4. **Crops → New cycle**: farm *Ama Farms*, field *Block A*, crop *Tomato*, variety *Ansal F1*, production system *Open field*, water *Irrigated*, area unit *Quarter-acres*, area *1.5*, target plants *3500*. You will see "= 0.375 acres" and "Fits in the field". Save.
5. On the cycle page add a **planting batch** (planned seedlings, spacing), later edit it to add the actual numbers, and add a **planting record**.

---

## 4. Phase 3 — Farm operations and crop monitoring

Open it from **Home → Open farm operations** (or a cycle page, section 8). Four tabs: **Overview · Tasks · History · Setup**.

**Activities.** Record work done: 21 standard types (land clearing, land preparation, ploughing, harrowing, bed preparation, nursery, planting, transplanting, watering and irrigation, weeding, mulching, fertiliser, manure, pruning, staking, pest and disease management, spraying, soil management, crop inspection, harvest preparation, other) **plus your own types** (Setup). Each activity has a date, optional start and end time, person responsible, labour hours, materials, cost, area covered, notes and photographs, linked to a farm, optionally a field and a cycle.

**Tasks.** A to-do with a due date, priority, and an assignee (you or a worker). Status: **Pending, In progress, Completed, Cancelled — and Overdue**, which the app works out itself when a pending or in-progress task is past its due date. You can start, complete, reopen, **reschedule** and cancel a task. Indicators are **inside the app only** (Home card, Overview, Tasks list). The app sends **no** notifications or reminders.

**Irrigation.** Records of watering that **actually happened**. The app shows the last irrigation date and the average gap between your actual irrigation dates. It never creates a watering schedule or tells you when to water.

**Crop inspections.** Condition (Healthy, Showing symptoms, Damaged, Recovering, Poor condition), severity (Low, Moderate, High, Critical), what you saw, optional follow-up action and date. **The app does not diagnose** anything: it keeps what you observed. Inspections with High or Critical severity, or whose follow-up date has arrived and is not marked done, appear as **health alerts**.

**Fertiliser records.** Product, category, quantity *as you applied it*, area treated, method, cost. The app suggests no rates.

**Crop protection register.** Product, active ingredient, target pest or disease, amount used, application date. Two clearly separate boxes:
* **ENTERED BY YOU** — the pre-harvest interval (PHI) and re-entry interval (REI) **that you typed from the product label**.
* **CALCULATED BY THE APP** — "earliest harvest date" = application date + the PHI you typed. If you left the PHI empty, nothing is calculated.

The app never supplies or guesses a product's rate, PHI or REI. A safety warning on the screen reminds you to read and follow the label. Cycle pages show the latest harvest restriction from your own records.

**Growth observations.** Always tied to a cycle. Stage, date, average plant height, plants inspected / healthy / damaged, flowering, fruit-setting and fruit-development notes, general condition, notes, photographs. **Growth stages are yours to configure per crop** (Setup → a crop → Add stage). A crop with no stages of its own offers seven general stages; for tomatoes there is an optional button **"Add example tomato stages"** — it is an example, not built in for any crop.

**Photographs.** Add from the camera or gallery on any record. They are shrunk on the phone (JPEG, longest side 1280 px), kept in the app, shown from the phone's own storage and included in the encrypted backup. Up to 8 per record, with captions.

**Overview.** Open and overdue tasks, health alerts, activities this month, last irrigation, latest records, with filters (farm, field, cycle, crop, type, status, date range). Numbers come only from saved records; with no records you see an explanation, not made-up numbers.

**History (also Records → Farm operations history).** One searchable list of all Phase 3 records: search by words, filter by kind, farm, field, cycle, crop, date.

**Careful deleting.**
* Archive or delete asks you to confirm; delete shows what will go.
* Farms, fields and crops that still have Phase 3 records cannot be deleted (archive instead).
* **Deleting or archiving a production cycle keeps its history.** Deleting a cycle removes only its growth observations (and their photographs); tasks, activities, irrigation, inspection, fertiliser and protection records stay and are shown as no longer linked to a cycle. Archiving or completing a cycle deletes nothing.

### Try an example (Ama Farms, tomatoes)
Nothing is built in; enter it yourself after the Phase 2 example:
1. **Setup → Workers → Add**: *Joseph*, Farm hand.
2. **Farm operations → Add task**: *Stake the tomatoes*, due in 3 days, assigned to Joseph, linked to your cycle.
3. **Irrigation → Add**: today, drip, 30 minutes. A day later add another: the Overview shows last date and average gap.
4. **Inspection → Add**: Condition *Showing symptoms*, severity *High*, "leaf spots on lower leaves", follow-up tomorrow, add a photo. It shows under **Health alerts**.
5. **Crop protection → Add**: your product's name; type the PHI from the label (for example 3 days) → the box "CALCULATED BY THE APP" shows the earliest harvest date.
6. **Setup → Tomato → Add example tomato stages**, then **Growth observation → Add** with a stage and a photo.
7. **Backup → Create encrypted backup**, then restore it on another phone: photographs come back with their records.

---

## 5. Updating your phone to version 1.2.0

Your farms, fields, crops and cycles are not touched. **Before you start, make a backup** (Backup → Create encrypted backup) and check the file is in Downloads.

### A. Put the new files on GitHub (from your phone)
1. Download `ama-farmtech-offline.zip` from this chat. In **Files → Downloads**, tap it → **Extract**.
2. In Chrome open **your repository on GitHub** (`AMA-HealthTech/ama-farm-tech-offline`, or whatever yours is called). If a menu is missing, use Chrome's ⋮ → **Desktop site**.
3. Tap **Add file → Upload files**. Choose these **11 files** from the extracted folder (not the icons folder, not the manifest):

   | New (add) | Replaced (same name, uploading replaces the old one) |
   |---|---|
   | `ops.js` | `app.js` |
   | `ops-ui.js` | `backup.js` |
   | | `crops-ui.js` |
   | | `crops.js` |
   | | `db.js` |
   | | `index.html` |
   | | `service-worker.js` |
   | | `styles.css` |

   Also upload `README.md` if you want the new guide (it replaces the old one). **Do not touch** `manifest.webmanifest` or the `icons` folder: they did not change.
4. Wait until all files show as uploaded, then tap **Commit changes**.
5. Wait 1–3 minutes. In the repository tap **Actions** and wait for the latest "pages build and deployment" to show a green tick.
6. Check the top level of the repository now lists 15 app files: `app.js backup.js crops-ui.js crops.js db.js icons/ index.html manifest.webmanifest ops-ui.js ops.js README.md service-worker.js styles.css`.

> **Never upload a `.amabackup` file, photos or exported records to this repository.**

### B. Update the installed app on your phone
1. Open the installed app **with internet on**.
2. **Settings → Check for a new version**.
3. A banner says **"A new version is ready"**. Tap **Update now**. The app reloads. Settings should show **v1.2.0**, and Home should show a **Farm operations** card. Your farms, fields, crops and cycles should look exactly as before.
4. Open **Settings** again and wait until it says **"All 15 app files are stored on this phone"**.
5. If the banner does not appear: swipe the app away in recent apps, open it again with internet, wait 10 seconds and repeat step 2. If it still does not, check that all 11 files were uploaded (step A6).

The app never changes its files while you are typing: it only switches when you tap **Update now**. If you skipped Phase 2 (still on 1.0.0), this same update works: the database upgrades through both steps.

---

## 6. First-time install (new phone, nothing installed yet)

Use **Chrome** and a free GitHub account.

1. Create a **public** repository named exactly `ama-farmtech-offline`. Leave "Add a README" unticked.
2. **Uploading an existing file** → choose these **12 files** from the extracted folder: `index.html`, `styles.css`, `app.js`, `db.js`, `crops.js`, `crops-ui.js`, `ops.js`, `ops-ui.js`, `backup.js`, `manifest.webmanifest`, `service-worker.js`, `README.md` → **Commit changes**.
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
6. Open it in Chrome, wait for it to load, open **Settings** in the app: it should say **All 15 app files are stored on this phone**. Then Chrome's ⋮ → **Install app**.

---

## 7. Backups and moving to another phone

**Make a backup:** Backup → Create encrypted backup. Choose a password (8+ characters; four easy words is strong), repeat it, tick the box, tap the button. Chrome saves `AMA-FarmTech-backup-YYYYMMDD-HHMM.amabackup` in **Downloads**. Check it is there, and copy it somewhere outside the phone. The backup holds everything: farms, fields, crops, cycles, **all farm operations records and all photographs**, the activity log.

> **The password cannot be recovered.** Lose it and nobody can open the backup.

**Photographs make backups bigger.** A photo is typically a few hundred KB after shrinking (at most about 900 KB), so a few hundred photos can reach 100 MB or more. The app refuses to create a file over 250 MB and tells you. Delete photos you do not need, or archive, before that point. Keep an eye on your phone's free storage too.

**Restore:** Install the app, copy the file over, **Backup → Restore from backup**, choose the file, enter the password, **Open backup**. Read the preview (it counts every kind of record and photograph). Choose **Merge** (adds what is missing, deletes nothing; if the same record differs the phone's copy is kept) or **Replace everything** (lists exactly what will be deleted; needs a safety backup first and you must type `REPLACE`).

---

## 8. Testing

### Run by me — automated, in headless Chrome on a Linux server

These ran against a local web server that behaves like GitHub Pages (app in a sub-folder, file caching, HTTPS with a test certificate), in a phone-sized window (393 × 851). Records were entered through the app's own forms. **They did not run on a real phone, a real camera or real GitHub Pages.**

| What | Result on the final 1.2.0 files |
|---|---|
| **Phase 1 re-run** (units, offline engine, farm/field forms, backup, migration, update flow, layouts, settings, 1,000-field scale) — 122 checks | Passed (122/122) |
| **Phase 2 re-run** (crops, varieties, cycles, statistics, allocation, close/reopen and offline, backup/restore, upgrade, layout, shrinking a field) — 137 checks | Passed (137/137) |
| **Phase 3 — activities, tasks, irrigation, inspections, fertiliser, crop protection, growth observations, photographs, workers, own types and stages** entered through the forms; validation, derived values (Overdue, last irrigation, average gap, earliest harvest, alerts), archive and delete rules, history kept when a cycle is deleted — 105 checks | Passed (105/105) |
| **Phase 3 — Home card, Overview, filters, unified history and search** against an independently known data set — 43 checks | Passed (43/43) |
| **Phase 3 — encrypted backup and restore**: file opened outside the app with separate code, no farm or photo content visible, restore into a clean empty browser database (all records and photographs identical), merge and replace, Phase 1/2 backups still restore, damaged / inconsistent / hostile / too-new files refused with nothing imported — 32 checks | Passed (32/32) |
| **Phase 3 — upgrade and offline**: genuine Phase 2 v1.1.0 app with data → only changed files uploaded → "Update now" → every earlier record unchanged, new stores created, installed app works with the network off and the server stopped, survives closing and reopening — 20 checks | Passed (20/20) |
| **Phase 3 — layout** at 320, 360, 393, 412 px and landscape (new screens with very long names): no sideways scroll, touch targets ≥ 44 px, text ≥ 12 px, contrast, six-item menu fits — 7 checks | Passed (7/7) |

Problems found and fixed during these tests: activity type names with an underscore were refused when restoring; a link from a record to its field pointed to a non-existent page; time fields were narrower than the rest at the smallest width; the test helper used UTC dates while the app (correctly) uses Kampala dates after 21:00 UTC.

### Still needs your phone (not tested by me)
1. **Updating your real, installed 1.1.0 app** through GitHub (section 5), including the "A new version is ready" banner.
2. **Real photographs**: taking pictures with the Android camera and picking from the gallery; Chrome's handling of large phone photos (12 MP+). HEIC/HEIF pictures may not be readable by Chrome — the app then says so.
3. **Real Airplane mode**, closing and reopening the app, with Phase 3 screens.
4. **Large data**: a few hundred photos, a 100–250 MB backup file being created, downloaded and restored on a phone with limited memory.
5. **Moving a backup between two real phones**, with photographs.
6. The on-screen keyboard, date and time pickers, and typing numbers with commas.
7. Whether the screens feel right with *your* real work, workers and crops.
8. Real GitHub Pages timing and caching on your account.

### Your phone checklist
- [ ] Made a backup before updating; the file is in Downloads.
- [ ] Updated (section 5B). Settings shows v1.2.0 and "All 15 app files are stored".
- [ ] Farms, fields, crops and cycles look exactly as before.
- [ ] Added a worker, a task assigned to the worker, and watched it turn **Overdue** (give it yesterday's date).
- [ ] Recorded an irrigation twice on different days: last date and average gap are right.
- [ ] Recorded an inspection with High severity and a photo from the camera: shows under health alerts.
- [ ] Recorded crop protection with a PHI typed from a real label: the "calculated" earliest harvest date is right.
- [ ] Added growth stages for a crop and a growth observation.
- [ ] Used Records → Farm operations history to search for a word.
- [ ] Airplane mode on; closed the app completely; reopened: everything, including photos, is there. Added a record in Airplane mode.
- [ ] Airplane mode off; made a backup; checked the file and its size.
- [ ] (Optional) restored that backup on a second phone: records and photos all there.

---

## 9. Known limitations

* **Chrome can delete the data.** Clearing Chrome's site data, uninstalling Chrome, resetting or losing the phone deletes the records and photos. Only backups kept outside the phone protect you.
* **Records and photographs on the phone are not encrypted by the app.** Only backup files are. Use a screen lock.
* **Lost backup password = lost backup.** There is no reset.
* **Backup size limit.** One backup file is at most 250 MB (about 230 MB of photographs), because the phone encrypts the file in memory. The app stops you with a message; it has not been tested on a real phone near that limit.
* **Photographs.** Maximum 8 per record, 40 MB per original picture. Pictures are shrunk (longest side 1280 px) and cannot be restored to full size. Formats Chrome cannot decode (HEIC) are refused with a message.
* **No notifications, no reminders, no schedules.** Overdue tasks, alerts and "follow-up due" show only inside the app when you open it. The app does not tell you when to water, spray or fertilise.
* **No diagnosis, no recommendations.** Inspections, fertiliser and protection records hold only what you type. Rates, PHI and REI are never supplied by the app; always follow the product label.
* **The "earliest harvest date" is a simple sum** (application date + the PHI you typed). It does not combine several products or consider rain, REI or local rules.
* **Overview filters are remembered only until you clear them or close the app.**
* **A crop with no stage list** offers general stages as suggestions; you choose or type your own.
* **Chrome does not tell the app whether a download finished**, so "Last backup" means "a backup file was created". Check Downloads.
* **No live sync between phones.** Move records with backups.
* **Costs are records only.** There is no finance module yet.
* **Incognito tabs and very old browsers are not supported.**
* **A public repository** is required for free GitHub Pages. It contains only code.
* The first load needs internet. Updates need internet. Everything else does not.

## 10. Troubleshooting

| Problem | What to do |
|---|---|
| Update banner never appears | Close the app from recent apps, reopen with internet, wait 10 seconds, Settings → Check for a new version. Confirm all 11 files were committed (section 5A) and the Actions run has a green tick. |
| Settings says "Only N of 15 app files are stored" | A file is missing on GitHub (usually `ops.js` or `ops-ui.js`). Upload it, wait, then Check for a new version. |
| No "Farm operations" card on Home | You are still on 1.1.0 or earlier. Update (section 5B). |
| Page is plain/unstyled or "could not start" | A file is missing or misnamed. File names are case-sensitive. |
| "This file could not be read as a photograph" | The picture may be HEIC (Chrome cannot open it) or over 40 MB. Set the camera to JPEG and take it again. |
| "Your photographs are too large for one backup file" | Too many photographs for one file (over about 230 MB). Remove photos you no longer need, then try again. |
| Cannot delete a farm, field or crop | Farm operations or crop records use it. Archive it instead, or delete those records first. |
| Backup cannot be opened | Check the password (capitals, spaces). If it keeps failing the file is damaged: copy it again from where you stored it. |
| GitHub shows 404 | Pages not enabled or not finished (Settings → Pages). Wait 3 minutes. |

## 11. For later phases

* New data type: add a store in a **new** migration function in `db.js` (never edit an old one), raise `SCHEMA_VERSION`, add the store to the lists in `backup.js` (`STORES`, and `RELATIONS` if it points at other records).
* New record kind in operations: add one entry to `ENT` in `ops.js`; the form, validation, history and backup checks follow from it.
* New screens: call `AMA.ui.addRoutes(...)` as `crops-ui.js` and `ops-ui.js` do, and add the file to `APP_SHELL` in `service-worker.js`.
* Raise the app version in `service-worker.js` (`VERSION`) and `db.js` (`AMA.APP_VERSION`) with every release.
* Phase 4 has not been started.

---

*AMA FarmTech Offline 1.2.0 · Ama Farms Ltd · Phase 3*
