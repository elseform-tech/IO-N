// Why a command an app relies on gave nothing, in words for whoever is looking at the app.
const fs = require('node:fs');

/** err: from execFile. The first match wins; what the command itself said is shown underneath. */
function why(err, stdout, stderr, command, dir) {
  const name = command[0].split('/').at(-1);
  const said = String(stderr || '');
  if (err.code === 'ENOENT') return fs.existsSync(dir) ? `${name} is not installed` : 'This folder is gone';
  if (err.killed) return `${name} took too long`;
  if (err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return `${name} found too much to show`;
  if (/not a git repository/i.test(said)) return 'This folder is not kept in git';
  if (/does not have any commits|unknown revision|bad default revision/i.test(said)) return 'Nothing has been committed here yet';
  if (/not logged in|auth(entication)? (is )?(required|failed)|gh auth login/i.test(said)) return `${name} is not signed in`;
  if (/could not resolve|network is unreachable|error connecting|timed out/i.test(said)) return 'There is no connection';
  if (/permission denied|operation not permitted/i.test(said)) return `${name} is not allowed to look here`;
  if (/no such file|cannot find|enoent/i.test(said)) return 'Something it needs is not in this folder';
  // Searching tools end with 1, in silence, when they find nothing.
  if (err.code === 1 && !said.trim() && !String(stdout).trim()) return `${name} found nothing here`;
  return `${name} did not work here`;
}

module.exports = { why };
