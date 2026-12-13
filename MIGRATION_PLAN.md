# Leaving Base44 — Migration Plan

Goal: run PaxoraEdu fully on Supabase + your own hosting, with **no Base44 runtime dependency**.

This is a **phased** migration. The app is live with real school data, so layers are moved
one at a time, each verified before the next. It is not a single change.

---

## ⚠️ The one-way door (read first)

The app currently runs **inside** Base44: the Base44 editor preview, hosting, login,
backend functions, file storage and AI/email integrations all come from the platform.

Once `@base44/sdk` and `@base44/vite-plugin` are removed, the app **no longer runs inside
Base44**. The final cutover must therefore happen in the **GitHub repo / your own host**,
not in the Base44 preview.

So the order is fixed:

1. **Connect GitHub first** (safety net + the place the migration is finished).
2. Build the independent version on a branch in the repo.
3. Cut over to your own hosting **last**, when everything is verified.

---

## What currently depends on Base44

| Layer | Where it lives | Replace with |
|---|---|---|
| SDK client (entities / auth / functions / integrations) | `src/api/base44Client.js` | Supabase client + own auth + Edge Functions |
| Vite runtime injection | `vite.config.js` (`@base44/vite-plugin`), `src/lib/app-params.js` | Plain Vite; env vars |
| Login / session | `src/lib/AuthContext.jsx` (`base44.auth.me`) | Supabase Auth (or existing custom `schoolAuth`) |
| Backend functions (28) | `base44/functions/*` | Supabase Edge Functions |
| File storage | `UploadPublicFile` (logos, passports, library files) | Supabase Storage |
| AI + email integrations | `InvokeLLM`, `SendEmail` | Direct API keys (e.g. OpenAI, Resend) |
| Entity schemas | `base44/entities/*.jsonc` | SQL tables in `supabase/migrations/*` |

**Already partly off Base44:** the database is primarily Supabase (`src/lib/supabaseClientRead/Write/Sync`),
with Base44 as fallback/backup. This is the biggest head start — the data layer is halfway there.

---

## Phases (in order)

### Phase 0 — Repo & baseline
- Connect the app to GitHub (editor → More actions → Git connection → Connect GitHub).
- Create a `migrate-off-base44` branch. Never migrate on `main`.

### Phase 1 — Data layer: Supabase-only
- Verify Supabase has **complete** parity with Base44 for every entity (record counts + spot checks).
- Remove the Base44 fallback reads and fire-and-forget backup writes in `src/api/base44Client.js`.
- Make Supabase the single source of truth. Stop `supabaseBackfill` / `supabaseSync` to Base44.
- **Risk:** read fallbacks may be masking missing Supabase rows — verify parity *before* cutting over.

### Phase 2 — Auth
- Determine what still calls `base44.auth.me()`.
- Move login/session to Supabase Auth, or lean fully on the existing custom `schoolAuth`
  (`LoginCredential` + `SchoolUser` + bcrypt via `authSecurity`).
- Remove `AuthProvider` / `base44.auth` usage.
- **Risk:** every portal (admin/staff/student/parent/superadmin) must keep working — test each.

### Phase 3 — Backend functions → Supabase Edge Functions
- Port each `base44/functions/*` to an Edge Function (Deno) or a Node service.
- Replace `base44.functions.invoke(...)` calls with `fetch` to the Edge Function URL.
- Do the low-risk, self-contained ones first (`healthCheck`, `dashboardData`, `countStudentsBySchool`),
  then data-heavy ones (`importProcessor`, `scoreData`, `feesData`), then AI/messaging last.

### Phase 4 — File storage → Supabase Storage
- Create Supabase Storage buckets (public for logos/covers, private for passports/docs).
- Replace `UploadPublicFile` calls with the Supabase Storage helper.
- Migrate existing files and rewrite stored URLs.

### Phase 5 — Integrations → direct API keys
- `InvokeLLM` (AI Coach) → provider API (e.g. OpenAI) with your own key.
- `SendEmail` → provider (e.g. Resend) with your own key.
- Keep keys server-side (Edge Function secrets), never in the browser.

### Phase 6 — Hosting & cutover
- Remove `@base44/sdk` and `@base44/vite-plugin`; drop `app-params`.
- Deploy to your own host (e.g. Vercel / Netlify) from the GitHub repo.
- Point your domain at the new host. Verify all portals, uploads, email and AI end-to-end.

---

## Definition of done
- `@base44/sdk` and `@base44/vite-plugin` are gone from `package.json` and the code.
- No `base44.` calls remain anywhere in `src/`.
- Login, data, uploads, backend jobs, email and AI all work on Supabase + your host.
- The app is served from your own domain, not `*.base44.app`.
