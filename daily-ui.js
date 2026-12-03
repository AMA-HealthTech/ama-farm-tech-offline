/*!
 * AMA FarmTech Offline - daily-ui.js (Phase 3.1: simple daily farm activities)
 * Ama Farms Ltd
 *
 * The everyday screens: today / upcoming / overdue activities with one-tap completion,
 * a three-question "Add activity" form, the activity list of each crop and production cycle,
 * and a simple chronological history. Home gets a small summary with the same cards.
 *
 * It uses the existing task records (store "tasks") through AMA.ops. Nothing is stored here.
 * All text is placed with textContent (never innerHTML). No network access. No external libraries.
 * Loads after ops-ui.js. Exposes AMA.dailyUi.homeCard() and the form / completion helpers used by ops-ui.js.
 */
(function (global) {
  'use strict';

  const AMA = global.AMA;
  if (!AMA || !AMA.ui || !AMA.ops || !AMA.cropsUi || !AMA.cropsUi.helpers || !AMA.opsUi) return;

  const UI = AMA.ui;
  const O = AMA.ops;
  const C = AMA.crops;
  const V = AMA.validate;
  const HP = AMA.cropsUi.helpers;
  const OU = AMA.opsUi;
  const h = UI.h;
  const icon = UI.icon;
  const link = UI.link;
  const button = UI.button;
  const plural = UI.plural;
  const toast = UI.toast;
  const goto = UI.goto;
  const notice = UI.notice;
  const pageHead = UI.pageHead;
  const formControl = UI.formControl;
  const confirmDialog = UI.confirmDialog;
  const notFoundView = UI.notFoundView;
  const friendlyError = UI.friendlyError;
  const { formPage, group, crumb, fmtYmd } = HP;
  const UUID = '([0-9a-f-]{36})';
  const OTHER = '__other';
  const NO_CROP = '__farm';
  const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

  Object.assign(UI.ICONS, {
    alert: 'M12 3.5 2.5 20h19zM12 9.5v5.5M12 17.6h.01',
    list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
    undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  });

  /* ================================================================== */
  /* Small helpers                                                       */
  /* ================================================================== */

  let upcomingAll = false;
  let histFilters = {};
  let histLimit = 30;
  let histOpen = false; // the Filters panel stays open once the person has opened it

  async function load() {
    const settings = await UI.refreshSettings();
    const d = await O.loadAll();
    d.settings = settings;
    d.today = C.todayYmd(settings.defaultTimezone);
    d.m = O.maps(d);
    d.m.varieties = new Map(d.varieties.map((x) => [x.id, x]));
    return d;
  }

  const dayNum = (ymd) => Math.round(Date.parse(ymd + 'T00:00:00Z') / 86400000);

  /** "5 December" (with the year when it is not this year). */
  function longDate(ymd, today) {
    const sameYear = today && ymd.slice(0, 4) === today.slice(0, 4);
    return fmtYmd(ymd, sameYear ? { year: undefined, month: 'long' } : { month: 'long' });
  }

  /** Today / Tomorrow / Wednesday / 5 December. Overdue dates use "Yesterday" and the date. */
  function dayLabel(ymd, today) {
    const diff = dayNum(ymd) - dayNum(today);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    if (diff === -1) return 'Yesterday';
    if (diff >= 2 && diff <= 6) return fmtYmd(ymd, { year: undefined, month: undefined, day: undefined, weekday: 'long' });
    return longDate(ymd, today);
  }

  /** The words shown on a card: crop and variety, cycle, farm and field. */
  function cardInfo(t, d) {
    const cycle = d.m.cycles.get(t.cycleId);
    const crop = d.m.crops.get(cycle ? cycle.cropId : t.cropId);
    const variety = cycle && cycle.varietyId ? d.m.varieties.get(cycle.varietyId) : null;
    const farm = d.m.farms.get(t.farmId);
    const field = d.m.fields.get(t.fieldId || (cycle ? cycle.fieldId : ''));
    return {
      cycle, crop, variety, farm, field,
      cropLine: crop ? crop.name + (variety ? ' · ' + variety.name : '') : 'General farm work',
      cycleLine: cycle ? 'Cycle: ' + cycle.name : '',
      placeLine: [farm && farm.name, field && field.name].filter(Boolean).join(' · '),
    };
  }

  function statusChip(t, today) {
    const state = O.taskState(t, today);
    if (state === 'completed') return h('span', { class: 'chip ts-completed', text: 'Completed' });
    if (state === 'cancelled') return h('span', { class: 'chip ts-cancelled', text: 'Cancelled' });
    if (state === 'overdue') return h('span', { class: 'chip ts-overdue' }, icon('alert'), 'Overdue');
    if (t.dueDate > today) return h('span', { class: 'chip ts-upcoming', text: 'Scheduled' });
    if (t.status === 'in_progress') return h('span', { class: 'chip ts-in_progress', text: 'In progress' });
    return h('span', { class: 'chip ts-today', text: 'Due today' });
  }

  /* The "Undo" bar shown right after a completion ----------------------- */

  let undoTimer = null;
  function hideUndo() {
    window.clearTimeout(undoTimer);
    const bar = document.getElementById('undo-bar');
    if (bar) bar.remove();
  }
  function showUndo(message, onUndo) {
    hideUndo();
    const bar = h('div', { id: 'undo-bar', class: 'undo-bar', role: 'status' },
      h('span', { class: 'undo-text', text: message }),
      button('Undo', 'btn btn-secondary btn-small undo-btn', async () => {
        hideUndo();
        try {
          await onUndo();
          toast('Completion undone.');
          UI.render();
        } catch (e) {
          toast(friendlyError(e), 'error');
        }
      }, 'undo'));
    document.body.appendChild(bar);
    undoTimer = window.setTimeout(hideUndo, 10000);
  }

  /** One tap: complete the activity (a repeating one moves on to its next date) and offer Undo. */
  async function completeActivity(t, today) {
    const res = await O.completeTask(t.id, { today });
    const msg = res.next ? t.title + ' completed. Next: ' + dayLabel(res.next.dueDate, today) + '.' : t.title + ' completed.';
    showUndo(msg, () => O.reopenTask(res.completed.id));
    return res;
  }

  async function rescheduleFlow(t, today) {
    const date = await OU.askDate('New date for "' + t.title + '"', t.dueDate < today ? today : t.dueDate);
    if (!date) return false;
    try {
      await O.rescheduleTask(t.id, date);
      toast('Moved to ' + dayLabel(date, today) + '. The original date is kept in the history.');
      return true;
    } catch (e) {
      toast(e instanceof AMA.ValidationError ? Object.values(e.errors)[0] : friendlyError(e), 'error');
      return false;
    }
  }

  async function cancelFlow(t) {
    const repeating = O.isRepeating(t);
    const ok = await confirmDialog({
      title: repeating ? 'Stop this repeating activity?' : 'Cancel this activity?',
      message: repeating
        ? ['"' + t.title + '" will not come up again. Everything already completed stays in the history.']
        : ['"' + t.title + '" stays in the history as Cancelled. You can reopen it later.'],
      confirmText: repeating ? 'Stop it' : 'Cancel activity',
      cancelText: 'Keep it',
    });
    if (!ok) return false;
    try {
      await O.cancelTask(t.id);
      toast(repeating ? 'Repeating activity stopped.' : 'Activity cancelled.');
      return true;
    } catch (e) {
      toast(friendlyError(e), 'error');
      return false;
    }
  }

  /* ================================================================== */
  /* Activity cards                                                      */
  /* ================================================================== */

  /** zone: 'overdue' | 'today' | 'upcoming'. */
  function activityCard(t, d, zone) {
    const info = cardInfo(t, d);
    const days = dayNum(d.today) - dayNum(t.dueDate);
    const chipNodes = [];
    if (zone === 'overdue') chipNodes.push(h('span', { class: 'chip ts-overdue' }, icon('alert'), 'Overdue · ' + plural(days, 'day')));
    else if (zone === 'today') chipNodes.push(t.status === 'in_progress' ? h('span', { class: 'chip ts-in_progress', text: 'In progress' }) : h('span', { class: 'chip ts-today', text: 'Due today' }));
    else chipNodes.push(h('span', { class: 'chip ts-upcoming', text: dayLabel(t.dueDate, d.today) }));
    if (t.priority === 'high' || t.priority === 'urgent') chipNodes.push(h('span', { class: 'chip pr-' + t.priority, text: O.optionLabel('priority', t.priority) + ' priority' }));
    const lines = [
      h('div', { class: 'act-crop', text: info.cropLine }),
      info.cycleLine ? h('div', { class: 'small muted', text: info.cycleLine }) : null,
      info.placeLine ? h('div', { class: 'small muted', text: info.placeLine }) : null,
      zone === 'upcoming' ? h('div', { class: 'small muted', text: fmtYmd(t.dueDate, { weekday: 'long', month: 'long' }) }) : null,
      zone === 'overdue' ? h('div', { class: 'small act-due-red', text: 'Was due ' + (days === 1 ? 'yesterday, ' : '') + fmtYmd(t.dueDate, { weekday: 'long', month: 'long' }) }) : null,
      t.originalDueDate && t.originalDueDate !== t.dueDate ? h('div', { class: 'small muted', text: 'Moved from ' + longDate(t.originalDueDate, d.today) }) : null,
      O.isRepeating(t) ? h('div', { class: 'small muted', text: 'Repeats: ' + O.repeatText(t).replace(/ \(.*\)$/, '') }) : null,
      t.assigneeName ? h('div', { class: 'small muted', text: 'Assigned to ' + t.assigneeName }) : null,
    ];
    const main = h('a', { class: 'act-main', href: '#/ops/task/' + t.id },
      h('div', { class: 'act-head' }, h('span', { class: 'act-title', text: t.title }), zone === 'overdue' ? icon('alert', 'act-alert') : null),
      lines, h('div', { class: 'chips' }, chipNodes));
    const done = button('Mark completed', 'btn btn-primary btn-block act-done', async () => {
      done.disabled = true;
      try {
        await completeActivity(t, d.today);
        UI.render();
      } catch (e) {
        done.disabled = false;
        toast(friendlyError(e), 'error');
      }
    }, 'check');
    const actions = [done];
    if (zone === 'overdue') {
      actions.push(h('div', { class: 'act-more' },
        button('Reschedule', 'btn btn-secondary btn-small', async () => { if (await rescheduleFlow(t, d.today)) UI.render(); }, 'calendar'),
        button(O.isRepeating(t) ? 'Stop repeating' : 'Cancel', 'btn btn-secondary btn-small', async () => { if (await cancelFlow(t)) UI.render(); }, 'trash')));
    }
    return h('li', { class: 'act-card act-' + zone }, main, h('div', { class: 'act-actions' }, actions));
  }

  const cardList = (list, d, zone) => h('ul', { class: 'act-list' }, list.map((t) => activityCard(t, d, zone)));

  function countTiles(s) {
    const tile = (cls, value, label) => h('div', { class: 'act-count ' + cls }, h('div', { class: 'act-count-n', text: String(value) }), h('div', { class: 'act-count-l', text: label }));
    return h('div', { class: 'act-counts', role: 'group', 'aria-label': 'Activity counts' },
      tile('act-count-today', s.today.length, 'Today'),
      tile('act-count-upcoming', s.upcoming.length, 'Upcoming'),
      tile(s.overdue.length ? 'act-count-overdue' : 'act-count-zero', s.overdue.length, 'Overdue'),
      tile('act-count-done', s.doneToday.length, 'Done today'));
  }

  const addButton = (cls) => link('#/activities/new', '+ Add activity', cls || 'btn btn-primary btn-block add-activity', null);

  /* ================================================================== */
  /* Daily dashboard                                                     */
  /* ================================================================== */

  function needFarm() {
    return h('div', { class: 'stack' }, pageHead('Daily activities'),
      notice('warn', 'You need a farm first.', 'Activities belong to one of your farms.'), link('#/farm/new', 'Create a farm', 'btn btn-primary', 'plus'));
  }

  async function viewDashboard() {
    const d = await load();
    if (!d.farms.length) return needFarm();
    const s = O.dailySummary(d, d.today, d.settings.defaultTimezone);
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('Daily activities', fmtYmd(d.today, { weekday: 'long', month: 'long' })));
    wrap.appendChild(addButton());
    wrap.appendChild(countTiles(s));
    if (s.overdue.length) {
      wrap.appendChild(h('a', { class: 'act-alertbar', href: '#/activities', onclick: (ev) => { ev.preventDefault(); const el = document.getElementById('sec-overdue'); if (el) el.scrollIntoView(); } },
        icon('alert'), h('span', { text: plural(s.overdue.length, 'overdue activity', 'overdue activities') + ' — please complete, reschedule or cancel.' })));
    }

    const sec = (id, title, ic, count, extra, children, cls) => h('section', { class: 'card act-section ' + (cls || ''), id }, h('div', { class: 'card-row' }, h('h2', { class: 'card-title' }, icon(ic), title + ' (' + count + ')')), extra || null, children);

    wrap.appendChild(sec('sec-today', "Today's activities", 'task', s.today.length, null,
      s.today.length ? cardList(s.today, d, 'today') : h('p', { class: 'muted', text: s.doneToday.length ? 'Everything due today is done.' : 'Nothing is scheduled for today.' })));

    const up = upcomingAll ? s.upcoming : s.upcoming.slice(0, 12);
    const upNodes = [];
    if (!s.upcoming.length) upNodes.push(h('p', { class: 'muted', text: 'Nothing is scheduled for the coming days.' }));
    else {
      upNodes.push(cardList(up, d, 'upcoming'));
      if (s.upcoming.length > 12) {
        upNodes.push(button(upcomingAll ? 'Show fewer' : 'Show all ' + s.upcoming.length, 'btn btn-secondary btn-small', () => { upcomingAll = !upcomingAll; UI.render(); }));
      }
    }
    wrap.appendChild(sec('sec-upcoming', 'Upcoming activities', 'calendar', s.upcoming.length, null, upNodes));

    wrap.appendChild(sec('sec-overdue', 'Overdue activities', 'alert', s.overdue.length, null,
      s.overdue.length ? cardList(s.overdue, d, 'overdue') : h('p', { class: 'muted', text: 'Nothing is overdue.' }), s.overdue.length ? 'act-section-overdue' : ''));

    if (s.doneToday.length) {
      wrap.appendChild(h('section', { class: 'card' }, h('div', { class: 'card-row' }, h('h2', { class: 'card-title' }, icon('check'), 'Completed today (' + s.doneToday.length + ')')),
        h('ul', { class: 'list' }, s.doneToday.map((t) => doneRow(t, d)))));
    }
    wrap.appendChild(h('div', { class: 'quick-grid' },
      link('#/activities/history', 'Activity history', 'btn btn-secondary btn-small', 'records'),
      link('#/ops', 'Detailed farm records', 'btn btn-secondary btn-small', 'work')));
    return wrap;
  }

  function doneRow(t, d) {
    const info = cardInfo(t, d);
    return h('li', null, h('a', { class: 'row', href: '#/ops/task/' + t.id },
      h('div', { class: 'row-main' }, h('div', { class: 'row-title', text: t.title }),
        h('div', { class: 'small muted', text: [info.cropLine, info.placeLine].filter(Boolean).join(' · ') }),
        h('div', { class: 'chips' }, h('span', { class: 'chip ts-completed', text: 'Completed ' + UI.fmtDate(t.completedAt, true).split(', ').pop() }))),
      icon('chevron', 'row-chevron')));
  }

  /* ================================================================== */
  /* Home card                                                           */
  /* ================================================================== */

  async function homeCard() {
    const d = await load();
    if (!d.farms.length) return null;
    const s = O.dailySummary(d, d.today, d.settings.defaultTimezone);
    const card = h('section', { class: 'card act-home', 'aria-label': 'Daily activities' },
      h('div', { class: 'card-row' }, h('h2', { class: 'card-title' }, icon('task'), 'Daily activities')));
    card.appendChild(addButton());
    card.appendChild(countTiles(s));
    const total = s.today.length + s.upcoming.length + s.overdue.length + s.doneToday.length;
    if (s.overdue.length) {
      card.appendChild(h('div', { class: 'section-title act-red', text: 'Overdue' }));
      card.appendChild(cardList(s.overdue.slice(0, 3), d, 'overdue'));
    }
    if (s.today.length) {
      card.appendChild(h('div', { class: 'section-title', text: 'Today' }));
      card.appendChild(cardList(s.today.slice(0, 5), d, 'today'));
    } else if (!s.overdue.length) {
      card.appendChild(h('p', { class: 'muted', text: total ? 'Nothing is due today.' : 'No activities yet. Tap "+ Add activity" to schedule your first one.' }));
    }
    const more = s.today.length + s.overdue.length > 8 || s.upcoming.length > 0;
    card.appendChild(link('#/activities', more ? 'See all activities' : 'Open daily activities', 'btn btn-secondary', 'chevron'));
    return card;
  }

  /* ================================================================== */
  /* Add / edit activity                                                 */
  /* ================================================================== */

  /** Cycles that can take new work: not archived and not cancelled (a finished cycle is shown as finished). */
  function usableCycles(d, currentId) {
    return d.cycles.filter((c) => (!c.archivedAt && c.status !== 'cancelled') || c.id === currentId)
      .sort((a, b) => ((C.isActive(a) ? 0 : 1) - (C.isActive(b) ? 0 : 1)) || (a.createdAt < b.createdAt ? 1 : -1));
  }

  function cycleOptionLabel(c, d) {
    const crop = d.m.crops.get(c.cropId);
    const variety = c.varietyId ? d.m.varieties.get(c.varietyId) : null;
    const field = d.m.fields.get(c.fieldId);
    const farm = d.m.farms.get(c.farmId);
    const has = (word) => !word || c.name.toLowerCase().indexOf(word.toLowerCase()) !== -1;
    // the automatic cycle name already says the crop, variety and field; only add what the name leaves out
    let label = c.name;
    if (crop && !has(crop.name)) label = crop.name + (variety && !has(variety.name) ? ' (' + variety.name + ')' : '') + ' · ' + label;
    if (field && !has(field.name)) label += ' · ' + field.name;
    if (d.farms.length > 1 && farm) label += ' · ' + farm.name;
    return label + (C.isActive(c) ? '' : ' · ' + C.optionLabel('status', c.status));
  }

  async function viewForm(id, ctx) {
    const d = await load();
    const existing = id ? d.tasks.find((x) => x.id === id) : null;
    if (id && !existing) return notFoundView('activity');
    if (!d.farms.length) return needFarm();
    const finished = existing && (existing.status === 'completed' || existing.status === 'cancelled');
    const live = d.farms.filter((f) => !f.archivedAt);
    const cycles = usableCycles(d, existing && existing.cycleId);

    // starting values
    let startCycle = existing ? existing.cycleId : '';
    let startFarm = existing ? existing.farmId : '';
    let startField = existing ? existing.fieldId : '';
    let startGeneral = !!existing && !existing.cycleId;
    if (!existing) {
      if (ctx && ctx.type === 'cycle' && d.m.cycles.get(ctx.id)) startCycle = ctx.id;
      else if (ctx && ctx.type === 'field' && d.m.fields.get(ctx.id)) { startGeneral = true; startField = ctx.id; startFarm = d.m.fields.get(ctx.id).farmId; }
      else if (ctx && ctx.type === 'farm' && d.m.farms.get(ctx.id)) { startGeneral = true; startFarm = ctx.id; }
      else if (cycles.length === 1) startCycle = cycles[0].id;
      else if (!cycles.length) startGeneral = true;
    }
    if (!startFarm) {
      const primary = live.find((f) => f.id === d.settings.primaryFarmId);
      startFarm = primary ? primary.id : live.length === 1 ? live[0].id : '';
    }

    const F = {};
    const cycleOpts = [['', 'Choose a crop or cycle']].concat(cycles.map((c) => [c.id, cycleOptionLabel(c, d)]), [[NO_CROP, 'General farm work (no crop)']]);
    F.cycleId = formControl({ name: 'cycleId', label: 'Crop or production cycle', type: 'select', required: true, options: cycleOpts }, startGeneral ? NO_CROP : startCycle);
    const whereLine = h('p', { class: 'where-line', 'aria-live': 'polite' });
    // general farm work: pick the farm (and field) yourself
    F.farmId = formControl({ name: 'farmId', label: 'Farm', type: 'select', required: true, options: [['', 'Choose a farm']].concat(live.sort(byName).map((f) => [f.id, f.name])) }, startFarm);
    F.fieldId = formControl({ name: 'fieldId', label: 'Field (optional)', type: 'select', options: [['', 'No particular field']] }, startField);
    const generalBox = h('div', { class: 'stack-tight' }, F.farmId.wrap, F.fieldId.wrap);

    // the activity: a choice from the cycle's list, or your own words
    F.activityChoice = formControl({ name: 'activityChoice', label: 'Activity', type: 'select', required: true, options: [['', 'Choose an activity']] }, '');
    F.title = formControl({ name: 'title', label: 'Name of the activity', max: 120, capitalize: 'sentences' }, '');
    const addToList = h('input', { type: 'checkbox', id: 'add-to-list', checked: true });
    const addToListLabel = h('label', { for: 'add-to-list', text: "Also add it to this cycle's activity list" });
    const addToListRow = h('div', { class: 'check-row' }, addToList, addToListLabel);
    const otherBox = h('div', { class: 'stack-tight', hidden: true }, F.title.wrap, addToListRow);
    const listLink = h('a', { class: 'btn btn-secondary btn-small', href: '#/activities' });
    const listLinkWrap = h('p', null, listLink);

    F.dueDate = formControl({ name: 'dueDate', label: 'Scheduled date', type: 'date', required: true }, existing ? existing.dueDate : d.today);

    // repeating
    F.repeat = formControl({ name: 'repeat', label: 'Repeat', type: 'select', options: O.OPTIONS.repeat }, existing ? existing.repeat || '' : '');
    F.repeatEvery = formControl({ name: 'repeatEvery', label: 'Repeat every how many days?', inputmode: 'numeric', max: 3, placeholder: 'For example 2' }, existing && existing.repeatEvery != null ? existing.repeatEvery : '');
    let extraDates = existing && existing.repeat === 'custom' ? (existing.customDates || []).slice() : [];
    const datesBox = h('div', { class: 'stack-tight', hidden: true });
    const datesError = h('p', { class: 'field-error', role: 'alert', hidden: true });
    const addDateBtn = button('Add another date', 'btn btn-secondary btn-small', () => { extraDates.push(''); drawDates(); }, 'plus');
    F.customDates = { el: addDateBtn, setError(msg) { datesError.hidden = !msg; datesError.textContent = msg || ''; } };
    function drawDates() {
      const rows = extraDates.map((val, i) => {
        const inp = h('input', { type: 'date', value: val, 'aria-label': 'Other date ' + (i + 1), class: 'dialog-input-plain' });
        inp.addEventListener('input', () => { extraDates[i] = inp.value; });
        return h('div', { class: 'date-row' }, inp, button('Remove', 'btn btn-secondary btn-small', () => { extraDates.splice(i, 1); drawDates(); }, 'trash'));
      });
      datesBox.replaceChildren(h('p', { class: 'hint', text: 'The first date is the scheduled date above. Add the other dates here.' }), ...rows, addDateBtn, datesError);
    }
    drawDates();
    const repeatBlock = h('div', { class: 'stack-tight' }, F.repeat.wrap, F.repeatEvery.wrap, datesBox);

    // additional details (all optional)
    F.notes = formControl({ name: 'notes', label: 'Notes', type: 'textarea', rows: 3, max: V.MAX.notes }, existing ? existing.notes : '');
    F.workerId = formControl({ name: 'workerId', label: 'Assigned person', type: 'select', options: [['', 'Me']].concat(d.workers.filter((w) => !w.archivedAt || (existing && w.id === existing.workerId)).sort(byName).map((w) => [w.id, w.name])), hint: 'Add workers under Detailed farm records > Setup' }, existing ? existing.workerId || '' : '');
    F.priority = formControl({ name: 'priority', label: 'Priority', type: 'select', options: O.OPTIONS.priority }, existing ? existing.priority : 'normal');
    F.cost = formControl({ name: 'cost', label: 'Estimated cost', inputmode: 'decimal', max: 20, hint: 'In the farm currency' }, existing && existing.cost != null ? existing.cost : '');
    F.materials = formControl({ name: 'materials', label: 'Materials', type: 'textarea', rows: 2, max: V.MAX.text }, existing ? existing.materials : '');
    const picker = !existing ? OU.photoPicker() : null;
    const detailNodes = [F.notes.wrap, F.workerId.wrap, F.priority.wrap, F.cost.wrap, F.materials.wrap];
    if (picker) detailNodes.push(picker.node);
    else detailNodes.push(h('p', { class: 'small muted', text: 'Photographs can be added on the activity page.' }));
    const hasDetails = !!(existing && (existing.notes || existing.workerId || existing.cost != null || existing.materials || existing.priority !== 'normal'));
    const detailsBox = h('details', { class: 'details', open: hasDetails }, h('summary', { text: 'Additional details (optional)' }), h('div', { class: 'stack-tight' }, detailNodes));

    // ---- behaviour ----
    const currentCycle = () => d.m.cycles.get(F.cycleId.el.value) || null;
    const isGeneral = () => F.cycleId.el.value === NO_CROP;
    function setOptions(sel, opts, value) {
      sel.replaceChildren.apply(sel, opts.map((o) => h('option', { value: o[0], text: o[1] })));
      sel.value = value || '';
      if (sel.value !== (value || '')) sel.value = '';
    }
    function refreshFields() {
      const cur = F.fieldId.el.value;
      setOptions(F.fieldId.el, [['', 'No particular field']].concat(d.fields.filter((x) => x.farmId === F.farmId.el.value && (!x.archivedAt || x.id === cur)).sort(byName).map((x) => [x.id, x.name])), cur);
    }
    function currentList() {
      const c = currentCycle();
      if (c) return O.activityListFor(d, c);
      return { items: O.GENERAL_LIST.slice(), source: 'general' };
    }
    function refreshActivity(keep) {
      const list = currentList();
      const cur = keep !== undefined ? keep : F.activityChoice.el.value;
      const opts = [['', 'Choose an activity']].concat(list.items.map((n) => [n, n]), [[OTHER, 'Other (type my own)…']]);
      let value = cur;
      if (value && value !== OTHER && !list.items.includes(value)) value = '';
      setOptions(F.activityChoice.el, opts, value);
    }
    function refreshWhere() {
      const c = currentCycle();
      const general = isGeneral();
      generalBox.hidden = !general;
      whereLine.hidden = !c;
      if (c) {
        const farm = d.m.farms.get(c.farmId);
        const field = d.m.fields.get(c.fieldId);
        whereLine.textContent = 'Farm: ' + (farm ? farm.name : '—') + ' · Field: ' + (field ? field.name : '—');
        listLink.setAttribute('href', '#/activities/list/cycle/' + c.id);
        listLink.textContent = 'Change the activity list for this cycle';
        listLinkWrap.hidden = false;
      } else {
        listLinkWrap.hidden = true;
      }
      addToListRow.hidden = !c;
    }
    function refreshOther() { otherBox.hidden = F.activityChoice.el.value !== OTHER; }
    function refreshRepeat() {
      const r = F.repeat.el.value;
      F.repeatEvery.wrap.hidden = r !== 'interval';
      datesBox.hidden = r !== 'custom';
    }
    F.cycleId.el.addEventListener('change', () => { refreshWhere(); refreshActivity(); refreshOther(); });
    F.farmId.el.addEventListener('change', () => { F.fieldId.el.value = ''; refreshFields(); });
    F.activityChoice.el.addEventListener('change', refreshOther);
    F.repeat.el.addEventListener('change', refreshRepeat);
    refreshFields();
    F.fieldId.el.value = startField || '';
    refreshWhere();
    // the starting activity (editing): one of the list, or "Other"
    if (existing) {
      const list = currentList();
      if (list.items.includes(existing.title)) refreshActivity(existing.title);
      else { refreshActivity(OTHER); F.title.el.value = existing.title; }
      addToListRow.hidden = true;
    } else refreshActivity('');
    refreshOther();
    refreshRepeat();

    const fields = [h('div', { class: 'stack-tight' }, F.cycleId.wrap, whereLine, generalBox),
      h('div', { class: 'stack-tight' }, F.activityChoice.wrap, otherBox, listLinkWrap),
      F.dueDate.wrap];
    if (!finished) fields.push(repeatBlock);
    fields.push(detailsBox);

    const backHref = existing ? '#/ops/task/' + id : '#/activities';
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb(backHref, existing ? 'Back' : 'Daily activities'));
    wrap.appendChild(pageHead(existing ? 'Edit activity' : 'Add activity', existing ? null : 'Three quick answers. Everything else is optional.'));
    if (!existing && !d.cycles.length) wrap.appendChild(notice('info', '', 'You have no crop cycles yet, so this will be general farm work. To plan work for a crop, first add it under Crops > New cycle.'));

    // The choice the person made (read from the screen, because the saved values below replace it)
    const picked = () => ({ cycleId: F.cycleId.el.value, farmId: F.farmId.el.value, fieldId: F.fieldId.el.value });
    const resolve = (input) => {
      const pick = picked();
      const general = pick.cycleId === NO_CROP;
      const c = d.m.cycles.get(pick.cycleId);
      const out = {};
      if (c) Object.assign(out, { cycleId: c.id, farmId: c.farmId, fieldId: c.fieldId });
      else if (general) Object.assign(out, { cycleId: '', farmId: pick.farmId, fieldId: pick.fieldId });
      else Object.assign(out, { cycleId: '', farmId: '', fieldId: '' });
      out.title = input.activityChoice === OTHER ? input.title : input.activityChoice;
      out.repeatEvery = input.repeat === 'interval' ? input.repeatEvery : '';
      out.customDates = input.repeat === 'custom' ? extraDates.filter(Boolean) : [];
      out.status = existing ? existing.status : 'pending';
      out.description = existing ? existing.description : '';
      if (existing && finished) { out.repeat = existing.repeat; out.repeatEvery = existing.repeatEvery; out.customDates = existing.customDates || []; }
      return out;
    };
    const tz = d.settings.defaultTimezone;
    wrap.appendChild(formPage({
      F, fields, saveText: existing ? 'Save changes' : 'Save activity', cancelHref: backHref,
      validate: (input) => {
        const inp = Object.assign({}, input, resolve(input));
        const res = O.validate('tasks', inp, { strictFuture: true, timeZone: tz });
        const errors = Object.assign({}, res.errors);
        const chosen = picked().cycleId;
        if (!chosen) errors.cycleId = 'Choose the crop or production cycle, or "General farm work".';
        if (errors.title && input.activityChoice !== OTHER) { errors.activityChoice = 'Choose the activity.'; delete errors.title; }
        if (input.activityChoice === '') errors.activityChoice = 'Choose the activity.';
        if (chosen && !d.m.cycles.get(chosen) && chosen !== NO_CROP) errors.cycleId = 'This production cycle no longer exists.';
        if (errors.farmId && chosen !== NO_CROP) delete errors.farmId;
        return { ok: Object.keys(errors).length === 0, errors, value: res.value };
      },
      extra: () => {
        const input = {};
        Object.keys(F).forEach((k) => { input[k] = F[k].el.value; });
        return resolve(input);
      },
      async save(input) {
        let rec;
        if (existing) {
          rec = (await O.update('tasks', id, input, { timeZone: tz })).record;
        } else {
          rec = await O.create('tasks', input, { timeZone: tz });
          const c = d.m.cycles.get(input.cycleId);
          if (c && F.activityChoice.el.value === OTHER && addToList.checked) {
            try {
              const list = O.activityListFor(d, c).items;
              if (!list.some((n) => n.toLowerCase() === rec.title.toLowerCase())) await O.saveActivityList({ cycleId: c.id }, list.concat([rec.title]));
            } catch (e) { /* the activity itself is saved; the list can be edited later */ }
          }
          if (picker && picker.files().length) {
            toast('Adding photographs…');
            const res = await OU.addFiles('tasks', rec.id, picker.files());
            if (res.problems.length) toast('Saved, but a photograph was not added: ' + res.problems[0], 'error');
          }
        }
        return rec;
      },
      savedText: existing ? 'Activity updated.' : 'Activity saved.',
      afterHref: (rec) => (existing ? '#/ops/task/' + rec.id : '#/activities'),
    }));
    return wrap;
  }

  /* ================================================================== */
  /* Activity list of a cycle or crop                                    */
  /* ================================================================== */

  async function viewList(kind, id) {
    const d = await load();
    const cycle = kind === 'cycle' ? d.m.cycles.get(id) : null;
    const crop = kind === 'cycle' ? (cycle ? d.m.crops.get(cycle.cropId) : null) : d.m.crops.get(id);
    if (!crop || (kind === 'cycle' && !cycle)) return notFoundView(kind === 'cycle' ? 'production cycle' : 'crop');
    const info = kind === 'cycle' ? O.activityListFor(d, cycle) : O.activityListFor(d, null, crop.id);
    const back = kind === 'cycle' ? '#/activities/new/cycle/' + cycle.id : '#/activities';
    const inputs = [];
    const box = h('div', { class: 'stack-tight' });
    const err = h('p', { class: 'field-error', role: 'alert', hidden: true });
    const addRow = (value) => {
      const inp = h('input', { type: 'text', maxlength: O.LIST_NAME_MAX, value: value || '', 'aria-label': 'Activity name', autocomplete: 'off', class: 'list-input' });
      const rowEl = h('div', { class: 'date-row' }, inp, button('Remove', 'btn btn-secondary btn-small', () => {
        const i = inputs.indexOf(inp);
        if (i !== -1) inputs.splice(i, 1);
        rowEl.remove();
      }, 'trash'));
      inputs.push(inp);
      box.appendChild(rowEl);
      return inp;
    };
    info.items.forEach((n) => addRow(n));
    const values = () => inputs.map((i) => i.value);
    const sourceText = {
      cycle: 'This is your own list for this cycle.',
      crop: 'This is the template you saved for ' + crop.name + '.',
      starter: 'This is a starting list for ' + crop.name + '. It is only a suggestion: change it however your crop needs.',
      general: 'This is a short general starting list. ' + crop.name + ' may need different work: change it however your crop needs.',
    }[info.source];

    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb(back, kind === 'cycle' ? 'Add activity' : 'Daily activities'));
    wrap.appendChild(pageHead('Activity list', kind === 'cycle' ? cycle.name + ' · ' + crop.name : crop.name + ' template'));
    wrap.appendChild(notice('info', '', sourceText + ' These are names to choose from, not a compulsory schedule.'));
    wrap.appendChild(h('section', { class: 'card' }, box, err,
      h('div', { class: 'actions' },
        button('Add an activity', 'btn btn-secondary', () => { addRow('').focus(); }, 'plus'),
        button('Save list', 'btn btn-primary', async () => {
          try {
            await O.saveActivityList(kind === 'cycle' ? { cycleId: cycle.id } : { cropId: crop.id }, values());
            toast('Activity list saved.');
            UI.render();
          } catch (e) {
            err.hidden = false;
            err.textContent = e instanceof AMA.ValidationError ? Object.values(e.errors)[0] : friendlyError(e);
          }
        }, 'check'))));
    const extras = [];
    if (kind === 'cycle') {
      extras.push(button('Use this list for future ' + crop.name + ' cycles', 'btn btn-secondary', async () => {
        try {
          await O.saveActivityList({ cropId: crop.id }, values());
          toast('Saved as the ' + crop.name + ' template. New ' + crop.name + ' cycles start from it.');
        } catch (e) { toast(e instanceof AMA.ValidationError ? Object.values(e.errors)[0] : friendlyError(e), 'error'); }
      }, 'copy'));
      extras.push(link('#/activities/list/crop/' + crop.id, 'Edit the ' + crop.name + ' template', 'btn btn-secondary btn-small', 'edit'));
    }
    if (info.source === 'cycle' || info.source === 'crop') {
      extras.push(button('Go back to the starting list', 'btn btn-secondary btn-small', async () => {
        const ok = await confirmDialog({ title: 'Reset this list?', message: ['The list goes back to ' + (kind === 'cycle' ? 'the ' + crop.name + ' template or the starting list' : 'the starting list') + '. Activities you already scheduled are not changed.'], confirmText: 'Reset list' });
        if (!ok) return;
        try { await O.resetActivityList(kind === 'cycle' ? { cycleId: cycle.id } : { cropId: crop.id }); toast('List reset.'); UI.render(); } catch (e) { toast(friendlyError(e), 'error'); }
      }, 'restore'));
    }
    if (extras.length) wrap.appendChild(h('section', { class: 'card' }, h('div', { class: 'stack-tight' }, extras)));
    return wrap;
  }

  /* ================================================================== */
  /* History                                                             */
  /* ================================================================== */

  async function viewHistory() {
    const d = await load();
    const f = histFilters;
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(crumb('#/activities', 'Daily activities'));
    wrap.appendChild(pageHead('Activity history', 'Everything scheduled and completed'));
    const info = (t) => cardInfo(t, d);
    const statusOf = (t) => O.taskState(t, d.today) === 'pending' || O.taskState(t, d.today) === 'in_progress' ? 'pending' : O.taskState(t, d.today);
    const effective = (t) => (t.status === 'completed' && t.completedAt ? O.ymdInZone(t.completedAt, d.settings.defaultTimezone) : t.dueDate);
    let items = d.tasks.filter((t) => !t.archivedAt);
    const all = items.length;
    items = items.filter((t) => {
      const i = info(t);
      return (!f.cropId || (i.crop && i.crop.id === f.cropId)) && (!f.fieldId || (i.field && i.field.id === f.fieldId)) &&
        (!f.status || statusOf(t) === f.status) && (!f.from || effective(t) >= f.from) && (!f.to || effective(t) <= f.to);
    }).sort((a, b) => { const x = effective(a); const y = effective(b); return x < y ? 1 : x > y ? -1 : a.createdAt < b.createdAt ? 1 : -1; });

    const sel = (key, label, opts) => {
      const c = formControl({ name: 'hf-' + key, label, type: 'select', options: opts }, f[key] || '');
      c.el.addEventListener('change', () => { f[key] = c.el.value; histLimit = 30; UI.render(); });
      return c.wrap;
    };
    const dt = (key, label) => {
      const c = formControl({ name: 'hf-' + key, label, type: 'date' }, f[key] || '');
      c.el.addEventListener('change', () => { f[key] = c.el.value; histLimit = 30; UI.render(); });
      return c.wrap;
    };
    const active = ['cropId', 'fieldId', 'status', 'from', 'to'].some((k) => f[k]);
    const filterBox = h('details', { class: 'details', open: active || histOpen }, h('summary', { text: active ? 'Filters (on)' : 'Filters' }),
      h('div', { class: 'stack-tight' },
        sel('cropId', 'Crop', [['', 'All crops']].concat(d.crops.slice().sort(byName).map((c) => [c.id, c.name]))),
        sel('fieldId', 'Field', [['', 'All fields']].concat(d.fields.slice().sort(byName).map((x) => [x.id, x.name]))),
        sel('status', 'Status', [['', 'Any status'], ['completed', 'Completed'], ['pending', 'Not done yet'], ['overdue', 'Overdue'], ['cancelled', 'Cancelled']]),
        h('div', { class: 'grid-2' }, dt('from', 'From'), dt('to', 'To')),
        button('Clear filters', 'btn btn-secondary btn-small', () => { histFilters = {}; histLimit = 30; UI.render(); })));
    filterBox.addEventListener('toggle', () => { histOpen = filterBox.open; });
    wrap.appendChild(filterBox);

    if (!all) {
      wrap.appendChild(h('section', { class: 'card empty' }, h('div', { class: 'empty-icon' }, icon('task')),
        h('h2', { class: 'card-title', text: 'No activities yet' }), h('p', { class: 'muted', text: 'Activities you schedule and complete will be listed here.' }), addButton()));
      return wrap;
    }
    wrap.appendChild(h('p', { class: 'small muted', text: items.length === all ? plural(all, 'activity', 'activities') : items.length + ' of ' + all + ' activities match the filters.' }));
    const shown = items.slice(0, histLimit);
    wrap.appendChild(h('ul', { class: 'list' }, shown.map((t) => {
      const i = info(t);
      const moved = t.originalDueDate && t.originalDueDate !== t.dueDate;
      return h('li', null, h('a', { class: 'row', href: '#/ops/task/' + t.id },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title', text: t.title }),
          h('div', { class: 'small muted', text: [i.cropLine, i.placeLine].filter(Boolean).join(' · ') }),
          h('div', { class: 'small muted', text: 'Scheduled: ' + fmtYmd(t.dueDate) + (moved ? ' (moved from ' + fmtYmd(t.originalDueDate) + ')' : '') }),
          t.status === 'completed' && t.completedAt ? h('div', { class: 'small', text: 'Completed: ' + UI.fmtDate(t.completedAt, true) }) : null,
          h('div', { class: 'chips' }, statusChip(t, d.today), O.isRepeating(t) ? h('span', { class: 'chip', text: O.repeatText(t).replace(/ \(.*\)$/, '') }) : null)),
        icon('chevron', 'row-chevron')));
    })));
    if (items.length > shown.length) wrap.appendChild(button('Show more (' + (items.length - shown.length) + ' left)', 'btn btn-secondary', () => { histLimit += 30; UI.render(); }));
    return wrap;
  }

  /* ================================================================== */
  /* Routes                                                              */
  /* ================================================================== */

  const rx = (p) => new RegExp('^' + p + '$', 'i');
  UI.addRoutes([
    [rx('/activities/?'), 'dashboard', 'dailyHome'],
    [rx('/activities/new(?:/(farm|field|cycle)/' + UUID + ')?/?'), 'dashboard', 'dailyNew'],
    [rx('/activities/history/?'), 'dashboard', 'dailyHistory'],
    [rx('/activities/list/(cycle|crop)/' + UUID + '/?'), 'dashboard', 'dailyList'],
  ], {
    dailyHome: viewDashboard,
    dailyNew: (r) => viewForm(null, r.match[1] ? { type: r.match[1].toLowerCase(), id: r.match[2] } : null),
    dailyHistory: viewHistory,
    dailyList: (r) => viewList(r.match[1].toLowerCase(), r.match[2]),
  });

  AMA.dailyUi = {
    homeCard,
    taskForm: (id, ctx) => viewForm(id, ctx),
    completeActivity,
    rescheduleFlow,
    cancelFlow,
    statusChip,
    dayLabel,
  };
})(window);
