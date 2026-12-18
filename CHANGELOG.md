<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 MITIM Professional Services DOO -->

# Changelog

## 1.4.2

First public release.

- Converts binary CGM (ISO/IEC 8632-3, versions 1 to 4) and WebCGM 1.0, 2.0 and 2.1 to SVG, one SVG per picture, with the hotspots (application structures: ids, names, links, regions) as data.
- Runs in Node 20 or later and in browsers without Node APIs; includes its own zlib and PNG code.
- Command line `mitim-xml-cgm` for files and folders (`-r` for subfolders), with `--hotspots`, `--list`, `--size`, `--id-prefix`, `--max-pixels` and `--link-schemes`.
- Text: character sets including UTF-8 and UTF-16, font metrics, FONT PROPERTIES, text paths, restricted text, compound text paths and kendot.
- Raster images: cell arrays, pattern tables and tiles (CCITT fax, PNG, JPEG, run length), TRANSPARENT CELL COLOUR on PNG tiles.
- Safe with untrusted input: raster images larger than `maxPixels` (default 16 777 216 cells) or with less data than they declare are not drawn, compressed data is not inflated beyond the image size, and hotspot links of unsafe schemes (such as `javascript:` and `data:`) are not written as SVG links.
