// Writes the app icon's placeholder: a plain gray square, 1024 px, no artwork.
// The real icon is a Blender job (CLAUDE.md, "Visuals"; docs/ASSETS.md row
// "app-icon"). Then: npx tauri icon <png> -o src-tauri/icons
//
//   node scripts/placeholder-icon.ts <out.png>

import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const size = 1024;
const gray = [0x9c, 0xa3, 0xaf, 0xff]; // RGBA

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const header = Buffer.alloc(13);
header.writeUInt32BE(size, 0);
header.writeUInt32BE(size, 4);
header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
const row = Buffer.from([0, ...Array.from({ length: size }, () => gray).flat()]);
const pixels = Buffer.concat(Array.from({ length: size }, () => row));

writeFileSync(
  process.argv[2] ?? 'app-icon-placeholder.png',
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]),
);
