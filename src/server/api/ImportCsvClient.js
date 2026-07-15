import { parseCsv } from './csv.js';
import { setUrlQueryParam } from './url.js';

/**
 * A client for APIs that hand back CSV directly (e.g. Semantic
 * MediaWiki's Special:Ask with format=csv) rather than JSON - same
 * constructor shape and run(queryDef, variables) entry point as
 * ImportJsonClient/ApiClient, so it's usable anywhere a job expects a
 * client.
 *
 * Deliberately much simpler than ImportJsonClient: CSV data is already
 * flat/tabular by construction, so there's no root-path navigation and
 * no array-flattening. Pagination is supported, but only the
 * offset/page-parameter style most REST/CSV APIs actually use (see
 * run()'s doc comment) - not Relay cursors, which is what
 * ImportJsonClient is for.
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
   * @param {string} url
   * @param {string} method
   * @param {*} body
   * @returns {Array<Array<string>>} One page's parsed CSV rows (first
   *   row headers, the rest data).
   */
  #fetchPage(url, method, body) {
    const fetchOptions = {
      ...this.requestDefaults,
      method,
      muteHttpExceptions: true,
      headers: {
        ...this.requestDefaults.headers,
        ...this.auth.getHeaders(),
      },
    };
    if (body !== null && body !== undefined) {
      fetchOptions.payload = body;
    }

    const response = UrlFetchApp.fetch(url, fetchOptions);
    const status = response.getResponseCode();
    const text = response.getContentText();

    if (status < 200 || status >= 300) {
      throw new Error(
        `ImportCsvClient(${this.id}): request to ${url} failed with status ${status}: ${ImportCsvClient.#snippet(text)}`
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
        `ImportCsvClient(${this.id}): expected CSV from ${url} but got what looks like an HTML page instead (status ${status}) - the endpoint may be returning an error or block page rather than data: ${ImportCsvClient.#snippet(text)}`
      );
    }

    return parseCsv(text);
  }

  /**
   * @param {{method?: string, buildRequest: (vars: object) => {body?: *, pagination?: {param: string, style: 'offset'|'page', pageSize: number, start: number}}}} queryDef
   *   pagination is declarative (a plain config object, not a JS
   *   callback) - same convention as ImportJsonClient's
   *   paginationPageInfoPath/paginationCursorVariable, since the
   *   no-code Query sidebar can only persist serializable config,
   *   never an actual function. Omitting it (every query before this
   *   option existed) means exactly one request, unchanged from
   *   before. When present, param names the query-string parameter to
   *   set on baseEndpoint each page (via setUrlQueryParam - CSV has no
   *   structured envelope to unwrap a cursor from, so the endpoint's
   *   own query string is the only lever); style controls how the
   *   value advances each page ('offset' adds pageSize, 'page' adds 1
   *   - the stop condition is identical either way); start is the
   *   first page's value. Stops as soon as a page's data-row count is
   *   less than pageSize - CSV carries no total-count metadata, so a
   *   short page is the only generically-available "that was the last
   *   one" signal.
   * @param {object} [variables]
   * @returns {Array<Array<Array<string>>>} A single-element array
   *   wrapping the parsed, combined CSV rows (first row headers, the
   *   rest data - every page after the first has its own repeated
   *   header row dropped before appending), matching
   *   ImportJsonClient.run's/ApiClient.run's one-array-of-pages shape.
   */
  run(queryDef, variables = {}) {
    const { body, pagination } = queryDef.buildRequest(variables);

    if (!pagination) {
      return [this.#fetchPage(this.baseEndpoint, queryDef.method, body)];
    }

    const { param, style, pageSize, start } = pagination;
    const rows = [];
    let current = start;
    for (let page = 1; ; page++) {
      if (page > ImportCsvClient.MAX_PAGES) {
        throw new Error(
          `ImportCsvClient(${this.id}): exceeded ${ImportCsvClient.MAX_PAGES} pages - check pagination config.`
        );
      }

      const url = setUrlQueryParam(this.baseEndpoint, param, current);
      const pageRows = this.#fetchPage(url, queryDef.method, body);
      rows.push(...(page === 1 ? pageRows : pageRows.slice(1)));

      const dataRowCount = pageRows.length - 1;
      if (dataRowCount < pageSize) {
        break;
      }
      current += style === 'page' ? 1 : pageSize;
    }

    return [rows];
  }

  static #looksLikeHtml(text) {
    return /^\s*<(!doctype|html)/i.test(text);
  }

  static #snippet(text) {
    return text.length > 500 ? `${text.slice(0, 500)}…` : text;
  }
}

ImportCsvClient.MAX_PAGES = 100;

export { ImportCsvClient };
