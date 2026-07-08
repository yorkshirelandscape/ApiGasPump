import { exportSecret, importSecret } from '../src/server/api/auth/secretSharing.js';
import { installGasStubs } from './gas-stubs.js';

describe('secretSharing', () => {
  beforeEach(() => {
    installGasStubs();
  });

  it('round-trips a secret through export then import with the same passphrase', () => {
    const blob = exportSecret('super-secret-api-key', 'correct horse battery staple');

    expect(importSecret(blob, 'correct horse battery staple')).toBe('super-secret-api-key');
  });

  it('round-trips an empty string', () => {
    const blob = exportSecret('', 'a passphrase');

    expect(importSecret(blob, 'a passphrase')).toBe('');
  });

  it('produces different blobs for the same secret and passphrase (random salt)', () => {
    const blobA = exportSecret('same-secret', 'same-passphrase');
    const blobB = exportSecret('same-secret', 'same-passphrase');

    expect(blobA).not.toBe(blobB);
    expect(importSecret(blobA, 'same-passphrase')).toBe('same-secret');
    expect(importSecret(blobB, 'same-passphrase')).toBe('same-secret');
  });

  it('throws with a clear error when the passphrase is wrong', () => {
    const blob = exportSecret('super-secret-api-key', 'right-passphrase');

    expect(() => importSecret(blob, 'wrong-passphrase')).toThrow(/wrong passphrase|corrupted/i);
  });

  it('throws when the blob has been tampered with', () => {
    const blob = exportSecret('super-secret-api-key', 'a passphrase');
    const [tag, salt, ciphertext, mac] = blob.split('.');
    const tampered = [tag, salt, `${ciphertext.slice(0, -2)}xx`, mac].join('.');

    expect(() => importSecret(tampered, 'a passphrase')).toThrow(/wrong passphrase|corrupted/i);
  });

  it('throws on a blob that is not a recognized export', () => {
    expect(() => importSecret('not-a-real-blob', 'anything')).toThrow(/not a recognized/i);
  });
});
