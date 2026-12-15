/*!
 * AMA FarmTech Offline - procurement.js (Phase 4: suppliers, purchase orders, receiving, expenses and payments)
 * Ama Farms Ltd
 *
 * Four different things are kept apart on purpose and are never treated as the same event:
 *   1. GOODS RECEIVED   a goods receipt (and its stock movements). Only a receipt adds stock.
 *   2. EXPENSE INCURRED the cost of what was received. One expense per purchase order, linked permanently
 *                       (expense.purchaseOrderId is unique in the database), updated in place and never duplicated.
 *   3. LIABILITY        what is still owed to the supplier = expense amount - payments.
 *   4. PAYMENT          a payment record with its own date, method, reference and person.
 * A purchase order on its own changes nothing: no stock, no expense.
 *
 * Every save that touches more than one of these (a delivery with its stock, expense and payment) is ONE
 * transaction: it is saved completely or not at all. Every save carries a one-time key, so repeating the same
 * action (a double tap, a repeated request) returns the first result and processes nothing twice.
 *
 * No screens here (see procurement-ui.js). No network access. No external libraries.
 * Exposed as AMA.procurement. Loads after inventory.js.
 */
(function (global) {
  'use strict';

  const AMA = global.AMA;
  const db = AMA.db;
  const U = AMA.util;
  const V = AMA.validate;
  const O = AMA.ops;
  const I = AMA.inventory;
  const r = db.r;
  const withTx = db.withTx;
  const STORE = db.STORE;
  const AppError = AMA.AppError;
  const ValidationError = AMA.ValidationError;
  const cleanText = V.cleanText;
  const H = I.h;
  const { q3, m2, readText, readDate, readId, readMoney, readQty, fail, stamp, nameKey, baseOk, numIn, idOrBlank, archivedOk, strOf } = H;
  const core = I.core;
  const addDays = AMA.crops.H.addDays;
  const isDate = AMA.crops.H.isDate;
  const MAX_MONEY = 1e12;
  const MAX_QTY = 1e9;

  /* ------------------------------------------------------------------ */
  /* Option lists                                                        */
  /* ------------------------------------------------------------------ */

  const PO_STATUS = [
    ['draft', 'Draft'], ['pending_approval', 'Pending approval'], ['approved', 'Approved'], ['ordered', 'Ordered'],
    ['partially_received', 'Partially received'], ['received', 'Received'], ['cancelled', 'Cancelled'],
  ];
  /** Statuses a person can choose. "Partially received" and "Received" are set by receiving goods, never typed in. */
  const PO_MOVES = {
    draft: ['pending_approval', 'approved', 'ordered', 'cancelled'],
    pending_approval: ['draft', 'approved', 'cancelled'],
    approved: ['ordered', 'cancelled'],
    ordered: ['cancelled'],
    partially_received: ['cancelled'],
    received: [],
    cancelled: ['draft'],
  };
  const RECEIVABLE = ['approved', 'ordered', 'partially_received'];
  const PAYMENT_METHODS = [['', 'Not recorded'], ['cash', 'Cash'], ['mobile_money', 'Mobile money'], ['bank', 'Bank transfer'], ['cheque', 'Cheque'], ['other', 'Other']];
  const PAY_STATUS = [['paid', 'Paid'], ['partial', 'Partly paid'], ['unpaid', 'Unpaid']];
  const ALLOC_TYPES = [['', 'Not allocated'], ['farm', 'Whole farm'], ['department', 'Department'], ['field', 'Field'], ['cycle', 'Crop cycle'], ['admin', 'General administration']];
  const poLabel = (st) => (PO_STATUS.find((x) => x[0] === st) || [0, st])[1];
  const methodLabel = (m) => (PAYMENT_METHODS.find((x) => x[0] === (m || '')) || [0, ''])[1];

  const expenseCategoryLabel = I.expenseCategoryLabel;

  /* ------------------------------------------------------------------ */
  /* Shared helpers                                                      */
  /* ------------------------------------------------------------------ */

  const ALL_STORES = [
    STORE.PURCHASE_ORDERS, STORE.PO_ITEMS, STORE.RECEIPTS, STORE.EXPENSES, STORE.EXPENSE_PAYMENTS, STORE.SUPPLIERS, STORE.INV_ITEMS, STORE.INV_LOTS,
    STORE.STOCK_MOVES, STORE.INV_LOCATIONS, STORE.INV_OPTIONS, STORE.ACTIVITIES, STORE.SETTINGS, STORE.FARMS, STORE.FIELDS, STORE.CYCLES, STORE.PHOTOS,
  ];

  const cleanKey = core.cleanKey;
  const logActivity = core.logActivity;
  const todayIn = core.todayIn;
  const byDateDesc = (a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);

  function pad(n, w) {
    return String(n).padStart(w, '0');
  }
  async function nextNumber(store, field, prefix) {
    const rows = await r(store.getAll());
    let max = 0;
    const re = new RegExp('^' + prefix + '-(\\d+)$', 'i');
    rows.forEach((x) => {
      const m = re.exec(x[field] || '');
      if (m && +m[1] > max) max = +m[1];
    });
    return prefix + '-' + pad(max + 1, 4);
  }

  function emailOk(s) {
    return s === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
  }

  /** The dated parts of an expense. A purchase expense can build up over several deliveries, each with its own date. */
  function slices(exp) {
    if (exp.kind === 'purchase') return (exp.accruals || []).map((a) => ({ date: a.date, amount: a.amount }));
    return [{ date: exp.incurredDate, amount: exp.amount }];
  }

  /** Recomputes how much of an expense has been paid, from its payment records. The caches on the expense are never typed by a person. */
  async function settleExpense(s, exp, ts) {
    const pays = await r(s.expensePayments.index('expenseId').getAll(exp.id));
    const paid = m2(pays.reduce((n, p) => n + p.amount, 0));
    exp.amountPaid = paid;
    exp.balance = m2(Math.max(0, exp.amount - paid));
    exp.paymentStatus = exp.amount > 0 && paid >= exp.amount ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
    exp.lastPaidDate = pays.reduce((d, p) => (p.paidDate > d ? p.paidDate : d), '');
    stamp(exp, ts);
    await r(s.expenses.put(exp));
    return exp;
  }

  /* ------------------------------------------------------------------ */
  /* Suppliers                                                           */
  /* ------------------------------------------------------------------ */

  function validateSupplier(input) {
    const i = input || {};
    const errors = {};
    const v = {
      name: readText(errors, 'name', i.name, 120, 'the supplier name', true),
      businessName: readText(errors, 'businessName', i.businessName, 120, 'business name'),
      contactPerson: readText(errors, 'contactPerson', i.contactPerson, 100, 'contact person'),
      phone: readText(errors, 'phone', i.phone, 40, 'phone number'),
      email: readText(errors, 'email', i.email, 120, 'email'),
      address: readText(errors, 'address', i.address, 300, 'address'),
      productsSupplied: readText(errors, 'productsSupplied', i.productsSupplied, 500, 'products supplied'),
      notes: readText(errors, 'notes', i.notes, 2000, 'notes'),
    };
    if (!errors.email && !emailOk(v.email)) errors.email = 'Enter an email address like name@example.com, or leave it empty.';
    if (v.phone && !errors.phone && !/^[0-9+()\-.\s/]{3,40}$/.test(v.phone)) errors.phone = 'A phone number can only have digits, spaces, + ( ) - . and /.';
    return { ok: !Object.keys(errors).length, errors, value: v };
  }

  async function createSupplier(input, opts) {
    const v = validateSupplier(input);
    if (!v.ok) fail(v.errors);
    const key = cleanKey(opts && opts.requestKey);
    return withTx([STORE.SUPPLIERS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const dup = await core.findByKey(s.suppliers, key);
      if (dup) return { supplier: dup, duplicate: true };
      const lower = nameKey(v.value.name);
      if (await r(s.suppliers.index('nameLower').get(lower))) fail({ name: 'You already have a supplier with this name.' });
      const ts = U.now();
      const rec = Object.assign({ id: U.uuid() }, v.value, { nameLower: lower, status: 'active', archivedAt: '', submissionKey: key, createdAt: ts, updatedAt: ts });
      await r(s.suppliers.add(rec));
      await logActivity(s, 'supplier.create', 'supplier', rec.id, 'Supplier added: ' + rec.name, ts);
      await db.touchChange(s.settings, ts);
      return { supplier: rec, duplicate: false };
    });
  }

  async function updateSupplier(id, input) {
    const v = validateSupplier(input);
    if (!v.ok) fail(v.errors);
    return withTx([STORE.SUPPLIERS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const rec = await r(s.suppliers.get(id));
      if (!rec) throw new AppError('notfound', 'This supplier no longer exists.');
      const lower = nameKey(v.value.name);
      const clash = await r(s.suppliers.index('nameLower').get(lower));
      if (clash && clash.id !== id) fail({ name: 'You already have a supplier with this name.' });
      const ts = U.now();
      Object.assign(rec, v.value, { nameLower: lower });
      stamp(rec, ts);
      await r(s.suppliers.put(rec));
      await logActivity(s, 'supplier.update', 'supplier', id, 'Supplier updated: ' + rec.name, ts);
      await db.touchChange(s.settings, ts);
      return rec;
    });
  }

  async function setSupplierArchived(id, archived) {
    return withTx([STORE.SUPPLIERS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const rec = await r(s.suppliers.get(id));
      if (!rec) throw new AppError('notfound', 'This supplier no longer exists.');
      const ts = U.now();
      rec.status = archived ? 'archived' : 'active';
      rec.archivedAt = archived ? ts : '';
      stamp(rec, ts);
      await r(s.suppliers.put(rec));
      await logActivity(s, 'supplier.update', 'supplier', id, (archived ? 'Supplier archived: ' : 'Supplier restored: ') + rec.name, ts);
      await db.touchChange(s.settings, ts);
      return rec;
    });
  }

  async function deleteSupplier(id) {
    return withTx([STORE.SUPPLIERS, STORE.PURCHASE_ORDERS, STORE.EXPENSES, STORE.EXPENSE_PAYMENTS, STORE.INV_ITEMS, STORE.RECEIPTS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const rec = await r(s.suppliers.get(id));
      if (!rec) throw new AppError('notfound', 'This supplier no longer exists.');
      const used = (await r(s.purchaseOrders.index('supplierId').count(id))) + (await r(s.expenses.index('supplierId').count(id))) +
        (await r(s.invItems.index('supplierId').count(id))) + (await r(s.expensePayments.index('supplierId').count(id))) + (await r(s.receipts.index('supplierId').count(id)));
      if (used) throw new AppError('in_use', 'This supplier is used by purchases, expenses or items, so it cannot be deleted. Archive it instead; its history is kept.');
      await r(s.suppliers.delete(id));
      const ts = U.now();
      await logActivity(s, 'supplier.delete', 'supplier', id, 'Supplier deleted: ' + rec.name, ts);
      await db.touchChange(s.settings, ts);
      return true;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Purchase orders                                                     */
  /* ------------------------------------------------------------------ */

  function validateLine(errors, idx, x) {
    const k = (f) => f + '_' + idx;
    const l = {};
    l.id = x.id && U.isUuid(x.id) ? x.id : '';
    l.itemId = readId(errors, k('item'), x.itemId, 'the item', true);
    l.quantity = readQty(errors, k('qty'), x.quantity, 'the quantity', true);
    l.unitPrice = readNumMoney(errors, k('price'), x.unitPrice, 'the unit price', true);
    l.discount = readMoney(errors, k('disc'), x.discount, 'the discount') || 0;
    l.notes = readText(errors, k('lnotes'), x.notes, 300, 'notes');
    if (!errors[k('qty')] && !errors[k('price')] && !errors[k('disc')] && l.discount > m2(l.quantity * l.unitPrice)) errors[k('disc')] = 'The discount is more than the value of this line.';
    return l;
  }
  function readNumMoney(errors, key, raw, label, required) {
    return H.readNum(errors, key, raw, { label, required, max: MAX_MONEY, dp: 4 });
  }

  function validatePO(input, isNew) {
    const i = input || {};
    const errors = {};
    const v = {
      supplierId: readId(errors, 'supplierId', i.supplierId, 'the supplier', true),
      orderDate: readDate(errors, 'orderDate', i.orderDate, 'order date', true),
      expectedDate: readDate(errors, 'expectedDate', i.expectedDate, 'expected delivery date'),
      farmId: readId(errors, 'farmId', i.farmId, 'the farm'),
      department: readText(errors, 'department', i.department, 60, 'department'),
      notes: readText(errors, 'notes', i.notes, 2000, 'notes'),
      invoiceRef: readText(errors, 'invoiceRef', i.invoiceRef, 100, 'supplier invoice or receipt reference'),
      person: readText(errors, 'person', i.person, 80, 'the person'),
      expenseCategory: cleanText(i.expenseCategory),
    };
    if (v.expenseCategory && !(I.EXPENSE_CATEGORIES.some((c) => c[0] === v.expenseCategory) || U.isUuid(v.expenseCategory))) errors.expenseCategory = 'Choose an expense category from the list.';
    if (v.orderDate && v.expectedDate && v.expectedDate < v.orderDate) errors.expectedDate = 'The expected delivery cannot be before the order date.';
    v.poNumber = readText(errors, 'poNumber', i.poNumber, 30, 'the order number');
    if (isNew) {
      v.status = cleanText(i.status) || 'draft';
      if (['draft', 'pending_approval', 'approved', 'ordered'].indexOf(v.status) === -1) errors.status = 'Choose Draft, Pending approval, Approved or Ordered.';
    }
    const raw = Array.isArray(i.lines) ? i.lines : [];
    v.lines = raw.map((x, idx) => validateLine(errors, idx, x || {}));
    if (!raw.length) errors.lines = 'Add at least one item to the order.';
    if (raw.length > 100) errors.lines = 'An order can have up to 100 lines.';
    return { ok: !Object.keys(errors).length, errors, value: v };
  }

  const lineNet = (l) => m2(l.quantity * l.unitPrice - (l.discount || 0));
  const lineTotalOf = (lines) => m2(lines.reduce((n, l) => n + lineNet(l), 0));

  async function checkPORefs(s, v, today, isNew) {
    const sup = await r(s.suppliers.get(v.supplierId));
    if (!sup) fail({ supplierId: 'This supplier no longer exists.' });
    if (isNew && sup.archivedAt) fail({ supplierId: sup.name + ' is archived. Restore the supplier first, or choose another.' });
    if (v.farmId && !(await r(s.farms.get(v.farmId)))) fail({ farmId: 'This farm no longer exists.' });
    if (U.isUuid(v.expenseCategory)) {
      const o = await r(s.invOptions.get(v.expenseCategory));
      if (!o || o.kind !== 'expCategory') fail({ expenseCategory: 'This category no longer exists.' });
    }
    const e = {};
    core.checkNotFuture(e, 'orderDate', v.orderDate, today, 'The order date');
    if (Object.keys(e).length) fail(e);
    return sup;
  }

  async function buildLines(s, vLines, errors) {
    const out = [];
    for (let idx = 0; idx < vLines.length; idx++) {
      const l = vLines[idx];
      const item = await r(s.invItems.get(l.itemId));
      if (!item) errors['item_' + idx] = 'This item no longer exists.';
      out.push({ l, item });
    }
    return out;
  }

  function addHistory(po, status, person, ts, note) {
    po.history = (po.history || []).concat([{ status, at: ts, by: cleanText(person).slice(0, 80), note: cleanText(note).slice(0, 200) }]).slice(-40);
  }

  async function createPOInTx(s, v, ts, today, key) {
    const sup = await checkPORefs(s, v, today, true);
    const errors = {};
    const built = await buildLines(s, v.lines, errors);
    if (Object.keys(errors).length) fail(errors);
    if (v.poNumber) {
      if (await r(s.purchaseOrders.index('poNumberLower').get(v.poNumber.toLowerCase()))) fail({ poNumber: 'You already have an order with this number.' });
    }
    const poNumber = v.poNumber || (await nextNumber(s.purchaseOrders, 'poNumber', 'PO'));
    const po = {
      id: U.uuid(), poNumber, poNumberLower: poNumber.toLowerCase(), supplierId: v.supplierId, orderDate: v.orderDate, expectedDate: v.expectedDate, farmId: v.farmId, fieldId: '', cycleId: '', cropId: '',
      department: v.department, status: v.status, notes: v.notes, invoiceRef: v.invoiceRef, orderedBy: v.person, expenseCategory: v.expenseCategory, total: lineTotalOf(v.lines), receivedValue: 0, expenseId: '',
      history: [], submissionKey: key, createdAt: ts, updatedAt: ts,
    };
    addHistory(po, v.status, v.person, ts, 'Order created');
    await r(s.purchaseOrders.add(po));
    const lines = [];
    for (let idx = 0; idx < built.length; idx++) {
      const { l, item } = built[idx];
      const rec = {
        id: U.uuid(), purchaseOrderId: po.id, itemId: item.id, itemName: item.name, unit: item.unit, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount,
        lineTotal: lineNet(l), receivedQty: 0, receivedValue: 0, receivedDiscount: 0, notes: l.notes, sort: idx, createdAt: ts, updatedAt: ts,
      };
      await r(s.poItems.add(rec));
      lines.push(rec);
    }
    await logActivity(s, 'purchase_order.create', 'purchase_order', po.id, 'Purchase order created: ' + po.poNumber + ' from ' + sup.name, ts);
    return { po, lines, supplier: sup };
  }

  /** Creating or editing an order changes no stock and creates no expense. */
  async function createPurchaseOrder(input, opts) {
    const v = validatePO(input, true);
    if (!v.ok) fail(v.errors);
    const key = cleanKey(opts && opts.requestKey);
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const dup = await core.findByKey(s.purchaseOrders, key);
      if (dup) return { po: dup, lines: await r(s.poItems.index('purchaseOrderId').getAll(dup.id)), duplicate: true };
      const ts = U.now();
      const res = await createPOInTx(s, v.value, ts, await todayIn(s), key);
      await db.touchChange(s.settings, ts);
      return Object.assign(res, { duplicate: false });
    });
  }

  function recomputeStatus(po, lines) {
    if (po.status === 'cancelled') return po.status;
    const any = lines.some((l) => l.receivedQty > 0);
    if (!any) return po.status === 'received' || po.status === 'partially_received' ? 'ordered' : po.status;
    return lines.every((l) => l.receivedQty >= l.quantity - 0.0005) ? 'received' : 'partially_received';
  }

  /** Keeps the one expense of an order in step with the order's farm, department and category. */
  async function syncExpenseAllocation(s, po, exp, ts) {
    exp.farmId = po.farmId || '';
    exp.fieldId = '';
    exp.cycleId = '';
    exp.cropId = '';
    exp.department = po.department || '';
    exp.allocType = po.farmId ? 'farm' : po.department ? 'department' : '';
    stamp(exp, ts);
    await r(s.expenses.put(exp));
  }

  async function updatePurchaseOrder(id, input) {
    const v = validatePO(input, false);
    if (!v.ok) fail(v.errors);
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const po = await r(s.purchaseOrders.get(id));
      if (!po) throw new AppError('notfound', 'This purchase order no longer exists.');
      if (po.status === 'cancelled') throw new AppError('wrong_status', 'A cancelled order cannot be edited. Reopen it as a draft first.');
      const lines = await r(s.poItems.index('purchaseOrderId').getAll(id));
      const hasReceipts = lines.some((l) => l.receivedQty > 0);
      const today = await todayIn(s);
      const sup = await checkPORefs(s, v.value, today, false);
      if (hasReceipts && v.value.supplierId !== po.supplierId) fail({ supplierId: 'The supplier cannot be changed after goods have been received.' });
      if (v.value.poNumber && v.value.poNumber.toLowerCase() !== po.poNumberLower) {
        const clash = await r(s.purchaseOrders.index('poNumberLower').get(v.value.poNumber.toLowerCase()));
        if (clash && clash.id !== id) fail({ poNumber: 'You already have an order with this number.' });
      }
      const errors = {};
      const built = await buildLines(s, v.value.lines, errors);
      const keep = new Set();
      built.forEach(({ l }, idx) => {
        if (!l.id) return;
        const old = lines.find((x) => x.id === l.id);
        if (!old) {
          errors['item_' + idx] = 'This line no longer exists. Go back and open the order again.';
          return;
        }
        keep.add(old.id);
        if (old.receivedQty > 0) {
          if (l.itemId !== old.itemId) errors['item_' + idx] = 'The item cannot be changed after some of it has been received.';
          if (l.quantity < old.receivedQty) errors['qty_' + idx] = 'You have already received ' + old.receivedQty + '. The quantity cannot be lower than that.';
          if (l.unitPrice !== old.unitPrice) errors['price_' + idx] = 'The price of goods already received cannot be changed. The receipt keeps the price paid.';
          if (l.discount !== old.discount) errors['disc_' + idx] = 'The discount on goods already received cannot be changed.';
        }
      });
      lines.forEach((old) => {
        if (!keep.has(old.id) && old.receivedQty > 0) errors.lines = 'A line that has been received cannot be removed.';
      });
      if (Object.keys(errors).length) fail(errors);
      const ts = U.now();
      for (const old of lines) {
        if (!keep.has(old.id)) await r(s.poItems.delete(old.id));
      }
      const finalLines = [];
      for (let idx = 0; idx < built.length; idx++) {
        const { l, item } = built[idx];
        let rec = l.id ? lines.find((x) => x.id === l.id) : null;
        if (rec) {
          Object.assign(rec, { itemId: item.id, itemName: item.name, unit: item.unit, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, lineTotal: lineNet(l), notes: l.notes, sort: idx });
          stamp(rec, ts);
          await r(s.poItems.put(rec));
        } else {
          rec = {
            id: U.uuid(), purchaseOrderId: id, itemId: item.id, itemName: item.name, unit: item.unit, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount,
            lineTotal: lineNet(l), receivedQty: 0, receivedValue: 0, receivedDiscount: 0, notes: l.notes, sort: idx, createdAt: ts, updatedAt: ts,
          };
          await r(s.poItems.add(rec));
        }
        finalLines.push(rec);
      }
      const prevStatus = po.status;
      Object.assign(po, {
        supplierId: v.value.supplierId, orderDate: v.value.orderDate, expectedDate: v.value.expectedDate, farmId: v.value.farmId, department: v.value.department, notes: v.value.notes,
        invoiceRef: v.value.invoiceRef, expenseCategory: v.value.expenseCategory, total: lineTotalOf(finalLines),
      });
      if (v.value.poNumber) Object.assign(po, { poNumber: v.value.poNumber, poNumberLower: v.value.poNumber.toLowerCase() });
      if (v.value.person) po.orderedBy = v.value.person;
      po.status = recomputeStatus(po, finalLines);
      if (po.status !== prevStatus) addHistory(po, po.status, v.value.person, ts, 'Status updated after the order was edited');
      stamp(po, ts);
      await r(s.purchaseOrders.put(po));
      if (po.expenseId) {
        const exp = await r(s.expenses.get(po.expenseId));
        if (exp) {
          await syncExpenseAllocation(s, po, exp, ts);
          if (U.isUuid(po.expenseCategory) || po.expenseCategory) {
            exp.category = po.expenseCategory;
            await r(s.expenses.put(exp));
          }
        }
      }
      await logActivity(s, 'purchase_order.update', 'purchase_order', id, 'Purchase order updated: ' + po.poNumber + ' from ' + sup.name, ts);
      await db.touchChange(s.settings, ts);
      return { po, lines: finalLines };
    });
  }

  async function setPurchaseStatus(id, status, input) {
    const i = input || {};
    const errors = {};
    const person = readText(errors, 'person', i.person, 80, 'the person');
    const note = readText(errors, 'note', i.note, 200, 'note');
    if (Object.keys(errors).length) fail(errors);
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const po = await r(s.purchaseOrders.get(id));
      if (!po) throw new AppError('notfound', 'This purchase order no longer exists.');
      if ((PO_MOVES[po.status] || []).indexOf(status) === -1) {
        throw new AppError('wrong_status', 'An order that is ' + poLabel(po.status).toLowerCase() + ' cannot be changed to ' + poLabel(status).toLowerCase() + '.');
      }
      const lines = await r(s.poItems.index('purchaseOrderId').getAll(id));
      if (status === 'draft' && lines.some((l) => l.receivedQty > 0)) throw new AppError('wrong_status', 'Goods have been received on this order, so it cannot go back to a draft.');
      const ts = U.now();
      po.status = status;
      addHistory(po, status, person, ts, note);
      stamp(po, ts);
      await r(s.purchaseOrders.put(po));
      await logActivity(s, 'purchase_order.status', 'purchase_order', id, po.poNumber + ' is now ' + poLabel(status).toLowerCase(), ts);
      await db.touchChange(s.settings, ts);
      return po;
    });
  }

  /** Only an order that never received anything can be deleted (a draft, pending or cancelled order). */
  async function deletePurchaseOrder(id) {
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const po = await r(s.purchaseOrders.get(id));
      if (!po) throw new AppError('notfound', 'This purchase order no longer exists.');
      const receipts = await r(s.receipts.index('purchaseOrderId').count(id));
      if (receipts || po.expenseId || ['draft', 'pending_approval', 'cancelled'].indexOf(po.status) === -1) {
        throw new AppError('in_use', 'Only a draft, pending or cancelled order with nothing received can be deleted. Cancel this order instead; its history is kept.');
      }
      const lineKeys = await r(s.poItems.index('purchaseOrderId').getAllKeys(id));
      await Promise.all(lineKeys.map((k) => r(s.poItems.delete(k))));
      await r(s.purchaseOrders.delete(id));
      const ts = U.now();
      await logActivity(s, 'purchase_order.delete', 'purchase_order', id, 'Purchase order deleted: ' + po.poNumber, ts);
      await db.touchChange(s.settings, ts);
      return true;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Payments                                                            */
  /* ------------------------------------------------------------------ */

  function validatePayment(input, requireAmount) {
    const i = input || {};
    const errors = {};
    const v = {
      amount: readMoney(errors, 'payAmount', i.amount, 'the amount paid', requireAmount),
      date: readDate(errors, 'payDate', i.date, 'payment date', true),
      method: cleanText(i.method),
      reference: readText(errors, 'payReference', i.reference, 100, 'payment reference'),
      person: readText(errors, 'payPerson', i.person, 80, 'the person who paid'),
      notes: readText(errors, 'payNotes', i.notes, 500, 'notes'),
    };
    if (!PAYMENT_METHODS.some((m) => m[0] === v.method)) errors.payMethod = 'Choose how it was paid.';
    if (!errors.payAmount && v.amount !== null && !(v.amount > 0)) errors.payAmount = 'The amount paid must be more than zero.';
    return { ok: !Object.keys(errors).length, errors, value: v };
  }

  /** Adds a payment to an expense inside an open transaction. The payment can never be more than what is still owed. */
  async function payInTx(s, exp, p, ts, today, key, receiptId) {
    const e = {};
    core.checkNotFuture(e, 'payDate', p.date, today, 'The payment date');
    if (Object.keys(e).length) fail(e);
    await settleExpense(s, exp, ts);
    if (p.amount > exp.balance + 0.005) {
      throw new ValidationError({ payAmount: 'This is more than the ' + exp.balance + ' that is still owed. Enter ' + exp.balance + ' or less.' });
    }
    const pay = {
      id: U.uuid(), expenseId: exp.id, supplierId: exp.supplierId || '', amount: m2(p.amount), paidDate: p.date, method: p.method || '', reference: p.reference || '', person: p.person || '',
      notes: p.notes || '', receiptId: receiptId || '', submissionKey: key || '', createdAt: ts, updatedAt: ts,
    };
    await r(s.expensePayments.add(pay));
    await settleExpense(s, exp, ts);
    await logActivity(s, 'expense_payment.create', 'expense_payment', pay.id, 'Payment recorded: ' + pay.amount + ' for ' + exp.description, ts);
    return pay;
  }

  async function recordPayment(expenseId, input, opts) {
    const v = validatePayment(input, true);
    if (!v.ok) fail(v.errors);
    const key = cleanKey(opts && opts.requestKey);
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const dup = await core.findByKey(s.expensePayments, key);
      if (dup) return { payment: dup, expense: await r(s.expenses.get(dup.expenseId)), duplicate: true };
      const exp = await r(s.expenses.get(expenseId));
      if (!exp) throw new AppError('notfound', 'This expense no longer exists.');
      const ts = U.now();
      const pay = await payInTx(s, exp, v.value, ts, await todayIn(s), key, '');
      await db.touchChange(s.settings, ts);
      return { payment: pay, expense: exp, duplicate: false };
    });
  }

  /** A payment recorded by mistake can be removed. The removal is written to the activity log. */
  async function removePayment(paymentId) {
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const pay = await r(s.expensePayments.get(paymentId));
      if (!pay) throw new AppError('notfound', 'This payment no longer exists.');
      const exp = await r(s.expenses.get(pay.expenseId));
      await r(s.expensePayments.delete(paymentId));
      const ts = U.now();
      if (exp) await settleExpense(s, exp, ts);
      await logActivity(s, 'expense_payment.delete', 'expense_payment', paymentId, 'Payment removed: ' + pay.amount + (exp ? ' from ' + exp.description : ''), ts);
      await db.touchChange(s.settings, ts);
      return exp;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Receiving goods                                                     */
  /* ------------------------------------------------------------------ */

  function validateReceipt(input) {
    const i = input || {};
    const errors = {};
    const v = {
      deliveryDate: readDate(errors, 'deliveryDate', i.deliveryDate, 'delivery date', true),
      invoiceRef: readText(errors, 'invoiceRef', i.invoiceRef, 100, 'supplier invoice or receipt reference'),
      receivedBy: readText(errors, 'receivedBy', i.receivedBy, 80, 'the person who received the goods'),
      notes: readText(errors, 'notes', i.notes, 2000, 'notes'),
      lines: [],
    };
    (Array.isArray(i.lines) ? i.lines : []).forEach((x, idx) => {
      if (!x) return;
      const k = (f) => f + '_' + (x.poItemId || idx);
      const raw = x.quantity;
      if (raw === '' || raw == null || H.parseNum(raw) === 0) return; // a line with nothing received is skipped
      const l = { poItemId: readId(errors, k('rq'), x.poItemId, 'the order line', true) };
      l.quantity = readQty(errors, k('rq'), x.quantity, 'the quantity received', true);
      l.unitPrice = readNumMoney(errors, k('rp'), x.unitPrice, 'the price');
      l.batchNo = readText(errors, k('rb'), x.batchNo, 40, 'batch or lot').replace(/\|/g, '/');
      l.expiryDate = readDate(errors, k('re'), x.expiryDate, 'expiry date');
      l.locationId = readId(errors, k('rl'), x.locationId, 'the storage location');
      l.notes = readText(errors, k('rn'), x.notes, 300, 'notes');
      v.lines.push(l);
    });
    if (!v.lines.length && !Object.keys(errors).length) errors.lines = 'Enter the quantity you received for at least one item.';
    const mode = cleanText(i.payMode) || 'credit';
    if (['credit', 'full', 'part'].indexOf(mode) === -1) errors.payMode = 'Choose how it was paid.';
    v.payMode = mode;
    v.payment = null;
    if (mode !== 'credit') {
      const p = validatePayment({ amount: mode === 'part' ? i.payAmount : '1', date: i.payDate || i.deliveryDate, method: i.payMethod, reference: i.payReference, person: i.payPerson, notes: '' }, true);
      Object.assign(errors, p.errors);
      v.payment = p.value;
      v.payment.mode = mode;
    }
    return { ok: !Object.keys(errors).length, errors, value: v };
  }

  /** The kind of expense a delivery is: chosen on the order, otherwise the category of the item with the highest value. */
  async function inferExpenseCategory(s, po, recLines) {
    if (po.expenseCategory) return po.expenseCategory;
    let best = null;
    for (const l of recLines) {
      const item = await r(s.invItems.get(l.itemId));
      if (!item) continue;
      if (!best || l.netValue > best.v) best = { v: l.netValue, cat: item.category };
    }
    return best ? (I.CATEGORY_TO_EXPENSE[best.cat] || 'other') : 'other';
  }

  /**
   * Receives goods against an order inside an open transaction: stock, receipt, order status, the order's single expense
   * and (optionally) the payment. Everything in one place so it succeeds or fails together.
   */
  async function receiveInTx(s, poId, rv, ts, today, key) {
    const po = await r(s.purchaseOrders.get(poId));
    if (!po) throw new AppError('notfound', 'This purchase order no longer exists.');
    if (RECEIVABLE.indexOf(po.status) === -1) {
      const why = po.status === 'received' ? 'Everything on this order has already been received.'
        : po.status === 'cancelled' ? 'This order is cancelled. Reopen it as a draft and mark it as ordered first.' : 'Mark the order as Ordered before you receive goods.';
      throw new AppError('wrong_status', why);
    }
    const e0 = {};
    core.checkNotFuture(e0, 'deliveryDate', rv.deliveryDate, today, 'The delivery date');
    if (Object.keys(e0).length) fail(e0);
    const sup = await r(s.suppliers.get(po.supplierId));
    const lines = await r(s.poItems.index('purchaseOrderId').getAll(poId));
    const lineMap = new Map(lines.map((l) => [l.id, l]));
    const errors = {};
    const recLines = [];
    const seen = new Set();
    for (const x of rv.lines) {
      const ln = lineMap.get(x.poItemId);
      const k = 'rq_' + x.poItemId;
      if (!ln) {
        errors[k] = 'This line is not on the order.';
        continue;
      }
      if (seen.has(ln.id)) {
        errors[k] = 'This line appears twice.';
        continue;
      }
      seen.add(ln.id);
      const remaining = q3(ln.quantity - ln.receivedQty);
      if (x.quantity > remaining + 0.0005) {
        errors[k] = remaining <= 0 ? ln.itemName + ' has already been fully received.' : 'Only ' + remaining + ' ' + ln.unit + ' of ' + ln.itemName + ' is still to come. To receive more, raise the quantity on the order first.';
        continue;
      }
      const price = x.unitPrice != null ? x.unitPrice : ln.unitPrice;
      const gross = m2(x.quantity * price);
      const cumulative = q3(ln.receivedQty + x.quantity);
      let disc = cumulative >= ln.quantity - 0.0005 ? m2(ln.discount - ln.receivedDiscount) : m2(ln.discount * x.quantity / ln.quantity);
      disc = Math.max(0, Math.min(disc, gross));
      const loc = x.locationId;
      if (loc && !(await r(s.invLocations.get(loc)))) errors['rl_' + ln.id] = 'This storage location no longer exists.';
      recLines.push({ ln, x, price, gross, disc, net: m2(gross - disc) });
    }
    if (Object.keys(errors).length) fail(errors);
    const receiptNo = await nextNumber(s.receipts, 'receiptNo', 'GRN');
    const receiptId = U.uuid();
    const out = [];
    for (const rl of recLines) {
      const item = await core.loadActiveItem(s, rl.ln.itemId);
      const mv = await core.postIn(s, item, {
        type: 'receive', date: rv.deliveryDate, quantity: rl.x.quantity, totalValue: rl.net, locationId: rl.x.locationId || item.defaultLocationId || '', batchNo: rl.x.batchNo,
        expiryDate: rl.x.expiryDate, reference: rv.invoiceRef || po.poNumber, person: rv.receivedBy, notes: rl.x.notes, purchaseOrderId: po.id, receiptId,
      }, ts);
      rl.ln.receivedQty = q3(rl.ln.receivedQty + rl.x.quantity);
      rl.ln.receivedValue = m2(rl.ln.receivedValue + rl.net);
      rl.ln.receivedDiscount = m2(rl.ln.receivedDiscount + rl.disc);
      stamp(rl.ln, ts);
      await r(s.poItems.put(rl.ln));
      out.push({
        poItemId: rl.ln.id, itemId: item.id, itemName: item.name, unit: item.unit, quantity: rl.x.quantity, unitPrice: rl.price, discount: rl.disc, netValue: rl.net,
        batchNo: mv.lots[0].batchNo, expiryDate: mv.lots[0].expiryDate, locationId: mv.locationId, notes: cleanText(rl.x.notes).slice(0, 300), movementId: mv.id, lotId: mv.lots[0].lotId,
      });
    }
    const total = m2(out.reduce((n, l) => n + l.netValue, 0));
    const receipt = {
      id: receiptId, receiptNo, purchaseOrderId: po.id, poNumber: po.poNumber, supplierId: po.supplierId, deliveryDate: rv.deliveryDate, invoiceRef: rv.invoiceRef, receivedBy: rv.receivedBy,
      notes: rv.notes, lines: out, total, voidedAt: '', voidReason: '', voidedBy: '', submissionKey: key || '', createdAt: ts, updatedAt: ts,
    };
    await r(s.receipts.add(receipt));

    po.receivedValue = m2(po.receivedValue + total);
    const prev = po.status;
    po.status = recomputeStatus(po, lines);
    if (po.status !== prev) addHistory(po, po.status, rv.receivedBy, ts, receiptNo + ' received');
    stamp(po, ts);

    // The ONE expense of this order. Found by its permanent link; created only if there is none.
    let exp = po.expenseId ? await r(s.expenses.get(po.expenseId)) : null;
    if (!exp) exp = await r(s.expenses.index('purchaseOrderId').get(po.id));
    if (po.expenseId && !exp) throw new AppError('damaged', 'The expense of this order is missing, so the delivery was not saved. Restore a backup or contact support before receiving more goods.');
    if (!exp) {
      exp = {
        id: U.uuid(), kind: 'purchase', description: 'Purchase ' + po.poNumber + (sup ? ' from ' + sup.name : ''), category: await inferExpenseCategory(s, po, out), amount: 0, incurredDate: rv.deliveryDate,
        accruals: [], allocType: po.farmId ? 'farm' : po.department ? 'department' : '', farmId: po.farmId || '', fieldId: '', cycleId: '', cropId: '', department: po.department || '', supplierId: po.supplierId,
        payee: sup ? sup.name : '', paymentMethod: '', receiptRef: '', notes: '', amountPaid: 0, balance: 0, paymentStatus: 'unpaid', lastPaidDate: '', purchaseOrderId: po.id,
        person: rv.receivedBy, submissionKey: '', createdAt: ts, updatedAt: ts,
      };
      await r(s.expenses.add(exp));
    }
    po.expenseId = exp.id;
    await r(s.purchaseOrders.put(po));
    exp.accruals = (exp.accruals || []).concat([{ receiptId, date: rv.deliveryDate, amount: total }]);
    exp.amount = m2(exp.accruals.reduce((n, a) => n + a.amount, 0));
    exp.incurredDate = exp.accruals.reduce((d, a) => (a.date < d ? a.date : d), exp.accruals[0].date);
    if (!exp.receiptRef && rv.invoiceRef) exp.receiptRef = rv.invoiceRef;
    await settleExpense(s, exp, ts);

    let payment = null;
    if (rv.payment) {
      const amount = rv.payment.mode === 'full' ? total : rv.payment.amount;
      payment = await payInTx(s, exp, Object.assign({}, rv.payment, { amount, date: rv.payment.date || rv.deliveryDate }), ts, today, '', receiptId);
    }
    await logActivity(s, 'goods_receipt.create', 'goods_receipt', receiptId, 'Goods received: ' + receiptNo + ' for ' + po.poNumber + ' (' + total + ')', ts);
    return { receipt, po, expense: exp, payment, lines };
  }

  /** Records a delivery. Partial deliveries are allowed. Only the quantities received here increase stock. */
  async function receiveGoods(poId, input, opts) {
    const v = validateReceipt(input);
    if (!v.ok) fail(v.errors);
    const key = cleanKey(opts && opts.requestKey);
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const dup = await core.findByKey(s.receipts, key);
      if (dup) {
        const po = await r(s.purchaseOrders.get(dup.purchaseOrderId));
        return { receipt: dup, po, expense: po && po.expenseId ? await r(s.expenses.get(po.expenseId)) : null, duplicate: true };
      }
      const ts = U.now();
      const res = await receiveInTx(s, poId, v.value, ts, await todayIn(s), key);
      await db.touchChange(s.settings, ts);
      return Object.assign(res, { duplicate: false });
    });
  }

  /**
   * The quick "Record purchase": creates the order, receives everything on it (stock in), creates its one expense and
   * records the payment (or the amount still owed to the supplier), all in ONE transaction.
   */
  async function recordPurchase(input, opts) {
    const i = input || {};
    const v = validatePO(Object.assign({}, i, { status: 'ordered' }), true);
    const recLines = (v.value.lines || []).map((l, idx) => ({
      poItemId: 'idx' + idx, quantity: l.quantity, unitPrice: l.unitPrice, batchNo: ((i.lines || [])[idx] || {}).batchNo, expiryDate: ((i.lines || [])[idx] || {}).expiryDate,
      locationId: ((i.lines || [])[idx] || {}).locationId, notes: '',
    }));
    const tmpIds = recLines.map(() => U.uuid());
    const rcv = validateReceipt({
      deliveryDate: i.deliveryDate || i.orderDate, invoiceRef: i.invoiceRef, receivedBy: i.receivedBy || i.person, notes: '', lines: recLines.map((l, idx) => Object.assign({}, l, { poItemId: tmpIds[idx] })),
      payMode: i.payMode, payAmount: i.payAmount, payDate: i.payDate, payMethod: i.payMethod, payReference: i.payReference, payPerson: i.payPerson || i.person,
    });
    const errors = Object.assign({}, v.errors);
    Object.keys(rcv.errors).forEach((k) => {
      const mk = /^(r[bel])_([0-9a-f-]{36})$/.exec(k);
      if (mk && tmpIds.indexOf(mk[2]) !== -1) errors[mk[1] + '_' + tmpIds.indexOf(mk[2])] = rcv.errors[k];
      else if (!/^(rq|rp|rn)_/.test(k) && k !== 'lines') errors[k] = rcv.errors[k];
    });
    if (Object.keys(errors).length) fail(errors);
    const key = cleanKey(opts && opts.requestKey);
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const dup = await core.findByKey(s.purchaseOrders, key);
      if (dup) {
        return { po: dup, expense: dup.expenseId ? await r(s.expenses.get(dup.expenseId)) : null, duplicate: true };
      }
      const ts = U.now();
      const today = await todayIn(s);
      const created = await createPOInTx(s, v.value, ts, today, key);
      // receive every line in full, at the typed batch / expiry / location
      const rv = Object.assign({}, rcv.value, {
        lines: created.lines.map((ln, idx) => ({
          poItemId: ln.id, quantity: ln.quantity, unitPrice: ln.unitPrice, batchNo: recLines[idx].batchNo ? cleanText(recLines[idx].batchNo).replace(/\|/g, '/').slice(0, 40) : '',
          expiryDate: recLines[idx].expiryDate && isDate(recLines[idx].expiryDate) ? recLines[idx].expiryDate : '', locationId: U.isUuid(recLines[idx].locationId) ? recLines[idx].locationId : '', notes: '',
        })),
      });
      const res = await receiveInTx(s, created.po.id, rv, ts, today, '');
      await db.touchChange(s.settings, ts);
      return Object.assign(res, { duplicate: false });
    });
  }

  /**
   * Undoes a delivery that was recorded wrongly. It is only possible while all of that delivery's stock is still in the store
   * (nothing has been issued from those batches) and while the payments do not exceed what is left of the expense.
   * The original movements stay; reversing movements are added. The receipt is marked as reversed with a reason and a person.
   */
  async function voidReceipt(receiptId, input) {
    const i = input || {};
    const errors = {};
    const reason = readText(errors, 'reason', i.reason, 300, 'the reason', true);
    const person = readText(errors, 'person', i.person, 80, 'the person responsible', true);
    if (Object.keys(errors).length) fail(errors);
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const rc = await r(s.receipts.get(receiptId));
      if (!rc) throw new AppError('notfound', 'This delivery no longer exists.');
      if (rc.voidedAt) throw new AppError('already_void', 'This delivery was already reversed.');
      const po = await r(s.purchaseOrders.get(rc.purchaseOrderId));
      const exp = po && po.expenseId ? await r(s.expenses.get(po.expenseId)) : null;
      if (!po || !exp) throw new AppError('damaged', 'The order or expense of this delivery is missing, so it cannot be reversed.');
      const newAmount = m2(exp.amount - rc.total);
      await settleExpense(s, exp, U.now());
      if (newAmount < exp.amountPaid - 0.005) {
        throw new AppError('payments_exist', 'Payments of ' + exp.amountPaid + ' have been recorded for this purchase. Remove or reduce the payments first, then reverse the delivery.');
      }
      const today = await todayIn(s);
      const ts = U.now();
      for (const line of rc.lines) {
        const item = await r(s.invItems.get(line.itemId));
        const lot = await r(s.invLots.get(line.lotId));
        if (!item || !lot || lot.quantity < line.quantity - 0.0005) {
          throw new AppError('stock_used', 'Some of the ' + line.itemName + ' from this delivery has already been issued or moved, so the delivery cannot be reversed. Record the difference as a stock adjustment instead.');
        }
        await core.postOut(s, item, {
          type: 'receive_reversal', mode: 'any', date: today, quantity: line.quantity, lotId: line.lotId, valueOverride: line.netValue, reversesId: line.movementId,
          purchaseOrderId: po.id, receiptId: rc.id, reason, person, reference: rc.receiptNo, locationId: lot.locationId || '',
        }, ts, today);
        const ln = await r(s.poItems.get(line.poItemId));
        if (ln) {
          ln.receivedQty = q3(Math.max(0, ln.receivedQty - line.quantity));
          ln.receivedValue = m2(Math.max(0, ln.receivedValue - line.netValue));
          ln.receivedDiscount = m2(Math.max(0, ln.receivedDiscount - line.discount));
          stamp(ln, ts);
          await r(s.poItems.put(ln));
        }
      }
      rc.voidedAt = ts;
      rc.voidReason = reason;
      rc.voidedBy = person;
      stamp(rc, ts);
      await r(s.receipts.put(rc));
      const lines = await r(s.poItems.index('purchaseOrderId').getAll(po.id));
      po.receivedValue = m2(Math.max(0, po.receivedValue - rc.total));
      const prev = po.status;
      po.status = recomputeStatus(po, lines);
      if (po.status !== prev) addHistory(po, po.status, person, ts, rc.receiptNo + ' reversed');
      stamp(po, ts);
      await r(s.purchaseOrders.put(po));
      exp.accruals = (exp.accruals || []).filter((a) => a.receiptId !== rc.id);
      exp.amount = m2(exp.accruals.reduce((n, a) => n + a.amount, 0));
      if (exp.accruals.length) exp.incurredDate = exp.accruals.reduce((d, a) => (a.date < d ? a.date : d), exp.accruals[0].date);
      await settleExpense(s, exp, ts);
      await logActivity(s, 'goods_receipt.void', 'goods_receipt', rc.id, 'Delivery reversed: ' + rc.receiptNo + ' for ' + po.poNumber + ' (' + reason + ')', ts);
      await db.touchChange(s.settings, ts);
      return { receipt: rc, po, expense: exp };
    });
  }

  /* ------------------------------------------------------------------ */
  /* Expenses                                                            */
  /* ------------------------------------------------------------------ */

  function validateExpense(input, purchase) {
    const i = input || {};
    const errors = {};
    const v = {};
    v.category = cleanText(i.category);
    if (!v.category) errors.category = 'Choose a category.';
    else if (!(I.EXPENSE_CATEGORIES.some((c) => c[0] === v.category) || U.isUuid(v.category))) errors.category = 'Choose a category from the list.';
    v.notes = readText(errors, 'notes', i.notes, 2000, 'notes');
    v.allocType = cleanText(i.allocType);
    if (!ALLOC_TYPES.some((a) => a[0] === v.allocType)) errors.allocType = 'Choose what the cost belongs to.';
    v.farmId = readId(errors, 'farmId', i.farmId, 'the farm');
    v.fieldId = readId(errors, 'fieldId', i.fieldId, 'the field');
    v.cycleId = readId(errors, 'cycleId', i.cycleId, 'the crop cycle');
    v.department = readText(errors, 'department', i.department, 60, 'department');
    if (v.allocType === 'farm' && !v.farmId) errors.farmId = 'Choose the farm.';
    if (v.allocType === 'department' && !v.department) errors.department = 'Enter or choose the department.';
    if (v.allocType === 'field' && !v.fieldId) errors.fieldId = 'Choose the field.';
    if (v.allocType === 'cycle' && !v.cycleId) errors.cycleId = 'Choose the crop cycle.';
    if (purchase) {
      if (v.allocType === 'field' || v.allocType === 'cycle') errors.allocType = 'Goods bought through a purchase order reach a field or crop cycle when they are issued from stock. Choose a farm or department here.';
      return { ok: !Object.keys(errors).length, errors, value: v };
    }
    v.description = readText(errors, 'description', i.description, 200, 'a description', true);
    v.amount = readMoney(errors, 'amount', i.amount, 'the amount', true);
    if (!errors.amount && v.amount !== null && !(v.amount > 0)) errors.amount = 'The amount must be more than zero.';
    v.incurredDate = readDate(errors, 'incurredDate', i.incurredDate, 'date', true);
    v.supplierId = readId(errors, 'supplierId', i.supplierId, 'the supplier');
    v.payee = readText(errors, 'payee', i.payee, 100, 'payee');
    v.paymentMethod = cleanText(i.paymentMethod);
    if (!PAYMENT_METHODS.some((m) => m[0] === v.paymentMethod)) errors.paymentMethod = 'Choose how it was paid.';
    v.receiptRef = readText(errors, 'receiptRef', i.receiptRef, 100, 'receipt or invoice reference');
    v.person = readText(errors, 'person', i.person, 80, 'the person');
    return { ok: !Object.keys(errors).length, errors, value: v };
  }

  /** Fills farmId / fieldId / cycleId / cropId / department from the chosen allocation. */
  async function applyAllocation(s, v) {
    const keep = { allocType: v.allocType };
    if (v.allocType === '' || v.allocType === 'admin' || v.allocType === 'department') {
      v.fieldId = '';
      v.cycleId = '';
      if (v.allocType === '') v.farmId = '';
      if (v.allocType === '' ) v.department = '';
      if (v.allocType === 'admin') v.department = 'Administration';
    }
    if (v.allocType === 'farm') {
      v.fieldId = '';
      v.cycleId = '';
      v.department = '';
    }
    if (v.allocType === 'field') {
      v.cycleId = '';
      v.department = '';
    }
    if (v.allocType === 'cycle') {
      v.department = '';
    }
    await I.core.resolveAllocation(s, v);
    Object.assign(v, keep);
  }

  async function checkExpenseRefs(s, v) {
    if (v.supplierId && !(await r(s.suppliers.get(v.supplierId)))) fail({ supplierId: 'This supplier no longer exists.' });
    if (U.isUuid(v.category)) {
      const o = await r(s.invOptions.get(v.category));
      if (!o || o.kind !== 'expCategory') fail({ category: 'This category no longer exists.' });
    }
  }

  /**
   * A quick expense. Payment: paid (default), partly paid or unpaid. Paying creates a real payment record with its own date,
   * so the date the cost was incurred and the date it was paid are kept apart.
   */
  async function createExpense(input, opts) {
    const i = input || {};
    const v = validateExpense(i, false);
    const errors = Object.assign({}, v.errors);
    const payStatus = cleanText(i.payStatus) || 'paid';
    if (!PAY_STATUS.some((p) => p[0] === payStatus)) errors.payStatus = 'Choose Paid, Partly paid or Unpaid.';
    let pay = null;
    if (!errors.payStatus && payStatus !== 'unpaid') {
      const amount = payStatus === 'paid' ? v.value.amount : H.readNum(errors, 'amountPaid', i.amountPaid, { label: 'the amount paid', max: MAX_MONEY, dp: 2, positive: true, required: true });
      if (payStatus === 'partial' && amount != null && v.value.amount != null && !errors.amountPaid && amount >= v.value.amount) errors.amountPaid = 'A part payment must be less than the full amount. Choose Paid instead.';
      const p = validatePayment({ amount: amount == null ? '1' : amount, date: i.paidDate || v.value.incurredDate, method: i.payMethod || v.value.paymentMethod, reference: v.value.receiptRef, person: i.payPerson || v.value.person, notes: '' }, true);
      Object.keys(p.errors).forEach((k) => { if (k === 'payDate') errors.paidDate = p.errors[k]; else if (k !== 'payAmount') errors[k] = p.errors[k]; });
      pay = p.value;
    }
    if (Object.keys(errors).length) fail(errors);
    const key = cleanKey(opts && opts.requestKey);
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const dup = await core.findByKey(s.expenses, key);
      if (dup) return { expense: dup, duplicate: true };
      await checkExpenseRefs(s, v.value);
      const rec = Object.assign({}, v.value);
      await applyAllocation(s, rec);
      const today = await todayIn(s);
      const e2 = {};
      core.checkNotFuture(e2, 'incurredDate', rec.incurredDate, today, 'The date');
      if (Object.keys(e2).length) fail(e2);
      const ts = U.now();
      const exp = Object.assign({ id: U.uuid(), kind: 'manual' }, rec, {
        accruals: [], amountPaid: 0, balance: rec.amount, paymentStatus: 'unpaid', lastPaidDate: '', submissionKey: key, createdAt: ts, updatedAt: ts,
      });
      await r(s.expenses.add(exp));
      if (pay) await payInTx(s, exp, Object.assign({}, pay, { amount: payStatus === 'paid' ? exp.amount : pay.amount }), ts, today, '', '');
      await logActivity(s, 'expense.create', 'expense', exp.id, 'Expense recorded: ' + exp.description + ' (' + exp.amount + ')', ts);
      await db.touchChange(s.settings, ts);
      return { expense: exp, duplicate: false };
    });
  }

  async function updateExpense(id, input) {
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const exp = await r(s.expenses.get(id));
      if (!exp) throw new AppError('notfound', 'This expense no longer exists.');
      const purchase = exp.kind === 'purchase';
      const v = validateExpense(input || {}, purchase);
      if (!v.ok) fail(v.errors);
      await checkExpenseRefs(s, v.value);
      const rec = Object.assign({}, v.value);
      await applyAllocation(s, rec);
      await settleExpense(s, exp, U.now());
      const ts = U.now();
      if (purchase) {
        Object.assign(exp, { category: rec.category, notes: rec.notes, allocType: rec.allocType, farmId: rec.farmId, fieldId: '', cycleId: '', cropId: '', department: rec.department });
      } else {
        if (rec.amount < exp.amountPaid - 0.005) fail({ amount: 'This is less than the ' + exp.amountPaid + ' already paid. Remove or reduce the payments first.' });
        const e2 = {};
        core.checkNotFuture(e2, 'incurredDate', rec.incurredDate, await todayIn(s), 'The date');
        if (Object.keys(e2).length) fail(e2);
        Object.assign(exp, rec);
      }
      await settleExpense(s, exp, ts);
      await logActivity(s, 'expense.update', 'expense', id, 'Expense updated: ' + exp.description, ts);
      await db.touchChange(s.settings, ts);
      return exp;
    });
  }

  /** A quick expense can be deleted (with its payments and receipt photographs). An expense created by a purchase order cannot: reverse the delivery instead. */
  async function deleteExpense(id) {
    return withTx(ALL_STORES, 'readwrite', async (s) => {
      const exp = await r(s.expenses.get(id));
      if (!exp) throw new AppError('notfound', 'This expense no longer exists.');
      if (exp.kind === 'purchase') throw new AppError('in_use', 'This expense belongs to a purchase order and follows what was received. To remove it, reverse the delivery on the order.');
      const payKeys = await r(s.expensePayments.index('expenseId').getAllKeys(id));
      await Promise.all(payKeys.map((k) => r(s.expensePayments.delete(k))));
      const photoKeys = await r(s.photos.index('ownerId').getAllKeys(id));
      await Promise.all(photoKeys.map((k) => r(s.photos.delete(k))));
      await r(s.expenses.delete(id));
      const ts = U.now();
      await logActivity(s, 'expense.delete', 'expense', id, 'Expense deleted: ' + exp.description + ' (' + exp.amount + ')', ts);
      await db.touchChange(s.settings, ts);
      return true;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Reading, filtering and figures                                      */
  /* ------------------------------------------------------------------ */

  async function loadAll() {
    return withTx([STORE.SUPPLIERS, STORE.PURCHASE_ORDERS, STORE.PO_ITEMS, STORE.RECEIPTS, STORE.EXPENSES, STORE.EXPENSE_PAYMENTS], 'readonly', async (s) => {
      const [suppliers, pos, lines, receipts, expenses, payments] = await Promise.all([
        r(s.suppliers.getAll()), r(s.purchaseOrders.getAll()), r(s.poItems.getAll()), r(s.receipts.getAll()), r(s.expenses.getAll()), r(s.expensePayments.getAll()),
      ]);
      suppliers.sort((a, b) => (a.nameLower < b.nameLower ? -1 : 1));
      pos.sort((a, b) => (a.orderDate !== b.orderDate ? (a.orderDate < b.orderDate ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
      lines.sort((a, b) => a.sort - b.sort);
      receipts.sort((a, b) => (a.deliveryDate !== b.deliveryDate ? (a.deliveryDate < b.deliveryDate ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
      expenses.sort((a, b) => (a.incurredDate !== b.incurredDate ? (a.incurredDate < b.incurredDate ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
      payments.sort((a, b) => (a.paidDate !== b.paidDate ? (a.paidDate < b.paidDate ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
      return { suppliers, pos, lines, receipts, expenses, payments };
    });
  }

  const inRange = (ymd, from, to) => !!ymd && (!from || ymd >= from) && (!to || ymd <= to);

  /** Payment state of an order, from its one expense: none (nothing received yet), unpaid, partial or paid. */
  function poPayment(po, expensesById) {
    const e = po.expenseId ? expensesById.get(po.expenseId) : null;
    if (!e || !(e.amount > 0)) return { status: 'none', expense: e || null, owed: 0, paid: 0 };
    return { status: e.paymentStatus, expense: e, owed: e.balance, paid: e.amountPaid };
  }

  /** Procurement history. f: q (order number, supplier, item), supplierId, itemId, from, to, status, farmId, payment ('none'|'unpaid'|'partial'|'paid'). */
  function filterPurchases(d, f) {
    const sup = new Map(d.suppliers.map((x) => [x.id, x]));
    const ex = new Map(d.expenses.map((x) => [x.id, x]));
    const linesBy = new Map();
    d.lines.forEach((l) => {
      if (!linesBy.has(l.purchaseOrderId)) linesBy.set(l.purchaseOrderId, []);
      linesBy.get(l.purchaseOrderId).push(l);
    });
    const q = cleanText(f && f.q).toLowerCase();
    return d.pos.filter((po) => {
      const ls = linesBy.get(po.id) || [];
      if (f.supplierId && po.supplierId !== f.supplierId) return false;
      if (f.status && po.status !== f.status) return false;
      if (f.farmId && po.farmId !== f.farmId) return false;
      if (f.itemId && !ls.some((l) => l.itemId === f.itemId)) return false;
      if ((f.from || f.to) && !inRange(po.orderDate, f.from, f.to)) return false;
      if (f.payment && poPayment(po, ex).status !== f.payment) return false;
      if (q) {
        const hay = [po.poNumber, (sup.get(po.supplierId) || {}).name, po.invoiceRef, po.notes].concat(ls.map((l) => l.itemName)).join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  /** f: from, to (any dated part of the expense), category, farmId, cycleId, supplierId, payment, kind, q. Purchases with nothing received yet are left out. */
  function filterExpenses(list, f) {
    const q = cleanText(f && f.q).toLowerCase();
    return list.filter((e) => {
      if (e.kind === 'purchase' && !(e.amount > 0)) return false;
      if ((f.from || f.to) && !slices(e).some((x) => inRange(x.date, f.from, f.to))) return false;
      if (f.category && e.category !== f.category) return false;
      if (f.farmId && e.farmId !== f.farmId) return false;
      if (f.cycleId && e.cycleId !== f.cycleId) return false;
      if (f.supplierId && e.supplierId !== f.supplierId) return false;
      if (f.payment && e.paymentStatus !== f.payment) return false;
      if (f.kind && e.kind !== f.kind) return false;
      if (q && (e.description + ' ' + e.payee + ' ' + e.receiptRef + ' ' + e.notes).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }

  /** What each supplier is still owed, from the unpaid balances of their expenses. */
  function supplierBalances(d) {
    const map = new Map();
    d.expenses.forEach((e) => {
      if (!e.supplierId || !(e.balance > 0)) return;
      const cur = map.get(e.supplierId) || { supplierId: e.supplierId, balance: 0, count: 0 };
      cur.balance = m2(cur.balance + e.balance);
      cur.count++;
      map.set(e.supplierId, cur);
    });
    return map;
  }

  /**
   * Finance figures for a period, from saved records only. range: { from, to } (either can be empty).
   *  incurred  = cost recorded in the period (by the date the cost was incurred / the goods arrived)
   *  paid      = payments made in the period (by payment date)
   *  owing     = what is unpaid right now, for every expense (not limited to the period)
   * Income comes from sales records. There is no sales module yet, so income is reported as unavailable, never as zero or an estimate.
   * stockUsedByCycle is the cost of stock issued to crop cycles. It was already counted as an expense when it was bought, so it is NOT added to incurred.
   */
  function financeFigures(d, moves, range) {
    const from = range && range.from;
    const to = range && range.to;
    const t = {
      incurred: 0, paid: 0, owing: 0, count: 0, byCategory: new Map(), byFarm: new Map(), byCycle: new Map(), byDepartment: new Map(), bySupplier: new Map(),
      stockUsedByCycle: new Map(), stockUsedTotal: 0, unallocated: 0,
    };
    const add = (map, key, amt) => map.set(key, m2((map.get(key) || 0) + amt));
    d.expenses.forEach((e) => {
      let counted = false;
      slices(e).forEach((sl) => {
        if (!inRange(sl.date, from, to)) return;
        t.incurred = m2(t.incurred + sl.amount);
        add(t.byCategory, e.category, sl.amount);
        if (e.farmId) add(t.byFarm, e.farmId, sl.amount);
        if (e.cycleId) add(t.byCycle, e.cycleId, sl.amount);
        if (e.department) add(t.byDepartment, e.department, sl.amount);
        if (e.supplierId) add(t.bySupplier, e.supplierId, sl.amount);
        if (!e.farmId && !e.department) t.unallocated = m2(t.unallocated + sl.amount);
        counted = true;
      });
      if (counted) t.count++;
      if (e.balance > 0) t.owing = m2(t.owing + e.balance);
    });
    d.payments.forEach((p) => {
      if (inRange(p.paidDate, from, to)) t.paid = m2(t.paid + p.amount);
    });
    (moves || []).forEach((m) => {
      if (m.type !== 'issue' || !m.cycleId || !inRange(m.date, from, to)) return;
      add(t.stockUsedByCycle, m.cycleId, -m.valueDelta);
      t.stockUsedTotal = m2(t.stockUsedTotal - m.valueDelta);
    });
    t.income = { available: false };
    t.net = null;
    return t;
  }

  /* ------------------------------------------------------------------ */
  /* Consistency check                                                   */
  /* ------------------------------------------------------------------ */

  /** Checks the purchase side: one expense per order, amounts that agree with what was received, payments that agree with the expense. Changes nothing. */
  async function audit() {
    const d = await loadAll();
    const problems = [];
    const expByPo = new Map();
    d.expenses.forEach((e) => {
      if (e.purchaseOrderId) {
        if (expByPo.has(e.purchaseOrderId)) problems.push({ kind: 'expense', id: e.id, message: 'Two expenses exist for one purchase order.' });
        expByPo.set(e.purchaseOrderId, e);
      }
    });
    const linesBy = new Map();
    d.lines.forEach((l) => {
      if (!linesBy.has(l.purchaseOrderId)) linesBy.set(l.purchaseOrderId, []);
      linesBy.get(l.purchaseOrderId).push(l);
    });
    const live = d.receipts.filter((x) => !x.voidedAt);
    d.pos.forEach((po) => {
      const ls = linesBy.get(po.id) || [];
      const rcpts = live.filter((x) => x.purchaseOrderId === po.id);
      const recTotal = m2(rcpts.reduce((n, x) => n + x.total, 0));
      const lineVal = m2(ls.reduce((n, l) => n + l.receivedValue, 0));
      if (Math.abs(recTotal - po.receivedValue) > 0.05) problems.push({ kind: 'po', id: po.id, message: po.poNumber + ': received value ' + po.receivedValue + ' does not match its deliveries (' + recTotal + ').' });
      if (Math.abs(lineVal - po.receivedValue) > 0.05) problems.push({ kind: 'po', id: po.id, message: po.poNumber + ': received value does not match its lines.' });
      ls.forEach((l) => {
        const q = q3(rcpts.reduce((n, x) => n + x.lines.filter((y) => y.poItemId === l.id).reduce((m, y) => m + y.quantity, 0), 0));
        if (Math.abs(q - l.receivedQty) > 0.0005) problems.push({ kind: 'po', id: po.id, message: po.poNumber + ': ' + l.itemName + ' shows ' + l.receivedQty + ' received but its deliveries add up to ' + q + '.' });
        if (l.receivedQty > l.quantity + 0.0005) problems.push({ kind: 'po', id: po.id, message: po.poNumber + ': more ' + l.itemName + ' received than ordered.' });
      });
      const e = expByPo.get(po.id);
      if (po.expenseId && (!e || e.id !== po.expenseId)) problems.push({ kind: 'po', id: po.id, message: po.poNumber + ': its expense link is broken.' });
      if (!po.expenseId && e) problems.push({ kind: 'po', id: po.id, message: po.poNumber + ' has an expense that the order does not point to.' });
      if (rcpts.length && !e) problems.push({ kind: 'po', id: po.id, message: po.poNumber + ' has deliveries but no expense.' });
      if (e && Math.abs(e.amount - po.receivedValue) > 0.05) problems.push({ kind: 'expense', id: e.id, message: po.poNumber + ': the expense (' + e.amount + ') does not match what was received (' + po.receivedValue + ').' });
      if (!rcpts.length && po.status !== 'cancelled' && ['partially_received', 'received'].indexOf(po.status) !== -1) problems.push({ kind: 'po', id: po.id, message: po.poNumber + ' says goods were received but there are no deliveries.' });
    });
    const paidBy = new Map();
    d.payments.forEach((p) => paidBy.set(p.expenseId, m2((paidBy.get(p.expenseId) || 0) + p.amount)));
    d.expenses.forEach((e) => {
      const paid = paidBy.get(e.id) || 0;
      if (Math.abs(paid - e.amountPaid) > 0.05) problems.push({ kind: 'expense', id: e.id, message: e.description + ': paid ' + e.amountPaid + ' does not match its payments (' + paid + ').' });
      if (e.balance < -0.005) problems.push({ kind: 'expense', id: e.id, message: e.description + ' has a negative balance.' });
      if (Math.abs((e.amount - paid) - e.balance) > 0.05 && e.balance > 0) problems.push({ kind: 'expense', id: e.id, message: e.description + ': balance does not match.' });
      if (e.kind === 'purchase') {
        const acc = m2((e.accruals || []).reduce((n, a) => n + a.amount, 0));
        if (Math.abs(acc - e.amount) > 0.05) problems.push({ kind: 'expense', id: e.id, message: e.description + ': the amount does not match its deliveries.' });
      }
    });
    return { ok: problems.length === 0, problems, checked: { orders: d.pos.length, expenses: d.expenses.length, payments: d.payments.length, receipts: d.receipts.length } };
  }

  /* ------------------------------------------------------------------ */
  /* Receipt photographs for expenses                                    */
  /* ------------------------------------------------------------------ */

  O.registerPhotoOwner('expenses', 'Expense', { store: STORE.EXPENSES, noun: 'Expense', label: (rec) => rec.description });

  /* ------------------------------------------------------------------ */
  /* Backup sanitising (used when a backup file is opened)               */
  /* ------------------------------------------------------------------ */

  const keyOk = (x) => cleanKey(x);

  V.registerSanitizer('suppliers', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    const v = validateSupplier(rec);
    if (!v.ok) return { ok: false, error: Object.values(v.errors)[0] };
    if (!archivedOk(rec.archivedAt)) return { ok: false, error: 'invalid archive date' };
    const archived = !!rec.archivedAt;
    return {
      ok: true,
      record: Object.assign({ id: rec.id }, v.value, {
        nameLower: nameKey(v.value.name), status: archived ? 'archived' : 'active', archivedAt: rec.archivedAt || '', submissionKey: keyOk(rec.submissionKey), createdAt: rec.createdAt, updatedAt: rec.updatedAt,
      }),
    };
  });

  V.registerSanitizer('purchaseOrders', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    const errors = {};
    if (!U.isUuid(rec.supplierId)) return { ok: false, error: 'invalid supplier' };
    if (!isDate(rec.orderDate)) return { ok: false, error: 'invalid order date' };
    if (rec.expectedDate && !isDate(rec.expectedDate)) return { ok: false, error: 'invalid expected date' };
    if (!PO_STATUS.some((x) => x[0] === rec.status)) return { ok: false, error: 'invalid order status' };
    const poNumber = strOf(rec.poNumber, 30);
    if (!poNumber) return { ok: false, error: 'missing order number' };
    if (!idOrBlank(rec.farmId) || !idOrBlank(rec.expenseId)) return { ok: false, error: 'invalid link' };
    if (!numIn(rec.total, 0, MAX_MONEY) || !numIn(rec.receivedValue, 0, MAX_MONEY)) return { ok: false, error: 'invalid order amounts' };
    const history = Array.isArray(rec.history) ? rec.history.slice(-40).filter((x) => x && PO_STATUS.some((p) => p[0] === x.status) && U.isIso(x.at)).map((x) => ({ status: x.status, at: x.at, by: strOf(x.by, 80), note: strOf(x.note, 200) })) : [];
    void errors;
    return {
      ok: true,
      record: {
        id: rec.id, poNumber, poNumberLower: poNumber.toLowerCase(), supplierId: rec.supplierId, orderDate: rec.orderDate, expectedDate: rec.expectedDate || '', farmId: rec.farmId || '', fieldId: '', cycleId: '', cropId: '',
        department: strOf(rec.department, 60), status: rec.status, notes: strOf(rec.notes, 2000), invoiceRef: strOf(rec.invoiceRef, 100), orderedBy: strOf(rec.orderedBy, 80),
        expenseCategory: I.EXPENSE_CATEGORIES.some((c) => c[0] === rec.expenseCategory) || U.isUuid(rec.expenseCategory) ? rec.expenseCategory : '', total: m2(rec.total), receivedValue: m2(rec.receivedValue),
        expenseId: rec.expenseId || '', history, submissionKey: keyOk(rec.submissionKey), createdAt: rec.createdAt, updatedAt: rec.updatedAt,
      },
    };
  });

  V.registerSanitizer('poItems', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    if (!U.isUuid(rec.purchaseOrderId) || !U.isUuid(rec.itemId)) return { ok: false, error: 'invalid order line link' };
    if (!numIn(rec.quantity, 0, MAX_QTY) || !numIn(rec.unitPrice, 0, MAX_MONEY) || !numIn(rec.discount || 0, 0, MAX_MONEY) || !numIn(rec.lineTotal, 0, MAX_MONEY)) return { ok: false, error: 'invalid order line amounts' };
    if (!numIn(rec.receivedQty, 0, MAX_QTY) || !numIn(rec.receivedValue, 0, MAX_MONEY) || !numIn(rec.receivedDiscount || 0, 0, MAX_MONEY)) return { ok: false, error: 'invalid received amounts' };
    return {
      ok: true,
      record: {
        id: rec.id, purchaseOrderId: rec.purchaseOrderId, itemId: rec.itemId, itemName: strOf(rec.itemName, 120), unit: strOf(rec.unit, 20), quantity: q3(rec.quantity), unitPrice: H.m4(rec.unitPrice),
        discount: m2(rec.discount || 0), lineTotal: m2(rec.lineTotal), receivedQty: q3(rec.receivedQty), receivedValue: m2(rec.receivedValue), receivedDiscount: m2(rec.receivedDiscount || 0),
        notes: strOf(rec.notes, 300), sort: Number.isInteger(rec.sort) && rec.sort >= 0 && rec.sort < 1000 ? rec.sort : 0, createdAt: rec.createdAt, updatedAt: rec.updatedAt,
      },
    };
  });

  V.registerSanitizer('receipts', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    if (!U.isUuid(rec.purchaseOrderId) || !U.isUuid(rec.supplierId)) return { ok: false, error: 'invalid delivery link' };
    if (!isDate(rec.deliveryDate)) return { ok: false, error: 'invalid delivery date' };
    if (!numIn(rec.total, 0, MAX_MONEY)) return { ok: false, error: 'invalid delivery total' };
    if (!Array.isArray(rec.lines) || !rec.lines.length || rec.lines.length > 200) return { ok: false, error: 'invalid delivery lines' };
    const lines = [];
    for (const x of rec.lines) {
      if (!x || !U.isUuid(x.poItemId) || !U.isUuid(x.itemId) || !U.isUuid(x.movementId) || !U.isUuid(x.lotId)) return { ok: false, error: 'invalid delivery line' };
      if (!numIn(x.quantity, 0, MAX_QTY) || !numIn(x.unitPrice, 0, MAX_MONEY) || !numIn(x.discount || 0, 0, MAX_MONEY) || !numIn(x.netValue, 0, MAX_MONEY)) return { ok: false, error: 'invalid delivery line amounts' };
      if (x.expiryDate && !isDate(x.expiryDate)) return { ok: false, error: 'invalid delivery line expiry' };
      if (!idOrBlank(x.locationId)) return { ok: false, error: 'invalid delivery line location' };
      lines.push({
        poItemId: x.poItemId, itemId: x.itemId, itemName: strOf(x.itemName, 120), unit: strOf(x.unit, 20), quantity: q3(x.quantity), unitPrice: H.m4(x.unitPrice), discount: m2(x.discount || 0), netValue: m2(x.netValue),
        batchNo: strOf(x.batchNo, 40).replace(/\|/g, '/'), expiryDate: x.expiryDate || '', locationId: x.locationId || '', notes: strOf(x.notes, 300), movementId: x.movementId, lotId: x.lotId,
      });
    }
    if (rec.voidedAt && !U.isIso(rec.voidedAt)) return { ok: false, error: 'invalid reversal date' };
    return {
      ok: true,
      record: {
        id: rec.id, receiptNo: strOf(rec.receiptNo, 30), purchaseOrderId: rec.purchaseOrderId, poNumber: strOf(rec.poNumber, 30), supplierId: rec.supplierId, deliveryDate: rec.deliveryDate,
        invoiceRef: strOf(rec.invoiceRef, 100), receivedBy: strOf(rec.receivedBy, 80), notes: strOf(rec.notes, 2000), lines, total: m2(rec.total), voidedAt: rec.voidedAt || '',
        voidReason: strOf(rec.voidReason, 300), voidedBy: strOf(rec.voidedBy, 80), submissionKey: keyOk(rec.submissionKey), createdAt: rec.createdAt, updatedAt: rec.updatedAt,
      },
    };
  });

  V.registerSanitizer('expenses', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    const kind = rec.kind === 'purchase' ? 'purchase' : rec.kind === 'manual' ? 'manual' : '';
    if (!kind) return { ok: false, error: 'invalid expense kind' };
    if (!numIn(rec.amount, 0, MAX_MONEY) || !numIn(rec.amountPaid, 0, MAX_MONEY) || !numIn(rec.balance, 0, MAX_MONEY)) return { ok: false, error: 'invalid expense amounts' };
    if (!isDate(rec.incurredDate)) return { ok: false, error: 'invalid date' };
    const category = cleanText(rec.category);
    if (!(I.EXPENSE_CATEGORIES.some((c) => c[0] === category) || U.isUuid(category))) return { ok: false, error: 'invalid category' };
    if (!ALLOC_TYPES.some((a) => a[0] === (rec.allocType || ''))) return { ok: false, error: 'invalid allocation' };
    for (const k of ['farmId', 'fieldId', 'cycleId', 'cropId', 'supplierId']) if (!idOrBlank(rec[k])) return { ok: false, error: 'invalid ' + k };
    const description = strOf(rec.description, 200);
    if (!description) return { ok: false, error: 'missing description' };
    if (!PAYMENT_METHODS.some((m) => m[0] === (rec.paymentMethod || ''))) return { ok: false, error: 'invalid payment method' };
    let accruals = [];
    if (kind === 'purchase') {
      if (!U.isUuid(rec.purchaseOrderId)) return { ok: false, error: 'a purchase expense must belong to an order' };
      if (!Array.isArray(rec.accruals) || rec.accruals.length > 500) return { ok: false, error: 'invalid delivery amounts' };
      for (const a of rec.accruals) if (!a || !U.isUuid(a.receiptId) || !isDate(a.date) || !numIn(a.amount, 0, MAX_MONEY)) return { ok: false, error: 'invalid delivery amount' };
      accruals = rec.accruals.map((a) => ({ receiptId: a.receiptId, date: a.date, amount: m2(a.amount) }));
    }
    const out = {
      id: rec.id, kind, description, category, amount: m2(rec.amount), incurredDate: rec.incurredDate, accruals, allocType: rec.allocType || '', farmId: rec.farmId || '', fieldId: rec.fieldId || '', cycleId: rec.cycleId || '',
      cropId: rec.cropId || '', department: strOf(rec.department, 60), supplierId: rec.supplierId || '', payee: strOf(rec.payee, 100), paymentMethod: rec.paymentMethod || '', receiptRef: strOf(rec.receiptRef, 100),
      notes: strOf(rec.notes, 2000), amountPaid: m2(rec.amountPaid), balance: m2(rec.balance), paymentStatus: ['paid', 'partial', 'unpaid'].indexOf(rec.paymentStatus) !== -1 ? rec.paymentStatus : 'unpaid',
      lastPaidDate: rec.lastPaidDate && isDate(rec.lastPaidDate) ? rec.lastPaidDate : '', person: strOf(rec.person, 80), submissionKey: keyOk(rec.submissionKey), createdAt: rec.createdAt, updatedAt: rec.updatedAt,
    };
    // Manual expenses have no purchaseOrderId property at all, so the database's one-expense-per-order rule never applies to them.
    if (kind === 'purchase') out.purchaseOrderId = rec.purchaseOrderId;
    return { ok: true, record: out };
  });

  V.registerSanitizer('expensePayments', (rec) => {
    const bad = baseOk(rec);
    if (bad) return { ok: false, error: bad };
    if (!U.isUuid(rec.expenseId) || !idOrBlank(rec.supplierId) || !idOrBlank(rec.receiptId)) return { ok: false, error: 'invalid payment link' };
    if (!numIn(rec.amount, 0, MAX_MONEY) || !(rec.amount > 0)) return { ok: false, error: 'invalid payment amount' };
    if (!isDate(rec.paidDate)) return { ok: false, error: 'invalid payment date' };
    if (!PAYMENT_METHODS.some((m) => m[0] === (rec.method || ''))) return { ok: false, error: 'invalid payment method' };
    return {
      ok: true,
      record: {
        id: rec.id, expenseId: rec.expenseId, supplierId: rec.supplierId || '', amount: m2(rec.amount), paidDate: rec.paidDate, method: rec.method || '', reference: strOf(rec.reference, 100), person: strOf(rec.person, 80),
        notes: strOf(rec.notes, 500), receiptId: rec.receiptId || '', submissionKey: keyOk(rec.submissionKey), createdAt: rec.createdAt, updatedAt: rec.updatedAt,
      },
    };
  });

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */

  AMA.procurement = {
    PO_STATUS, PO_MOVES, RECEIVABLE, PAYMENT_METHODS, PAY_STATUS, ALLOC_TYPES, poLabel, methodLabel, expenseCategoryLabel,
    validateSupplier, createSupplier, updateSupplier, setSupplierArchived, deleteSupplier,
    createPurchaseOrder, updatePurchaseOrder, setPurchaseStatus, deletePurchaseOrder, receiveGoods, recordPurchase, voidReceipt,
    recordPayment, removePayment, createExpense, updateExpense, deleteExpense,
    loadAll, filterPurchases, filterExpenses, poPayment, slices, supplierBalances, financeFigures, audit, lineNet, lineTotalOf,
  };
})(window);
