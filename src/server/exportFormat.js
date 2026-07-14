import { importSecret } from './api/auth/secretSharing.js';

const CURRENT_VERSION = 1;

/**
 * Builds the {kind, version, ...data} wrapper every export blob uses,
 * so import can tell "is this actually the kind of thing I'm trying to
 * import" before acting on it, and so future shape changes have a
 * version number to key off instead of duck-typing forever.
 * @param {string} kind
 * @param {object} data Spread into the wrapper alongside kind/version.
 * @returns {object}
 */
function wrapExport(kind, data) {
  return { kind, version: CURRENT_VERSION, ...data };
}

/**
 * Decrypts and validates an export blob before returning it -
 * distinguishes "not a recognized export at all" (malformed JSON, e.g.
 * a blob from before this wrapper format existed) from "this is a
 * *different* kind of export" (e.g. a whole-configuration blob fed
 * into a single-connection import) and a future/unrecognized format
 * version, each with its own clear message rather than one generic
 * parse failure. Wrong-passphrase/corrupted-blob errors are
 * importSecret's own, thrown before any of this runs.
 * @param {string} blob
 * @param {string} passphrase
 * @param {string} expectedKind
 * @returns {object} The decoded wrapper (kind, version, plus whatever
 *   fields wrapExport was given).
 */
function parseExportBlob(blob, passphrase, expectedKind) {
  const decrypted = importSecret(blob, passphrase);
  let parsed;
  try {
    parsed = JSON.parse(decrypted);
  } catch (e) {
    throw new Error(
      "This doesn't look like an ApiGasPump export - either the blob is something else, or it was shared from an older version of ApiGasPump (before this export format existed)."
    );
  }
  if (parsed.kind !== expectedKind) {
    throw new Error(
      `This is a "${parsed.kind}" export, not a "${expectedKind}" export - use the matching import action.`
    );
  }
  if (parsed.version !== CURRENT_VERSION) {
    throw new Error(
      `This export is format version ${parsed.version}, but this version of ApiGasPump expects ${CURRENT_VERSION}.`
    );
  }
  return parsed;
}

export { parseExportBlob, wrapExport };
