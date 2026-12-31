// What must hold whatever happens, tried on made-up input. A failure prints the smallest case and a seed to repeat it.
// FUZZ_RUNS sets how many cases each one gets.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import * as fc from 'fast-check';
import * as L from '../src/ui/layout.mjs';

const require = createRequire(import.meta.url);
const { Apps } = require('../src/main/apps.js');
const files = require('../src/main/files.js');
const { openKeys } = require('../src/main/keys.js');
const { request } = require('../src/main/net.js');
const { noteOf, opening, Terminals } = require('../src/main/terminals.js');
const { uiFile } = require('../src/main/ui-files.js');

const RUNS = Number(process.env.FUZZ_RUNS) || 100;
fc.configureGlobal({ numRuns: RUNS });
fs.fsyncSync = () => {}; // waiting for the disk each time would take most of the test, and nothing here depends on it
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ionfuzz-'));

// ---------- tiles ----------
const side = fc.constantFrom('left', 'right', 'top', 'bottom');
const id = fc.constantFrom(...'abcdef');
// Which of the tiles there are is given by number, so that nearly every change does something.
const change = fc.record({ do: fc.constantFrom('insert', 'insert', 'remove', 'swap', 'move', 'resize'), id, one: fc.nat(), two: fc.nat(), side, ratio: fc.double({ min: -1, max: 2, noNaN: true }) });
const SIZE = { x: 0, y: 0, w: 1e7, h: 1e7 }; // large enough that no tile is squeezed to nothing

function apply(tree, had, c) {
  const all = L.ids(tree);
  const [one, two] = [all[c.one % all.length], all[c.two % all.length]];
  if (c.do === 'insert') return had.has(c.id) ? tree : (had.add(c.id), L.insert(tree, one, c.id, c.side));
  if (!all.length) return tree;
  if (c.do === 'remove') { had.delete(one); return L.remove(tree, one); }
  if (c.do === 'swap') return L.swap(tree, one, two);
  if (c.do === 'move') return L.move(tree, one, two, c.side);
  const { seams } = L.measure(tree, SIZE, 8);
  return seams.length ? L.resize(tree, seams[c.one % seams.length].path, c.ratio) : tree;
}

test('no tile is ever lost, doubled, overlapping or outside the window', () => {
  fc.assert(fc.property(fc.array(change, { maxLength: 40 }), (changes) => {
    let tree = null;
    const had = new Set();
    for (const c of changes) {
      tree = apply(tree, had, c);
      assert.deepEqual([...L.ids(tree)].sort(), [...had].sort());
      const all = [...L.measure(tree, SIZE, 8).tiles.values()];
      for (const r of all) assert.ok(r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= SIZE.w && r.y + r.h <= SIZE.h);
      all.forEach((r, i) => all.slice(i + 1).forEach((q) => assert.ok(r.x + r.w <= q.x || q.x + q.w <= r.x || r.y + r.h <= q.y || q.y + q.h <= r.y)));
    }
  }));
});

// ---------- requests ----------
async function site(t) {
  const seen = [];
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      seen.push(`${req.method} ${req.url} ${JSON.stringify(req.headers)} ${body}`);
      const q = new URL(req.url, 'http://x').searchParams;
      if (q.get('to')) res.writeHead(Number(q.get('as')), { location: q.get('to') }).end(); else res.end(q.get('say') ?? 'ok');
    });
  });
  await new Promise((done) => { s.listen(0, '127.0.0.1', done); });
  t.after(() => { s.close(); s.closeAllConnections(); });
  return { host: `localhost:${s.address().port}`, seen };
}
const method = fc.constantFrom('GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'get', 'post');
const status = fc.constantFrom(301, 302, 303, 307, 308);
/** Some letters of a text written as %xx, as a site might to get it past Ion. */
const spelt = (text, how) => [...text].map((c, i) => (how[i % how.length] ? `%${c.charCodeAt(0).toString(16).padStart(2, '0')}` : encodeURIComponent(c))).join('');

test('an app never reaches a site it was not allowed, or sends where it may only read', async (t) => {
  const [mine, other] = [await site(t), await site(t)];
  await fc.assert(fc.asyncProperty(method, fc.array(status, { maxLength: 4 }), fc.boolean(), fc.constantFrom('', 'me@', 'me:pw@'), fc.boolean(), async (how, hops, away, user, send) => {
    mine.seen.length = 0;
    let url = `http://${away ? other.host : mine.host}/end`;
    for (const as of hops) url = `http://${user}${mine.host}/?as=${as}&to=${encodeURIComponent(url)}`;
    await request([{ host: mine.host, send }], () => null, { url, method: how, body: /post|put|patch/i.test(how) ? 'x' : undefined }).catch(() => {});
    assert.deepEqual(other.seen, []);
    if (!send) assert.ok(mine.seen.every((s) => /^(GET|HEAD) /.test(s)), mine.seen.join('\n'));
  }));
});

test('a key never reaches another site, nor the app', async (t) => {
  const [mine, other] = [await site(t), await site(t)];
  const secret = fc.string({ unit: fc.constantFrom(..."abzAZ09-_.~!*'()+/=&%#?: "), minLength: 1, maxLength: 24 }).map((s) => `k7Q${s}Z`);
  await fc.assert(fc.asyncProperty(secret, fc.boolean(), status, fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }), fc.constantFrom('x', 'k', 'a/b'), async (key, query, as, how, name) => {
    other.seen.length = 0;
    const access = [{ host: mine.host, key: { name: 'k', in: query ? 'query' : 'header' } }, { host: other.host }];
    const ask = (rest) => request(access, (h) => (h === mine.host ? key : null), { url: `http://${mine.host}/?${rest}` });
    const passed = `http://${other.host}/?${encodeURIComponent(name)}=${spelt(key, how)}`;
    await ask(`as=${as}&to=${encodeURIComponent(passed)}`).catch(() => {});
    for (const s of other.seen) assert.ok(!s.includes(key) && !decodeURIComponent(s.split(' ')[1]).includes(key), s);
    const res = await ask(`say=${encodeURIComponent(`<${key}>`)}`);
    assert.ok(!res.body.toString().includes(key), res.body.toString());
  }));
});

// ---------- approval ----------
// Few choices, so that things are often changed back to what was once allowed, which is where a mistake would hide.
const feed = fc.record({ id: fc.constant('f'), command: fc.constantFrom(['a'], ['a', '-x']), every: fc.constant(60) });
const place = fc.constantFrom('/one', '/two');
// Two sites, as what one may do must not hide what the other may.
const asked = fc.constantFrom({ send: false }, { send: true }, { send: false, key: { name: 'x-key', in: 'header' } });
const sites = fc.uniqueArray(fc.tuple(fc.constantFrom('a.example', 'b.example'), asked).map(([host, may]) => ({ host, ...may })), { maxLength: 2, selector: (s) => s.host });
const what = { feeds: fc.array(feed, { maxLength: 1 }), access: sites, html: fc.constantFrom('1', '2') };
const step = fc.oneof(
  { arbitrary: fc.record({ who: fc.constant('user'), do: fc.constant('approve'), project: place }), weight: 2 },
  fc.record({ who: fc.constant('agent'), do: fc.constant('update'), project: place, with: fc.record(what, { requiredKeys: [] }) }),
  // New code and nothing else, as that is what may slip by.
  { arbitrary: fc.record({ who: fc.constant('agent'), do: fc.constant('update'), project: place, with: fc.record({ html: what.html }) }), weight: 2 },
  fc.record({ who: fc.constant('agent'), do: fc.constant('open'), project: place }),
  fc.record({ who: fc.constant('user'), do: fc.constantFrom('close', 'open', 'approve what was shown before'), project: place }),
  fc.record({ who: fc.constant('user'), do: fc.constant('revert'), project: place, n: fc.nat() }),
);

test('nothing runs that the user has not been shown and allowed, as it is and where it is', () => {
  fc.assert(fc.property(fc.record(what), fc.array(step, { maxLength: 25 }), (first, steps) => {
    const dir = fresh();
    const apps = new Apps({ dir, send() {}, env: () => new Promise(() => {}) }); // so that no command is really run
    try {
      const a = apps.create({ title: 'x', dir: '/one', ...first });
      const allowed = new Set();
      let shown = apps.hash(a, '/one');
      // Written out apart from Ion's own rule, so that the two can disagree.
      const shows = (p) => JSON.stringify([a.feeds, a.access, a.feeds.length ? p : 0, a.access.some((s) => s.send || s.key) || (a.feeds.length && a.access.length) ? a.html : 0]);
      for (const s of steps) {
        const before = { feeds: JSON.stringify(a.feeds), open: apps.place(a, s.project).open };
        if (s.do === 'update') apps.update({ id: a.id, project: s.project, ...s.with });
        else if (s.do === 'open') apps.open(a, undefined, s.who, s.project);
        else if (s.do === 'close') apps.close(a, s.project);
        else if (s.do === 'approve') { shown = apps.hash(a, s.project); apps.approve(a, shown, {}, s.project); allowed.add(shows(s.project)); } else if (s.do === 'revert') { const all = apps.past(a); if (all.length) apps.revert(a, all[s.n % all.length]); } else {
          if (shown === apps.hash(a, s.project)) allowed.add(shows(s.project));
          apps.approve(a, shown, {}, s.project);
        }
        for (const p of ['/one', '/two']) if (apps.needs(a) && apps.approved(a, p)) assert.ok(allowed.has(shows(p)), `runs in ${p} after ${s.do}`);
        if (apps.needs(a) && JSON.stringify(a.feeds) !== before.feeds) assert.ok(!apps.approved(a, '/one') && !apps.approved(a, '/two'), 'new commands wait everywhere');
        if (apps.needs(a) && s.who === 'agent' && s.do === 'open' && !before.open) assert.ok(!apps.approved(a, s.project), 'an agent cannot start it');
      }
    } finally { apps.stopAll(); fs.rmSync(dir, { recursive: true, force: true }); }
  }), { numRuns: RUNS * 3 });
});

// ---------- files, keys and what comes from a tile ----------
test('what is saved comes back, and no damage stops Ion', () => {
  const file = path.join(fresh(), 'a.json');
  fc.assert(fc.property(fc.jsonValue({ noUnicodeString: false }), (value) => {
    files.write(file, JSON.stringify(value));
    assert.equal(JSON.stringify(files.read(file)), JSON.stringify(value));
  }));
  fc.assert(fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
    fs.writeFileSync(file, bytes);
    files.read(file);
    if (!fs.existsSync(file)) assert.deepEqual(new Uint8Array(fs.readFileSync(`${file}.damaged`)), bytes);
  }));
});

test('a key is only ever on disk encrypted', () => {
  const dir = fresh();
  const flip = (b) => Buffer.from(b).map((x) => x ^ 0x5a);
  const safe = { isEncryptionAvailable: () => true, encryptString: (s) => flip(Buffer.from(s)), decryptString: (b) => flip(b).toString() };
  fc.assert(fc.property(fc.string({ minLength: 6 }), (key) => {
    openKeys(dir, safe).set('app', 'a.example', key);
    assert.ok(!fs.readFileSync(path.join(dir, 'keys.json'), 'utf8').includes(JSON.stringify(key).slice(1, -1)));
    assert.equal(openKeys(dir, safe).get('app', 'a.example'), key);
  }));
});

test('a session a tile reports never becomes anything but an id in a command', () => {
  fc.assert(fc.property(fc.constantFrom('claude', 'codex'), fc.oneof(fc.string(), fc.anything()), (agent, session) => {
    assert.match(opening(agent, session), new RegExp(`^${agent}( (--)?resume [A-Za-z0-9][\\w-]*)?$`));
  }));
});

test('any order of reports leaves a tile in a state Ion knows', () => {
  const event = fc.record({
    hook_event_name: fc.constantFrom('SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'PostToolUse', 'Notification', 'Interrupt', 'Stop', 'SessionEnd', 'Other'),
    session_id: fc.constantFrom('one', 'two', '--bad'), prompt: fc.string(), source: fc.constantFrom('startup', 'resume'), notification_type: fc.constantFrom('permission_prompt', 'idle_prompt'),
    last_assistant_message: fc.string(), tool_name: fc.string(), tool_input: fc.record({ command: fc.string(), file_path: fc.string() }, { requiredKeys: [] }),
  }, { requiredKeys: ['hook_event_name', 'session_id'] });
  fc.assert(fc.property(fc.array(event, { maxLength: 30 }), (events) => {
    const all = new Terminals({ send() {}, env: {}, changed() {} });
    const t = { agent: null, session: null, state: null };
    all.all.set('t', t);
    for (const e of events) {
      all.hook('t', e, 'codex');
      assert.ok([null, 'idle', 'working', 'asking', 'done'].includes(t.state));
      assert.notEqual(t.session, '--bad');
      assert.ok(noteOf(e).length <= 160);
      assert.doesNotMatch(noteOf(e), /[\n\u202a-\u202e\u2066-\u2069]/);
    }
  }));
});

test('no address in the window leads out of its own files', () => {
  const ui = path.join(import.meta.dirname, '../src/ui') + path.sep;
  const up = fc.constantFrom('..', '%2e%2e', '.', '', 'tiles', 'tiles/..', 'tiles%2f..', 'vendor/..');
  const end = fc.constantFrom('main/main.js', 'main/apps.js', 'agent/mcp.mjs', '../package.json', 'main.mjs', 'xterm.mjs', 'constructor');
  fc.assert(fc.property(fc.oneof(fc.tuple(fc.array(up, { maxLength: 3 }), end).map(([a, b]) => `/${[...a, b].join('/')}`), fc.string().map((x) => `/${x}`)), (name) => {
    const file = uiFile(name);
    if (file !== null && !name.startsWith('/vendor/')) assert.ok(path.resolve(file).startsWith(ui), `${name} -> ${file}`);
  }));
});
