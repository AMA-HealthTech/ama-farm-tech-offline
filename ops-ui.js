/*!
 * AMA FarmTech Offline - ops-ui.js (Phase 3: farm operations and crop monitoring screens)
 * Ama Farms Ltd
 *
 * Screens for: operations overview, tasks, farm activities, irrigation, crop inspections,
 * fertiliser records, crop protection register, growth observations, photographs,
 * the unified history, and the setup lists (workers, own activity types, growth stages).
 * Reads and writes data only through AMA.ops (ops.js). No network access.
 * All text is placed with textContent (never innerHTML). Photographs are shown from
 * local blob: addresses created from pictures stored on this phone; no remote picture is ever loaded.
 *
 * Loads after crops-ui.js. Exposes AMA.opsUi.dashboardCard() (Home) and AMA.opsUi.cycleSection(cycle).
 */
(function (global) {
  'use strict';

  const AMA = global.AMA;
  if (!AMA || !AMA.ui || !AMA.ops || !AMA.cropsUi || !AMA.cropsUi.helpers) return;

  const UI = AMA.ui;
  const O = AMA.ops;
  const C = AMA.crops;
  const units = AMA.units;
  const V = AMA.validate;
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
  const { formPage, section, row, chips, crumb, fmtYmd, group, pre, num, anchor } = HP;
  const UUID = '([0-9a-f-]{36})';

  Object.assign(UI.ICONS, {
    task: 'M5 4h14v16H5zM8.5 12l2.5 2.5L16 9',
    work: 'M4 20l8-8M14 4l6 6-3 3-6-6zM10 8 5 13',
    drop: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z',
    scout: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20',
    flask: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M8 15h8',
    camera: 'M4 8h4l1.5-2h5L16 8h4v11H4zM12 11a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z',
    growth: 'M4 20h16M7 20v-5M12 20V9M17 20V4',
  });

  /* ================================================================== */
  /* Kinds                                                               */
  /* ================================================================== */

  const KM = {
    tasks: { slug: 'task', plural: 'Tasks', noun: 'task', icon: 'task', add: 'Add task' },
    operations: { slug: 'activity', plural: 'Farm activities', noun: 'farm activity', icon: 'work', add: 'Record activity' },
    irrigations: { slug: 'irrigation', plural: 'Irrigation', noun: 'irrigation record', icon: 'drop', add: 'Record irrigation' },
    inspections: { slug: 'inspection', plural: 'Crop inspections', noun: 'crop inspection', icon: 'scout', add: 'Record inspection' },
    fertilisers: { slug: 'fertiliser', plural: 'Fertiliser and soil', noun: 'fertiliser record', icon: 'flask', add: 'Record fertiliser' },
    protections: { slug: 'protection', plural: 'Crop protection', noun: 'crop protection record', icon: 'flask', add: 'Record crop protection' },
    growth: { slug: 'growth', plural: 'Growth observations', noun: 'growth observation', icon: 'growth', add: 'Record growth' },
  };
  const SLUG_KIND = {};
  Object.keys(KM).forEach((k) => { SLUG_KIND[KM[k].slug] = k; });
  const SLUGS = Object.keys(SLUG_KIND).join('|');
  const PHOTO_KINDS = ['operations', 'irrigations', 'inspections', 'growth'];

  /** Form layout: which fields go in which group. LINKS = farm, field, crop cycle (and crop). */
  const LAYOUT = {
    tasks: [['The task', ['title', 'description', 'priority', 'dueDate', 'status']], ['Where and who', ['LINKS', 'workerId']], ['Notes', ['notes']]],
    operations: [['The activity', ['typeKey', 'name', 'date', 'startTime', 'endTime', 'description']], ['Where', ['LINKS', 'areaValue']],
      ['Labour, materials and cost', ['labourPeople', 'labourHours', 'labourNotes', 'materials', 'cost', 'person']], ['Notes', ['notes']]],
    irrigations: [['Irrigation', ['date', 'startTime', 'durationMinutes', 'method', 'waterSource', 'waterQuantity', 'waterUnit', 'energyQuantity', 'energyUnit']],
      ['Where', ['LINKS']], ['Cost and notes', ['cost', 'person', 'notes']]],
    inspections: [['The inspection', ['date', 'growthStage', 'condition', 'severity']], ['Where', ['LINKS']],
      ['What you saw', ['pestObs', 'diseaseObs', 'nutrientObs', 'weedObs', 'weatherObs', 'description']],
      ['How much is affected', ['affectedAreaValue', 'affectedPercent']], ['What you did and what next', ['actionTaken', 'followUpDate', 'notes']]],
    fertilisers: [['The product', ['productName', 'category', 'date', 'quantity', 'unit', 'areaTreatedValue', 'method']], ['Where', ['LINKS']], ['Cost and notes', ['cost', 'person', 'notes']]],
    protections: [['The product', ['productName', 'activeIngredient', 'category', 'target']], ['The application', ['date', 'quantity', 'unit', 'rateText', 'waterVolume', 'areaTreatedValue', 'method', 'operator']],
      ['Where', ['LINKS']], ['From the product label (type what the label says)', ['phiDays', 'reiHours']], ['Cost and notes', ['cost', 'notes']]],
    growth: [['The observation', ['date', 'stage', 'avgHeightCm', 'condition']], ['Which crop', ['LINKS']],
      ['Plant counts', ['plantsInspected', 'healthyPlants', 'damagedPlants']], ['Observations', ['flowering', 'fruitSetting', 'fruitDevelopment', 'notes']]],
    workers: [['Worker', ['name', 'role', 'phone', 'notes']]],
    activityTypes: [['Activity type', ['name', 'category']]],
    stages: [['Growth stage', ['name', 'sortOrder']]],
  };

  const HINTS = {
    startTime: 'Optional', endTime: 'Optional',
    labourHours: 'Total hours of work, all workers together',
    durationMinutes: 'How long the water ran, in minutes',
    waterQuantity: 'Your own estimate',
    affectedPercent: 'A rough estimate is fine',
    phiDays: 'Leave empty if you do not know. The app never guesses this.',
    reiHours: 'Leave empty if you do not know. The app never guesses this.',
    rateText: 'For example "20 ml per 16 litre sprayer". Typed text only; the app never suggests rates.',
    followUpDate: 'The app will show this in your overview until you mark it done',
    dueDate: 'Overdue is worked out from this date',
    sortOrder: 'Smaller numbers come first',
    quantity: 'Amount you actually used',
    cost: 'In the farm currency',
  };
  const MULTILINE_ROWS = { description: 3, notes: 3 };

  /* ================================================================== */
  /* Loading and small helpers                                           */
  /* ================================================================== */

  let dashFilters = {};
  let histFilters = {};
  let histLimit = 40;
  const photoUrls = [];
  global.addEventListener('hashchange', () => {
    while (photoUrls.length) URL.revokeObjectURL(photoUrls.pop());
  });

  async function load() {
    const settings = await UI.refreshSettings();
    const d = await O.loadAll();
    d.settings = settings;
    d.today = C.todayYmd(settings.defaultTimezone);
    d.m = O.maps(d);
    return d;
  }

  const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const money = (rec) => (rec.cost !== null && rec.cost !== undefined ? num(rec.cost) + ' ' + (rec.costCurrency || '') : '');
  const areaOf = (rec, k) => (rec[k + 'Value'] ? UI.areaText({ areaValue: rec[k + 'Value'], areaUnit: rec[k + 'Unit'] }) : '');
  const timeRange = (rec) => [rec.startTime, rec.endTime].filter(Boolean).join(' to ');
  const lc = (s) => (s || '').toLowerCase();

  function cycleLabel(c, d) {
    const crop = d.m.crops.get(c.cropId);
    return c.name + (crop && crop.name.toLowerCase() !== c.name.toLowerCase() ? ' (' + crop.name + ')' : '');
  }

  /** "Field · Cycle" plus the farm name when there is more than one farm. */
  function whereText(rec, d) {
    const parts = [];
    if (d.farms.length > 1) {
      const f = d.m.farms.get(rec.farmId);
      if (f) parts.push(f.name);
    }
    const pl = O.placeLine(rec, d.m);
    if (pl) parts.push(pl);
    return parts.join(' · ');
  }

  function opsTabs(active) {
    const items = [['overview', '#/ops', 'Overview'], ['tasks', '#/ops/tasks', 'Tasks'], ['history', '#/ops/history', 'History'], ['setup', '#/ops/setup', 'Setup']];
    return h('div', { class: 'tabs tabs-4', role: 'tablist' }, items.map(([k, href, label]) =>
      h('a', { href, role: 'tab', 'aria-selected': String(k === active), class: 'tab' + (k === active ? ' active' : ''), text: label })));
  }

  function stateChip(state) {
    const labels = { pending: 'Pending', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled', overdue: 'Overdue' };
    return h('span', { class: 'chip ts-' + state, text: labels[state] || state });
  }
  const prioChip = (p) => (p === 'high' || p === 'urgent' ? h('span', { class: 'chip pr-' + p, text: O.optionLabel('priority', p) + ' priority' }) : null);
  const sevChip = (s) => (s ? h('span', { class: 'chip sv-' + s, text: 'Severity: ' + O.optionLabel('severity', s) }) : null);
  const archivedChip = () => h('span', { class: 'chip chip-archived', text: 'Archived' });

  function needBasics(d) {
    if (!d.farms.length) {
      return h('div', { class: 'stack' }, pageHead('Farm operations'), notice('warn', 'You need a farm first.', 'Every record belongs to one of your farms.'), link('#/farm/new', 'Create a farm', 'btn btn-primary', 'plus'));
    }
    return null;
  }

  /** One list row for any kind of record. */
  function itemRow(kind, rec, d) {
    const href = '#/ops/' + KM[kind].slug + '/' + rec.id;
    const where = whereText(rec, d);
    const photoN = d.photoCount ? d.photoCount.get(rec.id) || 0 : 0;
    const photoTxt = photoN ? photoN + (photoN === 1 ? ' photo' : ' photos') : '';
    const arch = rec.archivedAt ? archivedChip() : null;
    switch (kind) {
      case 'tasks': {
        const st = O.taskState(rec, d.today);
        const w = rec.assigneeName || '';
        return row(href, rec.title, ['Due ' + fmtYmd(rec.dueDate) + (w ? ' · ' + w : ''), where], [stateChip(st), prioChip(rec.priority), arch]);
      }
      case 'operations':
        return row(href, rec.name, [fmtYmd(rec.date) + (timeRange(rec) ? ' · ' + timeRange(rec) : ''), where, photoTxt], [h('span', { class: 'chip', text: O.optionLabel('activityCategory', rec.category) }), arch]);
      case 'irrigations':
        return row(href, 'Irrigation · ' + fmtYmd(rec.date), [[rec.method ? O.optionLabel('irrigationMethod', rec.method) : '', rec.waterQuantity != null ? num(rec.waterQuantity) + ' ' + lc(O.optionLabel('waterUnit', rec.waterUnit)) : '', rec.durationMinutes ? rec.durationMinutes + ' min' : ''].filter(Boolean).join(' · '), where, photoTxt], [arch]);
      case 'inspections': {
        const need = O.inspectionNeedsFollowUp(rec, d.today);
        return row(href, 'Inspection · ' + fmtYmd(rec.date), [[rec.condition ? O.optionLabel('condition', rec.condition) : '', rec.growthStage].filter(Boolean).join(' · '), where, photoTxt],
          [sevChip(rec.severity), need ? h('span', { class: 'chip chip-late', text: 'Follow-up needed' }) : null, arch]);
      }
      case 'fertilisers':
        return row(href, rec.productName, [fmtYmd(rec.date) + ' · ' + num(rec.quantity) + ' ' + rec.unit, where], [h('span', { class: 'chip', text: O.optionLabel('fertiliserCategory', rec.category) }), arch]);
      case 'protections': {
        const calc = O.protectionDates(rec);
        return row(href, rec.productName, [fmtYmd(rec.date) + ' · ' + num(rec.quantity) + ' ' + rec.unit + (rec.target ? ' · ' + rec.target : ''), where],
          [h('span', { class: 'chip', text: O.optionLabel('protectionCategory', rec.category) }), calc.earliestHarvest && calc.earliestHarvest > d.today ? h('span', { class: 'chip chip-late', text: 'Harvest not before ' + fmtYmd(calc.earliestHarvest) }) : null, arch]);
      }
      case 'growth':
        return row(href, rec.stage + ' · ' + fmtYmd(rec.date), [rec.avgHeightCm != null ? 'Average height ' + num(rec.avgHeightCm) + ' cm' : '', where, photoTxt], [rec.condition ? h('span', { class: 'chip', text: O.optionLabel('condition', rec.condition) }) : null, arch]);
      default:
        return row(href, 'Record', '', []);
    }
  }

  async function withPhotoCounts(d) {
    try {
      const pc = await O.photoCounts();
      d.photoCount = pc.byOwner;
      d.photoTotal = pc;
    } catch (e) {
      d.photoCount = new Map();
    }
    return d;
  }

  async function askDate(title, value) {
    return new Promise((resolve) => {
      let result = null;
      const input = h('input', { type: 'date', value, 'aria-label': title, class: 'dialog-input-plain' });
      const dlg = h('dialog', { class: 'dialog' });
      dlg.appendChild(h('h2', { class: 'dialog-title', text: title }));
      dlg.appendChild(input);
      dlg.appendChild(h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn btn-secondary', type: 'button', text: 'Cancel', onclick: () => dlg.close() }),
        h('button', { class: 'btn btn-primary', type: 'button', text: 'Save date', onclick() { if (input.value) { result = input.value; dlg.close(); } } })));
      dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
      document.body.appendChild(dlg);
      dlg.showModal();
      input.focus();
    });
  }

  /* ================================================================== */
  /* Photographs                                                         */
  /* ================================================================== */

  function photoUrl(blob) {
    const u = URL.createObjectURL(blob);
    photoUrls.push(u);
    return u;
  }

  /** A picker used on new-record forms: the pictures are saved right after the record. */
  function photoPicker() {
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'file-input', 'aria-label': 'Choose photographs' });
    const info = h('p', { class: 'hint', text: 'No photographs chosen. Photographs are shrunk and kept only on this phone.' });
    input.addEventListener('change', () => {
      const n = input.files ? input.files.length : 0;
      info.textContent = n ? plural(n, 'photograph') + ' will be added when you save.' : 'No photographs chosen. Photographs are shrunk and kept only on this phone.';
    });
    const node = h('div', { class: 'field' }, h('label', { text: 'Photographs (optional, up to ' + O.MAX_PHOTOS_PER_RECORD + ')' }), input, info);
    return { node, files: () => Array.from(input.files || []) };
  }

  async function addFiles(ownerType, ownerId, files) {
    let ok = 0;
    const problems = [];
    for (const f of files) {
      try {
        await O.addPhoto(ownerType, ownerId, f, '');
        ok++;
      } catch (e) {
        problems.push((f.name || 'A photo') + ': ' + friendlyError(e));
      }
    }
    return { ok, problems };
  }

  async function showPhoto(p, onChange) {
    const dlg = h('dialog', { class: 'dialog dialog-photo' });
    const img = h('img', { class: 'photo-big', src: URL.createObjectURL(p.blob), alt: p.caption || 'Photograph' });
    const cap = h('input', { type: 'text', value: p.caption || '', maxlength: '200', 'aria-label': 'Caption', placeholder: 'Caption (optional)', autocomplete: 'off' });
    const close = () => dlg.close();
    dlg.appendChild(img);
    dlg.appendChild(h('p', { class: 'small muted', text: fmtYmd(p.createdAt.slice(0, 10)) + ' · ' + p.width + ' x ' + p.height + ' · ' + UI.fmtBytes(p.sizeBytes) }));
    dlg.appendChild(cap);
    dlg.appendChild(h('div', { class: 'dialog-actions' },
      h('button', {
        class: 'btn btn-danger-outline', type: 'button', text: 'Delete photo',
        async onclick() {
          const ok = await confirmDialog({ title: 'Delete this photograph?', message: 'It is removed from this phone. This cannot be undone.', confirmText: 'Delete photo', danger: true });
          if (!ok) return;
          try {
            await O.deletePhoto(p.id);
            toast('Photograph deleted.');
            close();
            onChange();
          } catch (e) { toast(friendlyError(e), 'error'); }
        },
      }),
      h('button', {
        class: 'btn btn-primary', type: 'button', text: 'Save and close',
        async onclick() {
          if (cap.value !== (p.caption || '')) {
            try { await O.setPhotoCaption(p.id, cap.value); onChange(); } catch (e) { toast(friendlyError(e), 'error'); }
          }
          close();
        },
      })));
    dlg.addEventListener('close', () => { URL.revokeObjectURL(img.src); dlg.remove(); });
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  /** Photo grid with an add button, for a saved record. */
  async function photosSection(ownerType, rec) {
    const photos = await O.listPhotos(rec.id);
    const holder = h('div', { class: 'stack-tight' });
    const draw = async () => {
      const list = await O.listPhotos(rec.id);
      holder.replaceChildren();
      if (!list.length) {
        holder.appendChild(h('p', { class: 'muted', text: 'No photographs yet.' }));
      } else {
        holder.appendChild(h('div', { class: 'photo-grid' }, list.map((p) => h('button', {
          type: 'button', class: 'photo-thumb', 'aria-label': 'Open photograph' + (p.caption ? ': ' + p.caption : ''),
          onclick: () => showPhoto(p, draw),
        }, h('img', { src: photoUrl(p.blob), alt: p.caption || 'Photograph', loading: 'lazy' })))));
      }
      if (list.length < O.MAX_PHOTOS_PER_RECORD) {
        const input = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'file-input', 'aria-label': 'Add photographs' });
        input.addEventListener('change', async () => {
          const files = Array.from(input.files || []);
          if (!files.length) return;
          input.disabled = true;
          toast('Adding ' + plural(files.length, 'photograph') + '…');
          const res = await addFiles(ownerType, rec.id, files);
          if (res.ok) toast(plural(res.ok, 'photograph') + ' added.');
          if (res.problems.length) toast(res.problems[0], 'error');
          draw();
        });
        holder.appendChild(h('div', { class: 'field' }, h('label', { text: 'Add photographs' }), input,
          h('p', { class: 'hint', text: 'Shrunk on this phone. Never uploaded anywhere. Included in your encrypted backup.' })));
      } else {
        holder.appendChild(h('p', { class: 'small muted', text: 'This record has the maximum of ' + O.MAX_PHOTOS_PER_RECORD + ' photographs.' }));
      }
    };
    await draw();
    return section('Photographs (' + photos.length + ')', 'camera', holder);
  }

  /* ================================================================== */
  /* Forms                                                               */
  /* ================================================================== */

  function selectOptions(f, d, rec) {
    const list = O.OPTIONS[f.list];
    return f.req && !list.some((o) => o[0] === '') ? [['', 'Choose']].concat(list) : list;
  }

  function defaultsFor(kind, d, ctx) {
    const x = {};
    const e = O.ENT[kind];
    e.fields.forEach((f) => { if (f.t === 'select' && f.k !== 'typeKey') x[f.k] = ''; });
    if (kind === 'tasks') Object.assign(x, { priority: 'normal', status: 'pending', dueDate: d.today });
    if (e.fields.some((f) => f.k === 'date')) x.date = d.today;
    if (kind === 'operations') x.typeKey = '';
    if (e.link !== false) {
      x.farmId = '';
      if (ctx && ctx.type === 'cycle' && d.m.cycles.get(ctx.id)) {
        const c = d.m.cycles.get(ctx.id);
        Object.assign(x, { farmId: c.farmId, fieldId: c.fieldId, cycleId: c.id });
      } else if (ctx && ctx.type === 'field' && d.m.fields.get(ctx.id)) {
        Object.assign(x, { farmId: d.m.fields.get(ctx.id).farmId, fieldId: ctx.id });
      } else if (ctx && ctx.type === 'farm' && d.m.farms.get(ctx.id)) {
        x.farmId = ctx.id;
      } else {
        const live = d.farms.filter((f) => !f.archivedAt);
        const primary = d.settings.primaryFarmId && live.find((f) => f.id === d.settings.primaryFarmId);
        if (primary) x.farmId = primary.id;
        else if (live.length === 1) x.farmId = live[0].id;
      }
    }
    return x;
  }

  /** Builds the farm / field / cycle (and crop) controls and keeps them in step with each other. */
  function linkControls(kind, d, data, F) {
    const e = O.ENT[kind];
    const cycleReq = e.cycle === 'required';
    const live = (x, cur) => !x.archivedAt || x.id === cur;
    const farmOpts = [['', 'Choose a farm']].concat(d.farms.filter((x) => live(x, data.farmId)).sort(byName).map((x) => [x.id, x.name]));
    F.farmId = formControl({ name: 'farmId', label: 'Farm', type: 'select', required: true, options: farmOpts }, data.farmId);
    F.fieldId = formControl({ name: 'fieldId', label: 'Field', type: 'select', options: [['', 'No particular field']], hint: 'Choosing a production cycle fills the field in for you' }, data.fieldId);
    F.cycleId = formControl({ name: 'cycleId', label: 'Production cycle', type: 'select', required: cycleReq, options: [['', cycleReq ? 'Choose a production cycle' : 'Not linked to a cycle']] }, data.cycleId);
    if (e.crop) {
      const cropOpts = [['', 'No particular crop']].concat(d.crops.filter((x) => live(x, data.cropId)).sort(byName).map((x) => [x.id, x.name]));
      F.cropId = formControl({ name: 'cropId', label: 'Crop', type: 'select', options: cropOpts, hint: 'Only needed when no production cycle is chosen' }, data.cropId);
    }
    const fill = (sel, opts, value) => {
      sel.replaceChildren.apply(sel, opts.map((o) => h('option', { value: o[0], text: o[1] })));
      sel.value = value || '';
      if (sel.value !== (value || '')) sel.value = '';
    };
    const refreshFields = () => {
      const fid = F.farmId.el.value;
      const cur = F.fieldId.el.value;
      fill(F.fieldId.el, [['', 'No particular field']].concat(d.fields.filter((x) => x.farmId === fid && (!x.archivedAt || x.id === cur)).sort(byName).map((x) => [x.id, x.name])), cur);
    };
    const refreshCycles = () => {
      const fid = F.farmId.el.value;
      const fld = F.fieldId.el.value;
      const cur = F.cycleId.el.value;
      const list = d.cycles.filter((c) => c.farmId === fid && (!fld || c.fieldId === fld) && (!c.archivedAt || c.id === cur) && (c.status !== 'cancelled' || c.id === cur))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      fill(F.cycleId.el, [['', cycleReq ? 'Choose a production cycle' : 'Not linked to a cycle']].concat(list.map((c) => [c.id, cycleLabel(c, d) + ' · ' + C.optionLabel('status', c.status)])), cur);
    };
    const refreshCrop = () => {
      if (F.cropId) F.cropId.wrap.hidden = !!F.cycleId.el.value;
      if (F.stage || F.growthStage) refreshStages();
    };
    let refreshStages = () => {};
    F.__setStages = (fn) => { refreshStages = fn; refreshCrop(); };
    F.farmId.el.addEventListener('change', () => { F.fieldId.el.value = ''; refreshFields(); refreshCycles(); refreshCrop(); });
    F.fieldId.el.addEventListener('change', () => { refreshCycles(); refreshCrop(); });
    F.cycleId.el.addEventListener('change', () => {
      const c = d.m.cycles.get(F.cycleId.el.value);
      if (c) {
        if (F.fieldId.el.value !== c.fieldId) { F.fieldId.el.value = c.fieldId; refreshFields(); F.fieldId.el.value = c.fieldId; }
      }
      refreshCrop();
    });
    if (F.cropId) F.cropId.el.addEventListener('change', refreshCrop);
    refreshFields();
    F.fieldId.el.value = data.fieldId || '';
    refreshCycles();
    F.cycleId.el.value = data.cycleId || '';
    refreshCrop();
  }

  function cropForStages(F, d) {
    const c = d.m.cycles.get(F.cycleId.el.value);
    if (c) return c.cropId;
    return F.cropId ? F.cropId.el.value : '';
  }

  /** The generic create / edit screen for every kind of record. */
  async function viewRecordForm(kind, id, ctx) {
    const d = await load();
    const e = O.ENT[kind];
    const isLinked = e.link !== false;
    const meta = KM[kind] || { slug: '', noun: e.noun.toLowerCase(), plural: e.noun };
    const existing = id ? d[kind].find((x) => x.id === id) : null;
    if (id && !existing) return notFoundView(meta.noun);
    if (isLinked && !existing) {
      const blocked = needBasics(d);
      if (blocked) return blocked;
    }
    const data = existing ? Object.assign({}, existing) : (isLinked || kind === 'tasks' ? defaultsFor(kind, d, ctx) : { category: '', sortOrder: kind === 'stages' ? 10 : '' });
    if (existing && kind === 'inspections') data.followUpDate = existing.followUpDate || '';
    const F = {};
    const specs = new Map(e.fields.map((f) => [f.k, f]));
    const types = O.activityTypeList(d.activityTypes, existing && existing.typeKey);
    const cropIdForStage = ctx && ctx.type === 'crop' ? ctx.id : existing ? existing.cropId : '';

    const make = (key) => {
      let spec = specs.get(key);
      let ctl;
      if (key === 'workerId') {
        const opts = [['', 'Me']].concat(d.workers.filter((w) => !w.archivedAt || w.id === data.workerId).sort(byName).map((w) => [w.id, w.name]));
        ctl = formControl({ name: key, label: 'Assigned to', type: 'select', options: opts, hint: 'Add workers under Setup' }, data.workerId || '');
      } else if (key === 'typeKey') {
        ctl = formControl({ name: key, label: 'Activity type', type: 'select', required: true, options: [['', 'Choose an activity type']].concat(types.map((t) => [t.key, t.label])), hint: 'Add your own types under Setup' }, data.typeKey || '');
      } else if (key === 'areaValue' || key === 'affectedAreaValue' || key === 'areaTreatedValue') {
        const base = key.replace(/Value$/, '');
        const lab = (specs.get(base) || {}).label || 'Area';
        ctl = formControl({ name: key, label: lab + ' (optional)', inputmode: 'decimal', max: 20, hint: 'Cannot be bigger than the field' }, data[key] || '');
        F[base + 'Unit'] = formControl({ name: base + 'Unit', label: 'Area unit', type: 'select', options: V.OPTIONS.areaUnit }, data[base + 'Unit'] || (d.fields.find((x) => x.id === data.fieldId) || {}).areaUnit || 'acres');
        F[key] = ctl;
        const g = h('div', { class: 'grid-area' }, ctl.wrap, F[base + 'Unit'].wrap);
        return g;
      } else if (spec) {
        const f = spec;
        const common = { name: f.k, label: f.label, required: !!f.req, hint: HINTS[f.k] };
        if (f.t === 'select') ctl = formControl(Object.assign(common, { type: 'select', options: selectOptions(f, d) }), data[f.k] == null ? '' : data[f.k]);
        else if (f.t === 'long') ctl = formControl(Object.assign(common, { type: 'textarea', rows: MULTILINE_ROWS[f.k] || 3, max: f.max }), data[f.k]);
        else if (f.t === 'date') ctl = formControl(Object.assign(common, { type: 'date' }), data[f.k]);
        else if (f.t === 'time') ctl = formControl(Object.assign(common, { type: 'time' }), data[f.k]);
        else if (f.t === 'int') ctl = formControl(Object.assign(common, { inputmode: 'numeric', max: 10 }), data[f.k] == null ? '' : data[f.k]);
        else if (f.t === 'dec') ctl = formControl(Object.assign(common, { inputmode: 'decimal', max: 20 }), data[f.k] == null ? '' : data[f.k]);
        else ctl = formControl(Object.assign(common, { max: f.max, list: f.k === 'stage' || f.k === 'growthStage' ? 'stage-list' : undefined, capitalize: f.k === 'phone' ? 'none' : 'sentences' }), data[f.k]);
        if (f.k === 'phone') ctl.el.setAttribute('inputmode', 'tel');
      }
      if (ctl) F[key] = ctl;
      return ctl ? ctl.wrap : null;
    };

    const groups = [];
    LAYOUT[kind].forEach(([title, keys]) => {
      const nodes = [];
      keys.forEach((k) => {
        if (k === 'LINKS') {
          linkControls(kind, d, data, F);
          nodes.push(F.farmId.wrap, F.fieldId.wrap, F.cycleId.wrap);
          if (F.cropId) nodes.push(F.cropId.wrap);
        } else {
          const n = make(k);
          if (n) nodes.push(n);
        }
      });
      groups.push(group(title, nodes));
    });

    // dependent behaviour
    if (kind === 'operations') {
      let lastAuto = existing ? '' : '';
      F.typeKey.el.addEventListener('change', () => {
        const t = types.find((x) => x.key === F.typeKey.el.value);
        if (t && (!F.name.el.value.trim() || F.name.el.value === lastAuto)) {
          F.name.el.value = t.label.replace(/ \(my own\)$/, '');
          lastAuto = F.name.el.value;
        }
      });
    }
    if (F.stage || F.growthStage) {
      const dl = h('datalist', { id: 'stage-list' });
      const refresh = () => {
        dl.replaceChildren.apply(dl, O.stageNames(d.stages, cropForStages(F, d)).map((n) => h('option', { value: n })));
      };
      F.__setStages(refresh);
      groups.push(dl);
    }
    let picker = null;
    if (PHOTO_KINDS.indexOf(kind) !== -1 && !existing) {
      picker = photoPicker();
      groups.push(group('Photographs', [picker.node]));
    }
    delete F.__setStages;

    const wrap = h('div', { class: 'stack' });
    const backHref = existing ? '#/ops/' + meta.slug + '/' + id : kind === 'workers' || kind === 'activityTypes' || kind === 'stages' ? '#/ops/setup' : '#/ops';
    wrap.appendChild(crumb(backHref, existing ? 'Back' : kind === 'workers' || kind === 'activityTypes' || kind === 'stages' ? 'Setup' : 'Operations'));
    wrap.appendChild(pageHead(existing ? 'Edit ' + meta.noun : cap(meta.add ? meta.add.toLowerCase() : 'Add ' + meta.noun)));
    if (kind === 'protections') wrap.appendChild(notice('warn', 'Follow the product label.', 'Always read the label and follow it, wear the protective equipment it asks for, and obey the rules in your country. This app only stores what you type. It never suggests products, rates or waiting times.'));
    if (kind === 'operations' && !d.fields.length) wrap.appendChild(notice('info', '', 'You can record an activity without a field, but adding fields under My Farm makes your history easier to read.'));
    const afterSave = async (rec, input) => {
      let note = '';
      if (picker && picker.files().length) {
        toast('Adding photographs…');
        const res = await addFiles(kind, rec.id, picker.files());
        if (res.problems.length) note = res.problems[0];
      }
      return note;
    };
    wrap.appendChild(formPage({
      F, fields: groups, saveText: existing ? 'Save changes' : 'Save',
      cancelHref: backHref,
      validate: (input) => O.validate(kind, input, { strictFuture: true, timeZone: d.settings.defaultTimezone }),
      extra: () => (kind === 'stages' ? { cropId: cropIdForStage } : {}),
      async save(input) {
        let rec;
        if (existing) {
          const res = await O.update(kind, id, input, { timeZone: d.settings.defaultTimezone });
          rec = res.record;
        } else {
          rec = await O.create(kind, input, { timeZone: d.settings.defaultTimezone });
          const note = await afterSave(rec, input);
          if (note) toast('Saved, but a photograph was not added: ' + note, 'error');
        }
        return rec;
      },
      savedText: (existing ? cap(meta.noun) + ' updated.' : cap(meta.noun) + ' saved.'),
      afterHref: (rec) => (kind === 'workers' || kind === 'activityTypes' || kind === 'stages' ? '#/ops/setup' : '#/ops/' + meta.slug + '/' + rec.id),
    }));
    return wrap;
  }

  /* ================================================================== */
  /* Detail screens                                                      */
  /* ================================================================== */

  function whereRows(rec, d) {
    const farm = d.m.farms.get(rec.farmId);
    const field = d.m.fields.get(rec.fieldId);
    const cycle = d.m.cycles.get(rec.cycleId);
    const crop = d.m.crops.get(rec.cropId || (cycle ? cycle.cropId : ''));
    return [
      ['Farm', farm ? anchor('#/farm/' + farm.id, farm.name) : ''],
      ['Field', field ? anchor('#/field/' + field.id, field.name) : ''],
      ['Production cycle', cycle ? anchor('#/crops/cycle/' + cycle.id, cycle.name) : ''],
      ['Crop', crop ? anchor('#/crops/crop/' + crop.id, crop.name) : ''],
    ];
  }

  function detailRows(kind, rec, d) {
    const w = whereRows(rec, d);
    const stamps = [['Added', UI.fmtDate(rec.createdAt, true)], ['Last changed', UI.fmtDate(rec.updatedAt, true)]];
    switch (kind) {
      case 'tasks':
        return [['Status', stateChip(O.taskState(rec, d.today))], ['Priority', O.optionLabel('priority', rec.priority)], ['Due date', fmtYmd(rec.dueDate)],
          ['Originally due', rec.originalDueDate && rec.originalDueDate !== rec.dueDate ? fmtYmd(rec.originalDueDate) + ' (moved ' + plural(rec.rescheduleCount, 'time') + ')' : ''],
          ['Completed', rec.completedAt ? UI.fmtDate(rec.completedAt, true) : ''], ['Assigned to', rec.assigneeName || 'Me'], ['Description', pre(rec.description)]].concat(w, [['Notes', pre(rec.notes)]], stamps);
      case 'operations':
        return [['Activity', rec.name], ['Type', O.typeLabel(rec.typeKey, d.activityTypes)], ['Category', O.optionLabel('activityCategory', rec.category)], ['Date', fmtYmd(rec.date)], ['Time', timeRange(rec)],
          ['Description', pre(rec.description)]].concat(w, [['Area covered', areaOf(rec, 'area')],
          ['Number of workers', rec.labourPeople != null ? num(rec.labourPeople) : ''], ['Hours of labour', rec.labourHours != null ? num(rec.labourHours) + ' h' : ''], ['Labour notes', rec.labourNotes],
          ['Materials', pre(rec.materials)], ['Cost', money(rec)], ['Person responsible', rec.person], ['Notes', pre(rec.notes)]], stamps);
      case 'irrigations':
        return [['Date', fmtYmd(rec.date)], ['Start time', rec.startTime], ['Duration', rec.durationMinutes ? rec.durationMinutes + ' minutes' : ''],
          ['Method', rec.method ? O.optionLabel('irrigationMethod', rec.method) : ''], ['Water source', rec.waterSource ? O.optionLabel('waterSource', rec.waterSource) : ''],
          ['Estimated water', rec.waterQuantity != null ? num(rec.waterQuantity) + ' ' + lc(O.optionLabel('waterUnit', rec.waterUnit)) : ''],
          ['Fuel or electricity', rec.energyQuantity != null ? num(rec.energyQuantity) + ' ' + lc(O.optionLabel('energyUnit', rec.energyUnit)) : ''],
          ['Cost', money(rec)], ['Person', rec.person]].concat(w, [['Notes', pre(rec.notes)]], stamps);
      case 'inspections':
        return [['Date', fmtYmd(rec.date)], ['Growth stage', rec.growthStage], ['Plant condition', rec.condition ? O.optionLabel('condition', rec.condition) : ''],
          ['Severity', rec.severity ? O.optionLabel('severity', rec.severity) : '']].concat(w, [['Pests', pre(rec.pestObs)], ['Diseases', pre(rec.diseaseObs)], ['Nutrient problems', pre(rec.nutrientObs)],
          ['Weeds', pre(rec.weedObs)], ['Weather', pre(rec.weatherObs)], ['Affected area', areaOf(rec, 'affectedArea')], ['Plants affected', rec.affectedPercent != null ? rec.affectedPercent + '%' : ''],
          ['Description', pre(rec.description)], ['Action taken', pre(rec.actionTaken)],
          ['Follow-up date', rec.followUpDate ? fmtYmd(rec.followUpDate) + (rec.followUpDoneAt ? ' (done ' + UI.fmtDate(rec.followUpDoneAt) + ')' : '') : ''], ['Notes', pre(rec.notes)]], stamps);
      case 'fertilisers':
        return [['Product', rec.productName], ['Category', O.optionLabel('fertiliserCategory', rec.category)], ['Date', fmtYmd(rec.date)], ['Quantity', num(rec.quantity) + ' ' + rec.unit],
          ['Area treated', areaOf(rec, 'areaTreated')], ['Method', rec.method ? O.optionLabel('fertiliserMethod', rec.method) : '']].concat(w, [['Cost', money(rec)], ['Person', rec.person], ['Notes', pre(rec.notes)]], stamps);
      case 'protections':
        return [['Product', rec.productName], ['Active ingredient', rec.activeIngredient], ['Category', O.optionLabel('protectionCategory', rec.category)], ['Date applied', fmtYmd(rec.date)],
          ['Target', rec.target], ['Quantity used', num(rec.quantity) + ' ' + rec.unit], ['Application rate (typed by you)', rec.rateText],
          ['Water volume', rec.waterVolume != null ? num(rec.waterVolume) + ' litres' : ''], ['Area treated', areaOf(rec, 'areaTreated')],
          ['Method', rec.method ? O.optionLabel('protectionMethod', rec.method) : ''], ['Operator', rec.operator]].concat(w, [['Cost', money(rec)], ['Notes', pre(rec.notes)]], stamps);
      case 'growth':
        return [['Date', fmtYmd(rec.date)], ['Growth stage', rec.stage], ['Average height', rec.avgHeightCm != null ? num(rec.avgHeightCm) + ' cm' : ''],
          ['Plants inspected', rec.plantsInspected != null ? num(rec.plantsInspected) : ''], ['Healthy plants', rec.healthyPlants != null ? num(rec.healthyPlants) : ''],
          ['Damaged plants', rec.damagedPlants != null ? num(rec.damagedPlants) : ''], ['Condition', rec.condition ? O.optionLabel('condition', rec.condition) : ''],
          ['Flowering', pre(rec.flowering)], ['Fruit setting', pre(rec.fruitSetting)], ['Fruit development', pre(rec.fruitDevelopment)]].concat(w, [['Notes', pre(rec.notes)]], stamps);
      default:
        return stamps;
    }
  }

  function protectionBox(rec, d) {
    const calc = O.protectionDates(rec);
    const entered = kvList([
      ['Pre-harvest interval (from the label, typed by you)', rec.phiDays != null ? rec.phiDays + ' days' : 'Not entered'],
      ['Re-entry interval (from the label, typed by you)', rec.reiHours != null ? rec.reiHours + ' hours' : 'Not entered'],
    ]);
    const nodes = [h('div', { class: 'small muted', text: 'ENTERED BY YOU (copied from the product label)' }), entered];
    if (calc.earliestHarvest) {
      const future = calc.earliestHarvest > d.today;
      nodes.push(h('div', { class: 'small muted', text: 'CALCULATED BY THE APP (application date + the interval you typed)' }));
      nodes.push(kvList([['Earliest harvest date', fmtYmd(calc.earliestHarvest) + (future ? ' (still ahead)' : ' (passed)')]]));
    } else {
      nodes.push(h('p', { class: 'small muted', text: 'No pre-harvest interval was typed, so the app cannot calculate an earliest harvest date. Check the label.' }));
    }
    nodes.push(notice('warn', 'Check the label.', 'The label and your local rules always decide the waiting time and the protective equipment. This calculation is only a reminder of what you typed.'));
    return section('Label intervals', 'flask', nodes);
  }

  async function viewDetail(kind, id) {
    const d = await withPhotoCounts(await load());
    const rec = d[kind].find((x) => x.id === id);
    const meta = KM[kind];
    if (!rec) return notFoundView(meta.noun);
    const title = kind === 'tasks' ? rec.title : kind === 'operations' ? rec.name : kind === 'fertilisers' || kind === 'protections' ? rec.productName : cap(meta.noun) + ' · ' + fmtYmd(rec.date);
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb(kind === 'tasks' ? '#/ops/tasks' : '#/ops/history/' + meta.slug, meta.plural));
    wrap.appendChild(pageHead(title, whereText(rec, d) || null));
    const topChips = [];
    if (kind === 'tasks') topChips.push(stateChip(O.taskState(rec, d.today)), prioChip(rec.priority));
    if (kind === 'inspections') topChips.push(sevChip(rec.severity), O.inspectionNeedsFollowUp(rec, d.today) ? h('span', { class: 'chip chip-late', text: 'Follow-up needed' }) : null);
    if (rec.archivedAt) topChips.push(archivedChip());
    const cc = chips(topChips);
    if (cc) wrap.appendChild(cc);

    const actions = h('div', { class: 'actions' });
    const act = (text, cls, fn, ic) => actions.appendChild(button(text, cls, async () => {
      try {
        const msg = await fn();
        if (msg) toast(msg);
        UI.render();
      } catch (e) {
        if (e instanceof AMA.ValidationError) toast(Object.values(e.errors)[0], 'error');
        else toast(friendlyError(e), 'error');
      }
    }, ic));
    if (kind === 'tasks') {
      if (rec.status === 'pending') act('Start', 'btn btn-secondary', async () => { await O.startTask(id); return 'Task started.'; }, 'chevron');
      if (rec.status === 'pending' || rec.status === 'in_progress') act('Mark done', 'btn btn-primary', async () => { await O.completeTask(id); return 'Task completed.'; }, 'check');
      if (rec.status === 'completed' || rec.status === 'cancelled') act('Reopen', 'btn btn-secondary', async () => { await O.reopenTask(id); return 'Task reopened.'; }, 'restore');
      actions.appendChild(button('Reschedule', 'btn btn-secondary', async () => {
        const date = await askDate('New due date', rec.dueDate);
        if (!date) return;
        try {
          await O.rescheduleTask(id, date);
          toast('Task moved to ' + fmtYmd(date) + '.');
          UI.render();
        } catch (e) { toast(e instanceof AMA.ValidationError ? Object.values(e.errors)[0] : friendlyError(e), 'error'); }
      }, 'calendar'));
      if (rec.status !== 'cancelled' && rec.status !== 'completed') {
        actions.appendChild(button('Cancel task', 'btn btn-secondary', async () => {
          const ok = await confirmDialog({ title: 'Cancel this task?', message: 'It stays in your history as Cancelled. You can reopen it later.', confirmText: 'Cancel task', cancelText: 'Keep task' });
          if (!ok) return;
          try { await O.cancelTask(id); toast('Task cancelled.'); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
        }, 'warn'));
      }
    }
    if (kind === 'inspections' && rec.followUpDate) {
      if (rec.followUpDoneAt) act('Reopen follow-up', 'btn btn-secondary', async () => { await O.setFollowUpDone(id, false); return 'Follow-up reopened.'; }, 'restore');
      else act('Follow-up done', 'btn btn-primary', async () => { await O.setFollowUpDone(id, true); return 'Follow-up marked done.'; }, 'check');
    }
    if (kind === 'inspections' && !rec.followUpDate && (rec.severity === 'high' || rec.severity === 'critical')) {
      if (rec.followUpDoneAt) act('Reopen alert', 'btn btn-secondary', async () => { await O.setFollowUpDone(id, false); return 'Alert reopened.'; }, 'restore');
      else act('Mark handled', 'btn btn-primary', async () => { await O.setFollowUpDone(id, true); return 'Marked as handled.'; }, 'check');
    }
    actions.appendChild(link('#/ops/' + meta.slug + '/' + id + '/edit', 'Edit', 'btn btn-secondary', 'edit'));
    actions.appendChild(button(rec.archivedAt ? 'Restore' : 'Archive', 'btn btn-secondary', async () => {
      if (!rec.archivedAt) {
        const ok = await confirmDialog({ title: 'Archive this ' + meta.noun + '?', message: 'It is hidden from the overview and from normal lists, but kept in your history and backups. You can restore it at any time.', confirmText: 'Archive' });
        if (!ok) return;
      }
      try { await O.setArchived(kind, id, !rec.archivedAt); toast(rec.archivedAt ? 'Restored.' : 'Archived.'); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
    }, rec.archivedAt ? 'restore' : 'archive'));
    actions.appendChild(button('Delete', 'btn btn-danger-outline', async () => {
      const n = d.photoCount.get(id) || 0;
      const ok = await confirmDialog({
        title: 'Delete this ' + meta.noun + '?',
        message: [n ? 'Its ' + plural(n, 'photograph') + (n === 1 ? ' is' : ' are') + ' deleted with it.' : '', 'This cannot be undone. Archiving keeps the record instead.'].filter(Boolean),
        confirmText: 'Delete', danger: true,
      });
      if (!ok) return;
      try {
        await O.remove(kind, id);
        toast(cap(meta.noun) + ' deleted.');
        goto(kind === 'tasks' ? '#/ops/tasks' : '#/ops/history/' + meta.slug, true);
      } catch (e) { toast(friendlyError(e), 'error'); }
    }, 'trash'));
    wrap.appendChild(actions);

    if (kind === 'protections') wrap.appendChild(protectionBox(rec, d));
    wrap.appendChild(section('Details', meta.icon, kvList(detailRows(kind, rec, d))));
    if (PHOTO_KINDS.indexOf(kind) !== -1) wrap.appendChild(await photosSection(kind, rec));
    return wrap;
  }

  /* ================================================================== */
  /* Overview                                                            */
  /* ================================================================== */

  function addButtons(ctx) {
    const suffix = ctx ? '/' + ctx.type + '/' + ctx.id : '';
    return h('div', { class: 'quick-grid' }, Object.keys(KM).map((k) =>
      link('#/ops/' + KM[k].slug + '/new' + suffix, KM[k].add, 'btn btn-secondary btn-small', KM[k].icon)));
  }

  function filterBar(d, f, onChange) {
    const live = (x) => !x.archivedAt;
    const sel = (key, label, opts) => {
      const c = formControl({ name: key, label, type: 'select', options: opts }, f[key] || '');
      c.el.addEventListener('change', () => { f[key] = c.el.value; onChange(key); });
      return c.wrap;
    };
    const dt = (key, label) => {
      const c = formControl({ name: key, label, type: 'date' }, f[key] || '');
      c.el.addEventListener('change', () => { f[key] = c.el.value; onChange(key); });
      return c.wrap;
    };
    const farms = [['', 'All farms']].concat(d.farms.filter(live).sort(byName).map((x) => [x.id, x.name]));
    const fields = [['', 'All fields']].concat(d.fields.filter((x) => live(x) && (!f.farmId || x.farmId === f.farmId)).sort(byName).map((x) => [x.id, x.name]));
    const crops = [['', 'All crops']].concat(d.crops.filter(live).sort(byName).map((x) => [x.id, x.name]));
    const cycles = [['', 'All production cycles']].concat(d.cycles.filter((c) => live(c) && (!f.farmId || c.farmId === f.farmId) && (!f.fieldId || c.fieldId === f.fieldId) && (!f.cropId || c.cropId === f.cropId)).sort(byName).map((x) => [x.id, x.name]));
    const cats = [['', 'All categories']].concat(O.OPTIONS.activityCategory);
    return [sel('farmId', 'Farm', farms), sel('fieldId', 'Field', fields), sel('cropId', 'Crop', crops), sel('cycleId', 'Production cycle', cycles),
      h('div', { class: 'grid-2' }, dt('from', 'From'), dt('to', 'To')), sel('category', 'Activity category', cats)];
  }

  const hasFilter = (f) => ['farmId', 'fieldId', 'cropId', 'cycleId', 'from', 'to', 'category'].some((k) => f[k]);

  function taskRowQuick(t, d) {
    const li = itemRow('tasks', t, d);
    const done = button('Done', 'btn btn-primary btn-small', async () => {
      done.disabled = true;
      try { await O.completeTask(t.id); toast('Task completed.'); UI.render(); } catch (e) { done.disabled = false; toast(friendlyError(e), 'error'); }
    }, 'check');
    li.appendChild(h('div', { class: 'row-quick' }, done));
    return li;
  }

  async function viewOverview() {
    const d = await withPhotoCounts(await load());
    const blocked = needBasics(d);
    if (blocked) return blocked;
    const f = dashFilters;
    const s = O.summarise(d, f, d.today);
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('Farm operations', 'Work, monitoring and records'));
    wrap.appendChild(opsTabs('overview'));
    wrap.appendChild(section('Add a record', 'plus', addButtons(null)));

    const filt = h('details', { class: 'details', open: hasFilter(f) },
      h('summary', { text: hasFilter(f) ? 'Filters (on)' : 'Filters' }),
      h('div', { class: 'stack-tight' }, filterBar(d, f, () => UI.render()),
        button('Clear filters', 'btn btn-secondary btn-small', () => { dashFilters = {}; UI.render(); })));
    wrap.appendChild(filt);

    const total = d.operations.length + d.tasks.length + d.irrigations.length + d.inspections.length + d.fertilisers.length + d.protections.length + d.growth.length;
    if (!total) {
      wrap.appendChild(h('section', { class: 'card empty' },
        h('div', { class: 'empty-icon' }, icon('work')),
        h('h2', { class: 'card-title', text: 'No farm operations recorded yet' }),
        h('p', { class: 'muted', text: 'Every number here is counted from the records you save on this phone. Start with a task, an activity or an inspection.' })));
    }

    wrap.appendChild(h('section', { class: 'stats', 'aria-label': 'Operations totals' },
      UI.statCard('Activities this week', s.activitiesThisWeek, 'last 7 days', 'work'),
      UI.statCard('Tasks due today', s.tasksDueToday.length, 'pending or in progress', 'task'),
      UI.statCard('Overdue tasks', s.tasksOverdue.length, s.tasksOverdue.length ? 'need attention' : 'none', 'warn'),
      UI.statCard('Health alerts', s.alerts.length, 'inspections to follow up', 'scout')));
    wrap.appendChild(h('details', { class: 'details' }, h('summary', { text: 'How these numbers are counted' }),
      h('p', { class: 'small muted', text: 'Activities this week counts saved farm activities dated in the last 7 days including today. Overdue means the due date has passed and the task is not completed or cancelled. A health alert is an inspection rated High or Critical, or with a follow-up date that has come, that you have not marked done. Archived records are left out. Nothing is estimated.' })));

    if (s.alerts.length) {
      wrap.appendChild(section('Health alerts (' + s.alerts.length + ')', 'scout', h('ul', { class: 'list' }, s.alerts.slice(0, 6).map((x) => itemRow('inspections', x, d)))));
    }
    const restr = O.harvestRestrictions(d.protections, d.today, f.cycleId).filter((x) => (!f.farmId || x.rec.farmId === f.farmId));
    if (restr.length) {
      wrap.appendChild(section('Harvest waiting periods', 'flask', [
        h('p', { class: 'small muted', text: 'Calculated from the pre-harvest intervals you typed from the product labels. Always check the label.' }),
        h('ul', { class: 'list' }, restr.slice(0, 5).map((x) => itemRow('protections', x.rec, d)))]));
    }

    const taskBlocks = [];
    if (s.tasksOverdue.length) taskBlocks.push(h('div', { class: 'section-title', text: 'Overdue' }), h('ul', { class: 'list' }, s.tasksOverdue.slice(0, 5).map((t) => taskRowQuick(t, d))));
    if (s.tasksDueToday.length) taskBlocks.push(h('div', { class: 'section-title', text: 'Due today' }), h('ul', { class: 'list' }, s.tasksDueToday.slice(0, 5).map((t) => taskRowQuick(t, d))));
    if (!taskBlocks.length) taskBlocks.push(h('p', { class: 'muted', text: 'No tasks due today and none overdue.' }));
    taskBlocks.push(link('#/ops/tasks', 'Open all tasks', 'btn btn-secondary btn-small', 'task'));
    wrap.appendChild(section('Tasks', 'task', taskBlocks));

    wrap.appendChild(section('Last irrigation', 'drop', s.lastIrrigation.length ? h('ul', { class: 'list' }, s.lastIrrigation.map((x) =>
      row('#/crops/cycle/' + x.cycle.id, x.cycle.name, [x.summary.last ? 'Last irrigated ' + fmtYmd(x.summary.last) + ' (' + (x.summary.daysSinceLast === 0 ? 'today' : x.summary.daysSinceLast + ' days ago') + ')' : 'No irrigation recorded',
        x.summary.avgGapDays !== null ? 'Average gap between recorded irrigations: ' + x.summary.avgGapDays + ' days' : ''], []))) : h('p', { class: 'muted', text: 'No active production cycles to show.' })));

    wrap.appendChild(section('Recent inspections', 'scout', [s.recentInspections.length ? h('ul', { class: 'list' }, s.recentInspections.map((x) => itemRow('inspections', x, d))) : h('p', { class: 'muted', text: 'No inspections recorded.' }),
      link('#/ops/inspection/new', 'Record inspection', 'btn btn-secondary btn-small', 'plus')]));
    wrap.appendChild(section('Recent fertiliser', 'flask', s.recentFertiliser.length ? h('ul', { class: 'list' }, s.recentFertiliser.map((x) => itemRow('fertilisers', x, d))) : h('p', { class: 'muted', text: 'No fertiliser recorded.' })));
    wrap.appendChild(section('Recent crop protection', 'flask', s.recentProtection.length ? h('ul', { class: 'list' }, s.recentProtection.map((x) => itemRow('protections', x, d))) : h('p', { class: 'muted', text: 'No crop protection recorded.' })));
    wrap.appendChild(section('Latest growth observation', 'growth', s.latestGrowth.length ? h('ul', { class: 'list' }, s.latestGrowth.slice(0, 6).map((x) => itemRow('growth', x, d))) : h('p', { class: 'muted', text: 'No growth observations recorded.' })));
    wrap.appendChild(link('#/ops/history', 'Search all history', 'btn btn-secondary', 'records'));
    return wrap;
  }

  /* ================================================================== */
  /* Tasks                                                               */
  /* ================================================================== */

  async function viewTasks() {
    const d = await load();
    const blocked = needBasics(d);
    if (blocked) return blocked;
    const s = O.summarise(d, {}, d.today);
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('Tasks', 'Work still to be done', link('#/ops/task/new', 'New task', 'btn btn-primary btn-small', 'plus')));
    wrap.appendChild(opsTabs('tasks'));
    wrap.appendChild(notice('info', '', 'Reminders show inside this app only. The app sends no notifications.'));
    const block = (title, list, ic, quick) => section(title + ' (' + list.length + ')', ic, list.length ? h('ul', { class: 'list' }, list.map((t) => (quick ? taskRowQuick(t, d) : itemRow('tasks', t, d)))) : h('p', { class: 'muted', text: 'None.' }));
    wrap.appendChild(block('Overdue', s.tasksOverdue, 'warn', true));
    wrap.appendChild(block('Due today', s.tasksDueToday, 'task', true));
    wrap.appendChild(block('Upcoming (next 7 days)', s.tasksUpcoming, 'calendar', true));
    if (s.tasksLater.length) wrap.appendChild(block('Later', s.tasksLater, 'calendar', true));
    const byCycle = Array.from(s.tasksByCycle.entries()).map(([cid, v]) => ({ c: d.m.cycles.get(cid), v })).filter((x) => x.c);
    if (byCycle.length) {
      wrap.appendChild(section('By production cycle', 'cycle', h('ul', { class: 'list' }, byCycle.map((x) =>
        row('#/crops/cycle/' + x.c.id, x.c.name, [x.v.open + ' open · ' + x.v.overdue + ' overdue · ' + x.v.done + ' completed'], [])))));
    }
    wrap.appendChild(block('Completed', s.tasksCompleted.slice(0, 15), 'check', false));
    const cancelled = d.tasks.filter((t) => t.status === 'cancelled' && !t.archivedAt);
    if (cancelled.length) wrap.appendChild(block('Cancelled', cancelled.slice(0, 10), 'archive', false));
    return wrap;
  }

  /* ================================================================== */
  /* History                                                             */
  /* ================================================================== */

  async function viewHistory(slug) {
    const d = await withPhotoCounts(await load());
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('History', 'Everything done and planned, newest first'));
    wrap.appendChild(opsTabs('history'));
    if (slug && SLUG_KIND[slug]) histFilters.kind = SLUG_KIND[slug];
    const f = histFilters;
    const all = O.historyItems(d);
    const results = h('div', { 'aria-live': 'polite' });
    const search = h('input', { type: 'search', class: 'search', placeholder: 'Search activity, farm, field, crop, product…', 'aria-label': 'Search history', autocomplete: 'off', maxlength: '100', value: f.q || '' });
    const kindSel = formControl({ name: 'kind', label: 'Type of record', type: 'select', options: [['', 'All records']].concat(Object.keys(KM).map((k) => [k, KM[k].plural])).concat([['plantings', 'Planting records']]) }, f.kind || '');
    const arch = h('input', { type: 'checkbox', id: 'hist-arch' });
    arch.checked = !!f.showArchived;
    const draw = () => {
      f.q = search.value;
      f.kind = kindSel.el.value;
      f.showArchived = arch.checked;
      const list = O.filterItems(all, f);
      results.replaceChildren();
      results.appendChild(h('p', { class: 'small muted', text: plural(list.length, 'record') + ' found' }));
      const shown = list.slice(0, histLimit);
      results.appendChild(h('ul', { class: 'list' }, shown.map((x) => {
        const sub = [fmtYmd(x.date), x.where].filter(Boolean).join(' · ');
        return row(x.route, x.title, [sub, x.detail], [h('span', { class: 'chip', text: x.kind === 'plantings' ? 'Planting' : O.KIND_LABEL[x.kind] }), x.archived ? archivedChip() : null]);
      })));
      if (!list.length) results.appendChild(h('p', { class: 'muted', text: all.length ? 'Nothing matches. Clear a filter or change the search.' : 'No records yet.' }));
      if (list.length > shown.length) results.appendChild(button('Show 40 more', 'btn btn-secondary', () => { histLimit += 40; draw(); }));
    };
    search.addEventListener('input', () => { histLimit = 40; draw(); });
    kindSel.el.addEventListener('change', () => { histLimit = 40; draw(); });
    arch.addEventListener('change', draw);
    wrap.appendChild(search);
    wrap.appendChild(h('details', { class: 'details', open: hasFilter(f) || !!f.kind },
      h('summary', { text: 'Filters' }),
      h('div', { class: 'stack-tight' }, kindSel.wrap, filterBar(d, f, () => { histLimit = 40; UI.render(); }),
        h('label', { class: 'check-row', for: 'hist-arch' }, arch, ' Show archived records'),
        button('Clear filters', 'btn btn-secondary btn-small', () => { histFilters = {}; UI.render(); }))));
    wrap.appendChild(results);
    draw();
    return wrap;
  }

  /* ================================================================== */
  /* Setup: workers, own activity types, growth stages                   */
  /* ================================================================== */

  async function viewSetup() {
    const d = await load();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('Operations setup', 'Your own lists'));
    wrap.appendChild(opsTabs('setup'));

    const workerRow = (w) => row('#/ops/worker/' + w.id + '/edit', w.name, [[w.role, w.phone].filter(Boolean).join(' · '), (d.tasks.filter((t) => t.workerId === w.id).length) + ' tasks'], [w.archivedAt ? archivedChip() : null]);
    wrap.appendChild(section('Workers (' + d.workers.length + ')', 'task', [
      h('p', { class: 'small muted', text: 'People you can assign tasks to. Leave a task as "Me" if you do it yourself.' }),
      d.workers.length ? h('ul', { class: 'list' }, d.workers.slice().sort(byName).map(workerRow)) : h('p', { class: 'muted', text: 'No workers recorded.' }),
      link('#/ops/worker/new', 'Add worker', 'btn btn-primary btn-small', 'plus')]));

    wrap.appendChild(section('My own activity types (' + d.activityTypes.length + ')', 'work', [
      h('p', { class: 'small muted', text: 'The 21 standard types are always available. Add your own for work that is not on the list.' }),
      d.activityTypes.length ? h('ul', { class: 'list' }, d.activityTypes.slice().sort(byName).map((t) => row('#/ops/type/' + t.id + '/edit', t.name, [O.optionLabel('activityCategory', t.category), d.operations.filter((o) => o.typeKey === t.id).length + ' records'], [t.archivedAt ? archivedChip() : null]))) : h('p', { class: 'muted', text: 'None yet.' }),
      link('#/ops/type/new', 'Add activity type', 'btn btn-primary btn-small', 'plus')]));

    const stageBlocks = [h('p', { class: 'small muted', text: 'Growth stages are the names you pick when recording growth or an inspection. A crop without its own stages uses a general list. They are suggestions only; you can always type another name.' })];
    const crops = d.crops.filter((c) => !c.archivedAt).sort(byName);
    if (!crops.length) stageBlocks.push(h('p', { class: 'muted', text: 'Add a crop under Crops first.' }));
    crops.forEach((c) => {
      const own = d.stages.filter((x) => x.cropId === c.id).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      const box = h('div', { class: 'stack-tight stage-box' }, h('h3', { class: 'section-title', text: c.name }));
      if (own.length) box.appendChild(h('ul', { class: 'list' }, own.map((x) => row('#/ops/stage/' + x.id + '/edit', x.name, 'Order ' + x.sortOrder, []))));
      else box.appendChild(h('p', { class: 'small muted', text: 'Using the general list: ' + O.GENERAL_STAGES.join(', ') + '.' }));
      box.appendChild(h('div', { class: 'actions' },
        link('#/ops/stage/new/crop/' + c.id, 'Add stage', 'btn btn-secondary btn-small', 'plus'),
        button('Add example tomato stages', 'btn btn-secondary btn-small', async () => {
          try {
            const added = await O.addExampleStages(c.id, O.TOMATO_EXAMPLE_STAGES);
            toast(added.length ? plural(added.length, 'stage') + ' added to ' + c.name + '. Edit or delete any of them.' : 'These stages are already there.');
            UI.render();
          } catch (e) { toast(friendlyError(e), 'error'); }
        })));
      stageBlocks.push(box);
    });
    wrap.appendChild(section('Growth stages by crop', 'growth', stageBlocks));
    return wrap;
  }

  /** Detail-like page for editing a setup item, with archive and delete. */
  async function viewSetupItem(kind, id, ctx) {
    const wrap = await viewRecordForm(kind, id, ctx);
    if (!id) return wrap;
    const d = await load();
    const rec = d[kind].find((x) => x.id === id);
    if (!rec) return wrap;
    const e = O.ENT[kind];
    const actions = h('div', { class: 'actions' });
    if (e.archive) {
      actions.appendChild(button(rec.archivedAt ? 'Restore' : 'Archive', 'btn btn-secondary', async () => {
        try { await O.setArchived(kind, id, !rec.archivedAt); toast(rec.archivedAt ? 'Restored.' : 'Archived.'); goto('#/ops/setup'); } catch (er) { toast(friendlyError(er), 'error'); }
      }, rec.archivedAt ? 'restore' : 'archive'));
    }
    actions.appendChild(button('Delete', 'btn btn-danger-outline', async () => {
      const msg = kind === 'workers' ? 'Tasks assigned to this worker keep the name as plain text.' : kind === 'activityTypes' ? 'A type used by activity records cannot be deleted. Archive it instead.' : 'Records that used this stage name keep it as text.';
      const ok = await confirmDialog({ title: 'Delete "' + e.label(rec) + '"?', message: [msg, 'This cannot be undone.'], confirmText: 'Delete', danger: true });
      if (!ok) return;
      try {
        if (kind === 'activityTypes') await O.deleteActivityType(id);
        else await O.remove(kind, id);
        toast('Deleted.');
        goto('#/ops/setup', true);
      } catch (er) { toast(friendlyError(er), 'error'); }
    }, 'trash'));
    wrap.appendChild(actions);
    return wrap;
  }

  /* ================================================================== */
  /* Hooks used by the Home screen and the cycle page                    */
  /* ================================================================== */

  async function dashboardCard() {
    const d = await load();
    if (!d.farms.length) return null;
    const s = O.summarise(d, {}, d.today);
    const card = h('section', { class: 'card' }, h('div', { class: 'card-row' }, h('h2', { class: 'card-title' }, icon('work'), 'Farm operations')));
    card.appendChild(kvList([
      ['Activities this week', String(s.activitiesThisWeek)],
      ['Tasks due today', String(s.tasksDueToday.length)],
      ['Overdue tasks', String(s.tasksOverdue.length)],
      ['Health alerts', String(s.alerts.length)],
    ]));
    if (s.tasksOverdue.length || s.alerts.length) card.appendChild(notice('warn', 'Needs attention.', (s.tasksOverdue.length ? plural(s.tasksOverdue.length, 'overdue task') + '. ' : '') + (s.alerts.length ? plural(s.alerts.length, 'inspection') + ' to follow up.' : '')));
    card.appendChild(link('#/ops', 'Open farm operations', 'btn btn-secondary', 'chevron'));
    return card;
  }

  async function cycleSection(c) {
    const d = await load();
    const mine = (list) => list.filter((x) => x.cycleId === c.id && !x.archivedAt);
    const irr = mine(d.irrigations);
    const sum = O.irrigationSummary(irr, d.today);
    const insp = mine(d.inspections).sort((a, b) => (a.date < b.date ? 1 : -1));
    const growth = mine(d.growth).sort((a, b) => (a.date < b.date ? -1 : 1));
    const tasks = mine(d.tasks).filter((t) => t.status === 'pending' || t.status === 'in_progress').sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
    const restr = O.harvestRestrictions(d.protections, d.today, c.id);
    const nodes = [kvList([
      ['Farm activities', String(mine(d.operations).length)],
      ['Irrigation records', irr.length ? irr.length + ' · last ' + fmtYmd(sum.last) + (sum.avgGapDays !== null ? ' · average gap ' + sum.avgGapDays + ' days' : '') : '0'],
      ['Inspections', String(insp.length)], ['Fertiliser records', String(mine(d.fertilisers).length)], ['Crop protection records', String(mine(d.protections).length)],
      ['Growth observations', String(growth.length)], ['Open tasks', String(tasks.length)],
    ]), addButtons({ type: 'cycle', id: c.id })];
    if (restr.length) nodes.push(notice('warn', 'Harvest waiting period.', 'From the label interval you typed, harvest is not before ' + fmtYmd(restr[0].calc.earliestHarvest) + ' (' + restr[0].rec.productName + '). Check the label.'));
    if (tasks.length) nodes.push(h('div', { class: 'section-title', text: 'Open tasks' }), h('ul', { class: 'list' }, tasks.slice(0, 5).map((t) => itemRow('tasks', t, d))));
    if (growth.length) {
      nodes.push(h('div', { class: 'section-title', text: 'Growth over time' }),
        h('ul', { class: 'list' }, growth.slice().reverse().slice(0, 8).map((g) => itemRow('growth', g, d))));
    }
    if (insp.length) nodes.push(h('div', { class: 'section-title', text: 'Latest inspection' }), h('ul', { class: 'list' }, [itemRow('inspections', insp[0], d)]));
    nodes.push(button('See everything for this cycle', 'btn btn-secondary btn-small', () => { histFilters = { cycleId: c.id }; histLimit = 40; goto('#/ops/history'); }, 'records'));
    return section('8. Farm operations and monitoring', 'work', nodes);
  }

  /* ================================================================== */
  /* Routes                                                              */
  /* ================================================================== */

  const rx = (p) => new RegExp('^' + p + '$', 'i');
  const ROUTES = [
    [rx('/ops/?'), 'crops', 'opsOverview'],
    [rx('/ops/tasks/?'), 'crops', 'opsTasks'],
    [rx('/ops/history(?:/(' + SLUGS + '))?/?'), 'crops', 'opsHistory'],
    [rx('/ops/setup/?'), 'crops', 'opsSetup'],
    [rx('/ops/worker/new/?'), 'crops', 'opsWorkerNew'],
    [rx('/ops/worker/' + UUID + '/edit/?'), 'crops', 'opsWorkerEdit'],
    [rx('/ops/type/new/?'), 'crops', 'opsTypeNew'],
    [rx('/ops/type/' + UUID + '/edit/?'), 'crops', 'opsTypeEdit'],
    [rx('/ops/stage/new/crop/' + UUID + '/?'), 'crops', 'opsStageNew'],
    [rx('/ops/stage/' + UUID + '/edit/?'), 'crops', 'opsStageEdit'],
    [rx('/ops/(' + SLUGS + ')/new(?:/(farm|field|cycle)/' + UUID + ')?/?'), 'crops', 'opsNew'],
    [rx('/ops/(' + SLUGS + ')/' + UUID + '/?'), 'crops', 'opsDetail'],
    [rx('/ops/(' + SLUGS + ')/' + UUID + '/edit/?'), 'crops', 'opsEdit'],
  ];
  const VIEWS = {
    opsOverview: viewOverview,
    opsTasks: viewTasks,
    opsHistory: (r) => viewHistory(r.match[1] ? r.match[1].toLowerCase() : ''),
    opsSetup: viewSetup,
    opsWorkerNew: () => viewSetupItem('workers', null, null),
    opsWorkerEdit: (r) => viewSetupItem('workers', r.match[1], null),
    opsTypeNew: () => viewSetupItem('activityTypes', null, null),
    opsTypeEdit: (r) => viewSetupItem('activityTypes', r.match[1], null),
    opsStageNew: (r) => viewSetupItem('stages', null, { type: 'crop', id: r.match[1] }),
    opsStageEdit: (r) => viewSetupItem('stages', r.match[1], null),
    opsNew: (r) => viewRecordForm(SLUG_KIND[r.match[1].toLowerCase()], null, r.match[2] ? { type: r.match[2].toLowerCase(), id: r.match[3] } : null),
    opsDetail: (r) => viewDetail(SLUG_KIND[r.match[1].toLowerCase()], r.match[2]),
    opsEdit: (r) => viewRecordForm(SLUG_KIND[r.match[1].toLowerCase()], r.match[2], null),
  };
  UI.addRoutes(ROUTES, VIEWS);
  AMA.opsUi = { dashboardCard, cycleSection };
})(window);
