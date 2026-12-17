// Opens Hamza Extractor in Chrome's side panel from the toolbar icon.
async function enableSidePanelBehavior() {
  try {
    if (chrome.sidePanel?.setPanelBehavior) {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    }
  } catch (error) {
    console.warn('Hamza Extractor side panel behavior unavailable:', error?.message || error);
  }
}

chrome.runtime.onInstalled.addListener(enableSidePanelBehavior);
chrome.runtime.onStartup.addListener(enableSidePanelBehavior);

enableSidePanelBehavior();

chrome.action.onClicked.addListener(async (tab) => {
  try {
    if (chrome.sidePanel?.open && tab?.id) {
      await chrome.sidePanel.open({ tabId: tab.id });
    }
  } catch (error) {
    console.warn('Unable to open Hamza Extractor side panel:', error?.message || error);
  }
});
