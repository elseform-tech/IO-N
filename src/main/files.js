// Saving so that a crash, a full disk or a damaged file never costs the user what was there.
const fs = require('node:fs');
const path = require('node:path');
const { log } = require('./log.js');

/** Writes beside the file, then puts the new one in its place, so there is always a whole one. Throws if it could not. */
function write(file, text, { mode } = {}) {
  let to = file;
  let had;
  try { to = fs.realpathSync(file); had = fs.statSync(to).mode & 0o777; } catch { /* a new file */ }
  const temporary = `${to}.${process.pid}.tmp`;
  try {
    const f = fs.openSync(temporary, 'w', mode ?? had ?? 0o666);
    try { fs.writeFileSync(f, text); fs.fsyncSync(f); } finally { fs.closeSync(f); }
    fs.renameSync(temporary, to);
  } catch (e) {
    fs.rmSync(temporary, { force: true });
    throw e;
  }
}

/** The JSON in a file, or null if there is none. A damaged file is moved aside rather than written over later. */
function read(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return null;
    let kept = '';
    try { fs.renameSync(file, `${file}.damaged`); kept = `; kept as ${path.basename(file)}.damaged`; } catch { /* it stays where it is */ }
    log('warn', `${path.basename(file)} could not be read (${e.code ?? 'damaged'})${kept}`);
    return null;
  }
}

module.exports = { read, write };
