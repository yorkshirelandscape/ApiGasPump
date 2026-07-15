/**
 * Overwrites (or appends, if absent) one query-string parameter on a
 * URL string. Hand-written rather than relying on GAS V8's `URL`/
 * `URLSearchParams` support (unverified outside a real Apps Script
 * runtime) - matches this project's established preference for small,
 * directly-testable pure utilities over trusting an unconfirmed
 * platform API (see parseCsv, buildAskUrl.js).
 * @param {string} url
 * @param {string} name
 * @param {string|number} value
 * @returns {string}
 */
function setUrlQueryParam(url, name, value) {
  const [base, query = ''] = url.split('?');
  const encodedName = encodeURIComponent(name);
  const params = query
    .split('&')
    .filter(Boolean)
    .filter((pair) => pair.split('=')[0] !== encodedName);
  params.push(`${encodedName}=${encodeURIComponent(value)}`);
  return `${base}?${params.join('&')}`;
}

export { setUrlQueryParam };
