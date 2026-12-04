# YRC SYS 2.0 — Role-Based Access Control (RBAC) & Permission Matrix

Every API route enforces:
1. **Authentication (`requireAuth`)**: Verifies JWT signature, checks user `status === 'ACTIVE'`, and verifies `token_version` matches the database (allowing immediate global session invalidation on suspension, role change, or password reset).
2. **Permission Check (`requirePermission(perm)`)**: Evaluates the user's backend-stored role permissions. Frontend role claims are never trusted.
3. **Department Scope Isolation (`enforceDepartmentScope`)**: For `DEPARTMENT_ADMIN`, `DEPARTMENT_LEADER`, and `JOINT_SECRETARY`, all volunteer queries, event management (for department-scoped events), attendance queries, eligibility breakdowns, and reports are strictly filtered by the user's active `department_assignments` in PostgreSQL. Attempting to access another department's private records returns `403 Forbidden`.

---

## Role Hierarchy

| Code | Role Name | Scope |
|---|---|---|
| `SUPER_ADMIN` | Super Admin | University-wide (Kristu Jayanti University) |
| `DEPARTMENT_ADMIN` | Department Admin | Assigned Department(s) only |
| `DEPARTMENT_LEADER` | Department Leader | Assigned Department(s) only |
| `JOINT_SECRETARY` | Joint Secretary | Assigned Department(s) only (assistive) |
| `VOLUNTEER` | Volunteer | Own profile, attendance, eligibility, eligible events |

---

## Permission Matrix

| Permission Key | Super Admin | Dept Admin | Dept Leader | Joint Secretary | Volunteer |
|---|:---:|:---:|:---:|:---:|:---:|
| `users:manage` (create/edit/suspend/remove accounts) | YES | NO | NO | NO | NO |
| `departments:create_edit` | YES | NO | NO | NO | NO |
| `departments:view_all` | YES | NO (directory summary only) | NO (directory summary only) | NO (directory summary only) | NO |
| `departments:manage_assigned` (assign leaders/JS in own dept) | YES | YES | NO | NO | NO |
| `volunteers:view_all` | YES | NO | NO | NO | NO |
| `volunteers:view_dept` | YES | YES | YES | YES | NO |
| `volunteers:create_edit_dept` (add/edit/import/toggle) | YES | YES | NO | YES (permitted edits) | NO |
| `volunteers:self_profile_edit` | YES | YES | YES | YES | YES (limited fields) |
| `batches:manage` | YES | NO | NO | NO | NO |
| `batches:assign_volunteers` | YES | YES (own dept) | NO | NO | NO |
| `events:create_university` | YES | NO | NO | NO | NO |
| `events:create_department` | YES | YES (own dept) | NO | NO | NO |
| `events:manage_categories` | YES | NO | NO | NO | NO |
| `events:coordinate` | YES | YES | YES | YES | NO |
| `events:register_self` | NO | NO | NO | NO | YES |
| `attendance:scan_qr` | YES | YES (own dept/assigned event) | YES (own dept/assigned event) | YES (own dept/assigned event) | NO |
| `attendance:manual_mark` | YES | YES | YES | YES | NO |
| `attendance:correct_audit` | YES | YES (own dept) | NO | NO | NO |
| `certificates:submit` | NO | NO | NO | NO | YES |
| `certificates:verify` | YES | YES (own dept) | YES (own dept) | NO | NO |
| `eligibility:configure_rules` | YES | YES (where authorized/dept) | NO | NO | NO |
| `eligibility:view_breakdown` | YES | YES (own dept) | YES (own dept) | YES (own dept) | NO |
| `eligibility:view_own` | YES | YES | YES | YES | YES (`ELIGIBLE` / `NOT_ELIGIBLE` only) |
| `announcements:publish_university` | YES | NO | NO | NO | NO |
| `announcements:publish_department` | YES | YES | YES | YES (assist/draft/dept) | NO |
| `reports:export_university` | YES | NO | NO | NO | NO |
| `reports:export_department` | YES | YES (own dept) | YES (own dept) | NO | NO |
| `settings:manage` | YES | NO | NO | NO | NO |
| `audit_logs:view` | YES | YES (own dept attendance logs) | NO | NO | NO |

---

## Batch-Relative Semester Logic

1. `academic_batches` stores admission cohorts (e.g., `2026`, `2027`).
2. `semesters` stores ordinal semester definitions (`1` to `8`: `1st Semester`, `2nd Semester`, ...).
3. `batch_semesters` pairs `(batch_id, semester_id)` with concrete `academic_year`, `start_date`, `end_date`, `is_current`, and `status`.
   - At any moment in time (e.g. Oct 2026), **2026 Batch** can have `3rd Semester` marked `ACTIVE`, while **2027 Batch** has `1st Semester` marked `ACTIVE`.
   - Advancing a batch's semester closes the current `batch_semester` (triggering eligibility snapshot preservation in `eligibility_records` with `is_snapshot = true`), activates the next `batch_semester`, updates `volunteers.current_semester_id` for active volunteers in that batch, and creates new `academic_enrollments` rows without mutating prior semester enrollments.
4. `event_batch_semesters` links an `event_id` to one or more `(batch_id, semester_id, batch_semester_id)` tuples.
   - When Volunteer V (in 2026 Batch) attends Event E, the system looks up `event_batch_semesters` for `(E.id, V.batch_id)` to determine which `batch_semester_id` receives the `volunteer_activities` credit!
   - When Volunteer W (in 2027 Batch) attends the exact same Event E, the system credits W's `1st Semester` `batch_semester_id`!
   - If an event is not mapped to the volunteer's batch (or the volunteer's department is not in `event_departments` when department-restricted), QR attendance validation rejects the scan with a clear eligibility error.
