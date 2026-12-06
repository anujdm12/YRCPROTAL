# YRC Management Portal QA Audit

**Audit date:** 2026-12-06 (Asia/Calcutta)  
**Assessment:** **NOT PRODUCTION READY**

## Executive summary

The local production build, TypeScript checks, and isolated API test suite pass. The test suite uses an in-memory PGlite database; no production database writes were made. A read-only request to the deployed health endpoint returned **HTTP 503 / `DATABASE_MIGRATIONS_PENDING`**, so production API availability and login readiness are not established. Browser automation could not read the deployed page, and no production account credentials or deployment logs were available. The live UI, role-by-role workflows, and production data integrity therefore remain unverified.

The source tree contains 21 page modules, 15 API route modules, and 74 route declarations. This is a broad code and backend audit, not a claim that every page and endpoint was manually exercised.

## Results

| Check | Result | Evidence / limits |
|---|---|---|
| Existing and added automated API tests | **PASS** | 25 tests across 2 files, all pass using in-memory PGlite. Includes auth, RBAC, cross-department scoping, registration, event attendance, eligibility, reports, batch progression, and the semester-status regression case. |
| Production build | **PASS** | `npm run build` completed; Vite produced the production bundle. |
| TypeScript checks | **PASS** | `npm run typecheck` completed successfully after the follow-up semester changes. |
| Deployed API health | **FAIL** | Read-only `GET https://yrc-kju.netlify.app/api/v1/health` returned HTTP 503 with `DATABASE_MIGRATIONS_PENDING`. The deployed DB was not queried directly. |
| Deployed frontend / protected-route refresh | **BLOCKED** | Chrome was open to `/batches`, but browser content capture failed and browser-provider access was unavailable. A separate read-only GET attempt from PowerShell failed at the client layer, so it is not counted as a site failure. |
| Production login and all-role UI workflows | **BLOCKED** | No role test accounts were provided; no credentials were used. |
| Production DB integrity, deployment logs, and file persistence | **BLOCKED** | No direct production DB or Netlify dashboard access was used. |
| Local responsive and visual UI review | **BLOCKED** | Browser screenshot/accessibility capture failed; source review and successful frontend build do not establish visual correctness. |

**Count:** 26 executed checks/cases comprising 25 passing automated tests and 1 failing production health check. Build and typecheck are reported separately as validations. Additional checks are blocked as listed above.

## Confirmed issues

### HIGH — Production health endpoint reports pending database migrations

- **Reproduction:** Send `GET https://yrc-kju.netlify.app/api/v1/health`.
- **Expected:** HTTP 200 and `status: HEALTHY` with the required schema marker.
- **Actual:** HTTP 503 with `error.code = DATABASE_MIGRATIONS_PENDING` and message “Database setup is incomplete. Apply the latest migrations before signing in.”
- **Root-cause evidence:** Current source requires `009_department_convenors.sql` in `schema_migrations` before health is healthy: [app.ts](apps/api/src/app.ts), health-check handler. The response does not reveal whether production is missing that migration or running a stale deployment; this requires checking the deployed migration table and function version.
- **Fix:** None applied. The audit explicitly avoided running migrations or seed scripts against the hosted database.
- **Impact:** Production login readiness and API health are not established. Treat release readiness as blocked until the migration/deployment state is corrected and health returns 200.

### MEDIUM — Event documentation has no user-facing download path

- **Reproduction:** Upload documentation on an event, then revisit the event details.
- **Expected:** Authorized users can open or download the uploaded attachment.
- **Actual:** The UI lists only the filename and size. The API saves attachment metadata but exposes no download route in the event flow; the persisted storage path is not a user-facing URL.
- **Root-cause evidence:** [EventDetailsPage.tsx](apps/web/src/pages/EventDetailsPage.tsx) renders filename/size only; [events.routes.ts](apps/api/src/routes/events.routes.ts) inserts metadata on upload and returns metadata in event detail, with no corresponding file retrieval handler. [upload.ts](apps/api/src/middleware/upload.ts) writes Netlify uploads under `/tmp/yrc-uploads`, which is ephemeral function storage and is not suitable as durable shared file storage across serverless invocations.
- **Fix:** None applied. A reliable repair needs durable object storage and an authorization-checked download flow; `/tmp` cannot safely serve as persistence.
- **Impact:** Uploaded documentation may be inaccessible after upload and may not persist between function invocations.

## Changes made during this audit

- Added a PGlite integration case for semester status authorization, updating non-current slots to `COMPLETED`/`UPCOMING`, and rejecting direct changes to the current active slot. The regression is in [yrc.integration.test.ts](apps/api/src/__tests__/yrc.integration.test.ts).
- The semester-management changes already present in the workspace were included in this run: [BatchesPage.tsx](apps/web/src/pages/BatchesPage.tsx) now exposes `UPCOMING`, `ACTIVE`, and `COMPLETED`; setting `ACTIVE` uses progression. [batches.routes.ts](apps/api/src/routes/batches.routes.ts) adds the permission-protected status endpoint and prevents bypassing progression for the active semester. Their regression test passed.
- The initial-semester selector now presents a loading/unavailable state and clamps its selection to the configured semester count. The browser could not be used to visually verify this UI.

## Security and architecture review

- API source applies Helmet, allowlisted CORS, cookie-origin checks for state-changing requests, rate limits, auth middleware, and permission checks. Passwords use Node scrypt; access tokens are held in memory by the frontend and refresh uses credentials-included requests.
- Upload handling checks allowed MIME types, size limits, and magic bytes. This does not resolve the durability/download issue above.
- Parameterized SQL is used in the reviewed query paths. No obvious `dangerouslySetInnerHTML` use was found in the frontend search. These are source-level observations, not a penetration test.
- The integration suite verifies selected Super Admin, Department Admin, Department Leader, Joint Secretary, and Volunteer workflows, including cross-department isolation and shared leadership. Direct URL behavior and every role/endpoint combination were not manually tested.
- No credentials or secret values are included in this report. No production data was created, changed, or deleted.

## Coverage gaps / blocked work

- Manual UI testing of all 21 page modules, responsive breakpoints, forms, loading/error/empty states, navigation, and browser console.
- Independent sign-in and permission tests for all five roles using dedicated safe test accounts, including both shared departments.
- Direct-URL and API authorization attempts across the full route surface.
- Live volunteer, event, attendance, eligibility, and dashboard number reconciliation against a safe database fixture.
- Real CSV/XLSX/PDF download inspection and comparison against database results.
- Production DB constraints/orphan checks, migrations, persistence, race behavior, and safe transaction verification.
- Netlify function logs, environment-variable validation, deployed bundle/version confirmation, and post-migration health verification.
- Attachment retrieval and durable storage verification.

## Recommendations

1. Have the database/deployment owner inspect `schema_migrations` in the production database and confirm deployment version; apply the missing migration only through the approved production change process, then repeat the read-only health check.
2. Move event files to durable object storage and add a permission-checked retrieval route plus a download/open control; test across separate function invocations.
3. Run the remaining UI and role checks against a dedicated non-production environment with test accounts and disposable records. Compare report exports and dashboard totals with the fixture database.
4. Re-run this audit’s blocked checks after the production health endpoint returns 200; do not label the portal production ready until those checks pass.

## Follow-up: four-semester cohort setup from `YRC SYS`

Read the source project documentation and its `yrc.db` database in read-only mode. The database contains four semester definitions (`Semester 1`–`Semester 4`) and 186 student records under `2026 batch`; the cohort notes also specify future `2027 Cohort` and `2028 Cohort` labels. No student names, registration numbers, or other personal records were copied.

The current portal now uses the source project’s four-semester model for newly created batches and added semester slots. The create dialog defaults to the documented next intake, `2028 Cohort`, and Semester 1 is the initial active-semester default. The selector renders four numbered options immediately from the selected total instead of waiting for `/batches` to finish loading. Freshly seeded batch timelines now create four slots. Existing batch history and lifecycle states are not rewritten based on the legacy database because that database does not define the same per-batch `ACTIVE`/`UPCOMING`/`COMPLETED` state model.

Follow-up validation: **25/25 PGlite tests passed**, `npm run build` passed, and `npm run typecheck` passed. The selector is verified by code/build only; browser capture remains unavailable. Creating the batch still requires the API/database to be healthy; the deployed health endpoint remains 503 until its migration issue is addressed.
