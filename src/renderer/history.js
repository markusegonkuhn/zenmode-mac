function formatDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}h ${m}m`;
  }
  if (m > 0) {
    return `${m}m ${sec}s`;
  }
  return `${sec}s`;
}

function formatDate(ts) {
  const d = new Date(ts);
  return d.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

const list = document.getElementById('list');
const empty = document.getElementById('empty');
const closeBtn = document.getElementById('closeBtn');

closeBtn?.addEventListener('click', () => {
  window.zen?.closeHistoryWindow();
});

(async () => {
  const rows = await window.zen.getHistory();
  empty.hidden = rows.length > 0;
  for (const row of rows) {
    const li = document.createElement('li');
    li.className = 'item';
    const title = document.createElement('div');
    title.className = 'item-title';
    title.textContent = row.title || '(ohne Titel)';
    const meta = document.createElement('div');
    meta.className = 'item-meta';
    meta.innerHTML = `${formatDuration(row.durationMs)}<br/><span style="color:#8e8e93;font-size:11px;font-weight:400">${formatDate(row.endedAt)}</span>`;
    li.appendChild(title);
    li.appendChild(meta);
    list.appendChild(li);
  }
})();
