# Super School — Web Platform (Next.js)

Modern rebuild of the **Super School** management & fundraising platform, migrated from a
legacy Laravel 8 monolith to **Next.js (App Router)**. This repository currently contains
the **project foundation only** — architecture, tooling, and shared infrastructure. Feature
modules are migrated incrementally.

> **Source of truth:** [`../CLAUDE.md`](../CLAUDE.md) documents the legacy app and the
> migration plan. [`../folder_structure.md`](../folder_structure.md) defines the target
> architecture. Read both before adding features.

---

## Overview

The platform serves four tiers off one codebase (see `CLAUDE.md` §4):

- **Public storefront** — fundraising events, tickets, sponsorships, donations, gift cards.
- **Admin panel** (`/admin`) — gift cards, pledges, platform administration.
- **School management portal** (`/school-admin`) — students, attendance, staff, payroll,
  assessments, incidents, messaging, calendar, documents.
- **Mobile API** (`/api`) — JSON endpoints for the Teacher/Parent/Student apps.

## Tech Stack

| Area               | Choice                                                        |
| ------------------ | ------------------------------------------------------------- |
| Framework          | **Next.js 16** (App Router, Turbopack) · **React 19.2**       |
| Language           | **TypeScript** (strict)                                       |
| Styling            | **Tailwind CSS v4** + **shadcn/ui** (Base UI registry)        |
| Data fetching      | **TanStack Query** + **Axios**                                |
| State              | **Zustand**                                                   |
| Forms / validation | **React Hook Form** + **Zod**                                 |
| Tables             | **TanStack Table**                                            |
| Notifications      | **Sonner** (toasts)                                           |
| Icons              | **Lucide React**                                              |
| Styling utils      | **clsx**, **tailwind-merge**, **CVA**                         |
| Dates              | **date-fns**                                                  |
| Animation          | **Motion** (`motion`)                                         |
| Env validation     | **@t3-oss/env-nextjs**                                        |
| Tooling            | ESLint (flat) · Prettier · Husky · lint-staged · EditorConfig |

### Notable modern choices (and why)

- **Sonner instead of `react-hot-toast`** — actively maintained, accessible, the toast lib
  shadcn/ui ships by default, with promise/async toasts and richer theming.
- **Motion (`motion`) instead of `framer-motion`** — `motion` is the current package name
  for the same library (Framer Motion rebranded); it's the maintained, React 19-ready line.
- **@t3-oss/env-nextjs** — fail-fast, type-safe env validation enforcing the server/client
  boundary, instead of scattered `process.env` access.
- **shadcn/ui (Base UI registry)** — the latest shadcn builds on **Base UI** (the Radix
  successor). Components use a **`render` prop** (not `asChild`) — keep this in mind.

## Requirements

- **Node.js ≥ 20.9** (project uses Node 22)
- npm (lockfile committed)

## Getting Started

```bash
# 1. Install dependencies
npm install

# 2. Create your local env file
cp .env.example .env.local   # then fill in values (placeholders work for the foundation)

# 3. Start the dev server (Turbopack)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

> Env vars are validated by `src/config/env.ts`. During early migration, `.env.local` sets
> `SKIP_ENV_VALIDATION=1` so the app boots without real service credentials.

## Available Scripts

| Script                 | Description                                     |
| ---------------------- | ----------------------------------------------- |
| `npm run dev`          | Start the dev server (Turbopack).               |
| `npm run build`        | Production build.                               |
| `npm run start`        | Serve the production build.                     |
| `npm run lint`         | Lint with ESLint.                               |
| `npm run lint:fix`     | Lint and auto-fix.                              |
| `npm run format`       | Format all files with Prettier.                 |
| `npm run format:check` | Check formatting without writing.               |
| `npm run type-check`   | TypeScript check (`tsc --noEmit`).              |
| `npm run check`        | Run type-check + lint + format check (CI gate). |

## Folder Structure

```
src/
├── app/                # ROUTING ONLY (App Router) — thin layer
│   ├── (public)/       # public storefront
│   ├── (auth)/         # login surfaces
│   ├── admin/          # admin panel (role 1)
│   ├── school-admin/   # school portal (roles 1,2,5)
│   ├── user/           # frontend-user dashboard (role 4)
│   ├── api/            # JSON route handlers (mobile API + webhooks)
│   ├── layout.tsx      # root layout (fonts, metadata, providers)
│   ├── loading.tsx · error.tsx · global-error.tsx · not-found.tsx
├── features/           # FEATURE MODULES (empty until migrated) — see features/README.md
├── server/             # BACKEND-ONLY code (db, repositories, auth, integrations, jobs…)
├── shared/ui/          # composed app-level components (DataTable, PageHeader, states…)
├── components/
│   ├── ui/             # shadcn/ui primitives (Base UI)
│   └── layout/         # sidebar, header, breadcrumbs, dashboard shell, nav config
├── providers/          # theme · query · auth · app-providers composition
├── stores/             # Zustand stores (auth, ui)
├── hooks/              # reusable hooks
├── lib/                # framework-agnostic utils (api-client, format, metadata, validations)
├── config/             # env, constants, routes, permissions, site, fonts
├── types/              # global + API types
└── proxy.ts            # routing-layer guard (Next 16's renamed `middleware`)
```

Full rationale: [`../folder_structure.md`](../folder_structure.md).

## Development Workflow

1. Branch from the default branch.
2. Build within a `features/<module>` per the per-feature convention
   (`components/`, `services/`, `schemas.ts`, `types.ts`, `index.ts`). See
   `src/features/README.md`.
3. Keep `app/` thin — pages compose feature components; logic lives in `features/`/`server/`.
4. Server-only code goes in `src/server/**` (guarded with `import "server-only"`).
5. Run `npm run check` before pushing. The **Husky pre-commit hook** runs `lint-staged`
   (ESLint + Prettier) on staged files automatically.

## Coding Standards

- **TypeScript strict** (`noUncheckedIndexedAccess`, `noImplicitOverride`, …). No `any`.
- **Imports**: absolute via the `@/*` alias; ordered/sorted by Prettier.
- **Components**: `kebab-case.tsx` filenames; named exports for shared modules.
- **Services / repos / schemas**: `name.service.ts`, `name.repository.ts`, `name.schema.ts`.
- **No hardcoded values**: routes → `@/config/routes`, enums/roles → `@/config/constants`,
  env → `@/config/env`.
- **Styling**: Tailwind utility classes via `cn()`; variants via CVA.
- **No raw `process.env`** outside `@/config/env`. **No secrets in code.**
- Barrel exports (`index.ts`) define each module's public surface.

## Database (Prisma)

The app uses **Prisma 7** against the **existing legacy MySQL/MariaDB database**
(`school_management_new`), reused as-is during migration (see `CLAUDE.md` §6).

- **Introspected, not authored:** the schema was generated via `prisma db pull` (92 tables).
  Do not hand-edit models to change structure; re-pull if the DB changes.
- **Engine-less client + driver adapter:** Prisma 7 uses the new `prisma-client`
  generator (output: `src/generated/prisma`, gitignored) and requires a runtime driver
  adapter. We use **`@prisma/adapter-mariadb`** (XAMPP ships MariaDB).
- **Single-source env:** `DATABASE_URL` lives only in `.env.local`; `prisma.config.ts`
  loads it via `dotenv` so the Prisma CLI and Next.js share one file.
- **Usage:** `import { db } from "@/server/db";` (server-only). Model/enum types come from
  `@/generated/prisma`.
- **Readiness probe:** `GET /api/health/db` runs a live `SELECT 1` through the full stack.

Prisma scripts: `npm run db:pull` · `db:generate` · `db:studio` · `db:format`.
`postinstall` runs `prisma generate` (the client is gitignored, so regenerate after install).

> **Note:** the generated client is engine-less; querying requires the adapter, already
> wired in `src/server/db/client.ts` (singleton, dev hot-reload safe).

## Migration Status

✅ **Foundation** — architecture, tooling, shared infra, app shell, design-aligned portal shell.
✅ **Data layer** — Prisma 7 connected to the legacy DB; 92 tables introspected; client wired
and verified end-to-end (model queries return live data).
✅ **Authentication & RBAC** — custom JWT + httpOnly cookie sessions (`jose`) + `bcryptjs`
(verifies legacy `$2y$` hashes). Web logins for admin / school-admin / user tiers, Twilio OTP,
and a mobile Bearer-token API under `/api/auth/*`. Tier guards live in `src/proxy.ts`.
Verified end-to-end against the live DB.
⏳ **Next** — feature-by-feature migration per `CLAUDE.md` §11 (Students first); wire OTP/email
delivery when Twilio/SendGrid are enabled.

### Auth quick reference

- **Web sessions:** `import { getCurrentUser, requireUser } from "@/server/auth/session"`.
- **Client context:** `import { useAuth } from "@/providers/auth-provider"`.
- **Server actions:** `loginAction`, `logoutAction`, OTP & reset actions in `@/features/auth`.
- **Mobile API:** `POST /api/auth/login` → `{ data: { …user, access_token }, message, status }`;
  send `Authorization: Bearer <token>` to protected endpoints; `GET /api/auth/me`.
- **Tiers** (`src/proxy.ts`): `/admin`→role 1, `/school-admin`→roles 1/2/5, `/user`→role 4.
- **Web login is phone + OTP only** (no password), via Twilio Verify — matching the
  reference design. The mobile API retains password login for app parity.
- Set a strong `AUTH_SECRET` in `.env.local` (already generated for dev). Phone OTP uses
  `DEFAULT_COUNTRY_CODE` (default `+1`).

## Theme

The UI matches the **SuperSchool** design: terracotta primary (`#d85a30`) on a warm stone
neutral palette (single light theme — no theme switching), defined in
`src/app/globals.css`. The brand mark lives in
`src/components/layout/logo.tsx`.

No business feature logic (students, attendance, …) has been migrated yet.
