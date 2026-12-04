import type { Request } from 'express';
import type { DbClient } from '../db/client.js';

export async function recordAuditLog(
  db: DbClient,
  params: {
    actorUserId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
    req?: Request;
  },
): Promise<void> {
  const ipAddress =
    (params.req?.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ??
    params.req?.ip ??
    null;
  const userAgent = params.req?.headers['user-agent'] ?? null;

  await db.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata_json, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
    [
      params.actorUserId ?? null,
      params.action,
      params.entityType,
      params.entityId ?? null,
      JSON.stringify(params.metadata ?? {}),
      ipAddress,
      userAgent,
    ],
  );
}
