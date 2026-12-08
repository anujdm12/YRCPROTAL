import type { DbClient } from '../db/client.js';

export interface EligibilityBreakdown {
  activitiesCompleted: number;
  activitiesRequired: number;
  creditsEarned: number;
  requiredActivities: [];
  approvedEvents: Array<{ eventId: string; title: string; categoryName: string; eventDate: string; creditsEarned: number }>;
  rulesEvaluated: Array<{ description: string; met: boolean; current: number; target: number }>;
  missingItems: string[];
}

export interface CalculatedEligibility {
  volunteerId: string;
  batchSemesterId: string;
  requirementId: string | null;
  status: 'ELIGIBLE' | 'NOT_ELIGIBLE';
  breakdown: EligibilityBreakdown;
}

type RequirementConfig = { minApprovedActivities?: number };

function parseConfiguration(value: unknown): RequirementConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const config = value as Record<string, unknown>;
  return {
    minApprovedActivities: Number.isInteger(config.minApprovedActivities)
      ? Number(config.minApprovedActivities)
      : undefined,
  };
}

export type MinimumRequirementSource = 'PUBLISHED' | 'ACTIVE_LEGACY' | 'INSTITUTIONAL_DEFAULT';

export function resolveEffectiveMinimum(
  publishedConfiguration: unknown,
  legacyMinimum: number | null | undefined,
  legacyIsActive: boolean,
  defaultSetting: unknown,
): { minimum: number; source: MinimumRequirementSource } {
  if (legacyIsActive && legacyMinimum !== null && legacyMinimum !== undefined) {
    return { minimum: Number(legacyMinimum), source: 'ACTIVE_LEGACY' };
  }
  // Published versions are retained as configuration history, but an inactive
  // legacy row was ignored by the base calculator. Do not make that version
  // effective until an explicit publish activates and synchronizes the row.
  const publishedMinimum = parseConfiguration(publishedConfiguration).minApprovedActivities;
  if (legacyIsActive && publishedMinimum !== undefined) {
    return { minimum: publishedMinimum, source: 'PUBLISHED' };
  }
  if (typeof defaultSetting === 'number') {
    return { minimum: Number(defaultSetting), source: 'INSTITUTIONAL_DEFAULT' };
  }
  return { minimum: 2, source: 'INSTITUTIONAL_DEFAULT' };
}

/** Recalculates one volunteer against only the selected batch-semester's published configuration. */
export async function recalculateVolunteerEligibility(
  db: DbClient,
  volunteerId: string,
  batchSemesterId: string,
): Promise<CalculatedEligibility> {
  const reqRes = await db.query<{
    id: string | null;
    is_active: boolean | null;
    min_approved_activities: number;
    published_configuration: unknown;
    draft_version_id: string | null;
  }>(
    `SELECT cr.id, cr.is_active, cr.min_approved_activities, published.configuration AS published_configuration
     FROM batch_semesters bs
     LEFT JOIN credit_requirements cr ON cr.batch_semester_id = bs.id
     LEFT JOIN LATERAL (
       SELECT version.configuration
       FROM credit_requirement_versions version
       WHERE version.requirement_id = cr.id AND version.state = 'PUBLISHED'
       ORDER BY version.version_number DESC
       LIMIT 1
     ) published ON TRUE
     LEFT JOIN LATERAL (
       SELECT version.id AS draft_version_id
       FROM credit_requirement_versions version
       WHERE version.requirement_id = cr.id AND version.state = 'DRAFT'
       ORDER BY version.version_number DESC
       LIMIT 1
     ) draft ON TRUE
     WHERE bs.id = $1
     LIMIT 1`,
    [batchSemesterId],
  );
  if (!reqRes.rows[0]) throw new Error('Batch semester not found while calculating eligibility.');

  const hasActiveLegacyConfiguration = Boolean(reqRes.rows[0].id) && Boolean(reqRes.rows[0].is_active);
  // Match the base calculator: only an active legacy requirement supplies
  // category rules. Published versions cannot activate an inactive row.
  const requirementId = hasActiveLegacyConfiguration ? reqRes.rows[0].id : null;
  let defaultSetting: unknown;
  if (!hasActiveLegacyConfiguration) {
    const settings = await db.query<{ value_json: unknown }>(
      `SELECT value_json FROM system_settings WHERE key = 'default_min_activities'`,
    );
    defaultSetting = settings.rows[0]?.value_json;
  }
  const { minimum: activitiesRequired } = resolveEffectiveMinimum(
    reqRes.rows[0].published_configuration,
    reqRes.rows[0].min_approved_activities,
    hasActiveLegacyConfiguration,
    defaultSetting,
  );

  const actRes = await db.query<{
    event_id: string;
    category_id: string;
    title: string;
    category_name: string;
    event_date: Date;
    credits_earned: number;
  }>(
    `SELECT DISTINCT ON (va.event_id)
            va.event_id, e.title, e.category_id, ec.name AS category_name,
            e.event_date, va.credits_earned
     FROM volunteer_activities va
     JOIN events e ON e.id = va.event_id
     JOIN event_categories ec ON ec.id = e.category_id
     JOIN attendance_records ar ON ar.id = va.attendance_id
     WHERE va.volunteer_id = $1
       AND va.batch_semester_id = $2
       AND va.status = 'APPROVED'
       AND ar.status IN ('PRESENT', 'EXCUSED')
     ORDER BY va.event_id, va.recorded_at ASC`,
    [volunteerId, batchSemesterId],
  );

  const activitiesCompleted = actRes.rows.length;
  const creditsEarned = actRes.rows.reduce((sum, row) => sum + Number(row.credits_earned || 1), 0);
  const rulesEvaluated: EligibilityBreakdown['rulesEvaluated'] = [];
  const missingItems: string[] = [];
  if (activitiesCompleted < activitiesRequired) {
    missingItems.push(`Complete ${activitiesRequired - activitiesCompleted} more approved YRC activity/activities (${activitiesCompleted}/${activitiesRequired})`);
  }
  rulesEvaluated.push({
    description: `Participate in at least ${activitiesRequired} approved YRC activities`,
    met: activitiesCompleted >= activitiesRequired,
    current: activitiesCompleted,
    target: activitiesRequired,
  });

  let extraRulesMet = true;
  if (requirementId) {
    const customRules = await db.query<{
      rule_type: string; category_id: string | null; threshold_value: number; description: string;
    }>(
      `SELECT rule_type, category_id, threshold_value, description
       FROM credit_requirement_rules WHERE requirement_id = $1`, [requirementId],
    );
    for (const rule of customRules.rows) {
      if (rule.rule_type !== 'REQUIRED_CATEGORY' || !rule.category_id) continue;
      const count = actRes.rows.filter((activity) => activity.category_id === rule.category_id).length;
      const met = count >= rule.threshold_value;
      if (!met) { extraRulesMet = false; missingItems.push(rule.description); }
      rulesEvaluated.push({ description: rule.description, met, current: count, target: rule.threshold_value });
    }
  }

  const compulsory = await db.query<{ event_id: string; title: string }>(
    `SELECT e.id AS event_id, e.title
     FROM events e
     JOIN event_batch_semesters ebs ON ebs.event_id = e.id
     JOIN volunteers v ON v.id = $1
     WHERE ebs.batch_semester_id = $2 AND e.is_compulsory = TRUE
       AND e.status IN ('PUBLISHED', 'COMPLETED')
       AND (e.department_id IS NULL OR e.department_id = v.department_id
         OR EXISTS (SELECT 1 FROM event_departments ed WHERE ed.event_id = e.id AND ed.department_id = v.department_id))`,
    [volunteerId, batchSemesterId],
  );
  const attendedEventIds = new Set(actRes.rows.map((activity) => activity.event_id));
  for (const event of compulsory.rows) {
    const met = attendedEventIds.has(event.event_id);
    if (!met) { extraRulesMet = false; missingItems.push(`Compulsory event pending: ${event.title}`); }
    rulesEvaluated.push({ description: `Compulsory event: ${event.title}`, met, current: met ? 1 : 0, target: 1 });
  }

  const eligible = activitiesCompleted >= activitiesRequired && extraRulesMet;
  const breakdown: EligibilityBreakdown = {
    activitiesCompleted,
    activitiesRequired,
    creditsEarned,
    requiredActivities: [],
    approvedEvents: actRes.rows.map((row) => ({
      eventId: row.event_id,
      title: row.title,
      categoryName: row.category_name,
      eventDate: new Date(row.event_date).toISOString(),
      creditsEarned: Number(row.credits_earned || 1),
    })),
    rulesEvaluated,
    missingItems,
  };

  const live = await db.query<{ id: string }>(
    `SELECT id FROM eligibility_records
     WHERE volunteer_id = $1 AND batch_semester_id = $2 AND is_snapshot = FALSE LIMIT 1`,
    [volunteerId, batchSemesterId],
  );
  if (live.rows[0]) {
    await db.query(
      `UPDATE eligibility_records
       SET requirement_id = $1, status = $2, activities_completed = $3,
           activities_required = $4, certificate_completed = FALSE,
           certificate_required = FALSE, breakdown_json = $5::jsonb, calculated_at = NOW()
       WHERE id = $6`,
      [requirementId, eligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE', activitiesCompleted, activitiesRequired, JSON.stringify(breakdown), live.rows[0].id],
    );
  } else {
    await db.query(
      `INSERT INTO eligibility_records (
        volunteer_id, batch_semester_id, requirement_id, status,
        activities_completed, activities_required, certificate_completed,
        certificate_required, breakdown_json, is_snapshot
       ) VALUES ($1, $2, $3, $4, $5, $6, FALSE, FALSE, $7::jsonb, FALSE)`,
      [volunteerId, batchSemesterId, requirementId, eligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE', activitiesCompleted, activitiesRequired, JSON.stringify(breakdown)],
    );
  }

  return { volunteerId, batchSemesterId, requirementId, status: eligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE', breakdown };
}

export async function recalculateBatchSemesterEligibility(db: DbClient, batchSemesterId: string): Promise<number> {
  const volunteers = await db.query<{ volunteer_id: string }>(
    `SELECT volunteer_id FROM academic_enrollments WHERE batch_semester_id = $1
     UNION
     SELECT v.id FROM volunteers v JOIN batch_semesters bs ON bs.batch_id = v.batch_id WHERE bs.id = $1`,
    [batchSemesterId],
  );
  for (const row of volunteers.rows) await recalculateVolunteerEligibility(db, row.volunteer_id, batchSemesterId);
  return volunteers.rows.length;
}

export async function snapshotBatchSemesterEligibility(db: DbClient, batchSemesterId: string, reason: string): Promise<number> {
  const volunteers = await db.query<{ volunteer_id: string }>(
    `SELECT volunteer_id FROM academic_enrollments WHERE batch_semester_id = $1
     UNION
     SELECT v.id FROM volunteers v JOIN batch_semesters bs ON bs.batch_id = v.batch_id WHERE bs.id = $1`,
    [batchSemesterId],
  );
  for (const row of volunteers.rows) {
    const calc = await recalculateVolunteerEligibility(db, row.volunteer_id, batchSemesterId);
    await createSnapshot(db, calc, reason);
  }
  return volunteers.rows.length;
}

export async function snapshotVolunteerSemesterEligibilityIfMissing(db: DbClient, volunteerId: string, batchSemesterId: string, reason: string): Promise<boolean> {
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM eligibility_records WHERE volunteer_id = $1 AND batch_semester_id = $2 AND is_snapshot = TRUE LIMIT 1`,
    [volunteerId, batchSemesterId],
  );
  if (existing.rows[0]) return false;
  await createSnapshot(db, await recalculateVolunteerEligibility(db, volunteerId, batchSemesterId), reason);
  return true;
}

export async function snapshotVolunteerSemesterEligibility(db: DbClient, volunteerId: string, batchSemesterId: string, reason: string): Promise<void> {
  await createSnapshot(db, await recalculateVolunteerEligibility(db, volunteerId, batchSemesterId), reason);
}

async function createSnapshot(db: DbClient, calc: CalculatedEligibility, reason: string): Promise<void> {
  await db.query(
    `INSERT INTO eligibility_records (
      volunteer_id, batch_semester_id, requirement_id, status,
      activities_completed, activities_required, certificate_completed,
      certificate_required, breakdown_json, is_snapshot, snapshot_reason
     ) VALUES ($1, $2, $3, $4, $5, $6, FALSE, FALSE, $7::jsonb, TRUE, $8)`,
    [calc.volunteerId, calc.batchSemesterId, calc.requirementId, calc.status, calc.breakdown.activitiesCompleted, calc.breakdown.activitiesRequired, JSON.stringify(calc.breakdown), reason],
  );
}
