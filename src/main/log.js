// One log file, for finding out what went wrong. It stays on this computer. Never put in it what the user or an agent
// typed, what is on a terminal, what an app receives, a key, or the arguments of a command.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MOST = 1024 * 1024;
let file = null;

function openLog(dir) { file = path.join(dir, 'ion.log'); }
const logFile = () => file;

/** level: 'info', 'warn' or 'error'. Never throws: a log that cannot be written must not stop anything. */
function log(level, message) {
  if (!file) return;
  try {
    if (fs.statSync(file, { throwIfNoEntry: false })?.size > MOST) fs.renameSync(file, path.join(path.dirname(file), 'ion.old.log'));
    const line = String(message).replaceAll(os.homedir(), '~').split(/\s*\n\s*/).join(' | ').slice(0, 4000);
    fs.appendFileSync(file, `${new Date().toISOString()} ${level} ${line}\n`);
  } catch { /* nowhere to say so */ }
}

/** An unexpected error and where it happened. What a failed command said is left out, with its arguments. */
function about(e) {
  if (!(e instanceof Error)) return String(e);
  const where = (e.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n');
  return `${e.name}: ${/^Command failed/.test(e.message) ? 'a command failed' : e.message}\n${where}`;
}

module.exports = { about, log, logFile, openLog };
