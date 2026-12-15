/*!
 * AMA FarmTech Offline - inventory.js (Phase 4: inventory and stock)
 * Ama Farms Ltd
 *
 * The data side of the store room: items, storage locations, custom lists, batches (lots),
 * the stock movement ledger, issuing and receiving stock, stock value, alerts and a ledger check.
 * Purchase orders, suppliers, expenses and payments are in procurement.js, which uses the
 * "core" functions below so that a delivery, its stock and its expense are saved in ONE transaction.
 * No screens here (see inventory-ui.js). No network access. No external libraries.
 *
 * How stock is kept honest
 *  - Every change to a quantity is a movement record (opening, receive, issue, adjustment, damaged,
 *    expired, loss, transfer). A movement is never edited and never deleted; a mistake is corrected
 *    by another movement with a reason and a person.
 *  - The quantity of each batch (lot), the quantity and value of each item are saved in the SAME
 *    transaction as the movement, and audit() can recompute them from the movements at any time.
 *  - Stock can never go below zero. Expired stock is never offered as available.
 *  - Costing: "average" items use a weighted average cost (value / quantity on hand, updated when
 *    stock is received); "batch" items keep the cost of each batch and issue at that batch's cost.
 *    Estimated stock value is an estimate of what is in the store at cost. It is not cash or income.
 *
 * Exposed as AMA.inventory. Loads after ops.js and before backup.js.
 */
(function (global) {
  'use strict';

  const AMA = global.AMA;
  const db = AMA.db;
  const U = AMA.util;
  const V = AMA.validate;
  const C = AMA.crops;
  const r = db.r;
  const withTx = db.withTx;
  const STORE = db.STORE;
  const AppError = AMA.AppError;
  const ValidationError = AMA.ValidationError;
  const cleanText = V.cleanText;
  const checkLen = V.checkLen;
  const isDate = C.H.isDate;
  const addDays = C.H.addDays;
  const todayYmd = C.H.todayYmd;

  /* ------------------------------------------------------------------ */
  /* Option lists                                                        */
  /* ------------------------------------------------------------------ */

  const CATEGORIES = [
    ['seeds', 'Seeds and seedlings'], ['fertilisers', 'Fertilisers'], ['manure', 'Organic manure and compost'],
    ['insecticides', 'Insecticides'], ['fungicides', 'Fungicides'], ['herbicides', 'Herbicides'], ['other_protection', 'Other crop protection'],
    ['irrigation', 'Irrigation supplies'], ['tools', 'Farm tools'], ['equipment', 'Equipment and machinery'], ['fuel', 'Fuel and lubricants'],
    ['packaging', 'Packaging'], ['cleaning', 'Cleaning supplies'], ['construction', 'Construction and maintenance materials'], ['other', 'Other farm supplies'],
  ];
  /** Crop protection products: an expired one is never treated as stock you can use. */
  const PROTECTION_CATEGORIES = ['insecticides', 'fungicides', 'herbicides', 'other_protection'];
  const UNITS = ['kg', 'g', 'L', 'mL', 'bags', 'packets', 'bottles', 'pieces', 'metres', 'rolls', 'units'];
  const EXPENSE_CATEGORIES = [
    ['seeds', 'Seeds and seedlings'], ['fertilisers', 'Fertilisers'], ['crop_protection', 'Crop protection products'], ['labour', 'Labour'],
    ['land_prep', 'Land preparation'], ['irrigation', 'Irrigation'], ['fuel', 'Fuel'], ['transport', 'Transport'], ['equipment', 'Equipment and machinery'],
    ['repairs', 'Repairs and maintenance'], ['packaging', 'Packaging'], ['utilities', 'Utilities'], ['rent', 'Rent and land-related costs'],
    ['admin', 'Administration'], ['other', 'Other'],
  ];
  /** Which expense category a purchased item belongs to when a purchase order creates its expense. */
  const CATEGORY_TO_EXPENSE = {
    seeds: 'seeds', fertilisers: 'fertilisers', manure: 'fertilisers', insecticides: 'crop_protection', fungicides: 'crop_protection',
    herbicides: 'crop_protection', other_protection: 'crop_protection', irrigation: 'irrigation', tools: 'equipment', equipment: 'equipment',
    fuel: 'fuel', packaging: 'packaging', cleaning: 'other', construction: 'repairs', other: 'other',
  };
  const DEPARTMENTS = ['Crop production', 'Irrigation', 'Workshop and maintenance', 'Store and packing', 'Administration'];
  const OPTION_KINDS = ['invCategory', 'expCategory', 'unit', 'department'];
  const MOVE_TYPES = [
    ['opening', 'Opening stock'], ['receive', 'Received'], ['issue', 'Issued'], ['adjust_in', 'Adjustment (increase)'], ['adjust_out', 'Adjustment (decrease)'],
    ['damaged', 'Damaged'], ['expired', 'Expired'], ['loss', 'Loss'], ['transfer', 'Transfer'], ['receive_reversal', 'Delivery reversed'],
  ];
  /** Types that take stock away and need a reason and a person. */
  const WRITE_OFF_TYPES = ['adjust_out', 'damaged', 'expired', 'loss'];
  const LINK_TYPES = [['fertilisers', 'Fertiliser record'], ['protections', 'Crop protection record'], ['operations', 'Farm activity'], ['irrigations', 'Irrigation record']];
  const EXPIRY_WARN_DAYS = 30;
  const LOCATION_MAX = 60;

  const labelIn = (list, key) => {
    const hit = list.find((o) => o[0] === key);
    return hit ? hit[1] : '';
  };
  const moveLabel = (type) => labelIn(MOVE_TYPES, type) || type;

  /* ------------------------------------------------------------------ */
  /* Small helpers                                                       */
  /* ------------------------------------------------------------------ */

  const q3 = (x) => Math.round((x + Number.EPSILON) * 1000) / 1000;
  const m2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
  const m4 = (x) => Math.round((x + Number.EPSILON) * 10000) / 10000;
  const MAX_QTY = 1e9;
  const MAX_MONEY = 1e12;

  function fail(errors) {
    throw new ValidationError(errors);
  }

  /** What a person typed -> number, or null when empty, or NaN when it is not a number. Accepts 1,250.5 style groups. */
  function parseNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
    if (v == null) return null;
    let t = String(v).replace(/\s+/g, '');
    if (t === '') return null;
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
    if (t.charAt(0) === '.') t = '0' + t;
    if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
    return Number(t);
  }

  /** opts: label, required, min, max, dp (3 for quantities, 2 for money). */
  function readNum(errors, key, raw, opts) {
    const o = opts || {};
    const n = parseNum(raw);
    if (n === null) {
      if (o.required) errors[key] = 'Enter ' + (o.label || 'a number') + '.';
      return null;
    }
    if (Number.isNaN(n)) {
      errors[key] = (o.label ? o.label.charAt(0).toUpperCase() + o.label.slice(1) : 'This') + ' must be a number such as 25 or 2.5.';
      return null;
    }
    const min = o.min == null ? 0 : o.min;
    if (n < min || (o.positive && n <= 0)) {
      errors[key] = (o.label ? o.label.charAt(0).toUpperCase() + o.label.slice(1) : 'This') + (o.positive ? ' must be more than zero.' : ' cannot be less than ' + min + '.');
      return null;
    }
    const max = o.max == null ? MAX_QTY : o.max;
    if (n > max) {
      errors[key] = (o.label ? o.label.charAt(0).toUpperCase() + o.label.slice(1) : 'This') + ' is too large.';
      return null;
    }
    return (o.dp === 2 ? m2(n) : o.dp === 4 ? m4(n) : q3(n));
  }
  const readQty = (errors, key, raw, label, required) => readNum(errors, key, raw, { label, required, positive: true, dp: 3 });
  const readMoney = (errors, key, raw, label, required) => readNum(errors, key, raw, { label, required, max: MAX_MONEY, dp: 2 });

  function readText(errors, key, raw, max, label, required) {
    const s = cleanText(raw);
    if (required && !s) errors[key] = 'Enter ' + label + '.';
    else checkLen(errors, key, s, max, label.charAt(0).toUpperCase() + label.slice(1));
    return s;
  }

  function readDate(errors, key, raw, label, required) {
    const s = cleanText(raw);
    if (s === '') {
      if (required) errors[key] = 'Choose ' + label + '.';
      return '';
    }
    if (!isDate(s)) {
      errors[key] = 'Choose a valid ' + label + '.';
      return '';
    }
    return s;
  }

  function readId(errors, key, raw, label, required) {
    const s = cleanText(raw);
    if (s === '') {
      if (required) errors[key] = 'Choose ' + label + '.';
      return '';
    }
    if (!U.isUuid(s)) {
      errors[key] = 'Choose ' + label + ' from the list.';
      return '';
    }
    return s;
  }

  async function todayIn(s) {
    const tz = await r(s.settings.get('defaultTimezone'));
    return todayYmd(tz && tz.value);
  }

  /** An event (a movement, a delivery, a payment) cannot be dated in the future. One day of slack covers time zone differences. */
  function checkNotFuture(errors, key, ymd, today, label) {
    if (ymd && ymd > addDays(today, 1)) errors[key] = label + ' cannot be in the future.';
  }

  const stamp = (rec, ts) => Object.assign(rec, { updatedAt: ts });

  async function logActivity(s, type, entityType, entityId, summary, ts) {
    await r(s.activities.add(db.newActivity(type, entityType, entityId, summary, ts)));
  }

  /** The one-time key a form sends with a save. If the same key arrives again (double tap, repeated action) nothing is processed twice. */
  async function findByKey(store, key) {
    if (!key) return undefined;
    return r(store.index('submissionKey').get(key));
  }
  const cleanKey = (k) => (typeof k === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(k) ? k : '');

  /* ------------------------------------------------------------------ */
  /* Allocation: farm, field and crop cycle                              */
  /* ------------------------------------------------------------------ */

  const ALLOC_STORES = [STORE.FARMS, STORE.FIELDS, STORE.CYCLES];
  const LINK_STORES = { fertilisers: STORE.FERTILISERS, protections: STORE.PROTECTIONS, operations: STORE.OPERATIONS, irrigations: STORE.IRRIGATIONS };
  const LINK_RECORD_STORES = [STORE.FERTILISERS, STORE.PROTECTIONS, STORE.OPERATIONS, STORE.IRRIGATIONS];

  /**
   * Checks farmId / fieldId / cycleId (and a linked Phase 3 record) against the database and fills in what follows from them:
   * a cycle gives its farm, field and crop; a field gives its farm. Throws a ValidationError when they do not agree.
   * rec is changed in place. The transaction needs the farms, fields and cycles stores (and the Phase 3 store for a link).
   */
  async function resolveAllocation(s, rec) {
    rec.farmId = rec.farmId || '';
    rec.fieldId = rec.fieldId || '';
    rec.cycleId = rec.cycleId || '';
    rec.cropId = '';
    if (rec.linkType) {
      const store = LINK_STORES[rec.linkType];
      const src = store ? await r(s[store].get(rec.linkId)) : null;
      if (!src) fail({ linkId: 'The farm record you chose no longer exists.' });
      if (rec.farmId && rec.farmId !== src.farmId) fail({ linkId: 'That record belongs to a different farm.' });
      if (rec.cycleId && src.cycleId && rec.cycleId !== src.cycleId) fail({ linkId: 'That record belongs to a different crop cycle.' });
      rec.farmId = rec.farmId || src.farmId;
      rec.fieldId = rec.fieldId || src.fieldId || '';
      rec.cycleId = rec.cycleId || src.cycleId || '';
    }
    if (rec.cycleId) {
      const cycle = await r(s.cycles.get(rec.cycleId));
      if (!cycle) fail({ cycleId: 'This crop cycle no longer exists.' });
      if (rec.farmId && cycle.farmId !== rec.farmId) fail({ cycleId: 'This crop cycle belongs to a different farm.' });
      if (rec.fieldId && cycle.fieldId !== rec.fieldId) fail({ cycleId: 'This crop cycle is on a different field.' });
      rec.farmId = cycle.farmId;
      rec.fieldId = cycle.fieldId;
      rec.cropId = cycle.cropId;
    } else if (rec.fieldId) {
      const field = await r(s.fields.get(rec.fieldId));
      if (!field) fail({ fieldId: 'This field no longer exists.' });
      if (rec.farmId && field.farmId !== rec.farmId) fail({ fieldId: 'This field belongs to a different farm.' });
      rec.farmId = field.farmId;
    }
    if (rec.farmId && !(await r(s.farms.get(rec.farmId)))) fail({ farmId: 'This farm no longer exists.' });
  }

  /* ------------------------------------------------------------------ */
  /* Custom lists (categories, units, departments) and locations         */
  /* ------------------------------------------------------------------ */

  const nameKey = (n) => cleanText(n).toLowerCase().replace(/\s+/g, ' ');

  /** Adds a custom category, unit or department. Returns the existing one if the name is already there (so repeating it is harmless). */
  async function addOption(kind, name, extra) {
    if (OPTION_KINDS.indexOf(kind) === -1) throw new AppError('invalid', 'Unknown list.');
    const errors = {};
    const nm = readText(errors, 'name', name, 60, 'the name', true);
    if (Object.keys(errors).length) fail(errors);
    const builtin = kind === 'invCategory' ? CATEGORIES : kind === 'expCategory' ? EXPENSE_CATEGORIES : kind === 'unit' ? UNITS.map((x) => [x, x]) : DEPARTMENTS.map((x) => [x, x]);
    const key = nameKey(nm);
    return withTx([STORE.INV_OPTIONS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      if (builtin.some((b) => nameKey(b[1]) === key || nameKey(b[0]) === key)) {
        if (kind === 'unit' || kind === 'department') return { option: null, builtin: true };
        fail({ name: 'That name is already in the list.' });
      }
      const hit = await r(s.invOptions.index('kind_nameLower').get([kind, key]));
      if (hit) {
        if (hit.archivedAt) {
          hit.archivedAt = '';
          stamp(hit, U.now());
          await r(s.invOptions.put(hit));
        }
        return { option: hit, existing: true };
      }
      const ts = U.now();
      const rec = {
        id: U.uuid(), kind, name: nm, nameLower: key, protection: kind === 'invCategory' && !!(extra && extra.protection), archivedAt: '', createdAt: ts, updatedAt: ts,
      };
      await r(s.invOptions.add(rec));
      await logActivity(s, 'inventory_option.create', 'inventory_option', rec.id, 'List entry added: ' + nm, ts);
      await db.touchChange(s.settings, ts);
      return { option: rec, existing: false };
    });
  }

  async function setOptionArchived(id, archived) {
    return withTx([STORE.INV_OPTIONS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const rec = await r(s.invOptions.get(id));
      if (!rec) throw new AppError('notfound', 'This list entry no longer exists.');
      const ts = U.now();
      rec.archivedAt = archived ? ts : '';
      stamp(rec, ts);
      await r(s.invOptions.put(rec));
      await logActivity(s, 'inventory_option.update', 'inventory_option', id, (archived ? 'List entry hidden: ' : 'List entry restored: ') + rec.name, ts);
      await db.touchChange(s.settings, ts);
      return rec;
    });
  }

  function validateLocation(input) {
    const errors = {};
    const v = {
      name: readText(errors, 'name', input.name, LOCATION_MAX, 'the location name', true),
      notes: readText(errors, 'notes', input.notes, 500, 'notes'),
    };
    return { ok: !Object.keys(errors).length, errors, value: v };
  }

  async function saveLocation(id, input) {
    const v = validateLocation(input || {});
    if (!v.ok) fail(v.errors);
    return withTx([STORE.INV_LOCATIONS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const key = nameKey(v.value.name);
      const clash = await r(s.invLocations.index('nameLower').get(key));
      if (clash && clash.id !== id) fail({ name: 'You already have a location with this name.' });
      const ts = U.now();
      let rec;
      if (id) {
        rec = await r(s.invLocations.get(id));
        if (!rec) throw new AppError('notfound', 'This location no longer exists.');
        Object.assign(rec, v.value, { nameLower: key });
        stamp(rec, ts);
        await r(s.invLocations.put(rec));
        await logActivity(s, 'storage_location.update', 'storage_location', id, 'Storage location updated: ' + rec.name, ts);
      } else {
        rec = Object.assign({ id: U.uuid() }, v.value, { nameLower: key, archivedAt: '', createdAt: ts, updatedAt: ts });
        await r(s.invLocations.add(rec));
        await logActivity(s, 'storage_location.create', 'storage_location', rec.id, 'Storage location added: ' + rec.name, ts);
      }
      await db.touchChange(s.settings, ts);
      return rec;
    });
  }

  async function setLocationArchived(id, archived) {
    return withTx([STORE.INV_LOCATIONS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const rec = await r(s.invLocations.get(id));
      if (!rec) throw new AppError('notfound', 'This location no longer exists.');
      const ts = U.now();
      rec.archivedAt = archived ? ts : '';
      stamp(rec, ts);
      await r(s.invLocations.put(rec));
      await logActivity(s, 'storage_location.update', 'storage_location', id, (archived ? 'Storage location hidden: ' : 'Storage location restored: ') + rec.name, ts);
      await db.touchChange(s.settings, ts);
      return rec;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Items                                                               */
  /* ------------------------------------------------------------------ */

  const COSTING = [['average', 'Average cost (recommended)'], ['batch', 'Cost of each batch']];

  /** Fields typed by a person. Stock figures are never part of this; they only change through movements. */
  function validateItem(input) {
    const i = input || {};
    const errors = {};
    const v = {};
    v.name = readText(errors, 'name', i.name, 120, 'the item name', true);
    v.category = cleanText(i.category) || 'other';
    if (!(CATEGORIES.some((c) => c[0] === v.category) || U.isUuid(v.category))) errors.category = 'Choose a category from the list.';
    v.product = readText(errors, 'product', i.product, 100, 'product or brand');
    v.description = readText(errors, 'description', i.description, 1000, 'description');
    v.manufacturer = readText(errors, 'manufacturer', i.manufacturer, 100, 'manufacturer');
    v.supplierId = readId(errors, 'supplierId', i.supplierId, 'the supplier');
    v.sku = readText(errors, 'sku', i.sku, 40, 'SKU or code');
    v.unit = readText(errors, 'unit', i.unit || 'units', 20, 'the unit', true);
    v.minStock = readNum(errors, 'minStock', i.minStock, { label: 'the minimum stock', dp: 3 }) || 0;
    v.maxStock = readNum(errors, 'maxStock', i.maxStock, { label: 'the maximum stock', dp: 3 });
    if (v.maxStock !== null && !errors.maxStock && v.maxStock < v.minStock) errors.maxStock = 'The maximum cannot be less than the minimum.';
    v.defaultLocationId = readId(errors, 'defaultLocationId', i.defaultLocationId, 'the storage location');
    v.purchasePrice = readMoney(errors, 'purchasePrice', i.purchasePrice, 'the purchase price');
    v.costMethod = cleanText(i.costMethod) || 'average';
    if (!COSTING.some((c) => c[0] === v.costMethod)) errors.costMethod = 'Choose how the cost is tracked.';
    v.notes = readText(errors, 'notes', i.notes, 2000, 'notes');
    return { ok: !Object.keys(errors).length, errors, value: v };
  }

  function validateOpening(input, hasOpening) {
    const errors = {};
    const o = {};
    if (!hasOpening) return { ok: true, errors, value: null };
    o.quantity = readQty(errors, 'openingQty', input.openingQty, 'the opening quantity', true);
    o.unitCost = readNum(errors, 'openingCost', input.openingCost, { label: 'the cost per unit', max: MAX_MONEY, dp: 4 });
    o.batchNo = readText(errors, 'openingBatch', input.openingBatch, 40, 'batch or lot').replace(/\|/g, '/');
    o.expiryDate = readDate(errors, 'openingExpiry', input.openingExpiry, 'expiry date');
    o.locationId = readId(errors, 'openingLocation', input.openingLocation, 'the storage location');
    o.date = readDate(errors, 'openingDate', input.openingDate, 'date', true);
    return { ok: !Object.keys(errors).length, errors, value: o };
  }

  const hasText = (x) => x !== undefined && x !== null && String(x).trim() !== '';

  async function checkItemRefs(s, v) {
    if (v.supplierId && !(await r(s.suppliers.get(v.supplierId)))) fail({ supplierId: 'This supplier no longer exists.' });
    if (v.defaultLocationId && !(await r(s.invLocations.get(v.defaultLocationId)))) fail({ defaultLocationId: 'This storage location no longer exists.' });
    if (U.isUuid(v.category)) {
      const opt = await r(s.invOptions.get(v.category));
      if (!opt || opt.kind !== 'invCategory') fail({ category: 'This category no longer exists.' });
    }
  }

  /** Remember a typed unit so it is offered next time. */
  async function rememberUnit(s, unit, ts) {
    if (UNITS.some((u) => nameKey(u) === nameKey(unit))) return;
    const key = nameKey(unit);
    if (await r(s.invOptions.index('kind_nameLower').get(['unit', key]))) return;
    await r(s.invOptions.add({ id: U.uuid(), kind: 'unit', name: unit, nameLower: key, protection: false, archivedAt: '', createdAt: ts, updatedAt: ts }));
  }

  const ITEM_STORES = [STORE.INV_ITEMS, STORE.INV_LOTS, STORE.STOCK_MOVES, STORE.INV_LOCATIONS, STORE.INV_OPTIONS, STORE.SUPPLIERS, STORE.ACTIVITIES, STORE.SETTINGS];

  /**
   * Creates an item. If an opening quantity is typed, the opening stock is saved as an "Opening stock" movement
   * in the same transaction, so the quantity is explained from the very first day.
   */
  async function createItem(input, opts) {
    const i = input || {};
    const v = validateItem(i);
    const opening = validateOpening(i, hasText(i.openingQty));
    const errors = Object.assign({}, v.errors, opening.errors);
    if (Object.keys(errors).length) fail(errors);
    const key = cleanKey(opts && opts.requestKey);
    return withTx(ITEM_STORES, 'readwrite', async (s) => {
      const dup = await findByKey(s.invItems, key);
      if (dup) return { item: dup, duplicate: true };
      await checkItemRefs(s, v.value);
      const today = await todayIn(s);
      if (opening.value) {
        const e2 = {};
        checkNotFuture(e2, 'openingDate', opening.value.date, today, 'The date');
        if (Object.keys(e2).length) fail(e2);
        if (opening.value.locationId && !(await r(s.invLocations.get(opening.value.locationId)))) fail({ openingLocation: 'This storage location no longer exists.' });
      }
      const ts = U.now();
      const item = Object.assign({ id: U.uuid() }, v.value, {
        nameLower: v.value.name.toLowerCase(), currentStock: 0, stockValue: 0, lastCost: null, archivedAt: '', submissionKey: key, createdAt: ts, updatedAt: ts,
      });
      await r(s.invItems.add(item));
      await rememberUnit(s, item.unit, ts);
      let movement = null;
      if (opening.value) {
        const o = opening.value;
        const unitCost = o.unitCost != null ? o.unitCost : (item.purchasePrice || 0);
        movement = await postIn(s, item, {
          type: 'opening', date: o.date, quantity: o.quantity, totalValue: m2(o.quantity * unitCost), locationId: o.locationId || item.defaultLocationId || '',
          batchNo: o.batchNo, expiryDate: o.expiryDate, reference: 'Opening stock', person: cleanText(i.person).slice(0, 80), notes: '', submissionKey: '',
        }, ts);
      }
      await logActivity(s, 'inventory.create', 'inventory_item', item.id, 'Inventory item added: ' + item.name + (movement ? ' (opening stock ' + movement.quantity + ' ' + item.unit + ')' : ''), ts);
      await db.touchChange(s.settings, ts);
      return { item, movement, duplicate: false };
    });
  }

  async function updateItem(id, input) {
    const v = validateItem(input || {});
    if (!v.ok) fail(v.errors);
    return withTx(ITEM_STORES.concat([STORE.PO_ITEMS]), 'readwrite', async (s) => {
      const item = await r(s.invItems.get(id));
      if (!item) throw new AppError('notfound', 'This item no longer exists.');
      await checkItemRefs(s, v.value);
      const moved = await r(s.stockMoves.index('itemId').count(id));
      if (moved) {
        if (v.value.unit !== item.unit) fail({ unit: 'The unit cannot be changed after stock has been recorded, because the quantities would no longer make sense. Add a new item instead.' });
        if (v.value.costMethod !== item.costMethod) fail({ costMethod: 'The way cost is tracked cannot be changed after stock has been recorded.' });
      }
      const ts = U.now();
      Object.assign(item, v.value, { nameLower: v.value.name.toLowerCase() });
      stamp(item, ts);
      await r(s.invItems.put(item));
      await rememberUnit(s, item.unit, ts);
      await logActivity(s, 'inventory.update', 'inventory_item', id, 'Inventory item updated: ' + item.name, ts);
      await db.touchChange(s.settings, ts);
      return item;
    });
  }

  async function setItemArchived(id, archived) {
    return withTx([STORE.INV_ITEMS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const item = await r(s.invItems.get(id));
      if (!item) throw new AppError('notfound', 'This item no longer exists.');
      const ts = U.now();
      item.archivedAt = archived ? ts : '';
      stamp(item, ts);
      await r(s.invItems.put(item));
      await logActivity(s, 'inventory.update', 'inventory_item', id, (archived ? 'Inventory item archived: ' : 'Inventory item restored: ') + item.name, ts);
      await db.touchChange(s.settings, ts);
      return item;
    });
  }

  /** Only an item that has never had stock and is on no purchase order can be deleted; otherwise archive it. */
  async function deleteItem(id) {
    return withTx([STORE.INV_ITEMS, STORE.INV_LOTS, STORE.STOCK_MOVES, STORE.PO_ITEMS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const item = await r(s.invItems.get(id));
      if (!item) throw new AppError('notfound', 'This item no longer exists.');
      const moves = await r(s.stockMoves.index('itemId').count(id));
      const lines = await r(s.poItems.index('itemId').count(id));
      if (moves || lines) throw new AppError('in_use', 'This item has stock history or is on a purchase order, so it cannot be deleted. Archive it instead; its history is kept.');
      const lotKeys = await r(s.invLots.index('itemId').getAllKeys(id));
      await Promise.all(lotKeys.map((k) => r(s.invLots.delete(k))));
      await r(s.invItems.delete(id));
      const ts = U.now();
      await logActivity(s, 'inventory.delete', 'inventory_item', id, 'Inventory item deleted: ' + item.name, ts);
      await db.touchChange(s.settings, ts);
      return true;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Core stock posting (used inside a transaction)                      */
  /* ------------------------------------------------------------------ */

  const lotKeyOf = (itemId, locationId, batchNo, expiryDate) => [itemId, locationId || '', String(batchNo || '').toLowerCase(), expiryDate || ''].join('|');
  const isExpired = (lot, today) => !!lot.expiryDate && lot.expiryDate < today;

  /** Earliest expiry first; stock with no expiry date last; then the oldest delivery first. */
  function fefo(a, b) {
    const ae = a.expiryDate || '9999-99-99';
    const be = b.expiryDate || '9999-99-99';
    if (ae !== be) return ae < be ? -1 : 1;
    const ar = a.receivedDate || '';
    const br = b.receivedDate || '';
    if (ar !== br) return ar < br ? -1 : 1;
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  }

  function newMovement(item, o, ts) {
    return {
      id: U.uuid(), itemId: item.id, itemName: item.name, unit: item.unit, type: o.type, date: o.date, quantity: 0, delta: 0, valueDelta: 0, unitCost: 0, lots: [],
      locationId: o.locationId || '', toLocationId: o.toLocationId || '', reference: cleanText(o.reference).slice(0, 100), person: cleanText(o.person).slice(0, 80),
      reason: cleanText(o.reason).slice(0, 300), notes: cleanText(o.notes).slice(0, 2000),
      farmId: o.farmId || '', fieldId: o.fieldId || '', cycleId: o.cycleId || '', cropId: o.cropId || '', linkType: o.linkType || '', linkId: o.linkId || '',
      purchaseOrderId: o.purchaseOrderId || '', receiptId: o.receiptId || '', reversesId: o.reversesId || '', submissionKey: o.submissionKey || '',
      createdAt: ts, updatedAt: ts,
    };
  }

  /** Put the new quantity and value on the item. When the last unit leaves, the value is exactly zero. */
  async function saveItemBalance(s, item, qtyDelta, valueDelta, ts) {
    item.currentStock = q3(item.currentStock + qtyDelta);
    item.stockValue = item.currentStock <= 0 ? 0 : m2(item.stockValue + valueDelta);
    if (item.currentStock < 0) throw new AppError('insufficient_stock', 'This would take stock below zero, so nothing was saved.');
    stamp(item, ts);
    await r(s.invItems.put(item));
  }

  /**
   * Adds stock to a batch (creating it when it does not exist) and records the movement.
   * o: type, date, quantity, totalValue (money for the whole quantity), locationId, batchNo, expiryDate and the movement details.
   * The transaction needs invItems, invLots and stockMoves.
   */
  async function postIn(s, item, o, ts) {
    const qty = q3(o.quantity);
    if (!(qty > 0)) throw new AppError('invalid', 'The quantity must be more than zero.');
    const total = m2(o.totalValue || 0);
    const batchNo = cleanText(o.batchNo).replace(/\|/g, '/').slice(0, 40);
    const expiryDate = o.expiryDate || '';
    const key = lotKeyOf(item.id, o.locationId, batchNo, expiryDate);
    let lot = await r(s.invLots.index('lotKey').get(key));
    const unitCost = m4(total / qty);
    if (lot) {
      const newQty = q3(lot.quantity + qty);
      lot.unitCost = newQty > 0 ? m4((lot.quantity * lot.unitCost + total) / newQty) : unitCost;
      lot.quantity = newQty;
      if (!lot.receivedDate || o.date < lot.receivedDate) lot.receivedDate = o.date;
      stamp(lot, ts);
      await r(s.invLots.put(lot));
    } else {
      lot = {
        id: U.uuid(), itemId: item.id, locationId: o.locationId || '', batchNo, expiryDate, quantity: qty, unitCost, receivedDate: o.date, lotKey: key, createdAt: ts, updatedAt: ts,
      };
      await r(s.invLots.add(lot));
    }
    const mv = newMovement(item, o, ts);
    mv.quantity = qty;
    mv.delta = qty;
    mv.valueDelta = total;
    mv.unitCost = unitCost;
    mv.locationId = o.locationId || '';
    mv.lots = [{ lotId: lot.id, batchNo, expiryDate, locationId: o.locationId || '', quantity: qty, unitCost }];
    await r(s.stockMoves.add(mv));
    if ((o.type === 'receive' || o.type === 'opening') && unitCost > 0) item.lastCost = unitCost;
    await saveItemBalance(s, item, qty, total, ts);
    return mv;
  }

  /**
   * Takes stock out (issue, adjustment, damaged, expired, loss, reversal), earliest expiry first.
   * o.mode: 'usable' (never uses expired stock), 'expired' (only expired stock), 'any'. o.lotId / o.locationId narrow the choice.
   * Throws insufficient_stock when there is not enough; nothing is changed in that case.
   */
  async function postOut(s, item, o, ts, today) {
    const qty = q3(o.quantity);
    if (!(qty > 0)) throw new AppError('invalid', 'The quantity must be more than zero.');
    let lots = (await r(s.invLots.index('itemId').getAll(item.id))).filter((l) => l.quantity > 0);
    if (o.lotId) lots = lots.filter((l) => l.id === o.lotId);
    if (o.locationId) lots = lots.filter((l) => (l.locationId || '') === o.locationId);
    const total = q3(lots.reduce((n, l) => n + l.quantity, 0));
    const mode = o.mode || 'usable';
    const eligible = lots.filter((l) => (mode === 'any' ? true : mode === 'expired' ? isExpired(l, today) : !isExpired(l, today))).sort(fefo);
    const avail = q3(eligible.reduce((n, l) => n + l.quantity, 0));
    if (qty > avail) {
      const expiredQty = q3(lots.filter((l) => isExpired(l, today)).reduce((n, l) => n + l.quantity, 0));
      let msg;
      if (mode === 'expired') msg = 'Only ' + avail + ' ' + item.unit + ' of ' + item.name + ' is expired, so you cannot write off ' + qty + '.';
      else if (avail <= 0 && expiredQty > 0) msg = 'There is no usable ' + item.name + ' in the store. The ' + expiredQty + ' ' + item.unit + ' that is left has expired. Record it as Expired to remove it.';
      else msg = 'You cannot take out ' + qty + ' ' + item.unit + '. Only ' + avail + ' ' + item.unit + ' of ' + item.name + ' is ' + (mode === 'usable' ? 'usable' : 'available') + (total > avail ? ' (' + q3(total - avail) + ' ' + item.unit + ' is not usable)' : '') + '.';
      throw new AppError('insufficient_stock', msg);
    }
    const onHand = item.currentStock;
    const avg = onHand > 0 ? item.stockValue / onHand : 0;
    const allocations = [];
    let remaining = qty;
    let value = 0;
    for (const lot of eligible) {
      if (remaining <= 0) break;
      const take = q3(Math.min(lot.quantity, remaining));
      const unitCost = item.costMethod === 'batch' ? lot.unitCost : m4(avg);
      value += item.costMethod === 'batch' ? m2(take * lot.unitCost) : take * avg;
      lot.quantity = q3(lot.quantity - take);
      stamp(lot, ts);
      await r(s.invLots.put(lot));
      allocations.push({ lotId: lot.id, batchNo: lot.batchNo, expiryDate: lot.expiryDate, locationId: lot.locationId || '', quantity: -take, unitCost });
      remaining = q3(remaining - take);
    }
    // The last unit out takes the whole remaining value, so no rounding crumbs are left behind.
    if (o.valueOverride != null) value = o.valueOverride;
    value = q3(onHand - qty) <= 0 ? item.stockValue : Math.min(m2(value), item.stockValue);
    const mv = newMovement(item, o, ts);
    mv.quantity = qty;
    mv.delta = -qty;
    mv.valueDelta = -m2(value);
    mv.unitCost = m4(value / qty);
    mv.lots = allocations;
    mv.locationId = o.locationId || (allocations.length === 1 ? allocations[0].locationId : '');
    await r(s.stockMoves.add(mv));
    await saveItemBalance(s, item, -qty, -m2(value), ts);
    return mv;
  }

  /** Moves stock between storage locations. The quantity and the value of the item do not change. */
  async function postTransfer(s, item, o, ts) {
    const qty = q3(o.quantity);
    const from = o.locationId || '';
    const to = o.toLocationId || '';
    if (from === to) throw new AppError('invalid', 'Choose a different place to move the stock to.');
    let lots = (await r(s.invLots.index('itemId').getAll(item.id))).filter((l) => l.quantity > 0 && (l.locationId || '') === from);
    if (o.lotId) lots = lots.filter((l) => l.id === o.lotId);
    lots.sort(fefo);
    const avail = q3(lots.reduce((n, l) => n + l.quantity, 0));
    if (qty > avail) throw new AppError('insufficient_stock', 'Only ' + avail + ' ' + item.unit + ' of ' + item.name + ' is at that location, so you cannot move ' + qty + '.');
    const entries = [];
    let remaining = qty;
    for (const lot of lots) {
      if (remaining <= 0) break;
      const take = q3(Math.min(lot.quantity, remaining));
      lot.quantity = q3(lot.quantity - take);
      stamp(lot, ts);
      await r(s.invLots.put(lot));
      entries.push({ lotId: lot.id, batchNo: lot.batchNo, expiryDate: lot.expiryDate, locationId: from, quantity: -take, unitCost: lot.unitCost });
      const key = lotKeyOf(item.id, to, lot.batchNo, lot.expiryDate);
      let dest = await r(s.invLots.index('lotKey').get(key));
      if (dest) {
        const newQty = q3(dest.quantity + take);
        dest.unitCost = newQty > 0 ? m4((dest.quantity * dest.unitCost + take * lot.unitCost) / newQty) : lot.unitCost;
        dest.quantity = newQty;
        if (!dest.receivedDate || lot.receivedDate < dest.receivedDate) dest.receivedDate = lot.receivedDate;
        stamp(dest, ts);
        await r(s.invLots.put(dest));
      } else {
        dest = {
          id: U.uuid(), itemId: item.id, locationId: to, batchNo: lot.batchNo, expiryDate: lot.expiryDate, quantity: take, unitCost: lot.unitCost,
          receivedDate: lot.receivedDate, lotKey: key, createdAt: ts, updatedAt: ts,
        };
        await r(s.invLots.add(dest));
      }
      entries.push({ lotId: dest.id, batchNo: lot.batchNo, expiryDate: lot.expiryDate, locationId: to, quantity: take, unitCost: lot.unitCost });
      remaining = q3(remaining - take);
    }
    const mv = newMovement(item, o, ts);
    mv.quantity = qty;
    mv.delta = 0;
    mv.valueDelta = 0;
    mv.unitCost = item.currentStock > 0 ? m4(item.stockValue / item.currentStock) : 0;
    mv.lots = entries;
    mv.locationId = from;
    mv.toLocationId = to;
    await r(s.stockMoves.add(mv));
    stamp(item, ts);
    await r(s.invItems.put(item));
    return mv;
  }

  /* ------------------------------------------------------------------ */
  /* Receive, issue, adjust, transfer                                    */
  /* ------------------------------------------------------------------ */

  const MOVE_STORES = [STORE.INV_ITEMS, STORE.INV_LOTS, STORE.STOCK_MOVES, STORE.INV_LOCATIONS, STORE.ACTIVITIES, STORE.SETTINGS].concat(ALLOC_STORES, LINK_RECORD_STORES);

  async function loadActiveItem(s, id) {
    const item = await r(s.invItems.get(id));
    if (!item) throw new AppError('notfound', 'This item no longer exists.');
    if (item.archivedAt) throw new AppError('archived', item.name + ' is archived. Restore it before changing its stock.');
    return item;
  }

  async function checkLocation(s, id, key) {
    if (id && !(await r(s.invLocations.get(id)))) fail({ [key]: 'This storage location no longer exists.' });
  }

  /** Stock that arrives without a purchase order (a gift, a transfer in, stock found). No expense is created: use Record purchase for that. */
  async function receiveStock(input, opts) {
    const i = input || {};
    const errors = {};
    const v = {
      itemId: readId(errors, 'itemId', i.itemId, 'the item', true),
      quantity: readQty(errors, 'quantity', i.quantity, 'the quantity received', true),
      unitCost: readNum(errors, 'unitCost', i.unitCost, { label: 'the cost per unit', max: MAX_MONEY, dp: 4 }),
      date: readDate(errors, 'date', i.date, 'date', true),
      batchNo: readText(errors, 'batchNo', i.batchNo, 40, 'batch or lot').replace(/\|/g, '/'),
      expiryDate: readDate(errors, 'expiryDate', i.expiryDate, 'expiry date'),
      locationId: readId(errors, 'locationId', i.locationId, 'the storage location'),
      reference: readText(errors, 'reference', i.reference, 100, 'reference'),
      person: readText(errors, 'person', i.person, 80, 'person'),
      notes: readText(errors, 'notes', i.notes, 2000, 'notes'),
    };
    if (Object.keys(errors).length) fail(errors);
    const key = cleanKey(opts && opts.requestKey);
    return withTx(MOVE_STORES, 'readwrite', async (s) => {
      const dup = await findByKey(s.stockMoves, key);
      if (dup) return { movement: dup, item: await r(s.invItems.get(dup.itemId)), duplicate: true };
      const item = await loadActiveItem(s, v.itemId);
      await checkLocation(s, v.locationId, 'locationId');
      const today = await todayIn(s);
      const e2 = {};
      checkNotFuture(e2, 'date', v.date, today, 'The date');
      if (Object.keys(e2).length) fail(e2);
      const ts = U.now();
      const cost = v.unitCost != null ? v.unitCost : 0;
      const mv = await postIn(s, item, Object.assign({ type: 'receive', totalValue: m2(v.quantity * cost), submissionKey: key }, v), ts);
      await logActivity(s, 'inventory.receive', 'stock_movement', mv.id, 'Stock received: ' + mv.quantity + ' ' + item.unit + ' ' + item.name, ts);
      await db.touchChange(s.settings, ts);
      return { movement: mv, item, duplicate: false };
    });
  }

  function categoryIsProtection(category, options) {
    if (PROTECTION_CATEGORIES.indexOf(category) !== -1) return true;
    const opt = (options || []).find((o) => o.id === category);
    return !!(opt && opt.protection);
  }

  /** Takes stock out for use on the farm. Never more than is usable; never expired stock for crop protection products. */
  async function issueStock(input, opts) {
    const i = input || {};
    const errors = {};
    const v = {
      itemId: readId(errors, 'itemId', i.itemId, 'the item', true),
      quantity: readQty(errors, 'quantity', i.quantity, 'the quantity issued', true),
      date: readDate(errors, 'date', i.date, 'date', true),
      person: readText(errors, 'person', i.person, 80, 'the person responsible', true),
      locationId: readId(errors, 'locationId', i.locationId, 'the storage location'),
      reference: readText(errors, 'reference', i.reference, 100, 'reference'),
      notes: readText(errors, 'notes', i.notes, 2000, 'notes'),
      farmId: readId(errors, 'farmId', i.farmId, 'the farm'),
      fieldId: readId(errors, 'fieldId', i.fieldId, 'the field'),
      cycleId: readId(errors, 'cycleId', i.cycleId, 'the crop cycle'),
      linkType: cleanText(i.linkType),
      linkId: readId(errors, 'linkId', i.linkId, 'the farm record'),
    };
    if (v.linkType && !LINK_TYPES.some((l) => l[0] === v.linkType)) errors.linkType = 'Choose a kind of farm record from the list.';
    if (v.linkType && !v.linkId) errors.linkId = 'Choose the farm record this stock was used for.';
    if (!v.linkType) v.linkId = '';
    if (Object.keys(errors).length) fail(errors);
    const key = cleanKey(opts && opts.requestKey);
    const allowExpired = !!i.allowExpired;
    const repeatOk = !!i.allowRepeatLink;
    return withTx(MOVE_STORES.concat([STORE.INV_OPTIONS]), 'readwrite', async (s) => {
      const dup = await findByKey(s.stockMoves, key);
      if (dup) return { movement: dup, item: await r(s.invItems.get(dup.itemId)), duplicate: true };
      const item = await loadActiveItem(s, v.itemId);
      await checkLocation(s, v.locationId, 'locationId');
      const today = await todayIn(s);
      const e2 = {};
      checkNotFuture(e2, 'date', v.date, today, 'The date');
      if (Object.keys(e2).length) fail(e2);
      const link = { farmId: v.farmId, fieldId: v.fieldId, cycleId: v.cycleId, linkType: v.linkType, linkId: v.linkId };
      await resolveAllocation(s, link);
      if (link.linkId && !repeatOk) {
        const earlier = (await r(s.stockMoves.index('linkId').getAll(link.linkId))).filter((m) => m.itemId === item.id && m.type === 'issue');
        if (earlier.length) {
          const qty = q3(earlier.reduce((n, m) => n + m.quantity, 0));
          throw new AppError('already_issued', 'Stock for this farm record was already issued: ' + qty + ' ' + item.unit + ' of ' + item.name + ' on ' + earlier[earlier.length - 1].date + '. Check it is not the same use recorded twice.');
        }
      }
      const options = await r(s.invOptions.getAll());
      const protectionItem = categoryIsProtection(item.category, options);
      const mode = allowExpired && !protectionItem ? 'any' : 'usable';
      const ts = U.now();
      const mv = await postOut(s, item, Object.assign({ type: 'issue', mode, submissionKey: key }, v, link), ts, today);
      await logActivity(s, 'inventory.issue', 'stock_movement', mv.id, 'Stock issued: ' + mv.quantity + ' ' + item.unit + ' ' + item.name + (v.person ? ' (' + v.person + ')' : ''), ts);
      await db.touchChange(s.settings, ts);
      return { movement: mv, item, duplicate: false };
    });
  }

  /** Increase or decrease by a count correction, or write off damaged, expired or lost stock. A reason and a person are always required. */
  async function adjustStock(input, opts) {
    const i = input || {};
    const errors = {};
    const type = cleanText(i.type);
    if (['adjust_in', 'adjust_out', 'damaged', 'expired', 'loss'].indexOf(type) === -1) errors.type = 'Choose what happened to the stock.';
    const v = {
      itemId: readId(errors, 'itemId', i.itemId, 'the item', true),
      quantity: readQty(errors, 'quantity', i.quantity, 'the quantity', true),
      date: readDate(errors, 'date', i.date, 'date', true),
      reason: readText(errors, 'reason', i.reason, 300, 'the reason', true),
      person: readText(errors, 'person', i.person, 80, 'the person responsible', true),
      lotId: readId(errors, 'lotId', i.lotId, 'the batch'),
      locationId: readId(errors, 'locationId', i.locationId, 'the storage location'),
      unitCost: readNum(errors, 'unitCost', i.unitCost, { label: 'the cost per unit', max: MAX_MONEY, dp: 4 }),
      batchNo: readText(errors, 'batchNo', i.batchNo, 40, 'batch or lot').replace(/\|/g, '/'),
      expiryDate: readDate(errors, 'expiryDate', i.expiryDate, 'expiry date'),
      reference: readText(errors, 'reference', i.reference, 100, 'reference'),
      notes: readText(errors, 'notes', i.notes, 2000, 'notes'),
    };
    if (Object.keys(errors).length) fail(errors);
    const key = cleanKey(opts && opts.requestKey);
    return withTx(MOVE_STORES, 'readwrite', async (s) => {
      const dup = await findByKey(s.stockMoves, key);
      if (dup) return { movement: dup, item: await r(s.invItems.get(dup.itemId)), duplicate: true };
      const item = await loadActiveItem(s, v.itemId);
      await checkLocation(s, v.locationId, 'locationId');
      const today = await todayIn(s);
      const e2 = {};
      checkNotFuture(e2, 'date', v.date, today, 'The date');
      if (Object.keys(e2).length) fail(e2);
      const ts = U.now();
      let mv;
      if (type === 'adjust_in') {
        const avg = item.currentStock > 0 ? item.stockValue / item.currentStock : (item.lastCost || item.purchasePrice || 0);
        const cost = v.unitCost != null ? v.unitCost : avg;
        mv = await postIn(s, item, Object.assign({ type, totalValue: m2(v.quantity * cost), submissionKey: key }, v), ts);
      } else {
        const mode = type === 'expired' ? 'expired' : 'any';
        mv = await postOut(s, item, Object.assign({ type, mode, submissionKey: key }, v), ts, today);
      }
      await logActivity(s, 'inventory.adjust', 'stock_movement', mv.id, moveLabel(type) + ': ' + mv.quantity + ' ' + item.unit + ' ' + item.name + ' (' + v.reason + ')', ts);
      await db.touchChange(s.settings, ts);
      return { movement: mv, item, duplicate: false };
    });
  }

  async function transferStock(input, opts) {
    const i = input || {};
    const errors = {};
    const v = {
      itemId: readId(errors, 'itemId', i.itemId, 'the item', true),
      quantity: readQty(errors, 'quantity', i.quantity, 'the quantity', true),
      date: readDate(errors, 'date', i.date, 'date', true),
      locationId: readId(errors, 'locationId', i.locationId, 'the place it is moving from'),
      toLocationId: readId(errors, 'toLocationId', i.toLocationId, 'the place it is moving to', true),
      person: readText(errors, 'person', i.person, 80, 'the person responsible'),
      reference: readText(errors, 'reference', i.reference, 100, 'reference'),
      notes: readText(errors, 'notes', i.notes, 2000, 'notes'),
      lotId: readId(errors, 'lotId', i.lotId, 'the batch'),
    };
    if (!errors.toLocationId && v.toLocationId === v.locationId) errors.toLocationId = 'Choose a different place to move the stock to.';
    if (Object.keys(errors).length) fail(errors);
    const key = cleanKey(opts && opts.requestKey);
    return withTx(MOVE_STORES, 'readwrite', async (s) => {
      const dup = await findByKey(s.stockMoves, key);
      if (dup) return { movement: dup, item: await r(s.invItems.get(dup.itemId)), duplicate: true };
      const item = await loadActiveItem(s, v.itemId);
      await checkLocation(s, v.locationId, 'locationId');
      await checkLocation(s, v.toLocationId, 'toLocationId');
      const today = await todayIn(s);
      const e2 = {};
      checkNotFuture(e2, 'date', v.date, today, 'The date');
      if (Object.keys(e2).length) fail(e2);
      const ts = U.now();
      const mv = await postTransfer(s, item, Object.assign({ type: 'transfer', submissionKey: key }, v), ts);
      await logActivity(s, 'inventory.transfer', 'stock_movement', mv.id, 'Stock moved: ' + mv.quantity + ' ' + item.unit + ' ' + item.name, ts);
      await db.touchChange(s.settings, ts);
      return { movement: mv, item, duplicate: false };
    });
  }

  /**
   * The quantity, date and item of a movement can never be edited. What can be corrected afterwards is the paperwork:
   * the reference, the person, the notes and the farm record the stock was used for.
   */
  async function updateMovementDetails(id, input) {
    const i = input || {};
    const errors = {};
    const v = {
      reference: readText(errors, 'reference', i.reference, 100, 'reference'),
      person: readText(errors, 'person', i.person, 80, 'the person responsible'),
      notes: readText(errors, 'notes', i.notes, 2000, 'notes'),
      farmId: readId(errors, 'farmId', i.farmId, 'the farm'),
      fieldId: readId(errors, 'fieldId', i.fieldId, 'the field'),
      cycleId: readId(errors, 'cycleId', i.cycleId, 'the crop cycle'),
      linkType: cleanText(i.linkType),
      linkId: readId(errors, 'linkId', i.linkId, 'the farm record'),
    };
    if (v.linkType && !LINK_TYPES.some((l) => l[0] === v.linkType)) errors.linkType = 'Choose a kind of farm record from the list.';
    if (v.linkType && !v.linkId) errors.linkId = 'Choose the farm record this stock was used for.';
    if (!v.linkType) v.linkId = '';
    if (Object.keys(errors).length) fail(errors);
    return withTx([STORE.STOCK_MOVES, STORE.ACTIVITIES, STORE.SETTINGS].concat(ALLOC_STORES, LINK_RECORD_STORES), 'readwrite', async (s) => {
      const mv = await r(s.stockMoves.get(id));
      if (!mv) throw new AppError('notfound', 'This stock record no longer exists.');
      const link = { farmId: v.farmId, fieldId: v.fieldId, cycleId: v.cycleId, linkType: mv.type === 'issue' ? v.linkType : '', linkId: mv.type === 'issue' ? v.linkId : '' };
      if (mv.type === 'issue') await resolveAllocation(s, link);
      const ts = U.now();
      Object.assign(mv, { reference: v.reference, person: v.person, notes: v.notes }, mv.type === 'issue' ? link : {});
      stamp(mv, ts);
      await r(s.stockMoves.put(mv));
      await logActivity(s, 'inventory.update', 'stock_movement', id, 'Stock record details updated: ' + mv.itemName, ts);
      await db.touchChange(s.settings, ts);
      return mv;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Reading                                                             */
  /* ------------------------------------------------------------------ */

  async function loadAll() {
    return withTx([STORE.INV_OPTIONS, STORE.INV_LOCATIONS, STORE.INV_ITEMS, STORE.INV_LOTS, STORE.STOCK_MOVES], 'readonly', async (s) => {
      const [options, locations, items, lots, moves] = await Promise.all([
        r(s.invOptions.getAll()), r(s.invLocations.getAll()), r(s.invItems.getAll()), r(s.invLots.getAll()), r(s.stockMoves.getAll()),
      ]);
      const byName = (a, b) => (a.nameLower < b.nameLower ? -1 : a.nameLower > b.nameLower ? 1 : 0);
      const byNew = (a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);
      return { options: options.sort(byName), locations: locations.sort(byName), items: items.sort(byName), lots, moves: moves.sort(byNew) };
    });
  }

  function categoryLabel(key, options) {
    const b = labelIn(CATEGORIES, key);
    if (b) return b;
    const o = (options || []).find((x) => x.id === key);
    return o ? o.name : 'Other farm supplies';
  }
  function expenseCategoryLabel(key, options) {
    const b = labelIn(EXPENSE_CATEGORIES, key);
    if (b) return b;
    const o = (options || []).find((x) => x.id === key);
    return o ? o.name : 'Other';
  }

  /**
   * Stock position of every item: what is on hand, what is usable, what has expired or is about to, the status and the alert flags.
   * Everything is worked out from the batches (lots), never from typed numbers.
   */
  function analyse(items, lots, today, options) {
    const byItem = new Map();
    lots.forEach((l) => {
      if (!byItem.has(l.itemId)) byItem.set(l.itemId, []);
      byItem.get(l.itemId).push(l);
    });
    const limit = addDays(today, EXPIRY_WARN_DAYS);
    const out = new Map();
    items.forEach((it) => {
      const ls = (byItem.get(it.id) || []).filter((l) => l.quantity > 0);
      let onHand = 0;
      let expiredQty = 0;
      let expiringQty = 0;
      let expiredValue = 0;
      let nextExpiry = '';
      let firstExpired = '';
      const avg = it.currentStock > 0 ? it.stockValue / it.currentStock : 0;
      ls.forEach((l) => {
        onHand += l.quantity;
        if (!l.expiryDate) return;
        if (l.expiryDate < today) {
          expiredQty += l.quantity;
          expiredValue += l.quantity * (it.costMethod === 'batch' ? l.unitCost : avg);
          if (!firstExpired || l.expiryDate < firstExpired) firstExpired = l.expiryDate;
        } else {
          if (l.expiryDate <= limit) expiringQty += l.quantity;
          if (!nextExpiry || l.expiryDate < nextExpiry) nextExpiry = l.expiryDate;
        }
      });
      onHand = q3(onHand);
      expiredQty = q3(expiredQty);
      expiringQty = q3(expiringQty);
      const available = q3(onHand - expiredQty);
      const status = available <= 0 ? 'out' : (it.minStock > 0 && available <= it.minStock ? 'low' : 'ok');
      const protection = categoryIsProtection(it.category, options);
      const flags = [];
      if (status === 'out') flags.push({ code: 'out', severity: 'critical', text: expiredQty > 0 ? 'Out of stock (only expired stock is left)' : 'Out of stock' });
      if (expiredQty > 0) {
        flags.push({
          code: 'expired', severity: 'critical',
          text: protection ? 'EXPIRED crop protection product. Do not use. Dispose of it safely and record it as Expired.' : 'Expired stock (' + expiredQty + ' ' + it.unit + '). Check it, then record it as Expired.',
        });
      }
      if (status === 'low') flags.push({ code: 'low', severity: 'warning', text: 'Low stock: ' + available + ' ' + it.unit + ' left (minimum ' + it.minStock + ')' });
      if (expiringQty > 0) flags.push({ code: 'expiring', severity: 'warning', text: expiringQty + ' ' + it.unit + ' expires within ' + EXPIRY_WARN_DAYS + ' days (' + nextExpiry + ')' });
      const severity = flags.some((f) => f.severity === 'critical') ? 'critical' : flags.length ? 'warning' : 'ok';
      expiredValue = m2(Math.min(expiredValue, it.stockValue));
      out.set(it.id, {
        onHand, available, expiredQty, expiringQty, nextExpiry, firstExpired, status, protection, flags, severity,
        value: m2(it.stockValue), usableValue: m2(Math.max(0, it.stockValue - expiredValue)), expiredValue,
        avgCost: it.currentStock > 0 ? m4(it.stockValue / it.currentStock) : 0, lots: ls.slice().sort(fefo),
      });
    });
    return out;
  }

  /** The Inventory dashboard figures. Archived items are left out. */
  function dashboard(data, today) {
    const items = data.items.filter((x) => !x.archivedAt);
    const an = analyse(items, data.lots, today, data.options);
    const t = {
      totalItems: items.length, inStock: 0, lowStock: 0, outOfStock: 0, expiringSoon: 0, expired: 0, usableValue: 0, expiredValue: 0, critical: 0, warning: 0,
    };
    items.forEach((it) => {
      const a = an.get(it.id);
      if (a.available > 0) t.inStock++;
      if (a.status === 'low') t.lowStock++;
      if (a.status === 'out') t.outOfStock++;
      if (a.expiringQty > 0) t.expiringSoon++;
      if (a.expiredQty > 0) t.expired++;
      if (a.severity === 'critical') t.critical++;
      if (a.severity === 'warning') t.warning++;
      t.usableValue += a.usableValue;
      t.expiredValue += a.expiredValue;
    });
    t.usableValue = m2(t.usableValue);
    t.expiredValue = m2(t.expiredValue);
    t.recent = data.moves.slice(0, 8);
    t.analysis = an;
    return t;
  }

  /** Filters a list of movements. f: from, to, itemId, type, farmId, cycleId, q. */
  function filterMoves(moves, f) {
    const q = cleanText(f && f.q).toLowerCase();
    return moves.filter((m) => (!f.from || m.date >= f.from) && (!f.to || m.date <= f.to) && (!f.itemId || m.itemId === f.itemId) && (!f.type || m.type === f.type) &&
      (!f.farmId || m.farmId === f.farmId) && (!f.cycleId || m.cycleId === f.cycleId) &&
      (!q || (m.itemName + ' ' + m.reference + ' ' + m.person + ' ' + m.reason + ' ' + m.notes).toLowerCase().indexOf(q) !== -1));
  }

  /** Stock issued for one Phase 3 record (a fertiliser or crop protection application, a farm activity, an irrigation record). */
  async function issuesForLink(linkId) {
    return withTx([STORE.STOCK_MOVES], 'readonly', async (s) => (await r(s.stockMoves.index('linkId').getAll(linkId))).filter((m) => m.type === 'issue').sort((a, b) => (a.date < b.date ? -1 : 1)));
  }

  /* ------------------------------------------------------------------ */
  /* Ledger check and repair                                             */
  /* ------------------------------------------------------------------ */

  function ledgerOf(moves) {
    const lotQty = new Map();
    const itemQty = new Map();
    const itemValue = new Map();
    moves.forEach((m) => {
      (m.lots || []).forEach((e) => lotQty.set(e.lotId, q3((lotQty.get(e.lotId) || 0) + e.quantity)));
      itemQty.set(m.itemId, q3((itemQty.get(m.itemId) || 0) + m.delta));
      itemValue.set(m.itemId, m2((itemValue.get(m.itemId) || 0) + m.valueDelta));
    });
    return { lotQty, itemQty, itemValue };
  }

  /** Recomputes every quantity and value from the movements and reports anything that does not agree. Changes nothing. */
  async function audit() {
    const d = await loadAll();
    const L = ledgerOf(d.moves);
    const problems = [];
    const lotMap = new Map(d.lots.map((l) => [l.id, l]));
    const lotsByItem = new Map();
    d.lots.forEach((l) => {
      if (!lotsByItem.has(l.itemId)) lotsByItem.set(l.itemId, []);
      lotsByItem.get(l.itemId).push(l);
      const want = L.lotQty.get(l.id) || 0;
      if (Math.abs(want - l.quantity) > 0.0005) problems.push({ kind: 'lot', id: l.id, itemId: l.itemId, message: 'A batch holds ' + l.quantity + ' but its movements add up to ' + want + '.' });
      if (l.quantity < 0) problems.push({ kind: 'lot', id: l.id, itemId: l.itemId, message: 'A batch has a negative quantity.' });
    });
    L.lotQty.forEach((q, id) => {
      if (!lotMap.has(id) && Math.abs(q) > 0.0005) problems.push({ kind: 'lot', id, itemId: '', message: 'Movements refer to a batch that is missing.' });
    });
    d.items.forEach((it) => {
      const sum = q3((lotsByItem.get(it.id) || []).reduce((n, l) => n + l.quantity, 0));
      const wantQty = L.itemQty.get(it.id) || 0;
      if (Math.abs(sum - it.currentStock) > 0.0005) problems.push({ kind: 'item', id: it.id, itemId: it.id, message: it.name + ': stock shows ' + it.currentStock + ' but its batches hold ' + sum + '.' });
      if (Math.abs(wantQty - it.currentStock) > 0.0005) problems.push({ kind: 'item', id: it.id, itemId: it.id, message: it.name + ': stock shows ' + it.currentStock + ' but its movements add up to ' + wantQty + '.' });
      const wantVal = L.itemValue.get(it.id) || 0;
      if (Math.abs(wantVal - it.stockValue) > 0.05) problems.push({ kind: 'value', id: it.id, itemId: it.id, message: it.name + ': stock value shows ' + it.stockValue + ' but its movements add up to ' + wantVal + '.' });
      if (it.currentStock < 0) problems.push({ kind: 'item', id: it.id, itemId: it.id, message: it.name + ' has negative stock.' });
    });
    d.moves.forEach((m) => {
      if (!d.items.some((it) => it.id === m.itemId)) problems.push({ kind: 'move', id: m.id, itemId: m.itemId, message: 'A stock movement belongs to an item that does not exist.' });
    });
    return { ok: problems.length === 0, problems, checked: { items: d.items.length, lots: d.lots.length, moves: d.moves.length } };
  }

  /**
   * Brings the batch quantities and the item quantities and values back in line with the movement ledger.
   * Used after a backup is restored, so figures from one phone and movements from another can never disagree.
   * Movements are never changed.
   */
  async function repairFromLedger() {
    return withTx([STORE.INV_ITEMS, STORE.INV_LOTS, STORE.STOCK_MOVES, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const moves = await r(s.stockMoves.getAll());
      const lots = await r(s.invLots.getAll());
      const items = await r(s.invItems.getAll());
      const L = ledgerOf(moves);
      const ts = U.now();
      const lotMap = new Map(lots.map((l) => [l.id, l]));
      let fixed = 0;
      // recreate a batch that movements refer to but which is missing
      const seen = new Set();
      moves.slice().sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)).forEach((m) => {
        (m.lots || []).forEach((e) => {
          if (lotMap.has(e.lotId) || seen.has(e.lotId)) return;
          seen.add(e.lotId);
          const lot = {
            id: e.lotId, itemId: m.itemId, locationId: e.locationId || '', batchNo: e.batchNo || '', expiryDate: e.expiryDate || '', quantity: 0, unitCost: e.unitCost || 0,
            receivedDate: m.date, lotKey: lotKeyOf(m.itemId, e.locationId, e.batchNo, e.expiryDate), createdAt: ts, updatedAt: ts,
          };
          lotMap.set(lot.id, lot);
          lots.push(lot);
        });
      });
      for (const lot of lots) {
        const want = Math.max(0, L.lotQty.get(lot.id) || 0);
        if (Math.abs(want - lot.quantity) > 0.0005 || !(await r(s.invLots.get(lot.id)))) {
          lot.quantity = want;
          stamp(lot, ts);
          await r(s.invLots.put(lot));
          fixed++;
        }
      }
      const sums = new Map();
      lots.forEach((l) => sums.set(l.itemId, q3((sums.get(l.itemId) || 0) + l.quantity)));
      for (const it of items) {
        const qty = sums.get(it.id) || 0;
        let val = L.itemValue.get(it.id) || 0;
        if (qty <= 0) val = 0;
        if (Math.abs(qty - it.currentStock) > 0.0005 || Math.abs(val - it.stockValue) > 0.05) {
          it.currentStock = qty;
          it.stockValue = Math.max(0, m2(val));
          stamp(it, ts);
          await r(s.invItems.put(it));
          fixed++;
        }
      }
      if (fixed) {
        await logActivity(s, 'inventory.repair', 'system', '', 'Stock figures were re-checked against the movement history: ' + fixed + ' corrected', ts);
        await db.touchChange(s.settings, ts);
      }
      return { fixed };
    });
  }

  /* ------------------------------------------------------------------ */
  /* Backup sanitising (used when a backup file is opened)               */
  /* ------------------------------------------------------------------ */

  const baseOk = (rec) => {
    if (!U.isUuid(rec.id)) return 'missing or invalid id';
    if (!U.isIso(rec.createdAt)) return 'missing or invalid creation date';
    if (!U.isIso(rec.updatedAt)) return 'missing or invalid modification date';
    return null;
  };
  const numIn = (x, min, max) => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
  const idOrBlank = (x) => x === '' || x == null || U.isUuid(x);
  const archivedOk = (x) => x === '' || x == null || U.isIso(x);
  const strOf = (x, max) => cleanText(x).slice(0, max);

  V.registerSanitizer('invOptions', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    if (OPTION_KINDS.indexOf(rec.kind) === -1) return { ok: false, error: 'invalid list kind' };
    const name = strOf(rec.name, 60);
    if (!name) return { ok: false, error: 'missing name' };
    if (!archivedOk(rec.archivedAt)) return { ok: false, error: 'invalid archive date' };
    return { ok: true, record: { id: rec.id, kind: rec.kind, name, nameLower: nameKey(name), protection: rec.kind === 'invCategory' && rec.protection === true, archivedAt: rec.archivedAt || '', createdAt: rec.createdAt, updatedAt: rec.updatedAt } };
  });

  V.registerSanitizer('invLocations', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    const name = strOf(rec.name, LOCATION_MAX);
    if (!name) return { ok: false, error: 'missing name' };
    if (!archivedOk(rec.archivedAt)) return { ok: false, error: 'invalid archive date' };
    return { ok: true, record: { id: rec.id, name, nameLower: nameKey(name), notes: strOf(rec.notes, 500), archivedAt: rec.archivedAt || '', createdAt: rec.createdAt, updatedAt: rec.updatedAt } };
  });

  V.registerSanitizer('invItems', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    const v = validateItem(Object.assign({}, rec, { minStock: rec.minStock, maxStock: rec.maxStock == null ? '' : rec.maxStock, purchasePrice: rec.purchasePrice == null ? '' : rec.purchasePrice }));
    if (!v.ok) return { ok: false, error: Object.values(v.errors)[0] };
    if (!numIn(rec.currentStock, 0, MAX_QTY)) return { ok: false, error: 'invalid stock quantity' };
    if (!numIn(rec.stockValue, 0, MAX_MONEY)) return { ok: false, error: 'invalid stock value' };
    if (rec.lastCost != null && !numIn(rec.lastCost, 0, MAX_MONEY)) return { ok: false, error: 'invalid last cost' };
    if (!archivedOk(rec.archivedAt)) return { ok: false, error: 'invalid archive date' };
    return {
      ok: true,
      record: Object.assign({ id: rec.id }, v.value, {
        nameLower: v.value.name.toLowerCase(), currentStock: q3(rec.currentStock), stockValue: m2(rec.stockValue), lastCost: rec.lastCost == null ? null : m4(rec.lastCost),
        archivedAt: rec.archivedAt || '', submissionKey: cleanKey(rec.submissionKey), createdAt: rec.createdAt, updatedAt: rec.updatedAt,
      }),
    };
  });

  V.registerSanitizer('invLots', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    if (!U.isUuid(rec.itemId)) return { ok: false, error: 'invalid item' };
    if (!idOrBlank(rec.locationId)) return { ok: false, error: 'invalid location' };
    if (!numIn(rec.quantity, 0, MAX_QTY) || !numIn(rec.unitCost, 0, MAX_MONEY)) return { ok: false, error: 'invalid batch quantity or cost' };
    const expiryDate = rec.expiryDate || '';
    if (expiryDate && !isDate(expiryDate)) return { ok: false, error: 'invalid expiry date' };
    if (rec.receivedDate && !isDate(rec.receivedDate)) return { ok: false, error: 'invalid received date' };
    const batchNo = strOf(rec.batchNo, 40).replace(/\|/g, '/');
    const locationId = rec.locationId || '';
    return {
      ok: true,
      record: {
        id: rec.id, itemId: rec.itemId, locationId, batchNo, expiryDate, quantity: q3(rec.quantity), unitCost: m4(rec.unitCost), receivedDate: rec.receivedDate || '',
        lotKey: lotKeyOf(rec.itemId, locationId, batchNo, expiryDate), createdAt: rec.createdAt, updatedAt: rec.updatedAt,
      },
    };
  });

  V.registerSanitizer('stockMoves', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    if (!U.isUuid(rec.itemId)) return { ok: false, error: 'invalid item' };
    if (!MOVE_TYPES.some((t) => t[0] === rec.type)) return { ok: false, error: 'invalid movement type' };
    if (!isDate(rec.date)) return { ok: false, error: 'invalid date' };
    if (!numIn(rec.quantity, 0, MAX_QTY) || !(rec.quantity > 0)) return { ok: false, error: 'invalid quantity' };
    if (!numIn(rec.delta, -MAX_QTY, MAX_QTY) || !numIn(rec.valueDelta, -MAX_MONEY, MAX_MONEY) || !numIn(rec.unitCost, 0, MAX_MONEY)) return { ok: false, error: 'invalid movement figures' };
    if (!Array.isArray(rec.lots) || rec.lots.length > 200) return { ok: false, error: 'invalid batch list' };
    const lots = [];
    for (const e of rec.lots) {
      if (!e || !U.isUuid(e.lotId) || !numIn(e.quantity, -MAX_QTY, MAX_QTY) || !numIn(e.unitCost == null ? 0 : e.unitCost, 0, MAX_MONEY) || !idOrBlank(e.locationId)) return { ok: false, error: 'invalid batch entry' };
      if (e.expiryDate && !isDate(e.expiryDate)) return { ok: false, error: 'invalid batch expiry' };
      lots.push({ lotId: e.lotId, batchNo: strOf(e.batchNo, 40).replace(/\|/g, '/'), expiryDate: e.expiryDate || '', locationId: e.locationId || '', quantity: q3(e.quantity), unitCost: m4(e.unitCost || 0) });
    }
    if (!idOrBlank(rec.locationId) || !idOrBlank(rec.toLocationId)) return { ok: false, error: 'invalid location' };
    for (const k of ['farmId', 'fieldId', 'cycleId', 'cropId', 'linkId', 'purchaseOrderId', 'receiptId', 'reversesId']) if (!idOrBlank(rec[k])) return { ok: false, error: 'invalid ' + k };
    const linkType = rec.linkType || '';
    if (linkType && (!LINK_TYPES.some((l) => l[0] === linkType) || !U.isUuid(rec.linkId))) return { ok: false, error: 'invalid farm record link' };
    return {
      ok: true,
      record: {
        id: rec.id, itemId: rec.itemId, itemName: strOf(rec.itemName, 120), unit: strOf(rec.unit, 20), type: rec.type, date: rec.date, quantity: q3(rec.quantity), delta: q3(rec.delta), valueDelta: m2(rec.valueDelta),
        unitCost: m4(rec.unitCost), lots, locationId: rec.locationId || '', toLocationId: rec.toLocationId || '', reference: strOf(rec.reference, 100), person: strOf(rec.person, 80),
        reason: strOf(rec.reason, 300), notes: strOf(rec.notes, 2000), farmId: rec.farmId || '', fieldId: rec.fieldId || '', cycleId: rec.cycleId || '', cropId: rec.cropId || '',
        linkType, linkId: linkType ? rec.linkId : '', purchaseOrderId: rec.purchaseOrderId || '', receiptId: rec.receiptId || '', reversesId: rec.reversesId || '',
        submissionKey: cleanKey(rec.submissionKey), createdAt: rec.createdAt, updatedAt: rec.updatedAt,
      },
    };
  });

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */

  AMA.inventory = {
    CATEGORIES, PROTECTION_CATEGORIES, UNITS, EXPENSE_CATEGORIES, CATEGORY_TO_EXPENSE, DEPARTMENTS, OPTION_KINDS, MOVE_TYPES, WRITE_OFF_TYPES, LINK_TYPES, COSTING, EXPIRY_WARN_DAYS,
    moveLabel, categoryLabel, expenseCategoryLabel, categoryIsProtection,
    addOption, setOptionArchived, saveLocation, setLocationArchived,
    createItem, updateItem, setItemArchived, deleteItem, validateItem,
    receiveStock, issueStock, adjustStock, transferStock, updateMovementDetails,
    loadAll, analyse, dashboard, filterMoves, issuesForLink, audit, repairFromLedger, ledgerOf, fefo,
    // used by procurement.js inside its own transactions
    core: { postIn, postOut, resolveAllocation, loadActiveItem, findByKey, cleanKey, todayIn, logActivity, checkNotFuture, lotKeyOf, ALLOC_STORES, LINK_RECORD_STORES, MOVE_STORES },
    // shared small helpers (also used by procurement.js and the screens)
    h: { q3, m2, m4, parseNum, readNum, readQty, readMoney, readText, readDate, readId, fail, stamp, nameKey, baseOk, numIn, idOrBlank, archivedOk, strOf, isExpired },
  };
})(window);
