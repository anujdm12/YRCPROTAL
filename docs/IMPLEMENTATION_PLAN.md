# YRC SYS 2.0 — Implementation Plan

## Phase 1: Architecture & Database Design (Current)
- Define monorepo structure (`apps/api`, `apps/web`, `packages/shared`, `db/`).
- Finalize normalized 31-table PostgreSQL schema with foreign keys, unique constraints, indexes, and non-destructive retention design.
- Finalize RBAC permission matrix and batch-relative semester credit logic.

## Phase 2: Backend, Migrations & Seeders
- Initialize root `package.json`, `packages/shared`, and `apps/api`.
- Implement SQL migration runner (`db/migrate.ts`) and idempotent institutional seed (`db/seed.ts`).
- Implement security layer: `scrypt` password hashing, JWT auth + `token_version` revocation, rate limiting, helmet, input validation with Zod, secure file uploads, audit logging.
- Implement all domain services & REST controllers:
  - Auth & password recovery
  - User & Role management
  - Departments & assignments
  - Volunteers & bulk Excel/CSV import
  - Batches, semesters, progression & enrollment history
  - Events, dynamic categories & batch-semester mapping
  - QR & manual attendance with duplicate prevention & audit logs
  - Semester-versioned activity requirements & dynamic credit eligibility engine
  - Scoped announcements & notifications
  - Role-scoped reports (CSV/XLSX/PDF data endpoints) & system settings

## Phase 3: Frontend Design System & Role Dashboards
- Initialize `apps/web` with Vite, React, TypeScript, Tailwind CSS, Framer Motion.
- Implement KJU YRC design system (crimson/obsidian/gold glassmorphic surfaces, Dynamic Island navigation pill, animated subtle background, responsive layout).
- Build all 22+ required pages with live API integration and zero static mock data.

## Phase 4: End-to-End Integration
- Connect every module, form, filter, QR scanner (camera + manual registration/token fallback for two-device workflows), bulk CSV/XLSX import, and PDF/XLSX/CSV export.
- Verify permission boundaries and department isolation across all roles.

## Phase 5: Automated Testing
- Set up Vitest + Supertest + PGlite (real Postgres engine in-memory per test suite).
- Test authentication, session invalidation, RBAC boundaries, cross-department data isolation, batch-relative semester mapping (same event counting for different semesters in different batches), QR duplicate prevention, manual attendance audit logs, volunteer deactivation preserving historical records, and credit eligibility calculation & snapshots.

## Phase 6: Deployment Preparation
- Configure `netlify.toml`, `netlify/functions/api.ts`, `.env.example`, build scripts, and `docs/DEPLOYMENT.md` (Netlify + Neon PostgreSQL + Backup & Recovery procedures).
- Run full typecheck, build, and automated test suite.
