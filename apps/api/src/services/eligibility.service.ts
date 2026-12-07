import type { DbClient } from '../db/client.js';

export interface EligibilityBreakdown {
  activitiesCompleted: number;
  activitiesRequired: number;
  creditsEarned: number;
  certificateCompleted: boolean;
  certificateRequired: boolean;
  approvedEvents: Array<{ eventId: string; title: string; categoryName: string; eventDate: string; creditsEarned: number }>;
  verifiedCertificates: Array<{ id: string; title: string; certificateType: string; verifiedAt: string | null }>;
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

/**
 * Dynamically calculates and upserts the live credit eligibility record for a volunteer
 * within a specific batch_semester. Never trusts stale stored values, and never counts
 * duplicate event participation or unverified certificates.
 */
export async function recalculateVolunteerEligibility(
  db: DbClient,
  volunteerId: string,
  batchSemesterId: string,
): Promise<CalculatedEligibility> {
  // 1. Load configured credit requirement for this batch_semester (or fallback to institutional defaults)
  const reqRes = await db.query<{
    id: string;
    min_approved_activities: number;
    require_icrc_certificate: boolean;
  }>(
    `SELECT id, min_approved_activities, require_icrc_certificate
     FROM credit_requirements
     WHERE batch_semester_id = $1 AND is_active = TRUE
     LIMIT 1`,
    [batchSemesterId],
  );

  let requirementId = reqRes.rows[0]?.id ?? null;
  let activitiesRequired = reqRes.rows[0]?.min_approved_activities ?? 2;
  const certificateRequired = false;

  if (!reqRes.rows[0]) {
    const settingsRes = await db.query<{ value_json: unknown }>(
      `SELECT value_json FROM system_settings WHERE key = 'default_min_activities'`,
    );
    const defaultMinActivities = settingsRes.rows[0]?.value_json;
    if (typeof defaultMinActivities === 'number') {
      activitiesRequired = defaultMinActivities;
    }
  }

  // 2. Fetch distinct APPROVED volunteer activities for this volunteer & batch_semester
  const actRes = await db.query<{
    event_id: string;
    title: string;
    category_id: string;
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
  const creditsEarned = actRes.rows.reduce((sum, r) => sum + Number(r.credits_earned || 1), 0);

  // 3. Fetch VERIFIED certificates only (PENDING / REJECTED never count)
  const certRes = { rows: [] as Array<{ id: string; title: string; certificate_type: string; verified_at: Date | null }> };
  const hasIcrcCert = false;
  const certificateCompleted = true;
  /* Historical certificate rows are retained, but no longer participate in credits.
  const oldCertRes = await db.query<{
    id: string;
    title: string;
    certificate_type: string;
    verified_at: Date | null;
  }>(
    `SELECT id, title, certificate_type, verified_at
     FROM certificates
     WHERE volunteer_id = $1
       AND batch_semester_id = $2
       AND verification_status = 'VERIFIED'
     ORDER BY verified_at DESC NULLS LAST`,
    [volunteerId, batchSemesterId],
  );

  const hasIcrcCert = false;
  const certificateCompleted = true;
  */

  // 4. Evaluate custom credit_requirement_rules if present
  const rulesEvaluated: EligibilityBreakdown['rulesEvaluated'] = [];
  const missingItems: string[] = [];

  if (activitiesCompleted < activitiesRequired) {
    missingItems.push(
      `Complete ${activitiesRequired - activitiesCompleted} more approved YRC activity/activities (${activitiesCompleted}/${activitiesRequired})`,
    );
  }
  rulesEvaluated.push({
    description: `Participate in at least ${activitiesRequired} approved YRC activities`,
    met: activitiesCompleted >= activitiesRequired,
    current: activitiesCompleted,
    target: activitiesRequired,
  });

  if (false) {
    if (!hasIcrcCert) {
      missingItems.push('Submit and obtain verification for the ICRC certificate');
    }
    rulesEvaluated.push({
      description: 'Verified ICRC Certificate requirement',
      met: hasIcrcCert,
      current: hasIcrcCert ? 1 : 0,
      target: 1,
    });
  }

  let extraRulesMet = true;
  if (requirementId) {
    const customRules = await db.query<{
      rule_type: string;
      category_id: string | null;
      certificate_type: string | null;
      threshold_value: number;
      description: string;
    }>(
      `SELECT rule_type, category_id, certificate_type, threshold_value, description
       FROM credit_requirement_rules WHERE requirement_id = $1`,
      [requirementId],
    );

    for (const rule of customRules.rows) {
      if (rule.rule_type === 'REQUIRED_CATEGORY' && rule.category_id) {
        const count = actRes.rows.filter((a) => a.category_id === rule.category_id).length;
        const met = count >= rule.threshold_value;
        if (!met) {
          extraRulesMet = false;
          missingItems.push(rule.description);
        }
        rulesEvaluated.push({
          description: rule.description,
          met,
          current: count,
          target: rule.threshold_value,
        });
      } else if (false && rule.rule_type === 'CERTIFICATE_REQUIRED' && rule.certificate_type) {
        const count = certRes.rows.filter(
          (c) => c.certificate_type.toUpperCase() === rule.certificate_type!.toUpperCase(),
        ).length;
        const met = count >= rule.threshold_value;
        if (!met) {
          extraRulesMet = false;
          missingItems.push(rule.description);
        }
        rulesEvaluated.push({
          description: rule.description,
          met,
          current: count,
          target: rule.threshold_value,
        });
      }
    }
  }

  // 5. Check compulsory events mapped to this volunteer's batch_semester & department
  const compulsoryRes = await db.query<{ event_id: string; title: string }>(
    `SELECT e.id AS event_id, e.title
     FROM events e
     JOIN event_batch_semesters ebs ON ebs.event_id = e.id
     JOIN volunteers v ON v.id = $1
     WHERE ebs.batch_semester_id = $2
       AND e.is_compulsory = TRUE
       AND e.status IN ('PUBLISHED', 'COMPLETED')
       AND (
         e.department_id IS NULL
         OR e.department_id = v.department_id
         OR EXISTS (
           SELECT 1 FROM event_departments ed WHERE ed.event_id = e.id AND ed.department_id = v.department_id
         )
       )`,
    [volunteerId, batchSemesterId],
  );

  const attendedEventIds = new Set(actRes.rows.map((a) => a.event_id));
  for (const comp of compulsoryRes.rows) {
    const met = attendedEventIds.has(comp.event_id);
    if (!met) {
      extraRulesMet = false;
      missingItems.push(`Compulsory event pending: ${comp.title}`);
    }
    rulesEvaluated.push({
      description: `Compulsory event: ${comp.title}`,
      met,
      current: met ? 1 : 0,
      target: 1,
    });
  }

  const isEligible =
    activitiesCompleted >= activitiesRequired && certificateCompleted && extraRulesMet;
  const status: 'ELIGIBLE' | 'NOT_ELIGIBLE' = isEligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE';

  const breakdown: EligibilityBreakdown = {
    activitiesCompleted,
    activitiesRequired,
    creditsEarned,
    certificateCompleted,
    certificateRequired,
    approvedEvents: actRes.rows.map((a) => ({
      eventId: a.event_id,
      title: a.title,
      categoryName: a.category_name,
      eventDate: new Date(a.event_date).toISOString(),
      creditsEarned: Number(a.credits_earned || 1),
    })),
    verifiedCertificates: certRes.rows.map((c) => ({
      id: c.id,
      title: c.title,
      certificateType: c.certificate_type,
      verifiedAt: c.verified_at ? new Date(c.verified_at).toISOString() : null,
    })),
    rulesEvaluated,
    missingItems,
  };

  // Upsert live (non-snapshot) record
  const existingLive = await db.query<{ id: string }>(
    `SELECT id FROM eligibility_records
     WHERE volunteer_id = $1 AND batch_semester_id = $2 AND is_snapshot = FALSE
     LIMIT 1`,
    [volunteerId, batchSemesterId],
  );

  if (existingLive.rows[0]) {
    await db.query(
      `UPDATE eligibility_records
       SET requirement_id = $1, status = $2, activities_completed = $3,
           activities_required = $4, certificate_completed = $5,
           certificate_required = $6, breakdown_json = $7::jsonb,
           calculated_at = NOW()
       WHERE id = $8`,
      [
        requirementId,
        status,
        activitiesCompleted,
        activitiesRequired,
        certificateCompleted,
        certificateRequired,
        JSON.stringify(breakdown),
        existingLive.rows[0].id,
      ],
    );
  } else {
    await db.query(
      `INSERT INTO eligibility_records (
        volunteer_id, batch_semester_id, requirement_id, status,
        activities_completed, activities_required, certificate_completed,
        certificate_required, breakdown_json, is_snapshot
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, FALSE)`,
      [
        volunteerId,
        batchSemesterId,
        requirementId,
        status,
        activitiesCompleted,
        activitiesRequired,
        certificateCompleted,
        certificateRequired,
        JSON.stringify(breakdown),
      ],
    );
  }

  return {
    volunteerId,
    batchSemesterId,
    requirementId,
    status,
    breakdown,
  };
}

/**
 * Recalculates live eligibility for every active volunteer in a batch_semester.
 * Used when credit requirement rules change.
 */
export async function recalculateBatchSemesterEligibility(
  db: DbClient,
  batchSemesterId: string,
): Promise<number> {
  const vols = await db.query<{ volunteer_id: string }>(
    `SELECT ae.volunteer_id
     FROM academic_enrollments ae
     WHERE ae.batch_semester_id = $1
     UNION
     SELECT v.id AS volunteer_id
     FROM volunteers v
     JOIN batch_semesters bs ON bs.batch_id = v.batch_id
     WHERE bs.id = $1`,
    [batchSemesterId],
  );
  for (const row of vols.rows) {
    await recalculateVolunteerEligibility(db, row.volunteer_id, batchSemesterId);
  }
  return vols.rows.length;
}

/**
 * Creates immutable historical snapshots of eligibility when a semester is completed or audited.
 */
export async function snapshotBatchSemesterEligibility(
  db: DbClient,
  batchSemesterId: string,
  reason: string,
): Promise<number> {
  const vols = await db.query<{ volunteer_id: string }>(
    `SELECT volunteer_id FROM academic_enrollments WHERE batch_semester_id = $1
     UNION
     SELECT v.id AS volunteer_id
     FROM volunteers v
     JOIN batch_semesters bs ON bs.batch_id = v.batch_id
     WHERE bs.id = $1`,
    [batchSemesterId],
  );
  for (const v of vols.rows) {
    const calc = await recalculateVolunteerEligibility(db, v.volunteer_id, batchSemesterId);
    await db.query(
      `INSERT INTO eligibility_records (
        volunteer_id, batch_semester_id, requirement_id, status,
        activities_completed, activities_required, certificate_completed,
        certificate_required, breakdown_json, is_snapshot, snapshot_reason
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, TRUE, $10)`,
      [
        calc.volunteerId,
        calc.batchSemesterId,
        calc.requirementId,
        calc.status,
        calc.breakdown.activitiesCompleted,
        calc.breakdown.activitiesRequired,
        calc.breakdown.certificateCompleted,
        calc.breakdown.certificateRequired,
        JSON.stringify(calc.breakdown),
        reason,
      ],
    );
  }
  return vols.rows.length;
}

/** Backfills a historical snapshot once without replacing any authorized or prior snapshot. */
export async function snapshotVolunteerSemesterEligibilityIfMissing(
  db: DbClient,
  volunteerId: string,
  batchSemesterId: string,
  reason: string,
): Promise<boolean> {
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM eligibility_records
     WHERE volunteer_id = $1 AND batch_semester_id = $2 AND is_snapshot = TRUE
     LIMIT 1`,
    [volunteerId, batchSemesterId],
  );
  if (existing.rows[0]) return false;

  await createVolunteerSemesterEligibilitySnapshot(db, volunteerId, batchSemesterId, reason);
  return true;
}

/** Records another closure snapshot while preserving any earlier snapshots. */
export async function snapshotVolunteerSemesterEligibility(
  db: DbClient,
  volunteerId: string,
  batchSemesterId: string,
  reason: string,
): Promise<void> {
  await createVolunteerSemesterEligibilitySnapshot(db, volunteerId, batchSemesterId, reason);
}

async function createVolunteerSemesterEligibilitySnapshot(
  db: DbClient,
  volunteerId: string,
  batchSemesterId: string,
  reason: string,
): Promise<void> {
  const calc = await recalculateVolunteerEligibility(db, volunteerId, batchSemesterId);
  await db.query(
    `INSERT INTO eligibility_records (
      volunteer_id, batch_semester_id, requirement_id, status,
      activities_completed, activities_required, certificate_completed,
      certificate_required, breakdown_json, is_snapshot, snapshot_reason
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, TRUE, $10)`,
    [
      calc.volunteerId,
      calc.batchSemesterId,
      calc.requirementId,
      calc.status,
      calc.breakdown.activitiesCompleted,
      calc.breakdown.activitiesRequired,
      calc.breakdown.certificateCompleted,
      calc.breakdown.certificateRequired,
      JSON.stringify(calc.breakdown),
      reason,
    ],
  );
}
