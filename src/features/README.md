# `features/` — feature modules

The heart of the app. Each subfolder is a **self-contained domain module** that backs
**both** the web UI and the mobile JSON API (replacing the legacy Laravel `Api/` +
`schoolManagement/` controller duplication — see `../../CLAUDE.md` §2, §4).

> **Foundation status:** folders are scaffolded but intentionally **empty** (`.gitkeep`).
> No business logic has been migrated yet. Add it module-by-module per the migration plan
> in `CLAUDE.md` §11.

## Per-feature convention

```
features/<name>/
├── components/     # feature-specific React components
├── services/       # business logic (calls server/repositories, integrations)
├── hooks/          # feature data hooks (TanStack Query) — add when needed
├── schemas.ts      # Zod schemas (compose from src/lib/validations.ts)
├── types.ts        # feature types
└── index.ts        # public barrel — the ONLY surface other modules import
```

Rules:

- Cross-feature imports go through the feature's `index.ts` barrel only.
- Server-only logic belongs in `src/server/**`, not here.
- Shared, app-level UI belongs in `src/shared/ui`; base primitives in `src/components/ui`.

## Modules (mapped to CLAUDE.md §4)

`auth`, `students`, `teachers`, `parents`, `rooms`, `attendance`, `payroll`, `shifts`,
`assessments`, `incidents`, `medical`, `calendar`, `documents`, `notes`, `media`,
`questionnaires`, `messaging`, `notifications`, `fundraising`, `giftcards`, `camp`,
`pledges`, `vacancies`, `cart`, `settings`, `logs`.
