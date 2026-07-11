/**
 * Resolves a 'user'|'script' selector against caller-supplied Properties
 * objects. Deliberately does NOT call PropertiesService itself - Apps
 * Script scopes PropertiesService to whichever *project's own code* is
 * making the call, and this module is library code, so a direct call
 * here would silently operate on this library's own properties instead
 * of the consuming project's. The consuming project must obtain
 * PropertiesService.getUserProperties()/getScriptProperties() itself
 * and pass them through (see README's "Using this as a Library").
 * @param {'user'|'script'} mode
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {GoogleAppsScript.Properties.Properties}
 */
function resolvePropertyStore(mode, stores) {
  return mode === 'user' ? stores.user : stores.script;
}

export { resolvePropertyStore };
