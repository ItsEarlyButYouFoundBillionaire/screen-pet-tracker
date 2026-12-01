// Generates assets/tray.png — a 20x20 golden circle with darker mane ring,
// used as the Linux/Windows tray icon. Run: node scripts/gen-tray.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const W = 20, H = 20;
const px = Buffer.alloc(W * H * 4);

function set(x, y, r, g, b, a) {
  const i = (y * W + x) * 4;
  px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a;
}

const cx = (W - 1) / 2, cy = (H - 1) / 2;
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - cx, y - cy);
    if (d <= 6.2) set(x, y, 255, 200, 61, 255);        // golden face
    else if (d <= 9.2) set(x, y, 181, 101, 29, 255);   // mane ring
    else set(x, y, 0, 0, 0, 0);
  }
}
// eyes
set(8, 8, 36, 21, 9, 255); set(11, 8, 36, 21, 9, 255);
set(8, 9, 36, 21, 9, 255); set(11, 9, 36, 21, 9, 255);
// nose
set(9, 11, 74, 44, 26, 255); set(10, 11, 74, 44, 26, 255);

// ---- minimal PNG encoder ----
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 4)] = 0; // filter: none
  px.copy(raw, y * (1 + W * 4) + 1, y * W * 4, (y + 1) * W * 4);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(__dirname, '..', 'assets', 'tray.png');
fs.writeFileSync(out, png);
console.log('wrote', out, png.length, 'bytes');
