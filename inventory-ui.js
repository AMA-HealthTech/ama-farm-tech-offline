/*!
 * AMA FarmTech Offline - inventory-ui.js (Phase 4: inventory screens)
 * Ama Farms Ltd
 *
 * Screens for: the Inventory dashboard and alerts, items and batches, receiving, issuing, adjusting,
 * moving stock between places, the stock movement history, and the inventory setup lists.
 * Reads and writes data only through AMA.inventory (inventory.js). No network access.
 * All text is placed with textContent (never innerHTML).
 *
 * Exposes AMA.inventoryUi (used by procurement-ui.js and by the Phase 3 record pages).
 */
(function (global) {
  'use strict';

  const AMA = global.AMA;
  if (!AMA || !AMA.ui || !AMA.inventory || !AMA.cropsUi || !AMA.cropsUi.helpers || !AMA.dashboard) return;

  const UI = AMA.ui;
  const I = AMA.inventory;
  const C = AMA.crops;
  const db = AMA.db;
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
  const { formPage, section, row, chips, crumb, fmtYmd, group } = HP;
  const UUID = '([0-9a-f-]{36})';

  Object.assign(UI.ICONS, {
    minus: 'M5 12h14',
    swap: 'M7 7h12l-3-3M17 17H5l3 3',
    download: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14',
    sliders: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6',
    pin: 'M12 21s-6-5.5-6-10.5a6 6 0 0 1 12 0C18 15.5 12 21 12 21zM12 8.5a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z',
  });

  /* ================================================================== */
  /* Shared helpers                                                      */
  /* ================================================================== */

  const nf3 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });
  const nf2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const qty = (n) => nf3.format(Number(n) || 0);
  const amt = (n) => nf2.format(Number(n) || 0);
  const cur = (d) => (d && d.settings && d.settings.defaultCurrency) || 'UGX';
  const money = (n, d) => amt(n) + ' ' + cur(d);
  const lc = (s) => (s || '').toLowerCase();
  const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const newKey = () => (global.crypto && crypto.randomUUID ? crypto.randomUUID() : 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12));

  const PERSON_KEY = 'ama.person';
  function lastPerson() {
    try { return localStorage.getItem(PERSON_KEY) || ''; } catch (e) { return ''; }
  }
  function rememberPerson(p) {
    try { if (p && String(p).trim()) localStorage.setItem(PERSON_KEY, String(p).trim().slice(0, 80)); } catch (e) { /* per-person convenience only */ }
  }

  const LINK_ROUTE = { fertilisers: '#/ops/fertiliser/', protections: '#/ops/protection/', operations: '#/ops/activity/', irrigations: '#/ops/irrigation/' };

  function cycleLabel(c, d) {
    const crop = d.m.crops.get(c.cropId);
    return c.name + (crop && lc(crop.name) !== lc(c.name) ? ' (' + crop.name + ')' : '');
  }

  /** Everything the inventory screens need in one read, plus look-up maps, stock positions and today's date. */
  async function load() {
    const settings = await UI.refreshSettings();
    const inv = await I.loadAll();
    const crops = await C.loadAll();
    const suppliers = await db.withTx(['suppliers'], 'readonly', (s) => db.r(s.suppliers.getAll()));
    const d = Object.assign({}, inv, { farms: crops.farms, fields: crops.fields, crops: crops.crops, cycles: crops.cycles, suppliers: suppliers.sort(byName), settings });
    d.today = C.todayYmd(settings.defaultTimezone);
    d.m = {};
    ['items', 'locations', 'farms', 'fields', 'crops', 'cycles', 'suppliers'].forEach((k) => { d.m[k] = new Map(d[k].map((x) => [x.id, x])); });
    d.an = I.analyse(d.items, d.lots, d.today, d.options);
    return d;
  }

  const categoryOptions = (d, current) => I.CATEGORIES.map((c) => [c[0], c[1]])
    .concat(d.options.filter((o) => o.kind === 'invCategory' && (!o.archivedAt || o.id === current)).map((o) => [o.id, o.name]));
  const unitList = (d) => I.UNITS.concat(d.options.filter((o) => o.kind === 'unit' && !o.archivedAt).map((o) => o.name));
  const locationOptions = (d, current, blank) => [['', blank || 'No particular place']].concat(d.locations.filter((l) => !l.archivedAt || l.id === current).map((l) => [l.id, l.name]));
  const supplierOptions = (d, current, blank) => [['', blank || 'No supplier chosen']].concat(d.suppliers.filter((s) => s.status !== 'archived' && !s.archivedAt || s.id === current).map((s) => [s.id, s.name]));
  const locName = (d, id) => (id && d.m.locations.get(id) ? d.m.locations.get(id).name : '');
  const categoryText = (d, it) => I.categoryLabel(it.category, d.options);

  function fillSelect(sel, options, value) {
    sel.replaceChildren.apply(sel, options.map((o) => h('option', { value: o[0], text: o[1] })));
    sel.value = value || '';
    if (sel.value !== (value || '')) sel.value = '';
  }

  /** A small text dialog (used to rename a storage place). Resolves to the text, or null when cancelled. */
  function askText(title, value, okText, hint) {
    return new Promise((resolve) => {
      let result = null;
      const input = h('input', { type: 'text', value: value || '', 'aria-label': title, class: 'dialog-input-plain', maxlength: 60, autocomplete: 'off' });
      const dlg = h('dialog', { class: 'dialog' });
      dlg.appendChild(h('h2', { class: 'dialog-title', text: title }));
      if (hint) dlg.appendChild(h('p', { class: 'dialog-text', text: hint }));
      dlg.appendChild(input);
      dlg.appendChild(h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn btn-secondary', type: 'button', text: 'Cancel', onclick: () => dlg.close() }),
        h('button', { class: 'btn btn-primary', type: 'button', text: okText || 'Save', onclick() { if (input.value.trim()) { result = input.value.trim(); dlg.close(); } } })));
      dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
      document.body.appendChild(dlg);
      dlg.showModal();
      input.focus();
    });
  }

  /** Saves a spreadsheet-friendly (CSV) file on the phone. No network is used. */
  function downloadCsv(filename, rows) {
    const esc = (v) => {
      let s = v == null ? '' : String(v);
      if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; // a spreadsheet must never run typed text as a formula
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const text = '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = h('a', { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /** The "Farm / Field / Production cycle" controls, kept in step with each other. All optional. */
  function allocControls(d, data, F, o) {
    const opts = o || {};
    const live = (x, cur2) => !x.archivedAt || x.id === cur2;
    const farmOpts = [['', opts.farmBlank || 'No particular farm']].concat(d.farms.filter((x) => live(x, data.farmId)).sort(byName).map((x) => [x.id, x.name]));
    F.farmId = formControl({ name: 'farmId', label: 'Farm', type: 'select', options: farmOpts }, data.farmId || '');
    F.fieldId = formControl({ name: 'fieldId', label: 'Field', type: 'select', options: [['', 'No particular field']], hint: opts.fieldHint }, data.fieldId || '');
    F.cycleId = formControl({ name: 'cycleId', label: 'Production cycle', type: 'select', options: [['', 'Not linked to a cycle']], hint: 'Choosing a production cycle fills in the farm and field for you' }, data.cycleId || '');
    const refreshFields = () => {
      const fid = F.farmId.el.value;
      const cur2 = F.fieldId.el.value;
      fillSelect(F.fieldId.el, [['', 'No particular field']].concat(d.fields.filter((x) => x.farmId === fid && live(x, cur2)).sort(byName).map((x) => [x.id, x.name])), cur2);
    };
    const refreshCycles = () => {
      const fid = F.farmId.el.value;
      const fld = F.fieldId.el.value;
      const cur2 = F.cycleId.el.value;
      const list = d.cycles.filter((c) => (!fid || c.farmId === fid) && (!fld || c.fieldId === fld) && live(c, cur2) && (c.status !== 'cancelled' || c.id === cur2))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      fillSelect(F.cycleId.el, [['', 'Not linked to a cycle']].concat(list.map((c) => [c.id, cycleLabel(c, d) + ' · ' + C.optionLabel('status', c.status)])), cur2);
    };
    F.farmId.el.addEventListener('change', () => { F.fieldId.el.value = ''; refreshFields(); refreshCycles(); });
    F.fieldId.el.addEventListener('change', refreshCycles);
    F.cycleId.el.addEventListener('change', () => {
      const c = d.m.cycles.get(F.cycleId.el.value);
      if (c) {
        F.farmId.el.value = c.farmId;
        refreshFields();
        F.fieldId.el.value = c.fieldId;
      }
    });
    refreshFields();
    F.fieldId.el.value = data.fieldId || '';
    refreshCycles();
    F.cycleId.el.value = data.cycleId || '';
    return [F.farmId.wrap, F.fieldId.wrap, F.cycleId.wrap];
  }

  /** Saves with one one-time key per form, so a repeated tap or a retry can never save twice. */
  function simpleForm(o) {
    return formPage(Object.assign({ validate: () => ({ ok: true, errors: {} }) }, o));
  }
  /** A refused stock-out ("only 3 kg usable") is shown beside the quantity box, not only as a pop-up message. */
  const quantityErrors = (fn) => async (input) => {
    try { return await fn(input); } catch (e) {
      if (e && e.code === 'insufficient_stock' && !(e instanceof AMA.ValidationError)) throw new AMA.ValidationError({ quantity: e.message });
      throw e;
    }
  };

  const checkRow = (id, text, hint) => {
    const box = h('input', { type: 'checkbox', id, name: id });
    return { box, node: h('div', { class: 'field' }, h('label', { class: 'check', for: id }, box, h('span', { text })), hint ? h('p', { class: 'hint', text: hint }) : null) };
  };

  /* ================================================================== */
  /* Alerts and rows                                                     */
  /* ================================================================== */

  function alertChips(a) {
    const out = [];
    if (a.status === 'out') out.push(h('span', { class: 'chip chip-over', text: 'Out of stock' }));
    if (a.expiredQty > 0) out.push(h('span', { class: 'chip chip-over', text: a.protection ? 'Expired: do not use' : 'Expired' }));
    if (a.status === 'low') out.push(h('span', { class: 'chip chip-late', text: 'Low stock' }));
    if (a.expiringQty > 0) out.push(h('span', { class: 'chip chip-late', text: 'Expires soon' }));
    return out;
  }

  function itemSub(it, a, d) {
    const parts = [categoryText(d, it) + (it.product ? ' · ' + it.product : '')];
    parts.push(qty(a.available) + ' ' + it.unit + ' usable' + (a.expiredQty > 0 ? ' · ' + qty(a.expiredQty) + ' ' + it.unit + ' expired (not counted)' : ''));
    return parts;
  }

  function itemRow(it, d) {
    const a = d.an.get(it.id);
    const li = row('#/inventory/item/' + it.id, it.name, itemSub(it, a, d), [it.archivedAt ? HP.archivedChip() : null].concat(alertChips(a)));
    li.classList.add('inv-row', 'inv-' + (a.severity === 'critical' ? 'red' : a.severity === 'warning' ? 'amber' : 'ok'));
    return li;
  }

  function moveRow(m, d) {
    const it = d.m.items.get(m.itemId);
    const unit = it ? it.unit : '';
    const sign = m.delta > 0 ? '+' : m.delta < 0 ? '−' : '';
    const amount = m.type === 'transfer' ? qty(m.quantity) + ' ' + unit + ' moved' : sign + qty(Math.abs(m.delta != null ? m.delta : m.quantity)) + ' ' + unit;
    const sub = [fmtYmd(m.date) + ' · ' + amount + (m.person ? ' · ' + m.person : ''), m.reason || m.reference || ''];
    const kind = m.delta > 0 ? 'chip-ok' : m.type === 'transfer' ? 'chip-warn' : 'chip-late';
    return row('#/inventory/move/' + m.id, (it ? it.name : m.itemName) + ' · ' + I.moveLabel(m.type), sub, [h('span', { class: 'chip ' + kind, text: I.moveLabel(m.type) })]);
  }

  function quickActions() {
    return h('div', { class: 'quick-grid', id: 'quick-actions', role: 'group', 'aria-label': 'Quick actions' },
      link('#/inventory/item/new', 'Add inventory item', 'btn btn-secondary', 'plus'),
      link('#/inventory/receive', 'Receive stock', 'btn btn-secondary', 'inventory'),
      link('#/inventory/issue', 'Issue stock', 'btn btn-secondary', 'minus'),
      link('#/procurement/purchase', 'Record purchase', 'btn btn-secondary', 'cart'),
      link('#/suppliers/new', 'Add supplier', 'btn btn-secondary', 'truck'),
      link('#/expenses/new', 'Add expense', 'btn btn-secondary', 'receipt'),
      link('#/inventory/low', 'View low-stock items', 'btn btn-secondary', 'warn'));
  }

  /* ================================================================== */
  /* Inventory dashboard                                                 */
  /* ================================================================== */

  const STATUS_FILTERS = [['', 'All items in use'], ['attention', 'Needs attention'], ['instock', 'In stock'], ['low', 'Low stock'], ['out', 'Out of stock'], ['expiring', 'Expiring soon'], ['expired', 'Expired'], ['archived', 'Archived']];

  function matchesStatus(f, it, a) {
    if (f === 'archived') return !!it.archivedAt;
    if (it.archivedAt) return false;
    if (!f) return true;
    if (f === 'attention') return a.severity !== 'ok';
    if (f === 'instock') return a.available > 0;
    if (f === 'low') return a.status === 'low';
    if (f === 'out') return a.status === 'out';
    if (f === 'expiring') return a.expiringQty > 0;
    if (f === 'expired') return a.expiredQty > 0;
    return true;
  }

  function stat(label, value, cls, sub, href) {
    const inner = [h('div', { class: 'stat-value', text: String(value) }), h('div', { class: 'stat-label', text: label }), sub ? h('div', { class: 'stat-sub', text: sub }) : null];
    return href ? h('a', { class: 'stat ' + (cls || ''), href }, inner) : h('div', { class: 'stat ' + (cls || '') }, inner);
  }

  async function viewInventory() {
    const d = await load();
    const dash = I.dashboard(d, d.today);
    const wrap = h('div', { class: 'stack', id: 'inventory-page' });
    wrap.appendChild(pageHead('Inventory', 'What you have in store, what is running low and what is expiring'));
    wrap.appendChild(quickActions());
    if (!d.items.length) {
      wrap.appendChild(UI.emptyState('No inventory items yet', 'Add the things you keep in store, such as fertiliser, seed or chemicals. Type only what you know. Stock quantities change only when you receive, issue or adjust stock, so nothing is ever guessed.',
        link('#/inventory/item/new', 'Add inventory item', 'btn btn-primary', 'plus')));
      wrap.appendChild(h('div', { class: 'actions' }, link('#/inventory/setup', 'Storage places and lists', 'btn btn-secondary', 'sliders')));
      return wrap;
    }
    wrap.appendChild(h('div', { class: 'stats', id: 'inv-stats' },
      stat('Items', dash.totalItems, '', '', '#/inventory'),
      stat('In stock', dash.inStock, '', '', '#/inventory'),
      stat('Low stock', dash.lowStock, dash.lowStock ? 'stat-amber' : '', '', '#/inventory/low'),
      stat('Out of stock', dash.outOfStock, dash.outOfStock ? 'stat-red' : '', '', '#/inventory/low'),
      stat('Expiring in 30 days', dash.expiringSoon, dash.expiringSoon ? 'stat-amber' : '', '', '#/inventory/low'),
      stat('Expired on hand', dash.expired, dash.expired ? 'stat-red' : '', dash.expired ? 'Not counted as usable' : '', '#/inventory/low')));
    wrap.appendChild(h('section', { class: 'card', id: 'inv-value' },
      h('div', { class: 'small muted', text: 'Estimated stock value (usable stock)' }),
      h('div', { class: 'big-figure', text: money(dash.usableValue, d) }),
      dash.expiredValue > 0 ? h('p', { class: 'small inv-red-text', text: money(dash.expiredValue, d) + ' of expired stock is not counted.' }) : null,
      h('p', { class: 'small muted', text: 'This is what the stock cost you. It is not cash and it is not income.' })));

    const attention = d.items.filter((x) => !x.archivedAt && d.an.get(x.id).severity !== 'ok')
      .sort((a, b) => (d.an.get(a.id).severity === d.an.get(b.id).severity ? byName(a, b) : d.an.get(a.id).severity === 'critical' ? -1 : 1));
    const alerts = h('section', { class: 'card', id: 'inv-alerts' }, h('div', { class: 'card-row' }, h('h2', { class: 'card-title' }, icon('warn'), 'Stock alerts')));
    if (!attention.length) alerts.appendChild(h('p', { class: 'muted', text: 'No alerts. Nothing is low, out of stock, expired or close to expiring.' }));
    else {
      alerts.appendChild(h('ul', { class: 'card-list' }, attention.slice(0, 6).map((it) => itemRow(it, d))));
      if (attention.length > 6) alerts.appendChild(link('#/inventory/low', 'See all ' + attention.length + ' alerts', 'dash-more', 'chevron'));
    }
    wrap.appendChild(alerts);

    // items with search and filters
    const search = h('input', { type: 'search', class: 'search', placeholder: 'Search items…', 'aria-label': 'Search items', autocomplete: 'off' });
    const catSel = formControl({ name: 'inv-cat', label: 'Category', type: 'select', options: [['', 'All categories']].concat(categoryOptions(d, '')) }, '');
    const stSel = formControl({ name: 'inv-status', label: 'Show', type: 'select', options: STATUS_FILTERS }, '');
    const list = h('ul', { class: 'card-list', id: 'inv-items' });
    const count = h('p', { class: 'small muted', id: 'inv-count' });
    const draw = () => {
      const q = lc(search.value.trim());
      const rows = d.items.filter((it) => matchesStatus(stSel.el.value, it, d.an.get(it.id)) && (!catSel.el.value || it.category === catSel.el.value) &&
        (!q || lc(it.name + ' ' + it.product + ' ' + it.sku + ' ' + it.manufacturer + ' ' + categoryText(d, it)).indexOf(q) !== -1));
      list.replaceChildren.apply(list, rows.map((it) => itemRow(it, d)));
      count.textContent = rows.length ? plural(rows.length, 'item') + ' shown' : 'No items match. Clear the search or change the filters.';
    };
    [search, catSel.el, stSel.el].forEach((x) => { x.addEventListener('input', draw); x.addEventListener('change', draw); });
    wrap.appendChild(section('All items', 'inventory', [h('div', { class: 'filters' }, search, catSel.wrap, stSel.wrap), count, list]));
    draw();

    wrap.appendChild(section('Recent stock movements', 'records', [
      dash.recent.length ? h('ul', { class: 'card-list' }, dash.recent.slice(0, 5).map((m) => moveRow(m, d))) : h('p', { class: 'muted', text: 'No stock movements yet.' }),
      link('#/inventory/moves', 'See the full movement history', 'dash-more', 'chevron')]));

    const auditOut = h('div', { class: 'stack-tight', id: 'audit-out' });
    const auditBtn = button('Check my stock records', 'btn btn-secondary', async () => {
      auditBtn.disabled = true;
      try {
        const res = await I.audit();
        auditOut.replaceChildren(res.ok
          ? notice('ok', 'Stock records agree.', 'Every quantity and value matches the movements behind it (' + res.checked.items + ' items, ' + res.checked.lots + ' batches, ' + res.checked.moves + ' movements).')
          : h('div', { class: 'stack-tight' }, notice('danger', 'Some stock figures do not match their movements.', res.problems.slice(0, 5).map((p) => p.message).join(' ')),
            button('Repair figures from the movements', 'btn btn-danger', async () => {
              const ok = await confirmDialog({ title: 'Repair stock figures?', message: 'Quantities and values are recalculated from the movement history. The movements themselves are never changed.', confirmText: 'Repair' });
              if (!ok) return;
              try { const fx = await I.repairFromLedger(); toast('Repaired ' + plural(fx.fixed, 'figure') + '.'); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
            })));
      } catch (e) { toast(friendlyError(e), 'error'); }
      auditBtn.disabled = false;
    }, 'check');
    wrap.appendChild(h('div', { class: 'stack-tight' },
      h('div', { class: 'actions' }, link('#/inventory/reports', 'Reports and exports', 'btn btn-secondary', 'report'), link('#/inventory/setup', 'Storage places and lists', 'btn btn-secondary', 'sliders'), auditBtn), auditOut));
    return wrap;
  }

  async function viewLow() {
    const d = await load();
    const wrap = h('div', { class: 'stack', id: 'low-page' });
    wrap.appendChild(crumb('#/inventory', 'Inventory'));
    wrap.appendChild(pageHead('Low stock and alerts', 'Red needs action now. Amber is a warning.'));
    wrap.appendChild(quickActions());
    const live = d.items.filter((x) => !x.archivedAt);
    const red = live.filter((x) => d.an.get(x.id).severity === 'critical').sort(byName);
    const amber = live.filter((x) => d.an.get(x.id).severity === 'warning').sort(byName);
    const block = (title, list, cls) => {
      const card = h('section', { class: 'card ' + cls }, h('h2', { class: 'card-title' }, icon('warn'), title + ' (' + list.length + ')'));
      if (!list.length) card.appendChild(h('p', { class: 'muted', text: 'None.' }));
      list.forEach((it) => {
        const a = d.an.get(it.id);
        card.appendChild(h('div', { class: 'alert-item' },
          h('a', { class: 'row-title', href: '#/inventory/item/' + it.id, text: it.name }),
          h('div', { class: 'small muted', text: qty(a.available) + ' ' + it.unit + ' usable · ' + (it.minStock ? 'minimum ' + qty(it.minStock) : 'no minimum set') }),
          a.flags.map((f) => h('div', { class: 'alert-flag ' + (f.severity === 'critical' ? 'inv-red-text' : 'inv-amber-text'), text: f.text })),
          h('div', { class: 'actions' }, link('#/inventory/receive/' + it.id, 'Receive', 'btn btn-secondary btn-small', 'inventory'), link('#/procurement/purchase', 'Record purchase', 'btn btn-secondary btn-small', 'cart'),
            a.expiredQty > 0 ? link('#/inventory/adjust/' + it.id, 'Write off expired', 'btn btn-secondary btn-small', 'minus') : null)));
      });
      return card;
    };
    wrap.appendChild(block('Needs action now', red, 'inv-card-red'));
    wrap.appendChild(block('Warnings', amber, 'inv-card-amber'));
    return wrap;
  }

  /* ================================================================== */
  /* Item screens                                                        */
  /* ================================================================== */

  async function viewItem(id) {
    const d = await load();
    const it = d.m.items.get(id);
    if (!it) return notFoundView('inventory item');
    const a = d.an.get(id);
    const wrap = h('div', { class: 'stack', id: 'item-page' });
    wrap.appendChild(crumb('#/inventory', 'Inventory'));
    wrap.appendChild(pageHead(it.name, categoryText(d, it) + (it.product ? ' · ' + it.product : '')));
    const topChips = chips([it.archivedAt ? HP.archivedChip() : null].concat(alertChips(a)));
    if (topChips) wrap.appendChild(topChips);
    a.flags.forEach((f) => wrap.appendChild(notice(f.severity === 'critical' ? 'danger' : 'warn', '', f.text)));
    wrap.appendChild(h('div', { class: 'stats' },
      stat('Usable now', qty(a.available) + ' ' + it.unit, a.status === 'out' ? 'stat-red' : a.status === 'low' ? 'stat-amber' : ''),
      stat('On hand', qty(a.onHand) + ' ' + it.unit, '', a.expiredQty > 0 ? qty(a.expiredQty) + ' expired' : ''),
      stat('Value', money(a.usableValue, d), '', a.expiredValue > 0 ? money(a.expiredValue, d) + ' expired, not counted' : ''),
      stat(it.costMethod === 'batch' ? 'Cost (each batch)' : 'Average cost', it.costMethod === 'batch' ? 'by batch' : (a.avgCost ? money(a.avgCost, d) : 'not known'), '', it.lastCost != null ? 'Last cost ' + money(it.lastCost, d) : '')));
    if (!it.archivedAt) {
      wrap.appendChild(h('div', { class: 'quick-grid' },
        link('#/inventory/receive/' + id, 'Receive stock', 'btn btn-primary', 'inventory'),
        link('#/inventory/issue/' + id, 'Issue stock', 'btn btn-secondary', 'minus'),
        link('#/inventory/adjust/' + id, 'Adjust / write off', 'btn btn-secondary', 'sliders'),
        link('#/inventory/transfer/' + id, 'Move to another place', 'btn btn-secondary', 'swap')));
    }
    // batches
    const lots = a.lots;
    const batchCard = section('Batches in store', 'inventory', lots.length ? h('ul', { class: 'card-list' }, lots.map((l) => {
      const expired = l.expiryDate && l.expiryDate < d.today;
      const soon = l.expiryDate && !expired && l.expiryDate <= C.addDays(d.today, I.EXPIRY_WARN_DAYS);
      return h('li', { class: 'lot-row' },
        h('div', { class: 'row-title', text: (l.batchNo || 'No batch number') + ' · ' + qty(l.quantity) + ' ' + it.unit }),
        h('div', { class: 'small muted', text: [locName(d, l.locationId) || 'No place set', l.expiryDate ? 'expires ' + fmtYmd(l.expiryDate) : 'no expiry date', it.costMethod === 'batch' ? 'cost ' + money(l.unitCost, d) + ' each' : ''].filter(Boolean).join(' · ') }),
        expired ? h('span', { class: 'chip chip-over', text: a.protection ? 'Expired: do not use' : 'Expired (not counted)' }) : soon ? h('span', { class: 'chip chip-late', text: 'Expires soon' }) : null);
    })) : h('p', { class: 'muted', text: 'Nothing in store right now.' }));
    wrap.appendChild(batchCard);
    if (lots.length > 1 || lots.some((l) => l.expiryDate)) wrap.appendChild(h('p', { class: 'small muted', text: 'When you issue stock, the batch that expires first is used first.' }));
    // details
    const sup = d.m.suppliers.get(it.supplierId);
    wrap.appendChild(section('Details', 'info', kvList([
      ['Unit', it.unit], ['Minimum stock', it.minStock ? qty(it.minStock) + ' ' + it.unit : ''], ['Maximum stock', it.maxStock != null ? qty(it.maxStock) + ' ' + it.unit : ''],
      ['Usual storage place', locName(d, it.defaultLocationId)], ['Supplier', sup ? h('a', { href: '#/suppliers/' + sup.id, text: sup.name }) : ''],
      ['Manufacturer', it.manufacturer], ['SKU / code', it.sku], ['Usual price', it.purchasePrice != null ? money(it.purchasePrice, d) + ' per ' + it.unit : ''],
      ['Cost tracking', (I.COSTING.find((c) => c[0] === it.costMethod) || [0, ''])[1]], ['Description', it.description], ['Notes', it.notes],
    ])));
    const mv = d.moves.filter((m) => m.itemId === id);
    wrap.appendChild(section('Movement history', 'records', [
      mv.length ? h('ul', { class: 'card-list' }, mv.slice(0, 8).map((m) => moveRow(m, d))) : h('p', { class: 'muted', text: 'No movements yet.' }),
      mv.length > 8 ? link('#/inventory/moves/item/' + id, 'See all ' + mv.length + ' movements', 'dash-more', 'chevron') : null]));
    const canDelete = mv.length === 0;
    wrap.appendChild(h('div', { class: 'actions' },
      link('#/inventory/item/' + id + '/edit', 'Edit item', 'btn btn-secondary', 'edit'),
      button(it.archivedAt ? 'Restore' : 'Archive', 'btn btn-secondary', async () => {
        if (!it.archivedAt) {
          const ok = await confirmDialog({ title: 'Archive "' + it.name + '"?', message: 'It is hidden from new choices but kept, with all its history. You can restore it at any time.', confirmText: 'Archive' });
          if (!ok) return;
        }
        try { await I.setItemArchived(id, !it.archivedAt); toast(it.archivedAt ? 'Item restored.' : 'Item archived.'); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
      }, it.archivedAt ? 'restore' : 'archive'),
      canDelete ? button('Delete', 'btn btn-danger-outline', async () => {
        const ok = await confirmDialog({ title: 'Delete "' + it.name + '"?', message: 'This item has no stock history, so it can be deleted. This cannot be undone.', confirmText: 'Delete', danger: true });
        if (!ok) return;
        try { await I.deleteItem(id); toast('Item deleted.'); goto('#/inventory', true); } catch (e) { toast(friendlyError(e), 'error'); }
      }, 'trash') : null));
    if (!canDelete) wrap.appendChild(h('p', { class: 'small muted', text: 'An item with stock history is archived, not deleted, so the history stays complete.' }));
    return wrap;
  }

  async function viewItemForm(id) {
    const d = await load();
    const existing = id ? d.m.items.get(id) : null;
    if (id && !existing) return notFoundView('inventory item');
    const data = existing ? Object.assign({}, existing) : { category: 'fertilisers', unit: '', costMethod: 'average', minStock: '', openingDate: d.today, openingQty: '' };
    const locked = existing ? d.moves.some((m) => m.itemId === id) : false;
    if (!data.minStock) data.minStock = '';
    const F = {};
    const text = (name, label, o) => { F[name] = formControl(Object.assign({ name, label }, o || {}), data[name] == null ? '' : data[name]); return F[name].wrap; };
    F.category = formControl({ name: 'category', label: 'Category', type: 'select', options: categoryOptions(d, data.category) }, data.category || 'other');
    F.newCategory = formControl({ name: 'newCategory', label: 'Or add a new category', max: 60, hint: 'Only if none of the categories above fits. Leave blank otherwise.' }, '');
    const prot = checkRow('newProtection', 'The new category is a crop protection product', 'Expired stock of crop protection products can never be issued.');
    F.unit = formControl({ name: 'unit', label: 'Unit', list: 'inv-units', max: 20, required: true, hint: locked ? 'The unit cannot be changed after stock has been recorded.' : 'Choose or type, for example bags, kg, litres', capitalize: 'none' }, data.unit || '');
    if (locked) F.unit.el.disabled = true;
    F.costMethod = formControl({ name: 'costMethod', label: 'How cost is tracked', type: 'select', options: I.COSTING, hint: locked ? 'Cannot be changed after stock has been recorded.' : 'Average cost suits most items. Choose "each batch" when batches are bought at different prices and you want each kept apart.' }, data.costMethod || 'average');
    if (locked) F.costMethod.el.disabled = true;
    F.supplierId = formControl({ name: 'supplierId', label: 'Usual supplier', type: 'select', options: supplierOptions(d, data.supplierId) }, data.supplierId || '');
    F.defaultLocationId = formControl({ name: 'defaultLocationId', label: 'Usual storage place', type: 'select', options: locationOptions(d, data.defaultLocationId), hint: 'Add places under Storage places and lists' }, data.defaultLocationId || '');
    const groups = [
      group('The item', [text('name', 'Item name', { required: true, max: 120, placeholder: 'For example NPK 17-17-17' }), F.category.wrap, F.newCategory.wrap, prot.node,
        text('product', 'Product or brand', { max: 100 }), text('manufacturer', 'Manufacturer', { max: 100 }), F.supplierId.wrap, text('sku', 'SKU or code', { max: 40, capitalize: 'characters' }),
        F.unit.wrap, h('datalist', { id: 'inv-units' }, unitList(d).map((u) => h('option', { value: u }))), F.costMethod.wrap]),
      group('Stock levels', [text('minStock', 'Minimum stock (alert level)', { inputmode: 'decimal', max: 20, hint: 'You get a low-stock warning at or below this amount. Leave blank for no alert.' }),
        text('maxStock', 'Maximum stock (optional)', { inputmode: 'decimal', max: 20 }), F.defaultLocationId.wrap, text('purchasePrice', 'Usual price per unit (optional)', { inputmode: 'decimal', max: 20, hint: 'Used only as a suggestion. Stock value comes from real receipts.' })]),
    ];
    if (!existing) {
      F.openingLocation = formControl({ name: 'openingLocation', label: 'Storage place', type: 'select', options: locationOptions(d, '') }, '');
      groups.push(group('Stock you already have (optional)', [
        h('p', { class: 'hint', text: 'Fill this in only if you already have stock. It is saved as an "Opening stock" record, so the quantity is always explained.' }),
        text('openingQty', 'Quantity on hand', { inputmode: 'decimal', max: 20 }), text('openingCost', 'Cost per unit', { inputmode: 'decimal', max: 20, hint: 'Leave blank if you do not know it. Stock value then stays at zero for this stock.' }),
        text('openingDate', 'Date counted', { type: 'date' }), text('openingBatch', 'Batch or lot number', { max: 40 }), text('openingExpiry', 'Expiry date', { type: 'date' }), F.openingLocation.wrap,
        text('person', 'Counted by', { max: 80 })]));
      F.person.el.value = lastPerson();
    }
    groups.push(group('More', [text('description', 'Description', { type: 'textarea', rows: 3, max: 1000 }), text('notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 })]));

    const key = newKey();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb(existing ? '#/inventory/item/' + id : '#/inventory', existing ? 'Back' : 'Inventory'));
    wrap.appendChild(pageHead(existing ? 'Edit item' : 'Add inventory item'));
    wrap.appendChild(simpleForm({
      F, fields: groups, saveText: existing ? 'Save changes' : 'Save item', cancelHref: existing ? '#/inventory/item/' + id : '#/inventory',
      extra: () => (locked ? { unit: existing.unit, costMethod: existing.costMethod } : {}),
      async save(input) {
        const typed = (input.newCategory || '').trim();
        if (typed) {
          const o = await I.addOption('invCategory', typed, { protection: prot.box.checked });
          input.category = o.option ? o.option.id : input.category;
        }
        delete input.newCategory;
        if (!existing) {
          const res = await I.createItem(input, { requestKey: key });
          if (input.person) rememberPerson(input.person);
          return res.item;
        }
        return (await I.updateItem(id, input));
      },
      savedText: existing ? 'Item updated.' : 'Item saved.',
      afterHref: (rec) => '#/inventory/item/' + (rec.id || (rec.item && rec.item.id) || id),
    }));
    return wrap;
  }

  /* ================================================================== */
  /* Receive, issue, adjust, move                                        */
  /* ================================================================== */

  /** Item picker with a live "usable now" line. */
  function itemPicker(d, F, preset, onChange) {
    const live = d.items.filter((x) => !x.archivedAt);
    F.itemId = formControl({ name: 'itemId', label: 'Item', type: 'select', required: true, options: [['', live.length ? 'Choose an item' : 'No items yet']].concat(live.map((x) => [x.id, x.name + ' (' + x.unit + ')'])) }, preset || '');
    const info = h('p', { class: 'hint inv-pick-info', id: 'pick-info' });
    const refresh = () => {
      const it = d.m.items.get(F.itemId.el.value);
      if (!it) { info.textContent = ''; if (onChange) onChange(null, null); return; }
      const a = d.an.get(it.id);
      info.textContent = 'Usable now: ' + qty(a.available) + ' ' + it.unit + (a.expiredQty > 0 ? ' (' + qty(a.expiredQty) + ' ' + it.unit + ' expired, not counted)' : '');
      if (onChange) onChange(it, a);
    };
    F.itemId.el.addEventListener('change', refresh);
    return { nodes: [F.itemId.wrap, info], refresh };
  }

  const text2 = (F, data, name, label, o) => { F[name] = formControl(Object.assign({ name, label }, o || {}), data[name] == null ? '' : data[name]); return F[name].wrap; };

  async function viewReceive(itemId) {
    const d = await load();
    if (itemId && !d.m.items.get(itemId)) return notFoundView('inventory item');
    const F = {};
    const data = { date: d.today, person: lastPerson() };
    const pick = itemPicker(d, F, itemId);
    F.locationId = formControl({ name: 'locationId', label: 'Storage place', type: 'select', options: locationOptions(d, '') }, '');
    const fields = [group('What arrived', pick.nodes.concat([text2(F, data, 'quantity', 'Quantity received', { required: true, inputmode: 'decimal', max: 20 }),
      text2(F, data, 'unitCost', 'Cost per unit (optional)', { inputmode: 'decimal', max: 20, hint: 'Leave blank if it was a gift or you do not know. Stock value is not guessed.' }),
      text2(F, data, 'date', 'Date received', { type: 'date', required: true })])),
    group('Batch and storage', [text2(F, data, 'batchNo', 'Batch or lot number (optional)', { max: 40 }), text2(F, data, 'expiryDate', 'Expiry date (optional)', { type: 'date' }), F.locationId.wrap]),
    group('Record', [text2(F, data, 'reference', 'Reference, for example invoice or delivery note (optional)', { max: 100 }), text2(F, data, 'person', 'Received by', { max: 80 }), text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 })])];
    const key = newKey();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb(itemId ? '#/inventory/item/' + itemId : '#/inventory', itemId ? 'Back' : 'Inventory'));
    wrap.appendChild(pageHead('Receive stock', 'Adds stock to your store'));
    wrap.appendChild(notice('info', 'Bought this from a supplier?', 'Use "Record purchase" instead, so the cost is also recorded as an expense and any amount you still owe is tracked.'));
    wrap.appendChild(link('#/procurement/purchase', 'Record purchase', 'btn btn-secondary', 'cart'));
    wrap.appendChild(simpleForm({
      F, fields, saveText: 'Receive stock', cancelHref: itemId ? '#/inventory/item/' + itemId : '#/inventory',
      async save(input) {
        const res = await I.receiveStock(input, { requestKey: key });
        rememberPerson(input.person);
        return res.item;
      },
      savedText: 'Stock received.', afterHref: (it) => '#/inventory/item/' + it.id,
    }));
    pick.refresh();
    if (!itemId) setTimeout(() => F.itemId.el.focus(), 0);
    return wrap;
  }

  async function viewIssue(itemId, linkKind, linkId) {
    const d = await load();
    if (itemId && !d.m.items.get(itemId)) return notFoundView('inventory item');
    let rec = null;
    let ops = null;
    if (linkKind) {
      if (!LINK_ROUTE[linkKind]) return notFoundView('farm record');
      ops = await AMA.ops.loadAll();
      rec = (ops[linkKind] || []).find((x) => x.id === linkId);
      if (!rec) return notFoundView('farm record');
    }
    const F = {};
    const data = { date: rec && rec.date ? rec.date : d.today, person: lastPerson(), farmId: rec ? rec.farmId : '', fieldId: rec ? rec.fieldId : '', cycleId: rec ? rec.cycleId : '' };
    const earlier = rec ? await I.issuesForLink(rec.id) : [];
    const exp = checkRow('allowExpired', 'Also use expired stock (I have checked it is still safe)', 'Not available for crop protection products.');
    const repeat = checkRow('allowRepeatLink', 'Issue again for this record (I checked it is not the same use recorded twice)');
    const pick = itemPicker(d, F, itemId, (it, a) => { exp.node.hidden = !(it && a && a.expiredQty > 0 && !a.protection); });
    F.locationId = formControl({ name: 'locationId', label: 'Take from (optional)', type: 'select', options: locationOptions(d, '', 'Any place') }, '');
    const alloc = allocControls(d, data, F, { fieldHint: 'The field the stock was used on' });
    const fields = [group('What was taken', pick.nodes.concat([text2(F, data, 'quantity', 'Quantity taken out', { required: true, inputmode: 'decimal', max: 20 }), text2(F, data, 'date', 'Date', { type: 'date', required: true }),
      text2(F, data, 'person', 'Taken by or responsible person', { required: true, max: 80 }), F.locationId.wrap, exp.node])),
    group('Where it was used', alloc),
    group('Record', [text2(F, data, 'reference', 'Job or note reference (optional)', { max: 100 }), text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 }), earlier.length ? repeat.node : null])];
    exp.node.hidden = true;
    const key = newKey();
    const wrap = h('div', { class: 'stack' });
    const back = rec ? LINK_ROUTE[linkKind] + rec.id : itemId ? '#/inventory/item/' + itemId : '#/inventory';
    wrap.appendChild(crumb(back, 'Back'));
    wrap.appendChild(pageHead('Issue stock', 'Takes stock out of your store'));
    if (rec) {
      wrap.appendChild(notice('info', 'Linked to a farm record.', (I.LINK_TYPES.find((l) => l[0] === linkKind) || ['', 'Farm record'])[1] + ' "' + (rec.productName || rec.name || rec.title || (rec.typeKey ? rec.typeKey : 'record')) + '"' + (rec.date ? ' on ' + fmtYmd(rec.date) : '') +
        '. The farm, field and crop cycle are filled in from it. Enter the quantity in the item\'s own unit.' + (rec.quantity ? ' The record says ' + rec.quantity + ' ' + (rec.unit || '') + '.' : '')));
      if (earlier.length) wrap.appendChild(notice('warn', 'Stock was already issued for this record.', earlier.map((m) => qty(m.quantity) + ' ' + m.itemName + ' on ' + fmtYmd(m.date)).join('; ') + '. Tick the box below only if this is a different use.'));
    }
    wrap.appendChild(simpleForm({
      F, fields, saveText: 'Issue stock', cancelHref: back,
      extra: () => ({ allowExpired: exp.box.checked, allowRepeatLink: repeat.box.checked, linkType: rec ? linkKind : '', linkId: rec ? rec.id : '' }),
      save: quantityErrors(async (input) => {
        const res = await I.issueStock(input, { requestKey: key });
        rememberPerson(input.person);
        return res.item;
      }),
      savedText: 'Stock issued.', afterHref: () => (rec ? back : itemId ? '#/inventory/item/' + itemId : '#/inventory'),
    }));
    pick.refresh();
    return wrap;
  }

  const ADJUST_TYPES = [['adjust_in', 'Stock count: there is more than recorded'], ['adjust_out', 'Stock count: there is less than recorded'], ['damaged', 'Damaged'], ['expired', 'Expired'], ['loss', 'Lost or stolen']];

  async function viewAdjust(itemId, presetType) {
    const d = await load();
    const it = d.m.items.get(itemId);
    if (!it) return notFoundView('inventory item');
    const a = d.an.get(itemId);
    const F = {};
    const data = { date: d.today, person: lastPerson(), type: presetType || 'adjust_out' };
    F.type = formControl({ name: 'type', label: 'What happened?', type: 'select', required: true, options: ADJUST_TYPES, hint: 'An adjustment always needs a reason and your name, so it can be explained later.' }, data.type);
    F.lotId = formControl({ name: 'lotId', label: 'Which batch? (optional)', type: 'select', options: [['', 'Earliest expiry first']].concat(a.lots.map((l) => [l.id, (l.batchNo || 'No batch') + ' · ' + qty(l.quantity) + ' ' + it.unit + (l.expiryDate ? ' · expires ' + fmtYmd(l.expiryDate) : '') + (locName(d, l.locationId) ? ' · ' + locName(d, l.locationId) : '')])) }, '');
    F.locationId = formControl({ name: 'locationId', label: 'Storage place', type: 'select', options: locationOptions(d, '') }, it.defaultLocationId || '');
    const inBox = h('div', { class: 'stack-tight', id: 'adj-in' }, F.locationId.wrap, text2(F, data, 'batchNo', 'Batch or lot number (optional)', { max: 40 }), text2(F, data, 'expiryDate', 'Expiry date (optional)', { type: 'date' }),
      text2(F, data, 'unitCost', 'Cost per unit (optional)', { inputmode: 'decimal', max: 20, hint: 'Leave blank to use the average cost.' }));
    const outBox = h('div', { class: 'stack-tight', id: 'adj-out' }, F.lotId.wrap);
    const sync = () => { const t = F.type.el.value; inBox.hidden = t !== 'adjust_in'; outBox.hidden = t === 'adjust_in'; };
    F.type.el.addEventListener('change', sync);
    sync();
    const fields = [group('Adjustment', [h('p', { class: 'hint', text: 'Usable now: ' + qty(a.available) + ' ' + it.unit + (a.expiredQty > 0 ? ' · expired: ' + qty(a.expiredQty) + ' ' + it.unit : '') }), F.type.wrap, text2(F, data, 'quantity', 'Quantity', { required: true, inputmode: 'decimal', max: 20 }),
      text2(F, data, 'date', 'Date', { type: 'date', required: true }), inBox, outBox]),
    group('Record', [text2(F, data, 'reason', 'Reason', { required: true, max: 300, hint: 'For example "Rain damage in the store" or "Stock count on Saturday"' }), text2(F, data, 'person', 'Responsible person', { required: true, max: 80 }), text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 })])];
    const key = newKey();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb('#/inventory/item/' + itemId, it.name));
    wrap.appendChild(pageHead('Adjust or write off stock', it.name));
    if (a.expiredQty > 0) wrap.appendChild(notice('warn', 'Expired stock on hand.', 'Choose "Expired" to remove ' + qty(a.expiredQty) + ' ' + it.unit + ' from your records once you have disposed of it safely.'));
    wrap.appendChild(simpleForm({
      F, fields, saveText: 'Save adjustment', cancelHref: '#/inventory/item/' + itemId, extra: () => ({ itemId }),
      save: quantityErrors(async (input) => {
        if (input.type === 'adjust_in') input.lotId = '';
        else Object.assign(input, { locationId: '', unitCost: '', batchNo: '', expiryDate: '' });
        const res = await I.adjustStock(input, { requestKey: key });
        rememberPerson(input.person);
        return res.item;
      }),
      savedText: 'Adjustment saved.', afterHref: () => '#/inventory/item/' + itemId,
    }));
    return wrap;
  }

  async function viewTransfer(itemId) {
    const d = await load();
    const it = d.m.items.get(itemId);
    if (!it) return notFoundView('inventory item');
    const a = d.an.get(itemId);
    const byLoc = new Map();
    a.lots.forEach((l) => byLoc.set(l.locationId || '', (byLoc.get(l.locationId || '') || 0) + l.quantity));
    const F = {};
    const data = { date: d.today, person: lastPerson() };
    const fromOpts = [...byLoc.entries()].map(([id, q]) => [id, (id ? locName(d, id) : 'No place set') + ' (' + qty(q) + ' ' + it.unit + ')']);
    F.locationId = formControl({ name: 'locationId', label: 'Move from', type: 'select', required: true, options: fromOpts.length ? fromOpts : [['', 'Nothing in store']] }, fromOpts.length ? fromOpts[0][0] : '');
    F.toLocationId = formControl({ name: 'toLocationId', label: 'Move to', type: 'select', required: true, options: [['', 'Choose a place']].concat(d.locations.filter((l) => !l.archivedAt).map((l) => [l.id, l.name])), hint: 'Add places under Storage places and lists' }, '');
    const fields = [group('Move stock', [F.locationId.wrap, F.toLocationId.wrap, text2(F, data, 'quantity', 'Quantity', { required: true, inputmode: 'decimal', max: 20 }), text2(F, data, 'date', 'Date', { type: 'date', required: true }),
      text2(F, data, 'person', 'Moved by', { max: 80 }), text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 })])];
    const key = newKey();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb('#/inventory/item/' + itemId, it.name));
    wrap.appendChild(pageHead('Move stock to another place', it.name));
    wrap.appendChild(notice('info', 'Total stock does not change.', 'Only where the stock is kept changes. The history shows the move.'));
    if (!d.locations.filter((l) => !l.archivedAt).length) wrap.appendChild(notice('warn', 'No storage places yet.', 'Add at least one under Storage places and lists first.'));
    wrap.appendChild(simpleForm({
      F, fields, saveText: 'Move stock', cancelHref: '#/inventory/item/' + itemId, extra: () => ({ itemId }),
      save: quantityErrors(async (input) => {
        const res = await I.transferStock(input, { requestKey: key });
        rememberPerson(input.person);
        return res.item;
      }),
      savedText: 'Stock moved.', afterHref: () => '#/inventory/item/' + itemId,
    }));
    return wrap;
  }

  /* ================================================================== */
  /* Movement history                                                    */
  /* ================================================================== */

  async function viewMoves(itemId) {
    const d = await load();
    if (itemId && !d.m.items.get(itemId)) return notFoundView('inventory item');
    const wrap = h('div', { class: 'stack', id: 'moves-page' });
    wrap.appendChild(crumb(itemId ? '#/inventory/item/' + itemId : '#/inventory', itemId ? d.m.items.get(itemId).name : 'Inventory'));
    wrap.appendChild(pageHead('Stock movement history', itemId ? d.m.items.get(itemId).name : 'Every receipt, issue, adjustment and move. Nothing here is ever overwritten.'));
    const search = h('input', { type: 'search', class: 'search', placeholder: 'Search item, person, reference…', 'aria-label': 'Search movements', autocomplete: 'off' });
    const typeSel = formControl({ name: 'mv-type', label: 'Type', type: 'select', options: [['', 'All types']].concat(I.MOVE_TYPES) }, '');
    const itemSel = formControl({ name: 'mv-item', label: 'Item', type: 'select', options: [['', 'All items']].concat(d.items.map((x) => [x.id, x.name])) }, itemId || '');
    const from = formControl({ name: 'mv-from', label: 'From date', type: 'date' }, '');
    const to = formControl({ name: 'mv-to', label: 'To date', type: 'date' }, '');
    const list = h('ul', { class: 'card-list', id: 'moves-list' });
    const count = h('p', { class: 'small muted', id: 'moves-count' });
    let shown = 50;
    const more = button('Show more', 'btn btn-secondary btn-block', () => { shown += 50; draw(); });
    const draw = () => {
      const rows = I.filterMoves(d.moves, { q: search.value, type: typeSel.el.value, itemId: itemSel.el.value, from: from.el.value, to: to.el.value });
      list.replaceChildren.apply(list, rows.slice(0, shown).map((m) => moveRow(m, d)));
      count.textContent = rows.length ? plural(rows.length, 'movement') + (rows.length > shown ? ', showing the latest ' + shown : '') : d.moves.length ? 'No movements match these filters.' : 'No stock movements yet.';
      more.hidden = rows.length <= shown;
    };
    [search, typeSel.el, itemSel.el, from.el, to.el].forEach((x) => { x.addEventListener('input', () => { shown = 50; draw(); }); x.addEventListener('change', () => { shown = 50; draw(); }); });
    wrap.appendChild(h('div', { class: 'filters' }, search, typeSel.wrap, itemId ? null : itemSel.wrap, from.wrap, to.wrap));
    wrap.appendChild(count);
    wrap.appendChild(list);
    wrap.appendChild(more);
    draw();
    return wrap;
  }

  async function viewMove(id) {
    const d = await load();
    const m = d.moves.find((x) => x.id === id);
    if (!m) return notFoundView('stock record');
    const it = d.m.items.get(m.itemId);
    let rc = null;
    if (m.purchaseOrderId && AMA.procurement) {
      try { const pd = await AMA.procurement.loadAll(); rc = { po: pd.pos.find((p) => p.id === m.purchaseOrderId), receipt: pd.receipts.find((r) => r.id === m.receiptId) }; } catch (e) { rc = null; }
    }
    const wrap = h('div', { class: 'stack', id: 'move-page' });
    wrap.appendChild(crumb(it ? '#/inventory/item/' + it.id : '#/inventory/moves', it ? it.name : 'History'));
    wrap.appendChild(pageHead(I.moveLabel(m.type), (it ? it.name : m.itemName) + ' · ' + fmtYmd(m.date)));
    const field = d.m.fields.get(m.fieldId);
    const farm = d.m.farms.get(m.farmId);
    const cyc = d.m.cycles.get(m.cycleId);
    const unit = it ? it.unit : '';
    wrap.appendChild(h('section', { class: 'card' }, kvList([
      ['Item', it ? h('a', { href: '#/inventory/item/' + it.id, text: it.name }) : m.itemName],
      ['Type', I.moveLabel(m.type)], ['Date', fmtYmd(m.date)],
      ['Quantity', m.type === 'transfer' ? qty(m.quantity) + ' ' + unit + ' moved' : (m.delta > 0 ? '+' : m.delta < 0 ? '−' : '') + qty(Math.abs(m.delta)) + ' ' + unit],
      ['Value change', m.valueDelta ? (m.valueDelta > 0 ? '+' : '−') + money(Math.abs(m.valueDelta), d) : ''],
      ['Cost per unit', m.unitCost != null && m.unitCost !== '' ? money(m.unitCost, d) : ''],
      ['Batches', (m.lots || []).length ? (m.lots || []).map((l) => (l.batchNo || 'No batch') + ' ' + (l.quantity > 0 ? '+' : '−') + qty(Math.abs(l.quantity))).join(', ') : ''],
      ['From', locName(d, m.locationId)], ['To', locName(d, m.toLocationId)],
      ['Responsible person', m.person], ['Reason', m.reason], ['Reference', m.reference], ['Notes', m.notes],
      ['Farm', farm ? farm.name : ''], ['Field', field ? field.name : ''], ['Crop cycle', cyc ? cyc.name : ''],
      ['Farm record', m.linkId && LINK_ROUTE[m.linkType] ? h('a', { href: LINK_ROUTE[m.linkType] + m.linkId, text: (I.LINK_TYPES.find((l) => l[0] === m.linkType) || ['', 'Open record'])[1] }) : ''],
      ['Purchase order', rc && rc.po ? h('a', { href: '#/procurement/' + rc.po.id, text: rc.po.poNumber }) : ''], ['Delivery', rc && rc.receipt ? rc.receipt.receiptNo : ''],
      ['Recorded', fmtDateTime(m.createdAt)], ['Details last changed', m.updatedAt && m.updatedAt !== m.createdAt ? fmtDateTime(m.updatedAt) : ''],
    ])));
    wrap.appendChild(h('p', { class: 'small muted', text: 'The quantity, value and batches of a movement can never be edited. If something was wrong, record an adjustment so the history stays honest. You can still correct the reference, person, notes and where it was used.' }));
    wrap.appendChild(h('div', { class: 'actions' }, link('#/inventory/move/' + id + '/edit', 'Edit details', 'btn btn-secondary', 'edit')));
    return wrap;
  }

  const fmtDateTime = (iso) => (UI.fmtDate ? UI.fmtDate(iso, true) : iso);

  async function viewMoveEdit(id) {
    const d = await load();
    const m = d.moves.find((x) => x.id === id);
    if (!m) return notFoundView('stock record');
    const F = {};
    const data = Object.assign({}, m);
    const fields = [group('Details', [text2(F, data, 'reference', 'Reference', { max: 100 }), text2(F, data, 'person', 'Responsible person', { max: 80 }), text2(F, data, 'notes', 'Notes', { type: 'textarea', rows: 3, max: 2000 })])];
    if (m.type === 'issue') fields.push(group('Where it was used', allocControls(d, data, F)));
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb('#/inventory/move/' + id, 'Back'));
    wrap.appendChild(pageHead('Edit stock record details', I.moveLabel(m.type) + ' · ' + m.itemName));
    wrap.appendChild(notice('info', 'Quantities are locked.', 'Only the reference, person, notes and where it was used can change.'));
    wrap.appendChild(simpleForm({
      F, fields, saveText: 'Save changes', cancelHref: '#/inventory/move/' + id,
      extra: () => ({ linkType: m.linkType || '', linkId: m.linkId || '' }),
      save: (input) => I.updateMovementDetails(id, input), savedText: 'Details updated.', afterHref: () => '#/inventory/move/' + id,
    }));
    return wrap;
  }

  /* ================================================================== */
  /* Setup: storage places and lists                                     */
  /* ================================================================== */

  function addRow(label, placeholder, onAdd, extraNode) {
    const input = h('input', { type: 'text', maxlength: 60, placeholder, 'aria-label': label, autocomplete: 'off', class: 'inline-input' });
    const btn = button('Add', 'btn btn-primary btn-small', async () => {
      if (!input.value.trim()) { input.focus(); return; }
      btn.disabled = true;
      try { await onAdd(input.value.trim()); input.value = ''; UI.render(); } catch (e) {
        btn.disabled = false;
        const errs = e instanceof AMA.ValidationError ? Object.values(e.errors)[0] : friendlyError(e);
        toast(errs, 'error');
      }
    }, 'plus');
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); btn.click(); } });
    return h('div', { class: 'stack-tight' }, h('div', { class: 'add-row' }, input, btn), extraNode || null);
  }

  async function viewSetup() {
    const d = await load();
    const wrap = h('div', { class: 'stack', id: 'inv-setup' });
    wrap.appendChild(crumb('#/inventory', 'Inventory'));
    wrap.appendChild(pageHead('Storage places and lists', 'Your own places, categories, units and departments. Built-in ones are always available.'));
    // storage places
    const places = h('ul', { class: 'card-list' }, d.locations.map((l) => h('li', { class: 'setup-row' },
      h('div', { class: 'row-main' }, h('div', { class: 'row-title', text: l.name }), l.archivedAt ? h('span', { class: 'chip chip-archived', text: 'Archived' }) : null),
      h('div', { class: 'actions' },
        button('Rename', 'btn btn-secondary btn-small', async () => {
          const nm = await askText('Rename storage place', l.name, 'Save');
          if (!nm) return;
          try { await I.saveLocation(l.id, { name: nm, notes: l.notes || '' }); toast('Renamed.'); UI.render(); } catch (e) { toast(e instanceof AMA.ValidationError ? Object.values(e.errors)[0] : friendlyError(e), 'error'); }
        }, 'edit'),
        button(l.archivedAt ? 'Restore' : 'Archive', 'btn btn-secondary btn-small', async () => {
          try { await I.setLocationArchived(l.id, !l.archivedAt); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
        })))));
    wrap.appendChild(section('Storage places', 'pin', [d.locations.length ? places : h('p', { class: 'muted', text: 'No storage places yet. Add the places where you keep stock, for example "Main store" or "Chemical store".' }),
      addRow('New storage place', 'For example Main store', (nm) => I.saveLocation('', { name: nm }))]));
    const prot = checkRow('setup-prot', 'It is a crop protection product (expired stock can never be used)');
    const lists = [
      ['invCategory', 'Your own item categories', 'New category name', 'tools', prot.node],
      ['expCategory', 'Your own expense categories', 'New expense category', 'receipt', null],
      ['unit', 'Your own units', 'For example crates', 'sliders', null],
      ['department', 'Your own departments', 'For example Poultry', 'farm', null],
    ];
    lists.forEach(([kind, title, ph, ic, extra]) => {
      const rows = d.options.filter((o) => o.kind === kind);
      wrap.appendChild(section(title, ic === 'tools' ? 'inventory' : ic, [
        rows.length ? h('ul', { class: 'card-list' }, rows.map((o) => h('li', { class: 'setup-row' },
          h('div', { class: 'row-main' }, h('div', { class: 'row-title', text: o.name }), o.protection ? h('span', { class: 'chip chip-late', text: 'Crop protection' }) : null, o.archivedAt ? h('span', { class: 'chip chip-archived', text: 'Archived' }) : null),
          button(o.archivedAt ? 'Restore' : 'Hide', 'btn btn-secondary btn-small', async () => {
            try { await I.setOptionArchived(o.id, !o.archivedAt); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
          })))) : h('p', { class: 'muted', text: 'None added yet.' }),
        addRow(title, ph, (nm) => I.addOption(kind, nm, kind === 'invCategory' ? { protection: prot.box.checked } : {}), extra),
        h('p', { class: 'small muted', text: 'A list entry cannot be deleted, because records may use it. Hide it to stop it appearing in new choices.' })]));
    });
    return wrap;
  }

  /* ================================================================== */
  /* Phase 3 record pages and Home                                       */
  /* ================================================================== */

  /** "Stock used for this record" for a Phase 3 fertiliser, crop protection, activity or irrigation record. */
  async function detailSection(kind, rec) {
    if (!LINK_ROUTE[kind] || !rec) return null;
    const issues = await I.issuesForLink(rec.id);
    const d = issues.length ? await load() : null;
    const card = section('Stock used for this record', 'inventory', [
      issues.length ? h('ul', { class: 'card-list' }, issues.map((m) => moveRow(m, d))) : h('p', { class: 'muted', text: 'No stock has been issued for this record.' }),
      h('p', { class: 'small muted', text: 'Nothing is taken from stock automatically. Stock changes only when you issue it here.' }),
      link('#/inventory/issue/link/' + kind + '/' + rec.id, 'Issue stock for this record', 'btn btn-secondary', 'minus')]);
    card.id = 'stock-for-record';
    return card;
  }

  AMA.dashboard.registerHomeSection('Inventory', async (ctx) => {
    const inv = await I.loadAll();
    if (!inv.items.length) return null;
    const dash = I.dashboard(inv, ctx.today);
    const items = inv.items.filter((x) => !x.archivedAt && dash.analysis.get(x.id).severity !== 'ok')
      .sort((a, b) => (dash.analysis.get(a.id).severity === dash.analysis.get(b.id).severity ? byName(a, b) : dash.analysis.get(a.id).severity === 'critical' ? -1 : 1)).slice(0, 3);
    const tile = (href, n, label, cls) => h('a', { class: 'dash-tile' + (cls ? ' ' + cls : ''), href, 'aria-label': label + ': ' + n }, h('span', { class: 'dash-tile-n', text: String(n) }), h('span', { class: 'dash-tile-l', text: label }));
    const card = h('section', { class: 'card', id: 'dash-inventory', 'aria-label': 'Inventory' });
    card.appendChild(h('a', { class: 'dash-link', href: '#/inventory', 'aria-label': 'Inventory: open Inventory' }, h('div', { class: 'dash-title' }, icon('inventory'), 'Inventory')));
    card.appendChild(h('div', { class: 'dash-tasks', role: 'group', 'aria-label': 'Stock counts' },
      tile('#/inventory', dash.totalItems, 'Items'), tile('#/inventory/low', dash.lowStock + dash.outOfStock, 'Low or out', dash.outOfStock ? 'dash-tile-overdue' : ''),
      tile('#/inventory/low', dash.expiringSoon, 'Expiring soon'), tile('#/inventory/low', dash.expired, 'Expired', dash.expired ? 'dash-tile-overdue' : '')));
    if (items.length) {
      card.appendChild(h('ul', { class: 'dash-rows' }, items.map((it) => {
        const a = dash.analysis.get(it.id);
        return h('li', null, h('a', { class: 'dash-row', href: '#/inventory/item/' + it.id },
          h('div', { class: 'dash-row-main' }, h('div', { class: 'dash-row-title', text: it.name }), h('div', { class: 'small ' + (a.severity === 'critical' ? 'inv-red-text' : 'inv-amber-text'), text: a.flags[0].text })), icon('chevron', 'row-chevron')));
      })));
      card.appendChild(link('#/inventory/low', 'See all alerts', 'dash-more', 'chevron'));
    } else card.appendChild(h('p', { class: 'muted', text: 'No stock alerts.' }));
    return card;
  });

  /* ================================================================== */
  /* Routes                                                              */
  /* ================================================================== */

  const rx = (p) => new RegExp('^' + p + '$', 'i');
  const ROUTES = [
    [rx('/inventory/?'), 'inventory', 'invHome'],
    [rx('/inventory/low/?'), 'inventory', 'invLow'],
    [rx('/inventory/setup/?'), 'inventory', 'invSetup'],
    [rx('/inventory/item/new/?'), 'inventory', 'invItemNew'],
    [rx('/inventory/item/' + UUID + '/?'), 'inventory', 'invItem'],
    [rx('/inventory/item/' + UUID + '/edit/?'), 'inventory', 'invItemEdit'],
    [rx('/inventory/receive(?:/' + UUID + ')?/?'), 'inventory', 'invReceive'],
    [rx('/inventory/issue/link/(fertilisers|protections|operations|irrigations)/' + UUID + '/?'), 'inventory', 'invIssueLink'],
    [rx('/inventory/issue(?:/' + UUID + ')?/?'), 'inventory', 'invIssue'],
    [rx('/inventory/adjust/' + UUID + '(?:/(adjust_in|adjust_out|damaged|expired|loss))?/?'), 'inventory', 'invAdjust'],
    [rx('/inventory/transfer/' + UUID + '/?'), 'inventory', 'invTransfer'],
    [rx('/inventory/moves/?'), 'inventory', 'invMoves'],
    [rx('/inventory/moves/item/' + UUID + '/?'), 'inventory', 'invMovesItem'],
    [rx('/inventory/move/' + UUID + '/?'), 'inventory', 'invMove'],
    [rx('/inventory/move/' + UUID + '/edit/?'), 'inventory', 'invMoveEdit'],
  ];
  const VIEWS = {
    invHome: viewInventory,
    invLow: viewLow,
    invSetup: viewSetup,
    invItemNew: () => viewItemForm(null),
    invItem: (r) => viewItem(r.match[1]),
    invItemEdit: (r) => viewItemForm(r.match[1]),
    invReceive: (r) => viewReceive(r.match[1] || ''),
    invIssueLink: (r) => viewIssue('', r.match[1], r.match[2]),
    invIssue: (r) => viewIssue(r.match[1] || '', '', ''),
    invAdjust: (r) => viewAdjust(r.match[1], r.match[2] || ''),
    invTransfer: (r) => viewTransfer(r.match[1]),
    invMoves: () => viewMoves(''),
    invMovesItem: (r) => viewMoves(r.match[1]),
    invMove: (r) => viewMove(r.match[1]),
    invMoveEdit: (r) => viewMoveEdit(r.match[1]),
  };
  UI.addRoutes(ROUTES, VIEWS);

  AMA.inventoryUi = {
    load, money, amt, qty, cur, newKey, lastPerson, rememberPerson, allocControls, simpleForm, checkRow, text2, itemPicker, locationOptions, supplierOptions, categoryOptions,
    cycleLabel, downloadCsv, askText, quickActions, moveRow, itemRow, fillSelect, stat, fmtDateTime, byName, cap, lc, detailSection, LINK_ROUTE,
  };
})(window);
