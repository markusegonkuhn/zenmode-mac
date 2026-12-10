/**
 * Optional link to an external task system: list open tasks to pick from and report the
 * focus time back. Configured only locally in <userData>/task-source.json:
 *
 *   { "baseUrl": "https://example.com/api/tasks", "token": "…", "assignee": "me" }
 *
 * Expected API (see README):
 *   GET  {baseUrl}?dueTo=YYYY-MM-DD[&nextActor=assignee]  → { tasks: [{ ticketId, id, title, projectCode, dueDate, status }] }
 *   GET  {baseUrl}[?nextActor=assignee]                    → same shape, all open tasks
 *   POST {baseUrl}/{ref}/time  { minutes, startedAt, endedAt, entryId }
 *   PATCH {baseUrl}/{ref}      { status: "done" }   when the task is finished for good
 *
 * The token stays in the main process and is never handed to a window.
 */
const fs = require('fs');
const path = require('path');

const CONFIG_FILE_NAME = 'task-source.json';
const QUEUE_FILE_NAME = 'task-time-queue.json';
const REQUEST_TIMEOUT_MS = 10 * 1000;
const MS_PER_MINUTE = 60 * 1000;
/** Entries that could not be sent are dropped after this long. */
const MAX_QUEUE_AGE_MS = 30 * 24 * 60 * MS_PER_MINUTE;
const HTTP_BAD_REQUEST = 400;
const TASK_VIEWS = ['today', 'board'];
const DONE_STATUS = 'done';
/** Queue entries: focus time, or marking the task as done. Entries without kind are time entries. */
const ENTRY_KIND_TIME = 'time';
const ENTRY_KIND_DONE = 'done';

function createTaskSource(userDataDir) {
  const configFile = path.join(userDataDir, CONFIG_FILE_NAME);
  const queueFile = path.join(userDataDir, QUEUE_FILE_NAME);
  let flushing = false;

  function readConfig() {
    try {
      const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      if (!config || typeof config.baseUrl !== 'string' || typeof config.token !== 'string') return null;
      return { ...config, baseUrl: config.baseUrl.replace(/\/+$/, '') };
    } catch (_) {
      return null;
    }
  }

  function isConfigured() {
    return readConfig() !== null;
  }

  async function request(config, url, options = {}) {
    return fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  }

  function localDay(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function toTaskChoice(task) {
    return {
      ref: task.ticketId || task.id,
      ticketId: task.ticketId || null,
      title: String(task.title || ''),
      projectCode: task.projectCode || null,
      dueDate: task.dueDate || null,
      status: task.status || null
    };
  }

  /** Open tasks for the start window: "today" = due today or overdue, "board" = all open. */
  async function listTasks(view) {
    const config = readConfig();
    if (!config) return { ok: false, error: 'not_configured' };
    if (!TASK_VIEWS.includes(view)) return { ok: false, error: 'unknown_view' };
    const params = new URLSearchParams();
    if (view === 'today') params.set('dueTo', localDay());
    if (config.assignee) params.set('nextActor', config.assignee);
    const query = params.toString();
    try {
      const res = await request(config, query ? `${config.baseUrl}?${query}` : config.baseUrl);
      if (!res.ok) return { ok: false, error: `http_${res.status}` };
      const body = await res.json();
      const tasks = Array.isArray(body.tasks) ? body.tasks.map(toTaskChoice).filter((t) => t.ref && t.title) : [];
      return { ok: true, tasks };
    } catch (_) {
      return { ok: false, error: 'offline' };
    }
  }

  function readQueue() {
    try {
      const queue = JSON.parse(fs.readFileSync(queueFile, 'utf8'));
      return Array.isArray(queue) ? queue : [];
    } catch (_) {
      return [];
    }
  }

  function writeQueue(queue) {
    fs.writeFileSync(queueFile, JSON.stringify(queue, null, 2), 'utf8');
  }

  function requestFor(config, entry) {
    const taskUrl = `${config.baseUrl}/${encodeURIComponent(entry.ref)}`;
    if (entry.kind === ENTRY_KIND_DONE) {
      return request(config, taskUrl, { method: 'PATCH', body: JSON.stringify({ status: DONE_STATUS }) });
    }
    return request(config, `${taskUrl}/time`, {
      method: 'POST',
      body: JSON.stringify({
        minutes: entry.minutes,
        startedAt: entry.startedAt,
        endedAt: entry.endedAt,
        entryId: entry.entryId
      })
    });
  }

  /** Sends one entry. true = done (sent or rejected for good), false = try again later. */
  async function sendEntry(config, entry) {
    try {
      const res = await requestFor(config, entry);
      if (res.ok) return true;
      if (res.status === HTTP_BAD_REQUEST) {
        console.error('Zenmode task update rejected:', entry.kind || ENTRY_KIND_TIME, entry.ref, res.status);
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  async function flushQueue() {
    const config = readConfig();
    if (!config || flushing) return;
    flushing = true;
    try {
      const isExpired = (entry) => Date.now() - Date.parse(entry.endedAt) > MAX_QUEUE_AGE_MS;
      const doneIds = new Set();
      // Per task in order: if its time could not be sent, marking it done waits too
      const waitingRefs = new Set();
      for (const entry of readQueue()) {
        if (isExpired(entry)) {
          doneIds.add(entry.entryId);
        } else if (waitingRefs.has(entry.ref) || !(await sendEntry(config, entry))) {
          waitingRefs.add(entry.ref);
        } else {
          doneIds.add(entry.entryId);
        }
      }
      // Read again: a session may have finished while we were sending
      writeQueue(readQueue().filter((entry) => !doneIds.has(entry.entryId)));
    } finally {
      flushing = false;
    }
  }

  /**
   * Queues what a finished session sends back: its focus time, and with markDone the task as done.
   * Sent in that order, so the time is in before the task closes; tries right away.
   */
  function reportSessionEnd({ ref, focusMs, startedAt, endedAt, markDone }) {
    if (!ref) return;
    const queue = readQueue();
    const minutes = Math.round(focusMs / MS_PER_MINUTE);
    const endedAtIso = new Date(endedAt).toISOString();
    if (minutes >= 1) {
      queue.push({
        kind: ENTRY_KIND_TIME,
        ref,
        minutes,
        startedAt: new Date(startedAt).toISOString(),
        endedAt: endedAtIso,
        entryId: `zenmode-${startedAt}`
      });
    }
    if (markDone) {
      queue.push({ kind: ENTRY_KIND_DONE, ref, endedAt: endedAtIso, entryId: `zenmode-done-${startedAt}` });
    }
    writeQueue(queue);
    void flushQueue();
  }

  return { isConfigured, listTasks, reportSessionEnd, flushQueue };
}

module.exports = { createTaskSource };
