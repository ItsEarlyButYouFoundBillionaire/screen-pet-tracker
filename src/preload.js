const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('leo', {
  snapshot: () => ipcRenderer.invoke('snapshot'),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch) => ipcRenderer.invoke('config:set', patch),
  startFocus: (min) => ipcRenderer.invoke('focus:start', min),
  stopFocus: () => ipcRenderer.invoke('focus:stop'),
  recapNow: () => ipcRenderer.invoke('recap:now'),
  recapLatest: () => ipcRenderer.invoke('recap:latest'),
  openDashboard: () => ipcRenderer.invoke('dashboard:open'),
  setMouse: (interactive) => ipcRenderer.invoke('pet:setMouse', interactive),
  statsDay: (key) => ipcRenderer.invoke('stats:day', key),
  statsWeek: () => ipcRenderer.invoke('stats:week'),
  setCategory: (kind, name, category) => ipcRenderer.invoke('categorize:set', { kind, name, category }),

  onMood: on('pet:mood'),
  onGold: on('pet:gold'),
  onSay: on('pet:say'),
  onCelebrate: on('pet:celebrate'),
  onLevel: on('pet:level'),
  onFocus: on('pet:focus'),
  onRecap: on('pet:recap'),
  onRecapPending: on('pet:recap-pending'),
  onDashSnapshot: on('dash:snapshot'),
  onDashSample: on('dash:sample'),
  onDashFocus: on('dash:focus'),
  onDashRecap: on('dash:recap'),
});
