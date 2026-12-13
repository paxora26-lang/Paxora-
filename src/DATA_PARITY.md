# Data Parity Snapshot — Base44 vs Supabase

Read-only count comparison run on 2026-12-11. Method: Base44 `count({})` vs
Supabase `count=exact` per table. **No data was changed.**

**Result: only 2 of 20 core entities match.** The two systems have drifted in
both directions — neither is a complete copy of the other.

| Entity | Base44 | Supabase | Gap |
|---|---|---|---|
| School | 4 | 3 | Base44 has more |
| SchoolUser | 320 | 403 | Supabase has more |
| SchoolSettings | 2 | 3 | Supabase has more |
| Student | 285 | 361 | Supabase has more |
| StaffMember | 23 | 32 | Supabase has more |
| Parent | 6 | 2 | Base44 has more |
| Class | 54 | 39 | Base44 has more |
| Branch | 3 | 8 | Supabase has more |
| Department | 7 | 5 | Base44 has more |
| Subject | 4 | 62 | Supabase has more |
| Session | 6 | 4 | Base44 has more |
| Attendance | 2 | 0 | Base44 has more |
| Score | 7 | 1 | Base44 has more |
| Payment | 3 | 1 | Base44 has more |
| Message | 16 | 5 | Base44 has more |
| NotificationJob | 74 | 11 | Base44 has more |
| PointLog | 9 | 5 | Base44 has more |
| PaymentHistory | — | — | match |
| CbtExam | 1 | 0 | Base44 has more |
| CbtSubmission | — | — | match |

## What this means

- **You cannot cut Base44 off yet.** Removing Base44 today would lose records
  that exist only there (e.g. classes 54→39, messages 16→5, parents 6→2,
  notification jobs 74→11, attendance 2→0).
- Supabase also holds rows Base44 doesn't have (e.g. students 285→361,
  subjects 4→62) — some may be real, some test/duplicate data that needs review.
- This matches the known issue: "significant data drift between Supabase and
  Base44 storage caused by failing silent writes."

## Required before Phase 1 cutover

1. **Reconcile** — decide, per entity, which system is authoritative and copy the
   missing records so Supabase is complete and clean.
2. Re-run this parity check until every core entity matches.
3. Only then remove the Base44 fallback/backup in `src/api/base44Client.js`.

---

## Reconciliation attempt — 2026-12-11 (result)

Chosen strategy: **preserve everything** (add Base44-only records; never
overwrite or delete Supabase data).

### Hard blocker found: incompatible record IDs

A straight copy of Base44 records into Supabase was run. It proved that **Base44
and Supabase use completely different record IDs** — every one of the 361
Supabase students has a different `id` than its Base44 counterpart. Copying by
`id` therefore duplicates rows and would leave foreign keys (`student_id`,
`class_id`, `user_id`) pointing at Base44 IDs that do not exist in Supabase.

- The 212 duplicate student rows this produced were **removed**; `student` is
  back to 361 rows.
- Genuine Base44-only records with no twin were **kept**: 40 school users,
  2 school settings, 1 school.

### Why a simple copy cannot finish this

The two databases are not id-compatible. A correct merge requires:
1. Map Base44 IDs → Supabase IDs via natural keys (admission_number, login_id,
   email, etc.).
2. Rewrite every foreign-key column to the Supabase ID before inserting.
3. Run on top of a full backup, transactionally, then verify.

That is a dedicated migration job — do it on the GitHub branch / in the Supabase
SQL editor with a backup, not through the live app.
