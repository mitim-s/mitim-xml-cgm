// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// A small binary CGM writer for the tests: default precisions (16 bit integers and VDC, 8 bit colours, 32 bit fixed reals).

/** Parameter bytes of one element. */
export class Bytes {
  readonly b: number[] = [];

  i16(...v: number[]): this {
    for (const x of v) this.b.push((x >> 8) & 0xff, x & 0xff);
    return this;
  }

  u8(...v: number[]): this {
    this.b.push(...v.map((x) => x & 0xff));
    return this;
  }

  /** a fixed point real (16 + 16 bits) */
  real(...v: number[]): this {
    for (const x of v) {
      const whole = Math.floor(x);
      this.i16(whole).i16(Math.round((x - whole) * 0x10000));
    }
    return this;
  }

  /** a 32-bit float */
  f32(...v: number[]): this {
    for (const x of v) {
      const b = new Uint8Array(4);
      new DataView(b.buffer).setFloat32(0, x);
      this.b.push(...b);
    }
    return this;
  }

  str(s: string): this {
    this.b.push(s.length, ...[...s].map((c) => c.charCodeAt(0)));
    return this;
  }

  /** a structured data record as a string: members of [type, values] (strings: type 13; integers: 6; index: 11; VDC: 16) */
  sdr(...members: Array<[number, Array<number | string>]>): this {
    const r = new Bytes();
    for (const [type, values] of members) {
      r.i16(type, values.length);
      for (const v of values) {
        if (typeof v === 'string') r.str(v);
        else r.i16(v);
      }
    }
    this.b.push(r.b.length, ...r.b);
    return this;
  }
}

/** The metafile being written. */
export class Cgm {
  readonly out: number[] = [];

  /** An element: short form below 31 bytes, else long form in partitions of at most `partition` bytes. */
  el(cls: number, id: number, p: Bytes | number[] = [], partition = 0x7ffe): this {
    const data = p instanceof Bytes ? p.b : p;
    const head = (cls << 12) | (id << 5);
    const pad = (n: number) => {
      if (n % 2) this.out.push(0);
    };
    if (data.length < 31) {
      this.out.push(head >> 8, (head | data.length) & 0xff, ...data);
      pad(data.length);
      return this;
    }
    this.out.push(head >> 8, (head | 31) & 0xff);
    for (let i = 0; i < data.length; i += partition) {
      const part = data.slice(i, i + partition);
      const more = i + partition < data.length ? 0x8000 : 0;
      this.out.push(((part.length | more) >> 8) & 0xff, part.length & 0xff, ...part);
      pad(part.length);
    }
    return this;
  }

  begin(name = 'test'): this {
    return this.el(0, 1, new Bytes().str(name)).el(1, 1, new Bytes().i16(4));
  }

  /** BEGIN PICTURE, VDC EXTENT, BEGIN PICTURE BODY; `body` writes the elements; END PICTURE. */
  picture(name: string, extent: [number, number, number, number], body: (c: this) => void): this {
    this.el(0, 3, new Bytes().str(name)).el(2, 6, new Bytes().i16(...extent)).el(0, 4);
    body(this);
    return this.el(0, 5);
  }

  end(): Uint8Array {
    this.el(0, 2);
    return Uint8Array.from(this.out);
  }
}

/** A metafile with one picture. */
export const metafile = (extent: [number, number, number, number], body: (c: Cgm) => void): Uint8Array =>
  new Cgm().begin().picture('p1', extent, body).end();
