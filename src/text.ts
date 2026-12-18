// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// Text: CGM font names to SVG font families, text widths of the standard PDF fonts, the Symbol font.

import { widths } from './metrics.ts';

export type FontFace = {
  family: string; weight: 'normal' | 'bold'; style: 'normal' | 'italic' | 'oblique'; mono: boolean; symbol: boolean;
  serif: boolean;
  /** font-stretch, from the proportionate width */
  stretch?: string;
  /** structure outline: the glyph outlines drawn, not filled */
  outline: boolean;
};

/**
 * Font properties (FONT PROPERTIES, ISO/IEC 9541 values) of one font index: family, posture, weight, proportionate
 * width, design group (class: 4 serif, 5 sans serif) and structure (2 outline).
 */
export type FontProps = { family?: string; weight?: number; posture?: number; width?: number; designGroup?: number[]; structure?: number };

const STRETCH = ['ultra-condensed', 'extra-condensed', 'condensed', 'semi-condensed', 'normal', 'semi-expanded', 'expanded', 'extra-expanded', 'ultra-expanded'];
const STRETCH_FACTOR = [0.5, 0.625, 0.75, 0.875, 1, 1.125, 1.25, 1.5, 2];

/** Cap height of the fonts as a part of the font size (Helvetica 0.718, Times 0.662, Courier 0.571). */
export const CAP = 0.7;
const ASCENT = 0.8;
const DESCENT = 0.21;

/** The SVG font of a CGM font name (eg "Helvetica-BoldOblique", "Hershey:Simplex_Roman", "TIMES_ROMAN"). */
export function fontFace(name: string | undefined, props: FontProps = {}): FontFace {
  const n = (props.family ?? name ?? '').toLowerCase();
  const group = props.designGroup?.[0];
  const symbol = /symbol|greek|dingbat/.test(n);
  const mono = /courier|mono|typewriter|fixed|consol/.test(n);
  const serif = group === 4 || (group !== 5 && /times|roman|serif|georgia|garamond|book|century|palatino/.test(n) && !/sans/.test(n) && !/hershey:simplex/.test(n));
  const generic = symbol ? 'Symbol' : mono ? 'Courier, monospace' : serif ? 'Times, serif' : 'Helvetica, Arial, sans-serif';
  // a family of FONT PROPERTIES first, when it is not one of the generic ones
  const own = props.family?.trim();
  const family = own && !generic.toLowerCase().includes(own.toLowerCase()) ? `${/^[\w -]+$/.test(own) ? own : `'${own.replace(/'/g, '')}'`}, ${generic}` : generic;
  const named = (name ?? '').toLowerCase();
  const bold = (props.weight !== undefined && props.weight > 0 ? props.weight >= 6 : /bold|heavy|black|demi|duplex|triplex/.test(named));
  const italic = props.posture === 4 || props.posture === 5 || (!props.posture && /italic/.test(named));
  const oblique = props.posture === 2 || props.posture === 3 || (!props.posture && /oblique|slant/.test(named));
  const width = props.width && props.width >= 1 && props.width <= 9 && props.width !== 5 ? props.width : undefined;
  return {
    family, weight: bold ? 'bold' : 'normal', style: italic ? 'italic' : oblique ? 'oblique' : 'normal', mono, symbol, serif,
    ...(width ? { stretch: STRETCH[width - 1] } : {}), outline: props.structure === 2,
  };
}

/** The standard PDF font with the widths of a face. */
function metricsFont(face: FontFace): string {
  if (face.symbol) return 'Symbol';
  const bold = face.weight === 'bold';
  if (!face.serif) return bold ? 'Helvetica-Bold' : 'Helvetica';
  const slanted = face.style !== 'normal';
  return `Times-${bold ? (slanted ? 'BoldItalic' : 'Bold') : slanted ? 'Italic' : 'Roman'}`;
}

/**
 * The width of a text in em: the widths of the standard PDF fonts (Courier 0.6); characters they do not have: those
 * of Helvetica, 1 em for CJK, else 0.556 em.
 */
export function textWidth(text: string, face: FontFace): number {
  const stretch = face.stretch ? STRETCH_FACTOR[STRETCH.indexOf(face.stretch)] : 1;
  if (face.mono) return [...text].length * 0.6 * stretch;
  const own = widths(metricsFont(face));
  const fallback = widths('Helvetica');
  let w = 0;
  for (const c of text) {
    const cp = c.codePointAt(0)!;
    w += own.get(cp) ?? fallback.get(cp) ?? (cp >= 0x2e80 ? 1000 : 556);
  }
  return (w / 1000) * stretch;
}

/** The offset of the baseline below the alignment point, in em: top, cap, half, base, bottom. */
export function verticalOffset(align: number, cont: number): number {
  switch (align) {
    case 1: return ASCENT;
    case 2: return CAP;
    case 3: return CAP / 2;
    case 5: return -DESCENT;
    // continuous: a fraction from the bottom (0) to the top (1)
    case 6: return -DESCENT + cont * (ASCENT + DESCENT);
    default: return 0;
  }
}

export const FONT_HEIGHT = ASCENT + DESCENT;

// the Symbol font: Latin letters stand for Greek ones
const GREEK = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ';
const greek = 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ';

/** Text of the Symbol font as Unicode (Greek letters; the rest unchanged). */
export function symbolText(s: string): string {
  let out = '';
  for (const c of s) {
    const u = c.charCodeAt(0);
    if (u >= 65 && u <= 90) out += GREEK[u - 65];
    else if (u >= 97 && u <= 122) out += greek[u - 97];
    else out += c;
  }
  return out;
}

/** Text for XML content and attribute values. */
export const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // characters XML 1.0 does not allow
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
