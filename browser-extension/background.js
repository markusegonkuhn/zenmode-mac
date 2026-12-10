importScripts('work-pass-messages.js', 'work-pass.js');

const PING_URL = 'http://127.0.0.1:17399/extension-ping';

async function pingZenmode() {
  try {
    await fetch(PING_URL, { method: 'POST', cache: 'no-store' });
  } catch (_) {
    /* Zenmode nicht gestartet */
  }
}

chrome.runtime.onInstalled.addListener(() => {
  pingZenmode();
});

chrome.runtime.onStartup.addListener(() => {
  pingZenmode();
});

pingZenmode();

chrome.alarms.create('zenmode-extension-ping', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'zenmode-extension-ping') {
    pingZenmode();
  }
});

registerWorkPassListeners();
