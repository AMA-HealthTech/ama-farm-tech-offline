# AMA FarmTech Offline

**Ama Farms Ltd — offline farm records for Android.**
Phase 1: foundation and offline engine · Phase 2: crop production · Phase 3: farm operations and crop monitoring · Phase 3.1: simplified daily farm activities · Phase 3.2 (1.4.0): Dashboard V2 and navigation · **Version 1.5.0 — Phase 4: Inventory, Procurement and Expense Management**.

An installable web app (PWA) that keeps your farm records **and photographs on your phone**, works with **no internet** after the first load, and moves records between phones with **password-encrypted backup files**. No account, no subscription, no cloud database. GitHub Pages only hosts the app's files.

> **Never upload farm records, backup files (`.amabackup`) or photographs to GitHub.**
> The GitHub repository must contain only the app files listed below. Your records stay on your phone and in backup files you keep yourself (Google Drive, email to yourself, another phone).

---

## 1. What the app contains

Version 1.5.0 adds a **store room** (inventory), **suppliers and purchases** (procurement) and **expenses with payments**. It is an extension: the six-button bottom bar, the farm, crop, activity and photo records, and the backup format are the same as in 1.4.0. The first time 1.5.0 opens on a phone, the database adds 11 new empty stores. **No existing record is changed or moved** (section 11 lists how this was checked).

**Bottom bar: six buttons, always the same**

| Button | Opens |
|---|---|
| **Home** | The dashboard (section 2) |
| **My Farm** | Farms and fields |
| **Crops** | Crop catalogue, varieties, production cycles, planting, calendar |
| **Harvests** | *Not available yet* (a later phase). Shows expected harvest dates from your cycles, nothing else |
| **Finance** | **Live from 1.5.0:** expenses, payments and what you still owe (section 4.4). Income and net result are *not* shown |
| **Sales** | *Not available yet* (a later phase) |

**Menu button (top right of every screen) → More.** Twelve items, in this order. The three new ones are marked NEW.

| # | Item | What it does |
|---|---|---|
| 1 | **Tasks & Activities** | Today, Upcoming, Pending, Overdue, add, complete, repeat, history, activity lists. Shows a red **overdue** count. |
| 2 | **Records & History** | Search and filter every record, and "Browse by type" shortcuts. |
| 3 | **Inventory Management** NEW | Stock on hand, batches, receive, issue, adjust, transfer, movement history, alerts, storage places, reports (section 4.1). |
| 4 | **Procurement** NEW | Quick purchases, purchase orders, receiving goods (also partly), purchase history (section 4.2). |
| 5 | **Suppliers** NEW | Supplier details, their orders and what you owe them (section 4.2). |
| 6 | **Backup & Restore** | Encrypted backup file, preview, merge or replace, backup history and status. |
| 7 | **Settings** | Defaults, check for a new version, install help, erase all data. |
| 8 | **Storage Management** | Phone storage used and left, whether Chrome protects it, what is stored, safe-keeping advice. |
| 9 | **Archived Records** | Archived fields, crops, varieties, records and finished production cycles. |
| 10 | **Activity Templates** | The activity list of each crop, your own activity types, how repeating works. |
| 11 | **Reports** | Farm activity and crop production summaries. Stock, purchase and expense reports are under Inventory Management → Reports and exports (section 4.5). |
| 12 | **About AMA FarmTech** | Version, what the app is, how your data is protected. |

The menu button turns into an **X** while More is open (tap it again, or **Close**, to go back where you were). A **red number** on the button is the count of overdue activities.

Not in the app (later phases): harvest records, sales and income, notifications and reminders, printing.

---

## 2. The Home dashboard

Home is a summary that **links** to everything. It never stores anything; every number is worked out from the records already on the phone, each time you open it. **Every section is a tap target.**

| # | Section | What it shows | Where it leads |
|---|---|---|---|
| A | **My Farm** | Farm name and location, number of farms and fields, total land. | My Farm |
| B | **Crops & production** | Active cycles, crops being cultivated, growth stage (only if you recorded one), planting and expected harvest dates, crop health follow-ups. | Crops / each cycle |
| C | **Tasks & activities** | Today · Upcoming · Pending · Overdue tiles, the next 4 activities, **+ Add activity**. | Tasks & Activities |
| D | **Financial overview** | **Expenses incurred, Paid, Still owed** for the period you choose (This week / month / quarter / year / All time). **No income and no profit figure is ever shown**, because sales are not recorded in the app yet. On a phone with no expense or purchase at all it says so and shows no figures. | Finance |
| E | **Inventory overview** NEW | Appears **after you add your first inventory item**. Four tiles: **Items · Low or out · Expiring soon · Expired**, then the three most urgent **red / amber alerts**. (The estimated stock value is on the Inventory screen.) | Inventory Management |
| F | **Harvest overview** | *Not available yet.* Lists the expected harvest dates you typed on your cycles, labelled as plans. | Harvests |
| G | **Sales overview** | *Not available yet.* No figure. | Sales |

The period choice on Home applies to the Financial overview card. The Finance screen and the Reports screens have their own period choice. Dates use the farm time zone (Africa/Kampala), weeks run Monday to Sunday.

**What each Phase 4 number means**

* **Expenses incurred** — the cost of goods *received* (a purchase order's expense counts from the day goods arrive, not from the day you ordered) plus any other expense you record, dated on the date the cost arose.
* **Paid** — the sum of payments **dated in the period**, whatever expense they belong to.
* **Still owed** — what is unpaid *right now* across all expenses (it is not limited to the period, because a debt does not disappear at month end).
* **Estimated stock value** — what the usable stock cost you (weighted average cost or the cost of each batch). It is an estimate at cost. It is not cash, not income and not a sale price. **Expired stock is shown separately and is not counted in usable stock.**
* Stock you **issue** (use) is shown as "stock used" on its own. It is **never added to expenses**, because it was already counted as an expense when you bought it.

---

## 3. Architecture

```
 Phone (Chrome)
 ┌────────────────────────────────────────────────────────────────────────────────────┐
 │ index.html ─ loads ─► db.js ► crops.js ► ops.js ► inventory.js ► procurement.js    │
 │                       ► backup.js ► app.js ► crops-ui.js ► ops-ui.js ► daily-ui.js │
 │                       ► dashboard-ui.js ► inventory-ui.js ► procurement-ui.js      │
 │                                                                                    │
 │ db.js            validation, exact unit maths, IndexedDB, transactions,            │
 │                  numbered migrations (v1 … v4 earlier, v5 = Phase 4)               │
 │ inventory.js     NEW  stock rules: items, batches, movements (ledger), alerts      │
 │ procurement.js   NEW  suppliers, orders, receiving, expenses, payments, finance    │
 │ inventory-ui.js, procurement-ui.js   NEW  every Phase 4 screen and form           │
 │ crops.js / ops.js / backup.js / app.js / dashboard-ui.js / ops-ui.js  extended     │
 │                                                                                    │
 │ IndexedDB   ◄── all records and photographs live here (on the phone)               │
 │ Cache       ◄── app files only (HTML, CSS, JS, icons)                              │
 │ service-worker.js  serves the app files from the cache (offline)                   │
 └────────────────────────────────────────────────────────────────────────────────────┘
        ▲ app files only (one-way, when online)
 GitHub Pages  (public, static hosting — never receives records or photos)
```

**How Phase 4 was added without disturbing Phases 1–3.2**

* **An extension, not a rebuild.** Four new files (`inventory.js`, `procurement.js`, `inventory-ui.js`, `procurement-ui.js`) and edits to ten existing ones. The plan I gave you before building said "two files"; I split the rules from the screens in each module, which gave four. No libraries, no CDN, no web fonts, no outside connections.
* **Additive database change.** Version 4 → 5 adds 11 new stores (33 in all). The upgrade only *creates* stores; it never reads, rewrites or deletes a Phase 1–3 record. If a phone opens an older app version later, it refuses safely with "created by a newer version" rather than damage data.
* **Backup format 2 unchanged.** The 11 new stores are *optional* parts of the same format. A 1.4.0 backup restores into 1.5.0, and 1.5.0 restores a 1.4.0-style backup without touching newer records (section 10).
* **Phase 3 records stay separate.** A Phase 3 fertiliser, protection, activity or irrigation record is never changed by stock. You may *link* a stock issue to one of them, but only when you press **Issue stock** yourself (section 4.1).
* **Records never pass through the service worker.** It caches only the app's own 21 files.

### Files (21 app files; Settings shows "All 21 app files are stored")

```
ama-farmtech-offline/
├── index.html              page shell, header menu button, bottom bar (6 items), security policy
├── styles.css              forest-green mobile design
├── app.js                  shell, routing, Records, Backup, Settings, shared building blocks
├── db.js                   database, validation, units, migrations (v5)
├── crops.js                crop rules (Phase 2)
├── crops-ui.js             Crops screens (Phase 2)
├── ops.js                  operations and scheduled-activity rules and data
├── ops-ui.js               detailed farm records screens and forms
├── daily-ui.js             Tasks & Activities screens
├── dashboard-ui.js         Home dashboard, More menu and its screens
├── inventory.js            NEW  stock rules and ledger
├── inventory-ui.js         NEW  inventory screens
├── procurement.js          NEW  suppliers, orders, receiving, expenses, payments
├── procurement-ui.js       NEW  procurement, suppliers, expenses, finance, report screens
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

### Database (IndexedDB `ama-farmtech-offline`, version 5, 33 stores)

The 22 earlier stores (Phase 1: `farms`, `fields`, `settings`, `activities`, `backups`; Phase 2: `crops`, `varieties`, `cycles`, `batches`, `plantings`; Phase 3: `workers`, `activityTypes`, `operations`, `irrigations`, `inspections`, `fertilisers`, `protections`, `growth`, `stages`, `photos`; `tasks`; `activityLists`) are unchanged. **Phase 4 adds 11:** `invOptions` (your custom lists), `invLocations` (storage places), `invItems`, `invLots` (batches), `stockMoves` (the stock ledger), `suppliers`, `purchaseOrders`, `poItems` (order lines), `receipts` (goods received), `expenses`, `expensePayments`. Every record has a UUID `id`, `createdAt`, `updatedAt`. Every save, edit and delete runs in **one transaction** together with its activity-log entry.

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

## 4. Phase 4 — Inventory, Procurement and Expense Management (new in 1.5.0)

### 4.0 The idea in one picture

Buying something involves **four different events**. The app keeps them apart, because they happen on different days and for different reasons:

| Event | What it means | Where you see it |
|---|---|---|
| **1. Goods received** | The goods physically arrived. **Only this adds stock.** | Inventory (stock on hand), the order's *Goods received* tile |
| **2. Expense incurred** | The cost of what arrived. One expense per purchase, updated in place when more arrives. | Expenses, Finance |
| **3. Supplier balance (owed)** | Expense minus the payments made so far. | *Still owed* on the order, supplier and Finance |
| **4. Payment** | Money actually paid, with its own date, method, reference and person. Can be in parts. | The expense's payment list |

**A purchase order on its own changes nothing**: no stock, no expense. Stock appears only when you record **goods received**. The cost appears only for goods that were really received. Payments never change stock.

### 4.1 Inventory Management (More → Inventory Management)

**Items.** *Add inventory item*: name, **category** (15 ready-made: seeds and seedlings, fertilisers, organic manure and compost, insecticides, fungicides, herbicides, other crop protection, irrigation supplies, farm tools, equipment and machinery, fuel and lubricants, packaging, cleaning supplies, construction and maintenance materials, other farm supplies — or **add your own**), **unit** (kg, g, L, mL, bags, packets, bottles, pieces, metres, rolls, units — or your own), usual storage place, usual supplier, a **minimum stock level** for low-stock alerts, and **how cost is tracked** (see Valuation below). An item that has no stock history can be deleted; once it has any movement it can only be **archived** (hidden but kept).

**Storage places and lists.** *Storage places and lists* lets you add places (store room, shed, cold room …) and your own categories, units, expense categories and departments. Custom list entries can be hidden but not deleted, so old records always still make sense.

**Stock moves, and every one is recorded.** Each change in quantity is a **movement** with a date, a reason and who did it. Movements are never edited or deleted. A mistake is corrected by another movement.

| Action | Use it for | Needs |
|---|---|---|
| **Receive stock** | Goods that arrived with no purchase order (a gift, a transfer in from another farm) | item, quantity, cost, optional batch and expiry, place |
| **Opening stock** | Stock you already had when you started: fill in *Quantity on hand*, cost, date counted, batch, expiry and place on the **Add inventory item** form | the same details |
| **Issue stock** | Using stock: spraying, planting, repairs … | item, quantity, date, what it was used for (farm, field, crop cycle, department) |
| **Adjust or write off stock** | A count that was wrong, **damaged**, **expired** or **lost** stock | a **reason** and a **person** (always) |
| **Move stock to another place** | Shed → store room | from, to, quantity |

**Over-issue is refused.** You cannot take out more than is usable. The message appears beside the quantity box and nothing is saved.

**Batches and expiry (first-expiring-first-out).** Stock is kept in batches (a batch or lot number, expiry date and cost). Issuing takes from the batch that **expires first**; you can choose a batch yourself (*Take from*). **Expired stock is never offered as usable.** It is shown separately in red, and a crop protection product that has expired says plainly: *Do not use. Dispose of it safely and record it as Expired.* Damaged and expired stock you record is removed from the usable quantity.

**Alerts.** **Red (critical):** out of stock, or any expired stock. **Amber (warning):** at or below your minimum level, or stock that expires within **30 days**. They show on Home, on the Inventory screen and under *Low stock and alerts*.

**Valuation.** Choose per item: **Average cost** (the weighted average of what you paid, updated each time you receive stock) or **Batch cost** (each batch keeps its own cost and is issued at that cost). The stock value shown is an **estimate at cost**. It is never income.

**Link to Phase 3 records.** When you issue stock you can link the issue to a **fertiliser record, crop protection record, farm activity or irrigation record**, and to a farm, field and crop cycle. Opening one of those records shows *Stock used for this record*. **This only happens when you press Issue stock yourself.** The app **never** takes stock out for an old or new Phase 3 record automatically, and if you try to issue stock again for a record that already has a stock issue, it stops you unless you tick that you really mean it.

**History.** *Stock movement history* is a searchable list (item, type, dates). The **Check my stock records** button re-adds all movements and compares them to the quantities shown; **Repair figures from the movements** fixes the saved totals if they ever differ (movements are the truth).

### 4.2 Suppliers and Procurement

**Suppliers (More → Suppliers).** Add, edit and **archive** (never delete, so history stays) suppliers with contact details. A supplier's page shows their orders and **what you still owe them**.

**Two ways to record a purchase**

* **Record purchase** (quick, for everyday buying at a shop): supplier (optional), the items, quantity and price, date, and what was **paid now**. One save records the order, the goods received, the stock, the expense **and** the payment together.
* **New purchase order** (when you order and wait for delivery): choose the supplier, add the items, quantities and prices (with an optional discount per line). Save as **Draft**, send for **Pending approval**, mark **Approved**, then **Ordered**. A purchase order may be **Cancelled** (and a cancelled one can go back to Draft). **Partially received** and **Received** are set automatically when goods are received; you cannot type them.

**Receiving goods (open the order → Receive goods).** For each line enter the **quantity received now**, price, optional batch, expiry and storage place. You can receive **in parts** (a partial delivery) and come back later; the order shows *Partially received* until everything has arrived. **You cannot receive more than was ordered.** Each delivery is saved as one receipt: its stock, the order's status and the expense update **together or not at all**. **Fill in everything still to come** fills every line with what has not arrived yet (useful for the last delivery).

**Reverse this delivery.** A receipt entered by mistake can be reversed. The stock it added is removed and the expense is reduced. The reversal needs a **reason and a person**. It is **refused**, with a clear message, if some of that stock has already been issued or moved (record the difference as a stock adjustment instead) or if payments are recorded against the purchase (remove or reduce the payment first; a payment entered by mistake can be removed from the expense's payment list).

**The order page shows five separate tiles**: Ordered · Goods received · Expense recorded · Paid · Still owed. They are never mixed up.

**Procurement history** can be filtered by supplier, item, dates, status, farm and payment status.

### 4.3 Expenses and payments (Finance → Expenses)

**Quick expense** (for fuel, labour, a repair): amount, category (15 ready-made: seeds, fertilisers, crop protection, labour, land preparation, irrigation, fuel, transport, equipment, repairs, packaging, utilities, rent and land-related costs, administration, other — or your own), date, supplier (optional) and what was **paid now**. Three taps and a number is enough.

**What does this cost belong to?** Choose *Whole farm*, *Department*, *Field*, *Crop cycle* or *General administration* (or leave it unallocated). The Finance screen then breaks costs down by category, farm, crop cycle, department and supplier.

**Paid · Partly paid · Unpaid.** An expense has an **incurred date** (when the cost arose) and **separate payment records** (each with a payment date, method — cash, mobile money, bank transfer, cheque, other — reference and who paid). So you can buy on Monday and pay in two parts later. **Pay the full balance** fills in what is left. **You cannot pay more than is owed**: the message appears beside the amount.

**One expense per purchase, never duplicated.** An expense created from a purchase order is linked to it permanently (the database itself refuses a second one). Editing an order or receiving more goods **updates that same expense in place**; it never creates another. You cannot delete such an expense by itself; you correct it through the order.

### 4.4 Finance (bottom bar → Finance)

The Finance screen shows, for the period you choose: **Expenses incurred**, **Payments made**, **Still owed to suppliers**, and the breakdowns above. **Income is shown as "not available"** and **no net result or profit is calculated**, because sales are not recorded in the app yet. When sales exist in a later phase, the result will be called *net operating result* (recorded income minus recorded expenses). **Stock used** (what you issued to crops) is shown on its own line for information and is **never added to expenses** (it was counted when you bought it).

### 4.5 Reports and exports (Inventory Management → Reports and exports)

On-screen summaries for a period you choose (This week … All time, or your own dates), each with **Save as CSV** (a spreadsheet file saved in Downloads that Excel, Google Sheets and phone spreadsheet apps open): **Current inventory · Stock movements · Procurement history · Expense list · Expenses by category / farm / crop cycle · Supplier purchases · Low stock · Expiring stock**. The Reports screen in the menu points here. **Printing and PDF are not available yet.** A CSV opened in a spreadsheet is a copy: change it and the app does not know.

### 4.6 Safety rules built into the app

| Rule | What it means for you |
|---|---|
| **Saved together or not at all** | A delivery, its stock, its expense and its payment are one transaction. If anything fails, **nothing** is saved and you see a message. No half-done purchase can exist. |
| **Pressing twice is safe** | Every save carries a one-time key. A double tap, or sending the same save again, returns the first result and **processes nothing a second time**. (Tested by double-tapping and repeating.) |
| **No negative stock** | Over-issue, over-adjust and over-transfer are refused. |
| **Expired and damaged excluded** | Expired stock is not usable, not offered for issue, and not counted in usable quantity. |
| **Every adjustment has a reason** | Write-offs, reversals and voids need a reason and a person. |
| **Who, when, what** | Purchases, receipts, movements and payments store a timestamp, a reference (order, batch, receipt) and the person responsible. |
| **Nothing silently deleted** | Items, suppliers and lists are archived/hidden. A production cycle that has expenses, purchases or stock issued against it cannot be deleted (archive it instead). |

### 4.7 Example: buying fertiliser (try it)

1. More → **Suppliers** → **Add supplier**: *Arua Agro Supplies*.
2. More → **Inventory Management** → **Add inventory item**: *NPK 17-17-17*, category Fertilisers, unit *bags*, minimum stock 2.
3. More → **Procurement** → **New purchase order**: supplier *Arua Agro Supplies*, item *NPK 17-17-17*, quantity 10, price 185,000 (UGX). Save it. **Stock is still 0 and no expense exists.**
4. Open the order → set **Approved**, then **Ordered**.
5. When 6 bags arrive: **Receive goods**, quantity 6, expiry date, place *Store room*, **Save**. Stock = 6, the order says *Partially received*, **Expense recorded** = 6 × 185,000, **Still owed** = the same.
6. **Record payment**: 500,000, mobile money, a reference. *Paid* 500,000, *Still owed* 610,000.
7. When the last 4 arrive: **Receive goods** again. Stock = 10, status *Received*, and the **same** expense grows to 1,850,000 (check **Expenses**: still one line).
8. **Issue stock**: 2 bags, link to a **fertiliser record**. Stock = 8. Open the fertiliser record to see *Stock used for this record*.

---
## 5. Phase 2 — the Crops module (unchanged)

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

## 6. Phase 3 — Detailed farm records (still there)

Open it from **More → Records & History → Browse by type**, or from a **cycle page**. Four tabs: **Overview · Activities · History · Setup** (the *Activities* tab opens the Tasks & Activities screen of section 7). Here you record **work that was done** with every detail, and monitoring:

* **Activities (work done)**: 21 standard types plus your own; date, times, person, labour hours, materials, cost, area, notes, photographs.
* **Irrigation** records of watering that actually happened (last date and average gap; the app never makes a watering schedule).
* **Crop inspections** (condition, severity, what you saw, follow-up). The app does not diagnose; High or Critical severity and due follow-ups show as health alerts.
* **Fertiliser records** and the **crop protection register**: product, amounts, and the pre-harvest interval **you type from the label**; the earliest harvest date is a simple sum shown in a separate "CALCULATED BY THE APP" box. The app never supplies rates or intervals.
* **Growth observations** with stages that you define per crop, **photographs**, **workers** and your own activity types.

The scheduled "tasks" of Phase 3 are now your **activities** (section 7, **More → Tasks & Activities**). Deleting or archiving a production cycle keeps its history: scheduled activities, activity records, irrigation, inspection, fertiliser and protection records stay and are shown as no longer linked to a cycle.

---

## 7. Phase 3.1 — Tasks & Activities (the simple everyday screen)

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

## 8. Updating your phone to version 1.5.0

Your farms, fields, crops, cycles, activities, photographs and backups are **not touched**. The new version adds 11 empty stores to the database the first time it opens. **Before you start, make a backup** (menu button → **Backup & Restore** → Create encrypted backup) and check the file is in Downloads. Keep that backup outside the phone too: it is your way back if anything goes wrong.

### A. Put the new files on GitHub (from your phone)

1. Download `ama-farmtech-offline.zip` from this chat. In **Files → Downloads**, tap it → **Extract**.
2. In Chrome open **your repository on GitHub** (`AMA-HealthTech/ama-farm-tech-offline`, or whatever yours is called). If a menu is missing, use Chrome's ⋮ → **Desktop site**.
3. Tap **Add file → Upload files**.

**If your phone is on version 1.4.0** (Settings shows v1.4.0), choose these **14 files** from the extracted folder (plus `README.md` if you want the new guide):

| New (add) | Replaced (same name, uploading replaces the old one) |
|---|---|
| `inventory.js` | `app.js` |
| `inventory-ui.js` | `backup.js` |
| `procurement.js` | `crops.js` |
| `procurement-ui.js` | `dashboard-ui.js` |
| | `db.js` |
| | `index.html` |
| | `ops-ui.js` |
| | `ops.js` |
| | `service-worker.js` |
| | `styles.css` |

**Do not touch** `crops-ui.js`, `daily-ui.js`, `manifest.webmanifest` or the `icons` folder: they did not change.

**If you are not sure which version you have, or you are on something older than 1.4.0:** upload **all 18 files** that sit at the top level of the extracted folder (everything except the `icons` folder): `index.html styles.css app.js db.js crops.js crops-ui.js ops.js ops-ui.js daily-ui.js dashboard-ui.js inventory.js inventory-ui.js procurement.js procurement-ui.js backup.js manifest.webmanifest service-worker.js README.md`. Files that did not change are simply replaced by identical copies, so this is always safe.

4. Wait until all files show as uploaded, then tap **Commit changes**.
5. Wait 1–3 minutes. In the repository tap **Actions** and wait for the latest "pages build and deployment" to show a green tick.
6. Check the top level of the repository now lists these 21 app files (counting the 4 in `icons/`) plus README: `app.js backup.js crops-ui.js crops.js daily-ui.js dashboard-ui.js db.js icons/ index.html inventory-ui.js inventory.js manifest.webmanifest ops-ui.js ops.js procurement-ui.js procurement.js README.md service-worker.js styles.css`.

> **Never upload a `.amabackup` file, photos or exported records (CSV files) to this repository.** Upload only the app files above.

### B. Update the installed app on your phone

1. Open the installed app **with internet on**.
2. Menu button (top right) → **Settings** → **Check for a new version**.
3. A banner says **"A new version is ready"**. Tap **Update now**. The app reloads.
4. Open menu → **About AMA FarmTech**: it should say **v1.5.0**. The More menu now has **twelve items**, including **Inventory Management, Procurement and Suppliers**. Your farms, fields, crops, cycles and earlier records should look exactly as before.
5. Open menu → **Settings**. Wait until it says **"All 21 app files are stored on this phone"**.
6. If the banner does not appear: swipe the app away in recent apps, open it again with internet, wait 10 seconds and repeat step 2. If it still does not, check that all files were uploaded (step A6).

The app never changes its files while you are typing: it only switches when you tap **Update now**.

---

## 9. First-time install (new phone, nothing installed yet)

Use **Chrome** and a free GitHub account.

1. Create a **public** repository named exactly `ama-farmtech-offline`. Leave "Add a README" unticked.
2. **Uploading an existing file** → choose these **18 files** from the extracted folder: `index.html`, `styles.css`, `app.js`, `db.js`, `crops.js`, `crops-ui.js`, `ops.js`, `ops-ui.js`, `daily-ui.js`, `dashboard-ui.js`, `inventory.js`, `inventory-ui.js`, `procurement.js`, `procurement-ui.js`, `backup.js`, `manifest.webmanifest`, `service-worker.js`, `README.md` → **Commit changes**.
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
6. Open it in Chrome, wait for it to load, open menu → **Settings** in the app: it should say **All 21 app files are stored on this phone**. Then Chrome's ⋮ → **Install app**.

---

## 10. Backups, restoring and moving to another phone

**Make a backup:** Menu button → **Backup & Restore** → Create encrypted backup. Choose a password (8+ characters; four easy words is strong), repeat it, tick the box, tap the button. Chrome saves `AMA-FarmTech-backup-YYYYMMDD-HHMM.amabackup` in **Downloads**. Check it is there, and copy it somewhere outside the phone. The backup holds everything: farms, fields, crops, cycles, activities, activity lists, detailed farm records, **all photographs**, the activity log **and, from 1.5.0, inventory items, batches, the stock movement ledger, suppliers, purchase orders, receipts, expenses and payments**.

> **The password cannot be recovered.** Lose it and nobody can open the backup.

**Photographs make backups bigger.** A photo is typically a few hundred KB after shrinking, so a few hundred photos can reach 100 MB or more. The app refuses to create a file over 250 MB and tells you.

### Restoring (Backup & Restore → Restore from backup)

Choose the file, enter the password, **Open backup**. Nothing is saved yet: you first see a **preview** that counts every kind of record (including stock, purchases, expenses and payments) and says how many are new, the same, or different from what is on the phone.

| Choice | What it does |
|---|---|
| **Merge** (the default) | Adds what is missing. **Deletes nothing.** If the same record exists in both and differs, the phone's copy is kept (you can choose to use the backup's copy instead; that first asks for a safety backup). |
| **Replace everything** | Makes the phone equal to the backup. The screen lists exactly **what will be deleted**. It stays disabled until you save a **safety backup of this phone** (Step 1) and type `REPLACE` (Step 2). The safety backup is a normal encrypted file you can restore later to undo the replacement. There is no way to skip the safety backup. |

**Older backups are safe.** A backup made by 1.4.0 or earlier does not contain stock, purchase or expense records. Restoring it by **Merge** keeps everything newer that is on the phone. If you choose **Replace** with such a backup, the screen says in red that it would **delete the N inventory, purchase and expense records** on the phone. Nothing is removed silently.

**Checks after a restore.** The app rejects a file that would leave a record pointing at something missing (a stock movement for an item that is not there, an expense for a missing crop cycle, a picture that is not a picture) and imports nothing. After a restore it re-adds the stock movements and checks that quantities, purchases, expenses and payments agree, and tells you ("Stock and purchase records checked") or fixes saved totals from the movements, which are the truth. If two phones both recorded the delivery of the *same* purchase order, a merge would give it two expenses, so the app **blocks that merge with a clear message** instead of double-counting.

**Moving to another phone:** install the app, copy the file over, restore it (a clean phone is the simple case: Merge restores everything).

---

## 11. Testing

### Run by me — automated, in headless Chrome on a Linux server

These ran against a local web server that behaves like GitHub Pages (app in a sub-folder, file caching, HTTPS with a test certificate for the app tests, plain HTTP for the update tests), in a phone-sized window (393 × 851, and 320, 360, 412 and landscape 740 × 360 for layout). Records were entered through the app's own screens and forms. **They did not run on a real phone, a real camera or real GitHub Pages.** All results below are for the final 1.5.0 files, in one run, one test file after another.

| What | Result |
|---|---|
| **Phase 1 re-run** (units, offline engine, farm/field forms, backup, migration chain, update flow, layouts, settings, 1,000-field scale) — 122 checks | Passed (122/122) |
| **Phase 2 re-run** (crops, varieties, cycles, statistics, allocation, close/reopen and offline, backup/restore, upgrade from the genuine v1.0.0, layout, shrinking a field) — 137 checks | Passed (137/137) |
| **Phase 3 re-run** (detailed records, figures against independently known data, filters and search, encrypted backup and restore incl. hostile and damaged files, upgrade from the genuine v1.1.0, layout) — 211 checks | Passed (211/211) |
| **Phase 3.1 re-run** (Tasks & Activities, repeats, overdue, history; the real update from the genuine v1.2.0 with data) — 122 checks | Passed (122/122) |
| **Version 1.4.0 navigation and Home** (six-button bar, More menu now with twelve items, Home figures against independent numbers, overdue badge, plug-in point for future modules, Reports, About, offline) — 52 checks | Passed (52/52) |
| **Genuine v1.3.0 → v1.4.0 update test**, kept as history and run against the real v1.4.0 files — 30 checks | Passed (30/30) |
| **NEW — Phase 4 rules** (`inventory.js` and `procurement.js` driven directly): stock ledger and balances, FEFO issue, expired and damaged stock excluded, over-issue refused, every adjustment needs a reason, **duplicate purchase processing (same request twice)**, **partial deliveries**, over-receipt refused, one expense per order across edits and deliveries, payments and over-payment, reversing a delivery, **failed transactions leave nothing behind**, valuation (average and batch), alerts, finance figures, audit and repair, cycle protection — 52 checks | Passed (52/52) |
| **NEW — Phase 4 screens** (a person's taps on a 393 px phone): More menu (12 items), six-button bar unchanged, suppliers and items, quick expense (also at 320 px), payments, quick purchase and **double-tap**, a purchase order with **two partial deliveries giving one expense**, over-receipt, reversing a delivery, issue, **over-issue message**, **expired stock**, alert colours, adjustments with a reason, transfer, the Phase 3 link and the repeat-issue block, search and filters, Finance figures against the stored records, Home cards, Reports and **CSV downloads**, audit, cycle protection, Phase 1–3 records unchanged, no JavaScript error, no outside web request — 40 checks | Passed (40/40) |
| **NEW — Phase 4 real update, offline** (the genuine v1.4.0 release with real data and 7 photographs → upload only the changed and new files → keeps running until "Update now" → database 4 → 5 adds 11 stores → every Phase 1–3 record and photograph identical → Phase 4 usable, close and reopen → backups → **server stopped**: every new screen, a quick expense, a stock issue, a purchase and a backup all work → a later 1.5.0 → 1.5.1 update keeps everything) — 24 checks | Passed (24/24) |
| **NEW — Phase 4 backup and restore**: round trip; merge; **a 1.4.0-style backup restored onto a phone that has newer Phase 4 records keeps them**; Replace needs the safety backup (no way to skip it) and `REPLACE`, and the safety file holds every Phase 4 record; undo from the safety backup; tampering and wrong password; a purchase with two expenses blocks the restore; damaged stock figures repaired after restore; a photograph or record with no owner refused; repeating a restore changes nothing — 21 checks | Passed (21/21) |
| **NEW — receipt photograph on an expense** (add, backup read by independent code, restore into a clean phone, deleted with its expense) — 6 checks | Passed (6/6) |
| **NEW — screen sweep**: all 38 screens of the new version, at 393 px and 320 px: they open, nothing runs off the side, no JavaScript error (76 screen views; a keyword check flagged "Something you bought" on the quick purchase page, which is only the page's own subtitle) | No errors |

Total: **817 automated checks passed** and none failed in the final run: 674 earlier checks (644 re-run on the 1.5.0 files, plus the 30-check v1.3.0 → v1.4.0 history test run against the real v1.4.0 files) and 143 new Phase 4 checks, plus the 76-view screen sweep.

**What changed in old tests, and what did not.** Old tests that hard-coded "version 1.4.0", "database 4", "22 stores", "17 files", "nine menu items", or that expected an empty Finance card, were updated to the 1.5.0 facts. Their checks were kept; none was removed or loosened. The nine old More items still open and highlight as before.

**Problems found and fixed while testing Phase 4**

* Error messages from the stock and payment rules did not appear beside the right box on the form (only as a pop-up). Now "not enough stock" shows beside the quantity and "more than is owed" beside the amount.
* A large Home number ("200,000") wrapped onto two lines. Large amounts now shorten (1.59M).
* A brand-new phone showed a row of "0 / 0 / 0" in the Financial overview. It now says nothing has been recorded until the first expense or purchase.
* The restore screen still allowed ticking "Continue without a safety backup". Removed: a safety backup is always required before Replace.
* Smaller: wrong icon name on one button, and some legacy tests that expected the 1.4.0 screens.

### Still needs your phone (not tested by me)
1. **Updating your real, installed app** through GitHub (section 8), including the "A new version is ready" banner and the 12-item More menu appearing.
2. **How the new screens feel under your thumb**: the purchase and expense forms, the quantity boxes, the red/amber alerts in sunlight, long lists with real data.
3. **Real photographs** of receipts: the Android camera and gallery.
4. **Real Airplane mode**, closing and reopening the app, and a real **CSV file opened in your spreadsheet app**.
5. **Large data**: a year of purchases and stock movements, many photographs, a 100–250 MB backup on a phone with limited memory.
6. **Moving a backup between two real phones.**
7. Real GitHub Pages timing and caching on your account.

### Your phone checklist
- [ ] Made a backup before updating; the file is in Downloads and copied off the phone.
- [ ] Uploaded the 14 files (section 8A) and the GitHub Actions run has a green tick.
- [ ] Opened the app with internet, **Settings → Check for a new version → Update now**.
- [ ] About says **v1.5.0**; Settings says "All 21 app files are stored on this phone".
- [ ] The More menu has 12 items; the six bottom buttons are unchanged.
- [ ] All your farms, fields, crops, cycles, activities and photographs are still there.
- [ ] Try section 4.7: add a supplier, an item, an order, receive part of it, record a payment, receive the rest. Stock, expense and *Still owed* each change when and only when they should, and **Expenses shows one line** for the order.
- [ ] Issue stock and see the *Stock used* line on a fertiliser record.
- [ ] Enter an item with an expiry date in the past: it is red and cannot be issued.
- [ ] **Reports and exports → Save as CSV** puts a file in Downloads and opens in a spreadsheet.
- [ ] Airplane mode on; closed the app completely; reopened: everything is there and you can record an expense and issue stock.
- [ ] Airplane mode off; made a backup; checked the file.

---

## 12. Known limitations

**Phase 4 (stock, purchases, expenses)**

* **Payments only after the first delivery.** On a purchase order, a payment can be recorded once goods have been received (so a payment always has an expense to belong to). **A deposit paid before delivery cannot be recorded yet.** Record it as a payment when the first goods arrive.
* **No extra charges on orders.** Delivery or handling charges are not a separate line on a purchase order. Add them as a separate expense (category Transport), or include them in the item price.
* **Order lines must be existing inventory items.** Add the item first (it takes a few seconds), then order it.
* **The expiry warning is fixed at 30 days.** Minimum stock levels are per item.
* **Custom lists can be hidden, not deleted** (so old records still make sense).
* **A production cycle that has expenses, purchases or stock issued against it cannot be deleted.** Archive it instead.
* **Merging two phones that both received the same purchase order is blocked** with a clear message (it would double-count the expense). Restore into one phone, or use Replace.
* **Adjust-in without a storage place creates an unplaced batch.** Move it to a place afterwards.
* **The Home Inventory card appears only after the first item exists.** The Financial overview card on a brand-new phone shows no figures until something is recorded.
* **Stock is never taken from or added to Phase 3 records automatically**, by design. Stock issue links are made only when you press Issue stock. Costs typed on Phase 3 records (seed cost, activity cost) are not added to expenses.
* **Reports are on-screen summaries plus CSV files.** No printing or PDF. CSV files are copies.
* **No income, no profit.** Sales, harvest quantities and income are not part of the app yet. Finance shows costs, payments and what you owe only. Stock value is an estimate at cost.
* **Receipts, delivery notes and invoices are references only.** You type the invoice or delivery reference; photographs of paperwork are not attached to purchases yet.
* **One currency per phone** (set in Settings, default UGX). Amounts are not converted.

**Earlier phases (still true)**

* **Chrome can delete the data.** Clearing Chrome's site data, uninstalling Chrome, resetting or losing the phone deletes the records and photos. Only backups kept outside the phone protect you.
* **Records and photographs on the phone are not encrypted by the app.** Only backup files are. Use a screen lock.
* **Lost backup password = lost backup.** There is no reset.
* **No notifications, no reminders.** Overdue activities, low stock and expiring stock show only inside the app when you open it. The app does not tell you when to water, spray or fertilise, and the activity lists are suggestions, not a farming schedule.
* **Missed repeats are skipped, not recorded.** Stopping a repeating activity cancels all its future dates; only the most recent completion can be undone.
* **Starter activity lists are only for tomato, cabbage and maize** (and a short general list for every other crop).
* **Overdue and "today" use the farm time zone (Africa/Kampala).**
* **Backup size limit.** One backup file is at most 250 MB, because the phone encrypts the file in memory. It has not been tested on a real phone near that limit.
* **Photographs.** Maximum 8 per record, 40 MB per original picture, shrunk to 1280 px. Formats Chrome cannot decode (HEIC) are refused with a message.
* **No diagnosis, no recommendations.** Inspections, fertiliser and protection records hold only what you type; always follow the product label.
* **Chrome does not tell the app whether a download finished**, so "Last backup" means "a backup file was created". Check Downloads.
* **No live sync between phones.** Move records with backups.
* **Harvests and Sales are placeholders.** They show honest "not available yet" screens; the only harvest information is the *expected harvest dates* you type on a production cycle.
* **Farms cannot be archived.** Fields, crops, varieties, cycles, records, items and suppliers can be archived.
* **Saved schedule templates do not exist yet.**
* **Incognito tabs and very old browsers are not supported.**
* **A public repository** is required for free GitHub Pages. It contains only code.
* The first load needs internet. Updates need internet. Everything else does not.

## 13. Troubleshooting

| Problem | What to do |
|---|---|
| Update banner never appears | Close the app from recent apps, reopen with internet, wait 10 seconds, Settings → Check for a new version. Confirm all the files were committed (section 8A) and the Actions run has a green tick. |
| Settings says "Only N of 21 app files are stored" | A file is missing on GitHub (usually one of the four new files `inventory.js`, `inventory-ui.js`, `procurement.js`, `procurement-ui.js`). Upload it, wait, then Check for a new version. |
| More menu still has nine items | You are still on 1.4.0. Update (section 8B). |
| "Inventory could not be loaded" or a blank Procurement screen | A new file is missing or misnamed on GitHub (names are case-sensitive). Upload it, wait, tap **Reload**. Your records are safe. |
| "Not enough stock" when issuing | Only usable (not expired) stock can be issued. Open the item to see batches and expiry dates. Count the shelf, and record the difference as an **adjustment** with a reason if the app is wrong. |
| "You cannot receive more than was ordered" | The order says how much is still to come. Edit the order if the supplier really sent more, then receive. |
| Cannot reverse a delivery | Some of its stock has been issued or moved, or payments exist. Follow the message: remove the payment, or record the difference as a stock adjustment. |
| "This expense belongs to a purchase order" | Purchase expenses follow what was received. Change the order or reverse the delivery instead. |
| The same purchase appears twice | It should not: every save has a one-time key and one order has one expense. If you see it, tell me what you pressed and send the backup file so I can check. |
| Stock figures look wrong | Inventory Management → **Check my stock records**. If it reports a difference, **Repair figures from the movements**. |
| Where did Tasks, Records, Backup and Settings go? | Tap the **menu button at the top right**. They are items in the More menu. |
| "This file could not be read as a photograph" | The picture may be HEIC (Chrome cannot open it) or over 40 MB. Set the camera to JPEG and take it again. |
| Cannot delete a farm, field, crop or cycle | Records use it. Archive it instead, or delete those records first. |
| Backup cannot be opened | Check the password (capitals, spaces). If it keeps failing the file is damaged: copy it again from where you stored it. A message saying it was made by a newer version means this phone's app must be updated first. |
| GitHub shows 404 | Pages not enabled or not finished (Settings → Pages). Wait 3 minutes. |

## 14. For later phases

* New data type: add a store in a **new** migration function in `db.js` (never edit an old one), raise `SCHEMA_VERSION`, add the store to the lists in `backup.js` (`STORES`, and `RELATIONS` if it points at other records).
* **Stock and purchases:** all quantity changes go through the ledger in `inventory.js` (`core` functions); a delivery, its stock, its expense and its payment are saved in one transaction in `procurement.js`. Keep that rule: never change a quantity without a movement.
* New record kind in operations: add one entry to `ENT` in `ops.js`; the form, validation, history and backup checks follow from it.
* New screens: call `AMA.ui.addRoutes(...)` as the `*-ui.js` files do, and add the file to `APP_SHELL` in `service-worker.js`.
* Raise the app version in `service-worker.js` (`VERSION`) and `db.js` (`AMA.APP_VERSION`) with every release.
* **Harvests and Sales:** call `AMA.dashboard.registerModule('harvests' | 'sales', { homeCard(ctx), view(ctx), reportCard(ctx) })` once, after `dashboard-ui.js` has loaded, as `procurement-ui.js` does for `'finance'`. When sales exist, Finance can add the income and the *net operating result* (`financeFigures` already returns `income: { available: false }` and `net: null` for this).
* **Phase 4 is complete. Phase 5 has not been started.**

---

*AMA FarmTech Offline 1.5.0 · Ama Farms Ltd · Phase 4: Inventory, Procurement and Expense Management*
