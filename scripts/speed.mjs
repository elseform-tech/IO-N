// How long Ion takes to open and how much memory it uses then. Written down so a slow drift can be seen, and never a
// reason to fail: shared computers differ too much for that. Needs a display.
import fs from 'node:fs';
import { folder, launch } from '../test/window/helper.mjs';

const TIMES = 5;
const middle = (all) => all.sort((a, b) => a - b)[Math.floor(all.length / 2)];
const runs = [];
for (let i = 0; i < TIMES; i += 1) {
  const { app, w } = await launch({ env: { ION_DIR: folder('speed') } });
  runs.push({
    // From the start of the program to a window that has drawn itself. The helper's own waiting is not in it.
    open: await w.evaluate(() => performance.timeOrigin + performance.getEntriesByName('first-contentful-paint')[0].startTime) - await app.evaluate(() => performance.timeOrigin),
    memory: await app.evaluate(({ app: a }) => a.getAppMetrics().reduce((n, p) => n + p.memory.workingSetSize, 0)) / 1024,
  });
  await app.close();
}
const line = `Opens in ${Math.round(middle(runs.map((r) => r.open)))} ms and uses ${Math.round(middle(runs.map((r) => r.memory)))} MB with one terminal (middle of ${TIMES}).`;
console.log(line);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
