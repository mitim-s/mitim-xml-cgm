// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { cli } from '../src/cli.ts';
import { base64 } from '../src/raster.ts';
import { deflate, inflate } from '../src/zlib.ts';
import { Bytes, metafile } from './writer.ts';

const DIR = path.join(import.meta.dirname, '..', 'src');

// bytes with runs, repeats and noise
const sample = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i % 700 < 300 ? (i * 7) & 0xff : i % 97 < 50 ? 42 : (i * 2654435761) >>> 24));

describe('runs in browsers', () => {
  it('has no Node APIs in the library (src/ except cli.ts)', () => {
    const files = [...readdirSync(DIR).filter((f) => /\.(ts|js)$/.test(f) && f !== 'cli.ts'), ...readdirSync(path.join(DIR, 'vendor')).map((f) => `vendor/${f}`)];
    expect(files).toContain('index.ts');
    for (const f of files) {
      const text = readFileSync(path.join(DIR, f), 'utf8');
      expect(text, f).not.toMatch(/from ['"]node:|\bBuffer\b|\bprocess\.|\brequire\(/);
    }
  });

  it('inflates what Node deflates (stored, fixed and dynamic blocks) and the other way round', () => {
    for (const data of [new Uint8Array(0), Uint8Array.of(1, 2, 3), sample(1000), sample(200_000)]) {
      for (const level of [0, 1, 9]) expect(inflate(new Uint8Array(deflateSync(data, { level })))).toEqual(data);
      expect(new Uint8Array(inflateSync(deflate(data)))).toEqual(data);
    }
    // a repeated pattern compresses
    expect(deflate(new Uint8Array(100_000).fill(7)).length).toBeLessThan(1000);
  });

  it('deflates random, skewed and one-byte data that Node inflates (several dynamic blocks)', () => {
    let seed = 1;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
    const random = Uint8Array.from({ length: 100_000 }, () => (rnd() * 256) | 0);
    // a few bytes very often: long codes in the length limit
    const skewed = Uint8Array.from({ length: 300_000 }, () => Math.min(255, Math.floor(-Math.log(rnd() + 1e-12) * 3)));
    for (const data of [random, skewed, Uint8Array.of(5), new Uint8Array(70_000).fill(0)]) expect(new Uint8Array(inflateSync(deflate(data)))).toEqual(data);
    // dynamic codes: skewed data as small as Node's fastest level
    expect(deflate(skewed).length).toBeLessThan(deflateSync(skewed, { level: 1 }).length);
  });

  it('writes base64 as Node does', () => {
    for (const n of [0, 1, 2, 3, 4, 100]) expect(base64(sample(n))).toBe(Buffer.from(sample(n)).toString('base64'));
  });
});

describe('command line', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cgm-cli-'));
  const file = path.join(dir, 'drawing.cgm');
  writeFileSync(file, metafile([0, 0, 100, 100], (c) => c.el(4, 1, new Bytes().i16(0, 0, 100, 100))));
  const run = (...argv: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = cli(argv, { out: (l) => out.push(l), err: (l) => err.push(l) });
    return { code, out, err };
  };

  it('writes the SVG and the hotspots', () => {
    const r = run(file, '-o', path.join(dir, 'svg'), '--hotspots', '--size', '50');
    expect(r.code).toBe(0);
    const svg = path.join(dir, 'svg', 'drawing.svg');
    expect(r.out).toEqual([svg, path.join(dir, 'svg', 'drawing.hotspots.json')]);
    expect(readFileSync(svg, 'utf8')).toContain('width="50mm"');
    expect(JSON.parse(readFileSync(path.join(dir, 'svg', 'drawing.hotspots.json'), 'utf8'))).toEqual([]);
  });

  it('lists the elements, reports files that are no CGM and prints the usage', () => {
    expect(run(file, '--list').out).toContain('  4/1 POLYLINE [8]');
    const bad = path.join(dir, 'bad.cgm');
    writeFileSync(bad, 'not a cgm');
    const r = run(bad);
    expect(r.code).toBe(1);
    expect(r.err).toEqual([`${bad}: not a binary CGM`]);
    expect(existsSync(path.join(dir, 'bad.svg'))).toBe(false);
    expect(run().code).toBe(2);
    expect(run('--help').out[0]).toMatch(/^mitim-xml-cgm <file.cgm \| folder>/);
  });

  it('converts the CGMs of a folder, with subfolders when recursive', () => {
    const tree = path.join(dir, 'tree');
    mkdirSync(path.join(tree, 'sub'), { recursive: true });
    const cgm = metafile([0, 0, 100, 100], (c) => c.el(4, 1, new Bytes().i16(0, 0, 100, 100)));
    writeFileSync(path.join(tree, 'a.cgm'), cgm);
    writeFileSync(path.join(tree, 'B.CGM'), cgm);
    writeFileSync(path.join(tree, 'notes.txt'), 'x');
    writeFileSync(path.join(tree, 'sub', 'c.cgm'), cgm);
    expect(run(tree).out).toEqual([path.join(tree, 'a.svg'), path.join(tree, 'B.svg')]);
    const svg = path.join(dir, 'tree-svg');
    expect(run(tree, '-r', '-o', svg).out).toEqual([path.join(svg, 'a.svg'), path.join(svg, 'B.svg'), path.join(svg, 'sub', 'c.svg')]);
    expect(existsSync(path.join(svg, 'sub', 'c.svg'))).toBe(true);
    const empty = path.join(dir, 'empty');
    mkdirSync(empty);
    expect(run(empty).err).toEqual([`${empty}: no CGM files`]);
  });
});
