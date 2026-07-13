import { OAuth2Auth } from './api/auth/OAuth2Auth.js';
import { buildAuth } from './connections/buildAuth.js';
import { listConnections } from './connections/connectionStore.js';
import { Utils } from './utils.js';

const utils = new Utils();

/**
 * Stateless orchestrator for running query jobs against a spreadsheet.
 *
 * A job is: `{ id, client, queryDef, transform, destination, variables? }`
 *   - client: an ApiClient instance (already bound to an auth strategy
 *     and baseEndpoint)
 *   - queryDef: the transport-agnostic descriptor ApiClient.run expects
 *   - transform: (pages: Array<*>) => rows[][], caller-supplied
 *   - destination: the name of the target named range
 *   - variables: optional initial variables passed to the query
 *
 * Jobs carry their own auth/client, so this class holds no per-instance
 * state — every method is static and operates on the active spreadsheet.
 */
class ApiService {
  /**
   * Sets the named range used as a job's write destination. If the named
   * range doesn't exist yet and no range is given, prompts the user to
   * use the active cell.
   * @param {string} name The named range to set/create.
   * @param {?Range} [range] The range to point the named range at.
   */
  static setOrigin(name, range = null) {
    const workbook = SpreadsheetApp.getActiveSpreadsheet();
    const existing = workbook.getNamedRanges().find((r) => r.getName() === name);
    if (existing) {
      if (range) {
        existing.setRange(range);
      }
    } else if (range) {
      workbook.setNamedRange(name, range);
    } else {
      const ui = SpreadsheetApp.getUi();
      const response = ui.alert(`No origin range provided for "${name}". Use active cell?`, ui.ButtonSet.OK_CANCEL);
      if (response === ui.Button.OK) {
        workbook.setNamedRange(name, workbook.getActiveCell());
      }
    }
  }

  /**
   * @param {string} name The named range to look up.
   * @returns {?Range} The range, or undefined if not set.
   */
  static getOrigin(name) {
    const workbook = SpreadsheetApp.getActiveSpreadsheet();
    return workbook
      .getNamedRanges()
      .find((r) => r.getName() === name)
      ?.getRange();
  }

  /**
   * Shows the authorization sidebar for a job's auth strategy. A no-op
   * (just logs) for jobs whose auth strategy has no interactive
   * authorization step (e.g. HeaderAuth).
   * @param {object} job
   * @param {string} scriptId The consuming project's own
   *   ScriptApp.getScriptId() - this is library code, so it can't call
   *   ScriptApp itself and get a correctly-scoped answer (see
   *   propertyStore.js for the same class of issue with PropertiesService).
   */
  static showSidebar(job, scriptId) {
    const authorizationUrl = job.client.auth.getAuthorizationUrl();
    if (!authorizationUrl) {
      Logger.log(`ApiService: job "${job.id}" does not require interactive authorization.`);
      return;
    }
    const callbackUri = `https://script.google.com/macros/d/${scriptId}/usercallback`;
    const template = HtmlService.createTemplate(
      '<a href="<?= authorizationUrl ?>" target="_blank">Authorize</a>. ' +
        'Retry when the authorization is complete. ' +
        "In case you need it, here's your callback URI: <a href='<?= callbackUri ?>'><?= callbackUri ?></a>."
    );
    template.authorizationUrl = authorizationUrl;
    template.callbackUri = callbackUri;
    SpreadsheetApp.getUi().showSidebar(template.evaluate());
  }

  /**
   * Logs a job's auth strategy out, clearing any stored credentials.
   * @param {object} job
   */
  static logout(job) {
    job.client.auth.reset();
  }

  /**
   * Runs a single job: executes its query, applies its transform, and
   * writes the result to its destination named range. If the job's auth
   * strategy hasn't been authorized yet, shows the sidebar instead.
   * @param {object} job
   * @param {string} scriptId See showSidebar's JSDoc.
   * @returns {boolean} true if the job actually ran and wrote data,
   *   false if it bailed early because the connection isn't authorized
   *   yet (the sidebar was shown instead) - lets a caller that tracks
   *   "last successful run" timestamps skip recording this as one.
   */
  static runJob(job, scriptId) {
    if (!job.client.auth.hasAccess()) {
      ApiService.showSidebar(job, scriptId);
      return false;
    }

    const pages = job.client.run(job.queryDef, job.variables ?? {});
    const rows = job.transform(pages);

    const origin = ApiService.getOrigin(job.destination);
    if (!origin) {
      throw new Error(
        `ApiService: no origin set for destination "${job.destination}". Call setOrigin("${job.destination}", range) first.`
      );
    }
    const written = utils.setDataRange(origin, rows, true);
    // Keep the destination named range's own bounds in sync with what
    // was actually just written, so the next run's setDataRange clears
    // this run's full footprint (not just its own new data's size) -
    // otherwise a shrinking result would leave stale rows/columns
    // behind past the new data's edge. See setDataRange's doc comment.
    ApiService.setOrigin(job.destination, written);
    SpreadsheetApp.getActiveSpreadsheet().toast(`Wrote to "${job.destination}".`, job.name || job.id);
    return true;
  }

  /**
   * Runs an array of jobs. A single job's failure is logged and doesn't
   * prevent the rest from running.
   * @param {Array<object>} jobs
   * @param {string} scriptId See showSidebar's JSDoc.
   * @param {(job: object, succeeded: boolean) => void} [onJobComplete]
   *   Called once per job, after it's done (success, failure, or a
   *   not-authorized-yet bail-out) - lets a caller do its own
   *   per-job bookkeeping (e.g. recording a last-run timestamp only
   *   for genuine successes) without changing this method's own
   *   return shape.
   * @returns {Array<{id: string, error: Error}>} Any jobs that failed.
   */
  static runJobs(jobs, scriptId, onJobComplete) {
    const errors = [];
    for (const job of jobs) {
      let succeeded = false;
      try {
        succeeded = ApiService.runJob(job, scriptId);
      } catch (e) {
        Logger.log(`ApiService: job "${job.id}" failed: ${e.message}`);
        errors.push({ id: job.id, error: e });
      }
      if (onJobComplete) {
        onJobComplete(job, succeeded);
      }
    }
    return errors;
  }
}

/**
 * Shared OAuth2 callback for all OAuth2Auth instances in the script.
 * See this library's README for full setup instructions - in short,
 * your own bound script needs a thin top-level authCallback(request)
 * wrapper delegating here, since Apps Script's OAuth2 callback
 * dispatch (like triggers and menu items) only resolves plain
 * function names in the calling project itself.
 *
 * The execution that handles an OAuth2 redirect calls this as its
 * first and only action - nothing else has constructed any
 * connection's OAuth2Auth yet, so OAuth2Auth's dispatch registry
 * starts empty. Reconstruct every OAuth2 connection's auth object
 * first (registering it) so handleCallback has something to match
 * the incoming request against - without this, every callback reports
 * "Denied" regardless of whether authorization actually succeeded.
 * @param {!Object} request The callback request object.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {HtmlOutput} The HTML output to display to the user.
 */
function authCallback(request, stores) {
  listConnections(stores)
    .filter((connection) => connection.authType === 'oauth2')
    .forEach((connection) => buildAuth(connection, stores));

  const isAuthorized = OAuth2Auth.handleCallback(request);
  return isAuthorized
    ? HtmlService.createHtmlOutput('Success! You can close this tab.')
    : HtmlService.createHtmlOutput('Denied. You can close this tab.');
}

export { ApiService, authCallback };
