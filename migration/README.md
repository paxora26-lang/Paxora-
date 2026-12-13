# ID-Mapping Migration (Base44 → Supabase)

Base44 and Supabase hold the same real-world records under **different ids**.
Copying by id duplicates rows and orphans foreign keys (a student's `id` in
Base44 is not their `id` in Supabase). This tool pairs each record with its
Supabase twin by a **natural key**, remaps every foreign key to the Supabase id,
and inserts **only genuinely-missing rows**. It never updates or deletes
existing Supabase data.

## Files

- `entity-map.mjs` — per-entity natural keys, foreign keys, and merge/skip mode.
- `id-mapping-migration.mjs` — the engine (dry-run by default).

## Before you run

1. **Back up Supabase** (dashboard → Database → Backups, or `pg_dump`).
2. **Export Base44 data** — one JSON file per entity into
   `migration/base44-export/<Entity>.json` (an array of records). Use the app's
   **Data Export** page (admin) or the Base44 API. This folder is git-ignored
   because it contains real personal data.
3. Set env vars: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   (and optionally `MIGRATION_SOURCE_DIR`).

## Run

```bash
# 1. DRY RUN — prints what would be inserted per entity. Writes nothing.
node migration/id-mapping-migration.mjs

# 2. Inspect one entity
node migration/id-mapping-migration.mjs --only=Student

# 3. APPLY — after reviewing the dry run and with a backup in place
node migration/id-mapping-migration.mjs --apply
```

## How it decides

For each Base44 record:

- If a Supabase row with the same **natural key** exists → the record is a twin;
  it is skipped (Supabase is left untouched).
- Otherwise it is genuinely missing → inserted, keeping its Base44 `id`, with
  every foreign key rewritten to the matching Supabase id so references resolve.

Entities marked `mode: 'skip'` (job queue, logs) are not merged — merging a live
notification queue can cause duplicate sends. Review before flipping to `merge`.

## After running

Re-run the parity check until the core entities line up, then (and only then)
remove the Base44 fallback in `src/api/base44Client.js`.

## Caveats

- Natural keys in `entity-map.mjs` are sensible defaults — review them for your
  data before an `--apply`.
- Rows whose foreign key points at a record that exists in neither database are
  reported as "orphans" and kept as-is.
- Run against a backup, and prefer doing it on the GitHub branch rather than in
  the live app.
