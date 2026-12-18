// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// Tiled raster images (BEGIN TILE ARRAY, BITONAL TILE, TILE): decoding of the compression types.

import { CgmError } from './binary.ts';
import { BitReader, chunk, png } from './raster.ts';
import { concat, inflate } from './zlib.ts';
import { CCITTFaxDecoder } from './vendor/ccitt.js';

/** Compression types (ISO/IEC 8632-1 and the ISO register of graphical items). */
export const COMPRESSION: Record<number, string> = {
  0: 'null background', 1: 'null foreground', 2: 'T.6', 3: 'T.4 one-dimensional', 4: 'T.4 two-dimensional',
  5: 'bitmap', 6: 'run length', 7: 'baseline JPEG', 8: 'LZW', 9: 'PNG',
};

/** BEGIN TILE ARRAY. */
export type TileArray = {
  position: [number, number];
  /** 0, 90, 180, 270 degrees */
  pathDirection: number;
  /** 90 or 270 degrees from the path direction */
  lineDirection: number;
  tilesPath: number;
  tilesLine: number;
  cellsPath: number;
  cellsLine: number;
  /** cells per VDC unit (ISO/IEC 8632-1 7.2.16) */
  cellSizePath: number;
  cellSizeLine: number;
  offsetPath: number;
  offsetLine: number;
  imagePath: number;
  imageLine: number;
};

/**
 * The row padding indicator (ISO/IEC 8632-1 7.6.28): n > 0 pads each row with cells of value 0 to a multiple of n cells
 * before compression; the rows hold `cols` cells with image content.
 */
const paddedWidth = (cols: number, padding: number): number => (padding > 0 ? Math.ceil(cols / padding) * padding : cols);

/**
 * The cells of a tile: `next` gives one cell value after another (rows of the padded width, without alignment);
 * the padding cells are dropped.
 */
function grid<T>(cols: number, lines: number, padding: number, next: () => T, out: { [i: number]: T }) {
  const w = paddedWidth(cols, padding);
  for (let y = 0; y < lines; y++) {
    for (let x = 0; x < w; x++) {
      const v = next();
      if (x < cols) out[y * cols + x] = v;
    }
  }
}

/** Run length: packets of a count (`countBits`, from the method-specific parameters) and a cell value, over the whole tile. */
function runs<T>(br: BitReader, countBits: number, value: () => T, fill: T): () => T {
  let left = 0;
  let v = fill;
  return () => {
    while (left <= 0) {
      if (br.byte >= br.data.length) return fill;
      left = br.read(countBits);
      v = value();
    }
    left--;
    return v;
  };
}

/**
 * The cells of a bitonal tile, one byte (0 background, 1 foreground) per cell, rows in line direction.
 * Compression types 0 to 6; undefined for others.
 */
export function bitonalCells(compression: number, data: Uint8Array, start: number, cols: number, lines: number, padding: number, countBits = 16): Uint8Array | undefined {
  const out = new Uint8Array(cols * lines);
  const br = new BitReader(data, start);
  switch (compression) {
    case 0: return out;
    case 1: return out.fill(1);
    case 2: case 3: case 4: return ccitt(compression, data.subarray(start), cols, lines, padding);
    case 5: grid(cols, lines, padding, () => br.read(1), out); return out;
    case 6: grid(cols, lines, padding, runs(br, countBits, () => br.read(1), 0), out); return out;
    default: return undefined;
  }
}

/** CCITT T.6 (2), T.4 one- (3) and two-dimensional (4) to one byte per cell; black is the foreground. */
function ccitt(compression: number, data: Uint8Array, cols: number, lines: number, padding: number): Uint8Array {
  const w = paddedWidth(cols, padding);
  let i = 0;
  const decoder = new CCITTFaxDecoder({ next: () => (i < data.length ? data[i++] : -1) }, {
    K: compression === 2 ? -1 : compression === 3 ? 0 : 1,
    EndOfLine: false,
    EncodedByteAlign: false,
    Columns: w,
    Rows: lines,
    EndOfBlock: true,
    BlackIs1: true,
  });
  const out = new Uint8Array(cols * lines);
  // decoded rows are whole bytes
  const rowBytes = Math.ceil(w / 8);
  for (let y = 0; y < lines; y++) {
    for (let b = 0; b < rowBytes; b++) {
      const c = decoder.readNextChar();
      if (c < 0) return out;
      for (let k = 0; k < 8; k++) {
        const x = b * 8 + k;
        if (x < cols) out[y * cols + x] = (c >> (7 - k)) & 1;
      }
    }
  }
  return out;
}

/**
 * The cell values of a colour tile, compression 5 (bitmap) or 6 (run length): per cell `components` values of
 * `precision` bits. Undefined for other compression types.
 */
export function colourCells(compression: number, data: Uint8Array, start: number, cols: number, lines: number, padding: number, precision: number, components: number, countBits: number): number[][] | undefined {
  const br = new BitReader(data, start);
  const read = () => Array.from({ length: components }, () => br.read(precision));
  const out: number[][] = new Array(cols * lines);
  if (compression === 5) grid(cols, lines, padding, read, out);
  else if (compression === 6) grid(cols, lines, padding, runs(br, countBits, read, new Array<number>(components).fill(0)), out);
  else return undefined;
  return out;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * The PNG file of a PNG tile: the bitmap as is when it starts with the PNG signature, else the signature, the IHDR
 * chunk of the method-specific parameters and the chunks of the bitmap.
 */
export function pngOfTile(parameters: Uint8Array, bitmap: Uint8Array): Uint8Array {
  if (PNG_SIGNATURE.every((b, i) => bitmap[i] === b)) return bitmap;
  const at = findIhdr(parameters);
  if (at < 0) throw new CgmError('PNG tile without an IHDR chunk');
  const ihdr = parameters.subarray(at - 4, at + 4 + 13 + 4);
  const out = new Uint8Array(8 + ihdr.length + bitmap.length);
  out.set(PNG_SIGNATURE, 0);
  out.set(ihdr, 8);
  out.set(bitmap, 8 + ihdr.length);
  return out;
}

/**
 * The PNG with one colour (8-bit RGB) transparent: a tRNS chunk before the first IDAT. Undefined when the PNG has an
 * alpha channel or a tRNS chunk already, or a grey or palette PNG does not have that colour.
 */
export function pngTransparent(file: Uint8Array, rgb: [number, number, number]): Uint8Array | undefined {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let depth = 8;
  let type = -1;
  let palette: Uint8Array | undefined;
  for (let at = 8; at + 8 <= file.length;) {
    const length = view.getUint32(at);
    const name = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const data = file.subarray(at + 8, at + 8 + length);
    if (name === 'IHDR') {
      depth = data[8];
      type = data[9];
    } else if (name === 'PLTE') {
      palette = data;
    } else if (name === 'tRNS') {
      return undefined;
    } else if (name === 'IDAT') {
      const trns = transparency(type, depth, palette, rgb);
      if (!trns) return undefined;
      const extra = chunk('tRNS', trns);
      const out = new Uint8Array(file.length + extra.length);
      out.set(file.subarray(0, at), 0);
      out.set(extra, at);
      out.set(file.subarray(at), at + extra.length);
      return out;
    }
    at += 12 + length;
  }
  return undefined;
}

/** The tRNS data that makes rgb transparent, by PNG colour type (0 grey, 2 RGB, 3 palette). */
function transparency(type: number, depth: number, palette: Uint8Array | undefined, rgb: [number, number, number]): Uint8Array | undefined {
  const max = 2 ** depth - 1;
  const sample = (v: number) => (v * max) / 255;
  if (type === 2) {
    const out = new Uint8Array(6);
    const view = new DataView(out.buffer);
    rgb.forEach((v, i) => view.setUint16(i * 2, Math.round(sample(v))));
    return out;
  }
  if (type === 0) {
    const grey = sample(rgb[0]);
    if (rgb[1] !== rgb[0] || rgb[2] !== rgb[0] || !Number.isInteger(grey)) return undefined;
    const out = new Uint8Array(2);
    new DataView(out.buffer).setUint16(0, grey);
    return out;
  }
  if (type === 3 && palette) {
    for (let i = 0; i * 3 + 2 < palette.length; i++) {
      if (palette[i * 3] === rgb[0] && palette[i * 3 + 1] === rgb[1] && palette[i * 3 + 2] === rgb[2]) return new Uint8Array(i + 1).fill(255).fill(0, i);
    }
  }
  return undefined;
}

// Adam7 passes: x start, y start, x step, y step
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

/**
 * The pixels of a PNG as 8-bit RGBA (every colour type, bit depth and interlace); undefined if it cannot be read or
 * has more than maxPixels pixels.
 */
export function decodePng(file: Uint8Array, maxPixels = 4096 * 4096): { width: number; height: number; rgba: Uint8Array } | undefined {
  if (!PNG_SIGNATURE.every((b, i) => file[i] === b)) return undefined;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let ihdr: Uint8Array | undefined;
  let palette: Uint8Array | undefined;
  let trns: Uint8Array | undefined;
  const idat: Uint8Array[] = [];
  for (let at = 8; at + 8 <= file.length;) {
    const length = view.getUint32(at);
    const name = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const data = file.subarray(at + 8, at + 8 + length);
    if (name === 'IHDR') ihdr = data;
    else if (name === 'PLTE') palette = data;
    else if (name === 'tRNS') trns = data;
    else if (name === 'IDAT') idat.push(data);
    else if (name === 'IEND') break;
    at += 12 + length;
  }
  if (!ihdr || !idat.length) return undefined;
  const h = new DataView(ihdr.buffer, ihdr.byteOffset, ihdr.byteLength);
  const width = h.getUint32(0);
  const height = h.getUint32(4);
  const [depth, type, , , interlace] = ihdr.subarray(8, 13);
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type];
  if (!channels || (type === 3 && !palette) || ![1, 2, 4, 8, 16].includes(depth)) return undefined;
  if (width <= 0 || height <= 0 || width * height > maxPixels) return undefined;
  const bits = channels * depth;
  // the size of the filtered rows: the most the data may inflate to
  let expected = 0;
  for (const [x0, y0, dx, dy] of interlace ? ADAM7 : [[0, 0, 1, 1]]) {
    const pw = Math.ceil((width - x0) / dx);
    const ph = Math.ceil((height - y0) / dy);
    if (pw > 0 && ph > 0) expected += ph * (1 + Math.ceil((pw * bits) / 8));
  }
  let raw: Uint8Array;
  try {
    raw = inflate(concat(idat), expected);
  } catch {
    return undefined;
  }
  const bpp = Math.max(1, bits >> 3);
  const max = 2 ** depth - 1;
  const rgba = new Uint8Array(width * height * 4);
  const tv = trns ? new DataView(trns.buffer, trns.byteOffset, trns.byteLength) : undefined;
  let pos = 0;
  for (const [x0, y0, dx, dy] of interlace ? ADAM7 : [[0, 0, 1, 1]]) {
    const pw = Math.ceil((width - x0) / dx);
    const ph = Math.ceil((height - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    const rowBytes = Math.ceil((pw * bits) / 8);
    let prev = new Uint8Array(rowBytes);
    for (let r = 0; r < ph; r++) {
      const filter = raw[pos];
      const row = raw.slice(pos + 1, pos + 1 + rowBytes);
      pos += 1 + rowBytes;
      if (row.length < rowBytes) return undefined;
      unfilter(filter, row, prev, bpp);
      prev = row;
      for (let c = 0; c < pw; c++) {
        // the samples of a pixel
        const s: number[] = [];
        for (let k = 0; k < channels; k++) {
          const bit = (c * channels + k) * depth;
          s.push(depth === 16 ? (row[bit >> 3] << 8) | row[(bit >> 3) + 1] : depth === 8 ? row[bit >> 3] : (row[bit >> 3] >> (8 - depth - (bit & 7))) & max);
        }
        const eight = (v: number) => (depth === 16 ? v >> 8 : Math.round((v * 255) / max));
        let px: number[];
        if (type === 3) {
          const i = s[0];
          px = [palette![i * 3] ?? 0, palette![i * 3 + 1] ?? 0, palette![i * 3 + 2] ?? 0, trns?.[i] ?? 255];
        } else if (type === 0) {
          px = [eight(s[0]), eight(s[0]), eight(s[0]), tv && trns!.length >= 2 && tv.getUint16(0) === s[0] ? 0 : 255];
        } else if (type === 2) {
          const key = tv && trns!.length >= 6 && [0, 1, 2].every((k) => tv.getUint16(k * 2) === s[k]);
          px = [eight(s[0]), eight(s[1]), eight(s[2]), key ? 0 : 255];
        } else if (type === 4) {
          px = [eight(s[0]), eight(s[0]), eight(s[0]), eight(s[1])];
        } else {
          px = s.map(eight);
        }
        rgba.set(px, ((y0 + r * dy) * width + x0 + c * dx) * 4);
      }
    }
  }
  return { width, height, rgba };
}

/** Undoes a PNG row filter in place (0 none, 1 sub, 2 up, 3 average, 4 Paeth). */
function unfilter(filter: number, row: Uint8Array, prev: Uint8Array, bpp: number) {
  for (let i = 0; i < row.length; i++) {
    const a = i >= bpp ? row[i - bpp] : 0;
    const b = prev[i];
    const c = i >= bpp ? prev[i - bpp] : 0;
    let add = 0;
    if (filter === 1) add = a;
    else if (filter === 2) add = b;
    else if (filter === 3) add = (a + b) >> 1;
    else if (filter === 4) {
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
    row[i] = (row[i] + add) & 0xff;
  }
}

/**
 * The PNG with one colour (8-bit RGB) transparent: a tRNS chunk when that is enough, else the pixels decoded, that
 * colour cleared and written again as RGBA (PNGs with an alpha channel or a tRNS chunk). Undefined if it cannot be read.
 */
export function pngWithTransparent(file: Uint8Array, rgb: [number, number, number], maxPixels?: number): Uint8Array | undefined {
  const quick = pngTransparent(file, rgb);
  if (quick) return quick;
  const img = decodePng(file, maxPixels);
  if (!img) return undefined;
  const p = img.rgba;
  let found = false;
  for (let i = 0; i < p.length; i += 4) {
    if (p[i] === rgb[0] && p[i + 1] === rgb[1] && p[i + 2] === rgb[2] && p[i + 3]) {
      p[i + 3] = 0;
      found = true;
    }
  }
  // no pixel of that colour: the PNG as it is
  return found ? png(img.width, img.height, p) : file;
}

const findIhdr = (b: Uint8Array): number => {
  for (let i = 4; i + 21 <= b.length; i++) if (b[i] === 0x49 && b[i + 1] === 0x48 && b[i + 2] === 0x44 && b[i + 3] === 0x52) return i;
  return -1;
};
