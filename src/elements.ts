// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 MITIM Professional Services DOO

// The CGM elements (ISO/IEC 8632-1, versions 1 to 4) by class and id, and how far the SVG conversion supports them.
// The README tables are generated from this list (a test keeps them in step).

/**
 * supported: drawn or applied as specified; partial: drawn, with the limits in the note; ignored: read, without
 * effect on the drawing (by design); unsupported: read and skipped, with a warning.
 */
export type Support = 'supported' | 'partial' | 'ignored' | 'unsupported';

export type ElementInfo = { cls: number; id: number; name: string; support: Support; note?: string };

const E = (cls: number, id: number, name: string, support: Support, note?: string): ElementInfo => ({ cls, id, name, support, ...(note ? { note } : {}) });

export const ELEMENTS: ElementInfo[] = [
  // class 0: delimiters
  E(0, 0, 'NO-OP', 'supported', 'padding, skipped'),
  E(0, 1, 'BEGIN METAFILE', 'supported'),
  E(0, 2, 'END METAFILE', 'supported'),
  E(0, 3, 'BEGIN PICTURE', 'supported', 'one SVG per picture'),
  E(0, 4, 'BEGIN PICTURE BODY', 'supported'),
  E(0, 5, 'END PICTURE', 'supported'),
  E(0, 6, 'BEGIN SEGMENT', 'supported', 'an SVG group'),
  E(0, 7, 'END SEGMENT', 'supported'),
  E(0, 8, 'BEGIN FIGURE', 'supported', 'the primitives inside form one filled area'),
  E(0, 9, 'END FIGURE', 'supported'),
  E(0, 13, 'BEGIN PROTECTION REGION', 'ignored'),
  E(0, 14, 'END PROTECTION REGION', 'ignored'),
  E(0, 15, 'BEGIN COMPOUND LINE', 'supported', 'the parts as one path, with the line attributes of the first part'),
  E(0, 16, 'END COMPOUND LINE', 'supported'),
  E(0, 17, 'BEGIN COMPOUND TEXT PATH', 'supported', 'the reference path of later text, not drawn'),
  E(0, 18, 'END COMPOUND TEXT PATH', 'supported'),
  E(0, 19, 'BEGIN TILE ARRAY', 'supported', 'the tiles as SVG images, clipped to the image'),
  E(0, 20, 'END TILE ARRAY', 'supported'),
  E(0, 21, 'BEGIN APPLICATION STRUCTURE', 'supported', 'an SVG group with the structure id: layers, objects, hotspots'),
  E(0, 22, 'BEGIN APPLICATION STRUCTURE BODY', 'supported'),
  E(0, 23, 'END APPLICATION STRUCTURE', 'supported'),

  // class 1: metafile descriptor
  E(1, 1, 'METAFILE VERSION', 'supported'),
  E(1, 2, 'METAFILE DESCRIPTION', 'supported', 'the profile is reported'),
  E(1, 3, 'VDC TYPE', 'supported'),
  E(1, 4, 'INTEGER PRECISION', 'supported'),
  E(1, 5, 'REAL PRECISION', 'supported'),
  E(1, 6, 'INDEX PRECISION', 'supported'),
  E(1, 7, 'COLOUR PRECISION', 'supported'),
  E(1, 8, 'COLOUR INDEX PRECISION', 'supported'),
  E(1, 9, 'MAXIMUM COLOUR INDEX', 'supported'),
  E(1, 10, 'COLOUR VALUE EXTENT', 'supported'),
  E(1, 11, 'METAFILE ELEMENT LIST', 'ignored'),
  E(1, 12, 'METAFILE DEFAULTS REPLACEMENT', 'supported'),
  E(1, 13, 'FONT LIST', 'supported', 'mapped to generic font families'),
  E(1, 14, 'CHARACTER SET LIST', 'supported', 'ISO 8859 parts, EUC multibyte sets, UTF-8, UTF-16 and UCS-4'),
  E(1, 15, 'CHARACTER CODING ANNOUNCER', 'ignored'),
  E(1, 16, 'NAME PRECISION', 'supported'),
  E(1, 17, 'MAXIMUM VDC EXTENT', 'ignored'),
  E(1, 18, 'SEGMENT PRIORITY EXTENT', 'ignored'),
  E(1, 19, 'COLOUR MODEL', 'supported', 'RGB, CMYK, CIELAB, CIELUV and RGB-related, to sRGB'),
  E(1, 20, 'COLOUR CALIBRATION', 'partial', 'the reference white (CIELAB, CIELUV) and matrix 2 (RGB-related); matrix 1 and the look-up tables are not needed for sRGB output'),
  E(1, 21, 'FONT PROPERTIES', 'partial', 'family, posture, weight, proportionate width, design group and structure'),
  E(1, 22, 'GLYPH MAPPING', 'ignored'),
  E(1, 23, 'SYMBOL LIBRARY LIST', 'unsupported', 'external symbol libraries (not in WebCGM)'),
  E(1, 24, 'PICTURE DIRECTORY', 'ignored'),

  // class 2: picture descriptor
  E(2, 1, 'SCALING MODE', 'supported', 'metric: the SVG size in mm'),
  E(2, 2, 'COLOUR SELECTION MODE', 'supported'),
  E(2, 3, 'LINE WIDTH SPECIFICATION MODE', 'supported'),
  E(2, 4, 'MARKER SIZE SPECIFICATION MODE', 'supported'),
  E(2, 5, 'EDGE WIDTH SPECIFICATION MODE', 'supported'),
  E(2, 6, 'VDC EXTENT', 'supported', 'the SVG viewBox'),
  E(2, 7, 'BACKGROUND COLOUR', 'supported'),
  E(2, 8, 'DEVICE VIEWPORT', 'ignored'),
  E(2, 9, 'DEVICE VIEWPORT SPECIFICATION MODE', 'ignored'),
  E(2, 10, 'DEVICE VIEWPORT MAPPING', 'ignored'),
  E(2, 11, 'LINE REPRESENTATION', 'ignored', 'bundles: the individual attributes apply'),
  E(2, 12, 'MARKER REPRESENTATION', 'ignored', 'bundles: the individual attributes apply'),
  E(2, 13, 'TEXT REPRESENTATION', 'ignored', 'bundles: the individual attributes apply'),
  E(2, 14, 'FILL REPRESENTATION', 'ignored', 'bundles: the individual attributes apply'),
  E(2, 15, 'EDGE REPRESENTATION', 'ignored', 'bundles: the individual attributes apply'),
  E(2, 16, 'INTERIOR STYLE SPECIFICATION MODE', 'supported'),
  E(2, 17, 'LINE AND EDGE TYPE DEFINITION', 'supported', 'dash patterns of private line types'),
  E(2, 18, 'HATCH STYLE DEFINITION', 'supported', 'directions, duty cycle, gaps and line types; the lines one gap unit wide'),
  E(2, 19, 'GEOMETRIC PATTERN DEFINITION', 'supported', 'the segment, clipped to the pattern extent, as the pattern tile'),
  E(2, 20, 'APPLICATION STRUCTURE DIRECTORY', 'ignored'),

  // class 3: control
  E(3, 1, 'VDC INTEGER PRECISION', 'supported'),
  E(3, 2, 'VDC REAL PRECISION', 'supported'),
  E(3, 3, 'AUXILIARY COLOUR', 'supported', 'with TRANSPARENCY off: the gaps of dashed lines and edges, the background of hatches'),
  E(3, 4, 'TRANSPARENCY', 'supported', 'off: the background colour is painted; gaps of dashes and hatch backgrounds in the auxiliary colour'),
  E(3, 5, 'CLIP RECTANGLE', 'supported'),
  E(3, 6, 'CLIP INDICATOR', 'supported'),
  E(3, 7, 'LINE CLIPPING MODE', 'ignored', 'clipped at the shape'),
  E(3, 8, 'MARKER CLIPPING MODE', 'ignored', 'clipped at the shape'),
  E(3, 9, 'EDGE CLIPPING MODE', 'ignored', 'clipped at the shape'),
  E(3, 10, 'NEW REGION', 'supported', 'a new subpath of a figure'),
  E(3, 11, 'SAVE PRIMITIVE CONTEXT', 'supported'),
  E(3, 12, 'RESTORE PRIMITIVE CONTEXT', 'supported'),
  E(3, 17, 'PROTECTION REGION INDICATOR', 'ignored'),
  E(3, 18, 'GENERALIZED TEXT PATH MODE', 'supported', 'characters along the compound text path, upright or turned to it'),
  E(3, 19, 'MITRE LIMIT', 'supported'),
  E(3, 20, 'TRANSPARENT CELL COLOUR', 'partial', 'cell arrays and tiles: that colour transparent (PNG tiles: a tRNS chunk, or decoded and written again); not in JPEG tiles (lossy)'),

  // class 4: graphical primitives
  E(4, 1, 'POLYLINE', 'supported'),
  E(4, 2, 'DISJOINT POLYLINE', 'supported'),
  E(4, 3, 'POLYMARKER', 'supported', 'dot, plus, asterisk, circle, cross'),
  E(4, 4, 'TEXT', 'partial', 'SVG text in a generic font family: kerning and the exact font differ'),
  E(4, 5, 'RESTRICTED TEXT', 'partial', 'fitted to the box with the widths of the standard PDF fonts'),
  E(4, 6, 'APPEND TEXT', 'supported'),
  E(4, 7, 'POLYGON', 'supported'),
  E(4, 8, 'POLYGON SET', 'supported', 'edges by their edge flags'),
  E(4, 9, 'CELL ARRAY', 'supported', 'a PNG image'),
  E(4, 10, 'GENERALIZED DRAWING PRIMITIVE', 'unsupported', 'no standard meaning'),
  E(4, 11, 'RECTANGLE', 'supported'),
  E(4, 12, 'CIRCLE', 'supported'),
  E(4, 13, 'CIRCULAR ARC 3 POINT', 'supported'),
  E(4, 14, 'CIRCULAR ARC 3 POINT CLOSE', 'supported'),
  E(4, 15, 'CIRCULAR ARC CENTRE', 'supported'),
  E(4, 16, 'CIRCULAR ARC CENTRE CLOSE', 'supported'),
  E(4, 17, 'ELLIPSE', 'supported'),
  E(4, 18, 'ELLIPTICAL ARC', 'supported'),
  E(4, 19, 'ELLIPTICAL ARC CLOSE', 'supported'),
  E(4, 20, 'CIRCULAR ARC CENTRE REVERSED', 'supported'),
  E(4, 21, 'CONNECTING EDGE', 'supported'),
  E(4, 22, 'HYPERBOLIC ARC', 'supported', 'as a polyline of 64 segments'),
  E(4, 23, 'PARABOLIC ARC', 'supported', 'a quadratic Bézier curve'),
  E(4, 24, 'NON-UNIFORM B-SPLINE', 'supported', 'as a polyline'),
  E(4, 25, 'NON-UNIFORM RATIONAL B-SPLINE', 'supported', 'as a polyline'),
  E(4, 26, 'POLYBEZIER', 'supported'),
  E(4, 27, 'POLYSYMBOL', 'unsupported', 'external symbol libraries (not in WebCGM)'),
  E(4, 28, 'BITONAL TILE', 'supported', 'compressions: null, CCITT T.6 and T.4 (the pdf.js decoder), bitmap, run length'),
  E(4, 29, 'TILE', 'partial', 'compressions: baseline JPEG and PNG (embedded), bitmap, run length, null and CCITT; not LZW (registered, not in WebCGM)'),

  // class 5: attributes
  E(5, 1, 'LINE BUNDLE INDEX', 'ignored', 'bundles: the individual attributes apply'),
  E(5, 2, 'LINE TYPE', 'supported', 'solid, dash, dot, dash-dot, dash-dot-dot, defined types and the registered 6 to 15: single arrow, single dot, double arrow, stitch, chain, center, hidden, phantom, break styles 1 and 2 (break lines on polylines only)'),
  E(5, 3, 'LINE WIDTH', 'supported'),
  E(5, 4, 'LINE COLOUR', 'supported'),
  E(5, 5, 'MARKER BUNDLE INDEX', 'ignored', 'bundles: the individual attributes apply'),
  E(5, 6, 'MARKER TYPE', 'supported'),
  E(5, 7, 'MARKER SIZE', 'supported'),
  E(5, 8, 'MARKER COLOUR', 'supported'),
  E(5, 9, 'TEXT BUNDLE INDEX', 'ignored', 'bundles: the individual attributes apply'),
  E(5, 10, 'TEXT FONT INDEX', 'supported'),
  E(5, 11, 'TEXT PRECISION', 'ignored'),
  E(5, 12, 'CHARACTER EXPANSION FACTOR', 'supported'),
  E(5, 13, 'CHARACTER SPACING', 'supported'),
  E(5, 14, 'TEXT COLOUR', 'supported'),
  E(5, 15, 'CHARACTER HEIGHT', 'supported', 'the cap height'),
  E(5, 16, 'CHARACTER ORIENTATION', 'supported', 'rotation, skew and aspect'),
  E(5, 17, 'TEXT PATH', 'supported', 'up and down as one character per line'),
  E(5, 18, 'TEXT ALIGNMENT', 'supported'),
  E(5, 19, 'CHARACTER SET INDEX', 'supported', 'the G0 set; the Symbol font as Greek letters'),
  E(5, 20, 'ALTERNATE CHARACTER SET INDEX', 'supported', 'the G1 set: high bit codes, or after SO'),
  E(5, 21, 'FILL BUNDLE INDEX', 'ignored', 'bundles: the individual attributes apply'),
  E(5, 22, 'INTERIOR STYLE', 'supported', 'hollow, solid, hatch, pattern, empty; geometric pattern and interpolated with the fill colour'),
  E(5, 23, 'FILL COLOUR', 'supported'),
  E(5, 24, 'HATCH INDEX', 'supported'),
  E(5, 25, 'PATTERN INDEX', 'supported'),
  E(5, 26, 'EDGE BUNDLE INDEX', 'ignored', 'bundles: the individual attributes apply'),
  E(5, 27, 'EDGE TYPE', 'supported'),
  E(5, 28, 'EDGE WIDTH', 'supported'),
  E(5, 29, 'EDGE COLOUR', 'supported'),
  E(5, 30, 'EDGE VISIBILITY', 'supported'),
  E(5, 31, 'FILL REFERENCE POINT', 'supported'),
  E(5, 32, 'PATTERN TABLE', 'supported'),
  E(5, 33, 'PATTERN SIZE', 'supported'),
  E(5, 34, 'COLOUR TABLE', 'supported'),
  E(5, 35, 'ASPECT SOURCE FLAGS', 'ignored', 'bundles: the individual attributes apply'),
  E(5, 36, 'PICK IDENTIFIER', 'ignored'),
  E(5, 37, 'LINE CAP', 'supported'),
  E(5, 38, 'LINE JOIN', 'supported'),
  E(5, 39, 'LINE TYPE CONTINUATION', 'ignored'),
  E(5, 40, 'LINE TYPE INITIAL OFFSET', 'supported'),
  E(5, 41, 'TEXT SCORE TYPE', 'supported', 'right, left and through score as underline, overline, line-through; kendot as a dot per character'),
  E(5, 42, 'RESTRICTED TEXT TYPE', 'supported'),
  E(5, 43, 'INTERPOLATED INTERIOR', 'supported', 'parallel and elliptical as SVG gradients (interpolated in sRGB); triangular as an image'),
  E(5, 44, 'EDGE CAP', 'supported'),
  E(5, 45, 'EDGE JOIN', 'supported'),
  E(5, 46, 'EDGE TYPE CONTINUATION', 'ignored'),
  E(5, 47, 'EDGE TYPE INITIAL OFFSET', 'supported'),
  E(5, 48, 'SYMBOL LIBRARY INDEX', 'unsupported', 'external symbol libraries (not in WebCGM)'),
  E(5, 49, 'SYMBOL COLOUR', 'unsupported', 'external symbol libraries (not in WebCGM)'),
  E(5, 50, 'SYMBOL SIZE', 'unsupported', 'external symbol libraries (not in WebCGM)'),
  E(5, 51, 'SYMBOL ORIENTATION', 'unsupported', 'external symbol libraries (not in WebCGM)'),

  // class 6, 7: escape, external
  E(6, 1, 'ESCAPE', 'ignored'),
  E(7, 1, 'MESSAGE', 'ignored', 'reported as a note'),
  E(7, 2, 'APPLICATION DATA', 'ignored'),

  // class 8: segment control
  E(8, 1, 'COPY SEGMENT', 'supported', 'an SVG use of the segment group, with its transformation'),
  E(8, 2, 'INHERITANCE FILTER', 'ignored'),
  E(8, 3, 'CLIP INHERITANCE', 'ignored'),
  E(8, 4, 'SEGMENT TRANSFORMATION', 'ignored'),
  E(8, 5, 'SEGMENT HIGHLIGHTING', 'ignored'),
  E(8, 6, 'SEGMENT DISPLAY PRIORITY', 'ignored'),
  E(8, 7, 'SEGMENT PICK PRIORITY', 'ignored'),

  // class 9: application structure descriptor
  E(9, 1, 'APPLICATION STRUCTURE ATTRIBUTE', 'supported', 'WebCGM name, region, linkuri, screentip, layername, visibility, interactivity'),
];

const BY_KEY = new Map(ELEMENTS.map((e) => [`${e.cls}/${e.id}`, e]));

/** The element of a class and id; unknown ones are named by number. */
export const elementInfo = (cls: number, id: number): ElementInfo =>
  BY_KEY.get(`${cls}/${id}`) ?? { cls, id, name: `ELEMENT ${cls}/${id}`, support: 'unsupported', note: 'not an element of ISO/IEC 8632' };

/** The README tables: the elements by support (Markdown). */
export function supportTables(): string {
  const sections: Array<[Support, string]> = [
    ['supported', 'Supported'],
    ['partial', 'Partly supported'],
    ['unsupported', 'Not supported (skipped with a warning)'],
    ['ignored', 'Read without effect on the drawing'],
  ];
  let s = '';
  for (const [support, title] of sections) {
    s += `### ${title}\n\n| Class/id | Element | Note |\n|---|---|---|\n`;
    for (const e of ELEMENTS.filter((x) => x.support === support)) s += `| ${e.cls}/${e.id} | ${e.name} | ${e.note ?? ''} |\n`;
    s += '\n';
  }
  return s.trimEnd() + '\n';
}
