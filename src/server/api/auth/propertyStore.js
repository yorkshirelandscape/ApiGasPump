/**
 * Resolves a PropertiesService store from a 'user'|'script' selector.
 * Shared by the auth strategies so callers can choose whether a
 * credential is isolated per-user (invisible to other script editors
 * in the Project Settings UI) or shared script-wide.
 * @param {'user'|'script'} mode
 * @returns {GoogleAppsScript.Properties.Properties}
 */
function resolvePropertyStore(mode) {
  return mode === 'user' ? PropertiesService.getUserProperties() : PropertiesService.getScriptProperties();
}

export { resolvePropertyStore };
