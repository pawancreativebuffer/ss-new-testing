# `server/` — backend-only code

Everything here is **server-only** (guarded with `import "server-only"`) and must never
be imported into client components. Maps to the legacy Laravel backend (CLAUDE.md §8).

```
server/
├── db/             # ORM client (reuse legacy MySQL during migration)
├── repositories/   # data access (one per aggregate)
├── auth/           # session/JWT, role guards (ports custom middleware)
├── security/       # crypto/token helpers (replaces legacy hardcoded AES keys)
├── audit/          # activity_logs / auth_logs equivalents (LogsActivity trait)
├── integrations/   # one client per external service:
│   ├── stripe/  square/  twilio/  firebase/  pusher/  sendgrid/
├── pdf/            # invoice/ticket/assessment generation (DomPDF → Puppeteer)
├── barcode/        # ticket barcode/QR
├── excel/          # exports (maatwebsite/excel → exceljs)
├── mail/           # transactional email (React Email + provider)
├── jobs/           # scheduled tasks (reminders, queued notifications, phone sync)
├── storage/        # uploaded-file handling (local/S3)
└── http.ts         # JSON-envelope helpers for app/api route handlers
```

> **Foundation status:** placeholder stubs only. Implement during the relevant migration
> phase (CLAUDE.md §11). All credentials come from `@/config/env` — never `process.env`.
