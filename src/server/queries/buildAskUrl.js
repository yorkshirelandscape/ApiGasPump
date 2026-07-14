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

const ASK_WRAPPER_RE = /^\{\{\s*#ask\s*:([\s\S]*)\}\}$/i;
const CONDITION_LINE_RE = /^\[\[(.+?)::(.+)\]\]$/;
const PRINTOUT_LINE_RE = /^\|\?(.+)$/;
const PARAMETER_LINE_RE = /^\|([^|=]+)=(.*)$/;

/**
 * Parses a query written close to its natural {{#ask: ... }} wikitext
 * shape into the structured {conditions, printouts, parameters} shape
 * buildSpecialAskUrl expects - either the full transclusion or just
 * its inner content may be pasted, matched case-insensitively.
 *
 * Each non-empty trimmed line is classified independently by its own
 * start, never by splitting the whole blob on "|" - so a condition's
 * own bracket content is never touched, sidestepping the need to
 * handle any of SMW's own pipe-using syntax (OR-conditions, display
 * text) inside a condition. Conditions are still only ever a plain
 * "property::value" equality pair, though (the same ceiling
 * buildSpecialAskUrl's own structured input already has) - not
 * arbitrary bracket syntax, and not spread across multiple lines.
 * @param {string} text
 * @returns {{conditions: Array<{property: string, value: string}>, printouts: string[], parameters: Array<{key: string, value: string}>}}
 * @throws {Error} If a non-empty line matches none of the three known
 *   shapes - surfaces a typo immediately rather than silently building
 *   a wrong query.
 */
function parseAskQuery(text) {
  const wrapperMatch = ASK_WRAPPER_RE.exec((text || '').trim());
  const body = wrapperMatch ? wrapperMatch[1] : text || '';

  const conditions = [];
  const printouts = [];
  const parameters = [];

  body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line)
    .forEach((line) => {
      const conditionMatch = CONDITION_LINE_RE.exec(line);
      if (conditionMatch) {
        conditions.push({ property: conditionMatch[1].trim(), value: conditionMatch[2].trim() });
        return;
      }
      const printoutMatch = PRINTOUT_LINE_RE.exec(line);
      if (printoutMatch) {
        printouts.push(printoutMatch[1].trim());
        return;
      }
      const parameterMatch = PARAMETER_LINE_RE.exec(line);
      if (parameterMatch) {
        parameters.push({ key: parameterMatch[1].trim(), value: parameterMatch[2].trim() });
        return;
      }
      throw new Error(`Unrecognized line in Ask query: "${line}"`);
    });

  return { conditions, printouts, parameters };
}

/**
 * Convenience combining parseAskQuery and buildSpecialAskUrl - what
 * buildJob.js and the sidebar's Preview URL button actually call.
 * @param {string} baseUrl See buildSpecialAskUrl.
 * @param {string} askQueryText See parseAskQuery.
 * @returns {string} The full Special:Ask URL.
 */
function buildSpecialAskUrlFromQuery(baseUrl, askQueryText) {
  return buildSpecialAskUrl(baseUrl, parseAskQuery(askQueryText));
}

export { buildSpecialAskUrl, buildSpecialAskUrlFromQuery, parseAskQuery };
