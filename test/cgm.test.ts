// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

import { readFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { cgmToSvg, commands, ELEMENTS, isBinaryCgm, listElements } from '../src/index.ts';
import { decodeText } from '../src/charset.ts';
import { ellipseAxes } from '../src/geometry.ts';
import { fontFace, textWidth } from '../src/text.ts';
import { chunk, png } from '../src/raster.ts';
import { bitonalCells, decodePng, pngOfTile, pngTransparent, pngWithTransparent } from '../src/tiles.ts';
import { inflate } from '../src/zlib.ts';
import { README, withSupportTables } from '../support-tables.ts';
import { Bytes, Cgm, metafile } from './writer.ts';

const B = () => new Bytes();
const EXTENT: [number, number, number, number] = [0, 0, 1000, 500];
const one = (bytes: Uint8Array) => {
  const r = cgmToSvg(bytes);
  expect(r.pictures).toHaveLength(1);
  return { ...r, picture: r.pictures[0], svg: r.pictures[0].svg };
};

describe('binary encoding', () => {
  it('reads short, long and partitioned elements', () => {
    const points = Array.from({ length: 40 }, (_, i) => i);
    const bytes = new Cgm().begin().el(4, 1, B().i16(...points)).el(4, 1, B().i16(...points), 20).end();
    const lines = [...commands(bytes)].filter((c) => c.cls === 4);
    expect(lines).toHaveLength(2);
    for (const c of lines) expect(c.data.length).toBe(80);
    expect(Buffer.from(lines[1].data).equals(Buffer.from(lines[0].data))).toBe(true);
    expect(isBinaryCgm(bytes)).toBe(true);
    expect(isBinaryCgm(new TextEncoder().encode('BEGMF "x";'))).toBe(false);
    expect(listElements(bytes).map((e) => e.name)).toEqual(['BEGIN METAFILE', 'METAFILE VERSION', 'POLYLINE', 'POLYLINE', 'END METAFILE']);
  });
});

describe('pictures', () => {
  it('maps the VDC extent to the viewBox with y downwards', () => {
    const { svg, picture } = one(metafile(EXTENT, (c) => c.el(5, 4, [2]).el(4, 1, B().i16(0, 0, 1000, 500))));
    expect(picture.viewBox).toEqual([0, 0, 1000, 500]);
    expect(picture.width).toBe('200mm');
    expect(picture.height).toBe('100mm');
    expect(svg).toMatch(/d="M0 500L1000 0"/);
    expect(svg).toContain('stroke:#ff0000;');
  });

  it('keeps metric sizes: the scaling factor is a 32-bit float', () => {
    const bytes = new Cgm().begin().el(0, 3, B().str('p')).el(2, 1, B().i16(1).f32(0.1)).el(2, 6, B().i16(...EXTENT)).el(0, 4).el(0, 5).end();
    expect(cgmToSvg(bytes).pictures[0].width).toBe('100mm');
  });

  it('reports the profile of the description, with comma or quote separated items', () => {
    const profile = (d: string) => cgmToSvg(new Cgm().begin().el(1, 2, B().str(d)).end()).profile;
    expect(profile('"ProfileId:ATA GRAPHICS.GREXCHANGE","ProfileEd:2.6"')).toBe('ATA GRAPHICS.GREXCHANGE');
    expect(profile("'ProfileId:WebCGM''ProfileEd:2.0''ColourClass:Colour'")).toBe('WebCGM');
  });

  it('converts CIELAB colours (L* 0..100, a*, b* −128..127 without COLOUR VALUE EXTENT)', () => {
    const bytes = new Cgm().begin().el(1, 19, B().i16(2)).picture('p', EXTENT, (c) => c.el(2, 2, B().i16(1))
      .el(5, 4, B().u8(255, 128, 128)).el(4, 1, B().i16(0, 0, 1, 1))).end();
    expect(cgmToSvg(bytes).pictures[0].svg).toContain('stroke:#ffffff;');
  });

  it('merges lines of one style into one path', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(4, 1, B().i16(0, 0, 10, 10)).el(4, 1, B().i16(20, 20, 30, 30))));
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(svg).toContain('d="M0 500L10 490M20 480L30 470"');
  });

  it('writes one SVG per picture with their own ids', () => {
    const aps = (c: Cgm) => c.el(0, 21, B().str('a').str('grobject').i16(1)).el(0, 22).el(4, 1, B().i16(0, 0, 1, 1)).el(0, 23);
    const bytes = new Cgm().begin().picture('one', EXTENT, aps).picture('two', EXTENT, aps).end();
    const r = cgmToSvg(bytes);
    expect(r.pictures.map((p) => p.name)).toEqual(['one', 'two']);
    expect(r.pictures[0].svg).toContain('<g id="a"');
    expect(r.pictures[1].svg).toContain('<g id="p2-a"');
  });

  it('uses the colour table', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 34, [3, 10, 20, 30]).el(5, 4, [3]).el(4, 1, B().i16(0, 0, 1, 1))));
    expect(svg).toContain('stroke:#0a141e;');
  });
});

describe('primitives', () => {
  it('draws circles as arcs', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(4, 12, B().i16(500, 250, 100))));
    expect(svg).toContain('A100 100 0');
  });

  it('finds the axes of an ellipse', () => {
    expect(ellipseAxes([3, 0], [0, 2])).toMatchObject({ rx: 3, ry: 2 });
    const r = ellipseAxes([2, 2], [-1, 1]);
    expect(r.rx).toBeCloseTo(Math.SQRT2 * 2);
    expect(r.ry).toBeCloseTo(Math.SQRT2);
    expect(r.rotation).toBeCloseTo(45);
  });

  it('fills polygon sets as one path', () => {
    // two triangles: flags 1 visible edge, 3 close visible
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 22, B().i16(1)).el(5, 23, [4])
      .el(4, 8, B().i16(0, 0, 1, 10, 0, 1, 0, 10, 3).i16(20, 0, 1, 30, 0, 1, 20, 10, 3))));
    expect(svg).toMatch(/fill:#0000ff;/);
    expect(svg).toContain('d="M0 500L10 500L0 490ZM20 500L30 500L20 490Z"');
  });

  it('writes cell arrays as PNG images', () => {
    const bytes = metafile(EXTENT, (c) => c.el(4, 9, B().i16(0, 500, 200, 0, 200, 500, 2, 2, 8, 1).u8(1, 2, 3, 4)));
    const { svg } = one(bytes);
    const uri = /xlink:href="data:image\/png;base64,([^"]+)"/.exec(svg)?.[1];
    expect(uri).toBeDefined();
    const png = Buffer.from(uri!, 'base64');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(2);
    const idat = png.indexOf('IDAT');
    const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
    // filter byte, then RGBA: index 1 black, 2 red
    expect([...raw.subarray(1, 9)]).toEqual([0, 0, 0, 255, 255, 0, 0, 255]);
  });
});

describe('lines', () => {
  it('draws the arrow line types as separate paths with markers', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 2, B().i16(8)).el(4, 1, B().i16(0, 0, 10, 0)).el(4, 1, B().i16(0, 10, 10, 10))));
    expect(svg.match(/<path class/g)).toHaveLength(2);
    expect(svg).toMatch(/marker-start:url\(#d1\);marker-end:url\(#d2\);/);
    expect(svg).toContain('<marker id="d2" markerUnits="userSpaceOnUse" orient="auto" overflow="visible" markerWidth="12.5"');
  });

  it('dashes the registered line types and starts at the initial offset', () => {
    // hidden: 12 and 4 line widths (here 1.25 VDC: 0.25 mm at 0.2 mm per VDC unit); offset half the pattern
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 2, B().i16(12)).el(5, 40, B().real(0.5)).el(4, 1, B().i16(0, 0, 100, 0))));
    expect(svg).toContain('stroke-dasharray:15 5;stroke-dashoffset:10;');
  });

  it('paints the gaps of dashes and the hatch background in the auxiliary colour when TRANSPARENCY is off', () => {
    const body = (transparency: number) => (c: Cgm) => c.el(2, 2, B().i16(1)).el(3, 4, B().i16(transparency)).el(3, 3, B().u8(0, 255, 0))
      .el(5, 2, B().i16(2)).el(4, 1, B().i16(0, 0, 100, 0))
      .el(5, 22, B().i16(3)).el(5, 24, B().i16(1)).el(4, 11, B().i16(0, 0, 50, 50));
    const off = one(metafile(EXTENT, body(0))).svg;
    expect(off).toMatch(/\{fill:none;stroke:#00ff00;stroke-width:[\d.]+;\}/);
    expect(off).toMatch(/<pattern [^>]*><rect width="[\d.]+" height="[\d.]+" fill="#00ff00"\/><path d="M0 [\d.]+H/);
    const on = one(metafile(EXTENT, body(1))).svg;
    expect(on).not.toContain('#00ff00');
  });

  it('draws break lines as zigzags', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 2, B().i16(15)).el(4, 1, B().i16(0, 0, 100, 0))));
    expect(/ d="([^"]*)"/.exec(svg)![1].match(/L/g)).toHaveLength(9);
  });

  it('joins the parts of a compound line into one path', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 2, B().i16(2)).el(0, 15).el(4, 1, B().i16(0, 0, 10, 0)).el(4, 1, B().i16(10, 0, 10, 10)).el(0, 16)));
    expect(svg).toContain('d="M0 500L10 500L10 500L10 490"');
  });
});

describe('fills', () => {
  const polygon = (c: Cgm) => c.el(4, 7, B().i16(0, 0, 100, 0, 100, 100, 0, 100));

  it('draws parallel and elliptical interpolated interiors as gradients', () => {
    const parallel = one(metafile(EXTENT, (c) => polygon(c.el(5, 22, B().i16(6)).el(5, 43, B().i16(1, 100, 0, 1).real(1).u8(2, 4))))).svg;
    expect(parallel).toContain('<linearGradient id="d1" gradientUnits="userSpaceOnUse" x1="0" y1="500" x2="100" y2="500"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>');
    expect(parallel).toContain('fill:url(#d1);');
    const elliptical = one(metafile(EXTENT, (c) => polygon(c.el(5, 22, B().i16(6)).el(5, 43, B().i16(2, 100, 0, 0, 50, 1).real(1).u8(2, 4))))).svg;
    expect(elliptical).toContain('<radialGradient id="d1" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="matrix(100 0 0 -50 0 500)">');
  });

  it('draws the triangular interpolated interior as an image', () => {
    const { svg } = one(metafile(EXTENT, (c) => polygon(c.el(5, 22, B().i16(6)).el(5, 43, B().i16(3, 100, 0, 0, 100, 0).u8(2, 3, 4)))));
    expect(svg).toMatch(/<pattern id="d1" patternUnits="userSpaceOnUse" width="1000" height="500"><image width="1000" height="500" preserveAspectRatio="none" xlink:href="data:image\/png;base64,/);
  });

  it('fills with a geometric pattern: the segment as the tile', () => {
    const { svg } = one(metafile(EXTENT, (c) => polygon(c.el(0, 6, B().i16(1)).el(4, 1, B().i16(0, 0, 10, 10)).el(0, 7)
      .el(2, 19, B().i16(1, 1, 0, 0, 10, 10)).el(5, 22, B().i16(5)).el(5, 25, B().i16(1)))));
    expect(svg).toContain('<pattern id="d1" patternUnits="userSpaceOnUse" width="10" height="10" patternTransform="matrix(1 0 0 1 0 500)"><use xlink:href="#seg-1" transform="translate(0 -490)"/></pattern>');
  });

  it('draws defined hatches: gaps, line widths and line types', () => {
    // duty cycle 30, gaps 1 and 2: lines at 0 and 10, 10 wide; the second dashed
    const { svg } = one(metafile(EXTENT, (c) => polygon(c.el(2, 18, B().i16(-1, 0, 1, 0, 0, 1, 30, 2, 1, 2, 1, 2)).el(5, 22, B().i16(3)).el(5, 24, B().i16(-1)))));
    expect(svg).toContain('<pattern id="d1" patternUnits="userSpaceOnUse" width="120" height="30" patternTransform="translate(0 500) rotate(0)">'
      + '<path d="M0 0H120" stroke="#000000" stroke-width="10" fill="none"/><path d="M0 10H120" stroke="#000000" stroke-width="10" fill="none" stroke-dasharray="80 40"/>');
  });
});

describe('text', () => {
  it('scores text', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 41, B().i16(1, 1, 3, 1)).el(4, 4, B().i16(100, 100, 1).str('A'))));
    expect(svg).toContain('text-decoration="underline line-through"');
  });

  it('draws kendot as a dot above each character, beside it on vertical paths', () => {
    const kendot = (path: number) => one(metafile(EXTENT, (c) => c.el(5, 15, B().i16(20)).el(5, 17, B().i16(path)).el(5, 41, B().i16(4, 1))
      .el(4, 4, B().i16(100, 100, 1).str('A B')))).svg;
    const svg = kendot(0);
    expect(svg).not.toContain('text-decoration');
    const dots = [...svg.matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)"/g)].map((x) => [Number(x[1]), Number(x[2])]);
    expect(dots).toHaveLength(2);
    // above the baseline, the second after the first
    expect(dots[0][1]).toBeLessThan(-20);
    expect(dots[1][0]).toBeGreaterThan(dots[0][0]);
    const vertical = [...kendot(3).matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)"/g)].map((x) => [Number(x[1]), Number(x[2])]);
    expect(vertical).toHaveLength(2);
    expect(vertical[0][0]).toBeGreaterThan(0);
    expect(vertical[1][1]).toBeGreaterThan(vertical[0][1]);
  });

  it('writes text with the orientation as a matrix', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 15, B().i16(20)).el(4, 4, B().i16(100, 100, 1).str('A&B'))));
    expect(svg).toMatch(/<text transform="matrix\(1 0 0 1 100 400\)"[^>]*>A&amp;B<\/text>/);
  });

  it('fits restricted text to its box', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 42, B().i16(2)).el(4, 5, B().i16(300, 20, 100, 100, 1).str('Hello'))));
    expect(svg).toContain('textLength="300"');
  });

  it('reads UTF-16 strings after the BEGIN METAFILE escape', () => {
    const bytes = new Cgm().el(0, 1, B().u8(6, 0x1b, 0x25, 0x2f, 0x4c, 0, 0x74)).el(1, 1, B().i16(4))
      .picture('p', EXTENT, (c) => c.el(4, 4, B().i16(100, 100, 1).u8(4, 0x65, 0xe5, 0x67, 0x2c))).end();
    expect(cgmToSvg(bytes).pictures[0].svg).toContain('>日本</text>');
  });

  it('decodes text by the character sets of G0 and G1', () => {
    expect(decodeText(Uint8Array.of(0x41, 0xc0), { type: 0, designation: 'B' }, { type: 1, designation: 'L' })).toBe('AР');
    expect(decodeText(Uint8Array.of(0x23, 0x0e, 0x40, 0x0f), { type: 0, designation: 'A' }, { type: 1, designation: 'B' })).toBe('£Ŕ');
    expect(decodeText(Uint8Array.of(0xc3, 0xa9), { type: 4, designation: '%/I' }, undefined)).toBe('é');
    const bytes = new Cgm().begin().el(1, 14, B().i16(0).str('B').i16(1).str('F'))
      .picture('p', EXTENT, (c) => c.el(5, 20, B().i16(2)).el(4, 4, B().i16(100, 100, 1).u8(2, 0x41, 0xe1))).end();
    expect(cgmToSvg(bytes).pictures[0].svg).toContain('>Aα</text>');
  });

  it('measures text with the widths of the standard PDF fonts', () => {
    const helvetica = fontFace('Helvetica');
    expect(textWidth('W', helvetica)).toBe(0.944);
    expect(textWidth('i', helvetica)).toBe(0.222);
    expect(textWidth('W', fontFace('Times-Roman'))).toBe(0.944);
    expect(textWidth('ii', fontFace('Courier'))).toBe(1.2);
    expect(textWidth('日', helvetica)).toBe(1);
  });

  it('takes family, weight, width, design group and structure from FONT PROPERTIES', () => {
    const face = fontFace('Arial', { family: 'Futura', weight: 7, width: 3, designGroup: [4, 1, 2], structure: 2 });
    expect(face).toMatchObject({ family: 'Futura, Times, serif', weight: 'bold', stretch: 'condensed', serif: true, outline: true });
    const bytes = new Cgm().begin().el(1, 13, B().str('Helvetica'))
      .el(1, 21, B().i16(1, 1).sdr([11, [1]]).i16(6, 1).sdr([6, [7]]).i16(14, 1).sdr([6, [2]]))
      .picture('p', EXTENT, (c) => c.el(4, 4, B().i16(100, 100, 1).str('A'))).end();
    const svg = cgmToSvg(bytes).pictures[0].svg;
    expect(svg).toContain('font-weight="bold"');
    expect(svg).toContain('fill="none" stroke="#000000"');
  });

  it('places the characters along a compound text path', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 15, B().i16(20)).el(3, 18, B().i16(2))
      .el(0, 17).el(4, 1, B().i16(100, 100, 300, 300)).el(0, 18)
      .el(4, 4, B().i16(100, 100, 1).str('AB'))));
    expect(svg).not.toContain('<path');
    const chars = [...svg.matchAll(/<text transform="matrix\(([^)]*)\)"[^>]*>(\w)<\/text>/g)];
    expect(chars.map((x) => x[2])).toEqual(['A', 'B']);
    // the base turned to the path at 45°
    const [a, b] = chars[0][1].split(' ').map(Number);
    expect(a).toBeCloseTo(Math.SQRT1_2, 5);
    expect(b).toBeCloseTo(-Math.SQRT1_2, 5);
  });

  it('fits vertical restricted text to the box height', () => {
    const { svg } = one(metafile(EXTENT, (c) => c.el(5, 15, B().i16(20)).el(5, 17, B().i16(3))
      .el(4, 5, B().i16(20, 100, 100, 400, 1).str('ABCDEFGHIJ'))));
    const size = Number(/font-size="([\d.]+)"/.exec(svg)?.[1]);
    expect(size).toBeLessThan(20 / 0.7);
    expect(size).toBeGreaterThan(5);
  });

  it('uses 1 for a zero expansion factor and a perpendicular for a zero base vector', () => {
    const r = one(metafile(EXTENT, (c) => c.el(5, 12, B().real(0)).el(5, 16, B().i16(0, 1, 0, 0)).el(4, 4, B().i16(100, 100, 1).str('4'))));
    expect(r.svg).toContain('matrix(1 0 0 1 100 400)');
    expect(r.warnings).toContain('CGM: CHARACTER EXPANSION FACTOR: 0 is not positive: 1 is used');
  });
});

describe('hotspots', () => {
  const bytes = metafile(EXTENT, (c) => c
    .el(0, 21, B().str('obj 1').str('grobject').i16(1))
    .el(9, 1, B().str('name').sdr([13, ['Valve']]))
    .el(9, 1, B().str('screentip').sdr([13, ['The valve']]))
    .el(9, 1, B().str('linkuri').sdr([13, ['#dm1', 'Data module', '_replace']]))
    .el(9, 1, B().str('region').sdr([6, [1]], [16, [100, 100, 300, 200]]))
    .el(0, 22)
    .el(4, 1, B().i16(150, 150, 250, 150))
    .el(0, 23)
    .el(0, 21, B().str('l1').str('layer').i16(1))
    .el(9, 1, B().str('visibility').sdr([5, [0]]))
    .el(0, 22)
    .el(0, 23));

  it('returns the objects with names, links, regions and boxes', () => {
    const { picture } = one(bytes);
    expect(picture.hotspots).toEqual([{
      id: 'obj 1', svgId: 'obj_1', type: 'grobject', name: 'Valve', screentip: 'The valve',
      links: [{ uri: '#dm1', description: 'Data module', behaviour: '_replace' }],
      regions: [{ type: 'rectangle', d: 'M100 400L300 400L300 300L100 300Z' }],
      bbox: [100, 300, 200, 100],
      attributes: { name: 'Valve', screentip: 'The valve', linkuri: '#dm1 Data module _replace', region: '1 100 100 300 200' },
    }]);
  });

  it('writes them as groups with a title, a link and an invisible region', () => {
    const { svg } = one(bytes);
    expect(svg).toContain('<g id="obj_1" class="cgm-grobject" data-cgm-name="Valve"><title>The valve</title><a xlink:href="#dm1" xlink:title="Data module">');
    expect(svg).toContain('<path class="cgm-region" d="M100 400L300 400L300 300L100 300Z"');
    expect(svg).toContain('<g id="l1" class="cgm-layer">');
  });
});

describe('tiles', () => {
  /** BEGIN TILE ARRAY at (100, 400): one tile of 8 × 2 cells of 1 VDC unit, rows downwards; image `w` × 2 cells. */
  const array = (c: Cgm, w = 8) => c.el(0, 19, B().i16(100, 400, 0, 1, 1, 1, 8, 2).real(1, 1).i16(0, 0, w, 2));
  /** The RGBA pixels of the PNG of the first image. */
  const pixels = (svg: string): number[] => {
    const uri = /<image [^>]*xlink:href="data:image\/png;base64,([^"]+)"/.exec(svg)![1];
    const png = Buffer.from(uri, 'base64');
    const idat = png.indexOf('IDAT');
    const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
    const w = png.readUInt32BE(16);
    const out: number[] = [];
    for (let y = 0; y < png.readUInt32BE(20); y++) out.push(...raw.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1)));
    return out;
  };
  const black = [0, 0, 0, 255];
  const white = [255, 255, 255, 255];

  it('places a bitonal bitmap tile: background and foreground colours', () => {
    const { svg, warnings } = one(metafile(EXTENT, (c) => array(c).el(4, 28, B().i16(5, 0).u8(0, 1, 0, 0x0f, 0xf0)).el(0, 20)));
    expect(warnings).toEqual([]);
    expect(svg).toContain('<g class="cgm-tile-array">\n<image width="8" height="2" preserveAspectRatio="none" transform="matrix(1 0 0 1 100 100)"');
    const p = pixels(svg);
    expect(p.slice(0, 32)).toEqual([...white, ...white, ...white, ...white, ...black, ...black, ...black, ...black]);
    expect(p.slice(32)).toEqual([...black, ...black, ...black, ...black, ...white, ...white, ...white, ...white]);
  });

  it('decodes CCITT T.6 with the pdf.js decoder', () => {
    // row 1: horizontal mode, 4 white, 4 black; row 2: two vertical 0; end of facsimile block
    const t6 = [0x36, 0xf0, 0x01, 0x00, 0x10];
    expect([...bitonalCells(2, Uint8Array.from(t6), 0, 8, 2, 0)!]).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1]);
    const { svg } = one(metafile(EXTENT, (c) => array(c).el(4, 28, B().i16(2, 0).u8(0, 1, 0, ...t6)).el(0, 20)));
    expect(pixels(svg).slice(12, 20)).toEqual([...white.slice(0, 4), ...black]);
  });

  it('pads rows to a multiple of the row padding cells, runs go on over rows', () => {
    // 6 cells a row, padded to 8
    expect([...bitonalCells(5, Uint8Array.from([0xf0, 0x0f]), 0, 6, 2, 8)!]).toEqual([1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1]);
    // one run of 8 foreground cells (count of 8 bits, then 1 bit) fills two rows of 4
    expect([...bitonalCells(6, Uint8Array.from([0x08, 0x80]), 0, 4, 2, 0, 8)!]).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it('reads run length colour tiles with the run count bits of the parameters', () => {
    // direct colour; one row of 8: 5 red, 3 green, counts of 8 bits
    const { svg } = one(metafile(EXTENT, (c) => array(c).el(2, 2, B().i16(1))
      .el(4, 29, B().i16(6, 0, 8).sdr([6, [8]]).u8(5, 255, 0, 0, 3, 0, 255, 0, 8, 0, 0, 255)).el(0, 20)));
    const p = pixels(svg);
    expect(p.slice(0, 4)).toEqual([255, 0, 0, 255]);
    expect(p.slice(28, 32)).toEqual([0, 255, 0, 255]);
    expect(p.slice(32, 36)).toEqual([0, 0, 255, 255]);
  });

  it('embeds JPEG tiles and rebuilds PNG tiles from their IHDR parameter', () => {
    const original = png(1, 1, Uint8Array.from([1, 2, 3, 255]));
    const ihdr = original.subarray(8, 33);
    expect(pngOfTile(Uint8Array.from([0, 0x14, 0, 1, ...ihdr, 0]), original.subarray(33))).toEqual(original);
    expect(pngOfTile(new Uint8Array(0), original)).toBe(original);
    const { svg } = one(metafile(EXTENT, (c) => array(c).el(4, 29, B().i16(7, 0, 8).u8(0, 0xff, 0xd8, 0xff, 0xd9)).el(0, 20)));
    expect(svg).toContain('xlink:href="data:image/jpeg;base64,/9j/2Q=="');
  });

  it('makes the transparent cell colour of a PNG tile transparent with a tRNS chunk', () => {
    const rgb = Uint8Array.from([0, 0, 0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0]);
    new DataView(rgb.buffer).setUint32(0, 1);
    rgb.set([8, 2], 8);
    const file = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', rgb), ...chunk('IDAT', deflateSync(Uint8Array.from([0, 255, 0, 0, 0, 0, 255])))]);
    const out = pngTransparent(file, [255, 0, 0])!;
    expect(Buffer.from(out).indexOf('tRNS')).toBe(37);
    expect([...out.subarray(41, 47)]).toEqual([0, 255, 0, 0, 0, 0]);
    expect(pngTransparent(png(1, 1, Uint8Array.from([1, 2, 3, 255])), [1, 2, 3])).toBeUndefined();
  });

  it('decodes PNGs with alpha, row filters and interlace to clear the transparent cell colour', () => {
    const out = pngWithTransparent(png(2, 1, Uint8Array.from([1, 2, 3, 200, 9, 9, 9, 255])), [1, 2, 3])!;
    expect([...decodePng(out)!.rgba]).toEqual([1, 2, 3, 0, 9, 9, 9, 255]);
    // no pixel of that colour: unchanged
    const plain = png(1, 1, Uint8Array.from([9, 9, 9, 255]));
    expect(pngWithTransparent(plain, [1, 2, 3])).toBe(plain);
    const file = (ihdr: number[], raw: number[]) => {
      const h = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, ...ihdr]);
      new DataView(h.buffer).setUint32(0, 2);
      new DataView(h.buffer).setUint32(4, 2);
      return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', h), ...chunk('IDAT', deflateSync(Uint8Array.from(raw)))]);
    };
    // RGB, row 1 sub, row 2 Paeth
    const rgb = decodePng(file([8, 2, 0, 0, 0], [1, 10, 20, 30, 5, 5, 5, 4, 1, 1, 1, 0, 0, 0]))!;
    expect([...rgb.rgba]).toEqual([10, 20, 30, 255, 15, 25, 35, 255, 11, 21, 31, 255, 15, 25, 35, 255]);
    // grey, Adam7: passes 1, 6, 7
    const grey = decodePng(file([8, 0, 0, 0, 1], [0, 10, 0, 20, 0, 30, 40]))!;
    expect([0, 4, 8, 12].map((i) => grey.rgba[i])).toEqual([10, 20, 30, 40]);
  });

  it('clips the tiles to the image and warns of other compressions', () => {
    const r = one(metafile(EXTENT, (c) => array(c, 6).el(4, 29, B().i16(8, 0, 8).u8(0)).el(0, 20)));
    expect(r.svg).toMatch(/<clipPath id="d1"><path d="M100 100L106 100L106 102L100 102Z"\/><\/clipPath>/);
    expect(r.svg).toContain('<g class="cgm-tile-array" clip-path="url(#d1)">');
    expect(r.warnings).toEqual(['CGM: TILE LZW: not supported: the tile is not drawn']);
  });
});

describe('warnings', () => {
  it('skips NO-OP elements', () => {
    expect(one(metafile(EXTENT, (c) => c.el(0, 0, [0, 0]).el(4, 1, B().i16(0, 0, 1, 1)))).warnings).toEqual([]);
  });

  it('counts the unsupported elements', () => {
    const r = one(metafile(EXTENT, (c) => c.el(4, 27, B().i16(1, 0, 0)).el(4, 27, B().i16(1, 0, 0))));
    expect(r.warnings).toEqual(['CGM: POLYSYMBOL (2x) not supported: external symbol libraries (not in WebCGM)']);
  });

  it('skips an element that cannot be read', () => {
    const r = one(metafile(EXTENT, (c) => c.el(4, 4, B().i16(1)).el(4, 1, B().i16(0, 0, 1, 1))));
    expect(r.warnings[0]).toMatch(/^CGM: TEXT: cannot be read/);
    expect(r.svg).toContain('<path ');
  });
});

describe('untrusted input', () => {
  // CELL ARRAY: P, Q, R, nx, ny, local colour precision 8, packed; then the cell data
  const cellArray = (n: number, data: number[] = []) => B().i16(0, 100, 100, 0, 100, 100, n, n, 8, 1).u8(...data);

  it('does not allocate for cells a tiny file only declares', () => {
    const t = performance.now();
    const r = one(metafile(EXTENT, (c) => c.el(4, 9, cellArray(30000))));
    expect(performance.now() - t).toBeLessThan(1000);
    expect(r.svg).not.toContain('<image');
    expect(r.warnings).toEqual(['CGM: CELL ARRAY size: 30000 × 30000 cells, more than 16777216: not drawn']);
    expect(one(metafile(EXTENT, (c) => c.el(4, 9, cellArray(1000)))).warnings).toEqual(['CGM: CELL ARRAY data: the data is shorter than 1000 × 1000 cells need: not drawn']);
  });

  it('limits raster images to maxPixels', () => {
    // 4 × 4 cells, rows padded to 16 bits: 4 bytes a row
    const bytes = metafile(EXTENT, (c) => c.el(4, 9, cellArray(4, new Array(16).fill(1))));
    expect(one(bytes).svg).toContain('<image width="4" height="4"');
    const small = cgmToSvg(bytes, { maxPixels: 15 });
    expect(small.pictures[0].svg).not.toContain('<image');
    expect(small.warnings).toEqual(['CGM: CELL ARRAY size: 4 × 4 cells, more than 15: not drawn']);
    expect(decodePng(png(10, 10, new Uint8Array(400)), 99)).toBeUndefined();
    expect(decodePng(png(10, 10, new Uint8Array(400)), 100)?.width).toBe(10);
  });

  it('does not inflate beyond a limit', () => {
    const bomb = deflateSync(new Uint8Array(1_000_000));
    expect(() => inflate(new Uint8Array(bomb), 1000)).toThrow('inflate: more than 1000 bytes');
  });

  it('writes only links of safe schemes to the SVG; the hotspot keeps the link', () => {
    const link = (uri: string, options?: { linkSchemes: string[] }) => cgmToSvg(metafile(EXTENT, (c) => c
      .el(0, 21, B().str('o').str('grobject').i16(1)).el(9, 1, B().str('linkuri').sdr([13, [uri]]))
      .el(0, 22).el(4, 1, B().i16(0, 0, 10, 10)).el(0, 23)), options);
    for (const uri of ['javascript:alert(1)', 'java\tscript:alert(1)', ' JavaScript:x', 'data:text/html,x', 'vbscript:x']) {
      const r = link(uri);
      expect(r.pictures[0].svg, uri).not.toContain('<a ');
      expect(r.pictures[0].hotspots[0].links[0].uri).toBe(uri);
      expect(r.warnings[0]).toMatch(/links are not written to the SVG/);
    }
    for (const uri of ['https://example.com/a', 'http://x', 'mailto:a@b.c', '#dm1', 'DMC-A.XML', '../b.html']) expect(link(uri).pictures[0].svg, uri).toContain('<a xlink:href=');
    expect(link('myapp:open', { linkSchemes: ['myapp'] }).pictures[0].svg).toContain('<a xlink:href="myapp:open"');
  });

  it('never throws for truncated or corrupted metafiles', () => {
    const bytes = metafile(EXTENT, (c) => c
      .el(5, 4, [2]).el(4, 1, B().i16(0, 0, 100, 100, 200, 0)).el(5, 22, B().i16(3)).el(4, 7, B().i16(0, 0, 50, 0, 50, 50))
      .el(4, 15, B().i16(500, 250, 100)).el(5, 15, B().i16(20)).el(4, 4, B().i16(100, 100, 1).str('Text'))
      .el(4, 9, cellArray(4, new Array(16).fill(1)))
      .el(0, 21, B().str('o').str('grobject').i16(1)).el(9, 1, B().str('region').sdr([6, [1]], [16, [0, 0, 10, 10]])).el(0, 22).el(0, 23));
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    for (let v = 0; v < 2000; v++) {
      const b = bytes.slice(0, v % 3 === 0 ? rnd(bytes.length) : bytes.length);
      for (let k = v % 3 === 0 ? 0 : 1 + rnd(6); k > 0 && b.length; k--) b[rnd(b.length)] = rnd(256);
      expect(() => cgmToSvg(b), `variant ${v}`).not.toThrow();
    }
  });
});

describe('README', () => {
  it('lists the support of every element as ELEMENTS says (node support-tables.ts)', () => {
    const readme = readFileSync(README, 'utf8');
    expect(readme).toBe(withSupportTables(readme));
    for (const e of ELEMENTS) expect(readme).toContain(`| ${e.cls}/${e.id} | ${e.name} |`);
  });
});
