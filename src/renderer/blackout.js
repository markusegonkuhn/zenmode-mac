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
const displayId = params.get('displayId');
const pauseTimeEl = document.getElementById('pauseTime');
const pauseTitleEl = document.getElementById('pauseTitle');
const resumeBtn = document.getElementById('resumeBtn');

function applyPauseInfo({ paused, title, elapsed }) {
  document.body.classList.toggle('paused', Boolean(paused));
  document.body.classList.toggle('idle', !paused);
  if (pauseTimeEl && elapsed != null) {
    pauseTimeEl.textContent = formatElapsed(elapsed);
  }
  if (pauseTitleEl) {
    pauseTitleEl.textContent = title || '—';
  }
}

if (resumeBtn && window.zen) {
  resumeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.zen.resumeTask();
  });
}

document.body.addEventListener('click', () => {
  if (!document.body.classList.contains('paused') && window.zen && displayId != null) {
    window.zen.blackoutDismissFor(Number(displayId));
  }
});

let unsubPause = () => {};
let unsubInfo = () => {};
if (window.zen) {
  window.zen.getState().then((s) => {
    applyPauseInfo({
      paused: s.paused,
      title: s.title,
      elapsed: s.elapsed
    });
  });

  unsubPause = window.zen.onPauseChange(({ paused }) => {
    window.zen.getState().then((s) => {
      applyPauseInfo({
        paused,
        title: s.title,
        elapsed: s.elapsed
      });
    });
  });

  unsubInfo = window.zen.onBlackoutPauseInfo((info) => applyPauseInfo(info));
}

window.addEventListener('beforeunload', () => {
  unsubPause();
  unsubInfo();
});
