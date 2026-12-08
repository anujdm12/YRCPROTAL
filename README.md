# YRC SYS 2.0 — Kristu Jayanti University (KJU), Bengaluru

Production-ready **Youth Red Cross (YRC) Management System** engineered exclusively for **Kristu Jayanti University (KJU), Bengaluru, India**.

## Key Capabilities
- **5-Tier Role-Based Access Control:** Super Admin, Department Admin, Department Leader, Joint Secretary, and Volunteer with strict server-side authorization & department data isolation.
- **Batch-Relative Semester Mapping:** Academic batches (2026, 2027, future cohorts) progress independently; a single event can map to different semesters for different batches.
- **QR & Manual Attendance:** Volunteer QR ID passes, camera QR scanning + handheld/registration fallback, duplicate prevention, and audited attendance corrections.
- **Credit Eligibility Engine:** Independently versioned activity requirements for each batch-semester, verified participation checks, real-time recalculation, and immutable historical snapshots.
- **Reports & Exports:** 8 institutional reports exportable as CSV, Excel (`.xlsx`), and KJU-branded PDF.

## Quick Start (Local Development)

```bash
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:4000/api/v1`

## Verification Commands

```bash
npm run typecheck
npm test
npm run build
```

## Documentation
- [Architecture Specification](docs/ARCHITECTURE.md)
- [RBAC & Domain Logic](docs/RBAC_AND_DOMAIN_LOGIC.md)
- [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [Deployment & Backup Guide](docs/DEPLOYMENT.md)
