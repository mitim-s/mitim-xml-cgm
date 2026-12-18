// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// Binary CGM to SVG: one SVG per picture. The element support is listed in elements.ts (and the README).

import { CgmError, type Command, commands, DEFAULT_PRECISIONS, latin1, Params, type Precisions, type RawColour, type RealFormat, readSdr, SDR, type SdrMember } from './binary.ts';
import { elementInfo } from './elements.ts';
import { alongPolyline, arcData, type Box, circleThrough, ellipseAxes, ellipseParameter, emptyBox, extendBox, flattenPath, fmt, hyperbolaPoints, Mapping, mergeBox, nearestArcLength, norm, polylineData, type Pt, splinePoints, threePointSweep } from './geometry.ts';
import { BitReader, dataUri, png } from './raster.ts';
import { decodeText, stringEncoding } from './charset.ts';
import { D65, labToXyz, luvToXyz, relatedToRgb, xyzToRgb, type Xyz } from './colour.ts';
import { bitonalCells, colourCells, COMPRESSION, pngOfTile, pngWithTransparent, type TileArray } from './tiles.ts';
import { CAP, FONT_HEIGHT, fontFace, type FontProps, symbolText, textWidth, verticalOffset, xml } from './text.ts';

export type CgmOptions = {
  /** the size in mm of the longer side of a picture without metric scaling; default 200 */
  size?: number;
  /** prefix of the SVG ids, for several SVGs in one document; default "" */
  idPrefix?: string;
  /** the most cells of one raster image (cell array, pattern, tile, PNG); larger ones are not drawn; default 16 777 216 (4096²) */
  maxPixels?: number;
  /** URI schemes of hotspot links written as SVG links; links without a scheme (relative, #id) always are; default http, https, mailto, ftp */
  linkSchemes?: string[];
};

const MAX_PIXELS = 4096 * 4096;
const LINK_SCHEMES = ['http', 'https', 'mailto', 'ftp'];

export type HotspotLink = { uri: string; description?: string; behaviour?: string };
export type HotspotRegion = { type: 'rectangle' | 'ellipse' | 'polygon' | 'polybezier'; d: string };

/** An application structure (WebCGM layer, object, …) of a picture. */
export type Hotspot = {
  /** the application structure id in the CGM */
  id: string;
  /** its id in the SVG */
  svgId: string;
  /** grobject, layer, para, subpara, grnode, … */
  type: string;
  name?: string;
  screentip?: string;
  links: HotspotLink[];
  /** the hotspot shapes (WebCGM "region"), SVG path data */
  regions: HotspotRegion[];
  /** x, y, width, height in the SVG user space: of the regions, else of the drawn content */
  bbox?: [number, number, number, number];
  /** every attribute as text */
  attributes: Record<string, string>;
};

export type SvgPicture = {
  name: string;
  svg: string;
  /** with unit: mm */
  width: string;
  height: string;
  viewBox: [number, number, number, number];
  hotspots: Hotspot[];
};

export type CgmConversion = {
  version: number;
  description: string;
  /** the WebCGM profile of the description ("ProfileId:…"), eg S1000D, WebCGM, ATA GRAPHICS.GREXCHANGE */
  profile?: string;
  fonts: string[];
  pictures: SvgPicture[];
  warnings: string[];
};

type Size = { mode: number; value: number };

type Attr = {
  lineType: number; lineWidth: Size; lineColour: RawColour; lineCap: number; lineJoin: number; lineOffset: number;
  markerType: number; markerSize: Size; markerColour: RawColour;
  edgeType: number; edgeWidth: Size; edgeColour: RawColour; edgeVisible: boolean; edgeCap: number; edgeJoin: number; edgeOffset: number;
  interiorStyle: number; fillColour: RawColour; hatchIndex: number; patternIndex: number; fillRef?: Pt; patternSize?: [Pt, Pt];
  interpolated?: Interpolated;
  textColour: RawColour; charHeight?: number; up: Pt; base: Pt; textPath: number; scores: number[];
  hAlign: number; vAlign: number; hCont: number; vCont: number; expansion: number; spacing: number; fontIndex: number;
  restrictedType: number; charSet: number; altCharSet: number;
  transparency: boolean; auxiliary: RawColour; clip: boolean; clipRect?: [Pt, Pt]; mitre: number;
};

type Pic = {
  vdcInteger: number; vdcReal: RealFormat; colourMode: 'indexed' | 'direct';
  metric: boolean; factor: number; lineMode: number; markerMode: number; edgeMode: number; interiorMode: number;
  extent?: [Pt, Pt]; background: number[];
  attr: Attr;
  colours: Map<number, number[]>;
  lineTypes: Map<number, { cycle: number; dashes: number[] }>;
  hatches: Map<number, Hatch>;
  patterns: Map<number, { nx: number; ny: number; colours: RawColour[] }>;
  geometricPatterns: Map<number, { segment: number; extent: [Pt, Pt] }>;
  transparentCell?: RawColour;
};

/** HATCH STYLE DEFINITION: directions, the duty cycle (in its interior style specification mode) and per hatch line its gap and line type. */
type Hatch = { cross: boolean; dirs: [Pt, Pt]; cycle: number; mode: number; gaps: number[]; types: number[] };

/** INTERPOLATED INTERIOR: style 1 parallel, 2 elliptical, 3 triangular; the geometry as VDC offsets from the fill reference point. */
type Interpolated = { style: number; geometry: Pt[]; stages: number[]; colours: RawColour[] };

const ABSOLUTE = 0;
const SCALED = 1;
const FRACTIONAL = 2;
const MM = 3;

const initialAttr = (): Attr => ({
  lineType: 1, lineWidth: { mode: -1, value: 1 }, lineColour: { index: 1 }, lineCap: 1, lineJoin: 1, lineOffset: 0,
  markerType: 3, markerSize: { mode: -1, value: 1 }, markerColour: { index: 1 },
  edgeType: 1, edgeWidth: { mode: -1, value: 1 }, edgeColour: { index: 1 }, edgeVisible: false, edgeCap: 1, edgeJoin: 1, edgeOffset: 0,
  interiorStyle: 0, fillColour: { index: 1 }, hatchIndex: 1, patternIndex: 1,
  textColour: { index: 1 }, up: [0, 1], base: [1, 0], textPath: 0, scores: [],
  hAlign: 0, vAlign: 0, hCont: 0, vCont: 0, expansion: 1, spacing: 0, fontIndex: 1, restrictedType: 1, charSet: 1, altCharSet: 1,
  transparency: true, auxiliary: { index: 0 }, clip: true, mitre: 32767,
});

const initialPic = (): Pic => ({
  vdcInteger: 16, vdcReal: { fixed: true, bits: 32 }, colourMode: 'indexed',
  metric: false, factor: 1, lineMode: SCALED, markerMode: SCALED, edgeMode: SCALED, interiorMode: ABSOLUTE,
  background: [255, 255, 255],
  attr: initialAttr(),
  colours: new Map(),
  lineTypes: new Map(),
  hatches: new Map(),
  patterns: new Map(),
  geometricPatterns: new Map(),
});

/**
 * Dash lists in line widths: the line types of ISO/IEC 8632-1 (2 to 5) and the registered ones of WebCGM (9 stitch,
 * 10 chain, 11 center, 12 hidden, 13 phantom), proportioned after the CGM Open / NIST test suite references.
 */
const DASHES: Record<number, number[]> = {
  2: [8, 4], 3: [1, 3], 4: [8, 3, 1, 3], 5: [8, 3, 1, 3, 1, 3],
  9: [6, 4], 10: [12, 4, 6, 4], 11: [24, 5, 6, 5], 12: [12, 4], 13: [24, 3, 6, 3, 6, 3],
};

/** The registered line types with end symbols: 6 single arrow, 7 single dot, 8 double arrow (solid lines). */
const LINE_ENDS: Record<number, { start?: 'arrow'; end: 'arrow' | 'dot' }> = { 6: { end: 'arrow' }, 7: { end: 'dot' }, 8: { start: 'arrow', end: 'arrow' } };

const DEFAULT_TABLE = ['#ffffff', '#000000', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff'];

const hex2 = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');

/** One open SVG element of the body with the bounds of what is drawn inside. */
type Open = { close: string; box: Box; aps?: ApsOpen };

type ApsOpen = { hotspot: Hotspot; regionBox: Box; record: boolean };

type Text = { pos: Pt; restricted?: Pt; pieces: Array<{ text: string; attr: Attr }> };

type Figure = { d: string; box: Box };

/** The SVG being written for one picture. */
class Out {
  body: string[] = [];
  defs: string[] = [];
  readonly css = new Map<string, string>();
  readonly defKeys = new Map<string, string>();
  pending?: { key: string; head: string; d: string[] };
  readonly stack: Open[] = [{ close: '', box: emptyBox() }];
  readonly ids = new Set<string>();
  readonly prefix: string;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  cls(decl: string): string {
    let c = this.css.get(decl);
    if (!c) {
      c = `${this.prefix}s${this.css.size + 1}`;
      this.css.set(decl, c);
    }
    return c;
  }

  /** A definition (pattern, clip path) once per key; its id. */
  def(key: string, make: (id: string) => string): string {
    let id = this.defKeys.get(key);
    if (!id) {
      id = `${this.prefix}d${this.defKeys.size + 1}`;
      this.defKeys.set(key, id);
      this.defs.push(make(id));
    }
    return id;
  }

  flush() {
    if (!this.pending) return;
    this.body.push(`${this.pending.head} d="${this.pending.d.join('')}"/>`);
    this.pending = undefined;
  }

  /** The auxiliary colour while TRANSPARENCY is off, else undefined. */
  auxiliary?: () => string | undefined;

  /** A path; strokes of the same style that follow each other become one path. */
  path(d: string, decl: string, extra: string, merge: boolean) {
    if (!d) return;
    const aux = decl.includes('stroke-dasharray') ? this.auxiliary?.() : undefined;
    if (aux) {
      // TRANSPARENCY off: the gaps of the dashes in the auxiliary colour, a solid stroke below
      const keep = decl.split(';').filter((p) => /^stroke-(width|linecap|linejoin|miterlimit):/.test(p));
      this.path(d, `fill:none;stroke:${aux};${keep.join(';')};`, extra, false);
      merge = false;
    }
    const head = `<path class="${this.cls(decl)}"${extra}`;
    if (merge) {
      if (this.pending?.key === head) {
        this.pending.d.push(d);
        return;
      }
      this.flush();
      this.pending = { key: head, head, d: [d] };
      return;
    }
    this.flush();
    this.body.push(`${head} d="${d}"/>`);
  }

  raw(s: string) {
    this.flush();
    this.body.push(s);
  }

  open(tag: string, close: string, aps?: ApsOpen) {
    this.raw(tag);
    this.stack.push({ close, box: emptyBox(), aps });
  }

  close(): Open | undefined {
    if (this.stack.length <= 1) return undefined;
    this.flush();
    const o = this.stack.pop()!;
    this.body.push(o.close);
    mergeBox(this.box, o.box);
    return o;
  }

  get box(): Box {
    return this.stack[this.stack.length - 1].box;
  }

  extend(pts: Pt[]) {
    for (const p of pts) extendBox(this.box, p);
  }

  uniqueId(id: string): string {
    let s = this.prefix + (id.replace(/[^A-Za-z0-9_.\-]/g, '_') || 'aps');
    if (!/^[A-Za-z_]/.test(s)) s = '_' + s;
    let u = s;
    for (let i = 2; this.ids.has(u); i++) u = `${s}-${i}`;
    this.ids.add(u);
    return u;
  }
}

/** Converts a binary CGM to SVG, one per picture. */
export function cgmToSvg(bytes: Uint8Array, options: CgmOptions = {}): CgmConversion {
  return new Converter(options).run(bytes);
}

class Converter {
  readonly warnings: string[] = [];
  readonly skipped = new Map<string, { n: number; note?: string }>();
  readonly failed = new Map<string, string>();
  protected global: Precisions = { ...DEFAULT_PRECISIONS };
  protected version = 1;
  protected description = '';
  protected fonts: string[] = [];
  protected fontProps = new Map<number, FontProps>();
  protected charSets: Array<{ type: number; designation: string }> = [];
  protected colourModel = 1;
  protected cve?: { min: number[]; max: number[] };
  // CIELAB, CIELUV, RGB-related: scale and offset per component (COLOUR VALUE EXTENT)
  protected scaleOffset?: number[];
  protected calibration: { white?: Xyz; matrix2?: number[] } = {};
  protected defaults = initialPic();
  protected pic = initialPic();
  protected pictures: SvgPicture[] = [];
  // the picture being written
  protected out?: Out;
  protected m?: Mapping;
  protected mmPerVdc = 1;
  protected name = '';
  protected hotspots: Hotspot[] = [];
  protected text?: Text;
  protected figure?: Figure;
  // BEGIN COMPOUND LINE: one path, styled with the attributes at its start
  protected compound?: Figure & { decl?: string; clip?: string };
  // BEGIN COMPOUND TEXT PATH: the reference path of later text, not drawn
  protected compoundText?: { d: string };
  protected textPathPoints?: Pt[];
  protected textPathMode = 0;
  protected connect = false;
  protected contexts = new Map<number, Attr>();
  protected aps: { id: string; type: string; attrs: Array<[string, SdrMember[]]> } | undefined;
  protected segments = new Set<number>();
  protected tiles?: { a: TileArray; u: Pt; v: Pt; origin: Pt; n: number };
  protected pictureCount = 0;
  readonly options: CgmOptions;

  constructor(options: CgmOptions) {
    this.options = options;
  }

  run(bytes: Uint8Array): CgmConversion {
    try {
      for (const c of commands(bytes)) {
        if (!this.element(c)) break;
      }
    } catch (e) {
      this.warnings.push(`CGM: ${(e as Error).message}`);
    }
    if (this.out) this.endPicture();
    for (const [name, { n, note }] of this.skipped) this.warnings.push(`CGM: ${name} (${n}x) not supported${note ? `: ${note}` : ''}`);
    for (const [name, msg] of this.failed) this.warnings.push(`CGM: ${name}: ${msg}`);
    // items end at a comma or a quote ("…", '…' or the doubled '' of some editors)
    const profile = /ProfileId:\s*([^"',]+)/.exec(this.description)?.[1]?.trim();
    return { version: this.version, description: this.description, ...(profile ? { profile } : {}), fonts: this.fonts, pictures: this.pictures, warnings: this.warnings };
  }

  protected warnOnce(key: string, message: string) {
    if (!this.failed.has(key)) this.failed.set(key, message);
  }

  protected get prec(): Precisions {
    return { ...this.global, vdcInteger: this.pic.vdcInteger, vdcReal: this.pic.vdcReal, colourMode: this.pic.colourMode };
  }

  /** Applies one element; false at END METAFILE. */
  protected element(c: Command): boolean {
    const r = new Params(c.data, this.prec);
    try {
      return this.apply(c, r);
    } catch (e) {
      const info = elementInfo(c.cls, c.id);
      this.warnOnce(info.name, e instanceof CgmError ? `cannot be read (${e.message})` : `failed (${(e as Error).message})`);
      return true;
    }
  }

  protected skip(c: Command) {
    const info = elementInfo(c.cls, c.id);
    if (info.support !== 'unsupported') return;
    const s = this.skipped.get(info.name) ?? { n: 0, note: info.note };
    s.n++;
    this.skipped.set(info.name, s);
  }

  protected apply(c: Command, r: Params): boolean {
    const a = this.pic.attr;
    switch (c.cls * 100 + c.id) {
      // delimiters
      case 0: return true;
      case 1: this.global.encoding = r.remaining ? stringEncoding(r.octets()) : undefined; return true;
      case 2: return false;
      case 3: this.beginPicture(r.remaining ? r.string() : ''); return true;
      case 4: this.beginBody(); return true;
      case 5: this.endPicture(); return true;
      case 6: this.beginSegment(r.name()); return true;
      case 7: this.out?.close(); return true;
      case 8: this.figure = { d: '', box: emptyBox() }; this.connect = false; return true;
      case 9: this.endFigure(); return true;
      case 15: this.compound = { d: '', box: emptyBox() }; return true;
      case 16: this.endCompoundLine(); return true;
      case 17: this.compoundText = { d: '' }; return true;
      case 18:
        if (this.compoundText) this.textPathPoints = flattenPath(this.compoundText.d);
        this.compoundText = undefined;
        return true;
      case 19: this.beginTileArray(r); return true;
      case 20: this.endTileArray(); return true;
      case 21: this.aps = { id: r.string(), type: r.string(), attrs: [] }; return true;
      case 22: this.beginAps(); return true;
      case 23: this.endAps(); return true;

      // metafile descriptor
      case 101: this.version = r.int(); return true;
      case 102: this.description = r.string(); return true;
      case 103: this.global.vdcType = r.enum() === 0 ? 'integer' : 'real'; return true;
      case 104: this.global.integer = r.int(); return true;
      case 105: this.global.real = realFormat(r); return true;
      case 106: this.global.index = r.int(); return true;
      case 107: this.global.colour = r.int(); return true;
      case 108: this.global.colourIndex = r.int(); return true;
      case 110: this.cve = this.colourValueExtent(r); return true;
      case 112: this.defaultsReplacement(c.data); return true;
      case 113: while (r.remaining) this.fonts.push(r.string()); return true;
      case 114: while (r.remaining) this.charSets.push({ type: r.enum(), designation: r.string() }); return true;
      case 116: this.global.name = r.int(); return true;
      case 119: {
        this.colourModel = r.index();
        this.global.colourComponents = this.colourModel === 4 ? 4 : 3;
        if (this.colourModel < 1 || this.colourModel > 5) this.warnOnce('COLOUR MODEL', `${this.colourModel}: read as RGB`);
        return true;
      }
      case 120: this.colourCalibration(r); return true;
      case 121: this.fontProperties(r); return true;

      // picture descriptor
      // the metric scaling factor is a 32-bit float, whatever the REAL PRECISION
      case 201: this.pic.metric = r.enum() === 1; this.pic.factor = r.has(32) ? r.realOf({ fixed: false, bits: 32 }) : 1; return true;
      case 202: this.pic.colourMode = r.enum() === 0 ? 'indexed' : 'direct'; return true;
      case 203: this.pic.lineMode = r.enum(); return true;
      case 204: this.pic.markerMode = r.enum(); return true;
      case 205: this.pic.edgeMode = r.enum(); return true;
      case 206: this.pic.extent = [r.point(), r.point()]; return true;
      case 207: this.pic.background = r.colourDirect(); return true;
      case 216: this.pic.interiorMode = r.enum(); return true;
      case 217: this.lineTypeDefinition(r); return true;
      case 218: this.hatchDefinition(r); return true;
      case 219: {
        const index = r.index(); const segment = r.name();
        this.pic.geometricPatterns.set(index, { segment, extent: [r.point(), r.point()] });
        return true;
      }

      // control
      case 301: this.pic.vdcInteger = r.int(); return true;
      case 302: this.pic.vdcReal = realFormat(r); return true;
      case 303: a.auxiliary = r.colour(); return true;
      case 304: a.transparency = r.enum() === 1; return true;
      case 305: a.clipRect = [r.point(), r.point()]; return true;
      case 306: a.clip = r.enum() === 1; return true;
      case 310: this.connect = false; return true;
      case 311: this.contexts.set(r.name(), structuredClone(a)); return true;
      case 312: {
        const saved = this.contexts.get(r.name());
        if (saved) this.pic.attr = structuredClone(saved);
        return true;
      }
      case 318: this.textPathMode = r.enum(); return true;
      case 319: a.mitre = r.real(); return true;
      case 320: this.pic.transparentCell = r.enum() === 1 ? r.colour() : undefined; return true;

      // primitives
      case 401: this.line(r.points(), false); return true;
      case 402: this.disjoint(r.points()); return true;
      case 403: this.markers(r.points()); return true;
      case 404: { const pos = r.point(); const final = r.enum(); this.textStart(pos, undefined, this.textString(r), final === 1); return true; }
      case 405: { const dx = r.vdc(); const dy = r.vdc(); const pos = r.point(); const final = r.enum(); this.textStart(pos, [dx, dy], this.textString(r), final === 1); return true; }
      case 406: { const final = r.enum(); this.textAppend(this.textString(r), final === 1); return true; }
      case 407: this.polygon(r.points()); return true;
      case 408: this.polygonSet(r); return true;
      case 409: this.cellArray(r); return true;
      case 411: { const p1 = r.point(); const p2 = r.point(); this.polygon([p1, [p2[0], p1[1]], p2, [p1[0], p2[1]]]); return true; }
      case 412: { const c0 = r.point(); const rad = r.vdc(); this.ellipse(c0, [rad, 0], [0, rad], 0, Math.PI * 2, undefined); return true; }
      case 413: case 414: {
        const p1 = r.point(); const p2 = r.point(); const p3 = r.point();
        this.arc3(p1, p2, p3, c.id === 14 ? r.enum() : undefined);
        return true;
      }
      case 415: case 416: case 420: {
        const centre = r.point(); const s: Pt = [r.vdc(), r.vdc()]; const e: Pt = [r.vdc(), r.vdc()]; const rad = r.vdc();
        const close = c.id === 16 ? r.enum() : undefined;
        const t0 = Math.atan2(s[1], s[0]);
        let dt = norm(Math.atan2(e[1], e[0]) - t0);
        if (c.id === 20) dt = dt === 0 ? 0 : dt - Math.PI * 2;
        if (dt !== 0) this.ellipse(centre, [rad, 0], [0, rad], t0, dt, close);
        return true;
      }
      case 417: { const centre = r.point(); const d1 = r.point(); const d2 = r.point(); this.ellipse(centre, sub(d1, centre), sub(d2, centre), 0, Math.PI * 2, undefined); return true; }
      case 418: case 419: {
        const centre = r.point(); const d1 = r.point(); const d2 = r.point();
        const s: Pt = [r.vdc(), r.vdc()]; const e: Pt = [r.vdc(), r.vdc()];
        const close = c.id === 19 ? r.enum() : undefined;
        const u = sub(d1, centre); const v = sub(d2, centre);
        const t0 = ellipseParameter(u, v, s);
        const dt = norm(ellipseParameter(u, v, e) - t0);
        if (dt !== 0) this.ellipse(centre, u, v, t0, dt, close);
        return true;
      }
      case 421: this.connect = true; return true;
      case 422: {
        const centre = r.point(); const tr = r.point(); const cj = r.point(); const s: Pt = [r.vdc(), r.vdc()]; const e: Pt = [r.vdc(), r.vdc()];
        const pts = hyperbolaPoints(centre, sub(tr, centre), sub(cj, centre), s, e);
        if (pts) this.line(pts, false);
        else this.warnOnce('HYPERBOLIC ARC', 'start or end vector outside the hyperbola: not drawn');
        return true;
      }
      case 423: {
        const t = r.point(); const s = r.point(); const e = r.point();
        const m = this.m!;
        this.shape(`M${m.p(m.pt(s))}Q${m.p(m.pt(t))} ${m.p(m.pt(e))}`, [s, t, e], false);
        return true;
      }
      case 424: case 425: {
        const order = r.int(); const n = r.int();
        const ctrl: Pt[] = [];
        for (let i = 0; i < n; i++) ctrl.push(r.point());
        const knots: number[] = [];
        for (let i = 0; i < n + order; i++) knots.push(r.real());
        const t0 = r.real(); const t1 = r.real();
        let weights: number[] | undefined;
        if (c.id === 25) {
          weights = [];
          for (let i = 0; i < n; i++) weights.push(r.real());
        }
        this.line(splinePoints(order, ctrl, knots, t0, t1, weights), false);
        return true;
      }
      case 426: this.polybezier(r.index(), r.points()); return true;
      case 428: this.bitonalTile(r); return true;
      case 429: this.tile(r); return true;

      // attributes
      case 502: a.lineType = r.index(); return true;
      case 503: a.lineWidth = this.size(r, this.pic.lineMode); return true;
      case 504: a.lineColour = r.colour(); return true;
      case 506: a.markerType = r.index(); return true;
      case 507: a.markerSize = this.size(r, this.pic.markerMode); return true;
      case 508: a.markerColour = r.colour(); return true;
      case 510: a.fontIndex = r.index(); return true;
      case 512: {
        const f = r.real();
        if (f > 0) a.expansion = f;
        else this.warnOnce('CHARACTER EXPANSION FACTOR', `${f} is not positive: 1 is used`);
        return true;
      }
      case 513: a.spacing = r.real(); return true;
      case 514: a.textColour = r.colour(); return true;
      case 515: a.charHeight = r.vdc(); return true;
      case 516: {
        const up: Pt = [r.vdc(), r.vdc()];
        const base: Pt = [r.vdc(), r.vdc()];
        if (up[0] === 0 && up[1] === 0) {
          this.warnOnce('CHARACTER ORIENTATION', 'a zero up vector: the orientation is unchanged');
          return true;
        }
        // a zero base vector: perpendicular to the up vector
        a.up = up;
        a.base = base[0] === 0 && base[1] === 0 ? [up[1], -up[0]] : base;
        return true;
      }
      case 517: a.textPath = r.enum(); return true;
      case 518: a.hAlign = r.enum(); a.vAlign = r.enum(); a.hCont = r.real(); a.vCont = r.real(); return true;
      case 519: a.charSet = r.index(); return true;
      case 520: a.altCharSet = r.index(); return true;
      case 522: a.interiorStyle = r.enum(); return true;
      case 523: a.fillColour = r.colour(); return true;
      case 524: a.hatchIndex = r.index(); return true;
      case 525: a.patternIndex = r.index(); return true;
      case 527: a.edgeType = r.index(); return true;
      case 528: a.edgeWidth = this.size(r, this.pic.edgeMode); return true;
      case 529: a.edgeColour = r.colour(); return true;
      case 530: a.edgeVisible = r.enum() === 1; return true;
      case 531: a.fillRef = r.point(); return true;
      case 532: this.patternTable(r); return true;
      case 533: {
        // height vector, width vector
        const v = [0, 1, 2, 3].map(() => this.size(r, this.pic.interiorMode).value);
        a.patternSize = [[v[0], v[1]], [v[2], v[3]]];
        return true;
      }
      case 534: this.colourTable(r); return true;
      case 537: a.lineCap = r.index(); return true;
      case 538: a.lineJoin = r.index(); return true;
      case 540: a.lineOffset = r.real(); return true;
      case 541: {
        // pairs of a score type and on/off
        const scores = new Set(a.scores);
        while (r.remaining) {
          const type = r.index();
          if (r.enum() === 1) scores.add(type);
          else scores.delete(type);
        }
        a.scores = [...scores].sort((x, y) => x - y);
        return true;
      }
      case 542: a.restrictedType = r.index(); return true;
      case 543: a.interpolated = this.interpolatedInterior(r); return true;
      case 544: a.edgeCap = r.index(); return true;
      case 545: a.edgeJoin = r.index(); return true;
      case 547: a.edgeOffset = r.real(); return true;

      case 801: this.copySegment(r); return true;
      case 901: this.aps?.attrs.push([r.string(), r.sdr()]); return true;
      default: this.skip(c); return true;
    }
  }

  // ---- descriptors

  protected colourValueExtent(r: Params): { min: number[]; max: number[] } | undefined {
    if (this.colourModel === 1 || this.colourModel === 4) return { min: r.colourDirect(), max: r.colourDirect() };
    this.scaleOffset = [0, 1, 2, 3, 4, 5].map(() => r.real());
    return undefined;
  }

  /** COLOUR CALIBRATION: the reference white (CIELAB, CIELUV) and matrix2 (RGB-related); the rest is not needed for sRGB. */
  protected colourCalibration(r: Params) {
    const selection = r.index();
    const white = [r.real(), r.real(), r.real()] as Xyz;
    const reals = (n: number) => Array.from({ length: n }, () => r.real());
    reals(9); // matrix1
    const matrix2 = reals(9);
    this.calibration = {
      ...(selection >= 2 && selection <= 6 && white[1] > 0 ? { white } : {}),
      ...(selection >= 5 && selection <= 8 ? { matrix2 } : {}),
    };
  }

  protected fontProperties(r: Params) {
    let font = 0;
    while (r.remaining) {
      const property = r.index();
      r.int(); // priority
      const values = r.sdr()[0]?.values ?? [];
      const value = values[0];
      if (property === 1 && typeof value === 'number') font = value;
      const props = this.fontProps.get(font) ?? {};
      if (property === 4 && typeof value === 'string') props.family = value;
      if (property === 5 && typeof value === 'number') props.posture = value;
      if (property === 6 && typeof value === 'number') props.weight = value;
      if (property === 7 && typeof value === 'number') props.width = value;
      if (property === 13) props.designGroup = values.filter((v): v is number => typeof v === 'number');
      if (property === 14 && typeof value === 'number') props.structure = value;
      this.fontProps.set(font, props);
    }
  }

  /** METAFILE DEFAULTS REPLACEMENT: its elements set the defaults of every picture. */
  protected defaultsReplacement(data: Uint8Array) {
    const pic = this.pic;
    this.pic = this.defaults;
    try {
      for (const c of commands(data)) this.element(c);
    } finally {
      this.pic = pic;
    }
  }

  protected size(r: Params, mode: number): Size {
    return { mode, value: mode === ABSOLUTE ? r.vdc() : r.real() };
  }

  protected lineTypeDefinition(r: Params) {
    const type = r.index();
    const cycle = this.size(r, this.pic.lineMode);
    const dashes: number[] = [];
    while (r.has(this.global.integer)) dashes.push(r.int());
    this.pic.lineTypes.set(type, { cycle: cycle.mode === ABSOLUTE ? cycle.value : 0, dashes });
  }

  /** A length of the interior style specification mode in VDC; scaled: as VDC. */
  protected interiorLength(value: number, mode = this.pic.interiorMode): number {
    switch (mode) {
      case MM: return value / this.mmPerVdc;
      case FRACTIONAL: {
        const e = this.pic.extent;
        return e ? value * Math.max(Math.abs(e[1][0] - e[0][0]), Math.abs(e[1][1] - e[0][1])) : value;
      }
      default: return value;
    }
  }

  protected hatchDefinition(r: Params) {
    const index = r.index();
    const style = r.enum();
    const mode = this.pic.interiorMode;
    const v = [0, 1, 2, 3].map(() => this.size(r, mode).value);
    const cycle = this.size(r, mode).value;
    const n = Math.max(1, r.int());
    const gaps: number[] = [];
    const types: number[] = [];
    for (let i = 0; i < n && r.remaining; i++) gaps.push(Math.abs(r.int()));
    for (let i = 0; i < n && r.remaining; i++) types.push(r.index());
    if (gaps.length < n || gaps.every((g) => g === 0)) gaps.splice(0, gaps.length, ...new Array<number>(n).fill(1));
    this.pic.hatches.set(index, { cross: style === 1, dirs: [[v[0], v[1]], [v[2], v[3]]], cycle: Math.abs(cycle), mode, gaps, types });
  }

  /** INTERPOLATED INTERIOR; the geometry and stages as given, the colours as raw colours. */
  protected interpolatedInterior(r: Params): Interpolated {
    const style = r.index();
    const mode = this.pic.interiorMode;
    const scalars = style === 1 ? 2 : 4;
    const v = Array.from({ length: scalars }, () => this.interiorLength(this.size(r, mode).value, mode));
    const geometry: Pt[] = [];
    for (let i = 0; i + 1 < v.length; i += 2) geometry.push([v[i], v[i + 1]]);
    const n = r.int();
    const stages = Array.from({ length: Math.max(0, n) }, () => r.real());
    const colours: RawColour[] = [];
    const count = style === 3 ? 3 : stages.length + 1;
    for (let i = 0; i < count && r.remaining; i++) colours.push(r.colour());
    return { style, geometry, stages, colours };
  }

  protected patternTable(r: Params) {
    const index = r.index();
    const nx = r.int();
    const ny = r.int();
    const precision = r.int();
    const colours = this.cells('PATTERN TABLE', r, nx, ny, precision, 1);
    if (colours) this.pic.patterns.set(index, { nx, ny, colours });
  }

  protected colourTable(r: Params) {
    let i = r.colourIndex();
    const size = (this.global.colour / 8) * this.global.colourComponents;
    while (r.remaining >= size) this.pic.colours.set(i++, r.colourDirect());
  }

  // ---- pictures

  protected beginPicture(name: string) {
    this.name = name || `picture ${this.pictureCount + 1}`;
    this.pictureCount++;
    this.pic = structuredClone(this.defaults);
    this.hotspots = [];
    this.contexts.clear();
    this.segments.clear();
    this.compoundText = undefined;
    this.textPathPoints = undefined;
    this.textPathMode = 0;
  }

  protected beginBody() {
    const p = this.pic;
    const extent = p.extent ?? (this.global.vdcType === 'integer' ? [[0, 0], [32767, 32767]] as [Pt, Pt] : [[0, 0], [1, 1]] as [Pt, Pt]);
    p.extent = extent;
    const m = (this.m = new Mapping(extent[0], extent[1]));
    const longer = Math.max(m.width, m.height);
    this.mmPerVdc = p.metric && p.factor > 0 ? p.factor : (this.options.size ?? 200) / longer;
    const prefix = this.options.idPrefix ?? '';
    this.out = new Out(this.pictureCount > 1 ? `${prefix}p${this.pictureCount}-` : prefix);
    this.out.auxiliary = () => this.auxiliary();
    if (!p.attr.transparency) {
      this.out.raw(`<rect width="${m.n(m.width)}" height="${m.n(m.height)}" fill="${this.rgb(p.background)}"/>`);
    }
  }

  protected endPicture() {
    const out = this.out;
    const m = this.m;
    if (!out || !m) return;
    if (this.text) this.textEmit();
    if (this.figure) this.endFigure();
    if (this.compound) this.endCompoundLine();
    while (out.stack.length > 1) out.close();
    out.flush();
    const w = fmt(m.width * this.mmPerVdc, 3);
    const h = fmt(m.height * this.mmPerVdc, 3);
    const css = [...out.css].map(([decl, c]) => `.${c}{${decl}}`).join('\n');
    const svg = '<?xml version="1.0" encoding="UTF-8"?>\n'
      + `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="${w}mm" height="${h}mm" viewBox="0 0 ${m.n(m.width)} ${m.n(m.height)}">\n`
      + `<title>${xml(this.name)}</title>\n`
      + (css ? `<style type="text/css"><![CDATA[\n${css}\n]]></style>\n` : '')
      + (out.defs.length ? `<defs>\n${out.defs.join('\n')}\n</defs>\n` : '')
      + out.body.join('\n') + '\n</svg>\n';
    this.pictures.push({ name: this.name, svg, width: `${w}mm`, height: `${h}mm`, viewBox: [0, 0, m.width, m.height], hotspots: this.hotspots });
    this.out = undefined;
    this.m = undefined;
  }

  // ---- colours and styles

  protected rgb(comps: number[]): string {
    const bits = this.global.colour;
    const model = this.colourModel;
    if (model === 2 || model === 3 || model === 5) {
      // scale · value + offset; without COLOUR VALUE EXTENT: L* 0..100, a*, b* (u*, v*) −128..127; A 0..1, B, C −0.5..0.5
      const max = 2 ** bits - 1;
      const so = this.scaleOffset ?? (model === 5 ? [1 / max, 0, 1 / max, -0.5, 1 / max, -0.5] : [100 / max, 0, 255 / max, -128, 255 / max, -128]);
      const v = [0, 1, 2].map((i) => so[i * 2] * (comps[i] ?? 0) + so[i * 2 + 1]);
      const white = this.calibration.white ?? D65;
      const c = model === 2 ? xyzToRgb(labToXyz(v, white)) : model === 3 ? xyzToRgb(luvToXyz(v, white)) : relatedToRgb(v, this.calibration.matrix2);
      return '#' + c.map((x) => hex2(255 * x)).join('');
    }
    const min = this.cve?.min ?? comps.map(() => 0);
    const max = this.cve?.max ?? comps.map(() => 2 ** bits - 1);
    const f = comps.map((v, i) => (max[i] === min[i] ? 0 : (v - min[i]) / (max[i] - min[i])));
    if (this.colourModel === 4 && f.length >= 4) {
      return '#' + [0, 1, 2].map((i) => hex2(255 * (1 - f[i]) * (1 - f[3]))).join('');
    }
    return '#' + [0, 1, 2].map((i) => hex2(255 * (f[i] ?? 0))).join('');
  }

  protected colour(c: RawColour): string {
    if ('direct' in c) return this.rgb(c.direct);
    const t = this.pic.colours.get(c.index);
    return t ? this.rgb(t) : DEFAULT_TABLE[c.index] ?? '#000000';
  }

  protected width(s: Size, nominalMm = 0.25): number {
    const m = this.m!;
    const nominal = nominalMm / this.mmPerVdc;
    switch (s.mode < 0 ? SCALED : s.mode) {
      case ABSOLUTE: return s.value;
      case FRACTIONAL: return s.value * Math.max(m.width, m.height);
      case MM: return s.value / this.mmPerVdc;
      default: return s.value * nominal;
    }
  }

  /** The dashes of a line or edge type in user units; undefined: solid. */
  protected dashList(type: number, width: number): number[] | undefined {
    const u = Math.max(width, 0.25 / this.mmPerVdc);
    const known = DASHES[type];
    if (known) return known.map((d) => d * u);
    if (type === 1 || LINE_ENDS[type] || type === 14 || type === 15) return undefined;
    const def = this.pic.lineTypes.get(type);
    if (!def || def.dashes.length === 0) {
      this.warnOnce(`LINE TYPE ${type}`, 'an undefined line type: drawn solid');
      return undefined;
    }
    const sum = def.dashes.reduce((x, y) => x + Math.abs(y), 0) || 1;
    const scale = def.cycle > 0 ? def.cycle / sum : u;
    return def.dashes.map((d) => Math.abs(d) * scale);
  }

  /** stroke-dasharray, and stroke-dashoffset for an initial offset (a fraction of the pattern). */
  protected dashes(type: number, width: number, offset = 0): string {
    const m = this.m!;
    const list = this.dashList(type, width);
    if (!list) return '';
    let d = `stroke-dasharray:${list.map((x) => m.n(x)).join(' ')};`;
    if (offset > 0 && offset < 1) d += `stroke-dashoffset:${m.n(offset * list.reduce((x, y) => x + y, 0))};`;
    return d;
  }

  protected strokeDecl(colour: RawColour, size: Size, type: number, cap: number, join: number, offset = 0, ends = false): string {
    const w = this.width(size);
    const m = this.m!;
    const caps = ['butt', 'butt', 'round', 'square', 'round'];
    const joins = ['miter', 'miter', 'round', 'bevel'];
    const hex = this.colour(colour);
    let d = `stroke:${hex};stroke-width:${m.n(w)};`;
    if (cap > 1) d += `stroke-linecap:${caps[cap - 1] ?? 'butt'};`;
    if (join > 1) d += `stroke-linejoin:${joins[join - 1] ?? 'miter'};`;
    const mitre = this.pic.attr.mitre;
    if (mitre !== 32767 && mitre >= 1) d += `stroke-miterlimit:${fmt(mitre, 3)};`;
    const end = ends ? LINE_ENDS[type] : undefined;
    if (end) {
      const length = Math.max(2.5 / this.mmPerVdc, 6 * w);
      if (end.start) d += `marker-start:url(#${this.marker(end.start, true, hex, length)});`;
      d += `marker-end:url(#${this.marker(end.end, false, hex, length)});`;
    }
    return d + this.dashes(type, w, offset);
  }

  /** An arrowhead or dot marker at a line end, `length` user units long, pointing out of the line. */
  protected marker(kind: 'arrow' | 'dot', start: boolean, colour: string, length: number): string {
    const m = this.m!;
    const L = m.n(length);
    const h = length * 0.375;
    const H = m.n(h);
    const H2 = m.n(2 * h);
    return this.out!.def(`marker ${kind} ${start} ${colour} ${L}`, (id) => {
      const head = `<marker id="${id}" markerUnits="userSpaceOnUse" orient="auto" overflow="visible"`;
      const r = m.n(length * 0.2);
      if (kind === 'dot') return `${head} markerWidth="${m.n(length * 0.4)}" markerHeight="${m.n(length * 0.4)}" refX="${r}" refY="${r}"><circle cx="${r}" cy="${r}" r="${r}" fill="${colour}"/></marker>`;
      const d = start ? `M${L} 0L0 ${H}L${L} ${H2}Z` : `M0 0L${L} ${H}L0 ${H2}Z`;
      return `${head} markerWidth="${L}" markerHeight="${H2}" refX="${start ? 0 : L}" refY="${H}"><path d="${d}" fill="${colour}"/></marker>`;
    });
  }

  /** The auxiliary colour while TRANSPARENCY is off (gaps of dashes, hatch backgrounds), else undefined. */
  protected auxiliary(): string | undefined {
    const a = this.pic.attr;
    return a.transparency ? undefined : this.colour(a.auxiliary);
  }

  protected lineDecl(): string {
    const a = this.pic.attr;
    return 'fill:none;' + this.strokeDecl(a.lineColour, a.lineWidth, a.lineType, a.lineCap, a.lineJoin, a.lineOffset, true);
  }

  /** The style of a closed area: interior and edge; undefined when nothing is visible. */
  protected areaDecl(): string | undefined {
    const a = this.pic.attr;
    let fill = 'none';
    switch (a.interiorStyle) {
      case 1: fill = this.colour(a.fillColour); break;
      case 2: fill = this.patternFill(); break;
      case 3: fill = this.hatchFill(); break;
      case 5: fill = this.geometricFill(); break;
      case 6: fill = this.interpolatedFill(); break;
    }
    let stroke = 'stroke:none;';
    if (a.edgeVisible) stroke = this.edgeDecl();
    else if (a.interiorStyle === 0) stroke = this.strokeDecl(a.fillColour, { mode: -1, value: 1 }, 1, 1, 1);
    if (fill === 'none' && stroke === 'stroke:none;') return undefined;
    return `fill:${fill};${stroke}`;
  }

  protected edgeDecl(): string {
    const a = this.pic.attr;
    return this.strokeDecl(a.edgeColour, a.edgeWidth, a.edgeType, a.edgeCap, a.edgeJoin, a.edgeOffset);
  }

  protected hatchFill(): string {
    const a = this.pic.attr;
    const m = this.m!;
    const colour = this.colour(a.fillColour);
    // TRANSPARENCY off: the background of the hatch in the auxiliary colour
    const bg = this.auxiliary();
    const def = this.pic.hatches.get(a.hatchIndex);
    if (def) {
      const ref = m.pt(a.fillRef ?? this.pic.extent![0]);
      const first = this.hatchLines(def, def.dirs[0], colour, ref, def.cross ? undefined : bg);
      if (!def.cross) return `url(#${first})`;
      const second = this.hatchLines(def, def.dirs[1], colour, ref);
      // both directions: one tile over the picture with the two line patterns
      const W = m.n(m.width);
      const H = m.n(m.height);
      const id = this.out!.def(`hatch ${first} ${second} ${bg}`, (id) =>
        `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${W}" height="${H}">`
        + (bg ? `<rect width="${W}" height="${H}" fill="${bg}"/>` : '')
        + `<rect width="${W}" height="${H}" fill="url(#${first})"/><rect width="${W}" height="${H}" fill="url(#${second})"/></pattern>`);
      return `url(#${id})`;
    }
    const standard: Record<number, { dir: Pt; cross: boolean }> = {
      1: { dir: [1, 0], cross: false }, 2: { dir: [0, 1], cross: false }, 3: { dir: [1, 1], cross: false },
      4: { dir: [1, -1], cross: false }, 5: { dir: [1, 0], cross: true }, 6: { dir: [1, 1], cross: true },
    };
    const h = standard[a.hatchIndex] ?? standard[1];
    const v = m.vec(h.dir);
    const angle = (Math.atan2(v[1], v[0]) * 180) / Math.PI;
    const stroke = 0.18 / this.mmPerVdc;
    const s = m.n(1.5 / this.mmPerVdc);
    // lines through the middle of the tile: on its edge the tile would cut them to half their width
    const c = m.n(0.75 / this.mmPerVdc);
    const id = this.out!.def(`hatch ${angle} ${h.cross} ${s} ${colour} ${bg}`, (id) =>
      `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${s}" height="${s}" patternTransform="rotate(${fmt(angle, 3)})">`
      + (bg ? `<rect width="${s}" height="${s}" fill="${bg}"/>` : '')
      + `<path d="M0 ${c}H${s}${h.cross ? `M${c} 0V${s}` : ''}" stroke="${colour}" stroke-width="${m.n(stroke)}" fill="none"/></pattern>`);
    return `url(#${id})`;
  }

  /**
   * The lines of a defined hatch in one direction: the gaps normalized to the duty cycle, each line one gap unit wide
   * with its line type, the first line centred on the fill reference point. The pattern id.
   */
  protected hatchLines(h: Hatch, dir: Pt, colour: string, ref: Pt, bg?: string): string {
    const m = this.m!;
    const sum = h.gaps.reduce((x, y) => x + y, 0);
    const cycle = this.interiorLength(h.cycle, h.mode) || (1.5 * h.gaps.length) / this.mmPerVdc;
    const unit = cycle / sum;
    const lines = h.gaps.map((_, i) => ({ y: h.gaps.slice(0, i).reduce((x, y) => x + y, 0) * unit, dashes: this.dashList(h.types[i] ?? 1, unit) }));
    const periods = lines.map((l) => l.dashes?.reduce((x, y) => x + y, 0) ?? 0).filter((p) => p > 0);
    const width = commonPeriod(periods) ?? cycle;
    const v = m.vec(dir);
    const angle = (Math.atan2(v[1], v[0]) * 180) / Math.PI;
    const W = m.n(width);
    const path = (y: number, dashes?: number[]) =>
      `<path d="M0 ${m.n(y)}H${W}" stroke="${colour}" stroke-width="${m.n(unit)}" fill="none"${dashes ? ` stroke-dasharray="${dashes.map((d) => m.n(d)).join(' ')}"` : ''}/>`;
    // the first line again at the tile edge
    const content = (bg ? `<rect width="${W}" height="${m.n(cycle)}" fill="${bg}"/>` : '') + lines.map((l) => path(l.y, l.dashes)).join('') + path(cycle, lines[0].dashes);
    return this.out!.def(`hatch lines ${content} ${m.p(ref)} ${fmt(angle, 3)}`, (id) =>
      `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${W}" height="${m.n(cycle)}" patternTransform="translate(${m.p(ref)}) rotate(${fmt(angle, 3)})">${content}</pattern>`);
  }

  /**
   * The patternTransform of a tile of tw × th units: onto the pattern box of PATTERN SIZE (width and height vectors), else
   * `unit` user units per tile unit; at the fill reference point.
   */
  protected patternMatrix(tw: number, th: number, unit: number): string {
    const a = this.pic.attr;
    const m = this.m!;
    const ref = m.pt(a.fillRef ?? this.pic.extent![0]);
    let W: Pt = [unit * tw, 0];
    let H: Pt = [0, unit * th];
    if (a.patternSize) {
      const [hv, wv] = a.patternSize.map((v) => m.vec([this.interiorLength(v[0]), this.interiorLength(v[1])]));
      // the height vector points up in VDC; tile rows go down
      if (Math.abs(wv[0] * hv[1] - wv[1] * hv[0]) > 1e-12) {
        W = wv;
        H = [-hv[0], -hv[1]];
      }
    }
    return [W[0] / tw, W[1] / tw, H[0] / th, H[1] / th, ref[0], ref[1]].map((v, i) => fmt(v, i < 4 ? 6 : m.decimals)).join(' ');
  }

  protected patternFill(): string {
    const a = this.pic.attr;
    const pat = this.pic.patterns.get(a.patternIndex);
    if (!pat) {
      this.warnOnce(`PATTERN ${a.patternIndex}`, 'a pattern index without a pattern table entry: filled with the fill colour');
      return this.colour(a.fillColour);
    }
    const uri = this.image(pat.nx, pat.ny, pat.colours);
    const t = this.patternMatrix(pat.nx, pat.ny, 0.5 / this.mmPerVdc);
    const id = this.out!.def(`pattern ${a.patternIndex} ${t}`, (id) =>
      `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${pat.nx}" height="${pat.ny}" patternTransform="matrix(${t})">`
      + `<image width="${pat.nx}" height="${pat.ny}" preserveAspectRatio="none" xlink:href="${uri}"/></pattern>`);
    return `url(#${id})`;
  }

  /** GEOMETRIC PATTERN DEFINITION: the segment, clipped to the pattern extent, as the tile. */
  protected geometricFill(): string {
    const a = this.pic.attr;
    const m = this.m!;
    const g = this.pic.geometricPatterns.get(a.patternIndex);
    if (!g || !this.segments.has(g.segment)) {
      this.warnOnce(`GEOMETRIC PATTERN ${a.patternIndex}`, g ? `segment ${g.segment} is not defined: filled with the fill colour` : 'not defined: filled with the fill colour');
      return this.colour(a.fillColour);
    }
    const p = m.pt(g.extent[0]);
    const q = m.pt(g.extent[1]);
    const x = Math.min(p[0], q[0]);
    const y = Math.min(p[1], q[1]);
    const w = Math.abs(q[0] - p[0]);
    const h = Math.abs(q[1] - p[1]);
    if (w === 0 || h === 0) return this.colour(a.fillColour);
    const t = this.patternMatrix(w, h, 1);
    const id = this.out!.def(`geometric ${a.patternIndex} ${t}`, (id) =>
      `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${m.n(w)}" height="${m.n(h)}" patternTransform="matrix(${t})">`
      + `<use xlink:href="#${this.out!.prefix}seg-${g.segment}" transform="translate(${m.n(-x)} ${m.n(-y)})"/></pattern>`);
    return `url(#${id})`;
  }

  /** INTERPOLATED INTERIOR: SVG gradients (parallel, elliptical); triangular as an image over the picture. */
  protected interpolatedFill(): string {
    const a = this.pic.attr;
    const m = this.m!;
    const ip = a.interpolated;
    if (!ip || ip.colours.length === 0 || ip.geometry.length === 0) return this.colour(a.fillColour);
    const origin = a.fillRef ?? this.pic.extent![0];
    const ref = m.pt(origin);
    const hex = ip.colours.map((c) => this.colour(c));
    if (ip.style === 3) {
      if (ip.geometry.length < 2 || hex.length < 3) return hex[0];
      return this.triangleFill([ref, m.pt(add(origin, ip.geometry[0])), m.pt(add(origin, ip.geometry[1]))], hex);
    }
    if (ip.style !== 1 && ip.style !== 2) {
      this.warnOnce('INTERPOLATED INTERIOR', `style ${ip.style}: filled with the first colour`);
      return hex[0];
    }
    const stages = ip.stages.length ? ip.stages : [1];
    const last = stages[stages.length - 1] || 1;
    const stops = hex.map((c, i) => `<stop offset="${fmt(i === 0 ? 0 : Math.min(1, Math.max(0, stages[i - 1] / last)), 4)}" stop-color="${c}"/>`).join('');
    const u = m.vec(ip.geometry[0]);
    if (ip.style === 1) {
      const P = (k: number) => `${m.n(ref[0] + u[0] * k)}`;
      const Q = (k: number) => `${m.n(ref[1] + u[1] * k)}`;
      const head = `x1="${P(0)}" y1="${Q(0)}" x2="${P(last)}" y2="${Q(last)}"`;
      const id = this.out!.def(`linear ${head} ${stops}`, (id) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" ${head}>${stops}</linearGradient>`);
      return `url(#${id})`;
    }
    const v = ip.geometry[1] ? m.vec(ip.geometry[1]) : [-u[1], u[0]];
    const t = [u[0], u[1], v[0], v[1], ref[0], ref[1]].map((x, i) => fmt(x, i < 4 ? 6 : m.decimals)).join(' ');
    const id = this.out!.def(`radial ${t} ${last} ${stops}`, (id) =>
      `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${fmt(last, 6)}" gradientTransform="matrix(${t})">${stops}</radialGradient>`);
    return `url(#${id})`;
  }

  /**
   * The triangular style: colours interpolated inside the triangle (SVG points), outside constant on rays from its
   * centre; an image over the picture, at most 128 pixels a side.
   */
  protected triangleFill(p: Pt[], hex: string[]): string {
    const m = this.m!;
    const det = (p[1][1] - p[2][1]) * (p[0][0] - p[2][0]) + (p[2][0] - p[1][0]) * (p[0][1] - p[2][1]);
    if (Math.abs(det) < 1e-12) return hex[0];
    const rgb = hex.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
    const k = 128 / Math.max(m.width, m.height);
    const nx = Math.max(1, Math.round(m.width * k));
    const ny = Math.max(1, Math.round(m.height * k));
    const px = new Uint8Array(nx * ny * 4);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const x = ((i + 0.5) / nx) * m.width;
        const y = ((j + 0.5) / ny) * m.height;
        let l = [
          ((p[1][1] - p[2][1]) * (x - p[2][0]) + (p[2][0] - p[1][0]) * (y - p[2][1])) / det,
          ((p[2][1] - p[0][1]) * (x - p[2][0]) + (p[0][0] - p[2][0]) * (y - p[2][1])) / det,
        ];
        l.push(1 - l[0] - l[1]);
        // outside: the boundary point on the ray from the centre
        const s = Math.min(1, ...l.filter((x) => x < 0).map((x) => 1 / 3 / (1 / 3 - x)));
        l = l.map((x) => 1 / 3 + s * (x - 1 / 3));
        for (let c = 0; c < 3; c++) px[(j * nx + i) * 4 + c] = Math.round(l[0] * rgb[0][c] + l[1] * rgb[1][c] + l[2] * rgb[2][c]);
        px[(j * nx + i) * 4 + 3] = 255;
      }
    }
    const W = m.n(m.width);
    const H = m.n(m.height);
    const id = this.out!.def(`triangle ${p.map((q) => m.p(q)).join(' ')} ${hex.join(' ')}`, (id) =>
      `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${W}" height="${H}">`
      + `<image width="${W}" height="${H}" preserveAspectRatio="none" xlink:href="${dataUri('image/png', png(nx, ny, px))}"/></pattern>`);
    return `url(#${id})`;
  }

  /** The clip-path attribute, when a clip rectangle other than the VDC extent applies. */
  protected clipAttr(): string {
    const a = this.pic.attr;
    if (!a.clip || !a.clipRect) return '';
    const m = this.m!;
    const p1 = m.pt(a.clipRect[0]);
    const p2 = m.pt(a.clipRect[1]);
    const x = Math.min(p1[0], p2[0]);
    const y = Math.min(p1[1], p2[1]);
    const w = Math.abs(p2[0] - p1[0]);
    const h = Math.abs(p2[1] - p1[1]);
    if (x <= 0 && y <= 0 && x + w >= m.width && y + h >= m.height) return '';
    const id = this.out!.def(`clip ${m.n(x)} ${m.n(y)} ${m.n(w)} ${m.n(h)}`, (id) =>
      `<clipPath id="${id}"><rect x="${m.n(x)}" y="${m.n(y)}" width="${m.n(w)}" height="${m.n(h)}"/></clipPath>`);
    return ` clip-path="url(#${id})"`;
  }

  // ---- primitives

  /** A shape of path data (SVG space) and its VDC points; open: drawn with the line, closed: as an area. */
  protected shape(d: string, pts: Pt[], closed: boolean) {
    const m = this.m;
    const out = this.out;
    if (!m || !out || !d) return;
    const svgPts = pts.map((p) => m.pt(p));
    if (this.figure) {
      this.figure.d += this.connect && !closed && this.figure.d ? 'L' + d.slice(1) : d;
      this.connect = false;
      for (const p of svgPts) extendBox(this.figure.box, p);
      return;
    }
    if (this.compoundText) {
      this.compoundText.d += d;
      return;
    }
    if (this.compound && !closed) {
      // one path: the parts joined
      const c = this.compound;
      c.d += c.d ? 'L' + d.slice(1) : d;
      c.decl ??= this.lineDecl();
      c.clip ??= this.clipAttr();
      for (const p of svgPts) extendBox(c.box, p);
      return;
    }
    out.extend(svgPts);
    if (closed) {
      const decl = this.areaDecl();
      if (decl) out.path(d, decl, this.clipAttr(), false);
    } else {
      this.openPath(d, this.lineDecl(), this.clipAttr());
    }
  }

  /** An open path; with end markers (line types 6 to 8) every subpath on its own. */
  protected openPath(d: string, decl: string, clip: string) {
    if (!decl.includes('marker-')) return this.out!.path(d, decl, clip, true);
    for (const part of d.split(/(?=M)/)) this.out!.path(part, decl, clip, false);
  }

  protected endCompoundLine() {
    const c = this.compound;
    this.compound = undefined;
    if (!c?.d || !this.out) return;
    mergeBox(this.out.box, c.box);
    this.openPath(c.d, c.decl ?? this.lineDecl(), c.clip ?? '');
  }

  protected line(pts: Pt[], closed: boolean) {
    if (pts.length < 2 || !this.m) return;
    const m = this.m;
    const svg = pts.map((p) => m.pt(p));
    const type = this.pic.attr.lineType;
    if (!closed && !this.figure && !this.compoundText && (type === 14 || type === 15)) {
      this.shape(this.breakLine(svg, type), pts, false);
      return;
    }
    this.shape(polylineData(m, svg, closed), pts, closed);
  }

  protected disjoint(pts: Pt[]) {
    const m = this.m;
    if (!m) return;
    const type = this.pic.attr.lineType;
    let d = '';
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const p = m.pt(pts[i]);
      const q = m.pt(pts[i + 1]);
      d += !this.figure && (type === 14 || type === 15) ? this.breakLine([p, q], type) : `M${m.p(p)}L${m.p(q)}`;
    }
    this.shape(d, pts, false);
  }

  /**
   * The registered break lines (SVG points): 14 freehand, a gentle wave on every segment; 15 a straight line with a
   * zigzag at a quarter and three quarters of every segment.
   */
  protected breakLine(svg: Pt[], type: number): string {
    const m = this.m!;
    let d = `M${m.p(svg[0])}`;
    for (let i = 1; i < svg.length; i++) {
      const p = svg[i - 1];
      const q = svg[i];
      const dx = q[0] - p[0];
      const dy = q[1] - p[1];
      const len = Math.hypot(dx, dy);
      if (len === 0) continue;
      const n: Pt = [-dy / len, dx / len];
      const at = (t: number, off: number): string => m.p([p[0] + dx * t + n[0] * off, p[1] + dy * t + n[1] * off]);
      if (type === 14) {
        const amp = Math.min(len * 0.008, 0.4 / this.mmPerVdc);
        d += `C${at(1 / 3, 2 * amp)} ${at(2 / 3, -2 * amp)} ${m.p(q)}`;
        continue;
      }
      const w = Math.min(len * 0.12, 6 / this.mmPerVdc) / len;
      const h = (w * len) / 4;
      for (const c of [0.25, 0.75]) d += `L${at(c - w / 2, 0)}L${at(c - w / 4, h)}L${at(c + w / 4, -h)}L${at(c + w / 2, 0)}`;
      d += `L${m.p(q)}`;
    }
    return d;
  }

  protected polygon(pts: Pt[]) {
    if (pts.length < 2) return;
    this.line(pts, true);
  }

  protected polygonSet(r: Params) {
    const m = this.m;
    if (!m) return;
    const pts: Pt[] = [];
    const flags: number[] = [];
    while (r.remaining >= r.vdcBytes * 2 + 2) {
      pts.push(r.point());
      flags.push(r.enum());
    }
    let fill = '';
    let edges = '';
    let start = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = m.p(m.pt(pts[i]));
      fill += i === start ? 'M' + p : 'L' + p;
      const f = flags[i];
      const closes = f === 2 || f === 3;
      const next = closes ? pts[start] : pts[i + 1];
      if ((f === 1 || f === 3) && next) edges += `M${p}L${m.p(m.pt(next))}`;
      if (closes) {
        fill += 'Z';
        start = i + 1;
      }
    }
    if (this.figure) {
      this.shape(fill, pts, true);
      return;
    }
    const out = this.out!;
    out.extend(pts.map((p) => m.pt(p)));
    const a = this.pic.attr;
    const visible = a.edgeVisible;
    a.edgeVisible = false;
    const decl = this.areaDecl();
    a.edgeVisible = visible;
    if (decl) out.path(fill, decl.replace(/^fill:/, 'fill-rule:evenodd;fill:'), this.clipAttr(), false);
    if (visible && edges) out.path(edges, 'fill:none;' + this.edgeDecl(), this.clipAttr(), true);
  }

  /** An elliptical arc or ellipse centre + u·cos t + v·sin t (VDC); close: 0 pie, 1 chord, undefined open. */
  protected ellipse(centre: Pt, u: Pt, v: Pt, t0: number, dt: number, close: number | undefined) {
    const m = this.m;
    if (!m) return;
    const c = m.pt(centre);
    const su = m.vec(u);
    const sv = m.vec(v);
    const full = Math.abs(dt) >= Math.PI * 2 - 1e-12;
    let d = arcData(m, c, su, sv, t0, dt);
    if (full) d += 'Z';
    else if (close === 0) d += `L${m.p(c)}Z`;
    else if (close === 1) d += 'Z';
    const { rx, ry } = ellipseAxes(u, v);
    const r = Math.max(rx, ry);
    const box: Pt[] = [[centre[0] - r, centre[1] - r], [centre[0] + r, centre[1] + r]];
    this.shape(d, box, full || close !== undefined);
  }

  protected arc3(p1: Pt, p2: Pt, p3: Pt, close: number | undefined) {
    const circle = circleThrough(p1, p2, p3);
    if (!circle) {
      this.line([p1, p3], close !== undefined);
      return;
    }
    const { t0, dt } = threePointSweep(circle.centre, p1, p2, p3);
    this.ellipse(circle.centre, [circle.r, 0], [0, circle.r], t0, dt, close);
  }

  protected polybezier(continuity: number, pts: Pt[]) {
    const m = this.m;
    if (!m || pts.length < 4) return;
    const P = (p: Pt) => m.p(m.pt(p));
    let d = '';
    if (continuity === 2) {
      d = `M${P(pts[0])}`;
      for (let i = 1; i + 2 < pts.length; i += 3) d += `C${P(pts[i])} ${P(pts[i + 1])} ${P(pts[i + 2])}`;
    } else {
      for (let i = 0; i + 3 < pts.length; i += 4) d += `M${P(pts[i])}C${P(pts[i + 1])} ${P(pts[i + 2])} ${P(pts[i + 3])}`;
    }
    this.shape(d, pts, false);
  }

  protected markers(pts: Pt[]) {
    const m = this.m;
    const out = this.out;
    if (!m || !out) return;
    const a = this.pic.attr;
    const size = this.width(a.markerSize, 2) / 2;
    const s = m.n(size);
    const k = m.n(size * Math.SQRT1_2);
    const colour = this.colour(a.markerColour);
    const stroke = m.n(0.2 / this.mmPerVdc);
    let d = '';
    for (const p of pts.map((x) => m.pt(x))) {
      const P = m.p(p);
      switch (a.markerType) {
        case 1: d += `M${P}m-${m.n(size / 4)} 0a${m.n(size / 4)} ${m.n(size / 4)} 0 1 0 ${m.n(size / 2)} 0a${m.n(size / 4)} ${m.n(size / 4)} 0 1 0 -${m.n(size / 2)} 0`; break;
        case 2: d += `M${P}m-${s} 0h${m.n(2 * size)}M${P}m0 -${s}v${m.n(2 * size)}`; break;
        case 4: d += `M${P}m-${s} 0a${s} ${s} 0 1 0 ${m.n(2 * size)} 0a${s} ${s} 0 1 0 -${m.n(2 * size)} 0`; break;
        case 5: d += `M${P}m-${k} -${k}l${m.n(2 * size * Math.SQRT1_2)} ${m.n(2 * size * Math.SQRT1_2)}M${P}m-${k} ${k}l${m.n(2 * size * Math.SQRT1_2)} -${m.n(2 * size * Math.SQRT1_2)}`; break;
        default: d += `M${P}m-${s} 0h${m.n(2 * size)}M${P}m0 -${s}v${m.n(2 * size)}M${P}m-${k} -${k}l${m.n(2 * size * Math.SQRT1_2)} ${m.n(2 * size * Math.SQRT1_2)}M${P}m-${k} ${k}l${m.n(2 * size * Math.SQRT1_2)} -${m.n(2 * size * Math.SQRT1_2)}`;
      }
      extendBox(out.box, [p[0] - size, p[1] - size]);
      extendBox(out.box, [p[0] + size, p[1] + size]);
    }
    const decl = a.markerType === 1 ? `fill:${colour};stroke:none;` : `fill:none;stroke:${colour};stroke-width:${stroke};`;
    out.path(d, decl, this.clipAttr(), true);
  }

  protected endFigure() {
    const f = this.figure;
    this.figure = undefined;
    const out = this.out;
    if (!f || !out || !f.d) return;
    mergeBox(out.box, f.box);
    const decl = this.areaDecl();
    if (decl) out.path(f.d, decl.replace(/^fill:/, 'fill-rule:evenodd;fill:'), this.clipAttr(), false);
  }

  // ---- cell arrays

  /** Whether a raster image of nx × ny cells may be drawn: positive and at most maxPixels; else a warning. */
  protected pixels(element: string, nx: number, ny: number): boolean {
    const max = this.options.maxPixels ?? MAX_PIXELS;
    if (nx > 0 && ny > 0 && nx * ny <= max) return true;
    if (nx > 0 && ny > 0) this.warnOnce(`${element} size`, `${nx} × ${ny} cells, more than ${max}: not drawn`);
    return false;
  }

  /**
   * Colours of nx × ny cells (rows from the first corner), packed or run length encoded; undefined (with a warning)
   * when there are too many or the data is shorter than they need.
   */
  protected cells(element: string, r: Params, nx: number, ny: number, precision: number, mode: number): RawColour[] | undefined {
    if (!this.pixels(element, nx, ny)) return undefined;
    const indexed = this.pic.colourMode === 'indexed';
    const bits = precision || (indexed ? this.global.colourIndex : this.global.colour);
    const comps = indexed ? 1 : this.global.colourComponents;
    // the least data: packed, every row to 16 bits; run length, one run (count and colour) per row
    const available = (r.data.length - r.position) * 8;
    const rowBits = mode === 0 ? this.global.integer + bits * comps : Math.ceil((nx * bits * comps) / 16) * 16;
    if (available < ny * rowBits - (mode === 0 ? 0 : rowBits - nx * bits * comps)) {
      this.warnOnce(`${element} data`, `the data is shorter than ${nx} × ${ny} cells need: not drawn`);
      return undefined;
    }
    const br = new BitReader(r.data, r.position);
    const read = (): RawColour => {
      if (indexed) return { index: br.read(bits) };
      const c: number[] = [];
      for (let i = 0; i < comps; i++) c.push(br.read(bits));
      return { direct: c };
    };
    const out: RawColour[] = [];
    for (let y = 0; y < ny; y++) {
      if (mode === 0) {
        // run length: pairs of a count and a colour
        let x = 0;
        while (x < nx) {
          const n = br.read(this.global.integer);
          const c = read();
          for (let i = 0; i < n && x < nx; i++, x++) out.push(c);
          if (n <= 0) break;
        }
      } else {
        for (let x = 0; x < nx; x++) out.push(read());
      }
      br.align16();
    }
    return out;
  }

  protected image(nx: number, ny: number, colours: RawColour[]): string {
    const rgba = new Uint8Array(nx * ny * 4);
    const transparent = this.pic.transparentCell ? this.colour(this.pic.transparentCell) : undefined;
    const cache = new Map<string, string>();
    for (let i = 0; i < nx * ny; i++) {
      const c = colours[i] ?? { index: 0 };
      const key = 'index' in c ? `i${c.index}` : c.direct.join(',');
      let hex = cache.get(key);
      if (!hex) {
        hex = this.colour(c);
        cache.set(key, hex);
      }
      rgba[i * 4] = parseInt(hex.slice(1, 3), 16);
      rgba[i * 4 + 1] = parseInt(hex.slice(3, 5), 16);
      rgba[i * 4 + 2] = parseInt(hex.slice(5, 7), 16);
      rgba[i * 4 + 3] = hex === transparent ? 0 : 255;
    }
    return dataUri('image/png', png(nx, ny, rgba));
  }

  protected cellArray(r: Params) {
    const m = this.m;
    const out = this.out;
    if (!m || !out) return;
    const p = r.point();
    const q = r.point();
    const rr = r.point();
    const nx = r.int();
    const ny = r.int();
    const precision = r.int();
    const mode = r.enum();
    const colours = this.cells('CELL ARRAY', r, nx, ny, precision, mode);
    if (!colours) return;
    const uri = this.image(nx, ny, colours);
    // columns along P→R, rows along R→Q
    const P = m.pt(p);
    const col = m.vec(sub(rr, p));
    const row = m.vec(sub(q, rr));
    const t = [col[0] / nx, col[1] / nx, row[0] / ny, row[1] / ny, P[0], P[1]].map((v) => fmt(v, m.decimals + 3)).join(' ');
    out.extend([P, m.pt(q), m.pt(rr), m.pt(add(p, sub(q, rr)))]);
    out.raw(`<image width="${nx}" height="${ny}" preserveAspectRatio="none" transform="matrix(${t})"${this.clipAttr()} xlink:href="${uri}"/>`);
  }

  // ---- tiles

  protected beginTileArray(r: Params) {
    const m = this.m;
    const out = this.out;
    if (!m || !out) return;
    const position = r.point();
    const a: TileArray = {
      position, pathDirection: r.enum(), lineDirection: r.enum(), tilesPath: r.int(), tilesLine: r.int(),
      cellsPath: r.int(), cellsLine: r.int(), cellSizePath: r.real(), cellSizeLine: r.real(),
      offsetPath: r.int(), offsetLine: r.int(), imagePath: r.int(), imageLine: r.int(),
    };
    const size = (s: number) => {
      if (s > 0) return 1 / s;
      this.warnOnce('BEGIN TILE ARRAY', `cell size ${s}: 1 cell per VDC unit`);
      return 1;
    };
    // path direction in quarter turns; lines at 90 (0) or 270 (1) degrees from it
    const pa = ((a.pathDirection % 4) * Math.PI) / 2;
    const la = pa + (a.lineDirection === 0 ? Math.PI / 2 : -Math.PI / 2);
    const dp = size(a.cellSizePath);
    const dl = size(a.cellSizeLine);
    const round = (x: number) => (Math.abs(x) < 1e-12 ? 0 : x);
    const u: Pt = [round(Math.cos(pa) * dp), round(Math.sin(pa) * dp)];
    const v: Pt = [round(Math.cos(la) * dl), round(Math.sin(la) * dl)];
    // the position is the first cell of the image, after the offsets
    const origin = sub(sub(position, scale(u, a.offsetPath)), scale(v, a.offsetLine));
    this.tiles = { a, u, v, origin, n: 0 };
    // the image: a clip when it is smaller than the tiles
    const corners = [position, add(position, scale(u, a.imagePath)), add(add(position, scale(u, a.imagePath)), scale(v, a.imageLine)), add(position, scale(v, a.imageLine))];
    out.extend(corners.map((p) => m.pt(p)));
    const whole = a.offsetPath === 0 && a.offsetLine === 0 && a.imagePath >= a.tilesPath * a.cellsPath && a.imageLine >= a.tilesLine * a.cellsLine;
    let clip = this.clipAttr();
    if (!whole && a.imagePath > 0 && a.imageLine > 0) {
      const d = polylineData(m, corners.map((p) => m.pt(p)), true);
      const id = out.def(`tiles ${d}`, (id) => `<clipPath id="${id}"><path d="${d}"/></clipPath>`);
      clip = ` clip-path="url(#${id})"`;
    }
    out.open(`<g class="cgm-tile-array"${clip}>`, '</g>');
  }

  protected endTileArray() {
    if (!this.tiles) return;
    this.tiles = undefined;
    this.out?.close();
  }

  /** The next tile of the array as an image of cellsPath × cellsLine cells. */
  protected placeTile(uri: string | undefined) {
    const m = this.m;
    const out = this.out;
    const t = this.tiles;
    if (!m || !out) return;
    if (!t) {
      this.warnOnce('TILE', 'a tile outside a tile array: not drawn');
      return;
    }
    const k = t.n++;
    if (!uri) return;
    const { a, u, v } = t;
    const at = add(add(t.origin, scale(u, (k % a.tilesPath) * a.cellsPath)), scale(v, Math.floor(k / a.tilesPath) * a.cellsLine));
    const U = m.vec(u);
    const V = m.vec(v);
    const P = m.pt(at);
    const matrix = [U[0], U[1], V[0], V[1], P[0], P[1]].map((x) => fmt(x, m.decimals + 3)).join(' ');
    out.raw(`<image width="${a.cellsPath}" height="${a.cellsLine}" preserveAspectRatio="none" transform="matrix(${matrix})" xlink:href="${uri}"/>`);
  }

  /** Run length: the bits of a run count, the first integer of the method-specific parameters (else the integer precision). */
  protected runCountBits(compression: number, parameters: Uint8Array): number {
    if (compression !== 6) return this.global.integer;
    const n = readSdr(parameters, this.prec).find((x) => x.type === SDR.I || x.type === SDR.IX)?.values[0];
    return typeof n === 'number' && [8, 16, 24, 32].includes(n) ? n : this.global.integer;
  }

  protected tileCompression(element: string, compression: number) {
    this.warnOnce(`${element} ${COMPRESSION[compression] ?? `compression ${compression}`}`, 'not supported: the tile is not drawn');
  }

  protected bitonalTile(r: Params) {
    const compression = r.index();
    const padding = r.int();
    const background = r.colour();
    const foreground = r.colour();
    const parameters = r.octets();
    const a = this.tiles?.a;
    if (!a || !this.pixels('BITONAL TILE', a.cellsPath, a.cellsLine)) return this.placeTile(undefined);
    const cells = bitonalCells(compression, r.data, r.position, a.cellsPath, a.cellsLine, padding, this.runCountBits(compression, parameters));
    if (!cells) {
      this.tileCompression('BITONAL TILE', compression);
      return this.placeTile(undefined);
    }
    const colours = Array.from(cells, (c) => (c ? foreground : background));
    this.placeTile(this.image(a.cellsPath, a.cellsLine, colours));
  }

  protected tile(r: Params) {
    const compression = r.index();
    const padding = r.int();
    const precision = r.int();
    const parameters = r.octets();
    const a = this.tiles?.a;
    if (!a) return this.placeTile(undefined);
    const data = r.data.subarray(r.position);
    // embedded JPEG and PNG tiles are only decoded for a transparent cell colour (decodePng checks their size)
    if (compression !== 7 && compression !== 9 && !this.pixels('TILE', a.cellsPath, a.cellsLine)) return this.placeTile(undefined);
    const embedded = (mime: string, bytes: Uint8Array) => {
      const t = this.pic.transparentCell;
      if (t && mime === 'image/png') {
        const hex = this.colour(t);
        const out = pngWithTransparent(bytes, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number], this.options.maxPixels ?? MAX_PIXELS);
        if (out) return dataUri(mime, out);
        this.warnOnce('TRANSPARENT CELL COLOUR', 'not applied to a PNG tile that cannot be read or is larger than maxPixels');
      } else if (t) {
        this.warnOnce('TRANSPARENT CELL COLOUR', 'not applied to JPEG tiles');
      }
      return dataUri(mime, bytes);
    };
    switch (compression) {
      case 7: {
        const model = readSdr(parameters, this.prec).find((x) => x.type === SDR.IX)?.values[0];
        if (model === 2 || model === 3 || model === 4) this.warnOnce('TILE baseline JPEG', `colour model ${model}: shown as the JPEG says`);
        return this.placeTile(embedded('image/jpeg', data));
      }
      case 9: return this.placeTile(embedded('image/png', pngOfTile(parameters, data)));
      case 0: case 1: case 2: case 3: case 4: {
        // null and CCITT tiles: colour indexes 0 and 1; direct colour: the background colour and black
        const cells = bitonalCells(compression, r.data, r.position, a.cellsPath, a.cellsLine, padding)!;
        const pair: RawColour[] = this.pic.colourMode === 'indexed' ? [{ index: 0 }, { index: 1 }] : [{ direct: this.pic.background }, { direct: [0, 0, 0] }];
        return this.placeTile(this.image(a.cellsPath, a.cellsLine, Array.from(cells, (c) => pair[c])));
      }
      case 5: case 6: {
        const indexed = this.pic.colourMode === 'indexed';
        const components = indexed ? 1 : this.global.colourComponents;
        const bits = precision || (indexed ? this.global.colourIndex : this.global.colour);
        const values = colourCells(compression, r.data, r.position, a.cellsPath, a.cellsLine, padding, bits, components, this.runCountBits(compression, parameters))!;
        // direct colours to the colour precision of the metafile
        const k = (2 ** this.global.colour - 1) / (2 ** bits - 1);
        const colours: RawColour[] = values.map((c) => (indexed ? { index: c?.[0] ?? 0 } : { direct: (c ?? [0, 0, 0]).map((x) => Math.round(x * k)) }));
        return this.placeTile(this.image(a.cellsPath, a.cellsLine, colours));
      }
      default:
        this.tileCompression('TILE', compression);
        return this.placeTile(undefined);
    }
  }

  // ---- text

  protected textStart(pos: Pt, restricted: Pt | undefined, s: string, final: boolean) {
    if (this.text) this.textEmit();
    this.text = { pos, restricted, pieces: [{ text: s, attr: structuredClone(this.pic.attr) }] };
    if (final) this.textEmit();
  }

  protected textAppend(s: string, final: boolean) {
    if (!this.text) return;
    this.text.pieces.push({ text: s, attr: structuredClone(this.pic.attr) });
    if (final) this.textEmit();
  }

  /** The string of a text element, by the character sets of CHARACTER SET INDEX (G0) and ALTERNATE CHARACTER SET INDEX (G1). */
  protected textString(r: Params): string {
    const a = this.pic.attr;
    return decodeText(r.octets(), this.charSets[a.charSet - 1], this.charSets[a.altCharSet - 1], this.global.encoding);
  }

  protected decode(s: string, a: Attr): string {
    return fontFace(this.fonts[a.fontIndex - 1], this.fontProps.get(a.fontIndex)).symbol ? symbolText(s) : s;
  }

  protected textEmit() {
    const t = this.text;
    this.text = undefined;
    const m = this.m;
    const out = this.out;
    if (!t || !m || !out) return;
    const a = t.pieces[0].attr;
    const lenU = Math.hypot(a.up[0], a.up[1]) || 1;
    const lenB = Math.hypot(a.base[0], a.base[1]) || 1;
    const H = a.charHeight ?? 0.01 * Math.max(m.width, m.height);
    let F = H / CAP;
    const bx = m.vec(a.base).map((v) => (v * a.expansion) / lenU) as Pt;
    const uy = m.vec(a.up).map((v) => v / lenU) as Pt;
    const pieces = t.pieces.map((p) => ({ ...p, text: this.decode(p.text, p.attr), face: fontFace(this.fonts[p.attr.fontIndex - 1], this.fontProps.get(p.attr.fontIndex)) }));
    const all = pieces.map((p) => p.text).join('');
    if (!all.trim()) return;
    const natural = pieces.reduce((w, p) => w + textWidth(p.text, p.face) * ((p.attr.charHeight ?? H) / CAP), 0) + a.spacing * H * Math.max(0, all.length - 1);
    let textLength: number | undefined;
    let adjust = 'spacingAndGlyphs';
    if (t.restricted && (a.textPath === 2 || a.textPath === 3)) {
      // vertical paths: the characters fit the box height, smaller when needed
      const bh = Math.abs(t.restricted[1]);
      const n = [...all].length;
      const along = (n - 1) * (F * FONT_HEIGHT + a.spacing * H) + F * CAP;
      if (along > bh && bh > 0) F *= bh / along;
    } else if (t.restricted) {
      const bw = (Math.abs(t.restricted[0]) * lenU) / (lenB * a.expansion);
      const bh = Math.abs(t.restricted[1]);
      switch (a.restrictedType) {
        case 2: F = bh / CAP; textLength = bw; break;
        case 3: F = bh / FONT_HEIGHT; textLength = bw; break;
        case 4: case 5: {
          const s = Math.min(bw / natural, bh / ((a.restrictedType === 4 ? CAP : FONT_HEIGHT) * F));
          if (s < 1) F *= s;
          break;
        }
        case 6: textLength = bw; adjust = natural < bw ? 'spacing' : 'spacingAndGlyphs'; break;
        default: if (natural > bw && bw > 0) textLength = bw;
      }
    }
    const scale = F / (H / CAP);
    const path = a.textPath;
    const anchors = ['start', 'start', 'middle', 'end'];
    let h = a.hAlign;
    if (h === 0) h = path === 1 ? 3 : path >= 2 ? 2 : 1;
    let anchor = anchors[h] ?? 'start';
    let x = 0;
    if (h === 4) {
      anchor = 'start';
      x = -a.hCont * natural * scale;
    }
    let v = a.vAlign;
    if (v === 0) v = path === 3 ? 1 : 4;
    const dy = verticalOffset(v, a.vCont) * F;
    const P = m.pt(t.pos);
    const transform = [bx[0], bx[1], -uy[0], -uy[1], P[0], P[1]].map((n, i) => fmt(n, i < 4 ? 6 : m.decimals)).join(' ');
    const fontAttrs = (face: ReturnType<typeof fontFace>, attr: Attr, size: number) =>
      `font-family="${xml(face.family)}" font-size="${m.n(size)}"${face.weight !== 'normal' ? ` font-weight="${face.weight}"` : ''}${face.style !== 'normal' ? ` font-style="${face.style}"` : ''}${face.stretch ? ` font-stretch="${face.stretch}"` : ''}`
      + (face.outline ? ` fill="none" stroke="${this.colour(attr.textColour)}" stroke-width="${m.n(size * 0.03)}"` : ` fill="${this.colour(attr.textColour)}"`) + scores(attr.scores);
    const along = this.textPathPoints;
    if (this.textPathMode && along && along.length >= 2) {
      // GENERALIZED TEXT PATH MODE: each character on its own, along the compound text path
      const chars = pieces.flatMap((p) => [...p.text].map((c) => ({ c, p, size: ((p.attr.charHeight ?? H) / CAP) * scale })));
      if (path === 1) chars.reverse();
      const gap = a.spacing * H * scale;
      const widths = chars.map((ch) => textWidth(ch.c, ch.p.face) * ch.size);
      const W = widths.reduce((s, w) => s + w, 0) + gap * Math.max(0, chars.length - 1);
      const k = h === 2 ? 0.5 : h === 3 ? 1 : h === 4 ? a.hCont : 0;
      const unit = Math.hypot(bx[0], bx[1]);
      const s0 = nearestArcLength(along, P);
      const base = Math.atan2(bx[1], bx[0]);
      let cum = 0;
      chars.forEach((ch, i) => {
        const { p: at, dir } = alongPolyline(along, s0 + (cum + widths[i] / 2 - k * W) * unit);
        cum += widths[i] + gap;
        let u = bx;
        let w: Pt = [-uy[0], -uy[1]];
        if (this.textPathMode === 2) {
          const t = Math.atan2(dir[1], dir[0]) - base;
          const rot = (v: Pt): Pt => [v[0] * Math.cos(t) - v[1] * Math.sin(t), v[0] * Math.sin(t) + v[1] * Math.cos(t)];
          u = rot(u);
          w = rot(w);
        }
        const tm = [u[0], u[1], w[0], w[1], at[0], at[1]].map((n, j) => fmt(n, j < 4 ? 6 : m.decimals)).join(' ');
        out.raw(`<text transform="matrix(${tm})" y="${m.n(dy)}" ${fontAttrs(ch.p.face, ch.p.attr, ch.size)} text-anchor="middle"${this.clipAttr()} xml:space="preserve">${xml(ch.c)}</text>`);
        if (ch.p.attr.scores.includes(4) && ch.c.trim()) out.raw(`<g transform="matrix(${tm})"${this.clipAttr()}>${this.kendot(0, dy - ch.size * KENDOT_RISE, ch.size, ch.p.attr)}</g>`);
        const half = widths[i] / 2;
        for (const [gx, gy] of [[-half, dy - ch.size * 0.8], [half, dy - ch.size * 0.8], [-half, dy + ch.size * 0.21], [half, dy + ch.size * 0.21]]) {
          extendBox(out.box, [at[0] + u[0] * gx + w[0] * gy, at[1] + u[1] * gx + w[1] * gy]);
        }
      });
      return;
    }
    const first = pieces[0];
    let body: string;
    if (path === 2 || path === 3) {
      // vertical text paths: one character per line
      const advance = F * FONT_HEIGHT + a.spacing * H * scale;
      body = [...all].map((c, i) => `<tspan x="${m.n(x)}" y="${m.n(dy + (path === 2 ? -i : i) * advance)}">${xml(c)}</tspan>`).join('');
    } else {
      const ordered = path === 1 ? [...pieces].reverse().map((p) => ({ ...p, text: [...p.text].reverse().join('') })) : pieces;
      body = ordered.map((p, i) => {
        const own = i === 0 && path !== 1 ? '' : ` ${fontAttrs(p.face, p.attr, ((p.attr.charHeight ?? H) / CAP) * scale)}`;
        return own ? `<tspan${own}>${xml(p.text)}</tspan>` : xml(p.text);
      }).join('');
    }
    const spacing = a.spacing ? ` letter-spacing="${m.n(a.spacing * H * scale)}"` : '';
    const length = textLength && textLength > 0 ? ` textLength="${m.n(textLength)}" lengthAdjust="${adjust}"` : '';
    out.raw(`<text transform="matrix(${transform})" x="${m.n(x)}" y="${m.n(dy)}" ${fontAttrs(first.face, first.attr, F)} text-anchor="${anchor}"${spacing}${length}${this.clipAttr()} xml:space="preserve">${body}</text>`);
    // bounds: the text box through the text matrix
    const w = (textLength ?? natural * scale);
    const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
    for (const [gx, gy] of [[x0, dy - F * 0.8], [x0 + w, dy - F * 0.8], [x0, dy + F * 0.21], [x0 + w, dy + F * 0.21]]) {
      extendBox(out.box, [P[0] + bx[0] * gx - uy[0] * gy, P[1] + bx[1] * gx - uy[1] * gy]);
    }
    if (pieces.some((p) => p.attr.scores.includes(4))) {
      // kendot: a dot above each character (right of it on vertical paths), in text space
      const gap = a.spacing * H * scale;
      let dots = '';
      if (path === 2 || path === 3) {
        const advance = F * FONT_HEIGHT + gap;
        const chars = pieces.flatMap((p) => [...p.text].map((c) => ({ c, p })));
        chars.forEach(({ c, p }, i) => {
          if (!p.attr.scores.includes(4) || !c.trim()) return;
          const cw = textWidth(c, p.face) * F;
          const centre = anchor === 'middle' ? x : anchor === 'end' ? x - cw / 2 : x + cw / 2;
          dots += this.kendot(centre + cw / 2 + F * 0.2, dy + (path === 2 ? -i : i) * advance - (F * CAP) / 2, F, p.attr);
        });
      } else {
        const ordered = path === 1 ? [...pieces].reverse().map((p) => ({ ...p, text: [...p.text].reverse().join('') })) : pieces;
        const chars = ordered.flatMap((p) => [...p.text].map((c) => ({ c, p, size: ((p.attr.charHeight ?? H) / CAP) * scale })));
        // textLength spreads the characters over its length
        const f = natural > 0 ? w / (natural * scale) : 1;
        let cum = 0;
        for (const { c, p, size } of chars) {
          const cw = textWidth(c, p.face) * size;
          if (p.attr.scores.includes(4) && c.trim()) dots += this.kendot(x0 + f * (cum + cw / 2), dy - size * KENDOT_RISE, size, p.attr);
          cum += cw + gap;
        }
      }
      if (dots) out.raw(`<g transform="matrix(${transform})"${this.clipAttr()}>${dots}</g>`);
    }
  }

  /** A kendot of a character of a size (text space). */
  protected kendot(cx: number, cy: number, size: number, attr: Attr): string {
    const m = this.m!;
    return `<circle cx="${m.n(cx)}" cy="${m.n(cy)}" r="${m.n(size * 0.07)}" fill="${this.colour(attr.textColour)}"/>`;
  }

  // ---- segments

  protected beginSegment(id: number) {
    const out = this.out;
    if (!out) return;
    this.segments.add(id);
    out.open(`<g id="${out.prefix}seg-${id}">`, '</g>');
  }

  protected copySegment(r: Params) {
    const m = this.m;
    const out = this.out;
    if (!m || !out) return;
    const id = r.name();
    const a = r.real(); const b = r.real(); const c = r.real(); const d = r.real();
    const e = r.vdc(); const f = r.vdc();
    if (!this.segments.has(id)) {
      this.warnOnce(`COPY SEGMENT ${id}`, 'an unknown segment: not drawn');
      return;
    }
    // VDC: x' = M·x + t; SVG: X = S·x + o, so X' = S·M·S⁻¹·X + S·t + o − S·M·S⁻¹·o
    const sx = m.sx;
    const sy = m.sy;
    const M = [a, b, c, d];
    const A = [M[0], (sy / sx) * M[1], (sx / sy) * M[2], M[3]];
    const o: Pt = [m.x(0), m.y(0)];
    const tx = sx * e + o[0] - (A[0] * o[0] + A[2] * o[1]);
    const ty = sy * f + o[1] - (A[1] * o[0] + A[3] * o[1]);
    const t = [A[0], A[1], A[2], A[3], tx, ty].map((v, i) => fmt(v, i < 4 ? 6 : m.decimals)).join(' ');
    out.raw(`<use xlink:href="#${out.prefix}seg-${id}" transform="matrix(${t})"/>`);
  }

  // ---- application structures

  protected beginAps() {
    const out = this.out;
    const aps = this.aps;
    this.aps = undefined;
    if (!out || !aps) return;
    if (this.text) this.textEmit();
    const text =(members: SdrMember[]): string[] => members.flatMap((x) => x.values.filter((v): v is string => typeof v === 'string'));
    const attributes: Record<string, string> = {};
    const links: HotspotLink[] = [];
    const regions: HotspotRegion[] = [];
    const regionBox = emptyBox();
    let visible = true;
    for (const [name, value] of aps.attrs) {
      const strings = text(value);
      attributes[name] = strings.length ? strings.join(' ') : value.flatMap((x) => x.values).filter((v) => typeof v === 'number').join(' ');
      if (name === 'linkuri') links.push({ uri: strings[0] ?? '', ...(strings[1] ? { description: strings[1] } : {}), ...(strings[2] ? { behaviour: strings[2] } : {}) });
      if (name === 'visibility' && strings[0]?.toLowerCase() === 'off') visible = false;
      if (name === 'region') regions.push(...this.regions(value, regionBox));
    }
    const svgId = out.uniqueId(aps.id);
    const hotspot: Hotspot = {
      id: aps.id, svgId, type: aps.type, links, regions, attributes,
      ...(attributes.name !== undefined ? { name: attributes.name } : {}),
      ...(attributes.screentip !== undefined ? { screentip: attributes.screentip } : {}),
    };
    const name = attributes.name !== undefined ? ` data-cgm-name="${xml(attributes.name)}"` : '';
    const layer = attributes.layername !== undefined ? ` data-cgm-layer="${xml(attributes.layername)}"` : '';
    const display = visible ? '' : ' display="none"';
    let tag = `<g id="${svgId}" class="cgm-${aps.type.replace(/[^A-Za-z0-9_-]/g, '_')}"${name}${layer}${display}>`;
    if (hotspot.screentip) tag += `<title>${xml(hotspot.screentip)}</title>`;
    let close = '</g>';
    const link = links[0];
    if (link && this.linkAllowed(link.uri)) {
      tag += `<a xlink:href="${xml(link.uri)}"${link.description ? ` xlink:title="${xml(link.description)}"` : ''}>`;
      close = '</a></g>';
    }
    const record = aps.type === 'grobject' || links.length > 0 || regions.length > 0;
    out.open(tag, close, { hotspot, regionBox, record });
    for (const r of regions) out.raw(`<path class="cgm-region" d="${r.d}" style="fill:#000;fill-opacity:0;stroke:none"/>`);
  }

  /**
   * Whether a hotspot link may be an SVG link: no scheme (relative, #id) or one of linkSchemes. Others (javascript:,
   * data:, …) would run in a page the SVG is placed in: the hotspot keeps the link, the SVG has none (a warning).
   */
  protected linkAllowed(uri: string): boolean {
    // browsers ignore control characters and spaces in a scheme ("java\tscript:")
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(uri.replace(/[\x00-\x20]/g, ''))?.[1]?.toLowerCase();
    if (scheme === undefined || (this.options.linkSchemes ?? LINK_SCHEMES).map((s) => s.toLowerCase()).includes(scheme)) return true;
    this.warnOnce(`linkuri ${scheme}`, `"${scheme}:" links are not written to the SVG (option linkSchemes); the hotspot keeps them`);
    return false;
  }

  /** WebCGM region: members of a region type (1 rectangle, 2 ellipse, 3 polygon, 4 polybezier) and its VDC values. */
  protected regions(members: SdrMember[], box: Box): HotspotRegion[] {
    const m = this.m!;
    const out: HotspotRegion[] = [];
    let type = 0;
    for (const member of members) {
      if (member.type === SDR.VDC || member.type === SDR.R) {
        const v = member.values.filter((x): x is number => typeof x === 'number');
        const pts: Pt[] = [];
        for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]);
        const svg = pts.map((p) => m.pt(p));
        for (const p of svg) extendBox(box, p);
        if (type === 1 && pts.length >= 2) {
          const [p, q] = svg;
          out.push({ type: 'rectangle', d: `M${m.p(p)}L${m.p([q[0], p[1]])}L${m.p(q)}L${m.p([p[0], q[1]])}Z` });
        } else if (type === 2 && pts.length >= 3) {
          const c = svg[0];
          const u = sub(svg[1], c);
          const w = sub(svg[2], c);
          const { rx, ry } = ellipseAxes(u, w);
          extendBox(box, [c[0] - Math.max(rx, ry), c[1] - Math.max(rx, ry)]);
          extendBox(box, [c[0] + Math.max(rx, ry), c[1] + Math.max(rx, ry)]);
          out.push({ type: 'ellipse', d: arcData(m, c, u, w, 0, Math.PI * 2) + 'Z' });
        } else if (type === 3 && pts.length >= 3) {
          out.push({ type: 'polygon', d: polylineData(m, svg, true) });
        } else if (type === 4 && pts.length >= 4) {
          let d = `M${m.p(svg[0])}`;
          for (let i = 1; i + 2 < svg.length; i += 3) d += `C${m.p(svg[i])} ${m.p(svg[i + 1])} ${m.p(svg[i + 2])}`;
          out.push({ type: 'polybezier', d: d + 'Z' });
        } else {
          this.warnOnce('APPLICATION STRUCTURE ATTRIBUTE region', `a region of type ${type} with ${pts.length} points: skipped`);
        }
      } else {
        const n = member.values.find((x): x is number => typeof x === 'number');
        if (n !== undefined) type = n;
      }
    }
    return out;
  }

  protected endAps() {
    const out = this.out;
    if (!out) return;
    if (this.text) this.textEmit();
    // the innermost open application structure (segments may not cross it)
    while (out.stack.length > 1 && !out.stack[out.stack.length - 1].aps) out.close();
    const o = out.close();
    if (!o?.aps) return;
    const { hotspot, regionBox, record } = o.aps;
    const b = regionBox[0] <= regionBox[2] ? regionBox : o.box;
    if (b[0] <= b[2]) hotspot.bbox = [b[0], b[1], b[2] - b[0], b[3] - b[1]].map((v) => Number(fmt(v, this.m!.decimals))) as [number, number, number, number];
    if (record) this.hotspots.push(hotspot);
  }
}

function realFormat(r: Params): RealFormat {
  const form = r.enum();
  const exp = r.int();
  const frac = r.int();
  // fixed: 16 + 16 or 32 + 32 bits; floating: 9 + 23 (32 bit) or 12 + 52 (64 bit)
  return { fixed: form === 1, bits: exp + frac > 32 ? 64 : 32 };
}

// kendot: the centre of the dot above the baseline, in em
const KENDOT_RISE = 0.95;

/** TEXT SCORE TYPE as text-decoration: 1 right score (underline), 2 left score (overline), 3 through score; 4 kendot: dots of their own. */
function scores(types: number[]): string {
  const names = [...new Set(types.map((t) => ({ 1: 'underline', 2: 'overline', 3: 'line-through' } as Record<number, string>)[t]).filter(Boolean))];
  return names.length ? ` text-decoration="${names.join(' ')}"` : '';
}

/** A length that is a whole multiple of every period (up to 24 times the longest), else the longest; undefined for none. */
function commonPeriod(periods: number[]): number | undefined {
  if (!periods.length) return undefined;
  const longest = Math.max(...periods);
  for (let k = 1; k <= 24; k++) {
    const w = longest * k;
    if (periods.every((p) => Math.abs(w / p - Math.round(w / p)) < 1e-6)) return w;
  }
  return longest;
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const scale = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];

/** The elements of a binary CGM with their names and sizes (for listings and checks). */
export function listElements(bytes: Uint8Array): Array<{ cls: number; id: number; name: string; bytes: number; text?: string }> {
  const out: Array<{ cls: number; id: number; name: string; bytes: number; text?: string }> = [];
  for (const c of commands(bytes)) {
    const info = elementInfo(c.cls, c.id);
    const text = (c.cls === 1 && c.id === 2) || (c.cls === 0 && (c.id === 1 || c.id === 3)) ? latin1(c.data.subarray(1, 1 + (c.data[0] ?? 0))) : undefined;
    out.push({ cls: c.cls, id: c.id, name: info.name, bytes: c.data.length, ...(text !== undefined ? { text } : {}) });
  }
  return out;
}
