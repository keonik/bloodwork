import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const at = (name) => new URL(`../extension/${name}`, import.meta.url);
const names = new URL('../src/name.blood', import.meta.url);
const known = /^pub const EXTENSION_BUILD: str = "[0-9a-f]{8}"$/m;
const stamp = /^const BUILD = '[0-9a-f]{8}';$/m;
export const look = () => {
  const source = readFileSync(new URL('../src/agent.blood', import.meta.url), 'utf8');
  const raw = (name) => source.match(new RegExp(`priv const ${name}: str = r##"([\\s\\S]*?)"##`))[1];
  return `const LOOK = ${JSON.stringify(raw('LOOK_JS'))};\nconst SETTLE = ${JSON.stringify(raw('SETTLE_JS'))};\nconst MANY = ${JSON.stringify(raw('MANY_JS'))};\n`;
};
export const buildId = () => {
  const hash = createHash('sha256');
  for (const name of ['manifest.json', 'background.js', 'guard.js', 'upload.js', 'look.js', 'popup.html', 'popup.js']) hash.update(readFileSync(at(name), 'utf8').replace(stamp, ''));
  return hash.digest('hex').slice(0, 8);
};
export const stamped = () => readFileSync(at('background.js'), 'utf8').match(stamp)?.[0].slice(-10, -2);

if (process.argv[1]?.endsWith('build-id.mjs')) {
  writeFileSync(at('look.js'), look());
  writeFileSync(at('background.js'), readFileSync(at('background.js'), 'utf8').replace(stamp, `const BUILD = '${buildId()}';`));
  writeFileSync(names, readFileSync(names, 'utf8').replace(known, `pub const EXTENSION_BUILD: str = "${buildId()}"`));
  console.log(buildId());
}
