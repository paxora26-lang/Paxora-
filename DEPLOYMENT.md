# PaxoraEdu — Deployment & Operations Guide

PaxoraEdu runs both the React SPA (`dist/`) and the Express API (`/api/*`) in two supported hosting architectures:

1. **Node.js Full-Stack Server** (`server.ts` — Render, Railway, Fly.io, Google Cloud Run, VPS, AI Studio)
2. **Netlify Static + Serverless Functions** (`dist/` + `netlify/functions/api.ts`)

---

## 1. Prerequisites: Supabase Database Migrations (Manual SQL Execution)

Before going live, verify these migrations in `supabase/migrations/` have been applied in order in your Supabase SQL Editor:

1. `021a_preflight_integrity_audit.sql` (inspect any orphaned tenant/user rows)
2. `021_supabase_auth_and_helper_functions.sql`
3. `022_strict_tenant_rls_policies.sql`
4. `023_login_dashboard_indexes.sql` *(composite indexes for fast login & dashboard queries)*
5. `024_harden_school_user_escalation_guard.sql` *(blocks direct client `school_id`, `role`, and `account_status` privilege escalation)*

> Keep `022_rollback_strict_rls.sql` strictly as an emergency rollback script — do not run it in normal deployments.

---

## 2. Environment Variables

Copy `.env.example` to `.env` (for local dev) or configure them in your host's environment dashboard. **Never commit `.env` or put server secrets into `VITE_*` variables.**

### Client (Public)
- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — Supabase public anon key
- `VITE_API_BASE_URL` — *(Optional)* Leave empty for same-origin `/api/*` (Node `server.ts` or Netlify Functions). Set only if frontend and backend are deployed on separate origins.

### Server (Private / Secret)
- `SUPABASE_URL` — Supabase project URL
- `SUPABASE_ANON_KEY` — Supabase public anon key
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key (required for `/api/auth/*` and `/api/admin/*`)
- `GEMINI_API_KEY` — *(Optional)* Enables AI Academic Coach (`/api/ai/generate`)
- `RESEND_API_KEY` / `EMAIL_FROM` or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — *(Optional)* Transactional email delivery
- `GOOGLE_CALENDAR_ACCESS_TOKEN` — *(Optional)* Server-level Google Meet fallback

---

## 3. Option A — Deploy to Netlify (SPA + Netlify Functions)

The repository includes `netlify.toml` and `netlify/functions/api.ts`:

- **Build command**: `npm run build`
- **Publish directory**: `dist`
- **Functions directory**: `netlify/functions` (`node_bundler = "esbuild"`, `NODE_VERSION = "20"`)
- **API Routing**: `/api/*` → `/.netlify/functions/api/:splat` (`status = 200`, evaluated before the `/*` → `/index.html` SPA fallback)
- **Security Headers**: `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`

Steps:
1. Push repository to GitHub.
2. Import the repository in Netlify (settings auto-load from `netlify.toml`).
3. Add all Client and Server environment variables in **Site configuration → Environment variables**.
4. Trigger deploy and verify `GET https://<your-site>.netlify.app/api/health` returns `"status": "ok"` with `"runtime": "netlify-function"`.

---

## 4. Option B — Deploy to a Node.js Host (Render, Railway, Fly.io, Cloud Run)

- **Build command**: `npm ci && npm run build`
- **Start command**: `NODE_ENV=production npm start` (runs `node server.ts` on `0.0.0.0:$PORT`, defaulting to port `3000`)
- Verify `GET https://<your-host>/api/health` returns `"status": "ok"` with `"runtime": "node-express"`.

---

## 5. GitHub Readiness Checklist

- `.gitignore` excludes `.env`, `.env.*` (except `!.env.example`), `node_modules`, `dist`, `.netlify`, `.playwright-cli`, and local logs.
- Run pre-push verification locally:
  ```bash
  npm run typecheck
  npm run lint
  npm test
  npm run build
  ```
