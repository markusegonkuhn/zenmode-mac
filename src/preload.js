const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('zen', {
  startTask: (payload) => ipcRenderer.invoke('task:start', payload),
  completeTask: (options) => ipcRenderer.invoke('task:complete', options),
  cancelComplete: () => ipcRenderer.invoke('task:cancelComplete'),
  pauseTask: () => ipcRenderer.invoke('task:pause'),
  resumeTask: () => ipcRenderer.invoke('task:resume'),
  getState: () => ipcRenderer.invoke('state:get'),
  getExtensionStatus: () => ipcRenderer.invoke('extension:status'),
  tasksAvailable: () => ipcRenderer.invoke('tasks:available'),
  listTasks: (view) => ipcRenderer.invoke('tasks:list', view),
  getHistory: () => ipcRenderer.invoke('history:get'),
  openHistory: () => ipcRenderer.invoke('history:open'),
  closeHistoryWindow: () => ipcRenderer.invoke('history:close'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  overlayClicked: () => ipcRenderer.invoke('overlay:click'),
  resetOverlayPosition: (displayId) =>
    ipcRenderer.invoke('overlay:resetPosition', displayId),
  confirmPresence: () => ipcRenderer.send('presence:confirm'),
  focusCheckStay: () => ipcRenderer.send('focuscheck:stay'),
  focusCheckSwitch: () => ipcRenderer.send('focuscheck:switch'),
  onTimerTick: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('timer:tick', fn);
    return () => ipcRenderer.removeListener('timer:tick', fn);
  },
  onPauseChange: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('pause:changed', fn);
    return () => ipcRenderer.removeListener('pause:changed', fn);
  },
  onPresenceCountdown: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('presence:countdown', fn);
    return () => ipcRenderer.removeListener('presence:countdown', fn);
  },
  onBlackoutPauseInfo: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('blackout:pauseInfo', fn);
    return () => ipcRenderer.removeListener('blackout:pauseInfo', fn);
  },
  getBlackout: () => ipcRenderer.invoke('blackout:get'),
  setBlackoutForDisplay: (id, active) =>
    ipcRenderer.invoke('blackout:setForDisplay', { id, active }),
  toggleBlackoutForDisplay: (id) =>
    ipcRenderer.invoke('blackout:toggleForDisplay', id),
  blackoutDismissFor: (id) => ipcRenderer.send('blackout:dismiss', id),
  onBlackoutChange: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('blackout:changed', fn);
    return () => ipcRenderer.removeListener('blackout:changed', fn);
  },
  chimeDismiss: () => ipcRenderer.send('chime:dismiss'),
  sendStartSync: (payload) => ipcRenderer.send('start:sync', payload),
  onStartSync: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('start:sync', fn);
    return () => ipcRenderer.removeListener('start:sync', fn);
  }
});
