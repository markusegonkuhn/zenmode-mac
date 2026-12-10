(function () {
  const BLOCK_TYPE_SOCIAL = 'social';
  const YOUTUBE_HOME_URL = 'https://www.youtube.com/';

  function translate(key, substitutions) {
    return chrome.i18n.getMessage(key, substitutions);
  }

  function applyStaticTranslations() {
    document.querySelectorAll('[data-i18n]').forEach((element) => {
      element.textContent = translate(element.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((element) => {
      element.placeholder = translate(element.dataset.i18nPlaceholder);
    });
  }

  function goBackOrFallback(fallback) {
    try {
      if (window.history.length > 1) {
        window.history.back();
        return;
      }
    } catch (_) {
      /* ignore */
    }
    if (typeof fallback === 'function') {
      fallback();
    } else if (fallback) {
      window.location.href = fallback;
    }
  }

  function closeTab() {
    try {
      window.close();
    } catch (_) {
      /* ignore */
    }
  }

  function renderBlockReason(blockType) {
    const isSocial = blockType === BLOCK_TYPE_SOCIAL;
    document.title = translate(isSocial ? 'blockedSocialTitle' : 'blockedShortsTitle');
    document.getElementById('headline').textContent = translate(
      isSocial ? 'blockedSocialHeadline' : 'blockedShortsHeadline'
    );
    document.getElementById('copy').textContent = translate(
      isSocial ? 'blockedSocialCopy' : 'blockedShortsCopy'
    );
    document.getElementById('link').addEventListener('click', (event) => {
      event.preventDefault();
      goBackOrFallback(isSocial ? closeTab : YOUTUBE_HOME_URL);
    });
  }

  async function sendWorkPassMessage(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (_) {
      return null;
    }
  }

  /**
   * One-time work pass: question → reason (deliberate friction) → grant for this tab.
   * Only shown when the background accepts the target URL as a blockable site.
   */
  async function setupWorkPass(targetUrl) {
    if (!targetUrl) return;
    const workPassInfo = await sendWorkPassMessage({
      type: WORK_PASS_MESSAGE.GET_INFO,
      targetUrl
    });
    if (!workPassInfo || !workPassInfo.eligible) return;

    const section = document.getElementById('work-pass');
    const startButton = document.getElementById('work-pass-start');
    const form = document.getElementById('work-pass-form');
    const reasonInput = document.getElementById('work-pass-reason');
    const cancelButton = document.getElementById('work-pass-cancel');
    const confirmButton = document.getElementById('work-pass-confirm');
    const errorText = document.getElementById('work-pass-error');

    document.getElementById('work-pass-scope').textContent = translate('workPassScope', [
      workPassInfo.site,
      String(workPassInfo.durationMinutes)
    ]);
    document.getElementById('work-pass-stats').textContent = translate('workPassStats', [
      String(workPassInfo.grantsLast7Days)
    ]);

    function hasValidReason() {
      return reasonInput.value.trim().length >= workPassInfo.minReasonLength;
    }

    function resetForm() {
      form.hidden = true;
      errorText.hidden = true;
      reasonInput.value = '';
      confirmButton.disabled = true;
      startButton.hidden = false;
    }

    startButton.addEventListener('click', () => {
      startButton.hidden = true;
      form.hidden = false;
      reasonInput.focus();
    });

    reasonInput.addEventListener('input', () => {
      confirmButton.disabled = !hasValidReason();
    });

    cancelButton.addEventListener('click', resetForm);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!hasValidReason()) return;
      confirmButton.disabled = true;
      errorText.hidden = true;
      const grantResult = await sendWorkPassMessage({
        type: WORK_PASS_MESSAGE.GRANT,
        targetUrl,
        reason: reasonInput.value
      });
      if (grantResult && grantResult.granted) {
        window.location.replace(targetUrl);
        return;
      }
      errorText.hidden = false;
      confirmButton.disabled = false;
    });

    section.hidden = false;
  }

  const params = new URLSearchParams(window.location.search || '');
  applyStaticTranslations();
  renderBlockReason(params.get('type'));
  setupWorkPass(params.get('target'));
})();
