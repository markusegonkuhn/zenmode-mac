function formatElapsed(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${m}:${String(sec).padStart(2, '0')}`;
}

const params = new URLSearchParams(window.location.search);
const displayId = Number(params.get('displayId'));

const timeEl = document.getElementById('time');
const titleEl = document.getElementById('title');
const zenBtn = document.getElementById('zenBtn');
const pauseBtn = document.getElementById('pauseBtn');
const doneBtn = document.getElementById('doneBtn');
const centerBtn = document.getElementById('centerBtn');
const barEl = document.getElementById('bar');

function syncZenButton(ids) {
  if (!zenBtn) return;
  const on = Array.isArray(ids) && ids.includes(displayId);
  zenBtn.classList.toggle('on', on);
  zenBtn.title = on
    ? 'Zen aus auf diesem Monitor'
    : 'Zen an auf diesem Monitor (Rest schwärzen)';
}

function syncPauseButton(paused) {
  if (!pauseBtn) return;
  pauseBtn.classList.toggle('on', paused);
  pauseBtn.textContent = paused ? 'Weiter' : 'Pause';
  pauseBtn.title = paused
    ? 'Aufgabe fortsetzen'
    : 'Pause: Timer stoppen, alle Bildschirme schwärzen';
  if (barEl) barEl.classList.toggle('is-paused', paused);
}

let unsub = () => {};
let unsubBlackout = () => {};
let unsubPause = () => {};
if (window.zen) {
  if (!Number.isFinite(displayId)) {
    zenBtn.style.display = 'none';
    if (centerBtn) centerBtn.style.display = 'none';
  }

  unsub = window.zen.onTimerTick(({ elapsed, title, paused }) => {
    timeEl.textContent = formatElapsed(elapsed);
    titleEl.textContent = title || '—';
    if (paused != null) syncPauseButton(paused);
  });

  window.zen.getState().then((s) => syncPauseButton(s.paused));
  unsubPause = window.zen.onPauseChange(({ paused }) => syncPauseButton(paused));

  window.zen.getBlackout().then((s) => syncZenButton(s.ids));
  unsubBlackout = window.zen.onBlackoutChange(({ ids }) => syncZenButton(ids));

  if (pauseBtn) {
    pauseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (pauseBtn.classList.contains('on')) {
        window.zen.resumeTask();
      } else {
        window.zen.pauseTask();
      }
    });
  }

  zenBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (Number.isFinite(displayId)) {
      window.zen.toggleBlackoutForDisplay(displayId);
    }
  });

  doneBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.zen.overlayClicked();
  });

  if (centerBtn && window.zen.resetOverlayPosition) {
    centerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (Number.isFinite(displayId)) {
        window.zen.resetOverlayPosition(displayId);
      }
    });
  }
}

window.addEventListener('beforeunload', () => {
  unsub();
  unsubBlackout();
  unsubPause();
});
