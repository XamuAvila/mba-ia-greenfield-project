import { randomBytes } from 'node:crypto';

/** 64 random bits as 11 url-safe characters. */
export function generatePublicId(): string {
  return randomBytes(8).toString('base64url');
}
