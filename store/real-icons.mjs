import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const withoutText = (png) => {
  const parts = [png.subarray(0, 8)];
  for (let at = 8; at < png.length;) {
    const end = at + 12 + png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) !== 'tEXt') parts.push(png.subarray(at, end));
    at = end;
  }
  return Buffer.concat(parts);
};

export function copyWithUnmarkedIcons(extension, to) {
  cpSync(extension, to, { recursive: true });
  for (const size of [16, 32, 48, 128]) {
    const file = path.join(to, `icon-${size}.png`);
    writeFileSync(file, withoutText(readFileSync(file)));
  }
  return to;
}
