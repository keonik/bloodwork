import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = /^[a-z0-9-]+\.(js|html|json|png)$/;
const PLACEHOLDER = 'bwork placeholder icon';
const MIDNIGHT = 0;
const NEW_YEAR_1980 = 0x21;

const zip = (files) => {
  const bodies = [];
  const index = [];
  let at = 0;
  for (const [name, data] of files) {
    const meta = Buffer.alloc(26);
    meta.writeUInt16LE(20, 0);
    meta.writeUInt16LE(MIDNIGHT, 6);
    meta.writeUInt16LE(NEW_YEAR_1980, 8);
    meta.writeUInt32LE(crc32(data), 10);
    meta.writeUInt32LE(data.length, 14);
    meta.writeUInt32LE(data.length, 18);
    meta.writeUInt16LE(name.length, 22);
    bodies.push(Buffer.from('PK\x03\x04', 'latin1'), meta, Buffer.from(name), data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), meta, tail, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...bodies, directory, end]);
};

const wrongIcon = (data, size) => {
  if (data.subarray(1, 4).toString('latin1') !== 'PNG') return 'is not a PNG';
  if (data.includes(PLACEHOLDER)) return 'is still the placeholder';
  if (data.readUInt32BE(16) !== size || data.readUInt32BE(20) !== size) return `is not ${size}x${size}`;
  return '';
};

export function pack(extension = path.join(repo, 'extension')) {
  const names = readdirSync(extension).sort();
  const odd = names.filter((name) => !FILE.test(name));
  if (odd.length) throw new Error(`not part of the extension: ${odd.join(', ')}`);
  const read = (name) => {
    if (!names.includes(name)) throw new Error(`${name} is named but missing`);
    return readFileSync(path.join(extension, name));
  };
  const { key, ...manifest } = JSON.parse(read('manifest.json'));
  if (!key) throw new Error('extension/manifest.json has lost its key, which the unpacked copy needs');
  const version = readFileSync(path.join(repo, 'src/name.blood'), 'utf8').match(/^pub const VERSION: str = "(.*)"$/m)[1];
  if (manifest.version !== version) throw new Error(`the extension is ${manifest.version} but bwork is ${version}`);
  const worker = manifest.background.service_worker;
  const scripts = [...read(worker).toString().matchAll(/importScripts\((.*?)\)/g)].flatMap((m) => [...m[1].matchAll(/'(.*?)'/g)].map((x) => x[1]));
  const popup = manifest.action.default_popup;
  const inPopup = [...read(popup).toString().matchAll(/<script src="(.*?)"/g)].map((m) => m[1]);
  const icons = Object.entries(manifest.icons);
  for (const [size, name] of icons) {
    const why = wrongIcon(read(name), Number(size));
    if (why) throw new Error(`${name} ${why}`);
  }
  if (!manifest.icons[128]) throw new Error('the store needs a 128x128 icon');
  const used = ['manifest.json', worker, ...scripts, popup, ...inPopup, ...icons.map(([, name]) => name), ...Object.values(manifest.action.default_icon)];
  used.forEach(read);
  const unused = names.filter((name) => !used.includes(name));
  if (unused.length) throw new Error(`nothing uses ${unused.join(', ')}`);
  const data = zip(names.map((name) => [name, name === 'manifest.json' ? Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`) : read(name)]));
  return { data, version, sha256: createHash('sha256').update(data).digest('hex') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { data, version, sha256 } = pack();
    const out = path.join(repo, 'build', `bloodwork-bridge-${version}.zip`);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, data);
    const known = /^pub const STORE_ID: str = "[a-p]{32}"$/m.test(readFileSync(path.join(repo, 'src/bridge.blood'), 'utf8'));
    console.log(`${out}\nsha256 ${sha256}`);
    if (!known) console.log('STORE_ID in src/bridge.blood is empty: this zip is for the first draft upload only, do not submit it for review yet');
  } catch (e) {
    console.error(`not packed: ${e.message}`);
    process.exit(1);
  }
}
