<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 MITIM Professional Services DOO -->

# CGM to SVG

Converts binary CGM (ISO/IEC 8632-1 and -3, versions 1 to 4, WebCGM 1.0 to 2.1) to SVG 1.1, with the WebCGM application structures (layers, objects, hotspots) kept as SVG groups and returned as data.

The module (`src/`) is self-contained: no imports beyond its own files (no Node built-ins, no installed packages; PNG compression is its own, `src/zlib.ts`), so the same code runs in Node and in browsers. The command line, `src/cli.ts`, is the only Node part (with the scripts `build.ts` and `support-tables.ts`).

## Install

```sh
npm install @mitim-s/mitim-xml-cgm
```

The command line without installing, or installed once for every folder:

```sh
npx @mitim-s/mitim-xml-cgm ICN-XXX.CGM -o svg
npm install -g @mitim-s/mitim-xml-cgm
mitim-xml-cgm ICN-XXX.CGM -o svg
```

No dependencies. Node ≥ 20; in browsers through any bundler (see [Browser](#browser)). The package holds JavaScript with type declarations (`dist/`), built from the TypeScript sources by `npm run build` (`build.ts`; `npm pack` and `npm publish` run it).

## Third-party code

| File | From | License |
|---|---|---|
| `src/vendor/ccitt.js` | the CCITT fax decoder (T.4, T.6) of [pdf.js](https://github.com/mozilla/pdf.js) v5.6.205, `src/core/ccitt.js`; Copyright 2012 Mozilla Foundation, Copyright 1996-2003 Glyph & Cog, LLC. Changed: its import of `FormatError` and `info` replaced by local definitions | Apache License 2.0 |
| `src/metrics.ts` | glyph widths of the standard PDF fonts (Helvetica, Times, Symbol), generated from pdf.js v5.6.205 `src/core/metrics.js` and `glyphlist.js`; Copyright 2012 Mozilla Foundation. The widths are those of the Adobe Core 14 AFM files | Apache License 2.0 |

Later pdf.js versions decode CCITT with WebAssembly; this is the last plain JavaScript decoder.

## Raster images

Cell arrays become PNG images. Tile arrays (WebCGM raster) become one SVG image per tile, clipped to the image:

| Compression | Bitonal tile | Tile |
|---|---|---|
| 0, 1 null background, foreground | yes | yes (colour index 0, 1; direct colour: background colour, black) |
| 2 CCITT T.6, 3 T.4 one-dimensional, 4 T.4 two-dimensional | yes (pdf.js decoder) | yes (as null tiles; 1-bit, indexed by ISO) |
| 5 bitmap | yes | yes |
| 6 run length (run count bits: the method-specific parameters) | yes | yes |
| 7 baseline JPEG | | yes, embedded as it is |
| 8 LZW | | no, with a warning |
| 9 PNG | | yes, embedded (the PNG rebuilt from the IHDR chunk of the method-specific parameters and the bitmap) |

As ISO/IEC 8632-1 defines them: the cell sizes of BEGIN TILE ARRAY are cells per VDC unit; the position is the corner of the first image cell, after the image offsets; a row padding indicator n > 0 pads each row to a multiple of n cells (dropped); run length packets cover the whole tile, not single rows. Null tiles in direct colour are the background colour and black. TRANSPARENT CELL COLOUR applies to cell arrays and decoded tiles, and to PNG tiles: a tRNS chunk is added, or, for a PNG with an alpha channel or a tRNS chunk of its own, the pixels are decoded, that colour cleared and the PNG written again. Not to JPEG tiles: lossy compression changes the colour of the pixels.

## Text

Text becomes SVG `<text>` with the character orientation as a matrix. Fonts map to generic families by the font name and FONT PROPERTIES (family, posture, weight, proportionate width as `font-stretch`, serif or sans serif by the design group, outline as a stroked glyph). Widths for alignment and restricted text come from the metrics of the standard PDF fonts (`src/metrics.ts`).

- Text paths right and left as one line; up and down one character per line, fitted to the height of a restricted text box.
- COMPOUND TEXT PATH: the lines between its begin and end are not drawn; they are the path of the text that follows. With GENERALIZED TEXT PATH MODE on, each character is placed along it by arc length (beyond the ends along the end tangents), upright (non-tangential) or turned to the path (axis-tangential).
- Character sets: CHARACTER SET INDEX is G0, ALTERNATE CHARACTER SET INDEX G1 (codes with the high bit set, or after SO until SI). A WebCGM metafile whose BEGIN METAFILE identifier starts with the UTF-8 or UTF-16 escape has every string in that encoding: text, font names, application structure ids and attributes.
- TEXT SCORE TYPE: right, left and through score as `text-decoration`; kendot as a dot above each character (beside it on vertical text paths).

## Checks

Checked with the 353 files of the WebCGM 2.1 test suite (OASIS, which includes the CGM Open / NIST viewer test suite): every file converts without a warning; the files with tiles, line types, interpolated interiors, text paths, text on a compound text path and UTF-8 / UTF-16 text match their reference images (line types 9 to 15 in proportion, not in absolute dash lengths). Pattern fills follow PATTERN SIZE as ISO/IEC 8632-1 7.7.33 defines it (the colour table divided over the pattern box); the reference images of PATTBL01 and setGetPatternIndex ignore it (one cell per image pixel, or about 1 mm per cell), so their patterns differ in size.

## Profiles

Tested with:

- WebCGM 1.0, 2.0 and 2.1
- S1000D
- ATA GRAPHICS.GREXCHANGE

Other profiles of ISO/IEC 8632 binary metafiles are read the same way. The profile of a metafile is returned as `profile`.

## Use

The input is the bytes of a CGM (`Uint8Array`); the output is SVG text and data. The library itself reads and writes no files.

### Command line converter (Node)

`mitim-xml-cgm` converts CGM files to SVG files: installed (see [Install](#install)), or `npx @mitim-s/mitim-xml-cgm` without installing. In a checkout of the sources, `node src/cli.ts` runs the same (Node ≥ 22.18 runs the TypeScript directly).

```sh
# one file: ICN-XXX.svg beside it
mitim-xml-cgm ICN-XXX.CGM

# several files into a folder, with the hotspots as JSON
mitim-xml-cgm ICN-A.CGM ICN-B.CGM -o svg --hotspots

# every *.cgm of a folder and its subfolders, into svg/ with the same subfolders
mitim-xml-cgm graphics -r -o svg

# abstract pictures 150 mm on the longer side, ids prefixed (several SVGs in one HTML page)
mitim-xml-cgm ICN-XXX.CGM -o svg --size 150 --id-prefix icn1-

# the elements of a CGM, to see what it holds
mitim-xml-cgm ICN-XXX.CGM --list
```

A folder argument means its `*.cgm` files (any case), sorted by name; with `-r` also those of its subfolders. Without `-o` the SVGs go beside the CGMs.

```
> mitim-xml-cgm TXTPTH01.cgm -o svg --hotspots
svg/TXTPTH01.svg
svg/TXTPTH01.hotspots.json

> mitim-xml-cgm TXTPTH01.cgm --list
TXTPTH01.cgm:
  0/1 BEGIN METAFILE [9] "TXTPTH01"
  1/1 METAFILE VERSION [2]
  1/2 METAFILE DESCRIPTION [95] "\"ProfileId:WebCGM\"\"ProfileEd:1.0\"…"
  …
```

| Option | Meaning |
|---|---|
| `-o`, `--out <dir>` | output folder (default: beside each CGM) |
| `-r`, `--recursive` | also the CGMs in subfolders of a folder argument (under `--out` in the same subfolders) |
| `--size <mm>` | size of the longer side of pictures with abstract scaling (default: 200) |
| `--id-prefix <text>` | prefix of every SVG id and CSS class |
| `--max-pixels <n>` | the most cells of one raster image (default: 16777216) |
| `--link-schemes <list>` | URI schemes of hotspot links written as SVG links, comma separated (default: `http,https,mailto,ftp`) |
| `--hotspots` | also `<name>.hotspots.json`: the hotspots of each picture |
| `--list` | list the elements of each CGM instead of converting |
| `-q`, `--quiet` | no warnings |
| `-h`, `--help` | the usage |

Output:

- `<name>.svg` per CGM, or `<name>-1.svg`, `<name>-2.svg`, … for a metafile of several pictures; with `--hotspots` also `<name>.hotspots.json` (the `Hotspot` objects of the picture: ids, names, links, regions, boxes). Existing files are overwritten.
- stdout: the files written, one per line (for scripts); stderr: the warnings, as `<file>: <warning>`.
- Exit code 0: converted (warnings do not fail); 1: a file is not a binary CGM or has no picture (the other files are still converted); 2: wrong arguments.

### Browser

A bundler (esbuild, Rollup, Rolldown, Vite) takes the package as it is; the TypeScript sources (erasable syntax only) bundle as well. The browser needs `TextDecoder` and `structuredClone`, which every current browser has.

```ts
import { cgmToSvg } from '@mitim-s/mitim-xml-cgm';

const bytes = new Uint8Array(await (await fetch('ICN-XXX.CGM')).arrayBuffer());
const { pictures } = cgmToSvg(bytes);
document.querySelector('#drawing')!.innerHTML = pictures[0].svg.replace(/^<\?xml[^>]*>\s*/, '');
```

Checked by bundling `src/index.ts` for the browser and running the bundle without Node globals: all 353 files of the test suite give the same SVG as in Node.

### Node

```ts
import { readFileSync, writeFileSync } from 'node:fs';
import { cgmToSvg } from '@mitim-s/mitim-xml-cgm';

const result = cgmToSvg(readFileSync('ICN-XXX.CGM'), { size: 200 });
for (const w of result.warnings) console.warn(w);
for (const [i, picture] of result.pictures.entries()) {
  writeFileSync(`picture-${i + 1}.svg`, picture.svg);
  for (const h of picture.hotspots) console.log(h.id, h.name, h.links.map((l) => l.uri), h.bbox);
}
```

| Export | What it is |
|---|---|
| `cgmToSvg(bytes, options?)` | the conversion: `{ version, description, profile, fonts, pictures, warnings }` |
| `isBinaryCgm(bytes)` | whether the bytes start with a binary BEGIN METAFILE |
| `listElements(bytes)` | the elements of a metafile, by name and size (for listings and checks) |
| `commands(bytes)` | the raw commands (class, id, parameter bytes) |
| `ELEMENTS`, `elementInfo(cls, id)` | every element with its support status |
| `supportTables()` | the tables below, as Markdown |
| `CgmError` | thrown for a metafile that cannot be read at all (not CGM, truncated header) |

Options:

| Option | Default | Meaning |
|---|---|---|
| `size` | `200` | the size in mm of the longer side of a picture whose scaling mode is abstract; metric pictures keep their size |
| `idPrefix` | `""` | a prefix for every SVG id and CSS class, so that several SVGs can live in one document |
| `maxPixels` | `16777216` (4096²) | the most cells of one raster image (cell array, pattern table, tile, PNG tile decoded for a transparent colour); larger images are not drawn, with a warning |
| `linkSchemes` | `['http', 'https', 'mailto', 'ftp']` | URI schemes of hotspot links written as SVG links; links without a scheme (relative, `#id`) always are |

The conversion does not throw for a damaged element: it skips it and reports it in `warnings`.

## Untrusted files

CGM files from any source can be converted (see also [SECURITY.md](SECURITY.md)):

- A damaged or truncated file gives warnings, never an exception (except `CgmError` for a file that is no CGM at all). Tested with 2000 corrupted and truncated variants of a generated metafile in the tests, and with 7060 of the test suite files.
- A raster image is not drawn when it has more cells than `maxPixels` or less data than its size needs: a CGM of a few bytes cannot declare a huge image and make the converter allocate it. Compressed PNG data is not inflated beyond the size its header gives.
- Hotspot links with another scheme than `linkSchemes`, such as `javascript:`, `vbscript:` and `data:`, are not written as `<a xlink:href>` (they would run when the SVG is part of an HTML page): the hotspot data keeps them, and a warning names the scheme.
- All text from the file (names, screentips, text elements) is escaped.

## Metafiles, pictures, SVGs

A metafile is a container: a descriptor (precisions, colour model, fonts, character sets, metafile defaults) followed by one or more pictures. Each picture becomes one SVG (`pictures[i]`, with its name from BEGIN PICTURE). The descriptor and the metafile defaults apply to every picture; each picture starts again from the defaults.

Each SVG has

- `width` and `height` in mm, and a `viewBox` from the VDC extent (y upwards in the CGM, downwards in the SVG);
- a `<title>` with the picture name;
- a `<style>` with one CSS class per distinct line, edge, fill and text style, and `<defs>` for patterns, hatches and clip paths;
- the drawing, with consecutive lines of the same style merged into one path.

## Hotspots

Every application structure (BEGIN APPLICATION STRUCTURE, the WebCGM layers, objects and hotspots) becomes a group:

```xml
<g id="obj-12" class="cgm-grobject" data-cgm-name="Valve" data-cgm-layer="...">
  <title>screentip</title>
  <a xlink:href="linkuri" xlink:title="description">
    <path class="cgm-region" d="..." style="fill:#000;fill-opacity:0;stroke:none"/>
    ... the drawing of the object ...
  </a>
</g>
```

| WebCGM attribute | SVG | `Hotspot` |
|---|---|---|
| (the structure id) | `id` (made unique, with `idPrefix`) | `id` (as in the CGM), `svgId` |
| (the structure type) | `class="cgm-<type>"` | `type` |
| `name` | `data-cgm-name` | `name` |
| `screentip` | `<title>` | `screentip` |
| `linkuri` | `<a xlink:href>` (the first link; only with a scheme of `linkSchemes` or none) | `links` (all, with description and behaviour) |
| `region` | invisible `path.cgm-region` (rectangle, ellipse, polygon, polybezier) that catches the pointer | `regions` (SVG path data) |
| `layername` | `data-cgm-layer` | `attributes.layername` |
| `visibility` off | `display="none"` | `attributes.visibility` |
| any other | | `attributes` (as text) |

`picture.hotspots` lists the objects (`grobject`), and every structure with a link or a region. Their `bbox` (x, y, width, height in the SVG user space) is that of the regions, else that of the drawing inside. Use it to check and place hotspots (against S1000D `applicationStructureIdent`, for example).

## Limits

- Clear text (ISO/IEC 8632-4) and character (8632-2) encodings are not read: binary only. `isBinaryCgm` tells.
- Text is SVG text in a generic family (Helvetica, Times, Courier, Symbol by the CGM font name and FONT PROPERTIES): kerning and the exact font differ from the authoring tool. Restricted text and text along a compound text path are measured with the widths of the standard PDF fonts.
- Character sets: ISO 8859 parts (96-sets), the UK and JIS Roman 94-sets, the EUC multibyte sets (JIS X 0208/0212, GB 2312, KS C 5601), UTF-8, UTF-16 and UCS-4; other 94-sets are read as ASCII.
- FONT PROPERTIES: family, posture, weight, proportionate width, design group (serif or sans serif) and structure (outline); the other properties have no effect.
- Not drawn, and not planned: symbol libraries (external files, not in WebCGM), LZW tiles (registered, not in WebCGM), GENERALIZED DRAWING PRIMITIVE (no standard meaning). JPEG tiles do not take a transparent cell colour (lossy: the pixels of that colour do not keep it exactly).
- PNG images are compressed by `src/zlib.ts` (LZ77 with a short match search, dynamic Huffman codes): 0.3% bigger than with Node's zlib over the whole test suite, up to about 9% for single images.
- Bundles are not used: the individual attributes apply, as in every WebCGM profile.
- Segments: COPY SEGMENT and geometric patterns use them; segment attributes (priority, highlighting, transformation) have no effect.
- Line types 6 to 15 are the registered ones that WebCGM names (single arrow, single dot, double arrow, stitch, chain, center, hidden, phantom, break styles 1 and 2). The register is not public: their proportions follow the reference images of the CGM Open / NIST test suite. Break lines are drawn on polylines; other shapes with them are solid.
- Line type continuation is not applied: dashes continue over vertices, as SVG draws them.
- Interpolated interiors are interpolated in sRGB, not in the colour model; the triangular style is an image of 128 pixels on the longer side of the picture.
- CIELAB, CIELUV and RGB-related colours without COLOUR VALUE EXTENT: the components are read as L* 0 to 100 and a*, b* (u*, v*) −128 to 127, or A 0 to 1 and B, C −0.5 to 0.5 (RGB-related as ITU-R BT.601 Y′CbCr, unless COLOUR CALIBRATION gives matrix 2).

## Development

Node ≥ 22.18 runs the TypeScript sources directly, so the build and the scripts need it; the tests and the type check also run on Node 20.

```sh
npm ci               # TypeScript, Vitest and the Node types
npm test             # the tests (test/*.test.ts); CGMs are written by test/writer.ts, no test files are needed
npm run typecheck    # tsc, sources and tests
npm run build        # dist/: JavaScript and .d.ts for the package
node support-tables.ts   # rewrites the element support section below from ELEMENTS
```

## Element support

Generated from `ELEMENTS` (`src/elements.ts`); a test keeps this section in step (`node support-tables.ts` rewrites it).

<!-- support:begin -->

### Supported

| Class/id | Element | Note |
|---|---|---|
| 0/0 | NO-OP | padding, skipped |
| 0/1 | BEGIN METAFILE |  |
| 0/2 | END METAFILE |  |
| 0/3 | BEGIN PICTURE | one SVG per picture |
| 0/4 | BEGIN PICTURE BODY |  |
| 0/5 | END PICTURE |  |
| 0/6 | BEGIN SEGMENT | an SVG group |
| 0/7 | END SEGMENT |  |
| 0/8 | BEGIN FIGURE | the primitives inside form one filled area |
| 0/9 | END FIGURE |  |
| 0/15 | BEGIN COMPOUND LINE | the parts as one path, with the line attributes of the first part |
| 0/16 | END COMPOUND LINE |  |
| 0/17 | BEGIN COMPOUND TEXT PATH | the reference path of later text, not drawn |
| 0/18 | END COMPOUND TEXT PATH |  |
| 0/19 | BEGIN TILE ARRAY | the tiles as SVG images, clipped to the image |
| 0/20 | END TILE ARRAY |  |
| 0/21 | BEGIN APPLICATION STRUCTURE | an SVG group with the structure id: layers, objects, hotspots |
| 0/22 | BEGIN APPLICATION STRUCTURE BODY |  |
| 0/23 | END APPLICATION STRUCTURE |  |
| 1/1 | METAFILE VERSION |  |
| 1/2 | METAFILE DESCRIPTION | the profile is reported |
| 1/3 | VDC TYPE |  |
| 1/4 | INTEGER PRECISION |  |
| 1/5 | REAL PRECISION |  |
| 1/6 | INDEX PRECISION |  |
| 1/7 | COLOUR PRECISION |  |
| 1/8 | COLOUR INDEX PRECISION |  |
| 1/9 | MAXIMUM COLOUR INDEX |  |
| 1/10 | COLOUR VALUE EXTENT |  |
| 1/12 | METAFILE DEFAULTS REPLACEMENT |  |
| 1/13 | FONT LIST | mapped to generic font families |
| 1/14 | CHARACTER SET LIST | ISO 8859 parts, EUC multibyte sets, UTF-8, UTF-16 and UCS-4 |
| 1/16 | NAME PRECISION |  |
| 1/19 | COLOUR MODEL | RGB, CMYK, CIELAB, CIELUV and RGB-related, to sRGB |
| 2/1 | SCALING MODE | metric: the SVG size in mm |
| 2/2 | COLOUR SELECTION MODE |  |
| 2/3 | LINE WIDTH SPECIFICATION MODE |  |
| 2/4 | MARKER SIZE SPECIFICATION MODE |  |
| 2/5 | EDGE WIDTH SPECIFICATION MODE |  |
| 2/6 | VDC EXTENT | the SVG viewBox |
| 2/7 | BACKGROUND COLOUR |  |
| 2/16 | INTERIOR STYLE SPECIFICATION MODE |  |
| 2/17 | LINE AND EDGE TYPE DEFINITION | dash patterns of private line types |
| 2/18 | HATCH STYLE DEFINITION | directions, duty cycle, gaps and line types; the lines one gap unit wide |
| 2/19 | GEOMETRIC PATTERN DEFINITION | the segment, clipped to the pattern extent, as the pattern tile |
| 3/1 | VDC INTEGER PRECISION |  |
| 3/2 | VDC REAL PRECISION |  |
| 3/3 | AUXILIARY COLOUR | with TRANSPARENCY off: the gaps of dashed lines and edges, the background of hatches |
| 3/4 | TRANSPARENCY | off: the background colour is painted; gaps of dashes and hatch backgrounds in the auxiliary colour |
| 3/5 | CLIP RECTANGLE |  |
| 3/6 | CLIP INDICATOR |  |
| 3/10 | NEW REGION | a new subpath of a figure |
| 3/11 | SAVE PRIMITIVE CONTEXT |  |
| 3/12 | RESTORE PRIMITIVE CONTEXT |  |
| 3/18 | GENERALIZED TEXT PATH MODE | characters along the compound text path, upright or turned to it |
| 3/19 | MITRE LIMIT |  |
| 4/1 | POLYLINE |  |
| 4/2 | DISJOINT POLYLINE |  |
| 4/3 | POLYMARKER | dot, plus, asterisk, circle, cross |
| 4/6 | APPEND TEXT |  |
| 4/7 | POLYGON |  |
| 4/8 | POLYGON SET | edges by their edge flags |
| 4/9 | CELL ARRAY | a PNG image |
| 4/11 | RECTANGLE |  |
| 4/12 | CIRCLE |  |
| 4/13 | CIRCULAR ARC 3 POINT |  |
| 4/14 | CIRCULAR ARC 3 POINT CLOSE |  |
| 4/15 | CIRCULAR ARC CENTRE |  |
| 4/16 | CIRCULAR ARC CENTRE CLOSE |  |
| 4/17 | ELLIPSE |  |
| 4/18 | ELLIPTICAL ARC |  |
| 4/19 | ELLIPTICAL ARC CLOSE |  |
| 4/20 | CIRCULAR ARC CENTRE REVERSED |  |
| 4/21 | CONNECTING EDGE |  |
| 4/22 | HYPERBOLIC ARC | as a polyline of 64 segments |
| 4/23 | PARABOLIC ARC | a quadratic Bézier curve |
| 4/24 | NON-UNIFORM B-SPLINE | as a polyline |
| 4/25 | NON-UNIFORM RATIONAL B-SPLINE | as a polyline |
| 4/26 | POLYBEZIER |  |
| 4/28 | BITONAL TILE | compressions: null, CCITT T.6 and T.4 (the pdf.js decoder), bitmap, run length |
| 5/2 | LINE TYPE | solid, dash, dot, dash-dot, dash-dot-dot, defined types and the registered 6 to 15: single arrow, single dot, double arrow, stitch, chain, center, hidden, phantom, break styles 1 and 2 (break lines on polylines only) |
| 5/3 | LINE WIDTH |  |
| 5/4 | LINE COLOUR |  |
| 5/6 | MARKER TYPE |  |
| 5/7 | MARKER SIZE |  |
| 5/8 | MARKER COLOUR |  |
| 5/10 | TEXT FONT INDEX |  |
| 5/12 | CHARACTER EXPANSION FACTOR |  |
| 5/13 | CHARACTER SPACING |  |
| 5/14 | TEXT COLOUR |  |
| 5/15 | CHARACTER HEIGHT | the cap height |
| 5/16 | CHARACTER ORIENTATION | rotation, skew and aspect |
| 5/17 | TEXT PATH | up and down as one character per line |
| 5/18 | TEXT ALIGNMENT |  |
| 5/19 | CHARACTER SET INDEX | the G0 set; the Symbol font as Greek letters |
| 5/20 | ALTERNATE CHARACTER SET INDEX | the G1 set: high bit codes, or after SO |
| 5/22 | INTERIOR STYLE | hollow, solid, hatch, pattern, empty; geometric pattern and interpolated with the fill colour |
| 5/23 | FILL COLOUR |  |
| 5/24 | HATCH INDEX |  |
| 5/25 | PATTERN INDEX |  |
| 5/27 | EDGE TYPE |  |
| 5/28 | EDGE WIDTH |  |
| 5/29 | EDGE COLOUR |  |
| 5/30 | EDGE VISIBILITY |  |
| 5/31 | FILL REFERENCE POINT |  |
| 5/32 | PATTERN TABLE |  |
| 5/33 | PATTERN SIZE |  |
| 5/34 | COLOUR TABLE |  |
| 5/37 | LINE CAP |  |
| 5/38 | LINE JOIN |  |
| 5/40 | LINE TYPE INITIAL OFFSET |  |
| 5/41 | TEXT SCORE TYPE | right, left and through score as underline, overline, line-through; kendot as a dot per character |
| 5/42 | RESTRICTED TEXT TYPE |  |
| 5/43 | INTERPOLATED INTERIOR | parallel and elliptical as SVG gradients (interpolated in sRGB); triangular as an image |
| 5/44 | EDGE CAP |  |
| 5/45 | EDGE JOIN |  |
| 5/47 | EDGE TYPE INITIAL OFFSET |  |
| 8/1 | COPY SEGMENT | an SVG use of the segment group, with its transformation |
| 9/1 | APPLICATION STRUCTURE ATTRIBUTE | WebCGM name, region, linkuri, screentip, layername, visibility, interactivity |

### Partly supported

| Class/id | Element | Note |
|---|---|---|
| 1/20 | COLOUR CALIBRATION | the reference white (CIELAB, CIELUV) and matrix 2 (RGB-related); matrix 1 and the look-up tables are not needed for sRGB output |
| 1/21 | FONT PROPERTIES | family, posture, weight, proportionate width, design group and structure |
| 3/20 | TRANSPARENT CELL COLOUR | cell arrays and tiles: that colour transparent (PNG tiles: a tRNS chunk, or decoded and written again); not in JPEG tiles (lossy) |
| 4/4 | TEXT | SVG text in a generic font family: kerning and the exact font differ |
| 4/5 | RESTRICTED TEXT | fitted to the box with the widths of the standard PDF fonts |
| 4/29 | TILE | compressions: baseline JPEG and PNG (embedded), bitmap, run length, null and CCITT; not LZW (registered, not in WebCGM) |

### Not supported (skipped with a warning)

| Class/id | Element | Note |
|---|---|---|
| 1/23 | SYMBOL LIBRARY LIST | external symbol libraries (not in WebCGM) |
| 4/10 | GENERALIZED DRAWING PRIMITIVE | no standard meaning |
| 4/27 | POLYSYMBOL | external symbol libraries (not in WebCGM) |
| 5/48 | SYMBOL LIBRARY INDEX | external symbol libraries (not in WebCGM) |
| 5/49 | SYMBOL COLOUR | external symbol libraries (not in WebCGM) |
| 5/50 | SYMBOL SIZE | external symbol libraries (not in WebCGM) |
| 5/51 | SYMBOL ORIENTATION | external symbol libraries (not in WebCGM) |

### Read without effect on the drawing

| Class/id | Element | Note |
|---|---|---|
| 0/13 | BEGIN PROTECTION REGION |  |
| 0/14 | END PROTECTION REGION |  |
| 1/11 | METAFILE ELEMENT LIST |  |
| 1/15 | CHARACTER CODING ANNOUNCER |  |
| 1/17 | MAXIMUM VDC EXTENT |  |
| 1/18 | SEGMENT PRIORITY EXTENT |  |
| 1/22 | GLYPH MAPPING |  |
| 1/24 | PICTURE DIRECTORY |  |
| 2/8 | DEVICE VIEWPORT |  |
| 2/9 | DEVICE VIEWPORT SPECIFICATION MODE |  |
| 2/10 | DEVICE VIEWPORT MAPPING |  |
| 2/11 | LINE REPRESENTATION | bundles: the individual attributes apply |
| 2/12 | MARKER REPRESENTATION | bundles: the individual attributes apply |
| 2/13 | TEXT REPRESENTATION | bundles: the individual attributes apply |
| 2/14 | FILL REPRESENTATION | bundles: the individual attributes apply |
| 2/15 | EDGE REPRESENTATION | bundles: the individual attributes apply |
| 2/20 | APPLICATION STRUCTURE DIRECTORY |  |
| 3/7 | LINE CLIPPING MODE | clipped at the shape |
| 3/8 | MARKER CLIPPING MODE | clipped at the shape |
| 3/9 | EDGE CLIPPING MODE | clipped at the shape |
| 3/17 | PROTECTION REGION INDICATOR |  |
| 5/1 | LINE BUNDLE INDEX | bundles: the individual attributes apply |
| 5/5 | MARKER BUNDLE INDEX | bundles: the individual attributes apply |
| 5/9 | TEXT BUNDLE INDEX | bundles: the individual attributes apply |
| 5/11 | TEXT PRECISION |  |
| 5/21 | FILL BUNDLE INDEX | bundles: the individual attributes apply |
| 5/26 | EDGE BUNDLE INDEX | bundles: the individual attributes apply |
| 5/35 | ASPECT SOURCE FLAGS | bundles: the individual attributes apply |
| 5/36 | PICK IDENTIFIER |  |
| 5/39 | LINE TYPE CONTINUATION |  |
| 5/46 | EDGE TYPE CONTINUATION |  |
| 6/1 | ESCAPE |  |
| 7/1 | MESSAGE | reported as a note |
| 7/2 | APPLICATION DATA |  |
| 8/2 | INHERITANCE FILTER |  |
| 8/3 | CLIP INHERITANCE |  |
| 8/4 | SEGMENT TRANSFORMATION |  |
| 8/5 | SEGMENT HIGHLIGHTING |  |
| 8/6 | SEGMENT DISPLAY PRIORITY |  |
| 8/7 | SEGMENT PICK PRIORITY |  |

<!-- support:end -->

---

Copyright (C) 2026 MITIM Professional Services DOO. Licensed under the [Apache License 2.0](LICENSE); see [NOTICE](NOTICE) for the third-party code.

Contact: [info@mitim-s.com](mailto:info@mitim-s.com)
