// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// Character sets of strings and text (ISO/IEC 8632-1 7.3.14, 7.7.19, 7.7.20; ISO 2022 designations; the WebCGM
// UTF-8 and UTF-16 strings).

/** A CHARACTER SET LIST entry: type 0 94-set, 1 96-set, 2 94 multibyte, 3 96 multibyte, 4 complete code. */
export type CharSet = { type: number; designation: string };

/** The Unicode encodings of complete code sets. */
export type Encoding = 'utf-8' | 'utf-16' | 'ucs-4';

const ESC = 0x1b;

/**
 * The encoding of an ISO 2022 "other coding system" final byte (ESC 2/5 [2/15] F): UTF-8 G, H, I; UTF-16 J, K, L;
 * UCS-2 @, C, E; UCS-4 A, D, F.
 */
function docs(final: string): Encoding | undefined {
  if ('GHI'.includes(final)) return 'utf-8';
  if ('JKL@CE'.includes(final)) return 'utf-16';
  if ('ADF'.includes(final)) return 'ucs-4';
  return undefined;
}

/** The encoding of a complete code designation ("%/I", "/L", "%G", "I"); undefined: not a Unicode one. */
export function completeCode(designation: string): Encoding | undefined {
  const tail = designation.replace(/^\x1b&./, '').replace(/^\x1b/, '').replace(/^%/, '').replace(/^\//, '');
  return tail.length === 1 ? docs(tail) : undefined;
}

/** The length of an initial "other coding system" escape (ESC % [/] F) and its encoding. */
function escape(b: Uint8Array): { length: number; encoding: Encoding } | undefined {
  if (b[0] !== ESC || b[1] !== 0x25) return undefined;
  const slash = b[2] === 0x2f ? 1 : 0;
  const final = b[2 + slash];
  const encoding = final === undefined ? undefined : docs(String.fromCharCode(final));
  return encoding ? { length: 3 + slash, encoding } : undefined;
}

const utf8 = new TextDecoder('utf-8');
const utf16 = new TextDecoder('utf-16be');

function unicode(b: Uint8Array, encoding: Encoding): string {
  if (encoding === 'utf-8') return utf8.decode(b);
  if (encoding === 'utf-16') return utf16.decode(b.length % 2 ? b.subarray(0, b.length - 1) : b);
  let s = '';
  for (let i = 0; i + 3 < b.length; i += 4) s += String.fromCodePoint(((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0);
  return s;
}

/** ISO 8859-1 text of octets. */
export const latin1 = (b: Uint8Array): string => {
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return s;
};

/**
 * The metafile encoding a string establishes: WebCGM metafiles whose BEGIN METAFILE identifier starts with the
 * UTF-8 or UTF-16 escape have every string in that encoding.
 */
export const stringEncoding = (b: Uint8Array): Encoding | undefined => escape(b)?.encoding;

/** A string (S, SF): from an initial escape on in its encoding, else in the metafile's, else ISO 8859-1. */
export function decodeString(b: Uint8Array, encoding?: Encoding): string {
  const e = escape(b);
  if (e) return unicode(b.subarray(e.length), e.encoding);
  return encoding ? unicode(b, encoding) : latin1(b);
}

// ISO 8859 parts by the final byte of their 96-character set designation
const PARTS: Record<string, string> = {
  B: 'iso-8859-2', C: 'iso-8859-3', D: 'iso-8859-4', F: 'iso-8859-7', G: 'iso-8859-6', H: 'iso-8859-8', L: 'iso-8859-5',
  M: 'windows-1254', V: 'iso-8859-10', T: 'windows-874', Y: 'iso-8859-13', _: 'iso-8859-14', b: 'iso-8859-15', f: 'iso-8859-16',
};

// multibyte 94-sets: the EUC decoder that takes them with the high bits set
const MULTIBYTE: Record<string, { label: string; prefix?: number }> = {
  '@': { label: 'euc-jp' }, B: { label: 'euc-jp' }, D: { label: 'euc-jp', prefix: 0x8f }, A: { label: 'gb18030' }, C: { label: 'euc-kr' },
};

const halves = new Map<string, string[]>();

/** The characters of a 96-set (positions 10/0 to 15/15), by its designation. */
function upperHalf(final: string): string[] {
  let t = halves.get(final);
  if (!t) {
    const label = PARTS[final];
    let decoder: InstanceType<typeof TextDecoder> | undefined;
    try {
      decoder = label ? new TextDecoder(label) : undefined;
    } catch {
      decoder = undefined;
    }
    t = Array.from({ length: 96 }, (_, i) => (decoder ? decoder.decode(Uint8Array.of(0xa0 + i)) : String.fromCharCode(0xa0 + i)));
    halves.set(final, t);
  }
  return t;
}

/** A character of a 94-set at a 7-bit position (2/1 to 7/14): ASCII, but the national variants of UK and JIS Roman. */
function g94(final: string, c: number): string {
  if (final === 'A' && c === 0x23) return '£';
  if (final === 'J' && c === 0x5c) return '¥';
  if (final === 'J' && c === 0x7e) return '‾';
  return String.fromCharCode(c);
}

const finalOf = (s: CharSet | undefined): string => (s?.designation.replace(/^\x1b&./, '') ?? '').slice(-1);

/**
 * The text of a text element: an escape or the metafile encoding as for strings; a complete code G0 set as a whole;
 * else byte by byte, 7-bit codes from G0 (G1 after SO, until SI), codes with the high bit set from G1.
 */
export function decodeText(b: Uint8Array, g0: CharSet | undefined, g1: CharSet | undefined, encoding?: Encoding): string {
  if (escape(b) || encoding) return decodeString(b, encoding);
  const complete = g0?.type === 4 ? completeCode(g0.designation) : undefined;
  if (complete) return unicode(b, complete);
  if (!g0 && !g1) return latin1(b);
  let out = '';
  let shifted = false;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === 0x0e) { shifted = true; continue; }
    if (c === 0x0f) { shifted = false; continue; }
    const high = c >= 0x80;
    const set = high || shifted ? g1 : g0;
    const code = c & 0x7f;
    if (!set || code < 0x20 || code === 0x7f) {
      // controls; codes of no designated set as ISO 8859-1
      out += String.fromCharCode(c);
      continue;
    }
    const final = finalOf(set);
    if (set.type === 2 || set.type === 3) {
      const m = MULTIBYTE[final];
      const next = b[i + 1];
      if (m && next !== undefined) {
        const pair = [code | 0x80, (next & 0x7f) | 0x80];
        try {
          out += new TextDecoder(m.label).decode(Uint8Array.from(m.prefix ? [m.prefix, ...pair] : pair));
        } catch {
          out += '\ufffd';
        }
        i++;
        continue;
      }
    }
    if (set.type === 1 || set.type === 3) out += final === 'A' ? String.fromCharCode(code | 0x80) : upperHalf(final)[code - 0x20];
    // high codes through a 94-set G1 (the default, G1 = set 1): ISO 8859-1, as metafiles mean them
    else out += high ? String.fromCharCode(c) : g94(final, code);
  }
  return out;
}
