const fs = require('fs');
const zlib = require('zlib');

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      table[i] = c >>> 0;
    }
    crc32.table = table;
  }
  let crc = 0 ^ (-1);
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ (-1)) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data ? data.length : 0, 0);
  const t = Buffer.from(type, 'ascii');
  const d = data || Buffer.alloc(0);
  const crc = Buffer.alloc(4);
  const crcVal = crc32(Buffer.concat([t, d]));
  crc.writeUInt32BE(crcVal, 0);
  return Buffer.concat([len, t, d, crc]);
}

function createPng(path, size, color) {
  const width = size;
  const height = size;
  const header = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  // prepare raw RGBA data with no filtering per row
  const rowBytes = width * 4;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (rowBytes + 1);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      raw[px] = color[0];
      raw[px+1] = color[1];
      raw[px+2] = color[2];
      raw[px+3] = color[3];
    }
  }
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    header,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
  // ensure directory exists
  const dir = require('path').dirname(path);
  try { require('fs').mkdirSync(dir, { recursive: true }); } catch (e) {}
  fs.writeFileSync(path, png);
}

// Colors: background dark, foreground light Y symbol center
function generateIcons() {
  // background color
  const bg = [11,18,32,255];
  // yellow for Y
  const ycol = [147,197,253,255];

  const base = require('path').resolve(__dirname, '..', 'icons');
  createPng(require('path').join(base, 'icon16.png'), 16, bg);
  createPng(require('path').join(base, 'icon19.png'), 19, bg);
  createPng(require('path').join(base, 'icon32.png'), 32, bg);
  createPng(require('path').join(base, 'icon38.png'), 38, bg);
  createPng(require('path').join(base, 'icon48.png'), 48, bg);
  createPng(require('path').join(base, 'icon128.png'), 128, bg);
  console.log('Wrote PNG files');
}

generateIcons();
