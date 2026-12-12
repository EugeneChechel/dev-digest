import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { verifySignature } from '../src/modules/notify/signature.js';

// Fixture secret for the test only; production reads NOTIFY_SIGNING_SECRET.
const TEST_SECRET = 'test-secret-do-not-use';
const body = JSON.stringify({ event: 'review.completed', pr: 42 });
const sign = (b: string) => 'sha256=' + createHmac('sha256', TEST_SECRET).update(b).digest('hex');

describe('verifySignature', () => {
  it('accepts a body signed with the shared secret', () => {
    // expected: a correct HMAC header verifies
    expect(verifySignature(body, sign(body), TEST_SECRET)).toBe(true);
  });

  it('rejects a tampered body', () => {
    // expected: the signature of the original body does not match a changed body
    expect(verifySignature(body + ' ', sign(body), TEST_SECRET)).toBe(false);
  });
});
