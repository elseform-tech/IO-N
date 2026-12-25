// The website: that it is whole, keeps its word on privacy, and carries nothing from anybody's computer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { build, downloads } from '../scripts/site.mjs';

const name = (n) => ({ name: n, browser_download_url: `https://github.com/x/${n}` });
const assets = ['mac-arm64.dmg.blockmap', 'mac-arm64.dmg', 'mac-x64.dmg', 'linux-amd64.deb', 'linux-arm64.deb', 'linux-x86_64.AppImage', 'linux-arm64.AppImage'].map((n) => name(`Ion-1.0.0-${n}`));
const found = async () => new Response(JSON.stringify({ assets }));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ion-site-'));
const to = await build(path.join(dir, 'site'), found);
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const files = fs.readdirSync(to, { recursive: true }).filter((f) => fs.statSync(path.join(to, f)).isFile());
const read = (f) => fs.readFileSync(path.join(to, f), 'utf8');
const text = files.filter((f) => /\.(html|css|mjs|svg)$/.test(f));

test('every link to a file or a place on the page leads somewhere', () => {
  for (const page of ['index.html', 'privacy.html']) {
    const html = read(page);
    for (const [, at] of html.matchAll(/(?:href|src)="([^"]*)"/g)) {
      if (at.startsWith('https://')) continue;
      const [file, place] = at.split('#');
      const target = file === '' ? page : file === './' ? 'index.html' : path.extname(file) ? file : `${file}.html`;
      assert.ok(files.includes(target), `${page} leads to ${at}`);
      if (place) assert.match(read(target), new RegExp(`id="${place}"`), `${page} leads to ${at}`);
    }
  }
  for (const f of files.filter((n) => n.endsWith('.mjs'))) {
    for (const [, at] of read(f).matchAll(/from '(\.[^']+)'/g)) assert.ok(files.includes(path.join(path.dirname(f), at)), `${f} needs ${at}`);
  }
});

test('nothing is loaded from another site', () => {
  for (const f of text) {
    const s = read(f);
    assert.doesNotMatch(s, /<(script|img|iframe|video|link)[^>]+(src|href)="(https?:)?\/\//, f);
    assert.doesNotMatch(s, /(url\(|@import |from |import\(|fetch\()['"]?https?:/, f);
  }
});

test('the apps carry nothing from the computer they were made on', () => {
  for (const f of text) assert.doesNotMatch(read(f), /\/Users\/\w|\/home\/\w|@gmail|"feeds"|"places"/, f);
});

test('downloads lead to the newest files, or to all of them when those cannot be known', async () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /\{\{|undefined/);
  assert.match(html, /x\/Ion-1\.0\.0-mac-arm64\.dmg"/);
  assert.match(html, /x\/Ion-1\.0\.0-linux-arm64\.AppImage"/);
  for (const get of [async () => { throw new Error('offline'); }, async () => new Response('', { status: 403 })]) {
    assert.deepEqual(new Set(Object.values(await downloads(get))), new Set(['https://github.com/elseform-tech/IO-N/releases/latest']));
  }
});

test('the apps on one board are there, all in the colour of that board', () => {
  const hues = ['load', 'quota', 'invaders'].map((n) => read(`apps/board-${n}.html`).match(/--h:(\d+);/)[1]);
  assert.equal(new Set(hues).size, 1);
  assert.match(read('index.html'), new RegExp(`id="board" data-hue="${hues[0]}"`));
});

test('the parts borrowed from Ion are all there', () => {
  const css = read('ion/ion.css');
  for (const part of ['--light', '.face .n', '.t-screen', '.waiting', '.likeness', '@keyframes turn', '@property --h']) assert.ok(css.includes(part), part);
  assert.doesNotMatch(css, /overflow: hidden; user-select: none/, 'the page must be able to scroll');
});
