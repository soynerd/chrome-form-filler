import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZES = [16, 32, 48, 96, 128];
const OUT_DIR = path.resolve(process.cwd(), 'public', 'icon');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function roundedRectSdf(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - hw + r;
  const dy = Math.abs(y - cy) - hh + r;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function blendPixel(buf, idx, r, g, b, a) {
  const srcA = clamp(a, 0, 1);
  if (srcA <= 0) return;
  const dstA = buf[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
  buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
  buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = Math.max(1 / size, 0.015);
  const sub = size <= 32 ? 2 : 1;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;
      const samples = sub * sub;

      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const u = (x + (sx + 0.5) / sub) / size;
          const v = (y + (sy + 0.5) / sub) / size;
          const tmp = Buffer.alloc(4);

          // Rounded square badge with indigo -> deep teal gradient
          const dBg = roundedRectSdf(u, v, 0.5, 0.5, 0.44, 0.44, 0.22);
          const bgAlpha = clamp(0.5 - dBg / aa, 0, 1);
          if (bgAlpha > 0) {
            const t = clamp(u * 0.6 + v * 0.6 - 0.1, 0, 1);
            const r = Math.round(37 + (15 - 37) * t);
            const g = Math.round(99 + (118 - 99) * t);
            const b = Math.round(235 + (110 - 235) * t);
            blendPixel(tmp, 0, r, g, b, bgAlpha);
          }

          // Top subtle gloss highlight
          if (bgAlpha > 0 && v < 0.45) {
            const gloss = (1 - v / 0.45) * 0.14 * bgAlpha;
            blendPixel(tmp, 0, 255, 255, 255, gloss);
          }

          // Three clean horizontal form bars
          const bar1 = roundedRectSdf(u, v, 0.43, 0.31, 0.21, 0.042, 0.042);
          const bar2 = roundedRectSdf(u, v, 0.40, 0.48, 0.18, 0.042, 0.042);
          const bar3 = roundedRectSdf(u, v, 0.35, 0.65, 0.13, 0.042, 0.042);

          blendPixel(tmp, 0, 241, 245, 249, clamp(0.5 - bar1 / aa, 0, 1) * 0.96);
          blendPixel(tmp, 0, 224, 242, 254, clamp(0.5 - bar2 / aa, 0, 1) * 0.9);
          blendPixel(tmp, 0, 186, 230, 253, clamp(0.5 - bar3 / aa, 0, 1) * 0.85);

          // Bottom-right circular emerald check badge
          const dc = Math.hypot(u - 0.69, v - 0.67) - 0.175;
          const border = clamp(0.5 - (dc - 0.025) / aa, 0, 1);
          blendPixel(tmp, 0, 15, 23, 42, border * 0.22);
          const circle = clamp(0.5 - dc / aa, 0, 1);
          blendPixel(tmp, 0, 255, 255, 255, circle);

          const inner = Math.hypot(u - 0.69, v - 0.67) - 0.14;
          blendPixel(tmp, 0, 16, 185, 129, clamp(0.5 - inner / aa, 0, 1));

          // Checkmark stroke inside badge
          const ck1 = distToSegment(u, v, 0.625, 0.672, 0.672, 0.718);
          const ck2 = distToSegment(u, v, 0.672, 0.718, 0.76, 0.622);
          const ck = Math.min(ck1, ck2) - 0.026;
          blendPixel(tmp, 0, 255, 255, 255, clamp(0.5 - ck / aa, 0, 1));

          const a = tmp[3] / 255;
          accR += tmp[0] * a;
          accG += tmp[1] * a;
          accB += tmp[2] * a;
          accA += a;
        }
      }

      const idx = (y * size + x) * 4;
      if (accA > 0) {
        rgba[idx] = Math.round(accR / accA);
        rgba[idx + 1] = Math.round(accG / accA);
        rgba[idx + 2] = Math.round(accB / accA);
        rgba[idx + 3] = Math.round((accA / samples) * 255);
      }
    }
  }

  return encodePng(size, size, rgba);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  fs.writeFileSync(path.join(OUT_DIR, `${size}.png`), png);
}
console.log(`Generated icons: ${SIZES.map((s) => `${s}.png`).join(', ')}`);
