/*!
 * AMA FarmTech Offline - procurement-ui.js (Phase 4: suppliers, purchasing, expenses, finance and reports screens)
 * Ama Farms Ltd
 *
 * Screens for: suppliers, purchase orders, receiving goods, quick purchases, expenses and payments,
 * the Finance page (plugged into the existing Finance destination) and the Reports and exports page.
 * Reads and writes data only through AMA.procurement and AMA.inventory. No network access.
 * All text is placed with textContent (never innerHTML).
 */
(function (global) {
  'use strict';

  const AMA = global.AMA;
  if (!AMA || !AMA.ui || !AMA.procurement || !AMA.inventoryUi || !AMA.dashboard || !AMA.cropsUi || !AMA.cropsUi.helpers) return;

  const UI = AMA.ui;
  const I = AMA.inventory;
  const P = AMA.procurement;
  const IU = AMA.inventoryUi;
  const C = AMA.crops;
  const HP = AMA.cropsUi.helpers;
  const h = UI.h;
  const icon = UI.icon;
  const link = UI.link;
  const button = UI.button;
  const plural = UI.plural;
  const toast = UI.toast;
  const goto = UI.goto;
  const notice = UI.notice;
  const pageHead = UI.pageHead;
  const kvList = UI.kvList;
  const formControl = UI.formControl;
  const confirmDialog = UI.confirmDialog;
  const notFoundView = UI.notFoundView;
  const friendlyError = UI.friendlyError;
  const { section, row, chips, crumb, fmtYmd, group } = HP;
  const { money, amt, qty, newKey, lastPerson, rememberPerson, allocControls, simpleForm, checkRow, text2, fillSelect, stat, byName, lc, cap } = IU;
  const UUID = '([0-9a-f-]{36})';
  const parseNum = I.h.parseNum;

  /* ================================================================== */
  /* Data and small helpers                                              */
  /* ================================================================== */

  async function loadP() {
    const d = await IU.load();
    const p = await P.loadAll();
    Object.assign(d, { pos: p.pos, lines: p.lines, receipts: p.receipts, expenses: p.expenses, payments: p.payments });
    d.m.pos = new Map(d.pos.map((x) => [x.id, x]));
    d.m.expenses = new Map(d.expenses.map((x) => [x.id, x]));
    const grp = (list, k) => { const m = new Map(); list.forEach((x) => { if (!m.has(x[k])) m.set(x[k], []); m.get(x[k]).push(x); }); return m; };
    d.linesBy = grp(d.lines, 'purchaseOrderId');
    d.rcBy = grp(d.receipts, 'purchaseOrderId');
    d.paysBy = grp(d.payments, 'expenseId');
    d.balances = P.supplierBalances(d);
    return d;
  }

  const expCatOptions = (d, cur) => I.EXPENSE_CATEGORIES.map((c) => [c[0], c[1]]).concat(d.options.filter((o) => o.kind === 'expCategory' && (!o.archivedAt || o.id === cur)).map((o) => [o.id, o.name]));
  const expCatLabel = (d, key) => I.expenseCategoryLabel(key, d.options);
  const deptList = (d) => I.DEPARTMENTS.concat(d.options.filter((o) => o.kind === 'department' && !o.archivedAt).map((o) => o.name));
  const supName = (d, id) => (id && d.m.suppliers.get(id) ? d.m.suppliers.get(id).name : '');
  const farmName = (d, id) => (id && d.m.farms.get(id) ? d.m.farms.get(id).name : '');
  const pn = (v) => { const x = parseNum(v); return typeof x === 'number' && isFinite(x) ? x : 0; };
  const r2 = (n) => Math.round(n * 100) / 100;

  /** Short figure for small tiles: 1,594,000 stays whole; millions become 1.59M. */
  function short(n) {
    const v = Number(n) || 0;
    if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
    if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
    return amt(v);
  }

  const PO_CHIP = { draft: 'chip-archived', pending_approval: 'chip-late', approved: 'chip-warn', ordered: 'chip-warn', partially_received: 'chip-late', received: 'chip-ok', cancelled: 'chip-archived' };
  const poChip = (st) => h('span', { class: 'chip ' + (PO_CHIP[st] || ''), text: P.poLabel(st) });
  const payChip = (st) => (st === 'paid' ? h('span', { class: 'chip chip-ok', text: 'Paid' }) : st === 'partial' ? h('span', { class: 'chip chip-late', text: 'Partly paid' }) : st === 'unpaid' ? h('span', { class: 'chip chip-late', text: 'Unpaid' }) : null);

  function defaultFarm(d) {
    const live = d.farms.filter((f) => !f.archivedAt);
    const primary = d.settings.primaryFarmId && live.find((f) => f.id === d.settings.primaryFarmId);
    return primary ? primary.id : live.length === 1 ? live[0].id : '';
  }

  /** The person's name for the record; asked once, then remembered on this phone. */
  async function needPerson(title) {
    let p = lastPerson();
    if (p) return p;
    p = await IU.askText(title || 'Your name for the record', '', 'Continue', 'It is saved with the record so you can see later who did it.');
    if (p) rememberPerson(p);
    return p;
  }

  /** A small dialog with several text boxes. Resolves to { name: value } or null when cancelled. */
  function askFields(title, message, fields, okText, danger) {
    return new Promise((resolve) => {
      let result = null;
      const inputs = {};
      const dlg = h('dialog', { class: 'dialog' });
      dlg.appendChild(h('h2', { class: 'dialog-title', text: title }));
      (Array.isArray(message) ? message : [message]).filter(Boolean).forEach((m) => dlg.appendChild(h('p', { class: 'dialog-text', text: m })));
      const err = h('p', { class: 'field-error', role: 'alert', hidden: true });
      fields.forEach((f) => {
        inputs[f.name] = h('input', { type: 'text', value: f.value || '', maxlength: f.max || 200, 'aria-label': f.label, class: 'dialog-input-plain', autocomplete: 'off' });
        dlg.appendChild(h('label', { class: 'dialog-label', text: f.label + (f.required ? ' *' : '') }));
        dlg.appendChild(inputs[f.name]);
      });
      dlg.appendChild(err);
      dlg.appendChild(h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn btn-secondary', type: 'button', text: 'Cancel', onclick: () => dlg.close() }),
        h('button', { class: 'btn ' + (danger ? 'btn-danger' : 'btn-primary'), type: 'button', text: okText || 'Save', onclick() {
          const out = {};
          for (const f of fields) {
            out[f.name] = inputs[f.name].value.trim();
            if (f.required && !out[f.name]) { err.hidden = false; err.textContent = f.label + ' is required.'; inputs[f.name].focus(); return; }
          }
          result = out;
          dlg.close();
        } })));
      dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
      document.body.appendChild(dlg);
      dlg.showModal();
      inputs[fields[0].name].focus();
    });
  }

  const addChips = (wrap, list) => { const c = chips(list); if (c) wrap.appendChild(c); };
  /** Rules-layer error keys sometimes differ from a form's control names (payAmount vs amount). This puts each message beside the right control. */
  const remapErrors = (fn, map) => async (input) => {
    try { return await fn(input); } catch (e) {
      if (e instanceof AMA.ValidationError) {
        const out = {};
        Object.keys(e.errors).forEach((k) => { out[map[k] || k] = e.errors[k]; });
        throw new AMA.ValidationError(out);
      }
      throw e;
    }
  };
  const PAY_KEYS = { payAmount: 'amount', payDate: 'date', payMethod: 'method', payReference: 'reference', payPerson: 'person', payNotes: 'notes' };
  const errText = (e) => (e instanceof AMA.ValidationError ? Object.values(e.errors)[0] : friendlyError(e));

  /* ================================================================== */
  /* Suppliers                                                           */
  /* ================================================================== */

  async function viewSuppliers() {
    const d = await loadP();
    const wrap = h('div', { class: 'stack', id: 'suppliers-page' });
    wrap.appendChild(pageHead('Suppliers', 'Who you buy from, and what you still owe them'));
    wrap.appendChild(h('div', { class: 'actions' }, link('#/suppliers/new', 'Add supplier', 'btn btn-primary', 'plus'), link('#/procurement', 'Purchases', 'btn btn-secondary', 'cart')));
    const owedTotal = [...d.balances.values()].reduce((n, b) => n + b.balance, 0);
    if (d.suppliers.length) wrap.appendChild(h('div', { class: 'stats' }, stat('Suppliers', d.suppliers.filter((s) => !s.archivedAt).length), stat('You owe suppliers', money(owedTotal, d), owedTotal ? 'stat-amber' : '', owedTotal ? 'Unpaid balances' : 'Nothing owed')));
    if (!d.suppliers.length) {
      wrap.appendChild(UI.emptyState('No suppliers yet', 'Add the shops and people you buy from. You can record a purchase without one, but a supplier lets the app show what you owe.', link('#/suppliers/new', 'Add supplier', 'btn btn-primary', 'plus')));
      return wrap;
    }
    const search = h('input', { type: 'search', class: 'search', placeholder: 'Search suppliers…', 'aria-label': 'Search suppliers', autocomplete: 'off' });
    const st = formControl({ name: 'sup-status', label: 'Show', type: 'select', options: [['active', 'Active suppliers'], ['archived', 'Archived'], ['all', 'All']] }, 'active');
    const list = h('ul', { class: 'card-list', id: 'suppliers-list' });
    const count = h('p', { class: 'small muted' });
    const draw = () => {
      const q = lc(search.value.trim());
      const rows = d.suppliers.filter((s) => (st.el.value === 'all' || (st.el.value === 'archived') === !!s.archivedAt) &&
        (!q || lc([s.name, s.businessName, s.contactPerson, s.phone, s.productsSupplied].join(' ')).indexOf(q) !== -1));
      list.replaceChildren.apply(list, rows.map((s) => {
        const b = d.balances.get(s.id);
        return row('#/suppliers/' + s.id, s.name, [[s.contactPerson, s.phone].filter(Boolean).join(' · ') || s.businessName || '', s.productsSupplied ? 'Supplies: ' + s.productsSupplied : ''],
          [s.archivedAt ? HP.archivedChip() : null, b ? h('span', { class: 'chip chip-late', text: 'You owe ' + money(b.balance, d) }) : null]);
      }));
      count.textContent = rows.length ? plural(rows.length, 'supplier') : 'No suppliers match.';
    };
    [search, st.el].forEach((x) => { x.addEventListener('input', draw); x.addEventListener('change', draw); });
    wrap.appendChild(h('div', { class: 'filters' }, search, st.wrap));
    wrap.appendChild(count);
    wrap.appendChild(list);
    draw();
    return wrap;
  }

  async function viewSupplier(id) {
    const d = await loadP();
    const s = d.m.suppliers.get(id);
    if (!s) return notFoundView('supplier');
    const bal = d.balances.get(id);
    const pos = d.pos.filter((p) => p.supplierId === id);
    const exps = d.expenses.filter((e) => e.supplierId === id && e.balance > 0);
    const incurred = d.expenses.filter((e) => e.supplierId === id).reduce((n, e) => n + e.amount, 0);
    const wrap = h('div', { class: 'stack', id: 'supplier-page' });
    wrap.appendChild(crumb('#/suppliers', 'Suppliers'));
    wrap.appendChild(pageHead(s.name, s.businessName || ''));
    addChips(wrap, [s.archivedAt ? HP.archivedChip() : null]);
    wrap.appendChild(h('div', { class: 'stats' }, stat('You owe', money(bal ? bal.balance : 0, d), bal ? 'stat-amber' : '', bal ? plural(bal.count, 'unpaid expense') : 'Nothing owed'), stat('Bought so far', money(incurred, d), '', plural(pos.length, 'order'))));
    if (!s.archivedAt) {
      wrap.appendChild(h('div', { class: 'quick-grid' }, link('#/procurement/new/supplier/' + id, 'New purchase order', 'btn btn-primary', 'cart'), link('#/procurement/purchase/supplier/' + id, 'Record purchase', 'btn btn-secondary', 'receipt')));
    }
    wrap.appendChild(section('Contact', 'truck', kvList([['Contact person', s.contactPerson], ['Phone', s.phone ? h('a', { href: 'tel:' + s.phone.replace(/[^0-9+]/g, ''), text: s.phone }) : ''], ['Email', s.email ? h('a', { href: 'mailto:' + s.email, text: s.email }) : ''], ['Address', s.address], ['Products supplied', s.productsSupplied], ['Notes', s.notes]])));
    if (exps.length) {
      wrap.appendChild(section('Unpaid', 'receipt', h('ul', { class: 'card-list' }, exps.map((e) => row('#/expenses/' + e.id, e.description, [fmtYmd(e.incurredDate) + ' · still owed ' + money(e.balance, d)], [payChip(e.paymentStatus)])))));
    }
    wrap.appendChild(section('Orders', 'cart', pos.length ? h('ul', { class: 'card-list' }, pos.slice(0, 15).map((p) => poRow(p, d))) : h('p', { class: 'muted', text: 'No orders with this supplier yet.' })));
    wrap.appendChild(h('div', { class: 'actions' },
      link('#/suppliers/' + id + '/edit', 'Edit supplier', 'btn btn-secondary', 'edit'),
      button(s.archivedAt ? 'Restore' : 'Archive', 'btn btn-secondary', async () => {
        if (!s.archivedAt) {
          const ok = await confirmDialog({ title: 'Archive "' + s.name + '"?', message: 'The supplier is hidden from new choices but all purchases and balances are kept.', confirmText: 'Archive' });
          if (!ok) return;
        }
        try { await P.setSupplierArchived(id, !s.archivedAt); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
      }, s.archivedAt ? 'restore' : 'archive'),
      !pos.length && !exps.length ? button('Delete', 'btn btn-danger-outline', async () => {
        const ok = await confirmDialog({ title: 'Delete "' + s.name + '"?', message: 'This supplier has no purchases, so it can be deleted. This cannot be undone.', confirmText: 'Delete', danger: true });
        if (!ok) return;
        try { await P.deleteSupplier(id); toast('Supplier deleted.'); goto('#/suppliers', true); } catch (e) { toast(friendlyError(e), 'error'); }
      }, 'trash') : null));
    return wrap;
  }

  async function viewSupplierForm(id) {
    const d = await loadP();
    const existing = id ? d.m.suppliers.get(id) : null;
    if (id && !existing) return notFoundView('supplier');
    const data = existing || {};
    const F = {};
    const fields = [group('Supplier', [text2(F, data, 'name', 'Supplier name', { required: true, max: 120 }), text2(F, data, 'businessName', 'Business name', { max: 120 }), text2(F, data, 'contactPerson', 'Contact person', { max: 100 }),
      text2(F, data, 'phone', 'Phone', { inputmode: 'tel', max: 40, capitalize: 'none' }), text2(F, data, 'email', 'Email', { type: 'email', max: 120, capitalize: 'none' }), text2(F, data, 'address', 'Address', { max: 300 })]),
    group('More', [text2(F, data, 'productsSupplied', 'Products supplied', { type: 'textarea', rows: 2, max: 500 }), text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 })])];
    const key = newKey();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb(existing ? '#/suppliers/' + id : '#/suppliers', existing ? 'Back' : 'Suppliers'));
    wrap.appendChild(pageHead(existing ? 'Edit supplier' : 'Add supplier'));
    wrap.appendChild(simpleForm({
      F, fields, saveText: existing ? 'Save changes' : 'Save supplier', cancelHref: existing ? '#/suppliers/' + id : '#/suppliers',
      async save(input) {
        if (existing) return P.updateSupplier(id, input);
        return (await P.createSupplier(input, { requestKey: key })).supplier;
      },
      savedText: existing ? 'Supplier updated.' : 'Supplier saved.', afterHref: (rec) => '#/suppliers/' + rec.id,
    }));
    return wrap;
  }

  /* ================================================================== */
  /* Purchases: hub, order rows                                          */
  /* ================================================================== */

  function poRow(po, d) {
    const pay = P.poPayment(po, d.m.expenses);
    const sub = [fmtYmd(po.orderDate) + ' · ' + money(po.total, d), po.status === 'partially_received' || po.status === 'received' ? 'Received ' + money(po.receivedValue, d) + (pay.owed > 0 ? ' · owed ' + money(pay.owed, d) : '') : ''];
    return row('#/procurement/' + po.id, po.poNumber + ' · ' + (supName(d, po.supplierId) || 'Supplier'), sub, [poChip(po.status), payChip(pay.status === 'none' ? '' : pay.status)]);
  }

  async function viewProcurement() {
    const d = await loadP();
    const wrap = h('div', { class: 'stack', id: 'procurement-page' });
    wrap.appendChild(pageHead('Procurement', 'Orders, deliveries and what you have bought'));
    wrap.appendChild(h('div', { class: 'quick-grid', id: 'quick-actions', role: 'group', 'aria-label': 'Quick actions' },
      link('#/procurement/new', 'New purchase order', 'btn btn-primary', 'cart'), link('#/procurement/purchase', 'Record purchase', 'btn btn-secondary', 'receipt'),
      link('#/inventory/receive', 'Receive stock', 'btn btn-secondary', 'inventory'), link('#/suppliers/new', 'Add supplier', 'btn btn-secondary', 'truck'),
      link('#/expenses/new', 'Add expense', 'btn btn-secondary', 'receipt'), link('#/inventory/low', 'View low-stock items', 'btn btn-secondary', 'warn')));
    const waiting = d.pos.filter((p) => ['approved', 'ordered', 'partially_received'].indexOf(p.status) !== -1);
    const owed = [...d.balances.values()].reduce((n, b) => n + b.balance, 0);
    const monthStart = d.today.slice(0, 8) + '01';
    const monthRecv = d.receipts.filter((r) => !r.voidedAt && r.deliveryDate >= monthStart).reduce((n, r) => n + r.total, 0);
    if (d.pos.length) wrap.appendChild(h('div', { class: 'stats' }, stat('Waiting for delivery', waiting.length, waiting.length ? 'stat-amber' : ''), stat('Orders in total', d.pos.length), stat('Received this month', money(monthRecv, d)), stat('Owed to suppliers', money(owed, d), owed ? 'stat-amber' : '', '', '#/suppliers')));
    if (!d.pos.length) {
      wrap.appendChild(UI.emptyState('No purchases yet', 'Record what you buy. A purchase order alone changes nothing. Stock is added only when you record goods received, and the cost is recorded once, as one expense.', link('#/procurement/purchase', 'Record purchase', 'btn btn-primary', 'receipt')));
      return wrap;
    }
    const search = h('input', { type: 'search', class: 'search', placeholder: 'Search order, supplier, item, invoice…', 'aria-label': 'Search purchases', autocomplete: 'off' });
    const statusSel = formControl({ name: 'p-status', label: 'Status', type: 'select', options: [['', 'All statuses']].concat(P.PO_STATUS) }, '');
    const supSel = formControl({ name: 'p-sup', label: 'Supplier', type: 'select', options: [['', 'All suppliers']].concat(d.suppliers.map((s) => [s.id, s.name])) }, '');
    const paySel = formControl({ name: 'p-pay', label: 'Payment', type: 'select', options: [['', 'Any payment status'], ['unpaid', 'Unpaid'], ['partial', 'Partly paid'], ['paid', 'Paid'], ['none', 'Nothing received yet']] }, '');
    const farmSel = formControl({ name: 'p-farm', label: 'Farm', type: 'select', options: [['', 'All farms']].concat(d.farms.map((f) => [f.id, f.name])) }, '');
    const itemSel = formControl({ name: 'p-item', label: 'Item', type: 'select', options: [['', 'All items']].concat(d.items.map((x) => [x.id, x.name])) }, '');
    const from = formControl({ name: 'p-from', label: 'Ordered from', type: 'date' }, '');
    const to = formControl({ name: 'p-to', label: 'Ordered to', type: 'date' }, '');
    const list = h('ul', { class: 'card-list', id: 'po-list' });
    const count = h('p', { class: 'small muted', id: 'po-count' });
    const draw = () => {
      const rows = P.filterPurchases(d, { q: search.value, status: statusSel.el.value, supplierId: supSel.el.value, payment: paySel.el.value, farmId: farmSel.el.value, itemId: itemSel.el.value, from: from.el.value, to: to.el.value });
      list.replaceChildren.apply(list, rows.slice(0, 60).map((p) => poRow(p, d)));
      count.textContent = rows.length ? plural(rows.length, 'order') + (rows.length > 60 ? ', showing the latest 60' : '') : 'No orders match these filters.';
    };
    const ctrls = [search, statusSel.el, supSel.el, paySel.el, farmSel.el, itemSel.el, from.el, to.el];
    ctrls.forEach((x) => { x.addEventListener('input', draw); x.addEventListener('change', draw); });
    wrap.appendChild(section('Purchase history', 'cart', [h('div', { class: 'filters' }, search, statusSel.wrap, supSel.wrap, paySel.wrap, farmSel.wrap, itemSel.wrap, from.wrap, to.wrap), count, list]));
    draw();
    wrap.appendChild(h('div', { class: 'actions' }, link('#/suppliers', 'Suppliers', 'btn btn-secondary', 'truck'), link('#/inventory/reports', 'Reports and exports', 'btn btn-secondary', 'report')));
    return wrap;
  }

  /* ================================================================== */
  /* Line editor (purchase order lines and quick purchase lines)         */
  /* ================================================================== */

  function lineEditor(d, F, o) {
    const purchase = o.mode === 'purchase';
    const rows = [];
    const holder = h('div', { class: 'stack', id: 'po-lines' });
    const totalNode = h('div', { class: 'big-figure', id: 'po-total', text: money(0, d) });
    const live = d.items.filter((x) => !x.archivedAt);
    function recalc() {
      let t = 0;
      rows.forEach((r) => {
        const q = pn(r.qty.el.value);
        const p = pn(r.price.el.value);
        const net = r2(q * p - pn(r.disc.el.value));
        r.total.textContent = q && p ? 'Line total: ' + money(net, d) : '';
        if (q && p) t += net;
      });
      totalNode.textContent = money(r2(t), d);
    }
    function reindex() {
      Object.keys(F).forEach((k) => { if (/^(item|qty|price|disc|rb|re|rl)_\d+$/.test(k)) delete F[k]; });
      rows.forEach((r, i) => {
        F['item_' + i] = r.item; F['qty_' + i] = r.qty; F['price_' + i] = r.price; F['disc_' + i] = r.disc;
        if (purchase) { F['rb_' + i] = r.batch; F['re_' + i] = r.expiry; F['rl_' + i] = r.loc; }
        r.title.textContent = 'Item ' + (i + 1);
        r.remove.hidden = rows.length < 2 || r.locked;
      });
      recalc();
    }
    function addLine(init) {
      const x = init || {};
      const r = { id: x.id || '', locked: !!(x.receivedQty > 0) };
      r.item = formControl({ name: 'item', label: 'Item', type: 'select', required: true, options: [['', 'Choose an item']].concat(d.items.filter((it) => !it.archivedAt || it.id === x.itemId).map((it) => [it.id, it.name + ' (' + it.unit + ')'])) }, x.itemId || '');
      r.qty = formControl({ name: 'qty', label: 'Quantity', inputmode: 'decimal', max: 20, required: true }, x.quantity == null ? '' : x.quantity);
      r.price = formControl({ name: 'price', label: 'Price per unit', inputmode: 'decimal', max: 20, required: true }, x.unitPrice == null ? '' : x.unitPrice);
      r.disc = formControl({ name: 'disc', label: 'Discount on this line (optional)', inputmode: 'decimal', max: 20 }, x.discount ? x.discount : '');
      if (purchase) {
        r.batch = formControl({ name: 'rb', label: 'Batch or lot number (optional)', max: 40 }, '');
        r.expiry = formControl({ name: 're', label: 'Expiry date (optional)', type: 'date' }, '');
        r.loc = formControl({ name: 'rl', label: 'Storage place', type: 'select', options: IU.locationOptions(d, '') }, '');
      }
      r.title = h('div', { class: 'row-title' });
      r.total = h('p', { class: 'small muted' });
      r.remove = button('Remove', 'btn btn-secondary btn-small', () => { rows.splice(rows.indexOf(r), 1); r.node.remove(); reindex(); }, 'trash');
      if (r.locked) {
        [r.item, r.price, r.disc].forEach((c) => { c.el.disabled = true; });
      }
      r.item.el.addEventListener('change', () => {
        const it = d.m.items.get(r.item.el.value);
        if (it && !r.price.el.value.trim()) {
          const guess = it.lastCost != null ? it.lastCost : it.purchasePrice;
          if (guess != null) r.price.el.value = String(guess);
        }
        if (it && purchase && !r.loc.el.value && it.defaultLocationId) r.loc.el.value = it.defaultLocationId;
        recalc();
      });
      [r.qty.el, r.price.el, r.disc.el].forEach((el) => el.addEventListener('input', recalc));
      r.node = h('div', { class: 'line-card' },
        h('div', { class: 'card-row' }, r.title, r.remove),
        r.item.wrap, h('div', { class: 'grid-2' }, r.qty.wrap, r.price.wrap), r.disc.wrap,
        r.locked ? h('p', { class: 'small muted', text: qty(x.receivedQty) + ' already received, so the item, price and discount are locked.' }) : null,
        purchase ? h('details', { class: 'details' }, h('summary', { text: 'Batch, expiry date and storage place (optional)' }), r.batch.wrap, r.expiry.wrap, r.loc.wrap) : null,
        r.total);
      rows.push(r);
      holder.appendChild(r.node);
      reindex();
      return r;
    }
    (o.initial && o.initial.length ? o.initial : [{}]).forEach(addLine);
    const addBtn = button('Add another item', 'btn btn-secondary', () => { const r = addLine({}); r.item.el.focus(); }, 'plus');
    return {
      nodes: [holder, addBtn, h('div', { class: 'card total-card' }, h('div', { class: 'small muted', text: 'Total of this order' }), totalNode)],
      lines: () => rows.map((r) => Object.assign({ id: r.id, itemId: r.item.el.value, quantity: r.qty.el.value, unitPrice: r.price.el.value, discount: r.disc.el.value },
        purchase ? { batchNo: r.batch.el.value, expiryDate: r.expiry.el.value, locationId: r.loc.el.value } : {})),
    };
  }

  /** Payment fields shared by "receive goods" and "record purchase". */
  function paymentGroup(d, F, data, fullLabel) {
    F.payMode = formControl({ name: 'payMode', label: 'How was it paid?', type: 'select', options: [['credit', 'Not paid yet (on credit)'], ['full', fullLabel], ['part', 'Part payment now']] }, data.payMode || 'credit');
    F.payAmount = formControl({ name: 'payAmount', label: 'Amount paid now', inputmode: 'decimal', max: 20 }, '');
    F.payDate = formControl({ name: 'payDate', label: 'Payment date', type: 'date' }, data.payDate || d.today);
    F.payMethod = formControl({ name: 'payMethod', label: 'Paid by', type: 'select', options: P.PAYMENT_METHODS }, '');
    F.payReference = formControl({ name: 'payReference', label: 'Payment reference (optional)', max: 100 }, '');
    F.payPerson = formControl({ name: 'payPerson', label: 'Paid by (person)', max: 80 }, data.person || lastPerson());
    const box = h('div', { class: 'stack-tight', id: 'pay-fields' }, F.payAmount.wrap, F.payDate.wrap, F.payMethod.wrap, F.payReference.wrap, F.payPerson.wrap);
    const sync = () => { box.hidden = F.payMode.el.value === 'credit'; F.payAmount.wrap.hidden = F.payMode.el.value !== 'part'; };
    F.payMode.el.addEventListener('change', sync);
    sync();
    return group('Payment', [F.payMode.wrap, box, h('p', { class: 'hint', text: 'Recording a payment is separate from the cost. If you pay later, record the payment on the order or expense.' })]);
  }

  /* ================================================================== */
  /* Purchase order form                                                 */
  /* ================================================================== */

  async function viewPOForm(id, presetSupplier) {
    const d = await loadP();
    const existing = id ? d.m.pos.get(id) : null;
    if (id && !existing) return notFoundView('purchase order');
    if (existing && existing.status === 'cancelled') {
      return h('div', { class: 'stack' }, crumb('#/procurement/' + id, 'Back'), pageHead('Edit order'), notice('warn', 'This order is cancelled.', 'Reopen it as a draft first, then you can edit it.'));
    }
    const data = existing ? Object.assign({}, existing) : { orderDate: d.today, status: 'ordered', supplierId: presetSupplier || '', person: lastPerson(), farmId: defaultFarm(d), department: '', expectedDate: '', expenseCategory: '' };
    if (existing) data.person = existing.orderedBy || lastPerson();
    const F = {};
    F.supplierId = formControl({ name: 'supplierId', label: 'Supplier', type: 'select', required: true, options: IU.supplierOptions(d, data.supplierId, 'Choose a supplier'), hint: existing && existing.receivedValue > 0 ? 'The supplier cannot be changed after goods have been received.' : '' }, data.supplierId);
    if (existing && existing.receivedValue > 0) F.supplierId.el.disabled = true;
    F.farmId = formControl({ name: 'farmId', label: 'Farm (optional)', type: 'select', options: [['', 'No particular farm']].concat(d.farms.filter((f) => !f.archivedAt || f.id === data.farmId).map((f) => [f.id, f.name])) }, data.farmId || '');
    F.department = formControl({ name: 'department', label: 'Department (optional)', list: 'dept-list', max: 60 }, data.department || '');
    F.expenseCategory = formControl({ name: 'expenseCategory', label: 'Expense category', type: 'select', options: [['', 'Choose from the items bought']].concat(expCatOptions(d, data.expenseCategory)), hint: 'The cost of what you receive is recorded as one expense in this category.' }, data.expenseCategory || '');
    if (!existing) F.status = formControl({ name: 'status', label: 'Status', type: 'select', options: P.PO_STATUS.filter((s) => ['draft', 'pending_approval', 'approved', 'ordered'].indexOf(s[0]) !== -1), hint: 'Goods can be received once the order is Approved or Ordered.' }, data.status);
    const ed = lineEditor(d, F, { mode: 'po', initial: existing ? d.linesBy.get(id).slice().sort((a, b) => a.sort - b.sort) : [] });
    const fields = [group('Order', [F.supplierId.wrap, text2(F, data, 'orderDate', 'Order date', { type: 'date', required: true }), text2(F, data, 'expectedDate', 'Expected delivery (optional)', { type: 'date' }), F.farmId.wrap, F.department.wrap,
      h('datalist', { id: 'dept-list' }, deptList(d).map((x) => h('option', { value: x }))), F.expenseCategory.wrap, F.status ? F.status.wrap : null,
      existing ? null : text2(F, data, 'poNumber', 'Order number (optional)', { max: 30, hint: 'Leave blank and the app numbers it for you, for example PO-0001.', capitalize: 'characters' }),
      text2(F, data, 'person', 'Ordered by', { max: 80 })]),
    group('Items', ed.nodes), group('More', [text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 })])];
    const key = newKey();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb(existing ? '#/procurement/' + id : '#/procurement', existing ? existing.poNumber : 'Procurement'));
    wrap.appendChild(pageHead(existing ? 'Edit ' + existing.poNumber : 'New purchase order'));
    if (!d.suppliers.length) wrap.appendChild(notice('warn', 'Add a supplier first.', 'An order needs a supplier.'));
    if (!d.items.filter((x) => !x.archivedAt).length) wrap.appendChild(notice('warn', 'Add an inventory item first.', 'Every line on an order is an item from your inventory.'));
    wrap.appendChild(notice('info', 'An order alone changes nothing.', 'No stock is added and no expense is recorded until you receive the goods.'));
    wrap.appendChild(simpleForm({
      F, fields, saveText: existing ? 'Save changes' : 'Save order', cancelHref: existing ? '#/procurement/' + id : '#/procurement',
      extra: () => Object.assign({ lines: ed.lines() }, existing && existing.receivedValue > 0 ? { supplierId: existing.supplierId } : {}),
      async save(input) {
        if (existing) return (await P.updatePurchaseOrder(id, input)).po;
        const res = await P.createPurchaseOrder(input, { requestKey: key });
        rememberPerson(input.person);
        return res.po;
      },
      savedText: existing ? 'Order updated.' : 'Order saved.', afterHref: (po) => '#/procurement/' + po.id,
    }));
    return wrap;
  }

  /* ================================================================== */
  /* Quick purchase                                                      */
  /* ================================================================== */

  async function viewPurchase(presetSupplier) {
    const d = await loadP();
    const data = { orderDate: d.today, supplierId: presetSupplier || '', person: lastPerson(), farmId: defaultFarm(d), payMode: 'full', payDate: d.today };
    const F = {};
    F.supplierId = formControl({ name: 'supplierId', label: 'Supplier', type: 'select', required: true, options: IU.supplierOptions(d, data.supplierId, 'Choose a supplier') }, data.supplierId);
    F.farmId = formControl({ name: 'farmId', label: 'Farm (optional)', type: 'select', options: [['', 'No particular farm']].concat(d.farms.filter((f) => !f.archivedAt).map((f) => [f.id, f.name])) }, data.farmId);
    F.department = formControl({ name: 'department', label: 'Department (optional)', list: 'dept-list', max: 60 }, '');
    F.expenseCategory = formControl({ name: 'expenseCategory', label: 'Expense category', type: 'select', options: [['', 'Choose from the items bought']].concat(expCatOptions(d, '')) }, '');
    const ed = lineEditor(d, F, { mode: 'purchase', initial: [] });
    const fields = [group('What you bought', [F.supplierId.wrap, text2(F, data, 'orderDate', 'Date bought', { type: 'date', required: true })].concat(ed.nodes)),
      group('Where it goes', [F.farmId.wrap, F.department.wrap, h('datalist', { id: 'dept-list' }, deptList(d).map((x) => h('option', { value: x }))), F.expenseCategory.wrap]),
      paymentGroup(d, F, data, 'Paid in full'),
      group('Record', [text2(F, data, 'invoiceRef', 'Invoice or receipt number (optional)', { max: 100 }), text2(F, data, 'person', 'Recorded by', { max: 80 }), text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 })])];
    const key = newKey();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb('#/procurement', 'Procurement'));
    wrap.appendChild(pageHead('Record purchase', 'Something you bought and already have'));
    wrap.appendChild(notice('info', 'One step records everything.', 'The order, the goods received into stock, the cost as one expense, and the payment if you paid. Bought it on credit? Choose "Not paid yet" and the amount shows as owed to the supplier.'));
    if (!d.items.filter((x) => !x.archivedAt).length) wrap.appendChild(notice('warn', 'Add an inventory item first.', 'Each purchase line is an item from your inventory.'));
    if (!d.items.filter((x) => !x.archivedAt).length) wrap.appendChild(link('#/inventory/item/new', 'Add inventory item', 'btn btn-secondary', 'plus'));
    if (!d.suppliers.length) wrap.appendChild(link('#/suppliers/new', 'Add supplier', 'btn btn-secondary', 'truck'));
    wrap.appendChild(simpleForm({
      F, fields, saveText: 'Save purchase', cancelHref: '#/procurement', extra: () => ({ lines: ed.lines(), receivedBy: F.person.el.value, deliveryDate: F.orderDate.el.value }),
      async save(input) {
        const res = await P.recordPurchase(input, { requestKey: key });
        rememberPerson(input.person);
        return res.po;
      },
      savedText: 'Purchase recorded.', afterHref: (po) => '#/procurement/' + po.id,
    }));
    return wrap;
  }

  /* ================================================================== */
  /* Purchase order detail                                               */
  /* ================================================================== */

  const STATUS_ACTIONS = { pending_approval: ['Send for approval', 'check'], approved: ['Mark as approved', 'check'], ordered: ['Mark as ordered', 'cart'], draft: ['Back to draft', 'edit'], cancelled: ['Cancel order', 'trash'] };

  async function viewPO(id) {
    const d = await loadP();
    const po = d.m.pos.get(id);
    if (!po) return notFoundView('purchase order');
    const lines = (d.linesBy.get(id) || []).slice().sort((a, b) => a.sort - b.sort);
    const rcs = d.rcBy.get(id) || [];
    const exp = po.expenseId ? d.m.expenses.get(po.expenseId) : null;
    const pays = exp ? (d.paysBy.get(exp.id) || []) : [];
    const sup = d.m.suppliers.get(po.supplierId);
    const wrap = h('div', { class: 'stack', id: 'po-page' });
    wrap.appendChild(crumb('#/procurement', 'Procurement'));
    wrap.appendChild(pageHead(po.poNumber, (sup ? sup.name : 'Supplier') + ' · ordered ' + fmtYmd(po.orderDate)));
    addChips(wrap, [poChip(po.status), exp ? payChip(exp.amount > 0 ? exp.paymentStatus : '') : null]);
    // four separate figures
    wrap.appendChild(h('div', { class: 'stats', id: 'po-figures' },
      stat('Ordered', money(po.total, d), '', 'Total of the order'), stat('Goods received', money(po.receivedValue, d), '', 'Value delivered so far'),
      stat('Expense recorded', money(exp ? exp.amount : 0, d), '', 'Cost of what was received'), stat('Paid', money(exp ? exp.amountPaid : 0, d), '', exp && exp.lastPaidDate ? 'Last payment ' + fmtYmd(exp.lastPaidDate) : 'Payments made'),
      stat('Still owed', money(exp ? exp.balance : 0, d), exp && exp.balance > 0 ? 'stat-amber' : '', 'To the supplier')));
    wrap.appendChild(h('p', { class: 'small muted', text: 'Goods received, the cost recorded, what you have paid and what you still owe are kept separate, so each can be checked on its own.' }));
    // actions
    const acts = h('div', { class: 'actions', id: 'po-actions' });
    if (['approved', 'ordered', 'partially_received'].indexOf(po.status) !== -1) acts.appendChild(link('#/procurement/' + id + '/receive', 'Receive goods', 'btn btn-primary', 'inventory'));
    if (exp && exp.balance > 0) acts.appendChild(link('#/expenses/' + exp.id + '/pay', 'Record payment', 'btn btn-secondary', 'receipt'));
    (P.PO_MOVES[po.status] || []).forEach((st) => {
      const a = STATUS_ACTIONS[st];
      if (!a) return;
      acts.appendChild(button(a[0], st === 'cancelled' ? 'btn btn-danger-outline' : 'btn btn-secondary', async () => {
        if (st === 'cancelled') {
          const ok = await confirmDialog({ title: 'Cancel ' + po.poNumber + '?', message: 'Nothing is deleted. Deliveries already recorded stay recorded. You can reopen a cancelled order as a draft.', confirmText: 'Cancel order', danger: true });
          if (!ok) return;
        }
        const person = await needPerson('Your name for the record');
        if (!person) return;
        try { await P.setPurchaseStatus(id, st, { person }); toast('Order is now ' + P.poLabel(st).toLowerCase() + '.'); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
      }, a[1]));
    });
    if (po.status !== 'cancelled') acts.appendChild(link('#/procurement/' + id + '/edit', 'Edit order', 'btn btn-secondary', 'edit'));
    if (acts.children.length) wrap.appendChild(acts);
    if (po.status === 'draft' || po.status === 'pending_approval') wrap.appendChild(notice('info', 'Not ordered yet.', 'Mark the order as approved or ordered when it is placed. Goods can be received only after that.'));
    // lines
    wrap.appendChild(section('Items ordered', 'inventory', h('ul', { class: 'card-list' }, lines.map((l) => {
      const left = Math.max(0, l.quantity - l.receivedQty);
      return h('li', { class: 'lot-row' },
        h('a', { class: 'row-title', href: '#/inventory/item/' + l.itemId, text: l.itemName }),
        h('div', { class: 'small muted', text: qty(l.quantity) + ' ' + l.unit + ' at ' + money(l.unitPrice, d) + (l.discount ? ' less ' + money(l.discount, d) : '') + ' = ' + money(l.lineTotal, d) }),
        h('div', { class: 'small', text: 'Received ' + qty(l.receivedQty) + ' of ' + qty(l.quantity) + (left > 0 && l.receivedQty > 0 ? ' (' + qty(left) + ' still to come)' : '') }),
        h('progress', { max: String(l.quantity || 1), value: String(Math.min(l.receivedQty, l.quantity)), 'aria-label': 'Received so far' }));
    }))));
    // deliveries
    wrap.appendChild(section('Deliveries', 'truck', rcs.length ? h('ul', { class: 'card-list' }, rcs.map((rc) => h('li', { class: 'lot-row' },
      h('div', { class: 'row-title', text: rc.receiptNo + ' · ' + fmtYmd(rc.deliveryDate) + ' · ' + money(rc.total, d) }),
      h('div', { class: 'small muted', text: rc.lines.map((l) => qty(l.quantity) + ' ' + l.unit + ' ' + l.itemName).join(', ') }),
      h('div', { class: 'small muted', text: [rc.invoiceRef ? 'Invoice ' + rc.invoiceRef : '', rc.receivedBy ? 'received by ' + rc.receivedBy : '', 'recorded ' + IU.fmtDateTime(rc.createdAt)].filter(Boolean).join(' · ') }),
      rc.voidedAt ? h('div', { class: 'stack-tight' }, h('span', { class: 'chip chip-over', text: 'Reversed' }), h('div', { class: 'small inv-red-text', text: 'Reversed ' + IU.fmtDateTime(rc.voidedAt) + ' by ' + (rc.voidedBy || 'unknown') + ': ' + rc.voidReason })) : null,
      !rc.voidedAt ? button('Reverse this delivery', 'btn btn-secondary btn-small', async () => {
        const res = await askFields('Reverse ' + rc.receiptNo + '?', ['Use this only if the delivery was recorded by mistake. The stock is taken back out and the cost is reduced. The original record is kept.', 'It cannot be reversed if some of that stock has already been used, or if payments are more than what is left of the cost.'],
          [{ name: 'reason', label: 'Reason', required: true, max: 300 }, { name: 'person', label: 'Your name', required: true, value: lastPerson(), max: 80 }], 'Reverse delivery', true);
        if (!res) return;
        try { await P.voidReceipt(rc.id, res); rememberPerson(res.person); toast('Delivery reversed.'); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
      }, 'restore') : null))) : h('p', { class: 'muted', text: 'Nothing has been delivered yet.' })));
    // expense and payments
    if (exp && exp.amount > 0 || pays.length) {
      wrap.appendChild(section('Payments', 'receipt', [h('p', { class: 'small', text: 'Expense: ' + money(exp.amount, d) + ' · paid ' + money(exp.amountPaid, d) + ' · owed ' + money(exp.balance, d) }),
        pays.length ? h('ul', { class: 'card-list' }, pays.map((p) => payRow(p, d))) : h('p', { class: 'muted', text: 'No payments yet.' }),
        h('div', { class: 'actions' }, link('#/expenses/' + exp.id, 'Open the expense', 'btn btn-secondary', 'receipt'), exp.balance > 0 ? link('#/expenses/' + exp.id + '/pay', 'Record payment', 'btn btn-primary', 'plus') : null)]));
    }
    // details and history
    wrap.appendChild(section('Details', 'info', kvList([['Supplier', sup ? h('a', { href: '#/suppliers/' + sup.id, text: sup.name }) : ''], ['Expected delivery', po.expectedDate ? fmtYmd(po.expectedDate) : ''], ['Farm', farmName(d, po.farmId)], ['Department', po.department],
      ['Expense category', po.expenseCategory ? expCatLabel(d, po.expenseCategory) : exp ? expCatLabel(d, exp.category) : ''], ['Ordered by', po.orderedBy], ['Supplier invoice', po.invoiceRef], ['Notes', po.notes], ['Created', IU.fmtDateTime(po.createdAt)], ['Last changed', IU.fmtDateTime(po.updatedAt)]])));
    if ((po.history || []).length) wrap.appendChild(section('History', 'records', h('ul', { class: 'card-list' }, po.history.slice().reverse().map((x) => h('li', { class: 'lot-row' },
      h('div', { class: 'row-title', text: P.poLabel(x.status) + ' · ' + IU.fmtDateTime(x.at) }), h('div', { class: 'small muted', text: [x.by ? 'by ' + x.by : '', x.note].filter(Boolean).join(' · ') }))))));
    if (['draft', 'pending_approval', 'cancelled'].indexOf(po.status) !== -1 && !rcs.length) {
      wrap.appendChild(h('div', { class: 'actions' }, button('Delete order', 'btn btn-danger-outline', async () => {
        const ok = await confirmDialog({ title: 'Delete ' + po.poNumber + '?', message: 'Nothing was received on this order, so it can be deleted. This cannot be undone.', confirmText: 'Delete', danger: true });
        if (!ok) return;
        try { await P.deletePurchaseOrder(id); toast('Order deleted.'); goto('#/procurement', true); } catch (e) { toast(friendlyError(e), 'error'); }
      }, 'trash')));
    }
    return wrap;
  }

  function payRow(p, d, onRemove) {
    return h('li', { class: 'lot-row' },
      h('div', { class: 'row-title', text: fmtYmd(p.paidDate) + ' · ' + money(p.amount, d) }),
      h('div', { class: 'small muted', text: [P.methodLabel(p.method), p.reference ? 'ref ' + p.reference : '', p.person ? 'by ' + p.person : '', p.notes].filter(Boolean).join(' · ') + ' · recorded ' + IU.fmtDateTime(p.createdAt) }),
      button('Remove', 'btn btn-secondary btn-small', async () => {
        const ok = await confirmDialog({ title: 'Remove this payment?', message: 'Use this only if the payment was recorded by mistake. The balance owed goes back up. The removal is written to the activity log.', confirmText: 'Remove payment', danger: true });
        if (!ok) return;
        try { await P.removePayment(p.id); toast('Payment removed.'); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
      }, 'trash'));
  }

  /* ================================================================== */
  /* Receive goods                                                       */
  /* ================================================================== */

  async function viewReceiveGoods(id) {
    const d = await loadP();
    const po = d.m.pos.get(id);
    if (!po) return notFoundView('purchase order');
    const lines = (d.linesBy.get(id) || []).slice().sort((a, b) => a.sort - b.sort);
    const wrap = h('div', { class: 'stack', id: 'receive-page' });
    wrap.appendChild(crumb('#/procurement/' + id, po.poNumber));
    wrap.appendChild(pageHead('Receive goods', po.poNumber + ' · ' + (supName(d, po.supplierId) || 'Supplier')));
    if (['approved', 'ordered', 'partially_received'].indexOf(po.status) === -1) {
      wrap.appendChild(notice('warn', po.status === 'received' ? 'Everything has been received.' : 'This order cannot receive goods yet.', po.status === 'received' ? 'There is nothing left to receive on this order.' : 'Mark the order as ordered first.'));
      wrap.appendChild(link('#/procurement/' + id, 'Back to the order', 'btn btn-secondary'));
      return wrap;
    }
    const F = {};
    const data = { deliveryDate: d.today, receivedBy: lastPerson(), person: lastPerson(), invoiceRef: po.invoiceRef || '', payMode: 'credit', payDate: d.today };
    const cards = [];
    const fillAll = [];
    lines.forEach((l) => {
      const left = Math.max(0, r3(l.quantity - l.receivedQty));
      if (left <= 0) return;
      const it = d.m.items.get(l.itemId);
      const c = {
        line: l,
        q: formControl({ name: 'rq_' + l.id, label: 'Quantity received now (' + l.unit + ')', inputmode: 'decimal', max: 20, hint: 'Up to ' + qty(left) + ' ' + l.unit }, ''),
        p: formControl({ name: 'rp_' + l.id, label: 'Price per unit (ordered at ' + amt(l.unitPrice) + ')', inputmode: 'decimal', max: 20, hint: 'Change only if the supplier charged a different price' }, ''),
        b: formControl({ name: 'rb_' + l.id, label: 'Batch or lot number (optional)', max: 40 }, ''),
        e: formControl({ name: 're_' + l.id, label: 'Expiry date (optional)', type: 'date' }, ''),
        l: formControl({ name: 'rl_' + l.id, label: 'Storage place', type: 'select', options: IU.locationOptions(d, '') }, it && it.defaultLocationId ? it.defaultLocationId : ''),
        n: formControl({ name: 'rn_' + l.id, label: 'Note (optional)', max: 300 }, ''),
      };
      F['rq_' + l.id] = c.q; F['rp_' + l.id] = c.p; F['rb_' + l.id] = c.b; F['re_' + l.id] = c.e; F['rl_' + l.id] = c.l; F['rn_' + l.id] = c.n;
      fillAll.push(() => { c.q.el.value = String(left); });
      cards.push(h('div', { class: 'line-card' }, h('div', { class: 'row-title', text: l.itemName }),
        h('div', { class: 'small muted', text: 'Ordered ' + qty(l.quantity) + ' ' + l.unit + ', received so far ' + qty(l.receivedQty) + ', still to come ' + qty(left) }),
        c.q.wrap, c.p.wrap, h('details', { class: 'details' }, h('summary', { text: 'Batch, expiry date, storage place, note' }), c.b.wrap, c.e.wrap, c.l.wrap, c.n.wrap)));
      c.c = c;
    });
    const fields = [group('Delivery', [text2(F, data, 'deliveryDate', 'Delivery date', { type: 'date', required: true }), text2(F, data, 'invoiceRef', 'Supplier invoice or delivery note (optional)', { max: 100 }), text2(F, data, 'receivedBy', 'Received by', { max: 80 })]),
      group('What arrived', [button('Fill in everything still to come', 'btn btn-secondary btn-small', () => fillAll.forEach((f) => f()), 'check')].concat(cards, [h('p', { class: 'hint', text: 'Leave a quantity empty for an item that has not arrived. Only what you type here is added to stock.' })])),
      paymentGroup(d, F, data, 'Paid in full for this delivery'), group('More', [text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 })])];
    const key = newKey();
    wrap.appendChild(notice('info', 'Only what you receive is added to stock.', 'You can receive part of an order now and the rest later. The cost is added to the order\'s single expense each time.'));
    wrap.appendChild(simpleForm({
      F, fields, saveText: 'Save delivery', cancelHref: '#/procurement/' + id,
      extra: () => ({ lines: cards.length ? lines.filter((l) => F['rq_' + l.id]).map((l) => ({ poItemId: l.id, quantity: F['rq_' + l.id].el.value, unitPrice: F['rp_' + l.id].el.value, batchNo: F['rb_' + l.id].el.value, expiryDate: F['re_' + l.id].el.value, locationId: F['rl_' + l.id].el.value, notes: F['rn_' + l.id].el.value })) : [] }),
      async save(input) {
        const res = await P.receiveGoods(id, input, { requestKey: key });
        rememberPerson(input.receivedBy);
        return res.po;
      },
      savedText: 'Delivery saved.', afterHref: (po) => '#/procurement/' + po.id,
    }));
    return wrap;
  }
  const r3 = (n) => Math.round(n * 1000) / 1000;

  /* ================================================================== */
  /* Expenses                                                            */
  /* ================================================================== */

  function allocText(e, d) {
    const parts = [];
    if (e.cycleId && d.m.cycles.get(e.cycleId)) parts.push('Cycle: ' + d.m.cycles.get(e.cycleId).name);
    else if (e.fieldId && d.m.fields.get(e.fieldId)) parts.push('Field: ' + d.m.fields.get(e.fieldId).name);
    else if (e.farmId) parts.push('Farm: ' + farmName(d, e.farmId));
    if (e.department) parts.push(e.department);
    return parts.join(' · ');
  }

  function expenseRow(e, d) {
    const when = e.kind === 'purchase' && e.accruals && e.accruals.length ? e.accruals[e.accruals.length - 1].date : e.incurredDate;
    return row('#/expenses/' + e.id, e.description, [fmtYmd(when) + ' · ' + expCatLabel(d, e.category), allocText(e, d)],
      [h('span', { class: 'chip chip-warn', text: money(e.amount, d) }), payChip(e.paymentStatus), e.kind === 'purchase' ? h('span', { class: 'chip', text: 'Purchase' }) : null]);
  }

  async function viewExpenses() {
    const d = await loadP();
    const wrap = h('div', { class: 'stack', id: 'expenses-page' });
    wrap.appendChild(pageHead('Expenses', 'What the farm has spent'));
    wrap.appendChild(h('div', { class: 'actions' }, link('#/expenses/new', 'Add expense', 'btn btn-primary', 'plus'), link('#/finance', 'Finance summary', 'btn btn-secondary', 'finance')));
    const real = d.expenses.filter((e) => !(e.kind === 'purchase' && !(e.amount > 0)));
    if (!real.length) {
      wrap.appendChild(UI.emptyState('No expenses yet', 'Record what you spend: labour, fuel, transport, repairs and more. Purchases you record under Procurement appear here automatically.', link('#/expenses/new', 'Add expense', 'btn btn-primary', 'plus')));
      return wrap;
    }
    const search = h('input', { type: 'search', class: 'search', placeholder: 'Search description, payee, receipt…', 'aria-label': 'Search expenses', autocomplete: 'off' });
    const cat = formControl({ name: 'e-cat', label: 'Category', type: 'select', options: [['', 'All categories']].concat(expCatOptions(d, '')) }, '');
    const pay = formControl({ name: 'e-pay', label: 'Payment', type: 'select', options: [['', 'Any payment status'], ['unpaid', 'Unpaid'], ['partial', 'Partly paid'], ['paid', 'Paid']] }, '');
    const farm = formControl({ name: 'e-farm', label: 'Farm', type: 'select', options: [['', 'All farms']].concat(d.farms.map((f) => [f.id, f.name])) }, '');
    const cyc = formControl({ name: 'e-cycle', label: 'Crop cycle', type: 'select', options: [['', 'All cycles']].concat(d.cycles.map((c) => [c.id, IU.cycleLabel(c, d)])) }, '');
    const sup = formControl({ name: 'e-sup', label: 'Supplier', type: 'select', options: [['', 'All suppliers']].concat(d.suppliers.map((s) => [s.id, s.name])) }, '');
    const kind = formControl({ name: 'e-kind', label: 'Kind', type: 'select', options: [['', 'All'], ['manual', 'Typed in'], ['purchase', 'From purchases']] }, '');
    const from = formControl({ name: 'e-from', label: 'From date', type: 'date' }, '');
    const to = formControl({ name: 'e-to', label: 'To date', type: 'date' }, '');
    const sums = h('div', { class: 'stats', id: 'exp-sums' });
    const list = h('ul', { class: 'card-list', id: 'exp-list' });
    const count = h('p', { class: 'small muted', id: 'exp-count' });
    let shown = 40;
    const more = button('Show more', 'btn btn-secondary btn-block', () => { shown += 40; draw(); });
    const draw = () => {
      const rows = P.filterExpenses(d.expenses, { q: search.value, category: cat.el.value, payment: pay.el.value, farmId: farm.el.value, cycleId: cyc.el.value, supplierId: sup.el.value, kind: kind.el.value, from: from.el.value, to: to.el.value });
      const total = rows.reduce((n, e) => n + (from.el.value || to.el.value ? P.slices(e).filter((sl) => (!from.el.value || sl.date >= from.el.value) && (!to.el.value || sl.date <= to.el.value)).reduce((a, sl) => a + sl.amount, 0) : e.amount), 0);
      const paid = rows.reduce((n, e) => n + e.amountPaid, 0);
      const owed = rows.reduce((n, e) => n + e.balance, 0);
      sums.replaceChildren(stat('Incurred', money(r2(total), d), '', plural(rows.length, 'expense')), stat('Paid', money(r2(paid), d)), stat('Still owed', money(r2(owed), d), owed ? 'stat-amber' : ''));
      list.replaceChildren.apply(list, rows.slice(0, shown).map((e) => expenseRow(e, d)));
      count.textContent = rows.length ? (rows.length > shown ? 'Showing the latest ' + shown + ' of ' + rows.length : '') : 'No expenses match these filters.';
      more.hidden = rows.length <= shown;
    };
    [search, cat.el, pay.el, farm.el, cyc.el, sup.el, kind.el, from.el, to.el].forEach((x) => { x.addEventListener('input', () => { shown = 40; draw(); }); x.addEventListener('change', () => { shown = 40; draw(); }); });
    wrap.appendChild(sums);
    wrap.appendChild(h('div', { class: 'filters' }, search, cat.wrap, pay.wrap, farm.wrap, cyc.wrap, sup.wrap, kind.wrap, from.wrap, to.wrap));
    wrap.appendChild(count);
    wrap.appendChild(list);
    wrap.appendChild(more);
    draw();
    return wrap;
  }

  async function viewExpense(id) {
    const d = await loadP();
    const e = d.m.expenses.get(id);
    if (!e) return notFoundView('expense');
    const pays = d.paysBy.get(id) || [];
    const po = e.purchaseOrderId ? d.m.pos.get(e.purchaseOrderId) : null;
    const wrap = h('div', { class: 'stack', id: 'expense-page' });
    wrap.appendChild(crumb('#/expenses', 'Expenses'));
    wrap.appendChild(pageHead(e.description, expCatLabel(d, e.category) + ' · ' + fmtYmd(e.incurredDate)));
    addChips(wrap, [payChip(e.amount > 0 ? e.paymentStatus : ''), e.kind === 'purchase' ? h('span', { class: 'chip', text: 'From a purchase' }) : null]);
    wrap.appendChild(h('div', { class: 'stats', id: 'expense-figures' }, stat('Amount', money(e.amount, d), '', 'Cost recorded'), stat('Paid', money(e.amountPaid, d), '', e.lastPaidDate ? 'Last paid ' + fmtYmd(e.lastPaidDate) : 'Nothing paid yet'), stat('Still owed', money(e.balance, d), e.balance > 0 ? 'stat-amber' : '', e.supplierId ? 'To ' + supName(d, e.supplierId) : '')));
    if (po) wrap.appendChild(notice('info', 'This expense comes from ' + po.poNumber + '.', 'It follows what was received on that order. Open the order to receive more, or to reverse a delivery.'));
    const acts = h('div', { class: 'actions' });
    if (e.balance > 0) acts.appendChild(link('#/expenses/' + id + '/pay', 'Record payment', 'btn btn-primary', 'plus'));
    if (po) acts.appendChild(link('#/procurement/' + po.id, 'Open ' + po.poNumber, 'btn btn-secondary', 'cart'));
    acts.appendChild(link('#/expenses/' + id + '/edit', 'Edit', 'btn btn-secondary', 'edit'));
    wrap.appendChild(acts);
    wrap.appendChild(section('Payments', 'receipt', pays.length ? h('ul', { class: 'card-list' }, pays.map((p) => payRow(p, d))) : h('p', { class: 'muted', text: e.amount > 0 ? 'No payments yet.' : 'Nothing to pay yet.' })));
    wrap.appendChild(section('Details', 'info', kvList([['Category', expCatLabel(d, e.category)], ['Date the cost was incurred', fmtYmd(e.incurredDate)], ['Belongs to', allocText(e, d)], ['Supplier', e.supplierId ? h('a', { href: '#/suppliers/' + e.supplierId, text: supName(d, e.supplierId) }) : ''], ['Payee', e.payee],
      ['Receipt or invoice', e.receiptRef], ['Recorded by', e.person], ['Notes', e.notes], ['Recorded', IU.fmtDateTime(e.createdAt)], ['Last changed', IU.fmtDateTime(e.updatedAt)]])));
    if (e.kind === 'manual' && AMA.opsUi && AMA.opsUi.photosSection) {
      try { wrap.appendChild(await AMA.opsUi.photosSection('expenses', e)); } catch (err) { /* photographs are optional */ }
    }
    if (e.kind === 'manual') {
      wrap.appendChild(h('div', { class: 'actions' }, button('Delete expense', 'btn btn-danger-outline', async () => {
        const ok = await confirmDialog({ title: 'Delete this expense?', message: 'The expense, its payments and its photographs are deleted. This cannot be undone.', confirmText: 'Delete', danger: true });
        if (!ok) return;
        try { await P.deleteExpense(id); toast('Expense deleted.'); goto('#/expenses', true); } catch (err) { toast(friendlyError(err), 'error'); }
      }, 'trash')));
    }
    return wrap;
  }

  async function viewExpenseForm(id) {
    const d = await loadP();
    const existing = id ? d.m.expenses.get(id) : null;
    if (id && !existing) return notFoundView('expense');
    const purchase = !!existing && existing.kind === 'purchase';
    const data = existing ? Object.assign({}, existing) : { incurredDate: d.today, payStatus: 'paid', person: lastPerson(), allocType: '', farmId: defaultFarm(d), category: '' };
    if (existing && !data.allocType) data.allocType = '';
    const F = {};
    const cats = expCatOptions(d, data.category);
    F.category = formControl({ name: 'category', label: 'Category', type: 'select', required: true, options: [['', 'Choose a category']].concat(cats) }, data.category || '');
    F.payStatus = formControl({ name: 'payStatus', label: 'Payment', type: 'select', options: P.PAY_STATUS, hint: 'Choose Unpaid for a bill you will pay later.' }, 'paid');
    F.amountPaid = formControl({ name: 'amountPaid', label: 'Amount paid so far', inputmode: 'decimal', max: 20 }, '');
    F.paidDate = formControl({ name: 'paidDate', label: 'Date paid', type: 'date', hint: 'Leave as it is if you paid on the same day.' }, data.incurredDate);
    F.paymentMethod = formControl({ name: 'paymentMethod', label: 'Paid by', type: 'select', options: P.PAYMENT_METHODS }, data.paymentMethod || '');
    const payBox = h('div', { class: 'stack-tight', id: 'exp-pay-fields' }, F.amountPaid.wrap, F.paidDate.wrap, F.paymentMethod.wrap);
    const syncPay = () => { payBox.hidden = F.payStatus.el.value === 'unpaid'; F.amountPaid.wrap.hidden = F.payStatus.el.value !== 'partial'; };
    F.payStatus.el.addEventListener('change', syncPay);
    syncPay();
    const allocOptions = P.ALLOC_TYPES.filter((a) => !purchase || ['', 'farm', 'department', 'admin'].indexOf(a[0]) !== -1);
    F.allocType = formControl({ name: 'allocType', label: 'What does this cost belong to?', type: 'select', options: allocOptions, hint: purchase ? 'Goods bought through an order reach fields and crop cycles when they are issued from stock.' : '' }, data.allocType || '');
    const allocNodes = allocControls(d, data, F, { farmBlank: 'Choose the farm' });
    F.department = formControl({ name: 'department', label: 'Department', list: 'dept-list', max: 60 }, data.department || '');
    const deptNode = h('div', null, F.department.wrap, h('datalist', { id: 'dept-list' }, deptList(d).map((x) => h('option', { value: x }))));
    const syncAlloc = () => {
      const t = F.allocType.el.value;
      F.farmId.wrap.hidden = ['farm', 'field', 'cycle'].indexOf(t) === -1;
      F.fieldId.wrap.hidden = ['field', 'cycle'].indexOf(t) === -1;
      F.cycleId.wrap.hidden = t !== 'cycle';
      deptNode.hidden = t !== 'department';
    };
    F.allocType.el.addEventListener('change', syncAlloc);
    syncAlloc();
    F.supplierId = formControl({ name: 'supplierId', label: 'Supplier (optional)', type: 'select', options: IU.supplierOptions(d, data.supplierId) }, data.supplierId || '');
    const picker = !existing && AMA.opsUi && AMA.opsUi.photoPicker ? AMA.opsUi.photoPicker() : null;
    const quick = [text2(F, data, 'description', 'What was it for?', { required: true, max: 200, placeholder: 'For example Hired labour: weeding' }), F.category.wrap, text2(F, data, 'amount', 'Amount (' + IU.cur(d) + ')', { required: true, inputmode: 'decimal', max: 20 }), text2(F, data, 'incurredDate', 'Date', { type: 'date', required: true })];
    if (purchase) quick.splice(0, 4, F.category.wrap);
    const more = [F.allocType.wrap].concat(allocNodes, [deptNode], purchase ? [] : [F.supplierId.wrap, text2(F, data, 'payee', 'Paid to (if not a supplier)', { max: 100 }), text2(F, data, 'receiptRef', 'Receipt or invoice number', { max: 100 }), text2(F, data, 'person', 'Recorded by', { max: 80 })], [text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 })], picker ? [picker.node] : []);
    const fields = [group(purchase ? 'Expense' : 'The expense', quick.concat(existing ? [] : [F.payStatus.wrap, payBox])), h('details', { class: 'details', open: !!existing }, h('summary', { text: 'More details (optional)' }), h('div', { class: 'stack' }, more))];
    const key = newKey();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb(existing ? '#/expenses/' + id : '#/expenses', existing ? 'Back' : 'Expenses'));
    wrap.appendChild(pageHead(existing ? 'Edit expense' : 'Add expense'));
    if (purchase) wrap.appendChild(notice('info', 'This expense comes from a purchase order.', 'The amount follows what was received. You can change its category, what it belongs to and the notes.'));
    wrap.appendChild(simpleForm({
      F, fields, saveText: existing ? 'Save changes' : 'Save expense', cancelHref: existing ? '#/expenses/' + id : '#/expenses',
      save: remapErrors(async (input) => {
        const t = input.allocType;
        if (t === 'farm') Object.assign(input, { fieldId: '', cycleId: '', department: '' });
        else if (t === 'department') Object.assign(input, { farmId: '', fieldId: '', cycleId: '' });
        else if (t === 'field') Object.assign(input, { cycleId: '', department: '' });
        else if (t === 'cycle') Object.assign(input, { department: '' });
        else Object.assign(input, { farmId: '', fieldId: '', cycleId: '', department: '' });
        input.payMethod = input.paymentMethod;
        input.payPerson = input.person;
        if (existing) return P.updateExpense(id, input);
        const res = await P.createExpense(input, { requestKey: key });
        rememberPerson(input.person);
        if (picker && picker.files().length) {
          toast('Adding photographs…');
          const ph = await AMA.opsUi.addFiles('expenses', res.expense.id, picker.files());
          if (ph.problems && ph.problems.length) toast('Saved, but a photograph was not added: ' + ph.problems[0], 'error');
        }
        return res.expense;
      }, { payMethod: 'paymentMethod', payPerson: 'person', payReference: 'receiptRef', payAmount: 'amountPaid', payDate: 'paidDate' }),
      savedText: existing ? 'Expense updated.' : 'Expense saved.', afterHref: (rec) => '#/expenses/' + rec.id,
    }));
    return wrap;
  }

  async function viewPay(id) {
    const d = await loadP();
    const e = d.m.expenses.get(id);
    if (!e) return notFoundView('expense');
    const F = {};
    const data = { date: d.today, person: lastPerson() };
    F.method = formControl({ name: 'method', label: 'Paid by', type: 'select', options: P.PAYMENT_METHODS }, '');
    const amountCtl = text2(F, data, 'amount', 'Amount paid (' + IU.cur(d) + ')', { required: true, inputmode: 'decimal', max: 20, hint: 'Still owed: ' + money(e.balance, d) });
    const fields = [group('Payment', [amountCtl, button('Pay the full balance', 'btn btn-secondary btn-small', () => { F.amount.el.value = String(e.balance); }, 'check'), text2(F, data, 'date', 'Date paid', { type: 'date', required: true }), F.method.wrap,
      text2(F, data, 'reference', 'Payment reference (optional)', { max: 100 }), text2(F, data, 'person', 'Paid by (person)', { max: 80 }), text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 2, max: 500 })])];
    const key = newKey();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb('#/expenses/' + id, 'Back'));
    wrap.appendChild(pageHead('Record payment', e.description));
    if (!(e.balance > 0)) wrap.appendChild(notice('ok', 'Nothing is owed on this expense.', 'It is fully paid.'));
    wrap.appendChild(simpleForm({
      F, fields, saveText: 'Save payment', cancelHref: '#/expenses/' + id,
      save: remapErrors(async (input) => {
        const res = await P.recordPayment(id, input, { requestKey: key });
        rememberPerson(input.person);
        return res.expense;
      }, PAY_KEYS),
      savedText: 'Payment saved.', afterHref: () => '#/expenses/' + id,
    }));
    return wrap;
  }

  /* ================================================================== */
  /* Finance                                                             */
  /* ================================================================== */

  function breakdownCard(title, iconName, map, labelOf, total, d, href) {
    const items = [...map.entries()].filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
    return section(title, iconName, items.length ? h('ul', { class: 'card-list fig-list' }, items.map(([k, v]) => h('li', { class: 'fig-row' },
      h('div', { class: 'card-row' }, h('span', { class: 'fig-label', text: labelOf(k) }), h('span', { class: 'fig-amt', text: money(v, d) })),
      h('progress', { max: '100', value: String(total > 0 ? Math.round(v / total * 100) : 0), 'aria-label': labelOf(k) + ' share of the total' })))) : h('p', { class: 'muted', text: 'Nothing recorded in this period.' }));
  }

  function figureCards(d, fig) {
    return [
      breakdownCard('By category', 'receipt', fig.byCategory, (k) => expCatLabel(d, k), fig.incurred, d),
      breakdownCard('By farm', 'farm', fig.byFarm, (k) => farmName(d, k) || 'Farm', fig.incurred, d),
      breakdownCard('By crop cycle', 'crops', fig.byCycle, (k) => (d.m.cycles.get(k) ? IU.cycleLabel(d.m.cycles.get(k), d) : 'Crop cycle'), fig.incurred, d),
      fig.byDepartment.size ? breakdownCard('By department', 'work', fig.byDepartment, (k) => k, fig.incurred, d) : null,
    ].filter(Boolean);
  }

  let financePeriod = '';
  async function viewFinance(ctx) {
    const d = await loadP();
    const key = financePeriod || ctx.period || 'month';
    const range = AMA.dashboard.periodRange(key, d.today);
    const fig = P.financeFigures(d, d.moves, range);
    const month = P.financeFigures(d, d.moves, AMA.dashboard.periodRange('month', d.today));
    const year = P.financeFigures(d, d.moves, AMA.dashboard.periodRange('year', d.today));
    const all = P.financeFigures(d, d.moves, { from: '', to: '' });
    const wrap = h('div', { class: 'stack', id: 'finance-page' });
    wrap.appendChild(pageHead('Finance', 'Expenses, payments and what you owe. Amounts in ' + IU.cur(d) + '.'));
    wrap.appendChild(h('div', { class: 'quick-grid' }, link('#/expenses/new', 'Add expense', 'btn btn-primary', 'plus'), link('#/procurement/purchase', 'Record purchase', 'btn btn-secondary', 'cart'), link('#/expenses', 'All expenses', 'btn btn-secondary', 'receipt'), link('#/suppliers', 'Suppliers', 'btn btn-secondary', 'truck')));
    wrap.appendChild(h('div', { class: 'stats', id: 'fin-headline' }, stat('This month', money(month.incurred, d), '', 'Expenses incurred'), stat('This year', money(year.incurred, d), '', 'Expenses incurred'), stat('All time', money(all.incurred, d), '', 'Expenses incurred'), stat('You owe suppliers', money(all.owing, d), all.owing ? 'stat-amber' : '', 'Unpaid balances, all time', '#/suppliers')));
    const per = formControl({ name: 'fin-period', label: 'Period for the breakdown', type: 'select', options: AMA.dashboard.PERIODS }, key);
    per.el.addEventListener('change', () => { financePeriod = per.el.value; UI.render(); });
    wrap.appendChild(per.wrap);
    wrap.appendChild(h('section', { class: 'card', id: 'fin-period' }, h('h2', { class: 'card-title' }, icon('finance'), range.label),
      h('div', { class: 'stats' }, stat('Incurred', money(fig.incurred, d), '', 'Cost recorded in the period'), stat('Paid', money(fig.paid, d), '', 'Payments made in the period'), stat('Still owed', money(fig.owing, d), fig.owing ? 'stat-amber' : '', 'Unpaid right now')),
      h('p', { class: 'small muted', text: 'Incurred is when the cost arose (for purchases, when the goods arrived). Paid is when money left. Owed is what is unpaid today. They are different numbers on purpose.' })));
    wrap.appendChild(h('section', { class: 'card dash-na', id: 'fin-income' }, h('h2', { class: 'card-title' }, icon('sales'), 'Income and net result'),
      h('p', { class: 'muted', text: 'Income comes from sales records, and sales recording is not part of this version. So income and the net operating result are not shown. Nothing has been estimated or made up.' })));
    figureCards(d, fig).forEach((c) => wrap.appendChild(c));
    if (fig.stockUsedByCycle.size) {
      wrap.appendChild(breakdownCard('Stock used on crop cycles', 'inventory', fig.stockUsedByCycle, (k) => (d.m.cycles.get(k) ? IU.cycleLabel(d.m.cycles.get(k), d) : 'Crop cycle'), fig.stockUsedTotal, d));
      wrap.appendChild(h('p', { class: 'small muted', text: 'This is the cost of stock taken out of your store for each crop cycle. It was already counted as an expense when you bought it, so it is not added again above.' }));
    }
    const owedRows = [...d.balances.values()].sort((a, b) => b.balance - a.balance);
    wrap.appendChild(section('Unpaid supplier balances', 'truck', owedRows.length ? h('ul', { class: 'card-list' }, owedRows.slice(0, 8).map((b) => row('#/suppliers/' + b.supplierId, supName(d, b.supplierId) || 'Supplier', [plural(b.count, 'unpaid expense')], [h('span', { class: 'chip chip-late', text: money(b.balance, d) })]))) : h('p', { class: 'muted', text: 'You do not owe any supplier.' })));
    const recent = d.expenses.filter((e) => !(e.kind === 'purchase' && !(e.amount > 0))).slice(0, 5);
    wrap.appendChild(section('Recent expenses', 'records', [recent.length ? h('ul', { class: 'card-list' }, recent.map((e) => expenseRow(e, d))) : h('p', { class: 'muted', text: 'No expenses yet.' }), link('#/expenses', 'See all expenses', 'dash-more', 'chevron')]));
    wrap.appendChild(h('div', { class: 'actions' }, link('#/inventory/reports', 'Reports and exports', 'btn btn-secondary', 'report')));
    return wrap;
  }

  AMA.dashboard.registerModule('finance', {
    async view(ctx) { return viewFinance(ctx); },
    async homeCard(ctx) {
      const d = await loadP();
      const fig = P.financeFigures(d, d.moves, ctx.range);
      const card = h('section', { class: 'card', id: 'dash-finance', 'aria-label': 'Financial overview' });
      card.appendChild(h('a', { class: 'dash-link', href: '#/finance', 'aria-label': 'Financial overview: open Finance' }, h('div', { class: 'dash-title' }, icon('finance'), 'Financial overview'), h('div', { class: 'dash-sub', text: ctx.range.label + ' · ' + IU.cur(d) })));
      if (!d.expenses.length && !d.pos.length) {
        // Nothing has ever been recorded on this phone: say so plainly instead of showing a row of zeros.
        card.appendChild(h('p', { class: 'small muted', text: 'No expenses or purchases have been recorded yet. Income and net result are not shown: sales recording is not part of this version, so nothing is estimated.' }));
        card.appendChild(h('div', { class: 'actions' }, link('#/expenses/new', 'Add expense', 'btn btn-secondary btn-small', 'plus'), link('#/expenses', 'All expenses', 'btn btn-secondary btn-small', 'receipt')));
        return card;
      }
      card.appendChild(h('div', { class: 'dash-figs', role: 'group', 'aria-label': 'Expenses for ' + ctx.range.label },
        h('div', { class: 'dash-fig' }, h('div', { class: 'dash-fig-n dash-fig-fin', text: short(fig.incurred) }), h('div', { class: 'dash-fig-l', text: 'Expenses' })),
        h('div', { class: 'dash-fig' }, h('div', { class: 'dash-fig-n dash-fig-fin', text: short(fig.paid) }), h('div', { class: 'dash-fig-l', text: 'Paid' })),
        h('div', { class: 'dash-fig' }, h('div', { class: 'dash-fig-n dash-fig-fin' + (fig.owing ? ' dash-red' : ''), text: short(fig.owing) }), h('div', { class: 'dash-fig-l', text: 'Still owed' }))));
      card.appendChild(h('p', { class: 'small muted', text: 'Income and net result are not shown: sales recording is not part of this version, so nothing is estimated.' }));
      card.appendChild(h('div', { class: 'actions' }, link('#/expenses/new', 'Add expense', 'btn btn-secondary btn-small', 'plus'), link('#/expenses', 'All expenses', 'btn btn-secondary btn-small', 'receipt')));
      return card;
    },
    async reportCard(ctx) {
      const d = await loadP();
      const fig = P.financeFigures(d, d.moves, ctx.range);
      return h('section', { class: 'card', id: 'rep-finance' }, h('h2', { class: 'card-title' }, icon('finance'), 'Financial summary'),
        h('p', { class: 'small muted', text: ctx.range.label + ' · ' + IU.cur(d) }),
        kvList([['Expenses incurred', money(fig.incurred, d)], ['Payments made', money(fig.paid, d)], ['Still owed to suppliers (now)', money(fig.owing, d)], ['Income', 'Not available (no sales records in this version)']]),
        link('#/inventory/reports', 'Stock, purchase and expense reports', 'btn btn-secondary', 'report'));
    },
  });

  /* ================================================================== */
  /* Reports and exports                                                 */
  /* ================================================================== */

  let repPeriod = 'month';
  async function viewReports() {
    const d = await loadP();
    const wrap = h('div', { class: 'stack', id: 'p4-reports' });
    wrap.appendChild(crumb('#/inventory', 'Inventory'));
    wrap.appendChild(pageHead('Reports and exports', 'Choose dates, read the figures here, and save any report as a spreadsheet file (CSV) on this phone.'));
    const per = formControl({ name: 'rp-period', label: 'Period', type: 'select', options: AMA.dashboard.PERIODS.concat([['custom', 'Choose dates']]) }, repPeriod);
    const start = AMA.dashboard.periodRange(repPeriod === 'custom' ? 'month' : repPeriod, d.today);
    const from = formControl({ name: 'rp-from', label: 'From', type: 'date' }, start.from);
    const to = formControl({ name: 'rp-to', label: 'To', type: 'date' }, start.to);
    wrap.appendChild(h('div', { class: 'filters' }, per.wrap, h('div', { class: 'grid-2' }, from.wrap, to.wrap)));
    const out = h('div', { class: 'stack', id: 'rep-out' });
    wrap.appendChild(out);
    const stamp = () => d.today;
    const inR = (ymd, r) => !!ymd && (!r.from || ymd >= r.from) && (!r.to || ymd <= r.to);
    const draw = () => {
      const range = { from: from.el.value, to: to.el.value };
      const label = range.from || range.to ? (range.from ? fmtYmd(range.from) : 'the start') + ' to ' + (range.to ? fmtYmd(range.to) : 'today') : 'all dates on record';
      const fig = P.financeFigures(d, d.moves, range);
      const live = d.items.filter((x) => !x.archivedAt);
      const dash = I.dashboard(d, d.today);
      const csvBtn = (name, rowsFn, count, text) => button(text || 'Save as CSV', 'btn btn-secondary btn-small', () => {
        const rows = rowsFn();
        IU.downloadCsv('ama-farmtech-' + name + '-' + stamp() + '.csv', rows);
        toast('Saved ' + name + '.csv (' + plural(rows.length - 1, 'row') + ').');
      }, 'download');
      const reportCard = (id, title, sub, extra, rowsFn, count) => h('section', { class: 'card', id, 'data-report': id }, h('h2', { class: 'card-title' }, icon('report'), title),
        h('p', { class: 'small muted', text: sub }), extra || null, h('div', { class: 'actions' }, csvBtn(id.replace(/^rep-/, ''), rowsFn, count)));
      const cards = [];
      cards.push(h('section', { class: 'card', id: 'rep-summary' }, h('h2', { class: 'card-title' }, icon('finance'), 'Expenses: ' + label),
        h('div', { class: 'stats' }, stat('Incurred', money(fig.incurred, d), '', plural(fig.count, 'expense')), stat('Paid', money(fig.paid, d)), stat('Still owed now', money(fig.owing, d), fig.owing ? 'stat-amber' : '')),
        h('p', { class: 'small muted', text: 'Income is not shown: there are no sales records in this version.' })));
      figureCards(d, fig).slice(0, 3).forEach((c) => cards.push(c));
      const sortMap = (m, lab) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [lab(k), v]);
      cards.push(reportCard('rep-expenses-by-category', 'Expenses by category', label, null, () => [['Category', 'Amount incurred', 'Period']].concat(sortMap(fig.byCategory, (k) => expCatLabel(d, k)).map((x) => [x[0], x[1], label]))));
      cards.push(reportCard('rep-expenses-by-farm', 'Expenses by farm', label, null, () => [['Farm', 'Amount incurred', 'Period']].concat(sortMap(fig.byFarm, (k) => farmName(d, k) || 'Farm').map((x) => [x[0], x[1], label]))));
      cards.push(reportCard('rep-expenses-by-cycle', 'Expenses by crop cycle', label, null, () => [['Crop cycle', 'Amount incurred', 'Stock used (cost)', 'Period']].concat([...new Set([...fig.byCycle.keys(), ...fig.stockUsedByCycle.keys()])].map((k) => [d.m.cycles.get(k) ? d.m.cycles.get(k).name : 'Crop cycle', fig.byCycle.get(k) || 0, fig.stockUsedByCycle.get(k) || 0, label]))));
      const expRows = P.filterExpenses(d.expenses, range);
      cards.push(reportCard('rep-expense-list', 'All expenses', plural(expRows.length, 'expense') + ' in the period', null, () => [['Date', 'Description', 'Category', 'Amount', 'Paid', 'Still owed', 'Payment status', 'Farm', 'Department', 'Field', 'Crop cycle', 'Supplier or payee', 'Receipt or invoice', 'Source', 'Notes']]
        .concat(expRows.map((e) => [e.kind === 'purchase' && e.accruals && e.accruals.length ? e.accruals[e.accruals.length - 1].date : e.incurredDate, e.description, expCatLabel(d, e.category), e.amount, e.amountPaid, e.balance, e.paymentStatus, farmName(d, e.farmId),
          e.department, d.m.fields.get(e.fieldId) ? d.m.fields.get(e.fieldId).name : '', d.m.cycles.get(e.cycleId) ? d.m.cycles.get(e.cycleId).name : '', supName(d, e.supplierId) || e.payee, e.receiptRef, e.kind === 'purchase' ? 'Purchase order' : 'Typed in', e.notes]))));
      const pos = P.filterPurchases(d, range);
      cards.push(reportCard('rep-procurement-history', 'Procurement history', plural(pos.length, 'order') + ' ordered in the period', null, () => [['Order', 'Order date', 'Supplier', 'Status', 'Order total', 'Goods received (value)', 'Expense recorded', 'Paid', 'Still owed', 'Payment status', 'Supplier invoice', 'Farm', 'Department', 'Ordered by']]
        .concat(pos.map((p) => { const pay = P.poPayment(p, d.m.expenses); return [p.poNumber, p.orderDate, supName(d, p.supplierId), P.poLabel(p.status), p.total, p.receivedValue, pay.expense ? pay.expense.amount : 0, pay.paid, pay.owed, pay.status, p.invoiceRef, farmName(d, p.farmId), p.department, p.orderedBy]; }))));
      const supRows = d.suppliers.map((s) => {
        const orders = d.pos.filter((p) => p.supplierId === s.id && inR(p.orderDate, range));
        const paid = d.payments.filter((p) => p.supplierId === s.id && inR(p.paidDate, range)).reduce((n, p) => n + p.amount, 0);
        const b = d.balances.get(s.id);
        return [s.name, orders.length, fig.bySupplier.get(s.id) || 0, r2(paid), b ? b.balance : 0];
      }).filter((x) => x[1] || x[2] || x[3] || x[4]);
      cards.push(reportCard('rep-supplier-purchases', 'Supplier purchases', plural(supRows.length, 'supplier') + ' with activity', null, () => [['Supplier', 'Orders in the period', 'Cost incurred in the period', 'Paid in the period', 'Still owed now']].concat(supRows)));
      cards.push(h('h2', { class: 'section-title', text: 'Stock reports' }));
      cards.push(h('section', { class: 'card', id: 'rep-stock-summary' }, h('h2', { class: 'card-title' }, icon('inventory'), 'Stock today'),
        h('div', { class: 'stats' }, stat('Items', dash.totalItems), stat('Low or out', dash.lowStock + dash.outOfStock, dash.lowStock + dash.outOfStock ? 'stat-amber' : ''), stat('Expiring or expired', dash.expiringSoon + dash.expired, dash.expired ? 'stat-red' : dash.expiringSoon ? 'stat-amber' : ''), stat('Usable stock value', money(dash.usableValue, d))),
        h('p', { class: 'small muted', text: 'Stock value is what the stock cost you. It is not cash and it is not income. Stock reports show today\'s position; the movement history uses the dates above.' })));
      const stockHead = ['Item', 'Category', 'Unit', 'On hand', 'Usable', 'Expired', 'Minimum', 'Maximum', 'Average cost', 'Usable value', 'Expired value', 'Next expiry', 'Status', 'Supplier', 'Usual place'];
      const stockRow = (it) => { const a = d.an.get(it.id); return [it.name, I.categoryLabel(it.category, d.options), it.unit, a.onHand, a.available, a.expiredQty, it.minStock || '', it.maxStock == null ? '' : it.maxStock, a.avgCost, a.usableValue, a.expiredValue, a.nextExpiry || a.firstExpired, a.status === 'out' ? 'Out of stock' : a.status === 'low' ? 'Low stock' : 'In stock', supName(d, it.supplierId), (d.m.locations.get(it.defaultLocationId) || {}).name || '']; };
      cards.push(reportCard('rep-current-inventory', 'Current inventory', plural(live.length, 'item'), null, () => [stockHead].concat(live.map(stockRow))));
      const low = live.filter((x) => d.an.get(x.id).severity !== 'ok');
      cards.push(reportCard('rep-low-stock', 'Low stock and alerts', plural(low.length, 'item') + ' need attention', null, () => [stockHead.concat(['Alerts'])].concat(low.map((it) => stockRow(it).concat([d.an.get(it.id).flags.map((f) => f.text).join(' | ')])))));
      const lim = C.addDays(d.today, I.EXPIRY_WARN_DAYS);
      const exLots = d.lots.filter((l) => l.quantity > 0 && l.expiryDate && l.expiryDate <= lim).sort((a, b) => (a.expiryDate < b.expiryDate ? -1 : 1));
      cards.push(reportCard('rep-expiring-stock', 'Expiring and expired stock', plural(exLots.length, 'batch', 'batches') + ' expired or expiring within ' + I.EXPIRY_WARN_DAYS + ' days', null, () => [['Item', 'Batch', 'Place', 'Expiry date', 'Quantity', 'Unit', 'Status']]
        .concat(exLots.map((l) => { const it = d.m.items.get(l.itemId) || {}; return [it.name || '', l.batchNo, (d.m.locations.get(l.locationId) || {}).name || '', l.expiryDate, l.quantity, it.unit || '', l.expiryDate < d.today ? 'Expired' : 'Expires within ' + I.EXPIRY_WARN_DAYS + ' days']; }))));
      const mv = I.filterMoves(d.moves, range);
      cards.push(reportCard('rep-stock-movements', 'Stock movement history', plural(mv.length, 'movement') + ' in the period', null, () => [['Date', 'Item', 'Type', 'Quantity change', 'Unit', 'Value change', 'Cost per unit', 'Batches', 'From', 'To', 'Responsible person', 'Reason', 'Reference', 'Farm', 'Field', 'Crop cycle', 'Notes', 'Recorded at']]
        .concat(mv.map((m) => { const it = d.m.items.get(m.itemId) || {}; return [m.date, m.itemName, I.moveLabel(m.type), m.type === 'transfer' ? m.quantity : m.delta, it.unit || '', m.valueDelta, m.unitCost == null ? '' : m.unitCost, (m.lots || []).map((l) => (l.batchNo || 'no batch') + ' ' + l.quantity).join('; '),
          (d.m.locations.get(m.locationId) || {}).name || '', (d.m.locations.get(m.toLocationId) || {}).name || '', m.person, m.reason, m.reference, farmName(d, m.farmId), (d.m.fields.get(m.fieldId) || {}).name || '', (d.m.cycles.get(m.cycleId) || {}).name || '', m.notes, m.createdAt]; }))));
      out.replaceChildren.apply(out, cards);
    };
    per.el.addEventListener('change', () => {
      repPeriod = per.el.value;
      if (per.el.value !== 'custom') { const r = AMA.dashboard.periodRange(per.el.value, d.today); from.el.value = r.from; to.el.value = r.to; }
      draw();
    });
    [from.el, to.el].forEach((x) => x.addEventListener('change', () => { per.el.value = 'custom'; repPeriod = 'custom'; draw(); }));
    draw();
    return wrap;
  }

  /* ================================================================== */
  /* Routes                                                              */
  /* ================================================================== */

  const rx = (p) => new RegExp('^' + p + '$', 'i');
  const ROUTES = [
    [rx('/suppliers/?'), 'suppliers', 'supList'],
    [rx('/suppliers/new/?'), 'suppliers', 'supNew'],
    [rx('/suppliers/' + UUID + '/?'), 'suppliers', 'supView'],
    [rx('/suppliers/' + UUID + '/edit/?'), 'suppliers', 'supEdit'],
    [rx('/procurement/?'), 'procurement', 'poHome'],
    [rx('/procurement/new(?:/supplier/' + UUID + ')?/?'), 'procurement', 'poNew'],
    [rx('/procurement/purchase(?:/supplier/' + UUID + ')?/?'), 'procurement', 'poPurchase'],
    [rx('/procurement/' + UUID + '/?'), 'procurement', 'poView'],
    [rx('/procurement/' + UUID + '/edit/?'), 'procurement', 'poEdit'],
    [rx('/procurement/' + UUID + '/receive/?'), 'procurement', 'poReceive'],
    [rx('/expenses/?'), 'finance', 'expList'],
    [rx('/expenses/new/?'), 'finance', 'expNew'],
    [rx('/expenses/' + UUID + '/?'), 'finance', 'expView'],
    [rx('/expenses/' + UUID + '/edit/?'), 'finance', 'expEdit'],
    [rx('/expenses/' + UUID + '/pay/?'), 'finance', 'expPay'],
    [rx('/inventory/reports/?'), 'inventory', 'p4Reports'],
  ];
  const VIEWS = {
    supList: viewSuppliers,
    supNew: () => viewSupplierForm(null),
    supView: (r) => viewSupplier(r.match[1]),
    supEdit: (r) => viewSupplierForm(r.match[1]),
    poHome: viewProcurement,
    poNew: (r) => viewPOForm(null, r.match[1] || ''),
    poPurchase: (r) => viewPurchase(r.match[1] || ''),
    poView: (r) => viewPO(r.match[1]),
    poEdit: (r) => viewPOForm(r.match[1], ''),
    poReceive: (r) => viewReceiveGoods(r.match[1]),
    expList: viewExpenses,
    expNew: () => viewExpenseForm(null),
    expView: (r) => viewExpense(r.match[1]),
    expEdit: (r) => viewExpenseForm(r.match[1]),
    expPay: (r) => viewPay(r.match[1]),
    p4Reports: viewReports,
  };
  UI.addRoutes(ROUTES, VIEWS);

  AMA.procurementUi = { loadP, short, poRow, expenseRow, figureCards };
})(window);
