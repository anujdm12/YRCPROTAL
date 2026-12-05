import type { DbClient } from '../db/client.js';
import { mobileNumberSchema } from '@yrc/shared';
import { AppError } from './errors.js';

export function normalizeMobileNumber(value: string): string {
  const parsed = mobileNumberSchema.safeParse(value.replace(/[^0-9+]/g, ''));
  if (!parsed.success) {
    throw new AppError(400, 'INVALID_MOBILE_NUMBER', 'Enter a valid mobile number.');
  }
  return parsed.data;
}

export async function lockRegistrationDetails(
  db: DbClient,
  registrationNumber: string,
  email: string,
  mobileNumber: string,
): Promise<void> {
  const keys = [
    `registration:${registrationNumber.toUpperCase()}`,
    `email:${email.toLowerCase()}`,
    `mobile:${mobileNumber.replace(/[^0-9+]/g, '')}`,
  ].sort();

  for (const key of keys) {
    await db.query(`SELECT pg_advisory_xact_lock(hashtext($1)::bigint)`, [key]);
  }
}
