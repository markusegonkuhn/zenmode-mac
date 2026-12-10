(function () {
  const STATE_URL = 'http://127.0.0.1:17399/state';
  const INTENTIONAL_STYLE_ID = 'zenmode-intentional-youtube-style';

  /**
   * „Intentional YouTube“: linke Leiste bleibt (ohne Shorts), kein Start/Feed-Inhalt, kein Shorts-Kram;
   * Suchergebnisse + Watch bleiben (Watch ohne Related/Kommentare).
   */
  const INTENTIONAL_YOUTUBE_CSS = `
/* Shorts-Regale & Shorts in der Navigation */
html.zenmode-intentional-youtube ytd-reel-shelf-renderer,
html.zenmode-intentional-youtube ytd-rich-section-renderer:has(a[href^="/shorts"]),
html.zenmode-intentional-youtube ytd-rich-section-renderer:has(a[href*="youtube.com/shorts"]),
html.zenmode-intentional-youtube ytd-rich-section-renderer:has([href*="/shorts"]),
html.zenmode-intentional-youtube ytd-rich-shelf-renderer:has(a[href*="/shorts"]),
html.zenmode-intentional-youtube ytd-guide-entry-renderer:has(a[href*="/shorts"]),
html.zenmode-intentional-youtube ytd-mini-guide-entry-renderer:has(a[href*="/shorts"]),
html.zenmode-intentional-youtube ytm-reel-shelf-renderer,
html.zenmode-intentional-youtube ytm-rich-section-renderer:has(a[href*="/shorts"]) {
  display: none !important;
}

/* Left guide: keep only the first section and the "You" section (history); drop subscriptions, explore, etc. */
html.zenmode-intentional-youtube ytd-guide-section-renderer:not(:first-child):not(:has(a[href="/feed/history"])),
html.zenmode-intentional-youtube ytd-guide-entry-renderer:has(a[title="Shorts"]),
html.zenmode-intentional-youtube ytd-mini-guide-entry-renderer:has(a[title="Shorts"]),
html.zenmode-intentional-youtube ytd-guide-entry-renderer:has(a[href="/feed/subscriptions"]),
html.zenmode-intentional-youtube ytd-mini-guide-entry-renderer:has(a[href="/feed/subscriptions"]) {
  display: none !important;
}

/* Shorts in der Masthead-Leiste */
html.zenmode-intentional-youtube ytd-masthead a[href="/shorts"],
html.zenmode-intentional-youtube ytd-masthead a[href^="/shorts?"] {
  display: none !important;
}

/* Feed-Chips */
html.zenmode-intentional-youtube ytd-feed-filter-chip-bar-renderer,
html.zenmode-intentional-youtube ytd-chip-cloud-renderer {
  display: none !important;
}

/* Startseite & Abo-/Trend-Feed: kein Katalog, nur Suche */
html.zenmode-intentional-youtube[data-zen-yt-page="home"] ytd-browse #primary,
html.zenmode-intentional-youtube[data-zen-yt-page="feed"] ytd-browse #primary {
  display: none !important;
}

/* Kanal-„Entdecken“ ohne Umweg über Suche aus */
html.zenmode-intentional-youtube[data-zen-yt-page="channel"] ytd-browse #primary {
  display: none !important;
}

/* Sonstige Browse-Seiten (Gaming, Kids, …): kein Hauptgitter */
html.zenmode-intentional-youtube[data-zen-yt-page="other"] ytd-browse #primary {
  display: none !important;
}

/* Watch: no related videos or comments; right column stays so the transcript panel can open */
html.zenmode-intentional-youtube[data-zen-yt-page="watch"] ytd-watch-flexy #related,
html.zenmode-intentional-youtube[data-zen-yt-page="watch"] ytd-comments-section-renderer,
html.zenmode-intentional-youtube[data-zen-yt-page="watch"] ytd-engagement-panel-section-list-renderer:not([target-id*="transcript"]),
html.zenmode-intentional-youtube[data-zen-yt-page="watch"] ytd-watch-next-secondary-results-renderer {
  display: none !important;
}

/* Playlist: Liste behalten, rechte Spalte weg */
html.zenmode-intentional-youtube[data-zen-yt-page="playlist"] ytd-browse #secondary {
  display: none !important;
}

/* Mobile Web (m.youtube.com): Start-Feed weg */
html.zenmode-intentional-youtube[data-zen-yt-page="home"] ytm-browse #browse-content > ytm-rich-grid-renderer,
html.zenmode-intentional-youtube[data-zen-yt-page="feed"] ytm-browse #browse-content > ytm-rich-grid-renderer,
html.zenmode-intentional-youtube[data-zen-yt-page="home"] ytm-browse ytm-rich-grid-renderer,
html.zenmode-intentional-youtube[data-zen-yt-page="feed"] ytm-browse ytm-rich-grid-renderer {
  display: none !important;
}

html.zenmode-intentional-youtube[data-zen-yt-page="watch"] ytm-watch #secondary,
html.zenmode-intentional-youtube[data-zen-yt-page="watch"] ytm-single-column-watch-next-results-renderer {
  display: none !important;
}
`.trim();

  function getBlockedPageUrl(kind) {
    const query = new URLSearchParams({
      type: kind === 'social' ? 'social' : 'shorts',
      target: window.location.href
    });
    try {
      const rt = typeof chrome !== 'undefined' ? chrome.runtime : undefined;
      if (!rt || typeof rt.getURL !== 'function') {
        return fallbackBlockPageDataUrl(kind);
      }
      const id = rt.id;
      if (!id || id === 'invalid') {
        return fallbackBlockPageDataUrl(kind);
      }
      const u = rt.getURL('blocked.html') + '?' + query.toString();
      if (!u.includes('chrome-extension://invalid')) {
        return u;
      }
    } catch (_) {
      /* ignore */
    }
    return fallbackBlockPageDataUrl(kind);
  }

  function fallbackBlockPageDataUrl(kind) {
    const social = kind === 'social';
    const title = 'Zenmode – Fokus';
    const headline = 'Im Fokus nicht verfügbar';
    const body = social
      ? 'Du arbeitest gerade im Arbeitsmodus. YouTube, Instagram und TikTok sind dafür gesperrt. Mit „Einfach daddeln“ startest du einen lockeren Modus ohne diesen kompletten Block.'
      : 'Die Zenmode-Erweiterung sperrt YouTube Shorts hier – auch wenn die Desktop-App nicht läuft. Normales YouTube erreichst du über „Zurück“.';
    const linkHtml = social
      ? '<a href="#" onclick="event.preventDefault();try{if(history.length>1){history.back();}else{window.close();}}catch(e){window.close();}return false;">Zurück</a>'
      : '<a href="#" onclick="event.preventDefault();try{if(history.length>1){history.back();}else{location.href=\'https://www.youtube.com/\';}}catch(e){location.href=\'https://www.youtube.com/\';}return false;">Zurück</a>';
    const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${title}</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#0d0d0f;color:#f5f5f7;-webkit-font-smoothing:antialiased}
main{max-width:420px;text-align:center}
.badge{display:inline-block;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#8e8e93;margin-bottom:16px}
h1{font-size:20px;font-weight:600;margin:0 0 12px;letter-spacing:-.02em}
p{font-size:15px;line-height:1.5;color:#a1a1a6;margin:0 0 24px}
a{display:inline-block;font-size:14px;font-weight:500;color:#64d2ff;text-decoration:none}
a:hover{text-decoration:underline}
</style></head><body><main><div class="badge">Zenmode</div><h1>${headline}</h1><p>${body}</p>${linkHtml}</main></body></html>`;
    return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
  }

  function isStrictSocialHost(hostname) {
    const h = (hostname || '').toLowerCase();
    if (h === 'youtu.be') return true;
    if (h === 'youtube.com' || h.endsWith('.youtube.com')) return true;
    if (h === 'instagram.com' || h.endsWith('.instagram.com')) return true;
    if (h === 'tiktok.com' || h.endsWith('.tiktok.com')) return true;
    return false;
  }

  function isYoutubeHost(hostname) {
    const h = (hostname || '').toLowerCase();
    if (h === 'youtu.be') return true;
    if (h === 'youtube.com' || h.endsWith('.youtube.com')) return true;
    if (h.includes('youtube-nocookie')) return true;
    return false;
  }

  function pathLooksLikeShorts() {
    const p = window.location.pathname || '';
    return p === '/shorts' || p.startsWith('/shorts/');
  }

  /** Für CSS-Selektoren: welche YouTube-Ansicht? */
  function getYoutubeZenPage() {
    const host = (window.location.hostname || '').toLowerCase();
    const p = window.location.pathname || '';
    const q = new URLSearchParams(window.location.search || '');

    if (host === 'youtu.be' && p.length > 1 && p !== '/') {
      return 'watch';
    }
    if (p === '/watch' || p.startsWith('/watch/')) return 'watch';
    if (p === '/results' || q.has('search_query')) return 'search';
    if (p === '/playlist' || p.startsWith('/playlist')) return 'playlist';
    if (p === '/feed' || p.startsWith('/feed/')) return 'feed';
    if (p === '/') return 'home';
    if (p.startsWith('/@') || p.startsWith('/channel/') || p.startsWith('/c/')) {
      const parts = p.split('/');
      const tab = parts[2] || parts[3] || '';
      if (tab === 'videos' || tab === 'streams' || tab === 'podcasts' || tab === 'playlists') {
        return 'channel-tabs';
      }
      return 'channel';
    }
    return 'other';
  }

  function ensureIntentionalStyleElement() {
    if (document.getElementById(INTENTIONAL_STYLE_ID)) return;
    const s = document.createElement('style');
    s.id = INTENTIONAL_STYLE_ID;
    s.textContent = INTENTIONAL_YOUTUBE_CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function setIntentionalYoutube(on, page) {
    const root = document.documentElement;
    if (on) {
      root.classList.add('zenmode-intentional-youtube');
      root.setAttribute('data-zen-yt-page', page || 'other');
      ensureIntentionalStyleElement();
    } else {
      root.classList.remove('zenmode-intentional-youtube');
      root.removeAttribute('data-zen-yt-page');
      const el = document.getElementById(INTENTIONAL_STYLE_ID);
      if (el) el.remove();
    }
  }

  /** Asks the background whether this tab holds a work pass for the current site. */
  async function hasWorkPass() {
    try {
      const response = await chrome.runtime.sendMessage({ type: WORK_PASS_MESSAGE.CHECK });
      return Boolean(response && response.active);
    } catch (_) {
      /* extension reloaded or service worker unavailable */
      return false;
    }
  }

  let redirecting = false;

  async function tick() {
    let focusActive = false;
    let daddleMode = false;
    let allowInstagram = false;
    try {
      const r = await fetch(STATE_URL, { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        focusActive = Boolean(j && j.focusActive);
        daddleMode = Boolean(j && j.daddleMode);
        allowInstagram = Boolean(j && j.allowInstagram);
      }
    } catch (_) {
      /* Zenmode nicht gestartet oder Port blockiert */
    }

    const strictWork = focusActive && !daddleMode;
    const host = window.location.hostname;

    const isInstagram = host === 'instagram.com' || host.endsWith('.instagram.com');
    const blockSocial = strictWork && isStrictSocialHost(host) && !(isInstagram && allowInstagram);
    const blockShorts = isYoutubeHost(host) && pathLooksLikeShorts();
    const workPassActive = (blockSocial || blockShorts) && (await hasWorkPass());

    if (blockSocial && !workPassActive && !redirecting) {
      redirecting = true;
      window.location.replace(getBlockedPageUrl('social'));
      return;
    }

    if (isYoutubeHost(host)) {
      if (blockShorts && !workPassActive && !redirecting) {
        redirecting = true;
        window.location.replace(getBlockedPageUrl('shorts'));
        return;
      }
      if (!strictWork || workPassActive) {
        setIntentionalYoutube(true, getYoutubeZenPage());
        return;
      }
      setIntentionalYoutube(false);
      return;
    }
  }

  tick();
  setInterval(tick, 1200);

  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      redirecting = false;
      tick();
    }
  }, 400);
})();
