/*!
 * AMA FarmTech Offline - ops.js (Phase 3: farm operations and crop monitoring)
 * Ama Farms Ltd
 *
 * The data side of farm operations: tasks, workers, farm activities, irrigation,
 * crop inspections (scouting), fertiliser records, crop protection records,
 * growth observations, growth stages and photographs.
 * Option lists, validation, saving, reading, dashboard figures and history search.
 * No screens here (see ops-ui.js). No network access. No external libraries.
 * Nothing in this file recommends products, rates, schedules or diagnoses:
 * every agronomic value is typed in by the user.
 *
 * Exposed as AMA.ops. Loads after crops.js and before backup.js.
 */
(function (global) {
  'use strict';

  const AMA = global.AMA;
  const db = AMA.db;
  const U = AMA.util;
  const units = AMA.units;
  const V = AMA.validate;
  const C = AMA.crops;
  const r = db.r;
  const withTx = db.withTx;
  const STORE = db.STORE;
  const AppError = AMA.AppError;
  const ValidationError = AMA.ValidationError;
  const cleanText = V.cleanText;
  const checkLen = V.checkLen;
  const MAX = V.MAX;
  const isDate = C.H.isDate;
  const addDays = C.H.addDays;
  const todayYmd = C.H.todayYmd;

  /* ------------------------------------------------------------------ */
  /* Option lists (labels only; no agronomic advice)                     */
  /* ------------------------------------------------------------------ */

  const OPTIONS = {
    activityCategory: [
      ['land_preparation', 'Land preparation'],
      ['establishment', 'Nursery and planting'],
      ['crop_care', 'Crop care'],
      ['nutrition', 'Fertiliser and soil'],
      ['protection', 'Pests and diseases'],
      ['monitoring', 'Monitoring'],
      ['harvest', 'Harvest'],
      ['other', 'Other'],
    ],
    priority: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']],
    taskStatus: [['pending', 'Pending'], ['in_progress', 'In progress'], ['completed', 'Completed'], ['cancelled', 'Cancelled']],
    irrigationMethod: [
      ['', 'Not specified'],
      ['drip', 'Drip irrigation'],
      ['sprinkler', 'Sprinkler irrigation'],
      ['hose', 'Hose irrigation'],
      ['furrow', 'Furrow irrigation'],
      ['manual', 'Manual watering'],
      ['other', 'Other'],
    ],
    waterSource: [
      ['', 'Not specified'],
      ['river', 'River'],
      ['borehole', 'Borehole'],
      ['well', 'Well'],
      ['rainwater', 'Rainwater harvesting'],
      ['dam_pond', 'Dam or pond'],
      ['other', 'Other'],
    ],
    waterUnit: [['', 'Choose'], ['litres', 'Litres'], ['m3', 'Cubic metres']],
    energyUnit: [['', 'Choose'], ['fuel_litres', 'Litres of fuel'], ['kwh', 'kWh of electricity']],
    condition: [
      ['', 'Not recorded'],
      ['healthy', 'Healthy'],
      ['symptoms', 'Showing symptoms'],
      ['damaged', 'Damaged'],
      ['recovering', 'Recovering'],
      ['poor', 'Poor condition'],
    ],
    severity: [['', 'Not rated'], ['low', 'Low'], ['moderate', 'Moderate'], ['high', 'High'], ['critical', 'Critical']],
    fertiliserCategory: [
      ['manure', 'Organic manure'],
      ['compost', 'Compost'],
      ['npk', 'NPK fertiliser'],
      ['urea', 'Urea'],
      ['dap', 'DAP'],
      ['can', 'CAN'],
      ['foliar', 'Foliar fertiliser'],
      ['lime', 'Lime'],
      ['other', 'Other soil amendment'],
    ],
    applyUnit: [
      ['', 'Choose'],
      ['kg', 'Kilograms (kg)'],
      ['g', 'Grams (g)'],
      ['tonnes', 'Tonnes'],
      ['litres', 'Litres'],
      ['ml', 'Millilitres (ml)'],
      ['bags', 'Bags'],
      ['wheelbarrows', 'Wheelbarrows'],
    ],
    fertiliserMethod: [
      ['', 'Not specified'],
      ['broadcast', 'Broadcast (spread)'],
      ['band', 'Band or side dressing'],
      ['hole', 'Placed in the planting hole'],
      ['incorporated', 'Mixed into the soil'],
      ['fertigation', 'Through irrigation'],
      ['foliar', 'Sprayed on leaves'],
      ['other', 'Other'],
    ],
    protectionCategory: [
      ['insecticide', 'Insecticide'],
      ['fungicide', 'Fungicide'],
      ['herbicide', 'Herbicide'],
      ['biological', 'Biological control product'],
      ['other', 'Other crop protection product'],
    ],
    protectionUnit: [
      ['', 'Choose'],
      ['ml', 'Millilitres (ml)'],
      ['litres', 'Litres'],
      ['g', 'Grams (g)'],
      ['kg', 'Kilograms (kg)'],
      ['sachets', 'Sachets or packs'],
    ],
    protectionMethod: [
      ['', 'Not specified'],
      ['knapsack', 'Knapsack sprayer'],
      ['motorised', 'Motorised sprayer'],
      ['drench', 'Soil drench'],
      ['granules', 'Granules'],
      ['other', 'Other'],
    ],
    photoOwner: [['operations', 'Farm activity'], ['inspections', 'Crop inspection'], ['growth', 'Growth observation'], ['irrigations', 'Irrigation record']],
  };

  /** Built-in activity types: key -> [label, category]. */
  const BUILTIN_TYPES = [
    ['land_clearing', 'Land clearing', 'land_preparation'],
    ['land_preparation', 'Land preparation', 'land_preparation'],
    ['ploughing', 'Ploughing', 'land_preparation'],
    ['harrowing', 'Harrowing', 'land_preparation'],
    ['bed_preparation', 'Bed preparation', 'land_preparation'],
    ['nursery', 'Nursery establishment', 'establishment'],
    ['planting', 'Planting', 'establishment'],
    ['transplanting', 'Transplanting', 'establishment'],
    ['irrigation', 'Watering and irrigation', 'crop_care'],
    ['weeding', 'Weeding', 'crop_care'],
    ['mulching', 'Mulching', 'crop_care'],
    ['fertiliser', 'Fertiliser application', 'nutrition'],
    ['manure', 'Manure application', 'nutrition'],
    ['pruning', 'Pruning', 'crop_care'],
    ['staking', 'Staking', 'crop_care'],
    ['pest_disease', 'Pest and disease management', 'protection'],
    ['spraying', 'Spraying', 'protection'],
    ['soil_management', 'Soil management', 'nutrition'],
    ['inspection', 'Crop inspection', 'monitoring'],
    ['harvest_prep', 'Harvest preparation', 'harvest'],
    ['other', 'Other activity', 'other'],
  ];
  const BUILTIN = new Map(BUILTIN_TYPES.map((t) => [t[0], { key: t[0], label: t[1], category: t[2] }]));

  /** General growth stages offered when a crop has no stages of its own. They are suggestions only. */
  const GENERAL_STAGES = ['Nursery or germination', 'Establishment', 'Vegetative growth', 'Flowering', 'Fruit or grain development', 'Maturity', 'Harvesting'];
  /** Example tomato stages. Added to a crop only when the user taps "Add example stages". */
  const TOMATO_EXAMPLE_STAGES = ['Nursery', 'Transplant establishment', 'Vegetative growth', 'Flowering', 'Fruit setting', 'Fruit development', 'Ripening', 'Harvesting'];

  function optionLabel(list, value) {
    const hit = (OPTIONS[list] || []).find((o) => o[0] === value);
    return hit ? hit[1] : value || '';
  }

  /* ------------------------------------------------------------------ */
  /* Field readers                                                       */
  /* ------------------------------------------------------------------ */

  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const nameKey = (s) => s.toLowerCase();

  function readDecimal(errors, key, raw, label, min, max, dp, groups) {
    let s = cleanText(raw);
    if (s === '') return null;
    if (groups && /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    if (s.charAt(0) === '.') s = '0' + s;
    if (/^\d+\.$/.test(s)) s = s.slice(0, -1);
    const re = new RegExp('^\\d{1,12}(\\.\\d{1,' + dp + '})?$');
    if (!re.test(s)) {
      errors[key] = label + ': enter a number such as 2.5 (use a dot for decimals, no commas, up to ' + dp + ' decimal place' + (dp === 1 ? '' : 's') + ').';
      return null;
    }
    const n = Number(s);
    if (n < min || n > max) {
      errors[key] = label + ' must be between ' + units.group(String(min)) + ' and ' + units.group(String(max)) + '.';
      return null;
    }
    return n;
  }

  function readWhole(errors, key, raw, label, min, max) {
    let s = cleanText(raw);
    if (s === '') return null;
    if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
    if (!/^\d{1,10}$/.test(s)) {
      errors[key] = label + ': enter a whole number such as 25.';
      return null;
    }
    const n = Number(s);
    if (n < min || n > max) {
      errors[key] = label + ' must be between ' + units.group(String(min)) + ' and ' + units.group(String(max)) + '.';
      return null;
    }
    return n;
  }

  function readUuid(errors, key, raw, message, optional) {
    const s = typeof raw === 'string' ? raw : '';
    if (optional && s === '') return '';
    if (!U.isUuid(s)) {
      errors[key] = message;
      return '';
    }
    return s;
  }

  /**
   * Field specs. t = type: text | long | date | time | select | int | dec | area | iso | isoInt
   * req: must be filled in.  noFuture: records of work already done cannot be dated in the future.
   */
  const T = {
    text: (k, label, max, req) => ({ k, t: 'text', label, max, req }),
    long: (k, label, max, req) => ({ k, t: 'long', label, max: max || MAX.text, req }),
    date: (k, label, req, noFuture) => ({ k, t: 'date', label, req, noFuture }),
    time: (k, label) => ({ k, t: 'time', label }),
    select: (k, label, list, req) => ({ k, t: 'select', label, list, req }),
    int: (k, label, min, max) => ({ k, t: 'int', label, min, max }),
    dec: (k, label, min, max, dp, groups, req) => ({ k, t: 'dec', label, min, max, dp, groups, req }),
    area: (k, label) => ({ k, t: 'area', label }),
    iso: (k) => ({ k, t: 'iso' }),
    internalInt: (k) => ({ k, t: 'isoInt' }),
    internalDate: (k) => ({ k, t: 'idate' }),
  };

  const COST = T.dec('cost', 'Cost', 0, 1000000000000, 2, true);

  /** Entity definitions. links: field = optional field, cycle = 'none' | 'optional' | 'required', crop = pick a crop when no cycle. */
  const ENT = {
    tasks: {
      store: STORE.TASKS, entity: 'task', noun: 'Task', cycle: 'optional', crop: false, archive: true,
      label: (rec) => rec.title,
      fields: [
        T.text('title', 'Task', 120, true), T.long('description', 'Description'),
        T.select('priority', 'Priority', 'priority', true), T.date('dueDate', 'Due date', true, false),
        T.select('status', 'Status', 'taskStatus', true), T.iso('completedAt'), T.internalDate('originalDueDate'), T.internalInt('rescheduleCount'),
        T.long('notes', 'Notes', MAX.notes),
      ],
    },
    operations: {
      store: STORE.OPERATIONS, entity: 'operation', noun: 'Activity', cycle: 'optional', crop: false, archive: true,
      label: (rec) => rec.name + ' on ' + rec.date,
      fields: [
        T.text('typeKey', 'Activity type', 60, true), T.text('name', 'Activity name', 100, true),
        T.date('date', 'Date', true, true), T.time('startTime', 'Start time'), T.time('endTime', 'End time'),
        T.long('description', 'Description'), T.area('area', 'Area covered'),
        T.int('labourPeople', 'Number of workers', 0, 100000), T.dec('labourHours', 'Hours of labour', 0, 1000000, 2, true), T.text('labourNotes', 'Labour notes', 200),
        T.long('materials', 'Materials used', MAX.text), COST, T.text('person', 'Person responsible', 80), T.long('notes', 'Notes', MAX.notes),
      ],
    },
    irrigations: {
      store: STORE.IRRIGATIONS, entity: 'irrigation', noun: 'Irrigation record', cycle: 'optional', crop: false, archive: true,
      label: (rec) => 'Irrigation on ' + rec.date,
      fields: [
        T.date('date', 'Irrigation date', true, true), T.time('startTime', 'Start time'), T.int('durationMinutes', 'Duration (minutes)', 1, 1440),
        T.select('method', 'Irrigation method', 'irrigationMethod'), T.select('waterSource', 'Water source', 'waterSource'),
        T.dec('waterQuantity', 'Estimated water quantity', 0, 1000000000, 2, true), T.select('waterUnit', 'Water unit', 'waterUnit'),
        T.dec('energyQuantity', 'Estimated fuel or electricity used', 0, 1000000000, 2, true), T.select('energyUnit', 'Fuel or electricity unit', 'energyUnit'),
        COST, T.text('person', 'Person responsible', 80), T.long('notes', 'Notes', MAX.notes),
      ],
    },
    inspections: {
      store: STORE.INSPECTIONS, entity: 'inspection', noun: 'Crop inspection', cycle: 'optional', crop: true, archive: true,
      label: (rec) => 'Inspection on ' + rec.date,
      fields: [
        T.date('date', 'Inspection date', true, true), T.text('growthStage', 'Growth stage', 60),
        T.select('condition', 'Plant condition', 'condition', true),
        T.long('pestObs', 'Pest observations'), T.long('diseaseObs', 'Disease observations'), T.long('nutrientObs', 'Nutrient deficiency observations'),
        T.long('weedObs', 'Weed observations'), T.long('weatherObs', 'Weather observations'),
        T.area('affectedArea', 'Affected area'), T.dec('affectedPercent', 'Estimated plants affected (%)', 0, 100, 1, false),
        T.select('severity', 'Severity', 'severity'), T.long('description', 'Description'), T.long('actionTaken', 'Action taken'),
        T.date('followUpDate', 'Follow-up date', false, false), T.iso('followUpDoneAt'), T.long('notes', 'Notes', MAX.notes),
      ],
    },
    fertilisers: {
      store: STORE.FERTILISERS, entity: 'fertiliser', noun: 'Fertiliser record', cycle: 'optional', crop: false, archive: true,
      label: (rec) => rec.productName + ' on ' + rec.date,
      fields: [
        T.text('productName', 'Product name', 100, true), T.select('category', 'Product category', 'fertiliserCategory', true),
        T.date('date', 'Application date', true, true), T.dec('quantity', 'Quantity applied', 0.001, 1000000000, 3, true, true),
        T.select('unit', 'Unit', 'applyUnit', true), T.area('areaTreated', 'Area treated'),
        T.select('method', 'Application method', 'fertiliserMethod'), COST, T.text('person', 'Person responsible', 80), T.long('notes', 'Notes', MAX.notes),
      ],
    },
    protections: {
      store: STORE.PROTECTIONS, entity: 'protection', noun: 'Crop protection record', cycle: 'optional', crop: true, archive: true,
      label: (rec) => rec.productName + ' on ' + rec.date,
      fields: [
        T.text('productName', 'Product name', 100, true), T.text('activeIngredient', 'Active ingredient', 120),
        T.select('category', 'Product category', 'protectionCategory', true), T.date('date', 'Application date', true, true),
        T.text('target', 'Target pest, disease or weed', 120),
        T.dec('quantity', 'Quantity used', 0.001, 1000000000, 3, true, true), T.select('unit', 'Unit', 'protectionUnit', true),
        T.text('rateText', 'Application rate (as you entered it)', 80), T.dec('waterVolume', 'Water volume used (litres)', 0, 1000000000, 2, true),
        T.area('areaTreated', 'Area treated'), T.select('method', 'Application method', 'protectionMethod'),
        T.text('operator', 'Operator', 80), COST,
        T.int('phiDays', 'Pre-harvest interval from the label (days)', 0, 365), T.int('reiHours', 'Re-entry interval from the label (hours)', 0, 2000),
        T.long('notes', 'Notes', MAX.notes),
      ],
    },
    growth: {
      store: STORE.GROWTH, entity: 'growth observation', noun: 'Growth observation', cycle: 'required', crop: false, archive: true,
      label: (rec) => 'Growth observation on ' + rec.date,
      fields: [
        T.date('date', 'Observation date', true, true), T.text('stage', 'Growth stage', 60, true),
        T.dec('avgHeightCm', 'Average plant height (cm)', 0, 10000, 1, true),
        T.int('plantsInspected', 'Plants inspected', 0, 100000000), T.int('healthyPlants', 'Healthy plants', 0, 100000000), T.int('damagedPlants', 'Damaged plants', 0, 100000000),
        T.long('flowering', 'Flowering observations'), T.long('fruitSetting', 'Fruit-setting observations'), T.long('fruitDevelopment', 'Fruit development observations'),
        T.select('condition', 'General plant condition', 'condition'), T.long('notes', 'Notes', MAX.notes),
      ],
    },
    workers: {
      store: STORE.WORKERS, entity: 'worker', noun: 'Worker', link: false, archive: true,
      label: (rec) => rec.name,
      fields: [T.text('name', 'Name', 80, true), T.text('role', 'Role', 60), T.text('phone', 'Phone number', 30), T.long('notes', 'Notes', MAX.notes)],
    },
    activityTypes: {
      store: STORE.ACTIVITY_TYPES, entity: 'activity type', noun: 'Activity type', link: false, archive: true,
      label: (rec) => rec.name,
      fields: [T.text('name', 'Activity type name', 60, true), T.select('category', 'Category', 'activityCategory', true)],
    },
    stages: {
      store: STORE.STAGES, entity: 'growth stage', noun: 'Growth stage', link: false, archive: false,
      label: (rec) => rec.name,
      fields: [T.text('name', 'Stage name', 60, true), T.int('sortOrder', 'Order', 0, 1000)],
    },
  };
  const LINK_KINDS = Object.keys(ENT).filter((k) => ENT[k].link !== false);
  // the ones with link === false have no farm/field/cycle

  /* ------------------------------------------------------------------ */
  /* Validation                                                          */
  /* ------------------------------------------------------------------ */

  function readField(f, input, errors, v, opts) {
    const raw = input[f.k];
    switch (f.t) {
      case 'text':
      case 'long': {
        const s = cleanText(raw);
        checkLen(errors, f.k, s, f.max, f.label);
        if (f.req && !s) errors[f.k] = 'Enter ' + f.label.charAt(0).toLowerCase() + f.label.slice(1) + '.';
        v[f.k] = s;
        break;
      }
      case 'date': {
        const s = cleanText(raw);
        if (!s) {
          if (f.req) errors[f.k] = 'Choose the date.';
          v[f.k] = '';
        } else if (!isDate(s)) {
          errors[f.k] = f.label + ': choose a valid date.';
          v[f.k] = '';
        } else {
          if (f.noFuture && opts.strictFuture && s > addDays(todayYmd(opts.timeZone), 1)) {
            errors[f.k] = 'This date is in the future. Records are for work already done. Use a task for work that is still to be done.';
          }
          v[f.k] = s;
        }
        break;
      }
      case 'time': {
        const s = cleanText(raw);
        if (s && !TIME_RE.test(s)) errors[f.k] = f.label + ': enter a time such as 06:30.';
        v[f.k] = s && TIME_RE.test(s) ? s : '';
        break;
      }
      case 'select': {
        const s = cleanText(raw);
        const list = OPTIONS[f.list];
        if (!list.some((o) => o[0] === s)) errors[f.k] = 'Choose ' + f.label.toLowerCase() + ' from the list.';
        if (f.req && s === '') errors[f.k] = 'Choose ' + f.label.toLowerCase() + '.';
        v[f.k] = s;
        break;
      }
      case 'int':
        v[f.k] = readWhole(errors, f.k, raw, f.label, f.min, f.max);
        break;
      case 'dec': {
        const n = readDecimal(errors, f.k, raw, f.label, f.min, f.max, f.dp, f.groups);
        v[f.k] = n;
        if (f.req && n === null && !errors[f.k]) errors[f.k] = 'Enter ' + f.label.charAt(0).toLowerCase() + f.label.slice(1) + '.';
        break;
      }
      case 'area': {
        const unit = cleanText(input[f.k + 'Unit']) || 'acres';
        const rawArea = cleanText(input[f.k + 'Value']);
        v[f.k + 'Unit'] = unit;
        if (!V.OPTIONS.areaUnit.some((o) => o[0] === unit)) errors[f.k + 'Unit'] = 'Choose acres, hectares or quarter-acres.';
        if (!rawArea) {
          v[f.k + 'Value'] = '';
          v[f.k + 'Sqm'] = '';
          break;
        }
        const normalized = units.normalizeInput(rawArea);
        if (normalized === null) errors[f.k + 'Value'] = 'Enter a number such as 0.5. Use a dot for decimals and no commas (up to 6 decimal places).';
        else if (!units.isPositiveWithin(normalized, 1000000)) errors[f.k + 'Value'] = 'The area must be more than 0 and at most 1,000,000.';
        v[f.k + 'Value'] = normalized === null ? rawArea : normalized;
        v[f.k + 'Sqm'] = !errors[f.k + 'Value'] && !errors[f.k + 'Unit'] ? units.toSqm(normalized, unit) : '';
        break;
      }
      case 'iso': {
        const s = typeof raw === 'string' ? raw : '';
        v[f.k] = U.isIso(s) ? s : '';
        break;
      }
      case 'idate': {
        const s = typeof raw === 'string' ? raw : '';
        v[f.k] = isDate(s) ? s : '';
        break;
      }
      case 'isoInt': {
        const n = Number(raw);
        v[f.k] = Number.isInteger(n) && n >= 0 && n < 100000 ? n : 0;
        break;
      }
      default:
        break;
    }
  }

  function readLinks(kind, input, errors, v) {
    const e = ENT[kind];
    v.farmId = readUuid(errors, 'farmId', input.farmId, 'Choose the farm.');
    v.fieldId = readUuid(errors, 'fieldId', input.fieldId, 'Invalid field.', true);
    v.cycleId = readUuid(errors, 'cycleId', input.cycleId, e.cycle === 'required' ? 'Choose the production cycle.' : 'Invalid production cycle.', e.cycle !== 'required');
    v.cropId = readUuid(errors, 'cropId', input.cropId, 'Invalid crop.', true);
    if (!e.crop) v.cropId = '';
  }

  function validate(kind, input, opts) {
    const e = ENT[kind];
    const i = input || {};
    const o = opts || {};
    const errors = {};
    const v = {};
    if (e.link !== false) readLinks(kind, i, errors, v);
    e.fields.forEach((f) => readField(f, i, errors, v, o));
    CROSS[kind] && CROSS[kind](v, errors);
    return { ok: Object.keys(errors).length === 0, errors, value: v };
  }

  /** Rules that compare fields of the same record. */
  const CROSS = {
    operations: (v, errors) => {
      if (v.startTime && v.endTime && v.endTime < v.startTime && !errors.endTime) errors.endTime = 'The end time is before the start time.';
    },
    irrigations: (v, errors) => {
      if (v.waterQuantity !== null && v.waterQuantity !== undefined && !v.waterUnit) errors.waterUnit = 'Choose the unit for the water quantity.';
      if (v.energyQuantity !== null && v.energyQuantity !== undefined && !v.energyUnit) errors.energyUnit = 'Choose the unit for the fuel or electricity.';
    },
    inspections: (v, errors) => {
      if (v.followUpDate && v.date && v.followUpDate < v.date && !errors.followUpDate) errors.followUpDate = 'The follow-up date is before the inspection date.';
    },
    growth: (v, errors) => {
      const ins = v.plantsInspected;
      const hasH = v.healthyPlants !== null && v.healthyPlants !== undefined;
      const hasD = v.damagedPlants !== null && v.damagedPlants !== undefined;
      if ((hasH || hasD) && (ins === null || ins === undefined)) errors.plantsInspected = 'Enter how many plants you inspected.';
      else if (ins !== null && ins !== undefined && (v.healthyPlants || 0) + (v.damagedPlants || 0) > ins) {
        errors.healthyPlants = 'Healthy plus damaged plants (' + ((v.healthyPlants || 0) + (v.damagedPlants || 0)) + ') is more than the plants inspected (' + ins + ').';
      }
    },
    tasks: (v, errors) => {
      if (v.status === 'completed' && !v.completedAt) v.completedAt = U.now();
      if (v.status !== 'completed') v.completedAt = '';
    },
  };

  /* ------------------------------------------------------------------ */
  /* Saving                                                              */
  /* ------------------------------------------------------------------ */

  const byCreated = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

  function fail(errors) {
    throw new ValidationError(errors);
  }

  /** Link checks that need the database; they also fill in the crop, the field and the cost currency. */
  async function checkLinks(kind, s, rec) {
    const e = ENT[kind];
    const farm = await r(s.farms.get(rec.farmId));
    if (!farm) fail({ farmId: 'Choose a registered farm.' });
    let field = null;
    if (rec.fieldId) {
      field = await r(s.fields.get(rec.fieldId));
      if (!field || field.farmId !== rec.farmId) fail({ fieldId: 'Choose a field that belongs to this farm.' });
    }
    if (rec.cycleId) {
      const cycle = await r(s.cycles.get(rec.cycleId));
      if (!cycle) fail({ cycleId: 'This production cycle no longer exists.' });
      if (cycle.farmId !== rec.farmId) fail({ cycleId: 'This production cycle belongs to a different farm.' });
      if (rec.fieldId && cycle.fieldId !== rec.fieldId) fail({ cycleId: 'This production cycle is on a different field.' });
      if (!rec.fieldId) {
        rec.fieldId = cycle.fieldId;
        field = await r(s.fields.get(rec.fieldId));
      }
      rec.cropId = cycle.cropId;
    } else if (e.cycle === 'required') {
      fail({ cycleId: 'Choose the production cycle.' });
    } else if (rec.cropId) {
      if (!e.crop) rec.cropId = '';
      else if (!(await r(s.crops.get(rec.cropId)))) fail({ cropId: 'Choose a crop from the catalogue.' });
    }
    // area limits: an area on a field can never be bigger than the field
    if (field) {
      e.fields.filter((f) => f.t === 'area').forEach((f) => {
        const sqm = rec[f.k + 'Sqm'];
        if (sqm && units.cmpSqm(sqm, field.areaSqm) > 0) {
          fail({ [f.k + 'Value']: 'This is more than the whole field (' + units.group(field.areaValue) + ' ' + units.label(field.areaUnit) + ').' });
        }
      });
    }
    if (e.fields.some((f) => f.k === 'cost')) rec.costCurrency = rec.cost !== null && rec.cost !== undefined ? farm.currency || 'UGX' : '';
  }

  const CHECKS = {
    workers: async (s, rec) => {
      const clash = await r(s.workers.index('nameLower').getKey(rec.nameLower));
      if (clash !== undefined && clash !== rec.id) fail({ name: 'A worker with this name already exists.' });
    },
    activityTypes: async (s, rec) => {
      if (BUILTIN_TYPES.some((t) => nameKey(t[1]) === rec.nameLower)) fail({ name: 'This is already one of the standard activity types.' });
      const clash = await r(s.activityTypes.index('nameLower').getKey(rec.nameLower));
      if (clash !== undefined && clash !== rec.id) fail({ name: 'An activity type with this name already exists.' });
    },
    stages: async (s, rec) => {
      const crop = await r(s.crops.get(rec.cropId));
      if (!crop) fail({ cropId: 'Choose a crop from the catalogue.' });
      const clash = await r(s.stages.index('dupKey').getKey(rec.dupKey));
      if (clash !== undefined && clash !== rec.id) fail({ name: 'This crop already has a stage with this name.' });
    },
    tasks: async (s, rec) => {
      await checkLinks('tasks', s, rec);
      if (rec.workerId) {
        const w = await r(s.workers.get(rec.workerId));
        if (!w) fail({ workerId: 'Choose a recorded worker, or leave it as "Me".' });
        rec.assigneeName = w.name;
      } else {
        rec.assigneeName = '';
      }
    },
    operations: async (s, rec) => {
      await checkLinks('operations', s, rec);
      const b = BUILTIN.get(rec.typeKey);
      if (b) {
        rec.category = b.category;
      } else {
        const t = U.isUuid(rec.typeKey) ? await r(s.activityTypes.get(rec.typeKey)) : null;
        if (!t) fail({ typeKey: 'Choose an activity type from the list.' });
        rec.category = t.category;
      }
    },
    irrigations: (s, rec) => checkLinks('irrigations', s, rec),
    inspections: (s, rec) => checkLinks('inspections', s, rec),
    fertilisers: (s, rec) => checkLinks('fertilisers', s, rec),
    protections: (s, rec) => checkLinks('protections', s, rec),
    growth: (s, rec) => checkLinks('growth', s, rec),
  };

  /** Fields that exist only on stored records (not typed into the form), set from the form input. */
  function extras(kind, v, input) {
    const out = {};
    if (kind === 'tasks') out.workerId = typeof input.workerId === 'string' && U.isUuid(input.workerId) ? input.workerId : '';
    if (kind === 'workers' || kind === 'activityTypes') out.nameLower = nameKey(v.name);
    if (kind === 'stages') {
      out.cropId = typeof input.cropId === 'string' ? input.cropId : '';
      out.dupKey = out.cropId + '|' + nameKey(v.name);
      if (!U.isUuid(out.cropId)) out.cropId = '';
    }
    return out;
  }

  function txStores(kind) {
    const base = [ENT[kind].store, STORE.ACTIVITIES, STORE.SETTINGS];
    if (ENT[kind].link !== false) base.push(STORE.FARMS, STORE.FIELDS, STORE.CYCLES, STORE.CROPS);
    if (kind === 'tasks') base.push(STORE.WORKERS);
    if (kind === 'operations') base.push(STORE.ACTIVITY_TYPES);
    if (kind === 'stages') base.push(STORE.CROPS);
    return base;
  }

  const ACTIVITY_NOUN = { task: 'Task', operation: 'Farm activity', irrigation: 'Irrigation', inspection: 'Crop inspection', fertiliser: 'Fertiliser record', protection: 'Crop protection record', 'growth observation': 'Growth observation', worker: 'Worker', 'activity type': 'Activity type', 'growth stage': 'Growth stage' };

  async function createRecord(kind, input, opts) {
    const e = ENT[kind];
    const v = validate(kind, input, Object.assign({ strictFuture: true }, opts));
    if (!v.ok) throw new ValidationError(v.errors);
    const ts = U.now();
    const rec = Object.assign({ id: U.uuid() }, v.value, extras(kind, v.value, input || {}), { createdAt: ts, updatedAt: ts });
    if (kind === 'tasks') {
      rec.originalDueDate = rec.dueDate;
      rec.rescheduleCount = 0;
    }
    if (e.archive) rec.archivedAt = '';
    await withTx(txStores(kind), 'readwrite', async (s) => {
      await CHECKS[kind](s, rec);
      await r(s[e.store].add(rec));
      await r(s.activities.add(db.newActivity(e.entity.replace(' ', '_') + '.create', e.entity.replace(' ', '_'), rec.id, ACTIVITY_NOUN[e.entity] + ' added: ' + e.label(rec), ts)));
      await db.touchChange(s.settings, ts);
    });
    return rec;
  }

  async function updateRecord(kind, id, input, opts) {
    const e = ENT[kind];
    const v = validate(kind, input, Object.assign({ strictFuture: true }, opts));
    if (!v.ok) throw new ValidationError(v.errors);
    return withTx(txStores(kind), 'readwrite', async (s) => {
      const existing = await r(s[e.store].get(id));
      if (!existing) throw new AppError('notfound', 'This record no longer exists.');
      const value = Object.assign({}, v.value);
      // values that are not typed into the form keep their stored value
      if (kind === 'tasks') {
        delete value.originalDueDate;
        delete value.rescheduleCount;
        if (value.dueDate !== existing.dueDate && existing.status !== 'completed' && existing.status !== 'cancelled') value.rescheduleCount = (existing.rescheduleCount || 0) + 1;
        if (value.status === 'completed' && existing.status === 'completed') value.completedAt = existing.completedAt;
      }
      if (kind === 'inspections') value.followUpDoneAt = value.followUpDate ? existing.followUpDoneAt || '' : '';
      if (kind === 'stages') delete value.cropId;
      const next = Object.assign({}, existing, value, extras(kind, value, Object.assign({}, existing, input || {})));
      if (kind === 'stages') next.cropId = existing.cropId;
      if (kind === 'stages') next.dupKey = existing.cropId + '|' + nameKey(next.name);
      // derived values (crop, field, category, cost currency) are filled in first, so they are not mistaken for edits
      await CHECKS[kind](s, next);
      const changed = Object.keys(next).some((k) => U.stable(existing[k]) !== U.stable(next[k]));
      if (!changed) return { record: existing, changed: false };
      next.updatedAt = U.now();
      await r(s[e.store].put(next));
      const t = e.entity.replace(' ', '_');
      await r(s.activities.add(db.newActivity(t + '.update', t, id, ACTIVITY_NOUN[e.entity] + ' updated: ' + e.label(next), next.updatedAt)));
      await db.touchChange(s.settings, next.updatedAt);
      return { record: next, changed: true };
    });
  }

  async function patchRecord(kind, id, patch, verb, summary) {
    const e = ENT[kind];
    return withTx([e.store, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const existing = await r(s[e.store].get(id));
      if (!existing) throw new AppError('notfound', 'This record no longer exists.');
      const ts = U.now();
      const next = Object.assign({}, existing, patch, { updatedAt: ts });
      await r(s[e.store].put(next));
      const t = e.entity.replace(' ', '_');
      await r(s.activities.add(db.newActivity(t + '.' + verb, t, id, ACTIVITY_NOUN[e.entity] + ' ' + (summary || verb) + ': ' + e.label(next), ts)));
      await db.touchChange(s.settings, ts);
      return next;
    });
  }

  const setArchived = (kind, id, archived) => patchRecord(kind, id, { archivedAt: archived ? U.now() : '' }, archived ? 'archive' : 'restore', archived ? 'archived' : 'restored from archive');

  async function deleteRecord(kind, id) {
    const e = ENT[kind];
    return withTx([e.store, STORE.PHOTOS, STORE.TASKS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const existing = await r(s[e.store].get(id));
      if (!existing) throw new AppError('notfound', 'This record no longer exists.');
      let photos = 0;
      if (s.photos) {
        const keys = await r(s.photos.index('ownerId').getAllKeys(id));
        photos = keys.length;
        await Promise.all(keys.map((k) => r(s.photos.delete(k))));
      }
      if (kind === 'workers') {
        // tasks keep the worker's name as plain text
        const tasks = await r(s.tasks.index('workerId').getAll(id));
        const ts0 = U.now();
        await Promise.all(tasks.map((t) => r(s.tasks.put(Object.assign({}, t, { workerId: '', assigneeName: t.assigneeName || existing.name, updatedAt: ts0 })))));
      }
      await r(s[e.store].delete(id));
      const ts = U.now();
      const t = e.entity.replace(' ', '_');
      await r(s.activities.add(db.newActivity(t + '.delete', t, id, ACTIVITY_NOUN[e.entity] + ' deleted: ' + e.label(existing) + (photos ? ' (and ' + photos + ' photo' + (photos === 1 ? '' : 's') + ')' : ''), ts)));
      await db.touchChange(s.settings, ts);
      return { deletedPhotos: photos };
    });
  }

  /** Custom activity types in use by activity records cannot be deleted (archive them instead). */
  async function deleteActivityType(id) {
    return withTx([STORE.ACTIVITY_TYPES, STORE.OPERATIONS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const t = await r(s.activityTypes.get(id));
      if (!t) throw new AppError('notfound', 'This activity type no longer exists.');
      const used = await r(s.operations.index('typeKey').count(id));
      if (used) throw new AppError('in_use', 'This activity type is used by ' + used + ' activity record' + (used === 1 ? '' : 's') + ', so it cannot be deleted. Archive it instead. Nothing was deleted.');
      await r(s.activityTypes.delete(id));
      const ts = U.now();
      await r(s.activities.add(db.newActivity('activity_type.delete', 'activity_type', id, 'Activity type deleted: ' + t.name, ts)));
      await db.touchChange(s.settings, ts);
    });
  }

  /* Task actions ------------------------------------------------------- */

  const startTask = (id) => patchRecord('tasks', id, { status: 'in_progress', completedAt: '' }, 'start', 'started');
  const completeTask = (id) => patchRecord('tasks', id, { status: 'completed', completedAt: U.now() }, 'complete', 'completed');
  const reopenTask = (id) => patchRecord('tasks', id, { status: 'pending', completedAt: '' }, 'reopen', 'reopened');
  const cancelTask = (id) => patchRecord('tasks', id, { status: 'cancelled', completedAt: '' }, 'cancel', 'cancelled');
  async function rescheduleTask(id, newDate) {
    if (!isDate(newDate)) throw new ValidationError({ dueDate: 'Choose a valid date.' });
    const t = await getRecord('tasks', id);
    if (!t) throw new AppError('notfound', 'This task no longer exists.');
    return patchRecord('tasks', id, { dueDate: newDate, rescheduleCount: (t.rescheduleCount || 0) + (newDate !== t.dueDate ? 1 : 0), status: t.status === 'completed' || t.status === 'cancelled' ? 'pending' : t.status, completedAt: '' }, 'reschedule', 'rescheduled');
  }
  /** Mark (or unmark) an inspection's follow-up as done. */
  const setFollowUpDone = (id, done) => patchRecord('inspections', id, { followUpDoneAt: done ? U.now() : '' }, done ? 'followup_done' : 'followup_reopen', done ? 'follow-up done' : 'follow-up reopened');

  /** Overdue is worked out from the due date every time, never stored. */
  function taskState(t, today) {
    if (t.status === 'completed') return 'completed';
    if (t.status === 'cancelled') return 'cancelled';
    if (t.dueDate < today) return 'overdue';
    return t.status;
  }

  /* Growth stages ------------------------------------------------------ */

  /** Stage names for a crop: the crop's own stages if it has any, otherwise the general list. */
  function stageNames(stages, cropId) {
    const own = stages.filter((x) => x.cropId === cropId).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    return own.length ? own.map((x) => x.name) : GENERAL_STAGES.slice();
  }

  async function addExampleStages(cropId, names) {
    const existing = (await getAll('stages')).filter((x) => x.cropId === cropId);
    let order = existing.reduce((m, x) => Math.max(m, x.sortOrder), 0);
    const added = [];
    for (const name of names) {
      if (existing.some((x) => nameKey(x.name) === nameKey(name))) continue;
      order += 10;
      added.push(await createRecord('stages', { name, sortOrder: order, cropId }));
    }
    return added;
  }

  /* ------------------------------------------------------------------ */
  /* Photographs                                                         */
  /* ------------------------------------------------------------------ */

  const MAX_PHOTOS_PER_RECORD = 8;
  const MAX_INPUT_BYTES = 40 * 1024 * 1024;
  const MAX_PHOTO_BYTES = 900 * 1024;
  const PHOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'];

  function canvasToBlob(canvas, quality) {
    return new Promise((resolve, reject) => {
      if (canvas.convertToBlob) canvas.convertToBlob({ type: 'image/jpeg', quality }).then(resolve, reject);
      else canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not compress the photo.'))), 'image/jpeg', quality);
    });
  }

  async function decodeImage(file) {
    if (global.createImageBitmap) {
      try {
        return await global.createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch (e) { /* fall through to the <img> route */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
  }

  /**
   * Shrink a photo on the phone: longest side at most 1280 px, JPEG. Typical result 100-300 KB.
   * Never leaves the phone. Returns { blob, width, height }.
   */
  async function compressImage(file) {
    if (!file || typeof file.size !== 'number') throw new AppError('photo', 'Choose a photograph.');
    if (file.size === 0) throw new AppError('photo', 'This photo file is empty.');
    if (file.size > MAX_INPUT_BYTES) throw new AppError('photo', 'This photo is larger than 40 MB. Choose a smaller one.');
    let bmp;
    try {
      bmp = await decodeImage(file);
    } catch (e) {
      throw new AppError('photo', 'This file could not be read as a photograph. Choose a JPEG, PNG or WebP picture (some phones save HEIC pictures that Chrome cannot open: change the camera setting to JPEG).');
    }
    const srcW = bmp.width || bmp.naturalWidth;
    const srcH = bmp.height || bmp.naturalHeight;
    if (!srcW || !srcH) throw new AppError('photo', 'This file could not be read as a photograph.');
    let best = null;
    for (const [maxSide, quality] of [[1280, 0.8], [1280, 0.7], [1024, 0.65], [800, 0.6], [640, 0.55]]) {
      const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scale));
      const hgt = Math.max(1, Math.round(srcH * scale));
      const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, hgt) : Object.assign(document.createElement('canvas'), { width: w, height: hgt });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, hgt);
      ctx.drawImage(bmp, 0, 0, w, hgt);
      const blob = await canvasToBlob(canvas, quality);
      best = { blob, width: w, height: hgt };
      if (blob.size <= MAX_PHOTO_BYTES) break;
    }
    if (bmp.close) bmp.close();
    return best;
  }

  async function addPhoto(ownerType, ownerId, file, caption) {
    if (!OPTIONS.photoOwner.some((o) => o[0] === ownerType)) throw new AppError('photo', 'Photographs cannot be attached to this kind of record.');
    const shrunk = await compressImage(file);
    const ts = U.now();
    const rec = {
      id: U.uuid(), ownerType, ownerId, mime: 'image/jpeg', width: shrunk.width, height: shrunk.height,
      sizeBytes: shrunk.blob.size, caption: cleanText(caption).slice(0, 200), blob: shrunk.blob, createdAt: ts, updatedAt: ts,
    };
    await withTx([STORE.PHOTOS, ENT[ownerType].store, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const owner = await r(s[ENT[ownerType].store].get(ownerId));
      if (!owner) throw new AppError('notfound', 'The record for this photograph no longer exists.');
      const count = await r(s.photos.index('ownerId').count(ownerId));
      if (count >= MAX_PHOTOS_PER_RECORD) throw new AppError('photo', 'A record can hold up to ' + MAX_PHOTOS_PER_RECORD + ' photographs.');
      await r(s.photos.add(rec));
      await r(s.activities.add(db.newActivity('photo.add', 'photo', rec.id, 'Photograph added to ' + ENT[ownerType].noun.toLowerCase() + ': ' + ENT[ownerType].label(owner), ts)));
      await db.touchChange(s.settings, ts);
    });
    return rec;
  }

  async function listPhotos(ownerId) {
    const rows = await withTx([STORE.PHOTOS], 'readonly', (s) => r(s.photos.index('ownerId').getAll(ownerId)));
    return rows.sort(byCreated);
  }

  async function photoCounts() {
    const rows = await withTx([STORE.PHOTOS], 'readonly', (s) => r(s.photos.getAll()));
    const map = new Map();
    let bytes = 0;
    rows.forEach((p) => {
      map.set(p.ownerId, (map.get(p.ownerId) || 0) + 1);
      bytes += p.sizeBytes || 0;
    });
    return { byOwner: map, total: rows.length, bytes };
  }

  async function setPhotoCaption(id, caption) {
    return withTx([STORE.PHOTOS], 'readwrite', async (s) => {
      const p = await r(s.photos.get(id));
      if (!p) throw new AppError('notfound', 'This photograph no longer exists.');
      const next = Object.assign({}, p, { caption: cleanText(caption).slice(0, 200), updatedAt: U.now() });
      await r(s.photos.put(next));
      return next;
    });
  }

  async function deletePhoto(id) {
    return withTx([STORE.PHOTOS, STORE.ACTIVITIES, STORE.SETTINGS], 'readwrite', async (s) => {
      const p = await r(s.photos.get(id));
      if (!p) throw new AppError('notfound', 'This photograph no longer exists.');
      await r(s.photos.delete(id));
      const ts = U.now();
      await r(s.activities.add(db.newActivity('photo.delete', 'photo', id, 'Photograph deleted', ts)));
      await db.touchChange(s.settings, ts);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Reading                                                             */
  /* ------------------------------------------------------------------ */

  async function getAll(kind) {
    const rows = await withTx([ENT[kind].store], 'readonly', (s) => r(s[ENT[kind].store].getAll()));
    return rows.sort(byCreated);
  }

  async function getRecord(kind, id) {
    return withTx([ENT[kind].store], 'readonly', (s) => r(s[ENT[kind].store].get(id)));
  }

  const KINDS = ['tasks', 'operations', 'irrigations', 'inspections', 'fertilisers', 'protections', 'growth'];

  /** Every record the operations screens need, with Phase 1 and Phase 2 data, in one read. Photographs are not read here. */
  async function loadAll() {
    const base = await C.loadAll();
    const names = KINDS.concat(['workers', 'activityTypes', 'stages']);
    const more = await withTx(names.map((n) => ENT[n].store), 'readonly', async (s) => {
      const out = {};
      await Promise.all(names.map(async (n) => {
        out[n] = (await r(s[ENT[n].store].getAll())).sort(byCreated);
      }));
      return out;
    });
    return Object.assign(base, more);
  }

  /** Activity types for a drop-down: standard ones, then the user's own (not archived). */
  function activityTypeList(types, includeId) {
    const out = BUILTIN_TYPES.map((t) => ({ key: t[0], label: t[1], category: t[2], custom: false }));
    types.filter((t) => !t.archivedAt || t.id === includeId).sort((a, b) => a.name.localeCompare(b.name)).forEach((t) => out.push({ key: t.id, label: t.name + ' (my own)', category: t.category, custom: true }));
    return out;
  }

  function typeLabel(typeKey, types) {
    const b = BUILTIN.get(typeKey);
    if (b) return b.label;
    const t = (types || []).find((x) => x.id === typeKey);
    return t ? t.name : 'Activity';
  }

  /* ------------------------------------------------------------------ */
  /* Calculations                                                        */
  /* ------------------------------------------------------------------ */

  /**
   * Irrigation history of a set of records: last date, number of records and the average gap
   * between distinct irrigation dates. Only actual records are used. Nothing is predicted.
   */
  function irrigationSummary(records, today) {
    const dates = Array.from(new Set(records.filter((x) => !x.archivedAt).map((x) => x.date))).sort();
    if (!dates.length) return { count: 0, last: '', first: '', daysSinceLast: null, avgGapDays: null, distinctDays: 0 };
    const day = (d) => Date.parse(d + 'T00:00:00Z') / 86400000;
    const last = dates[dates.length - 1];
    let avg = null;
    if (dates.length >= 2) avg = Math.round(((day(last) - day(dates[0])) / (dates.length - 1)) * 10) / 10;
    return {
      count: records.filter((x) => !x.archivedAt).length,
      last,
      first: dates[0],
      daysSinceLast: today ? Math.round(day(today) - day(last)) : null,
      avgGapDays: avg,
      distinctDays: dates.length,
    };
  }

  /**
   * Crop protection dates worked out from the label values the user typed.
   * These are CALCULATED: earliest harvest = application date + the pre-harvest interval entered;
   * re-entry until = application date and time + hours entered (shown as a date only if 24 hours or more).
   */
  function protectionDates(rec) {
    const out = { earliestHarvest: '', reentryDays: null };
    if (rec.phiDays !== null && rec.phiDays !== undefined && isDate(rec.date)) out.earliestHarvest = addDays(rec.date, rec.phiDays);
    if (rec.reiHours !== null && rec.reiHours !== undefined) out.reentryDays = rec.reiHours >= 24 ? Math.floor(rec.reiHours / 24) : 0;
    return out;
  }

  /** An inspection needs follow-up if it has an open follow-up date, or is rated High/Critical and not marked done. */
  function inspectionNeedsFollowUp(i, today) {
    if (i.archivedAt || i.followUpDoneAt) return false;
    if (i.severity === 'high' || i.severity === 'critical') return true;
    return !!(i.followUpDate && i.followUpDate <= today);
  }

  /* ------------------------------------------------------------------ */
  /* History, filters and dashboard figures                              */
  /* ------------------------------------------------------------------ */

  const KIND_LABEL = {
    tasks: 'Task', operations: 'Activity', irrigations: 'Irrigation', inspections: 'Inspection', fertilisers: 'Fertiliser',
    protections: 'Crop protection', growth: 'Growth', plantings: 'Planting record',
  };
  const KIND_SLUG = { tasks: 'task', operations: 'activity', irrigations: 'irrigation', inspections: 'inspection', fertilisers: 'fertiliser', protections: 'protection', growth: 'growth' };

  function maps(d) {
    const m = {};
    ['farms', 'fields', 'crops', 'cycles', 'workers', 'activityTypes'].forEach((k) => {
      m[k] = new Map((d[k] || []).map((x) => [x.id, x]));
    });
    return m;
  }

  function placeLine(rec, m) {
    const parts = [];
    const f = m.fields.get(rec.fieldId);
    if (f) parts.push(f.name);
    const c = m.cycles.get(rec.cycleId);
    if (c) parts.push(c.name);
    else {
      const cr = m.crops.get(rec.cropId);
      if (cr) parts.push(cr.name);
    }
    return parts.join(' · ');
  }

  /** One list of everything that was done or planned, newest first. Phase 2 planting records are included (read-only here). */
  function historyItems(d) {
    const m = maps(d);
    const out = [];
    const push = (kind, rec, date, title, detail, category) => {
      const farm = m.farms.get(rec.farmId);
      const cycle = m.cycles.get(rec.cycleId);
      const fieldId = rec.fieldId || (cycle ? cycle.fieldId : '');
      const field = m.fields.get(fieldId);
      const crop = m.crops.get(rec.cropId || (cycle ? cycle.cropId : ''));
      out.push({
        kind, id: rec.id, date, title, detail, category: category || '', archived: !!rec.archivedAt,
        farmId: rec.farmId || (cycle ? cycle.farmId : ''), fieldId, cycleId: rec.cycleId || '', cropId: crop ? crop.id : '',
        where: [farm && farm.name, field && field.name, cycle ? cycle.name : crop && crop.name].filter(Boolean).join(' · '),
        route: kind === 'plantings' ? '#/crops/record/' + rec.id + '/edit' : '#/ops/' + KIND_SLUG[kind] + '/' + rec.id,
        search: [title, detail, rec.notes, rec.description, rec.person, rec.operator, rec.productName, rec.activeIngredient, rec.target, rec.materials,
          farm && farm.name, field && field.name, cycle && cycle.name, crop && crop.name, rec.assigneeName, rec.pestObs, rec.diseaseObs, rec.actionTaken].filter(Boolean).join(' ').toLowerCase(),
      });
    };
    d.operations.forEach((x) => push('operations', x, x.date, x.name, optionLabel('activityCategory', x.category), x.category));
    d.irrigations.forEach((x) => push('irrigations', x, x.date, 'Irrigation' + (x.method ? ' · ' + optionLabel('irrigationMethod', x.method) : ''),
      x.waterQuantity != null ? units.group(String(x.waterQuantity)) + ' ' + optionLabel('waterUnit', x.waterUnit).toLowerCase() : '', 'crop_care'));
    d.inspections.forEach((x) => push('inspections', x, x.date, 'Inspection · ' + optionLabel('condition', x.condition || ''),
      [x.severity ? 'Severity: ' + optionLabel('severity', x.severity) : '', x.followUpDate && !x.followUpDoneAt ? 'Follow-up ' + x.followUpDate : ''].filter(Boolean).join(' · '), 'monitoring'));
    d.fertilisers.forEach((x) => push('fertilisers', x, x.date, x.productName, units.group(String(x.quantity)) + ' ' + x.unit, 'nutrition'));
    d.protections.forEach((x) => push('protections', x, x.date, x.productName, [optionLabel('protectionCategory', x.category), x.target].filter(Boolean).join(' · '), 'protection'));
    d.growth.forEach((x) => push('growth', x, x.date, 'Growth · ' + x.stage, x.avgHeightCm != null ? 'Average height ' + x.avgHeightCm + ' cm' : '', 'monitoring'));
    d.tasks.forEach((x) => push('tasks', x, x.dueDate, x.title, optionLabel('taskStatus', x.status) + ' · due ' + x.dueDate, 'task'));
    (d.plantings || []).forEach((x) => {
      const cycle = m.cycles.get(x.cycleId);
      if (!cycle) return;
      push('plantings', Object.assign({}, x, { farmId: cycle.farmId, fieldId: cycle.fieldId, cropId: cycle.cropId }), x.date, C.optionLabel('recordType', x.type), x.quantity != null ? units.group(String(x.quantity)) + ' ' + x.quantityUnit : '', 'establishment');
    });
    out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1));
    return out;
  }

  /** filters: farmId, fieldId, cropId, cycleId, from, to, category, kind, q, showArchived */
  function filterItems(items, f) {
    const q = cleanText(f.q).toLowerCase();
    return items.filter((x) =>
      (f.showArchived || !x.archived) &&
      (!f.farmId || x.farmId === f.farmId) && (!f.fieldId || x.fieldId === f.fieldId) && (!f.cropId || x.cropId === f.cropId) && (!f.cycleId || x.cycleId === f.cycleId) &&
      (!f.from || x.date >= f.from) && (!f.to || x.date <= f.to) && (!f.category || x.category === f.category) && (!f.kind || x.kind === f.kind) &&
      (!q || x.search.indexOf(q) !== -1));
  }

  /**
   * Operations overview from saved records only. Every figure is counted from the data;
   * nothing is estimated. "This week" = the last 7 days including today.
   */
  function summarise(d, f, today) {
    const filt = f || {};
    const m = maps(d);
    const inScope = (x) => {
      const cycle = m.cycles.get(x.cycleId);
      const fieldId = x.fieldId || (cycle ? cycle.fieldId : '');
      const cropId = x.cropId || (cycle ? cycle.cropId : '');
      return !x.archivedAt && (!filt.farmId || x.farmId === filt.farmId) && (!filt.fieldId || fieldId === filt.fieldId) &&
        (!filt.cropId || cropId === filt.cropId) && (!filt.cycleId || x.cycleId === filt.cycleId);
    };
    const inRange = (date) => (!filt.from || date >= filt.from) && (!filt.to || date <= filt.to);
    const weekStart = addDays(today, -6);
    const ops = d.operations.filter(inScope).filter((x) => inRange(x.date) && (!filt.category || x.category === filt.category));
    const tasks = d.tasks.filter(inScope);
    const open = tasks.filter((t) => t.status === 'pending' || t.status === 'in_progress');
    const irr = d.irrigations.filter(inScope).filter((x) => inRange(x.date));
    const insp = d.inspections.filter(inScope).filter((x) => inRange(x.date));
    const fert = d.fertilisers.filter(inScope).filter((x) => inRange(x.date));
    const prot = d.protections.filter(inScope).filter((x) => inRange(x.date));
    const gro = d.growth.filter(inScope).filter((x) => inRange(x.date));
    const newest = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.createdAt < b.createdAt ? 1 : -1);

    // last irrigation per production cycle that is still active and in scope
    const lastIrrigation = [];
    d.cycles.filter((c) => !c.archivedAt && C.isActive(c) && (!filt.farmId || c.farmId === filt.farmId) && (!filt.fieldId || c.fieldId === filt.fieldId) && (!filt.cropId || c.cropId === filt.cropId) && (!filt.cycleId || c.id === filt.cycleId))
      .forEach((c) => {
        const sum = irrigationSummary(d.irrigations.filter((x) => x.cycleId === c.id), today);
        lastIrrigation.push({ cycle: c, summary: sum });
      });

    const latestGrowth = new Map();
    gro.slice().sort(newest).forEach((g) => { if (!latestGrowth.has(g.cycleId)) latestGrowth.set(g.cycleId, g); });

    const tasksByCycle = new Map();
    open.forEach((t) => {
      if (!t.cycleId) return;
      const e = tasksByCycle.get(t.cycleId) || { open: 0, overdue: 0, done: 0 };
      e.open++;
      if (t.dueDate < today) e.overdue++;
      tasksByCycle.set(t.cycleId, e);
    });
    tasks.filter((t) => t.status === 'completed' && t.cycleId).forEach((t) => {
      const e = tasksByCycle.get(t.cycleId) || { open: 0, overdue: 0, done: 0 };
      e.done++;
      tasksByCycle.set(t.cycleId, e);
    });

    return {
      activitiesThisWeek: ops.filter((x) => x.date >= weekStart && x.date <= today).length,
      activitiesTotal: ops.length,
      tasksDueToday: open.filter((t) => t.dueDate === today).sort((a, b) => (a.priority < b.priority ? 1 : -1)),
      tasksOverdue: open.filter((t) => t.dueDate < today).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1)),
      tasksUpcoming: open.filter((t) => t.dueDate > today && t.dueDate <= addDays(today, 7)).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1)),
      tasksLater: open.filter((t) => t.dueDate > addDays(today, 7)).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1)),
      tasksCompleted: tasks.filter((t) => t.status === 'completed').sort((a, b) => (a.completedAt < b.completedAt ? 1 : -1)),
      tasksByCycle,
      lastIrrigation,
      recentInspections: insp.slice().sort(newest).slice(0, 5),
      alerts: d.inspections.filter(inScope).filter((x) => inspectionNeedsFollowUp(x, today)).sort(newest),
      recentFertiliser: fert.slice().sort(newest).slice(0, 5),
      recentProtection: prot.slice().sort(newest).slice(0, 5),
      latestGrowth: Array.from(latestGrowth.values()),
      counts: { operations: ops.length, irrigations: irr.length, inspections: insp.length, fertilisers: fert.length, protections: prot.length, growth: gro.length, tasks: tasks.length },
    };
  }

  /** Protection applications whose earliest harvest date (calculated from the label PHI the user entered) is still ahead. */
  function harvestRestrictions(protections, today, cycleId) {
    return protections.filter((p) => !p.archivedAt && (!cycleId || p.cycleId === cycleId))
      .map((p) => ({ rec: p, calc: protectionDates(p) }))
      .filter((x) => x.calc.earliestHarvest && x.calc.earliestHarvest > today)
      .sort((a, b) => (a.calc.earliestHarvest < b.calc.earliestHarvest ? -1 : 1));
  }

  /* ------------------------------------------------------------------ */
  /* Backup sanitising (used when a backup file is opened)               */
  /* ------------------------------------------------------------------ */

  function sanitizeRecord(kind, rec) {
    const e = ENT[kind];
    if (!U.isUuid(rec.id)) return { ok: false, error: 'missing or invalid id' };
    if (!U.isIso(rec.createdAt)) return { ok: false, error: 'missing or invalid creation date' };
    if (!U.isIso(rec.updatedAt)) return { ok: false, error: 'missing or invalid modification date' };
    let archivedAt = '';
    if (e.archive) {
      archivedAt = rec.archivedAt == null ? '' : rec.archivedAt;
      if (archivedAt !== '' && !U.isIso(archivedAt)) return { ok: false, error: 'invalid archive date' };
    }
    const v = validate(kind, rec, { strictFuture: false });
    if (!v.ok) return { ok: false, error: Object.values(v.errors)[0] };
    const out = Object.assign({ id: rec.id }, v.value, extras(kind, v.value, rec), { createdAt: rec.createdAt, updatedAt: rec.updatedAt });
    if (kind === 'tasks') {
      out.status = v.value.status;
      out.completedAt = v.value.status === 'completed' ? (U.isIso(rec.completedAt) ? rec.completedAt : rec.updatedAt) : '';
      out.originalDueDate = isDate(rec.originalDueDate) ? rec.originalDueDate : v.value.dueDate;
      out.rescheduleCount = v.value.rescheduleCount || 0;
      out.assigneeName = cleanText(rec.assigneeName).slice(0, 80);
    }
    if (kind === 'operations') {
      const b = BUILTIN.get(out.typeKey);
      if (b) out.category = b.category;
      else if (OPTIONS.activityCategory.some((o) => o[0] === rec.category)) out.category = rec.category;
      else return { ok: false, error: 'invalid activity category' };
    }
    if (e.fields.some((f) => f.k === 'cost')) {
      const c = cleanText(rec.costCurrency).toUpperCase();
      out.costCurrency = out.cost !== null && out.cost !== undefined && /^[A-Z]{3}$/.test(c) ? c : '';
    }
    if (kind === 'stages') {
      if (!U.isUuid(rec.cropId)) return { ok: false, error: 'invalid crop' };
      out.cropId = rec.cropId;
      out.dupKey = out.cropId + '|' + nameKey(out.name);
    }
    if (e.link !== false && !U.isUuid(out.farmId)) return { ok: false, error: 'invalid farm' };
    // the crop is worked out from the cycle when a record is saved; keep it as stored
    if (e.link !== false) out.cropId = U.isUuid(rec.cropId) ? rec.cropId : '';
    if (e.archive) out.archivedAt = archivedAt;
    return { ok: true, record: out };
  }
  Object.keys(ENT).forEach((kind) => V.registerSanitizer(kind, (rec) => sanitizeRecord(kind, rec)));

  /** Photographs: the picture itself is checked by backup.js, which owns the file format. */
  V.registerSanitizer('photos', (rec) => {
    if (!U.isUuid(rec.id)) return { ok: false, error: 'missing or invalid id' };
    if (!U.isIso(rec.createdAt)) return { ok: false, error: 'missing or invalid creation date' };
    if (!U.isIso(rec.updatedAt)) return { ok: false, error: 'missing or invalid modification date' };
    if (!OPTIONS.photoOwner.some((o) => o[0] === rec.ownerType)) return { ok: false, error: 'invalid photograph owner' };
    if (!U.isUuid(rec.ownerId)) return { ok: false, error: 'invalid photograph owner id' };
    if (PHOTO_MIME.indexOf(rec.mime) === -1) return { ok: false, error: 'unsupported picture type' };
    const dim = (n) => Number.isInteger(n) && n > 0 && n <= 20000;
    if (!dim(rec.width) || !dim(rec.height)) return { ok: false, error: 'invalid picture size' };
    if (!rec.blob || typeof rec.blob.size !== 'number' || rec.blob.size < 1 || rec.blob.size > 25 * 1024 * 1024) return { ok: false, error: 'missing picture data' };
    return {
      ok: true,
      record: {
        id: rec.id, ownerType: rec.ownerType, ownerId: rec.ownerId, mime: rec.mime, width: rec.width, height: rec.height,
        sizeBytes: rec.blob.size, caption: cleanText(rec.caption).slice(0, 200), blob: rec.blob, createdAt: rec.createdAt, updatedAt: rec.updatedAt,
      },
    };
  });

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */

  const api = {
    OPTIONS, optionLabel, BUILTIN_TYPES, GENERAL_STAGES, TOMATO_EXAMPLE_STAGES, ENT, KINDS, KIND_LABEL, KIND_SLUG,
    MAX_PHOTOS_PER_RECORD, MAX_PHOTO_BYTES, PHOTO_MIME,
    validate, loadAll, getAll, getRecord,
    create: createRecord, update: updateRecord, remove: deleteRecord, setArchived, deleteActivityType,
    startTask, completeTask, reopenTask, cancelTask, rescheduleTask, setFollowUpDone, taskState,
    stageNames, addExampleStages,
    compressImage, addPhoto, listPhotos, photoCounts, setPhotoCaption, deletePhoto,
    activityTypeList, typeLabel,
    irrigationSummary, protectionDates, inspectionNeedsFollowUp, harvestRestrictions,
    historyItems, filterItems, summarise, maps, placeLine,
  };
  AMA.ops = api;
})(window);
