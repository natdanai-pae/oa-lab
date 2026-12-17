'use strict';
async function configure() {
  await chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true});
  await chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
}
chrome.runtime.onInstalled.addListener(configure);
chrome.runtime.onStartup.addListener(configure);
