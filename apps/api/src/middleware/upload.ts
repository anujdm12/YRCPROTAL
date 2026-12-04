import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export function verifyMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;

  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return (
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03 &&
      buffer[3] === 0x04
    );
  }
  if (mimeType === 'text/csv' || mimeType === 'application/vnd.ms-excel') {
    // Reject binary executables or null bytes in CSV text
    return !buffer.subarray(0, 512).includes(0x00);
  }
  return false;
}

export const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.maxUploadMb * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new AppError(400, 'UNSUPPORTED_FILE_TYPE', `File type ${file.mimetype} is not allowed.`));
      return;
    }
    cb(null, true);
  },
});

export function persistVerifiedUpload(
  file: Express.Multer.File,
  subfolder: string,
): { storedName: string; storagePath: string } {
  if (!verifyMagicBytes(file.buffer, file.mimetype)) {
    throw new AppError(400, 'INVALID_FILE_SIGNATURE', 'Uploaded file content does not match its declared type.');
  }

  const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12) || '.bin';
  const storedName = `${crypto.randomUUID()}${ext}`;
  const baseDir = process.env.NETLIFY ? '/tmp/yrc-uploads' : env.uploadDir;
  const targetDir = path.join(baseDir, subfolder);
  fs.mkdirSync(targetDir, { recursive: true });
  const storagePath = path.join(targetDir, storedName);
  fs.writeFileSync(storagePath, file.buffer);

  return { storedName, storagePath };
}
