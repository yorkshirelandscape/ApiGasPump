const FORMAT_TAG = 'AGP1';

/**
 * Bytes returned by GAS's Utilities methods are already signed 8-bit
 * (Java byte[] convention, -128..127). Plain JS `^` on two such values
 * produces the numerically-correct signed-8-bit XOR result directly
 * (sign-extension of each operand cancels out consistently), so no
 * masking/conversion is needed before handing results back to
 * Utilities.newBlob()/base64Encode().
 */
function xorBytes(a, b) {
  return a.map((byte, i) => byte ^ b[i]);
}

function stringToBytes(str) {
  return Utilities.newBlob(str).getBytes();
}

function bytesToString(bytes) {
  return Utilities.newBlob(bytes).getDataAsString();
}

function bytesEqual(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * Derives a keystream of the given length from a passphrase and salt
 * using HMAC-SHA256 as a PRF, generating as many 32-byte blocks as
 * needed and truncating to length.
 */
function deriveKeystream(passphrase, salt, byteLength) {
  const bytes = [];
  let counter = 0;
  while (bytes.length < byteLength) {
    bytes.push(...Utilities.computeHmacSha256Signature(`${salt}:keystream:${counter}`, passphrase));
    counter += 1;
  }
  return bytes.slice(0, byteLength);
}

function deriveMacKey(passphrase, salt) {
  return Utilities.computeHmacSha256Signature(`${salt}:mac`, passphrase);
}

/**
 * Encodes a secret value so it can be shared out-of-band (e.g. pasted
 * into a chat message) without exposing it in plaintext. The recipient
 * needs the same passphrase to recover it - agree on one separately
 * (e.g. said aloud on a call), never alongside the exported blob
 * itself, or the encoding provides no protection.
 *
 * This is a lightweight, unaudited construction (an HMAC-derived
 * keystream, encrypt-then-MAC for tamper detection) - not a vetted
 * encryption library. It's meant to keep a shared secret out of chat
 * logs/screenshots and to protect it from anyone who intercepts the
 * blob without the passphrase, not to withstand serious cryptographic
 * attack.
 *
 * @param {string} value The secret to encode.
 * @param {string} passphrase Shared out-of-band with the recipient.
 * @returns {string} An opaque blob safe to paste into chat.
 */
function exportSecret(value, passphrase) {
  const salt = Utilities.getUuid();
  const plaintextBytes = stringToBytes(value);
  const keystream = deriveKeystream(passphrase, salt, plaintextBytes.length);
  const ciphertextBytes = xorBytes(plaintextBytes, keystream);
  const tagBytes = Utilities.computeHmacSha256Signature(ciphertextBytes, deriveMacKey(passphrase, salt));

  return [
    FORMAT_TAG,
    Utilities.base64Encode(salt),
    Utilities.base64Encode(ciphertextBytes),
    Utilities.base64Encode(tagBytes),
  ].join('.');
}

/**
 * Decodes a blob produced by exportSecret(). Throws if the passphrase
 * is wrong or the blob has been corrupted/tampered with, rather than
 * silently returning garbage.
 * @param {string} blob
 * @param {string} passphrase
 * @returns {string} The original secret value.
 */
function importSecret(blob, passphrase) {
  const parts = (blob ?? '').trim().split('.');
  if (parts.length !== 4 || parts[0] !== FORMAT_TAG) {
    throw new Error('Not a recognized exported secret.');
  }
  const [, saltB64, ciphertextB64, tagB64] = parts;
  const salt = bytesToString(Utilities.base64Decode(saltB64));
  const ciphertextBytes = Utilities.base64Decode(ciphertextB64);
  const tagBytes = Utilities.base64Decode(tagB64);

  const expectedTag = Utilities.computeHmacSha256Signature(ciphertextBytes, deriveMacKey(passphrase, salt));
  if (!bytesEqual(tagBytes, expectedTag)) {
    throw new Error('Wrong passphrase or corrupted secret.');
  }

  const keystream = deriveKeystream(passphrase, salt, ciphertextBytes.length);
  return bytesToString(xorBytes(ciphertextBytes, keystream));
}

export { exportSecret, importSecret };
