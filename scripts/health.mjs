// How long the files are, how involved the functions, and what is copied. New code keeps to the limits below. What was over them when
// this began is listed in health.json: it may shrink, and never grow. `npm run health -- --update` writes down what shrank.
import fs from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import { getJscpdReport } from 'jscpd';

const COMPLEXITY = 15; // ways through one function
const LINES = 450; // in one file
const COPIED = 50; // tokens in a row that are also somewhere else, whatever the names in them
const root = path.join(import.meta.dirname, '..');
const file = path.join(root, 'health.json');
const inRoot = (p) => path.relative(root, p).split(path.sep).join('/');
const health = JSON.parse(fs.readFileSync(file, 'utf8'));

const lint = new ESLint({ cwd: root, overrideConfig: { rules: { complexity: ['warn', COMPLEXITY] } } });
const now = { complexity: {}, lines: {}, copied: {} };
const places = {};
let total = 0;
for (const { filePath, messages } of await lint.lintFiles(['src'])) {
  const name = inRoot(filePath);
  const lines = fs.readFileSync(filePath, 'utf8').split('\n').length - 1;
  total += lines;
  if (lines > LINES) now.lines[name] = lines;
  const over = messages.filter((m) => m.ruleId === 'complexity').map((m) => ({ n: Number(/complexity of (\d+)/.exec(m.message)[1]), line: m.line })).sort((a, b) => b.n - a.n);
  if (over.length) { now.complexity[name] = over.map((o) => o.n); places[name] = over; }
}

// Lines here are long, so a copy counts however few it has. What each agent is told is alike on purpose, so only code is read.
const { duplicates } = getJscpdReport(['src', '--format', 'javascript,css,bash', '--min-tokens', `${COPIED}`, '--min-lines', '1', '--ignore-identifiers=consistent', '--absolute'], { cwd: root });
const copies = {};
for (const { tokens: n, firstFile, secondFile } of duplicates) {
  for (const [here, there] of [[firstFile, secondFile], [secondFile, firstFile]]) {
    const all = copies[inRoot(here.name)] ??= [];
    const from = `${inRoot(there.name)}:${there.start}`;
    const same = all.find((c) => c.at === here.startLoc.position); // copied to more than one place
    if (!same) all.push({ n, at: here.startLoc.position, line: here.start, from });
    else if (n > same.n) Object.assign(same, { n, from });
  }
}
for (const name of Object.keys(copies).sort()) now.copied[name] = copies[name].sort((a, b) => b.n - a.n).map((c) => c.n);

const wrong = [];
for (const [name, all] of Object.entries(places)) {
  const allowed = health.complexity[name] ?? [];
  all.forEach(({ n, line }, i) => { if (n > (allowed[i] ?? COMPLEXITY)) wrong.push(`${name}:${line} has a function with ${n} ways through it; the most here is ${allowed[i] ?? COMPLEXITY}`); });
}
for (const [name, n] of Object.entries(now.lines)) if (n > (health.lines[name] ?? LINES)) wrong.push(`${name} has ${n} lines; the most is ${health.lines[name] ?? LINES}`);

for (const [name, all] of Object.entries(copies)) {
  all.forEach(({ n, line, from }, i) => { const most = health.copied[name]?.[i]; if (n > (most ?? 0)) wrong.push(`${name}:${line} has ${n} tokens that are also at ${from}; ${most ? `the most here is ${most}` : 'share them instead'}`); });
}

const functions = Object.values(now.complexity).flat();
console.log(`${total} lines in src. ${functions.length} functions over ${COMPLEXITY}, the worst at ${Math.max(0, ...functions)}. ${Object.keys(now.lines).length} files over ${LINES} lines. ${duplicates.length} copies of ${COPIED} tokens or more.`);
for (const w of wrong) console.log(`  ${w}`);
if (wrong.length) { console.log('Split what is long or tangled into parts that can each be named, and keep what is copied in one place.'); process.exitCode = 1; } else if (process.argv.includes('--update')) {
  fs.writeFileSync(file, `${JSON.stringify({ ...health, ...now }, null, 2)}\n`);
  console.log('health.json is up to date.');
}
