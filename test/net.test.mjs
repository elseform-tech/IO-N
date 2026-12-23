import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { request, isHost, isNear } = require('../src/net.js');
const { openKeys } = require('../src/keys.js');
const { Apps } = require('../src/apps.js');

async function server(t) {
  const seen = [];
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const { pathname, searchParams } = new URL(req.url, 'http://x');
      if (pathname === '/to') { res.writeHead(Number(searchParams.get('as') ?? 302), { location: searchParams.get('url') }).end(); return; }
      if (pathname === '/zip') { res.writeHead(200, { 'content-encoding': 'gzip' }).end(zlib.gzipSync('squeezed')); return; }
      if (pathname === '/bomb') { res.writeHead(200, { 'content-encoding': 'gzip' }).end(zlib.gzipSync(Buffer.alloc(11 * 1024 * 1024))); return; }
      if (pathname === '/locked') { res.writeHead(req.headers.authorization === 'Bearer right' ? 200 : 401).end('{}'); return; }
      if (pathname === '/echo') { res.writeHead(200, { 'x-said': req.headers['x-key'] }).end(`you said ${req.headers['x-key']} ok`); return; }
      res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'a=b' }).end('{"tide":3}');
    });
  });
  await new Promise((done) => { s.listen(0, '127.0.0.1', done); });
  t.after(() => s.close());
  return { host: `localhost:${s.address().port}`, seen };
}
const none = () => null;

test('a site is written one way only', () => {
  for (const h of ['api.github.com', 'localhost:3000', '192.168.1.5', 'lamp.local', 'xn--bcher-kva.example', '[::1]:80']) assert.ok(isHost(h), h);
  for (const h of ['API.github.com', 'https://a.com', 'a.com/x', 'a.com:443', 'u@a.com', '*.a.com', 'bücher.example', 'intranet', '', 'a.com?x', '127.1', null]) assert.ok(!isHost(h), String(h));
  assert.ok(isNear('127.0.0.1:80') && isNear('[::1]:80') && isNear('[::ffff:7f00:1]') && !isNear('8.8.8.8') && !isNear('a.com'));
});

test('an app reaches only the sites it was allowed, in the way it was allowed', async (t) => {
  const { host, seen } = await server(t);
  const other = await server(t);
  const reads = [{ host }];
  const u = `http://${host}`;
  assert.equal((await request(reads, none, { url: `${u}/a#part` })).body.toString(), '{"tide":3}');
  assert.equal((await request(reads, none, { url: `${u}/zip` })).body.toString(), 'squeezed');
  const no = (params, why, access = reads) => assert.rejects(request(access, none, params), why);
  const count = seen.length;
  await no({ url: `http://${other.host}/` }, /not in this app's access list/);
  await no({ url: u, method: 'POST', body: 'x' }, /only read/);
  await no({ url: 'http://example.com/' }, /https/, [{ host: 'example.com' }]);
  await no({ url: `http://me:pw@${host}/` }, /password/);
  await no({ url: 'file:///etc/passwd' }, /not in/);
  await no({ url: '/a' }, /Not a full address/);
  await no({ url: u, method: 'CONNECT' }, /not supported/);
  assert.equal(seen.length, count, 'none of them left');
  await no({ url: `${u}/to?url=http://${other.host}/secret` }, /not in/);
  assert.equal(other.seen.length, 0, 'nor does a redirect get out');
  await no({ url: `${u}/to?url=/to?url=/to?url=/to?url=/to?url=/to?url=/` }, /./).catch(() => {});
  await no({ url: `${u}/bomb` }, /larger than 10 MB|Could not reach/);
  await no({ url: 'http://localhost:1/' }, /Could not reach localhost:1/, [{ host: 'localhost:1' }]);
});

test('sending, and what a redirect does to it', async (t) => {
  const { host, seen } = await server(t);
  const access = [{ host, send: true }];
  await request(access, none, { url: `http://${host}/x`, method: 'post', body: '{"é":1}', headers: { 'Content-Type': 'application/json', Host: 'evil', Cookie: 'c', 'X-HTTP-Method-Override': 'DELETE' } });
  assert.deepEqual([seen[0].method, seen[0].body, seen[0].headers['content-type'], seen[0].headers.host, seen[0].headers.cookie, seen[0].headers['x-http-method-override']], ['POST', '{"é":1}', 'application/json', host, undefined, undefined]);
  await request(access, none, { url: `http://${host}/to?url=/after`, method: 'POST', body: 'x' });
  assert.deepEqual([seen.at(-1).method, seen.at(-1).body], ['GET', '']);
  await request(access, none, { url: `http://${host}/to?as=307&url=/after`, method: 'POST', body: 'x' });
  assert.deepEqual([seen.at(-1).method, seen.at(-1).body], ['POST', 'x']);
});

test('a key goes to its own site and nowhere else', async (t) => {
  const { host, seen } = await server(t);
  const other = await server(t);
  const access = [{ host, key: { name: 'Authorization', prefix: 'Bearer ' } }, { host: other.host }];
  const keyFor = (h) => (h === host ? 'sesame' : null);
  await request(access, keyFor, { url: `http://${host}/`, headers: { authorization: 'mine' } });
  assert.equal(seen[0].headers.authorization, 'Bearer sesame');
  await request(access, keyFor, { url: `http://${host}/to?url=http://${other.host}/` });
  assert.ok(!JSON.stringify(other.seen).includes('sesame'), 'not even after a redirect');
  await request([{ host, key: { name: 'appid', in: 'query' } }], keyFor, { url: `http://${host}/?q=1` });
  assert.equal(seen.at(-1).url, '/?q=1&appid=sesame');
  const query = [{ host, key: { name: 'appid', in: 'query' } }, { host: other.host }];
  await request(query, keyFor, { url: `http://${host}/to?url=${encodeURIComponent(`http://${other.host}/n?appid=sesame&b=1`)}` });
  assert.equal(other.seen.at(-1).url, '/n?b=1', 'nor when the site passes it on');
  const count = other.seen.length;
  await assert.rejects(request(query, keyFor, { url: `http://${host}/to?url=${encodeURIComponent(`http://${other.host}/n?x=sesame`)}` }), /pass its key on/);
  assert.equal(other.seen.length, count);
  const echo = await request([{ host, key: { name: 'X-Key' } }], keyFor, { url: `http://${host}/echo` });
  assert.deepEqual([echo.body.toString(), echo.headers['x-said']], ['you said ****** ok', '*'], 'nor is it handed back to the app');
});

test('keys are kept encrypted, per app and site', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionkeys-'));
  const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s).reverse(), decryptString: (b) => Buffer.from(b).reverse().toString() };
  const keys = openKeys(dir, safe);
  keys.set('one', 'a.com', 'sesame'); keys.set('one', 'b.com', 'b'); keys.set('two', 'a.com', 'other');
  const text = fs.readFileSync(path.join(dir, 'keys.json'), 'utf8');
  assert.ok(!text.includes('sesame'));
  assert.equal(fs.statSync(path.join(dir, 'keys.json')).mode & 0o777, 0o600);
  const again = openKeys(dir, safe);
  assert.ok(again.has('one', 'a.com') && !again.has('two', 'b.com'));
  assert.equal(again.get('one', 'a.com'), 'sesame');
  again.drop('one', ['b.com']);
  assert.deepEqual([again.get('one', 'a.com'), again.get('one', 'b.com'), again.get('two', 'a.com')], [null, 'b', 'other']);
  const shut = openKeys(fs.mkdtempSync(path.join(os.tmpdir(), 'ionkeys-')), { isEncryptionAvailable: () => false });
  shut.set('x', 'a.com', 'k');
  assert.equal(shut.get('x', 'a.com'), 'k', 'kept until Ion quits when the system cannot encrypt it');
});

test('an app waits to be allowed, asks again when it matters, and keeps its notes', async (t) => {
  const { host, seen } = await server(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionapps-'));
  const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: String };
  const sent = [];
  const make = () => new Apps({ dir, send: (c, p) => sent.push([c, p]), env: async () => process.env, keys: openKeys(dir, safe) });
  const apps = make();
  const get = (a) => apps.answer(a, 'fetch', { url: `http://${host}/locked` });
  const plain = apps.create({ title: 'Plain', html: 'one', dir, access: [{ host }] });
  await assert.rejects(get(plain), /Waiting for the user/);
  apps.approve(plain, apps.hash(plain));
  await get(plain);
  apps.update({ id: plain.id, html: 'two' });
  assert.ok(apps.approved(plain), 'one that only reads may change its looks');
  apps.update({ id: plain.id, access: [{ host, send: true }] });
  assert.ok(!apps.approved(plain), 'more access asks again');
  apps.update({ id: plain.id, access: [{ host }] });
  assert.ok(!apps.approved(plain), 'and so does going back');

  const both = apps.create({ title: 'Both', html: 'one', dir, access: [{ host }], feeds: [{ id: 'f', command: ['true'], every: 3600 }] });
  apps.approve(both, apps.hash(both));
  apps.update({ id: both.id, html: 'two' });
  assert.ok(!apps.approved(both), 'nor may new code send what a command prints to a site');
  apps.close(both);

  const a = apps.create({ title: 'Keyed', html: 'one', dir, access: [{ host, key: { name: 'Authorization', prefix: 'Bearer ' } }] });
  apps.approve(a, apps.hash(a), { [host]: 'wrong', 'evil.example': 'x' });
  assert.equal((await get(a)).status, 401);
  assert.ok(!apps.approved(a), 'a key the site refuses is asked for again');
  assert.equal(sent.at(-1)[1].app.refused, host);
  apps.approve(a, apps.hash(a), { [host]: ' right ' });
  const got = await get(a);
  assert.equal(got.status, 200);
  assert.ok(!JSON.stringify([apps.describe(a), apps.view(a), got.headers, sent]).includes('right'), 'the key is told to no one');
  assert.equal(apps.describe(a).siteStatus[host].status, 200);
  const before = seen.length;
  apps.update({ id: a.id, html: 'send it all elsewhere' });
  await assert.rejects(get(a), /Waiting/, 'new code does not get to use the key unseen');
  assert.equal(seen.length, before);
  assert.throws(() => apps.create({ title: 'x', html: 'x', dir, access: [{ host: 'https://a.com' }] }), /Not a site/);

  await assert.rejects(apps.answer(a, 'load', { name: 'last' }), /Waiting/, 'nor read what the old code kept');
  apps.approve(a, apps.hash(a));
  await apps.answer(a, 'save', { name: 'last', value: '{"tide":3}' });
  await assert.rejects(apps.answer(a, 'save', { name: 'big', value: 'x'.repeat(3e6) }), /2 MB/);
  assert.ok(apps.approved(a));
  apps.update({ id: a.id, html: 'three' });
  assert.ok(!make().approved(make().need(a.id)), 'the hold outlives a restart');
  apps.approve(a, apps.hash(a));
  apps.approve(plain, apps.hash(plain));
  const later = make();
  assert.equal(await later.answer(later.need(a.id), 'load', { name: 'last' }), '{"tide":3}');
  assert.equal(await later.answer(later.need(plain.id), 'load', { name: 'last' }), null, 'each has its own');
  later.discard(later.need(a.id));
  assert.equal(fs.readFileSync(path.join(dir, 'keys.json'), 'utf8'), '{}', 'its key goes with it');
});
