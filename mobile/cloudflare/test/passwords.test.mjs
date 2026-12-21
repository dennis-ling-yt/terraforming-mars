import {randomBytes, randomUUID, pbkdf2Sync} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {derive} from '../passwords.mjs';

test('a Web Crypto iteration cap preserves the exact 600,000-round SHA-256 verifier', async () => {
  const password = '☃' + randomUUID();
  const salt = randomBytes(16);
  const hex = salt.toString('hex');
  const expected = pbkdf2Sync(password,salt,600000,32,'sha256');
  const limited = {
    importKey: crypto.subtle.importKey.bind(crypto.subtle),
    async deriveBits() { throw new DOMException('limit','NotSupportedError'); },
  };
  for (const subtle of [crypto.subtle, limited]) {
    assert.ok(expected.equals(await derive(password,hex,subtle)));
  }
  limited.deriveBits = async () => { throw Error('other failure'); };
  await assert.rejects(derive(password,hex,limited), /other failure/);
});
