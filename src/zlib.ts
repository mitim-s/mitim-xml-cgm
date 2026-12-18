// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// zlib streams (RFC 1950, 1951) for PNG in plain JavaScript, the same in Node and browsers: a small deflate (LZ77,
// dynamic or fixed Huffman codes) and a full inflate.

/** Byte arrays joined. */
export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length;) {
    const end = Math.min(i + 5552, data.length);
    for (; i < end; i++) {
      a += data[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

// ---- inflate

class BitIn {
  pos = 0;
  bit = 0;
  readonly d: Uint8Array;

  constructor(d: Uint8Array, start: number) {
    this.d = d;
    this.pos = start;
  }

  get(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) {
      if (this.pos >= this.d.length) throw new Error('inflate: the data ends early');
      v |= ((this.d[this.pos] >> this.bit) & 1) << i;
      if (++this.bit === 8) {
        this.bit = 0;
        this.pos++;
      }
    }
    return v;
  }

  align() {
    if (this.bit) {
      this.bit = 0;
      this.pos++;
    }
  }
}

/** A canonical Huffman code: the number of codes per length and the symbols in code order. */
type Huffman = { counts: Uint16Array; symbols: Uint16Array };

function huffman(lengths: ArrayLike<number>): Huffman {
  const counts = new Uint16Array(16);
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]]++;
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  for (let l = 1; l < 16; l++) offsets[l] = offsets[l - 1] + counts[l - 1];
  const symbols = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) symbols[offsets[lengths[i]]++] = i;
  return { counts, symbols };
}

function symbol(b: BitIn, h: Huffman): number {
  let code = 0;
  let first = 0;
  let index = 0;
  for (let len = 1; len < 16; len++) {
    code |= b.get(1);
    const count = h.counts[len];
    if (code - first < count) return h.symbols[index + code - first];
    index += count;
    first = (first + count) << 1;
    code <<= 1;
  }
  throw new Error('inflate: bad Huffman code');
}

const FIXED = (() => {
  const l = new Array<number>(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288);
  return { lit: huffman(l), dist: huffman(new Array<number>(30).fill(5)) };
})();

const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** The bytes of a zlib stream; an error when they would be more than `max`. */
export function inflate(data: Uint8Array, max = Infinity): Uint8Array {
  if ((data[0] & 0x0f) !== 8 || ((data[0] << 8) | data[1]) % 31 || data[1] & 0x20) throw new Error('inflate: not a zlib stream');
  const b = new BitIn(data, 2);
  let out = new Uint8Array(Math.min(max, Math.max(1024, data.length * 4)));
  let n = 0;
  const room = (k: number) => {
    if (n + k > max) throw new Error(`inflate: more than ${max} bytes`);
    if (n + k <= out.length) return;
    const bigger = new Uint8Array(Math.min(max, Math.max(out.length * 2, n + k)));
    bigger.set(out.subarray(0, n));
    out = bigger;
  };
  let last = 0;
  while (!last) {
    last = b.get(1);
    const type = b.get(2);
    if (type === 0) {
      b.align();
      const len = data[b.pos] | (data[b.pos + 1] << 8);
      b.pos += 4;
      if (b.pos + len > data.length) throw new Error('inflate: the data ends early');
      room(len);
      out.set(data.subarray(b.pos, b.pos + len), n);
      n += len;
      b.pos += len;
      continue;
    }
    let lit = FIXED.lit;
    let dist = FIXED.dist;
    if (type === 2) {
      const hlit = b.get(5) + 257;
      const hdist = b.get(5) + 1;
      const hclen = b.get(4) + 4;
      const cl = new Array<number>(19).fill(0);
      for (let i = 0; i < hclen; i++) cl[ORDER[i]] = b.get(3);
      const ch = huffman(cl);
      const lengths: number[] = [];
      while (lengths.length < hlit + hdist) {
        const s = symbol(b, ch);
        if (s < 16) lengths.push(s);
        else if (s === 16) {
          const prev = lengths[lengths.length - 1];
          if (prev === undefined) throw new Error('inflate: bad code lengths');
          for (let r = 3 + b.get(2); r > 0; r--) lengths.push(prev);
        } else for (let r = s === 17 ? 3 + b.get(3) : 11 + b.get(7); r > 0; r--) lengths.push(0);
      }
      lit = huffman(lengths.slice(0, hlit));
      dist = huffman(lengths.slice(hlit, hlit + hdist));
    } else if (type !== 1) throw new Error('inflate: bad block type');
    for (;;) {
      const s = symbol(b, lit);
      if (s < 256) {
        room(1);
        out[n++] = s;
      } else if (s === 256) break;
      else {
        const len = LBASE[s - 257] + b.get(LEXT[s - 257]);
        const ds = symbol(b, dist);
        const d = DBASE[ds] + b.get(DEXT[ds]);
        if (d > n) throw new Error('inflate: distance too far back');
        room(len);
        for (let i = 0; i < len; i++, n++) out[n] = out[n - d];
      }
    }
  }
  return out.slice(0, n);
}

// ---- deflate

class BitOut {
  bytes: number[] = [];
  acc = 0;
  count = 0;

  put(value: number, bits: number) {
    this.acc |= value << this.count;
    this.count += bits;
    while (this.count >= 8) {
      this.bytes.push(this.acc & 0xff);
      this.acc >>>= 8;
      this.count -= 8;
    }
  }

  /** A Huffman code: most significant bit first. */
  code(code: number, bits: number) {
    let r = 0;
    for (let i = 0; i < bits; i++) r |= ((code >> i) & 1) << (bits - 1 - i);
    this.put(r, bits);
  }

  end(): number[] {
    if (this.count) this.bytes.push(this.acc & 0xff);
    return this.bytes;
  }
}

const index = (base: number[], v: number): number => {
  let i = base.length - 1;
  while (base[i] > v) i--;
  return i;
};

/** Huffman code lengths for the frequencies, at most `limit` bits (frequencies halved until they fit); two codes at least. */
function codeLengths(freq: ArrayLike<number>, limit: number): Uint8Array {
  const len = new Uint8Array(freq.length);
  let f = Array.from(freq);
  for (;;) {
    const used: number[] = [];
    for (let i = 0; i < f.length; i++) if (f[i]) used.push(i);
    if (used.length < 2) {
      // one code of one bit is incomplete: zlib wants a second
      len[used[0] ?? 0] = 1;
      len[used[0] === 0 ? 1 : 0] = 1;
      return len;
    }
    used.sort((a, b) => f[a] - f[b] || a - b);
    // two queues: the leaves by weight, then the nodes as they are made (their weights grow)
    const k = used.length;
    const weight = new Float64Array(2 * k - 1);
    const parent = new Int32Array(2 * k - 1);
    for (let i = 0; i < k; i++) weight[i] = f[used[i]];
    let leaf = 0;
    let node = k;
    const pick = (next: number) => (leaf < k && (node >= next || weight[leaf] <= weight[node]) ? leaf++ : node++);
    for (let next = k; next < 2 * k - 1; next++) {
      const a = pick(next);
      const b = pick(next);
      weight[next] = weight[a] + weight[b];
      parent[a] = parent[b] = next;
    }
    const depth = new Uint16Array(2 * k - 1);
    for (let i = 2 * k - 3; i >= 0; i--) depth[i] = depth[parent[i]] + 1;
    let max = 0;
    for (let i = 0; i < k; i++) max = Math.max(max, (len[used[i]] = depth[i]));
    if (max <= limit) return len;
    len.fill(0);
    f = f.map((v) => (v ? (v >> 1) | 1 : 0));
  }
}

/** Canonical codes of code lengths (RFC 1951 3.2.2). */
function canonical(len: Uint8Array): Uint16Array {
  const count = new Uint16Array(16);
  for (const l of len) count[l]++;
  count[0] = 0;
  const next = new Uint16Array(16);
  for (let b = 1, c = 0; b < 16; b++) next[b] = c = (c + count[b - 1]) << 1;
  const codes = new Uint16Array(len.length);
  for (let i = 0; i < len.length; i++) if (len[i]) codes[i] = next[len[i]]++;
  return codes;
}

const FIXED_LIT = Uint8Array.from(new Array<number>(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288));
const FIXED_DIST = new Uint8Array(30).fill(5);

/** LZ77 output: a literal (length 0, the byte) or a match (length, distance). */
type Tokens = { length: Uint16Array; value: Uint16Array; n: number };

/** One block of tokens [from, to): dynamic Huffman codes, or the fixed ones when they are shorter. */
function block(o: BitOut, t: Tokens, from: number, to: number, last: boolean) {
  const lf = new Uint32Array(286);
  const df = new Uint32Array(30);
  for (let i = from; i < to; i++) {
    if (!t.length[i]) lf[t.value[i]]++;
    else {
      lf[257 + index(LBASE, t.length[i])]++;
      df[index(DBASE, t.value[i])]++;
    }
  }
  lf[256] = 1;
  const ll = codeLengths(lf, 15);
  const dl = codeLengths(df, 15);
  const bits = (freq: Uint32Array, len: Uint8Array) => freq.reduce((s, f, i) => s + f * len[i], 0);
  // the code lengths, run length encoded (16 repeat the last 3–6 times, 17 and 18 zeros 3–10 and 11–138 times)
  let hlit = 286;
  while (hlit > 257 && !ll[hlit - 1]) hlit--;
  let hdist = 30;
  while (hdist > 1 && !dl[hdist - 1]) hdist--;
  const all = [...ll.subarray(0, hlit), ...dl.subarray(0, hdist)];
  const rle: [number, number][] = [];
  for (let i = 0; i < all.length;) {
    let run = 1;
    while (i + run < all.length && all[i + run] === all[i]) run++;
    if (all[i] === 0 && run >= 3) {
      const r = Math.min(run, 138);
      rle.push(r >= 11 ? [18, r - 11] : [17, r - 3]);
      i += r;
    } else if (all[i] && run >= 4) {
      const r = Math.min(run - 1, 6);
      rle.push([all[i], 0], [16, r - 3]);
      i += 1 + r;
    } else rle.push([all[i++], 0]);
  }
  const cf = new Uint32Array(19);
  for (const [s] of rle) cf[s]++;
  const cl = codeLengths(cf, 7);
  let hclen = 19;
  while (hclen > 4 && !cl[ORDER[hclen - 1]]) hclen--;
  const XBITS: Record<number, number> = { 16: 2, 17: 3, 18: 7 };
  const dynamic = 14 + 3 * hclen + rle.reduce((s, [c]) => s + cl[c] + (XBITS[c] ?? 0), 0) + bits(lf, ll) + bits(df, dl);
  const fixed = bits(lf, FIXED_LIT.subarray(0, 286)) + bits(df, FIXED_DIST);
  o.put(last ? 1 : 0, 1);
  let lit = ll;
  let dist = dl;
  if (dynamic < fixed) {
    o.put(2, 2);
    o.put(hlit - 257, 5);
    o.put(hdist - 1, 5);
    o.put(hclen - 4, 4);
    for (let i = 0; i < hclen; i++) o.put(cl[ORDER[i]], 3);
    const cc = canonical(cl);
    for (const [c, x] of rle) {
      o.code(cc[c], cl[c]);
      if (c >= 16) o.put(x, XBITS[c]);
    }
  } else {
    o.put(1, 2);
    lit = FIXED_LIT;
    dist = FIXED_DIST;
  }
  const lc = canonical(lit);
  const dc = canonical(dist);
  for (let i = from; i < to; i++) {
    const len = t.length[i];
    if (!len) {
      o.code(lc[t.value[i]], lit[t.value[i]]);
      continue;
    }
    const li = index(LBASE, len);
    o.code(lc[257 + li], lit[257 + li]);
    o.put(len - LBASE[li], LEXT[li]);
    const d = t.value[i];
    const di = index(DBASE, d);
    o.code(dc[di], dist[di]);
    o.put(d - DBASE[di], DEXT[di]);
  }
  o.code(lc[256], lit[256]);
}

/** zlib compression: LZ77 (a hash of three bytes, lazy matches), blocks of dynamic or fixed Huffman codes. */
export function deflate(data: Uint8Array): Uint8Array {
  const o = new BitOut();
  const head = new Int32Array(1 << 15).fill(-1);
  const prev = new Int32Array(data.length);
  const hash = (i: number) => ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & 0x7fff;
  let inserted = 0;
  const insertTo = (end: number) => {
    for (; inserted < end; inserted++) {
      const i = inserted;
      if (i + 2 >= data.length) continue;
      const h = hash(i);
      prev[i] = head[h];
      head[h] = i;
    }
  };
  // the longest earlier match at i: [length, distance]
  const match = (i: number): [number, number] => {
    let best = 0;
    let at = 0;
    if (i + 2 >= data.length) return [0, 0];
    let c = head[hash(i)];
    for (let tries = 0; c >= 0 && i - c <= 32768 && tries < 32; tries++, c = prev[c]) {
      if (data[c + best] !== data[i + best]) continue;
      let l = 0;
      while (l < 258 && i + l < data.length && data[c + l] === data[i + l]) l++;
      if (l > best) {
        best = l;
        at = c;
        if (l === 258) break;
      }
    }
    return [best, i - at];
  };
  const t: Tokens = { length: new Uint16Array(data.length + 1), value: new Uint16Array(data.length + 1), n: 0 };
  const BLOCK = 1 << 15;
  let from = 0;
  const push = (length: number, value: number) => {
    t.length[t.n] = length;
    t.value[t.n++] = value;
    if (t.n - from === BLOCK) {
      block(o, t, from, t.n, false);
      from = t.n;
    }
  };
  for (let i = 0; i < data.length;) {
    insertTo(i);
    const [len, dist] = match(i);
    if (len >= 3 && len < 258 && i + 1 < data.length) {
      // lazy: a longer match one byte on is better
      insertTo(i + 1);
      if (match(i + 1)[0] > len) {
        push(0, data[i]);
        i++;
        continue;
      }
    }
    if (len >= 3) {
      push(len, dist);
      i += len;
    } else push(0, data[i++]);
  }
  block(o, t, from, t.n, true);
  const body = o.end();
  const out = new Uint8Array(body.length + 6);
  out[0] = 0x78;
  out[1] = 0x01;
  out.set(body, 2);
  new DataView(out.buffer).setUint32(body.length + 2, adler32(data));
  return out;
}
