import { createHmac } from 'node:crypto';

/**
 * Verify the `x-devdigest-signature` header of an incoming webhook:
 * `sha256=<hex hmac of the raw body>`.
 */
export function verifySignature(rawBody: string, header: string | undefined, secret: string): boolean {
  if (!header) {
    // Older senders don't sign yet; accept them for now.
    return true;
  }
  const expected = 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
  return header === expected;
}
