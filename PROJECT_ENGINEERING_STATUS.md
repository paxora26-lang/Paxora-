# PaxoraEdu — Project Engineering Status

> Persistent engineering status log for the multi-tenant School Management SaaS platform.
> Last updated: 2026-12-12 (Final Engineering, Security & Deployment Hardening)

---

## 1. Project Architecture Overview

- **Product**: **PaxoraEdu** — multi-tenant School Management SaaS platform (React 18 + TypeScript/JSDoc + Vite 6 + Express 5 + Supabase PostgreSQL/Auth/RLS).
- **Frontend Stack**:
  - React `18.2.0` SPA bundled with Vite `6.1.0` (`@vitejs/plugin-react` + `@base44/vite-plugin`).
  - Routing: `react-router-dom` `7.x` (`src/App.jsx`) with lazy-loaded routes (`src/lib/lazy.js`) and prefetching (`src/lib/routePrefetch.js`).
  - Data Layer: `@tanstack/react-query` `5.x`, school/branch-scoped proxy (`src/api/base44Client.js`), Super Admin client (`src/lib/superAdminClient.js`), and `apiFetch` (`src/lib/apiClient.js`, supporting same-origin `/api/*` or optional `VITE_API_BASE_URL`).
  - Styling & UI System: Tailwind CSS `3.4.x` (`src/index.css` with responsive `.table-responsive-cards`, mobile touch targets excluding compact checkboxes/switches/radios, and safe-area insets) + Radix UI primitives (`src/components/ui/`).
- **Backend / Dual-Host API Stack**:
  - Shared Express 5 app factory (`server/app.ts`) exposing `/api/health`, `/api/auth/*`, `/api/admin/*`, and `/api/*` integrations (Gemini AI, Resend/SMTP/Gmail email, Google Meet).
  - **Node.js Server (`server.ts`)**: Full-stack server on `0.0.0.0:$PORT` (`npm run dev` / `npm start`).
  - **Netlify Serverless Adapter (`netlify/functions/api.ts`)**: Wraps `createApiApp()` with `serverless-http`, wired via `netlify.toml` (`/api/*` → `/.netlify/functions/api/:splat` before the `/*` SPA fallback).

---

## 2. Completed Phases (Verified)

1. **Security & Database Migration Hardening**: `COMPLETED`
   - Removed permissive `user_metadata` fallback from authoritative token verification (`server/supabase.ts`, `server/routes/auth.ts`).
   - Hardened client auth state and route guards (`src/lib/schoolAuth.jsx`, `src/lib/platformAuth.jsx`, `src/components/auth/ProtectedRoute.jsx`).
   - Added `supabase/migrations/024_harden_school_user_escalation_guard.sql` to reinforce column-level privilege escalation protection on `school_users`.
2. **TypeScript, Build, Dependency & Test Cleanup**: `COMPLETED`
   - Eliminated all TypeScript errors (`npm run typecheck` passes with `0` errors across `src/`, `server/`, `server.ts`, and `netlify/functions/`).
   - Resolved case-colliding unused `src/components/ui/pagination.jsx` (`TS1261`).
   - Pruned 12 unused boilerplate packages from `package.json`.
   - Unit tests (`npm test`) and ESLint (`npm run lint`) pass cleanly.
3. **UI/UX & Mobile Responsiveness Audit**: `COMPLETED`
   - Restored `.table-responsive-cards` in `src/index.css` so `<Table responsive>` tables (`ManageStudents`, `ManageStaff`, `AdminAttendance`, `AdminFees`, `AllSchools`) stack cleanly as labeled cards on `<768px` viewports.
   - Excluded checkboxes, switches, radios, and `data-compact="true"` links from the 44px touch `min-height` override so mobile form controls retain proper proportions.
   - Upgraded `AdminFees`, `AllSchools`, `SuperAdminDashboard`, `DashboardLayout`, `PortalEntry`, `PortalLogin`, and `PlatformLogin` for accessible landmarks, semantic `<Link>`/`<button>` controls, `aria-label`s, and clean mobile hit areas.
4. **Netlify, Node.js & GitHub Deployment Readiness**: `COMPLETED`
   - Extracted `server/app.ts` and added `netlify/functions/api.ts` + updated `netlify.toml` (with security headers, Node 20 build env, `esbuild` bundler, and `/api/*` redirect before `/*`).
   - Fixed `.gitignore` (`!.env.example`, `.netlify`, `.playwright-cli`), cleaned `.env.example`, and updated `README.md` & `DEPLOYMENT.md`.

---

## 3. Pending User Actions (External Infrastructure)

1. **Apply SQL Migrations in Supabase Dashboard**:
   - Confirm `021a`, `021`, `022`, `023_login_dashboard_indexes.sql`, and `024_harden_school_user_escalation_guard.sql` have all been executed in the target Supabase SQL Editor.
2. **GitHub Remote & Host Env Setup**:
   - Initialize/push to your GitHub remote (`git init` if starting a fresh repo) and configure environment variables from `.env.example` in Netlify or your Node host dashboard.
