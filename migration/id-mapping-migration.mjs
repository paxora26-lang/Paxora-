 
// ─────────────────────────────────────────────────────────────────────────
// BASE44 → SUPABASE RECONCILIATION WITH RECORD-ID MAPPING
//
// Why this exists: Base44 and Supabase store the same real-world records under
// DIFFERENT ids. Copying by id duplicates rows and orphans foreign keys. This
// tool pairs each Base44 record with its Supabase twin by a NATURAL KEY, remaps
// every foreign key to the Supabase id, and inserts ONLY genuinely-missing rows.
//
// It never updates or deletes existing Supabase rows.
//
// Usage:
//   node migration/id-mapping-migration.mjs                 # DRY RUN (default)
//   node migration/id-mapping-migration.mjs --apply         # write missing rows
//   node migration/id-mapping-migration.mjs --only=Student  # inspect one entity
//
// Env:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//   MIGRATION_SOURCE_DIR   (default ./migration/base44-export)
//
// The source dir holds one JSON file per entity: <Entity>.json (an array, or an
// object with .items / .records). Export it from the app's Data Export page or
// the Base44 API. It is git-ignored because it contains real (personal) data.
// ─────────────────────────────────────────────────────────────────────────

import fs from 'node:fs';
import path from 'node:path';
import { ENTITIES } from './entity-map.mjs';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SRC = process.env.MIGRATION_SOURCE_DIR || path.join(process.cwd(), 'migration/base44-export');
const APPLY = process.argv.includes('--apply');
const onlyArg = process.argv.find(a => a.startsWith('--only='));
const ONLY = onlyArg ? onlyArg.split('=')[1] : null;
const BATCH = 200;

// Column renames between the Base44 field name and the Supabase column name.
const RENAME = { zoom_link: { meet_url: 'zoom_url' } };

if (!SB_URL || !SB_KEY) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}
const H = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` };

const str = v => (v === null || v === undefined ? '' : String(v));
const keyOf = (rec, cols) => cols.map(c => str(rec[c])).join('|');

function loadBase44(entity) {
  const f = path.join(SRC, `${entity}.json`);
  if (!fs.existsSync(f)) return null;
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  return Array.isArray(data) ? data : (data.items || data.records || []);
}

async function sbGet(table, cols) {
  const res = await fetch(`${SB_URL}/rest/v1/${table}?select=${cols.join(',')}&limit=100000`, { headers: H });
  if (!res.ok) throw new Error(`GET ${table}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function sbInsert(table, rows) {
  const res = await fetch(`${SB_URL}/rest/v1/${table}`, {
    method: 'POST',
    headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal,resolution=ignore-duplicates' },
    body: JSON.stringify(rows),
  });
  if (!res.ok) throw new Error(`POST ${table}: ${res.status} ${(await res.text()).slice(0, 300)}`);
}

let COLUMNS = {};
async function loadColumns() {
  const spec = await (await fetch(`${SB_URL}/rest/v1/`, { headers: H })).json();
  const defs = spec.definitions || spec.components?.schemas || {};
  for (const [t, d] of Object.entries(defs)) COLUMNS[t] = new Set(Object.keys(d.properties || {}));
}

function clean(rec, table) {
  const cols = COLUMNS[table];
  if (!cols) return rec;
  const rename = RENAME[table] || {};
  const out = {};
  for (const [k0, v] of Object.entries(rec)) {
    if (k0 === 'is_sample' || v === undefined) continue;
    const k = rename[k0] || k0;
    if (!cols.has(k)) continue;
    out[k] = v === '' ? null : v;
  }
  return out;
}

async function main() {
  await loadColumns();
  const idMap = {};   // entity -> Map(base44Id -> supabaseId)
  const report = [];
  const orphans = [];

  for (const def of ENTITIES) {
    if (ONLY && def.entity !== ONLY) continue;

    const b44 = loadBase44(def.entity);
    if (b44 === null) {
      report.push({ entity: def.entity, status: 'no export file' });
      continue;
    }

    const selectCols = Array.from(new Set(['id', ...def.key]));
    const rows = await sbGet(def.table, selectCols);
    const byKey = new Map();
    for (const r of rows) byKey.set(keyOf(r, def.key), r.id);

    const map = new Map();
    const toInsert = [];

    for (const rec of b44) {
      const remapped = { ...rec };

      for (const [fkCol, target] of Object.entries(def.fk || {})) {
        const v = remapped[fkCol];
        if (v == null || v === '') continue;
        const tm = idMap[target];
        if (tm && tm.has(v)) remapped[fkCol] = tm.get(v);
        else orphans.push({ entity: def.entity, fk: fkCol, value: v, target });
      }

      for (const [arrCol, target] of Object.entries(def.fkArrays || {})) {
        const arr = remapped[arrCol];
        if (!Array.isArray(arr)) continue;
        const tm = idMap[target] || new Map();
        remapped[arrCol] = arr.map(x => (tm.has(x) ? tm.get(x) : x));
      }

      const k = keyOf(remapped, def.key);
      if (byKey.has(k)) {
        map.set(rec.id, byKey.get(k));   // twin exists → reuse its Supabase id
      } else {
        map.set(rec.id, rec.id);         // genuinely missing → insert with Base44 id
        toInsert.push(remapped);
      }
    }
    idMap[def.entity] = map;

    const skip = def.mode === 'skip';
    let inserted = 0;
    if (APPLY && !skip && toInsert.length) {
      for (let i = 0; i < toInsert.length; i += BATCH) {
        const chunk = toInsert.slice(i, i + BATCH).map(r => clean(r, def.table));
        await sbInsert(def.table, chunk);
        inserted += chunk.length;
      }
    }

    report.push({
      entity: def.entity,
      base44: b44.length,
      supabase: rows.length,
      matched: b44.length - toInsert.length,
      to_insert: toInsert.length,
      inserted,
      mode: skip ? 'skip' : 'merge',
    });
  }

  console.log(`\n=== ID-mapping migration ${APPLY ? '(APPLIED)' : '(DRY RUN)'} ===\n`);
  console.table(report);
  if (orphans.length) {
    console.log(`\n⚠ ${orphans.length} foreign-key values had no matching target (kept as-is):`);
    console.table(orphans.slice(0, 30));
    if (orphans.length > 30) console.log(`…and ${orphans.length - 30} more.`);
  }
  if (!APPLY) console.log('\nDry run only — re-run with --apply to write the missing rows.');
}

main().catch(e => { console.error(e); process.exit(1); });