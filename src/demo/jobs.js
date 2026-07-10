import { ApiClient } from '../server/api/ApiClient.js';
import { HeaderAuth } from '../server/api/auth/HeaderAuth.js';
import { OAuth2Auth } from '../server/api/auth/OAuth2Auth.js';
import { Utils } from '../server/utils.js';

const utils = new Utils();

/**
 * Illustrative only — NOT shipped library surface, and NOT tied to any
 * real API's query or response shape (in particular, not Warhorn or
 * Semantic MediaWiki). This exists purely to demonstrate wiring a job
 * up against each of the two auth strategies. A consuming project
 * (e.g. the tracker) defines its own real job list.
 *
 * Turns a flat list of items into a header row + data rows, using
 * Utils.flatten so nested response shapes still land as one row per item.
 * @param {Array<object>} items
 * @returns {Array<Array<*>>}
 */
function rowsFromItems(items) {
  const flatItems = items.map((item) => utils.flatten(item));
  if (flatItems.length === 0) {
    return [[]];
  }
  const headers = Object.keys(flatItems[0]);
  const dataRows = flatItems.map((item) => headers.map((h) => item[h]));
  return [headers, ...dataRows];
}

/**
 * Builds the demo job list. Deferred behind a function (rather than
 * module-level constants) so constructing the OAuth2/HeaderAuth
 * instances - which touch script properties and the OAuth2 library -
 * only happens when a caller actually asks for the jobs.
 * @returns {Array<object>}
 */
function getDemoJobs() {
  const oauth2Client = new ApiClient({
    id: 'demo-oauth2',
    baseEndpoint: 'https://example.com/api/graphql',
    auth: new OAuth2Auth('demo-oauth2', {
      clientId: PropertiesService.getScriptProperties().getProperty('DEMO_OAUTH2_CLIENT_ID'),
      clientSecret: PropertiesService.getScriptProperties().getProperty('DEMO_OAUTH2_CLIENT_SECRET'),
      authEndpoint: 'https://example.com/oauth/authorize',
      tokenEndpoint: 'https://example.com/oauth/token',
      grantType: 'authorization_code',
      scopes: ['openid'],
    }),
  });

  const headerClient = new ApiClient({
    id: 'demo-header',
    baseEndpoint: 'https://example.com/api/rest',
    // No headerValue passed here on purpose: HeaderAuth manages its own
    // storage internally (via setValue()/getValue()), so the value set
    // through init() or the Share/Import secret flow survives. Passing
    // a headerValue here would make the constructor overwrite that
    // storage on every single call to getDemoJobs() - including with
    // null whenever this property happened to be unset, silently
    // wiping out anything already configured.
    auth: new HeaderAuth('demo-header', {
      headerName: 'X-Api-Key',
    }),
  });

  const oauth2Job = {
    id: 'demo-oauth2-job',
    client: oauth2Client,
    queryDef: {
      id: 'exampleQuery',
      method: 'POST',
      buildRequest: (vars) => ({
        body: {
          query: 'query ExampleQuery($limit: Int) { items(limit: $limit) { id name } }',
          variables: vars,
        },
      }),
    },
    variables: { limit: 50 },
    transform: (pages) => rowsFromItems(pages.flatMap((page) => page?.data?.items ?? [])),
    destination: 'DemoOAuth2Data',
  };

  const headerJob = {
    id: 'demo-header-job',
    client: headerClient,
    queryDef: {
      id: 'exampleSearch',
      method: 'GET',
      buildRequest: (vars) => ({
        query: { action: 'example', format: 'json', q: vars.q ?? 'demo' },
      }),
    },
    variables: { q: 'demo' },
    transform: (pages) => rowsFromItems(pages.flatMap((page) => page?.results ?? [])),
    destination: 'DemoHeaderData',
  };

  return [oauth2Job, headerJob];
}

export { getDemoJobs };
