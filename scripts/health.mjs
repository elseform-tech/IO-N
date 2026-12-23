// How long the files are and how involved the functions. New code keeps to the limits below. What was over them when
// this began is listed in health.json: it may shrink, and never grow. `npm run health -- --update` writes down what shrank.
import fs from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';

const COMPLEXITY = 15; // ways through one function
const LINES = 450; // in one file
const root = path.join(import.meta.dirname, '..');
const file = path.join(root, 'health.json');
const health = JSON.parse(fs.readFileSync(file, 'utf8'));

const lint = new ESLint({ cwd: root, overrideConfig: { rules: { complexity: ['warn', COMPLEXITY] } } });
const now = { complexity: {}, lines: {} };
const places = {};
let total = 0;
for (const { filePath, messages } of await lint.lintFiles(['src'])) {
  const name = path.relative(root, filePath).split(path.sep).join('/');
  const lines = fs.readFileSync(filePath, 'utf8').split('\n').length - 1;
  total += lines;
  if (lines > LINES) now.lines[name] = lines;
  const over = messages.filter((m) => m.ruleId === 'complexity').map((m) => ({ n: Number(/complexity of (\d+)/.exec(m.message)[1]), line: m.line })).sort((a, b) => b.n - a.n);
  if (over.length) { now.complexity[name] = over.map((o) => o.n); places[name] = over; }
}

const wrong = [];
for (const [name, all] of Object.entries(places)) {
  const allowed = health.complexity[name] ?? [];
  all.forEach(({ n, line }, i) => { if (n > (allowed[i] ?? COMPLEXITY)) wrong.push(`${name}:${line} has a function with ${n} ways through it; the most here is ${allowed[i] ?? COMPLEXITY}`); });
}
for (const [name, n] of Object.entries(now.lines)) if (n > (health.lines[name] ?? LINES)) wrong.push(`${name} has ${n} lines; the most is ${health.lines[name] ?? LINES}`);

const functions = Object.values(now.complexity).flat();
console.log(`${total} lines in src. ${functions.length} functions over ${COMPLEXITY}, the worst at ${Math.max(0, ...functions)}. ${Object.keys(now.lines).length} files over ${LINES} lines.`);
for (const w of wrong) console.log(`  ${w}`);
if (wrong.length) { console.log('Split it into parts that can each be named.'); process.exitCode = 1; } else if (process.argv.includes('--update')) {
  fs.writeFileSync(file, `${JSON.stringify({ ...health, ...now }, null, 2)}\n`);
  console.log('health.json is up to date.');
}
