'use strict';

// Chrome lets an extension read the current page ("activeTab") only after a
// click that reaches the extension. If Chrome opens the panel by itself
// (openPanelOnActionClick), the panel is never allowed to read anything, so the
// click is handled here.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch((err) => {
  console.error('Form preview: could not set side panel behavior', err);
});

chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ tabId: tab.id }).catch((err) => {
    console.error('Form preview: could not open the side panel', err);
  });
  // A panel that is already open reads the page the user just clicked on.
  chrome.runtime.sendMessage({ type: 'read-page' }).catch(() => {});
});
