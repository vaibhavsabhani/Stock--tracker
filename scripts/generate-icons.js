import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Helper to write CRC32 checksum for PNG chunks
function createCRC32Table() {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c;
  }
  return table;
}

const crcTable = createCRC32Table();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcBuf = Buffer.alloc(4);
  const toCrc = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(toCrc), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

const STATUS_DOT_COLORS = {
  open: [16, 225, 110],
  closed: [244, 63, 94],
  pre: [245, 158, 11],
};

function generatePng(size, statusVariant = null) {
  const width = size;
  const height = size;

  // Create RGBA raw image buffer with filter byte per scanline
  const rowSize = width * 4 + 1;
  const rawData = Buffer.alloc(height * rowSize);

  // Background: Deep dark navy/emerald gradient (#0a192f to #0f303f)
  // Draw an ascending financial chart line & Rupee symbol silhouette
  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowSize;
    rawData[rowOffset] = 0; // Filter byte: None

    for (let x = 0; x < width; x++) {
      const pxOffset = rowOffset + 1 + x * 4;

      // Rounded rectangle mask
      const radius = Math.floor(size * 0.22);
      const nx = (x < radius) ? radius - x : (x >= width - radius) ? x - (width - radius - 1) : 0;
      const ny = (y < radius) ? radius - y : (y >= height - radius) ? y - (height - radius - 1) : 0;
      const dist = Math.sqrt(nx * nx + ny * ny);

      if (dist > radius) {
        // Transparent outside rounded corner
        rawData[pxOffset] = 0;
        rawData[pxOffset + 1] = 0;
        rawData[pxOffset + 2] = 0;
        rawData[pxOffset + 3] = 0;
        continue;
      }

      // Normalized coordinates [0, 1]
      const u = x / (width - 1);
      const v = y / (height - 1);

      // Base background gradient: Dark slate blue (#0d1322) to Deep cyan-teal (#062a30)
      let r = Math.round(13 * (1 - v) + 6 * v);
      let g = Math.round(19 * (1 - v) + 42 * v);
      let b = Math.round(34 * (1 - v) + 48 * v);
      let a = 255;

      // Border highlight (subtle glow)
      if (x === 0 || x === width - 1 || y === 0 || y === height - 1 || dist > radius - 1.5) {
        r = Math.min(255, r + 40);
        g = Math.min(255, g + 80);
        b = Math.min(255, b + 90);
      }

      // Draw upward financial line / mountain area (emerald green: #10b981)
      // Line formula: y = height * (0.75 - 0.5 * u + 0.1 * Math.sin(u * Math.PI * 2))
      const chartY = height * (0.75 - 0.5 * u + 0.08 * Math.sin(u * Math.PI * 2.5));
      const lineDist = Math.abs(y - chartY);

      // Chart area fill below line
      if (y > chartY) {
        const fillIntensity = Math.max(0, 1 - (y - chartY) / (height * 0.5));
        r = Math.round(r * (1 - fillIntensity * 0.6) + 16 * fillIntensity * 0.6);
        g = Math.round(g * (1 - fillIntensity * 0.6) + 185 * fillIntensity * 0.6);
        b = Math.round(b * (1 - fillIntensity * 0.6) + 129 * fillIntensity * 0.6);
      }

      // Chart stroke line
      if (lineDist < Math.max(1.2, size * 0.04)) {
        r = 16;
        g = 225;
        b = 150;
      }

      // Rupee symbol or market status indicator dot
      if (statusVariant && STATUS_DOT_COLORS[statusVariant]) {
        const dotX = width * 0.74;
        const dotY = height * 0.74;
        const dotDist = Math.hypot(x - dotX, y - dotY);
        const dotRadius = Math.max(2.2, size * 0.16);
        const ringRadius = dotRadius + Math.max(1, size * 0.06);
        if (dotDist <= dotRadius) {
          [r, g, b] = STATUS_DOT_COLORS[statusVariant];
          a = 255;
        } else if (dotDist <= ringRadius) {
          r = 10;
          g = 14;
          b = 23;
          a = 255;
        }
      } else if (size >= 32) {
        // Draw an Indian Rupee '₹' or Bullish marker dot at the top right of the curve
        const dotX = width * 0.82;
        const dotY = height * 0.28;
        const dotDist = Math.hypot(x - dotX, y - dotY);
        if (dotDist <= size * 0.08) {
          r = 52;
          g = 211;
          b = 153;
        } else if (dotDist <= size * 0.12) {
          r = 16;
          g = 185;
          b = 129;
          a = 180;
        }
      }

      rawData[pxOffset] = r;
      rawData[pxOffset + 1] = g;
      rawData[pxOffset + 2] = b;
      rawData[pxOffset + 3] = a;
    }
  }

  // Deflate compressed data
  const compressed = zlib.deflateSync(rawData);

  // PNG Header
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR chunk
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // Bit depth: 8
  ihdrData[9] = 6; // Color type: RGBA (6)
  ihdrData[10] = 0; // Compression: Deflate
  ihdrData[11] = 0; // Filter: 0
  ihdrData[12] = 0; // Interlace: 0
  const ihdrChunk = createChunk('IHDR', ihdrData);

  // IDAT chunk
  const idatChunk = createChunk('IDAT', compressed);

  // IEND chunk
  const iendChunk = createChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

const iconsDir = path.join(__dirname, '..', 'icons');
if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true });
}

const sizes = [16, 32, 48, 128];
const variants = [null, 'open', 'closed', 'pre'];

for (const variant of variants) {
  for (const size of sizes) {
    const pngBuffer = generatePng(size, variant);
    const name = variant ? `icon-${variant}-${size}.png` : `icon-${size}.png`;
    const outPath = path.join(iconsDir, name);
    fs.writeFileSync(outPath, pngBuffer);
    console.log(`Generated ${outPath} (${size}x${size}, ${pngBuffer.length} bytes)`);
  }
}

console.log('All extension icons successfully generated!');
