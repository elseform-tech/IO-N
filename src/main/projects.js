// Where projects live unless the user says otherwise: ~/ion/projects/<name>, each a git repository.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { log } = require('./log.js');

const HOME = process.env.ION_PROJECTS || path.join(os.homedir(), 'ion/projects');

/** What is wrong with a name, or null. It becomes one folder in HOME, never a way out of it. */
function wrongName(name) {
  if (typeof name !== 'string' || !name.trim()) return 'Give it a name';
  if (/[/\\:\p{C}]/u.test(name) || /^[.-]/.test(name.trim())) return 'A name cannot have / \\ or :, or begin with . or -';
  return Buffer.byteLength(name.trim()) > 100 ? 'That name is too long' : null;
}

/**
 * The folder of a project by name, made if need be. One that holds something already is opened as it is.
 * git: whether it is a repository, or was left alone as it is not Ion's to change. env: with the user's PATH.
 */
async function openNamed(name, env, home = HOME) {
  const wrong = wrongName(name);
  if (wrong) throw new Error(wrong);
  const dir = path.join(home, name.trim());
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {
    log('warn', `A project could not be made: ${e.code}`);
    throw new Error(e.code === 'EEXIST' || e.code === 'ENOTDIR' ? 'There is a file with that name' : 'Ion may not make a folder there');
  }
  const made = fs.realpathSync(dir);
  if (fs.readdirSync(made).some((f) => f !== '.DS_Store')) return { dir: made, git: true };
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith('GIT_'))); // or it could be another repository
  const failed = await new Promise((resolve) => { execFile('git', ['init', '--quiet'], { cwd: made, env: clean, timeout: 10_000 }, (e) => resolve(e)); });
  if (failed) log('warn', `git init failed (${failed.code})`);
  return { dir: made, git: !failed };
}

module.exports = { HOME, openNamed, wrongName };
