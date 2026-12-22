const { contextBridge, ipcRenderer, webUtils } = require('electron');

const CALLS = ['init', 'layout', 'folders', 'picture', 'link', 'quit', 'term:start', 'term:write', 'term:resize', 'term:dir', 'term:close',
  'app:open', 'app:close', 'app:approve', 'app:error', 'app:menu', 'app:link'];
const EVENTS = ['do', 'open', 'claude', 'feed', 'term:data', 'term:exit', 'app:show', 'app:hide', 'app:gone'];
contextBridge.exposeInMainWorld('host', {
  call: (channel, arg) => (CALLS.includes(channel) ? ipcRenderer.invoke(channel, arg) : Promise.reject(new Error(channel))),
  on: (channel, fn) => { if (EVENTS.includes(channel)) ipcRenderer.on(channel, (_e, payload) => fn(payload)); },
  pathOf: (file) => webUtils.getPathForFile(file),
});
