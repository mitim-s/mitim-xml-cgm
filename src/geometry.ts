// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// Geometry: the VDC to SVG mapping, SVG path data of arcs, conics and splines.

export type Pt = [number, number];

const TAU = Math.PI * 2;

/** Angle normalized to [0, 2π). */
export const norm = (a: number): number => ((a % TAU) + TAU) % TAU;

/**
 * VDC to SVG user space: the VDC extent becomes the viewBox (0 0 width height), y downwards. Axis-parallel, without
 * scaling: one VDC unit is one SVG unit, the axes are mirrored as the extent's corners say.
 */
export class Mapping {
  readonly sx: 1 | -1;
  readonly sy: 1 | -1;
  readonly x0: number;
  readonly y0: number;
  readonly width: number;
  readonly height: number;
  /** decimals of the numbers written */
  readonly decimals: number;

  constructor(p1: Pt, p2: Pt) {
    this.sx = p2[0] >= p1[0] ? 1 : -1;
    // CGM y grows upwards when the second corner is above the first
    this.sy = p2[1] > p1[1] ? -1 : 1;
    this.x0 = p1[0];
    this.y0 = p2[1];
    this.width = Math.abs(p2[0] - p1[0]) || 1;
    this.height = Math.abs(p2[1] - p1[1]) || 1;
    const size = Math.max(this.width, this.height);
    this.decimals = Math.min(6, Math.max(0, 4 - Math.floor(Math.log10(size))));
  }

  x(x: number): number {
    return this.sx * (x - this.x0);
  }

  y(y: number): number {
    return this.sy * (y - this.y0);
  }

  pt(p: Pt): Pt {
    return [this.x(p[0]), this.y(p[1])];
  }

  /** A VDC vector (no translation). */
  vec(v: Pt): Pt {
    return [this.sx * v[0], this.sy * v[1]];
  }

  /** Whether the mapping keeps the orientation (counter-clockwise in VDC stays the positive SVG angle direction). */
  get keepsOrientation(): boolean {
    return this.sx * this.sy > 0;
  }

  n(v: number): string {
    return fmt(v, this.decimals);
  }

  p(p: Pt): string {
    return this.n(p[0]) + ' ' + this.n(p[1]);
  }
}

/** A number with at most so many decimals, without trailing zeros. */
export function fmt(v: number, decimals: number): string {
  if (!Number.isFinite(v)) return '0';
  let s = v.toFixed(decimals);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

/** Path data of SVG points (already mapped). */
export function polylineData(m: Mapping, pts: Pt[], close = false): string {
  if (pts.length === 0) return '';
  let d = 'M' + m.p(pts[0]);
  for (let i = 1; i < pts.length; i++) d += 'L' + m.p(pts[i]);
  return close ? d + 'Z' : d;
}

/**
 * The points of path data as the converter writes it (absolute M, L, C, Q, A, Z), curves in `steps` pieces; a new
 * subpath joins the previous one with a straight line (as the parts of a compound text path).
 */
export function flattenPath(d: string, steps = 16): Pt[] {
  const out: Pt[] = [];
  const tokens = d.match(/[MLCQAZ]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  let i = 0;
  let cmd = '';
  let cur: Pt = [0, 0];
  let start: Pt = [0, 0];
  const num = () => Number(tokens[i++]);
  const add = (p: Pt) => {
    out.push(p);
    cur = p;
  };
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) cmd = tokens[i++].toUpperCase();
    switch (cmd) {
      case 'M': start = [num(), num()]; add(start); cmd = 'L'; break;
      case 'L': add([num(), num()]); break;
      case 'Z': add(start); break;
      case 'C': case 'Q': {
        const p0 = cur;
        const c = cmd === 'C' ? [[num(), num()], [num(), num()]] as Pt[] : [[num(), num()]] as Pt[];
        const p3: Pt = [num(), num()];
        for (let k = 1; k <= steps; k++) {
          const t = k / steps;
          const s = 1 - t;
          if (c.length === 2) add([s ** 3 * p0[0] + 3 * s * s * t * c[0][0] + 3 * s * t * t * c[1][0] + t ** 3 * p3[0], s ** 3 * p0[1] + 3 * s * s * t * c[0][1] + 3 * s * t * t * c[1][1] + t ** 3 * p3[1]]);
          else add([s * s * p0[0] + 2 * s * t * c[0][0] + t * t * p3[0], s * s * p0[1] + 2 * s * t * c[0][1] + t * t * p3[1]]);
        }
        break;
      }
      case 'A': {
        const rx = Math.abs(num()); const ry = Math.abs(num()); const phi = (num() * Math.PI) / 180;
        const large = num(); const sweep = num(); const p: Pt = [num(), num()];
        for (const q of arcPoints(cur, p, rx, ry, phi, large === 1, sweep === 1, steps)) add(q);
        break;
      }
      default: i++;
    }
  }
  return out;
}

/** Points of an SVG arc (endpoint parameterization, SVG 1.1 F.6.5), the end point included. */
function arcPoints(p0: Pt, p1: Pt, rx: number, ry: number, phi: number, large: boolean, sweep: boolean, steps: number): Pt[] {
  if (rx === 0 || ry === 0) return [p1];
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (p0[0] - p1[0]) / 2;
  const dy = (p0[1] - p1[1]) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
  const cx1 = (k * rx * y1) / ry;
  const cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (p0[0] + p1[0]) / 2;
  const cy = sin * cx1 + cos * cy1 + (p0[1] + p1[1]) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t0 = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const out: Pt[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = t0 + (dt * i) / steps;
    out.push([cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos]);
  }
  out[out.length - 1] = p1;
  return out;
}

/** A point at arc length s along a polyline and the direction there; before and after it along the end tangents. */
export function alongPolyline(pts: Pt[], s: number): { p: Pt; dir: Pt } {
  const seg = (i: number): { a: Pt; b: Pt; len: number } => ({ a: pts[i], b: pts[i + 1], len: Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) });
  const dirOf = (g: { a: Pt; b: Pt; len: number }): Pt => [(g.b[0] - g.a[0]) / g.len, (g.b[1] - g.a[1]) / g.len];
  const segments = pts.slice(0, -1).map((_, i) => seg(i)).filter((g) => g.len > 0);
  if (!segments.length) return { p: pts[0], dir: [1, 0] };
  if (s < 0) {
    const d = dirOf(segments[0]);
    return { p: [segments[0].a[0] + d[0] * s, segments[0].a[1] + d[1] * s], dir: d };
  }
  let rest = s;
  for (const g of segments) {
    const d = dirOf(g);
    if (rest <= g.len || g === segments[segments.length - 1]) return { p: [g.a[0] + d[0] * rest, g.a[1] + d[1] * rest], dir: d };
    rest -= g.len;
  }
  return { p: pts[pts.length - 1], dir: [1, 0] };
}

/** The arc length along a polyline of the point nearest to p. */
export function nearestArcLength(pts: Pt[], p: Pt): number {
  let best = Infinity;
  let at = 0;
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t = len > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len))) : 0;
    const dist = Math.hypot(a[0] + (b[0] - a[0]) * t - p[0], a[1] + (b[1] - a[1]) * t - p[1]);
    if (dist < best) {
      best = dist;
      at = total + t * len;
    }
    total += len;
  }
  return at;
}

/** The SVG radii and rotation of the ellipse centre + A·(cos t, sin t) (A: 2×2, columns u, v). */
export function ellipseAxes(u: Pt, v: Pt): { rx: number; ry: number; rotation: number } {
  // A·Aᵀ = [[p, q], [q, r]]: its eigenvalues are the squared semi-axes
  const p = u[0] * u[0] + v[0] * v[0];
  const q = u[0] * u[1] + v[0] * v[1];
  const r = u[1] * u[1] + v[1] * v[1];
  const mid = (p + r) / 2;
  const d = Math.sqrt(((p - r) / 2) ** 2 + q * q);
  const rotation = 0.5 * Math.atan2(2 * q, p - r);
  return { rx: Math.sqrt(Math.max(0, mid + d)), ry: Math.sqrt(Math.max(0, mid - d)), rotation: (rotation * 180) / Math.PI };
}

/**
 * Path data of an elliptical arc centre + u·cos t + v·sin t (SVG space) from t0 over dt (negative: decreasing t).
 * move: start with M (else L to the start point, for connected paths).
 */
export function arcData(m: Mapping, c: Pt, u: Pt, v: Pt, t0: number, dt: number, start: 'M' | 'L' | '' = 'M'): string {
  const at = (t: number): Pt => [c[0] + u[0] * Math.cos(t) + v[0] * Math.sin(t), c[1] + u[1] * Math.cos(t) + v[1] * Math.sin(t)];
  const { rx, ry, rotation } = ellipseAxes(u, v);
  const det = u[0] * v[1] - u[1] * v[0];
  const sweep = (det > 0) === (dt > 0) ? 1 : 0;
  let d = start ? start + m.p(at(t0)) : '';
  // at most half an ellipse per SVG arc command: no ambiguity near full turns
  const steps = Math.max(1, Math.ceil(Math.abs(dt) / Math.PI - 1e-9));
  for (let i = 1; i <= steps; i++) {
    const t = t0 + (dt * i) / steps;
    const large = Math.abs(dt / steps) > Math.PI ? 1 : 0;
    d += `A${m.n(rx)} ${m.n(ry)} ${fmt(rotation, 3)} ${large} ${sweep} ${m.p(at(t))}`;
  }
  return d;
}

/** The parameter t of the point of the ellipse centre + u·cos t + v·sin t in a direction (both VDC or both SVG). */
export function ellipseParameter(u: Pt, v: Pt, dir: Pt): number {
  const det = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(det) < 1e-12) return Math.atan2(dir[1], dir[0]);
  // A⁻¹·dir
  const a = (v[1] * dir[0] - v[0] * dir[1]) / det;
  const b = (-u[1] * dir[0] + u[0] * dir[1]) / det;
  return Math.atan2(b, a);
}

/** The circle through three points, or undefined when they are collinear. */
export function circleThrough(a: Pt, b: Pt, c: Pt): { centre: Pt; r: number } | undefined {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12 * (Math.abs(a[0]) + Math.abs(a[1]) + Math.abs(c[0]) + Math.abs(c[1]) + 1)) return undefined;
  const a2 = a[0] ** 2 + a[1] ** 2;
  const b2 = b[0] ** 2 + b[1] ** 2;
  const c2 = c[0] ** 2 + c[1] ** 2;
  const x = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const y = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { centre: [x, y], r: Math.hypot(a[0] - x, a[1] - y) };
}

/** The start angle and the signed sweep of the arc from a through b to c around a centre (VDC angles). */
export function threePointSweep(centre: Pt, a: Pt, b: Pt, c: Pt): { t0: number; dt: number } {
  const ang = (p: Pt) => Math.atan2(p[1] - centre[1], p[0] - centre[0]);
  const t0 = ang(a);
  const d13 = norm(ang(c) - t0);
  const d12 = norm(ang(b) - t0);
  return d12 <= d13 ? { t0, dt: d13 } : { t0, dt: -(TAU - d13) };
}

/** Points of the hyperbola centre + a·cosh t + b·sinh t between the directions of two vectors (VDC). */
export function hyperbolaPoints(c: Pt, a: Pt, b: Pt, s: Pt, e: Pt, segments = 64): Pt[] | undefined {
  const param = (d: Pt): number | undefined => {
    const det = a[0] * b[1] - a[1] * b[0];
    if (Math.abs(det) < 1e-12) return undefined;
    const x = (b[1] * d[0] - b[0] * d[1]) / det;
    const y = (-a[1] * d[0] + a[0] * d[1]) / det;
    if (x <= 0 || Math.abs(y) >= x) return undefined;
    return Math.atanh(y / x);
  };
  const t0 = param(s);
  const t1 = param(e);
  if (t0 === undefined || t1 === undefined) return undefined;
  const out: Pt[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = t0 + ((t1 - t0) * i) / segments;
    out.push([c[0] + a[0] * Math.cosh(t) + b[0] * Math.sinh(t), c[1] + a[1] * Math.cosh(t) + b[1] * Math.sinh(t)]);
  }
  return out;
}

/** Points of a (rational) B-spline of an order over a knot vector, sampled from t0 to t1 (VDC). */
export function splinePoints(order: number, ctrl: Pt[], knots: number[], t0: number, t1: number, weights?: number[]): Pt[] {
  const n = ctrl.length;
  const k = order;
  if (n < k || knots.length < n + k) return ctrl.slice();
  const w = weights ?? ctrl.map(() => 1);
  const samples = Math.max(16, n * 8);
  const out: Pt[] = [];
  for (let s = 0; s <= samples; s++) {
    let t = t0 + ((t1 - t0) * s) / samples;
    // the knot span: knots[span] <= t < knots[span + 1], within the defined range
    let span = k - 1;
    while (span < n - 1 && t >= knots[span + 1]) span++;
    t = Math.min(Math.max(t, knots[k - 1]), knots[n]);
    // de Boor in homogeneous coordinates
    const d: Array<[number, number, number]> = [];
    for (let j = 0; j < k; j++) {
      const i = span - k + 1 + j;
      d.push([ctrl[i][0] * w[i], ctrl[i][1] * w[i], w[i]]);
    }
    for (let r = 1; r < k; r++) {
      for (let j = k - 1; j >= r; j--) {
        const i = span - k + 1 + j;
        const den = knots[i + k - r] - knots[i];
        const alpha = den === 0 ? 0 : (t - knots[i]) / den;
        for (let c = 0; c < 3; c++) d[j][c] = (1 - alpha) * d[j - 1][c] + alpha * d[j][c];
      }
    }
    const [x, y, h] = d[k - 1];
    out.push(h === 0 ? [x, y] : [x / h, y / h]);
  }
  return out;
}

/** The bounding box of points: [minX, minY, maxX, maxY]. */
export type Box = [number, number, number, number];

export const emptyBox = (): Box => [Infinity, Infinity, -Infinity, -Infinity];

export function extendBox(b: Box, p: Pt) {
  if (p[0] < b[0]) b[0] = p[0];
  if (p[1] < b[1]) b[1] = p[1];
  if (p[0] > b[2]) b[2] = p[0];
  if (p[1] > b[3]) b[3] = p[1];
}

export function mergeBox(into: Box, b: Box) {
  if (b[0] > b[2]) return;
  extendBox(into, [b[0], b[1]]);
  extendBox(into, [b[2], b[3]]);
}
