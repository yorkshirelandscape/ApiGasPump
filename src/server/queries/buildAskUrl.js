// Confirmed against the user's own working Sheets formula for this,
// not inferred: these five keys are Special:Ask's own top-level URL
// params; every other formatting/processing param (format, headers,
// mainlabel, ...) folds into the single p= param instead.
const TOP_LEVEL_PARAM_KEYS = new Set(['sort', 'order', 'eq', 'limit', 'offset']);

/**
 * Builds a Semantic MediaWiki Special:Ask URL from structured pieces -
 * the same shape a {{#ask: ... }} wikitext query represents, just as
 * arrays/objects instead of raw text, since a condition is always a
 * plain "property::value" equality pair here (no OR-conditions,
 * ranges, or bare categories - the same ceiling the user's own
 * existing tool for this already has).
 *
 * format=csv and headers=show are always forced, added if absent and
 * silently overridden if present with something else - both are hard
 * requirements for this scaffold specifically (ImportCsvClient only
 * works against real CSV, and both it and parseCsv assume the first
 * row is a header row), confirmed via a direct curl fetch against a
 * real wiki rather than assumed. Any explicit "format"/"headers"
 * parameter entries are therefore dropped in favor of the forced ones,
 * not merged with them.
 * @param {string} baseUrl The wiki's own index.php URL, e.g.
 *   "https://example.org/w/index.php" - no trailing slash or query
 *   string of its own.
 * @param {{conditions?: Array<{property: string, value: string}>, printouts?: Array<string>, parameters?: Array<{key: string, value: string}>}} query
 * @returns {string} The full Special:Ask URL.
 */
function buildSpecialAskUrl(baseUrl, { conditions = [], printouts = [], parameters = [] } = {}) {
  const q = conditions.map(({ property, value }) => `[[${property}::${value}]]`).join('\n');

  // Special:Ask's own po= convention includes a trailing newline after
  // the last printout (confirmed against the real verified URL, and
  // matches the user's formula's own explicit trailing "%0A") - not
  // present between/after q= or p=.
  const po = printouts.length > 0 ? `${printouts.map((property) => `?${property}`).join('\n')}\n` : '';

  const topLevelParams = [];
  const otherParams = [];
  parameters.forEach(({ key, value }) => {
    if (TOP_LEVEL_PARAM_KEYS.has(key)) {
      topLevelParams.push({ key, value });
    } else if (key !== 'format' && key !== 'headers') {
      otherParams.push({ key, value });
    }
  });
  const formatParams = [{ key: 'format', value: 'csv' }, { key: 'headers', value: 'show' }, ...otherParams];
  const p = formatParams.map(({ key, value }) => `${key}=${value}`).join('/');

  const pairs = [['q', q], ['p', p], ['po', po], ...topLevelParams.map(({ key, value }) => [key, value])];
  const queryString = pairs.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');

  // Real Special:Ask URLs (and the user's own formula, which does the
  // same substitution explicitly) use "+" for spaces, not
  // encodeURIComponent's own "%20" - functionally identical to any
  // standard URL-decoder, but matching it exactly here means the
  // constructed URL is byte-for-byte what's already been verified
  // against the real wiki, not just "should be equivalent."
  return `${baseUrl}?title=Special:Ask&${queryString.replace(/%20/g, '+')}`;
}

export { buildSpecialAskUrl };
