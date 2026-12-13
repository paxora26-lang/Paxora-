# PaxoraEdu — Multi-Tenant School Management SaaS

PaxoraEdu is a multi-tenant school administration, academic, finance, and communication platform built with React 18, TypeScript/JSDoc, Vite 6, Tailwind CSS, Express 5, and Supabase (PostgreSQL + Auth + Row Level Security).

## Portals

- **Public Entry**: `/`
- **School Admin Portal**: `/login/admin` → `/admin`
- **Staff Portal**: `/login/staff` → `/staff`
- **Student Portal**: `/login/student` → `/student`
- **Parent Portal**: `/login/parent` → `/parent`
- **Platform Super Admin Portal**: `/superadmin/login` → `/superadmin`

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and set your Supabase credentials (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) and optional AI/email keys.
3. Start the full-stack development server (Express API + Vite frontend on port `3000`):
   ```bash
   npm run dev
   ```

## Quality & Verification Commands

- `npm run typecheck` — Run TypeScript type checks across client, server, and Netlify functions
- `npm run lint` — Run ESLint
- `npm test` — Run unit tests (`server/authHelpers.test.ts` & `src/lib/portalLogic.test.ts`)
- `npm run build` — Build production frontend bundle (`dist/`)

## Deployment

See `DEPLOYMENT.md` for step-by-step instructions covering:
- **Node.js Full-Stack Hosting** (`npm run build && NODE_ENV=production npm start`)
- **Netlify Full-Stack Hosting** (`dist/` SPA + `/api/*` via `netlify/functions/api.ts`)
- **Required Supabase SQL Migrations** (`021`–`024`)
- **GitHub Repository Setup**
