const DADDLE_TITLE = 'Einfach daddeln';

const input = document.getElementById('input');
const startBtn = document.getElementById('startBtn');
const daddleBtn = document.getElementById('daddleBtn');
const historyBtn = document.getElementById('historyBtn');
const allowInstagramCb = document.getElementById('allowInstagram');
const err = document.getElementById('err');
const extStatus = document.getElementById('extStatus');
const taskPicker = document.getElementById('taskPicker');
const taskView = document.getElementById('taskView');
const wrap = document.getElementById('wrap');
const taskFilter = document.getElementById('taskFilter');
const pickerStatus = document.getElementById('pickerStatus');
const pickedLabel = document.getElementById('pickedLabel');
const pickerTabs = Array.from(document.querySelectorAll('.picker-tabs .tab'));

/** Aufgabe aus dem Aufgabensystem, an die die Fokuszeit geht (null = freie Aufgabe). */
let pickedTask = null;
let pickerView = 'today';
let loadedTasks = [];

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
    taskRef: options.daddle || !pickedTask ? null : pickedTask.ref,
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
    allowInstagram: allowInstagramCb ? allowInstagramCb.checked : false,
    pickedTask
  });
}

input.addEventListener('input', () => {
  // Wer den Text umschreibt, arbeitet an etwas anderem: Verknüpfung lösen
  if (pickedTask && input.value.trim() !== taskLine(pickedTask)) setPickedTask(null);
  sendSync();
});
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
  if (payload.pickedTask !== undefined) setPickedTask(payload.pickedTask);
  syncingFromRemote = false;
});

refreshExtensionStatusLine();
setInterval(refreshExtensionStatusLine, 8000);

/* --- Aufgaben aus dem Aufgabensystem (nur wenn lokal eingerichtet) --- */
function taskLine(task) {
  return task.ticketId ? `${task.ticketId} ${task.title}` : task.title;
}

function setPickedTask(task) {
  pickedTask = task || null;
  pickedLabel.hidden = !pickedTask;
  pickedLabel.textContent = pickedTask ? `Fokuszeit geht an ${pickedTask.ticketId || pickedTask.title}` : '';
  renderTaskList();
}

function pickTask(task) {
  input.value = taskLine(task);
  setPickedTask(task);
  sendSync();
  input.focus();
}

function formatDue(dueDate) {
  if (!dueDate) return '';
  const [, month, day] = dueDate.split('-');
  return `${day}.${month}.`;
}

/** Spalten des Boards in dieser Reihenfolge; unbekannte Status kommen hinten dran. */
const BOARD_COLUMNS = [
  ['open', 'Offen'],
  ['planning', 'In Planung'],
  ['in_progress', 'In Arbeit'],
  ['waiting', 'Warte auf Rückmeldung'],
  ['deferred', 'Selbst verschoben']
];

function taskButton(task, showDue) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'task-item';
  if (pickedTask && pickedTask.ref === task.ref) button.classList.add('is-picked');
  const id = document.createElement('span');
  id.className = 'task-id';
  id.textContent = task.ticketId || '';
  const title = document.createElement('span');
  title.className = 'task-title';
  title.textContent = task.title;
  button.append(id, title);
  if (showDue && task.dueDate) {
    const due = document.createElement('span');
    due.className = 'task-due';
    due.textContent = formatDue(task.dueDate);
    button.append(due);
  }
  button.addEventListener('click', () => pickTask(task));
  return button;
}

function renderList(tasks) {
  const list = document.createElement('ul');
  list.className = 'task-list';
  list.append(
    ...tasks.map((task) => {
      const item = document.createElement('li');
      item.append(taskButton(task, true));
      return item;
    })
  );
  return list;
}

function renderBoard(tasks) {
  const known = BOARD_COLUMNS.map(([status]) => status);
  const extra = [...new Set(tasks.map((t) => t.status).filter((s) => s && !known.includes(s)))];
  const columns = [...BOARD_COLUMNS, ...extra.map((s) => [s, s])];
  const board = document.createElement('div');
  board.className = 'task-board';
  for (const [status, label] of columns) {
    const columnTasks = tasks.filter((t) => t.status === status);
    const column = document.createElement('section');
    column.className = 'board-column';
    const heading = document.createElement('h2');
    heading.className = 'board-column-title';
    heading.textContent = `${label} · ${columnTasks.length}`;
    const cards = document.createElement('div');
    cards.className = 'board-cards';
    cards.append(...columnTasks.map((task) => taskButton(task, true)));
    column.append(heading, cards);
    board.append(column);
  }
  return board;
}

function renderTaskList() {
  const needle = taskFilter.value.trim().toLowerCase();
  const visible = loadedTasks.filter((t) => !needle || taskLine(t).toLowerCase().includes(needle));
  taskView.replaceChildren(pickerView === 'board' ? renderBoard(visible) : renderList(visible));
  if (!pickerStatus.dataset.error) {
    pickerStatus.textContent = loadedTasks.length && !visible.length ? 'Nichts gefunden.' : '';
  }
}

async function loadTasks() {
  pickerStatus.dataset.error = '';
  pickerStatus.textContent = 'Lade Aufgaben …';
  const res = await window.zen.listTasks(pickerView);
  if (!res.ok) {
    loadedTasks = [];
    pickerStatus.dataset.error = '1';
    pickerStatus.textContent = 'Aufgaben gerade nicht erreichbar. Du kannst trotzdem frei starten.';
    renderTaskList();
    return;
  }
  loadedTasks = res.tasks;
  pickerStatus.textContent = loadedTasks.length ? '' : (pickerView === 'today' ? 'Heute ist nichts fällig.' : 'Keine offenen Aufgaben.');
  renderTaskList();
}

pickerTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    pickerView = tab.dataset.view;
    pickerTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
    void loadTasks();
  });
});

taskFilter.addEventListener('input', renderTaskList);

(async () => {
  if (!window.zen.tasksAvailable || !(await window.zen.tasksAvailable())) return;
  taskPicker.hidden = false;
  wrap.classList.add('has-tasks');
  void loadTasks();
})();
