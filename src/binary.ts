// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// The binary encoding of CGM (ISO/IEC 8632-3): commands and the data types of their parameters.

import { decodeString, type Encoding, latin1 } from './charset.ts';

export { latin1 };

/** One element: class, id and its parameter bytes (the partitions of a long form joined). */
export type Command = { cls: number; id: number; data: Uint8Array; offset: number };

/** The elements of a binary CGM, in order. */
export function* commands(bytes: Uint8Array): Generator<Command> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = 0;
  while (i + 2 <= bytes.length) {
    const offset = i;
    const h = view.getUint16(i);
    i += 2;
    const cls = h >> 12;
    const id = (h >> 5) & 0x7f;
    const short = h & 0x1f;
    if (short < 31) {
      if (i + short > bytes.length) throw new CgmError(`element ${cls}/${id} at byte ${offset}: truncated`);
      yield { cls, id, data: bytes.subarray(i, i + short), offset };
      i += short + (short % 2);
      continue;
    }
    // long form: partitions of up to 32767 bytes, the high bit says another one follows
    const parts: Uint8Array[] = [];
    let more = true;
    while (more) {
      if (i + 2 > bytes.length) throw new CgmError(`element ${cls}/${id} at byte ${offset}: truncated`);
      const l = view.getUint16(i);
      i += 2;
      more = (l & 0x8000) !== 0;
      const n = l & 0x7fff;
      if (i + n > bytes.length) throw new CgmError(`element ${cls}/${id} at byte ${offset}: truncated`);
      parts.push(bytes.subarray(i, i + n));
      i += n + (n % 2);
    }
    yield { cls, id, data: parts.length === 1 ? parts[0] : concat(parts), offset };
  }
}

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

export class CgmError extends Error {}

/** A real number format: fixed point (whole and fraction parts) or IEEE floating point, of 32 or 64 bits. */
export type RealFormat = { fixed: boolean; bits: 32 | 64 };

/** The precisions that decide how parameters are read; set by the metafile and picture descriptors. */
export type Precisions = {
  integer: number;
  index: number;
  colour: number;
  colourIndex: number;
  name: number;
  real: RealFormat;
  vdcType: 'integer' | 'real';
  vdcInteger: number;
  vdcReal: RealFormat;
  /** direct colours: 3 components (RGB and the like) or 4 (CMYK) */
  colourComponents: number;
  /** indexed or direct colours */
  colourMode: 'indexed' | 'direct';
  /** the encoding of every string (WebCGM UTF-8 or UTF-16 metafiles); else ISO 8859-1 */
  encoding?: Encoding;
};

export const DEFAULT_PRECISIONS: Precisions = {
  integer: 16,
  index: 16,
  colour: 8,
  colourIndex: 8,
  name: 16,
  real: { fixed: true, bits: 32 },
  vdcType: 'integer',
  vdcInteger: 16,
  vdcReal: { fixed: true, bits: 32 },
  colourComponents: 3,
  colourMode: 'indexed',
};

/** A colour as written: an index into the colour table, or direct component values (not yet scaled). */
export type RawColour = { index: number } | { direct: number[] };

/** A structured data record: members of a data type with their values. */
export type SdrMember = { type: number; values: Array<number | string | RawColour | SdrMember[] | Uint8Array> };

/** SDR data types (ISO/IEC 8632-1). */
export const SDR = { SDR: 1, CI: 2, CD: 3, N: 4, E: 5, I: 6, IF8: 8, IF16: 9, IF32: 10, IX: 11, R: 12, S: 13, SF: 14, VC: 15, VDC: 16, CCO: 17, UI8: 18, UI32: 19, BS: 20, CL: 21, UI16: 22 } as const;

/** Reads the parameters of one element. */
export class Params {
  protected pos = 0;
  protected view: DataView;
  readonly data: Uint8Array;
  readonly p: Precisions;

  constructor(data: Uint8Array, p: Precisions) {
    this.data = data;
    this.p = p;
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  get remaining(): number {
    return this.data.length - this.pos;
  }

  get position(): number {
    return this.pos;
  }

  /** Whether another value of so many bits fits. */
  has(bits: number): boolean {
    return this.remaining * 8 >= bits;
  }

  protected need(n: number) {
    if (this.pos + n > this.data.length) throw new CgmError(`parameter beyond the element (${this.pos + n} > ${this.data.length} bytes)`);
  }

  signed(bits: number): number {
    const n = bits / 8;
    this.need(n);
    let v: number;
    switch (bits) {
      case 8: v = this.view.getInt8(this.pos); break;
      case 16: v = this.view.getInt16(this.pos); break;
      case 24: v = (this.view.getInt8(this.pos) << 16) | this.view.getUint16(this.pos + 1); break;
      case 32: v = this.view.getInt32(this.pos); break;
      default: throw new CgmError(`integer precision ${bits} bits`);
    }
    this.pos += n;
    return v;
  }

  unsigned(bits: number): number {
    const n = bits / 8;
    if (!Number.isInteger(n)) throw new CgmError(`a ${bits} bit value outside a bit stream`);
    this.need(n);
    let v: number;
    switch (bits) {
      case 8: v = this.view.getUint8(this.pos); break;
      case 16: v = this.view.getUint16(this.pos); break;
      case 24: v = (this.view.getUint8(this.pos) << 16) | this.view.getUint16(this.pos + 1); break;
      case 32: v = this.view.getUint32(this.pos); break;
      default: throw new CgmError(`precision ${bits} bits`);
    }
    this.pos += n;
    return v;
  }

  int(): number {
    return this.signed(this.p.integer);
  }

  index(): number {
    return this.signed(this.p.index);
  }

  /** Enumerated values are always 16 bit. */
  enum(): number {
    return this.signed(16);
  }

  name(): number {
    return this.signed(this.p.name);
  }

  realOf(f: RealFormat): number {
    if (f.fixed) {
      if (f.bits === 32) {
        const whole = this.signed(16);
        return whole + this.unsigned(16) / 0x10000;
      }
      const whole = this.signed(32);
      return whole + this.unsigned(32) / 0x100000000;
    }
    this.need(f.bits / 8);
    const v = f.bits === 32 ? this.view.getFloat32(this.pos) : this.view.getFloat64(this.pos);
    this.pos += f.bits / 8;
    return v;
  }

  real(): number {
    return this.realOf(this.p.real);
  }

  vdc(): number {
    return this.p.vdcType === 'integer' ? this.signed(this.p.vdcInteger) : this.realOf(this.p.vdcReal);
  }

  point(): [number, number] {
    return [this.vdc(), this.vdc()];
  }

  /** The size of one VDC value or point, in bytes. */
  get vdcBytes(): number {
    return (this.p.vdcType === 'integer' ? this.p.vdcInteger : this.p.vdcReal.bits) / 8;
  }

  points(): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    const size = this.vdcBytes * 2;
    while (this.remaining >= size) out.push(this.point());
    return out;
  }

  colourIndex(): number {
    return this.unsigned(this.p.colourIndex);
  }

  colourDirect(bits = this.p.colour): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.p.colourComponents; i++) out.push(this.unsigned(bits));
    return out;
  }

  colour(): RawColour {
    return this.p.colourMode === 'indexed' ? { index: this.colourIndex() } : { direct: this.colourDirect() };
  }

  /** A string: a length octet (255: 15 bit partition lengths follow, high bit = another partition), then the octets. */
  string(): string {
    return decodeString(this.octets(), this.p.encoding);
  }

  octets(): Uint8Array {
    this.need(1);
    let n = this.data[this.pos++];
    if (n < 255) {
      this.need(n);
      const s = this.data.subarray(this.pos, this.pos + n);
      this.pos += n;
      return s;
    }
    const parts: Uint8Array[] = [];
    let more = true;
    while (more) {
      this.need(2);
      const l = this.view.getUint16(this.pos);
      this.pos += 2;
      more = (l & 0x8000) !== 0;
      n = l & 0x7fff;
      this.need(n);
      parts.push(this.data.subarray(this.pos, this.pos + n));
      this.pos += n;
    }
    return concat(parts);
  }

  bytes(n: number): Uint8Array {
    this.need(n);
    const s = this.data.subarray(this.pos, this.pos + n);
    this.pos += n;
    return s;
  }

  rest(): Uint8Array {
    return this.bytes(this.remaining);
  }

  /** Moves to the next 16 bit boundary (rows of cell arrays). */
  align16() {
    if (this.pos % 2) this.pos++;
  }

  skip(n: number) {
    this.pos = Math.min(this.data.length, this.pos + n);
  }

  /** A structured data record, encoded as a string of octets. */
  sdr(): SdrMember[] {
    return readSdr(this.octets(), this.p);
  }
}

/** The members of a structured data record. */
export function readSdr(data: Uint8Array, p: Precisions): SdrMember[] {
  const r = new Params(data, p);
  const out: SdrMember[] = [];
  while (r.remaining > 0) {
    const type = r.index();
    const count = r.int();
    const values: SdrMember['values'] = [];
    for (let i = 0; i < count; i++) values.push(sdrValue(r, type, p));
    out.push({ type, values });
  }
  return out;
}

function sdrValue(r: Params, type: number, p: Precisions): SdrMember['values'][number] {
  switch (type) {
    case SDR.SDR: return readSdr(r.octets(), p);
    case SDR.CI: return { index: r.colourIndex() };
    case SDR.CD: return { direct: r.colourDirect() };
    case SDR.N: return r.name();
    case SDR.E: return r.enum();
    case SDR.I: return r.int();
    case SDR.IF8: return r.signed(8);
    case SDR.IF16: return r.signed(16);
    case SDR.IF32: return r.signed(32);
    case SDR.IX: return r.index();
    case SDR.R: return r.real();
    case SDR.S: case SDR.SF: return r.string();
    case SDR.VC: return r.p.vdcType === 'integer' ? r.int() : r.real();
    case SDR.VDC: return r.vdc();
    case SDR.CCO: return r.unsigned(p.colour);
    case SDR.UI8: return r.unsigned(8);
    case SDR.UI16: return r.unsigned(16);
    case SDR.UI32: return r.unsigned(32);
    case SDR.BS: case SDR.CL: return r.octets();
    default: throw new CgmError(`SDR data type ${type}`);
  }
}

