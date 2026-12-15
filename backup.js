/*!
 * AMA FarmTech Offline - backup.js
 * Ama Farms Ltd
 *
 * Encrypted backup files and safe restore.
 *
 * File format (".amabackup", all integers big-endian):
 *    offset  size  field
 *    0       8     magic "AMAFTBAK"
 *    8       1     format version (1 = records only, 2 = records and photographs)
 *    9       1     flags (0)
 *    10      4     PBKDF2 iteration count
 *    14      16    random salt (new for every backup)
 *    30      12    random AES-GCM initialisation vector (new for every backup)
 *    42      ...   AES-256-GCM ciphertext + 16-byte authentication tag
 *
 * Version 2 plaintext (what is encrypted): 4 bytes = length of the JSON part, then the JSON
 * (all records; each photograph is listed with its offset and length), then the photograph
 * bytes one after another. Photographs are kept as raw bytes (not base64) so a backup is
 * no bigger than the pictures themselves. Version 1 plaintext is just the JSON.
 *
 * The whole 42-byte header is passed to AES-GCM as additional authenticated data,
 * so changing any header byte makes decryption fail.
 * The key is derived from the password with PBKDF2-HMAC-SHA-256. Nothing about the
 * phone, the browser or its stored keys is used, so a backup can be opened on any
 * phone that knows the password. The password itself is never stored.
 */
(function (global) {
  'use strict';

  const AMA = global.AMA;
  const db = AMA.db;
  const util = AMA.util;
  const V = AMA.validate;
  const r = db.r;

  const MAGIC = [0x41, 0x4d, 0x41, 0x46, 0x54, 0x42, 0x41, 0x4b]; // "AMAFTBAK"
  const FORMAT = 'ama-farmtech-backup';
  const FORMAT_VERSION = 2;
  const MIN_FORMAT_VERSION = 1;
  const HEADER_LEN = 42;
  const KDF_ITERATIONS = 600000;
  const KDF_MIN = 100000;
  const KDF_MAX = 5000000;
  const MAX_FILE_BYTES = 250 * 1024 * 1024;
  const MIN_PASSWORD = 8;
  // Every store that goes into a backup file. The Phase 2 stores are optional when reading,
  // so a backup made by version 1.0.0 (farms and fields only) can still be restored.
  const PHASE3_STORES = ['workers', 'activityTypes', 'stages', 'tasks', 'operations', 'irrigations', 'inspections', 'fertilisers', 'protections', 'growth', 'photos', 'activityLists'];
  // Phase 4 (inventory, procurement, expenses). Optional when reading, so a backup made by 1.4.0 or older still restores.
  const PHASE4_STORES = db.PHASE4_STORES.slice();
  const STORES = ['farms', 'fields', 'crops', 'varieties', 'cycles', 'batches', 'plantings', 'activities'].concat(PHASE3_STORES, PHASE4_STORES, ['settings', 'backups']);
  const OPTIONAL_STORES = ['crops', 'varieties', 'cycles', 'batches', 'plantings', 'settings', 'backups'].concat(PHASE3_STORES, PHASE4_STORES);
  // Records that are counted in previews and replaced by a "Replace everything" restore.
  const DATA_STORES = ['farms', 'fields', 'crops', 'varieties', 'cycles', 'batches', 'plantings', 'activities'].concat(PHASE3_STORES, PHASE4_STORES);
  const LINKED = [['tasks', 'scheduled activity'], ['operations', 'farm activity'], ['irrigations', 'irrigation record'], ['inspections', 'crop inspection'],
    ['fertilisers', 'fertiliser record'], ['protections', 'crop protection record'], ['growth', 'growth observation']];
  const PHOTO_OWNER_LABEL = { operations: 'farm activity', inspections: 'crop inspection', growth: 'growth observation', irrigations: 'irrigation record', tasks: 'scheduled activity', expenses: 'expense' };

  // Which record points at which other record (child store, field, parent store, optional).
  // A restore is blocked if it would leave a record pointing at something that does not exist.
  const RELATIONS = [
    ['fields', 'farmId', 'farms', false, 'field', 'farm'],
    ['varieties', 'cropId', 'crops', false, 'variety', 'crop'],
    ['cycles', 'farmId', 'farms', false, 'crop cycle', 'farm'],
    ['cycles', 'fieldId', 'fields', false, 'crop cycle', 'field'],
    ['cycles', 'cropId', 'crops', false, 'crop cycle', 'crop'],
    ['cycles', 'varietyId', 'varieties', true, 'crop cycle', 'variety'],
    ['batches', 'cycleId', 'cycles', false, 'planting batch', 'crop cycle'],
    ['plantings', 'cycleId', 'cycles', false, 'planting record', 'crop cycle'],
    ['plantings', 'batchId', 'batches', true, 'planting record', 'planting batch'],
    ['stages', 'cropId', 'crops', false, 'growth stage', 'crop'],
    ['tasks', 'workerId', 'workers', true, 'scheduled activity', 'worker'],
    ['tasks', 'seriesId', 'tasks', true, 'completed activity', 'repeating activity'],
    ['activityLists', 'cropId', 'crops', false, 'activity list', 'crop'],
    ['activityLists', 'cycleId', 'cycles', true, 'activity list', 'crop cycle'],
  ];
  // Phase 4. These records may or may not belong to a farm, field or crop cycle, so the farm links are optional.
  [
    ['invItems', 'supplierId', 'suppliers', true, 'inventory item', 'supplier'],
    ['invItems', 'defaultLocationId', 'invLocations', true, 'inventory item', 'storage location'],
    ['invLots', 'itemId', 'invItems', false, 'stock batch', 'inventory item'],
    ['invLots', 'locationId', 'invLocations', true, 'stock batch', 'storage location'],
    ['stockMoves', 'itemId', 'invItems', false, 'stock movement', 'inventory item'],
    ['stockMoves', 'locationId', 'invLocations', true, 'stock movement', 'storage location'],
    ['stockMoves', 'toLocationId', 'invLocations', true, 'stock movement', 'storage location'],
    ['stockMoves', 'purchaseOrderId', 'purchaseOrders', true, 'stock movement', 'purchase order'],
    ['stockMoves', 'receiptId', 'receipts', true, 'stock movement', 'delivery'],
    ['purchaseOrders', 'supplierId', 'suppliers', false, 'purchase order', 'supplier'],
    ['poItems', 'purchaseOrderId', 'purchaseOrders', false, 'order line', 'purchase order'],
    ['poItems', 'itemId', 'invItems', false, 'order line', 'inventory item'],
    ['receipts', 'purchaseOrderId', 'purchaseOrders', false, 'delivery', 'purchase order'],
    ['receipts', 'supplierId', 'suppliers', false, 'delivery', 'supplier'],
    ['expenses', 'supplierId', 'suppliers', true, 'expense', 'supplier'],
    ['expenses', 'purchaseOrderId', 'purchaseOrders', true, 'expense', 'purchase order'],
    ['expensePayments', 'expenseId', 'expenses', false, 'payment', 'expense'],
  ].forEach((x) => RELATIONS.push(x));
  const P4_LINKED = [['stockMoves', 'stock movement'], ['expenses', 'expense'], ['purchaseOrders', 'purchase order']];
  P4_LINKED.forEach(([store, label]) => {
    RELATIONS.push([store, 'farmId', 'farms', true, label, 'farm'], [store, 'fieldId', 'fields', true, label, 'field'],
      [store, 'cycleId', 'cycles', true, label, 'crop cycle'], [store, 'cropId', 'crops', true, label, 'crop']);
  });
  LINKED.forEach(([store, label]) => {
    RELATIONS.push([store, 'farmId', 'farms', false, label, 'farm'], [store, 'fieldId', 'fields', true, label, 'field'],
      [store, 'cycleId', 'cycles', store !== 'growth', label, 'crop cycle'], [store, 'cropId', 'crops', true, label, 'crop']);
  });

  class BackupError extends Error {
    constructor(code, message) {
      super(message);
      this.name = 'BackupError';
      this.code = code;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Encryption                                                          */
  /* ------------------------------------------------------------------ */

  function requireCrypto() {
    if (!global.crypto || !global.crypto.subtle) {
      throw new BackupError('no_crypto',
        'Encryption is not available here. Open the app from its https:// address in Chrome (not from a file or an insecure address).');
    }
  }

  async function deriveKey(password, salt, iterations, usage) {
    const material = new TextEncoder().encode(String(password).normalize('NFKC'));
    const base = await global.crypto.subtle.importKey('raw', material, 'PBKDF2', false, ['deriveKey']);
    return global.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      [usage]
    );
  }

  function passwordStrength(pw) {
    const s = String(pw || '');
    if (s.length < MIN_PASSWORD) return { ok: false, level: 0, label: 'Too short - use at least ' + MIN_PASSWORD + ' characters' };
    if (/^(.)\1+$/.test(s)) return { ok: false, level: 0, label: 'Too easy to guess' };
    const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(s)).length;
    const words = s.split(/\s+/).filter((w) => w.length >= 3).length;
    if (s.length >= 16 || (words >= 4 && s.length >= 14)) return { ok: true, level: 3, label: 'Strong' };
    if (s.length >= 12 && classes >= 2) return { ok: true, level: 2, label: 'Good' };
    return { ok: true, level: 1, label: 'Fair - a longer password is safer' };
  }

  /** blobs: the photograph Blobs in the same order as snapshot.stores.photos (each entry has offset and length). */
  async function encryptBackup(snapshot, password, blobs) {
    requireCrypto();
    const salt = global.crypto.getRandomValues(new Uint8Array(16));
    const iv = global.crypto.getRandomValues(new Uint8Array(12));
    const header = new Uint8Array(HEADER_LEN);
    header.set(MAGIC, 0);
    header[8] = FORMAT_VERSION;
    header[9] = 0;
    new DataView(header.buffer).setUint32(10, KDF_ITERATIONS, false);
    header.set(salt, 14);
    header.set(iv, 30);
    const key = await deriveKey(password, salt, KDF_ITERATIONS, 'encrypt');
    const json = new TextEncoder().encode(JSON.stringify(snapshot));
    const lenBytes = new Uint8Array(4);
    new DataView(lenBytes.buffer).setUint32(0, json.length, false);
    const plain = new Uint8Array(await new Blob([lenBytes, json].concat(blobs || [])).arrayBuffer());
    const cipher = new Uint8Array(await global.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header, tagLength: 128 }, key, plain));
    const out = new Uint8Array(HEADER_LEN + cipher.length);
    out.set(header, 0);
    out.set(cipher, HEADER_LEN);
    return out;
  }

  function inspectHeader(bytes) {
    if (bytes.length < MAGIC.length || !MAGIC.every((b, i) => bytes[i] === b)) {
      throw new BackupError('not_backup',
        'This is not an AMA FarmTech backup file. Choose the .amabackup file you exported from this app.');
    }
    if (bytes.length < HEADER_LEN + 17) {
      throw new BackupError('truncated',
        'This backup file is incomplete (it was probably cut short while copying or downloading). Copy or download it again.');
    }
    const version = bytes[8];
    if (version < MIN_FORMAT_VERSION || version > FORMAT_VERSION) {
      throw new BackupError('too_new',
        'This backup uses file format version ' + version + ', which this version of the app cannot read. Update the app and try again.');
    }
    const iterations = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(10, false);
    if (iterations < KDF_MIN || iterations > KDF_MAX) {
      throw new BackupError('damaged', 'The backup file header is damaged, so the file cannot be opened.');
    }
    return {
      version,
      iterations,
      salt: bytes.slice(14, 30),
      iv: bytes.slice(30, 42),
      header: bytes.slice(0, HEADER_LEN),
      body: bytes.slice(HEADER_LEN),
    };
  }

  async function decryptBackup(buffer, password) {
    requireCrypto();
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const h = inspectHeader(bytes);
    const key = await deriveKey(password, h.salt, h.iterations, 'decrypt');
    let plain;
    try {
      plain = await global.crypto.subtle.decrypt({ name: 'AES-GCM', iv: h.iv, additionalData: h.header, tagLength: 128 }, key, h.body);
    } catch (e) {
      throw new BackupError('decrypt_failed',
        'Could not open the backup. Either the password is wrong, or the file is damaged or has been changed. Check the password and try again.');
    }
    const damaged = () => new BackupError('damaged', 'The backup was decrypted but its contents are damaged and cannot be read.');
    let snapshot;
    try {
      const all = new Uint8Array(plain);
      let jsonBytes = all;
      let base = 0;
      if (h.version >= 2) {
        if (all.length < 4) throw damaged();
        const jsonLen = new DataView(all.buffer).getUint32(0, false);
        if (jsonLen < 2 || 4 + jsonLen > all.length) throw damaged();
        jsonBytes = all.subarray(4, 4 + jsonLen);
        base = 4 + jsonLen;
      }
      snapshot = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes));
      if (h.version >= 2 && snapshot && snapshot.stores && Array.isArray(snapshot.stores.photos)) {
        const room = all.length - base;
        snapshot.stores.photos.forEach((p) => {
          if (!p || !Number.isInteger(p.offset) || !Number.isInteger(p.length) || p.offset < 0 || p.length < 1 || p.offset + p.length > room) throw damaged();
          const part = all.subarray(base + p.offset, base + p.offset + p.length);
          if (!PICTURE_MAGIC[p.mime] || !PICTURE_MAGIC[p.mime](part)) throw damaged();
          p.blob = new Blob([part.slice()], { type: p.mime });
          delete p.offset;
          delete p.length;
        });
      }
    } catch (e) {
      if (e instanceof BackupError) throw e;
      throw damaged();
    }
    return snapshot;
  }

  const PICTURE_MAGIC = {
    'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    'image/png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
    'image/webp': (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  };

  /* ------------------------------------------------------------------ */
  /* Snapshot / validation                                               */
  /* ------------------------------------------------------------------ */

  const byCreated = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

  /** Reads everything in one transaction. Returns the snapshot (records) and the photograph Blobs in matching order. */
  async function buildParts() {
    const data = await db.readAll();
    const stores = {};
    STORES.forEach((n) => {
      stores[n] = (data[n] || []).slice();
    });
    STORES.forEach((n) => {
      if (n !== 'settings') stores[n].sort(byCreated);
    });
    stores.settings = (data.settings || []).filter((x) => V.PORTABLE_SETTINGS.indexOf(x.key) !== -1);
    const blobs = [];
    let offset = 0;
    stores.photos = stores.photos.map((p) => {
      const meta = Object.assign({}, p, { offset, length: p.blob.size });
      delete meta.blob;
      blobs.push(p.blob);
      offset += p.blob.size;
      return meta;
    });
    const counts = {};
    STORES.forEach((n) => {
      counts[n] = stores[n].length;
    });
    const snapshot = {
      format: FORMAT,
      formatVersion: FORMAT_VERSION,
      appName: AMA.APP_NAME,
      brand: AMA.BRAND,
      appVersion: AMA.APP_VERSION,
      dbSchemaVersion: db.SCHEMA_VERSION,
      exportedAt: util.now(),
      counts,
      stores,
    };
    return { snapshot, blobs, photoBytes: offset };
  }

  async function buildSnapshot() {
    return (await buildParts()).snapshot;
  }

  /** Validate a decrypted snapshot and return only sanitised records. */
  function parseSnapshot(obj) {
    if (!obj || typeof obj !== 'object' || obj.format !== FORMAT) {
      throw new BackupError('not_backup', 'The decrypted file is not an AMA FarmTech backup.');
    }
    if (!Number.isInteger(obj.formatVersion) || obj.formatVersion < MIN_FORMAT_VERSION || obj.formatVersion > FORMAT_VERSION) {
      throw new BackupError('too_new', 'This backup was made by a newer version of the app. Update the app and try again.');
    }
    if (!Number.isInteger(obj.dbSchemaVersion) || obj.dbSchemaVersion < 1) {
      throw new BackupError('damaged', 'The backup does not say which database version it uses, so it cannot be restored safely.');
    }
    if (obj.dbSchemaVersion > db.SCHEMA_VERSION) {
      throw new BackupError('too_new',
        'This backup was made by a newer version of the app (database version ' + obj.dbSchemaVersion + '). Update the app and try again.');
    }
    if (!util.isIso(obj.exportedAt)) throw new BackupError('damaged', 'The backup has no valid export date.');
    if (!obj.stores || typeof obj.stores !== 'object') throw new BackupError('damaged', 'The backup contains no records section.');

    const records = {};
    const invalid = [];
    STORES.forEach((name) => {
      let list = obj.stores[name];
      if (list === undefined && OPTIONAL_STORES.indexOf(name) !== -1) list = [];
      if (!Array.isArray(list) || list.length > 500000) {
        throw new BackupError('damaged', 'The backup is damaged: the "' + name + '" records are missing or unreadable.');
      }
      const seen = new Set();
      records[name] = [];
      list.forEach((raw, index) => {
        const res = V.sanitizeRecord(name, raw);
        if (!res.ok) {
          if (!res.skip) invalid.push({ store: name, index, error: res.error });
          return;
        }
        const key = name === 'settings' ? res.record.key : res.record.id;
        if (seen.has(key)) {
          invalid.push({ store: name, index, error: 'the same id appears twice in the file' });
          return;
        }
        seen.add(key);
        records[name].push(res.record);
      });
    });
    return {
      meta: {
        appName: String(obj.appName || '').slice(0, 60),
        appVersion: String(obj.appVersion || '').slice(0, 20),
        dbSchemaVersion: obj.dbSchemaVersion,
        formatVersion: obj.formatVersion,
        exportedAt: obj.exportedAt,
      },
      records,
      invalid,
    };
  }

  /** Decrypt + validate a chosen file. */
  async function openBackupFile(file, password) {
    if (!file) throw new BackupError('no_file', 'Choose a backup file first.');
    if (file.size > MAX_FILE_BYTES) throw new BackupError('too_big', 'This file is too large to be an AMA FarmTech backup.');
    if (file.size === 0) throw new BackupError('truncated', 'This file is empty.');
    let buffer;
    try {
      buffer = await file.arrayBuffer();
    } catch (e) {
      throw new BackupError('read_failed', 'The file could not be read. Move it to your phone storage and choose it again.');
    }
    const snapshot = await decryptBackup(buffer, password);
    const parsed = parseSnapshot(snapshot);
    parsed.fileName = file.name || '';
    parsed.sizeBytes = file.size;
    return parsed;
  }

  /* ------------------------------------------------------------------ */
  /* Restore analysis and plan                                           */
  /* ------------------------------------------------------------------ */

  function keyOf(name) {
    return name === 'settings' ? 'key' : 'id';
  }
  function stamp(rec) {
    return rec.updatedAt || rec.createdAt || '';
  }

  function analyze(parsed, current) {
    const stores = {};
    STORES.forEach((name) => {
      const key = keyOf(name);
      const map = new Map((current[name] || []).map((x) => [x[key], x]));
      const out = { newItems: [], identical: [], different: [] };
      parsed.records[name].forEach((rec) => {
        const cur = map.get(rec[key]);
        // Preferences are compared by value only (their modification time is not a real difference).
        const noBlob = (x) => Object.assign({}, x, { blob: x.blob ? x.blob.size : 0 });
        const same = name === 'settings' ? cur && util.stable(cur.value) === util.stable(rec.value)
          : name === 'photos' ? cur && util.stable(noBlob(cur)) === util.stable(noBlob(rec))
            : cur && util.stable(cur) === util.stable(rec);
        if (!cur) out.newItems.push(rec);
        else if (same) out.identical.push(rec);
        else out.different.push({ backup: rec, current: cur, newer: stamp(rec) > stamp(cur) ? 'backup' : stamp(rec) < stamp(cur) ? 'current' : 'same' });
      });
      stores[name] = out;
    });
    return stores;
  }

  /**
   * Work out exactly what a restore would do, without touching the database.
   * options.mode:   'merge' | 'replace'
   * options.policy: what to do when the same id exists in both places (merge only):
   *                 'keep_existing' (default) | 'keep_newer' | 'use_backup'
   */
  function makePlan(parsed, current, options) {
    const mode = options && options.mode === 'replace' ? 'replace' : 'merge';
    // options.skipInvalid: restore only the valid records of a partly damaged backup.
    const policy = options && ['keep_existing', 'keep_newer', 'use_backup'].indexOf(options.policy) !== -1 ? options.policy : 'keep_existing';
    const skipInvalid = !!(options && options.skipInvalid);
    const analysis = analyze(parsed, current);
    const ops = {};
    const summary = { added: 0, updated: 0, unchanged: 0, kept: 0, removed: 0 };
    const detail = {};

    // Preferences (country, currency, reminder days...) are not counted as records.
    // Merge only adds preferences that are missing here (or all of them if "use the backup's copy").
    const settingsPut = parsed.records.settings.filter((rec) => {
      if (mode === 'replace') return true;
      const a = analysis.settings;
      return a.newItems.indexOf(rec) !== -1 || (policy === 'use_backup' && a.different.some((d) => d.backup === rec));
    });
    ops.settings = { put: settingsPut };

    DATA_STORES.forEach((name) => {
      const a = analysis[name];
      const put = [];
      const d = { added: 0, updated: 0, unchanged: a.identical.length, kept: 0, removed: 0 };
      if (mode === 'replace') {
        parsed.records[name].forEach((rec) => put.push(rec));
        d.added = a.newItems.length;
        d.updated = a.different.length;
        const key = keyOf(name);
        const ids = new Set(parsed.records[name].map((x) => x[key]));
        d.removed = (current[name] || []).filter((x) => !ids.has(x[key])).length;
      } else {
        a.newItems.forEach((rec) => {
          put.push(rec);
          d.added++;
        });
        a.different.forEach((x) => {
          const take = policy === 'use_backup' || (policy === 'keep_newer' && x.newer === 'backup');
          if (take) {
            put.push(x.backup);
            d.updated++;
          } else {
            d.kept++;
          }
        });
      }
      ops[name] = { put };
      detail[name] = d;
      Object.keys(summary).forEach((k) => {
        summary[k] += d[k];
      });
    });
    // Backup history is device-specific: only add entries that are missing.
    ops.backups = { put: analysis.backups.newItems.slice() };
    detail.backups = { added: analysis.backups.newItems.length };

    // Integrity: work out what the phone would hold after the restore, then check that every record
    // points at records that will exist (a field at its farm, a crop cycle at its farm, field and crop...).
    const finalRecords = {};
    DATA_STORES.forEach((name) => {
      const map = new Map();
      if (mode === 'merge') (current[name] || []).forEach((x) => map.set(x.id, x));
      ops[name].put.forEach((x) => map.set(x.id, x));
      finalRecords[name] = map;
    });
    const problems = [];
    let orphans = 0;
    RELATIONS.forEach(([child, key, parent, optional, childLabel, parentLabel]) => {
      let bad = 0;
      finalRecords[child].forEach((rec) => {
        const ref = rec[key];
        if (optional && !ref) return;
        if (!finalRecords[parent].has(ref)) bad++;
      });
      if (bad) {
        orphans += bad;
        problems.push(bad + ' ' + childLabel + (bad === 1 ? '' : 's') + ' in the result would not belong to any ' + parentLabel +
          '. The restore was blocked to protect your data.');
      }
    });
    // A crop cycle's field must belong to the cycle's farm, and its variety to its crop.
    let mismatched = 0;
    finalRecords.cycles.forEach((c) => {
      const f = finalRecords.fields.get(c.fieldId);
      if (f && f.farmId !== c.farmId) mismatched++;
      if (c.varietyId) {
        const v = finalRecords.varieties.get(c.varietyId);
        if (v && v.cropId !== c.cropId) mismatched++;
      }
    });
    finalRecords.plantings.forEach((p) => {
      if (!p.batchId) return;
      const b = finalRecords.batches.get(p.batchId);
      if (b && b.cycleId !== p.cycleId) mismatched++;
    });
    // Phase 3 records: the field and the cycle must belong to the record's farm (and the cycle to the field).
    LINKED.forEach(([store]) => {
      finalRecords[store].forEach((x) => {
        const f = x.fieldId ? finalRecords.fields.get(x.fieldId) : null;
        const c = x.cycleId ? finalRecords.cycles.get(x.cycleId) : null;
        if (f && f.farmId !== x.farmId) mismatched++;
        if (c && (c.farmId !== x.farmId || (x.fieldId && c.fieldId !== x.fieldId))) mismatched++;
      });
    });
    // Phase 4 records: the same farm / field / cycle agreement as above.
    P4_LINKED.forEach(([store]) => {
      finalRecords[store].forEach((x) => {
        const f = x.fieldId ? finalRecords.fields.get(x.fieldId) : null;
        const c = x.cycleId ? finalRecords.cycles.get(x.cycleId) : null;
        if (f && x.farmId && f.farmId !== x.farmId) mismatched++;
        if (c && ((x.farmId && c.farmId !== x.farmId) || (x.fieldId && c.fieldId !== x.fieldId))) mismatched++;
      });
    });
    // A stock issue that says which farm record it was used for needs that record.
    const LINK_STORE_OF = { fertilisers: 'fertilisers', protections: 'protections', operations: 'operations', irrigations: 'irrigations' };
    let missingLink = 0;
    finalRecords.stockMoves.forEach((m) => {
      if (!m.linkType) return;
      const st = LINK_STORE_OF[m.linkType];
      if (!st || !finalRecords[st].has(m.linkId)) missingLink++;
    });
    if (missingLink) {
      orphans += missingLink;
      problems.push(missingLink + ' stock issue' + (missingLink === 1 ? '' : 's') + ' in the result would point at a farm record that does not exist. The restore was blocked to protect your data.');
    }
    // One expense per purchase order. Two phones that both received goods on the same order would otherwise clash.
    const seenOrders = new Set();
    let doubled = 0;
    finalRecords.expenses.forEach((x) => {
      if (!x.purchaseOrderId) return;
      if (seenOrders.has(x.purchaseOrderId)) doubled++;
      seenOrders.add(x.purchaseOrderId);
    });
    if (doubled) {
      orphans += doubled;
      problems.push(doubled + ' purchase order' + (doubled === 1 ? '' : 's') + ' in the result would have more than one expense. A purchase can only have one expense, so the restore was blocked to protect your data. Use "Replace everything" or restore on a phone that does not hold the same purchases.');
    }
    // A farm activity that uses one of your own activity types needs that type; a photograph needs its record.
    let missingPhotoOwner = 0;
    let missingType = 0;
    finalRecords.operations.forEach((x) => {
      if (/^[0-9a-f-]{36}$/.test(x.typeKey) && !finalRecords.activityTypes.has(x.typeKey)) missingType++;
    });
    finalRecords.photos.forEach((p) => {
      const owners = finalRecords[p.ownerType];
      if (!owners || !owners.has(p.ownerId)) missingPhotoOwner++;
    });
    if (missingType) {
      orphans += missingType;
      problems.push(missingType + ' farm activit' + (missingType === 1 ? 'y' : 'ies') + ' in the result would use an activity type that does not exist. The restore was blocked to protect your data.');
    }
    if (missingPhotoOwner) {
      orphans += missingPhotoOwner;
      problems.push(missingPhotoOwner + ' photograph' + (missingPhotoOwner === 1 ? '' : 's') + ' in the result would not belong to any record. The restore was blocked to protect your data.');
    }
    if (mismatched) {
      orphans += mismatched;
      problems.push(mismatched + ' record' + (mismatched === 1 ? '' : 's') + ' in the result would point at records that do not match each other (for example a crop cycle whose field belongs to a different farm). The restore was blocked to protect your data.');
    }
    if (parsed.invalid.length && !skipInvalid) {
      problems.push(parsed.invalid.length + ' record' + (parsed.invalid.length === 1 ? ' in the backup is' : 's in the backup are') +
        ' damaged or invalid. The restore was blocked so that nothing is silently lost.');
    }

    const hadData = DATA_STORES.some((n) => (current[n] || []).length > 0);
    const changesExisting = (mode === 'replace' && hadData) || summary.updated > 0;

    return { mode, policy, ops, summary, detail, analysis, problems, changesExisting, orphans };
  }

  async function applyPlan(plan, info) {
    if (plan.problems.length) throw new BackupError('blocked', plan.problems[0]);
    const ts = util.now();
    const s0 = plan.summary;
    await db.withTx(db.ALL_STORES, 'readwrite', async (s) => {
      if (plan.mode === 'replace') {
        await Promise.all(DATA_STORES.map((name) => r(s[name].clear())));
      }
      const jobs = [];
      DATA_STORES.concat(['backups', 'settings']).forEach((name) => {
        plan.ops[name].put.forEach((rec) => jobs.push(r(s[name].put(rec))));
      });
      await Promise.all(jobs);

      // Drop a "primary farm" preference that points at a farm which no longer exists.
      const primary = await r(s.settings.get('primaryFarmId'));
      if (primary && !(await r(s.farms.get(primary.value)))) await r(s.settings.delete('primaryFarmId'));

      const text = (plan.mode === 'replace' ? 'Backup restored (all data replaced): ' : 'Backup merged: ') +
        s0.added + ' added, ' + s0.updated + ' updated' + (plan.mode === 'replace' ? ', ' + s0.removed + ' removed' : '');
      await r(s.backups.add({
        id: util.uuid(),
        kind: 'restore',
        createdAt: ts,
        fileName: (info && info.fileName) || '',
        sizeBytes: (info && info.sizeBytes) || 0,
        appVersion: (info && info.appVersion) || '',
        dbSchemaVersion: (info && info.dbSchemaVersion) || 0,
        counts: DATA_STORES.reduce((o, name) => {
          o[name] = plan.detail[name].added + plan.detail[name].updated;
          return o;
        }, {}),
        note: text,
      }));
      await r(s.activities.add(db.newActivity('backup.restore', 'backup', '', text, ts)));
      await r(s.settings.put({ key: 'lastRestoreAt', value: ts, updatedAt: ts }));
      await db.touchChange(s.settings, ts);
    });
    // Phase 4: bring stock quantities back in line with the movement history (movements are never changed),
    // then check the stock and purchase records and tell the person what was found.
    let checks = null;
    try {
      if (AMA.inventory && AMA.procurement) {
        const repaired = await AMA.inventory.repairFromLedger();
        const a = await AMA.inventory.audit();
        const b = await AMA.procurement.audit();
        checks = { ok: a.ok && b.ok, problems: a.problems.concat(b.problems).slice(0, 20), repaired: repaired.fixed };
      }
    } catch (e) {
      checks = { ok: false, problems: [{ message: 'The records could not be checked after the restore.' }], repaired: 0 };
    }
    return Object.assign({}, plan.summary, { checks });
  }

  /* ------------------------------------------------------------------ */
  /* Creating backup files                                               */
  /* ------------------------------------------------------------------ */

  function fileStamp(iso, timeZone) {
    let tz = timeZone;
    if (!util.isValidTimeZone(tz)) tz = 'UTC';
    const parts = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(iso)).forEach((p) => {
      parts[p.type] = p.value;
    });
    return parts.year + parts.month + parts.day + '-' + parts.hour + parts.minute;
  }

  function makeFileName(kind, iso, timeZone) {
    const prefix = kind === 'safety' ? 'AMA-FarmTech-SAFETY-before-restore-' : 'AMA-FarmTech-backup-';
    return prefix + fileStamp(iso, timeZone) + '.amabackup';
  }

  /** Builds and encrypts a backup. Does not touch the database or start a download. */
  async function createBackupFile(password, options) {
    const kind = options && options.kind === 'safety' ? 'safety' : 'export';
    const pw = String(password || '');
    if (pw.length < MIN_PASSWORD) throw new BackupError('weak_password', 'Use a password of at least ' + MIN_PASSWORD + ' characters.');
    const parts = await buildParts();
    const snapshot = parts.snapshot;
    if (parts.photoBytes > MAX_FILE_BYTES - 20 * 1024 * 1024) {
      throw new BackupError('too_big', 'Your photographs are too large for one backup file (' + Math.round(parts.photoBytes / 1048576) + ' MB; the limit is about ' + Math.round((MAX_FILE_BYTES - 20 * 1048576) / 1048576) + ' MB). Delete some photographs you no longer need, then back up again. Nothing was deleted.');
    }
    const bytes = await encryptBackup(snapshot, pw, parts.blobs);
    return {
      kind,
      bytes,
      snapshot,
      sizeBytes: bytes.length,
      fileName: makeFileName(kind, snapshot.exportedAt, options && options.timeZone),
    };
  }

  /** Call after the file has been handed to the browser's download manager. */
  async function recordBackup(file) {
    const c = file.snapshot.counts;
    const ts = file.snapshot.exportedAt;
    await db.withTx([db.STORE.BACKUPS, db.STORE.ACTIVITIES, db.STORE.SETTINGS], 'readwrite', async (s) => {
      await r(s.backups.add({
        id: util.uuid(),
        kind: file.kind,
        createdAt: ts,
        fileName: file.fileName,
        sizeBytes: file.sizeBytes,
        appVersion: AMA.APP_VERSION,
        dbSchemaVersion: db.SCHEMA_VERSION,
        counts: DATA_STORES.reduce((o, name) => {
          o[name] = c[name] || 0;
          return o;
        }, {}),
        note: '',
      }));
      const label = file.kind === 'safety' ? 'Safety backup created' : 'Encrypted backup created';
      const cropPart = ((c.cycles || 0) + (c.crops || 0) ? ', ' + (c.crops || 0) + ' crops, ' + (c.cycles || 0) + ' crop cycles' : '') + (c.photos ? ', ' + c.photos + ' photographs' : '');
      await r(s.activities.add(db.newActivity(file.kind === 'safety' ? 'backup.safety' : 'backup.export', 'backup', '',
        label + ' (' + c.farms + ' farms, ' + c.fields + ' fields' + cropPart + ')', util.now())));
      await r(s.settings.put({ key: 'lastBackupAt', value: ts, updatedAt: ts }));
    });
  }

  function downloadBytes(bytes, fileName) {
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = global.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    global.setTimeout(() => {
      a.remove();
      global.URL.revokeObjectURL(url);
    }, 60000);
  }

  function canShareFiles() {
    try {
      if (!global.navigator || typeof global.navigator.canShare !== 'function' || typeof global.navigator.share !== 'function') return false;
      return global.navigator.canShare({ files: [new File([new Uint8Array(1)], 'test.amabackup', { type: 'application/octet-stream' })] });
    } catch (e) {
      return false;
    }
  }

  async function shareBytes(bytes, fileName) {
    const file = new File([bytes], fileName, { type: 'application/octet-stream' });
    await global.navigator.share({ files: [file], title: 'AMA FarmTech backup' });
  }

  AMA.backup = {
    BackupError,
    FORMAT_VERSION,
    HEADER_LEN,
    KDF_ITERATIONS,
    MIN_PASSWORD,
    STORES,
    DATA_STORES,
    passwordStrength,
    buildSnapshot,
    buildParts,
    MAX_FILE_BYTES,
    encryptBackup,
    decryptBackup,
    parseSnapshot,
    openBackupFile,
    analyze,
    makePlan,
    applyPlan,
    createBackupFile,
    recordBackup,
    makeFileName,
    downloadBytes,
    canShareFiles,
    shareBytes,
  };
})(window);
