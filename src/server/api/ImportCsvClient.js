import { parseCsv } from './csv.js';

/**
 * A client for APIs that hand back CSV directly (e.g. Semantic
 * MediaWiki's Special:Ask with format=csv) rather than JSON - same
 * constructor shape and run(queryDef, variables) entry point as
 * ImportJsonClient/ApiClient, so it's usable anywhere a job expects a
 * client.
 *
 * Deliberately much simpler than ImportJsonClient: CSV data is already
 * flat/tabular by construction, so there's no root-path navigation, no
 * array-flattening, and (v1 scope) no pagination support - a source
 * API's own limit/offset query params, baked into the endpoint or
 * payload, are the only lever for that. Use ImportJsonClient (or
 * ApiClient with a caller-supplied queryDef.paginate) for APIs that
 * need more than a single request.
 */
class ImportCsvClient {
  /**
   * @param {{
   *   id: string,
   *   baseEndpoint: string,
   *   auth: {getHeaders: Function, hasAccess: Function, getAuthorizationUrl: Function, reset: Function},
   *   requestDefaults?: object,
   * }} options
   */
  constructor({ id, baseEndpoint, auth, requestDefaults = {} }) {
    this.id = id;
    this.baseEndpoint = baseEndpoint;
    this.auth = auth;
    this.requestDefaults = requestDefaults;
  }

  /**
   * @param {{method?: string, buildRequest: (vars: object) => {body?: *}}} queryDef
   * @param {object} [variables]
   * @returns {Array<Array<Array<string>>>} A single-element array
   *   wrapping the parsed CSV rows (first row headers, the rest data),
   *   matching ImportJsonClient.run's/ApiClient.run's
   *   one-array-of-pages shape.
   */
  run(queryDef, variables = {}) {
    const { body } = queryDef.buildRequest(variables);
    const fetchOptions = {
      ...this.requestDefaults,
      method: queryDef.method,
      muteHttpExceptions: true,
      headers: {
        ...this.requestDefaults.headers,
        ...this.auth.getHeaders(),
      },
    };
    if (body !== null && body !== undefined) {
      fetchOptions.payload = body;
    }

    const response = UrlFetchApp.fetch(this.baseEndpoint, fetchOptions);
    const status = response.getResponseCode();
    const text = response.getContentText();

    if (status < 200 || status >= 300) {
      throw new Error(
        `ImportCsvClient(${this.id}): request to ${this.baseEndpoint} failed with status ${status}: ${ImportCsvClient.#snippet(text)}`
      );
    }
    // A WAF/CDN in front of the real endpoint (e.g. Cloudflare, common
    // for wiki hosting) can serve a bot-challenge or error page with a
    // perfectly ordinary 200 status - the status check above wouldn't
    // catch that. Left unparsed, that HTML's own commas/angle brackets
    // produce a ragged, nonsensical table that only surfaces much later
    // as a confusing "columns don't match" error from Range.setValues -
    // this catches it right at the source, with the actual response
    // body to explain why.
    if (ImportCsvClient.#looksLikeHtml(text)) {
      throw new Error(
        `ImportCsvClient(${this.id}): expected CSV from ${this.baseEndpoint} but got what looks like an HTML page instead (status ${status}) - the endpoint may be returning an error or block page rather than data: ${ImportCsvClient.#snippet(text)}`
      );
    }

    return [parseCsv(text)];
  }

  static #looksLikeHtml(text) {
    return /^\s*<(!doctype|html)/i.test(text);
  }

  static #snippet(text) {
    return text.length > 500 ? `${text.slice(0, 500)}…` : text;
  }
}

export { ImportCsvClient };
