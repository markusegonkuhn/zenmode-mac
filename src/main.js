const {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  Tray,
  Menu,
  nativeImage,
  shell,
  powerMonitor
} = require('electron');
const http = require('http');
const { createTaskSource } = require('./task-source');
const path = require('path');
const fs = require('fs');

/** Lokaler Status für die Browser-Erweiterung „Shorts blockieren“ (nur 127.0.0.1). */
const ZENMODE_STATE_PORT = 17399;
/** Heartbeat älter als das → „nicht verbunden“ (Erweiterung sendet ca. jede Minute). */
const EXTENSION_STALE_MS = 3 * 60 * 1000;
/** Keine Maus/Tastatur → „Bist du noch da?“ */
const IDLE_PAUSE_THRESHOLD_SEC = 5 * 60;
/** Antwortzeit auf die Rückfrage, danach automatische Pause */
const PRESENCE_TIMEOUT_MS = 60 * 1000;
const IDLE_CHECK_INTERVAL_MS = 15 * 1000;
/** Fokuszeit, nach der kurz gefragt wird: „Noch an dieser Aufgabe?“ (Pausen zählen nicht mit). */
const FOCUS_CHECK_INTERVAL_MS = 15 * 60 * 1000;

/** Start-Fenster: mit Aufgabensystem breit (Eingabe links, Aufgaben rechts), sonst kompakt. */
const START_WINDOW_WITH_TASKS = { width: 1280, height: 800 };
const START_WINDOW_PLAIN = { width: 480, height: 560 };
const START_WINDOW_MAX_SCREEN_SHARE = 0.9;

const DATA_FILE = () => path.join(app.getPath('userData'), 'zenmode-data.json');

/** Gleicher Text wie „Einfach daddeln“-Button – nur Shorts-Schutz im Browser, kein Social-Block. */
const DADDLE_TASK_TITLE = 'Einfach daddeln';
const TRAY_ICON_PATH = path.join(__dirname, '..', 'assets', 'trayTemplate.png');
/** Fallback wenn assets-Pfad in der gebauten App fehlt (22×22 Template-PNG) */
const TRAY_EMBEDDED_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAABYAAAAWCAYAAADEtGw7AAAAN0lEQVR42mNgGAWDBfzHgqluIMUW/CcB08RQkgynicH/KcCjBg+wwUMvudE059G0rKBp6TaCAABcgrBQjJKqjgAAAABJRU5ErkJggg==';

/** Start-Fenster: eines pro Display, synchronisiert via IPC. */
const startWindows = new Map();
let completeWindow = null;
let historyWindow = null;
const overlayWindows = new Map();
let timerInterval = null;
let taskStartTime = null;
let currentTitle = '';
/** True = Daddel-Aufgabe: Erweiterung blockiert nur Shorts. False = Arbeitsmodus: YouTube/Instagram/TikTok komplett. */
let currentIsDaddle = false;
/** Aufgabe im externen Aufgabensystem (z. B. Ticket-Id), an die die Fokuszeit geht; null = freie Aufgabe. */
let currentTaskRef = null;
/** @type {ReturnType<typeof createTaskSource> | null} */
let taskSource = null;
/** True = Instagram ist in dieser Session erlaubt (z. B. für Instaforschung). */
let currentAllowInstagram = false;
let tray = null;
let isQuitting = false;
/** @type {import('http').Server | null} */
let stateHttpServer = null;
/** Zeitstempel des letzten POST/GET /extension-ping (Erweiterung aktiv). */
let lastExtensionPingAt = null;
/** Tray-Menü regelmäßig erneuern, damit der Erweiterungsstatus veralten kann. */
let trayMenuRefreshInterval = null;
const blackoutDisplayIds = new Set();
const blackoutWindows = new Map();
/** Schwärzung hinter dem Start-Fenster (alle Displays, nicht wegklickbar). */
const startBlackoutWindows = new Map();
/** Vollbild-Stundenschlag (Gong) – ein Fenster pro Display. */
const chimeWindows = new Map();
let hourlyChimeTimer = null;
let chimeAutoCloseTimer = null;
let isPaused = false;
let pausedAccumulatedMs = 0;
let pauseStartedAt = null;
/** Zen-Monitore vor Pause (bei Fortsetzen wiederherstellen). */
let blackoutIdsBeforePause = null;
const presenceWindows = new Map();
let presenceAutoPauseTimer = null;
let presenceCountdownInterval = null;
let idleCheckInterval = null;
let powerMonitorHooksInstalled = false;
/** Kleine Karte „Noch an dieser Aufgabe?“ */
let focusCheckWindow = null;
/** Fokuszeit (ms, ohne Pausen), ab der die nächste Rückfrage fällig ist. */
let nextFocusCheckElapsedMs = null;

function hasActiveTask() {
  return Boolean(taskStartTime && currentTitle);
}

function hasAnyBlackout() {
  return blackoutDisplayIds.size > 0;
}

function focusSessionActive() {
  return hasActiveTask() && !isPaused;
}

function getTaskElapsedMs() {
  if (!taskStartTime) return 0;
  let extraPaused = pausedAccumulatedMs;
  if (isPaused && pauseStartedAt) {
    extraPaused += Date.now() - pauseStartedAt;
  }
  return Math.max(0, Date.now() - taskStartTime - extraPaused);
}

function resetPauseState() {
  isPaused = false;
  pausedAccumulatedMs = 0;
  pauseStartedAt = null;
  blackoutIdsBeforePause = null;
}

function persistCurrentTask() {
  if (!hasActiveTask()) return;
  const data = loadData();
  data.currentTask = {
    title: currentTitle,
    startedAt: taskStartTime,
    taskRef: currentTaskRef,
    isDaddle: currentIsDaddle,
    allowInstagram: currentAllowInstagram,
    paused: isPaused,
    pausedAccumulatedMs,
    pauseStartedAt: isPaused ? pauseStartedAt : null
  };
  saveData(data);
}

function broadcastPauseState() {
  const payload = { paused: isPaused };
  const send = (win) => {
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('pause:changed', payload);
      } catch (_) {
        /* ignore */
      }
    }
  };
  for (const win of overlayWindows.values()) send(win);
  for (const win of blackoutWindows.values()) {
    send(win);
    sendBlackoutPauseInfo(win);
  }
}

function pauseTask() {
  if (!hasActiveTask() || isPaused) return { ok: false };
  dismissPresencePrompt();
  closeFocusCheckWindow();
  isPaused = true;
  pauseStartedAt = Date.now();
  blackoutIdsBeforePause = new Set(blackoutDisplayIds);
  for (const d of screen.getAllDisplays()) {
    blackoutDisplayIds.add(d.id);
  }
  persistBlackoutIds();
  persistCurrentTask();
  rebuildBlackouts();
  broadcastPauseState();
  broadcastTimer();
  refreshTrayTooltip();
  refreshTrayMenuIfPresent();
  return { ok: true };
}

function resumeTask() {
  if (!isPaused) return { ok: false };
  if (pauseStartedAt) {
    pausedAccumulatedMs += Date.now() - pauseStartedAt;
  }
  isPaused = false;
  pauseStartedAt = null;
  if (blackoutIdsBeforePause) {
    blackoutDisplayIds.clear();
    for (const id of blackoutIdsBeforePause) {
      blackoutDisplayIds.add(id);
    }
    blackoutIdsBeforePause = null;
  }
  persistBlackoutIds();
  persistCurrentTask();
  rebuildBlackouts();
  broadcastPauseState();
  broadcastTimer();
  refreshTrayTooltip();
  refreshTrayMenuIfPresent();
  scheduleNextHourlyChime();
  return { ok: true };
}

function clearPresenceTimers() {
  if (presenceAutoPauseTimer) {
    clearTimeout(presenceAutoPauseTimer);
    presenceAutoPauseTimer = null;
  }
  if (presenceCountdownInterval) {
    clearInterval(presenceCountdownInterval);
    presenceCountdownInterval = null;
  }
}

function destroyPresenceWindows() {
  clearPresenceTimers();
  const wins = Array.from(presenceWindows.values());
  presenceWindows.clear();
  for (const win of wins) {
    try {
      if (win && !win.isDestroyed()) win.destroy();
    } catch (_) {
      /* ignore */
    }
  }
}

function broadcastPresenceCountdown(secondsLeft) {
  for (const win of presenceWindows.values()) {
    if (!win.isDestroyed()) {
      win.webContents.send('presence:countdown', { secondsLeft });
    }
  }
}

function dismissPresencePrompt() {
  destroyPresenceWindows();
}

function showPresencePrompt() {
  if (!hasActiveTask() || isPaused || presenceWindows.size > 0) return;
  destroyPresenceWindows();

  const displays = screen.getAllDisplays();
  displays.forEach((d, i) => {
    const b = d.workArea;
    const win = new BrowserWindow({
      x: Math.round(b.x),
      y: Math.round(b.y),
      width: Math.round(b.width),
      height: Math.round(b.height),
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      resizable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      focusable: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
    try {
      win.setAlwaysOnTop(true, 'screen-saver');
    } catch (_) {
      win.setAlwaysOnTop(true);
    }
    win.loadFile(path.join(__dirname, 'renderer', 'presence.html'), {
      query: {
        displayId: String(d.id),
        primary: i === 0 ? '1' : '0'
      }
    });
    win.once('ready-to-show', () => win.show());
    presenceWindows.set(d.id, win);
    win.on('closed', () => presenceWindows.delete(d.id));
  });

  let secondsLeft = Math.ceil(PRESENCE_TIMEOUT_MS / 1000);
  broadcastPresenceCountdown(secondsLeft);
  presenceCountdownInterval = setInterval(() => {
    secondsLeft -= 1;
    if (secondsLeft <= 0) {
      clearPresenceTimers();
      return;
    }
    broadcastPresenceCountdown(secondsLeft);
  }, 1000);

  presenceAutoPauseTimer = setTimeout(() => {
    presenceAutoPauseTimer = null;
    destroyPresenceWindows();
    if (hasActiveTask() && !isPaused) {
      pauseTask();
    }
  }, PRESENCE_TIMEOUT_MS);
}

function triggerPresenceIfNeeded() {
  if (!hasActiveTask() || isPaused || presenceWindows.size > 0) return;
  showPresencePrompt();
}

function checkIdleForPresence() {
  if (!hasActiveTask() || isPaused || presenceWindows.size > 0) return;
  try {
    const idleSec = powerMonitor.getSystemIdleTime();
    if (idleSec >= IDLE_PAUSE_THRESHOLD_SEC) {
      triggerPresenceIfNeeded();
    }
  } catch (_) {
    /* ignore */
  }
}

function onUserBecameActive() {
  if (presenceWindows.size > 0) {
    dismissPresencePrompt();
  }
}

function installPowerMonitorHooks() {
  if (powerMonitorHooksInstalled) return;
  powerMonitor.on('lock-screen', triggerPresenceIfNeeded);
  powerMonitor.on('suspend', triggerPresenceIfNeeded);
  powerMonitor.on('user-did-become-active', onUserBecameActive);
  powerMonitorHooksInstalled = true;
}

function startIdleMonitoring() {
  installPowerMonitorHooks();
  if (!idleCheckInterval) {
    idleCheckInterval = setInterval(checkIdleForPresence, IDLE_CHECK_INTERVAL_MS);
  }
}

function stopIdleMonitoring() {
  if (idleCheckInterval) {
    clearInterval(idleCheckInterval);
    idleCheckInterval = null;
  }
  dismissPresencePrompt();
}

function scheduleFocusCheck() {
  nextFocusCheckElapsedMs = getTaskElapsedMs() + FOCUS_CHECK_INTERVAL_MS;
}

function closeFocusCheckWindow() {
  if (focusCheckWindow && !focusCheckWindow.isDestroyed()) {
    try {
      focusCheckWindow.destroy();
    } catch (_) {
      /* ignore */
    }
  }
  focusCheckWindow = null;
}

/** Ein anderes Fenster fragt gerade schon etwas: dann wartet die Rückfrage. */
function anotherPromptOpen() {
  return (
    presenceWindows.size > 0 ||
    startWindows.size > 0 ||
    chimeWindows.size > 0 ||
    Boolean(completeWindow && !completeWindow.isDestroyed())
  );
}

function showFocusCheckWindow() {
  if (focusCheckWindow && !focusCheckWindow.isDestroyed()) return;
  focusCheckWindow = new BrowserWindow({
    width: 420,
    height: 210,
    show: false,
    center: true,
    frame: false,
    resizable: false,
    minimizable: false,
    closable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'Noch dran?',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  if (process.platform === 'darwin') {
    focusCheckWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  try {
    focusCheckWindow.setAlwaysOnTop(true, 'screen-saver');
  } catch (_) {
    focusCheckWindow.setAlwaysOnTop(true);
  }
  focusCheckWindow.loadFile(path.join(__dirname, 'renderer', 'focus-check.html'));
  focusCheckWindow.once('ready-to-show', () => {
    if (focusCheckWindow && !focusCheckWindow.isDestroyed()) focusCheckWindow.show();
  });
  focusCheckWindow.on('closed', () => {
    focusCheckWindow = null;
  });
}

function checkFocusQuestionDue() {
  if (!focusSessionActive() || nextFocusCheckElapsedMs == null) return;
  if (focusCheckWindow || anotherPromptOpen()) return;
  if (getTaskElapsedMs() >= nextFocusCheckElapsedMs) showFocusCheckWindow();
}

function onTimerTick() {
  broadcastTimer();
  checkFocusQuestionDue();
}

function getBrowserExtensionFolder() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'browser-extension');
  }
  return path.join(__dirname, '..', 'browser-extension');
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  };
}

function getExtensionStatusPayload() {
  const last = lastExtensionPingAt;
  const now = Date.now();
  const connected = last != null && now - last < EXTENSION_STALE_MS;
  return {
    connected,
    lastPingAt: last,
    staleAfterMs: EXTENSION_STALE_MS
  };
}

function extensionTrayStatusLabel() {
  const { connected, lastPingAt } = getExtensionStatusPayload();
  if (connected) return 'Browser-Erweiterung: verbunden';
  if (lastPingAt != null) {
    const min = Math.max(1, Math.floor((Date.now() - lastPingAt) / 60000));
    return `Browser-Erweiterung: zuletzt vor ${min} Min.`;
  }
  return 'Browser-Erweiterung: nicht verbunden';
}

function refreshTrayMenuIfPresent() {
  if (tray) {
    try {
      tray.setContextMenu(buildTrayMenu());
    } catch (_) {
      /* ignore */
    }
  }
}

function startStateHttpServer() {
  if (stateHttpServer) return;
  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders());
      res.end();
      return;
    }
    const pathname = (req.url || '').split('?')[0];

    if (pathname === '/extension-ping') {
      if (req.method === 'POST' || req.method === 'GET') {
        lastExtensionPingAt = Date.now();
        refreshTrayMenuIfPresent();
        res.writeHead(204, corsHeaders());
        res.end();
        return;
      }
    }

    if (pathname === '/state' && req.method === 'GET') {
      const body = JSON.stringify({
        focusActive: focusSessionActive(),
        daddleMode: Boolean(
          focusSessionActive() && currentIsDaddle
        ),
        allowInstagram: Boolean(
          focusSessionActive() && currentAllowInstagram
        )
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...corsHeaders()
      });
      res.end(body);
      return;
    }

    res.writeHead(404);
    res.end();
  });
  server.on('error', (err) => {
    console.error('Zenmode /state:', err.message);
  });
  server.listen(ZENMODE_STATE_PORT, '127.0.0.1', () => {
    /* nur Loopback */
  });
  stateHttpServer = server;
}

function stopStateHttpServer() {
  if (!stateHttpServer) return;
  try {
    stateHttpServer.close();
  } catch (_) {
    /* ignore */
  }
  stateHttpServer = null;
}

function displayLabel(d, index) {
  const b = d.bounds;
  const px = `${b.width}×${b.height}`;
  const name = d.label && String(d.label).trim();
  if (name) return `${px} – ${name}`;
  if (d.internal === false) return `${px} (extern)`;
  return `${px} (Monitor ${index + 1})`;
}

function formatTooltipElapsed(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function loadTrayIconImage() {
  const paths = [
    TRAY_ICON_PATH,
    path.join(app.getAppPath(), 'assets', 'trayTemplate.png')
  ];
  for (const p of paths) {
    try {
      if (fs.existsSync(p)) {
        const img = nativeImage.createFromPath(p);
        if (!img.isEmpty()) {
          if (process.platform === 'darwin') img.setTemplateImage(true);
          return img;
        }
      }
    } catch (_) {
      /* next */
    }
  }
  try {
    const buf = Buffer.from(TRAY_EMBEDDED_PNG_BASE64, 'base64');
    const img = nativeImage.createFromBuffer(buf);
    if (!img.isEmpty() && process.platform === 'darwin') {
      img.setTemplateImage(true);
    }
    return img;
  } catch (_) {
    return nativeImage.createEmpty();
  }
}

function refreshTrayTooltip() {
  if (!tray) return;
  if (hasActiveTask()) {
    const elapsed = Math.floor(getTaskElapsedMs() / 1000);
    const pauseLabel = isPaused ? ' – Pause' : '';
    tray.setToolTip(
      `Zenmode – ${currentTitle} (${formatTooltipElapsed(elapsed)})${pauseLabel}`
    );
  } else {
    tray.setToolTip('Zenmode');
  }
}

function preventWindowCloseShortcuts(webContents) {
  webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const cmdW =
      (input.meta || input.control) &&
      (input.key === 'w' || input.key === 'W');
    if (cmdW) {
      event.preventDefault();
    }
  });
}

function updateDock() {
  if (process.platform !== 'darwin') return;
  const hasStart = Array.from(startWindows.values()).some(w => w && !w.isDestroyed());
  const hasPanel = Boolean(
    hasStart ||
      (historyWindow && !historyWindow.isDestroyed()) ||
      (completeWindow && !completeWindow.isDestroyed())
  );
  if (!tray || hasPanel) {
    app.dock.show();
  } else {
    app.dock.hide();
  }
}

function buildTrayMenu() {
  const zenSub = screen.getAllDisplays().map((d, i) => ({
    label: displayLabel(d, i),
    type: 'checkbox',
    checked: blackoutDisplayIds.has(d.id),
    click: (item) => {
      if (item.checked) blackoutDisplayIds.add(d.id);
      else blackoutDisplayIds.delete(d.id);
      persistBlackoutIds();
      rebuildBlackouts();
      if (tray) tray.setContextMenu(buildTrayMenu());
      broadcastBlackoutToRenderers();
    }
  }));
  const items = [
    {
      label: 'Neue Aufgabe…',
      click: () => showStartWindow()
    },
    ...(hasActiveTask()
      ? [
          {
            label: isPaused ? 'Fortsetzen' : 'Pause',
            click: () => {
              if (isPaused) resumeTask();
              else pauseTask();
            }
          }
        ]
      : []),
    {
      label: 'Historie',
      click: () => showHistoryWindow()
    },
    {
      label: 'YouTube Shorts im Browser blockieren…',
      click: () => {
        const p = getBrowserExtensionFolder();
        shell.openPath(p).catch((err) => console.error('Zenmode Erweiterungsordner:', err));
      }
    },
    {
      label: extensionTrayStatusLabel(),
      enabled: false
    },
    {
      label: 'Zen je Monitor',
      submenu: zenSub.length ? zenSub : [{ label: 'Kein Monitor', enabled: false }]
    },
    { type: 'separator' }
  ];
  if (process.platform === 'darwin' || process.platform === 'win32') {
    items.push({
      label: 'Bei Anmeldung starten',
      type: 'checkbox',
      checked: Boolean(loadData().launchAtLogin),
      click: (item) => {
        const data = loadData();
        data.launchAtLogin = item.checked;
        saveData(data);
        applyLaunchAtLogin(item.checked);
        if (tray) tray.setContextMenu(buildTrayMenu());
      }
    });
    items.push({ type: 'separator' });
  }
  items.push({
    label: 'Zenmode beenden',
    click: () => app.quit()
  });
  return Menu.buildFromTemplate(items);
}

function createTray() {
  if (tray) return;
  let icon = loadTrayIconImage();
  if (icon.isEmpty() && typeof nativeImage.createFromNamedImage === 'function') {
    const names = ['NSBookmarksTemplate', 'NSActionTemplate', 'NSHomeTemplate'];
    for (const n of names) {
      try {
        icon = nativeImage.createFromNamedImage(n);
        if (!icon.isEmpty()) break;
      } catch (_) {
        /* next */
      }
    }
  }
  if (icon.isEmpty()) {
    console.error('Zenmode: Tray-Icon fehlgeschlagen (kein Fallback möglich).');
    updateDock();
    return;
  }
  tray = new Tray(icon);
  tray.setContextMenu(buildTrayMenu());
  refreshTrayTooltip();
  updateDock();
  if (!trayMenuRefreshInterval) {
    trayMenuRefreshInterval = setInterval(refreshTrayMenuIfPresent, 60000);
  }
}

function loadData() {
  try {
    const raw = fs.readFileSync(DATA_FILE(), 'utf8');
    return JSON.parse(raw);
  } catch {
    return {
      currentTask: null,
      history: [],
      blackoutDisplayIds: [],
      launchAtLogin: true,
      overlayPositions: {}
    };
  }
}

function applyLaunchAtLogin(enabled) {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return;
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: enabled });
    } else {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath,
        args: [app.getAppPath()]
      });
    }
  } catch (err) {
    console.error('Zenmode Autostart:', err.message);
  }
}

function migrateLaunchAtLogin() {
  const data = loadData();
  if (data.launchAtLogin === undefined) {
    data.launchAtLogin = true;
    saveData(data);
  }
  applyLaunchAtLogin(Boolean(data.launchAtLogin));
}

function persistBlackoutIds() {
  const data = loadData();
  data.blackoutDisplayIds = Array.from(blackoutDisplayIds);
  saveData(data);
}

function hydrateBlackoutFromDisk() {
  const data = loadData();
  const ids = data.blackoutDisplayIds;
  blackoutDisplayIds.clear();
  if (Array.isArray(ids)) {
    const valid = new Set(screen.getAllDisplays().map((x) => x.id));
    for (const id of ids) {
      if (valid.has(id)) blackoutDisplayIds.add(id);
    }
  }
}

function pruneInvalidBlackoutIds() {
  const valid = new Set(screen.getAllDisplays().map((d) => d.id));
  let changed = false;
  for (const id of Array.from(blackoutDisplayIds)) {
    if (!valid.has(id)) {
      blackoutDisplayIds.delete(id);
      changed = true;
    }
  }
  if (changed) persistBlackoutIds();
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE(), JSON.stringify(data, null, 2), 'utf8');
}

function broadcastTimer() {
  if (!taskStartTime) return;
  const elapsed = Math.floor(getTaskElapsedMs() / 1000);
  for (const win of overlayWindows.values()) {
    if (!win.isDestroyed()) {
      win.webContents.send('timer:tick', {
        elapsed,
        title: currentTitle,
        paused: isPaused
      });
    }
  }
  refreshTrayTooltip();
}

function clearTimerInterval() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function destroyOverlays() {
  const wins = Array.from(overlayWindows.values());
  overlayWindows.clear();
  for (const win of wins) {
    try {
      if (win && !win.isDestroyed()) win.destroy();
    } catch (_) {
      /* ignore */
    }
  }
}

function destroyPanelWindows() {
  for (const w of startWindows.values()) {
    try { if (w && !w.isDestroyed()) w.destroy(); } catch (_) { /* ignore */ }
  }
  startWindows.clear();
  for (const w of [historyWindow, completeWindow, focusCheckWindow]) {
    try {
      if (w && !w.isDestroyed()) w.destroy();
    } catch (_) {
      /* ignore */
    }
  }
  historyWindow = null;
  completeWindow = null;
  focusCheckWindow = null;
}

/** Verwaiste Fenster (z. B. Overlay nicht mehr in der Map) beim Beenden schließen */
function destroyAllRemainingBrowserWindows() {
  for (const w of BrowserWindow.getAllWindows()) {
    try {
      if (w && !w.isDestroyed()) w.destroy();
    } catch (_) {
      /* ignore */
    }
  }
}

function destroyStartBlackoutWindows() {
  const wins = Array.from(startBlackoutWindows.values());
  startBlackoutWindows.clear();
  for (const win of wins) {
    try {
      if (win && !win.isDestroyed()) win.destroy();
    } catch (_) { /* ignore */ }
  }
}

function createStartBlackoutWindow(display) {
  const b = display.bounds;
  const win = new BrowserWindow({
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.round(b.width),
    height: Math.round(b.height),
    frame: false,
    transparent: false,
    backgroundColor: '#000000',
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    focusable: false,
    closable: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  win.setIgnoreMouseEvents(true);
  win.loadURL('data:text/html,<html><body style="margin:0;background:#000"></body></html>');
  win.once('ready-to-show', () => {
    win.show();
    raiseStartWindowAboveBlackout();
  });
  startBlackoutWindows.set(display.id, win);
  win.on('closed', () => startBlackoutWindows.delete(display.id));
}

function showStartBlackouts() {
  destroyStartBlackoutWindows();
  for (const d of screen.getAllDisplays()) {
    createStartBlackoutWindow(d);
  }
}

function raiseStartWindowAboveBlackout() {
  for (const win of startWindows.values()) {
    if (!win.isDestroyed()) win.moveTop();
  }
}

function destroyBlackoutWindows() {
  const wins = Array.from(blackoutWindows.values());
  blackoutWindows.clear();
  for (const win of wins) {
    try {
      if (win && !win.isDestroyed()) {
        win.destroy();
      }
    } catch (_) {
      /* ignore */
    }
  }
}

function clearHourlyChimeSchedule() {
  if (hourlyChimeTimer) {
    clearTimeout(hourlyChimeTimer);
    hourlyChimeTimer = null;
  }
}

function clearChimeAutoCloseTimer() {
  if (chimeAutoCloseTimer) {
    clearTimeout(chimeAutoCloseTimer);
    chimeAutoCloseTimer = null;
  }
}

function destroyChimeWindows() {
  const wins = Array.from(chimeWindows.values());
  chimeWindows.clear();
  for (const win of wins) {
    try {
      if (win && !win.isDestroyed()) {
        win.destroy();
      }
    } catch (_) {
      /* ignore */
    }
  }
}

function scheduleNextHourlyChime() {
  clearHourlyChimeSchedule();
  if (!hasActiveTask() || isPaused) return;

  const now = Date.now();
  const next = new Date(now);
  next.setHours(next.getHours() + 1, 0, 0, 0);
  const delay = Math.max(next.getTime() - now, 1000);

  hourlyChimeTimer = setTimeout(() => {
    hourlyChimeTimer = null;
    if (hasActiveTask() && !isPaused) {
      showHourlyChime();
    }
    scheduleNextHourlyChime();
  }, delay);
}

function showHourlyChime() {
  if (!hasActiveTask() || isPaused) return;

  clearChimeAutoCloseTimer();
  destroyChimeWindows();

  const hour = new Date().getHours();
  const displays = screen.getAllDisplays();

  displays.forEach((d, i) => {
    const b = d.workArea;
    const win = new BrowserWindow({
      x: Math.round(b.x),
      y: Math.round(b.y),
      width: Math.round(b.width),
      height: Math.round(b.height),
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      resizable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      focusable: true,
      closable: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
    try {
      win.setAlwaysOnTop(true, 'screen-saver');
    } catch (_) {
      win.setAlwaysOnTop(true);
    }

    win.loadFile(path.join(__dirname, 'renderer', 'chime.html'), {
      query: {
        hour: String(hour),
        playSound: i === 0 ? '1' : '0',
        displayId: String(d.id)
      }
    });
    win.once('ready-to-show', () => {
      win.show();
    });
    chimeWindows.set(d.id, win);
    win.on('closed', () => chimeWindows.delete(d.id));
  });

  chimeAutoCloseTimer = setTimeout(() => {
    chimeAutoCloseTimer = null;
    destroyChimeWindows();
  }, 8000);
}

function raiseTimerAboveBlackout() {
  if (!hasAnyBlackout()) return;
  for (const win of overlayWindows.values()) {
    if (!win.isDestroyed()) win.moveTop();
  }
}

function createBlackoutWindow(display) {
  const b = display.workArea;
  const win = new BrowserWindow({
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.round(b.width),
    height: Math.round(b.height),
    frame: false,
    transparent: false,
    backgroundColor: '#000000',
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  win.webContents.on('before-input-event', (event, input) => {
    if (isPaused) return;
    if (input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault();
      setBlackoutForDisplay(display.id, false);
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'blackout.html'), {
    query: { displayId: String(display.id), paused: isPaused ? '1' : '0' }
  });
  win.once('ready-to-show', () => {
    win.show();
    raiseTimerAboveBlackout();
    sendBlackoutPauseInfo(win);
  });
  win.webContents.on('did-finish-load', () => sendBlackoutPauseInfo(win));
  blackoutWindows.set(display.id, win);
  win.on('closed', () => blackoutWindows.delete(display.id));
}

function sendBlackoutPauseInfo(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('blackout:pauseInfo', {
    paused: isPaused,
    title: currentTitle,
    elapsed: Math.floor(getTaskElapsedMs() / 1000)
  });
}

function rebuildBlackouts() {
  destroyBlackoutWindows();
  for (const d of screen.getAllDisplays()) {
    if (blackoutDisplayIds.has(d.id)) {
      createBlackoutWindow(d);
    }
  }
  raiseTimerAboveBlackout();
}

function ensurePauseBlackoutsOnAllDisplays() {
  if (!isPaused) return;
  let changed = false;
  for (const d of screen.getAllDisplays()) {
    if (!blackoutDisplayIds.has(d.id)) {
      blackoutDisplayIds.add(d.id);
      changed = true;
    }
  }
  if (changed) {
    persistBlackoutIds();
    rebuildBlackouts();
  }
}

function broadcastBlackoutToRenderers() {
  const payload = { ids: Array.from(blackoutDisplayIds) };
  const send = (win) => {
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('blackout:changed', payload);
      } catch (_) {
        /* ignore */
      }
    }
  };
  for (const win of startWindows.values()) { send(win); }
  send(completeWindow);
  send(historyWindow);
  for (const win of overlayWindows.values()) {
    send(win);
  }
}

function setBlackoutForDisplay(displayId, active) {
  if (isPaused && !active) return;
  if (active) blackoutDisplayIds.add(displayId);
  else blackoutDisplayIds.delete(displayId);
  persistBlackoutIds();
  rebuildBlackouts();
  if (tray) {
    tray.setContextMenu(buildTrayMenu());
  }
  broadcastBlackoutToRenderers();
}

/** Alle Zen-Schwärzungen beenden (z. B. nach Aufgabenende, damit der Desktop wieder frei ist) */
function clearAllBlackouts() {
  blackoutDisplayIds.clear();
  persistBlackoutIds();
  rebuildBlackouts();
  if (tray) {
    tray.setContextMenu(buildTrayMenu());
  }
  broadcastBlackoutToRenderers();
}

const OVERLAY_WIDTH = 470;
const OVERLAY_HEIGHT = 36;

function clampOverlayToWorkArea(workArea, x, y, w, h) {
  const maxX = workArea.x + workArea.width - w;
  const maxY = workArea.y + workArea.height - h;
  return {
    x: Math.round(Math.max(workArea.x, Math.min(x, maxX))),
    y: Math.round(Math.max(workArea.y, Math.min(y, maxY)))
  };
}

/** Standard: oben mittig im Arbeitsbereich (wie früher ohne gespeicherte Position). */
function getDefaultOverlayPosition(display) {
  const { workArea } = display;
  const w = OVERLAY_WIDTH;
  const h = OVERLAY_HEIGHT;
  const margin = 12;
  const x = Math.round(workArea.x + (workArea.width - w) / 2);
  const y = Math.round(workArea.y + margin);
  return { x, y };
}

/** Nach Doppelklick maximiert macOS Drag-Zonen oft — dann sind Bounds/Anzeige kaputt. */
function normalizeOverlayWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    if (win.isFullScreen()) {
      win.setFullScreen(false);
    }
    if (win.isMaximized()) {
      win.unmaximize();
    }
  } catch (_) {
    /* ignore */
  }
}

/** Gespeicherte Fensterposition pro Display-ID (Schlüssel als String), sonst oben mittig. */
function getOverlayInitialBounds(display) {
  const { workArea } = display;
  const w = OVERLAY_WIDTH;
  const h = OVERLAY_HEIGHT;

  const data = loadData();
  const saved = data.overlayPositions && data.overlayPositions[String(display.id)];
  if (
    saved &&
    Number.isFinite(saved.x) &&
    Number.isFinite(saved.y)
  ) {
    const rect = { x: saved.x, y: saved.y, width: w, height: h };
    const matched = screen.getDisplayMatching(rect);
    if (matched.id !== display.id) {
      return getDefaultOverlayPosition(display);
    }
    return clampOverlayToWorkArea(workArea, saved.x, saved.y, w, h);
  }
  return getDefaultOverlayPosition(display);
}

function resetOverlayPositionToDefault(displayId) {
  const id = Number(displayId);
  if (!Number.isFinite(id)) return { ok: false };
  const display = screen.getAllDisplays().find((d) => d.id === id);
  if (!display) return { ok: false };
  const win = overlayWindows.get(id);
  if (!win || win.isDestroyed()) return { ok: false };
  normalizeOverlayWindowState(win);
  const { x, y } = getDefaultOverlayPosition(display);
  win.setBounds({ x, y, width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT });
  const data = loadData();
  if (data.overlayPositions && data.overlayPositions[String(id)] != null) {
    delete data.overlayPositions[String(id)];
    saveData(data);
  }
  return { ok: true };
}

function persistOverlayPositionAfterMove(displayId, win) {
  if (!win || win.isDestroyed()) return;
  normalizeOverlayWindowState(win);
  let b = win.getBounds();
  const display = screen.getAllDisplays().find((d) => d.id === displayId);
  if (!display) return;
  if (b.width !== OVERLAY_WIDTH || b.height !== OVERLAY_HEIGHT) {
    const { x, y } = getDefaultOverlayPosition(display);
    win.setBounds({ x, y, width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT });
    b = win.getBounds();
  }
  const def = getDefaultOverlayPosition(display);
  const data = loadData();
  if (!data.overlayPositions) data.overlayPositions = {};
  const nearDefault =
    Math.abs(b.x - def.x) <= 2 && Math.abs(b.y - def.y) <= 2;
  if (nearDefault) {
    delete data.overlayPositions[String(displayId)];
  } else {
    data.overlayPositions[String(displayId)] = { x: b.x, y: b.y };
  }
  saveData(data);
}

function createOverlayWindow(display) {
  const { workArea } = display;
  const w = OVERLAY_WIDTH;
  const h = OVERLAY_HEIGHT;
  const { x, y } = getOverlayInitialBounds(display);

  const win = new BrowserWindow({
    width: w,
    height: h,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    movable: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    closable: false,
    hasShadow: true,
    roundedCorners: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  win.loadFile(path.join(__dirname, 'renderer', 'overlay.html'), {
    query: { displayId: String(display.id) }
  });
  win.webContents.once('did-finish-load', () => {
    normalizeOverlayWindowState(win);
    const b0 = win.getBounds();
    if (b0.width !== OVERLAY_WIDTH || b0.height !== OVERLAY_HEIGHT) {
      const p = getDefaultOverlayPosition(display);
      win.setBounds({ x: p.x, y: p.y, width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT });
    }
    broadcastTimer();
    raiseTimerAboveBlackout();
  });
  win.setIgnoreMouseEvents(false);

  let overlayPositionSaveTimer = null;
  const scheduleSaveOverlayPosition = () => {
    clearTimeout(overlayPositionSaveTimer);
    overlayPositionSaveTimer = setTimeout(() => {
      overlayPositionSaveTimer = null;
      persistOverlayPositionAfterMove(display.id, win);
    }, 450);
  };
  win.on('move', scheduleSaveOverlayPosition);
  win.on('moved', scheduleSaveOverlayPosition);

  overlayWindows.set(display.id, win);
  win.on('closed', () => overlayWindows.delete(display.id));
}

function rebuildOverlays() {
  destroyOverlays();
  if (!taskStartTime) return;
  for (const d of screen.getAllDisplays()) {
    createOverlayWindow(d);
  }
  broadcastTimer();
  raiseTimerAboveBlackout();
}

function onScreensChanged() {
  pruneInvalidBlackoutIds();
  rebuildOverlays();
  ensurePauseBlackoutsOnAllDisplays();
  if (blackoutDisplayIds.size > 0) {
    rebuildBlackouts();
  }
  if (startBlackoutWindows.size > 0) {
    showStartBlackouts();
  }
  if (tray) {
    tray.setContextMenu(buildTrayMenu());
  }
}

/** Sync-Broadcast: Inhalt + Checkbox an alle anderen Start-Fenster senden. */
function broadcastStartSync(senderWebContentsId, payload) {
  for (const win of startWindows.values()) {
    if (win.isDestroyed()) continue;
    if (win.webContents.id === senderWebContentsId) continue;
    win.webContents.send('start:sync', payload);
  }
}

function showStartWindow() {
  if (startWindows.size > 0) {
    const first = Array.from(startWindows.values()).find(w => !w.isDestroyed());
    if (first) { first.focus(); return; }
  }
  showStartBlackouts();
  const displays = screen.getAllDisplays();
  for (const d of displays) {
    const wa = d.workArea;
    const size = taskSource && taskSource.isConfigured() ? START_WINDOW_WITH_TASKS : START_WINDOW_PLAIN;
    const w = Math.min(size.width, Math.round(wa.width * START_WINDOW_MAX_SCREEN_SHARE));
    const h = Math.min(size.height, Math.round(wa.height * START_WINDOW_MAX_SCREEN_SHARE));
    const x = Math.round(wa.x + (wa.width - w) / 2);
    const y = Math.round(wa.y + (wa.height - h) / 2);
    const win = new BrowserWindow({
      width: w,
      height: h,
      x,
      y,
      show: false,
      title: 'Neue Aufgabe',
      alwaysOnTop: true,
      minimizable: false,
      closable: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
    preventWindowCloseShortcuts(win.webContents);
    win.loadFile(path.join(__dirname, 'renderer', 'start.html'));
    win.once('ready-to-show', () => {
      win.show();
      win.setAlwaysOnTop(true);
      raiseStartWindowAboveBlackout();
      updateDock();
    });
    startWindows.set(d.id, win);
    win.on('closed', () => {
      startWindows.delete(d.id);
      if (startWindows.size === 0) {
        destroyStartBlackoutWindows();
      }
      updateDock();
    });
  }
}

function closeStartWindow() {
  const wins = Array.from(startWindows.values());
  startWindows.clear();
  for (const w of wins) {
    try { if (w && !w.isDestroyed()) w.destroy(); } catch (_) { /* ignore */ }
  }
  destroyStartBlackoutWindows();
  updateDock();
}

function closeCompleteWindow() {
  if (!completeWindow || completeWindow.isDestroyed()) {
    completeWindow = null;
    return;
  }
  try {
    completeWindow.destroy();
  } catch (_) {
    /* ignore */
  }
  completeWindow = null;
  updateDock();
}

function showCompleteWindow() {
  if (completeWindow && !completeWindow.isDestroyed()) {
    completeWindow.focus();
    return;
  }
  completeWindow = new BrowserWindow({
    width: 520,
    height: 270,
    show: false,
    center: true,
    modal: false,
    parent: undefined,
    title: 'Aufgabe abschließen',
    closable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  completeWindow.loadFile(path.join(__dirname, 'renderer', 'complete.html'));
  completeWindow.once('ready-to-show', () => {
    completeWindow.show();
    updateDock();
  });
  completeWindow.on('closed', () => {
    completeWindow = null;
    updateDock();
  });
}

function getHistoryPlacement() {
  const width = 520;
  const height = 480;
  const gap = 12;
  const firstStart = Array.from(startWindows.values()).find(w => w && !w.isDestroyed());
  if (!firstStart) {
    return { width, height, center: true };
  }
  const b = firstStart.getBounds();
  const display = screen.getDisplayMatching(b);
  const wa = display.workArea;
  const fitsRight = b.x + b.width + gap + width <= wa.x + wa.width;
  const fitsLeft = b.x - gap - width >= wa.x;
  let x;
  let y = b.y;
  if (fitsRight) {
    x = b.x + b.width + gap;
  } else if (fitsLeft) {
    x = b.x - width - gap;
  } else {
    x = Math.round(b.x + (b.width - width) / 2);
    y = Math.round(b.y + (b.height - height) / 2);
  }
  y = Math.max(wa.y + gap, Math.min(y, wa.y + wa.height - height - gap));
  x = Math.max(wa.x + gap, Math.min(x, wa.x + wa.width - width - gap));
  return {
    width,
    height,
    x: Math.round(x),
    y: Math.round(y),
    parent: firstStart,
    modal: false
  };
}

function showHistoryWindow() {
  if (historyWindow && !historyWindow.isDestroyed()) {
    historyWindow.focus();
    return;
  }
  const p = getHistoryPlacement();
  historyWindow = new BrowserWindow({
    width: p.width,
    height: p.height,
    show: false,
    title: 'Historie',
    closable: true,
    ...(p.center
      ? { center: true }
      : { x: p.x, y: p.y, parent: p.parent, modal: false }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  historyWindow.loadFile(path.join(__dirname, 'renderer', 'history.html'));
  historyWindow.once('ready-to-show', () => {
    historyWindow.show();
    if (p.parent) {
      historyWindow.moveTop();
    }
    updateDock();
  });
  historyWindow.on('closed', () => {
    historyWindow = null;
    updateDock();
  });
}

function resumeTaskFromDisk() {
  const data = loadData();
  if (data.currentTask && data.currentTask.title && data.currentTask.startedAt) {
    currentTitle = data.currentTask.title;
    taskStartTime = data.currentTask.startedAt;
    currentTaskRef = data.currentTask.taskRef || null;
    currentIsDaddle = data.currentTask.isDaddle === true;
    currentAllowInstagram = data.currentTask.allowInstagram === true;
    pausedAccumulatedMs = Number(data.currentTask.pausedAccumulatedMs) || 0;
    isPaused = false;
    pauseStartedAt = null;
    blackoutIdsBeforePause = null;
    if (data.currentTask.paused) {
      isPaused = true;
      pauseStartedAt = Number(data.currentTask.pauseStartedAt) || Date.now();
      blackoutIdsBeforePause = new Set(
        Array.isArray(data.blackoutDisplayIds) ? data.blackoutDisplayIds : []
      );
      for (const d of screen.getAllDisplays()) {
        blackoutDisplayIds.add(d.id);
      }
      persistBlackoutIds();
      rebuildBlackouts();
    }
    clearTimerInterval();
    timerInterval = setInterval(onTimerTick, 1000);
    rebuildOverlays();
    broadcastPauseState();
    refreshTrayTooltip();
    startIdleMonitoring();
    scheduleFocusCheck();
    if (!isPaused) {
      scheduleNextHourlyChime();
    }
  } else {
    showStartWindow();
  }
}

function installApplicationMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          }
        ]
      : []),
    {
      label: 'Bearbeiten',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    ...(!isMac
      ? [
          {
            label: 'Datei',
            submenu: [{ role: 'quit' }]
          }
        ]
      : [])
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  taskSource = createTaskSource(app.getPath('userData'));
  void taskSource.flushQueue();
  installApplicationMenu();
  startStateHttpServer();
  migrateLaunchAtLogin();
  hydrateBlackoutFromDisk();
  createTray();
  rebuildBlackouts();
  resumeTaskFromDisk();
  updateDock();

  screen.on('display-added', onScreensChanged);
  screen.on('display-removed', onScreensChanged);
  screen.on('display-metrics-changed', onScreensChanged);

  ipcMain.on('start:sync', (event, payload) => {
    broadcastStartSync(event.sender.id, payload);
  });

  ipcMain.on('chime:dismiss', () => {
    clearChimeAutoCloseTimer();
    destroyChimeWindows();
  });

  ipcMain.on('presence:confirm', () => {
    dismissPresencePrompt();
  });

  ipcMain.handle('task:pause', () => pauseTask());
  ipcMain.handle('task:resume', () => resumeTask());

  ipcMain.on('blackout:dismiss', (_e, displayId) => {
    if (displayId != null && displayId !== '') {
      setBlackoutForDisplay(Number(displayId), false);
    }
  });

  ipcMain.handle('blackout:get', () => {
    const displays = screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: displayLabel(d, i),
      active: blackoutDisplayIds.has(d.id)
    }));
    return {
      displays,
      ids: Array.from(blackoutDisplayIds)
    };
  });

  ipcMain.handle('blackout:setForDisplay', (_e, { id, active }) => {
    setBlackoutForDisplay(Number(id), Boolean(active));
    return { ok: true, ids: Array.from(blackoutDisplayIds) };
  });

  ipcMain.handle('blackout:toggleForDisplay', (_e, id) => {
    const did = Number(id);
    setBlackoutForDisplay(did, !blackoutDisplayIds.has(did));
    return { ok: true, ids: Array.from(blackoutDisplayIds) };
  });

  ipcMain.handle('task:start', (_e, payload) => {
    let t = '';
    let isDaddle = false;
    let taskRef = null;
    if (typeof payload === 'string') {
      t = payload.trim();
    } else if (payload && typeof payload === 'object') {
      t = String(payload.title || '').trim();
      isDaddle = Boolean(payload.daddle);
      currentAllowInstagram = Boolean(payload.allowInstagram);
      taskRef = typeof payload.taskRef === 'string' && payload.taskRef.trim() ? payload.taskRef.trim() : null;
    }
    if (t === DADDLE_TASK_TITLE) {
      isDaddle = true;
    }
    if (!t) return { ok: false, error: 'Titel fehlt' };

    closeCompleteWindow();
    closeStartWindow();
    dismissPresencePrompt();
    resetPauseState();

    currentTitle = t;
    currentIsDaddle = isDaddle;
    currentTaskRef = isDaddle ? null : taskRef;
    taskStartTime = Date.now();
    const data = loadData();
    data.currentTask = {
      title: t,
      startedAt: taskStartTime,
      taskRef: currentTaskRef,
      isDaddle: currentIsDaddle,
      allowInstagram: currentAllowInstagram,
      paused: false,
      pausedAccumulatedMs: 0,
      pauseStartedAt: null
    };
    saveData(data);

    clearTimerInterval();
    timerInterval = setInterval(onTimerTick, 1000);
    rebuildOverlays();
    refreshTrayTooltip();
    updateDock();
    startIdleMonitoring();
    scheduleFocusCheck();
    scheduleNextHourlyChime();
    return { ok: true };
  });

  ipcMain.handle('task:complete', (_e, options) =>
    completeCurrentTask({ markTaskDone: Boolean(options && options.markTaskDone) })
  );

  ipcMain.on('focuscheck:stay', () => {
    closeFocusCheckWindow();
    scheduleFocusCheck();
  });

  ipcMain.on('focuscheck:switch', () => {
    closeFocusCheckWindow();
    completeCurrentTask({ markTaskDone: false });
  });

  /**
   * Beendet die laufende Aufgabe, schreibt sie in die Historie und öffnet den Start für die nächste.
   * markTaskDone: die verknüpfte Aufgabe im Aufgabensystem gleich mit abhaken.
   */
  function completeCurrentTask({ markTaskDone }) {
    if (!taskStartTime || !currentTitle) {
      closeCompleteWindow();
      return { ok: false };
    }
    const endedAt = Date.now();
    const durationMs = endedAt - taskStartTime;
    const focusMs = getTaskElapsedMs();
    const data = loadData();
    data.history = data.history || [];
    data.history.unshift({
      title: currentTitle,
      startedAt: taskStartTime,
      endedAt,
      durationMs,
      focusMs,
      taskRef: currentTaskRef,
      taskMarkedDone: Boolean(currentTaskRef && markTaskDone),
      daddle: currentIsDaddle
    });
    data.currentTask = null;
    saveData(data);

    if (currentTaskRef && taskSource) {
      taskSource.reportSessionEnd({
        ref: currentTaskRef,
        focusMs,
        startedAt: taskStartTime,
        endedAt,
        markDone: markTaskDone
      });
    }

    currentTitle = '';
    currentIsDaddle = false;
    currentAllowInstagram = false;
    currentTaskRef = null;
    taskStartTime = null;
    nextFocusCheckElapsedMs = null;
    closeFocusCheckWindow();
    stopIdleMonitoring();
    resetPauseState();
    clearTimerInterval();
    clearHourlyChimeSchedule();
    clearChimeAutoCloseTimer();
    destroyChimeWindows();
    destroyOverlays();
    closeCompleteWindow();
    clearAllBlackouts();

    refreshTrayTooltip();
    showStartWindow();
    return { ok: true };
  }

  ipcMain.handle('task:cancelComplete', () => {
    closeCompleteWindow();
    return { ok: true };
  });

  ipcMain.handle('state:get', () => ({
    hasTask: hasActiveTask(),
    title: currentTitle,
    taskRef: currentTaskRef,
    startedAt: taskStartTime,
    paused: isPaused,
    elapsed: Math.floor(getTaskElapsedMs() / 1000),
    daddleMode: Boolean(focusSessionActive() && currentIsDaddle),
    allowInstagram: Boolean(focusSessionActive() && currentAllowInstagram)
  }));

  ipcMain.handle('extension:status', () => getExtensionStatusPayload());

  ipcMain.handle('tasks:available', () => Boolean(taskSource && taskSource.isConfigured()));
  ipcMain.handle('tasks:list', (_e, view) =>
    taskSource ? taskSource.listTasks(String(view)) : { ok: false, error: 'not_configured' }
  );

  ipcMain.handle('history:get', () => {
    const data = loadData();
    return data.history || [];
  });

  ipcMain.handle('history:open', () => {
    showHistoryWindow();
    return { ok: true };
  });

  ipcMain.handle('history:close', () => {
    if (historyWindow && !historyWindow.isDestroyed()) {
      historyWindow.destroy();
      historyWindow = null;
    }
    updateDock();
    return { ok: true };
  });

  ipcMain.handle('overlay:click', () => {
    if (taskStartTime && currentTitle) {
      showCompleteWindow();
    }
    return { ok: true };
  });

  ipcMain.handle('overlay:resetPosition', (_e, displayId) =>
    resetOverlayPositionToDefault(displayId)
  );

  ipcMain.handle('app:quit', () => {
    app.quit();
    return { ok: true };
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  stopIdleMonitoring();
  destroyPresenceWindows();
  if (trayMenuRefreshInterval) {
    clearInterval(trayMenuRefreshInterval);
    trayMenuRefreshInterval = null;
  }
  stopStateHttpServer();
  const data = loadData();
  data.currentTask = null;
  saveData(data);
  clearTimerInterval();
  clearHourlyChimeSchedule();
  clearChimeAutoCloseTimer();
  destroyChimeWindows();
  destroyOverlays();
  destroyBlackoutWindows();
  destroyStartBlackoutWindows();
  destroyPanelWindows();
  destroyAllRemainingBrowserWindows();
  if (tray) {
    try {
      tray.destroy();
    } catch (_) {
      /* ignore */
    }
    tray = null;
  }
});

app.on('window-all-closed', () => {
  /* Mit Menüleisten-/Tray-Icon weiterlaufen; Beenden nur über das Tray-Menü */
});

app.on('activate', () => {
  if (isQuitting) return;
  if (BrowserWindow.getAllWindows().length === 0) {
    resumeTaskFromDisk();
  }
});
