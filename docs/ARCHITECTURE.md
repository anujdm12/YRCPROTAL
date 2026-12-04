# YRC SYS 2.0 — System Architecture & Technical Specification
**Institution:** Kristu Jayanti University (KJU), Bengaluru, India  
**System:** Youth Red Cross (YRC) Management System  
**Version:** 2.0.0

---

## 1. Architectural Overview

YRC SYS 2.0 is a centralized, single-institution web platform engineered exclusively for Kristu Jayanti University (KJU), Bengaluru. It is structured as a TypeScript monorepo:

```text
yrc-sys-2.0/
├── apps/
│   ├── api/                 # Express + TypeScript REST API & Netlify Function wrapper
│   └── web/                 # React + TypeScript + Vite + Tailwind + Framer Motion SPA
├── packages/
│   └── shared/              # Shared domain types, Zod validators, RBAC permission matrix
├── db/
│   ├── migrations/          # Versioned SQL migrations (PostgreSQL 16+ / Neon)
│   └── seeds/               # Idempotent institutional seeders (roles, categories, settings)
├── docs/                    # Architecture, schema, permission matrix, deployment & backup
├── netlify/
│   └── functions/           # Serverless API entrypoint wrapping apps/api
├── netlify.toml             # Netlify build, redirects, headers, and function configuration
└── package.json             # NPM workspace root scripts
```

### Core Architectural Principles
1. **Single-Institution Integrity:** Kristu Jayanti University (KJU), Bengaluru is permanently embedded in institutional headers, certificates, reports, and system settings. No multi-tenant SaaS abstraction leaks.
2. **Server-Side Authority:** All RBAC checks, department isolation boundaries, QR attendance validation, batch-semester mapping, and credit eligibility calculations are enforced strictly on the backend inside PostgreSQL transactions.
3. **Batch-Relative Semester Mapping:** Events never belong to a single global semester. `event_batch_semesters` maps `(event_id, batch_id, semester_id, batch_semester_id)` so one event (e.g., Blood Donation Camp on 2026-09-15) can count as **3rd Semester** for the **2026 Batch** and **1st Semester** for the **2027 Batch**.
4. **Non-Destructive Historical Retention:** Deactivating or suspending a volunteer sets account status flags while preserving all `academic_enrollments`, `attendance_records`, `volunteer_activities`, `certificates`, `eligibility_records`, and `audit_logs`.
5. **Dynamic Credit Eligibility Engine:** Eligibility (`ELIGIBLE` / `NOT_ELIGIBLE`) is dynamically recomputed whenever attendance, certificates, or semester credit rules change, while preserving immutable historical snapshots when a semester closes or is manually snapshotted.

---

## 2. Technology Stack

| Layer | Technology | Rationale |
|---|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, Framer Motion | Fast SPA, strict type safety, fluid Dynamic Island & glassmorphic transitions |
| Data Visualization | Custom responsive SVG / Chart components | Zero bloat, exact YRC crimson/obsidian/gold theme alignment |
| QR & Document Tools | `qrcode.react`, `html5-qrcode`, `xlsx`, `jspdf`, `jspdf-autotable` | In-browser camera QR scanning, two-device workflow, real Excel/CSV/PDF export & bulk import |
| Backend | Node.js, TypeScript, Express.js, Zod | Clean modular REST API, strict input validation, works on Node server & Netlify Functions |
| Security | `scrypt` (Node crypto) password hashing, JWT + httpOnly refresh/session or Bearer with `token_version`, `helmet`, `express-rate-limit`, CSRF double-submit / Origin guard, `multer` magic-byte upload checks | Zero native C++ build friction, strong cryptographic guarantees, instant session invalidation |
| Database | PostgreSQL (Neon / PostgreSQL 16+), `pg` driver, `@electric-sql/pglite` for isolated test suite | Full relational integrity, transactions, indexes, foreign keys |
| Hosting | Netlify (Frontend + Netlify Functions) + Neon PostgreSQL | Seamless CI/CD, managed TLS, serverless scaling |

---

## 3. Visual Identity & Design System

- **Primary Brand Crimson:** `#C8102E` (Red Cross Red), Hover `#E11D48`, Deep Crimson `#880D1E`
- **Institutional Gold Accent:** `#D97706` / `#F59E0B` (KJU Excellence & Academic Badges)
- **Glassmorphic Surfaces:** Obsidian `#090A0F` base, Carbon `#11131B` cards, `rgba(20, 23, 33, 0.72)` frosted mirror panels with `1px solid rgba(255, 255, 255, 0.08)` borders and subtle crimson top-edge specular highlights.
- **Status Semantics:**
  - `ELIGIBLE` / Verified / Present: Emerald `#10B981`
  - `NOT_ELIGIBLE` / Attention / Rejected: Crimson Rose `#F43F5E`
  - Pending / In Progress: Amber `#F59E0B`
- **Navigation:** Floating Dynamic Island-inspired top pill for global quick status, notifications, role context, and command navigation + collapsible glass rail on desktop & bottom adaptive bar on mobile.
- **Typography:** `Plus Jakarta Sans` (display/headings), `Inter` (body UI), `JetBrains Mono` (registration numbers, QR tokens, timestamps, audit IDs).

---

## 4. API Architecture

All API endpoints live under `/api/v1`:

- `/api/v1/health` — System health & database readiness
- `/api/v1/auth` — Login, volunteer self-registration, logout (session invalidation), refresh/me, forgot-password, reset-password, change-password
- `/api/v1/users` — Super Admin user account management, role assignment, suspension, session revocation
- `/api/v1/departments` — Department CRUD, department assignments (admins, leaders, joint secretaries), stats & history
- `/api/v1/volunteers` — Volunteer directory, search/filter, individual registration, bulk Excel/CSV import, profile, status toggle, QR pass
- `/api/v1/batches` — Academic batches CRUD, semester definitions, batch-semester lifecycle & batch progression
- `/api/v1/events` — Event categories CRUD, event CRUD, publish/unpublish, batch-semester mappings, participant registration, documentation upload, event analytics
- `/api/v1/attendance` — QR scan validation & marking, manual attendance marking, bulk attendance, attendance corrections with mandatory reason & audit trail, volunteer/department history
- `/api/v1/certificates` — Volunteer certificate submission (e.g. ICRC), coordinator/admin verification/rejection
- `/api/v1/eligibility` — Configurable credit requirements & rules, automatic recalculation, volunteer eligibility view (`ELIGIBLE`/`NOT_ELIGIBLE`), admin detailed breakdown, historical snapshots
- `/api/v1/announcements` — Scoped announcements (University, Department, Batch, Event), scheduling, expiry, read/unread tracking, notifications
- `/api/v1/reports` — Role-scoped analytics & CSV / XLSX / PDF downloadable reports
- `/api/v1/settings` — University settings, audit logs viewer, backup/export trigger
- `/api/v1/dashboard` — Role-tailored live aggregated dashboard metrics (zero hardcoded figures)
