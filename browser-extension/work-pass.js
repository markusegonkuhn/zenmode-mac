/**
 * Work pass: a deliberate, one-time exception from a block for a work-related visit.
 *
 * Scope: one tab + one site (e.g. instagram.com). The pass ends when
 * - the tab is closed,
 * - the tab navigates to another site,
 * - WORK_PASS_DURATION_MS has passed (the content script then blocks again),
 * - the browser restarts (passes live in chrome.storage.session).
 * Every grant is logged locally (chrome.storage.local) with its reason.
 */

const WORK_PASS_DURATION_MS = 20 * 60 * 1000;
const WORK_PASS_STATS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const WORK_PASS_LOG_LIMIT = 500;
const WORK_PASS_MIN_REASON_LENGTH = 3;
const WORK_PASS_MAX_REASON_LENGTH = 200;
const WORK_PASSES_STORAGE_KEY = 'workPasses';
const WORK_PASS_LOG_STORAGE_KEY = 'workPassLog';
const BLOCKED_PAGE_PATH = 'blocked.html';
const MS_PER_MINUTE = 60 * 1000;

/** Registrable domain → site a pass is bound to (aliases share one site). */
const WORK_PASS_SITE_BY_DOMAIN = Object.freeze({
  'youtube.com': 'youtube.com',
  'youtu.be': 'youtube.com',
  'youtube-nocookie.com': 'youtube.com',
  'instagram.com': 'instagram.com',
  'tiktok.com': 'tiktok.com'
});

/** Returns the blockable site for an http(s) URL, or null. */
function workPassSiteForUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (_) {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  const registrableDomain = parsed.hostname.toLowerCase().split('.').slice(-2).join('.');
  return WORK_PASS_SITE_BY_DOMAIN[registrableDomain] || null;
}

let workPassesQueue = Promise.resolve();

/**
 * Serialized read-modify-write on the pass map (keyed by tab id).
 * Expired passes are pruned on every access; storage is written only on change.
 */
function updateWorkPasses(mutate) {
  const run = workPassesQueue.then(async () => {
    const stored = await chrome.storage.session.get(WORK_PASSES_STORAGE_KEY);
    const passesByTab = stored[WORK_PASSES_STORAGE_KEY] || {};
    const before = JSON.stringify(passesByTab);
    const now = Date.now();
    for (const tabId of Object.keys(passesByTab)) {
      if (passesByTab[tabId].expiresAt <= now) {
        delete passesByTab[tabId];
      }
    }
    const result = mutate(passesByTab, now);
    if (JSON.stringify(passesByTab) !== before) {
      await chrome.storage.session.set({ [WORK_PASSES_STORAGE_KEY]: passesByTab });
    }
    return result;
  });
  workPassesQueue = run.catch(() => {});
  return run;
}

async function appendWorkPassLogEntry(entry) {
  const stored = await chrome.storage.local.get(WORK_PASS_LOG_STORAGE_KEY);
  const log = stored[WORK_PASS_LOG_STORAGE_KEY] || [];
  log.push(entry);
  await chrome.storage.local.set({
    [WORK_PASS_LOG_STORAGE_KEY]: log.slice(-WORK_PASS_LOG_LIMIT)
  });
}

async function countRecentWorkPassGrants() {
  const stored = await chrome.storage.local.get(WORK_PASS_LOG_STORAGE_KEY);
  const log = stored[WORK_PASS_LOG_STORAGE_KEY] || [];
  const windowStart = Date.now() - WORK_PASS_STATS_WINDOW_MS;
  return log.filter((entry) => entry.grantedAt >= windowStart).length;
}

async function getWorkPassInfo(targetUrl) {
  const site = workPassSiteForUrl(targetUrl);
  return {
    eligible: site !== null,
    site,
    durationMinutes: WORK_PASS_DURATION_MS / MS_PER_MINUTE,
    minReasonLength: WORK_PASS_MIN_REASON_LENGTH,
    grantsLast7Days: await countRecentWorkPassGrants()
  };
}

async function grantWorkPass(tabId, targetUrl, reason) {
  const site = workPassSiteForUrl(targetUrl);
  const trimmedReason = String(reason || '').trim().slice(0, WORK_PASS_MAX_REASON_LENGTH);
  if (!site || trimmedReason.length < WORK_PASS_MIN_REASON_LENGTH) {
    return { granted: false };
  }
  await updateWorkPasses((passesByTab, now) => {
    passesByTab[tabId] = { site, expiresAt: now + WORK_PASS_DURATION_MS, consumed: false };
  });
  await appendWorkPassLogEntry({ grantedAt: Date.now(), site, reason: trimmedReason });
  return { granted: true };
}

/** Called by the content script before it blocks; marks the pass as in use. */
function checkWorkPass(tabId, pageUrl) {
  return updateWorkPasses((passesByTab) => {
    const pass = passesByTab[tabId];
    if (!pass) {
      return { active: false };
    }
    if (pass.site !== workPassSiteForUrl(pageUrl)) {
      delete passesByTab[tabId];
      return { active: false };
    }
    pass.consumed = true;
    return { active: true };
  });
}

/**
 * Ends a pass once its tab shows another site. Without host permission the
 * tab URL is undefined, which also counts as "left the site". Passes not yet
 * consumed are skipped: the tab is still on blocked.html heading to the target.
 */
function revokeWorkPassOnSiteChange(tabId, tab) {
  return updateWorkPasses((passesByTab) => {
    const pass = passesByTab[tabId];
    if (pass && pass.consumed && workPassSiteForUrl(tab.url || '') !== pass.site) {
      delete passesByTab[tabId];
    }
  });
}

function revokeWorkPass(tabId) {
  return updateWorkPasses((passesByTab) => {
    delete passesByTab[tabId];
  });
}

function isTopFrameTabSender(sender) {
  return sender.id === chrome.runtime.id && Boolean(sender.tab) && sender.frameId === 0;
}

function isBlockedPageSender(sender) {
  const blockedPageUrl = chrome.runtime.getURL(BLOCKED_PAGE_PATH);
  return isTopFrameTabSender(sender) && String(sender.url || '').startsWith(blockedPageUrl);
}

function routeWorkPassMessage(message, sender) {
  switch (message.type) {
    case WORK_PASS_MESSAGE.GET_INFO:
      return isBlockedPageSender(sender) ? getWorkPassInfo(message.targetUrl) : null;
    case WORK_PASS_MESSAGE.GRANT:
      return isBlockedPageSender(sender)
        ? grantWorkPass(sender.tab.id, message.targetUrl, message.reason)
        : null;
    case WORK_PASS_MESSAGE.CHECK:
      return isTopFrameTabSender(sender) ? checkWorkPass(sender.tab.id, sender.url) : null;
    default:
      return null;
  }
}

function registerWorkPassListeners() {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const pending = message && routeWorkPassMessage(message, sender);
    if (!pending) {
      return false;
    }
    pending.then(sendResponse, () => sendResponse(null));
    return true;
  });

  chrome.tabs.onUpdated.addListener((tabId, _changeInfo, tab) => {
    revokeWorkPassOnSiteChange(tabId, tab);
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    revokeWorkPass(tabId);
  });
}
