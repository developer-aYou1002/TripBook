// Use the runtime's Argon2id implementation. Passwords are never trimmed,
// normalized or retained for the next request.
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { digest, fail } from './protocol.ts';

const format = 'argon2id-v1';
const placeholder = randomBytes(16);
function derive(message: string, nonce: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: Buffer.from(message, 'utf8'),
        nonce,
        parallelism: 1,
        memory: 24576,
        passes: 3,
        tagLength: 32,
      },
      (err, bytes) => (err ? reject(err) : resolve(bytes)),
    );
  });
}
export function checkPassword(value: string) {
  if (!value.trim() || [...value].length < 10 || [...value].length > 128 || /\p{Cs}/u.test(value))
    fail(400, 'invalid_password');
}
export async function passwordHash(password: string) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return [format, salt.toString('base64url'), hash.toString('base64url')].join('$');
}
export async function matchesPassword(password: string, stored: unknown) {
  // Do comparable work even if the account doesn't exist.
  const [version, salt, expected] = typeof stored === 'string' ? stored.split('$') : [];
  const valid = version === format && !!salt && !!expected;
  const actual = await derive(password, valid ? Buffer.from(salt, 'base64url') : placeholder);
  const goal = valid ? Buffer.from(expected, 'base64url') : Buffer.alloc(32);
  return actual.length === goal.length && timingSafeEqual(actual, goal) && valid;
}

// 32 independent symbols from a 32-character alphabet. Keep only the digest.
// Separators are for transcription and are not part of the credential.
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function nextRecovery() {
  const code = Array.from(randomBytes(32), (n) => alphabet[n & 31]).join('');
  return { plain: code.match(/.{4}/g)!.join('-'), stored: digest(code) };
}
export function matchesRecovery(input: string, stored: unknown) {
  const normalized = input.replace(/[-\s]/g, '').toUpperCase();
  const valid = stored instanceof Uint8Array && stored.length === 32;
  return timingSafeEqual(digest(normalized), valid ? stored : Buffer.alloc(32)) && valid;
}
