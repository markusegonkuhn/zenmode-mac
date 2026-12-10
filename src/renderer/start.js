const DADDLE_TITLE = 'Einfach daddeln';

const input = document.getElementById('input');
const startBtn = document.getElementById('startBtn');
const daddleBtn = document.getElementById('daddleBtn');
const historyBtn = document.getElementById('historyBtn');
const allowInstagramCb = document.getElementById('allowInstagram');
const err = document.getElementById('err');
const extStatus = document.getElementById('extStatus');

function formatExtensionStatus(payload) {
  if (!payload) return '';
  if (payload.connected) {
    return 'Browser-Erweiterung für Shorts: verbunden.';
  }
  if (payload.lastPingAt != null) {
    const min = Math.max(
      1,
      Math.floor((Date.now() - payload.lastPingAt) / 60000)
    );
    return `Browser-Erweiterung: zuletzt vor ${min} Min. aktiv (Browser ggf. zu?).`;
  }
  return 'Browser-Erweiterung: nicht verbunden – im Tray „Shorts blockieren“ zum Einrichten.';
}

async function refreshExtensionStatusLine() {
  if (!extStatus || !window.zen.getExtensionStatus) return;
  try {
    const s = await window.zen.getExtensionStatus();
    extStatus.textContent = formatExtensionStatus(s);
  } catch (_) {
    extStatus.textContent = '';
  }
}

function showError(msg) {
  err.textContent = msg;
  err.hidden = !msg;
}

async function startWithTitle(title, options = {}) {
  showError('');
  const res = await window.zen.startTask({
    title: String(title || '').trim(),
    daddle: Boolean(options.daddle),
    allowInstagram: Boolean(allowInstagramCb && allowInstagramCb.checked)
  });
  if (!res.ok) {
    showError(res.error || 'Konnte nicht starten.');
  }
}

async function start() {
  await startWithTitle(input.value, { daddle: false });
}

startBtn.addEventListener('click', start);
daddleBtn.addEventListener('click', () =>
  startWithTitle(DADDLE_TITLE, { daddle: true })
);
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    start();
  }
});

historyBtn.addEventListener('click', () => {
  window.zen.openHistory();
});

/* --- Sync zwischen Start-Fenstern auf verschiedenen Displays --- */
let syncingFromRemote = false;

function sendSync() {
  if (syncingFromRemote) return;
  window.zen.sendStartSync({
    text: input.value,
    selStart: input.selectionStart,
    selEnd: input.selectionEnd,
    allowInstagram: allowInstagramCb ? allowInstagramCb.checked : false
  });
}

input.addEventListener('input', sendSync);
if (allowInstagramCb) {
  allowInstagramCb.addEventListener('change', sendSync);
}

window.zen.onStartSync((payload) => {
  syncingFromRemote = true;
  if (typeof payload.text === 'string' && input.value !== payload.text) {
    input.value = payload.text;
  }
  if (allowInstagramCb && typeof payload.allowInstagram === 'boolean') {
    allowInstagramCb.checked = payload.allowInstagram;
  }
  syncingFromRemote = false;
});

refreshExtensionStatusLine();
setInterval(refreshExtensionStatusLine, 8000);
