const { contextBridge, ipcRenderer, webUtils } = require('electron');

const CALLS = ['init', 'ion', 'ion:relaunch', 'ion:move', 'layout', 'agents', 'agent', 'agents:check', 'agents:update', 'agents:add', 'folder', 'named', 'recent', 'isdir', 'shoot', 'shots', 'link', 'quit', 'notify', 'waiting', 'quiet',
  'term:start', 'term:write', 'term:resize', 'term:dir', 'term:agent', 'term:formed', 'term:close', 'term:at', 'thread:drop',
  'app:open', 'app:new', 'app:close', 'app:approve', 'app:ask', 'app:error', 'app:health', 'app:delete', 'app:link', 'app:versions', 'app:revert'];
const EVENTS = ['do', 'ion', 'project', 'agents', 'switch', 'goto', 'visit', 'change', 'agent', 'feed', 'term:data', 'term:exit', 'app:show', 'app:face', 'app:hide', 'app:gone'];
contextBridge.exposeInMainWorld('host', {
  call: (channel, arg) => (CALLS.includes(channel) ? ipcRenderer.invoke(channel, arg) : Promise.reject(new Error(channel))),
  on: (channel, fn) => { if (EVENTS.includes(channel)) ipcRenderer.on(channel, (_e, payload) => fn(payload)); },
  pathOf: (file) => webUtils.getPathForFile(file),
});
