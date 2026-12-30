const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('codexDesktop', {
  getStatus: () => ipcRenderer.invoke('status:get'),
  startBridge: () => ipcRenderer.invoke('bridge:start'),
  stopBridge: () => ipcRenderer.invoke('bridge:stop'),
  startTunnel: () => ipcRenderer.invoke('tunnel:start'),
  stopTunnel: () => ipcRenderer.invoke('tunnel:stop'),
  pickWorkspaces: () => ipcRenderer.invoke('workspaces:pick'),
  saveWorkspaces: workdirs => ipcRenderer.invoke('workspaces:save', workdirs),
  openUrl: kind => ipcRenderer.invoke('url:open', kind),
  copyUrl: kind => ipcRenderer.invoke('url:copy', kind),
  openFolder: kind => ipcRenderer.invoke('folder:open', kind),
  readLogs: () => ipcRenderer.invoke('logs:tail'),
  showDesktopConfig: () => ipcRenderer.invoke('desktop:config-open'),
});
