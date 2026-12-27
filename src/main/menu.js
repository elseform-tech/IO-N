// The menu bar, which is also where every keyboard shortcut is.
const { app, Menu } = require('electron');

const mac = process.platform === 'darwin';

/** names: the projects, in the order of their number keys. */
function buildMenu({ names, send, openFolder, showLog }) {
  // On Linux, plain Ctrl belongs to the shell, so Ion's keys add Shift.
  const key = (k) => (mac ? `Cmd+${k}` : `Ctrl+Shift+${k}`);
  const act = (label, accelerator, action) => ({ label, accelerator, click: () => send('do', action) });
  return Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      act('New App', mac ? 'Cmd+Shift+E' : 'Ctrl+Alt+E', 'app'),
      act('New Project…', mac ? 'Cmd+Shift+N' : 'Ctrl+Alt+N', 'welcome'), act('New Agent', key('N'), 'agent'), act('New Terminal', key('T'), 'shell'),
      { label: 'Open Folder…', accelerator: key('O'), click: openFolder },
      act('Apps', key('E'), 'apps'), act('Inbox', key('J'), 'inbox'), act('Agents', key('I'), 'agents'),
      { type: 'separator' }, act('Close Tile', key('W'), 'close'),
      ...(mac ? [] : [{ role: 'quit', accelerator: 'Ctrl+Shift+Q' }]),
    ] },
    { label: 'Edit', submenu: [
      { role: 'copy', accelerator: key('C') }, { role: 'paste', accelerator: key('V') },
      { role: 'selectAll', accelerator: key('A') },
    ] },
    { label: 'Project', submenu: [
      act('Switch Project', key('P'), 'projects'),
      { label: `Quick Switch: hold ${mac ? '⌃' : 'Ctrl'}, tap ${mac ? '⇥' : 'Tab'}`, enabled: false },
      { type: 'separator' },
      ...names.map((name, i) => ({ label: name.replaceAll('&', '&&'), accelerator: key(i + 1), click: () => send('goto', i) })),
    ] },
    { label: 'Tile', submenu: [
      { label: 'Ask About App', accelerator: key('L'), click: () => send('change') },
      act('Fill Window', key('Return'), 'zoom'), { type: 'separator' },
      ...['Left', 'Right', 'Up', 'Down'].map((d) => act(`Focus ${d}`, mac ? `Cmd+Alt+${d}` : `Ctrl+Alt+${d}`, d.toLowerCase())),
      { type: 'separator' },
      act('Larger Text', mac ? 'Cmd+=' : 'Ctrl+=', 'larger'), act('Smaller Text', mac ? 'Cmd+-' : 'Ctrl+-', 'smaller'),
    ] },
    { label: 'Window', submenu: [{ role: 'minimize', accelerator: mac ? 'Cmd+M' : '' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
    { role: 'help', submenu: [act('Check for Updates', '', 'agents'), ...(mac ? [] : [{ role: 'about' }]), { label: 'Show Log', click: showLog }] },
  ]);
}

module.exports = { buildMenu };
