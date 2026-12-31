import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pack } from './pack.mjs';
import { copyWithUnmarkedIcons } from './real-icons.mjs';

const source = fileURLToPath(new URL('../extension', import.meta.url));
const work = mkdtempSync(path.join(os.tmpdir(), 'bwork-pack.'));
after(() => rmSync(work, { recursive: true, force: true }));
let made = 0;
const extension = (edit = () => {}) => {
  const dir = copyWithUnmarkedIcons(source, path.join(work, `e${++made}`));
  edit(dir);
  return dir;
};
const manifestWith = (change) => extension((dir) => {
  const file = path.join(dir, 'manifest.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file)), ...change }));
});

test('the zip holds the extension as it is, less the key', () => {
  const dir = extension();
  const file = path.join(work, 'x.zip');
  writeFileSync(file, pack(dir).data);
  execFileSync('unzip', ['-tq', file]);
  const out = path.join(work, 'out');
  execFileSync('unzip', ['-q', file, '-d', out]);
  assert.deepEqual(readdirSync(out).sort(), readdirSync(source).sort());
  for (const name of readdirSync(out).filter((n) => n !== 'manifest.json')) assert.deepEqual(readFileSync(path.join(out, name)), readFileSync(path.join(dir, name)), name);
  const { key, ...rest } = JSON.parse(readFileSync(path.join(source, 'manifest.json')));
  assert.ok(key);
  assert.deepEqual(JSON.parse(readFileSync(path.join(out, 'manifest.json'))), rest);
});

test('the same files give the same zip, whenever they were written', () => {
  const later = extension((dir) => { for (const name of readdirSync(dir)) utimesSync(path.join(dir, name), 2e9, 2e9); });
  assert.equal(pack(extension()).sha256, pack(later).sha256);
});

test('the placeholder icon is refused', () => {
  const marked = readdirSync(source).filter((n) => n.endsWith('.png')).filter((n) => readFileSync(path.join(source, n)).includes('bwork placeholder icon'));
  if (marked.length) assert.throws(() => pack(source), /is still the placeholder/);
  assert.throws(() => pack(extension((dir) => { const f = path.join(dir, 'icon-128.png'); writeFileSync(f, Buffer.concat([readFileSync(f), Buffer.from('bwork placeholder icon')])); })), /icon-128\.png is still the placeholder/);
});

test('an icon of the wrong size is refused', () => {
  assert.throws(() => pack(extension((dir) => writeFileSync(path.join(dir, 'icon-128.png'), readFileSync(path.join(dir, 'icon-48.png'))))), /icon-128\.png is not 128x128/);
});

test('a file nobody uses, a stray file and a missing one are refused', () => {
  assert.throws(() => pack(extension((dir) => writeFileSync(path.join(dir, 'spare.js'), ''))), /nothing uses spare\.js/);
  assert.throws(() => pack(extension((dir) => writeFileSync(path.join(dir, '.DS_Store'), ''))), /not part of the extension: \.DS_Store/);
  assert.throws(() => pack(extension((dir) => rmSync(path.join(dir, 'upload.js')))), /upload\.js is named but missing/);
});

test('a version other than bwork\'s and a lost key are refused', () => {
  assert.throws(() => pack(manifestWith({ version: '9.9.9' })), /the extension is 9\.9\.9/);
  assert.throws(() => pack(manifestWith({ key: undefined })), /has lost its key/);
});
