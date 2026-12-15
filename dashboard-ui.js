/*!
 * AMA FarmTech Offline - dashboard-ui.js (version 1.4.0: Home dashboard, More menu and module screens)
 * Ama Farms Ltd
 *
 * - The Home dashboard: six sections (My Farm, Crops & production, Tasks & activities, Finance, Harvest, Sales).
 *   It only SUMMARISES and LINKS. Every figure is worked out from the records already on the phone.
 * - The header menu button, its red overdue badge and the More menu.
 * - Storage Management, Archived Records, Activity Templates, Reports and About screens.
 * - The Harvests, Finance and Sales destinations. Those modules do not exist yet, so they show an honest
 *   "not available yet" state with no figures. A future module plugs in with AMA.dashboard.registerModule().
 *
 * Nothing is stored here and no database change is needed. All text is placed with textContent (never innerHTML).
 * No network access. No external libraries.
 * Loads last (after daily-ui.js). If this file is missing, app.js shows a short fallback page.
 */
(function (global) {
  'use strict';

  const AMA = global.AMA;
  if (!AMA || !AMA.ui || !AMA.ops || !AMA.crops || !AMA.cropsUi || !AMA.cropsUi.helpers || !AMA.opsUi || !AMA.dailyUi) return;

  const UI = AMA.ui;
  const O = AMA.ops;
  const C = AMA.crops;
  const units = AMA.units;
  const db = AMA.db;
  const HP = AMA.cropsUi.helpers;
  const DU = AMA.dailyUi;
  const h = UI.h;
  const icon = UI.icon;
  const link = UI.link;
  const button = UI.button;
  const plural = UI.plural;
  const notice = UI.notice;
  const pageHead = UI.pageHead;
  const kvList = UI.kvList;
  const formControl = UI.formControl;
  const { fmtYmd } = HP;
  const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

  Object.assign(UI.ICONS, {
    inventory: 'M3 8l9-4 9 4v9l-9 4-9-4zM3 8l9 4 9-4M12 12v9',
    cart: 'M3 4h2.5l2 11h10l2-8H7M9.5 19.5h.01M17 19.5h.01',
    truck: 'M2 6h11v9H2zM13 9h4l3 3v3h-7zM6 18.5h.01M17 18.5h.01',
    receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
    harvest: 'M3.5 10h17l-1.7 9.5H5.2zM8 10l2.5-5.5M16 10l-2.5-5.5M8 14.5h8',
    finance: 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6.5 12h.01M17.5 12h.01',
    sales: 'M3 4h2.5l2 11h10.5l2-8H6.5M9.5 19.5h.01M17 19.5h.01',
    report: 'M5 3h10l4 4v14H5zM14 3v5h5M8 13h8M8 17h5',
  });

  const MENU_ICON = 'M4 7h16M4 12h16M4 17h16';
  const CLOSE_ICON = 'M6 6l12 12M18 6 6 18';

  /* ================================================================== */
  /* Periods (This week ... All time). Used by Reports and by future modules */
  /* ================================================================== */

  const PERIODS = [['week', 'This week'], ['month', 'This month'], ['quarter', 'This quarter'], ['year', 'This year'], ['all', 'All time']];
  const pad2 = (n) => (n < 10 ? '0' : '') + n;

  /** { key, label, from, to } as YYYY-MM-DD strings (from/to are empty for "all"). Weeks run Monday to Sunday. */
  function periodRange(key, today) {
    const y = Number(today.slice(0, 4));
    const m = Number(today.slice(5, 7));
    const label = (PERIODS.find((p) => p[0] === key) || PERIODS[1])[1];
    if (key === 'week') {
      const dow = new Date(today + 'T00:00:00Z').getUTCDay();
      const from = C.addDays(today, -((dow + 6) % 7));
      return { key, label, from, to: C.addDays(from, 6) };
    }
    if (key === 'quarter') {
      const q = Math.floor((m - 1) / 3);
      const startM = q * 3 + 1;
      const endM = startM + 2;
      return { key, label, from: y + '-' + pad2(startM) + '-01', to: y + '-' + pad2(endM) + '-' + pad2(new Date(Date.UTC(y, endM, 0)).getUTCDate()) };
    }
    if (key === 'year') return { key, label, from: y + '-01-01', to: y + '-12-31' };
    if (key === 'all') return { key, label, from: '', to: '' };
    return { key: 'month', label: 'This month', from: y + '-' + pad2(m) + '-01', to: y + '-' + pad2(m) + '-' + pad2(new Date(Date.UTC(y, m, 0)).getUTCDate()) };
  }

  const rangeText = (r) => (r.from ? fmtYmd(r.from, { year: undefined }) + ' to ' + fmtYmd(r.to) : 'every date on record');
  const inRange = (r, ymd) => !!ymd && (!r.from || ymd >= r.from) && (!r.to || ymd <= r.to);

  /* ================================================================== */
  /* Future modules                                                      */
  /* ================================================================== */

  const MODULES = {
    harvests: {
      key: 'harvests', route: '#/harvests', icon: 'harvest', page: 'Harvests', home: 'Harvest overview',
      homeText: 'Harvest recording is not part of this version, so no harvest quantities are shown and none have been estimated.',
      intro: 'Harvest recording is not available yet.',
      future: ['Total harvested quantity for a period, in kilograms, tonnes, crates or pieces', 'How many crops were harvested', 'The latest harvest records'],
    },
    finance: {
      key: 'finance', route: '#/finance', icon: 'finance', page: 'Finance', home: 'Financial overview',
      homeText: 'Financial module not yet available. No income, expenses or balances are shown, and none have been invented.',
      intro: 'The Finance module is not available yet.',
      future: ['Total income and total expenses for a week, month, quarter, year or all time', 'Net operating result = recorded income minus recorded expenses (this is not audited profit)', 'Amounts in UGX by default'],
    },
    sales: {
      key: 'sales', route: '#/sales', icon: 'sales', page: 'Sales', home: 'Sales overview',
      homeText: 'Sales management is not part of this version, so no sales figures or transactions are shown.',
      intro: 'Sales management is not available yet.',
      future: ['Total sales revenue and the quantity sold', 'The number of sales transactions', 'Payments customers still owe you'],
    },
  };
  const providers = {};
  const homeSections = [];
  let homePeriod = 'month';

  AMA.dashboard = {
    PERIODS,
    periodRange,
    /**
     * A future module calls this once. impl = { homeCard(ctx), view(ctx), reportCard(ctx) } where ctx =
     * { period, range, today, settings } and each function returns a DOM node (or a promise of one).
     * Until then the Home card and the destination show the honest "not available yet" state.
     */
    registerModule(key, impl) {
      if (!MODULES[key]) throw new Error('Unknown module: ' + key);
      providers[key] = impl || {};
    },
    isAvailable: (key) => !!providers[key],
    /**
     * Adds a small section to Home, after Tasks & activities. fn(ctx) returns a DOM node, or null when there is nothing worth showing.
     * Used by Phase 4 for low-stock and expiry alerts. A section that fails never breaks the page.
     */
    registerHomeSection(label, fn) {
      homeSections.push({ label, fn });
    },
  };

  /* ================================================================== */
  /* Data                                                                */
  /* ================================================================== */

  async function load() {
    const settings = await UI.refreshSettings();
    const d = await O.loadAll();
    d.settings = settings;
    d.today = C.todayYmd(settings.defaultTimezone);
    d.m = O.maps(d);
    d.m.varieties = new Map(d.varieties.map((x) => [x.id, x]));
    return d;
  }

  const ctxOf = (d) => ({ period: homePeriod, range: periodRange(homePeriod, d.today), today: d.today, settings: d.settings });

  /** Number of open activities whose date has passed. Same rule as the Tasks & Activities screen. */
  async function overdueCount() {
    const settings = UI.getSettings();
    const tasks = await O.getAll('tasks');
    return O.dailySummary({ tasks }, C.todayYmd(settings.defaultTimezone), settings.defaultTimezone).overdue.length;
  }

  const fig = (value, label, cls) => h('div', { class: 'dash-fig' + (cls ? ' ' + cls : '') },
    h('div', { class: 'dash-fig-n', text: String(value) }), h('div', { class: 'dash-fig-l', text: label }));

  const titleRow = (iconName, title, extra) => h('div', { class: 'dash-title' }, icon(iconName), h('span', { text: title }), extra || null, icon('chevron', 'dash-go'));

  const naChip = () => h('span', { class: 'chip na-chip', text: 'Not available yet' });

  /* ================================================================== */
  /* Home: section A - My Farm                                           */
  /* ================================================================== */

  function welcomeCard() {
    return h('section', { class: 'card empty', id: 'dash-welcome' },
      h('div', { class: 'empty-icon' }, icon('farm')),
      h('h2', { class: 'card-title', text: 'Welcome. Let\'s register your first farm.' }),
      h('ol', { class: 'steps' },
        h('li', null, h('strong', { text: 'Create a farm' }), ' with its name and location.'),
        h('li', null, h('strong', { text: 'Add its fields' }), ' with their area and soil.'),
        h('li', null, h('strong', { text: 'Make an encrypted backup' }), ' from the menu (top right) so your records are safe.')),
      link('#/farm/new', 'Create first farm', 'btn btn-primary btn-block', 'plus'));
  }

  function farmSection(d) {
    const farms = d.farms; // farms cannot be archived in this app, so every farm is an active farm
    const fields = d.fields.filter((f) => f.status !== 'archived');
    const archivedFields = d.fields.length - fields.length;
    const sqm = units.sumSqm(fields.map((f) => f.areaSqm));
    const main = farms.find((f) => f.id === d.settings.primaryFarmId) || farms[0];
    const where = UI.locationLine(main);
    const head = h('a', { class: 'dash-link', href: '#/farm', 'aria-label': 'My Farm: open farm management' },
      titleRow('farm', 'My Farm'),
      farms.length === 1
        ? h('div', null, h('div', { class: 'dash-name', text: main.name }), where ? h('div', { class: 'dash-sub', text: where }) : null)
        : h('div', null, h('div', { class: 'dash-name', text: farms.length + ' farms' }), h('div', { class: 'dash-sub', text: 'Main farm: ' + main.name + (where ? ' · ' + where : '') })),
      h('div', { class: 'dash-figs' },
        fig(farms.length, farms.length === 1 ? 'Active farm' : 'Active farms'),
        fig(fields.length, fields.length === 1 ? 'Field' : 'Fields'),
        fig(fields.length ? units.group(units.fromSqm(sqm, 'acres', 2)) + ' ac' : '—', fields.length ? 'Land · ' + units.group(units.fromSqm(sqm, 'hectares', 2)) + ' ha' : 'No fields yet')));
    const card = h('section', { class: 'card', id: 'dash-farm', 'aria-label': 'My Farm' }, head);
    if (farms.length > 1) {
      card.appendChild(h('ul', { class: 'dash-rows' }, farms.slice().sort((a, b) => (a.id === main.id ? -1 : b.id === main.id ? 1 : byName(a, b))).slice(0, 3).map((f) => {
        const own = fields.filter((x) => x.farmId === f.id);
        const area = units.sumSqm(own.map((x) => x.areaSqm));
        return h('li', null, h('a', { class: 'dash-row', href: '#/farm/' + f.id },
          h('div', { class: 'dash-row-main' },
            h('div', { class: 'dash-row-title', text: f.name }),
            h('div', { class: 'small muted', text: [UI.locationLine(f), plural(own.length, 'field'), own.length ? units.group(units.fromSqm(area, 'acres', 2)) + ' ac' : ''].filter(Boolean).join(' · ') })),
          icon('chevron', 'row-chevron')));
      })));
      if (farms.length > 3) card.appendChild(link('#/farm', '+ ' + (farms.length - 3) + ' more', 'dash-more', 'chevron'));
    }
    if (archivedFields) card.appendChild(h('p', { class: 'small muted', text: plural(archivedFields, 'archived field') + ' not counted.' }));
    return card;
  }

  /* ================================================================== */
  /* Home: section B - Crops & production                                */
  /* ================================================================== */

  const STAGE_RANK = { harvesting: 0, growing: 1, planted: 2, nursery: 3, land_preparation: 4, planned: 5 };

  function latestObservation(cycleId, d) {
    let best = null;
    d.growth.forEach((g) => {
      if (g.cycleId !== cycleId || g.archivedAt) return;
      if (!best || g.date > best.date || (g.date === best.date && g.createdAt > best.createdAt)) best = g;
    });
    return best;
  }

  function cycleRow(c, d, multiFarm) {
    const crop = d.m.crops.get(c.cropId);
    const variety = c.varietyId ? d.m.varieties.get(c.varietyId) : null;
    const field = d.m.fields.get(c.fieldId);
    const farm = d.m.farms.get(c.farmId);
    const obs = latestObservation(c.id, d);
    const dates = [];
    if (c.actualPlantingDate) dates.push('Planted: ' + fmtYmd(c.actualPlantingDate));
    else if (c.plannedPlantingDate) dates.push('Planting planned: ' + fmtYmd(c.plannedPlantingDate) + (c.plannedPlantingDate < d.today ? ' (date passed)' : ''));
    if (c.plannedHarvestStart) dates.push('Expected harvest: ' + fmtYmd(c.plannedHarvestStart));
    return h('li', null, h('a', { class: 'dash-row', href: '#/crops/cycle/' + c.id },
      h('div', { class: 'dash-row-main' },
        h('div', { class: 'dash-row-title', text: (crop ? crop.name : 'Crop') + (variety ? ' · ' + variety.name : '') }),
        h('div', { class: 'small muted', text: [multiFarm && farm && farm.name, field && field.name].filter(Boolean).join(' · ') || 'No field' }),
        h('div', { class: 'chips' }, h('span', { class: 'chip cs-' + c.status, text: C.optionLabel('status', c.status) })),
        obs ? h('div', { class: 'small', text: 'Growth stage: ' + obs.stage + ' (seen ' + fmtYmd(obs.date) + ')' }) : null,
        dates.length ? h('div', { class: 'small muted', text: dates.join(' · ') }) : null),
      icon('chevron', 'row-chevron')));
  }

  function cropsSection(d) {
    const sum = C.summarise(d, d.today);
    const active = d.cycles.filter(C.isActive).sort((a, b) => (STAGE_RANK[a.status] - STAGE_RANK[b.status]) ||
      ((a.actualPlantingDate || a.plannedPlantingDate || '9999') < (b.actualPlantingDate || b.plannedPlantingDate || '9999') ? -1 : 1));
    const card = h('section', { class: 'card', id: 'dash-crops', 'aria-label': 'Crops and production' });
    card.appendChild(h('a', { class: 'dash-link', href: '#/crops', 'aria-label': 'Crops and production: open crop production management' },
      titleRow('crops', 'Crops & production'),
      h('div', { class: 'dash-figs' },
        fig(sum.activeCycles, sum.activeCycles === 1 ? 'Active cycle' : 'Active cycles'),
        fig(sum.cropsInProduction, 'Crops cultivated'),
        fig(sum.harvesting.length, 'Harvesting now'))));
    // Existing safety signals, kept visible: crop health follow-ups and fields with more crops than area
    const alerts = O.summarise(d, {}, d.today).alerts;
    if (alerts.length) card.appendChild(h('a', { class: 'dash-note dash-note-red', href: '#/ops' }, icon('alert'), h('span', { text: plural(alerts.length, 'crop health alert') + ' to follow up' })));
    if (C.allocationProblems(d.cycles, d.fields).size) card.appendChild(h('a', { class: 'dash-note', href: '#/crops' }, icon('warn'), h('span', { text: 'Some crops use more area than their field has' })));
    if (!active.length) {
      const ready = d.crops.length && d.fields.length;
      card.appendChild(h('p', { class: 'muted', text: d.cycles.length ? 'No active production cycles right now.' : 'No production cycles yet.' }));
      card.appendChild(link(ready ? '#/crops/cycle/new' : '#/crops', ready ? 'Plan a production cycle' : 'Open crop production', 'btn btn-secondary', ready ? 'plus' : 'crops'));
      return card;
    }
    const multi = d.farms.length > 1;
    card.appendChild(h('ul', { class: 'dash-rows' }, active.slice(0, 4).map((c) => cycleRow(c, d, multi))));
    card.appendChild(link('#/crops/cycles', active.length > 4 ? 'See all ' + active.length + ' active cycles' : 'All production cycles', 'dash-more', 'chevron'));
    return card;
  }

  /* ================================================================== */
  /* Home: section C - Tasks & activities                                */
  /* ================================================================== */

  function nextActivityRow(t, d, multiFarm) {
    const info = DU.cardInfo(t, d);
    const days = Math.round((Date.parse(d.today + 'T00:00:00Z') - Date.parse(t.dueDate + 'T00:00:00Z')) / 86400000);
    const overdue = t.dueDate < d.today;
    return h('li', null, h('a', { class: 'dash-row', href: '#/ops/task/' + t.id },
      h('div', { class: 'dash-row-main' },
        h('div', { class: 'dash-row-title', text: t.title }),
        h('div', { class: 'small muted', text: [info.cropLine, multiFarm && info.farm && info.farm.name, info.field && info.field.name].filter(Boolean).join(' · ') }),
        h('div', { class: 'chips' },
          overdue ? h('span', { class: 'chip ts-overdue' }, icon('alert'), 'Overdue · ' + plural(days, 'day')) : h('span', { class: 'chip ts-upcoming', text: DU.dayLabel(t.dueDate, d.today) }),
          t.status === 'in_progress' ? h('span', { class: 'chip ts-in_progress', text: 'In progress' }) : h('span', { class: 'chip ts-pending', text: 'Pending' }))),
      icon('chevron', 'row-chevron')));
  }

  function tasksSection(d) {
    const s = O.dailySummary(d, d.today, d.settings.defaultTimezone);
    const pending = s.today.length + s.upcoming.length + s.overdue.length; // every open activity, overdue ones included
    const od = s.overdue.length;
    const tile = (href, n, label, cls) => h('a', { class: 'dash-tile' + (cls ? ' ' + cls : ''), href, 'aria-label': label + ': ' + n },
      h('span', { class: 'dash-tile-n', text: String(n) }), h('span', { class: 'dash-tile-l', text: label }));
    const card = h('section', { class: 'card', id: 'dash-tasks', 'aria-label': 'Tasks and activities' });
    card.appendChild(h('a', { class: 'dash-link', href: '#/activities', 'aria-label': 'Tasks and activities: open Tasks & Activities' }, titleRow('task', 'Tasks & activities')));
    card.appendChild(h('div', { class: 'dash-tasks', role: 'group', 'aria-label': 'Activity counts' },
      tile('#/activities/today', s.today.length, 'Today'),
      tile('#/activities/upcoming', s.upcoming.length, 'Upcoming'),
      tile('#/activities/history/open', pending, 'Pending'),
      tile('#/activities/overdue', od, 'Overdue', od ? 'dash-tile-overdue' : '')));
    if (od) card.appendChild(h('a', { class: 'dash-note dash-note-red', href: '#/activities/overdue' }, icon('alert'), h('span', { text: plural(od, 'overdue activity', 'overdue activities') + ': complete, reschedule or cancel' })));
    const next = s.overdue.concat(s.today, s.upcoming).slice(0, 4);
    if (next.length) {
      card.appendChild(h('div', { class: 'dash-sectitle', text: 'Next activities' }));
      card.appendChild(h('ul', { class: 'dash-rows' }, next.map((t) => nextActivityRow(t, d, d.farms.length > 1))));
      if (pending > next.length) card.appendChild(link('#/activities/history/open', 'See all ' + pending + ' pending', 'dash-more', 'chevron'));
    } else {
      card.appendChild(h('p', { class: 'muted', text: 'No pending activities. Schedule the next one when you are ready.' }));
    }
    card.appendChild(link('#/activities/new', '+ Add activity', 'btn btn-primary btn-block', null));
    return card;
  }

  /* ================================================================== */
  /* Home: sections D, E, F - Finance, Harvest, Sales                    */
  /* ================================================================== */

  /** Expected harvests come from the dates typed on the production cycles. They are plans, not harvest records. */
  function expectedHarvests(d) {
    return d.cycles.filter((c) => C.isActive(c) && c.plannedHarvestStart)
      .map((c) => ({ cycle: c, start: c.plannedHarvestStart, end: c.expectedHarvestEnd || '', harvesting: c.status === 'harvesting' }))
      .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  }

  function harvestPlanRows(d, limit) {
    const list = expectedHarvests(d).slice(0, limit);
    return h('ul', { class: 'dash-rows' }, list.map((x) => {
      const crop = d.m.crops.get(x.cycle.cropId);
      const variety = x.cycle.varietyId ? d.m.varieties.get(x.cycle.varietyId) : null;
      const field = d.m.fields.get(x.cycle.fieldId);
      const passed = !x.harvesting && x.start < d.today;
      return h('li', null, h('a', { class: 'dash-row', href: '#/crops/cycle/' + x.cycle.id },
        h('div', { class: 'dash-row-main' },
          h('div', { class: 'dash-row-title', text: (crop ? crop.name : 'Crop') + (variety ? ' · ' + variety.name : '') }),
          h('div', { class: 'small muted', text: (field ? field.name + ' · ' : '') + (x.harvesting ? 'Harvesting now' : 'Expected from ' + fmtYmd(x.start) + (x.end ? ' to ' + fmtYmd(x.end) : '') + (passed ? ' (date passed)' : ''))})),
        icon('chevron', 'row-chevron')));
    }));
  }

  function unavailableCard(def, d, extra) {
    const card = h('section', { class: 'card dash-na', id: 'dash-' + def.key, 'aria-label': def.home });
    card.appendChild(h('a', { class: 'dash-link', href: def.route, 'aria-label': def.home + ': not available yet. Open ' + def.page },
      titleRow(def.icon, def.home),
      h('div', { class: 'chips' }, naChip()),
      h('p', { class: 'muted', text: def.homeText })));
    if (extra) card.appendChild(extra);
    return card;
  }

  async function moduleSection(key, d) {
    const def = MODULES[key];
    const p = providers[key];
    if (p && p.homeCard) {
      try { return await p.homeCard(ctxOf(d)); } catch (e) { return unavailableCard(def, d, notice('warn', 'This section could not be shown.', 'Open ' + def.page + ' directly.')); }
    }
    if (key === 'harvests') {
      const plans = expectedHarvests(d);
      if (plans.length) {
        return unavailableCard(def, d, h('div', { class: 'stack-tight' },
          h('div', { class: 'dash-sectitle', text: 'Expected harvests (from your production cycle dates)' }),
          harvestPlanRows(d, 3),
          plans.length > 3 ? link('#/harvests', 'See all ' + plans.length, 'dash-more', 'chevron') : null));
      }
    }
    return unavailableCard(def, d, null);
  }

  /* ================================================================== */
  /* Home                                                                */
  /* ================================================================== */

  function periodPicker(onChange) {
    const c = formControl({ name: 'home-period', label: 'Period for finance, harvest and sales', type: 'select', options: PERIODS }, homePeriod);
    c.el.addEventListener('change', () => { homePeriod = c.el.value; onChange(); });
    return c.wrap;
  }

  /** One section must never be able to break the page: if it fails, say so and carry on with the rest. */
  async function safely(label, fn) {
    try {
      return await fn();
    } catch (e) {
      return notice('warn', label + ' could not be shown.', 'Open it from the menu at the bottom of the screen. Your records are safe.');
    }
  }

  async function viewHome() {
    const d = await load();
    const wrap = h('div', { class: 'stack dash' });
    wrap.appendChild(pageHead('Home', 'Ama Farms Ltd · ' + fmtYmd(d.today, { weekday: 'long', month: 'long' })));
    if (!d.farms.length) {
      wrap.appendChild(welcomeCard());
    } else {
      wrap.appendChild(await safely('My Farm', () => farmSection(d)));
      wrap.appendChild(await safely('Crops & production', () => cropsSection(d)));
      wrap.appendChild(await safely('Tasks & activities', () => tasksSection(d)));
      for (const sec of homeSections) {
        const node = await safely(sec.label, () => sec.fn(ctxOf(d)));
        if (node) wrap.appendChild(node);
      }
    }
    if (Object.keys(providers).length) wrap.appendChild(periodPicker(() => UI.render()));
    wrap.appendChild(await safely('Financial overview', () => moduleSection('finance', d)));
    wrap.appendChild(await safely('Harvest overview', () => moduleSection('harvests', d)));
    wrap.appendChild(await safely('Sales overview', () => moduleSection('sales', d)));
    const ic = UI.installCard(true);
    if (ic) wrap.appendChild(ic);
    return wrap;
  }

  /* ================================================================== */
  /* Harvests, Finance, Sales destinations                               */
  /* ================================================================== */

  async function viewModule(key) {
    const def = MODULES[key];
    const p = providers[key];
    const d = await load();
    if (p && p.view) {
      try { return await p.view(ctxOf(d)); } catch (e) { /* fall through to the honest state below */ }
    }
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead(def.page, def.intro));
    wrap.appendChild(notice('info', 'Not available yet.', 'This version of AMA FarmTech does not include it. Nothing is shown here because nothing has been recorded: no figures are estimated or made up. Your other records are not affected.'));
    wrap.appendChild(h('section', { class: 'card dash-na' },
      h('h2', { class: 'card-title' }, icon(def.icon), 'What it will show'),
      h('ul', { class: 'bullets' }, def.future.map((t) => h('li', { text: t })))));
    if (key === 'harvests') {
      const plans = expectedHarvests(d);
      wrap.appendChild(h('section', { class: 'card' },
        h('h2', { class: 'card-title' }, icon('calendar'), 'Expected harvests'),
        h('p', { class: 'small muted', text: 'These come from the harvest dates you typed on your production cycles. They are plans, not harvest records.' }),
        plans.length ? harvestPlanRows(d, 12) : h('p', { class: 'muted', text: 'No expected harvest dates on your active production cycles yet. Add a "Planned harvest start" to a cycle.' }),
        link('#/crops/cycles', 'Open production cycles', 'btn btn-secondary', 'crops')));
    } else if (key === 'finance') {
      wrap.appendChild(notice('info', 'Costs typed on farm records.', 'Costs you entered on activities, irrigation, fertiliser or seed records stay on those records. They are not added up here, because they are not finance records.'));
    }
    wrap.appendChild(link('#/', 'Back to Home', 'btn btn-secondary', 'farm'));
    return wrap;
  }

  /* ================================================================== */
  /* More menu                                                           */
  /* ================================================================== */

  let backTo = '#/';
  const isMore = () => /^#\/more\/?$/.test(location.hash);
  function trackPath() {
    if (!isMore()) backTo = location.hash || '#/';
  }

  const MORE_ITEMS = [
    { key: 'tasks', title: 'Tasks & Activities', desc: 'Today, upcoming, pending, overdue and completed', href: '#/activities', icon: 'task' },
    { key: 'records', title: 'Records & History', desc: 'Search every farm, crop and field record', href: '#/records', icon: 'records' },
    { key: 'inventory', title: 'Inventory Management', desc: 'Stock, batches, low-stock and expiry alerts', href: '#/inventory', icon: 'inventory' },
    { key: 'procurement', title: 'Procurement', desc: 'Purchase orders, deliveries and purchase history', href: '#/procurement', icon: 'cart' },
    { key: 'suppliers', title: 'Suppliers', desc: 'Supplier details and what you owe them', href: '#/suppliers', icon: 'truck' },
    { key: 'backup', title: 'Backup & Restore', desc: 'Encrypted backup, restore and backup history', href: '#/backup', icon: 'backup' },
    { key: 'settings', title: 'Settings', desc: 'Farm defaults, currency, time zone, updates', href: '#/settings', icon: 'settings' },
    { key: 'storage', title: 'Storage Management', desc: 'Phone storage, database and data protection', href: '#/storage', icon: 'database' },
    { key: 'archived', title: 'Archived Records', desc: 'Archived and finished fields, crops and records', href: '#/archived', icon: 'archive' },
    { key: 'templates', title: 'Activity Templates', desc: 'Crop activity lists, activity types, schedules', href: '#/templates', icon: 'list' },
    { key: 'reports', title: 'Reports', desc: 'Summaries of farm activity and crop production', href: '#/reports', icon: 'report' },
    { key: 'about', title: 'About AMA FarmTech', desc: 'Version, app information, data protection', href: '#/about', icon: 'info' },
  ];

  async function viewMore() {
    let overdue = 0;
    let backup = null;
    try {
      overdue = await overdueCount();
      const [counts, st] = await Promise.all([db.getCounts(), db.getSettings()]);
      backup = UI.backupStatus(st, counts);
    } catch (e) { /* the menu itself must always open */ }
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('More', 'Records, backup, settings and tools',
      button('Close', 'btn btn-secondary btn-small', () => UI.goto(backTo), null, { 'aria-label': 'Close the More menu' })));
    wrap.appendChild(h('ul', { class: 'more-list', 'aria-label': 'More menu' }, MORE_ITEMS.map((it) => {
      let flag = null;
      if (it.key === 'tasks' && overdue) flag = h('span', { class: 'chip more-flag', text: overdue + ' overdue' });
      if (it.key === 'backup' && backup && backup.level === 'warn') flag = h('span', { class: 'chip more-flag-warn', text: 'Back up now' });
      return h('li', null, h('a', { class: 'more-item', href: it.href, 'data-more': it.key },
        h('span', { class: 'more-ico' }, icon(it.icon)),
        h('span', { class: 'more-text' }, h('span', { class: 'more-title', text: it.title }), h('span', { class: 'more-desc', text: it.desc }), flag ? h('span', { class: 'chips' }, flag) : null),
        icon('chevron', 'row-chevron')));
    })));
    wrap.appendChild(h('p', { class: 'small muted', text: AMA.APP_NAME + ' · version ' + AMA.APP_VERSION + ' · ' + AMA.BRAND }));
    return wrap;
  }

  /* ================================================================== */
  /* Storage Management                                                  */
  /* ================================================================== */

  async function viewStorage() {
    const [info, schema, counts] = await Promise.all([UI.storageInfo(), db.getSchemaInfo(), db.getCounts()]);
    const pt = UI.persistenceText(info);
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('Storage Management', 'What is stored on this phone and how to keep it safe'));
    const free = info.quota != null && info.usage != null ? Math.max(0, info.quota - info.usage) : null;
    wrap.appendChild(h('section', { class: 'card', id: 'storage-usage' },
      h('h2', { class: 'card-title' }, icon('database'), 'Storage on this phone'),
      kvList([
        ['Used by this app', info.usage != null ? UI.fmtBytes(info.usage) : 'Not reported by this browser'],
        ['Space Chrome allows', info.quota != null ? UI.fmtBytes(info.quota) : 'Not reported by this browser'],
        ['Estimated space left', free != null ? UI.fmtBytes(free) : 'Not reported by this browser'],
        ['Storage protection', h('span', { class: 'chip ' + (pt.kind === 'ok' ? 'chip-ok' : 'chip-warn'), text: pt.title })],
      ]),
      UI.usageBar(info),
      notice(pt.kind, '', pt.text),
      h('p', { class: 'small muted', text: 'Space figures are estimates from Chrome. Protection asks Chrome not to clear the data when the phone runs low on space. It does not protect against deleting site data, uninstalling Chrome, or a lost or damaged phone. Only backups kept outside the phone do.' }),
      info.supported && !info.persisted ? button('Ask Chrome to protect storage', 'btn btn-secondary', async () => {
        const ok = await UI.requestPersistence();
        UI.toast(ok ? 'Storage is now protected.' : 'Chrome did not grant protection. Installing the app and using it regularly can help.', ok ? null : 'error');
        UI.render();
      }, 'lock') : null));

    const ops = (counts.operations || 0) + (counts.irrigations || 0) + (counts.inspections || 0) + (counts.fertilisers || 0) + (counts.protections || 0) + (counts.growth || 0);
    wrap.appendChild(h('section', { class: 'card', id: 'storage-db' },
      h('h2', { class: 'card-title', text: 'Database' }),
      kvList([
        ['Database', schema.name],
        ['Version', String(schema.version) + ' (' + schema.stores.length + ' stores)'],
        ['Farms and fields', plural(counts.farms, 'farm') + ', ' + plural(counts.fields, 'field')],
        ['Crops', plural(counts.crops || 0, 'crop') + ', ' + plural(counts.varieties || 0, 'variety', 'varieties') + ', ' + plural(counts.cycles || 0, 'production cycle')],
        ['Scheduled activities', String(counts.tasks || 0)],
        ['Other farm records', String(ops)],
        ['Photographs', String(counts.photos || 0)],
        ['App activity log', plural(counts.activities || 0, 'entry', 'entries')],
      ]),
      counts.photos ? h('p', { class: 'small muted', text: 'Photographs use most of the space and make backup files bigger.' }) : null));

    wrap.appendChild(h('section', { class: 'card', id: 'storage-guidance' },
      h('h2', { class: 'card-title' }, icon('lock'), 'Protecting your information'),
      h('ul', { class: 'bullets' },
        h('li', { text: 'Make an encrypted backup regularly and keep a copy outside this phone (Google Drive, email to yourself, or another phone).' }),
        h('li', { text: 'Do not clear Chrome\'s site data and do not uninstall Chrome: that deletes the records on this phone.' }),
        h('li', { text: 'Records and photographs on the phone are not encrypted by the app. Use a screen lock. Only backup files are encrypted.' }),
        h('li', { text: 'Write your backup password down somewhere safe. It cannot be recovered.' }),
        h('li', { text: 'Never upload backup files, photographs or records to GitHub. The repository holds only the app files.' })),
      link('#/backup', 'Open Backup & Restore', 'btn btn-primary', 'backup')));
    return wrap;
  }

  /* ================================================================== */
  /* Archived Records                                                    */
  /* ================================================================== */

  function archRow(href, title, sub, chipNodes) {
    return h('li', null, h('a', { class: 'dash-row', href },
      h('div', { class: 'dash-row-main' }, h('div', { class: 'dash-row-title', text: title }), sub ? h('div', { class: 'small muted', text: sub }) : null,
        chipNodes && chipNodes.length ? h('div', { class: 'chips' }, chipNodes) : null),
      icon('chevron', 'row-chevron')));
  }

  async function viewArchived() {
    const d = await load();
    const farmName = (id) => (d.m.farms.get(id) || {}).name || '';
    const sections = [];
    const add = (title, rows, note) => { if (rows.length) sections.push({ title, rows, note }); };

    add('Archived fields', d.fields.filter((f) => f.status === 'archived').sort(byName)
      .map((f) => archRow('#/field/' + f.id, f.name, [farmName(f.farmId), UI.areaText(f)].filter(Boolean).join(' · '))));
    add('Archived crops', d.crops.filter((c) => c.archivedAt).sort(byName).map((c) => archRow('#/crops/crop/' + c.id, c.name, C.optionLabel('category', c.category))));
    add('Archived varieties', d.varieties.filter((v) => v.archivedAt).sort(byName).map((v) => archRow('#/crops/variety/' + v.id, v.name, (d.m.crops.get(v.cropId) || {}).name || '')));
    add('Completed, cancelled or archived production cycles',
      d.cycles.filter((c) => c.archivedAt || c.status === 'completed' || c.status === 'cancelled').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
        .map((c) => archRow('#/crops/cycle/' + c.id, c.name, [farmName(c.farmId), (d.m.fields.get(c.fieldId) || {}).name].filter(Boolean).join(' · '),
          [h('span', { class: 'chip cs-' + c.status, text: C.optionLabel('status', c.status) }), c.archivedAt ? h('span', { class: 'chip chip-archived', text: 'Archived' }) : null].filter(Boolean))));
    const hist = O.historyItems(d).filter((x) => x.archived);
    const histRows = (kinds) => hist.filter((x) => kinds(x.kind)).map((x) => archRow(x.route, x.title, [fmtYmd(x.date), x.where].filter(Boolean).join(' · '), [h('span', { class: 'chip', text: O.KIND_LABEL[x.kind] || 'Record' })]));
    add('Archived activities', histRows((k) => k === 'tasks'));
    add('Other archived farm records', histRows((k) => k !== 'tasks'));
    const setupArchived = d.workers.filter((x) => x.archivedAt).length + d.activityTypes.filter((x) => x.archivedAt).length;
    if (setupArchived) sections.push({ title: 'Workers and activity types', rows: [archRow('#/ops/setup', plural(setupArchived, 'archived item'), 'Open Setup to restore them')] });

    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('Archived Records', 'Hidden from daily use but never deleted. Open a record to restore it.'));
    wrap.appendChild(h('section', { class: 'card' },
      h('h2', { class: 'card-title', text: 'Farms' }),
      h('p', { class: 'muted', text: 'Farms cannot be archived in this version, so every farm you registered is active. A farm can only be deleted when it has no fields or records.' }),
      link('#/farm', 'Open My Farm', 'btn btn-secondary btn-small', 'farm')));
    if (!sections.length) {
      wrap.appendChild(h('section', { class: 'card empty' }, h('div', { class: 'empty-icon' }, icon('archive')),
        h('h2', { class: 'card-title', text: 'Nothing archived yet' }),
        h('p', { class: 'muted', text: 'When you archive a field, crop, variety, production cycle or record, or finish a production cycle, it is listed here.' })));
      return wrap;
    }
    sections.forEach((s) => wrap.appendChild(h('section', { class: 'card', 'data-archived': s.title },
      h('h2', { class: 'card-title', text: s.title + ' (' + s.rows.length + ')' }), h('ul', { class: 'dash-rows' }, s.rows))));
    return wrap;
  }

  /* ================================================================== */
  /* Activity Templates                                                  */
  /* ================================================================== */

  async function viewTemplates() {
    const d = await load();
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('Activity Templates', 'Reusable lists that make adding activities quick'));
    const crops = d.crops.filter((c) => !c.archivedAt).sort(byName);
    const lists = h('section', { class: 'card', id: 'tpl-crops' }, h('h2', { class: 'card-title' }, icon('list'), 'Crop activity lists'));
    lists.appendChild(h('p', { class: 'small muted', text: 'The list of activities offered when you add an activity for a crop. Tomato, cabbage and maize start with their own list; every other crop starts with a short general list. Change any list, or reset it.' }));
    if (!crops.length) lists.appendChild(h('p', { class: 'muted', text: 'Add a crop first. Its activity list will appear here.' }));
    else {
      lists.appendChild(h('ul', { class: 'dash-rows' }, crops.map((c) => {
        const l = O.activityListFor(d, null, c.id);
        const src = l.source === 'crop' ? 'your own list' : l.source === 'starter' ? 'starting list for ' + l.label : 'general starting list';
        return archRow('#/activities/list/crop/' + c.id, c.name, plural(l.items.length, 'activity', 'activities') + ' · ' + src);
      })));
    }
    lists.appendChild(link('#/crops/crop/new', 'Add a crop', 'btn btn-secondary btn-small', 'plus'));
    wrap.appendChild(lists);

    const types = d.activityTypes.filter((t) => !t.archivedAt);
    wrap.appendChild(h('section', { class: 'card', id: 'tpl-types' },
      h('h2', { class: 'card-title' }, icon('work'), 'Custom activity types'),
      h('p', { class: 'muted', text: types.length ? plural(types.length, 'activity type of your own', 'activity types of your own') + ': ' + types.slice().sort(byName).map((t) => t.name).slice(0, 6).join(', ') + (types.length > 6 ? '…' : '') : 'You have not added any activity types of your own. The standard ones are always available.' }),
      h('div', { class: 'quick-grid' },
        link('#/ops/type/new', 'Add activity type', 'btn btn-secondary btn-small', 'plus'),
        link('#/ops/setup', 'Edit types, workers, stages', 'btn btn-secondary btn-small', 'edit'))));

    wrap.appendChild(h('section', { class: 'card', id: 'tpl-schedules' },
      h('h2', { class: 'card-title' }, icon('calendar'), 'Repeating schedules'),
      h('p', { class: 'muted', text: 'Choose how an activity repeats (once, daily, weekly, every N days or on chosen dates) when you add it. Saved schedule templates are not available yet: each activity keeps its own schedule.' }),
      link('#/activities/new', '+ Add activity', 'btn btn-secondary btn-small', null)));
    return wrap;
  }

  /* ================================================================== */
  /* Reports                                                             */
  /* ================================================================== */

  let reportPeriod = 'month';

  function reportRow(label, value) {
    return h('tr', null, h('td', { text: label }), h('td', { class: 'num', text: String(value) }));
  }

  async function viewReports() {
    const d = await load();
    const tz = d.settings.defaultTimezone;
    const r = periodRange(reportPeriod, d.today);
    const live = (list) => list.filter((x) => !x.archivedAt);
    const inPeriod = (list) => live(list).filter((x) => inRange(r, x.date));
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('Reports', 'Summaries worked out from your saved records'));
    const per = formControl({ name: 'report-period', label: 'Period', type: 'select', options: PERIODS }, reportPeriod);
    per.el.addEventListener('change', () => { reportPeriod = per.el.value; UI.render(); });
    wrap.appendChild(per.wrap);
    wrap.appendChild(h('p', { class: 'small muted', text: r.label + ': ' + rangeText(r) }));

    // Farm activity report
    const tasks = live(d.tasks);
    const completed = tasks.filter((t) => t.status === 'completed' && t.completedAt && inRange(r, O.ymdInZone(t.completedAt, tz)));
    const open = tasks.filter((t) => t.status === 'pending' || t.status === 'in_progress');
    const hours = inPeriod(d.operations).reduce((n, x) => n + (Number(x.labourHours) || 0), 0);
    wrap.appendChild(h('section', { class: 'card', id: 'rep-activity' },
      h('h2', { class: 'card-title' }, icon('work'), 'Farm activity report'),
      h('table', { class: 'rep-table' }, h('tbody', null,
        reportRow('Scheduled activities completed', completed.length),
        reportRow('Scheduled activities still to do, due in this period', open.filter((t) => inRange(r, t.dueDate)).length),
        reportRow('Overdue today (all dates)', open.filter((t) => t.dueDate < d.today).length),
        reportRow('Farm activities recorded', inPeriod(d.operations).length),
        reportRow('Hours of labour recorded', Math.round(hours * 100) / 100),
        reportRow('Irrigation records', inPeriod(d.irrigations).length),
        reportRow('Crop health inspections', inPeriod(d.inspections).length),
        reportRow('Fertiliser records', inPeriod(d.fertilisers).length),
        reportRow('Crop protection records', inPeriod(d.protections).length),
        reportRow('Growth observations', inPeriod(d.growth).length)))));

    // Crop production report (a snapshot of every production cycle that is not archived)
    const cycles = live(d.cycles);
    const byCrop = new Map();
    cycles.forEach((c) => {
      const e = byCrop.get(c.cropId) || { n: 0, active: 0, sqm: [] };
      e.n++;
      if (C.isActive(c)) e.active++;
      e.sqm.push(c.areaSqm);
      byCrop.set(c.cropId, e);
    });
    const prod = h('section', { class: 'card', id: 'rep-production' }, h('h2', { class: 'card-title' }, icon('crops'), 'Crop production report'));
    if (!cycles.length) prod.appendChild(h('p', { class: 'muted', text: 'No production cycles yet.' }));
    else {
      prod.appendChild(h('p', { class: 'small muted', text: 'All production cycles that are not archived (not limited to the period).' }));
      const rows = Array.from(byCrop.entries()).map(([id, e]) => ({ name: (d.m.crops.get(id) || { name: 'Crop' }).name, e })).sort((a, b) => a.name.localeCompare(b.name));
      prod.appendChild(h('table', { class: 'rep-table' },
        h('thead', null, h('tr', null, h('th', { text: 'Crop' }), h('th', { class: 'num', text: 'Cycles' }), h('th', { class: 'num', text: 'Active' }), h('th', { class: 'num', text: 'Acres' }))),
        h('tbody', null, rows.map((x) => h('tr', null, h('td', { text: x.name }), h('td', { class: 'num', text: String(x.e.n) }), h('td', { class: 'num', text: String(x.e.active) }),
          h('td', { class: 'num', text: units.group(units.fromSqm(units.sumSqm(x.e.sqm), 'acres', 2)) }))))));
      prod.appendChild(h('p', { class: 'small muted', text: C.OPTIONS.status.map((s) => s[1] + ' ' + cycles.filter((c) => c.status === s[0]).length).join(' · ') }));
    }
    wrap.appendChild(prod);

    // Finance, harvest and sales reports: honest until those modules exist
    ['finance', 'harvests', 'sales'].forEach((key) => {
      const def = MODULES[key];
      const p = providers[key];
      const title = key === 'finance' ? 'Financial summary' : key === 'harvests' ? 'Harvest report' : 'Sales report';
      if (p && p.reportCard) {
        wrap.appendChild(h('div', { class: 'rep-module', 'data-module': key }, 'Loading…'));
        Promise.resolve().then(() => p.reportCard(ctxOf(d))).then((node) => {
          const slot = document.querySelector('.rep-module[data-module="' + key + '"]');
          if (slot && node) slot.replaceChildren(node);
        }).catch(() => {
          const slot = document.querySelector('.rep-module[data-module="' + key + '"]');
          if (slot) slot.replaceChildren(notice('warn', title + ' could not be shown.', ''));
        });
        return;
      }
      wrap.appendChild(h('section', { class: 'card dash-na', 'data-report': key },
        h('h2', { class: 'card-title' }, icon(def.icon), title, naChip()),
        h('p', { class: 'muted', text: key === 'finance' ? 'Financial module not yet available. No figures are shown.' : def.page + ' is not available yet. No figures are shown.' })));
    });
    wrap.appendChild(h('p', { class: 'small muted', text: 'Reports are shown on screen. Stock, purchase and expense reports can be saved as spreadsheet (CSV) files under Inventory, Reports and exports. Printing is not available yet.' }));
    return wrap;
  }

  /* ================================================================== */
  /* About                                                               */
  /* ================================================================== */

  async function viewAbout() {
    const [schema, counts, offline] = await Promise.all([db.getSchemaInfo(), db.getCounts(), UI.offlineStatus()]);
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(pageHead('About AMA FarmTech', AMA.BRAND));
    wrap.appendChild(h('section', { class: 'card', id: 'about-app' },
      h('h2', { class: 'card-title' }, icon('info'), 'The app'),
      kvList([
        ['App', AMA.APP_NAME], ['Brand', AMA.BRAND], ['Version', AMA.APP_VERSION],
        ['Database', schema.name + ' (version ' + schema.version + ')'],
        ['Records', plural(counts.farms, 'farm') + ', ' + plural(counts.fields, 'field') + ', ' + plural(counts.cycles || 0, 'production cycle')],
        ['Offline files', offline.text],
        ['Secure connection', window.isSecureContext ? 'Yes (https)' : 'No - offline use and encryption need https'],
      ]),
      h('p', { class: 'small muted', text: 'AMA FarmTech Offline keeps your farm records and photographs on this phone. It works without internet after the first load.' })));
    wrap.appendChild(h('section', { class: 'card', id: 'about-modules' },
      h('h2', { class: 'card-title', text: 'What is included' }),
      kvList([
        ['My Farm', h('span', { class: 'chip chip-ok', text: 'Included' })],
        ['Crops & production', h('span', { class: 'chip chip-ok', text: 'Included' })],
        ['Tasks & activities', h('span', { class: 'chip chip-ok', text: 'Included' })],
        ['Records, backup, reports', h('span', { class: 'chip chip-ok', text: 'Included' })],
        ['Harvests', naChip()], ['Finance', naChip()], ['Sales', naChip()],
      ])));
    wrap.appendChild(h('section', { class: 'card', id: 'about-protection' },
      h('h2', { class: 'card-title' }, icon('lock'), 'Data protection'),
      h('ul', { class: 'bullets' },
        h('li', { text: 'All records and photographs stay on this phone. There is no account, no cloud database and nothing is sent anywhere.' }),
        h('li', { text: 'Backup files are encrypted with your password (AES-256). Without the password nobody can open them, including us.' }),
        h('li', { text: 'GitHub Pages only hosts the app\'s files. Never upload records, backups or photographs there.' }),
        h('li', { text: 'Clearing Chrome\'s site data or losing the phone deletes the records, so keep backups outside the phone.' })),
      link('#/storage', 'Storage Management', 'btn btn-secondary btn-small', 'database')));
    return wrap;
  }

  /* ================================================================== */
  /* Header menu button and badge                                        */
  /* ================================================================== */

  async function refreshBadge() {
    const badge = document.getElementById('more-badge');
    const btn = document.getElementById('more-btn');
    if (!badge || !btn) return;
    let n = 0;
    try { n = await overdueCount(); } catch (e) { n = 0; }
    badge.hidden = n === 0;
    badge.textContent = n > 99 ? '99+' : String(n);
    const open = isMore();
    btn.setAttribute('aria-label', (open ? 'Close the More menu' : 'Open the More menu') + (n ? '. ' + plural(n, 'overdue activity', 'overdue activities') : ''));
  }

  function syncMenuButton() {
    const open = isMore();
    const path = document.getElementById('more-icon');
    if (path) path.setAttribute('d', open ? CLOSE_ICON : MENU_ICON);
    return open;
  }

  function setupMenuButton() {
    const btn = document.getElementById('more-btn');
    if (btn) {
      btn.addEventListener('click', (ev) => {
        if (isMore()) { ev.preventDefault(); UI.goto(backTo); }
      });
    }
    window.addEventListener('hashchange', trackPath);
    trackPath();
    UI.onRender(() => { syncMenuButton(); refreshBadge(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshBadge(); });
    // a new day can turn today's activities into overdue ones while the app stays open
    window.setInterval(() => { if (document.visibilityState === 'visible') refreshBadge(); }, 60000);
    syncMenuButton();
  }

  /* ================================================================== */
  /* Routes                                                              */
  /* ================================================================== */

  const rx = (p) => new RegExp('^' + p + '$', 'i');
  UI.addRoutes([
    [rx('/more/?'), 'more', 'more'],
    [rx('/storage/?'), 'more', 'storage'],
    [rx('/archived/?'), 'more', 'archived'],
    [rx('/templates/?'), 'more', 'templates'],
    [rx('/reports/?'), 'more', 'reports'],
    [rx('/about/?'), 'more', 'about'],
    [rx('/harvests/?'), 'harvests', 'harvests'],
    [rx('/finance/?'), 'finance', 'finance'],
    [rx('/sales/?'), 'sales', 'sales'],
  ], {
    dashboard: viewHome,
    more: viewMore,
    storage: viewStorage,
    archived: viewArchived,
    templates: viewTemplates,
    reports: viewReports,
    about: viewAbout,
    harvests: () => viewModule('harvests'),
    finance: () => viewModule('finance'),
    sales: () => viewModule('sales'),
  });

  setupMenuButton();
})(window);
