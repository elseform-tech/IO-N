// The quick tests, and how much of the main process and the tiling they reach. Fails if that falls below health.json.
// `npm run coverage -- --update` raises the bar to where it is now.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const out = path.join(root, 'coverage/lcov.info');
fs.mkdirSync(path.dirname(out), { recursive: true });
const tests = fs.globSync('test/*.test.mjs', { cwd: root });
const { status } = spawnSync(process.execPath, ['--test', '--experimental-test-coverage', '--test-coverage-include=src/**', '--test-reporter=dot', '--test-reporter-destination=stdout', '--test-reporter=lcov', `--test-reporter-destination=${out}`, ...tests], { cwd: root, stdio: 'inherit' });
if (status) process.exit(status);

const files = fs.readFileSync(out, 'utf8').split('end_of_record').filter((r) => r.includes('SF:')).map((r) => {
  const n = (k) => Number(new RegExp(`^${k}:(\\d+)`, 'm').exec(r)?.[1] ?? 0);
  return { name: path.relative(root, path.resolve(root, /^SF:(.*)$/m.exec(r)[1])).split(path.sep).join('/'), lines: [n('LH'), n('LF')], branches: [n('BRH'), n('BRF')] };
});
const percent = ([hit, all]) => (all ? (hit / all) * 100 : 100);
const sum = (k) => percent(files.reduce(([a, b], f) => [a + f[k][0], b + f[k][1]], [0, 0]));
console.log('\n lines  branches');
for (const f of files.sort((a, b) => percent(a.lines) - percent(b.lines))) console.log(`${percent(f.lines).toFixed(0).padStart(5)}% ${percent(f.branches).toFixed(0).padStart(7)}%  ${f.name}`);
const seen = new Set(files.map((f) => f.name));
const unseen = fs.globSync('src/**/*.{js,mjs}', { cwd: root }).map((f) => f.split(path.sep).join('/')).filter((f) => !seen.has(f)).sort();
console.log(`\nReached only by the window tests, if at all, so not counted:\n  ${unseen.join('\n  ')}`);

const file = path.join(root, 'health.json');
const health = JSON.parse(fs.readFileSync(file, 'utf8'));
const now = { lines: sum('lines'), branches: sum('branches') };
console.log(`\nLines ${now.lines.toFixed(1)}%, branches ${now.branches.toFixed(1)}%. At least ${health.coverage.lines}% and ${health.coverage.branches}%.`);
if (process.argv.includes('--update')) {
  // A point of slack, as a few branches depend on the system and the time.
  const floor = (n, had) => Math.max(had, Math.floor(n) - 1);
  health.coverage = { lines: floor(now.lines, health.coverage.lines), branches: floor(now.branches, health.coverage.branches) };
  fs.writeFileSync(file, `${JSON.stringify(health, null, 2)}\n`);
} else if (now.lines < health.coverage.lines || now.branches < health.coverage.branches) {
  console.log('That is less than before. Add a test for what you changed.');
  process.exitCode = 1;
}
