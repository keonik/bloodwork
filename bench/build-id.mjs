import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const at = (name) => new URL(`../extension/${name}`, import.meta.url);
const stamp = /^const BUILD = '[0-9a-f]{8}';$/m;
export const buildId = () => {
  const hash = createHash('sha256');
  for (const name of ['manifest.json', 'background.js', 'guard.js', 'upload.js', 'popup.html', 'popup.js']) hash.update(readFileSync(at(name), 'utf8').replace(stamp, ''));
  return hash.digest('hex').slice(0, 8);
};
export const stamped = () => readFileSync(at('background.js'), 'utf8').match(stamp)?.[0].slice(-10, -2);

if (process.argv[1]?.endsWith('build-id.mjs')) {
  writeFileSync(at('background.js'), readFileSync(at('background.js'), 'utf8').replace(stamp, `const BUILD = '${buildId()}';`));
  console.log(buildId());
}
