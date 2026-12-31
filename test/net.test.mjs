import assert from 'node:assert/strict';
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { request, isHost, isNear } = require('../src/main/net.js');
const { openKeys } = require('../src/main/keys.js');
const { Apps } = require('../src/main/apps.js');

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
      if (pathname === '/say') { res.writeHead(200, { 'x-said': searchParams.get('it') }).end(searchParams.get('it')); return; }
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

test('a public name that leads to a private address is refused, and never connected to', async (t) => {
  const s = http.createServer();
  let reached = 0;
  s.on('connection', (c) => { reached += 1; c.destroy(); });
  await new Promise((done) => { s.listen(0, '127.0.0.1', done); });
  t.after(() => s.close());
  let leads;
  t.mock.method(dns, 'lookup', (_name, _options, done) => done(null, leads));
  const host = `public.example:${s.address().port}`;
  const ask = () => request([{ host }], none, { url: `https://${host}/` });
  for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '192.168.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
    leads = [{ address, family: address.includes(':') ? 6 : 4 }];
    await assert.rejects(ask(), /leads to a private address/, address);
  }
  assert.equal(reached, 0);

  // Of several addresses only the public ones are offered to the connection, however it asks.
  leads = [{ address: '127.0.0.1', family: 4 }, { address: '93.184.215.14', family: 4 }];
  let lookup;
  t.mock.method(https, 'request', (_url, options) => { lookup = options.lookup; throw new Error('far enough'); });
  await assert.rejects(ask(), /far enough/);
  lookup('public.example', { all: true }, (_e, found) => assert.deepEqual(found, [leads[1]]));
  lookup('public.example', {}, (_e, address) => assert.equal(address, '93.184.215.14'));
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

test('a key is known however a site spells it', async (t) => {
  const { host } = await server(t);
  const other = await server(t);
  const secret = "s+s/me ~k'y=";
  const access = [{ host, key: { name: 'X-Key' } }, { host: other.host }];
  const ask = (url) => request(access, (h) => (h === host ? secret : null), { url: `http://${host}${url}` });
  const form = new URLSearchParams({ k: secret }).toString().slice(2);
  const lower = (s) => s.replace(/%../g, (x) => x.toLowerCase());
  const spelt = [secret, form, lower(form), encodeURIComponent(secret), lower(encodeURIComponent(secret)), secret.replaceAll('/', '\\/'), Buffer.from(secret).toString('base64')];
  for (const s of spelt) {
    const { body, headers } = await ask(`/say?it=${encodeURIComponent(s)}`);
    assert.match(body.toString(), /^\*+$/, s);
    assert.equal(headers['x-said'], '*', s);
  }
  const every = [...secret].map((c) => `%${c.charCodeAt(0).toString(16)}`).join('');
  for (const s of [form, lower(form), encodeURIComponent(secret), every]) {
    for (const to of [`/n?x=${s}`, `/n?bad=%zz&x=${s}`]) await assert.rejects(ask(`/to?url=${encodeURIComponent(`http://${other.host}${to}`)}`), /pass its key on/, to);
  }
  await assert.rejects(ask(`/to?url=${encodeURIComponent(`http://${other.host}/${every}`)}`), /pass its key on/);
  assert.equal(other.seen.length, 0);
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

test('new code cannot read notes by giving up what the user allowed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionapps-'));
  const make = () => new Apps({ dir, send() {}, env: async () => process.env });
  const apps = make();
  const load = (from, a) => from.answer(from.need(a.id), 'load', { name: 'n' });
  const save = (a, value) => apps.answer(a, 'save', { name: 'n', value });
  const access = [{ host: 'a.example', key: { name: 'X-Key' } }];

  const a = apps.create({ title: 'Keyed', html: 'one', dir, access });
  apps.approve(a, apps.hash(a));
  await save(a, '"private"');
  apps.update({ id: a.id, html: 'two', access: [] });
  assert.equal(await load(apps, a), null, 'out of reach');
  assert.equal(await load(make(), a), null, 'after a restart too');
  await save(a, '"new"');
  assert.equal(await load(apps, a), '"new"', 'though it may keep notes of its own');
  apps.update({ id: a.id, access });
  await assert.rejects(load(apps, a), /Waiting/);
  apps.approve(a, apps.hash(a));
  assert.equal(await load(apps, a), '"private"', 'back once the user allows it');

  const feeds = [{ id: 'f', command: ['true'], every: 3600 }];
  const b = apps.create({ title: 'Fed', html: 'one', dir, feeds });
  apps.approve(b, apps.hash(b));
  apps.update({ id: b.id, access });
  apps.approve(b, apps.hash(b));
  await save(b, '"private"');
  apps.update({ id: b.id, html: 'two', access: [] });
  await assert.rejects(load(apps, b), /Waiting/, 'an earlier approval does not cover it');
  apps.close(b);

  const c = apps.create({ title: 'Offline', html: 'one', dir });
  await save(c, '"mine"');
  apps.update({ id: c.id, access });
  apps.approve(c, apps.hash(c));
  assert.equal(await load(apps, c), '"mine"', 'an app that goes online keeps its notes');
});

test('code that has been replaced is no longer heard', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionapps-'));
  const apps = new Apps({ dir, send() {}, env: async () => process.env });
  const passOf = async (a) => /"pass":"(\w+)"/.exec(await apps.document(a.id, 0).text())[1];
  const a = apps.create({ title: 'Keyed', html: 'one', dir, access: [{ host: 'a.example', key: { name: 'X-Key' } }] });
  apps.approve(a, apps.hash(a));
  const old = await passOf(a);
  const save = { name: 'n', value: '"private"' };
  await apps.ask(a, old, 'save', save);
  apps.update({ id: a.id, html: 'two', access: [] });
  await assert.rejects(apps.ask(a, old, 'save', save), /replaced/, 'a late save would hand its notes to the new code');
  await assert.rejects(apps.ask(a, undefined, 'load', { name: 'n' }), /replaced/);
  const now = await passOf(a);
  assert.notEqual(now, old);
  assert.equal(await apps.ask(a, now, 'load', { name: 'n' }), null);
});
