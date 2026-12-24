import {pbkdf2} from '@noble/hashes/pbkdf2.js';
import {sha256} from '@noble/hashes/sha2.js';

const encoder = new TextEncoder();
const iterations = 600000;

// Some hosted Web Crypto implementations cap the iteration count. Use
// the same algorithm, bytes and cost in both paths so saves stay portable.
export async function derive(password, salt, subtle = crypto.subtle) {
  const bytes = encoder.encode(password);
  const rawSalt = Uint8Array.fromHex(salt);
  const key = await subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveBits']);
  try {
    return new Uint8Array(await subtle.deriveBits({
      name: 'PBKDF2', hash: 'SHA-256', iterations, salt: rawSalt,
    }, key, 256));
  } catch (error) {
    if (error.name !== 'NotSupportedError') throw error;
    return pbkdf2(sha256, bytes, rawSalt, {c: iterations, dkLen: 32});
  }
}

export const resetLifetime = 24 * 60 * 60 * 1000;
export const resetKey = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 128;

export async function authorizedHost(token, hash) {
  if (!resetKey(hash) || !resetKey(token)) return false;
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token));
  return crypto.subtle.timingSafeEqual(new Uint8Array(digest), Uint8Array.fromHex(hash));
}
