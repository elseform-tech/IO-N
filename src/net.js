// Requests an Ion app makes. The app itself has no network: Ion makes them for it, to the sites the user allowed,
// and adds the key for a site on the way out, so neither the app nor the agent that wrote it ever has it.
const dns = require('node:dns');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { unescape } = require('node:querystring'); // unlike decodeURIComponent, never throws
const zlib = require('node:zlib');

const MOST = 10 * 1024 * 1024;
const PATIENCE = 30_000;
const READS = new Set(['GET', 'HEAD']);
const SENDS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// Set by Ion or by the connection. A key's own header is refused as well.
const OURS = /^(host|connection|content-length|transfer-encoding|accept-encoding|cookie|origin|referer|upgrade|te|trailer|keep-alive|expect|proxy-.*|sec-.*|x-(http-)?method(-override)?)$/i;

const home = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]]) home.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10]]) home.addSubnet(a, n, 'ipv6');
/** Whether an address is this computer or something on its own network. */
function near(ip) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  return v4 || net.isIPv4(ip) ? home.check(v4 ?? ip, 'ipv4') : home.check(ip, 'ipv6');
}
const bare = (host) => new URL(`http://${host}`).hostname.replace(/^\[|\]$/g, '');
/** Sites named as being nearby, which may use plain http. The user reads the name before allowing it. */
const isNear = (host) => { const h = bare(host); return h === 'localhost' || h.endsWith('.local') || (net.isIP(h) !== 0 && near(h)); };

/** Whether a site is written the one way it will be shown and compared. */
function isHost(host) {
  try { return typeof host === 'string' && host.length < 254 && /^[a-z0-9.:[\]-]+$/.test(host) && new URL(`https://${host}`).host === host && (host.includes('.') || isNear(host)); } catch { return false; }
}

// A public name must lead somewhere public, or it could be pointed at this computer after it was allowed.
const lookup = (name, options, done) => dns.lookup(name, { ...options, all: true }, (err, found) => {
  if (err) { done(err); return; }
  const fine = found.filter((f) => !near(f.address));
  if (!fine.length) { done(new Error(`${name} leads to a private address`)); return; }
  if (options.all) done(null, fine); else done(null, fine[0].address, fine[0].family);
});

function once(url, { method, headers, body, signal }) {
  const local = isNear(url.host);
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'http:' ? http : https).request(url, { method, headers: { 'user-agent': 'Mozilla/5.0', ...headers, 'accept-encoding': 'gzip, deflate, br' }, signal, ...(local ? {} : { lookup }) }, (res) => {
      const packed = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[(res.headers['content-encoding'] ?? '').toLowerCase()];
      const out = packed && method !== 'HEAD' ? res.pipe(packed()) : res;
      const parts = [];
      let size = 0;
      const stop = (e) => { req.destroy(); reject(e); };
      out.on('data', (d) => { size += d.length; if (size > MOST) stop(new Error('The answer is larger than 10 MB')); else parts.push(d); });
      out.on('error', stop);
      res.on('error', stop);
      out.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

// A site may repeat a key in its answer. It is blotted out, byte for byte, before the app sees it.
function forms(secret) {
  const inUrl = [encodeURIComponent(secret), new URLSearchParams({ k: secret }).toString().slice(2)];
  const inJson = JSON.stringify(secret).slice(1, -1);
  const lower = inUrl.map((s) => s.replace(/%../g, (x) => x.toLowerCase()));
  return [...new Set([secret, ...inUrl, ...lower, inJson, inJson.replaceAll('/', '\\/'), Buffer.from(secret).toString('base64')])].filter((s) => s.length > 3);
}
/** Whether an address holds a key, however it is escaped. */
function holds(url, secret) {
  const ways = [url.href, unescape(url.href), unescape(url.href.replaceAll('+', ' '))];
  return forms(secret).some((f) => ways.some((w) => w.includes(f)));
}
function blot(res, secret) {
  const body = Buffer.from(res.body);
  let headers = JSON.stringify(res.headers);
  for (const form of forms(secret)) {
    for (let i = body.indexOf(form); i >= 0; i = body.indexOf(form, i + 1)) body.fill('*', i, i + Buffer.byteLength(form));
    headers = headers.replaceAll(JSON.stringify(form).slice(1, -1), '*');
  }
  return { ...res, headers: JSON.parse(headers), body };
}

/**
 * access: the sites this app may reach, [{ host, send, key }]. keyFor: the user's key for a site, or null.
 * Resolves to { status, headers, body }, whatever the status; rejects when it was not allowed or got no answer.
 */
async function request(access, keyFor, { url: asked, method = 'GET', headers = {}, body }) {
  let url;
  try { url = new URL(asked); } catch { throw new Error(`Not a full address: ${String(asked).slice(0, 100)}`); }
  let how = String(method).toUpperCase();
  if (!READS.has(how) && !SENDS.has(how)) throw new Error(`Method not supported: ${how.slice(0, 20)}`);
  if (body !== undefined && body !== null && typeof body !== 'string') throw new Error('The body must be text');
  if (READS.has(how) && body) throw new Error(`${how} cannot have a body`);
  let content = body || undefined;
  if (content && Buffer.byteLength(content) > MOST) throw new Error('The body is larger than 10 MB');
  const signal = AbortSignal.timeout(PATIENCE);
  const used = new Set();
  for (let hop = 0; hop < 6; hop += 1) {
    const site = access.find((s) => s.host === url.host);
    if (!site) throw new Error(`${url.host} is not in this app's access list`);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isNear(url.host))) throw new Error(`${url.host} must be reached over https`);
    if (SENDS.has(how) && !site.send) throw new Error(`This app may only read from ${url.host}`);
    if (url.username || url.password) throw new Error('An address cannot hold a password');
    const { key } = site;
    const sent = {};
    for (const [k, v] of Object.entries(headers ?? {})) if (!OURS.test(k) && k.toLowerCase() !== key?.name.toLowerCase()) sent[k] = String(v);
    const to = new URL(url);
    to.hash = '';
    if (key) {
      const secret = keyFor(site.host);
      if (secret) used.add(secret);
      if (secret && key.in === 'query') to.searchParams.set(key.name, secret);
      else if (secret) sent[key.name] = `${key.prefix ?? ''}${secret}`;
    }
    if (content) sent['content-length'] = Buffer.byteLength(content);
    let res;
    try { res = await once(to, { method: how, headers: sent, body: content, signal }); } catch (e) {
      throw new Error(signal.aborted ? `${url.host} did not answer in time` : `Could not reach ${url.host}: ${e.code ?? e.message}`);
    }
    const next = [301, 302, 303, 307, 308].includes(res.status) && res.headers.location;
    if (!next) return [...used].reduce(blot, res);
    try { url = new URL(next, url); } catch { throw new Error(`${site.host} sent it to an address that makes no sense`); }
    if (url.host !== site.host) { // the key stays behind, even if the site put it in the new address
      if (key) url.searchParams.delete(key.name);
      if ([...used].some((s) => holds(url, s))) throw new Error(`${site.host} tried to pass its key on to ${url.host}`);
    }
    if (res.status === 303 || (res.status < 303 && how === 'POST')) { how = how === 'HEAD' ? 'HEAD' : 'GET'; content = undefined; }
  }
  throw new Error('Too many redirects');
}

module.exports = { request, isHost, isNear };
