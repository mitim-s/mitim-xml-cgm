// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// The colour models of ISO/IEC 8632-1 (COLOUR MODEL 2, 3, 5) to sRGB, 0..1 per component (annex G).

export type Xyz = [number, number, number];

/** CIE standard illuminant D65, Y = 1 (the CGM reference white without COLOUR CALIBRATION). */
export const D65: Xyz = [0.95047, 1, 1.08883];

const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

export function labToXyz([L, a, b]: number[], white: Xyz = D65): Xyz {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const f = (t: number) => (t ** 3 > EPS ? t ** 3 : (116 * t - 16) / KAPPA);
  return [white[0] * f(fx), white[1] * (L > KAPPA * EPS ? fy ** 3 : L / KAPPA), white[2] * f(fz)];
}

export function luvToXyz([L, u, v]: number[], white: Xyz = D65): Xyz {
  if (L <= 0) return [0, 0, 0];
  const d = white[0] + 15 * white[1] + 3 * white[2];
  const un = (4 * white[0]) / d;
  const vn = (9 * white[1]) / d;
  const Y = white[1] * (L > KAPPA * EPS ? ((L + 16) / 116) ** 3 : L / KAPPA);
  const up = u / (13 * L) + un;
  const vp = v / (13 * L) + vn;
  if (vp === 0) return [0, Y, 0];
  return [(Y * 9 * up) / (4 * vp), Y, (Y * (12 - 3 * up - 20 * vp)) / (4 * vp)];
}

/** CIEXYZ (D65) to sRGB, gamma encoded, clipped to 0..1. */
export function xyzToRgb([X, Y, Z]: Xyz): number[] {
  const lin = [
    3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z,
    -0.969266 * X + 1.8760108 * Y + 0.041556 * Z,
    0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z,
  ];
  return lin.map((c) => {
    const v = Math.min(1, Math.max(0, c));
    return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  });
}

/** ITU-R BT.601 Y'CbCr to R'G'B' (annex G.5), the RGB-related model without a calibration matrix. */
export const YCBCR: number[] = [1, 0, 1.402, 1, -0.344136, -0.714136, 1, 1.772, 0];

/** An RGB-related colour (A, B, C) through a 3 × 3 matrix (rows R, G, B) to RGB, clipped to 0..1. */
export const relatedToRgb = (abc: number[], matrix: number[] = YCBCR): number[] =>
  [0, 1, 2].map((i) => Math.min(1, Math.max(0, matrix[i * 3] * abc[0] + matrix[i * 3 + 1] * abc[1] + matrix[i * 3 + 2] * abc[2])));
